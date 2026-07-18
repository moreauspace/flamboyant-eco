const db = require('../database/db');

const DEFAULT_PRODUCT_TYPES = [
  'PPW MERAH', 'PPW HIJAU', 'PPW BIRU', 'PPW MERAH MAMBO', 'PPW HIJAU MAMBO',
  'PPW BIRU MAMBO', 'PP BENING', 'PP KUNING', 'PP MAMBO', 'PP MAMBO BLEJIT',
  'PPH', 'P3', 'GELAS A', 'GELAS B', 'GINASTEL', 'MONTY', 'BLW MERAH',
  'BLW HIJAU/KUNING', 'BLW BIRU', 'BLW HITAM', 'BLP', 'NASO', 'MESRAN MERAH',
  'MESRAN HIJAU/KUNIN', 'MESRAN BIRU', 'MESRAN HITAM', 'ABU', 'TUTUP',
  'DECOLID', 'TUTUP GALON', 'LD GALON', 'LDH', 'LD MERAH', 'LD ORANGE',
  'LD HIJAU', 'LD MAMBO', 'CINCIN', 'KELEMAN PK', 'KELEMAN HITAM',
  'KELEMAN MAMBO', 'KELEMAN PUTIH', 'KELEMAN HIJAU', 'KELEMAN BIRU',
  'KELEMAN MERAH', 'INFUS', 'RUM', 'PP ABU'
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

    seedNext();
  });
};

const listProductTypes = (callback) => {
  ensureProductTypesTable((readyErr) => {
    if (readyErr) return callback(readyErr);
    db.all(
      `SELECT id, name, sort_order, created_at, updated_at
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
