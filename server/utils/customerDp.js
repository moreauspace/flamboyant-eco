const db = require('../database/db');

const getCustomerDpUsageAfterDate = (customerName, fromDate, callback) => {
  if (!fromDate) {
    return callback(null, 0);
  }

  db.get(
    `SELECT COALESCE(SUM(used), 0) as total_used
     FROM (
       SELECT departure_date,
         CASE
           WHEN (MAX(COALESCE(dp_awal, 0)) - MAX(COALESCE(sisa_dp, 0))) > 0
           THEN MAX(COALESCE(dp_awal, 0)) - MAX(COALESCE(sisa_dp, 0))
           WHEN MAX(COALESCE(dp_awal, 0)) > 0
             AND SUM(COALESCE(revenue_after_fee, 0)) > 0
           THEN LEAST(
             MAX(COALESCE(dp_awal, 0)),
             SUM(COALESCE(revenue_after_fee, 0))
           )
           ELSE 0
         END as used
       FROM outgoing_stock
       WHERE customer_name = ? AND departure_date >= ?
       GROUP BY departure_date
     )`,
    [customerName, fromDate],
    (err, row) => {
      if (err) {
        return callback(err);
      }
      callback(null, Number(row?.total_used) || 0);
    }
  );
};

const reconcileNotaDpRows = (customerName, departureDate, callback) => {
  db.all(
    `SELECT id, COALESCE(revenue_before_fee, 0) as revenue_before_fee
     FROM outgoing_stock
     WHERE customer_name = ? AND departure_date = ?`,
    [customerName, departureDate],
    (listErr, rows) => {
      if (listErr) {
        return callback(listErr);
      }

      db.get(
        `SELECT MAX(COALESCE(dp_awal, 0)) as dp_awal,
                SUM(COALESCE(revenue_before_fee, 0)) as goods_total
         FROM outgoing_stock
         WHERE customer_name = ? AND departure_date = ?`,
        [customerName, departureDate],
        (err, row) => {
          if (err) {
            return callback(err);
          }

          const dpAwal = Number(row?.dp_awal) || 0;
          const goodsTotal = Number(row?.goods_total) || 0;

          if (dpAwal <= 0 || goodsTotal <= 0 || !rows || rows.length === 0) {
            return callback(null);
          }

          const dpUsed = Math.min(dpAwal, goodsTotal);
          const sisaDp = Math.max(0, dpAwal - dpUsed);

          let done = 0;
          rows.forEach((item) => {
            const before = Number(item.revenue_before_fee) || 0;
            const after = before - (before / goodsTotal) * dpUsed;
            db.run(
              `UPDATE outgoing_stock
               SET revenue_after_fee = ?, sisa_dp = ?
               WHERE id = ?`,
              [after, sisaDp, item.id],
              (updateErr) => {
                done += 1;
                if (updateErr) {
                  return callback(updateErr);
                }
                if (done === rows.length) {
                  callback(null);
                }
              }
            );
          });
        }
      );
    }
  );
};

const getLatestDpBatch = (customerName, callback) => {
  db.get(
    `SELECT COALESCE(SUM(amount), 0) as latest_amount, MAX(payment_date) as latest_payment_date
     FROM customer_dp
     WHERE customer_name = ?
       AND payment_date = (
         SELECT MAX(payment_date) FROM customer_dp WHERE customer_name = ?
       )`,
    [customerName, customerName],
    (err, row) => {
      if (err) {
        return callback(err);
      }
      callback(null, {
        latest_amount: Number(row?.latest_amount) || 0,
        latest_payment_date: row?.latest_payment_date || null
      });
    }
  );
};

const getCustomerDpBalance = (customerName, callback) => {
  db.get(
    `SELECT COALESCE(SUM(amount), 0) as total_credited
     FROM customer_dp
     WHERE customer_name = ?`,
    [customerName],
    (creditErr, creditRow) => {
      if (creditErr) {
        return callback(creditErr);
      }

      getLatestDpBatch(customerName, (batchErr, batch) => {
        if (batchErr) {
          return callback(batchErr);
        }

        const totalCredited = Number(creditRow?.total_credited) || 0;
        const latestAmount = batch.latest_amount;

        if (!batch.latest_payment_date || latestAmount <= 0) {
          return callback(null, {
            total_credited: totalCredited,
            latest_dp_amount: 0,
            latest_payment_date: null,
            total_used: 0,
            remaining: 0,
            status: 'aktif'
          });
        }

        getCustomerDpUsageAfterDate(customerName, batch.latest_payment_date, (usageErr, totalUsed) => {
          if (usageErr) {
            return callback(usageErr);
          }

          callback(null, {
            total_credited: totalCredited,
            latest_dp_amount: latestAmount,
            latest_payment_date: batch.latest_payment_date,
            total_used: totalUsed,
            remaining: Math.max(0, latestAmount - totalUsed),
            status: latestAmount > 0 && Math.max(0, latestAmount - totalUsed) <= 0 ? 'lunas' : 'aktif'
          });
        });
      });
    }
  );
};

const reconcileCustomerDpStatus = (customerName, callback) => {
  getCustomerDpBalance(customerName, (err, balance) => {
    if (err) {
      return callback(err);
    }

    const isLunas = balance.latest_dp_amount > 0 && balance.remaining <= 0;
    const status = isLunas ? 'lunas' : 'aktif';

    db.run(
      `UPDATE customer_dp
       SET status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE customer_name = ?
         AND payment_date = (
           SELECT max_date FROM (
             SELECT MAX(payment_date) AS max_date
             FROM customer_dp
             WHERE customer_name = ?
           ) latest
         )`,
      [status, customerName, customerName],
      callback
    );
  });
};

const reconcileCustomerDpRecords = (customerName, callback) => {
  db.all(
    `SELECT DISTINCT departure_date
     FROM outgoing_stock
     WHERE customer_name = ? AND COALESCE(dp_awal, 0) > 0`,
    [customerName],
    (err, dates) => {
      if (err) {
        return callback(err);
      }

      if (!dates || dates.length === 0) {
        return reconcileCustomerDpStatus(customerName, callback);
      }

      let done = 0;
      dates.forEach((row) => {
        reconcileNotaDpRows(customerName, row.departure_date, () => {
          done += 1;
          if (done === dates.length) {
            reconcileCustomerDpStatus(customerName, callback);
          }
        });
      });
    }
  );
};

const reconcileCustomerDpAfterNota = (customerName, departureDate, callback) => {
  reconcileNotaDpRows(customerName, departureDate, (notaErr) => {
    if (notaErr) {
      return callback(notaErr);
    }
    reconcileCustomerDpStatus(customerName, callback);
  });
};

const reconcileAllCustomerDpData = (callback) => {
  db.all(
    `SELECT DISTINCT customer_name, departure_date
     FROM outgoing_stock
     WHERE COALESCE(dp_awal, 0) > 0`,
    [],
    (err, pairs) => {
      if (err) {
        return callback(err);
      }

      if (!pairs || pairs.length === 0) {
        db.all(`SELECT DISTINCT customer_name FROM customer_dp`, [], (custErr, customers) => {
          if (custErr) {
            return callback(custErr);
          }
          if (!customers || customers.length === 0) {
            return callback(null);
          }
          let done = 0;
          customers.forEach((row) => {
            reconcileCustomerDpStatus(row.customer_name, () => {
              done += 1;
              if (done === customers.length) {
                callback(null);
              }
            });
          });
        });
        return;
      }

      let done = 0;
      const uniqueCustomers = new Set();

      pairs.forEach((pair) => {
        uniqueCustomers.add(pair.customer_name);
        reconcileNotaDpRows(pair.customer_name, pair.departure_date, () => {
          done += 1;
          if (done === pairs.length) {
            let statusDone = 0;
            const customerList = Array.from(uniqueCustomers);
            if (customerList.length === 0) {
              return callback(null);
            }
            customerList.forEach((customerName) => {
              reconcileCustomerDpStatus(customerName, () => {
                statusDone += 1;
                if (statusDone === customerList.length) {
                  callback(null);
                }
              });
            });
          }
        });
      });
    }
  );
};

module.exports = {
  getCustomerDpUsageAfterDate,
  reconcileNotaDpRows,
  getLatestDpBatch,
  getCustomerDpBalance,
  reconcileCustomerDpStatus,
  reconcileCustomerDpRecords,
  reconcileCustomerDpAfterNota,
  reconcileAllCustomerDpData
};
