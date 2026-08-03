const db = require('../database/db');
const { toNumber } = require('./numberFormat');

/**
 * Post a money mutation (idempotent via source_type + source_key).
 * direction: 'in' | 'out'
 */
function postMutation(opts, callback) {
  const {
    account_id,
    direction,
    amount,
    date,
    category = 'Lain-lain',
    description = '',
    plant_id = null,
    source_type = 'manual',
    source_key = null,
    created_by = null,
  } = opts;

  const amt = Number(amount);
  if (!account_id || !direction || !['in', 'out'].includes(direction) || !Number.isFinite(amt) || amt <= 0 || !date) {
    return callback(new Error('Data mutasi tidak valid'));
  }

  const key = source_key || `manual_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  db.get(
    'SELECT id FROM money_mutations WHERE source_type = ? AND source_key = ?',
    [source_type, key],
    (err, existing) => {
      if (err) return callback(err);
      if (existing) {
        return callback(null, { id: existing.id, skipped: true });
      }

      db.run(
        `INSERT INTO money_mutations
         (account_id, direction, amount, date, category, description, plant_id, source_type, source_key, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [account_id, direction, amt, date, category, description, plant_id, source_type, key, created_by],
        function (insertErr) {
          if (insertErr) return callback(insertErr);
          callback(null, { id: this.lastID, skipped: false });
        }
      );
    }
  );
}

function getDefaultAccount(type, plantId, callback) {
  // Prefer plant-specific, then company-wide
  const run = (sql, params) => {
    db.get(sql, params, (err, row) => {
      if (err) return callback(err);
      if (row) return callback(null, row);
      // fallback any active of type
      db.get(
        `SELECT * FROM money_accounts WHERE type = ? AND is_active = 1 ORDER BY id LIMIT 1`,
        [type],
        callback
      );
    });
  };

  if (plantId) {
    run(
      `SELECT * FROM money_accounts WHERE type = ? AND is_active = 1 AND (plant_id = ? OR plant_id IS NULL)
       ORDER BY CASE WHEN plant_id = ? THEN 0 ELSE 1 END, id LIMIT 1`,
      [type, plantId, plantId]
    );
  } else {
    run(
      `SELECT * FROM money_accounts WHERE type = ? AND is_active = 1 ORDER BY id LIMIT 1`,
      [type]
    );
  }
}

function getAccountBalance(accountId, callback) {
  getAccountBalanceAsOf(accountId, null, callback);
}

/** Saldo akun s/d tanggal (inklusif). asOfDate null = semua mutasi. */
function getAccountBalanceAsOf(accountId, asOfDate, callback) {
  db.get('SELECT opening_balance FROM money_accounts WHERE id = ?', [accountId], (err, acc) => {
    if (err) return callback(err);
    if (!acc) return callback(new Error('Akun tidak ditemukan'));

    let sql = `SELECT
         COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE 0 END), 0) as total_in,
         COALESCE(SUM(CASE WHEN direction = 'out' THEN amount ELSE 0 END), 0) as total_out
       FROM money_mutations
       WHERE account_id = ? AND source_type <> 'tagihan_supplier'`;
    const params = [accountId];
    if (asOfDate) {
      sql += ' AND date <= ?';
      params.push(String(asOfDate).slice(0, 10));
    }

    db.get(sql, params, (mErr, sums) => {
      if (mErr) return callback(mErr);
      const opening = toNumber(acc.opening_balance);
      const totalIn = toNumber(sums.total_in);
      const totalOut = toNumber(sums.total_out);
      callback(null, {
        opening_balance: opening,
        total_in: totalIn,
        total_out: totalOut,
        balance: opening + totalIn - totalOut,
      });
    });
  });
}

/** Ambil akun kas/bank aktif (utamakan Gilingan / plant_id=1). */
function getOperationalAccount(type, callback) {
  db.get(
    `SELECT * FROM money_accounts
     WHERE type = ? AND is_active = 1
       AND (plant_id = 1 OR plant_id IS NULL)
       AND LOWER(COALESCE(name, '')) NOT LIKE '%pet%'
     ORDER BY CASE WHEN plant_id = 1 THEN 0 ELSE 1 END, id
     LIMIT 1`,
    [type],
    (err, row) => {
      if (err) return callback(err);
      if (row) return callback(null, row);
      getDefaultAccount(type, 1, callback);
    }
  );
}

/** Map cashflow type/category to mutation and post */
function postFromCashflow(cashflowId, cashflow, createdBy, accountId, callback) {
  getAccountOrDefault(accountId, cashflow.type === 'income' ? 'bank' : 'kas', cashflow.plant_id, (err, acc) => {
    if (err || !acc) return callback(err || new Error('Akun kas/bank tidak ditemukan'));

    postMutation(
      {
        account_id: acc.id,
        direction: cashflow.type === 'income' ? 'in' : 'out',
        amount: cashflow.amount,
        date: cashflow.date,
        category: cashflow.category || 'Lain-lain',
        description: cashflow.description || '',
        plant_id: cashflow.plant_id,
        source_type: 'cashflow',
        source_key: `cashflow_${cashflowId}`,
        created_by: createdBy,
      },
      callback
    );
  });
}

function syncCashflowMutation(cashflowId, cashflow, createdBy, accountId, callback) {
  // Update existing mutation linked to this cashflow, or create
  db.get(
    `SELECT id FROM money_mutations WHERE source_type = 'cashflow' AND source_key = ?`,
    [`cashflow_${cashflowId}`],
    (err, existing) => {
      if (err) return callback(err);

      getAccountOrDefault(accountId, cashflow.type === 'income' ? 'bank' : 'kas', cashflow.plant_id, (aErr, acc) => {
        if (aErr || !acc) return callback(aErr || new Error('Akun kas/bank tidak ditemukan'));

        const direction = cashflow.type === 'income' ? 'in' : 'out';
        if (existing) {
          db.run(
            `UPDATE money_mutations
             SET account_id = ?, direction = ?, amount = ?, date = ?, category = ?,
                 description = ?, plant_id = ?
             WHERE id = ?`,
            [
              acc.id,
              direction,
              cashflow.amount,
              cashflow.date,
              cashflow.category || 'Lain-lain',
              cashflow.description || '',
              cashflow.plant_id,
              existing.id,
            ],
            function (uErr) {
              if (uErr) return callback(uErr);
              callback(null, { id: existing.id, updated: true });
            }
          );
        } else {
          postFromCashflow(cashflowId, cashflow, createdBy, acc.id, callback);
        }
      });
    }
  );
}

function deleteBySource(sourceType, sourceKey, callback) {
  db.run(
    'DELETE FROM money_mutations WHERE source_type = ? AND source_key = ?',
    [sourceType, sourceKey],
    function (err) {
      if (err) return callback(err);
      callback(null, { changes: this.changes });
    }
  );
}

function getAccountOrDefault(accountId, fallbackType, plantId, callback) {
  if (accountId) {
    return db.get(
      'SELECT * FROM money_accounts WHERE id = ? AND is_active = 1',
      [accountId],
      (err, row) => {
        if (err) return callback(err);
        if (row) return callback(null, row);
        getDefaultAccount(fallbackType, plantId, callback);
      }
    );
  }
  getDefaultAccount(fallbackType, plantId, callback);
}

/**
 * Post customer payment into bank (income / Penjualan)
 * payAmount = this payment only; source_key unique per payment increment
 */
function postTagihanCustomerPayment({ customer, date, accountName, payAmount, plantId, createdBy, moneyAccountId }, callback) {
  const key = `tc_${customer}_${date}_${accountName}_${Date.now()}_${payAmount}`;
  getAccountOrDefault(moneyAccountId, 'bank', plantId, (err, acc) => {
    if (err || !acc) return callback(err || new Error('Akun bank tidak ditemukan'));
    postMutation(
      {
        account_id: acc.id,
        direction: 'in',
        amount: payAmount,
        date: date || new Date().toISOString().slice(0, 10),
        category: 'Penjualan',
        description: `Pembayaran customer ${customer} (${accountName})`,
        plant_id: plantId || null,
        source_type: 'tagihan_customer',
        source_key: key,
        created_by: createdBy,
      },
      callback
    );
  });
}

function postTagihanSupplierPayment({ supplier, date, payAmount, plantId, createdBy, moneyAccountId }, callback) {
  const key = `ts_${supplier}_${date}_${Date.now()}_${payAmount}`;
  getAccountOrDefault(moneyAccountId, 'bank', plantId, (err, acc) => {
    if (err || !acc) return callback(err || new Error('Akun bank/kas tidak ditemukan'));
    postMutation(
      {
        account_id: acc.id,
        direction: 'out',
        amount: payAmount,
        date: date || new Date().toISOString().slice(0, 10),
        category: 'Bahan Baku',
        description: `Pembayaran supplier ${supplier}`,
        plant_id: plantId || null,
        source_type: 'tagihan_supplier',
        source_key: key,
        created_by: createdBy,
      },
      callback
    );
  });
}

function postPayrollPayment({ payrollId, employeeName, amount, date, plantId, createdBy, moneyAccountId }, callback) {
  getAccountOrDefault(moneyAccountId, 'kas', plantId, (err, acc) => {
    if (err || !acc) return callback(err || new Error('Akun kas tidak ditemukan'));
    postMutation(
      {
        account_id: acc.id,
        direction: 'out',
        amount,
        date,
        category: 'Gaji & Upah',
        description: `Gaji ${employeeName || 'karyawan'} minggu/period`,
        plant_id: plantId || null,
        source_type: 'payroll',
        source_key: `payroll_${payrollId}`,
        created_by: createdBy,
      },
      callback
    );
  });
}

function transferBetweenAccounts({ fromAccountId, toAccountId, amount, date, description, createdBy }, callback) {
  const amt = Number(amount);
  if (!fromAccountId || !toAccountId || fromAccountId === toAccountId || !Number.isFinite(amt) || amt <= 0 || !date) {
    return callback(new Error('Data transfer tidak valid'));
  }

  const key = `transfer_${Date.now()}_${fromAccountId}_${toAccountId}`;

  postMutation(
    {
      account_id: fromAccountId,
      direction: 'out',
      amount: amt,
      date,
      category: 'Transfer',
      description: description || 'Transfer keluar',
      source_type: 'transfer',
      source_key: `${key}_out`,
      created_by: createdBy,
    },
    (err) => {
      if (err) return callback(err);
      postMutation(
        {
          account_id: toAccountId,
          direction: 'in',
          amount: amt,
          date,
          category: 'Transfer',
          description: description || 'Transfer masuk',
          source_type: 'transfer',
          source_key: `${key}_in`,
          created_by: createdBy,
        },
        callback
      );
    }
  );
}

module.exports = {
  postMutation,
  getDefaultAccount,
  getAccountBalance,
  getAccountBalanceAsOf,
  getOperationalAccount,
  getAccountOrDefault,
  postFromCashflow,
  syncCashflowMutation,
  deleteBySource,
  postTagihanCustomerPayment,
  postTagihanSupplierPayment,
  postPayrollPayment,
  transferBetweenAccounts,
};
