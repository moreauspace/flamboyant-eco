const JAKARTA_TZ = 'Asia/Jakarta';

const parseDateString = (dateString) => {
  const parts = dateString.split('-');
  if (parts.length === 3) {
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    const day = parseInt(parts[2], 10);
    if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
      return { year, month, day };
    }
  }
  return null;
};

/** Parse YYYY-MM-DD as a calendar date in Jakarta timezone */
const parseLocalDate = (dateString) => {
  const parsed = parseDateString(dateString);
  if (parsed) return parsed;

  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: JAKARTA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(dateString));

  const [year, month, day] = formatted.split('-').map(Number);
  return { year, month, day };
};

/** Display date as DD/MM/YYYY without timezone shift */
const formatDateId = (dateString) => {
  const parsed = parseDateString(dateString);
  if (!parsed) return dateString;
  const day = String(parsed.day).padStart(2, '0');
  const month = String(parsed.month).padStart(2, '0');
  return `${day}/${month}/${parsed.year}`;
};

/** Today's date as YYYY-MM-DD in Jakarta (WIB) timezone */
const getJakartaToday = () => {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: JAKARTA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
};

module.exports = {
  JAKARTA_TZ,
  parseDateString,
  parseLocalDate,
  formatDateId,
  getJakartaToday,
};
