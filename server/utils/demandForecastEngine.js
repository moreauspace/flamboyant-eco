/**
 * Mesin forecast demand — rumus diselaraskan dengan hitungan Excel TA:
 * DMA 3×3, DMA 4×4, DES α=0,3, DES α=0,4, regresi linear (t = 1…n).
 */

const METHOD_LABELS = {
  auto: 'Auto (error terendah)',
  dma: 'DMA 3×3',
  dma3: 'DMA 3×3',
  dma4: 'DMA 4×4',
  des: 'DES α=0,3',
  des03: 'DES α=0,3',
  des04: 'DES α=0,4',
  linear: 'Regresi Linear',
};

const FORECAST_METHODS = ['dma3', 'dma4', 'des03', 'des04', 'linear'];

const normalizeMethod = (method) => {
  const value = String(method || '').trim().toLowerCase();
  if (value === 'dma') return 'dma3';
  if (value === 'des') return 'des03';
  return value;
};

const isForecastMethod = (method) => FORECAST_METHODS.includes(normalizeMethod(method));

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
    if (!(value > 0)) return;
    totals.set(month, (totals.get(month) || 0) + value);
  });
  return [...totals.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, value]) => ({ date, value: Math.round(value * 1000) / 1000 }));
};

/** Baris Dt ≤ 0 dilewati (MAPE tidak terdefinisi jika dibagi 0). */
const isPositiveActual = (value) => Number(value) > 0;

/** MAPE Excel: AVERAGE(|Dt−Ft|/Dt)*100 — baris Dt≤0 dilewati */
const mape = (actual, predicted) => {
  const n = Math.min(actual.length, predicted.length);
  if (n === 0) return null;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (!isPositiveActual(actual[i])) continue;
    sum += Math.abs((actual[i] - predicted[i]) / actual[i]);
    count += 1;
  }
  return count ? Math.round((sum / count) * 100 * 100) / 100 : null;
};

/** MSE: AVERAGE((Dt−Ft)^2) pada baris yang sama dengan MAPE (Dt>0) */
const mse = (actual, predicted) => {
  const n = Math.min(actual.length, predicted.length);
  if (n === 0) return null;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (!isPositiveActual(actual[i])) continue;
    const err = actual[i] - predicted[i];
    sum += err * err;
    count += 1;
  }
  return count ? Math.round((sum / count) * 100) / 100 : null;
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
 * Double Moving Average n×n (Brown), sama seperti DMA 3×3 / 4×4 di Excel.
 * S't = MA(n), S''t = MA(S'), at = 2S'−S'', bt = 2/(n−1)*(S'−S'')
 * Ft+1 = at + bt  (one-step, kolom Ft/et Excel)
 * F(t+m) = a_n + b_n·m
 */
const forecastDMA = (series, horizon, period = 'month', window = 3) => {
  const values = series.map((s) => s.value);
  const lastDate = series[series.length - 1].date;
  const n = window;
  const minLen = 2 * n - 1;
  if (values.length < minLen) {
    throw new Error(`DMA ${n}×${n} membutuhkan minimal ${minLen} bulan data (tersedia ${values.length})`);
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

  const levelTrend = (S1, S2) => {
    const a = 2 * S1 - S2;
    const b = n <= 1 ? 0 : (2 / (n - 1)) * (S1 - S2);
    return { a, b };
  };

  const lastIdx = values.length - 1;
  const { a, b } = levelTrend(firstMA[lastIdx], secondMA[lastIdx]);

  const actual = [];
  const predicted = [];
  for (let t = 2 * n - 2; t < values.length - 1; t++) {
    if (firstMA[t] == null || secondMA[t] == null) continue;
    const lt = levelTrend(firstMA[t], secondMA[t]);
    predicted.push(lt.a + lt.b);
    actual.push(values[t + 1]);
  }

  const residuals = actual.map((v, i) => v - predicted[i]);
  const sigma = residuals.length ? stdDev(residuals) : stdDev(values);
  const points = buildPoints(lastDate, horizon, period, (h) => a + b * h, (h) => sigma * Math.sqrt(h));
  return {
    ...metrics(actual, predicted, points),
    window: n,
    intercept: Math.round(a * 1e6) / 1e6,
    slope: Math.round(b * 1e6) / 1e6,
  };
};

/**
 * Double Exponential Smoothing (Brown).
 * S'1 = S''1 = X1
 * S't = αXt + (1−α)S't−1 ; S''t = αS't + (1−α)S''t−1
 * at = 2S'−S'', bt = α/(1−α)·(S'−S'')
 * Ft = a_{t−1} + b_{t−1}  (m = 1), sama seperti kolom Ft/et Excel
 */
const forecastDES = (series, horizon, period = 'month', alpha = 0.3) => {
  const values = series.map((s) => s.value);
  const lastDate = series[series.length - 1].date;
  const aParam = alpha;

  let s1 = values[0];
  let s2 = values[0];
  const actual = [];
  const predicted = [];

  for (let i = 1; i < values.length; i++) {
    const prevA = 2 * s1 - s2;
    const prevB = (aParam / (1 - aParam)) * (s1 - s2);
    predicted.push(prevA + prevB);
    actual.push(values[i]);
    s1 = aParam * values[i] + (1 - aParam) * s1;
    s2 = aParam * s1 + (1 - aParam) * s2;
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
  return {
    ...metrics(actual, predicted, points),
    alpha: aParam,
    intercept: Math.round(level * 1e6) / 1e6,
    slope: Math.round(trend * 1e6) / 1e6,
  };
};

/**
 * Regresi linear Excel: t = 1…n, a = INTERCEPT, b = SLOPE
 * Ft = a + b·t ; MAPE/MSE dari Dt vs Ft (semua periode historis)
 */
const forecastLinear = (series, horizon, period = 'month') => {
  const values = series.map((s) => s.value);
  const n = values.length;
  const lastDate = series[series.length - 1].date;
  const xs = values.map((_, i) => i + 1);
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
    const x = n + i;
    const val = intercept + slope * x;
    const se = sigma * Math.sqrt(1 + 1 / n + Math.pow(x - xMean, 2) / (den || 1));
    points.push({
      date: addPeriods(lastDate, i, period),
      value: Math.round(Math.max(0, val) * 100) / 100,
      lower: Math.round(Math.max(0, val - 1.96 * se) * 100) / 100,
      upper: Math.round((val + 1.96 * se) * 100) / 100,
    });
  }

  return {
    ...metrics(values, fitted, points),
    intercept: Math.round(intercept * 1e6) / 1e6,
    slope: Math.round(slope * 1e6) / 1e6,
  };
};

const runForecast = (series, method, horizon, period = 'month') => {
  const cleanSeries = (Array.isArray(series) ? series : []).filter(
    (point) => point && point.date && Number(point.value) > 0
  );
  if (cleanSeries.length < 3) {
    throw new Error('Minimal 3 data historis dengan demand > 0 dibutuhkan untuk forecast');
  }

  switch (normalizeMethod(method)) {
    case 'dma3':
      return forecastDMA(cleanSeries, horizon, period, 3);
    case 'dma4':
      return forecastDMA(cleanSeries, horizon, period, 4);
    case 'des03':
      return forecastDES(cleanSeries, horizon, period, 0.3);
    case 'des04':
      return forecastDES(cleanSeries, horizon, period, 0.4);
    case 'linear':
      return forecastLinear(cleanSeries, horizon, period);
    default:
      throw new Error(`Metode forecast tidak dikenal: ${method}`);
  }
};

const compareAllMethods = (series, horizon, period = 'month') =>
  FORECAST_METHODS.map((method) => {
    try {
      const result = runForecast(series, method, horizon, period);
      return {
        method,
        mape: result.mape,
        mse: result.mse,
        points: result.points,
        intercept: result.intercept ?? null,
        slope: result.slope ?? null,
        alpha: result.alpha ?? null,
        window: result.window ?? null,
      };
    } catch {
      return {
        method,
        mape: null,
        mse: null,
        points: [],
        intercept: null,
        slope: null,
        alpha: null,
        window: null,
      };
    }
  });

/** Bandingkan semua metode Excel, pilih MAPE terendah. */
const runForecastAuto = (series, horizon, period = 'month') => {
  const cleanSeries = (Array.isArray(series) ? series : []).filter(
    (point) => point && point.date && Number(point.value) > 0
  );
  if (cleanSeries.length < 3) {
    throw new Error('Minimal 3 data historis dengan demand > 0 dibutuhkan untuk forecast');
  }

  const comparison = compareAllMethods(cleanSeries, horizon, period);
  const ranked = [...comparison].sort((a, b) => {
    if (a.mape == null && b.mape == null) return 0;
    if (a.mape == null) return 1;
    if (b.mape == null) return -1;
    return a.mape - b.mape;
  });

  const best = ranked.find((r) => r.mape != null) || comparison[0];

  return {
    points: best.points,
    mape: best.mape,
    mse: best.mse,
    intercept: best.intercept ?? null,
    slope: best.slope ?? null,
    alpha: best.alpha ?? null,
    window: best.window ?? null,
    method: best.method,
    comparison: comparison.map(({ method, mape: m, mse: s }) => ({ method, mape: m, mse: s })),
  };
};

module.exports = {
  METHOD_LABELS,
  FORECAST_METHODS,
  normalizeMethod,
  isForecastMethod,
  aggregateDemandByMonth,
  runForecast,
  runForecastAuto,
  compareAllMethods,
};
