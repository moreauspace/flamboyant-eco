const db = require('../database/db');
const { toNumber } = require('./numberFormat');

const normalizeName = (value) => String(value || '').trim().toUpperCase();
const normalizeCode = (value) => String(value || '').trim().toUpperCase();

const parseSupplierCodes = (value) =>
  String(value || '')
    .split(',')
    .map((part) => normalizeCode(part))
    .filter(Boolean);

const productCodeKey = (productName, code) => `${normalizeName(productName)}|${normalizeCode(code)}`;

const isRegularIncomingLot = (row) => {
  const returnType = String(row.return_type || '').trim().toLowerCase();
  const isReturn = row.is_return_goods === 1 || row.is_return_goods === true;
  return !isReturn && returnType !== 'supplier' && returnType !== 'factory';
};

/** Aggregate outgoing sales per product+code (multi-code rows split equally). */
const buildSoldByProductCode = (outgoingRows) => {
  const soldMap = new Map();

  (outgoingRows || []).forEach((row) => {
    const product = normalizeName(row.product_name);
    if (!product) return;

    const codes = parseSupplierCodes(row.supplier_code);
    const weight = toNumber(row.weight);
    const karung = toNumber(row.quantity);

    if (codes.length === 0) {
      const key = productCodeKey(product, '');
      const prev = soldMap.get(key) || { weight: 0, karung: 0 };
      prev.weight += weight;
      prev.karung += karung;
      soldMap.set(key, prev);
      return;
    }

    const weightEach = weight / codes.length;
    const karungEach = karung / codes.length;
    codes.forEach((code) => {
      const key = productCodeKey(product, code);
      const prev = soldMap.get(key) || { weight: 0, karung: 0 };
      prev.weight += weightEach;
      prev.karung += karungEach;
      soldMap.set(key, prev);
    });
  });

  return soldMap;
};

/**
 * From original lot weights, subtract sold FIFO by arrival date.
 * Returns lots with remaining_weight / remaining_karung (does not mutate DB).
 */
const applySoldFifoToLots = (lots, soldWeight, soldKarung) => {
  let remainingSoldWeight = Math.max(0, toNumber(soldWeight));
  let remainingSoldKarung = Math.max(0, toNumber(soldKarung));

  return (lots || []).map((lot) => {
    const originalWeight = toNumber(lot.weight);
    const originalKarung = toNumber(lot.jumlah_karung);

    const cutWeight = Math.min(originalWeight, remainingSoldWeight);
    remainingSoldWeight = Math.max(0, remainingSoldWeight - cutWeight);

    let cutKarung = 0;
    if (originalKarung > 0) {
      cutKarung = Math.min(originalKarung, Math.round(remainingSoldKarung));
      remainingSoldKarung = Math.max(0, remainingSoldKarung - cutKarung);
    }

    return {
      ...lot,
      original_weight: originalWeight,
      original_jumlah_karung: originalKarung,
      remaining_weight: Math.max(0, Math.round((originalWeight - cutWeight) * 1000) / 1000),
      remaining_karung: Math.max(0, originalKarung - cutKarung)
    };
  });
};

const groupIncomingLotsByProductCode = (incomingRows) => {
  const groups = new Map();
  (incomingRows || []).filter(isRegularIncomingLot).forEach((row) => {
    const key = productCodeKey(row.goods_name, row.code);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  });
  groups.forEach((lots) => {
    lots.sort((a, b) => {
      const dateCmp = String(a.arrival_date || '').localeCompare(String(b.arrival_date || ''));
      if (dateCmp !== 0) return dateCmp;
      return (toNumber(a.id) || 0) - (toNumber(b.id) || 0);
    });
  });
  return groups;
};

/** Attach remaining_* fields to incoming lots based on outgoing sales. */
const withRemainingStock = (incomingRows, outgoingRows) => {
  const soldMap = buildSoldByProductCode(outgoingRows);
  const groups = groupIncomingLotsByProductCode(incomingRows);
  const result = [];

  groups.forEach((lots, key) => {
    const sold = soldMap.get(key) || { weight: 0, karung: 0 };
    const withRemaining = applySoldFifoToLots(lots, sold.weight, sold.karung);
    result.push(...withRemaining);
  });

  // Keep non-regular rows unchanged (returns etc.) if caller passed a mixed list
  (incomingRows || []).forEach((row) => {
    if (!isRegularIncomingLot(row)) {
      result.push({
        ...row,
        original_weight: toNumber(row.weight),
        original_jumlah_karung: toNumber(row.jumlah_karung),
        remaining_weight: toNumber(row.weight),
        remaining_karung: toNumber(row.jumlah_karung)
      });
    }
  });

  return result;
};

const loadIncomingAndOutgoing = (callback) => {
  db.all(
    `SELECT id, goods_name, code, weight, jumlah_karung, price_per_kg, total_price,
            arrival_date, is_return_goods, return_type, created_at
     FROM incoming_stock
     ORDER BY arrival_date ASC, id ASC`,
    [],
    (inErr, incomingRows) => {
      if (inErr) return callback(inErr);
      db.all(
        `SELECT product_name, supplier_code, weight, quantity, departure_date
         FROM outgoing_stock
         ORDER BY departure_date ASC, id ASC`,
        [],
        (outErr, outgoingRows) => {
          if (outErr) return callback(outErr);
          callback(null, incomingRows || [], outgoingRows || []);
        }
      );
    }
  );
};

/**
 * Restore incoming_stock.weight/jumlah_karung that were reduced by old potong-stok logic.
 * original ≈ current_remaining + sold_for_that_code (equal-split across lots in the group when fully zeroed).
 */
const restoreIncomingWeightsFromOutgoing = (callback) => {
  loadIncomingAndOutgoing((err, incomingRows, outgoingRows) => {
    if (err) return callback(err);

    const soldMap = buildSoldByProductCode(outgoingRows);
    const groups = groupIncomingLotsByProductCode(incomingRows);
    const updates = [];

    groups.forEach((lots, key) => {
      const sold = soldMap.get(key) || { weight: 0, karung: 0 };
      if (sold.weight < 0.0001 && sold.karung < 0.0001) return;

      const currentWeight = lots.reduce((sum, lot) => sum + toNumber(lot.weight), 0);
      const currentKarung = lots.reduce((sum, lot) => sum + toNumber(lot.jumlah_karung), 0);
      const targetWeight = currentWeight + sold.weight;
      const targetKarung = currentKarung + sold.karung;

      if (Math.abs(targetWeight - currentWeight) < 0.0001 && Math.abs(targetKarung - currentKarung) < 0.0001) {
        return;
      }

      if (lots.length === 1) {
        const lot = lots[0];
        updates.push({
          id: lot.id,
          weight: targetWeight,
          jumlah_karung: Math.max(0, Math.round(targetKarung)),
          price_per_kg: toNumber(lot.price_per_kg)
        });
        return;
      }

      if (currentWeight > 0.0001) {
        lots.forEach((lot) => {
          const share = toNumber(lot.weight) / currentWeight;
          const newWeight = toNumber(lot.weight) + sold.weight * share;
          const karungShare = currentKarung > 0
            ? toNumber(lot.jumlah_karung) / currentKarung
            : 1 / lots.length;
          const newKarung = toNumber(lot.jumlah_karung) + sold.karung * karungShare;
          updates.push({
            id: lot.id,
            weight: Math.round(newWeight * 1000) / 1000,
            jumlah_karung: Math.max(0, Math.round(newKarung)),
            price_per_kg: toNumber(lot.price_per_kg)
          });
        });
        return;
      }

      // Fully zeroed multi-lot group: equal split of reconstructed original
      const weightEach = targetWeight / lots.length;
      const karungBase = Math.floor(targetKarung / lots.length);
      let karungRemainder = Math.round(targetKarung) - karungBase * lots.length;
      lots.forEach((lot) => {
        const extraKarung = karungRemainder > 0 ? 1 : 0;
        if (karungRemainder > 0) karungRemainder -= 1;
        updates.push({
          id: lot.id,
          weight: Math.round(weightEach * 1000) / 1000,
          jumlah_karung: Math.max(0, karungBase + extraKarung),
          price_per_kg: toNumber(lot.price_per_kg)
        });
      });
    });

    if (updates.length === 0) {
      return callback(null, { updated: 0, message: 'Tidak ada lot yang perlu dipulihkan' });
    }

    let index = 0;
    let updated = 0;
    let errors = 0;

    const next = () => {
      if (index >= updates.length) {
        return callback(errors > 0 ? new Error(`${errors} error saat restore`) : null, {
          updated,
          attempted: updates.length
        });
      }
      const item = updates[index++];
      const totalPrice = item.weight * item.price_per_kg;
      db.run(
        `UPDATE incoming_stock
         SET weight = ?, jumlah_karung = ?, total_price = ?
         WHERE id = ?`,
        [item.weight, item.jumlah_karung, totalPrice, item.id],
        (updateErr) => {
          if (updateErr) {
            console.error('Error restoring incoming lot', item.id, updateErr);
            errors += 1;
          } else {
            updated += 1;
          }
          next();
        }
      );
    };

    next();
  });
};

const fetchLotsWithRemainingForProduct = (productName, supplierCodes, callback) => {
  const normalizedCodes = [...new Set((supplierCodes || []).map(normalizeCode).filter(Boolean))];
  const product = String(productName || '').trim();
  if (!product) {
    return callback(new Error('Nama produk wajib diisi'));
  }

  db.all(
    `SELECT id, code, goods_name, weight, jumlah_karung, price_per_kg, arrival_date, created_at,
            is_return_goods, return_type
     FROM incoming_stock
     WHERE is_return_goods = 0
       AND COALESCE(return_type, '') NOT IN ('supplier', 'factory')
       AND UPPER(TRIM(goods_name)) = UPPER(TRIM(?))
     ORDER BY arrival_date ASC, id ASC`,
    [product],
    (inErr, incomingRows) => {
      if (inErr) return callback(inErr);

      db.all(
        `SELECT product_name, supplier_code, weight, quantity
         FROM outgoing_stock
         WHERE UPPER(TRIM(product_name)) = UPPER(TRIM(?))`,
        [product],
        (outErr, outgoingRows) => {
          if (outErr) return callback(outErr);

          let lots = withRemainingStock(incomingRows || [], outgoingRows || [])
            .filter((lot) => isRegularIncomingLot(lot));

          if (normalizedCodes.length > 0) {
            const codeSet = new Set(normalizedCodes);
            lots = lots.filter((lot) => codeSet.has(normalizeCode(lot.code)));
          }

          // Expose remaining as weight/jumlah_karung for allocateStockCuts compatibility
          const forCut = lots
            .map((lot) => ({
              ...lot,
              weight: toNumber(lot.remaining_weight),
              jumlah_karung: toNumber(lot.remaining_karung)
            }))
            .filter((lot) => lot.weight > 0.0001 || lot.jumlah_karung > 0);

          callback(null, forCut, lots);
        }
      );
    }
  );
};

module.exports = {
  normalizeCode,
  normalizeName,
  parseSupplierCodes,
  productCodeKey,
  isRegularIncomingLot,
  buildSoldByProductCode,
  applySoldFifoToLots,
  withRemainingStock,
  restoreIncomingWeightsFromOutgoing,
  fetchLotsWithRemainingForProduct,
  loadIncomingAndOutgoing
};
