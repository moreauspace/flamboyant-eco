/** Periode kerja: Senin–Minggu; kerja Minggu/libur = 1,5× gaji pokok harian */

function parseDate(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getWeekMonday(dateInput) {
  const d = typeof dateInput === 'string' ? parseDate(dateInput) : new Date(dateInput);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return formatDate(d);
}

function getWeekSaturday(mondayStr) {
  const d = parseDate(mondayStr);
  d.setDate(d.getDate() + 5);
  return formatDate(d);
}

function getWeekSunday(mondayStr) {
  const d = parseDate(mondayStr);
  d.setDate(d.getDate() + 6);
  return formatDate(d);
}

/** Senin–Minggu (7 hari) */
function getWorkWeekDates(mondayStr) {
  const dates = [];
  const d = parseDate(mondayStr);
  for (let i = 0; i < 7; i++) {
    dates.push(formatDate(d));
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

const DAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

/** Hari Minggu dianggap hari libur (lembur 1,5×). */
function isHolidayDate(dateStr) {
  if (!dateStr) return false;
  return parseDate(String(dateStr).slice(0, 10)).getDay() === 0;
}

function attendanceToDays(status) {
  if (status === 'present') return 1;
  if (status === 'half_day') return 0.5;
  return 0;
}

/** Unit bayar: hari libur (Minggu) dihitung 1,5× gaji pokok. */
function attendanceToPayUnits(status, dateStr) {
  const base = attendanceToDays(status);
  if (base <= 0) return 0;
  return isHolidayDate(dateStr) ? base * 1.5 : base;
}

/** Gaji per hari efektif dari data karyawan (harian atau bulanan/26). */
function resolveDailyRate(employeeOrSalary, salaryType) {
  const base = Number(
    employeeOrSalary?.base_salary != null
      ? employeeOrSalary.base_salary
      : employeeOrSalary
  ) || 0;
  const type =
    salaryType ||
    employeeOrSalary?.salary_type ||
    'daily';
  if (String(type).toLowerCase() === 'monthly') {
    return Math.round((base / 26) * 1000) / 1000;
  }
  return base;
}

function calcPeriodPay(dailySalary, daysPresent, bonus = 0, deduction = 0) {
  const dailyRate = Number(dailySalary) || 0;
  const days = Number(daysPresent) || 0;
  const earnedAmount = dailyRate * days;
  const total = earnedAmount + (Number(bonus) || 0) - (Number(deduction) || 0);
  return {
    dailyRate,
    earnedAmount,
    totalAmount: total,
  };
}

/** @deprecated use calcPeriodPay — base_salary is daily rate */
function calcWeeklyPay(dailySalary, daysPresent, bonus = 0, deduction = 0) {
  return calcPeriodPay(dailySalary, daysPresent, bonus, deduction);
}

function formatWeekRange(mondayStr) {
  const sun = getWeekSunday(mondayStr);
  const fmt = (s) => {
    const d = parseDate(s);
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  };
  return `${fmt(mondayStr)} – ${fmt(sun)}`;
}

module.exports = {
  getWeekMonday,
  getWeekSaturday,
  getWeekSunday,
  getWorkWeekDates,
  DAY_LABELS,
  isHolidayDate,
  attendanceToDays,
  attendanceToPayUnits,
  resolveDailyRate,
  calcPeriodPay,
  calcWeeklyPay,
  formatWeekRange,
  formatDate,
};
