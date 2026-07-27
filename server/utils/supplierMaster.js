const db = require('../database/db');

const normalizeSupplierCode = (value) => String(value || '').trim().toUpperCase();

const isDuplicateError = (err) =>
  Boolean(
    err?.message &&
      (err.message.includes('UNIQUE constraint failed') ||
        err.message.includes('Duplicate entry'))
  );

const duplicateSupplierErrorMessage = (err) => {
  const msg = String(err?.message || '');
  if (/supplier_name|uq_suppliers_supplier_name/i.test(msg)) {
    // Nama seharusnya sudah boleh duplikat; kalau masih kena constraint lama, beri pesan jelas.
    return 'Gagal menyimpan karena database masih memblokir nama supplier ganda. Restart server, lalu coba lagi.';
  }
  if (/supplier_code|uq_suppliers_supplier_code/i.test(msg)) {
    return 'Kode supplier sudah digunakan';
  }
  return 'Data supplier bentrok (duplikat)';
};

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
    const dropNameUniques = (done) => {
      db.all('SHOW INDEX FROM suppliers', [], (idxErr, indexes) => {
        if (idxErr) {
          return db.run('ALTER TABLE suppliers DROP INDEX uq_suppliers_supplier_name', [], () => done());
        }

        const toDrop = (indexes || []).filter(
          (idx) =>
            Number(idx.Non_unique) === 0 &&
            String(idx.Column_name || '').toLowerCase() === 'supplier_name' &&
            String(idx.Key_name || '').toUpperCase() !== 'PRIMARY'
        );

        const dropNext = (i) => {
          if (i >= toDrop.length) return done();
          const keyName = toDrop[i].Key_name;
          db.run(`ALTER TABLE suppliers DROP INDEX \`${keyName}\``, [], (dropErr) => {
            if (
              dropErr &&
              !/check that column|doesn't exist|Unknown key|Can't DROP/i.test(String(dropErr.message || ''))
            ) {
              console.error('suppliers drop unique supplier_name:', dropErr.message);
            } else if (!dropErr) {
              console.log(`✅ Index unik nama supplier dihapus: ${keyName}`);
            }
            dropNext(i + 1);
          });
        };

        dropNext(0);
      });
    };

    dropNameUniques(() => {
      db.run(
        'ALTER TABLE suppliers ADD UNIQUE KEY uq_suppliers_supplier_code (supplier_code)',
        [],
        (addErr) => {
          if (
            addErr &&
            !/Duplicate key name|already exists/i.test(String(addErr.message || ''))
          ) {
            console.error('suppliers ensure unique supplier_code:', addErr.message);
          }
          callback();
        }
      );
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
  const code = normalizeSupplierCode(supplierCode);
  if (!code) {
    callback(null, false);
    return;
  }

  let sql = `SELECT id, supplier_name, supplier_code FROM suppliers
             WHERE UPPER(TRIM(supplier_code)) = ?`;
  const params = [code];
  if (excludeId != null && excludeId !== '') {
    sql += ' AND id <> ?';
    params.push(Number(excludeId));
  }
  sql += ' LIMIT 1';

  db.get(sql, params, (err, row) => {
    if (err) return callback(err);
    callback(null, Boolean(row), row || null);
  });
};

module.exports = {
  ensureSuppliersSchema,
  checkSupplierCodeAvailable,
  normalizeSupplierCode,
  isDuplicateError,
  duplicateSupplierErrorMessage,
};
