const XLSX = require('xlsx');

const MONTH_NAMES_ID = [
  'januari', 'februari', 'maret', 'april', 'mei', 'juni',
  'juli', 'agustus', 'september', 'oktober', 'november', 'desember'
];

const MONTH_NAMES_EN = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december'
];

/** Batas wajar periode demand (cegah serial Excel/kg terbaca sebagai tahun 20xx jauh). */
const getDemandYearBounds = () => {
  const current = new Date().getFullYear();
  return {
    minYear: Math.min(2010, current - 20),
    maxYear: current + 2,
  };
};

const isPlausibleDemandYear = (year) => {
  const y = Number(year);
  if (!Number.isInteger(y)) return false;
  const { minYear, maxYear } = getDemandYearBounds();
  return y >= minYear && y <= maxYear;
};

const formatMonthStart = (year, monthIndex0) => {
  if (!isPlausibleDemandYear(year)) return null;
  const month = Number(monthIndex0) + 1;
  if (month < 1 || month > 12) return null;
  return `${year}-${String(month).padStart(2, '0')}-01`;
};

const monthIndexFromName = (text) => {
  const clean = String(text || '')
    .trim()
    .toLowerCase()
    .replace(/\./g, '');
  if (clean.length < 3) return -1;
  const findIn = (list) => list.findIndex((name) => name.startsWith(clean) || clean.startsWith(name));
  const id = findIn(MONTH_NAMES_ID);
  if (id >= 0) return id;
  return findIn(MONTH_NAMES_EN);
};

/**
 * Tahun 2 digit: 00–69 → 2000–2069, 70–99 → 1970–1999.
 * Untuk demand modern, tahun < minYear tetap ditolak oleh formatMonthStart.
 */
const expandTwoDigitYear = (yy) => {
  const n = Number(yy);
  if (!Number.isInteger(n) || n < 0 || n > 99) return null;
  return n <= 69 ? 2000 + n : 1900 + n;
};

const looksLikeMonthHeaderText = (text) => {
  const raw = String(text || '').trim();
  if (!raw) return false;
  if (/^\d{4}[-/]\d{1,2}/.test(raw)) return true;
  if (/^\d{1,2}[-/]\d{4}$/.test(raw)) return true;
  if (/^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(raw)) return true;
  const named = raw.match(/^([A-Za-z.]+)\s*[-/ ]\s*(\d{2,4})$/);
  if (named && monthIndexFromName(named[1]) >= 0) return true;
  // Hanya nama bulan (jarang) — jangan anggap angka murni sebagai header bulan
  if (/^[A-Za-z.]+$/.test(raw) && monthIndexFromName(raw) >= 0) return true;
  return false;
};

/**
 * Semua tanggal demand disimpan sebagai tanggal 1 (data bulanan).
 * @param {*} value
 * @param {{ allowExcelSerial?: boolean }} [options]
 */
const normalizeMonthDate = (value, options = {}) => {
  const allowExcelSerial = options.allowExcelSerial !== false;

  if (value === undefined || value === null || value === '') return null;

  // SheetJS cellDates:true → Date UTC; pakai UTC agar tidak geser bulan.
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return formatMonthStart(value.getUTCFullYear(), value.getUTCMonth());
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    // Angka 5+ digit hampir selalu tonase/kg, bukan label bulan — hanya terima
    // sebagai serial Excel jika diizinkan DAN hasil tahunnya wajar.
    if (!allowExcelSerial) return null;
    if (value >= 10000) {
      const parsed = XLSX.SSF.parse_date_code(value);
      if (parsed && isPlausibleDemandYear(parsed.y)) {
        return formatMonthStart(parsed.y, parsed.m - 1);
      }
      return null;
    }
    return null;
  }

  const text = String(value).trim();
  if (!text) return null;

  // 2025-01-15 / 2025-01 / 2025/01
  const iso = text.match(/^(\d{4})[-/](\d{1,2})/);
  if (iso) {
    return formatMonthStart(Number(iso[1]), Number(iso[2]) - 1);
  }

  // 01/2025 atau 01-2025
  const numeric = text.match(/^(\d{1,2})[-/](\d{4})$/);
  if (numeric) {
    return formatMonthStart(Number(numeric[2]), Number(numeric[1]) - 1);
  }

  // 15/01/2025 atau 15/01/25
  const dmy = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmy) {
    const yearRaw = dmy[3];
    const year = yearRaw.length === 2 ? expandTwoDigitYear(Number(yearRaw)) : Number(yearRaw);
    return formatMonthStart(year, Number(dmy[2]) - 1);
  }

  // "Januari 2025", "Jan-2025", "Des-25", "Januari - 2025"
  const named = text.match(/^([A-Za-z.]+)\s*[-/ ]\s*(\d{2,4})$/);
  if (named) {
    const monthIndex = monthIndexFromName(named[1]);
    if (monthIndex >= 0) {
      const yearRaw = named[2];
      const year = yearRaw.length === 2 ? expandTwoDigitYear(Number(yearRaw)) : Number(yearRaw);
      return formatMonthStart(year, monthIndex);
    }
  }

  // Serial date Excel sebagai teks ("44927") — tolak jika di luar rentang wajar
  if (allowExcelSerial && /^\d{5}(\.\d+)?$/.test(text)) {
    const parsed = XLSX.SSF.parse_date_code(Number(text));
    if (parsed && isPlausibleDemandYear(parsed.y)) {
      return formatMonthStart(parsed.y, parsed.m - 1);
    }
  }

  return null;
};

const parseQuantity = (value, unit = 'ton') => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;

  let text = String(value).trim();
  if (!text || /^-+$/.test(text)) return null;
  text = text.replace(/[^\d.,-]/g, '');
  if (!text || text === '-') return null;

  // Format Indonesia: 1.234,56 → 1234.56
  if (text.includes(',') && text.includes('.')) {
    text = text.lastIndexOf(',') > text.lastIndexOf('.')
      ? text.replace(/\./g, '').replace(',', '.')
      : text.replace(/,/g, '');
  } else if (text.includes(',')) {
    text = text.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
    const groups = text.split('.');
    // 1.234.567 atau angka kg "5.000" = ribuan. "21.525" ton = desimal 3 angka.
    if (groups.length >= 3 || String(unit).toLowerCase() === 'kg') {
      text = text.replace(/\./g, '');
    }
  }

  const num = Number(text);
  return Number.isFinite(num) ? num : null;
};

const PRODUCT_HEADER_PATTERN = /(jenis|produk|product|barang|item|material|nama)/i;
const DATE_HEADER_PATTERN = /(tanggal|date|bulan|periode|period|waktu|month|bln)/i;
const QTY_HEADER_PATTERN = /(jumlah|qty|quantity|tonase|tonnage|berat|weight|demand|volume|total)/i;

const cellText = (value) => {
  if (value === undefined || value === null) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, '0');
    return `${y}-${m}-01`;
  }
  return String(value).trim();
};

const toTon = (quantity, unit) => {
  const converted = unit === 'kg' ? quantity / 1000 : quantity;
  return Math.round(converted * 1000) / 1000;
};

/**
 * Deteksi kolom bulan di baris header.
 * Tidak memakai angka serial mentah dari baris data (bisa jadi tonase kg → tahun 209x).
 */
const detectMonthColumns = (row) => {
  const cells = row || [];
  const months = [];
  for (let col = 0; col < cells.length; col++) {
    const cell = cells[col];
    if (cell === undefined || cell === null || cell === '') continue;

    // Date object dari Excel (header tanggal) — OK jika tahun wajar
    if (cell instanceof Date) {
      const date = normalizeMonthDate(cell);
      if (date) months.push({ col, date, header: cellText(cell) });
      continue;
    }

    // Label teks bulan ("Januari 2025", "2025-01", ...) — OK
    // Angka murni / serial diabaikan di header agar tonase tidak jadi "Des 2093"
    if (typeof cell === 'number') continue;
    const text = String(cell).trim();
    if (!looksLikeMonthHeaderText(text)) continue;

    const date = normalizeMonthDate(text, { allowExcelSerial: false });
    if (date) months.push({ col, date, header: text });
  }
  return months;
};

/**
 * Baca sheet (array of arrays) dalam dua format:
 * - lebar: kolom jenis barang + satu kolom per bulan ("Januari 2025", "2025-01", ...)
 * - panjang: kolom jenis barang + kolom tanggal + kolom jumlah
 */
const extractRowsFromSheet = (matrix, defaultUnit = 'ton') => {
  const rows = [];
  const warnings = [];
  const headerScanLimit = Math.min(matrix.length, 15);

  let headerIndex = -1;
  let monthColumns = [];

  for (let i = 0; i < headerScanLimit; i++) {
    const months = detectMonthColumns(matrix[i] || []);
    if (months.length > monthColumns.length) {
      monthColumns = months;
      headerIndex = i;
    }
  }

  // Format lebar butuh minimal 2 kolom bulan agar tidak salah tebak.
  if (monthColumns.length >= 2 && headerIndex >= 0) {
    const headerCells = (matrix[headerIndex] || []).map(cellText);
    const monthCols = new Set(monthColumns.map((m) => m.col));
    const columnCount = Math.max(headerCells.length, ...matrix.map((row) => (row || []).length));

    let productCol = headerCells.findIndex((cell, idx) => !monthCols.has(idx) && PRODUCT_HEADER_PATTERN.test(cell));
    if (productCol < 0) {
      const firstFree = [...Array(columnCount).keys()].find((idx) => !monthCols.has(idx));
      productCol = firstFree === undefined ? 0 : firstFree;
    }

    for (let r = headerIndex + 1; r < matrix.length; r++) {
      const row = matrix[r] || [];
      const productName = cellText(row[productCol]);
      if (!productName) continue;
      if (/^(total|jumlah|grand total|subtotal)$/i.test(productName)) continue;

      monthColumns.forEach(({ col, date, header }) => {
        const unit = /kg/i.test(header) ? 'kg' : defaultUnit;
        const quantity = parseQuantity(row[col], unit);
        if (quantity === null || !(quantity > 0)) return;
        rows.push({
          product_name: productName,
          record_date: date,
          quantity: toTon(quantity, unit),
          unit: 'ton',
        });
      });
    }

    return { rows, warnings, format: 'wide' };
  }

  // Format panjang
  let longHeaderIndex = -1;
  for (let i = 0; i < headerScanLimit; i++) {
    const cells = (matrix[i] || []).map(cellText);
    if (cells.some((c) => PRODUCT_HEADER_PATTERN.test(c)) && cells.some((c) => QTY_HEADER_PATTERN.test(c))) {
      longHeaderIndex = i;
      break;
    }
  }

  if (longHeaderIndex < 0) {
    warnings.push('Header tidak dikenali. Gunakan kolom jenis barang + kolom per bulan, atau kolom Jenis Barang, Tanggal, Jumlah.');
    return { rows, warnings, format: 'unknown' };
  }

  const headerCells = (matrix[longHeaderIndex] || []).map(cellText);
  let productCol = headerCells.findIndex((c) => PRODUCT_HEADER_PATTERN.test(c));
  let dateCol = headerCells.findIndex((c) => DATE_HEADER_PATTERN.test(c));
  let qtyCol = headerCells.findIndex((c) => QTY_HEADER_PATTERN.test(c));

  if (dateCol < 0 && productCol >= 0 && qtyCol >= 0) {
    const candidateCols = headerCells
      .map((_, idx) => idx)
      .filter((idx) => idx !== productCol && idx !== qtyCol);
    let best = { col: -1, hits: 0 };
    candidateCols.forEach((col) => {
      let hits = 0;
      for (let r = longHeaderIndex + 1; r < matrix.length; r++) {
        if (normalizeMonthDate((matrix[r] || [])[col])) hits += 1;
      }
      if (hits > best.hits) best = { col, hits };
    });
    if (best.hits >= 3) dateCol = best.col;
  }

  if (productCol < 0 || qtyCol < 0 || dateCol < 0) {
    warnings.push('Kolom jenis barang, tanggal, atau jumlah tidak ditemukan.');
    return { rows, warnings, format: 'unknown' };
  }

  const qtyUnit = /kg/i.test(headerCells[qtyCol] || '') ? 'kg' : defaultUnit;

  for (let r = longHeaderIndex + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const productName = cellText(row[productCol]);
    if (/^(total|jumlah|grand total|subtotal)$/i.test(productName)) continue;
    const recordDate = normalizeMonthDate(row[dateCol]);
    const quantity = parseQuantity(row[qtyCol], qtyUnit);
    if (!productName || !recordDate || quantity === null || !(quantity > 0)) continue;
    rows.push({
      product_name: productName,
      record_date: recordDate,
      quantity: toTon(quantity, qtyUnit),
      unit: 'ton',
    });
  }

  return { rows, warnings, format: 'long' };
};

/** Perluas !ref agar baris terakhir di luar used-range Excel tetap terbaca. */
const expandSheetRange = (sheet) => {
  if (!sheet || typeof sheet !== 'object') return;
  let maxRow = 0;
  let maxCol = 0;
  Object.keys(sheet).forEach((key) => {
    if (key.startsWith('!')) return;
    const cell = XLSX.utils.decode_cell(key);
    if (cell.r > maxRow) maxRow = cell.r;
    if (cell.c > maxCol) maxCol = cell.c;
  });
  const current = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']) : null;
  const start = current ? current.s : { r: 0, c: 0 };
  const end = {
    r: Math.max(current ? current.e.r : 0, maxRow),
    c: Math.max(current ? current.e.c : 0, maxCol),
  };
  sheet['!ref'] = XLSX.utils.encode_range({ s: start, e: end });
};

/** Parse file .xlsx/.xls/.csv (base64) menjadi baris demand bulanan dalam ton. */
const parseDemandWorkbook = (fileBase64, defaultUnit = 'ton') => {
  const payload = String(fileBase64 || '');
  const base64 = payload.includes(',') ? payload.split(',').pop() : payload;
  const buffer = Buffer.from(base64, 'base64');
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    return { rows: [], warnings: ['File tidak memiliki sheet.'], format: 'unknown' };
  }
  const sheet = workbook.Sheets[sheetName];
  expandSheetRange(sheet);
  const matrix = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: true,
    defval: null,
    blankrows: false,
  });
  return extractRowsFromSheet(matrix, defaultUnit);
};

/** Hapus demand 0/negatif — Dt=0 merusak MAPE. */
const cleanupZeroDemandRows = (db, callback) => {
  const done = typeof callback === 'function' ? callback : () => {};
  db.run(
    'DELETE FROM demand_history WHERE quantity IS NULL OR quantity <= 0',
    [],
    function (err) {
      if (err) return done(err);
      const removed = this?.changes || 0;
      if (removed > 0) {
        console.log(`🧹 Menghapus ${removed} baris demand dengan Dt ≤ 0`);
      }
      done(null, removed);
    }
  );
};

const cleanupImplausibleDemandDates = (db, callback) => {
  const done = typeof callback === 'function' ? callback : () => {};
  const { minYear, maxYear } = getDemandYearBounds();
  const minDate = `${minYear}-01-01`;
  const maxDate = `${maxYear}-12-31`;
  db.run(
    `DELETE FROM demand_history
     WHERE record_date < ? OR record_date > ?`,
    [minDate, maxDate],
    function (err) {
      if (err) return done(err);
      const removed = this?.changes || 0;
      if (removed > 0) {
        console.log(`🧹 Menghapus ${removed} baris demand dengan periode tidak wajar (<${minYear} atau >${maxYear})`);
      }
      done(null, removed);
    }
  );
};

module.exports = {
  normalizeMonthDate,
  parseQuantity,
  extractRowsFromSheet,
  parseDemandWorkbook,
  isPlausibleDemandYear,
  getDemandYearBounds,
  cleanupImplausibleDemandDates,
  cleanupZeroDemandRows,
};
