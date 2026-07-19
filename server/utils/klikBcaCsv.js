const crypto = require('crypto');

function parseCsvRows(text) {
  const input = String(text || '').replace(/^\uFEFF/, '');
  const firstLines = input.split(/\r?\n/).slice(0, 15);
  const delimiter = [';', ',', '\t'].sort((a, b) => {
    const count = (char) => firstLines.reduce((sum, line) => sum + (line.split(char).length - 1), 0);
    return count(b) - count(a);
  })[0];

  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (char === '"') {
      if (quoted && input[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      row.push(field.trim());
      field = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

function normalizeHeader(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function parseDate(value) {
  const raw = String(value || '').trim().replace(/^'+/, '');
  if (!raw || raw.toUpperCase() === 'PEND') return null;

  let match = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (match) {
    let [, day, month, year] = match;
    if (year.length === 2) year = `20${year}`;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  match = raw.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (match) {
    return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  }
  return null;
}

function yearFrom(lastDate) {
  if (lastDate && /^\d{4}/.test(lastDate)) return Number(lastDate.slice(0, 4));
  return new Date().getFullYear();
}

function resolveTransactionDate(rawDate, description, lastDate) {
  const direct = parseDate(rawDate);
  if (direct) return direct;

  const desc = String(description || '');
  let match = desc.match(/TANGGAL\s*:?\s*(\d{1,2})\/(\d{1,2})/i);
  if (match) {
    return `${yearFrom(lastDate)}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  }

  // Kode referensi KlikBCA: 1807/FTSCY = 18/07
  match = desc.match(/\b(\d{2})(\d{2})\/(?:FTSCY|FTSME|FTSC)/i);
  if (match) {
    return `${yearFrom(lastDate)}-${match[2]}-${match[1]}`;
  }

  // Baris PEND tanpa tanggal eksplisit: pakai tanggal transaksi terakhir
  if (lastDate) return lastDate;
  return null;
}

function parseAmount(value) {
  const raw = String(value || '').trim();
  const upper = raw.toUpperCase();
  const suffix = upper.match(/\b(DB|DR|DEBIT|CR|CREDIT)\b/);
  let numeric = raw
    .replace(/\b(DB|DR|DEBIT|CR|CREDIT)\b/gi, '')
    .replace(/[^\d,.\-]/g, '')
    .trim();
  if (!numeric) return null;

  const lastComma = numeric.lastIndexOf(',');
  const lastDot = numeric.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    const decimalChar = lastComma > lastDot ? ',' : '.';
    const thousandsChar = decimalChar === ',' ? '.' : ',';
    numeric = numeric.split(thousandsChar).join('').replace(decimalChar, '.');
  } else if (lastComma >= 0) {
    const decimals = numeric.length - lastComma - 1;
    numeric = decimals <= 2 ? numeric.replace(/\./g, '').replace(',', '.') : numeric.replace(/,/g, '');
  } else if (lastDot >= 0) {
    const decimals = numeric.length - lastDot - 1;
    numeric = decimals <= 2 ? numeric.replace(/,/g, '') : numeric.replace(/\./g, '');
  }

  const amount = Math.abs(Number(numeric));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  let direction = Number(numeric) < 0 ? 'out' : null;
  if (suffix) direction = ['DB', 'DR', 'DEBIT'].includes(suffix[1]) ? 'out' : 'in';
  return { amount, direction };
}

function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 20); i += 1) {
    const headers = rows[i].map(normalizeHeader);
    const hasDate = headers.some((h) => ['tanggal', 'date', 'tgl'].includes(h));
    const hasAmount = headers.some((h) =>
      ['jumlah', 'amount', 'nominal', 'debit', 'credit', 'kredit', 'mutasi'].includes(h)
    );
    if (hasDate && hasAmount) return { index: i, headers };
  }
  return null;
}

function indexOfAny(headers, names) {
  return headers.findIndex((header) => names.includes(header));
}

function isSummaryLabel(value) {
  const key = normalizeHeader(value);
  return ['saldoawal', 'kredit', 'debet', 'debit', 'saldoakhir', 'norekening', 'nama', 'matauang'].includes(key);
}

function parseSummary(rows) {
  const summary = {
    opening_balance: null,
    total_credit: null,
    total_debit: null,
    ending_balance: null,
  };

  rows.forEach((cells) => {
    const label = normalizeHeader(cells[0]);
    const amountCell = cells.find((cell, idx) => idx > 0 && /^-?\d/.test(String(cell || '').replace(/[^\d.\-]/g, '')));
    const parsed = amountCell ? parseAmount(amountCell) : null;
    if (!parsed) return;
    if (label === 'saldoawal') summary.opening_balance = parsed.amount;
    if (label === 'kredit') summary.total_credit = parsed.amount;
    if (label === 'debet' || label === 'debit') summary.total_debit = parsed.amount;
    if (label === 'saldoakhir') summary.ending_balance = parsed.amount;
  });

  return summary;
}

function parseKlikBcaCsv(text, accountId) {
  const rows = parseCsvRows(text);
  const header = findHeader(rows);
  if (!header) {
    throw new Error('Format CSV KlikBCA tidak dikenali. Pastikan file memiliki kolom Tanggal dan Jumlah/Mutasi.');
  }

  const headers = header.headers;
  const dateIndex = indexOfAny(headers, ['tanggal', 'date', 'tgl']);
  const amountIndex = indexOfAny(headers, ['jumlah', 'amount', 'nominal', 'mutasi']);
  const debitIndex = indexOfAny(headers, ['debit', 'debet']);
  const creditIndex = indexOfAny(headers, ['credit', 'kredit']);
  const descriptionIndex = indexOfAny(headers, ['keterangan', 'description', 'deskripsi', 'uraian']);
  const branchIndex = indexOfAny(headers, ['cabang', 'branch']);
  const balanceIndex = indexOfAny(headers, ['saldo', 'balance']);
  let directionIndex = indexOfAny(headers, ['dbcr', 'crdb', 'arah', 'direction']);
  if (directionIndex < 0) {
    const sampleRows = rows.slice(header.index + 1, header.index + 21);
    directionIndex = headers.findIndex((_, columnIndex) => {
      const values = sampleRows
        .map((sample) => String(sample[columnIndex] || '').trim().toUpperCase())
        .filter(Boolean);
      return values.length > 0 && values.every((value) => ['DB', 'DR', 'DEBIT', 'CR', 'CREDIT'].includes(value));
    });
  }

  const summary = parseSummary(rows);
  const seen = new Map();
  const transactions = [];
  let ignored = 0;
  let lastDate = null;

  rows.slice(header.index + 1).forEach((cells) => {
    if (isSummaryLabel(cells[0])) return;

    const description = String(cells[descriptionIndex] || 'Import KlikBCA').trim();
    const date = resolveTransactionDate(cells[dateIndex], description, lastDate);
    let parsed = null;
    let direction = null;

    if (debitIndex >= 0 && String(cells[debitIndex] || '').trim()) {
      parsed = parseAmount(cells[debitIndex]);
      direction = 'out';
    } else if (creditIndex >= 0 && String(cells[creditIndex] || '').trim()) {
      parsed = parseAmount(cells[creditIndex]);
      direction = 'in';
    } else if (amountIndex >= 0) {
      parsed = parseAmount(cells[amountIndex]);
      direction = parsed?.direction || null;
      if (!direction && directionIndex >= 0) {
        const marker = String(cells[directionIndex] || '').trim().toUpperCase();
        if (['DB', 'DR', 'DEBIT'].includes(marker)) direction = 'out';
        if (['CR', 'CREDIT'].includes(marker)) direction = 'in';
      }
    }

    if (!date || !parsed || !direction) {
      ignored += 1;
      return;
    }

    lastDate = date;
    const branch = branchIndex >= 0
      ? String(cells[branchIndex] || '').trim().replace(/^'+/, '')
      : '';
    const balance = balanceIndex >= 0 ? String(cells[balanceIndex] || '').trim() : '';
    const fingerprint = [accountId, date, direction, parsed.amount, description, branch, balance].join('|');
    const occurrence = (seen.get(fingerprint) || 0) + 1;
    seen.set(fingerprint, occurrence);
    const sourceKey = crypto
      .createHash('sha256')
      .update(`${fingerprint}|${occurrence}`)
      .digest('hex');

    transactions.push({
      date,
      direction,
      amount: parsed.amount,
      description: branch ? `${description} · Cabang ${branch}` : description,
      source_key: sourceKey,
    });
  });

  if (!transactions.length) {
    throw new Error('Tidak ada transaksi DB/CR yang dapat dibaca dari CSV.');
  }

  const totalCredit = transactions
    .filter((tx) => tx.direction === 'in')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const totalDebit = transactions
    .filter((tx) => tx.direction === 'out')
    .reduce((sum, tx) => sum + tx.amount, 0);

  return {
    transactions,
    ignored,
    summary: {
      ...summary,
      parsed_credit: Math.round(totalCredit * 100) / 100,
      parsed_debit: Math.round(totalDebit * 100) / 100,
    },
  };
}

module.exports = { parseKlikBcaCsv };
