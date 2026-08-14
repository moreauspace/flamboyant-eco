const XLSX = require('xlsx');

const MONTH_NAMES_ID = [
  'januari', 'februari', 'maret', 'april', 'mei', 'juni',
  'juli', 'agustus', 'september', 'oktober', 'november', 'desember'
];

const MONTH_NAMES_EN = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december'
];

const monthIndexFromName = (text) => {
  const clean = String(text || '').trim().toLowerCase();
  if (clean.length < 3) return -1;
  const findIn = (list) => list.findIndex((name) => name.startsWith(clean) || clean.startsWith(name));
  const id = findIn(MONTH_NAMES_ID);
  if (id >= 0) return id;
  return findIn(MONTH_NAMES_EN);
};

/** Semua tanggal demand disimpan sebagai tanggal 1 (data bulanan). */
const normalizeMonthDate = (value) => {
  if (value === undefined || value === null || value === '') return null;

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}-01`;
  }

  const text = String(value).trim();
  if (!text) return null;

  // 2025-01-15 / 2025-01 / 2025/01
  const iso = text.match(/^(\d{4})[-/](\d{1,2})/);
  if (iso) {
    const month = Number(iso[2]);
    if (month >= 1 && month <= 12) return `${iso[1]}-${String(month).padStart(2, '0')}-01`;
  }

  // 01/2025 atau 01-2025
  const numeric = text.match(/^(\d{1,2})[-/](\d{4})$/);
  if (numeric) {
    const month = Number(numeric[1]);
    if (month >= 1 && month <= 12) return `${numeric[2]}-${String(month).padStart(2, '0')}-01`;
  }

  // 15/01/2025
  const dmy = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    const month = Number(dmy[2]);
    if (month >= 1 && month <= 12) return `${dmy[3]}-${String(month).padStart(2, '0')}-01`;
  }

  // "Januari 2025", "Jan-2025", "Januari - 2025"
  const named = text.match(/^([A-Za-z]+)\s*[-/ ]\s*(\d{4})$/);
  if (named) {
    const monthIndex = monthIndexFromName(named[1]);
    if (monthIndex >= 0) return `${named[2]}-${String(monthIndex + 1).padStart(2, '0')}-01`;
  }

  // Serial date Excel (sel tanggal tanpa format)
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    const parsed = XLSX.SSF.parse_date_code(Number(text));
    if (parsed && parsed.y >= 1900) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-01`;
    }
  }

  return null;
};

const parseQuantity = (value) => {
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
    // 1.234 / 12.345.678 → pemisah ribuan, bukan desimal
    text = text.replace(/\./g, '');
  }

  const num = Number(text);
  return Number.isFinite(num) ? num : null;
};

const PRODUCT_HEADER_PATTERN = /(jenis|produk|product|barang|item|material|nama)/i;
const DATE_HEADER_PATTERN = /(tanggal|date|bulan|periode|period)/i;
const QTY_HEADER_PATTERN = /(jumlah|qty|quantity|tonase|tonnage|berat|weight|demand|volume|total)/i;

const cellText = (value) => (value === undefined || value === null ? '' : String(value).trim());

const toTon = (quantity, unit) => {
  const converted = unit === 'kg' ? quantity / 1000 : quantity;
  return Math.round(converted * 1000) / 1000;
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
    const months = (matrix[i] || [])
      .map((cell, col) => {
        const date = normalizeMonthDate(cell);
        return date ? { col, date, header: cellText(cell) } : null;
      })
      .filter(Boolean);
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
        const quantity = parseQuantity(row[col]);
        if (quantity === null) return;
        const unit = /kg/i.test(header) ? 'kg' : defaultUnit;
        rows.push({
          product_name: productName,
          record_date: date,
          quantity: toTon(quantity, unit),
          unit: 'ton'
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
  const productCol = headerCells.findIndex((c) => PRODUCT_HEADER_PATTERN.test(c));
  const dateCol = headerCells.findIndex((c) => DATE_HEADER_PATTERN.test(c));
  const qtyCol = headerCells.findIndex((c) => QTY_HEADER_PATTERN.test(c));

  if (productCol < 0 || qtyCol < 0 || dateCol < 0) {
    warnings.push('Kolom jenis barang, tanggal, atau jumlah tidak ditemukan.');
    return { rows, warnings, format: 'unknown' };
  }

  const qtyUnit = /kg/i.test(headerCells[qtyCol] || '') ? 'kg' : defaultUnit;

  for (let r = longHeaderIndex + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const productName = cellText(row[productCol]);
    const recordDate = normalizeMonthDate(row[dateCol]);
    const quantity = parseQuantity(row[qtyCol]);
    if (!productName || !recordDate || quantity === null) continue;
    rows.push({
      product_name: productName,
      record_date: recordDate,
      quantity: toTon(quantity, qtyUnit),
      unit: 'ton'
    });
  }

  return { rows, warnings, format: 'long' };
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
  const matrix = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
    header: 1,
    raw: true,
    defval: null,
    blankrows: false
  });
  return extractRowsFromSheet(matrix, defaultUnit);
};

module.exports = {
  normalizeMonthDate,
  parseQuantity,
  extractRowsFromSheet,
  parseDemandWorkbook
};
