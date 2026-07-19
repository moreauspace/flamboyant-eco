export const INCOME_CATEGORIES = ['Penjualan', 'Pendapatan Lain', 'Lain-lain'];
export const OUTCOME_CATEGORIES = [
  'Bahan Baku',
  'Gaji & Upah',
  'Operasional',
  'Listrik & Utilitas',
  'Perawatan & Mesin',
  'Transportasi',
  'Lain-lain',
];

export const CHART_COLORS = [
  '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899',
];

export const formatCurrency = (value: number) => `Rp ${formatNumberDots(value)}`;

/** Hari hadir: 6 atau 5,5 — tanpa trailing .000 dari DECIMAL MySQL */
export function formatDaysPresent(value: number | string | null | undefined): string {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? '').trim());
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
  return String(rounded).replace('.', ',');
}

/** Format angka dengan pemisah ribuan titik: 80000 → 80.000 */
export function formatNumberDots(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';

  let num: number;
  if (typeof value === 'number') {
    num = value;
  } else {
    const raw = String(value).trim();
    // Angka murni / DECIMAL MySQL ("1000000.000") — jangan treat titik sebagai ribuan
    if (/^-?\d+(\.\d+)?$/.test(raw)) {
      num = parseFloat(raw);
    } else {
      // Input Indonesia: "1.000.000" atau "1.000,50"
      num = parseRupiahInput(raw);
    }
  }

  if (Number.isNaN(num)) return '';

  const [intPart, decPart] = num.toFixed(2).split('.');
  const formattedInt = parseInt(intPart, 10).toLocaleString('id-ID');
  const dec = parseInt(decPart, 10);
  if (dec === 0) return formattedInt;
  return `${formattedInt},${decPart.replace(/0+$/, '') || '0'}`;
}

/** Parse input format Indonesia: 80.000 → 80000, 1.000,50 → 1000.5 */
export function parseRupiahInput(value: string): number {
  if (!value || !String(value).trim()) return 0;
  const cleaned = String(value).replace(/\./g, '').replace(',', '.');
  const parsed = parseFloat(cleaned);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** Format saat mengetik (hanya digit, otomatis titik setiap 3 digit) */
export function formatRupiahInput(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (!digits) return '';
  return parseInt(digits, 10).toLocaleString('id-ID');
}

export const formatMonth = (month: string) => {
  const [year, m] = month.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${names[parseInt(m, 10) - 1]} ${year}`;
};
