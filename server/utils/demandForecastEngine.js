/**
 * Mesin forecast demand.
 * Metode: Double Moving Average, Double Exponential Smoothing, Regresi Linear.
 */

const METHOD_LABELS = {
  auto: 'Auto (error terendah)',
  dma: 'Double Moving Average',
  des: 'Double Exponential Smoothing',
  linear: 'Regresi Linear',
};

const FORECAST_METHODS = ['dma', 'des', 'linear'];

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
  const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00`);
  d.setMonth(d.getMonth() + months);
  return toIsoDate(d);
};

const addWeeks = (dateStr, weeks) => {
  const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00`);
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
    count += 1;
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
  mse: mse(actual, predicted),
});

const buildPoints = (lastDate, horizon, period, forecastFn, sigma) => {
  const points = [];
  for (let h = 1; h <= horizon; h++) {
    const val = forecastFn(h);
    const se = typeof sigma === 'function' ? sigma(h, val) : sigma;
    points.push({
      date: addPeriods(lastDate, h, period),
      value: Math.round(Math.max(0, val) * 100) / 100,
      lower: Math.round(Math.max(0, val - 1.96 * se) * 100) / 100,
      upper: Math.round((val + 1.96 * se) * 100) / 100,
    });
  }
  return points;
};

/**
 * Double Moving Average (Brown).
 * S't = MA(n), S''t = MA(S'), a = 2S'-S'', b = 2/(n-1)*(S'-S'')
 * F(t+m) = a + b*m
 */
const forecastDMA = (series, horizon, period = 'month', window = 3) => {
  const values = series.map((s) => s.value);
  const lastDate = series[series.length - 1].date;
  let n = Math.min(window, Math.max(2, Math.floor(values.length / 2)));
  if (values.length < n * 2) {
    n = Math.max(2, Math.min(window, Math.floor(values.length / 2) || 2));
  }

  const firstMA = new Array(values.length).fill(null);
  for (let i = n - 1; i < values.length; i++) {
    firstMA[i] = mean(values.slice(i - n + 1, i + 1));
  }

  const secondMA = new Array(values.length).fill(null);
  for (let i = 2 * n - 2; i < values.length; i++) {
    const slice = firstMA.slice(i - n + 1, i + 1);
    if (slice.some((v) => v == null)) continue;
    secondMA[i] = mean(slice);
  }

  const lastIdx = values.length - 1;
  let S1 = firstMA[lastIdx];
  let S2 = secondMA[lastIdx];

  // Jika data pendek, pakai MA terakhir yang tersedia
  if (S1 == null || S2 == null) {
    for (let i = lastIdx; i >= 0; i--) {
      if (S1 == null && firstMA[i] != null) S1 = firstMA[i];
      if (S2 == null && secondMA[i] != null) S2 = secondMA[i];
    }
  }
  if (S1 == null) S1 = mean(values);
  if (S2 == null) S2 = S1;

  const a = 2 * S1 - S2;
  const b = n <= 1 ? 0 : (2 / (n - 1)) * (S1 - S2);

  // Backtest one-step
  const actual = [];
  const predicted = [];
  for (let t = 2 * n - 2; t < values.length - 1; t++) {
    if (firstMA[t] == null || secondMA[t] == null) continue;
    const at = 2 * firstMA[t] - secondMA[t];
    const bt = (2 / (n - 1)) * (firstMA[t] - secondMA[t]);
    predicted.push(at + bt);
    actual.push(values[t + 1]);
  }

  const residuals = actual.map((v, i) => v - predicted[i]);
  const sigma = residuals.length ? stdDev(residuals) : stdDev(values);

  const points = buildPoints(lastDate, horizon, period, (h) => a + b * h, (h) => sigma * Math.sqrt(h));
  return metrics(actual, predicted, points);
};

/**
 * Double Exponential Smoothing (Brown).
 * S't = α y + (1-α) S't-1
 * S''t = α S't + (1-α) S''t-1
 * a = 2S'-S'', b = α/(1-α)*(S'-S'')
 * F(t+m) = a + b*m
 */
const forecastDES = (series, horizon, period = 'month', alpha = 0.3) => {
  const values = series.map((s) => s.value);
  const lastDate = series[series.length - 1].date;
  const aParam = Math.min(0.9, Math.max(0.05, alpha));

  let s1 = values[0];
  let s2 = values[0];
  const fitted = [];
  const actual = [];
  const predicted = [];

  for (let i = 0; i < values.length; i++) {
    if (i === 0) {
      fitted.push(values[0]);
      continue;
    }
    const prevA = 2 * s1 - s2;
    const prevB = (aParam / (1 - aParam)) * (s1 - s2);
    predicted.push(prevA + prevB);
    actual.push(values[i]);

    s1 = aParam * values[i] + (1 - aParam) * s1;
    s2 = aParam * s1 + (1 - aParam) * s2;
    fitted.push(2 * s1 - s2 + (aParam / (1 - aParam)) * (s1 - s2));
  }

  const level = 2 * s1 - s2;
  const trend = (aParam / (1 - aParam)) * (s1 - s2);
  const residuals = actual.map((v, i) => v - predicted[i]);
  const sigma = residuals.length ? stdDev(residuals) : stdDev(values);

  const points = buildPoints(
    lastDate,
    horizon,
    period,
    (h) => level + trend * h,
    (h) => sigma * Math.sqrt(h)
  );
  return metrics(actual, predicted, points);
};

/** Regresi Linear (trend terhadap indeks waktu) */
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
      upper: Math.round((val + 1.96 * se) * 100) / 100,
    });
  }

  return metrics(values, fitted, points);
};

const runForecast = (series, method, horizon, period = 'month') => {
  if (!Array.isArray(series) || series.length < 3) {
    throw new Error('Minimal 3 data historis dibutuhkan untuk forecast');
  }

  switch (method) {
    case 'dma':
      return forecastDMA(series, horizon, period);
    case 'des':
      return forecastDES(series, horizon, period);
    case 'linear':
      return forecastLinear(series, horizon, period);
    default:
      throw new Error(`Metode forecast tidak dikenal: ${method}`);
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
      points: result.points,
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
    comparison.find((r) => r.method === 'des') ||
    comparison[0];

  return {
    points: best.points,
    mape: best.mape,
    mse: best.mse,
    method: best.method,
    comparison: comparison.map(({ method, mape: m, mse: s }) => ({ method, mape: m, mse: s })),
  };
};

module.exports = {
  METHOD_LABELS,
  FORECAST_METHODS,
  aggregateDemandByMonth,
  runForecast,
  runForecastAuto,
};
