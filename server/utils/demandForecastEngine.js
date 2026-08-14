/**
 * Mesin forecast demand (tanpa harga).
 * Port dari KPPM Forecast (TypeScript) ke CommonJS.
 */

const METHOD_LABELS = {
  auto: 'Auto (error terendah)',
  sma: 'Simple Moving Average',
  ema: 'Exponential Moving Average',
  linear: 'Regresi Linear',
  holt: 'Holt Linear Trend'
};

const FORECAST_METHODS = ['sma', 'ema', 'linear', 'holt'];

const mean = (arr) => {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
};

const stdDev = (arr) => {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  const variance = arr.reduce((s, v) => s + Math.pow(v - m, 2), 0) / (arr.length - 1);
  return Math.sqrt(variance);
};

const toIsoDate = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const addMonths = (dateStr, months) => {
  const d = new Date(String(dateStr).slice(0, 10) + 'T00:00:00');
  d.setMonth(d.getMonth() + months);
  return toIsoDate(d);
};

const addWeeks = (dateStr, weeks) => {
  const d = new Date(String(dateStr).slice(0, 10) + 'T00:00:00');
  d.setDate(d.getDate() + weeks * 7);
  return toIsoDate(d);
};

const addPeriods = (dateStr, n, period) =>
  (period === 'week' ? addWeeks(dateStr, n) : addMonths(dateStr, n));

/** Total demand per bulan (tanggal titik = tanggal 1 bulan tersebut). */
const aggregateDemandByMonth = (rows) => {
  const totals = new Map();
  (rows || []).forEach((row) => {
    if (!row || !row.date) return;
    const value = Number(row.value);
    if (!Number.isFinite(value)) return;
    const month = `${String(row.date).slice(0, 7)}-01`;
    totals.set(month, (totals.get(month) || 0) + value);
  });
  return [...totals.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, value]) => ({ date, value: Math.round(value * 1000) / 1000 }));
};

/** Mean Absolute Percentage Error (%) */
const mape = (actual, predicted) => {
  const n = Math.min(actual.length, predicted.length);
  if (n === 0) return null;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (actual[i] === 0) continue;
    sum += Math.abs((actual[i] - predicted[i]) / actual[i]);
    count++;
  }
  return count ? Math.round((sum / count) * 100 * 100) / 100 : null;
};

/** Mean Squared Error */
const mse = (actual, predicted) => {
  const n = Math.min(actual.length, predicted.length);
  if (n === 0) return null;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const err = actual[i] - predicted[i];
    sum += err * err;
  }
  return Math.round((sum / n) * 100) / 100;
};

const metrics = (actual, predicted, points) => ({
  points,
  mape: mape(actual, predicted),
  mse: mse(actual, predicted)
});

/** Simple Moving Average */
const forecastSMA = (series, horizon, period = 'month', window = 3) => {
  const values = series.map((s) => s.value);
  const lastDate = series[series.length - 1].date;
  const w = Math.min(window, values.length);
  const avg = mean(values.slice(-w));
  const sigma = stdDev(values);
  const points = [];

  for (let i = 1; i <= horizon; i++) {
    points.push({
      date: addPeriods(lastDate, i, period),
      value: Math.round(avg * 100) / 100,
      lower: Math.round(Math.max(0, avg - 1.96 * sigma) * 100) / 100,
      upper: Math.round((avg + 1.96 * sigma) * 100) / 100
    });
  }

  // backtest: rolling SMA
  const predicted = [];
  const actual = [];
  for (let i = w; i < values.length; i++) {
    predicted.push(mean(values.slice(i - w, i)));
    actual.push(values[i]);
  }

  return metrics(actual, predicted, points);
};

/** Exponential Moving Average */
const forecastEMA = (series, horizon, period = 'month', alpha = 0.3) => {
  const values = series.map((s) => s.value);
  const lastDate = series[series.length - 1].date;

  let ema = values[0];
  const fitted = [ema];
  for (let i = 1; i < values.length; i++) {
    ema = alpha * values[i] + (1 - alpha) * ema;
    fitted.push(ema);
  }

  const residuals = values.map((v, i) => v - fitted[i]);
  const sigma = stdDev(residuals);
  const points = [];

  for (let i = 1; i <= horizon; i++) {
    points.push({
      date: addPeriods(lastDate, i, period),
      value: Math.round(ema * 100) / 100,
      lower: Math.round(Math.max(0, ema - 1.96 * sigma) * 100) / 100,
      upper: Math.round((ema + 1.96 * sigma) * 100) / 100
    });
  }

  return metrics(values.slice(1), fitted.slice(1), points);
};

/** Regresi Linear */
const forecastLinear = (series, horizon, period = 'month') => {
  const values = series.map((s) => s.value);
  const n = values.length;
  const lastDate = series[series.length - 1].date;
  const xs = values.map((_, i) => i);
  const xMean = mean(xs);
  const yMean = mean(values);

  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - xMean) * (values[i] - yMean);
    den += Math.pow(xs[i] - xMean, 2);
  }
  const slope = den === 0 ? 0 : num / den;
  const intercept = yMean - slope * xMean;

  const fitted = xs.map((x) => intercept + slope * x);
  const residuals = values.map((v, i) => v - fitted[i]);
  const sigma = stdDev(residuals);

  const points = [];
  for (let i = 1; i <= horizon; i++) {
    const x = n - 1 + i;
    const val = intercept + slope * x;
    const se = sigma * Math.sqrt(1 + 1 / n + Math.pow(x - xMean, 2) / (den || 1));
    points.push({
      date: addPeriods(lastDate, i, period),
      value: Math.round(Math.max(0, val) * 100) / 100,
      lower: Math.round(Math.max(0, val - 1.96 * se) * 100) / 100,
      upper: Math.round((val + 1.96 * se) * 100) / 100
    });
  }

  return metrics(values, fitted, points);
};

/** Holt Linear Trend (double exponential smoothing) */
const forecastHolt = (series, horizon, period = 'month', alpha = 0.4, beta = 0.3) => {
  const values = series.map((s) => s.value);
  const lastDate = series[series.length - 1].date;

  let level = values[0];
  let trend = values.length > 1 ? values[1] - values[0] : 0;
  const fitted = [level];

  for (let i = 1; i < values.length; i++) {
    const prevLevel = level;
    level = alpha * values[i] + (1 - alpha) * (level + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
    fitted.push(level + trend);
  }

  const residuals = values.map((v, i) => v - fitted[i]);
  const sigma = stdDev(residuals);
  const points = [];

  for (let h = 1; h <= horizon; h++) {
    const val = level + h * trend;
    points.push({
      date: addPeriods(lastDate, h, period),
      value: Math.round(Math.max(0, val) * 100) / 100,
      lower: Math.round(Math.max(0, val - 1.96 * sigma * Math.sqrt(h)) * 100) / 100,
      upper: Math.round((val + 1.96 * sigma * Math.sqrt(h)) * 100) / 100
    });
  }

  return metrics(values.slice(1), fitted.slice(1), points);
};

const runForecast = (series, method, horizon, period = 'month') => {
  if (!Array.isArray(series) || series.length < 3) {
    throw new Error('Minimal 3 data historis dibutuhkan untuk forecast');
  }

  switch (method) {
    case 'sma':
      return forecastSMA(series, horizon, period);
    case 'ema':
      return forecastEMA(series, horizon, period);
    case 'linear':
      return forecastLinear(series, horizon, period);
    case 'holt':
    default:
      return forecastHolt(series, horizon, period);
  }
};

/** Bandingkan semua metode, pilih MAPE terendah. */
const runForecastAuto = (series, horizon, period = 'month') => {
  if (!Array.isArray(series) || series.length < 3) {
    throw new Error('Minimal 3 data historis dibutuhkan untuk forecast');
  }

  const comparison = FORECAST_METHODS.map((method) => {
    const result = runForecast(series, method, horizon, period);
    return {
      method,
      mape: result.mape,
      mse: result.mse,
      points: result.points
    };
  });

  const ranked = [...comparison].sort((a, b) => {
    if (a.mape == null && b.mape == null) return 0;
    if (a.mape == null) return 1;
    if (b.mape == null) return -1;
    return a.mape - b.mape;
  });

  const best =
    ranked.find((r) => r.mape != null) ||
    comparison.find((r) => r.method === 'holt') ||
    comparison[0];

  return {
    points: best.points,
    mape: best.mape,
    mse: best.mse,
    method: best.method,
    comparison: comparison.map(({ method, mape: m, mse: s }) => ({ method, mape: m, mse: s }))
  };
};

module.exports = {
  METHOD_LABELS,
  FORECAST_METHODS,
  aggregateDemandByMonth,
  runForecast,
  runForecastAuto
};
