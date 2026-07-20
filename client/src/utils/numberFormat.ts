/**
 * Format & parse angka format Indonesia (titik = pemisah ribuan).
 * Field berat/harga/rupiah disimpan sebagai bilangan bulat tanpa desimal di UI.
 */

/** Apakah string memakai titik sebagai pemisah ribuan (1.000, 1.000.000) */
export function isIndonesianThousands(value: string): boolean {
  return /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(value.trim());
}

/** MySQL DECIMAL paste: 6550.000, 1470.000 — bukan ketikan 1.000 / 10.570 */
const isMysqlDecimalPaste = (value: string): boolean => {
  const m = String(value).trim().match(/^(\d{4,})\.0+$/);
  return Boolean(m);
};

const mysqlDecimalIntegerPart = (value: string): string => {
  const m = String(value).trim().match(/^(\d{4,})\.0+$/);
  return m ? m[1] : String(value);
};

/** Parse angka dari input form (berat, harga per kg, karung, rupiah tanpa desimal) */
export function parseThousandsNumber(value: string | number | null | undefined): number {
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

  // Angka dengan titik/koma: treat sebagai pemisah ribuan, BUKAN desimal
  if (/^\d+[.,]\d+$/.test(str)) {
    const digits = str.replace(/\D/g, '');
    const n = Number(digits);
    return Number.isFinite(n) ? n : 0;
  }

  const digits = str.replace(/\D/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
}

/** Format input saat mengetik: hanya digit + titik pemisah ribuan */
export function formatThousandsInput(raw: string): string {
  let str = String(raw).trim();

  if (isMysqlDecimalPaste(str)) {
    str = mysqlDecimalIntegerPart(str);
  }

  const digits = str.replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Parse bilangan bulat (jumlah karung, dll.) */
export function parseThousandsInteger(value: string | number | null | undefined): number {
  return Math.trunc(parseThousandsNumber(value));
}

/** Parse nilai dari DB/API (MySQL kadang mengembalikan string) */
export function toNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  return parseThousandsNumber(String(value)) || fallback;
}

/** Jumlahkan array nilai dengan aman (hindari concatenation string) */
export function sumNumbers(values: unknown[]): number {
  return values.reduce<number>((sum, v) => sum + toNumber(v), 0);
}

/** Format rupiah/harga input (digit saja + titik ribuan) — aman untuk harga per kg */
export function formatIntegerRupiahInput(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  const trimmed = digits.replace(/^0+(?=\d)/, '');
  const core = trimmed || '0';
  return core.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Parse input rupiah tampilan → angka */
export function parseMoneyDisplayToNumber(value: string | number | null | undefined): number {
  return parseThousandsNumber(value);
}

/** Parse persen desimal (potongan): mendukung koma/titik desimal */
export function parseDecimalPercent(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;

  const str = String(value).trim();
  if (isIndonesianThousands(str)) {
    const n = parseThousandsNumber(str);
    return Math.min(100, Math.max(0, n));
  }

  const cleaned = str.replace(',', '.').replace(/[^\d.]/g, '');
  const parsed = parseFloat(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(100, parsed);
}

/** Format angka tampilan (kg, qty) tanpa desimal tidak perlu */
export function formatQtyDisplay(value: unknown): string {
  const n = toNumber(value);
  if (n === 0) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}

/** Alias: format harga per kg (selalu bilangan bulat) */
export function formatPricePerKgInput(raw: string): string {
  return formatIntegerRupiahInput(raw);
}
