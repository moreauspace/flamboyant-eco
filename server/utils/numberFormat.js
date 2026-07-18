/** Parse & normalisasi angka — MySQL sering mengembalikan DECIMAL sebagai string */

const isIndonesianThousands = (value) => /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(String(value).trim());

const parseThousandsNumber = (value) => {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;

  const str = String(value).trim();
  if (!str) return 0;

  if (isIndonesianThousands(str)) {
    const cleaned = str.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  }

  if (/^\d+[.,]\d+$/.test(str)) {
    const normalized = str.includes(',')
      ? str.replace(/\./g, '').replace(',', '.')
      : str;
    const n = parseFloat(normalized);
    return Number.isFinite(n) ? n : 0;
  }

  const digits = str.replace(/\D/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
};

const toNumber = (value, fallback = 0) => {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const n = parseFloat(String(value).replace(/,/g, '.'));
  return Number.isFinite(n) ? n : fallback;
};

const sumNumbers = (values) => values.reduce((sum, v) => sum + toNumber(v), 0);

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
    payment_paid_amount: toNumber(row.payment_paid_amount),
    is_return_goods: row.is_return_goods === 1 || row.is_return_goods === true,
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
    speleng: toNumber(row.speleng),
  };
};

module.exports = {
  isIndonesianThousands,
  parseThousandsNumber,
  toNumber,
  sumNumbers,
  normalizeIncomingStockRow,
  normalizeOutgoingStockRow,
};
