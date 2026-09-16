const db = require('../database/db');
const { ensureDemandForecastTables } = require('./demandForecastSchema');

const AUTO_NOTES = 'Auto dari stok keluar';

const EXCLUDED_CUSTOMERS = new Set(['MIX STOK', 'KOREKSI SETEL NOL']);
const EXCLUDED_ACCOUNTS = new Set(['MIX STOK', 'KOREKSI STOK']);

const isMySql = () => db.adapterInfo?.type === 'mysql';

const toMonthStart = (dateStr) => {
  const raw = String(dateStr || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  return `${raw.slice(0, 7)}-01`;
};

const nextMonthStart = (monthStart) => {
  const [y, m] = monthStart.split('-').map(Number);
  let ny = y;
  let nm = m + 1;
  if (nm > 12) {
    nm = 1;
    ny += 1;
  }
  return `${ny}-${String(nm).padStart(2, '0')}-01`;
};

const pairKey = (productName, monthStart) =>
  `${String(productName || '').trim().toUpperCase()}|${monthStart}`;

const upsertSql = () =>
  isMySql()
    ? `INSERT INTO demand_history (product_name, record_date, quantity, unit, notes)
       VALUES (?, ?, ?, 'ton', ?)
       ON DUPLICATE KEY UPDATE quantity = VALUES(quantity), unit = VALUES(unit), notes = VALUES(notes)`
    : `INSERT INTO demand_history (product_name, record_date, quantity, unit, notes)
       VALUES (?, ?, ?, 'ton', ?)
       ON CONFLICT(product_name, record_date)
       DO UPDATE SET quantity = excluded.quantity, unit = excluded.unit, notes = excluded.notes`;

/**
 * Hitung ulang demand bulanan dari total stok keluar nyata (kg → ton).
 * Tidak menghitung mix stok / koreksi setel nol.
 */
const rebuildDemandForProductMonth = (productName, dateStr, callback) => {
  const done = typeof callback === 'function' ? callback : () => {};
  const name = String(productName || '').trim();
  const monthStart = toMonthStart(dateStr);
  if (!name || !monthStart) return done(null);

  ensureDemandForecastTables((ensureErr) => {
    if (ensureErr) return done(ensureErr);

    const monthEnd = nextMonthStart(monthStart);
    const sql = `
      SELECT COALESCE(SUM(weight), 0) AS total_kg
      FROM outgoing_stock
      WHERE product_name = ?
        AND departure_date >= ?
        AND departure_date < ?
        AND weight > 0
        AND TRIM(UPPER(customer_name)) NOT IN ('MIX STOK', 'KOREKSI SETEL NOL')
        AND TRIM(UPPER(COALESCE(account_name, ''))) NOT IN ('MIX STOK', 'KOREKSI STOK')
    `;

    db.get(sql, [name, monthStart, monthEnd], (err, row) => {
      if (err) {
        console.error('Error aggregating outgoing for demand:', err);
        return done(err);
      }

      const totalKg = Number(row?.total_kg) || 0;
      const tons = Math.round((totalKg / 1000) * 1000) / 1000;

      if (tons <= 0) {
        db.get(
          'SELECT id, notes, quantity FROM demand_history WHERE product_name = ? AND record_date = ?',
          [name, monthStart],
          (findErr, existing) => {
            if (findErr) {
              console.error('Error reading demand_history before clear:', findErr);
              return done(findErr);
            }
            if (!existing) {
              return done(null, { product_name: name, record_date: monthStart, quantity: 0 });
            }
            // Jangan hapus baris import Excel / input manual jika stok keluar bulan itu kosong.
            if (String(existing.notes || '') !== AUTO_NOTES) {
              return done(null, {
                product_name: name,
                record_date: monthStart,
                quantity: Number(existing.quantity) || 0,
              });
            }
            db.run(
              'DELETE FROM demand_history WHERE product_name = ? AND record_date = ?',
              [name, monthStart],
              (delErr) => {
                if (delErr) {
                  console.error('Error clearing demand_history:', delErr);
                  return done(delErr);
                }
                done(null, { product_name: name, record_date: monthStart, quantity: 0 });
              }
            );
          }
        );
        return;
      }

      db.run(upsertSql(), [name, monthStart, tons, AUTO_NOTES], (upErr) => {
        if (upErr) {
          console.error('Error upserting demand_history from outgoing:', upErr);
          return done(upErr);
        }
        done(null, { product_name: name, record_date: monthStart, quantity: tons });
      });
    });
  });
};

/**
 * Rebuild beberapa pasangan produk+bulan (unik).
 * pairs: [{ product_name, departure_date }]
 */
const rebuildDemandForPairs = (pairs, callback) => {
  const done = typeof callback === 'function' ? callback : () => {};
  const unique = new Map();
  (pairs || []).forEach((p) => {
    const name = String(p?.product_name || '').trim();
    const monthStart = toMonthStart(p?.departure_date || p?.record_date);
    if (!name || !monthStart) return;
    unique.set(pairKey(name, monthStart), { product_name: name, departure_date: monthStart });
  });

  const list = Array.from(unique.values());
  if (list.length === 0) return done(null);

  let index = 0;
  const next = () => {
    if (index >= list.length) return done(null);
    const item = list[index++];
    rebuildDemandForProductMonth(item.product_name, item.departure_date, (err) => {
      if (err) console.error('Warning: demand sync failed:', err.message || err);
      next();
    });
  };
  next();
};

/** Setelah create/update/delete stok keluar — fire-and-forget aman. */
const syncDemandAfterOutgoingChange = (rowsOrRow) => {
  const rows = Array.isArray(rowsOrRow) ? rowsOrRow : [rowsOrRow];
  const pairs = rows
    .filter(Boolean)
    .filter((r) => {
      const customer = String(r.customer_name || '').trim().toUpperCase();
      const account = String(r.account_name || '').trim().toUpperCase();
      if (EXCLUDED_CUSTOMERS.has(customer) || EXCLUDED_ACCOUNTS.has(account)) return false;
      return true;
    })
    .map((r) => ({
      product_name: r.product_name,
      departure_date: r.departure_date,
    }));

  rebuildDemandForPairs(pairs, () => {});
};

/**
 * Backfill semua bulan dari outgoing_stock yang valid.
 * Dipanggil sekali saat server siap.
 */
const backfillDemandFromOutgoing = (callback) => {
  const done = typeof callback === 'function' ? callback : () => {};
  ensureDemandForecastTables((ensureErr) => {
    if (ensureErr) return done(ensureErr);

    const sql = isMySql()
      ? `SELECT product_name,
                DATE_FORMAT(departure_date, '%Y-%m-01') AS month_start
         FROM outgoing_stock
         WHERE weight > 0
           AND TRIM(UPPER(customer_name)) NOT IN ('MIX STOK', 'KOREKSI SETEL NOL')
           AND TRIM(UPPER(COALESCE(account_name, ''))) NOT IN ('MIX STOK', 'KOREKSI STOK')
         GROUP BY product_name, DATE_FORMAT(departure_date, '%Y-%m-01')`
      : `SELECT product_name,
                strftime('%Y-%m-01', departure_date) AS month_start
         FROM outgoing_stock
         WHERE weight > 0
           AND TRIM(UPPER(customer_name)) NOT IN ('MIX STOK', 'KOREKSI SETEL NOL')
           AND TRIM(UPPER(COALESCE(account_name, ''))) NOT IN ('MIX STOK', 'KOREKSI STOK')
         GROUP BY product_name, strftime('%Y-%m-01', departure_date)`;

    db.all(sql, [], (err, rows) => {
      if (err) {
        console.error('Error listing months for demand backfill:', err);
        return done(err);
      }
      const pairs = (rows || []).map((r) => ({
        product_name: r.product_name,
        departure_date: r.month_start,
      }));
      rebuildDemandForPairs(pairs, done);
    });
  });
};

module.exports = {
  AUTO_NOTES,
  toMonthStart,
  rebuildDemandForProductMonth,
  rebuildDemandForPairs,
  syncDemandAfterOutgoingChange,
  backfillDemandFromOutgoing,
};
