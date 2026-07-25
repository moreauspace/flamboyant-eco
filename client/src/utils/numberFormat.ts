/**
 * Format & parse angka format Indonesia (titik = pemisah ribuan).
 * Berat (kg) mendukung desimal (koma); harga/rupiah tetap bilangan bulat di UI.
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

/**
 * Format input berat (kg) dengan desimal.
 * Pemisah ribuan = titik, desimal = koma (contoh: 1.234,5).
 */
export function formatKgInput(raw: string): string {
  let str = String(raw ?? '').trim();
  if (!str) return '';

  // MySQL DECIMAL paste: 2000.000 → 2000 (bukan 2.000,000)
  if (isMysqlDecimalPaste(str)) {
    str = mysqlDecimalIntegerPart(str);
  }

  str = str.replace(/[^\d.,]/g, '');
  if (!str) return '';

  // Hindari koma/titik di depan tanpa angka: ",0" / ".5"
  if (/^[.,]/.test(str)) {
    str = `0${str}`;
  }

  const lastComma = str.lastIndexOf(',');
  const lastDot = str.lastIndexOf('.');
  let intDigits = '';
  let decDigits = '';
  let trailingComma = false;

  if (lastComma >= 0 && lastComma >= lastDot) {
    intDigits = str.slice(0, lastComma).replace(/\D/g, '');
    decDigits = str.slice(lastComma + 1).replace(/\D/g, '').slice(0, 3);
    trailingComma = str.endsWith(',') && decDigits === '';
  } else if (lastDot >= 0) {
    const before = str.slice(0, lastDot).replace(/\D/g, '');
    const after = str.slice(lastDot + 1).replace(/\D/g, '');
    const dotCount = (str.match(/\./g) || []).length;

    if (/^\d{1,3}(\.\d{3})+$/.test(str)) {
      // Murni pemisah ribuan: 1.000 / 12.345.678
      intDigits = str.replace(/\D/g, '');
    } else if (dotCount === 1 && after.length <= 3) {
      intDigits = before;
      // 2000.000 / 1980.000 → bilangan bulat, jangan jadi 2.000,000
      if (/^0+$/.test(after)) {
        decDigits = '';
      } else if (str.endsWith('.') && after === '') {
        trailingComma = true;
      } else {
        decDigits = after.slice(0, 3);
      }
    } else {
      intDigits = str.replace(/\D/g, '');
    }
  } else {
    intDigits = str.replace(/\D/g, '');
  }

  if (!intDigits && !decDigits && !trailingComma) return '';

  const normalizedInt =
    intDigits.replace(/^0+(?=\d)/, '') || (decDigits || trailingComma ? '0' : '');
  if (!normalizedInt) return '';

  const formattedInt = normalizedInt.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (trailingComma) return `${formattedInt},`;
  if (decDigits) return `${formattedInt},${decDigits}`;
  return formattedInt;
}

/** Format angka kg dari nilai numerik (hasil hitungan / DB) */
export function formatKgFromNumber(value: number): string {
  if (!Number.isFinite(value)) return '';
  const rounded = Math.round(value * 1000) / 1000;
  const [intPart, decPart] = String(rounded).split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (!decPart) return formattedInt;
  return `${formattedInt},${decPart}`;
}

/** Parse berat kg (dukung desimal koma/titik) */
export function parseKgNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;

  const str = String(value).trim();
  if (!str) return 0;

  if (/^\d{1,3}(\.\d{3})*(,\d+)?$/.test(str)) {
    const n = parseFloat(str.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }

  if (/^\d+,\d*$/.test(str)) {
    const n = parseFloat(str.replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }

  // Desimal Barat / string DECIMAL MySQL: 10.5, 6550.500
  if (/^\d+\.\d+$/.test(str) && !/^\d{1,3}(\.\d{3})+$/.test(str)) {
    const n = parseFloat(str);
    return Number.isFinite(n) ? n : 0;
  }

  if (isMysqlDecimalPaste(str)) {
    const n = parseFloat(mysqlDecimalIntegerPart(str));
    return Number.isFinite(n) ? n : 0;
  }

  return parseThousandsNumber(str);
}
