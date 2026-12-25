const db = require('../database/db');

const DEFAULT_PRODUCT_TYPES = [
  'PPW MERAH',
  'KELEMAN PPW MERAH',
  'PPW HIJAU',
  'KELEMAN PPW HIJAU',
  'PPW BIRU',
  'KELEMAN PPW BIRU',
  'PPW MERAH 2',
  'PPW HIJAU 2',
  'PPW BIRU 2',
  'CUCIAN SAPON',
  'PP BENING',
  'PP BENING 2',
  'PP KUNING',
  'PPW MAMBO BLEJET',
  'KELEMAN BLEJET',
  'PPH',
  'KELEMAN PPH',
  'P3',
  'KELEMAN P3',
  'GELAS A',
  'GELAS B',
  'GINASTEL',
  'MONTY',
  'BLW MERAH',
  'BLW HIJAU/KUNING',
  'BLW BIRU',
  'BLW HITAM',
  'TONG/JUGEN',
  'BLP',
  'NASO SUPER',
  'NASO 1',
  'NASO 2',
  'NASO KALIMANTAN 2',
  'MESRAN MERAH',
  'MESRAN HIJAU/KUNING/OREN/GOLD',
  'MESRAN BIRU',
  'MESRAN ABU/HITAM',
  'TUTUP',
  'DECOLID',
  'TUTUP GALON/LD GALON',
  'GALON',
  'LDH',
  'LD MERAH',
  'LD ORANGE',
  'LD HIJAU',
  'LD MAMBO',
  'CINCIN',
  'KELEMAN PK',
  'INFUS',
  'RUM',
  'PP ABU'
];

let productTypesReady = false;
let productTypesInitializing = false;
const productTypesWaiters = [];

const finishProductTypesInitialization = (err) => {
  productTypesInitializing = false;
  if (!err) productTypesReady = true;
  const waiters = productTypesWaiters.splice(0);
  waiters.forEach((callback) => callback(err));
};

const ensureProductTypesTable = (callback) => {
  if (productTypesReady) return callback(null);
  productTypesWaiters.push(callback);
  if (productTypesInitializing) return;
  productTypesInitializing = true;

  const isMySql = db.adapterInfo?.type === 'mysql';
  const createSql = isMySql
    ? `CREATE TABLE IF NOT EXISTS product_types (
        id INT NOT NULL AUTO_INCREMENT,
        name VARCHAR(255) NOT NULL,
        sort_order INT NOT NULL DEFAULT 0,
        created_by INT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_product_types_name (name),
        CONSTRAINT fk_product_types_created_by
          FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB`
    : `CREATE TABLE IF NOT EXISTS product_types (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      )`;

  db.run(createSql, [], (createErr) => {
    if (createErr) {
      console.error('Error creating product_types table:', createErr);
      return finishProductTypesInitialization(createErr);
    }

    const priceAlterSql = isMySql
      ? 'ALTER TABLE product_types ADD COLUMN latest_price DECIMAL(18,3) NULL'
      : 'ALTER TABLE product_types ADD COLUMN latest_price REAL';

    db.run(priceAlterSql, [], (alterErr) => {
      if (alterErr && !/duplicate column/i.test(String(alterErr.message || ''))) {
        console.error('Error adding product_types.latest_price:', alterErr);
      }

      const insertSql = isMySql
        ? 'INSERT IGNORE INTO product_types (name, sort_order) VALUES (?, ?)'
        : 'INSERT OR IGNORE INTO product_types (name, sort_order) VALUES (?, ?)';
      let index = 0;

      const seedNext = () => {
        if (index >= DEFAULT_PRODUCT_TYPES.length) {
          return finishProductTypesInitialization(null);
        }
        const currentIndex = index++;
        db.run(insertSql, [DEFAULT_PRODUCT_TYPES[currentIndex], currentIndex + 1], (seedErr) => {
          if (seedErr) {
            console.error('Error seeding product types:', seedErr);
            return finishProductTypesInitialization(seedErr);
          }
          seedNext();
        });
      };

      db.get('SELECT COUNT(*) AS n FROM product_types', [], (countErr, row) => {
        if (!countErr && Number(row?.n) >= DEFAULT_PRODUCT_TYPES.length) {
          return finishProductTypesInitialization(null);
        }
        seedNext();
      });
    });
  });
};

const listProductTypes = (callback) => {
  ensureProductTypesTable((readyErr) => {
    if (readyErr) return callback(readyErr);
    db.all(
      `SELECT id, name, sort_order, latest_price, created_at, updated_at
       FROM product_types
       ORDER BY sort_order ASC, name ASC`,
      [],
      callback
    );
  });
};

const isDuplicateError = (err) =>
  Boolean(err?.message && (
    err.message.includes('UNIQUE constraint failed') ||
    err.message.includes('Duplicate entry')
  ));

module.exports = {
  DEFAULT_PRODUCT_TYPES,
  ensureProductTypesTable,
  listProductTypes,
  isDuplicateError
};
