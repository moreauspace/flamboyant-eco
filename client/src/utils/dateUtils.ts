export const JAKARTA_TZ = 'Asia/Jakarta';

export function parseDateString(dateStr: string): { year: number; month: number; day: number } | null {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return null;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);
  if (isNaN(year) || isNaN(month) || isNaN(day)) return null;
  return { year, month, day };
}

export function formatDateString(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Format a Date or YYYY-MM-DD string as YYYY-MM-DD in Jakarta (WIB) timezone */
export function formatDateJakarta(date: Date | string): string {
  if (typeof date === 'string') {
    const parsed = parseDateString(date);
    if (parsed) return formatDateString(parsed.year, parsed.month, parsed.day);
  }

  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: JAKARTA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** Today's date as YYYY-MM-DD in Jakarta (WIB) timezone */
export function getJakartaToday(): string {
  return formatDateJakarta(new Date());
}

export function getJakartaDateParts(date: Date = new Date()): { year: number; month: number; day: number } {
  const formatted = formatDateJakarta(date);
  return parseDateString(formatted)!;
}

/** Initial calendar month based on Jakarta timezone */
export function getInitialCalendarDate(): Date {
  const { year, month } = getJakartaDateParts();
  return new Date(year, month - 1, 1);
}

/** Build YYYY-MM-DD for a calendar cell (monthIndex is 0-based) */
export function buildCalendarDateStr(year: number, monthIndex: number, day: number): string {
  return formatDateString(year, monthIndex + 1, day);
}

/** Check if a YYYY-MM-DD date falls in the current Jakarta month */
export function isSameMonthJakarta(dateStr: string, refDate: Date = new Date()): boolean {
  const parsed = parseDateString(dateStr);
  if (!parsed) return false;
  const jakarta = getJakartaDateParts(refDate);
  return parsed.year === jakarta.year && parsed.month === jakarta.month;
}

/** Display date as DD/MM/YYYY (Indonesian style) without timezone shift */
export function formatDateDisplayId(dateStr: string): string {
  const parsed = parseDateString(dateStr);
  if (!parsed) return dateStr;
  const day = String(parsed.day).padStart(2, '0');
  const month = String(parsed.month).padStart(2, '0');
  return `${day}/${month}/${parsed.year}`;
}

/** Format a timestamp for display in Jakarta timezone */
export function formatTimestampId(timestamp: string | Date): string {
  const d = typeof timestamp === 'string' ? new Date(timestamp) : timestamp;
  return d.toLocaleDateString('id-ID', { timeZone: JAKARTA_TZ });
}
