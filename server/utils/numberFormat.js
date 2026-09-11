/** Parse & normalisasi angka — MySQL sering mengembalikan DECIMAL sebagai string "80000.000" */

/** Format ketikan Indonesia: 80.000 atau 1.000.000 atau 1.000,50 */
const isIndonesianThousands = (value) =>
  /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(String(value).trim());

const isMysqlDecimalPaste = (value) =>
  /^(\d{4,})\.0+$/.test(String(value).trim());

const mysqlDecimalIntegerPart = (value) => {
  const m = String(value).trim().match(/^(\d{4,})\.0+$/);
  return m ? m[1] : String(value);
};

const parseThousandsNumber = (value) => {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;

  let str = String(value).trim();
  if (!str) return 0;

  if (isIndonesianThousands(str)) {
    const cleaned = str.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  }

  if (isMysqlDecimalPaste(str)) {
    const n = parseFloat(mysqlDecimalIntegerPart(str));
    return Number.isFinite(n) ? n : 0;
  }

  if (/^-?\d+[.,]\d+$/.test(str)) {
    const digits = str.replace(/\D/g, '');
    const n = Number(digits);
    return Number.isFinite(n) ? n : 0;
  }

  if (/^-?\d+,\d+$/.test(str)) {
    const n = parseFloat(str.replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }

  const digits = str.replace(/[^\d-]/g, '');
  if (!digits || digits === '-') return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
};

/** Untuk nilai dari DB / API */
const toNumber = (value, fallback = 0) => {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const parsed = parseThousandsNumber(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const sumNumbers = (values) => values.reduce((sum, v) => sum + toNumber(v), 0);

const NUMERIC_FIELD_HINT =
  /amount|balance|total|price|weight|salary|rate|bonus|deduction|earned|opening|remaining|days_|daily_|weekly_|base_|payment_paid|quantity|speleng|revenue_|dp_|sisa_|ongkos_|potongan_|count|max_order/i;

const normalizeRowNumbers = (row, extraKeys = []) => {
  if (!row || typeof row !== 'object') return row;
  const out = { ...row };
  Object.keys(out).forEach((key) => {
    if (extraKeys.length && !extraKeys.includes(key) && !NUMERIC_FIELD_HINT.test(key)) return;
    const val = out[key];
    if (val === null || val === undefined) return;
    if (typeof val === 'number') {
      out[key] = Number.isFinite(val) ? val : 0;
      return;
    }
    if (typeof val === 'string' && NUMERIC_FIELD_HINT.test(key)) {
      out[key] = toNumber(val);
    } else if (typeof val === 'string' && /^-?\d+(\.\d+)?$/.test(val.trim())) {
      out[key] = toNumber(val);
    }
  });
  return out;
};

const normalizeRows = (rows, extraKeys = []) =>
  (rows || []).map((row) => normalizeRowNumbers(row, extraKeys));

/** Normalisasi baris incoming_stock dari MySQL */
const normalizeIncomingStockRow = (row) => {
  if (!row) return row;
  return {
    ...row,
    weight: toNumber(row.weight),
    price_per_kg: toNumber(row.price_per_kg),
    total_price: toNumber(row.total_price),
    price: toNumber(row.price),
    jumlah_karung: toNumber(row.jumlah_karung),
    potongan_persen: toNumber(row.potongan_persen),
    dp_awal: toNumber(row.dp_awal),
    sisa_dp: toNumber(row.sisa_dp),
    ongkos_total_berat: toNumber(row.ongkos_total_berat),
    ongkos_harga: toNumber(row.ongkos_harga),
    ongkos_total: toNumber(row.ongkos_total),
    ongkos_harga_tonase: toNumber(row.ongkos_harga_tonase),
    ongkos_harga_non_tonase: toNumber(row.ongkos_harga_non_tonase),
    ongkos_ditanggung: String(row.ongkos_ditanggung || 'supplier').toLowerCase() === 'company' ? 'company' : 'supplier',
    ongkos_ditanggung_tonase:
      String(row.ongkos_ditanggung_tonase || row.ongkos_ditanggung || 'supplier').toLowerCase() === 'company'
        ? 'company'
        : 'supplier',
    ongkos_ditanggung_non_tonase:
      String(row.ongkos_ditanggung_non_tonase || row.ongkos_ditanggung || 'supplier').toLowerCase() === 'company'
        ? 'company'
        : 'supplier',
    ongkos_extra: (() => {
      if (!row.ongkos_extra) return [];
      if (Array.isArray(row.ongkos_extra)) return row.ongkos_extra;
      if (typeof row.ongkos_extra === 'string') {
        try {
          const parsed = JSON.parse(row.ongkos_extra);
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      }
      return [];
    })(),
    payment_paid_amount: toNumber(row.payment_paid_amount),
    is_return_goods: row.is_return_goods === 1 || row.is_return_goods === true,
    return_type: row.return_type || null,
    supplier_return_taken_at: row.supplier_return_taken_at || null,
  };
};

/** Normalisasi baris outgoing_stock dari MySQL */
const normalizeOutgoingStockRow = (row) => {
  if (!row) return row;
  return {
    ...row,
    weight: toNumber(row.weight),
    quantity: toNumber(row.quantity),
    buy_price: toNumber(row.buy_price),
    sell_price: toNumber(row.sell_price),
    revenue_before_fee: toNumber(row.revenue_before_fee),
    revenue_after_fee: toNumber(row.revenue_after_fee),
    dp_awal: toNumber(row.dp_awal),
    sisa_dp: toNumber(row.sisa_dp),
    ongkos: toNumber(row.ongkos),
    speleng: toNumber(row.speleng),
  };
};

module.exports = {
  isIndonesianThousands,
  parseThousandsNumber,
  toNumber,
  sumNumbers,
  normalizeRowNumbers,
  normalizeRows,
  normalizeIncomingStockRow,
  normalizeOutgoingStockRow,
};
