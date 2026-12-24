const db = require('../database/db');

const INDEX_SQL = [
  'CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)',
  'CREATE INDEX IF NOT EXISTS idx_incoming_stock_arrival_date ON incoming_stock(arrival_date)',
  'CREATE INDEX IF NOT EXISTS idx_incoming_stock_supplier_name ON incoming_stock(supplier_name)',
  'CREATE INDEX IF NOT EXISTS idx_incoming_stock_goods_name ON incoming_stock(goods_name)',
  'CREATE INDEX IF NOT EXISTS idx_outgoing_stock_departure_date ON outgoing_stock(departure_date)',
  'CREATE INDEX IF NOT EXISTS idx_outgoing_stock_customer_name ON outgoing_stock(customer_name)',
  'CREATE INDEX IF NOT EXISTS idx_outgoing_stock_product_name ON outgoing_stock(product_name)',
  'CREATE INDEX IF NOT EXISTS idx_supplier_dp_supplier_name ON supplier_dp(supplier_name)',
  'CREATE INDEX IF NOT EXISTS idx_customer_dp_customer_name ON customer_dp(customer_name)',
  'CREATE INDEX IF NOT EXISTS idx_gelondong_stock_arrival_date ON gelondong_stock(arrival_date)',
];

const ensureD1Indexes = (callback) => {
  if (db.adapterInfo?.type === 'mysql') {
    return callback(null);
  }

  const runNext = (index) => {
    if (index >= INDEX_SQL.length) {
      return callback(null);
    }
    db.run(INDEX_SQL[index], [], () => runNext(index + 1));
  };

  runNext(0);
};

module.exports = { ensureD1Indexes };
