const onCloudflareWorker =
  Boolean(globalThis.__FLAMBOYANT_WORKER) ||
  Boolean(globalThis.__FLAMBOYANT_D1) ||
  (typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers');

if (onCloudflareWorker) {
  module.exports = require('./db_d1');
} else {
const dotenvPath = require('path');
require('dotenv').config({ path: dotenvPath.join(__dirname, '..', '..', '.env') });
require('dotenv').config({ path: dotenvPath.join(__dirname, '..', '.env') });

// Database adapter selection.
// - MySQL (phpMyAdmin): set DB_TYPE=mysql atau DB_HOST di .env
// - SQLite (lokal): hapus DB_HOST dari .env atau set DB_TYPE=sqlite

const DB_TYPE = (process.env.DB_TYPE || '').toLowerCase();
const forceSqlite = DB_TYPE === 'sqlite';
const hasMySqlEnv = Boolean(process.env.DB_HOST) || DB_TYPE === 'mysql';

if (!forceSqlite && hasMySqlEnv) {
  const mysql = require('mysql2');

  const DB_HOST = process.env.DB_HOST || '127.0.0.1';
  const DB_USER = process.env.DB_USER || 'root';
  const DB_PASSWORD = process.env.DB_PASSWORD || '';
  const DB_NAME = process.env.DB_NAME || 'flamboyant';
  const DB_PORT = process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306;

  const pool = mysql.createPool({
    host: DB_HOST,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    port: DB_PORT,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    dateStrings: true,
    // DECIMAL MySQL → number (hindari string "6.000" / "80000.000" di API & UI)
    decimalNumbers: true,
  });

  const get = (sql, params, cb) => {
    pool.query(sql, params || [], (err, rows) => {
      if (err) return cb(err);
      cb(null, rows?.[0] ?? null);
    });
  };

  const all = (sql, params, cb) => {
    pool.query(sql, params || [], (err, rows) => {
      if (err) return cb(err);
      cb(null, rows || []);
    });
  };

  const run = (sql, params, cb) => {
    if (typeof params === 'function') {
      cb = params;
      params = [];
    }

    pool.query(sql, params || [], (err, result) => {
      if (cb) {
        const context = {
          lastID: result?.insertId,
          changes: result?.affectedRows,
        };
        cb.call(context, err, result);
      }
    });
  };

  const close = () => pool.end();

  const adapterInfo = {
    type: 'mysql',
    host: DB_HOST,
    port: DB_PORT,
    database: DB_NAME,
  };

  pool.query('SELECT 1 AS ok', (err) => {
    if (err) {
      console.error('❌ Koneksi MySQL gagal:', err.message);
      console.error('   Pastikan MySQL/XAMPP berjalan dan .env sudah benar.');
      console.error('   Import schema: server/database/flamboyant_mysql.sql di phpMyAdmin');
      console.error('   Migrasi data lama: npm run migrate-to-mysql');
    } else {
      console.log(`✅ DB adapter: MySQL (${DB_HOST}:${DB_PORT}/${DB_NAME})`);
      const ensureOutgoingTtColumns = () => {
        const alters = [
          'ALTER TABLE outgoing_stock ADD COLUMN received_weight DECIMAL(18,3) NULL',
          'ALTER TABLE outgoing_stock ADD COLUMN received_quantity INT NULL',
          'ALTER TABLE outgoing_stock ADD COLUMN tanda_terima_at DATETIME NULL',
          'ALTER TABLE outgoing_stock ADD COLUMN bek TEXT',
          'ALTER TABLE outgoing_stock ADD COLUMN ongkos DECIMAL(18,3) NOT NULL DEFAULT 0',
          'ALTER TABLE outgoing_stock ADD COLUMN susut_kg DECIMAL(18,3) NOT NULL DEFAULT 0',
          'ALTER TABLE outgoing_stock ADD COLUMN retur_amount DECIMAL(18,3) NOT NULL DEFAULT 0',
          'ALTER TABLE outgoing_stock ADD COLUMN rekap_notes TEXT',
          'ALTER TABLE outgoing_stock ADD COLUMN factory_return_taken_at DATETIME NULL',
          'ALTER TABLE outgoing_stock ADD COLUMN tt_bruto DECIMAL(18,3) NULL',
          'ALTER TABLE outgoing_stock ADD COLUMN tt_potongan_persen DECIMAL(8,3) NOT NULL DEFAULT 0',
          'ALTER TABLE outgoing_stock ADD COLUMN tt_disc_persen DECIMAL(8,3) NOT NULL DEFAULT 0',
          'ALTER TABLE outgoing_stock ADD COLUMN tt_manual TINYINT(1) NOT NULL DEFAULT 0',
          'ALTER TABLE outgoing_stock ADD COLUMN retur_keterangan TEXT NULL',
          'ALTER TABLE outgoing_stock ADD COLUMN bypass_warehouse TINYINT(1) NOT NULL DEFAULT 0',
          'ALTER TABLE outgoing_stock ADD COLUMN source_factory_return_id INT NULL',
          'ALTER TABLE outgoing_stock ADD COLUMN nota_uid VARCHAR(64) NULL',
          'ALTER TABLE outgoing_stock ADD COLUMN lot_cuts TEXT NULL',
          'ALTER TABLE outgoing_stock MODIFY COLUMN supplier_code TEXT NULL',
        ];
        let i = 0;
        const next = () => {
          if (i >= alters.length) {
            console.log('✅ Kolom Tanda Terima outgoing_stock siap');
            pool.query(
              'ALTER TABLE incoming_stock ADD COLUMN return_type VARCHAR(20) NULL',
              (rtErr) => {
                if (rtErr && !/duplicate column/i.test(rtErr.message)) {
                  console.error('incoming_stock return_type alter:', rtErr.message);
                }
                pool.query(
                  `UPDATE incoming_stock SET return_type = 'factory'
                   WHERE is_return_goods = 1 AND (return_type IS NULL OR return_type = '')`,
                  () => {}
                );
                pool.query(
                  'ALTER TABLE incoming_stock ADD COLUMN supplier_return_taken_at DATETIME NULL',
                  (takenErr) => {
                    if (takenErr && !/duplicate column/i.test(takenErr.message)) {
                      console.error('incoming_stock supplier_return_taken_at alter:', takenErr.message);
                    }
                    pool.query(
                      "ALTER TABLE incoming_stock ADD COLUMN ongkos_ditanggung VARCHAR(20) NOT NULL DEFAULT 'supplier'",
                      (ongkosErr) => {
                        if (ongkosErr && !/duplicate column/i.test(ongkosErr.message)) {
                          console.error('incoming_stock ongkos_ditanggung alter:', ongkosErr.message);
                        }
                        pool.query(
                          "ALTER TABLE incoming_stock ADD COLUMN ongkos_ditanggung_tonase VARCHAR(20) NOT NULL DEFAULT 'supplier'",
                          (tonaseErr) => {
                            if (tonaseErr && !/duplicate column/i.test(tonaseErr.message)) {
                              console.error('incoming_stock ongkos_ditanggung_tonase alter:', tonaseErr.message);
                            }
                            pool.query(
                              "ALTER TABLE incoming_stock ADD COLUMN ongkos_ditanggung_non_tonase VARCHAR(20) NOT NULL DEFAULT 'supplier'",
                              (nonErr) => {
                                if (nonErr && !/duplicate column/i.test(nonErr.message)) {
                                  console.error('incoming_stock ongkos_ditanggung_non_tonase alter:', nonErr.message);
                                }
                                pool.query(
                                  `UPDATE incoming_stock
                                   SET ongkos_ditanggung_tonase = COALESCE(NULLIF(ongkos_ditanggung_tonase, ''), ongkos_ditanggung, 'supplier'),
                                       ongkos_ditanggung_non_tonase = COALESCE(NULLIF(ongkos_ditanggung_non_tonase, ''), ongkos_ditanggung, 'supplier')
                                   WHERE ongkos_ditanggung IS NOT NULL`,
                                  () => {}
                                );
                                pool.query(
                                  'ALTER TABLE incoming_stock ADD COLUMN ongkos_extra TEXT NULL',
                                  (extraErr) => {
                                    if (extraErr && !/duplicate column/i.test(extraErr.message)) {
                                      console.error('incoming_stock ongkos_extra alter:', extraErr.message);
                                    }
                                  }
                                );
                              }
                            );
                          }
                        );
                      }
                    );
                  }
                );
              }
            );
            return;
          }
          const sql = alters[i++];
          pool.query(sql, (err) => {
            if (err && !String(err.message).includes('Duplicate column')) {
              // Ignore duplicate; log other errors
              if (!/duplicate column name/i.test(err.message)) {
                console.error('outgoing_stock alter:', err.message);
              }
            }
            next();
          });
        };
        next();
      };

      const ensureBarterTables = (done) => {
        pool.query(
          `CREATE TABLE IF NOT EXISTS barter_transactions (
            id INT NOT NULL AUTO_INCREMENT,
            barter_code VARCHAR(50) NOT NULL,
            customer_name TEXT NOT NULL,
            customer_address TEXT,
            barter_date DATE NOT NULL,
            account_name TEXT NOT NULL,
            total_nilai_keluar DECIMAL(18,3) NOT NULL DEFAULT 0,
            total_nilai_masuk DECIMAL(18,3) NOT NULL DEFAULT 0,
            selisih DECIMAL(18,3) NOT NULL DEFAULT 0,
            settlement_direction VARCHAR(20) NOT NULL DEFAULT 'even',
            notes TEXT,
            created_by INT NOT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_barter_code (barter_code),
            KEY idx_barter_date (barter_date),
            KEY idx_barter_customer (customer_name(191)),
            CONSTRAINT fk_barter_created_by FOREIGN KEY (created_by) REFERENCES users(id)
          ) ENGINE=InnoDB`,
          (btErr) => {
            if (btErr) console.error('❌ barter_transactions ensure:', btErr.message);
            else console.log('✅ Tabel barter_transactions siap');
            pool.query(
              `CREATE TABLE IF NOT EXISTS barter_items (
                id INT NOT NULL AUTO_INCREMENT,
                barter_id INT NOT NULL,
                direction VARCHAR(10) NOT NULL,
                product_name TEXT NOT NULL,
                supplier_code VARCHAR(100) NULL,
                weight DECIMAL(18,3) NOT NULL DEFAULT 0,
                quantity INT NOT NULL DEFAULT 0,
                price DECIMAL(18,6) NOT NULL DEFAULT 0,
                line_total DECIMAL(18,3) NOT NULL DEFAULT 0,
                outgoing_stock_id INT NULL,
                incoming_stock_id INT NULL,
                PRIMARY KEY (id),
                KEY idx_barter_items_barter (barter_id),
                CONSTRAINT fk_barter_items_barter
                  FOREIGN KEY (barter_id) REFERENCES barter_transactions(id) ON DELETE CASCADE
              ) ENGINE=InnoDB`,
              (biErr) => {
                if (biErr) console.error('❌ barter_items ensure:', biErr.message);
                else console.log('✅ Tabel barter_items siap');
                pool.query(
                  'ALTER TABLE outgoing_stock ADD COLUMN barter_id INT NULL',
                  (oErr) => {
                    if (oErr && !/duplicate column/i.test(oErr.message)) {
                      console.error('outgoing_stock barter_id alter:', oErr.message);
                    }
                    pool.query(
                      'ALTER TABLE outgoing_stock ADD COLUMN is_barter TINYINT(1) NOT NULL DEFAULT 0',
                      (flagErr) => {
                        if (flagErr && !/duplicate column/i.test(flagErr.message)) {
                          console.error('outgoing_stock is_barter alter:', flagErr.message);
                        }
                        pool.query(
                          'ALTER TABLE incoming_stock ADD COLUMN barter_id INT NULL',
                          (iErr) => {
                            if (iErr && !/duplicate column/i.test(iErr.message)) {
                              console.error('incoming_stock barter_id alter:', iErr.message);
                            }
                            console.log('✅ Kolom barter_id / is_barter stok siap');
                            if (typeof done === 'function') done();
                          }
                        );
                      }
                    );
                  }
                );
              }
            );
          }
        );
      };

      // Pastikan tabel utang karyawan ada (DB lama sebelum fitur ini). Harus berurutan.
      const ensureEmployeeDebts = () => {
        pool.query(
          "ALTER TABLE employees ADD COLUMN salary_type VARCHAR(20) NOT NULL DEFAULT 'daily'",
          (salErr) => {
            if (salErr && !/duplicate column/i.test(salErr.message || '')) {
              console.error('employees salary_type alter:', salErr.message);
            } else if (!salErr) {
              console.log('✅ Kolom employees.salary_type siap');
            }
            pool.query(
          `CREATE TABLE IF NOT EXISTS employee_debts (
            id INT NOT NULL AUTO_INCREMENT,
            employee_id INT NOT NULL,
            amount DECIMAL(18,3) NOT NULL,
            remaining_amount DECIMAL(18,3) NOT NULL,
            description TEXT,
            debt_date DATE NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'open',
            created_by INT NOT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_employee_debts_employee (employee_id),
            KEY idx_employee_debts_created_by (created_by),
            CONSTRAINT fk_employee_debts_employee
              FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
            CONSTRAINT fk_employee_debts_created_by
              FOREIGN KEY (created_by) REFERENCES users(id)
          ) ENGINE=InnoDB`,
          (tErr) => {
            if (tErr) {
              console.error('❌ employee_debts ensure:', tErr.message);
              ensureOutgoingTtColumns();
              return;
            }
            console.log('✅ Tabel employee_debts siap');
            pool.query(
              `CREATE TABLE IF NOT EXISTS employee_debt_payments (
                id INT NOT NULL AUTO_INCREMENT,
                debt_id INT NOT NULL,
                amount DECIMAL(18,3) NOT NULL,
                payment_date DATE NOT NULL,
                method VARCHAR(20) NOT NULL DEFAULT 'manual',
                weekly_payroll_id INT NULL,
                notes TEXT,
                created_by INT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                KEY idx_edp_debt (debt_id),
                KEY idx_edp_payroll (weekly_payroll_id),
                KEY idx_edp_created_by (created_by),
                CONSTRAINT fk_employee_debt_payments_debt
                  FOREIGN KEY (debt_id) REFERENCES employee_debts(id) ON DELETE CASCADE,
                CONSTRAINT fk_employee_debt_payments_payroll
                  FOREIGN KEY (weekly_payroll_id) REFERENCES weekly_payroll(id) ON DELETE SET NULL,
                CONSTRAINT fk_employee_debt_payments_created_by
                  FOREIGN KEY (created_by) REFERENCES users(id)
              ) ENGINE=InnoDB`,
              (pErr) => {
                if (pErr) console.error('❌ employee_debt_payments ensure:', pErr.message);
                else console.log('✅ Tabel employee_debt_payments siap');
                pool.query(
                  'ALTER TABLE payment_accounts ADD COLUMN is_invoice TINYINT(1) NOT NULL DEFAULT 0',
                  (invErr) => {
                    if (invErr && !/duplicate column/i.test(invErr.message)) {
                      console.error('payment_accounts is_invoice alter:', invErr.message);
                    }
                    ensureBarterTables(() => {
                      // Nonaktifkan dompet PET & hapus mutasi tagihan supplier dari Mutasi Bank
                      pool.query(
                        `UPDATE money_accounts SET is_active = 0
                         WHERE plant_id = 2 OR LOWER(name) LIKE '%pet%'`,
                        (petErr) => {
                          if (petErr) console.error('deactivate PET wallets:', petErr.message);
                          pool.query(
                            `DELETE FROM money_mutations
                             WHERE source_type IN ('tagihan_supplier', 'tagihan_customer')`,
                            (delErr) => {
                              if (delErr) console.error('cleanup tagihan mutasi:', delErr.message);
                              else console.log('✅ Accounting: PET nonaktif, mutasi tagihan (customer/supplier) dibersihkan');
                              ensureOutgoingTtColumns();
                            }
                          );
                        }
                      );
                    });
                  }
                );
              }
            );
          }
        );
          }
        );
      };
      ensureEmployeeDebts();
    }
  });

  module.exports = { get, all, run, close, adapterInfo };
} else {
  console.log('✅ DB adapter: SQLite (server/database/flamboyant.db)');
  console.log('   Untuk phpMyAdmin, salin .env.example → .env dan set DB_TYPE=mysql');
  const sqlite = require('./db_sqlite');
  module.exports = {
    get: sqlite.get.bind(sqlite),
    all: sqlite.all.bind(sqlite),
    run: sqlite.run.bind(sqlite),
    close: sqlite.close.bind(sqlite),
    adapterInfo: { type: 'sqlite', path: 'server/database/flamboyant.db' },
  };
}
}
