/**
 * Snapshot operasional untuk Neraca (Kas, Bank, UM, Persediaan, Stok Retur Pabrik).
 */
const db = require('../database/db');
const { toNumber } = require('./numberFormat');
const {
  getAccountBalanceAsOf,
  getOperationalAccount,
} = require('./moneyMutation');

const round0 = (n) => Math.round(Number(n) || 0);

const promisify = (fn) =>
  (...args) =>
    new Promise((resolve, reject) => {
      fn(...args, (err, result) => (err ? reject(err) : resolve(result)));
    });

const getBalanceAsOfP = promisify(getAccountBalanceAsOf);
const getOperationalAccountP = promisify(getOperationalAccount);

const dbGet = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });

const dbAll = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });

async function getKasBankAsOf(asOfDate) {
  const [kasAcc, bankAcc] = await Promise.all([
    getOperationalAccountP('kas'),
    getOperationalAccountP('bank'),
  ]);
  const [kasBal, bankBal] = await Promise.all([
    kasAcc ? getBalanceAsOfP(kasAcc.id, asOfDate) : Promise.resolve({ balance: 0 }),
    bankAcc ? getBalanceAsOfP(bankAcc.id, asOfDate) : Promise.resolve({ balance: 0 }),
  ]);
  return {
    kas: round0(kasBal.balance),
    bank: round0(bankBal.balance),
    meta: {
      kas_account_id: kasAcc?.id || null,
      kas_account_name: kasAcc?.name || null,
      bank_account_id: bankAcc?.id || null,
      bank_account_name: bankAcc?.name || null,
    },
  };
}

/** Total sisa DP (uang muka) ke supplier s/d tanggal. */
async function getUmGilinganAsOf(asOfDate) {
  const date = String(asOfDate || '').slice(0, 10);
  const dateFilterDp = date ? ' AND payment_date <= ?' : '';
  const dateFilterNota = date ? ' AND arrival_date <= ?' : '';
  const dpParams = date ? [date] : [];
  const notaParams = date ? [date] : [];

  const rows = await dbAll(
    `SELECT lp.supplier_name,
            COALESCE(SUM(i.used), 0) as total_used,
            lp.latest_amount
     FROM (
       SELECT supplier_name,
              COALESCE(SUM(amount), 0) as latest_amount,
              MAX(payment_date) as latest_payment_date
       FROM supplier_dp
       WHERE (supplier_name, payment_date) IN (
         SELECT supplier_name, MAX(payment_date)
         FROM supplier_dp
         WHERE 1=1${dateFilterDp}
         GROUP BY supplier_name
       )
       GROUP BY supplier_name
     ) lp
     LEFT JOIN (
       SELECT supplier_name, arrival_date,
              CASE
                WHEN (MAX(COALESCE(dp_awal, 0)) - MAX(COALESCE(sisa_dp, 0))) > 0
                THEN MAX(COALESCE(dp_awal, 0)) - MAX(COALESCE(sisa_dp, 0))
                WHEN MAX(COALESCE(dp_awal, 0)) > 0
                  AND SUM(CASE WHEN is_return_goods = 0 THEN COALESCE(total_price, 0) ELSE 0 END) > 0
                THEN LEAST(
                  MAX(COALESCE(dp_awal, 0)),
                  SUM(CASE WHEN is_return_goods = 0 THEN COALESCE(total_price, 0) ELSE 0 END)
                )
                ELSE 0
              END as used
       FROM incoming_stock
       WHERE 1=1${dateFilterNota}
       GROUP BY supplier_name, arrival_date
     ) i ON i.supplier_name = lp.supplier_name AND i.arrival_date >= lp.latest_payment_date
     GROUP BY lp.supplier_name, lp.latest_amount`,
    [...dpParams, ...notaParams]
  );

  let total = 0;
  rows.forEach((row) => {
    const latest = Number(row.latest_amount) || 0;
    const used = Number(row.total_used) || 0;
    total += Math.max(0, latest - used);
  });
  return round0(total);
}

/** Nilai persediaan gudang = qty netto × harga rata-rata masuk (s/d tanggal). */
async function getPersediaanAsOf(asOfDate) {
  const date = String(asOfDate || '').slice(0, 10);
  const inParams = date ? [date] : [];
  const outParams = date ? [date] : [];
  const inDate = date ? ' AND arrival_date <= ?' : '';
  const outDate = date ? ' AND departure_date <= ?' : '';

  const [incomingRows, outgoingRows, priceRows] = await Promise.all([
    dbAll(
      `SELECT goods_name,
              SUM(weight) as total_quantity,
              SUM(weight * COALESCE(price_per_kg, 0)) as weighted_price_sum
       FROM incoming_stock
       WHERE is_return_goods = 0
         AND COALESCE(return_type, '') != 'supplier'
         ${inDate}
       GROUP BY goods_name`,
      inParams
    ),
    dbAll(
      `SELECT product_name as goods_name, SUM(weight) as total_quantity
       FROM outgoing_stock
       WHERE COALESCE(bypass_warehouse, 0) = 0
         ${outDate}
       GROUP BY product_name`,
      outParams
    ),
    dbAll(
      `SELECT name, COALESCE(latest_price, 0) as latest_price
       FROM product_types`,
      []
    ).catch(() => []),
  ]);

  const priceMap = new Map();
  (priceRows || []).forEach((p) => {
    priceMap.set(String(p.name || '').trim().toUpperCase(), toNumber(p.latest_price));
  });

  const stockMap = new Map();
  incomingRows.forEach((item) => {
    const qty = toNumber(item.total_quantity);
    const weighted = toNumber(item.weighted_price_sum);
    stockMap.set(item.goods_name, {
      qty,
      avgPrice: qty > 0 ? weighted / qty : 0,
    });
  });
  outgoingRows.forEach((item) => {
    const prev = stockMap.get(item.goods_name) || { qty: 0, avgPrice: 0 };
    prev.qty -= toNumber(item.total_quantity);
    stockMap.set(item.goods_name, prev);
  });

  let total = 0;
  stockMap.forEach((row, name) => {
    const netQty = Math.max(0, row.qty);
    if (netQty <= 0) return;
    const masterPrice = priceMap.get(String(name || '').trim().toUpperCase()) || 0;
    const price = masterPrice > 0 ? masterPrice : row.avgPrice;
    total += netQty * price;
  });
  return round0(total);
}

/** Nilai stok retur di pabrik (pending), diprorata dari available_kg. */
async function getStokReturPabrikAsOf(asOfDate) {
  const date = String(asOfDate || '').slice(0, 10);

  const rows = await dbAll(
    `SELECT o.*,
            COALESCE((
              SELECT SUM(d.weight) FROM outgoing_stock d
              WHERE d.source_factory_return_id = o.id
                ${date ? 'AND d.departure_date <= ?' : ''}
            ), 0) AS shipped_kg
     FROM outgoing_stock o
     WHERE o.retur_amount > 0
       AND o.tanda_terima_at IS NOT NULL
       AND COALESCE(o.bypass_warehouse, 0) = 0
       AND o.factory_return_taken_at IS NULL
       ${date ? 'AND o.tanda_terima_at <= ?' : ''}`,
    date ? [date, `${date} 23:59:59`] : []
  );

  let total = 0;
  rows.forEach((row) => {
    const weight = toNumber(row.weight);
    const receivedWeight = row.received_weight == null ? weight : toNumber(row.received_weight);
    const returKg = Math.max(0, weight - receivedWeight);
    const shippedKg = toNumber(row.shipped_kg);
    const availableKg = Math.max(0, returKg - shippedKg);
    if (availableKg <= 0.0005) return;
    const returAmount = toNumber(row.retur_amount);
    const buyPrice = toNumber(row.buy_price);
    if (returKg > 0 && returAmount > 0) {
      total += returAmount * (availableKg / returKg);
    } else if (buyPrice > 0) {
      total += availableKg * buyPrice;
    }
  });
  return round0(total);
}

async function getNeracaOperasionalSnapshot(asOfDate) {
  const date = String(asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const [kasBank, um_gilingan, persediaan, stok_retur_pabrik] = await Promise.all([
    getKasBankAsOf(date),
    getUmGilinganAsOf(date),
    getPersediaanAsOf(date),
    getStokReturPabrikAsOf(date),
  ]);

  return {
    as_of_date: date,
    kas: kasBank.kas,
    bank: kasBank.bank,
    um_gilingan,
    persediaan,
    stok_retur_pabrik,
    meta: kasBank.meta,
  };
}

module.exports = {
  getNeracaOperasionalSnapshot,
  getKasBankAsOf,
  getUmGilinganAsOf,
  getPersediaanAsOf,
  getStokReturPabrikAsOf,
};
