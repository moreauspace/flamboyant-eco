const db = require('../database/db');

const DEFAULT_INTERVAL_DAYS = 7;

let ready = false;
let initializing = false;
const waiters = [];

const finish = (err) => {
  initializing = false;
  if (!err) ready = true;
  const list = waiters.splice(0);
  list.forEach((cb) => cb(err));
};

const isMySqlDb = () => db.adapterInfo?.type === 'mysql';

const ensureSupplierReminderTables = (callback) => {
  if (ready) return callback(null);
  waiters.push(callback);
  if (initializing) return;
  initializing = true;

  const isMySql = isMySqlDb();

  const configSql = isMySql
    ? `CREATE TABLE IF NOT EXISTS supplier_reminder_config (
        id INT NOT NULL PRIMARY KEY,
        default_interval_days INT NOT NULL DEFAULT 7,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB`
    : `CREATE TABLE IF NOT EXISTS supplier_reminder_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        default_interval_days INTEGER NOT NULL DEFAULT 7,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`;

  const reminderSql = isMySql
    ? `CREATE TABLE IF NOT EXISTS supplier_reminder (
        supplier_id INT NOT NULL PRIMARY KEY,
        interval_days INT NULL,
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        notes TEXT NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_supplier_reminder_supplier
          FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE
      ) ENGINE=InnoDB`
    : `CREATE TABLE IF NOT EXISTS supplier_reminder (
        supplier_id INTEGER PRIMARY KEY,
        interval_days INTEGER,
        enabled INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE
      )`;

  db.run(configSql, [], (cfgErr) => {
    if (cfgErr) {
      console.error('Error creating supplier_reminder_config:', cfgErr);
      return finish(cfgErr);
    }
    db.run(reminderSql, [], (remErr) => {
      if (remErr) {
        console.error('Error creating supplier_reminder:', remErr);
        return finish(remErr);
      }
      const seedSql = isMySql
        ? `INSERT IGNORE INTO supplier_reminder_config (id, default_interval_days) VALUES (1, ?)`
        : `INSERT OR IGNORE INTO supplier_reminder_config (id, default_interval_days) VALUES (1, ?)`;
      db.run(seedSql, [DEFAULT_INTERVAL_DAYS], (seedErr) => {
        if (seedErr) {
          console.error('Error seeding supplier_reminder_config:', seedErr);
        }
        finish(null);
      });
    });
  });
};

const parseDateOnly = (value) => {
  if (!value) return null;
  const raw = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [y, m, d] = raw.split('-').map(Number);
  return new Date(y, m - 1, d);
};

const daysBetween = (fromDate, toDate) => {
  if (!fromDate || !toDate) return null;
  const ms = toDate.getTime() - fromDate.getTime();
  return Math.floor(ms / (24 * 60 * 60 * 1000));
};

const todayLocal = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

module.exports = {
  DEFAULT_INTERVAL_DAYS,
  ensureSupplierReminderTables,
  parseDateOnly,
  daysBetween,
  todayLocal,
};
