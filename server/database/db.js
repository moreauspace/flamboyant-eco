require('dotenv').config();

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
