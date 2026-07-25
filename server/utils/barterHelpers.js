const db = require('../database/db');
const { parseLocalDate } = require('./dateUtils');

const settlementFromSelisih = (selisih) => {
  const s = Number(selisih) || 0;
  if (s > 0) return 'customer_pays';
  if (s < 0) return 'we_pay';
  return 'even';
};

/** Tagihan customer: hanya selisih positif. */
const customerBillableAmount = (selisih) => Math.max(0, Number(selisih) || 0);

/** Tagihan supplier (hutang ke customer): hanya |selisih| saat kita bayar. */
const supplierBillableAmount = (selisih) => Math.max(0, -(Number(selisih) || 0));

const generateBarterCode = (barterDate, callback) => {
  const datePart = String(barterDate || '')
    .replace(/-/g, '')
    .slice(0, 8);
  const prefix = `BRT-${datePart || 'XXXXXXXX'}-`;
  db.get(
    `SELECT barter_code FROM barter_transactions
     WHERE barter_code LIKE ?
     ORDER BY barter_code DESC LIMIT 1`,
    [`${prefix}%`],
    (err, row) => {
      if (err) return callback(err);
      let seq = 1;
      if (row?.barter_code) {
        const parts = String(row.barter_code).split('-');
        const last = parseInt(parts[parts.length - 1], 10);
        if (Number.isFinite(last)) seq = last + 1;
      }
      callback(null, `${prefix}${String(seq).padStart(3, '0')}`);
    }
  );
};

const addStockQuantity = (goods_name, weight, dateStr, userId, callback) => {
  const { year, month } = parseLocalDate(dateStr);
  const qty = Number(weight) || 0;
  db.get(
    'SELECT id, quantity FROM stock WHERE goods_name = ? AND month = ? AND year = ?',
    [goods_name, month, year],
    (err, existing) => {
      if (err) return callback(err);
      if (existing) {
        db.run(
          'UPDATE stock SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [(Number(existing.quantity) || 0) + qty, existing.id],
          (updateErr) => callback(updateErr || null)
        );
      } else {
        db.run(
          'INSERT INTO stock (goods_name, quantity, unit, month, year, created_by, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [goods_name, qty, 'kg', month, year, userId || 1, 'barter'],
          (insertErr) => callback(insertErr || null)
        );
      }
    }
  );
};

const subtractStockQuantity = (goods_name, weight, dateStr, callback) => {
  const { year, month } = parseLocalDate(dateStr);
  const qty = Number(weight) || 0;
  db.get(
    'SELECT id, quantity FROM stock WHERE goods_name = ? AND month = ? AND year = ?',
    [goods_name, month, year],
    (err, existing) => {
      if (err) return callback(err);
      if (!existing) {
        console.warn(`Barter stock: no stock row for ${goods_name} ${month}/${year}`);
        return callback(null);
      }
      db.run(
        'UPDATE stock SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [Math.max(0, (Number(existing.quantity) || 0) - qty), existing.id],
        (updateErr) => callback(updateErr || null)
      );
    }
  );
};

const getBarterByNotaOut = (customerName, departureDate, accountName, callback) => {
  db.get(
    `SELECT bt.*
     FROM outgoing_stock o
     INNER JOIN barter_transactions bt ON bt.id = o.barter_id
     WHERE o.customer_name = ? AND o.departure_date = ? AND o.account_name = ?
       AND o.barter_id IS NOT NULL
     LIMIT 1`,
    [customerName, departureDate, accountName],
    callback
  );
};

const getBarterByNotaIn = (supplierName, arrivalDate, callback) => {
  db.get(
    `SELECT bt.*
     FROM incoming_stock i
     INNER JOIN barter_transactions bt ON bt.id = i.barter_id
     WHERE i.supplier_name = ? AND i.arrival_date = ?
       AND i.barter_id IS NOT NULL
     LIMIT 1`,
    [supplierName, arrivalDate],
    callback
  );
};

module.exports = {
  settlementFromSelisih,
  customerBillableAmount,
  supplierBillableAmount,
  generateBarterCode,
  addStockQuantity,
  subtractStockQuantity,
  getBarterByNotaOut,
  getBarterByNotaIn,
};
