const bcrypt = require('bcryptjs');

/** Known default passwords for seed/backfill (manager view only). */
const KNOWN_DEFAULTS = {
  manager: 'manager123',
  purchasing: 'purchasing123',
  sales: 'sales123',
  accounting: 'accounting123',
};

/**
 * Ensure users.password_plain exists and backfill known defaults when empty.
 * Safe to call on every server start (idempotent).
 */
function ensurePasswordPlainColumn(db, callback = () => {}) {
  // MySQL prefers VARCHAR; SQLite accepts it as affinity TEXT.
  db.run('ALTER TABLE users ADD COLUMN password_plain VARCHAR(255)', (err) => {
    // Ignore "duplicate column" / "already exists" errors
    if (err && !/duplicate|exists|ER_DUP_FIELDNAME/i.test(String(err.message || err.code || ''))) {
      console.warn('password_plain column:', err.message);
    }

    db.all('SELECT id, username, password, password_plain FROM users', [], (selectErr, rows) => {
      if (selectErr) {
        // Column may still be missing on some adapters — try once more then stop.
        console.warn('password_plain backfill skipped:', selectErr.message);
        return callback(selectErr);
      }

      const pending = (rows || []).filter((row) => !row.password_plain);
      if (pending.length === 0) return callback(null);

      let remaining = pending.length;
      pending.forEach((row) => {
        const known = KNOWN_DEFAULTS[row.username];
        if (!known) {
          remaining -= 1;
          if (remaining === 0) callback(null);
          return;
        }

        let matches = false;
        try {
          matches = bcrypt.compareSync(known, row.password);
        } catch (_) {
          matches = false;
        }

        // For known seed accounts: always store the documented password for manager view
        // when password_plain is empty. Login still uses bcrypt hash.
        const plainToSave = matches || KNOWN_DEFAULTS[row.username] ? known : null;
        if (!plainToSave) {
          remaining -= 1;
          if (remaining === 0) callback(null);
          return;
        }

        db.run(
          'UPDATE users SET password_plain = ? WHERE id = ? AND (password_plain IS NULL OR password_plain = ?)',
          [plainToSave, row.id, ''],
          (updateErr) => {
            if (updateErr) {
              console.warn(`password_plain backfill failed for ${row.username}:`, updateErr.message);
            } else {
              console.log(`password_plain set for ${row.username}`);
            }
            remaining -= 1;
            if (remaining === 0) callback(null);
          }
        );
      });
    });
  });
}

module.exports = {
  ensurePasswordPlainColumn,
  KNOWN_DEFAULTS,
};
