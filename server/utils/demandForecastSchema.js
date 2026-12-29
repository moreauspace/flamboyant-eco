const db = require('../database/db');

let tablesReady = false;
let tablesInitializing = false;
const tablesWaiters = [];

const finishInitialization = (err) => {
  tablesInitializing = false;
  if (!err) tablesReady = true;
  const waiters = tablesWaiters.splice(0);
  waiters.forEach((callback) => callback(err));
};

const ensureDemandForecastTables = (callback) => {
  const done = typeof callback === 'function' ? callback : () => {};
  if (tablesReady) return done(null);
  tablesWaiters.push(done);
  if (tablesInitializing) return;
  tablesInitializing = true;

  const isMySql = db.adapterInfo?.type === 'mysql';

  const historySql = isMySql
    ? `CREATE TABLE IF NOT EXISTS demand_history (
        id INT NOT NULL AUTO_INCREMENT,
        product_name VARCHAR(255) NOT NULL,
        record_date DATE NOT NULL,
        quantity DECIMAL(18,3) NOT NULL DEFAULT 0,
        unit VARCHAR(20) NOT NULL DEFAULT 'ton',
        notes TEXT,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_demand_history_product_date (product_name, record_date),
        KEY idx_demand_history_date (record_date)
      ) ENGINE=InnoDB`
    : `CREATE TABLE IF NOT EXISTS demand_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_name TEXT NOT NULL,
        record_date DATE NOT NULL,
        quantity REAL NOT NULL DEFAULT 0,
        unit TEXT NOT NULL DEFAULT 'ton',
        notes TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (product_name, record_date)
      )`;

  const forecastSql = isMySql
    ? `CREATE TABLE IF NOT EXISTS demand_forecasts (
        id INT NOT NULL AUTO_INCREMENT,
        product_name VARCHAR(255) NOT NULL,
        method VARCHAR(20) NOT NULL,
        horizon_months INT NOT NULL DEFAULT 3,
        forecast_date DATE NOT NULL,
        result_json TEXT,
        mape DECIMAL(18,4) NULL,
        mse DECIMAL(18,4) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_demand_forecasts_product (product_name)
      ) ENGINE=InnoDB`
    : `CREATE TABLE IF NOT EXISTS demand_forecasts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_name TEXT NOT NULL,
        method TEXT NOT NULL,
        horizon_months INTEGER NOT NULL DEFAULT 3,
        forecast_date DATE NOT NULL,
        result_json TEXT,
        mape REAL,
        mse REAL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`;

  db.run(historySql, [], (historyErr) => {
    if (historyErr) {
      console.error('Error creating demand_history table:', historyErr);
      return finishInitialization(historyErr);
    }
    db.run(forecastSql, [], (forecastErr) => {
      if (forecastErr) {
        console.error('Error creating demand_forecasts table:', forecastErr);
        return finishInitialization(forecastErr);
      }
      finishInitialization(null);
    });
  });
};

// Siapkan tabel saat modul dimuat agar request pertama tidak menunggu.
ensureDemandForecastTables((err) => {
  if (err) {
    console.error('❌ Gagal menyiapkan tabel forecast demand:', err.message);
    return;
  }
  try {
    const { cleanupImplausibleDemandDates, cleanupZeroDemandRows } = require('./demandImport');
    const { backfillDemandFromOutgoing } = require('./syncDemandFromOutgoing');
    cleanupZeroDemandRows(db, (zeroErr) => {
      if (zeroErr) {
        console.error('⚠️ Gagal membersihkan demand Dt=0:', zeroErr.message || zeroErr);
      }
      cleanupImplausibleDemandDates(db, (cleanErr) => {
        if (cleanErr) {
          console.error('⚠️ Gagal membersihkan periode demand tidak wajar:', cleanErr.message || cleanErr);
        }
        backfillDemandFromOutgoing((backfillErr) => {
          if (backfillErr) {
            console.error('⚠️ Gagal backfill demand dari stok keluar:', backfillErr.message || backfillErr);
          } else {
            console.log('✅ Demand forecast disinkronkan dari stok keluar');
          }
        });
      });
    });
  } catch (requireErr) {
    console.error('⚠️ Modul sync/cleanup demand tidak tersedia:', requireErr.message);
  }
});

module.exports = { ensureDemandForecastTables };
