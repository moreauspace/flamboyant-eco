const db = require('../database/db');
const { ensureAccountingTables } = require('./accountingSchema');

const EPS = 0.01;

const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

// --- Promise wrappers ---
const dbGet = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });

const dbAll = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });

const dbRun = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ lastID: this?.lastID, changes: this?.changes });
    });
  });

const ready = () =>
  new Promise((resolve, reject) => {
    ensureAccountingTables((err) => (err ? reject(err) : resolve()));
  });

// --- Settings ---
async function getSettings() {
  await ready();
  const rows = await dbAll('SELECT setting_key, setting_value FROM accounting_settings');
  const map = {};
  rows.forEach((r) => {
    map[r.setting_key] = r.setting_value;
  });
  return map;
}

async function getSetting(key) {
  await ready();
  const row = await dbGet('SELECT setting_value FROM accounting_settings WHERE setting_key = ?', [key]);
  return row ? row.setting_value : null;
}

async function setSetting(key, value) {
  await ready();
  const isMySql = db.adapterInfo?.type === 'mysql';
  const sql = isMySql
    ? `INSERT INTO accounting_settings (setting_key, setting_value) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`
    : `INSERT INTO accounting_settings (setting_key, setting_value) VALUES (?, ?)
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`;
  await dbRun(sql, [key, value == null ? null : String(value)]);
}

async function isBooksOpen() {
  const v = await getSetting('books_opened');
  return v === '1' || v === 1 || v === true;
}

async function getOpeningDate() {
  const v = await getSetting('opening_date');
  return v && String(v).trim() ? String(v).trim() : null;
}

/**
 * Auto-posting hanya berlaku bila buku sudah dibuka dan tanggal transaksi
 * sama atau setelah tanggal pembukaan (prospektif).
 */
async function shouldAutoPost(date) {
  if (!(await isBooksOpen())) return false;
  const opening = await getOpeningDate();
  if (!opening) return false;
  if (!date) return true;
  return String(date).slice(0, 10) >= opening;
}

// --- Accounts ---
async function getAccountByCode(code) {
  await ready();
  return dbGet('SELECT * FROM chart_of_accounts WHERE code = ?', [String(code)]);
}

async function getAccountById(id) {
  await ready();
  return dbGet('SELECT * FROM chart_of_accounts WHERE id = ?', [id]);
}

/** Resolve setting_key mapping (e.g. 'acc_kas') into a COA account row. */
async function getMappedAccount(settingKey) {
  const code = await getSetting(settingKey);
  if (!code) return null;
  return getAccountByCode(code);
}

// --- Journal numbering ---
async function nextEntryNo() {
  const row = await dbGet('SELECT COUNT(*) AS cnt FROM journal_entries');
  const seq = (Number(row?.cnt) || 0) + 1;
  return `JRN-${String(seq).padStart(6, '0')}`;
}

/**
 * Resolve a line's account into { account_id, account_code }.
 * Accepts { code } or { account_id } or { account_code }.
 */
async function resolveLineAccount(line) {
  if (line.account_id) {
    const acc = await getAccountById(line.account_id);
    if (!acc) throw new Error(`Akun id ${line.account_id} tidak ditemukan`);
    return { account_id: acc.id, account_code: acc.code };
  }
  const code = line.code || line.account_code;
  if (!code) throw new Error('Baris jurnal tidak punya akun');
  const acc = await getAccountByCode(code);
  if (!acc) throw new Error(`Akun kode ${code} tidak ditemukan di Daftar Akun`);
  return { account_id: acc.id, account_code: acc.code };
}

/**
 * Post a balanced journal entry (header + lines) atomically-ish.
 * Idempotent via (source_type, source_key).
 *
 * opts: { date, description, entry_type, source_type, source_key, plant_id, created_by, lines }
 * line: { code|account_id, debit, credit, memo, plant_id }
 */
async function postJournal(opts) {
  await ready();
  const {
    date,
    description = '',
    entry_type = 'manual',
    source_type = null,
    source_key = null,
    plant_id = null,
    created_by = null,
    lines = [],
  } = opts;

  if (!date) throw new Error('Tanggal jurnal wajib diisi');
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new Error('Jurnal minimal terdiri dari 2 baris (debit & kredit)');
  }

  // Idempotency check
  if (source_type && source_key) {
    const existing = await dbGet(
      'SELECT id, entry_no FROM journal_entries WHERE source_type = ? AND source_key = ?',
      [source_type, source_key]
    );
    if (existing) return { id: existing.id, entry_no: existing.entry_no, skipped: true };
  }

  // Validate & resolve
  let totalDebit = 0;
  let totalCredit = 0;
  const resolved = [];
  for (const line of lines) {
    const debit = round3(line.debit || 0);
    const credit = round3(line.credit || 0);
    if (debit < 0 || credit < 0) throw new Error('Nilai debit/kredit tidak boleh negatif');
    if (debit > 0 && credit > 0) throw new Error('Satu baris tidak boleh punya debit dan kredit sekaligus');
    if (debit === 0 && credit === 0) continue; // skip empty lines
    const acc = await resolveLineAccount(line);
    resolved.push({
      ...acc,
      debit,
      credit,
      memo: line.memo || '',
      plant_id: line.plant_id != null ? line.plant_id : plant_id,
    });
    totalDebit += debit;
    totalCredit += credit;
  }

  if (resolved.length < 2) throw new Error('Jurnal minimal 2 baris berisi nilai');
  if (Math.abs(totalDebit - totalCredit) > EPS) {
    throw new Error(
      `Jurnal tidak seimbang: debit ${round3(totalDebit)} ≠ kredit ${round3(totalCredit)}`
    );
  }

  const entryNo = await nextEntryNo();
  const nowIso = new Date().toISOString().slice(0, 19).replace('T', ' ');

  const header = await dbRun(
    `INSERT INTO journal_entries
       (entry_no, entry_date, description, entry_type, status, source_type, source_key, plant_id, created_by, posted_at)
     VALUES (?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?)`,
    [entryNo, String(date).slice(0, 10), description, entry_type, source_type, source_key, plant_id, created_by, nowIso]
  );
  const entryId = header.lastID;

  for (const l of resolved) {
    await dbRun(
      `INSERT INTO journal_lines (entry_id, account_id, account_code, debit, credit, plant_id, memo)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [entryId, l.account_id, l.account_code, l.debit, l.credit, l.plant_id, l.memo]
    );
  }

  return { id: entryId, entry_no: entryNo, skipped: false };
}

/** Delete a journal entry (and lines) by source key — for automatic re-sync/delete. */
async function deleteJournalBySource(source_type, source_key) {
  await ready();
  const entry = await dbGet(
    'SELECT id FROM journal_entries WHERE source_type = ? AND source_key = ?',
    [source_type, source_key]
  );
  if (!entry) return { deleted: 0 };
  await dbRun('DELETE FROM journal_lines WHERE entry_id = ?', [entry.id]);
  await dbRun('DELETE FROM journal_entries WHERE id = ?', [entry.id]);
  return { deleted: 1, id: entry.id };
}

/** Delete every automatic journal whose source_key starts with a prefix. */
async function deleteJournalsBySourcePrefix(source_type, keyPrefix) {
  await ready();
  const rows = await dbAll(
    'SELECT id FROM journal_entries WHERE source_type = ? AND source_key LIKE ?',
    [source_type, `${keyPrefix}%`]
  );
  for (const r of rows) {
    await dbRun('DELETE FROM journal_lines WHERE entry_id = ?', [r.id]);
    await dbRun('DELETE FROM journal_entries WHERE id = ?', [r.id]);
  }
  return { deleted: rows.length };
}

/** Post a reversing entry for a manual journal (keeps audit trail). */
async function reverseJournalById(entryId, { date, created_by } = {}) {
  await ready();
  const entry = await dbGet('SELECT * FROM journal_entries WHERE id = ?', [entryId]);
  if (!entry) throw new Error('Jurnal tidak ditemukan');
  if (entry.status === 'void') throw new Error('Jurnal sudah dibatalkan');
  if (entry.reversed_entry_id) throw new Error('Jurnal ini sudah dibalik sebelumnya');

  const lines = await dbAll('SELECT * FROM journal_lines WHERE entry_id = ?', [entryId]);
  if (!lines.length) throw new Error('Jurnal tanpa baris tidak bisa dibalik');

  const reversalLines = lines.map((l) => ({
    account_id: l.account_id,
    debit: round3(l.credit),
    credit: round3(l.debit),
    memo: `Pembalik: ${l.memo || ''}`.trim(),
    plant_id: l.plant_id,
  }));

  const result = await postJournal({
    date: date || new Date().toISOString().slice(0, 10),
    description: `Pembalik jurnal ${entry.entry_no}`,
    entry_type: 'reversal',
    source_type: 'reversal',
    source_key: `reversal_of_${entry.id}`,
    plant_id: entry.plant_id,
    created_by,
    lines: reversalLines,
  });

  await dbRun('UPDATE journal_entries SET status = ?, reversed_entry_id = ? WHERE id = ?', [
    'void',
    result.id,
    entry.id,
  ]);

  return result;
}

/**
 * Account balances. Returns array of accounts with debit/credit totals.
 * - asOfDate: cumulative up to and including this date (for Neraca / Neraca Saldo)
 * - startDate/endDate: within period (for Laba Rugi)
 */
async function getAccountActivity({ startDate, endDate, asOfDate, plantId } = {}) {
  await ready();
  let filter = "e.status = 'posted'";
  const params = [];
  if (asOfDate) {
    filter += ' AND e.entry_date <= ?';
    params.push(asOfDate);
  }
  if (startDate) {
    filter += ' AND e.entry_date >= ?';
    params.push(startDate);
  }
  if (endDate) {
    filter += ' AND e.entry_date <= ?';
    params.push(endDate);
  }
  if (plantId) {
    // Filter ketat per pabrik agar laporan Gilingan dan PET terpisah
    filter += ' AND l.plant_id = ?';
    params.push(plantId);
  }

  const rows = await dbAll(
    `SELECT a.id, a.code, a.name, a.type, a.subtype, a.normal_balance,
            COALESCE(agg.total_debit, 0) AS total_debit,
            COALESCE(agg.total_credit, 0) AS total_credit
     FROM chart_of_accounts a
     LEFT JOIN (
       SELECT l.account_id,
              SUM(l.debit) AS total_debit,
              SUM(l.credit) AS total_credit
       FROM journal_lines l
       JOIN journal_entries e ON e.id = l.entry_id
       WHERE ${filter}
       GROUP BY l.account_id
     ) agg ON agg.account_id = a.id
     GROUP BY a.id, a.code, a.name, a.type, a.subtype, a.normal_balance
     ORDER BY a.code`,
    params
  );

  return rows.map((r) => {
    const debit = Number(r.total_debit) || 0;
    const credit = Number(r.total_credit) || 0;
    const balance =
      r.normal_balance === 'debit' ? debit - credit : credit - debit;
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      type: r.type,
      subtype: r.subtype,
      normal_balance: r.normal_balance,
      total_debit: round3(debit),
      total_credit: round3(credit),
      balance: round3(balance),
    };
  });
}

module.exports = {
  round3,
  dbGet,
  dbAll,
  dbRun,
  ready,
  getSettings,
  getSetting,
  setSetting,
  isBooksOpen,
  getOpeningDate,
  shouldAutoPost,
  getAccountByCode,
  getAccountById,
  getMappedAccount,
  postJournal,
  deleteJournalBySource,
  deleteJournalsBySourcePrefix,
  reverseJournalById,
  getAccountActivity,
};
