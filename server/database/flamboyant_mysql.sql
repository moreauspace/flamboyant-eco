-- PHPMyAdmin / MySQL import file for CV. Flamboyant Plastik
-- Creates schema + default seed data (plants, wallets, users)

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE DATABASE IF NOT EXISTS flamboyant
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE flamboyant;

-- Drop in dependency order
DROP TABLE IF EXISTS month_closures;
DROP TABLE IF EXISTS stock_transactions;
DROP TABLE IF EXISTS stock;
DROP TABLE IF EXISTS otp_codes;
DROP TABLE IF EXISTS money_mutations;
DROP TABLE IF EXISTS money_accounts;
DROP TABLE IF EXISTS employee_debt_payments;
DROP TABLE IF EXISTS employee_debts;
DROP TABLE IF EXISTS weekly_payroll;
DROP TABLE IF EXISTS attendance;
DROP TABLE IF EXISTS salary_records;
DROP TABLE IF EXISTS employees;
DROP TABLE IF EXISTS cashflow;
DROP TABLE IF EXISTS customer_dp;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS payment_accounts;
DROP TABLE IF EXISTS supplier_dp;
DROP TABLE IF EXISTS suppliers;
DROP TABLE IF EXISTS factory_return_types;
DROP TABLE IF EXISTS gelondong_stock;
DROP TABLE IF EXISTS product_types;
DROP TABLE IF EXISTS outgoing_stock;
DROP TABLE IF EXISTS incoming_stock;
DROP TABLE IF EXISTS user_roles;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS plants;

-- =========================
-- Core tables
-- =========================

CREATE TABLE plants (
  id INT NOT NULL AUTO_INCREMENT,
  code VARCHAR(100) NOT NULL,
  name TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_plants_code (code)
) ENGINE=InnoDB;

CREATE TABLE users (
  id INT NOT NULL AUTO_INCREMENT,
  username VARCHAR(255) NOT NULL,
  password VARCHAR(255) NOT NULL,
  password_plain VARCHAR(255) NULL,
  role VARCHAR(50) NOT NULL,
  phone_number VARCHAR(50) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username)
) ENGINE=InnoDB;

CREATE TABLE user_roles (
  id INT NOT NULL AUTO_INCREMENT,
  user_id INT NOT NULL,
  role VARCHAR(50) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_roles_user_role (user_id, role),
  CONSTRAINT fk_user_roles_user
    FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE incoming_stock (
  id INT NOT NULL AUTO_INCREMENT,
  supplier_name TEXT NOT NULL,
  goods_name TEXT NOT NULL,
  weight DECIMAL(18,3) NOT NULL,
  price DECIMAL(18,6) NOT NULL,
  price_per_kg DECIMAL(18,6) NOT NULL,
  total_price DECIMAL(18,3) NOT NULL,
  code TEXT NOT NULL,
  arrival_date DATE NOT NULL,
  information TEXT,
  is_return_goods INT NOT NULL DEFAULT 0,
  return_reason TEXT,
  return_type VARCHAR(20) NULL COMMENT 'null=barang baru, supplier=retur ke supplier, factory=retur pabrik',
  supplier_return_taken_at DATETIME NULL COMMENT 'diisi saat retur ke supplier sudah diambil',
  price_old DECIMAL(18,6) NULL,
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  jumlah_karung INT NOT NULL DEFAULT 0,
  synced INT NOT NULL DEFAULT 0,
  dp_awal DECIMAL(18,3) NOT NULL DEFAULT 0,
  sisa_dp DECIMAL(18,3) NOT NULL DEFAULT 0,
  potongan_persen DECIMAL(18,3) NOT NULL DEFAULT 0,
  ongkos_mode VARCHAR(50) NOT NULL DEFAULT 'none',
  ongkos_total_berat DECIMAL(18,3) NOT NULL DEFAULT 0,
  ongkos_harga DECIMAL(18,3) NOT NULL DEFAULT 0,
  ongkos_total DECIMAL(18,3) NOT NULL DEFAULT 0,
  ongkos_harga_tonase DECIMAL(18,3) NOT NULL DEFAULT 0,
  ongkos_harga_non_tonase DECIMAL(18,3) NOT NULL DEFAULT 0,
  ongkos_keterangan TEXT,
  ongkos_keterangan_non_tonase TEXT,
  payment_paid_amount DECIMAL(18,3) NOT NULL DEFAULT 0,
  payment_status VARCHAR(50) NOT NULL DEFAULT 'unpaid',
  barter_id INT NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_incoming_stock_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE outgoing_stock (
  id INT NOT NULL AUTO_INCREMENT,
  customer_name TEXT NOT NULL,
  customer_address TEXT,
  departure_date DATE NOT NULL,
  account_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  supplier_code VARCHAR(100) NULL,
  nama_sopir TEXT,
  jenis_kendaraan TEXT,
  plat_nomor TEXT,
  weight DECIMAL(18,3) NOT NULL,
  speleng DECIMAL(18,3) NOT NULL DEFAULT 0,
  quantity INT NOT NULL,
  buy_price DECIMAL(18,3) NOT NULL,
  sell_price DECIMAL(18,3) NOT NULL,
  revenue_before_fee DECIMAL(18,3) NOT NULL,
  revenue_after_fee DECIMAL(18,3) NOT NULL,
  payment_status VARCHAR(50) NOT NULL,
  information TEXT,
  dp_awal DECIMAL(18,3) NOT NULL DEFAULT 0,
  sisa_dp DECIMAL(18,3) NOT NULL DEFAULT 0,
  payment_paid_amount DECIMAL(18,3) NOT NULL DEFAULT 0,
  potongan_kualitas DECIMAL(18,3) NOT NULL DEFAULT 0,
  potongan_alasan TEXT,
  received_weight DECIMAL(18,3) NULL,
  received_quantity INT NULL,
  tanda_terima_at DATETIME NULL,
  bek TEXT,
  ongkos DECIMAL(18,3) NOT NULL DEFAULT 0,
  susut_kg DECIMAL(18,3) NOT NULL DEFAULT 0,
  retur_amount DECIMAL(18,3) NOT NULL DEFAULT 0,
  rekap_notes TEXT,
  factory_return_taken_at DATETIME NULL COMMENT 'diisi saat retur dari Tanda Terima sudah diproses/diambil',
  bypass_warehouse TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = kirim langsung dari retur, tidak potong stok gudang',
  source_factory_return_id INT NULL COMMENT 'outgoing_stock.id sumber retur untuk kirim langsung',
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  barter_id INT NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_outgoing_stock_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE barter_transactions (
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
  CONSTRAINT fk_barter_created_by FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE barter_items (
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
) ENGINE=InnoDB;

CREATE TABLE product_types (
  id INT NOT NULL AUTO_INCREMENT,
  name VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_product_types_name (name),
  CONSTRAINT fk_product_types_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
    ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE factory_return_types (
  id INT NOT NULL AUTO_INCREMENT,
  name VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_factory_return_types_name (name),
  CONSTRAINT fk_factory_return_types_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
    ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE gelondong_stock (
  id INT NOT NULL AUTO_INCREMENT,
  jasa_giling_name VARCHAR(255) NOT NULL,
  goods_name VARCHAR(255) NOT NULL,
  weight DECIMAL(18,3) NOT NULL DEFAULT 0,
  jumlah_karung INT NOT NULL DEFAULT 0,
  arrival_date DATE NOT NULL,
  information TEXT NULL,
  supplier_gelas_name VARCHAR(255) NULL,
  buy_price_per_kg DECIMAL(18,3) NOT NULL DEFAULT 0,
  buy_total DECIMAL(18,3) NOT NULL DEFAULT 0,
  ongkos_giling_per_kg DECIMAL(18,3) NOT NULL DEFAULT 0,
  ongkos_giling_total DECIMAL(18,3) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'at_mill',
  milled_at DATETIME NULL,
  milled_date DATE NULL,
  milled_goods_name VARCHAR(255) NULL,
  milled_code VARCHAR(100) NULL,
  milled_weight DECIMAL(18,3) NULL,
  incoming_stock_id INT NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_gelondong_status (status),
  KEY idx_gelondong_arrival (arrival_date),
  CONSTRAINT fk_gelondong_created_by
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE jadwal_drivers (
  id VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  phone VARCHAR(100) NULL,
  vehicle VARCHAR(255) NULL,
  plate_number VARCHAR(100) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB;

CREATE TABLE jadwal_factories (
  id VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  address TEXT NULL,
  phone VARCHAR(100) NULL,
  contact_person VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB;

CREATE TABLE jadwal_schedules (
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
) ENGINE=InnoDB;

CREATE TABLE customers (
  id INT NOT NULL AUTO_INCREMENT,
  customer_name VARCHAR(255) NOT NULL,
  phone TEXT,
  address TEXT,
  information TEXT,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_customers_customer_name (customer_name),
  CONSTRAINT fk_customers_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE payment_accounts (
  id INT NOT NULL AUTO_INCREMENT,
  account_name VARCHAR(255) NOT NULL,
  bank_name VARCHAR(255) NOT NULL,
  account_number VARCHAR(100) NOT NULL,
  is_invoice TINYINT(1) NOT NULL DEFAULT 0,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_payment_accounts_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE customer_dp (
  id INT NOT NULL AUTO_INCREMENT,
  customer_name TEXT NOT NULL,
  amount DECIMAL(18,3) NOT NULL,
  payment_date DATE NOT NULL,
  notes TEXT,
  status VARCHAR(50) NOT NULL DEFAULT 'aktif',
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_customer_dp_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE suppliers (
  id INT NOT NULL AUTO_INCREMENT,
  supplier_name VARCHAR(255) NOT NULL,
  supplier_code VARCHAR(100) NULL,
  phone TEXT,
  address TEXT,
  account_owner TEXT,
  bank_name TEXT,
  account_number TEXT,
  information TEXT,
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_suppliers_supplier_code (supplier_code),
  CONSTRAINT fk_suppliers_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE supplier_dp (
  id INT NOT NULL AUTO_INCREMENT,
  supplier_name TEXT NOT NULL,
  amount DECIMAL(18,3) NOT NULL,
  payment_date DATE NOT NULL,
  notes TEXT,
  remaining_amount DECIMAL(18,3) NOT NULL DEFAULT 0,
  status VARCHAR(50) NOT NULL DEFAULT 'aktif',
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_supplier_dp_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

-- =========================
-- Accounting tables
-- =========================

CREATE TABLE cashflow (
  id INT NOT NULL AUTO_INCREMENT,
  type VARCHAR(20) NOT NULL,
  amount DECIMAL(18,3) NOT NULL,
  description TEXT NOT NULL,
  date DATE NOT NULL,
  information TEXT,
  plant_id INT NOT NULL DEFAULT 1,
  category VARCHAR(100) NOT NULL DEFAULT 'Lain-lain',
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_cashflow_created_by
    FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_cashflow_plant
    FOREIGN KEY (plant_id) REFERENCES plants(id)
) ENGINE=InnoDB;

CREATE TABLE employees (
  id INT NOT NULL AUTO_INCREMENT,
  name TEXT NOT NULL,
  position TEXT NOT NULL,
  plant_id INT NOT NULL,
  base_salary DECIMAL(18,3) NOT NULL,
  salary_type VARCHAR(20) NOT NULL DEFAULT 'daily',
  phone TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_employees_plant
    FOREIGN KEY (plant_id) REFERENCES plants(id),
  CONSTRAINT fk_employees_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE salary_records (
  id INT NOT NULL AUTO_INCREMENT,
  employee_id INT NOT NULL,
  plant_id INT NOT NULL,
  month INT NOT NULL,
  year INT NOT NULL,
  base_salary DECIMAL(18,3) NOT NULL,
  bonus DECIMAL(18,3) NOT NULL DEFAULT 0,
  deduction DECIMAL(18,3) NOT NULL DEFAULT 0,
  total_amount DECIMAL(18,3) NOT NULL,
  payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid',
  payment_date DATE,
  notes TEXT,
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_salary_records_employee_month_year (employee_id, month, year),
  CONSTRAINT fk_salary_records_employee
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_salary_records_plant
    FOREIGN KEY (plant_id) REFERENCES plants(id),
  CONSTRAINT fk_salary_records_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE attendance (
  id INT NOT NULL AUTO_INCREMENT,
  employee_id INT NOT NULL,
  plant_id INT NOT NULL,
  date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'present',
  notes TEXT,
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_employee_date (employee_id, date),
  CONSTRAINT fk_attendance_employee
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_attendance_plant
    FOREIGN KEY (plant_id) REFERENCES plants(id),
  CONSTRAINT fk_attendance_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE weekly_payroll (
  id INT NOT NULL AUTO_INCREMENT,
  employee_id INT NOT NULL,
  plant_id INT NOT NULL,
  week_start DATE NOT NULL,
  week_end DATE NOT NULL,
  weekly_salary DECIMAL(18,3) NOT NULL,
  daily_rate DECIMAL(18,3) NOT NULL,
  days_present DECIMAL(18,3) NOT NULL DEFAULT 0,
  days_expected INT NOT NULL DEFAULT 6,
  earned_amount DECIMAL(18,3) NOT NULL,
  bonus DECIMAL(18,3) NOT NULL DEFAULT 0,
  deduction DECIMAL(18,3) NOT NULL DEFAULT 0,
  total_amount DECIMAL(18,3) NOT NULL,
  payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid',
  payment_date DATE,
  notes TEXT,
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_weekly_payroll_employee_week_start (employee_id, week_start),
  CONSTRAINT fk_weekly_payroll_employee
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_weekly_payroll_plant
    FOREIGN KEY (plant_id) REFERENCES plants(id),
  CONSTRAINT fk_weekly_payroll_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE employee_debts (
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
  CONSTRAINT fk_employee_debts_employee
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_employee_debts_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE employee_debt_payments (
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
  CONSTRAINT fk_employee_debt_payments_debt
    FOREIGN KEY (debt_id) REFERENCES employee_debts(id) ON DELETE CASCADE,
  CONSTRAINT fk_employee_debt_payments_payroll
    FOREIGN KEY (weekly_payroll_id) REFERENCES weekly_payroll(id) ON DELETE SET NULL,
  CONSTRAINT fk_employee_debt_payments_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE money_accounts (
  id INT NOT NULL AUTO_INCREMENT,
  name TEXT NOT NULL,
  type VARCHAR(10) NOT NULL,
  bank_name TEXT,
  account_number TEXT,
  plant_id INT,
  opening_balance DECIMAL(18,3) NOT NULL DEFAULT 0,
  is_active INT NOT NULL DEFAULT 1,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_money_accounts_plant
    FOREIGN KEY (plant_id) REFERENCES plants(id),
  CONSTRAINT fk_money_accounts_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE money_mutations (
  id INT NOT NULL AUTO_INCREMENT,
  account_id INT NOT NULL,
  direction VARCHAR(3) NOT NULL,
  amount DECIMAL(18,3) NOT NULL,
  date DATE NOT NULL,
  category VARCHAR(100) DEFAULT 'Lain-lain',
  description TEXT,
  plant_id INT,
  source_type VARCHAR(50) NOT NULL DEFAULT 'manual',
  source_key VARCHAR(255) NOT NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_money_mutations_source (source_type, source_key),
  CONSTRAINT fk_money_mutations_account
    FOREIGN KEY (account_id) REFERENCES money_accounts(id),
  CONSTRAINT fk_money_mutations_plant
    FOREIGN KEY (plant_id) REFERENCES plants(id),
  CONSTRAINT fk_money_mutations_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

-- =========================
-- Stock tables
-- =========================

CREATE TABLE otp_codes (
  id INT NOT NULL AUTO_INCREMENT,
  username VARCHAR(255) NOT NULL,
  code VARCHAR(50) NOT NULL,
  expires_at DATETIME NOT NULL,
  used INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_otp_codes_username (username)
) ENGINE=InnoDB;

CREATE TABLE stock (
  id INT NOT NULL AUTO_INCREMENT,
  goods_name TEXT NOT NULL,
  quantity DECIMAL(18,3) NOT NULL,
  unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  month INT NOT NULL,
  year INT NOT NULL,
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  source VARCHAR(50) NOT NULL DEFAULT 'manual',
  PRIMARY KEY (id),
  CONSTRAINT fk_stock_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE stock_transactions (
  id INT NOT NULL AUTO_INCREMENT,
  stock_id INT NOT NULL,
  transaction_type VARCHAR(20) NOT NULL,
  quantity DECIMAL(18,3) NOT NULL,
  notes TEXT,
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_stock_transactions_stock
    FOREIGN KEY (stock_id) REFERENCES stock(id),
  CONSTRAINT fk_stock_transactions_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE month_closures (
  id INT NOT NULL AUTO_INCREMENT,
  month INT NOT NULL,
  year INT NOT NULL,
  closed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_by INT NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_month_closures_month_year (month, year),
  CONSTRAINT fk_month_closures_closed_by
    FOREIGN KEY (closed_by) REFERENCES users(id)
) ENGINE=InnoDB;

-- =========================
-- Akuntansi formal (double-entry)
-- =========================

CREATE TABLE chart_of_accounts (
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
) ENGINE=InnoDB;

CREATE TABLE journal_entries (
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
) ENGINE=InnoDB;

CREATE TABLE journal_lines (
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
) ENGINE=InnoDB;

CREATE TABLE accounting_settings (
  setting_key VARCHAR(60) NOT NULL,
  setting_value TEXT,
  PRIMARY KEY (setting_key)
) ENGINE=InnoDB;

CREATE TABLE inventory_valuation (
  id INT NOT NULL AUTO_INCREMENT,
  product_name VARCHAR(191) NOT NULL,
  quantity DECIMAL(20,3) NOT NULL DEFAULT 0,
  total_value DECIMAL(20,3) NOT NULL DEFAULT 0,
  avg_cost DECIMAL(20,6) NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_inv_product (product_name)
) ENGINE=InnoDB;

CREATE TABLE inventory_cost_movements (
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
) ENGINE=InnoDB;

-- =========================
-- Seed default data
-- =========================

-- Plants (pabrik)
INSERT INTO plants (id, code, name) VALUES
  (1, 'gilingan', 'Flamboyant Plastik Gilingan'),
  (2, 'pet', 'Flamboyant Plastik PET');

-- Users (password hashes use bcryptjs with saltRounds=10 from the existing project)
-- manager123 / purchasing123 / sales123 / accounting123
INSERT INTO users (id, username, password, password_plain, role, phone_number) VALUES
  (1, 'manager', '$2a$10$XFlR4z8vb6Y6EwyvKbK4DuSubOXcMQusOvUS1zb0.ZDHO7gW5emCm', 'manager123', 'manager', '+6281234567890'),
  (2, 'purchasing', '$2a$10$eh0V8KPFxOJf2k1XjrcpWOyhI3KIB8lGJKDL1gmvaWLAE8Gq.zK/S', 'purchasing123', 'purchasing', '+6281111111111'),
  (3, 'sales', '$2a$10$TTUHhptdeREXzz1Yuh5.Q.JWeN96dTMe1J0xAGCO5uUcRo2qN11tu', 'sales123', 'sales', '+6282222222222'),
  (4, 'accounting', '$2a$10$ORlHpyaUu/gH0gYry6CQ1OooIrMycDS1zxdekQkIdHxfEMJGVj/xy', 'accounting123', 'accounting', '+6283333333333');

-- Default wallets (hanya Gilingan aktif di akuntansi; PET nonaktif)
INSERT INTO money_accounts (id, name, type, bank_name, account_number, plant_id, opening_balance, is_active, created_by) VALUES
  (1, 'Kas Gilingan', 'kas', NULL, NULL, 1, 0, 1, NULL),
  (2, 'Kas PET', 'kas', NULL, NULL, 2, 0, 0, NULL),
  (3, 'Bank Gilingan', 'bank', 'BCA', '-', 1, 0, 1, NULL),
  (4, 'Bank PET', 'bank', 'BCA', '-', 2, 0, 0, NULL);

SET FOREIGN_KEY_CHECKS = 1;
