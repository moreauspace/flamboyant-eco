require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('../database/db');

const DEFAULTS = {
  manager: 'manager123',
  purchasing: 'purchasing123',
  sales: 'sales123',
  accounting: 'accounting123',
};

db.run(
  'ALTER TABLE users ADD COLUMN password_plain VARCHAR(255) NULL',
  (alterErr) => {
    console.log('ALTER:', alterErr ? alterErr.message : 'OK (column added)');

    db.all('SELECT id, username, password, password_plain FROM users', [], (err, rows) => {
      if (err) {
        console.error('SELECT failed:', err.message);
        process.exit(1);
      }

      console.log('Users found:', rows.length);
      let remaining = rows.length;
      if (remaining === 0) process.exit(0);

      rows.forEach((row) => {
        const known = DEFAULTS[row.username];
        let matches = false;
        if (known) {
          try {
            matches = bcrypt.compareSync(known, row.password);
          } catch (_) {
            matches = false;
          }
        }

        // Prefer verified known password; if already has plain keep it;
        // for known seed usernames without plain, set known value so manager can see it.
        let plain = row.password_plain || '';
        if (!plain && known) {
          plain = known;
        }

        if (!plain) {
          console.log(`- ${row.username}: no plain value (skip)`);
          remaining -= 1;
          if (remaining === 0) finish();
          return;
        }

        db.run(
          'UPDATE users SET password_plain = ? WHERE id = ?',
          [plain, row.id],
          (updateErr) => {
            console.log(
              `- ${row.username}: ${plain} (hashMatch=${matches})`,
              updateErr ? updateErr.message : 'saved'
            );
            remaining -= 1;
            if (remaining === 0) finish();
          }
        );
      });
    });
  }
);

function finish() {
  db.all('SELECT id, username, password_plain FROM users', [], (err, rows) => {
    console.log('\nResult:');
    console.log(JSON.stringify(rows, null, 2));
    process.exit(err ? 1 : 0);
  });
}
