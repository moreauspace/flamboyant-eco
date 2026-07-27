const db = require('../database/db');
const { ready, dbGet, dbAll, dbRun, round3 } = require('./accountingJournal');

const round6 = (n) => Math.round((Number(n) || 0) * 1e6) / 1e6;

async function getValuation(productName) {
  await ready();
  return dbGet('SELECT * FROM inventory_valuation WHERE product_name = ?', [String(productName)]);
}

async function listValuation() {
  await ready();
  return dbAll('SELECT * FROM inventory_valuation ORDER BY product_name');
}

async function upsertValuation(productName, quantity, totalValue) {
  const qty = round3(quantity);
  const val = round3(totalValue);
  const avg = qty > 0 ? round6(val / qty) : 0;
  const isMySql = db.adapterInfo?.type === 'mysql';
  const sql = isMySql
    ? `INSERT INTO inventory_valuation (product_name, quantity, total_value, avg_cost, updated_at)
       VALUES (?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE quantity = VALUES(quantity), total_value = VALUES(total_value),
                               avg_cost = VALUES(avg_cost), updated_at = NOW()`
    : `INSERT INTO inventory_valuation (product_name, quantity, total_value, avg_cost, updated_at)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(product_name) DO UPDATE SET quantity = excluded.quantity,
         total_value = excluded.total_value, avg_cost = excluded.avg_cost,
         updated_at = CURRENT_TIMESTAMP`;
  await dbRun(sql, [String(productName), qty, val, avg]);
  return { product_name: productName, quantity: qty, total_value: val, avg_cost: avg };
}

async function recordMovement({ productName, direction, quantity, unitCost, value, sourceType, sourceKey, date }) {
  await dbRun(
    `INSERT INTO inventory_cost_movements
       (product_name, direction, quantity, unit_cost, value, source_type, source_key, movement_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(productName),
      direction,
      round3(quantity),
      round6(unitCost),
      round3(value),
      sourceType || null,
      sourceKey || null,
      String(date).slice(0, 10),
    ]
  );
}

async function movementExists(sourceType, sourceKey) {
  if (!sourceType || !sourceKey) return false;
  const row = await dbGet(
    'SELECT id FROM inventory_cost_movements WHERE source_type = ? AND source_key = ?',
    [sourceType, sourceKey]
  );
  return Boolean(row);
}

/**
 * Barang masuk: perbarui biaya rata-rata tertimbang bergerak.
 * (nilai lama + nilai masuk) / (qty lama + qty masuk)
 * Idempotent via sourceKey.
 */
async function receiveInventory({ productName, quantity, value, date, sourceType, sourceKey }) {
  await ready();
  const qty = round3(quantity);
  if (qty <= 0) return { skipped: true, reason: 'qty<=0' };
  if (await movementExists(sourceType, sourceKey)) return { skipped: true, reason: 'exists' };

  const current = await getValuation(productName);
  const oldQty = current ? Number(current.quantity) : 0;
  const oldVal = current ? Number(current.total_value) : 0;
  const inVal = round3(value);
  const newQty = round3(oldQty + qty);
  const newVal = round3(oldVal + inVal);

  await upsertValuation(productName, newQty, newVal);
  await recordMovement({
    productName,
    direction: 'in',
    quantity: qty,
    unitCost: qty > 0 ? inVal / qty : 0,
    value: inVal,
    sourceType,
    sourceKey,
    date,
  });
  return { skipped: false, avg_cost: newQty > 0 ? round6(newVal / newQty) : 0, quantity: newQty };
}

/**
 * Barang keluar: pakai biaya rata-rata saat ini untuk hitung HPP.
 * Idempotent via sourceKey. Returns { cogs, unit_cost }.
 */
async function issueInventory({ productName, quantity, date, sourceType, sourceKey }) {
  await ready();
  const qty = round3(quantity);
  if (qty <= 0) return { skipped: true, cogs: 0, unit_cost: 0, reason: 'qty<=0' };
  if (await movementExists(sourceType, sourceKey)) {
    const mv = await dbGet(
      'SELECT unit_cost, value FROM inventory_cost_movements WHERE source_type = ? AND source_key = ?',
      [sourceType, sourceKey]
    );
    return { skipped: true, cogs: Number(mv?.value) || 0, unit_cost: Number(mv?.unit_cost) || 0 };
  }

  const current = await getValuation(productName);
  const avg = current ? Number(current.avg_cost) : 0;
  const oldQty = current ? Number(current.quantity) : 0;
  const oldVal = current ? Number(current.total_value) : 0;
  const cogs = round3(avg * qty);
  const newQty = round3(oldQty - qty);
  const newVal = round3(oldVal - cogs);

  await upsertValuation(productName, newQty, newVal < 0 ? 0 : newVal);
  await recordMovement({
    productName,
    direction: 'out',
    quantity: qty,
    unitCost: avg,
    value: cogs,
    sourceType,
    sourceKey,
    date,
  });
  return { skipped: false, cogs, unit_cost: avg, quantity: newQty };
}

/** Set saldo awal persediaan (dipakai Jurnal Pembukaan). */
async function setOpeningInventory({ productName, quantity, value, date, sourceKey }) {
  await ready();
  const qty = round3(quantity);
  const val = round3(value);
  await upsertValuation(productName, qty, val);
  // clear previous opening movement for this product to allow re-run
  await dbRun(
    "DELETE FROM inventory_cost_movements WHERE source_type = 'opening' AND source_key = ?",
    [sourceKey || `opening_${productName}`]
  );
  if (qty > 0) {
    await recordMovement({
      productName,
      direction: 'in',
      quantity: qty,
      unitCost: qty > 0 ? val / qty : 0,
      value: val,
      sourceType: 'opening',
      sourceKey: sourceKey || `opening_${productName}`,
      date: date || new Date().toISOString().slice(0, 10),
    });
  }
  return { product_name: productName, quantity: qty, total_value: val };
}

/**
 * Batalkan efek movement berdasarkan source_key (dipakai saat transaksi dihapus).
 * 'in'  dihapus  -> kurangi qty & value
 * 'out' dihapus  -> tambahkan qty & value pada unit_cost tercatat
 */
async function removeMovementsBySource(sourceType, sourceKey) {
  await ready();
  const movements = await dbAll(
    'SELECT * FROM inventory_cost_movements WHERE source_type = ? AND source_key = ?',
    [sourceType, sourceKey]
  );
  for (const mv of movements) {
    const current = await getValuation(mv.product_name);
    const oldQty = current ? Number(current.quantity) : 0;
    const oldVal = current ? Number(current.total_value) : 0;
    let newQty = oldQty;
    let newVal = oldVal;
    if (mv.direction === 'in') {
      newQty = round3(oldQty - Number(mv.quantity));
      newVal = round3(oldVal - Number(mv.value));
    } else {
      newQty = round3(oldQty + Number(mv.quantity));
      newVal = round3(oldVal + Number(mv.value));
    }
    await upsertValuation(mv.product_name, newQty < 0 ? 0 : newQty, newVal < 0 ? 0 : newVal);
  }
  await dbRun('DELETE FROM inventory_cost_movements WHERE source_type = ? AND source_key = ?', [
    sourceType,
    sourceKey,
  ]);
  return { removed: movements.length };
}

module.exports = {
  round6,
  getValuation,
  listValuation,
  upsertValuation,
  receiveInventory,
  issueInventory,
  setOpeningInventory,
  removeMovementsBySource,
  movementExists,
};
