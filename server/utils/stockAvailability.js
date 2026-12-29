const db = require('../database/db');
const { toNumber } = require('./numberFormat');

const normalizeName = (value) => String(value || '').trim().toUpperCase();
const normalizeCode = (value) => String(value || '').trim().toUpperCase();

/** Strip trailing -DD day suffix (supplier prefix only, e.g. NG from NG-27). */
const baseCode = (value) => normalizeCode(value).replace(/-\d{1,2}$/, '');

const hasDaySuffix = (value) => /-\d{1,2}$/.test(normalizeCode(value));

const parseSupplierCodes = (value) =>
  String(value || '')
    .split(',')
    .map((part) => normalizeCode(part))
    .filter(Boolean);

/** Group / bucket per exact nota code (NG-27 ≠ NG-20). */
const productCodeKey = (productName, code) => `${normalizeName(productName)}|${normalizeCode(code)}`;

/** Sellable warehouse lots for Catat Barang Keluar: barang baru + retur pabrik.
 *  Exclude only retur ke supplier (bukan stok jual). */
const isRegularIncomingLot = (row) => {
  const returnType = String(row.return_type || '').trim().toLowerCase();
  return returnType !== 'supplier';
};

/**
 * Match outgoing supplier code to incoming lot code.
 * - NG-27 ↔ NG-27 exact
 * - BB31 ↔ BB-31 (abaikan tanda strip)
 * - NG ↔ NG-27 (prefix tanpa hari) — untuk pencarian / filter UI
 * - NG-27 ≠ NG-20 (beda nota / beda hari)
 */
const codesMatch = (a, b) => {
  const left = normalizeCode(a);
  const right = normalizeCode(b);
  if (!left || !right) return false;
  if (left === right) return true;

  // R-KRIAN-05 ≡ KRIAN-05 (kode retur gudang)
  const stripReturn = (value) => value.replace(/^R-/, '');
  const leftCore = stripReturn(left);
  const rightCore = stripReturn(right);
  if (leftCore && leftCore === rightCore) return true;

  // BB31 ≡ BB-31 (penulisan dengan/tanpa strip)
  const leftCompact = leftCore.replace(/-/g, '');
  const rightCompact = rightCore.replace(/-/g, '');
  if (leftCompact && leftCompact === rightCompact) return true;

  const leftBase = baseCode(leftCore);
  const rightBase = baseCode(rightCore);
  const leftHasDay = hasDaySuffix(leftCore);
  const rightHasDay = hasDaySuffix(rightCore);

  if (!leftHasDay && rightHasDay && leftCore === rightBase) return true;
  if (leftHasDay && !rightHasDay && rightCore === leftBase) return true;

  return false;
};

/** Exact / compact only — jangan pakai match prefix (PB ≠ PB-18) saat hitung sisa lot. */
const codesMatchStrict = (a, b) => {
  const left = normalizeCode(a);
  const right = normalizeCode(b);
  if (!left || !right) return false;
  if (left === right) return true;

  const stripReturn = (value) => value.replace(/^R-/, '');
  const leftCore = stripReturn(left);
  const rightCore = stripReturn(right);
  if (leftCore && leftCore === rightCore) return true;

  const leftCompact = leftCore.replace(/-/g, '');
  const rightCompact = rightCore.replace(/-/g, '');
  return Boolean(leftCompact && leftCompact === rightCompact);
};

/** Kode tampilan untuk lot retur gudang: R-... */
const formatReturnDisplayCode = (code, isReturn) => {
  const raw = String(code || '').trim().toUpperCase();
  if (!isReturn) return raw;
  if (!raw) return 'R-RETUR';
  if (raw.startsWith('R-')) return raw;
  if (raw.startsWith('R') && raw.length > 1 && !/^[A-Z]/.test(raw.slice(1, 2))) return `R-${raw.slice(1)}`;
  return `R-${raw}`;
};

const isReturnIncomingLot = (row) => {
  if (Number(row.is_return_goods) === 1 || row.is_return_goods === true) return true;
  return String(row.return_type || '').trim().toLowerCase() === 'factory';
};

const addSoldAmount = (soldMap, product, code, weight, karung) => {
  const key = productCodeKey(product, code);
  const prev = soldMap.get(key) || { weight: 0, karung: 0 };
  prev.weight += toNumber(weight);
  prev.karung += toNumber(karung);
  soldMap.set(key, prev);
};

/** Parse alokasi per lot dari nota keluar (JSON). Kosong = data lama. */
const parseLotCuts = (value) => {
  if (!value) return [];
  let parsed = value;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return [];
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];

  return parsed
    .map((item) => {
      const ids = Array.isArray(item && item.incoming_stock_ids)
        ? item.incoming_stock_ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)
        : [];
      const singleId = Number(item && item.incoming_stock_id) || 0;
      if (singleId > 0 && !ids.includes(singleId)) ids.unshift(singleId);
      return {
        incoming_stock_id: ids[0] || 0,
        incoming_stock_ids: ids,
        code: normalizeCode(item && item.code),
        weight: toNumber(item && item.weight),
        karung: toNumber((item && (item.karung ?? item.quantity)) || 0),
      };
    })
    .filter((cut) => cut.code && (cut.weight > 0.0001 || cut.karung > 0));
};

const stringifyLotCuts = (value) => {
  const cuts = parseLotCuts(Array.isArray(value) ? value : (typeof value === 'string' ? value : []));
  if (cuts.length === 0) return null;
  return JSON.stringify(
    cuts.map((cut) => ({
      incoming_stock_id: cut.incoming_stock_id || null,
      incoming_stock_ids: cut.incoming_stock_ids,
      code: cut.code,
      weight: Math.round(cut.weight * 1000) / 1000,
      karung: Math.max(0, Math.round(cut.karung)),
    }))
  );
};

/** Aggregate outgoing sales per product+code. lot_cuts = berat asli per kode, bukan bagi rata. */
const buildSoldByProductCode = (outgoingRows) => {
  const soldMap = new Map();

  (outgoingRows || []).forEach((row) => {
    const product = normalizeName(row.product_name);
    if (!product) return;

    const cuts = parseLotCuts(row.lot_cuts);
    if (cuts.length > 0) {
      cuts.forEach((cut) => addSoldAmount(soldMap, product, cut.code, cut.weight, cut.karung));
      return;
    }

    const codes = parseSupplierCodes(row.supplier_code);
    const weight = toNumber(row.weight);
    const karung = toNumber(row.quantity);

    if (codes.length === 0) {
      addSoldAmount(soldMap, product, '', weight, karung);
      return;
    }

    const weightEach = weight / codes.length;
    const karungEach = karung / codes.length;
    codes.forEach((code) => addSoldAmount(soldMap, product, code, weightEach, karungEach));
  });

  return soldMap;
};

/** Potongan yang menunjuk lot masuk spesifik (id). */
const buildSoldByLotId = (outgoingRows) => {
  const soldByLotId = new Map();

  (outgoingRows || []).forEach((row) => {
    parseLotCuts(row.lot_cuts).forEach((cut) => {
      const ids = cut.incoming_stock_ids.length > 0 ? cut.incoming_stock_ids : [];
      if (ids.length === 0) return;
      const weightEach = cut.weight / ids.length;
      const karungEach = cut.karung / ids.length;
      ids.forEach((id) => {
        const prev = soldByLotId.get(id) || { weight: 0, karung: 0 };
        prev.weight += weightEach;
        prev.karung += karungEach;
        soldByLotId.set(id, prev);
      });
    });
  });

  return soldByLotId;
};

const buildSoldByProduct = (outgoingRows) => {
  const soldMap = new Map();
  (outgoingRows || []).forEach((row) => {
    const product = normalizeName(row.product_name);
    if (!product) return;
    const prev = soldMap.get(product) || { weight: 0, karung: 0 };
    prev.weight += toNumber(row.weight);
    prev.karung += toNumber(row.quantity);
    soldMap.set(product, prev);
  });
  return soldMap;
};

const roundKg = (value) => Math.max(0, Math.round(toNumber(value) * 1000) / 1000);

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
      remaining_weight: roundKg(originalWeight - cutWeight),
      remaining_karung: Math.max(0, originalKarung - cutKarung)
    };
  });
};

/** Potong sisa lot yang sudah punya remaining_* (FIFO). */
const applySoldFifoToRemaining = (lots, soldWeight, soldKarung) => {
  let remainingSoldWeight = Math.max(0, toNumber(soldWeight));
  let remainingSoldKarung = Math.max(0, toNumber(soldKarung));

  return (lots || []).map((lot) => {
    const curW = toNumber(lot.remaining_weight);
    const curK = toNumber(lot.remaining_karung);
    const cutWeight = Math.min(curW, remainingSoldWeight);
    remainingSoldWeight = Math.max(0, remainingSoldWeight - cutWeight);

    let cutKarung = 0;
    if (curK > 0) {
      cutKarung = Math.min(curK, Math.round(remainingSoldKarung));
      remainingSoldKarung = Math.max(0, remainingSoldKarung - cutKarung);
    }

    return {
      ...lot,
      remaining_weight: roundKg(curW - cutWeight),
      remaining_karung: Math.max(0, curK - cutKarung),
    };
  });
};

const applyLotIdCuts = (lots, soldByLotId) => {
  return (lots || []).map((lot) => {
    const originalWeight = toNumber(lot.original_weight ?? lot.weight);
    const originalKarung = toNumber(lot.original_jumlah_karung ?? lot.jumlah_karung);
    const sold = (soldByLotId && soldByLotId.get(Number(lot.id))) || { weight: 0, karung: 0 };
    const cutW = Math.min(originalWeight, toNumber(sold.weight));
    const cutK = originalKarung > 0 ? Math.min(originalKarung, Math.round(toNumber(sold.karung))) : 0;
    return {
      ...lot,
      original_weight: originalWeight,
      original_jumlah_karung: originalKarung,
      remaining_weight: roundKg(originalWeight - cutW),
      remaining_karung: Math.max(0, originalKarung - cutK),
      _lotIdCutWeight: cutW,
      _lotIdCutKarung: cutK,
    };
  });
};

const stripLotCutMeta = (lot) => {
  const { _lotIdCutWeight, _lotIdCutKarung, ...rest } = lot;
  return rest;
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

const groupIncomingLotsByProduct = (incomingRows) => {
  const groups = new Map();
  (incomingRows || []).filter(isRegularIncomingLot).forEach((row) => {
    const key = normalizeName(row.goods_name);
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

const soldForLotCode = (soldMap, productName, code) => {
  const exact = soldMap.get(productCodeKey(productName, code));
  if (exact) return { weight: exact.weight, karung: exact.karung };

  // Hanya exact/compact (PB18≡PB-18). Jangan tarik prefix "PB" ke setiap lot PB-*.
  const product = normalizeName(productName);
  const prefix = `${product}|`;
  let weight = 0;
  let karung = 0;
  let matched = false;
  soldMap.forEach((value, key) => {
    if (!key.startsWith(prefix)) return;
    const soldCode = key.slice(prefix.length);
    if (!soldCode) return;
    if (codesMatchStrict(soldCode, code)) {
      weight += value.weight;
      karung += value.karung;
      matched = true;
    }
  });
  return matched ? { weight, karung } : { weight: 0, karung: 0 };
};

/** Prefix-only OUT (mis. "PB") — alokasi FIFO sekali ke lot yang base-nya cocok. */
const applyPrefixOnlySoldToLots = (lots, soldMap, productName) => {
  const product = normalizeName(productName);
  const prefix = `${product}|`;
  const prefixSales = [];

  soldMap.forEach((value, key) => {
    if (!key.startsWith(prefix)) return;
    const soldCode = key.slice(prefix.length);
    if (!soldCode || hasDaySuffix(soldCode)) return;
    // Skip jika sudah exact-match ke suatu lot (ditangani soldForLotCode)
    const hasExactLot = (lots || []).some((lot) => codesMatchStrict(lot.code, soldCode));
    if (hasExactLot) return;
    prefixSales.push({ code: soldCode, weight: value.weight, karung: value.karung });
  });

  if (prefixSales.length === 0) return lots || [];

  let working = (lots || []).map((lot) => ({ ...lot }));
  prefixSales.forEach((sale) => {
    const targets = working
      .filter((lot) => {
        const lotCode = normalizeCode(lot.code);
        if (!lotCode) return false;
        // Lot ber-kode hari (PB-18) hanya kena OUT yang kode-nya sama persis.
        if (hasDaySuffix(lotCode) && !codesMatchStrict(lotCode, sale.code)) return false;
        return codesMatch(sale.code, lotCode);
      })
      .sort((a, b) => {
        const dateCmp = String(a.arrival_date || '').localeCompare(String(b.arrival_date || ''));
        if (dateCmp !== 0) return dateCmp;
        return (toNumber(a.id) || 0) - (toNumber(b.id) || 0);
      });

    let remW = sale.weight;
    let remK = sale.karung;
    targets.forEach((target) => {
      const idx = working.findIndex((l) => Number(l.id) === Number(target.id));
      if (idx < 0 || remW < 0.0001) return;
      const cur = working[idx];
      const cutW = Math.min(toNumber(cur.remaining_weight), remW);
      remW = Math.max(0, remW - cutW);
      const cutK =
        toNumber(cur.remaining_karung) > 0
          ? Math.min(toNumber(cur.remaining_karung), Math.round(remK))
          : 0;
      remK = Math.max(0, remK - cutK);
      working[idx] = {
        ...cur,
        remaining_weight: Math.max(0, Math.round((toNumber(cur.remaining_weight) - cutW) * 1000) / 1000),
        remaining_karung: Math.max(0, toNumber(cur.remaining_karung) - cutK),
      };
    });
  });

  return working;
};

/** Attach remaining_* fields to incoming lots based on outgoing sales. */
const withRemainingStock = (incomingRows, outgoingRows) => {
  const soldMap = buildSoldByProductCode(outgoingRows);
  const soldByLotId = buildSoldByLotId(outgoingRows);
  const groups = groupIncomingLotsByProductCode(incomingRows);
  const result = [];

  groups.forEach((lots, key) => {
    const sep = key.indexOf('|');
    const codePart = sep >= 0 ? key.slice(sep + 1) : '';
    const productName = lots[0]?.goods_name || '';
    const withLotCuts = applyLotIdCuts(lots, soldByLotId);
    const lotIdAppliedWeight = withLotCuts.reduce((sum, lot) => sum + toNumber(lot._lotIdCutWeight), 0);
    const lotIdAppliedKarung = withLotCuts.reduce((sum, lot) => sum + toNumber(lot._lotIdCutKarung), 0);

    // Keluar tanpa kode / prefix longgar ditangani terpisah di bawah.
    const sold = codePart
      ? soldForLotCode(soldMap, productName, codePart)
      : { weight: 0, karung: 0 };
    const leftoverWeight = Math.max(0, sold.weight - lotIdAppliedWeight);
    const leftoverKarung = Math.max(0, sold.karung - lotIdAppliedKarung);
    const withRemaining = applySoldFifoToRemaining(withLotCuts, leftoverWeight, leftoverKarung);
    result.push(...withRemaining);
  });

  // Prefix-only OUT (PB tanpa hari): potong FIFO antar lot yang cocok, sekali saja.
  // Lot ber-kode hari tidak ikut — hanya lot tanpa -DD atau yang kode-nya sama persis.
  const byProductAfterCoded = new Map();
  result.forEach((lot) => {
    if (!isRegularIncomingLot(lot)) return;
    const product = normalizeName(lot.goods_name);
    if (!byProductAfterCoded.has(product)) byProductAfterCoded.set(product, []);
    byProductAfterCoded.get(product).push(lot);
  });
  const afterPrefix = [];
  byProductAfterCoded.forEach((lots, product) => {
    afterPrefix.push(...applyPrefixOnlySoldToLots(lots, soldMap, product));
  });

  // Uncoded sales (tanpa kode supplier, mis. koreksi Samakan ke fisik):
  // potong sisa lot TANPA kode-hari dulu. Lot ber-kode hari (PB-18) hanya berkurang
  // jika memang ada OUT yang menyebut kode itu — agar "belum dipotong" tetap utuh.
  const soldByProduct = buildSoldByProduct(outgoingRows);
  const codedSoldByProduct = new Map();
  soldMap.forEach((value, key) => {
    const sep = key.indexOf('|');
    const product = sep >= 0 ? key.slice(0, sep) : key;
    const codePart = sep >= 0 ? key.slice(sep + 1) : '';
    if (!codePart) return;
    const prev = codedSoldByProduct.get(product) || { weight: 0, karung: 0 };
    prev.weight += value.weight;
    prev.karung += value.karung;
    codedSoldByProduct.set(product, prev);
  });

  const byProduct = new Map();
  afterPrefix.forEach((lot) => {
    const product = normalizeName(lot.goods_name);
    if (!byProduct.has(product)) byProduct.set(product, []);
    byProduct.get(product).push(lot);
  });

  const adjusted = [];
  byProduct.forEach((lots, product) => {
    const totalSold = soldByProduct.get(product) || { weight: 0, karung: 0 };
    const codedSold = codedSoldByProduct.get(product) || { weight: 0, karung: 0 };
    const emptyKeySold = soldMap.get(productCodeKey(product, '')) || { weight: 0, karung: 0 };
    const useWeight =
      emptyKeySold.weight > 0.0001
        ? emptyKeySold.weight
        : Math.max(0, totalSold.weight - codedSold.weight);
    const useKarung =
      emptyKeySold.weight > 0.0001
        ? emptyKeySold.karung
        : Math.max(0, totalSold.karung - codedSold.karung);

    const ordered = [...lots].sort((a, b) => {
      const dateCmp = String(a.arrival_date || '').localeCompare(String(b.arrival_date || ''));
      if (dateCmp !== 0) return dateCmp;
      return (toNumber(a.id) || 0) - (toNumber(b.id) || 0);
    });

    // Utamakan lot tanpa kode-hari; lot PB-18 dkk tidak kena potongan kosong.
    const softTargets = ordered.filter((lot) => !hasDaySuffix(lot.code));
    const dayCoded = ordered.filter((lot) => hasDaySuffix(lot.code));

    if (useWeight < 0.0001 && useKarung < 0.0001) {
      adjusted.push(...ordered.map(stripLotCutMeta));
      return;
    }

    let remW = useWeight;
    let remK = useKarung;
    softTargets.forEach((lot) => {
      const cutW = Math.min(toNumber(lot.remaining_weight), remW);
      remW = Math.max(0, remW - cutW);
      const cutK =
        toNumber(lot.remaining_karung) > 0
          ? Math.min(toNumber(lot.remaining_karung), Math.round(remK))
          : 0;
      remK = Math.max(0, remK - cutK);
      adjusted.push(stripLotCutMeta({
        ...lot,
        remaining_weight: roundKg(toNumber(lot.remaining_weight) - cutW),
        remaining_karung: Math.max(0, toNumber(lot.remaining_karung) - cutK),
      }));
    });
    // Sisa koreksi kosong tidak memotong lot ber-kode hari
    dayCoded.forEach((lot) => adjusted.push(stripLotCutMeta(lot)));
  });

  (incomingRows || []).forEach((row) => {
    if (!isRegularIncomingLot(row)) {
      adjusted.push({
        ...row,
        original_weight: toNumber(row.weight),
        original_jumlah_karung: toNumber(row.jumlah_karung),
        remaining_weight: toNumber(row.weight),
        remaining_karung: toNumber(row.jumlah_karung),
      });
    }
  });

  return adjusted;
};

let incomingOutgoingInflight = null;
let remainingLotsInflight = null;

const loadIncomingAndOutgoing = (callback) => {
  if (!incomingOutgoingInflight) {
    incomingOutgoingInflight = new Promise((resolve, reject) => {
      db.all(
        `SELECT id, goods_name, code, weight, jumlah_karung, price_per_kg, total_price,
                arrival_date, is_return_goods, return_type, created_at, supplier_name
         FROM incoming_stock
         ORDER BY arrival_date ASC, id ASC`,
        [],
        (inErr, incomingRows) => {
          if (inErr) return reject(inErr);
          db.all(
            `SELECT product_name, supplier_code, weight, quantity, departure_date, lot_cuts
             FROM outgoing_stock
             WHERE COALESCE(bypass_warehouse, 0) = 0
             ORDER BY departure_date ASC, id ASC`,
            [],
            (outErr, outgoingRows) => {
              if (outErr) return reject(outErr);
              resolve([incomingRows || [], outgoingRows || []]);
            }
          );
        }
      );
    }).finally(() => {
      incomingOutgoingInflight = null;
    });
  }

  incomingOutgoingInflight.then(
    ([incomingRows, outgoingRows]) => callback(null, incomingRows, outgoingRows),
    (err) => callback(err)
  );
};

const getRemainingLots = (callback) => {
  if (!remainingLotsInflight) {
    remainingLotsInflight = new Promise((resolve, reject) => {
      loadIncomingAndOutgoing((err, incomingRows, outgoingRows) => {
        if (err) return reject(err);
        try {
          resolve(withRemainingStock(incomingRows || [], outgoingRows || []));
        } catch (computeErr) {
          reject(computeErr);
        }
      });
    }).finally(() => {
      remainingLotsInflight = null;
    });
  }

  remainingLotsInflight.then(
    (rows) => callback(null, rows),
    (err) => callback(err)
  );
};

const pushLotUpdate = (updates, lot, weight, jumlahKarung) => {
  updates.push({
    id: lot.id,
    weight: Math.round(Math.max(0, weight) * 1000) / 1000,
    jumlah_karung: Math.max(0, Math.round(jumlahKarung)),
    price_per_kg: toNumber(lot.price_per_kg)
  });
};

/**
 * Restore incoming weights reduced by legacy potong-stok.
 * Product-level: original ≈ current_remaining + sold (only when clearly damaged).
 */
const restoreIncomingWeightsFromOutgoing = (callback) => {
  loadIncomingAndOutgoing((err, incomingRows, outgoingRows) => {
    if (err) return callback(err);

    const soldByProduct = buildSoldByProduct(outgoingRows);
    const groups = groupIncomingLotsByProduct(incomingRows);
    const updates = [];
    const touchedProducts = [];

    groups.forEach((lots, product) => {
      const sold = soldByProduct.get(product) || { weight: 0, karung: 0 };
      if (sold.weight < 0.0001 && sold.karung < 0.0001) return;

      const currentWeight = lots.reduce((sum, lot) => sum + toNumber(lot.weight), 0);
      const currentKarung = lots.reduce((sum, lot) => sum + toNumber(lot.jumlah_karung), 0);
      const zeroLots = lots.filter((lot) => toNumber(lot.weight) <= 0.0001);
      const nonzeroLots = lots.filter((lot) => toNumber(lot.weight) > 0.0001);

      // Only repair damaged data: zeroed lots after sales, or masuk < keluar (rekap minus)
      const needsRestore = zeroLots.length > 0 || currentWeight + 0.0001 < sold.weight;
      if (!needsRestore) return;

      const targetWeight = currentWeight + sold.weight;
      const targetKarung = currentKarung + sold.karung;
      touchedProducts.push(product);

      if (lots.length === 1) {
        pushLotUpdate(updates, lots[0], targetWeight, targetKarung);
        return;
      }

      if (zeroLots.length > 0) {
        // Keep remaining lots as-is; put reconstructed sold mass onto zeroed lots (FIFO victims)
        const nonzeroWeight = nonzeroLots.reduce((sum, lot) => sum + toNumber(lot.weight), 0);
        const nonzeroKarung = nonzeroLots.reduce((sum, lot) => sum + toNumber(lot.jumlah_karung), 0);
        const restoreWeight = Math.max(0, targetWeight - nonzeroWeight);
        const restoreKarung = Math.max(0, targetKarung - nonzeroKarung);

        nonzeroLots.forEach((lot) => {
          pushLotUpdate(updates, lot, toNumber(lot.weight), toNumber(lot.jumlah_karung));
        });

        const weightEach = restoreWeight / zeroLots.length;
        const karungBase = Math.floor(restoreKarung / zeroLots.length);
        let karungRemainder = Math.round(restoreKarung) - karungBase * zeroLots.length;
        zeroLots.forEach((lot) => {
          const extra = karungRemainder > 0 ? 1 : 0;
          if (karungRemainder > 0) karungRemainder -= 1;
          pushLotUpdate(updates, lot, weightEach, karungBase + extra);
        });
        return;
      }

      // All lots still > 0 but masuk < keluar: add sold back proportionally
      lots.forEach((lot) => {
        const share = currentWeight > 0 ? toNumber(lot.weight) / currentWeight : 1 / lots.length;
        const karungShare = currentKarung > 0
          ? toNumber(lot.jumlah_karung) / currentKarung
          : 1 / lots.length;
        pushLotUpdate(
          updates,
          lot,
          toNumber(lot.weight) + sold.weight * share,
          toNumber(lot.jumlah_karung) + sold.karung * karungShare
        );
      });
    });

    // Deduplicate by id (keep last)
    const byId = new Map();
    updates.forEach((item) => byId.set(item.id, item));
    const uniqueUpdates = Array.from(byId.values())
      .filter((item) => {
        const original = (incomingRows || []).find((row) => row.id === item.id);
        if (!original) return true;
        return (
          Math.abs(toNumber(original.weight) - item.weight) > 0.0001 ||
          Math.round(toNumber(original.jumlah_karung)) !== item.jumlah_karung
        );
      });

    if (uniqueUpdates.length === 0) {
      return callback(null, {
        updated: 0,
        products: touchedProducts,
        message: 'Tidak ada lot yang perlu dipulihkan'
      });
    }

    let index = 0;
    let updated = 0;
    let errors = 0;

    const next = () => {
      if (index >= uniqueUpdates.length) {
        return callback(errors > 0 ? new Error(`${errors} error saat restore`) : null, {
          updated,
          attempted: uniqueUpdates.length,
          products: touchedProducts
        });
      }
      const item = uniqueUpdates[index++];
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

const fetchLotsWithRemainingForProduct = (productName, supplierCodes, callback, options = {}) => {
  const normalizedCodes = [...new Set((supplierCodes || []).map(normalizeCode).filter(Boolean))];
  const incomingIds = [...new Set(
    (options.incomingStockIds || [])
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id) && id > 0)
  )];
  const arrivalDates = [...new Set(
    (options.arrivalDates || [])
      .map((d) => String(d || '').slice(0, 10))
      .filter(Boolean)
  )];
  const product = String(productName || '').trim();
  if (!product) {
    return callback(new Error('Nama produk wajib diisi'));
  }

  db.all(
    `SELECT id, code, goods_name, weight, jumlah_karung, price_per_kg, arrival_date, created_at,
            is_return_goods, return_type, supplier_name
     FROM incoming_stock
     WHERE COALESCE(return_type, '') != 'supplier'
       AND UPPER(TRIM(goods_name)) = UPPER(TRIM(?))
     ORDER BY arrival_date ASC, id ASC`,
    [product],
    (inErr, incomingRows) => {
      if (inErr) return callback(inErr);

      db.all(
        `SELECT product_name, supplier_code, weight, quantity, lot_cuts
         FROM outgoing_stock
         WHERE UPPER(TRIM(product_name)) = UPPER(TRIM(?))
           AND COALESCE(bypass_warehouse, 0) = 0`,
        [product],
        (outErr, outgoingRows) => {
          if (outErr) return callback(outErr);

          let lots = withRemainingStock(incomingRows || [], outgoingRows || [])
            .filter((lot) => isRegularIncomingLot(lot));

          if (normalizedCodes.length > 0) {
            lots = lots.filter((lot) =>
              normalizedCodes.some((code) => codesMatch(lot.code, code))
            );
          }

          // Batasi ke lot spesifik (kode sama beda tanggal masuk tidak ikut)
          if (incomingIds.length > 0) {
            lots = lots.filter((lot) => incomingIds.includes(Number(lot.id)));
          } else if (arrivalDates.length > 0) {
            lots = lots.filter((lot) =>
              arrivalDates.includes(String(lot.arrival_date || '').slice(0, 10))
            );
          }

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

/**
 * Sisa kg jual untuk produk (opsional filter kode).
 * excludeOutgoingIds: saat edit, sisa ditambah berat baris yang sedang diubah.
 */
const getProductAvailableWeight = (productName, supplierCodes, excludeOutgoingIds, callback) => {
  const codes = Array.isArray(supplierCodes) ? supplierCodes : [];
  const excludeIds = [...new Set(
    (excludeOutgoingIds || [])
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id) && id > 0)
  )];

  fetchLotsWithRemainingForProduct(productName, codes, (err, forCut) => {
    if (err) return callback(err);
    let available = (forCut || []).reduce((sum, lot) => sum + toNumber(lot.weight), 0);

    if (excludeIds.length === 0) {
      return callback(null, Math.round(available * 1000) / 1000);
    }

    db.all(
      `SELECT weight, product_name, supplier_code
       FROM outgoing_stock
       WHERE id IN (${excludeIds.map(() => '?').join(',')})
         AND COALESCE(bypass_warehouse, 0) = 0`,
      excludeIds,
      (outErr, rows) => {
        if (outErr) return callback(outErr);
        (rows || []).forEach((row) => {
          if (normalizeName(row.product_name) !== normalizeName(productName)) return;
          if (codes.length > 0) {
            const rowCodes = parseSupplierCodes(row.supplier_code);
            const overlap = rowCodes.some((c) => codes.some((want) => codesMatch(c, want)));
            if (rowCodes.length > 0 && !overlap) return;
          }
          available += toNumber(row.weight);
        });
        callback(null, Math.round(available * 1000) / 1000);
      }
    );
  });
};

/**
 * Gabung lot duplikat untuk UI Catat Barang Keluar.
 * Kunci = kode + tanggal masuk (YYYY-MM-DD).
 * - AGS-20 Juli dan AGS-20 Agustus tetap terpisah
 * - 2 baris identik (kode + tgl sama, mis. double input STOK AWAL) digabung
 */
const aggregateStockInfoByCode = (stockInfoRows) => {
  const groups = new Map();

  (stockInfoRows || []).forEach((row) => {
    const code = normalizeCode(row.supplier_code || row.code || '');
    const arrival = String(row.arrival_date || '').slice(0, 10);
    const key = code
      ? `${code}|${arrival || 'NO-DATE'}`
      : `ID:${row.incoming_stock_id || row.id || ''}`;
    const weight = toNumber(row.weight);
    const karung = toNumber(row.jumlah_karung);
    const buyPrice = toNumber(row.buy_price ?? row.price_per_kg);
    const originalWeight = toNumber(row.original_weight ?? row.weight);
    const originalKarung = toNumber(row.original_jumlah_karung ?? row.jumlah_karung);
    const incomingId = Number(row.incoming_stock_id || row.id) || 0;

    if (!groups.has(key)) {
      groups.set(key, {
        incoming_stock_id: incomingId,
        incoming_stock_ids: incomingId > 0 ? [incomingId] : [],
        supplier_code: row.supplier_code || row.code || '',
        display_code: row.display_code || row.supplier_code || row.code || '',
        supplier_name: row.supplier_name || '',
        goods_name: row.goods_name || '',
        arrival_date: arrival,
        is_return_goods: Boolean(row.is_return_goods),
        return_origin: row.return_origin || '',
        weight: 0,
        jumlah_karung: 0,
        original_weight: 0,
        original_jumlah_karung: 0,
        buy_price: 0,
        _value: 0,
        lot_count: 0,
      });
    }

    const g = groups.get(key);
    g.weight += weight;
    g.jumlah_karung += karung;
    g.original_weight += originalWeight;
    g.original_jumlah_karung += originalKarung;
    g._value += weight * buyPrice;
    g.lot_count += 1;
    if (incomingId > 0 && !g.incoming_stock_ids.includes(incomingId)) {
      g.incoming_stock_ids.push(incomingId);
    }
    if (!g.supplier_name && row.supplier_name) g.supplier_name = row.supplier_name;
    if (!g.goods_name && row.goods_name) g.goods_name = row.goods_name;
    if (!g.arrival_date && arrival) g.arrival_date = arrival;
    if (!g.incoming_stock_id && incomingId > 0) g.incoming_stock_id = incomingId;
    if (row.is_return_goods) g.is_return_goods = true;
    if (row.return_origin) g.return_origin = row.return_origin;
    if (row.display_code) g.display_code = row.display_code;
  });

  return Array.from(groups.values())
    .map((g) => {
      const buy_price = g.weight > 0.0001 ? Math.round((g._value / g.weight) * 1000) / 1000 : 0;
      return {
        incoming_stock_id: g.incoming_stock_id,
        incoming_stock_ids: g.incoming_stock_ids,
        supplier_code: g.supplier_code,
        display_code: g.display_code || g.supplier_code,
        supplier_name: g.supplier_name,
        goods_name: g.goods_name,
        arrival_date: g.arrival_date,
        is_return_goods: Boolean(g.is_return_goods),
        return_origin: g.return_origin || '',
        weight: Math.round(g.weight * 1000) / 1000,
        jumlah_karung: Math.max(0, Math.round(g.jumlah_karung)),
        original_weight: Math.round(g.original_weight * 1000) / 1000,
        original_jumlah_karung: Math.max(0, Math.round(g.original_jumlah_karung)),
        buy_price,
        lot_count: g.lot_count,
      };
    })
    .sort((a, b) => {
      // Retur gudang di atas agar mudah ditemukan
      if (Boolean(a.is_return_goods) !== Boolean(b.is_return_goods)) {
        return a.is_return_goods ? -1 : 1;
      }
      const dateCmp = String(a.arrival_date || '').localeCompare(String(b.arrival_date || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(a.display_code || a.supplier_code || '').localeCompare(
        String(b.display_code || b.supplier_code || '')
      );
    });
};

/** Marker transaksi koreksi "setel jenis ke 0" (fisik habis). */
const ZERO_RESET_CUSTOMER = 'KOREKSI SETEL NOL';
const ZERO_RESET_SUPPLIER = 'KOREKSI SETEL NOL';
const ZERO_RESET_ACCOUNT = 'KOREKSI STOK';
const ZERO_RESET_INFO = 'Koreksi stok: setel jenis ke 0 (fisik habis). Tanpa jurnal.';

const isZeroResetCustomer = (name) =>
  String(name || '').trim().toUpperCase() === ZERO_RESET_CUSTOMER;

/**
 * Sisa buku per jenis: masuk (bukan retur supplier) − keluar (bukan bypass).
 * Boleh negatif (rekap minus).
 */
const getProductBookBalance = (productName, callback) => {
  const name = String(productName || '').trim();
  if (!name) {
    return callback(new Error('Nama jenis barang wajib diisi'));
  }

  db.get(
    `SELECT
       COALESCE(SUM(weight), 0) AS total_in,
       MIN(goods_name) AS sample_name
     FROM incoming_stock
     WHERE UPPER(TRIM(goods_name)) = UPPER(TRIM(?))
       AND COALESCE(is_return_goods, 0) = 0
       AND COALESCE(return_type, '') != 'supplier'`,
    [name],
    (inErr, inRow) => {
      if (inErr) return callback(inErr);

      db.get(
        `SELECT COALESCE(SUM(weight), 0) AS total_out
         FROM outgoing_stock
         WHERE UPPER(TRIM(product_name)) = UPPER(TRIM(?))
           AND COALESCE(bypass_warehouse, 0) = 0`,
        [name],
        (outErr, outRow) => {
          if (outErr) return callback(outErr);

          const totalIn = toNumber(inRow && inRow.total_in);
          const totalOut = toNumber(outRow && outRow.total_out);
          const remaining = Math.round((totalIn - totalOut) * 1000) / 1000;
          const canonicalName = String((inRow && inRow.sample_name) || name).trim() || name;

          callback(null, {
            product_name: canonicalName,
            total_in: totalIn,
            total_out: totalOut,
            remaining,
          });
        }
      );
    }
  );
};

/**
 * Alokasi potong kg + karung FIFO per lot.
 * Pembagian proporsional bisa gagal meski total stok cukup
 * (sisa kg/karung tidak muat di lot terakhir setelah pembulatan).
 */
const allocateStockCuts = (stocks, cutWeight, cutKarung) => {
  const lots = Array.isArray(stocks) ? stocks : [];
  const wantWeight = Math.max(0, toNumber(cutWeight));
  const wantKarung = Math.max(0, Math.round(toNumber(cutKarung)));
  const totalAvailWeight = lots.reduce((sum, row) => sum + toNumber(row.weight), 0);
  const totalAvailKarung = lots.reduce((sum, row) => sum + Math.max(0, Math.round(toNumber(row.jumlah_karung))), 0);
  const hasKarungStock = totalAvailKarung > 0;

  if (wantWeight > totalAvailWeight + 0.0001) {
    throw new Error(`Berat melebihi stok tersedia (${roundKg(totalAvailWeight)} kg)`);
  }
  if (hasKarungStock && wantKarung > totalAvailKarung) {
    throw new Error(`Jumlah karung melebihi stok tersedia (${totalAvailKarung} karung)`);
  }

  const allocations = [];
  let remainingWeight = wantWeight;
  let remainingKarung = hasKarungStock ? wantKarung : 0;

  lots.forEach((stock) => {
    if (remainingWeight <= 0.0001 && remainingKarung <= 0) return;

    const stockWeight = toNumber(stock.weight);
    const stockKarung = Math.max(0, Math.round(toNumber(stock.jumlah_karung)));
    const weightToCut = Math.min(remainingWeight, stockWeight);
    const karungToCut = hasKarungStock ? Math.min(remainingKarung, stockKarung) : 0;

    if (weightToCut > 0.0001 || karungToCut > 0) {
      allocations.push({
        id: stock.id,
        code: stock.code,
        cutWeight: roundKg(weightToCut),
        cutKarung: karungToCut,
        pricePerKg: toNumber(stock.price_per_kg)
      });
      remainingWeight = roundKg(remainingWeight - weightToCut);
      remainingKarung -= karungToCut;
    }
  });

  if (remainingWeight > 0.0001 || (hasKarungStock && remainingKarung > 0)) {
    throw new Error(
      `Gagal mengalokasikan pemotongan stok (sisa ${roundKg(remainingWeight)} kg / ${remainingKarung} karung dari permintaan ${roundKg(wantWeight)} kg / ${wantKarung} karung)`
    );
  }

  return allocations;
};

module.exports = {
  normalizeCode,
  normalizeName,
  baseCode,
  codesMatch,
  codesMatchStrict,
  parseSupplierCodes,
  parseLotCuts,
  stringifyLotCuts,
  productCodeKey,
  isRegularIncomingLot,
  buildSoldByProductCode,
  buildSoldByProduct,
  applySoldFifoToLots,
  withRemainingStock,
  restoreIncomingWeightsFromOutgoing,
  fetchLotsWithRemainingForProduct,
  loadIncomingAndOutgoing,
  getRemainingLots,
  aggregateStockInfoByCode,
  getProductAvailableWeight,
  getProductBookBalance,
  allocateStockCuts,
  isZeroResetCustomer,
  formatReturnDisplayCode,
  isReturnIncomingLot,
  ZERO_RESET_CUSTOMER,
  ZERO_RESET_SUPPLIER,
  ZERO_RESET_ACCOUNT,
  ZERO_RESET_INFO,
};
