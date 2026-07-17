/** Periode kerja: Senin–Sabtu, gaji dibayar hari Sabtu */

export function parseDateLocal(str: string): Date {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function formatDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getWeekMonday(dateInput?: Date | string): string {
  const d = dateInput
    ? typeof dateInput === 'string' ? parseDateLocal(dateInput) : new Date(dateInput)
    : new Date();
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return formatDateLocal(d);
}

export function getWeekSaturday(mondayStr: string): string {
  const d = parseDateLocal(mondayStr);
  d.setDate(d.getDate() + 5);
  return formatDateLocal(d);
}

export function getWorkWeekDates(mondayStr: string): string[] {
  const dates: string[] = [];
  const d = parseDateLocal(mondayStr);
  for (let i = 0; i < 6; i++) {
    dates.push(formatDateLocal(d));
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

export const DAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export type AttendanceStatus = 'present' | 'absent' | 'half_day' | 'leave' | null;

export function attendanceToDays(status: string | null): number {
  if (status === 'present') return 1;
  if (status === 'half_day') return 0.5;
  return 0;
}

export function formatWeekRange(mondayStr: string): string {
  const sat = getWeekSaturday(mondayStr);
  const fmt = (s: string) =>
    parseDateLocal(s).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  return `${fmt(mondayStr)} – ${fmt(sat)}`;
}

export function nextWeekMonday(mondayStr: string): string {
  const d = parseDateLocal(mondayStr);
  d.setDate(d.getDate() + 7);
  return formatDateLocal(d);
}

export function prevWeekMonday(mondayStr: string): string {
  const d = parseDateLocal(mondayStr);
  d.setDate(d.getDate() - 7);
  return formatDateLocal(d);
}

export const ATTENDANCE_CYCLE: AttendanceStatus[] = [null, 'present', 'absent', 'half_day'];

export function nextAttendanceStatus(current: AttendanceStatus): AttendanceStatus {
  const idx = ATTENDANCE_CYCLE.indexOf(current);
  return ATTENDANCE_CYCLE[(idx + 1) % ATTENDANCE_CYCLE.length];
}

export function attendanceLabel(status: AttendanceStatus): string {
  switch (status) {
    case 'present': return 'H';
    case 'absent': return 'A';
    case 'half_day': return '½';
    case 'leave': return 'I';
    default: return '—';
  }
}

export function attendanceTitle(status: AttendanceStatus): string {
  switch (status) {
    case 'present': return 'Hadir';
    case 'absent': return 'Alpa';
    case 'half_day': return 'Setengah Hari';
    case 'leave': return 'Izin';
    default: return 'Belum diisi';
  }
}
