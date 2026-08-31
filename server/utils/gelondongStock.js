const db = require('../database/db');

const DEFAULT_GELONDONG_TYPES = [
  'GELONDONG GELAS BERSIH',
  'GELONDONG GELAS KOTOR',
  'GELONDONG TUTUP BERSIH',
  'GELONDONG TUTUP KOTOR',
];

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

const createMasterPartyTable = (tableName, callback) => {
  const isMySql = isMySqlDb();
  const createSql = isMySql
    ? `CREATE TABLE IF NOT EXISTS ${tableName} (
        id INT NOT NULL AUTO_INCREMENT,
        name VARCHAR(255) NOT NULL,
        phone VARCHAR(100) NULL,
        address TEXT NULL,
        information TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_${tableName}_name (name)
      ) ENGINE=InnoDB`
    : `CREATE TABLE IF NOT EXISTS ${tableName} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        phone TEXT,
        address TEXT,
        information TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`;

  db.run(createSql, [], (createErr) => {
    if (createErr) {
      console.error(`Error creating ${tableName}:`, createErr);
      return callback(createErr);
    }
    callback(null);
  });
};

const seedNamesIntoTable = (tableName, names, callback) => {
  const isMySql = isMySqlDb();
  const insertSql = isMySql
    ? `INSERT IGNORE INTO ${tableName} (name) VALUES (?)`
    : `INSERT OR IGNORE INTO ${tableName} (name) VALUES (?)`;

  let index = 0;
  const next = () => {
    if (index >= names.length) return callback(null);
    const name = String(names[index] || '').trim().toUpperCase();
    index += 1;
    if (!name) return next();
    db.run(insertSql, [name], (err) => {
      if (err && !/duplicate|unique/i.test(String(err.message || ''))) {
        console.error(`Error seeding ${tableName}:`, err);
      }
      next();
    });
  };
  next();
};

const seedMastersFromExistingStock = (callback) => {
  db.all(
    `SELECT DISTINCT TRIM(supplier_gelas_name) AS name
     FROM gelondong_stock
     WHERE supplier_gelas_name IS NOT NULL AND TRIM(supplier_gelas_name) <> ''`,
    [],
    (supErr, supplierRows) => {
      if (supErr) {
        console.error('Error reading gelondong suppliers for seed:', supErr);
      }
      const supplierNames = (supplierRows || []).map((r) => r.name);
      seedNamesIntoTable('gelondong_suppliers', supplierNames, () => {
        db.all(
          `SELECT DISTINCT TRIM(jasa_giling_name) AS name
           FROM gelondong_stock
           WHERE jasa_giling_name IS NOT NULL AND TRIM(jasa_giling_name) <> ''`,
          [],
          (jasaErr, jasaRows) => {
            if (jasaErr) {
              console.error('Error reading jasa giling for seed:', jasaErr);
            }
            const jasaNames = (jasaRows || []).map((r) => r.name);
            seedNamesIntoTable('jasa_giling', jasaNames, () => callback(null));
          }
        );
      });
    }
  );
};

const ensureGelondongStockTable = (callback) => {
  if (ready) return callback(null);
  waiters.push(callback);
  if (initializing) return;
  initializing = true;

  const isMySql = isMySqlDb();
  const createSql = isMySql
    ? `CREATE TABLE IF NOT EXISTS gelondong_stock (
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
        potongan_persen DECIMAL(8,3) NOT NULL DEFAULT 0,
        dp_awal DECIMAL(18,3) NOT NULL DEFAULT 0,
        sisa_dp DECIMAL(18,3) NOT NULL DEFAULT 0,
        jasa_dp_awal DECIMAL(18,3) NOT NULL DEFAULT 0,
        jasa_sisa_dp DECIMAL(18,3) NOT NULL DEFAULT 0,
        ongkos_giling_per_kg DECIMAL(18,3) NOT NULL DEFAULT 0,
        ongkos_giling_total DECIMAL(18,3) NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'at_mill',
        milled_at DATETIME NULL,
        milled_date DATE NULL,
        milled_goods_name VARCHAR(255) NULL,
        milled_code VARCHAR(100) NULL,
        milled_weight DECIMAL(18,3) NULL,
        departure_date DATE NULL,
        incoming_stock_id INT NULL,
        created_by INT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_gelondong_status (status),
        KEY idx_gelondong_arrival (arrival_date),
        CONSTRAINT fk_gelondong_created_by
          FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB`
    : `CREATE TABLE IF NOT EXISTS gelondong_stock (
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
        potongan_persen REAL NOT NULL DEFAULT 0,
        dp_awal REAL NOT NULL DEFAULT 0,
        sisa_dp REAL NOT NULL DEFAULT 0,
        jasa_dp_awal REAL NOT NULL DEFAULT 0,
        jasa_sisa_dp REAL NOT NULL DEFAULT 0,
        ongkos_giling_per_kg REAL NOT NULL DEFAULT 0,
        ongkos_giling_total REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'at_mill',
        milled_at TEXT,
        milled_date TEXT,
        milled_goods_name TEXT,
        milled_code TEXT,
        milled_weight REAL,
        departure_date TEXT,
        incoming_stock_id INTEGER,
        created_by INTEGER,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      )`;

  db.run(createSql, [], (createErr) => {
    if (createErr) {
      console.error('Error creating gelondong_stock table:', createErr);
      return finish(createErr);
    }

    const alterColumns = isMySql
      ? [
          'ALTER TABLE gelondong_stock ADD COLUMN supplier_gelas_name VARCHAR(255) NULL',
          'ALTER TABLE gelondong_stock ADD COLUMN buy_price_per_kg DECIMAL(18,3) NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN buy_total DECIMAL(18,3) NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN ongkos_giling_per_kg DECIMAL(18,3) NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN ongkos_giling_total DECIMAL(18,3) NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN departure_date DATE NULL',
          'ALTER TABLE gelondong_stock ADD COLUMN departure_weight DECIMAL(18,3) NULL',
          'ALTER TABLE gelondong_stock ADD COLUMN departure_karung INT NULL',
          'ALTER TABLE gelondong_stock ADD COLUMN potongan_persen DECIMAL(8,3) NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN dp_awal DECIMAL(18,3) NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN sisa_dp DECIMAL(18,3) NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN jasa_dp_awal DECIMAL(18,3) NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN jasa_sisa_dp DECIMAL(18,3) NOT NULL DEFAULT 0',
        ]
      : [
          'ALTER TABLE gelondong_stock ADD COLUMN supplier_gelas_name TEXT',
          'ALTER TABLE gelondong_stock ADD COLUMN buy_price_per_kg REAL NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN buy_total REAL NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN ongkos_giling_per_kg REAL NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN ongkos_giling_total REAL NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN departure_date TEXT',
          'ALTER TABLE gelondong_stock ADD COLUMN departure_weight REAL',
          'ALTER TABLE gelondong_stock ADD COLUMN departure_karung INTEGER',
          'ALTER TABLE gelondong_stock ADD COLUMN potongan_persen REAL NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN dp_awal REAL NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN sisa_dp REAL NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN jasa_dp_awal REAL NOT NULL DEFAULT 0',
          'ALTER TABLE gelondong_stock ADD COLUMN jasa_sisa_dp REAL NOT NULL DEFAULT 0',
        ];

    let alterIndex = 0;
    const runAlters = () => {
      if (alterIndex >= alterColumns.length) {
        return seedProductTypes();
      }
      const sql = alterColumns[alterIndex];
      alterIndex += 1;
      db.run(sql, [], (alterErr) => {
        if (alterErr && !/duplicate column/i.test(String(alterErr.message || ''))) {
          console.error('Error altering gelondong_stock:', alterErr);
        }
        runAlters();
      });
    };

    const seedProductTypes = () => {
      const insertSql = isMySql
        ? 'INSERT IGNORE INTO product_types (name, sort_order) VALUES (?, ?)'
        : 'INSERT OR IGNORE INTO product_types (name, sort_order) VALUES (?, ?)';

      let index = 0;
      const seedNext = () => {
        if (index >= DEFAULT_GELONDONG_TYPES.length) {
          return ensureMasterTables();
        }
        const name = DEFAULT_GELONDONG_TYPES[index];
        const sortOrder = 9000 + index;
        index += 1;
        db.run(insertSql, [name, sortOrder], (seedErr) => {
          if (seedErr) {
            console.error('Error seeding gelondong product type:', seedErr);
          }
          seedNext();
        });
      };

      seedNext();
    };

    const ensureMasterTables = () => {
      createMasterPartyTable('gelondong_suppliers', (supErr) => {
        if (supErr) return finish(supErr);
        createMasterPartyTable('jasa_giling', (jasaErr) => {
          if (jasaErr) return finish(jasaErr);
          seedMastersFromExistingStock(() => finish(null));
        });
      });
    };

    runAlters();
  });
};

module.exports = {
  ensureGelondongStockTable,
  DEFAULT_GELONDONG_TYPES,
};
