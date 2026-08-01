const db = require('../database/db');

let ready = false;
let initializing = false;
const waiters = [];

const finish = (err) => {
  initializing = false;
  if (!err) ready = true;
  const list = waiters.splice(0);
  list.forEach((cb) => cb(err));
};

const ensureJadwalTables = (callback) => {
  if (ready) return callback(null);
  waiters.push(callback);
  if (initializing) return;
  initializing = true;

  const isMySql = db.adapterInfo?.type === 'mysql';

  const driversSql = isMySql
    ? `CREATE TABLE IF NOT EXISTS jadwal_drivers (
        id VARCHAR(64) NOT NULL,
        name VARCHAR(255) NOT NULL,
        phone VARCHAR(100) NULL,
        vehicle VARCHAR(255) NULL,
        plate_number VARCHAR(100) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
      ) ENGINE=InnoDB`
    : `CREATE TABLE IF NOT EXISTS jadwal_drivers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        phone TEXT,
        vehicle TEXT,
        plate_number TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`;

  const factoriesSql = isMySql
    ? `CREATE TABLE IF NOT EXISTS jadwal_factories (
        id VARCHAR(64) NOT NULL,
        name VARCHAR(255) NOT NULL,
        address TEXT NULL,
        phone VARCHAR(100) NULL,
        contact_person VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
      ) ENGINE=InnoDB`
    : `CREATE TABLE IF NOT EXISTS jadwal_factories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        address TEXT,
        phone TEXT,
        contact_person TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`;

  const schedulesSql = isMySql
    ? `CREATE TABLE IF NOT EXISTS jadwal_schedules (
        id VARCHAR(64) NOT NULL,
        date DATE NOT NULL,
        supplier_id VARCHAR(64) NOT NULL,
        driver_id VARCHAR(64) NOT NULL,
        factory_id VARCHAR(64) NULL,
        time VARCHAR(20) NULL,
        notes TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_jadwal_schedules_date (date),
        KEY idx_jadwal_schedules_driver (driver_id)
      ) ENGINE=InnoDB`
    : `CREATE TABLE IF NOT EXISTS jadwal_schedules (
        id TEXT PRIMARY KEY,
        date TEXT NOT NULL,
        supplier_id TEXT NOT NULL,
        driver_id TEXT NOT NULL,
        factory_id TEXT,
        time TEXT,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`;

  const runCreate = (sql, next) => {
    db.run(sql, [], (err) => {
      if (err) {
        console.error('Error creating jadwal table:', err);
        return finish(err);
      }
      next();
    });
  };

  runCreate(driversSql, () => {
    runCreate(factoriesSql, () => {
      runCreate(schedulesSql, () => finish(null));
    });
  });
};

const mapDriver = (row) => ({
  id: String(row.id),
  name: row.name || '',
  phone: row.phone || '',
  vehicle: row.vehicle || '',
  plateNumber: row.plate_number || '',
  createdAt: row.created_at || '',
});

const mapFactory = (row) => ({
  id: String(row.id),
  name: row.name || '',
  address: row.address || '',
  phone: row.phone || '',
  contactPerson: row.contact_person || '',
  createdAt: row.created_at || '',
});

const mapSchedule = (row) => ({
  id: String(row.id),
  date: String(row.date || '').slice(0, 10),
  supplierId: String(row.supplier_id || ''),
  driverId: String(row.driver_id || ''),
  factoryId: String(row.factory_id || ''),
  time: row.time || '',
  notes: row.notes || '',
  createdAt: row.created_at || '',
});

const loadAllJadwalData = (callback) => {
  ensureJadwalTables((readyErr) => {
    if (readyErr) return callback(readyErr);
    db.all('SELECT * FROM jadwal_drivers ORDER BY created_at ASC, name ASC', [], (dErr, drivers) => {
      if (dErr) return callback(dErr);
      db.all('SELECT * FROM jadwal_factories ORDER BY created_at ASC, name ASC', [], (fErr, factories) => {
        if (fErr) return callback(fErr);
        db.all('SELECT * FROM jadwal_schedules ORDER BY date ASC, time ASC, created_at ASC', [], (sErr, schedules) => {
          if (sErr) return callback(sErr);
          callback(null, {
            drivers: (drivers || []).map(mapDriver),
            factories: (factories || []).map(mapFactory),
            schedules: (schedules || []).map(mapSchedule),
          });
        });
      });
    });
  });
};

/** MySQL DATETIME menolak ISO `...Z`; normalisasi ke `YYYY-MM-DD HH:MM:SS`. */
const toSqlDateTime = (value) => {
  if (!value) {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)) return raw;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return `${raw} 00:00:00`;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return toSqlDateTime(null);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

const toSqlDate = (value) => {
  const raw = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

module.exports = {
  ensureJadwalTables,
  loadAllJadwalData,
  mapDriver,
  mapFactory,
  mapSchedule,
  toSqlDateTime,
  toSqlDate,
};
