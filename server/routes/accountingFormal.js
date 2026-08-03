const express = require('express');
const { authenticateToken, checkRole } = require('../middleware/auth');
const {
  ready,
  dbGet,
  dbAll,
  dbRun,
  round3,
  getSettings,
  setSetting,
  isBooksOpen,
  getOpeningDate,
  getAccountByCode,
  postJournal,
  deleteJournalBySource,
  reverseJournalById,
  getAccountActivity,
} = require('../utils/accountingJournal');
const {
  listValuation,
  setOpeningInventory,
} = require('../utils/accountingInventory');
const { getNeracaOperasionalSnapshot } = require('../utils/neracaOperasional');

const router = express.Router();

router.use(authenticateToken);
router.use(checkRole('accounting'));

const TYPE_LABELS = {
  asset: 'Aset',
  liability: 'Kewajiban',
  equity: 'Ekuitas',
  revenue: 'Pendapatan',
  expense: 'Beban',
};

// ---------------------------------------------------------------------------
// Chart of Accounts
// ---------------------------------------------------------------------------
router.get('/coa', async (req, res) => {
  try {
    await ready();
    const includeInactive = req.query.includeInactive === '1' || req.query.includeInactive === 'true';
    const rows = await dbAll(
      `SELECT * FROM chart_of_accounts ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY code`
    );
    res.json({ data: rows, type_labels: TYPE_LABELS });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error mengambil daftar akun' });
  }
});

router.post('/coa', async (req, res) => {
  try {
    await ready();
    const { code, name, type, subtype, normal_balance, parent_code } = req.body;
    if (!code || !name || !type || !normal_balance) {
      return res.status(400).json({ error: 'Kode, nama, tipe, dan saldo normal wajib' });
    }
    if (!['asset', 'liability', 'equity', 'revenue', 'expense'].includes(type)) {
      return res.status(400).json({ error: 'Tipe akun tidak valid' });
    }
    if (!['debit', 'credit'].includes(normal_balance)) {
      return res.status(400).json({ error: 'Saldo normal harus debit atau credit' });
    }
    const existing = await getAccountByCode(code);
    if (existing) return res.status(400).json({ error: 'Kode akun sudah dipakai' });

    const result = await dbRun(
      `INSERT INTO chart_of_accounts (code, name, type, subtype, normal_balance, parent_code, is_active, is_system)
       VALUES (?, ?, ?, ?, ?, ?, 1, 0)`,
      [String(code), name, type, subtype || null, normal_balance, parent_code || null]
    );
    res.json({ message: 'Akun berhasil ditambahkan', id: result.lastID });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error menyimpan akun' });
  }
});

router.put('/coa/:id', async (req, res) => {
  try {
    await ready();
    const { id } = req.params;
    const { name, type, subtype, normal_balance, parent_code, is_active } = req.body;
    const acc = await dbGet('SELECT * FROM chart_of_accounts WHERE id = ?', [id]);
    if (!acc) return res.status(404).json({ error: 'Akun tidak ditemukan' });

    await dbRun(
      `UPDATE chart_of_accounts
       SET name = ?, type = ?, subtype = ?, normal_balance = ?, parent_code = ?, is_active = ?
       WHERE id = ?`,
      [
        name != null ? name : acc.name,
        type || acc.type,
        subtype != null ? subtype : acc.subtype,
        normal_balance || acc.normal_balance,
        parent_code != null ? parent_code : acc.parent_code,
        is_active === 0 || is_active === false ? 0 : 1,
        id,
      ]
    );
    res.json({ message: 'Akun berhasil diupdate' });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error mengupdate akun' });
  }
});

router.delete('/coa/:id', async (req, res) => {
  try {
    await ready();
    const { id } = req.params;
    const acc = await dbGet('SELECT * FROM chart_of_accounts WHERE id = ?', [id]);
    if (!acc) return res.status(404).json({ error: 'Akun tidak ditemukan' });
    if (acc.is_system) return res.status(400).json({ error: 'Akun sistem tidak bisa dihapus' });
    const used = await dbGet('SELECT COUNT(*) AS cnt FROM journal_lines WHERE account_id = ?', [id]);
    if (Number(used?.cnt) > 0) {
      return res.status(400).json({ error: 'Akun sudah dipakai di jurnal, tidak bisa dihapus. Nonaktifkan saja.' });
    }
    await dbRun('DELETE FROM chart_of_accounts WHERE id = ?', [id]);
    res.json({ message: 'Akun berhasil dihapus' });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error menghapus akun' });
  }
});

// ---------------------------------------------------------------------------
// Settings (mapping akun + tanggal pembukuan)
// ---------------------------------------------------------------------------
router.get('/settings', async (req, res) => {
  try {
    const settings = await getSettings();
    const accounts = await dbAll('SELECT id, code, name, type, normal_balance FROM chart_of_accounts WHERE is_active = 1 ORDER BY code');
    res.json({ settings, accounts });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error mengambil pengaturan' });
  }
});

router.put('/settings', async (req, res) => {
  try {
    const updates = req.body || {};
    const allowed = Object.keys(updates).filter((k) => k.startsWith('acc_'));
    for (const key of allowed) {
      const code = updates[key];
      if (code) {
        const acc = await getAccountByCode(code);
        if (!acc) return res.status(400).json({ error: `Kode akun ${code} untuk ${key} tidak ditemukan` });
      }
      await setSetting(key, code || '');
    }
    res.json({ message: 'Pengaturan akun berhasil disimpan' });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error menyimpan pengaturan' });
  }
});

// ---------------------------------------------------------------------------
// Pembukaan Buku
// ---------------------------------------------------------------------------
router.get('/opening', async (req, res) => {
  try {
    const opened = await isBooksOpen();
    const openingDate = await getOpeningDate();
    const settings = await getSettings();
    const accounts = await dbAll(
      'SELECT id, code, name, type, normal_balance FROM chart_of_accounts WHERE is_active = 1 ORDER BY code'
    );
    const inventory = await listValuation();

    let openingEntry = null;
    const entry = await dbGet(
      "SELECT * FROM journal_entries WHERE source_type = 'opening' AND source_key = 'opening_main'"
    );
    if (entry) {
      const lines = await dbAll(
        `SELECT l.*, a.name AS account_name, a.type AS account_type
         FROM journal_lines l JOIN chart_of_accounts a ON a.id = l.account_id
         WHERE l.entry_id = ? ORDER BY a.code`,
        [entry.id]
      );
      openingEntry = { ...entry, lines };
    }

    res.json({ books_opened: opened, opening_date: openingDate, settings, accounts, inventory, opening_entry: openingEntry });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error mengambil data pembukaan' });
  }
});

router.post('/opening', async (req, res) => {
  try {
    await ready();
    const { opening_date, accounts = [], inventory = [] } = req.body || {};
    if (!opening_date) return res.status(400).json({ error: 'Tanggal pembukaan wajib diisi' });

    const settings = await getSettings();
    const persediaanCode = settings.acc_persediaan || '1400';
    const equityCode = settings.acc_opening_equity || '3300';

    // Inventory total (nilai persediaan awal)
    let inventoryTotal = 0;
    const invClean = [];
    for (const item of inventory) {
      const name = String(item.product_name || '').trim();
      const qty = round3(item.quantity || 0);
      const val = round3(item.value || 0);
      if (!name || (qty === 0 && val === 0)) continue;
      inventoryTotal = round3(inventoryTotal + val);
      invClean.push({ product_name: name, quantity: qty, value: val });
    }

    // Build lines from provided account balances (amount on the account's normal side)
    const lines = [];
    let totalDebit = 0;
    let totalCredit = 0;
    for (const a of accounts) {
      const code = String(a.code || '').trim();
      if (!code || code === persediaanCode) continue; // persediaan diisi otomatis dari inventory
      const acc = await getAccountByCode(code);
      if (!acc) return res.status(400).json({ error: `Kode akun ${code} tidak ditemukan` });
      const amount = round3(a.amount || 0);
      if (amount === 0) continue;
      if (acc.normal_balance === 'debit') {
        lines.push({ code, debit: amount, credit: 0, memo: 'Saldo awal' });
        totalDebit = round3(totalDebit + amount);
      } else {
        lines.push({ code, debit: 0, credit: amount, memo: 'Saldo awal' });
        totalCredit = round3(totalCredit + amount);
      }
    }

    // Persediaan dari inventory
    if (inventoryTotal > 0) {
      lines.push({ code: persediaanCode, debit: inventoryTotal, credit: 0, memo: 'Saldo awal persediaan' });
      totalDebit = round3(totalDebit + inventoryTotal);
    }

    // Balancing ke Opening Balance Equity
    const diff = round3(totalDebit - totalCredit);
    if (diff > 0) {
      lines.push({ code: equityCode, debit: 0, credit: diff, memo: 'Saldo awal (penyeimbang)' });
    } else if (diff < 0) {
      lines.push({ code: equityCode, debit: -diff, credit: 0, memo: 'Saldo awal (penyeimbang)' });
    }

    if (lines.length < 2) {
      return res.status(400).json({ error: 'Isi minimal satu saldo awal akun atau persediaan' });
    }

    // Reset opening lama lalu posting ulang
    await deleteJournalBySource('opening', 'opening_main');
    await postJournal({
      date: opening_date,
      description: 'Jurnal Pembukaan (Saldo Awal)',
      entry_type: 'opening',
      source_type: 'opening',
      source_key: 'opening_main',
      created_by: req.user.id,
      lines,
    });

    // Set valuasi persediaan awal
    for (const item of invClean) {
      await setOpeningInventory({
        productName: item.product_name,
        quantity: item.quantity,
        value: item.value,
        date: opening_date,
        sourceKey: `opening_${item.product_name}`,
      });
    }

    await setSetting('opening_date', String(opening_date).slice(0, 10));
    await setSetting('books_opened', '1');

    res.json({ message: 'Pembukaan buku berhasil. Jurnal otomatis kini aktif mulai tanggal pembukaan.' });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error memproses pembukaan buku' });
  }
});

// ---------------------------------------------------------------------------
// Jurnal Umum
// ---------------------------------------------------------------------------
router.get('/journal', async (req, res) => {
  try {
    await ready();
    const { startDate, endDate, sourceType, status, entryType } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    if (startDate) { where += ' AND e.entry_date >= ?'; params.push(startDate); }
    if (endDate) { where += ' AND e.entry_date <= ?'; params.push(endDate); }
    if (sourceType) { where += ' AND e.source_type = ?'; params.push(sourceType); }
    if (status) { where += ' AND e.status = ?'; params.push(status); }
    if (entryType) { where += ' AND e.entry_type = ?'; params.push(entryType); }

    const rows = await dbAll(
      `SELECT e.*, u.username AS created_by_name,
              (SELECT COALESCE(SUM(debit),0) FROM journal_lines WHERE entry_id = e.id) AS total_debit
       FROM journal_entries e
       LEFT JOIN users u ON u.id = e.created_by
       ${where}
       ORDER BY e.entry_date DESC, e.id DESC
       LIMIT 500`,
      params
    );
    res.json({ data: rows });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error mengambil jurnal' });
  }
});

router.get('/journal/:id', async (req, res) => {
  try {
    await ready();
    const entry = await dbGet(
      `SELECT e.*, u.username AS created_by_name FROM journal_entries e
       LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?`,
      [req.params.id]
    );
    if (!entry) return res.status(404).json({ error: 'Jurnal tidak ditemukan' });
    const lines = await dbAll(
      `SELECT l.*, a.name AS account_name, a.type AS account_type
       FROM journal_lines l JOIN chart_of_accounts a ON a.id = l.account_id
       WHERE l.entry_id = ? ORDER BY l.id`,
      [req.params.id]
    );
    res.json({ data: { ...entry, lines } });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error mengambil detail jurnal' });
  }
});

router.post('/journal', async (req, res) => {
  try {
    const { date, description, plant_id, lines } = req.body || {};
    if (!date || !Array.isArray(lines)) {
      return res.status(400).json({ error: 'Tanggal dan baris jurnal wajib' });
    }
    const result = await postJournal({
      date,
      description: description || 'Jurnal umum manual',
      entry_type: 'manual',
      source_type: 'manual_journal',
      source_key: `mj_${Date.now()}_${req.user.id}`,
      plant_id: plant_id || null,
      created_by: req.user.id,
      lines,
    });
    res.json({ message: 'Jurnal berhasil diposting', ...result });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Error posting jurnal' });
  }
});

router.post('/journal/:id/reverse', async (req, res) => {
  try {
    const result = await reverseJournalById(req.params.id, {
      date: req.body?.date,
      created_by: req.user.id,
    });
    res.json({ message: 'Jurnal pembalik berhasil dibuat', ...result });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Error membalik jurnal' });
  }
});

// ---------------------------------------------------------------------------
// Buku Besar
// ---------------------------------------------------------------------------
router.get('/laporan/buku-besar', async (req, res) => {
  try {
    await ready();
    const { accountId, startDate, endDate } = req.query;
    // Untuk mode "Gilingan saja": abaikan plantId dari client dan paksa Gilingan.
    const plantId = '1';
    if (!accountId) return res.status(400).json({ error: 'accountId wajib' });
    const account = await dbGet('SELECT * FROM chart_of_accounts WHERE id = ?', [accountId]);
    if (!account) return res.status(404).json({ error: 'Akun tidak ditemukan' });

    // Saldo awal sebelum startDate
    let openingBalance = 0;
    if (startDate) {
      const beforeParams = [accountId, startDate];
      let plantClause = '';
      if (plantId) { plantClause = ' AND l.plant_id = ?'; beforeParams.push(plantId); }
      const before = await dbGet(
        `SELECT COALESCE(SUM(l.debit),0) AS d, COALESCE(SUM(l.credit),0) AS c
         FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
         WHERE l.account_id = ? AND e.status = 'posted' AND e.entry_date < ?${plantClause}`,
        beforeParams
      );
      const d = Number(before?.d) || 0;
      const c = Number(before?.c) || 0;
      openingBalance = account.normal_balance === 'debit' ? d - c : c - d;
    }

    const params = [accountId];
    let where = "WHERE l.account_id = ? AND e.status = 'posted'";
    if (startDate) { where += ' AND e.entry_date >= ?'; params.push(startDate); }
    if (endDate) { where += ' AND e.entry_date <= ?'; params.push(endDate); }
    if (plantId) { where += ' AND l.plant_id = ?'; params.push(plantId); }

    const lines = await dbAll(
      `SELECT e.entry_no, e.entry_date, e.description, e.source_type, l.debit, l.credit, l.memo
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
       ${where}
       ORDER BY e.entry_date ASC, e.id ASC`,
      params
    );

    let running = round3(openingBalance);
    const rows = lines.map((l) => {
      const d = Number(l.debit) || 0;
      const c = Number(l.credit) || 0;
      running = round3(running + (account.normal_balance === 'debit' ? d - c : c - d));
      return { ...l, debit: d, credit: c, balance: running };
    });

    res.json({
      account,
      opening_balance: round3(openingBalance),
      ending_balance: running,
      data: rows,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error buku besar' });
  }
});

// ---------------------------------------------------------------------------
// Neraca Saldo (Trial Balance)
// ---------------------------------------------------------------------------
router.get('/laporan/neraca-saldo', async (req, res) => {
  try {
    const { asOfDate } = req.query;
    // Untuk mode "Gilingan saja": abaikan plantId dari client dan paksa Gilingan.
    const plantId = '1';
    const opened = await isBooksOpen();
    const activity = await getAccountActivity({ asOfDate, plantId });
    const rows = activity
      .filter((a) => a.total_debit !== 0 || a.total_credit !== 0)
      .map((a) => {
        const net = a.normal_balance === 'debit'
          ? a.total_debit - a.total_credit
          : a.total_credit - a.total_debit;
        return {
          ...a,
          debit_balance: net >= 0 ? (a.normal_balance === 'debit' ? net : 0) : (a.normal_balance === 'debit' ? 0 : -net),
          credit_balance: net >= 0 ? (a.normal_balance === 'credit' ? net : 0) : (a.normal_balance === 'credit' ? 0 : -net),
        };
      });
    const totalDebit = round3(rows.reduce((s, r) => s + r.debit_balance, 0));
    const totalCredit = round3(rows.reduce((s, r) => s + r.credit_balance, 0));
    res.json({
      books_opened: opened,
      as_of_date: asOfDate || null,
      data: rows,
      total_debit: totalDebit,
      total_credit: totalCredit,
      balanced: Math.abs(totalDebit - totalCredit) < 0.01,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error neraca saldo' });
  }
});

// ---------------------------------------------------------------------------
// Laporan Laba Rugi
// ---------------------------------------------------------------------------
router.get('/laporan/laba-rugi', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    // Untuk mode "Gilingan saja": abaikan plantId dari client dan paksa Gilingan.
    const plantId = '1';
    const opened = await isBooksOpen();
    const openingDate = await getOpeningDate();
    const activity = await getAccountActivity({ startDate, endDate, plantId });

    const revenue = activity.filter((a) => a.type === 'revenue' && a.balance !== 0);
    const cogs = activity.filter((a) => a.type === 'expense' && a.subtype === 'cogs' && a.balance !== 0);
    const expenses = activity.filter(
      (a) => a.type === 'expense' && a.subtype !== 'cogs' && a.subtype !== 'other_expense' && a.balance !== 0
    );
    const otherExpense = activity.filter((a) => a.type === 'expense' && a.subtype === 'other_expense' && a.balance !== 0);
    const otherRevenue = revenue.filter((a) => a.subtype === 'other_revenue');
    const operatingRevenue = revenue.filter((a) => a.subtype !== 'other_revenue');

    const sum = (arr) => round3(arr.reduce((s, a) => s + a.balance, 0));
    const totalOperatingRevenue = sum(operatingRevenue);
    const totalCogs = sum(cogs);
    const grossProfit = round3(totalOperatingRevenue - totalCogs);
    const totalOperatingExpense = sum(expenses);
    const operatingProfit = round3(grossProfit - totalOperatingExpense);
    const totalOtherRevenue = sum(otherRevenue);
    const totalOtherExpense = sum(otherExpense);
    const netProfit = round3(operatingProfit + totalOtherRevenue - totalOtherExpense);

    res.json({
      books_opened: opened,
      opening_date: openingDate,
      start_date: startDate || null,
      end_date: endDate || null,
      operating_revenue: operatingRevenue,
      total_operating_revenue: totalOperatingRevenue,
      cogs,
      total_cogs: totalCogs,
      gross_profit: grossProfit,
      operating_expenses: expenses,
      total_operating_expense: totalOperatingExpense,
      operating_profit: operatingProfit,
      other_revenue: otherRevenue,
      total_other_revenue: totalOtherRevenue,
      other_expense: otherExpense,
      total_other_expense: totalOtherExpense,
      net_profit: netProfit,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error laporan laba rugi' });
  }
});

// ---------------------------------------------------------------------------
// Laporan Neraca (Balance Sheet)
// ---------------------------------------------------------------------------
router.get('/laporan/neraca', async (req, res) => {
  try {
    const { asOfDate } = req.query;
    // Untuk mode "Gilingan saja": abaikan plantId dari client dan paksa Gilingan.
    const plantId = '1';
    const opened = await isBooksOpen();
    const openingDate = await getOpeningDate();

    // Semua aktivitas s/d tanggal untuk pos neraca
    const activity = await getAccountActivity({ asOfDate, plantId });

    // Laba berjalan (net income) = pendapatan - beban s/d tanggal (sejak pembukuan)
    const plActivity = await getAccountActivity({ endDate: asOfDate, plantId });
    const revenueTotal = round3(
      plActivity.filter((a) => a.type === 'revenue').reduce((s, a) => s + a.balance, 0)
    );
    const expenseTotal = round3(
      plActivity.filter((a) => a.type === 'expense').reduce((s, a) => s + a.balance, 0)
    );
    const currentEarnings = round3(revenueTotal - expenseTotal);

    const assets = activity.filter((a) => a.type === 'asset' && a.balance !== 0);
    const liabilities = activity.filter((a) => a.type === 'liability' && a.balance !== 0);
    const equity = activity.filter((a) => a.type === 'equity' && a.balance !== 0);

    const sum = (arr) => round3(arr.reduce((s, a) => s + a.balance, 0));
    const currentAssets = assets.filter((a) => a.subtype === 'current_asset');
    const fixedAssets = assets.filter((a) => a.subtype !== 'current_asset');
    const currentLiabilities = liabilities.filter((a) => a.subtype === 'current_liability');
    const longTermLiabilities = liabilities.filter((a) => a.subtype !== 'current_liability');

    const totalAssets = sum(assets);
    const totalLiabilities = sum(liabilities);
    const totalEquityAccounts = sum(equity);
    const totalEquity = round3(totalEquityAccounts + currentEarnings);
    const totalLiabilitiesEquity = round3(totalLiabilities + totalEquity);

    res.json({
      books_opened: opened,
      opening_date: openingDate,
      as_of_date: asOfDate || null,
      current_assets: currentAssets,
      fixed_assets: fixedAssets,
      total_assets: totalAssets,
      current_liabilities: currentLiabilities,
      long_term_liabilities: longTermLiabilities,
      total_liabilities: totalLiabilities,
      equity,
      current_earnings: currentEarnings,
      total_equity: totalEquity,
      total_liabilities_equity: totalLiabilitiesEquity,
      balanced: Math.abs(totalAssets - totalLiabilitiesEquity) < 0.01,
      difference: round3(totalAssets - totalLiabilitiesEquity),
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error laporan neraca' });
  }
});

// ---------------------------------------------------------------------------
// Snapshot operasional Neraca (Kas/Bank/UM/Persediaan/Stok Retur) — auto dari sistem
// ---------------------------------------------------------------------------
router.get('/laporan/neraca-operasional', async (req, res) => {
  try {
    const asOfDate = String(req.query.asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const data = await getNeracaOperasionalSnapshot(asOfDate);
    res.json({ data });
  } catch (err) {
    console.error('Error neraca operasional:', err);
    res.status(500).json({ error: err.message || 'Error mengambil data operasional neraca' });
  }
});

// ---------------------------------------------------------------------------
// Valuasi persediaan
// ---------------------------------------------------------------------------
router.get('/inventory-valuation', async (req, res) => {
  try {
    const rows = await listValuation();
    const total = round3(rows.reduce((s, r) => s + (Number(r.total_value) || 0), 0));
    res.json({ data: rows, total_value: total });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error valuasi persediaan' });
  }
});

module.exports = router;
