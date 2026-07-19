/** Periode kerja: Senin–Sabtu, gaji dibayar hari Sabtu */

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

function getWorkWeekDates(mondayStr) {
  const dates = [];
  const d = parseDate(mondayStr);
  for (let i = 0; i < 6; i++) {
    dates.push(formatDate(d));
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

const DAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function attendanceToDays(status) {
  if (status === 'present') return 1;
  if (status === 'half_day') return 0.5;
  return 0;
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
  const sat = getWeekSaturday(mondayStr);
  const fmt = (s) => {
    const d = parseDate(s);
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  };
  return `${fmt(mondayStr)} – ${fmt(sat)}`;
}

module.exports = {
  getWeekMonday,
  getWeekSaturday,
  getWorkWeekDates,
  DAY_LABELS,
  attendanceToDays,
  calcPeriodPay,
  calcWeeklyPay,
  formatWeekRange,
  formatDate,
};
