const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = path.join(__dirname, 'flamboyant.db');
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Error opening database:', err);
  } else {
    console.log('Database connected successfully');
  }
});

// Initialize database
db.serialize(() => {
  // Users table
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    password_plain TEXT,
    role TEXT NOT NULL CHECK(role IN ('purchasing', 'sales', 'accounting', 'manager')),
    phone_number TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`ALTER TABLE users ADD COLUMN password_plain TEXT`, () => {});

  // User roles table for multiple roles support
  db.run(`CREATE TABLE IF NOT EXISTS user_roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('purchasing', 'sales', 'accounting', 'manager')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE(user_id, role)
  )`);

  // Incoming stock (Purchasing)
  db.run(`CREATE TABLE IF NOT EXISTS incoming_stock (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier_name TEXT NOT NULL,
    goods_name TEXT NOT NULL,
    weight REAL NOT NULL,
    price_per_kg REAL NOT NULL,
    total_price REAL NOT NULL,
    code TEXT NOT NULL,
    arrival_date DATE NOT NULL,
    information TEXT,
    is_return_goods INTEGER DEFAULT 0,
    return_reason TEXT,
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id)
  )`);

  // Add total_price column if it doesn't exist (migration)
  db.run(`ALTER TABLE incoming_stock ADD COLUMN total_price REAL`, (err) => {
    // Ignore error if column already exists
  });
  
  // Add price_per_kg column if it doesn't exist (migration)
  db.run(`ALTER TABLE incoming_stock ADD COLUMN price_per_kg REAL`, (err) => {
    // Ignore error if column already exists
    // Migrate existing price to price_per_kg
    db.run(`UPDATE incoming_stock SET price_per_kg = price WHERE price_per_kg IS NULL`, (err) => {});
    db.run(`UPDATE incoming_stock SET total_price = weight * price_per_kg WHERE total_price IS NULL`, (err) => {});
  });

  // Add is_return_goods column if it doesn't exist (migration)
  db.run(`ALTER TABLE incoming_stock ADD COLUMN is_return_goods INTEGER DEFAULT 0`, (err) => {
    // Ignore error if column already exists
  });

  // Add return_reason column if it doesn't exist (migration)
  db.run(`ALTER TABLE incoming_stock ADD COLUMN return_reason TEXT`, (err) => {
    // Ignore error if column already exists
  });

  // return_type: null = barang baru, 'supplier' = retur ke supplier (di nota), 'factory' = retur pabrik
  db.run(`ALTER TABLE incoming_stock ADD COLUMN return_type TEXT`, (err) => {
    // Ignore error if column already exists
  });
  db.run(
    `UPDATE incoming_stock SET return_type = 'factory' WHERE is_return_goods = 1 AND (return_type IS NULL OR return_type = '')`,
    (err) => {}
  );

  // Diisi saat barang retur ke supplier sudah diambil
  db.run(`ALTER TABLE incoming_stock ADD COLUMN supplier_return_taken_at DATETIME`, (err) => {
    // Ignore error if column already exists
  });

  // Add jumlah_karung column if it doesn't exist (migration)
  db.run(`ALTER TABLE incoming_stock ADD COLUMN jumlah_karung INTEGER DEFAULT 0`, (err) => {
    // Ignore error if column already exists
  });

  // Add synced column to track which incoming stock items have been synced to stock table
  db.run(`ALTER TABLE incoming_stock ADD COLUMN synced INTEGER DEFAULT 0`, (err) => {
    // Ignore error if column already exists
  });

  // DP fields for nota pembelian (stored per row; same values per supplier/date when saved from form)
  db.run(`ALTER TABLE incoming_stock ADD COLUMN dp_awal REAL DEFAULT 0`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN sisa_dp REAL DEFAULT 0`, (err) => {
    // Ignore error if column already exists
  });

  db.run(`ALTER TABLE incoming_stock ADD COLUMN potongan_persen REAL DEFAULT 0`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN ongkos_mode TEXT DEFAULT 'none'`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN ongkos_total_berat REAL DEFAULT 0`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN ongkos_harga REAL DEFAULT 0`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN ongkos_total REAL DEFAULT 0`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN ongkos_harga_tonase REAL DEFAULT 0`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN ongkos_harga_non_tonase REAL DEFAULT 0`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN ongkos_keterangan TEXT`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN ongkos_keterangan_non_tonase TEXT`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN ongkos_ditanggung TEXT DEFAULT 'supplier'`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN ongkos_ditanggung_tonase TEXT DEFAULT 'supplier'`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN ongkos_ditanggung_non_tonase TEXT DEFAULT 'supplier'`, (err) => {
    db.run(
      `UPDATE incoming_stock
       SET ongkos_ditanggung_tonase = COALESCE(NULLIF(ongkos_ditanggung_tonase, ''), ongkos_ditanggung, 'supplier'),
           ongkos_ditanggung_non_tonase = COALESCE(NULLIF(ongkos_ditanggung_non_tonase, ''), ongkos_ditanggung, 'supplier')
       WHERE ongkos_ditanggung IS NOT NULL`,
      () => {}
    );
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN ongkos_extra TEXT`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN payment_paid_amount REAL DEFAULT 0`, (err) => {
    // Ignore error if column already exists
  });
  db.run(`ALTER TABLE incoming_stock ADD COLUMN payment_status TEXT DEFAULT 'unpaid'`, (err) => {
    db.run(`UPDATE incoming_stock SET payment_status = 'unpaid' WHERE payment_status IS NULL`, () => {});
  });

  db.run(`CREATE TABLE IF NOT EXISTS suppliers (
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
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS payment_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_name TEXT NOT NULL,
    bank_name TEXT NOT NULL,
    account_number TEXT NOT NULL,
    is_invoice INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id)
  )`);
  db.run(`ALTER TABLE payment_accounts ADD COLUMN is_invoice INTEGER NOT NULL DEFAULT 0`, () => {});

  db.run(`CREATE TABLE IF NOT EXISTS product_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS factory_return_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS gelondong_stock (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    jasa_giling_name TEXT NOT NULL,
    goods_name TEXT NOT NULL,
    weight REAL NOT NULL DEFAULT 0,
    jumlah_karung INTEGER NOT NULL DEFAULT 0,
    arrival_date TEXT NOT NULL,
    information TEXT,
    supplier_gelas_name TEXT,
    buy_price_per_kg REAL NOT NULL DEFAULT 0,
    buy_total REAL NOT NULL DEFAULT 0,
    ongkos_giling_per_kg REAL NOT NULL DEFAULT 0,
    ongkos_giling_total REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'at_mill',
    milled_at TEXT,
    milled_date TEXT,
    milled_goods_name TEXT,
    milled_code TEXT,
    milled_weight REAL,
    incoming_stock_id INTEGER,
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS supplier_dp (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier_name TEXT NOT NULL,
    amount REAL NOT NULL,
    payment_date DATE NOT NULL,
    notes TEXT,
    remaining_amount REAL DEFAULT 0,
    status TEXT DEFAULT 'available',
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id)
  )`);

  // Make old 'price' column nullable if it exists (migration to price_per_kg)
  // SQLite doesn't support ALTER COLUMN, so we'll just include it in INSERT with same value
  // This migration ensures old price column exists and can be set to NULL or same as price_per_kg

  // Outgoing stock (Sales)
  db.run(`CREATE TABLE IF NOT EXISTS outgoing_stock (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    departure_date DATE NOT NULL,
    account_name TEXT NOT NULL,
    product_name TEXT NOT NULL,
    weight REAL NOT NULL,
    quantity INTEGER NOT NULL,
    buy_price REAL NOT NULL,
    sell_price REAL NOT NULL,
    revenue_before_fee REAL NOT NULL,
    revenue_after_fee REAL NOT NULL,
    payment_status TEXT NOT NULL CHECK(payment_status IN ('paid', 'unpaid')),
    information TEXT,
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id)
  )`);

  // Tanda Terima + field rekap penjualan (outgoing)
  [
    'ALTER TABLE outgoing_stock ADD COLUMN received_weight REAL',
    'ALTER TABLE outgoing_stock ADD COLUMN received_quantity INTEGER',
    'ALTER TABLE outgoing_stock ADD COLUMN tanda_terima_at DATETIME',
    'ALTER TABLE outgoing_stock ADD COLUMN bek TEXT',
    'ALTER TABLE outgoing_stock ADD COLUMN ongkos REAL DEFAULT 0',
    'ALTER TABLE outgoing_stock ADD COLUMN susut_kg REAL DEFAULT 0',
    'ALTER TABLE outgoing_stock ADD COLUMN retur_amount REAL DEFAULT 0',
    'ALTER TABLE outgoing_stock ADD COLUMN rekap_notes TEXT',
    'ALTER TABLE outgoing_stock ADD COLUMN factory_return_taken_at DATETIME',
    'ALTER TABLE outgoing_stock ADD COLUMN tt_bruto REAL',
    'ALTER TABLE outgoing_stock ADD COLUMN tt_potongan_persen REAL DEFAULT 0',
    'ALTER TABLE outgoing_stock ADD COLUMN tt_disc_persen REAL DEFAULT 0',
    'ALTER TABLE outgoing_stock ADD COLUMN tt_manual INTEGER DEFAULT 0',
    'ALTER TABLE outgoing_stock ADD COLUMN retur_keterangan TEXT',
    'ALTER TABLE outgoing_stock ADD COLUMN bypass_warehouse INTEGER DEFAULT 0',
    'ALTER TABLE outgoing_stock ADD COLUMN source_factory_return_id INTEGER',
    'ALTER TABLE outgoing_stock ADD COLUMN nota_uid TEXT',
    'ALTER TABLE outgoing_stock ADD COLUMN lot_cuts TEXT',
  ].forEach((sql) => {
    db.run(sql, () => {});
  });

  // Plants (Pabrik)
  db.run(`CREATE TABLE IF NOT EXISTS plants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`INSERT OR IGNORE INTO plants (id, code, name) VALUES (1, 'gilingan', 'Flamboyant Plastik Gilingan')`);
  db.run(`INSERT OR IGNORE INTO plants (id, code, name) VALUES (2, 'pet', 'Flamboyant Plastik PET')`);

  // Cashflow (Accounting)
  db.run(`CREATE TABLE IF NOT EXISTS cashflow (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK(type IN ('income', 'outcome')),
    amount REAL NOT NULL,
    description TEXT NOT NULL,
    date DATE NOT NULL,
    information TEXT,
    plant_id INTEGER NOT NULL DEFAULT 1,
    category TEXT DEFAULT 'Lain-lain',
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id),
    FOREIGN KEY (plant_id) REFERENCES plants(id)
  )`);

  db.run(`ALTER TABLE cashflow ADD COLUMN plant_id INTEGER DEFAULT 1`, (err) => {
    db.run(`UPDATE cashflow SET plant_id = 1 WHERE plant_id IS NULL`, () => {});
  });
  db.run(`ALTER TABLE cashflow ADD COLUMN category TEXT DEFAULT 'Lain-lain'`, (err) => {
    db.run(`UPDATE cashflow SET category = 'Lain-lain' WHERE category IS NULL`, () => {});
  });

  // Employees (Karyawan)
  db.run(`CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    position TEXT NOT NULL,
    plant_id INTEGER NOT NULL,
    base_salary REAL NOT NULL,
    salary_type TEXT NOT NULL DEFAULT 'daily',
    phone TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (plant_id) REFERENCES plants(id),
    FOREIGN KEY (created_by) REFERENCES users(id)
  )`);
  db.run(`ALTER TABLE employees ADD COLUMN salary_type TEXT NOT NULL DEFAULT 'daily'`, () => {});

  // Salary records (legacy bulanan — tetap untuk data lama)
  db.run(`CREATE TABLE IF NOT EXISTS salary_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL,
    plant_id INTEGER NOT NULL,
    month INTEGER NOT NULL CHECK(month BETWEEN 1 AND 12),
    year INTEGER NOT NULL,
    base_salary REAL NOT NULL,
    bonus REAL DEFAULT 0,
    deduction REAL DEFAULT 0,
    total_amount REAL NOT NULL,
    payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK(payment_status IN ('paid', 'unpaid')),
    payment_date DATE,
    notes TEXT,
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
    FOREIGN KEY (plant_id) REFERENCES plants(id),
    FOREIGN KEY (created_by) REFERENCES users(id),
    UNIQUE(employee_id, month, year)
  )`);

  // Presensi kehadiran harian (Senin–Sabtu)
  db.run(`CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL,
    plant_id INTEGER NOT NULL,
    date DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'present' CHECK(status IN ('present', 'absent', 'half_day', 'leave')),
    notes TEXT,
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
    FOREIGN KEY (plant_id) REFERENCES plants(id),
    FOREIGN KEY (created_by) REFERENCES users(id),
    UNIQUE(employee_id, date)
  )`);

  // Gaji per hari, dibayar mingguan (hari Sabtu)
  db.run(`CREATE TABLE IF NOT EXISTS weekly_payroll (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL,
    plant_id INTEGER NOT NULL,
    week_start DATE NOT NULL,
    week_end DATE NOT NULL,
    weekly_salary REAL NOT NULL,
    daily_rate REAL NOT NULL,
    days_present REAL NOT NULL DEFAULT 0,
    days_expected INTEGER NOT NULL DEFAULT 6,
    earned_amount REAL NOT NULL,
    bonus REAL DEFAULT 0,
    deduction REAL DEFAULT 0,
    total_amount REAL NOT NULL,
    payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK(payment_status IN ('paid', 'unpaid')),
    payment_date DATE,
    notes TEXT,
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
    FOREIGN KEY (plant_id) REFERENCES plants(id),
    FOREIGN KEY (created_by) REFERENCES users(id),
    UNIQUE(employee_id, week_start)
  )`);

  // Utang karyawan
  db.run(`CREATE TABLE IF NOT EXISTS employee_debts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL,
    amount REAL NOT NULL,
    remaining_amount REAL NOT NULL,
    description TEXT,
    debt_date DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'partial', 'paid')),
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS employee_debt_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    debt_id INTEGER NOT NULL,
    amount REAL NOT NULL,
    payment_date DATE NOT NULL,
    method TEXT NOT NULL DEFAULT 'manual' CHECK(method IN ('manual', 'salary')),
    weekly_payroll_id INTEGER,
    notes TEXT,
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (debt_id) REFERENCES employee_debts(id) ON DELETE CASCADE,
    FOREIGN KEY (weekly_payroll_id) REFERENCES weekly_payroll(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users(id)
  )`);

  // Kas & Rekening Bank (wallet perusahaan)
  db.run(`CREATE TABLE IF NOT EXISTS money_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('kas', 'bank')),
    bank_name TEXT,
    account_number TEXT,
    plant_id INTEGER,
    opening_balance REAL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (plant_id) REFERENCES plants(id),
    FOREIGN KEY (created_by) REFERENCES users(id)
  )`);

  // Mutasi kas/bank — sumber kebenaran laporan keuangan
  db.run(`CREATE TABLE IF NOT EXISTS money_mutations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    direction TEXT NOT NULL CHECK(direction IN ('in', 'out')),
    amount REAL NOT NULL,
    date DATE NOT NULL,
    category TEXT DEFAULT 'Lain-lain',
    description TEXT,
    plant_id INTEGER,
    source_type TEXT NOT NULL DEFAULT 'manual',
    source_key TEXT NOT NULL,
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (account_id) REFERENCES money_accounts(id),
    FOREIGN KEY (plant_id) REFERENCES plants(id),
    FOREIGN KEY (created_by) REFERENCES users(id),
    UNIQUE(source_type, source_key)
  )`);

  // Seed default wallets (Kas + Bank Gilingan; PET nonaktif untuk akuntansi)
  db.run(
    `INSERT OR IGNORE INTO money_accounts (id, name, type, bank_name, account_number, plant_id, opening_balance, is_active)
     VALUES
     (1, 'Kas Gilingan', 'kas', NULL, NULL, 1, 0, 1),
     (2, 'Kas PET', 'kas', NULL, NULL, 2, 0, 0),
     (3, 'Bank Gilingan', 'bank', 'BCA', '-', 1, 0, 1),
     (4, 'Bank PET', 'bank', 'BCA', '-', 2, 0, 0)`
  );

  // Migrasi: Bank Utama → Bank Gilingan; nonaktifkan dompet PET
  db.run(
    `UPDATE money_accounts
     SET name = 'Bank Gilingan', plant_id = 1, bank_name = COALESCE(bank_name, 'BCA')
     WHERE name = 'Bank Utama' OR (id = 3 AND type = 'bank' AND (plant_id IS NULL OR name = 'Bank Utama'))`
  );
  db.run(
    `UPDATE money_accounts SET is_active = 0
     WHERE plant_id = 2 OR LOWER(name) LIKE '%pet%'`
  );
  db.run(`DELETE FROM money_mutations WHERE source_type IN ('tagihan_supplier', 'tagihan_customer')`);

  // OTP table
  db.run(`CREATE TABLE IF NOT EXISTS otp_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    code TEXT NOT NULL,
    expires_at DATETIME NOT NULL,
    used INTEGER DEFAULT 0
  )`);

  // Stock Management tables
  db.run(`CREATE TABLE IF NOT EXISTS stock (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    goods_name TEXT NOT NULL,
    quantity REAL NOT NULL,
    unit TEXT DEFAULT 'kg',
    month INTEGER NOT NULL,
    year INTEGER NOT NULL,
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id)
  )`);

  // Add source column to stock table to track where stock came from
  db.run(`ALTER TABLE stock ADD COLUMN source TEXT DEFAULT 'manual'`, (err) => {
    // Ignore error if column already exists
  });

  db.run(`CREATE TABLE IF NOT EXISTS stock_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stock_id INTEGER NOT NULL,
    transaction_type TEXT NOT NULL CHECK(transaction_type IN ('in', 'out', 'adjustment')),
    quantity REAL NOT NULL,
    notes TEXT,
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (stock_id) REFERENCES stock(id),
    FOREIGN KEY (created_by) REFERENCES users(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS month_closures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    month INTEGER NOT NULL,
    year INTEGER NOT NULL,
    closed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    closed_by INTEGER NOT NULL,
    FOREIGN KEY (closed_by) REFERENCES users(id),
    UNIQUE(month, year)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS barter_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    barter_code TEXT NOT NULL UNIQUE,
    customer_name TEXT NOT NULL,
    customer_address TEXT,
    barter_date DATE NOT NULL,
    account_name TEXT NOT NULL,
    total_nilai_keluar REAL NOT NULL DEFAULT 0,
    total_nilai_masuk REAL NOT NULL DEFAULT 0,
    selisih REAL NOT NULL DEFAULT 0,
    settlement_direction TEXT NOT NULL DEFAULT 'even',
    notes TEXT,
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS barter_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    barter_id INTEGER NOT NULL,
    direction TEXT NOT NULL,
    product_name TEXT NOT NULL,
    supplier_code TEXT,
    weight REAL NOT NULL DEFAULT 0,
    quantity INTEGER NOT NULL DEFAULT 0,
    price REAL NOT NULL DEFAULT 0,
    line_total REAL NOT NULL DEFAULT 0,
    outgoing_stock_id INTEGER,
    incoming_stock_id INTEGER,
    FOREIGN KEY (barter_id) REFERENCES barter_transactions(id) ON DELETE CASCADE
  )`);

  db.run(`ALTER TABLE outgoing_stock ADD COLUMN barter_id INTEGER`, () => {});
  db.run(`ALTER TABLE outgoing_stock ADD COLUMN is_barter INTEGER DEFAULT 0`, () => {});
  db.run(`ALTER TABLE incoming_stock ADD COLUMN barter_id INTEGER`, () => {});

  // Create default manager account (username: manager, password: manager123)
  const defaultPassword = bcrypt.hashSync('manager123', 10);
  db.run(`INSERT OR IGNORE INTO users (username, password, password_plain, role, phone_number) 
    VALUES (?, ?, ?, ?, ?)`, 
    ['manager', defaultPassword, 'manager123', 'manager', '+6281234567890'], 
    (err) => {
      if (err) console.error('Error creating default manager:', err);
    }
  );

  // Create default accounts for each role
  const defaultAccounts = [
    { username: 'purchasing', password: 'purchasing123', role: 'purchasing', phone: '+6281111111111' },
    { username: 'sales', password: 'sales123', role: 'sales', phone: '+6282222222222' },
    { username: 'accounting', password: 'accounting123', role: 'accounting', phone: '+6283333333333' }
  ];

  defaultAccounts.forEach(account => {
    const hashedPassword = bcrypt.hashSync(account.password, 10);
    db.run(`INSERT OR IGNORE INTO users (username, password, password_plain, role, phone_number) 
      VALUES (?, ?, ?, ?, ?)`, 
      [account.username, hashedPassword, account.password, account.role, account.phone], 
      (err) => {
        if (err) console.error(`Error creating default ${account.role}:`, err);
      }
    );
  });

  // Backfill password_plain for existing rows that still only have bcrypt hashes
  const { ensurePasswordPlainColumn } = require('../utils/passwordVisible');
  ensurePasswordPlainColumn(db);

  console.log('Database initialization completed');
});

module.exports = db;

