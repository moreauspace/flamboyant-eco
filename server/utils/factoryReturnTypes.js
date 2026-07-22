const db = require('../database/db');

let factoryReturnTypesReady = false;
let factoryReturnTypesInitializing = false;
const factoryReturnTypesWaiters = [];

const finishFactoryReturnTypesInitialization = (err) => {
  factoryReturnTypesInitializing = false;
  if (!err) factoryReturnTypesReady = true;
  const waiters = factoryReturnTypesWaiters.splice(0);
  waiters.forEach((callback) => callback(err));
};

const ensureFactoryReturnTypesTable = (callback) => {
  if (factoryReturnTypesReady) return callback(null);
  factoryReturnTypesWaiters.push(callback);
  if (factoryReturnTypesInitializing) return;
  factoryReturnTypesInitializing = true;

  const isMySql = db.adapterInfo?.type === 'mysql';
  const createSql = isMySql
    ? `CREATE TABLE IF NOT EXISTS factory_return_types (
        id INT NOT NULL AUTO_INCREMENT,
        name VARCHAR(255) NOT NULL,
        sort_order INT NOT NULL DEFAULT 0,
        created_by INT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_factory_return_types_name (name),
        CONSTRAINT fk_factory_return_types_created_by
          FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB`
    : `CREATE TABLE IF NOT EXISTS factory_return_types (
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
      console.error('Error creating factory_return_types table:', createErr);
      return finishFactoryReturnTypesInitialization(createErr);
    }
    finishFactoryReturnTypesInitialization(null);
  });
};

const listFactoryReturnTypes = (callback) => {
  ensureFactoryReturnTypesTable((readyErr) => {
    if (readyErr) return callback(readyErr);
    db.all(
      `SELECT id, name, sort_order, created_at, updated_at
       FROM factory_return_types
       ORDER BY sort_order ASC, name ASC`,
      [],
      callback
    );
  });
};

module.exports = {
  ensureFactoryReturnTypesTable,
  listFactoryReturnTypes
};
