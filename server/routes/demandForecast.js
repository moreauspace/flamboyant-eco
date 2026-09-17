const express = require('express');

const db = require('../database/db');
const { authenticateToken, checkRole } = require('../middleware/auth');
const { listProductTypes } = require('../utils/productTypes');
const { ensureDemandForecastTables } = require('../utils/demandForecastSchema');
const { normalizeMonthDate, parseQuantity, parseDemandWorkbook } = require('../utils/demandImport');
const { backfillDemandFromOutgoing } = require('../utils/syncDemandFromOutgoing');
const {
  METHOD_LABELS,
  FORECAST_METHODS,
  normalizeMethod,
  isForecastMethod,
  aggregateDemandByMonth,
  runForecast,
  runForecastAuto,
  compareAllMethods,
} = require('../utils/demandForecastEngine');
const {
  buildForecastCategories,
  filterRowsByCategory,
} = require('../utils/demandProductCategories');

const router = express.Router();

router.use(authenticateToken);
router.use(checkRole('sales'));

const isMySql = () => db.adapterInfo?.type === 'mysql';

// Tabel disiapkan sekali; request pertama menunggu sampai siap.
router.use((req, res, next) => {
  ensureDemandForecastTables((err) => {
    if (err) {
      console.error('Error preparing demand forecast tables:', err);
      return res.status(500).json({ error: 'Gagal menyiapkan tabel forecast demand' });
    }
    next();
  });
});

const parseIdList = (query) => {
  const raw = query.ids !== undefined ? query.ids : query.id;
  return String(raw || '')
    .split(',')
    .map((part) => Number(String(part).trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
};

// ---------------------------------------------------------------- products

router.get('/products', (req, res) => {
  listProductTypes((err, rows) => {
    if (err) {
      console.error('Error fetching product types for demand forecast:', err);
      return res.status(500).json({ error: 'Error mengambil jenis barang' });
    }
    res.json({ data: (rows || []).map((row) => ({ id: row.id, name: row.name })) });
  });
});

/** Kategori forecast (PP, GELAS, MESRAN, ...): varian digabung. */
router.get('/categories', (req, res) => {
  listProductTypes((err, rows) => {
    if (err) {
      console.error('Error fetching product types for forecast categories:', err);
      return res.status(500).json({ error: 'Error mengambil kategori forecast' });
    }

    const fromTypes = (rows || []).map((row) => row.name);
    db.all(
      `SELECT DISTINCT product_name FROM demand_history ORDER BY product_name ASC`,
      [],
      (histErr, histRows) => {
        if (histErr) {
          console.error('Error reading demand products for categories:', histErr);
          return res.status(500).json({ error: 'Error mengambil kategori forecast' });
        }
        const fromHistory = (histRows || []).map((row) => row.product_name);
        const categories = buildForecastCategories([...fromTypes, ...fromHistory]);
        res.json({ data: categories });
      }
    );
  });
});

router.get('/methods', (req, res) => {
  res.json({ data: { labels: METHOD_LABELS, methods: FORECAST_METHODS } });
});

// ------------------------------------------------------------ demand data

router.get('/demand', (req, res) => {
  const productName = String(req.query.product_name || '').trim();
  const params = [];
  let sql = `SELECT id, product_name, record_date, quantity, unit, notes, created_at
             FROM demand_history
             WHERE quantity > 0`;
  if (productName) {
    sql += ' AND product_name = ?';
    params.push(productName);
  }
  sql += ' ORDER BY product_name ASC, record_date ASC';

  db.all(sql, params, (err, rows) => {
    if (err) {
      console.error('Error fetching demand history:', err);
      return res.status(500).json({ error: 'Error mengambil data demand' });
    }
    const data = (rows || []).map((row) => ({
      ...row,
      record_date: String(row.record_date).slice(0, 10),
      quantity: Number(row.quantity)
    }));
    res.json({ data });
  });
});

const upsertDemandRows = (items, callback) => {
  const sql = isMySql()
    ? `INSERT INTO demand_history (product_name, record_date, quantity, unit, notes)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE quantity = VALUES(quantity), unit = VALUES(unit), notes = VALUES(notes)`
    : `INSERT INTO demand_history (product_name, record_date, quantity, unit, notes)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(product_name, record_date)
       DO UPDATE SET quantity = excluded.quantity, unit = excluded.unit, notes = excluded.notes`;

  let index = 0;
  let saved = 0;

  const next = () => {
    if (index >= items.length) return callback(null, saved);
    const item = items[index++];
    db.run(
      sql,
      [item.product_name, item.record_date, item.quantity, item.unit || 'ton', item.notes || null],
      (err) => {
        if (err) return callback(err);
        saved++;
        next();
      }
    );
  };

  next();
};

/** Normalisasi + validasi baris demand dari body request atau hasil import. */
const normalizeDemandItems = (rawItems) => {
  const items = [];
  const errors = [];

  (Array.isArray(rawItems) ? rawItems : []).forEach((raw, i) => {
    const productName = String(raw?.product_name || '').trim();
    const recordDate = normalizeMonthDate(raw?.record_date);
    const quantity = parseQuantity(raw?.quantity, raw?.unit || 'ton');

    if (!productName) {
      errors.push(`Baris ${i + 1}: jenis barang kosong`);
      return;
    }
    if (!recordDate) {
      errors.push(`Baris ${i + 1}: periode tidak valid`);
      return;
    }
    if (quantity === null) {
      errors.push(`Baris ${i + 1}: jumlah tidak valid`);
      return;
    }
    if (!(quantity > 0)) {
      errors.push(`Baris ${i + 1}: jumlah 0 dilewati karena MAPE tidak bisa dibagi Dt=0`);
      return;
    }

    items.push({
      product_name: productName,
      record_date: recordDate,
      quantity: Math.round(quantity * 1000) / 1000,
      unit: String(raw?.unit || 'ton').trim() || 'ton',
      notes: raw?.notes ? String(raw.notes).trim() : null
    });
  });

  return { items, errors };
};

router.post('/demand', (req, res) => {
  const { items, errors } = normalizeDemandItems(req.body?.items);
  if (!items.length) {
    return res.status(400).json({ error: errors[0] || 'Tidak ada data demand yang valid' });
  }

  upsertDemandRows(items, (err, saved) => {
    if (err) {
      console.error('Error saving demand history:', err);
      return res.status(500).json({ error: 'Error menyimpan data demand' });
    }
    res.json({ message: `${saved} data demand tersimpan`, saved, errors });
  });
});

router.put('/demand/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID tidak valid' });
  }

  const { items, errors } = normalizeDemandItems([req.body]);
  if (!items.length) {
    return res.status(400).json({ error: errors[0] || 'Data demand tidak valid' });
  }
  const item = items[0];

  db.run(
    `UPDATE demand_history
     SET product_name = ?, record_date = ?, quantity = ?, unit = ?, notes = ?
     WHERE id = ?`,
    [item.product_name, item.record_date, item.quantity, item.unit, item.notes, id],
    function (err) {
      if (err) {
        console.error('Error updating demand history:', err);
        const duplicate = /UNIQUE constraint failed|Duplicate entry/i.test(String(err.message || ''));
        return res.status(duplicate ? 400 : 500).json({
          error: duplicate
            ? 'Sudah ada data untuk jenis barang dan periode tersebut'
            : 'Error memperbarui data demand'
        });
      }
      res.json({ message: 'Data demand diperbarui', changes: this?.changes ?? 0 });
    }
  );
});

router.delete('/demand', (req, res) => {
  const ids = parseIdList(req.query);
  if (!ids.length) {
    return res.status(400).json({ error: 'ID tidak valid' });
  }

  const placeholders = ids.map(() => '?').join(',');
  db.run(`DELETE FROM demand_history WHERE id IN (${placeholders})`, ids, function (err) {
    if (err) {
      console.error('Error deleting demand history:', err);
      return res.status(500).json({ error: 'Error menghapus data demand' });
    }
    res.json({ message: `${this?.changes ?? ids.length} data demand dihapus` });
  });
});

// -------------------------------------------------------- actual history

/** Demand aktual bulanan per kategori (sebelum forecast dijalankan). */
router.get('/history', (req, res) => {
  const categoryName = String(req.query.category || req.query.product_name || '').trim();
  if (!categoryName) {
    return res.status(400).json({ error: 'Kategori barang wajib dipilih' });
  }

  db.all(
    `SELECT product_name, record_date, quantity FROM demand_history
     WHERE quantity > 0
     ORDER BY record_date ASC`,
    [],
    (err, rows) => {
      if (err) {
        console.error('Error loading demand history for chart:', err);
        return res.status(500).json({ error: 'Error mengambil data demand aktual' });
      }

      const categoryRows = filterRowsByCategory(rows || [], categoryName);
      const memberProducts = [
        ...new Set(categoryRows.map((row) => String(row.product_name || '').trim()).filter(Boolean)),
      ].sort((a, b) => a.localeCompare(b));

      const history = aggregateDemandByMonth(
        categoryRows.map((row) => ({
          date: String(row.record_date).slice(0, 10),
          value: Number(row.quantity),
        }))
      );

      const total = history.reduce((sum, point) => sum + (Number(point.value) || 0), 0);

      res.json({
        data: {
          category: categoryName,
          member_products: memberProducts,
          history,
          months: history.length,
          total: Math.round(total * 1000) / 1000,
        },
      });
    }
  );
});

// ---------------------------------------------------------------- forecast

router.post('/run', (req, res) => {
  // product_name di body = nama kategori forecast (PP, GELAS, ...), bukan SKU tunggal
  const categoryName = String(req.body?.product_name || req.body?.category || '').trim();
  const requestedMethod = String(req.body?.method || 'auto').trim().toLowerCase();
  const method = requestedMethod === 'auto' ? 'auto' : normalizeMethod(requestedMethod);
  const horizon = Math.max(1, Math.min(24, Number(req.body?.horizon_months) || 3));
  const save = req.body?.save === true || req.body?.save === 'true';

  if (!categoryName) {
    return res.status(400).json({ error: 'Kategori barang wajib dipilih' });
  }
  if (method !== 'auto' && !isForecastMethod(method)) {
    return res.status(400).json({ error: 'Metode forecast tidak dikenal' });
  }

  db.all(
    `SELECT product_name, record_date, quantity FROM demand_history
     WHERE quantity > 0
     ORDER BY record_date ASC`,
    [],
    (err, rows) => {
      if (err) {
        console.error('Error loading demand for forecast:', err);
        return res.status(500).json({ error: 'Error mengambil data demand' });
      }

      const categoryRows = filterRowsByCategory(rows || [], categoryName);
      const memberProducts = [
        ...new Set(categoryRows.map((row) => String(row.product_name || '').trim()).filter(Boolean)),
      ].sort((a, b) => a.localeCompare(b));

      const series = aggregateDemandByMonth(
        categoryRows.map((row) => ({
          date: String(row.record_date).slice(0, 10),
          value: Number(row.quantity),
        }))
      );

      if (series.length < 3) {
        return res.status(400).json({
          error: `Minimal 3 bulan data historis dibutuhkan untuk kategori ${categoryName} (tersedia ${series.length})`,
        });
      }

      let result;
      try {
        if (method === 'auto') {
          result = runForecastAuto(series, horizon, 'month');
        } else {
          const single = runForecast(series, method, horizon, 'month');
          result = {
            ...single,
            method,
            comparison: compareAllMethods(series, horizon, 'month').map((item) => ({
              method: item.method,
              mape: item.mape,
              mse: item.mse,
            })),
          };
        }
      } catch (forecastErr) {
        return res.status(400).json({ error: forecastErr.message });
      }

      const payload = {
        product_name: categoryName,
        category: categoryName,
        member_products: memberProducts,
        requested_method: method,
        method: result.method,
        method_label: METHOD_LABELS[result.method] || result.method,
        horizon_months: horizon,
        history: series,
        points: result.points,
        mape: result.mape,
        mse: result.mse,
        intercept: result.intercept ?? null,
        slope: result.slope ?? null,
        alpha: result.alpha ?? null,
        window: result.window ?? null,
        comparison: result.comparison || [],
      };

      if (!save) return res.json({ data: payload });

      const forecastDate = new Date().toISOString().slice(0, 10);
      db.run(
        `INSERT INTO demand_forecasts
         (product_name, method, horizon_months, forecast_date, result_json, mape, mse)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          categoryName,
          result.method,
          horizon,
          forecastDate,
          JSON.stringify(payload),
          result.mape,
          result.mse,
        ],
        function (saveErr) {
          if (saveErr) {
            console.error('Error saving forecast:', saveErr);
            return res.status(500).json({ error: 'Forecast berhasil tetapi gagal disimpan' });
          }
          res.json({ data: { ...payload, id: this?.lastID }, message: 'Forecast tersimpan' });
        }
      );
    }
  );
});

router.get('/saved', (req, res) => {
  const productName = String(req.query.product_name || '').trim();
  const params = [];
  let sql = `SELECT id, product_name, method, horizon_months, forecast_date, result_json, mape, mse, created_at
             FROM demand_forecasts`;
  if (productName) {
    sql += ' WHERE product_name = ?';
    params.push(productName);
  }
  sql += ' ORDER BY id DESC';

  db.all(sql, params, (err, rows) => {
    if (err) {
      console.error('Error fetching saved forecasts:', err);
      return res.status(500).json({ error: 'Error mengambil forecast tersimpan' });
    }

    const data = (rows || []).map((row) => {
      let result = null;
      try {
        result = row.result_json ? JSON.parse(row.result_json) : null;
      } catch (_) {
        result = null;
      }
      return {
        id: row.id,
        product_name: row.product_name,
        method: row.method,
        method_label: METHOD_LABELS[row.method] || row.method,
        horizon_months: row.horizon_months,
        forecast_date: String(row.forecast_date).slice(0, 10),
        mape: row.mape === null ? null : Number(row.mape),
        mse: row.mse === null ? null : Number(row.mse),
        created_at: row.created_at,
        result
      };
    });

    res.json({ data });
  });
});

router.delete('/saved', (req, res) => {
  const ids = parseIdList(req.query);
  if (!ids.length) {
    return res.status(400).json({ error: 'ID tidak valid' });
  }

  const placeholders = ids.map(() => '?').join(',');
  db.run(`DELETE FROM demand_forecasts WHERE id IN (${placeholders})`, ids, function (err) {
    if (err) {
      console.error('Error deleting saved forecast:', err);
      return res.status(500).json({ error: 'Error menghapus forecast' });
    }
    res.json({ message: `${this?.changes ?? ids.length} forecast dihapus` });
  });
});

// ------------------------------------------------------------------ import

/**
 * Terima salah satu:
 * - { rows: [{ product_name, record_date, quantity, unit }] } sudah diparse di client
 * - { file_base64, unit } file .xlsx/.xls/.csv yang diparse di server
 */
router.post('/import', (req, res) => {
  const defaultUnit = String(req.body?.unit || 'ton').trim().toLowerCase() === 'kg' ? 'kg' : 'ton';
  let rawRows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  const warnings = [];

  if (!rawRows) {
    const fileBase64 = String(req.body?.file_base64 || '');
    if (!fileBase64) {
      return res.status(400).json({ error: 'Tidak ada data yang diimport' });
    }

    try {
      const extracted = parseDemandWorkbook(fileBase64, defaultUnit);
      rawRows = extracted.rows;
      warnings.push(...extracted.warnings);
    } catch (parseErr) {
      console.error('Error parsing demand import file:', parseErr);
      return res.status(400).json({ error: 'File tidak dapat dibaca. Gunakan format .xlsx, .xls, atau .csv' });
    }
  } else if (defaultUnit === 'kg') {
    rawRows = rawRows.map((row) => {
      const quantity = parseQuantity(row?.quantity, 'kg');
      return { ...row, quantity: quantity === null ? null : quantity / 1000, unit: 'ton' };
    });
  }

  const { items, errors } = normalizeDemandItems(rawRows);
  if (!items.length) {
    return res.status(400).json({
      error: warnings[0] || errors[0] || 'Tidak ada baris valid yang ditemukan pada file'
    });
  }

  upsertDemandRows(items, (err, saved) => {
    if (err) {
      console.error('Error importing demand history:', err);
      return res.status(500).json({ error: 'Error menyimpan hasil import' });
    }
    res.json({
      message: `${saved} baris demand berhasil diimport`,
      saved,
      skipped: errors.length,
      warnings
    });
  });
});

/** Hitung ulang seluruh demand dari total stok keluar (kg → ton / bulan). */
router.post('/sync-from-outgoing', (req, res) => {
  backfillDemandFromOutgoing((err) => {
    if (err) {
      console.error('Error syncing demand from outgoing:', err);
      return res.status(500).json({ error: 'Gagal sinkronisasi demand dari stok keluar' });
    }
    res.json({
      message: 'Demand berhasil disinkronkan dari stok keluar (otomatis per bulan, satuan ton)',
    });
  });
});

module.exports = router;
