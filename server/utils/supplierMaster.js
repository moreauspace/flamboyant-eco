const db = require('../database/db');

const isDuplicateError = (err) =>
  Boolean(
    err?.message &&
      (err.message.includes('UNIQUE constraint failed') ||
        err.message.includes('Duplicate entry'))
  );

const isMysqlAdapter = () => {
  try {
    return db.adapterInfo?.type === 'mysql';
  } catch {
    return false;
  }
};

/** Izinkan nama supplier duplikat; kode supplier tetap unik. */
const ensureSuppliersSchema = (callback) => {
  if (isMysqlAdapter()) {
    db.run('ALTER TABLE suppliers DROP INDEX uq_suppliers_supplier_name', [], (err) => {
      if (
        err &&
        !/check that column|doesn't exist|Unknown key|Can't DROP/i.test(String(err.message || ''))
      ) {
        console.error('suppliers drop unique supplier_name:', err.message);
      }
      callback();
    });
    return;
  }

  db.get(`SELECT sql FROM sqlite_master WHERE type='table' AND name='suppliers'`, [], (err, row) => {
    if (err) return callback(err);
    if (!row) return callback(null);

    const tableSql = String(row.sql || '');
    if (!/supplier_name\s+TEXT\s+UNIQUE/i.test(tableSql)) {
      return callback(null);
    }

    db.serialize(() => {
      db.run('PRAGMA foreign_keys=OFF');
      db.run(
        `CREATE TABLE suppliers__name_dup (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          supplier_name TEXT NOT NULL,
          supplier_code TEXT UNIQUE,
          phone TEXT,
          address TEXT,
          account_owner TEXT,
          bank_name TEXT,
          account_number TEXT,
          information TEXT,
          created_by INTEGER NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (created_by) REFERENCES users(id)
        )`,
        (createErr) => {
          if (createErr) {
            db.run('PRAGMA foreign_keys=ON');
            return callback(createErr);
          }

          db.run('INSERT INTO suppliers__name_dup SELECT * FROM suppliers', [], (copyErr) => {
            if (copyErr) {
              db.run('DROP TABLE IF EXISTS suppliers__name_dup');
              db.run('PRAGMA foreign_keys=ON');
              return callback(copyErr);
            }

            db.run('DROP TABLE suppliers', [], (dropErr) => {
              if (dropErr) {
                db.run('PRAGMA foreign_keys=ON');
                return callback(dropErr);
              }

              db.run('ALTER TABLE suppliers__name_dup RENAME TO suppliers', [], (renameErr) => {
                db.run('PRAGMA foreign_keys=ON');
                if (!renameErr) {
                  console.log('✅ suppliers: nama boleh duplikat, kode tetap unik');
                }
                callback(renameErr);
              });
            });
          });
        }
      );
    });
  });
};

const checkSupplierCodeAvailable = (supplierCode, excludeId, callback) => {
  const code = String(supplierCode || '').trim();
  if (!code) {
    callback(null, false);
    return;
  }

  let sql = `SELECT id FROM suppliers
             WHERE TRIM(IFNULL(supplier_code, '')) <> ''
               AND UPPER(TRIM(supplier_code)) = UPPER(TRIM(?))`;
  const params = [code];
  if (excludeId != null && excludeId !== '') {
    sql += ' AND id <> ?';
    params.push(excludeId);
  }
  sql += ' LIMIT 1';

  db.get(sql, params, (err, row) => {
    if (err) return callback(err);
    callback(null, Boolean(row));
  });
};

module.exports = {
  ensureSuppliersSchema,
  checkSupplierCodeAvailable,
  isDuplicateError,
};
