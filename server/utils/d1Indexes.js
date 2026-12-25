const db = require('../database/db');
const INDEX_SQL = require('../../cloudflare/d1-index-sql');

const ensureD1Indexes = (callback) => {
  if (db.adapterInfo?.type === 'mysql') {
    return callback(null);
  }

  const runNext = (index) => {
    if (index >= INDEX_SQL.length) {
      return callback(null);
    }
    db.run(INDEX_SQL[index], [], (err) => {
      if (err) {
        console.error('Gagal membuat index D1:', INDEX_SQL[index], err.message || err);
        return callback(err);
      }
      runNext(index + 1);
    });
  };

  runNext(0);
};

module.exports = { ensureD1Indexes, INDEX_SQL };
