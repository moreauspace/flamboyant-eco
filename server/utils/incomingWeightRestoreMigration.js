const db = require('../database/db');

const MIGRATION_ID = 'restore_incoming_weights_from_cuts_v1';

const ensureMigrationsTable = (callback) => {
  const isMySql = db.adapterInfo?.type === 'mysql';
  const sql = isMySql
    ? `CREATE TABLE IF NOT EXISTS app_migrations (
        id VARCHAR(191) NOT NULL,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
      ) ENGINE=InnoDB`
    : `CREATE TABLE IF NOT EXISTS app_migrations (
        id TEXT PRIMARY KEY,
        applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`;

  db.run(sql, [], callback);
};

const hasMigration = (id, callback) => {
  ensureMigrationsTable((err) => {
    if (err) return callback(err);
    db.get('SELECT id FROM app_migrations WHERE id = ?', [id], (getErr, row) => {
      if (getErr) return callback(getErr);
      callback(null, Boolean(row));
    });
  });
};

const markMigration = (id, callback) => {
  ensureMigrationsTable((err) => {
    if (err) return callback(err);
    const isMySql = db.adapterInfo?.type === 'mysql';
    const sql = isMySql
      ? 'INSERT IGNORE INTO app_migrations (id) VALUES (?)'
      : 'INSERT OR IGNORE INTO app_migrations (id) VALUES (?)';
    db.run(sql, [id], callback);
  });
};

const runIncomingWeightRestoreMigration = (restoreFn, recalculateFn, callback) => {
  hasMigration(MIGRATION_ID, (checkErr, already) => {
    if (checkErr) {
      console.error('Error checking restore migration:', checkErr);
      return callback(checkErr);
    }
    if (already) {
      console.log('⏭️  Migrasi restore berat incoming sudah pernah dijalankan');
      return callback(null, { skipped: true });
    }

    console.log('🔧 Menjalankan migrasi restore berat incoming (potong-stok lama)...');
    restoreFn((restoreErr, result) => {
      if (restoreErr) {
        console.error('❌ Gagal restore berat incoming:', restoreErr.message || restoreErr);
        return callback(restoreErr);
      }

      const finish = (recalcErr) => {
        if (recalcErr) {
          console.error('⚠️  Restore selesai tapi recalculateStock gagal:', recalcErr.message || recalcErr);
        }
        markMigration(MIGRATION_ID, (markErr) => {
          if (markErr) {
            console.error('⚠️  Gagal menandai migrasi restore:', markErr.message || markErr);
            return callback(markErr, result);
          }
          console.log(
            `✅ Restore berat incoming selesai (updated=${result?.updated || 0}). Migrasi ditandai.`
          );
          callback(null, { ...result, skipped: false });
        });
      };

      if (typeof recalculateFn === 'function') {
        recalculateFn(finish);
      } else {
        finish(null);
      }
    });
  });
};

module.exports = {
  MIGRATION_ID,
  ensureMigrationsTable,
  hasMigration,
  markMigration,
  runIncomingWeightRestoreMigration
};
