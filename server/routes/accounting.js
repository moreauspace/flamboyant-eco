const express = require('express');
const db = require('../database/db');
const { authenticateToken, checkRole } = require('../middleware/auth');
const {
  getWeekMonday,
  getWeekSaturday,
  getWeekSunday,
  getWorkWeekDates,
  attendanceToDays,
  attendanceToPayUnits,
  resolveDailyRate,
  calcPeriodPay,
  calcWeeklyPay,
} = require('../utils/weekUtils');
const {
  postMutation,
  getAccountBalance,
  getDefaultAccount,
  syncCashflowMutation,
  deleteBySource,
  postPayrollPayment,
  transferBetweenAccounts,
} = require('../utils/moneyMutation');
const { toNumber, normalizeRowNumbers, normalizeRows } = require('../utils/numberFormat');
const { parseKlikBcaCsv } = require('../utils/klikBcaCsv');
const accountingPost = require('../utils/accountingPost');

const router = express.Router();

const DB_IS_MYSQL = db.adapterInfo?.type === 'mysql';
const sqlMonthExpr = (column) =>
  DB_IS_MYSQL ? `DATE_FORMAT(${column}, '%Y-%m')` : `strftime('%Y-%m', ${column})`;
const attendanceUpsertSql = () =>
  DB_IS_MYSQL
    ? `INSERT INTO attendance (employee_id, plant_id, date, status, created_by)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE status = VALUES(status), plant_id = VALUES(plant_id)`
    : `INSERT INTO attendance (employee_id, plant_id, date, status, created_by)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(employee_id, date) DO UPDATE SET status = excluded.status, plant_id = excluded.plant_id`;

const INCOME_CATEGORIES = ['Penjualan', 'Pendapatan Lain', 'Lain-lain'];
const OUTCOME_CATEGORIES = [
  'Bahan Baku',
  'Gaji & Upah',
  'Operasional',
  'Listrik & Utilitas',
  'Perawatan & Mesin',
  'Transportasi',
  'Transfer',
  'Lain-lain',
];

router.use(authenticateToken);
router.use(checkRole('accounting'));

function buildFilters(query) {
  const { type, startDate, endDate, plantId, category } = query;
  let where = 'WHERE 1=1';
  const params = [];

  if (type) {
    where += ' AND c.type = ?';
    params.push(type);
  }
  if (startDate) {
    where += ' AND c.date >= ?';
    params.push(startDate);
  }
  if (endDate) {
    where += ' AND c.date <= ?';
    params.push(endDate);
  }
  if (plantId) {
    where += ' AND c.plant_id = ?';
    params.push(plantId);
  } else {
    // Akuntansi: exclude Flamboyant Plastik PET
    where += ' AND (c.plant_id IS NULL OR c.plant_id = 1)';
  }
  if (category) {
    where += ' AND c.category = ?';
    params.push(category);
  }

  return { where, params };
}

function validateCategory(type, category) {
  const valid = type === 'income' ? INCOME_CATEGORIES : OUTCOME_CATEGORIES;
  return valid.includes(category);
}

// Get all plants (akuntansi: hanya Gilingan)
router.get('/plants', (req, res) => {
  db.all('SELECT id, code, name FROM plants ORDER BY id', [], (err, rows) => {
    if (err) {
      return res.status(500).json({ error: 'Error mengambil data pabrik' });
    }
    const gilinganRows = rows.filter((p) => String(p.code || '').toLowerCase() === 'gilingan' || Number(p.id) === 1);
    res.json({ data: normalizeRows(gilinganRows) });
  });
});

function isAccountingPlant(plant) {
  const code = String(plant?.code || '').toLowerCase();
  return code === 'gilingan' || Number(plant?.id) === 1 || Number(plant?.plant_id) === 1;
}

function assertAccountingPlant(plant) {
  if (!plant) return 'Pabrik tidak valid';
  if (String(plant.code || '').toLowerCase() === 'pet' || Number(plant.id) === 2) {
    return 'Pabrik PET tidak digunakan di akuntansi';
  }
  return null;
}

// Get categories
router.get('/categories', (req, res) => {
  res.json({
    income: INCOME_CATEGORIES,
    outcome: OUTCOME_CATEGORIES,
  });
});

// Get all cashflow
router.get('/cashflow', (req, res) => {
  const { where, params } = buildFilters(req.query);

  const query = `SELECT c.*, u.username as created_by_name, p.name as plant_name, p.code as plant_code
               FROM cashflow c
               LEFT JOIN users u ON c.created_by = u.id
               LEFT JOIN plants p ON c.plant_id = p.id
               ${where}
               ORDER BY c.date DESC, c.created_at DESC`;

  db.all(query, params, (err, rows) => {
    if (err) {
      return res.status(500).json({ error: 'Error mengambil data' });
    }
    res.json({ data: normalizeRows(rows) });
  });
});

// Get cashflow summary (respects filters)
router.get('/cashflow/summary', (req, res) => {
  const { where, params } = buildFilters(req.query);

  db.all(
    `SELECT c.type, SUM(c.amount) as total
     FROM cashflow c
     ${where}
     GROUP BY c.type`,
    params,
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil summary' });
      }

      const summary = { total_income: 0, total_outcome: 0, balance: 0 };
      rows.forEach((row) => {
        if (row.type === 'income') summary.total_income = row.total;
        else if (row.type === 'outcome') summary.total_outcome = row.total;
      });
      summary.balance = summary.total_income - summary.total_outcome;
      res.json({ summary });
    }
  );
});

// Summary per plant (for comparison view)
router.get('/cashflow/summary/by-plant', (req, res) => {
  const { startDate, endDate } = req.query;
  let joinDateFilter = '';
  const params = [];

  if (startDate) {
    joinDateFilter += ' AND c.date >= ?';
    params.push(startDate);
  }
  if (endDate) {
    joinDateFilter += ' AND c.date <= ?';
    params.push(endDate);
  }

  db.all(
    `SELECT p.id as plant_id, p.code as plant_code, p.name as plant_name, c.type, SUM(c.amount) as total
     FROM plants p
     LEFT JOIN cashflow c ON c.plant_id = p.id${joinDateFilter}
     GROUP BY p.id, p.code, p.name, c.type
     ORDER BY p.id`,
    params,
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil summary per pabrik' });
      }

      db.all('SELECT id, code, name FROM plants ORDER BY id', [], (plantErr, plants) => {
        if (plantErr) {
          return res.status(500).json({ error: 'Error mengambil data pabrik' });
        }

        const byPlant = plants
          .filter((plant) => isAccountingPlant(plant))
          .map((plant) => ({
          plant_id: plant.id,
          plant_code: plant.code,
          plant_name: plant.name,
          total_income: 0,
          total_outcome: 0,
          balance: 0,
        }));

        rows.forEach((row) => {
          const plant = byPlant.find((p) => p.plant_id === row.plant_id);
          if (!plant || !row.type) return;
          if (row.type === 'income') plant.total_income = row.total || 0;
          else if (row.type === 'outcome') plant.total_outcome = row.total || 0;
        });

        byPlant.forEach((plant) => {
          plant.balance = plant.total_income - plant.total_outcome;
        });

        res.json({ data: byPlant });
      });
    }
  );
});

// Monthly trend for charts
router.get('/cashflow/monthly', (req, res) => {
  const { where, params } = buildFilters(req.query);

  db.all(
    `SELECT ${sqlMonthExpr('c.date')} as month,
            c.type,
            SUM(c.amount) as total
     FROM cashflow c
     ${where}
     GROUP BY ${sqlMonthExpr('c.date')}, c.type
     ORDER BY month ASC`,
    params,
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data bulanan' });
      }

      const monthMap = new Map();
      rows.forEach((row) => {
        if (!monthMap.has(row.month)) {
          monthMap.set(row.month, { month: row.month, income: 0, outcome: 0 });
        }
        const entry = monthMap.get(row.month);
        if (row.type === 'income') entry.income = row.total;
        else entry.outcome = row.total;
      });

      const data = Array.from(monthMap.values()).map((entry) => ({
        ...entry,
        balance: entry.income - entry.outcome,
      }));

      res.json({ data });
    }
  );
});

// Category breakdown
router.get('/cashflow/by-category', (req, res) => {
  const { where, params } = buildFilters(req.query);

  db.all(
    `SELECT c.category, c.type, SUM(c.amount) as total
     FROM cashflow c
     ${where}
     GROUP BY c.category, c.type
     ORDER BY total DESC`,
    params,
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data kategori' });
      }
      res.json({ data: rows });
    }
  );
});

// Add cashflow
router.post('/cashflow', (req, res) => {
  const { type, amount, description, date, information, plant_id, category, account_id } = req.body;

  if (!type || !amount || !description || !date || !plant_id) {
    return res.status(400).json({ error: 'Data tidak lengkap (pabrik wajib dipilih)' });
  }

  if (!['income', 'outcome'].includes(type)) {
    return res.status(400).json({ error: 'Tipe harus income atau outcome' });
  }

  const selectedCategory = category || 'Lain-lain';
  if (!validateCategory(type, selectedCategory) && selectedCategory !== 'Transfer') {
    return res.status(400).json({ error: 'Kategori tidak valid' });
  }

  db.get('SELECT id, code FROM plants WHERE id = ?', [plant_id], (err, plant) => {
    const plantErr = err ? 'Pabrik tidak valid' : assertAccountingPlant(plant);
    if (plantErr) {
      return res.status(400).json({ error: plantErr });
    }

    db.run(
      `INSERT INTO cashflow (type, amount, description, date, information, plant_id, category, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [type, amount, description, date, information || '', plant_id, selectedCategory, req.user.id],
      function (insertErr) {
        if (insertErr) {
          return res.status(500).json({ error: 'Error menyimpan data' });
        }
        const cashflowId = this.lastID;
        syncCashflowMutation(
          cashflowId,
          { type, amount, description, date, plant_id, category: selectedCategory },
          req.user.id,
          account_id || null,
          (mErr) => {
            if (mErr) console.error('Error sync mutasi dari cashflow:', mErr.message);
            accountingPost
              .postCashflow({
                cashflowId,
                type,
                amount,
                date,
                category: selectedCategory,
                plantId: plant_id,
                createdBy: req.user.id,
                description,
              })
              .catch((jErr) => console.error('Jurnal cashflow gagal:', jErr.message));
            res.json({ message: 'Data berhasil ditambahkan & tercatat di mutasi', id: cashflowId });
          }
        );
      }
    );
  });
});

// Update cashflow
router.put('/cashflow/:id', (req, res) => {
  const { id } = req.params;
  const { type, amount, description, date, information, plant_id, category, account_id } = req.body;

  if (!type || !amount || !description || !date || !plant_id) {
    return res.status(400).json({ error: 'Data tidak lengkap (pabrik wajib dipilih)' });
  }

  if (!['income', 'outcome'].includes(type)) {
    return res.status(400).json({ error: 'Tipe harus income atau outcome' });
  }

  const selectedCategory = category || 'Lain-lain';
  if (!validateCategory(type, selectedCategory) && selectedCategory !== 'Transfer') {
    return res.status(400).json({ error: 'Kategori tidak valid' });
  }

  db.get('SELECT id, code FROM plants WHERE id = ?', [plant_id], (err, plant) => {
    const plantErr = err ? 'Pabrik tidak valid' : assertAccountingPlant(plant);
    if (plantErr) {
      return res.status(400).json({ error: plantErr });
    }

    db.run(
      `UPDATE cashflow
       SET type = ?, amount = ?, description = ?, date = ?, information = ?, plant_id = ?, category = ?
       WHERE id = ?`,
      [type, amount, description, date, information || '', plant_id, selectedCategory, id],
      function (updateErr) {
        if (updateErr) {
          return res.status(500).json({ error: 'Error mengupdate data' });
        }
        if (this.changes === 0) {
          return res.status(404).json({ error: 'Data tidak ditemukan' });
        }
        syncCashflowMutation(
          id,
          { type, amount, description, date, plant_id, category: selectedCategory },
          req.user.id,
          account_id || null,
          (mErr) => {
            if (mErr) console.error('Error sync mutasi update cashflow:', mErr.message);
            accountingPost
              .postCashflow({
                cashflowId: id,
                type,
                amount,
                date,
                category: selectedCategory,
                plantId: plant_id,
                createdBy: req.user.id,
                description,
              })
              .catch((jErr) => console.error('Jurnal cashflow gagal:', jErr.message));
            res.json({ message: 'Data berhasil diupdate' });
          }
        );
      }
    );
  });
});

// Delete cashflow
router.delete('/cashflow/:id', (req, res) => {
  const { id } = req.params;

  db.run('DELETE FROM cashflow WHERE id = ?', [id], function (err) {
    if (err) {
      return res.status(500).json({ error: 'Error menghapus data' });
    }
    if (this.changes === 0) {
      return res.status(404).json({ error: 'Data tidak ditemukan' });
    }
    deleteBySource('cashflow', `cashflow_${id}`, () => {
      accountingPost.removeCashflow(id).catch(() => {});
      res.json({ message: 'Data berhasil dihapus' });
    });
  });
});


// --- Employees ---

router.get('/employees', (req, res) => {
  const { plantId, status } = req.query;
  let query = `SELECT e.*, p.name as plant_name, p.code as plant_code
               FROM employees e
               LEFT JOIN plants p ON e.plant_id = p.id
               WHERE 1=1`;
  const params = [];

  if (plantId) {
    query += ' AND e.plant_id = ?';
    params.push(plantId);
  }
  if (status) {
    query += ' AND e.status = ?';
    params.push(status);
  }

  query += ' ORDER BY e.name ASC';

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Error mengambil data karyawan' });
    res.json({ data: normalizeRows(rows) });
  });
});

router.post('/employees', (req, res) => {
  const { name, position, plant_id, base_salary, salary_type, phone, status } = req.body;

  if (!name || !position || !plant_id || base_salary == null) {
    return res.status(400).json({ error: 'Nama, jabatan, pabrik, dan gaji diperlukan' });
  }

  const salaryType = String(salary_type || 'daily').toLowerCase() === 'monthly' ? 'monthly' : 'daily';

  db.get('SELECT id FROM plants WHERE id = ?', [plant_id], (err, plant) => {
    if (err || !plant) return res.status(400).json({ error: 'Pabrik tidak valid' });

    db.run(
      `INSERT INTO employees (name, position, plant_id, base_salary, salary_type, phone, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, position, plant_id, base_salary, salaryType, phone || '', status || 'active', req.user.id],
      function (insertErr) {
        if (insertErr) return res.status(500).json({ error: 'Error menyimpan karyawan' });
        res.json({ message: 'Karyawan berhasil ditambahkan', id: this.lastID });
      }
    );
  });
});

router.put('/employees/:id', (req, res) => {
  const { id } = req.params;
  const { name, position, plant_id, base_salary, salary_type, phone, status } = req.body;

  if (!name || !position || !plant_id || base_salary == null) {
    return res.status(400).json({ error: 'Nama, jabatan, pabrik, dan gaji diperlukan' });
  }

  const salaryType = String(salary_type || 'daily').toLowerCase() === 'monthly' ? 'monthly' : 'daily';

  db.run(
    `UPDATE employees SET name = ?, position = ?, plant_id = ?, base_salary = ?, salary_type = ?, phone = ?, status = ?
     WHERE id = ?`,
    [name, position, plant_id, base_salary, salaryType, phone || '', status || 'active', id],
    function (updateErr) {
      if (updateErr) return res.status(500).json({ error: 'Error mengupdate karyawan' });
      if (this.changes === 0) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
      res.json({ message: 'Karyawan berhasil diupdate' });
    }
  );
});

router.delete('/employees/:id', (req, res) => {
  db.run('DELETE FROM employees WHERE id = ?', [req.params.id], function (err) {
    if (err) return res.status(500).json({ error: 'Error menghapus karyawan' });
    if (this.changes === 0) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    res.json({ message: 'Karyawan berhasil dihapus' });
  });
});

function debtStatusFromRemaining(amount, remaining) {
  if (remaining <= 0) return 'paid';
  if (remaining < amount) return 'partial';
  return 'open';
}

function applyPaymentToDebt(debtId, payAmount, paymentDate, method, weeklyPayrollId, notes, createdBy, callback) {
  db.get('SELECT * FROM employee_debts WHERE id = ?', [debtId], (err, debt) => {
    if (err || !debt) return callback(err || new Error('Utang tidak ditemukan'));
    if (debt.remaining_amount <= 0) return callback(new Error('Utang sudah lunas'));

    const amount = Math.min(parseFloat(payAmount) || 0, parseFloat(debt.remaining_amount));
    if (amount <= 0) return callback(new Error('Jumlah pembayaran tidak valid'));

    const newRemaining = Math.round((parseFloat(debt.remaining_amount) - amount) * 1000) / 1000;
    const newStatus = debtStatusFromRemaining(parseFloat(debt.amount), newRemaining);

    db.run(
      `INSERT INTO employee_debt_payments (debt_id, amount, payment_date, method, weekly_payroll_id, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [debtId, amount, paymentDate, method, weeklyPayrollId || null, notes || '', createdBy],
      function (insErr) {
        if (insErr) return callback(insErr);
        const paymentId = this.lastID;
        db.run(
          `UPDATE employee_debts SET remaining_amount = ?, status = ? WHERE id = ?`,
          [newRemaining, newStatus, debtId],
          (updErr) => {
            if (updErr) return callback(updErr);
            callback(null, { payment_id: paymentId, amount, remaining_amount: newRemaining, status: newStatus });
          }
        );
      }
    );
  });
}

/** Alokasi potongan gaji ke utang terbuka (FIFO). Skip jika payroll sudah punya payment salary. */
function applySalaryDebtDeduction(payrollId, employeeId, amount, paymentDate, createdBy, callback) {
  const cut = parseFloat(amount) || 0;
  if (cut <= 0) return callback(null, { applied: 0, skipped: true });

  db.get(
    `SELECT COALESCE(SUM(amount), 0) as total FROM employee_debt_payments
     WHERE weekly_payroll_id = ? AND method = 'salary'`,
    [payrollId],
    (err, row) => {
      if (err) return callback(err);
      if (parseFloat(row.total) > 0) {
        return callback(null, { applied: 0, skipped: true, reason: 'already_applied' });
      }

      db.all(
        `SELECT * FROM employee_debts
         WHERE employee_id = ? AND remaining_amount > 0 AND status IN ('open', 'partial')
         ORDER BY debt_date ASC, id ASC`,
        [employeeId],
        (listErr, debts) => {
          if (listErr) return callback(listErr);
          if (!debts || debts.length === 0) {
            return callback(null, { applied: 0, skipped: true, reason: 'no_open_debts' });
          }

          let remaining = cut;
          let applied = 0;
          let index = 0;

          const next = () => {
            if (remaining <= 0 || index >= debts.length) {
              return callback(null, { applied, skipped: false });
            }
            const debt = debts[index++];
            const pay = Math.min(remaining, parseFloat(debt.remaining_amount));
            applyPaymentToDebt(
              debt.id,
              pay,
              paymentDate,
              'salary',
              payrollId,
              `Potongan gaji (payroll #${payrollId})`,
              createdBy,
              (payErr, result) => {
                if (payErr) return callback(payErr);
                applied += result.amount;
                remaining = Math.round((remaining - result.amount) * 1000) / 1000;
                next();
              }
            );
          };
          next();
        }
      );
    }
  );
}

// --- Utang Karyawan ---

router.get('/employee-debts', (req, res) => {
  const { employeeId, status, plantId } = req.query;
  let query = `SELECT d.*, e.name as employee_name, e.position, e.plant_id,
                      p.name as plant_name, p.code as plant_code
               FROM employee_debts d
               JOIN employees e ON e.id = d.employee_id
               LEFT JOIN plants p ON e.plant_id = p.id
               WHERE 1=1`;
  const params = [];

  if (employeeId) {
    query += ' AND d.employee_id = ?';
    params.push(employeeId);
  }
  if (status) {
    query += ' AND d.status = ?';
    params.push(status);
  } else {
    // Default: sembunyikan utang yang sudah lunas
    query += " AND d.status != 'paid'";
  }
  if (plantId) {
    query += ' AND e.plant_id = ?';
    params.push(plantId);
  }

  query += ' ORDER BY d.debt_date DESC, d.id DESC';

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Error mengambil data utang' });
    const data = (rows || []).map((r) => ({
      ...r,
      amount: parseFloat(r.amount) || 0,
      remaining_amount: parseFloat(r.remaining_amount) || 0,
    }));
    const totalRemaining = data.reduce((s, r) => s + r.remaining_amount, 0);
    res.json({ data, total_remaining: totalRemaining });
  });
});

router.get('/employee-debts/summaries', (req, res) => {
  const { plantId } = req.query;
  let query = `SELECT d.employee_id, e.name as employee_name,
                      COALESCE(SUM(d.remaining_amount), 0) as remaining_total
               FROM employee_debts d
               JOIN employees e ON e.id = d.employee_id
               WHERE d.remaining_amount > 0`;
  const params = [];
  if (plantId) {
    query += ' AND e.plant_id = ?';
    params.push(plantId);
  }
  query += ' GROUP BY d.employee_id, e.name';

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Error mengambil ringkasan utang' });
    res.json({ data: rows || [] });
  });
});

router.get('/employees/:id/debt-summary', (req, res) => {
  const { id } = req.params;
  db.get(
    `SELECT COALESCE(SUM(remaining_amount), 0) as remaining_total,
            COUNT(*) as open_count
     FROM employee_debts
     WHERE employee_id = ? AND remaining_amount > 0`,
    [id],
    (err, row) => {
      if (err) return res.status(500).json({ error: 'Error mengambil ringkasan utang' });
      res.json({
        employee_id: parseInt(id, 10),
        remaining_total: parseFloat(row?.remaining_total) || 0,
        open_count: row?.open_count || 0,
      });
    }
  );
});

router.post('/employee-debts', (req, res) => {
  const { employee_id, amount, description, debt_date } = req.body;
  const amt = parseFloat(amount);

  if (!employee_id || !amt || amt <= 0 || !debt_date) {
    return res.status(400).json({ error: 'Karyawan, jumlah (>0), dan tanggal utang diperlukan' });
  }

  db.get('SELECT id FROM employees WHERE id = ?', [employee_id], (err, emp) => {
    if (err || !emp) return res.status(400).json({ error: 'Karyawan tidak valid' });

    db.run(
      `INSERT INTO employee_debts (employee_id, amount, remaining_amount, description, debt_date, status, created_by)
       VALUES (?, ?, ?, ?, ?, 'open', ?)`,
      [employee_id, amt, amt, description || '', debt_date, req.user.id],
      function (insErr) {
        if (insErr) {
          console.error('Error INSERT employee_debts:', insErr.message);
          return res.status(500).json({
            error: insErr.message.includes("doesn't exist") || insErr.message.includes('no such table')
              ? 'Tabel utang belum siap. Restart server lalu coba lagi.'
              : `Error menyimpan utang: ${insErr.message}`,
          });
        }
        const debtId = this.lastID;
        accountingPost
          .postEmployeeDebt({ debtId, amount: amt, date: debt_date, createdBy: req.user.id })
          .catch((jErr) => console.error('Jurnal utang karyawan gagal:', jErr.message));
        res.json({ message: 'Utang berhasil dicatat', id: debtId });
      }
    );
  });
});

router.put('/employee-debts/:id', (req, res) => {
  const { id } = req.params;
  const { description, debt_date, amount } = req.body;

  db.get('SELECT * FROM employee_debts WHERE id = ?', [id], (err, debt) => {
    if (err || !debt) return res.status(404).json({ error: 'Utang tidak ditemukan' });

    db.get(
      'SELECT COUNT(*) as cnt FROM employee_debt_payments WHERE debt_id = ?',
      [id],
      (pErr, pRow) => {
        if (pErr) return res.status(500).json({ error: 'Error memeriksa pembayaran' });
        const hasPayments = (pRow?.cnt || 0) > 0;

        if (hasPayments) {
          db.run(
            `UPDATE employee_debts SET description = ?, debt_date = ? WHERE id = ?`,
            [description != null ? description : debt.description, debt_date || debt.debt_date, id],
            function (updErr) {
              if (updErr) return res.status(500).json({ error: 'Error mengupdate utang' });
              res.json({ message: 'Utang berhasil diupdate (jumlah tidak diubah karena sudah ada pembayaran)' });
            }
          );
          return;
        }

        const newAmount = amount != null ? parseFloat(amount) : parseFloat(debt.amount);
        if (!newAmount || newAmount <= 0) {
          return res.status(400).json({ error: 'Jumlah utang harus lebih dari 0' });
        }

        db.run(
          `UPDATE employee_debts SET description = ?, debt_date = ?, amount = ?, remaining_amount = ?, status = 'open'
           WHERE id = ?`,
          [
            description != null ? description : debt.description,
            debt_date || debt.debt_date,
            newAmount,
            newAmount,
            id,
          ],
          function (updErr) {
            if (updErr) return res.status(500).json({ error: 'Error mengupdate utang' });
            res.json({ message: 'Utang berhasil diupdate' });
          }
        );
      }
    );
  });
});

router.delete('/employee-debts/:id', (req, res) => {
  const { id } = req.params;
  db.get('SELECT * FROM employee_debts WHERE id = ?', [id], (err, debt) => {
    if (err || !debt) return res.status(404).json({ error: 'Utang tidak ditemukan' });

    db.get(
      'SELECT COUNT(*) as cnt FROM employee_debt_payments WHERE debt_id = ?',
      [id],
      (pErr, pRow) => {
        if (pErr) return res.status(500).json({ error: 'Error memeriksa pembayaran' });
        if ((pRow?.cnt || 0) > 0) {
          return res.status(400).json({ error: 'Tidak dapat menghapus utang yang sudah ada pembayaran' });
        }
        db.run('DELETE FROM employee_debts WHERE id = ?', [id], function (delErr) {
          if (delErr) return res.status(500).json({ error: 'Error menghapus utang' });
          accountingPost.removeEmployeeDebt(id).catch(() => {});
          res.json({ message: 'Utang berhasil dihapus' });
        });
      }
    );
  });
});

router.post('/employee-debts/:id/payments', (req, res) => {
  const { id } = req.params;
  const { amount, payment_date, notes } = req.body;
  const payAmount = parseFloat(amount);
  const payDate = payment_date || new Date().toISOString().slice(0, 10);

  if (!payAmount || payAmount <= 0) {
    return res.status(400).json({ error: 'Jumlah pembayaran harus lebih dari 0' });
  }

  applyPaymentToDebt(id, payAmount, payDate, 'manual', null, notes || '', req.user.id, (err, result) => {
    if (err) {
      const msg = err.message || 'Error mencatat pembayaran';
      const status = msg.includes('tidak ditemukan') ? 404 : 400;
      return res.status(status).json({ error: msg });
    }
    accountingPost
      .postEmployeeDebtPayment({
        paymentId: result.payment_id,
        amount: result.amount,
        date: payDate,
        createdBy: req.user.id,
      })
      .catch((jErr) => console.error('Jurnal pelunasan utang karyawan gagal:', jErr.message));
    res.json({ message: 'Pembayaran berhasil dicatat', ...result });
  });
});

function sumAttendanceDays(records) {
  return records.reduce((sum, r) => sum + attendanceToPayUnits(r.status, r.date), 0);
}

function fetchAttendanceForWeek(employeeId, weekDates, callback) {
  if (weekDates.length === 0) return callback(null, []);
  const placeholders = weekDates.map(() => '?').join(',');
  db.all(
    `SELECT date, status FROM attendance WHERE employee_id = ? AND date IN (${placeholders})`,
    [employeeId, ...weekDates],
    callback
  );
}

// --- Presensi Kehadiran ---

router.get('/attendance/week', (req, res) => {
  const { weekStart, plantId } = req.query;
  const monday = weekStart || getWeekMonday(new Date());
  const weekDates = getWorkWeekDates(monday);
  const sunday = getWeekSunday(monday);

  let empQuery = `SELECT e.id, e.name, e.position, e.plant_id, e.base_salary, e.salary_type,
                         e.base_salary as daily_salary,
                         p.name as plant_name, p.code as plant_code
                  FROM employees e
                  LEFT JOIN plants p ON e.plant_id = p.id
                  WHERE e.status = 'active'`;
  const empParams = [];
  if (plantId) {
    empQuery += ' AND e.plant_id = ?';
    empParams.push(plantId);
  }
  empQuery += ' ORDER BY p.id, e.name';

  db.all(empQuery, empParams, (err, employees) => {
    if (err) return res.status(500).json({ error: 'Error mengambil karyawan' });

    if (employees.length === 0) {
      return res.json({ week_start: monday, week_end: sunday, week_dates: weekDates, data: [] });
    }

    const placeholders = weekDates.map(() => '?').join(',');
    let finalAttQuery = `SELECT a.employee_id, a.date, a.status, a.id as attendance_id
                         FROM attendance a
                         INNER JOIN employees e ON e.id = a.employee_id
                         WHERE a.date IN (${placeholders})`;
    const finalAttParams = [...weekDates];
    if (plantId) {
      finalAttQuery += ' AND e.plant_id = ?';
      finalAttParams.push(plantId);
    }

    db.all(finalAttQuery, finalAttParams, (attErr, attendances) => {
      if (attErr) return res.status(500).json({ error: 'Error mengambil presensi' });

      const attMap = new Map();
      attendances.forEach((a) => {
        if (!attMap.has(a.employee_id)) attMap.set(a.employee_id, {});
        attMap.get(a.employee_id)[a.date] = { status: a.status, id: a.attendance_id };
      });

      const data = employees.map((emp) => {
        const empAtt = attMap.get(emp.id) || {};
        const days = weekDates.map((date) => ({
          date,
          status: empAtt[date]?.status || null,
          attendance_id: empAtt[date]?.id || null,
        }));
        const daysPresent = days.reduce((s, d) => s + attendanceToPayUnits(d.status, d.date), 0);
        const dailyRate = resolveDailyRate(emp);
        return {
          ...normalizeRowNumbers(emp),
          daily_salary: dailyRate,
          salary_type: emp.salary_type || 'daily',
          days,
          days_present: daysPresent,
          days_expected: 7,
        };
      });

      res.json({ week_start: monday, week_end: sunday, week_dates: weekDates, data });
    });
  });
});

router.put('/attendance', (req, res) => {
  const { employee_id, date, status } = req.body;

  if (!employee_id || !date) {
    return res.status(400).json({ error: 'Karyawan dan tanggal diperlukan' });
  }

  const validStatuses = ['present', 'absent', 'half_day', 'leave'];
  if (status && !validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Status presensi tidak valid' });
  }

  const weekMonday = getWeekMonday(date);
  const weekDates = getWorkWeekDates(weekMonday);
  if (!weekDates.includes(date)) {
    return res.status(400).json({ error: 'Presensi hanya untuk hari Senin–Minggu pada minggu berjalan' });
  }

  db.get('SELECT * FROM employees WHERE id = ? AND status = ?', [employee_id, 'active'], (err, emp) => {
    if (err || !emp) return res.status(400).json({ error: 'Karyawan tidak ditemukan' });

    if (!status) {
      db.run('DELETE FROM attendance WHERE employee_id = ? AND date = ?', [employee_id, date], function (delErr) {
        if (delErr) return res.status(500).json({ error: 'Error menghapus presensi' });
        res.json({ message: 'Presensi dihapus' });
      });
      return;
    }

    db.run(
      attendanceUpsertSql(),
      [employee_id, emp.plant_id, date, status, req.user.id],
      function (upsertErr) {
        if (upsertErr) {
          console.error('Error menyimpan presensi:', upsertErr);
          return res.status(500).json({ error: 'Error menyimpan presensi' });
        }
        res.json({ message: 'Presensi disimpan', id: this.lastID });
      }
    );
  });
});

router.post('/attendance/mark-column', (req, res) => {
  const { date, status, plantId } = req.body;
  const validStatuses = ['present', 'absent', 'half_day', 'leave'];

  if (!date || !validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Tanggal dan status diperlukan' });
  }

  const weekDates = getWorkWeekDates(getWeekMonday(date));
  if (!weekDates.includes(date)) {
    return res.status(400).json({ error: 'Hanya untuk hari kerja Senin–Sabtu' });
  }

  let empQuery = `SELECT id, plant_id FROM employees WHERE status = 'active'`;
  const empParams = [];
  if (plantId) {
    empQuery += ' AND plant_id = ?';
    empParams.push(plantId);
  }

  db.all(empQuery, empParams, (err, employees) => {
    if (err) return res.status(500).json({ error: 'Error mengambil karyawan' });

    let done = 0;
    if (employees.length === 0) return res.json({ message: 'Tidak ada karyawan', updated: 0 });

    employees.forEach((emp) => {
      db.run(
        attendanceUpsertSql(),
        [emp.id, emp.plant_id, date, status, req.user.id],
        (upsertErr) => {
          if (upsertErr) console.error('Error mark-column attendance:', upsertErr);
          done++;
          if (done === employees.length) {
            res.json({ message: `Presensi ${status} untuk ${done} karyawan`, updated: done });
          }
        }
      );
    });
  });
});

// --- Gaji Mingguan (Monitor) ---

router.get('/salary/monitor', (req, res) => {
  const { weekStart, plantId } = req.query;
  const monday = weekStart || getWeekMonday(new Date());
  const weekDates = getWorkWeekDates(monday);
  const sunday = getWeekSunday(monday);

  let query = `SELECT e.id as employee_id, e.name, e.position, e.base_salary, e.salary_type,
                      e.base_salary as daily_salary,
                      e.plant_id, p.name as plant_name, p.code as plant_code,
                      w.id as salary_id, w.daily_rate, w.days_present, w.days_expected, w.earned_amount,
                      w.bonus, w.deduction, w.total_amount, w.payment_status,
                      w.payment_date, w.notes, w.week_start, w.week_end
               FROM employees e
               LEFT JOIN plants p ON e.plant_id = p.id
               LEFT JOIN weekly_payroll w ON w.employee_id = e.id AND w.week_start = ?
               WHERE e.status = 'active'`;
  const params = [monday];

  if (plantId) {
    query += ' AND e.plant_id = ?';
    params.push(plantId);
  }

  query += ' ORDER BY p.id, e.name';

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Error mengambil data gaji' });

    const enrichNext = (index) => {
      if (index >= rows.length) {
        const data = normalizeRows(rows).map((row) => ({
          ...row,
          daily_salary: resolveDailyRate(row),
          salary_type: row.salary_type || 'daily',
        }));
        return res.json({ week_start: monday, week_end: sunday, week_dates: weekDates, data });
      }

      const row = rows[index];
      if (row.salary_id) {
        enrichNext(index + 1);
        return;
      }

      fetchAttendanceForWeek(row.employee_id, weekDates, (attErr, attRows) => {
        if (!attErr) {
          row.live_days_present = sumAttendanceDays(attRows);
        } else {
          row.live_days_present = 0;
        }
        enrichNext(index + 1);
      });
    };

    enrichNext(0);
  });
});

router.get('/salary/summary', (req, res) => {
  const { weekStart, plantId } = req.query;
  const monday = weekStart || getWeekMonday(new Date());
  const sunday = getWeekSunday(monday);

  let query = `SELECT payment_status, COUNT(*) as count, SUM(total_amount) as total
               FROM weekly_payroll WHERE week_start = ?`;
  const params = [monday];

  if (plantId) {
    query += ' AND plant_id = ?';
    params.push(plantId);
  }

  query += ' GROUP BY payment_status';

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Error mengambil summary gaji' });

    const summary = {
      week_start: monday,
      week_end: sunday,
      total_employees: 0,
      with_record: 0,
      without_record: 0,
      total_payroll: 0,
      total_paid: 0,
      total_unpaid: 0,
      paid_count: 0,
      unpaid_count: 0,
    };

    rows.forEach((row) => {
      summary.with_record += toNumber(row.count);
      summary.total_payroll += toNumber(row.total);
      if (row.payment_status === 'paid') {
        summary.total_paid = toNumber(row.total);
        summary.paid_count = toNumber(row.count);
      } else {
        summary.total_unpaid = toNumber(row.total);
        summary.unpaid_count = toNumber(row.count);
      }
    });

    let empQuery = `SELECT COUNT(*) as count FROM employees WHERE status = 'active'`;
    const empParams = [];
    if (plantId) {
      empQuery += ' AND plant_id = ?';
      empParams.push(plantId);
    }

    db.get(empQuery, empParams, (empErr, empRow) => {
      if (!empErr && empRow) {
        summary.total_employees = empRow.count;
        summary.without_record = empRow.count - summary.with_record;
      }
      res.json({ summary });
    });
  });
});

router.post('/salary/generate', (req, res) => {
  const { weekStart, plantId } = req.body;
  const monday = weekStart || getWeekMonday(new Date());
  const sunday = getWeekSunday(monday);
  const weekDates = getWorkWeekDates(monday);

  let empQuery = `SELECT * FROM employees WHERE status = 'active'`;
  const empParams = [];
  if (plantId) {
    empQuery += ' AND plant_id = ?';
    empParams.push(plantId);
  }

  db.all(empQuery, empParams, (err, employees) => {
    if (err) return res.status(500).json({ error: 'Error mengambil karyawan' });

    let created = 0;
    let updated = 0;
    let skipped = 0;

    const processNext = (index) => {
      if (index >= employees.length) {
        return res.json({
          message: `Gaji minggu ${monday}: ${created} baru, ${updated} diupdate, ${skipped} tanpa perubahan`,
          created,
          updated,
          skipped,
        });
      }

      const emp = employees[index];
      fetchAttendanceForWeek(emp.id, weekDates, (attErr, attRows) => {
        const daysPresent = attErr ? 0 : sumAttendanceDays(attRows);
        const dailyRate = resolveDailyRate(emp);
        const pay = calcPeriodPay(dailyRate, daysPresent, 0, 0);

        db.get(
          'SELECT id, bonus, deduction, notes FROM weekly_payroll WHERE employee_id = ? AND week_start = ?',
          [emp.id, monday],
          (checkErr, existing) => {
            if (existing) {
              const bonus = existing.bonus || 0;
              const deduction = existing.deduction || 0;
              const totalPay = calcPeriodPay(dailyRate, daysPresent, bonus, deduction);

              db.run(
                `UPDATE weekly_payroll SET weekly_salary = ?, daily_rate = ?, days_present = ?,
                 earned_amount = ?, total_amount = ?, week_end = ?, days_expected = 7 WHERE id = ?`,
                [emp.base_salary, dailyRate, daysPresent, totalPay.earnedAmount, totalPay.totalAmount, sunday, existing.id],
                (updErr) => {
                  if (!updErr) updated++;
                  else skipped++;
                  processNext(index + 1);
                }
              );
            } else {
              db.run(
                `INSERT INTO weekly_payroll (employee_id, plant_id, week_start, week_end, weekly_salary,
                 daily_rate, days_present, days_expected, earned_amount, bonus, deduction, total_amount,
                 payment_status, created_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 7, ?, 0, 0, ?, 'unpaid', ?)`,
                [emp.id, emp.plant_id, monday, sunday, emp.base_salary, dailyRate, daysPresent, pay.earnedAmount, pay.totalAmount, req.user.id],
                (insertErr) => {
                  if (!insertErr) created++;
                  else skipped++;
                  processNext(index + 1);
                }
              );
            }
          }
        );
      });
    };

    processNext(0);
  });
});

router.put('/salary/:id', (req, res) => {
  const { id } = req.params;
  const { bonus, deduction, notes, apply_debt_deduction } = req.body;

  db.get('SELECT * FROM weekly_payroll WHERE id = ?', [id], (err, record) => {
    if (err || !record) return res.status(404).json({ error: 'Data gaji tidak ditemukan' });

    const newBonus = bonus != null ? bonus : record.bonus;
    const newDeduction = deduction != null ? deduction : record.deduction;
    const dailyRate = record.daily_rate || record.weekly_salary || 0;
    const totalPay = calcPeriodPay(dailyRate, record.days_present, newBonus, newDeduction);

    let finalNotes = notes != null ? notes : (record.notes || '');
    if (apply_debt_deduction && parseFloat(newDeduction) > 0) {
      const tag = `Potong utang: ${newDeduction}`;
      if (!finalNotes.includes('Potong utang')) {
        finalNotes = finalNotes ? `${finalNotes} | ${tag}` : tag;
      }
    }

    db.run(
      `UPDATE weekly_payroll SET bonus = ?, deduction = ?, earned_amount = ?, total_amount = ?, notes = ?
       WHERE id = ?`,
      [newBonus, newDeduction, totalPay.earnedAmount, totalPay.totalAmount, finalNotes, id],
      function (updateErr) {
        if (updateErr) return res.status(500).json({ error: 'Error mengupdate gaji' });

        if (!apply_debt_deduction || parseFloat(newDeduction) <= 0) {
          return res.json({ message: 'Data gaji berhasil diupdate' });
        }

        const payDate = record.payment_date || record.week_end || new Date().toISOString().slice(0, 10);
        applySalaryDebtDeduction(
          id,
          record.employee_id,
          newDeduction,
          payDate,
          req.user.id,
          (debtErr, result) => {
            if (debtErr) {
              console.error('Error alokasi potongan utang:', debtErr);
              return res.json({
                message: 'Data gaji diupdate, tetapi alokasi utang gagal',
                debt_error: debtErr.message,
              });
            }
            res.json({
              message: result?.skipped
                ? 'Data gaji berhasil diupdate'
                : `Data gaji diupdate & potongan utang Rp ${result.applied} dialokasikan`,
              debt_allocation: result,
            });
          }
        );
      }
    );
  });
});

router.put('/salary/:id/mark-paid', (req, res) => {
  const { id } = req.params;
  const moneyAccountId = req.body.account_id || null;

  db.get(
    `SELECT w.*, e.name as employee_name
     FROM weekly_payroll w
     LEFT JOIN employees e ON e.id = w.employee_id
     WHERE w.id = ?`,
    [id],
    (err, record) => {
      if (err || !record) return res.status(404).json({ error: 'Data gaji tidak ditemukan' });

      const paymentDate = req.body.payment_date || record.week_end || new Date().toISOString().slice(0, 10);

      db.run(
        `UPDATE weekly_payroll SET payment_status = 'paid', payment_date = ? WHERE id = ?`,
        [paymentDate, id],
        function (updErr) {
          if (updErr) return res.status(500).json({ error: 'Error update status pembayaran' });

          const finish = () => {
            postPayrollPayment(
              {
                payrollId: id,
                employeeName: record.employee_name,
                amount: record.total_amount,
                date: paymentDate,
                plantId: record.plant_id,
                createdBy: req.user.id,
                moneyAccountId,
              },
              (mErr) => {
                if (mErr) console.error('Error post mutasi gaji:', mErr.message);
                accountingPost
                  .postPayrollPaid({
                    payrollId: id,
                    amount: record.total_amount,
                    date: paymentDate,
                    plantId: record.plant_id,
                    createdBy: req.user.id,
                    employeeName: record.employee_name,
                  })
                  .catch((jErr) => console.error('Jurnal gaji gagal:', jErr.message));
                res.json({ message: 'Gaji dibayar & tercatat di mutasi kas/bank' });
              }
            );
          };

          if (parseFloat(record.deduction) > 0) {
            applySalaryDebtDeduction(
              id,
              record.employee_id,
              record.deduction,
              paymentDate,
              req.user.id,
              (debtErr) => {
                if (debtErr) console.error('Error alokasi potongan utang saat bayar gaji:', debtErr);
                finish();
              }
            );
          } else {
            finish();
          }
        }
      );
    }
  );
});

router.delete('/salary/:id', (req, res) => {
  const { id } = req.params;
  db.run('DELETE FROM weekly_payroll WHERE id = ?', [id], function (err) {
    if (err) return res.status(500).json({ error: 'Error menghapus data gaji' });
    if (this.changes === 0) return res.status(404).json({ error: 'Data gaji tidak ditemukan' });
    deleteBySource('payroll', `payroll_${id}`, () => {
      accountingPost.removePayroll(id).catch(() => {});
      res.json({ message: 'Data gaji berhasil dihapus' });
    });
  });
});

// --- Kas & Rekening Bank ---

router.get('/money-accounts', (req, res) => {
  const { type, plantId } = req.query;
  let query = `SELECT a.*, p.name as plant_name, p.code as plant_code
               FROM money_accounts a
               LEFT JOIN plants p ON p.id = a.plant_id
               WHERE a.is_active = 1
                 AND (a.plant_id IS NULL OR a.plant_id = 1 OR LOWER(COALESCE(p.code, '')) = 'gilingan')
                 AND LOWER(COALESCE(a.name, '')) NOT LIKE '%pet%'`;
  const params = [];
  if (type) {
    query += ' AND a.type = ?';
    params.push(type);
  }
  if (plantId) {
    query += ' AND (a.plant_id = ? OR a.plant_id IS NULL)';
    params.push(plantId);
  }
  query += ' ORDER BY a.type, a.id';

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Error mengambil akun' });
    if (!rows.length) return res.json({ data: [] });

    let done = 0;
    rows.forEach((row) => {
      getAccountBalance(row.id, (bErr, bal) => {
        row.balance = bErr ? 0 : bal.balance;
        row.total_in = bErr ? 0 : bal.total_in;
        row.total_out = bErr ? 0 : bal.total_out;
        done++;
        if (done === rows.length) res.json({ data: normalizeRows(rows) });
      });
    });
  });
});

router.post('/money-accounts', (req, res) => {
  const { name, type, bank_name, account_number, plant_id, opening_balance } = req.body;
  if (!name || !type || !['kas', 'bank'].includes(type)) {
    return res.status(400).json({ error: 'Nama dan tipe (kas/bank) wajib' });
  }

  db.run(
    `INSERT INTO money_accounts (name, type, bank_name, account_number, plant_id, opening_balance, is_active, created_by)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
    [name, type, bank_name || null, account_number || null, plant_id || null, opening_balance || 0, req.user.id],
    function (err) {
      if (err) return res.status(500).json({ error: 'Error menyimpan akun' });
      res.json({ message: 'Akun berhasil ditambahkan', id: this.lastID });
    }
  );
});

router.put('/money-accounts/:id', (req, res) => {
  const { id } = req.params;
  const { name, type, bank_name, account_number, plant_id, opening_balance, is_active } = req.body;
  if (!name || !type || !['kas', 'bank'].includes(type)) {
    return res.status(400).json({ error: 'Nama dan tipe wajib' });
  }

  db.run(
    `UPDATE money_accounts
     SET name = ?, type = ?, bank_name = ?, account_number = ?, plant_id = ?,
         opening_balance = ?, is_active = ?
     WHERE id = ?`,
    [
      name,
      type,
      bank_name || null,
      account_number || null,
      plant_id || null,
      opening_balance || 0,
      is_active === 0 || is_active === false ? 0 : 1,
      id,
    ],
    function (err) {
      if (err) return res.status(500).json({ error: 'Error update akun' });
      if (this.changes === 0) return res.status(404).json({ error: 'Akun tidak ditemukan' });
      res.json({ message: 'Akun berhasil diupdate' });
    }
  );
});

// --- Mutasi ---

router.get('/mutations', (req, res) => {
  const { accountId, accountType, plantId, startDate, endDate, category, sourceType, direction } = req.query;
  let query = `SELECT m.*, a.name as account_name, a.type as account_type,
                      p.name as plant_name, p.code as plant_code, u.username as created_by_name
               FROM money_mutations m
               LEFT JOIN money_accounts a ON a.id = m.account_id
               LEFT JOIN plants p ON p.id = m.plant_id
               LEFT JOIN users u ON u.id = m.created_by
               WHERE 1=1`;
  const params = [];

  if (accountId) {
    query += ' AND m.account_id = ?';
    params.push(accountId);
  }
  if (accountType && ['kas', 'bank'].includes(accountType)) {
    query += ' AND a.type = ?';
    params.push(accountType);
  }
  if (plantId) {
    query += ' AND m.plant_id = ?';
    params.push(plantId);
  } else {
    query += ' AND (m.plant_id IS NULL OR m.plant_id = 1)';
  }
  if (startDate) {
    query += ' AND m.date >= ?';
    params.push(startDate);
  }
  if (endDate) {
    query += ' AND m.date <= ?';
    params.push(endDate);
  }
  if (category) {
    query += ' AND m.category = ?';
    params.push(category);
  }
  if (sourceType) {
    query += ' AND m.source_type = ?';
    params.push(sourceType);
  } else {
    // Tagihan customer/supplier tidak ditampilkan di Mutasi Bank/Kas (dicatat manual)
    query += " AND m.source_type NOT IN ('tagihan_supplier', 'tagihan_customer')";
  }
  if (direction) {
    query += ' AND m.direction = ?';
    params.push(direction);
  }

  query += ' ORDER BY m.date DESC, m.id DESC LIMIT 500';

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Error mengambil mutasi' });
    res.json({ data: normalizeRows(rows) });
  });
});

router.post('/mutations', (req, res) => {
  const { account_id, direction, amount, date, category, description, plant_id } = req.body;
  if (!account_id || !direction || !amount || !date) {
    return res.status(400).json({ error: 'Akun, arah, jumlah, dan tanggal wajib' });
  }

  postMutation(
    {
      account_id,
      direction,
      amount,
      date,
      category: category || 'Lain-lain',
      description: description || '',
      plant_id: plant_id || null,
      source_type: 'manual',
      source_key: `manual_${Date.now()}_${req.user.id}`,
      created_by: req.user.id,
    },
    (err, result) => {
      if (err) return res.status(500).json({ error: err.message || 'Error menyimpan mutasi' });
      res.json({ message: 'Mutasi berhasil dicatat', id: result.id });
    }
  );
});

router.post('/mutations/import-klikbca', (req, res) => {
  const accountId = Number(req.body.account_id);
  const content = String(req.body.content || '');
  const filename = String(req.body.filename || 'klikbca.csv');

  if (!accountId || !content) {
    return res.status(400).json({ error: 'Rekening bank dan file CSV wajib dipilih' });
  }
  if (!filename.toLowerCase().endsWith('.csv')) {
    return res.status(400).json({ error: 'File harus berformat CSV' });
  }
  if (Buffer.byteLength(content, 'utf8') > 2 * 1024 * 1024) {
    return res.status(400).json({ error: 'Ukuran CSV maksimal 2 MB' });
  }

  db.get(
    `SELECT id, name, plant_id, opening_balance FROM money_accounts
     WHERE id = ? AND type = 'bank' AND is_active = 1`,
    [accountId],
    (accountErr, account) => {
      if (accountErr) return res.status(500).json({ error: 'Error memeriksa rekening bank' });
      if (!account) return res.status(400).json({ error: 'Rekening bank tidak valid atau tidak aktif' });

      let parsed;
      try {
        parsed = parseKlikBcaCsv(content, accountId);
      } catch (parseErr) {
        return res.status(400).json({ error: parseErr.message || 'CSV KlikBCA tidak dapat dibaca' });
      }

      let index = 0;
      let imported = 0;
      let skipped = 0;
      const errors = [];

      const finishImport = () => {
        const applyOpening = (done) => {
          if (parsed.summary.opening_balance == null) return done();
          db.run(
            'UPDATE money_accounts SET opening_balance = ? WHERE id = ?',
            [parsed.summary.opening_balance, account.id],
            (updErr) => {
              if (updErr) errors.push(`Gagal set saldo awal: ${updErr.message}`);
              done();
            }
          );
        };

        applyOpening(() => {
          const kreditOk =
            parsed.summary.total_credit == null ||
            Math.abs(parsed.summary.total_credit - parsed.summary.parsed_credit) < 0.02;
          const debetOk =
            parsed.summary.total_debit == null ||
            Math.abs(parsed.summary.total_debit - parsed.summary.parsed_debit) < 0.02;

          res.json({
            message: [
              `${imported} transaksi berhasil diimpor${skipped ? `, ${skipped} duplikat dilewati` : ''}.`,
              parsed.summary.opening_balance != null
                ? `Saldo awal rekening diset ke ${parsed.summary.opening_balance}.`
                : '',
              kreditOk && debetOk
                ? 'Total kredit/debet cocok dengan ringkasan KlikBCA.'
                : 'Peringatan: total kredit/debet belum cocok dengan ringkasan CSV.',
            ]
              .filter(Boolean)
              .join(' '),
            imported,
            skipped,
            ignored: parsed.ignored,
            summary: parsed.summary,
            errors,
          });
        });
      };

      const importNext = () => {
        if (index >= parsed.transactions.length) {
          return finishImport();
        }

        const transaction = parsed.transactions[index];
        index += 1;
        postMutation(
          {
            account_id: account.id,
            direction: transaction.direction,
            amount: transaction.amount,
            date: transaction.date,
            category: 'Lain-lain',
            description: transaction.description,
            plant_id: account.plant_id || null,
            source_type: 'klikbca',
            source_key: transaction.source_key,
            created_by: req.user.id,
          },
          (postErr, result) => {
            if (postErr) errors.push(`Baris transaksi ${index}: ${postErr.message}`);
            else if (result.skipped) skipped += 1;
            else imported += 1;
            importNext();
          }
        );
      };

      importNext();
    }
  );
});

router.post('/mutations/transfer', (req, res) => {
  const { from_account_id, to_account_id, amount, date, description } = req.body;
  transferBetweenAccounts(
    {
      fromAccountId: from_account_id,
      toAccountId: to_account_id,
      amount,
      date,
      description,
      createdBy: req.user.id,
    },
    (err) => {
      if (err) return res.status(400).json({ error: err.message || 'Error transfer' });
      db.all(
        'SELECT id, type FROM money_accounts WHERE id IN (?, ?)',
        [from_account_id, to_account_id],
        (accErr, accRows) => {
          if (!accErr && accRows) {
            const fromAcc = accRows.find((a) => a.id === Number(from_account_id));
            const toAcc = accRows.find((a) => a.id === Number(to_account_id));
            accountingPost
              .postTransfer({
                transferKey: `transfer_${from_account_id}_${to_account_id}_${date}_${amount}`,
                amount,
                date,
                fromType: fromAcc?.type,
                toType: toAcc?.type,
                createdBy: req.user.id,
                description,
              })
              .catch((jErr) => console.error('Jurnal transfer gagal:', jErr.message));
          }
          res.json({ message: 'Transfer berhasil dicatat di mutasi' });
        }
      );
    }
  );
});

router.delete('/mutations/:id', (req, res) => {
  db.get('SELECT source_type FROM money_mutations WHERE id = ?', [req.params.id], (err, row) => {
    if (err) return res.status(500).json({ error: 'Error' });
    if (!row) return res.status(404).json({ error: 'Mutasi tidak ditemukan' });
    if (row.source_type !== 'manual' && row.source_type !== 'transfer') {
      return res.status(400).json({
        error: 'Mutasi otomatis dari tagihan/gaji/cashflow tidak bisa dihapus di sini',
      });
    }
    db.run('DELETE FROM money_mutations WHERE id = ?', [req.params.id], function (delErr) {
      if (delErr) return res.status(500).json({ error: 'Error menghapus' });
      res.json({ message: 'Mutasi dihapus' });
    });
  });
});

router.put('/mutations/:id', (req, res) => {
  const { id } = req.params;
  const description = req.body.description != null ? String(req.body.description) : null;
  if (description == null) {
    return res.status(400).json({ error: 'Keterangan diperlukan' });
  }

  db.run(
    'UPDATE money_mutations SET description = ? WHERE id = ?',
    [description, id],
    function (err) {
      if (err) return res.status(500).json({ error: 'Error mengupdate keterangan' });
      if (this.changes === 0) return res.status(404).json({ error: 'Mutasi tidak ditemukan' });
      res.json({ message: 'Keterangan berhasil diupdate', description });
    }
  );
});

// --- Laporan Keuangan (dari mutasi — tanpa rekap manual) ---

router.get('/laporan/summary', (req, res) => {
  const { startDate, endDate, plantId } = req.query;
  let where = 'WHERE m.category != \'Transfer\'';
  const params = [];
  if (startDate) {
    where += ' AND m.date >= ?';
    params.push(startDate);
  }
  if (endDate) {
    where += ' AND m.date <= ?';
    params.push(endDate);
  }
  if (plantId) {
    where += ' AND m.plant_id = ?';
    params.push(plantId);
  }

  db.all(
    `SELECT m.direction, SUM(m.amount) as total
     FROM money_mutations m ${where}
     GROUP BY m.direction`,
    params,
    (err, rows) => {
      if (err) return res.status(500).json({ error: 'Error laporan' });
      const summary = { total_in: 0, total_out: 0, balance: 0 };
      rows.forEach((r) => {
        if (r.direction === 'in') summary.total_in = r.total || 0;
        else summary.total_out = r.total || 0;
      });
      summary.balance = summary.total_in - summary.total_out;
      res.json({ summary });
    }
  );
});

router.get('/laporan/by-category', (req, res) => {
  const { startDate, endDate, plantId } = req.query;
  let where = 'WHERE m.category != \'Transfer\'';
  const params = [];
  if (startDate) {
    where += ' AND m.date >= ?';
    params.push(startDate);
  }
  if (endDate) {
    where += ' AND m.date <= ?';
    params.push(endDate);
  }
  if (plantId) {
    where += ' AND m.plant_id = ?';
    params.push(plantId);
  }

  db.all(
    `SELECT m.category, m.direction, SUM(m.amount) as total
     FROM money_mutations m ${where}
     GROUP BY m.category, m.direction
     ORDER BY total DESC`,
    params,
    (err, rows) => {
      if (err) return res.status(500).json({ error: 'Error laporan kategori' });
      res.json({ data: rows });
    }
  );
});

router.get('/laporan/by-account', (req, res) => {
  db.all(
    `SELECT a.id, a.name, a.type, a.plant_id, a.opening_balance, p.name as plant_name
     FROM money_accounts a
     LEFT JOIN plants p ON p.id = a.plant_id
     WHERE a.is_active = 1
     ORDER BY a.type, a.id`,
    [],
    (err, accounts) => {
      if (err) return res.status(500).json({ error: 'Error laporan akun' });
      if (!accounts.length) return res.json({ data: [] });

      let done = 0;
      accounts.forEach((acc) => {
        getAccountBalance(acc.id, (bErr, bal) => {
          Object.assign(acc, bErr ? { balance: 0, total_in: 0, total_out: 0 } : bal);
          done++;
          if (done === accounts.length) res.json({ data: accounts });
        });
      });
    }
  );
});

router.get('/laporan/monthly', (req, res) => {
  const { plantId } = req.query;
  let where = 'WHERE m.category != \'Transfer\'';
  const params = [];
  if (plantId) {
    where += ' AND m.plant_id = ?';
    params.push(plantId);
  }

  db.all(
    `SELECT ${sqlMonthExpr('m.date')} as month, m.direction, SUM(m.amount) as total
     FROM money_mutations m ${where}
     GROUP BY ${sqlMonthExpr('m.date')}, m.direction
     ORDER BY month ASC`,
    params,
    (err, rows) => {
      if (err) return res.status(500).json({ error: 'Error tren bulanan' });
      const map = new Map();
      rows.forEach((r) => {
        if (!map.has(r.month)) map.set(r.month, { month: r.month, income: 0, outcome: 0 });
        const e = map.get(r.month);
        if (r.direction === 'in') e.income = r.total;
        else e.outcome = r.total;
      });
      const data = Array.from(map.values()).map((e) => ({ ...e, balance: e.income - e.outcome }));
      res.json({ data });
    }
  );
});

module.exports = router;
