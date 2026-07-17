require('dotenv').config();
const db = require('../database/db');

db.get('SELECT id, username, role FROM users WHERE username = ?', ['manager'], (err, user) => {
  if (err) {
    console.error(err);
    process.exit(1);
  }
  if (!user) {
    console.error('manager user not found');
    process.exit(1);
  }

  console.log('Before:', user);

  db.run('UPDATE users SET role = ? WHERE id = ?', ['manager', user.id], (updateErr) => {
    if (updateErr) {
      console.error('Update users failed:', updateErr.message);
      process.exit(1);
    }

    db.run('DELETE FROM user_roles WHERE user_id = ?', [user.id], (delErr) => {
      if (delErr) {
        console.error('Delete user_roles failed:', delErr.message);
        process.exit(1);
      }

      db.run(
        'INSERT INTO user_roles (user_id, role) VALUES (?, ?)',
        [user.id, 'manager'],
        (insErr) => {
          if (insErr) {
            console.error('Insert user_roles failed:', insErr.message);
            process.exit(1);
          }

          db.get('SELECT id, username, role FROM users WHERE id = ?', [user.id], (e2, after) => {
            db.all('SELECT * FROM user_roles WHERE user_id = ?', [user.id], (e3, roles) => {
              console.log('After:', after);
              console.log('user_roles:', roles);
              process.exit(0);
            });
          });
        }
      );
    });
  });
});
