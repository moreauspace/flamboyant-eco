#!/usr/bin/env node
/**
 * Salin semua data dari SQLite (flamboyant.db) ke MySQL (phpMyAdmin).
 *
 * Prasyarat:
 * 1. Import server/database/flamboyant_mysql.sql di phpMyAdmin (atau jalankan npm run db:mysql-init)
 * 2. Atur .env dengan DB_HOST, DB_USER, DB_PASSWORD, DB_NAME
 *
 * Usage: npm run migrate-to-mysql
 */

require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });

const sqlite3 = require('sqlite3').verbose();
const mysql = require('mysql2/promise');
const path = require('path');
const fs = require('fs');

const SQLITE_PATH = path.join(__dirname, 'flamboyant.db');
const SQL_SCHEMA_PATH = path.join(__dirname, 'flamboyant_mysql.sql');

const DB_HOST = process.env.DB_HOST || '127.0.0.1';
const DB_USER = process.env.DB_USER || 'root';
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const DB_NAME = process.env.DB_NAME || 'flamboyant';
const DB_PORT = process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306;

// Urutan migrasi (menghormati foreign key)
const TABLE_ORDER = [
  'plants',
  'users',
  'user_roles',
  'money_accounts',
  'suppliers',
  'product_types',
  'factory_return_types',
  'customers',
  'payment_accounts',
  'employees',
  'incoming_stock',
  'outgoing_stock',
  'supplier_dp',
  'customer_dp',
  'cashflow',
  'salary_records',
  'attendance',
  'weekly_payroll',
  'employee_debts',
  'employee_debt_payments',
  'money_mutations',
  'otp_codes',
  'stock',
  'stock_transactions',
  'month_closures',
];

function openSqlite() {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(SQLITE_PATH)) {
      return reject(new Error(`SQLite tidak ditemukan: ${SQLITE_PATH}`));
    }
    const db = new sqlite3.Database(SQLITE_PATH, (err) => {
      if (err) reject(err);
      else resolve(db);
    });
  });
}

function sqliteAll(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });
}

function sqliteGet(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row || null)));
  });
}

async function getSqliteColumns(db, table) {
  const cols = await sqliteAll(db, `PRAGMA table_info(${table})`);
  return cols.map((c) => c.name);
}

async function getMysqlColumns(conn, table) {
  const [rows] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
     ORDER BY ORDINAL_POSITION`,
    [DB_NAME, table]
  );
  return rows.map((r) => r.COLUMN_NAME);
}

function toMysqlDateTime(value) {
  if (value == null || value === '') return value;
  const str = String(value);
  if (/^\d{4}-\d{2}-\d{2}T/.test(str)) {
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) {
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }
  }
  return value;
}

function normalizeRow(table, row) {
  const out = { ...row };

  if (table === 'incoming_stock') {
    if (out.price == null && out.price_per_kg != null) {
      out.price = out.price_per_kg;
    }
    if (out.price_per_kg == null && out.price != null) {
      out.price_per_kg = out.price;
    }
    if (out.total_price == null && out.weight != null && out.price_per_kg != null) {
      out.total_price = Number(out.weight) * Number(out.price_per_kg);
    }
  }

  for (const key of Object.keys(out)) {
    if (/(_at|_date|date|expires_at|payment_date|week_start|week_end|arrival_date|departure_date)$/i.test(key)) {
      out[key] = toMysqlDateTime(out[key]);
    }
  }

  return out;
}

async function migrateTable(sqliteDb, mysqlConn, table) {
  const sqliteCols = await getSqliteColumns(sqliteDb, table);
  let mysqlCols;
  try {
    mysqlCols = await getMysqlColumns(mysqlConn, table);
  } catch (err) {
    console.warn(`  [SKIP] Tabel ${table} tidak ada di MySQL: ${err.message}`);
    return { table, copied: 0, skipped: true };
  }

  if (!mysqlCols.length) {
    console.warn(`  [SKIP] Tabel ${table} tidak ditemukan di MySQL`);
    return { table, copied: 0, skipped: true };
  }

  const columns = sqliteCols.filter((c) => mysqlCols.includes(c));
  if (!columns.length) {
    console.warn(`  [SKIP] Tidak ada kolom cocok untuk ${table}`);
    return { table, copied: 0, skipped: true };
  }

  const rows = await sqliteAll(sqliteDb, `SELECT * FROM ${table}`);
  if (!rows.length) {
    console.log(`  ${table}: 0 baris (kosong)`);
    return { table, copied: 0, skipped: false };
  }

  await mysqlConn.query('SET FOREIGN_KEY_CHECKS = 0');
  await mysqlConn.query(`DELETE FROM \`${table}\``);

  const colList = columns.map((c) => `\`${c}\``).join(', ');
  const placeholders = columns.map(() => '?').join(', ');
  const sql = `INSERT INTO \`${table}\` (${colList}) VALUES (${placeholders})`;

  let copied = 0;
  for (const raw of rows) {
    const row = normalizeRow(table, raw);
    const values = columns.map((c) => (row[c] === undefined ? null : row[c]));
    await mysqlConn.query(sql, values);
    copied++;
  }

  await mysqlConn.query('SET FOREIGN_KEY_CHECKS = 1');
  console.log(`  ${table}: ${copied} baris`);
  return { table, copied, skipped: false };
}

async function resetAutoIncrement(mysqlConn, table) {
  const [rows] = await mysqlConn.query(`SELECT COALESCE(MAX(id), 0) AS max_id FROM \`${table}\``);
  const maxId = Number(rows[0]?.max_id) || 0;
  if (maxId > 0) {
    await mysqlConn.query(`ALTER TABLE \`${table}\` AUTO_INCREMENT = ?`, [maxId + 1]);
  }
}

async function initSchemaFromFile(mysqlConn) {
  if (!fs.existsSync(SQL_SCHEMA_PATH)) {
    throw new Error(`File schema tidak ditemukan: ${SQL_SCHEMA_PATH}`);
  }
  const sql = fs.readFileSync(SQL_SCHEMA_PATH, 'utf8');
  console.log('Menginisialisasi schema MySQL dari flamboyant_mysql.sql ...');
  await mysqlConn.query(sql);
  console.log('Schema MySQL siap.\n');
}

async function main() {
  const args = process.argv.slice(2);
  const initSchema = args.includes('--init-schema');

  console.log('='.repeat(55));
  console.log('  Migrasi SQLite → MySQL (phpMyAdmin)');
  console.log('='.repeat(55));
  console.log(`SQLite : ${SQLITE_PATH}`);
  console.log(`MySQL  : ${DB_HOST}:${DB_PORT}/${DB_NAME}`);
  console.log('');

  const sqliteDb = await openSqlite();
  const mysqlConn = await mysql.createConnection({
    host: DB_HOST,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    port: DB_PORT,
    multipleStatements: true,
  });

  try {
    if (initSchema) {
      const rootConn = await mysql.createConnection({
        host: DB_HOST,
        user: DB_USER,
        password: DB_PASSWORD,
        port: DB_PORT,
        multipleStatements: true,
      });
      await initSchemaFromFile(rootConn);
      await rootConn.end();
    }

    const existingTables = await sqliteAll(
      sqliteDb,
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
    );
    const sqliteTableSet = new Set(existingTables.map((r) => r.name));

    console.log('Menyalin data...\n');
    const results = [];

    for (const table of TABLE_ORDER) {
      if (!sqliteTableSet.has(table)) {
        console.log(`  ${table}: tidak ada di SQLite`);
        continue;
      }
      const result = await migrateTable(sqliteDb, mysqlConn, table);
      results.push(result);
      if (!result.skipped && result.copied > 0) {
        await resetAutoIncrement(mysqlConn, table);
      }
    }

    const total = results.reduce((sum, r) => sum + (r.copied || 0), 0);
    console.log('\n' + '='.repeat(55));
    console.log(`Selesai! Total ${total} baris disalin ke MySQL.`);
    console.log('Buka phpMyAdmin → database "flamboyant" untuk melihat data.');
    console.log('='.repeat(55));
  } finally {
    sqliteDb.close();
    await mysqlConn.end();
  }
}

main().catch((err) => {
  console.error('\nMigrasi gagal:', err.message);
  if (/ECONNREFUSED|ER_ACCESS_DENIED|Unknown database/i.test(err.message)) {
    console.error('\nTips:');
    console.error('  1. Pastikan MySQL/XAMPP berjalan');
    console.error('  2. Buat file .env dari .env.example');
    console.error('  3. Import flamboyant_mysql.sql di phpMyAdmin ATAU jalankan:');
    console.error('     npm run migrate-to-mysql -- --init-schema');
  }
  process.exit(1);
});
