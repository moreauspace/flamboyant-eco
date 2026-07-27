const db = require('../database/db');

const isMySql = () => db.adapterInfo?.type === 'mysql';

/**
 * Chart of Accounts standar (ringkas) untuk perusahaan dagang/produksi.
 * normal_balance: 'debit' | 'credit'
 * type: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense'
 */
const DEFAULT_COA = [
  // Aset (normal debit)
  { code: '1100', name: 'Kas', type: 'asset', subtype: 'current_asset', normal_balance: 'debit' },
  { code: '1200', name: 'Bank', type: 'asset', subtype: 'current_asset', normal_balance: 'debit' },
  { code: '1300', name: 'Piutang Usaha', type: 'asset', subtype: 'current_asset', normal_balance: 'debit' },
  { code: '1310', name: 'Piutang Karyawan', type: 'asset', subtype: 'current_asset', normal_balance: 'debit' },
  { code: '1400', name: 'Persediaan Barang', type: 'asset', subtype: 'current_asset', normal_balance: 'debit' },
  { code: '1500', name: 'Uang Muka Supplier', type: 'asset', subtype: 'current_asset', normal_balance: 'debit' },
  { code: '1600', name: 'Aset Tetap', type: 'asset', subtype: 'fixed_asset', normal_balance: 'debit' },
  { code: '1700', name: 'Akumulasi Penyusutan', type: 'asset', subtype: 'fixed_asset', normal_balance: 'credit' },
  // Kewajiban (normal credit)
  { code: '2100', name: 'Hutang Usaha', type: 'liability', subtype: 'current_liability', normal_balance: 'credit' },
  { code: '2200', name: 'Hutang Gaji', type: 'liability', subtype: 'current_liability', normal_balance: 'credit' },
  { code: '2300', name: 'Uang Muka Customer', type: 'liability', subtype: 'current_liability', normal_balance: 'credit' },
  { code: '2900', name: 'Hutang Jangka Panjang', type: 'liability', subtype: 'long_term_liability', normal_balance: 'credit' },
  // Ekuitas (normal credit)
  { code: '3100', name: 'Modal', type: 'equity', subtype: 'equity', normal_balance: 'credit' },
  { code: '3200', name: 'Saldo Laba', type: 'equity', subtype: 'retained_earnings', normal_balance: 'credit' },
  { code: '3300', name: 'Saldo Awal (Opening Balance Equity)', type: 'equity', subtype: 'equity', normal_balance: 'credit' },
  // Pendapatan (normal credit)
  { code: '4100', name: 'Penjualan', type: 'revenue', subtype: 'operating_revenue', normal_balance: 'credit' },
  { code: '4900', name: 'Pendapatan Lain', type: 'revenue', subtype: 'other_revenue', normal_balance: 'credit' },
  // Beban (normal debit)
  { code: '5100', name: 'Harga Pokok Penjualan', type: 'expense', subtype: 'cogs', normal_balance: 'debit' },
  { code: '6100', name: 'Beban Gaji', type: 'expense', subtype: 'operating_expense', normal_balance: 'debit' },
  { code: '6200', name: 'Beban Operasional', type: 'expense', subtype: 'operating_expense', normal_balance: 'debit' },
  { code: '6300', name: 'Beban Listrik & Utilitas', type: 'expense', subtype: 'operating_expense', normal_balance: 'debit' },
  { code: '6400', name: 'Beban Perawatan & Mesin', type: 'expense', subtype: 'operating_expense', normal_balance: 'debit' },
  { code: '6500', name: 'Beban Transportasi', type: 'expense', subtype: 'operating_expense', normal_balance: 'debit' },
  { code: '6900', name: 'Beban Lain', type: 'expense', subtype: 'other_expense', normal_balance: 'debit' },
];

/**
 * Mapping akun default untuk posting otomatis (setting_key -> kode akun).
 */
const DEFAULT_SETTINGS = {
  acc_kas: '1100',
  acc_bank: '1200',
  acc_piutang_usaha: '1300',
  acc_piutang_karyawan: '1310',
  acc_persediaan: '1400',
  acc_uang_muka_supplier: '1500',
  acc_hutang_usaha: '2100',
  acc_hutang_gaji: '2200',
  acc_uang_muka_customer: '2300',
  acc_modal: '3100',
  acc_saldo_laba: '3200',
  acc_opening_equity: '3300',
  acc_penjualan: '4100',
  acc_pendapatan_lain: '4900',
  acc_hpp: '5100',
  acc_beban_gaji: '6100',
  acc_beban_operasional: '6200',
  acc_beban_utilitas: '6300',
  acc_beban_perawatan: '6400',
  acc_beban_transportasi: '6500',
  acc_beban_lain: '6900',
  books_opened: '0',
  opening_date: '',
};

let ready = false;
let initializing = false;
const waiters = [];

const finish = (err) => {
  initializing = false;
  if (!err) ready = true;
  waiters.splice(0).forEach((cb) => cb(err));
};

const runSeq = (statements, done) => {
  let i = 0;
  const next = () => {
    if (i >= statements.length) return done(null);
    const { sql, params = [], ignoreDuplicate = false } = statements[i++];
    db.run(sql, params, (err) => {
      if (err && !(ignoreDuplicate && /duplicate|already exists/i.test(String(err.message)))) {
        return done(err);
      }
      next();
    });
  };
  next();
};

const ensureAccountingTables = (callback = () => {}) => {
  if (ready) return callback(null);
  waiters.push(callback);
  if (initializing) return;
  initializing = true;

  const mysql = isMySql();

  const createStatements = mysql
    ? [
        {
          sql: `CREATE TABLE IF NOT EXISTS chart_of_accounts (
            id INT NOT NULL AUTO_INCREMENT,
            code VARCHAR(20) NOT NULL,
            name VARCHAR(191) NOT NULL,
            type VARCHAR(20) NOT NULL,
            subtype VARCHAR(40) NULL,
            normal_balance VARCHAR(10) NOT NULL DEFAULT 'debit',
            parent_code VARCHAR(20) NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            is_system TINYINT(1) NOT NULL DEFAULT 0,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_coa_code (code)
          ) ENGINE=InnoDB`,
        },
        {
          sql: `CREATE TABLE IF NOT EXISTS journal_entries (
            id INT NOT NULL AUTO_INCREMENT,
            entry_no VARCHAR(30) NOT NULL,
            entry_date DATE NOT NULL,
            description TEXT,
            entry_type VARCHAR(20) NOT NULL DEFAULT 'manual',
            status VARCHAR(20) NOT NULL DEFAULT 'posted',
            source_type VARCHAR(40) NULL,
            source_key VARCHAR(191) NULL,
            reversed_entry_id INT NULL,
            plant_id INT NULL,
            created_by INT NULL,
            posted_at DATETIME NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_journal_entry_no (entry_no),
            UNIQUE KEY uq_journal_source (source_type, source_key),
            KEY idx_journal_date (entry_date),
            KEY idx_journal_source_type (source_type)
          ) ENGINE=InnoDB`,
        },
        {
          sql: `CREATE TABLE IF NOT EXISTS journal_lines (
            id INT NOT NULL AUTO_INCREMENT,
            entry_id INT NOT NULL,
            account_id INT NOT NULL,
            account_code VARCHAR(20) NOT NULL,
            debit DECIMAL(20,3) NOT NULL DEFAULT 0,
            credit DECIMAL(20,3) NOT NULL DEFAULT 0,
            plant_id INT NULL,
            memo TEXT,
            PRIMARY KEY (id),
            KEY idx_jl_entry (entry_id),
            KEY idx_jl_account (account_id),
            CONSTRAINT fk_jl_entry FOREIGN KEY (entry_id) REFERENCES journal_entries(id) ON DELETE CASCADE
          ) ENGINE=InnoDB`,
        },
        {
          sql: `CREATE TABLE IF NOT EXISTS accounting_settings (
            setting_key VARCHAR(60) NOT NULL,
            setting_value TEXT,
            PRIMARY KEY (setting_key)
          ) ENGINE=InnoDB`,
        },
        {
          sql: `CREATE TABLE IF NOT EXISTS inventory_valuation (
            id INT NOT NULL AUTO_INCREMENT,
            product_name VARCHAR(191) NOT NULL,
            quantity DECIMAL(20,3) NOT NULL DEFAULT 0,
            total_value DECIMAL(20,3) NOT NULL DEFAULT 0,
            avg_cost DECIMAL(20,6) NOT NULL DEFAULT 0,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uq_inv_product (product_name)
          ) ENGINE=InnoDB`,
        },
        {
          sql: `CREATE TABLE IF NOT EXISTS inventory_cost_movements (
            id INT NOT NULL AUTO_INCREMENT,
            product_name VARCHAR(191) NOT NULL,
            direction VARCHAR(10) NOT NULL,
            quantity DECIMAL(20,3) NOT NULL DEFAULT 0,
            unit_cost DECIMAL(20,6) NOT NULL DEFAULT 0,
            value DECIMAL(20,3) NOT NULL DEFAULT 0,
            source_type VARCHAR(40) NULL,
            source_key VARCHAR(191) NULL,
            movement_date DATE NOT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_icm_product (product_name),
            KEY idx_icm_source (source_type, source_key)
          ) ENGINE=InnoDB`,
        },
      ]
    : [
        {
          sql: `CREATE TABLE IF NOT EXISTS chart_of_accounts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL,
            type TEXT NOT NULL,
            subtype TEXT,
            normal_balance TEXT NOT NULL DEFAULT 'debit',
            parent_code TEXT,
            is_active INTEGER NOT NULL DEFAULT 1,
            is_system INTEGER NOT NULL DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )`,
        },
        {
          sql: `CREATE TABLE IF NOT EXISTS journal_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entry_no TEXT UNIQUE NOT NULL,
            entry_date DATE NOT NULL,
            description TEXT,
            entry_type TEXT NOT NULL DEFAULT 'manual',
            status TEXT NOT NULL DEFAULT 'posted',
            source_type TEXT,
            source_key TEXT,
            reversed_entry_id INTEGER,
            plant_id INTEGER,
            created_by INTEGER,
            posted_at DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )`,
        },
        {
          sql: `CREATE UNIQUE INDEX IF NOT EXISTS uq_journal_source
                 ON journal_entries(source_type, source_key)`,
        },
        {
          sql: `CREATE TABLE IF NOT EXISTS journal_lines (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entry_id INTEGER NOT NULL,
            account_id INTEGER NOT NULL,
            account_code TEXT NOT NULL,
            debit REAL NOT NULL DEFAULT 0,
            credit REAL NOT NULL DEFAULT 0,
            plant_id INTEGER,
            memo TEXT,
            FOREIGN KEY (entry_id) REFERENCES journal_entries(id) ON DELETE CASCADE
          )`,
        },
        {
          sql: `CREATE TABLE IF NOT EXISTS accounting_settings (
            setting_key TEXT PRIMARY KEY,
            setting_value TEXT
          )`,
        },
        {
          sql: `CREATE TABLE IF NOT EXISTS inventory_valuation (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_name TEXT UNIQUE NOT NULL,
            quantity REAL NOT NULL DEFAULT 0,
            total_value REAL NOT NULL DEFAULT 0,
            avg_cost REAL NOT NULL DEFAULT 0,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )`,
        },
        {
          sql: `CREATE TABLE IF NOT EXISTS inventory_cost_movements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_name TEXT NOT NULL,
            direction TEXT NOT NULL,
            quantity REAL NOT NULL DEFAULT 0,
            unit_cost REAL NOT NULL DEFAULT 0,
            value REAL NOT NULL DEFAULT 0,
            source_type TEXT,
            source_key TEXT,
            movement_date DATE NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )`,
        },
      ];

  runSeq(createStatements, (createErr) => {
    if (createErr) {
      console.error('❌ Gagal membuat tabel akuntansi:', createErr.message);
      return finish(createErr);
    }

    const coaInsert = mysql
      ? `INSERT IGNORE INTO chart_of_accounts (code, name, type, subtype, normal_balance, is_system) VALUES (?, ?, ?, ?, ?, 1)`
      : `INSERT OR IGNORE INTO chart_of_accounts (code, name, type, subtype, normal_balance, is_system) VALUES (?, ?, ?, ?, ?, 1)`;
    const settingInsert = mysql
      ? `INSERT IGNORE INTO accounting_settings (setting_key, setting_value) VALUES (?, ?)`
      : `INSERT OR IGNORE INTO accounting_settings (setting_key, setting_value) VALUES (?, ?)`;

    const seeds = [
      ...DEFAULT_COA.map((a) => ({
        sql: coaInsert,
        params: [a.code, a.name, a.type, a.subtype, a.normal_balance],
      })),
      ...Object.entries(DEFAULT_SETTINGS).map(([k, v]) => ({
        sql: settingInsert,
        params: [k, v],
      })),
    ];

    runSeq(seeds, (seedErr) => {
      if (seedErr) {
        console.error('❌ Gagal seed COA/pengaturan akuntansi:', seedErr.message);
        return finish(seedErr);
      }
      console.log('✅ Tabel akuntansi (COA, jurnal, valuasi) siap');
      finish(null);
    });
  });
};

module.exports = {
  ensureAccountingTables,
  DEFAULT_COA,
  DEFAULT_SETTINGS,
};
