const express = require('express');
const db = require('../database/db');
const { authenticateToken, checkRole } = require('../middleware/auth');

const router = express.Router();

const { parseLocalDate, formatDateId } = require('../utils/dateUtils');
const { buildNotaPembelianHtml, buildOngkosLines, calculateNotaTransfer, formatSupplierReturnNotaName } = require('../utils/notaPembelianHtml');
const { buildRekapPembelian } = require('../utils/rekapPembelian');
const { buildRekapPembelianPdfBuffer } = require('../utils/rekapPembelianPdf');
const { buildRekapStokData, buildRekapStokHtml } = require('../utils/rekapStokHtml');
const { restoreIncomingWeightsFromOutgoing } = require('../utils/stockAvailability');
const { runIncomingWeightRestoreMigration, clearMigration, MIGRATION_ID } = require('../utils/incomingWeightRestoreMigration');
const { extractSupplierCodeFromItemCode, lookupSupplierAddress, resolveSupplierCanonicalName } = require('../utils/supplierLookup');
const { toNumber, parseThousandsNumber, normalizeIncomingStockRow } = require('../utils/numberFormat');
const {
  ensureProductTypesTable,
  listProductTypes,
  isDuplicateError
} = require('../utils/productTypes');
const {
  ensureFactoryReturnTypesTable,
  listFactoryReturnTypes
} = require('../utils/factoryReturnTypes');

const calculateTotalPrice = (weight, pricePerKg, potonganPersen = 0) => {
  const subtotal = weight * pricePerKg;
  const pct = Math.min(100, Math.max(0, parseFloat(potonganPersen) || 0));
  return subtotal * (1 - pct / 100);
};

const isBlank = (value) => value === undefined || value === null || String(value).trim() === '';

const validateIncomingStockPayload = (body) => {
  const {
    supplier_name,
    goods_name,
    weight,
    price_per_kg,
    code,
    arrival_date,
    is_return_goods,
    return_type: returnTypeRaw
  } = body;

  const returnType = returnTypeRaw ? String(returnTypeRaw).trim() : null;
  const isSupplierReturn = returnType === 'supplier';

  if (isBlank(supplier_name) || isBlank(goods_name) || isBlank(code) || isBlank(arrival_date)) {
    return { ok: false, error: 'Data tidak lengkap' };
  }

  if (isSupplierReturn) {
    const weightNum = isBlank(weight) ? 0 : parseThousandsNumber(weight);
    if (!isBlank(weight) && (Number.isNaN(weightNum) || weightNum < 0)) {
      return { ok: false, error: 'Berat tidak valid' };
    }
    return {
      ok: true,
      weightNum: weightNum || 0,
      pricePerKgNum: 0,
      isReturn: false,
      isSupplierReturn: true,
      returnType: 'supplier'
    };
  }

  if (isBlank(weight)) {
    return { ok: false, error: 'Berat harus diisi' };
  }

  const weightNum = parseThousandsNumber(weight);
  if (Number.isNaN(weightNum) || weightNum <= 0) {
    return { ok: false, error: 'Berat harus berupa angka yang valid dan lebih dari 0' };
  }

  if (price_per_kg === undefined || price_per_kg === null || price_per_kg === '') {
    return { ok: false, error: 'Harga per kg harus diisi' };
  }

  const pricePerKgNum = parseThousandsNumber(price_per_kg);
  if (Number.isNaN(pricePerKgNum)) {
    return { ok: false, error: 'Harga per kg harus berupa angka yang valid' };
  }

  const isReturn = Boolean(is_return_goods) || returnType === 'factory';
  if (!isReturn && pricePerKgNum <= 0) {
    return { ok: false, error: 'Harga per kg harus lebih dari 0' };
  }

  if (isReturn && pricePerKgNum < 0) {
    return { ok: false, error: 'Harga per kg tidak boleh negatif' };
  }

  return {
    ok: true,
    weightNum,
    pricePerKgNum,
    isReturn,
    isSupplierReturn: false,
    returnType: isReturn ? 'factory' : null
  };
};

// Helper function to sync incoming stock to stock management
// If incomingStockId is provided, mark it as synced after successful sync
// If incomingStockId is null, it's an automatic sync (don't check synced flag)
const syncIncomingStockToStock = (incomingStockId, goods_name, weight, arrival_date, isReturn, userId, callback, returnType) => {
  // Skip retur pabrik dan retur ke supplier dari perhitungan stok barang baru
  if (isReturn || returnType === 'supplier') {
    if (incomingStockId) {
      // Mark return goods as synced even though we skip them
      db.run('UPDATE incoming_stock SET synced = 1 WHERE id = ?', [incomingStockId], () => {});
    }
    return callback(null);
  }

  // Extract month and year from arrival_date (parse as local date to avoid timezone issues)
  const { year, month } = parseLocalDate(arrival_date);

  // Check if stock entry exists for this goods_name, month, and year
  db.get(
    'SELECT id, quantity FROM stock WHERE goods_name = ? AND month = ? AND year = ?',
    [goods_name, month, year],
    (err, existingStock) => {
      if (err) {
        console.error('Error checking existing stock:', err);
        return callback(err);
      }

      if (existingStock) {
        // Update existing stock - set source to 'incoming' if it came from calendar
        const newQuantity = existingStock.quantity + weight;
        db.run(
          'UPDATE stock SET quantity = ?, updated_at = CURRENT_TIMESTAMP, source = ? WHERE id = ?',
          [newQuantity, 'incoming', existingStock.id],
          (updateErr) => {
            if (updateErr) {
              console.error('Error updating stock:', updateErr);
              return callback(updateErr);
            }
            // Mark incoming stock as synced if ID is provided
            if (incomingStockId) {
              db.run(
                'UPDATE incoming_stock SET synced = 1 WHERE id = ?',
                [incomingStockId],
                (markErr) => {
                  if (markErr) {
                    console.error('Error marking incoming stock as synced:', markErr);
                  }
                  console.log(`Stock updated: ${goods_name} - Month: ${month}/${year} - Added: ${weight}kg - New Total: ${newQuantity}kg`);
                  callback(null);
                }
              );
            } else {
              console.log(`Stock updated: ${goods_name} - Month: ${month}/${year} - Added: ${weight}kg - New Total: ${newQuantity}kg`);
              callback(null);
            }
          }
        );
      } else {
        // Create new stock entry - mark as 'incoming' since it came from calendar
        db.run(
          'INSERT INTO stock (goods_name, quantity, unit, month, year, created_by, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [goods_name, weight, 'kg', month, year, userId, 'incoming'],
          (insertErr) => {
            if (insertErr) {
              console.error('Error inserting stock:', insertErr);
              return callback(insertErr);
            }
            // Mark incoming stock as synced if ID is provided
            if (incomingStockId) {
              db.run(
                'UPDATE incoming_stock SET synced = 1 WHERE id = ?',
                [incomingStockId],
                (markErr) => {
                  if (markErr) {
                    console.error('Error marking incoming stock as synced:', markErr);
                  }
                  console.log(`Stock created: ${goods_name} - Month: ${month}/${year} - Quantity: ${weight}kg`);
                  callback(null);
                }
              );
            } else {
              console.log(`Stock created: ${goods_name} - Month: ${month}/${year} - Quantity: ${weight}kg`);
              callback(null);
            }
          }
        );
      }
    }
  );
};

// Helper function to remove stock when incoming stock is deleted or updated
const removeStockFromIncomingStock = (goods_name, weight, arrival_date, isReturn, callback, returnType) => {
  if (isReturn || returnType === 'supplier') {
    return callback(null);
  }

  // Parse as local date to avoid timezone issues
  const { year, month } = parseLocalDate(arrival_date);

  db.get(
    'SELECT id, quantity FROM stock WHERE goods_name = ? AND month = ? AND year = ?',
    [goods_name, month, year],
    (err, existingStock) => {
      if (err) {
        console.error('Error checking stock:', err);
        return callback(err);
      }
      if (!existingStock) {
        // Stock entry doesn't exist, nothing to remove - this is OK
        console.log(`No stock entry found for ${goods_name} - Month: ${month}/${year}. Skipping removal.`);
        return callback(null);
      }

      const newQuantity = Math.max(0, existingStock.quantity - weight);
      if (newQuantity === 0) {
        // Delete stock entry if quantity becomes 0
        db.run('DELETE FROM stock WHERE id = ?', [existingStock.id], callback);
      } else {
        // Update stock quantity
        db.run(
          'UPDATE stock SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [newQuantity, existingStock.id],
          callback
        );
      }
    }
  );
};

// All routes require authentication. Rekap Stok is shared with Sales;
// every other purchasing route remains restricted to Purchasing.
router.use(authenticateToken);
router.use((req, res, next) => {
  const isSharedRekapStok = req.method === 'GET' && req.path === '/rekap-stok';
  const roleGuard = isSharedRekapStok
    ? checkRole('purchasing', 'sales')
    : checkRole('purchasing');

  return roleGuard(req, res, next);
});

// =========================
// Product Type Master CRUD
// =========================

router.get('/product-types', (req, res) => {
  listProductTypes((err, rows) => {
    if (err) {
      console.error('Error fetching product types:', err);
      return res.status(500).json({ error: 'Error mengambil jenis barang' });
    }
    res.json({ data: rows || [] });
  });
});

router.post('/product-types', (req, res) => {
  const name = String(req.body.name || '').trim().toUpperCase();
  if (!name) {
    return res.status(400).json({ error: 'Nama jenis barang wajib diisi' });
  }

  ensureProductTypesTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Error menyiapkan data jenis barang' });
    }
    db.get('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM product_types', [], (orderErr, row) => {
      if (orderErr) {
        return res.status(500).json({ error: 'Error menentukan urutan jenis barang' });
      }
      db.run(
        'INSERT INTO product_types (name, sort_order, created_by) VALUES (?, ?, ?)',
        [name, toNumber(row?.max_order) + 1, req.user.id],
        function(err) {
          if (err) {
            if (isDuplicateError(err)) {
              return res.status(400).json({ error: 'Jenis barang sudah ada' });
            }
            console.error('Error adding product type:', err);
            return res.status(500).json({ error: 'Error menambah jenis barang' });
          }
          res.status(201).json({
            message: 'Jenis barang berhasil ditambahkan',
            id: this.lastID
          });
        }
      );
    });
  });
});

router.put('/product-types/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID jenis barang tidak valid' });
  }

  const hasName = Object.prototype.hasOwnProperty.call(req.body || {}, 'name');
  const hasPrice = Object.prototype.hasOwnProperty.call(req.body || {}, 'latest_price');
  if (!hasName && !hasPrice) {
    return res.status(400).json({ error: 'Tidak ada data yang diubah' });
  }

  const name = hasName ? String(req.body.name || '').trim().toUpperCase() : null;
  if (hasName && !name) {
    return res.status(400).json({ error: 'Nama jenis barang wajib diisi' });
  }

  let latestPrice = null;
  if (hasPrice) {
    if (req.body.latest_price === null || req.body.latest_price === '') {
      latestPrice = null;
    } else {
      const parsed = parseThousandsNumber(req.body.latest_price);
      if (Number.isNaN(parsed) || parsed < 0) {
        return res.status(400).json({ error: 'Harga barang tidak valid' });
      }
      latestPrice = parsed;
    }
  }

  ensureProductTypesTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Error menyiapkan data jenis barang' });
    }

    const sets = [];
    const params = [];
    if (hasName) {
      sets.push('name = ?');
      params.push(name);
    }
    if (hasPrice) {
      sets.push('latest_price = ?');
      params.push(latestPrice);
    }
    sets.push('updated_at = CURRENT_TIMESTAMP');
    params.push(id);

    db.run(
      `UPDATE product_types SET ${sets.join(', ')} WHERE id = ?`,
      params,
      function(err) {
        if (err) {
          if (isDuplicateError(err)) {
            return res.status(400).json({ error: 'Jenis barang sudah ada' });
          }
          console.error('Error updating product type:', err);
          return res.status(500).json({ error: 'Error mengubah jenis barang' });
        }
        if (this.changes === 0) {
          return res.status(404).json({ error: 'Jenis barang tidak ditemukan' });
        }
        res.json({ message: 'Jenis barang berhasil diubah' });
      }
    );
  });
});

router.put('/product-types-prices', (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : null;
  if (!items || items.length === 0) {
    return res.status(400).json({ error: 'Daftar harga barang diperlukan' });
  }

  ensureProductTypesTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Error menyiapkan data jenis barang' });
    }

    const normalized = [];
    for (const item of items) {
      const id = Number(item.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'ID jenis barang tidak valid' });
      }
      let latestPrice = null;
      if (item.latest_price !== null && item.latest_price !== undefined && item.latest_price !== '') {
        const parsed = parseThousandsNumber(item.latest_price);
        if (Number.isNaN(parsed) || parsed < 0) {
          return res.status(400).json({ error: `Harga tidak valid untuk ID ${id}` });
        }
        latestPrice = parsed;
      }
      normalized.push({ id, latest_price: latestPrice });
    }

    let index = 0;
    const updateNext = () => {
      if (index >= normalized.length) {
        return res.json({ message: 'Harga barang berhasil disimpan' });
      }
      const current = normalized[index++];
      db.run(
        `UPDATE product_types
         SET latest_price = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [current.latest_price, current.id],
        (updErr) => {
          if (updErr) {
            console.error('Error updating product type price:', updErr);
            return res.status(500).json({ error: 'Error menyimpan harga barang' });
          }
          updateNext();
        }
      );
    };

    updateNext();
  });
});

router.delete('/product-types/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID jenis barang tidak valid' });
  }

  ensureProductTypesTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Error menyiapkan data jenis barang' });
    }
    db.run('DELETE FROM product_types WHERE id = ?', [id], function(err) {
      if (err) {
        console.error('Error deleting product type:', err);
        return res.status(500).json({ error: 'Error menghapus jenis barang' });
      }
      if (this.changes === 0) {
        return res.status(404).json({ error: 'Jenis barang tidak ditemukan' });
      }
      res.json({ message: 'Jenis barang berhasil dihapus' });
    });
  });
});

// =========================
// Daftar Retur Pabrik (master)
// =========================

router.get('/factory-return-types', (req, res) => {
  listFactoryReturnTypes((err, rows) => {
    if (err) {
      console.error('Error fetching factory return types:', err);
      return res.status(500).json({ error: 'Error mengambil daftar retur pabrik' });
    }
    res.json({ data: rows || [] });
  });
});

router.post('/factory-return-types', (req, res) => {
  const name = String(req.body.name || '').trim().toUpperCase();
  if (!name) {
    return res.status(400).json({ error: 'Nama barang retur pabrik wajib diisi' });
  }

  ensureFactoryReturnTypesTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Error menyiapkan data retur pabrik' });
    }
    db.get(
      'SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM factory_return_types',
      [],
      (orderErr, row) => {
        if (orderErr) {
          return res.status(500).json({ error: 'Error menentukan urutan retur pabrik' });
        }
        db.run(
          'INSERT INTO factory_return_types (name, sort_order, created_by) VALUES (?, ?, ?)',
          [name, toNumber(row?.max_order) + 1, req.user.id],
          function(err) {
            if (err) {
              if (isDuplicateError(err)) {
                return res.status(400).json({ error: 'Barang retur pabrik sudah ada' });
              }
              console.error('Error adding factory return type:', err);
              return res.status(500).json({ error: 'Error menambah barang retur pabrik' });
            }
            res.status(201).json({
              message: 'Barang retur pabrik berhasil ditambahkan',
              id: this.lastID
            });
          }
        );
      }
    );
  });
});

router.put('/factory-return-types/:id', (req, res) => {
  const id = Number(req.params.id);
  const name = String(req.body.name || '').trim().toUpperCase();
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID barang retur pabrik tidak valid' });
  }
  if (!name) {
    return res.status(400).json({ error: 'Nama barang retur pabrik wajib diisi' });
  }

  ensureFactoryReturnTypesTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Error menyiapkan data retur pabrik' });
    }
    db.run(
      'UPDATE factory_return_types SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [name, id],
      function(err) {
        if (err) {
          if (isDuplicateError(err)) {
            return res.status(400).json({ error: 'Barang retur pabrik sudah ada' });
          }
          console.error('Error updating factory return type:', err);
          return res.status(500).json({ error: 'Error mengubah barang retur pabrik' });
        }
        if (this.changes === 0) {
          return res.status(404).json({ error: 'Barang retur pabrik tidak ditemukan' });
        }
        res.json({ message: 'Barang retur pabrik berhasil diubah' });
      }
    );
  });
});

router.delete('/factory-return-types/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID barang retur pabrik tidak valid' });
  }

  ensureFactoryReturnTypesTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Error menyiapkan data retur pabrik' });
    }
    db.run('DELETE FROM factory_return_types WHERE id = ?', [id], function(err) {
      if (err) {
        console.error('Error deleting factory return type:', err);
        return res.status(500).json({ error: 'Error menghapus barang retur pabrik' });
      }
      if (this.changes === 0) {
        return res.status(404).json({ error: 'Barang retur pabrik tidak ditemukan' });
      }
      res.json({ message: 'Barang retur pabrik berhasil dihapus' });
    });
  });
});

// =========================
// Supplier Master CRUD
// =========================

// Get all suppliers
router.get('/suppliers', (req, res) => {
  db.all(
    `SELECT id, supplier_name, supplier_code, phone, address, account_owner, bank_name, account_number, information, created_at, updated_at
     FROM suppliers
     ORDER BY supplier_name ASC`,
    [],
    (err, rows) => {
      if (err) {
        console.error('Error fetching suppliers:', err);
        return res.status(500).json({ error: 'Error mengambil data supplier' });
      }
      res.json({ data: rows || [] });
    }
  );
});

// Add supplier
router.post('/suppliers', (req, res) => {
  const { supplier_name, supplier_code, phone, address, account_owner, bank_name, account_number, information } = req.body;

  if (!supplier_name || !String(supplier_name).trim()) {
    return res.status(400).json({ error: 'Nama supplier wajib diisi' });
  }

  db.run(
    `INSERT INTO suppliers (supplier_name, supplier_code, phone, address, account_owner, bank_name, account_number, information, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(supplier_name).trim(),
      supplier_code ? String(supplier_code).trim() : null,
      phone ? String(phone).trim() : null,
      address ? String(address).trim() : null,
      account_owner ? String(account_owner).trim() : null,
      bank_name ? String(bank_name).trim() : null,
      account_number ? String(account_number).trim() : null,
      information ? String(information).trim() : null,
      req.user.id
    ],
    function(err) {
      if (err) {
        if (isDuplicateError(err)) {
          return res.status(400).json({ error: 'Nama supplier atau kode supplier sudah ada' });
        }
        console.error('Error adding supplier:', err);
        return res.status(500).json({ error: 'Error menambah supplier' });
      }
      res.json({ message: 'Supplier berhasil ditambahkan', id: this.lastID });
    }
  );
});

// Update supplier
router.put('/suppliers/:id', (req, res) => {
  const { id } = req.params;
  const { supplier_name, supplier_code, phone, address, account_owner, bank_name, account_number, information } = req.body;

  if (!supplier_name || !String(supplier_name).trim()) {
    return res.status(400).json({ error: 'Nama supplier wajib diisi' });
  }

  db.run(
    `UPDATE suppliers
     SET supplier_name = ?, supplier_code = ?, phone = ?, address = ?, account_owner = ?, bank_name = ?, account_number = ?, information = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      String(supplier_name).trim(),
      supplier_code ? String(supplier_code).trim() : null,
      phone ? String(phone).trim() : null,
      address ? String(address).trim() : null,
      account_owner ? String(account_owner).trim() : null,
      bank_name ? String(bank_name).trim() : null,
      account_number ? String(account_number).trim() : null,
      information ? String(information).trim() : null,
      id
    ],
    function(err) {
      if (err) {
        if (isDuplicateError(err)) {
          return res.status(400).json({ error: 'Nama supplier atau kode supplier sudah ada' });
        }
        console.error('Error updating supplier:', err);
        return res.status(500).json({ error: 'Error mengupdate supplier' });
      }
      if (this.changes === 0) {
        return res.status(404).json({ error: 'Supplier tidak ditemukan' });
      }
      res.json({ message: 'Supplier berhasil diupdate' });
    }
  );
});

// Delete supplier
router.delete('/suppliers/:id', (req, res) => {
  const { id } = req.params;

  db.run('DELETE FROM suppliers WHERE id = ?', [id], function(err) {
    if (err) {
      console.error('Error deleting supplier:', err);
      return res.status(500).json({ error: 'Error menghapus supplier' });
    }
    if (this.changes === 0) {
      return res.status(404).json({ error: 'Supplier tidak ditemukan' });
    }
    res.json({ message: 'Supplier berhasil dihapus' });
  });
});

// =========================
// Supplier DP (Down Payment)
// =========================

const getSupplierDpUsageAfterDate = (supplierName, fromDate, callback) => {
  if (!fromDate) {
    return callback(null, 0);
  }

  db.get(
    `SELECT COALESCE(SUM(used), 0) as total_used
     FROM (
       SELECT arrival_date,
         CASE
           WHEN (MAX(COALESCE(dp_awal, 0)) - MAX(COALESCE(sisa_dp, 0))) > 0
           THEN MAX(COALESCE(dp_awal, 0)) - MAX(COALESCE(sisa_dp, 0))
           WHEN MAX(COALESCE(dp_awal, 0)) > 0
             AND SUM(CASE WHEN is_return_goods = 0 THEN COALESCE(total_price, 0) ELSE 0 END) > 0
           THEN LEAST(
             MAX(COALESCE(dp_awal, 0)),
             SUM(CASE WHEN is_return_goods = 0 THEN COALESCE(total_price, 0) ELSE 0 END)
           )
           ELSE 0
         END as used
       FROM incoming_stock
       WHERE supplier_name = ? AND arrival_date >= ?
       GROUP BY arrival_date
     ) AS usage_by_date`,
    [supplierName, fromDate],
    (err, row) => {
      if (err) {
        return callback(err);
      }
      callback(null, Number(row?.total_used) || 0);
    }
  );
};

const reconcileNotaDpRows = (supplierName, arrivalDate, callback) => {
  // Sisa DP dikelola manual dari form Stok Masuk
  callback(null);
};

const reconcileSupplierDpStatus = (supplierName, callback) => {
  getSupplierDpBalance(supplierName, (err, balance) => {
    if (err) {
      return callback(err);
    }

    const isLunas = balance.latest_dp_amount > 0 && balance.remaining <= 0;
    const status = isLunas ? 'lunas' : 'aktif';

    db.run(
      `UPDATE supplier_dp
       SET status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE supplier_name = ?
         AND payment_date = (
           SELECT max_date FROM (
             SELECT MAX(payment_date) AS max_date
             FROM supplier_dp
             WHERE supplier_name = ?
           ) latest
         )`,
      [status, supplierName, supplierName],
      callback
    );
  });
};

const reconcileSupplierDpRecords = (supplierName, callback) => {
  db.all(
    `SELECT DISTINCT arrival_date
     FROM incoming_stock
     WHERE supplier_name = ? AND COALESCE(dp_awal, 0) > 0`,
    [supplierName],
    (err, dates) => {
      if (err) {
        return callback(err);
      }

      if (!dates || dates.length === 0) {
        return reconcileSupplierDpStatus(supplierName, callback);
      }

      let done = 0;
      dates.forEach((row) => {
        reconcileNotaDpRows(supplierName, row.arrival_date, () => {
          done += 1;
          if (done === dates.length) {
            reconcileSupplierDpStatus(supplierName, callback);
          }
        });
      });
    }
  );
};

const reconcileSupplierDpAfterNota = (supplierName, arrivalDate, callback) => {
  reconcileNotaDpRows(supplierName, arrivalDate, (notaErr) => {
    if (notaErr) {
      return callback(notaErr);
    }
    reconcileSupplierDpStatus(supplierName, callback);
  });
};

const reconcileAllSupplierDpData = (callback) => {
  db.all(
    `SELECT DISTINCT supplier_name, arrival_date
     FROM incoming_stock
     WHERE COALESCE(dp_awal, 0) > 0`,
    [],
    (err, pairs) => {
      if (err) {
        return callback(err);
      }

      if (!pairs || pairs.length === 0) {
        db.all(`SELECT DISTINCT supplier_name FROM supplier_dp`, [], (supErr, suppliers) => {
          if (supErr) {
            return callback(supErr);
          }
          if (!suppliers || suppliers.length === 0) {
            return callback(null);
          }
          let done = 0;
          suppliers.forEach((row) => {
            reconcileSupplierDpStatus(row.supplier_name, () => {
              done += 1;
              if (done === suppliers.length) {
                callback(null);
              }
            });
          });
        });
        return;
      }

      let done = 0;
      const uniqueSuppliers = new Set();

      pairs.forEach((pair) => {
        uniqueSuppliers.add(pair.supplier_name);
        reconcileNotaDpRows(pair.supplier_name, pair.arrival_date, () => {
          done += 1;
          if (done === pairs.length) {
            let statusDone = 0;
            const supplierList = Array.from(uniqueSuppliers);
            if (supplierList.length === 0) {
              return callback(null);
            }
            supplierList.forEach((supplierName) => {
              reconcileSupplierDpStatus(supplierName, () => {
                statusDone += 1;
                if (statusDone === supplierList.length) {
                  callback(null);
                }
              });
            });
          }
        });
      });
    }
  );
};

const getLatestDpBatch = (supplierName, callback) => {
  db.get(
    `SELECT COALESCE(SUM(amount), 0) as latest_amount, MAX(payment_date) as latest_payment_date
     FROM supplier_dp
     WHERE supplier_name = ?
       AND payment_date = (
         SELECT MAX(payment_date) FROM supplier_dp WHERE supplier_name = ?
       )`,
    [supplierName, supplierName],
    (err, row) => {
      if (err) {
        return callback(err);
      }
      callback(null, {
        latest_amount: Number(row?.latest_amount) || 0,
        latest_payment_date: row?.latest_payment_date || null
      });
    }
  );
};

const getSupplierDpBalance = (supplierName, callback) => {
  db.get(
    `SELECT COALESCE(SUM(amount), 0) as total_credited
     FROM supplier_dp
     WHERE supplier_name = ?`,
    [supplierName],
    (creditErr, creditRow) => {
      if (creditErr) {
        return callback(creditErr);
      }

      getLatestDpBatch(supplierName, (batchErr, batch) => {
        if (batchErr) {
          return callback(batchErr);
        }

        const totalCredited = Number(creditRow?.total_credited) || 0;
        const latestAmount = batch.latest_amount;

        const finishBalance = (amount, paymentDate, totalUsed) => {
          callback(null, {
            total_credited: totalCredited,
            latest_dp_amount: amount,
            latest_payment_date: paymentDate,
            total_used: totalUsed,
            remaining: Math.max(0, amount - totalUsed),
            status: amount > 0 && Math.max(0, amount - totalUsed) <= 0 ? 'lunas' : 'aktif',
          });
        };

        if (!batch.latest_payment_date || latestAmount <= 0) {
          if (totalCredited <= 0) {
            return callback(null, {
              total_credited: 0,
              latest_dp_amount: 0,
              latest_payment_date: null,
              total_used: 0,
              remaining: 0,
              status: 'aktif',
            });
          }

          db.get(
            `SELECT amount, payment_date
             FROM supplier_dp
             WHERE supplier_name = ?
             ORDER BY payment_date DESC, created_at DESC
             LIMIT 1`,
            [supplierName],
            (fallbackErr, fallbackRow) => {
              if (fallbackErr || !fallbackRow) {
                return callback(null, {
                  total_credited: totalCredited,
                  latest_dp_amount: 0,
                  latest_payment_date: null,
                  total_used: 0,
                  remaining: 0,
                  status: 'aktif',
                });
              }

              const fallbackAmount = Number(fallbackRow.amount) || 0;
              const fallbackDate = fallbackRow.payment_date;
              if (fallbackAmount <= 0 || !fallbackDate) {
                return callback(null, {
                  total_credited: totalCredited,
                  latest_dp_amount: 0,
                  latest_payment_date: null,
                  total_used: 0,
                  remaining: 0,
                  status: 'aktif',
                });
              }

              getSupplierDpUsageAfterDate(supplierName, fallbackDate, (usageErr, totalUsed) => {
                if (usageErr) {
                  return callback(usageErr);
                }
                finishBalance(fallbackAmount, fallbackDate, totalUsed);
              });
            },
          );
          return;
        }

        getSupplierDpUsageAfterDate(supplierName, batch.latest_payment_date, (usageErr, totalUsed) => {
          if (usageErr) {
            return callback(usageErr);
          }

          finishBalance(latestAmount, batch.latest_payment_date, totalUsed);
        });
      });
    }
  );
};

const resolveDpFieldsForSupplier = (supplierName, storedDpAwal, storedSisaDp, callback) => {
  const storedAwal = Number(storedDpAwal) || 0;
  const storedSisa = Number(storedSisaDp) || 0;

  if (storedAwal > 0) {
    callback(null, {
      dp_awal: storedAwal,
      sisa_dp: storedSisa,
    });
    return;
  }

  resolveSupplierCanonicalName(String(supplierName || '').trim(), (resolveErr, canonicalName) => {
    if (resolveErr) {
      callback(resolveErr);
      return;
    }

    const name = canonicalName || String(supplierName || '').trim();
    if (!name) {
      callback(null, { dp_awal: 0, sisa_dp: 0 });
      return;
    }

    getSupplierDpBalance(name, (err, balance) => {
      if (err) {
        callback(err);
        return;
      }

      const latest = Number(balance.latest_dp_amount) || 0;
      const remaining = Number(balance.remaining) || 0;
      if (latest <= 0 && remaining <= 0) {
        callback(null, { dp_awal: 0, sisa_dp: 0 });
        return;
      }

      const dpAwal = latest > 0 ? latest : remaining;
      callback(null, { dp_awal: dpAwal, sisa_dp: 0 });
    });
  });
};

router.get('/supplier-dp', (req, res) => {
  reconcileAllSupplierDpData((reconcileErr) => {
    if (reconcileErr) {
      console.error('Error reconciling supplier DP:', reconcileErr);
    }

  db.all(
    `SELECT sd.id, sd.supplier_name, sd.amount, sd.payment_date, sd.notes,
            COALESCE(sd.status, 'aktif') as status,
            sd.created_at, sd.updated_at, u.username as created_by_name
     FROM supplier_dp sd
     LEFT JOIN users u ON sd.created_by = u.id
     ORDER BY sd.payment_date DESC, sd.created_at DESC`,
    [],
    (err, rows) => {
      if (err) {
        console.error('Error fetching supplier DP:', err);
        return res.status(500).json({ error: 'Error mengambil data DP supplier' });
      }

      const creditMap = new Map();
      (rows || []).forEach((row) => {
        const current = creditMap.get(row.supplier_name) || {
          supplier_name: row.supplier_name,
          total_credited: 0,
          payment_count: 0
        };
        current.total_credited += Number(row.amount) || 0;
        current.payment_count += 1;
        creditMap.set(row.supplier_name, current);
      });

      db.all(
        `SELECT lp.supplier_name,
                COALESCE(SUM(i.used), 0) as total_used,
                lp.latest_amount,
                lp.latest_payment_date
         FROM (
           SELECT supplier_name,
                  COALESCE(SUM(amount), 0) as latest_amount,
                  MAX(payment_date) as latest_payment_date
           FROM supplier_dp
           WHERE (supplier_name, payment_date) IN (
             SELECT supplier_name, MAX(payment_date)
             FROM supplier_dp
             GROUP BY supplier_name
           )
           GROUP BY supplier_name
         ) lp
         LEFT JOIN (
           SELECT supplier_name, arrival_date,
                  CASE
                    WHEN (MAX(COALESCE(dp_awal, 0)) - MAX(COALESCE(sisa_dp, 0))) > 0
                    THEN MAX(COALESCE(dp_awal, 0)) - MAX(COALESCE(sisa_dp, 0))
                    WHEN MAX(COALESCE(dp_awal, 0)) > 0
                      AND SUM(CASE WHEN is_return_goods = 0 THEN COALESCE(total_price, 0) ELSE 0 END) > 0
                    THEN LEAST(
                      MAX(COALESCE(dp_awal, 0)),
                      SUM(CASE WHEN is_return_goods = 0 THEN COALESCE(total_price, 0) ELSE 0 END)
                    )
                    ELSE 0
                  END as used
           FROM incoming_stock
           GROUP BY supplier_name, arrival_date
         ) i ON i.supplier_name = lp.supplier_name AND i.arrival_date >= lp.latest_payment_date
         GROUP BY lp.supplier_name, lp.latest_amount, lp.latest_payment_date`,
        [],
        (usageErr, usageRows) => {
          if (usageErr) {
            console.error('Error fetching supplier DP usage:', usageErr);
            return res.status(500).json({ error: 'Error mengambil pemakaian DP supplier' });
          }

          const usageMap = new Map();
          (usageRows || []).forEach((row) => {
            usageMap.set(row.supplier_name, {
              total_used: Number(row.total_used) || 0,
              latest_amount: Number(row.latest_amount) || 0
            });
          });

          const summary = Array.from(creditMap.values())
            .map((item) => {
              const usageInfo = usageMap.get(item.supplier_name) || { total_used: 0, latest_amount: 0 };
              const totalUsed = usageInfo.total_used;
              const remaining = Math.max(0, usageInfo.latest_amount - totalUsed);
              const status = usageInfo.latest_amount > 0 && remaining <= 0 ? 'lunas' : 'aktif';
              return {
                supplier_name: item.supplier_name,
                total_credited: item.total_credited,
                latest_dp_amount: usageInfo.latest_amount,
                total_used: totalUsed,
                remaining,
                status,
                keterangan: status === 'lunas' ? 'Lunas' : 'Aktif',
                payment_count: item.payment_count
              };
            })
            .sort((a, b) => a.supplier_name.localeCompare(b.supplier_name));

          res.json({
            data: rows || [],
            summary
          });
        }
      );
    }
  );
  });
});

router.get('/supplier-dp/total/:supplier', (req, res) => {
  const decodedSupplier = decodeURIComponent(req.params.supplier);

  resolveSupplierCanonicalName(decodedSupplier, (resolveErr, canonicalName) => {
    if (resolveErr) {
      console.error('Error resolving supplier name for DP:', resolveErr);
      return res.status(500).json({ error: 'Error mencari data supplier' });
    }

    const supplierName = canonicalName || decodedSupplier;

    reconcileSupplierDpRecords(supplierName, (reconcileErr) => {
      if (reconcileErr) {
        console.error('Error reconciling supplier DP:', reconcileErr);
      }

      getSupplierDpBalance(supplierName, (err, balance) => {
        if (err) {
          console.error('Error fetching supplier DP total:', err);
          return res.status(500).json({ error: 'Error mengambil total DP supplier' });
        }
        res.json({
          supplier_name: supplierName,
          total_dp: balance.remaining,
          total_credited: balance.total_credited,
          latest_dp_amount: balance.latest_dp_amount,
          total_used: balance.total_used,
          remaining: balance.remaining,
          status: balance.status,
          dp_awal_for_nota: balance.latest_dp_amount,
          sisa_dp_for_nota: balance.remaining,
        });
      });
    });
  });
});

router.post('/supplier-dp', (req, res) => {
  const { supplier_name, amount, payment_date, notes } = req.body;

  if (!supplier_name || !String(supplier_name).trim()) {
    return res.status(400).json({ error: 'Nama supplier wajib diisi' });
  }
  if (!payment_date) {
    return res.status(400).json({ error: 'Tanggal DP wajib diisi' });
  }

  const amountNum = parseFloat(amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    return res.status(400).json({ error: 'Jumlah DP harus berupa angka lebih dari 0' });
  }

  db.run(
    `INSERT INTO supplier_dp (supplier_name, amount, payment_date, notes, created_by)
     VALUES (?, ?, ?, ?, ?)`,
    [
      String(supplier_name).trim(),
      amountNum,
      payment_date,
      notes ? String(notes).trim() : null,
      req.user.id
    ],
    function(err) {
      if (err) {
        console.error('Error adding supplier DP:', err);
        return res.status(500).json({ error: 'Error menambah DP supplier' });
      }
      res.json({ message: 'DP supplier berhasil dicatat', id: this.lastID });
    }
  );
});

router.put('/supplier-dp/:id', (req, res) => {
  const { id } = req.params;
  const { supplier_name, amount, payment_date, notes } = req.body;

  if (!supplier_name || !String(supplier_name).trim()) {
    return res.status(400).json({ error: 'Nama supplier wajib diisi' });
  }
  if (!payment_date) {
    return res.status(400).json({ error: 'Tanggal DP wajib diisi' });
  }

  const amountNum = parseFloat(amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    return res.status(400).json({ error: 'Jumlah DP harus berupa angka lebih dari 0' });
  }

  db.run(
    `UPDATE supplier_dp
     SET supplier_name = ?, amount = ?, payment_date = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      String(supplier_name).trim(),
      amountNum,
      payment_date,
      notes ? String(notes).trim() : null,
      id
    ],
    function(err) {
      if (err) {
        console.error('Error updating supplier DP:', err);
        return res.status(500).json({ error: 'Error mengupdate DP supplier' });
      }
      if (this.changes === 0) {
        return res.status(404).json({ error: 'Data DP tidak ditemukan' });
      }
      res.json({ message: 'DP supplier berhasil diupdate' });
    }
  );
});

router.delete('/supplier-dp/:id', (req, res) => {
  const { id } = req.params;

  db.run('DELETE FROM supplier_dp WHERE id = ?', [id], function(err) {
    if (err) {
      console.error('Error deleting supplier DP:', err);
      return res.status(500).json({ error: 'Error menghapus DP supplier' });
    }
    if (this.changes === 0) {
      return res.status(404).json({ error: 'Data DP tidak ditemukan' });
    }
    res.json({ message: 'DP supplier berhasil dihapus' });
  });
});

// Get all incoming stock
router.get('/incoming-stock', (req, res) => {
  db.all(
    `SELECT i.*, u.username as created_by_name 
     FROM incoming_stock i 
     LEFT JOIN users u ON i.created_by = u.id 
     ORDER BY i.created_at DESC`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data' });
      }
      const formattedRows = rows.map((row) => normalizeIncomingStockRow(row));
      res.json({ data: formattedRows });
    }
  );
});

// Get total weight for dashboard (sum of per-product net stock, consistent with chart)
router.get('/dashboard/total-weight', (req, res) => {
  db.all(
    `SELECT goods_name, SUM(weight) as total_quantity
     FROM incoming_stock
     WHERE is_return_goods = 0
       AND COALESCE(return_type, '') != 'supplier'
     GROUP BY goods_name`,
    [],
    (incomingErr, incomingRows) => {
      if (incomingErr) {
        console.error('[DASHBOARD/TOTAL-WEIGHT] Error fetching incoming stock:', incomingErr);
        return res.status(500).json({ error: 'Error mengambil total incoming stock' });
      }

      db.all(
        `SELECT product_name as goods_name, SUM(weight) as total_quantity
         FROM outgoing_stock
         GROUP BY product_name`,
        [],
        (outgoingErr, outgoingRows) => {
          if (outgoingErr) {
            console.error('[DASHBOARD/TOTAL-WEIGHT] Error fetching outgoing stock:', outgoingErr);
            return res.status(500).json({ error: 'Error mengambil total outgoing stock' });
          }

          const stockMap = new Map();

          (incomingRows || []).forEach((row) => {
            stockMap.set(row.goods_name, Number(row.total_quantity) || 0);
          });

          (outgoingRows || []).forEach((row) => {
            const goodsName = row.goods_name;
            const outgoingQty = Number(row.total_quantity) || 0;
            stockMap.set(goodsName, (stockMap.get(goodsName) || 0) - outgoingQty);
          });

          let newGoodsTotal = 0;
          stockMap.forEach((quantity) => {
            if (quantity > 0) {
              newGoodsTotal += quantity;
            }
          });

          db.get(
            `SELECT SUM(weight) as total FROM incoming_stock WHERE is_return_goods = 1`,
            [],
            (returnErr, returnRow) => {
              if (returnErr) {
                console.error('[DASHBOARD/TOTAL-WEIGHT] Error fetching return goods:', returnErr);
                return res.status(500).json({ error: 'Error mengambil total return goods' });
              }

              let returnTotal = 0;
              if (returnRow && returnRow.total !== null && returnRow.total !== undefined) {
                returnTotal = Number(returnRow.total);
                if (isNaN(returnTotal)) returnTotal = 0;
              }

              const totalWeight = newGoodsTotal + Math.max(0, returnTotal);
              console.log(
                `[DASHBOARD/TOTAL-WEIGHT] New goods net: ${newGoodsTotal}kg, Return: ${returnTotal}kg, Total: ${totalWeight}kg`
              );
              res.json({ totalWeight });
            }
          );
        }
      );
    }
  );
});

// Get incoming stock by date (including return goods)
router.get('/incoming-stock/by-date/:date', (req, res) => {
  const { date } = req.params;
  
  db.all(
    `SELECT i.*, u.username as created_by_name 
     FROM incoming_stock i 
     LEFT JOIN users u ON i.created_by = u.id 
     WHERE i.arrival_date = ?
     ORDER BY i.supplier_name, i.is_return_goods, i.created_at`,
    [date],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data' });
      }
      
      // Group by supplier
      const supplierMap = new Map();
      rows.forEach(row => {
        const supplier = row.supplier_name;
        if (!supplierMap.has(supplier)) {
          supplierMap.set(supplier, {
            supplier_name: supplier,
            code: row.code,
            items: [],
            total_bal: 0,
            total_kg: 0,
            total_amount: 0,
            is_barter: Boolean(row.barter_id),
            barter_id: row.barter_id || null,
          });
        }
        const group = supplierMap.get(supplier);
        group.items.push(normalizeIncomingStockRow({
          ...row,
        }));
        if (row.barter_id) {
          group.is_barter = true;
          group.barter_id = row.barter_id;
        }
        group.total_bal += toNumber(row.jumlah_karung);
        group.total_kg += toNumber(row.weight);
        group.total_amount += toNumber(row.total_price);
      });
      
      const suppliers = Array.from(supplierMap.values());
      res.json({ data: suppliers });
    }
  );
});

// Get incoming stock by date and supplier
router.get('/incoming-stock/by-date-supplier/:date/:supplier', (req, res) => {
  const { date, supplier } = req.params;
  const decodedSupplier = decodeURIComponent(supplier);
  
  db.all(
    `SELECT i.*, u.username as created_by_name 
     FROM incoming_stock i 
     LEFT JOIN users u ON i.created_by = u.id 
     WHERE i.arrival_date = ? AND i.supplier_name = ?
     ORDER BY i.created_at`,
    [date, decodedSupplier],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data' });
      }
      const formattedRows = rows.map((row) => normalizeIncomingStockRow(row));
      res.json({ data: formattedRows });
    }
  );
});

// Recalculate stock from scratch based on all incoming and outgoing stock
const recalculateStock = (callback) => {
  // First, clear all stock entries
  db.run('DELETE FROM stock', (deleteErr) => {
    if (deleteErr) {
      console.error('Error clearing stock:', deleteErr);
      return callback(deleteErr);
    }

    // Get all incoming stock grouped by goods_name, month, and year
    db.all(
      `SELECT 
        goods_name,
        weight,
        arrival_date,
        is_return_goods,
        created_by
       FROM incoming_stock
       WHERE is_return_goods = 0 AND COALESCE(return_type, '') != 'supplier'
       ORDER BY arrival_date`,
      [],
      (incomingErr, incomingStocks) => {
        if (incomingErr) {
          return callback(incomingErr);
        }

        // Get all outgoing stock grouped by product_name, month, and year
        db.all(
          `SELECT 
            product_name as goods_name,
            weight,
            departure_date as arrival_date
           FROM outgoing_stock
           ORDER BY departure_date`,
          [],
          (outgoingErr, outgoingStocks) => {
            if (outgoingErr) {
              return callback(outgoingErr);
            }

            // Calculate net stock for each goods_name/month/year combination
            const stockMap = new Map();

            // Add incoming stock
            incomingStocks.forEach((stock) => {
              const { year, month } = parseLocalDate(stock.arrival_date);
              const key = `${stock.goods_name}_${month}_${year}`;
              
              if (!stockMap.has(key)) {
                stockMap.set(key, {
                  goods_name: stock.goods_name,
                  month,
                  year,
                  quantity: 0,
                  created_by: stock.created_by
                });
              }
              stockMap.get(key).quantity += stock.weight;
            });

            // Subtract outgoing stock
            outgoingStocks.forEach((stock) => {
              const { year, month } = parseLocalDate(stock.arrival_date);
              const key = `${stock.goods_name}_${month}_${year}`;
              
              if (!stockMap.has(key)) {
                // If no incoming stock exists, create entry with negative quantity
                stockMap.set(key, {
                  goods_name: stock.goods_name,
                  month,
                  year,
                  quantity: 0,
                  created_by: 1 // Default user ID
                });
              }
              stockMap.get(key).quantity -= stock.weight;
            });

            // Insert/update stock entries
            const stockEntries = Array.from(stockMap.values());
            let completed = 0;
            let errors = 0;

            if (stockEntries.length === 0) {
              // Mark all incoming stock as synced
              db.run('UPDATE incoming_stock SET synced = 1', [], () => {
                return callback(null);
              });
              return;
            }

            stockEntries.forEach((entry) => {
              // Only insert if quantity > 0
              if (entry.quantity > 0) {
                db.run(
                  'INSERT INTO stock (goods_name, quantity, unit, month, year, created_by, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
                  [entry.goods_name, entry.quantity, 'kg', entry.month, entry.year, entry.created_by, 'incoming'],
                  (insertErr) => {
                    completed++;
                    if (insertErr) {
                      errors++;
                      console.error('Error inserting stock:', insertErr);
                    }
                    if (completed === stockEntries.length) {
                      // Mark all incoming stock as synced
                      db.run('UPDATE incoming_stock SET synced = 1', [], () => {
                        callback(errors > 0 ? new Error(`${errors} errors occurred`) : null);
                      });
                    }
                  }
                );
              } else {
                completed++;
                if (completed === stockEntries.length) {
                  // Mark all incoming stock as synced
                  db.run('UPDATE incoming_stock SET synced = 1', [], () => {
                    callback(errors > 0 ? new Error(`${errors} errors occurred`) : null);
                  });
                }
              }
            });
          }
        );
      }
    );
  });
};

// Sync all incoming stock to stock management (recalculate from scratch)
router.post('/sync-incoming-to-stock', (req, res) => {
  recalculateStock((err) => {
    if (err) {
      console.error('Error recalculating stock:', err);
      return res.status(500).json({ error: 'Error sinkronisasi stock' });
    }
    res.json({
      message: 'Sinkronisasi selesai - Stock telah dihitung ulang dari semua data',
      synced: 1,
      errors: 0,
      total: 1
    });
  });
});

// One-shot / manual: restore incoming weights zeroed by old potong-stok, then recalculate
router.post('/restore-incoming-weights', (req, res) => {
  const force = Boolean(req.body?.force);
  const run = () => {
    restoreIncomingWeightsFromOutgoing((err, result) => {
      if (err) {
        console.error('Error restoring incoming weights:', err);
        return res.status(500).json({ error: 'Error memulihkan berat stok masuk', details: err.message });
      }
      recalculateStock((recalcErr) => {
        if (recalcErr) {
          return res.status(500).json({
            error: 'Berat dipulihkan tetapi gagal recalculate stock',
            details: recalcErr.message,
            restore: result
          });
        }
        // Mark v2 done after a successful forced run so startup won't repeat incorrectly
        clearMigration(MIGRATION_ID, () => {
          const { markMigration } = require('../utils/incomingWeightRestoreMigration');
          markMigration(MIGRATION_ID, () => {
            res.json({
              message: 'Berat stok masuk dipulihkan dan stock dihitung ulang',
              restore: result
            });
          });
        });
      });
    });
  };

  if (force) {
    return run();
  }

  runIncomingWeightRestoreMigration(
    restoreIncomingWeightsFromOutgoing,
    recalculateStock,
    (migErr, migResult) => {
      if (migErr) {
        return res.status(500).json({ error: 'Error migrasi restore berat', details: migErr.message });
      }
      if (migResult?.skipped) {
        return res.json({
          message: 'Migrasi v2 sudah pernah dijalankan. Kirim { "force": true } untuk menjalankan lagi.',
          restore: migResult
        });
      }
      res.json({
        message: 'Migrasi restore berat stok masuk v2 selesai',
        restore: migResult
      });
    }
  );
});

// Get return goods
router.get('/return-goods', (req, res) => {
  db.all(
    `SELECT i.*, u.username as created_by_name 
     FROM incoming_stock i 
     LEFT JOIN users u ON i.created_by = u.id 
     WHERE i.is_return_goods = 1
     ORDER BY i.created_at DESC`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data' });
      }
      res.json({ data: rows });
    }
  );
});

// Stok Retur Supplier — dari Tabel Barang Retur dari Supplier di Catat Barang Masuk
router.get('/supplier-returns', (req, res) => {
  const status = String(req.query.status || 'pending').toLowerCase();
  let statusClause = 'AND i.supplier_return_taken_at IS NULL';
  if (status === 'taken') {
    statusClause = 'AND i.supplier_return_taken_at IS NOT NULL';
  } else if (status === 'all') {
    statusClause = '';
  }

  db.all(
    `SELECT i.*, u.username as created_by_name
     FROM incoming_stock i
     LEFT JOIN users u ON i.created_by = u.id
     WHERE i.return_type = 'supplier'
     ${statusClause}
     ORDER BY i.arrival_date DESC, i.supplier_name ASC, i.created_at DESC`,
    [],
    (err, rows) => {
      if (err) {
        console.error('Error fetching supplier returns:', err);
        return res.status(500).json({ error: 'Error mengambil stok retur supplier' });
      }
      res.json({ data: (rows || []).map(normalizeIncomingStockRow) });
    }
  );
});

router.put('/supplier-returns/:id/taken', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID retur supplier tidak valid' });
  }

  db.get(
    `SELECT id, return_type, supplier_return_taken_at FROM incoming_stock WHERE id = ?`,
    [id],
    (err, row) => {
      if (err) {
        return res.status(500).json({ error: 'Error memeriksa data retur supplier' });
      }
      if (!row || row.return_type !== 'supplier') {
        return res.status(404).json({ error: 'Data retur supplier tidak ditemukan' });
      }
      if (row.supplier_return_taken_at) {
        return res.json({ message: 'Barang retur sudah ditandai diambil sebelumnya' });
      }
      db.run(
        `UPDATE incoming_stock SET supplier_return_taken_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [id],
        function(updateErr) {
          if (updateErr) {
            console.error('Error marking supplier return taken:', updateErr);
            return res.status(500).json({ error: 'Error menandai retur sudah diambil' });
          }
          res.json({ message: 'Barang retur ditandai sudah diambil supplier' });
        }
      );
    }
  );
});

router.put('/supplier-returns/:id/restore', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID retur supplier tidak valid' });
  }

  db.get(
    `SELECT id, return_type FROM incoming_stock WHERE id = ?`,
    [id],
    (err, row) => {
      if (err) {
        return res.status(500).json({ error: 'Error memeriksa data retur supplier' });
      }
      if (!row || row.return_type !== 'supplier') {
        return res.status(404).json({ error: 'Data retur supplier tidak ditemukan' });
      }
      db.run(
        `UPDATE incoming_stock SET supplier_return_taken_at = NULL WHERE id = ?`,
        [id],
        function(updateErr) {
          if (updateErr) {
            console.error('Error restoring supplier return:', updateErr);
            return res.status(500).json({ error: 'Error mengembalikan retur ke daftar' });
          }
          res.json({ message: 'Barang retur dikembalikan ke daftar stok retur' });
        }
      );
    }
  );
});

// Add incoming stock
router.post('/incoming-stock', (req, res) => {
  const {
    supplier_name,
    goods_name,
    weight,
    price_per_kg,
    code,
    arrival_date,
    information,
    is_return_goods,
    return_reason,
    return_type,
    jumlah_karung,
    dp_awal,
    sisa_dp,
    potongan_persen,
    ongkos_mode,
    ongkos_total_berat,
    ongkos_harga,
    ongkos_total,
    ongkos_harga_tonase,
    ongkos_harga_non_tonase,
    ongkos_keterangan,
    ongkos_keterangan_non_tonase,
    ongkos_ditanggung,
    ongkos_ditanggung_tonase,
    ongkos_ditanggung_non_tonase
  } = req.body;

  const validation = validateIncomingStockPayload(req.body);
  if (!validation.ok) {
    return res.status(400).json({ error: validation.error });
  }

  const { weightNum, pricePerKgNum, isReturn, returnType } = validation;
  const potonganSafe = Math.min(100, Math.max(0, parseFloat(potongan_persen) || 0));
  const total_price = returnType === 'supplier' ? 0 : calculateTotalPrice(weightNum, pricePerKgNum, potonganSafe);
  const isReturnFlag = isReturn ? 1 : 0;
  const returnTypeSafe = returnType || null;

  const dpAwalNum = dp_awal !== undefined && dp_awal !== null && dp_awal !== ''
    ? parseFloat(dp_awal)
    : 0;
  const sisaDpNum = sisa_dp !== undefined && sisa_dp !== null && sisa_dp !== ''
    ? parseFloat(sisa_dp)
    : 0;
  const dpAwalSafe = !isNaN(dpAwalNum) && dpAwalNum >= 0 ? dpAwalNum : 0;
  const sisaDpSafe = !isNaN(sisaDpNum) && sisaDpNum >= 0 ? sisaDpNum : 0;
  const ongkosModeSafe = (() => {
    const modes = String(ongkos_mode || '')
      .split(',')
      .map((m) => m.trim())
      .filter((m) => m === 'tonase' || m === 'non_tonase');
    return modes.length > 0 ? Array.from(new Set(modes)).join(',') : 'none';
  })();
  const ongkosTotalBeratSafe = Math.max(0, parseFloat(ongkos_total_berat) || 0);
  const ongkosHargaSafe = Math.max(0, parseFloat(ongkos_harga) || 0);
  const ongkosTotalSafe = Math.max(0, parseFloat(ongkos_total) || 0);
  const ongkosHargaTonaseSafe = Math.max(0, parseFloat(ongkos_harga_tonase) || 0);
  const ongkosHargaNonTonaseSafe = Math.max(0, parseFloat(ongkos_harga_non_tonase) || 0);
  const ongkosKeteranganSafe = ongkos_keterangan ? String(ongkos_keterangan).trim() : '';
  const ongkosKeteranganNonTonaseSafe = ongkos_keterangan_non_tonase ? String(ongkos_keterangan_non_tonase).trim() : '';
  const legacyDitanggung =
    String(ongkos_ditanggung || 'supplier').toLowerCase() === 'company' ? 'company' : 'supplier';
  const ongkosDitanggungTonaseSafe =
    String(ongkos_ditanggung_tonase || legacyDitanggung).toLowerCase() === 'company' ? 'company' : 'supplier';
  const ongkosDitanggungNonTonaseSafe =
    String(ongkos_ditanggung_non_tonase || legacyDitanggung).toLowerCase() === 'company' ? 'company' : 'supplier';
  const ongkosDitanggungSafe =
    ongkosDitanggungTonaseSafe === 'company' || ongkosDitanggungNonTonaseSafe === 'company'
      ? (ongkosDitanggungTonaseSafe === ongkosDitanggungNonTonaseSafe ? 'company' : ongkosDitanggungTonaseSafe)
      : 'supplier';

  // Check if old 'price' column exists and handle it
  const jumlahKarungNum = parseInt(jumlah_karung) || 0;

  const persistIncomingStock = (finalDpAwal, finalSisaDp) => {
    db.run(
    `INSERT INTO incoming_stock 
     (supplier_name, goods_name, weight, price_per_kg, total_price, code, arrival_date, information, is_return_goods, return_reason, return_type, jumlah_karung, created_by, price, dp_awal, sisa_dp, potongan_persen, ongkos_mode, ongkos_total_berat, ongkos_harga, ongkos_total, ongkos_harga_tonase, ongkos_harga_non_tonase, ongkos_keterangan, ongkos_keterangan_non_tonase, ongkos_ditanggung, ongkos_ditanggung_tonase, ongkos_ditanggung_non_tonase) 
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [supplier_name, goods_name, weightNum, pricePerKgNum, total_price, code, arrival_date, information || '', isReturnFlag, return_reason || '', returnTypeSafe, jumlahKarungNum, req.user.id, pricePerKgNum, finalDpAwal, finalSisaDp, potonganSafe, ongkosModeSafe, ongkosTotalBeratSafe, ongkosHargaSafe, ongkosTotalSafe, ongkosHargaTonaseSafe, ongkosHargaNonTonaseSafe, ongkosKeteranganSafe, ongkosKeteranganNonTonaseSafe, ongkosDitanggungSafe, ongkosDitanggungTonaseSafe, ongkosDitanggungNonTonaseSafe],
    function(err) {
      if (err) {
        console.error('='.repeat(50));
        console.error('ERROR SAVING INCOMING STOCK:');
        console.error('Error:', err);
        console.error('Error message:', err.message);
        console.error('Error code:', err.code);
        console.error('Data being saved:', {
          supplier_name, goods_name, weightNum, pricePerKgNum, total_price, code, arrival_date, 
          information, isReturn: isReturnFlag, return_reason, return_type: returnTypeSafe, created_by: req.user.id
        });
        console.error('='.repeat(50));
        return res.status(500).json({ 
          error: 'Error menyimpan data',
          details: err.message,
          code: err.code
        });
      }
      
      // Sync to stock management
      syncIncomingStockToStock(this.lastID, goods_name, weightNum, arrival_date, isReturn, req.user.id, (syncErr) => {
        if (syncErr) {
          console.error('Warning: Error syncing to stock management:', syncErr);
        }
      }, returnTypeSafe);

      reconcileSupplierDpAfterNota(supplier_name, arrival_date, (dpErr) => {
        if (dpErr) {
          console.error('Warning: Error reconciling supplier DP:', dpErr);
        }
        res.json({
          message: 'Data berhasil ditambahkan',
          id: this.lastID
        });
      });
    }
  );
  };

  if (dpAwalSafe > 0) {
    persistIncomingStock(dpAwalSafe, sisaDpSafe);
    return;
  }

  resolveDpFieldsForSupplier(supplier_name, dpAwalSafe, sisaDpSafe, (dpErr, dpFields) => {
    if (dpErr) {
      console.error('Error resolving supplier DP on save:', dpErr);
      persistIncomingStock(dpAwalSafe, sisaDpSafe);
      return;
    }
    persistIncomingStock(dpFields.dp_awal, dpFields.sisa_dp);
  });
});

// Update incoming stock
router.put('/incoming-stock/:id', (req, res) => {
  const { id } = req.params;
  const {
    supplier_name,
    goods_name,
    weight,
    price_per_kg,
    code,
    arrival_date,
    information,
    is_return_goods,
    return_reason,
    return_type,
    jumlah_karung,
    dp_awal,
    sisa_dp,
    potongan_persen,
    ongkos_mode,
    ongkos_total_berat,
    ongkos_harga,
    ongkos_total,
    ongkos_harga_tonase,
    ongkos_harga_non_tonase,
    ongkos_keterangan,
    ongkos_keterangan_non_tonase,
    ongkos_ditanggung,
    ongkos_ditanggung_tonase,
    ongkos_ditanggung_non_tonase
  } = req.body;

  const validation = validateIncomingStockPayload(req.body);
  if (!validation.ok) {
    return res.status(400).json({ error: validation.error });
  }

  const { weightNum, pricePerKgNum, isReturn, returnType } = validation;
  const potonganSafe = Math.min(100, Math.max(0, parseFloat(potongan_persen) || 0));
  const total_price = returnType === 'supplier' ? 0 : calculateTotalPrice(weightNum, pricePerKgNum, potonganSafe);
  const isReturnFlag = isReturn ? 1 : 0;
  const returnTypeSafe = returnType || null;

  const dpAwalNum = dp_awal !== undefined && dp_awal !== null && dp_awal !== ''
    ? parseFloat(dp_awal)
    : 0;
  const sisaDpNum = sisa_dp !== undefined && sisa_dp !== null && sisa_dp !== ''
    ? parseFloat(sisa_dp)
    : 0;
  const dpAwalSafe = !isNaN(dpAwalNum) && dpAwalNum >= 0 ? dpAwalNum : 0;
  const sisaDpSafe = !isNaN(sisaDpNum) && sisaDpNum >= 0 ? sisaDpNum : 0;
  const ongkosModeSafe = (() => {
    const modes = String(ongkos_mode || '')
      .split(',')
      .map((m) => m.trim())
      .filter((m) => m === 'tonase' || m === 'non_tonase');
    return modes.length > 0 ? Array.from(new Set(modes)).join(',') : 'none';
  })();
  const ongkosTotalBeratSafe = Math.max(0, parseFloat(ongkos_total_berat) || 0);
  const ongkosHargaSafe = Math.max(0, parseFloat(ongkos_harga) || 0);
  const ongkosTotalSafe = Math.max(0, parseFloat(ongkos_total) || 0);
  const ongkosHargaTonaseSafe = Math.max(0, parseFloat(ongkos_harga_tonase) || 0);
  const ongkosHargaNonTonaseSafe = Math.max(0, parseFloat(ongkos_harga_non_tonase) || 0);
  const ongkosKeteranganSafe = ongkos_keterangan ? String(ongkos_keterangan).trim() : '';
  const ongkosKeteranganNonTonaseSafe = ongkos_keterangan_non_tonase ? String(ongkos_keterangan_non_tonase).trim() : '';
  const legacyDitanggung =
    String(ongkos_ditanggung || 'supplier').toLowerCase() === 'company' ? 'company' : 'supplier';
  const ongkosDitanggungTonaseSafe =
    String(ongkos_ditanggung_tonase || legacyDitanggung).toLowerCase() === 'company' ? 'company' : 'supplier';
  const ongkosDitanggungNonTonaseSafe =
    String(ongkos_ditanggung_non_tonase || legacyDitanggung).toLowerCase() === 'company' ? 'company' : 'supplier';
  const ongkosDitanggungSafe =
    ongkosDitanggungTonaseSafe === 'company' || ongkosDitanggungNonTonaseSafe === 'company'
      ? (ongkosDitanggungTonaseSafe === ongkosDitanggungNonTonaseSafe ? 'company' : ongkosDitanggungTonaseSafe)
      : 'supplier';

  const dpAwalProvided = dp_awal !== undefined && dp_awal !== null && dp_awal !== '';
  const sisaDpProvided = sisa_dp !== undefined && sisa_dp !== null && sisa_dp !== '';
  const ongkosModeProvided = ongkos_mode !== undefined && ongkos_mode !== null;
  const ongkosTotalBeratProvided = ongkos_total_berat !== undefined && ongkos_total_berat !== null && ongkos_total_berat !== '';
  const ongkosHargaProvided = ongkos_harga !== undefined && ongkos_harga !== null && ongkos_harga !== '';
  const ongkosTotalProvided = ongkos_total !== undefined && ongkos_total !== null && ongkos_total !== '';
  const ongkosHargaTonaseProvided = ongkos_harga_tonase !== undefined && ongkos_harga_tonase !== null && ongkos_harga_tonase !== '';
  const ongkosHargaNonTonaseProvided = ongkos_harga_non_tonase !== undefined && ongkos_harga_non_tonase !== null && ongkos_harga_non_tonase !== '';
  const ongkosKeteranganProvided = ongkos_keterangan !== undefined && ongkos_keterangan !== null;
  const ongkosKeteranganNonTonaseProvided = ongkos_keterangan_non_tonase !== undefined && ongkos_keterangan_non_tonase !== null;
  const ongkosDitanggungProvided = ongkos_ditanggung !== undefined && ongkos_ditanggung !== null && ongkos_ditanggung !== '';
  const ongkosDitanggungTonaseProvided =
    ongkos_ditanggung_tonase !== undefined && ongkos_ditanggung_tonase !== null && ongkos_ditanggung_tonase !== '';
  const ongkosDitanggungNonTonaseProvided =
    ongkos_ditanggung_non_tonase !== undefined && ongkos_ditanggung_non_tonase !== null && ongkos_ditanggung_non_tonase !== '';

  // Get old data first to sync stock and preserve omitted DP/ongkos fields
  db.get('SELECT * FROM incoming_stock WHERE id = ?', [id], (err, oldData) => {
    if (err) {
      return res.status(500).json({ error: 'Error mengambil data lama' });
    }

    if (!oldData) {
      return res.status(404).json({ error: 'Data tidak ditemukan' });
    }

    const mergedDpAwal = dpAwalProvided ? dpAwalSafe : (Number(oldData.dp_awal) || 0);
    const mergedSisaDp = sisaDpProvided ? sisaDpSafe : (Number(oldData.sisa_dp) || 0);
    const mergedOngkosMode = ongkosModeProvided ? ongkosModeSafe : (oldData.ongkos_mode || 'none');
    const mergedOngkosTotalBerat = ongkosTotalBeratProvided ? ongkosTotalBeratSafe : (Number(oldData.ongkos_total_berat) || 0);
    const mergedOngkosHarga = ongkosHargaProvided ? ongkosHargaSafe : (Number(oldData.ongkos_harga) || 0);
    const mergedOngkosTotal = ongkosTotalProvided ? ongkosTotalSafe : (Number(oldData.ongkos_total) || 0);
    const mergedOngkosHargaTonase = ongkosHargaTonaseProvided ? ongkosHargaTonaseSafe : (Number(oldData.ongkos_harga_tonase) || 0);
    const mergedOngkosHargaNonTonase = ongkosHargaNonTonaseProvided ? ongkosHargaNonTonaseSafe : (Number(oldData.ongkos_harga_non_tonase) || 0);
    const mergedOngkosKeterangan = ongkosKeteranganProvided ? ongkosKeteranganSafe : (oldData.ongkos_keterangan || '');
    const mergedOngkosKeteranganNonTonase = ongkosKeteranganNonTonaseProvided
      ? ongkosKeteranganNonTonaseSafe
      : (oldData.ongkos_keterangan_non_tonase || '');
    const legacyOldDitanggung =
      String(oldData.ongkos_ditanggung || 'supplier').toLowerCase() === 'company' ? 'company' : 'supplier';
    const mergedOngkosDitanggungTonase = ongkosDitanggungTonaseProvided
      ? ongkosDitanggungTonaseSafe
      : ongkosDitanggungProvided
        ? ongkosDitanggungSafe
        : (String(oldData.ongkos_ditanggung_tonase || legacyOldDitanggung).toLowerCase() === 'company' ? 'company' : 'supplier');
    const mergedOngkosDitanggungNonTonase = ongkosDitanggungNonTonaseProvided
      ? ongkosDitanggungNonTonaseSafe
      : ongkosDitanggungProvided
        ? ongkosDitanggungSafe
        : (String(oldData.ongkos_ditanggung_non_tonase || legacyOldDitanggung).toLowerCase() === 'company' ? 'company' : 'supplier');
    const mergedOngkosDitanggung =
      mergedOngkosDitanggungTonase === 'company' || mergedOngkosDitanggungNonTonase === 'company'
        ? (mergedOngkosDitanggungTonase === mergedOngkosDitanggungNonTonase ? 'company' : mergedOngkosDitanggungTonase)
        : 'supplier';

    // Update incoming stock
    const jumlahKarungNum = parseInt(jumlah_karung) || 0;

    const persistUpdate = (finalDpAwal, finalSisaDp) => {
    db.run(
      `UPDATE incoming_stock 
       SET supplier_name = ?, goods_name = ?, weight = ?, price_per_kg = ?, total_price = ?, code = ?, 
           arrival_date = ?, information = ?, is_return_goods = ?, return_reason = ?, return_type = ?, jumlah_karung = ?, price = ?, potongan_persen = ?, dp_awal = ?, sisa_dp = ?, ongkos_mode = ?, ongkos_total_berat = ?, ongkos_harga = ?, ongkos_total = ?, ongkos_harga_tonase = ?, ongkos_harga_non_tonase = ?, ongkos_keterangan = ?, ongkos_keterangan_non_tonase = ?, ongkos_ditanggung = ?, ongkos_ditanggung_tonase = ?, ongkos_ditanggung_non_tonase = ?
       WHERE id = ?`,
      [supplier_name, goods_name, weightNum, pricePerKgNum, total_price, code, arrival_date, information || '', isReturnFlag, return_reason || '', returnTypeSafe, jumlahKarungNum, pricePerKgNum, potonganSafe, finalDpAwal, finalSisaDp, mergedOngkosMode, mergedOngkosTotalBerat, mergedOngkosHarga, mergedOngkosTotal, mergedOngkosHargaTonase, mergedOngkosHargaNonTonase, mergedOngkosKeterangan, mergedOngkosKeteranganNonTonase, mergedOngkosDitanggung, mergedOngkosDitanggungTonase, mergedOngkosDitanggungNonTonase, id],
      function(updateErr) {
        if (updateErr) {
          console.error('Error updating incoming stock:', updateErr);
          console.error('Data being updated:', {
            id, supplier_name, goods_name, weightNum, pricePerKgNum, total_price, code, arrival_date, 
            information, isReturn: isReturnFlag, return_reason, return_type: returnTypeSafe
          });
          return res.status(500).json({ 
            error: 'Error mengupdate data',
            details: updateErr.message 
          });
        }
        if (this.changes === 0) {
          return res.status(404).json({ error: 'Data tidak ditemukan' });
        }

        // Sync stock: Remove old stock, add new stock
        removeStockFromIncomingStock(
          oldData.goods_name,
          oldData.weight,
          oldData.arrival_date,
          oldData.is_return_goods,
          (removeErr) => {
          if (removeErr) {
            console.error('Warning: Error removing old stock:', removeErr);
          }
          // Reset synced flag and add new stock
          db.run('UPDATE incoming_stock SET synced = 0 WHERE id = ?', [id], () => {
            syncIncomingStockToStock(id, goods_name, weightNum, arrival_date, isReturn, req.user.id, (syncErr) => {
              if (syncErr) {
                console.error('Warning: Error syncing new stock:', syncErr);
              }
            }, returnTypeSafe);
          });
        },
        oldData.return_type || null);

        reconcileSupplierDpAfterNota(supplier_name, arrival_date, (dpErr) => {
          if (dpErr) {
            console.error('Warning: Error reconciling supplier DP:', dpErr);
          }
          res.json({ message: 'Data berhasil diupdate' });
        });
      }
    );
    };

    if (mergedDpAwal > 0 || dpAwalProvided || sisaDpProvided) {
      persistUpdate(mergedDpAwal, mergedSisaDp);
      return;
    }

    resolveDpFieldsForSupplier(supplier_name, 0, mergedSisaDp, (dpResolveErr, dpFields) => {
      if (dpResolveErr) {
        console.error('Error resolving DP for update:', dpResolveErr);
      }
      persistUpdate(dpFields?.dp_awal ?? 0, dpFields?.sisa_dp ?? mergedSisaDp);
    });
  });
});

// Delete incoming stock
router.delete('/incoming-stock/:id', (req, res) => {
  const { id } = req.params;

  // Get data first to sync stock
  db.get('SELECT supplier_name, goods_name, weight, arrival_date, is_return_goods, return_type FROM incoming_stock WHERE id = ?', [id], (err, data) => {
    if (err) {
      return res.status(500).json({ error: 'Error mengambil data' });
    }

    if (!data) {
      return res.status(404).json({ error: 'Data tidak ditemukan' });
    }

    // Delete incoming stock
    db.run('DELETE FROM incoming_stock WHERE id = ?', [id], function(deleteErr) {
      if (deleteErr) {
        return res.status(500).json({ error: 'Error menghapus data' });
      }
      if (this.changes === 0) {
        return res.status(404).json({ error: 'Data tidak ditemukan' });
      }

      // Remove from stock management
      removeStockFromIncomingStock(data.goods_name, data.weight, data.arrival_date, data.is_return_goods, (syncErr) => {
        if (syncErr) {
          console.error('Warning: Error removing stock:', syncErr);
        }
      }, data.return_type || null);

      reconcileSupplierDpRecords(data.supplier_name, (dpErr) => {
        if (dpErr) {
          console.error('Warning: Error reconciling supplier DP:', dpErr);
        }
        res.json({ message: 'Data berhasil dihapus' });
      });
    });
  });
});

// Delete all incoming stock for a supplier on a specific date
router.delete('/incoming-stock/by-date-supplier/:date/:supplier', (req, res) => {
  const { date, supplier } = req.params;
  const decodedSupplier = decodeURIComponent(supplier);

  // Get all incoming stock items for this supplier and date (including return goods)
  db.all(
    'SELECT id, goods_name, weight, arrival_date, is_return_goods, barter_id FROM incoming_stock WHERE arrival_date = ? AND supplier_name = ?',
    [date, decodedSupplier],
    (err, items) => {
      if (err) {
        console.error('Error fetching items to delete:', err);
        return res.status(500).json({ error: 'Error mengambil data' });
      }

      if (items.length === 0) {
        return res.status(404).json({ error: 'Tidak ada data untuk dihapus' });
      }

      if (items.some((item) => item.barter_id)) {
        return res.status(400).json({
          error: 'Data ini berasal dari Barter. Hapus lewat menu Sales → Barter.',
        });
      }

      // Process deletions sequentially to avoid race conditions
      let processed = 0;
      let errors = 0;
      const processItem = (index) => {
        if (index >= items.length) {
          // All items processed
          if (errors > 0) {
            return res.status(500).json({ error: `Error menghapus ${errors} dari ${items.length} data` });
          }
          reconcileSupplierDpRecords(decodedSupplier, (dpErr) => {
            if (dpErr) {
              console.error('Warning: Error reconciling supplier DP after bulk delete:', dpErr);
            }
            return res.json({
              message: `${items.length} data berhasil dihapus`,
              deleted: items.length,
            });
          });
          return;
        }

        const item = items[index];
        const isReturn = item.is_return_goods === 1 || item.is_return_goods === true;

        // Remove from stock management first, then delete
        removeStockFromIncomingStock(item.goods_name, item.weight, item.arrival_date, isReturn, (syncErr) => {
          if (syncErr) {
            console.error(`Warning: Error removing stock for ${item.goods_name}:`, syncErr);
            // Continue with deletion even if stock removal fails
          }

          // Delete the incoming stock item
          db.run('DELETE FROM incoming_stock WHERE id = ?', [item.id], function(deleteErr) {
            if (deleteErr) {
              errors++;
              console.error(`Error deleting incoming stock ID ${item.id}:`, deleteErr);
            } else {
              console.log(`Deleted incoming stock ID ${item.id} for ${item.goods_name}`);
            }

            processed++;
            // Process next item
            processItem(index + 1);
          });
        });
      };

      // Start processing from first item
      processItem(0);
    }
  );
});

// Get next nota order number for a date
router.get('/next-nota-order/:date', (req, res) => {
  const { date } = req.params;
  
  // Count how many distinct suppliers have created notas on this date
  // Each supplier's first nota on the date counts as one order number
  db.get(
    `SELECT COUNT(*) as next_order
     FROM (
       SELECT supplier_name, MIN(created_at) as first_created_at
       FROM incoming_stock
       WHERE arrival_date = ? AND is_return_goods = 0
       GROUP BY supplier_name
     ) as supplier_notas`,
    [date],
    (err, result) => {
      if (err) {
        return res.status(500).json({ error: 'Error menghitung nomor nota' });
      }
      
      const nextOrder = (result.next_order || 0) + 1;
      res.json({ nextOrder });
    }
  );
});

// Print nota pembelian
router.get('/print-nota', (req, res) => {
  const { date, supplier } = req.query;
  
  if (!date || !supplier) {
    return res.status(400).json({ error: 'Date dan supplier diperlukan' });
  }
  
  db.all(
    `SELECT i.* 
     FROM incoming_stock i 
     WHERE i.arrival_date = ? AND i.supplier_name = ? AND i.is_return_goods = 0
     ORDER BY CASE WHEN COALESCE(i.return_type, '') = 'supplier' THEN 1 ELSE 0 END, i.created_at`,
    [date, supplier],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data' });
      }
      
      if (rows.length === 0) {
        return res.status(404).json({ error: 'Data tidak ditemukan' });
      }

      const codeHint = extractSupplierCodeFromItemCode(rows[0].code);
      const addressOverride = String(req.query.supplier_address || req.query.address || '').trim();

      lookupSupplierAddress(supplier, codeHint, (lookupErr, lookedUpAddress) => {
        const supplierAddress = lookedUpAddress || addressOverride;
      
      const regularRows = rows.filter((row) => row.return_type !== 'supplier');
      const supplierReturnRows = rows.filter((row) => row.return_type === 'supplier');

      // Calculate totals (hanya barang baru)
      let totalBal = 0;
      let totalKg = 0;
      let totalAmount = 0;
      
      const regularItems = regularRows.map((row) => {
        totalBal += toNumber(row.jumlah_karung);
        totalKg += toNumber(row.weight);
        totalAmount += toNumber(row.total_price);
        
        return {
          goods_name: row.goods_name,
          bal: toNumber(row.jumlah_karung),
          kg: toNumber(row.weight),
          potongan: toNumber(row.potongan_persen),
          price: toNumber(row.price_per_kg),
          total: toNumber(row.total_price),
          is_supplier_return: false
        };
      });

      const supplierReturnItems = supplierReturnRows.map((row) => ({
        goods_name: formatSupplierReturnNotaName(row.goods_name, row.jumlah_karung, row.return_reason),
        bal: 0,
        kg: 0,
        potongan: 0,
        price: 0,
        total: 0,
        is_supplier_return: true
      }));

      const items = [...regularItems, ...supplierReturnItems];
      const firstRow = regularRows[0] || rows[0];
      const dpAwalFromRows = rows.reduce((m, r) => Math.max(m, Number(r.dp_awal) || 0), 0);
      const sisaDpFromRows = rows.reduce((m, r) => Math.max(m, Number(r.sisa_dp) || 0), 0);
      const ongkos_lines = buildOngkosLines({
        ongkos_mode: firstRow.ongkos_mode,
        ongkos_harga_tonase: firstRow.ongkos_harga_tonase,
        ongkos_harga_non_tonase: firstRow.ongkos_harga_non_tonase,
        ongkos_keterangan: firstRow.ongkos_keterangan,
        ongkos_keterangan_non_tonase: firstRow.ongkos_keterangan_non_tonase,
        total_berat: firstRow.ongkos_total_berat,
        ongkos_ditanggung: firstRow.ongkos_ditanggung,
        ongkos_ditanggung_tonase: firstRow.ongkos_ditanggung_tonase,
        ongkos_ditanggung_non_tonase: firstRow.ongkos_ditanggung_non_tonase
      });

      resolveDpFieldsForSupplier(supplier, dpAwalFromRows, sisaDpFromRows, (dpErr, dpFields) => {
        if (dpErr) {
          console.error('Error resolving DP for nota:', dpErr);
        }
        const dpAwal = dpFields?.dp_awal ?? dpAwalFromRows;
        const sisaDp = dpFields?.sisa_dp ?? sisaDpFromRows;
        // Transfer: total - (DP - sisa) - ongkos supplier + ongkos perusahaan
        const finalTransfer = calculateNotaTransfer(totalAmount, dpAwal, sisaDp, ongkos_lines);

      const renderNotaHTML = (notaOrder) => {
        const html = buildNotaPembelianHtml({
          supplier_name: supplier,
          supplier_address: supplierAddress,
          date,
          notaOrder,
          items: items.map((item) => ({
            goods_name: item.goods_name,
            bal: item.bal,
            kg: item.kg,
            potongan: item.potongan,
            price: item.price,
            total: item.total,
            is_supplier_return: item.is_supplier_return
          })),
          total_bal: totalBal,
          total_kg: totalKg,
          total_amount: totalAmount,
          ongkos_lines,
          dp_awal: dpAwal,
          sisa_dp: sisaDp,
          final_payment: finalTransfer
        });

        res.send(html);
      };
      
      // Get the order number based on when this supplier's first nota was created on this date
      // Use the same logic as /next-nota-order: count distinct suppliers and find this supplier's position
      // First, get this supplier's earliest created_at
      db.get(
        `SELECT MIN(created_at) as supplier_first_created
         FROM incoming_stock
         WHERE arrival_date = ? 
         AND supplier_name = ? 
         AND is_return_goods = 0`,
        [date, supplier],
        (supplierErr, supplierResult) => {
          if (supplierErr || !supplierResult || !supplierResult.supplier_first_created) {
            console.error('Error getting supplier first created:', supplierErr);
            renderNotaHTML(1);
            return;
          }
          
          const supplierFirstCreated = supplierResult.supplier_first_created;
          
          // Count how many suppliers have their first nota created before or at the same time as this supplier
          // This gives us the sequential order number
          db.get(
            `SELECT COUNT(*) as nota_order
             FROM (
               SELECT supplier_name, MIN(created_at) as first_created_at
               FROM incoming_stock
               WHERE arrival_date = ? AND is_return_goods = 0
               GROUP BY supplier_name
             ) as supplier_notas
             WHERE first_created_at <= ?`,
            [date, supplierFirstCreated],
            (countErr, countResult) => {
              if (countErr) {
                console.error('Error counting nota order:', countErr);
                renderNotaHTML(1);
                return;
              }
              
              // The count gives us how many suppliers (including this one) have created notas up to this point
              // So this is already the correct order number (1st, 2nd, 3rd, etc.)
              const notaOrder = countResult.nota_order || 1;
              
              // Ensure notaOrder is between 1 and 99
              const finalOrder = Math.max(1, Math.min(99, notaOrder));
              
              console.log(`[PRINT-NOTA] Supplier: ${supplier}, Date: ${date}, First Created: ${supplierFirstCreated}, Order: ${finalOrder}`);
              renderNotaHTML(finalOrder);
            }
          );
        }
      );
      });
      });
    }
  );
});

// Rekap pembelian spreadsheet data
const fetchRekapPembelianData = (month, year, callback) => {
  // Use date range (works on both SQLite and MySQL; avoid SQLite-only strftime)
  const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
  const nextMonth = month === 12
    ? `${year + 1}-01-01`
    : `${year}-${String(month + 1).padStart(2, '0')}-01`;

  db.all(
    `SELECT i.*, u.username as created_by_name
     FROM incoming_stock i
     LEFT JOIN users u ON i.created_by = u.id
     WHERE i.arrival_date >= ? AND i.arrival_date < ?
     ORDER BY i.arrival_date ASC, i.supplier_name ASC, i.is_return_goods ASC, i.created_at ASC`,
    [monthStart, nextMonth],
    (err, rows) => {
      if (err) {
        return callback(err);
      }

      const formattedRows = (rows || []).map((row) => ({
        ...row,
        is_return_goods: row.is_return_goods === 1 || row.is_return_goods === true
      }));

      callback(null, buildRekapPembelian(formattedRows, month, year));
    }
  );
};

router.get('/rekap-pembelian', (req, res) => {
  const month = Number(req.query.month);
  const year = Number(req.query.year);

  if (!month || !year || month < 1 || month > 12) {
    return res.status(400).json({ error: 'Bulan dan tahun diperlukan' });
  }

  fetchRekapPembelianData(month, year, (err, data) => {
    if (err) {
      console.error('Error fetching rekap pembelian:', err);
      return res.status(500).json({ error: 'Error mengambil rekap pembelian' });
    }
    res.json(data);
  });
});

router.get('/rekap-pembelian/pdf', (req, res) => {
  const month = Number(req.query.month);
  const year = Number(req.query.year);

  if (!month || !year || month < 1 || month > 12) {
    return res.status(400).json({ error: 'Bulan dan tahun diperlukan' });
  }

  fetchRekapPembelianData(month, year, (err, data) => {
    if (err) {
      console.error('Error exporting rekap pembelian pdf:', err);
      return res.status(500).json({ error: 'Error membuat file rekap pembelian' });
    }

    try {
      const buffer = buildRekapPembelianPdfBuffer(data);
      const monthLabel = String(month).padStart(2, '0');
      const filename = `rekap-pembelian-${year}-${monthLabel}.pdf`;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (pdfErr) {
      console.error('Error building rekap pembelian pdf:', pdfErr);
      return res.status(500).json({ error: 'Error membuat file PDF rekap pembelian' });
    }
  });
});

// Rekap Stok (HTML untuk diekspor sebagai PNG di frontend)
router.get('/rekap-stok', (req, res) => {
  const month = Number(req.query.month);
  const year = Number(req.query.year);

  if (!month || !year || month < 1 || month > 12) {
    return res.status(400).json({ error: 'Bulan dan tahun diperlukan' });
  }

  const nextMonth = month === 12
    ? `${year + 1}-01-01`
    : `${year}-${String(month + 1).padStart(2, '0')}-01`;

  db.all(
    `SELECT goods_name, weight, total_price, arrival_date, is_return_goods, return_type
     FROM incoming_stock
     WHERE arrival_date < ?
       AND COALESCE(return_type, '') != 'supplier'`,
    [nextMonth],
    (err, incomingRows) => {
      if (err) {
        console.error('Error fetching incoming stock for rekap stok:', err);
        return res.status(500).json({ error: 'Error mengambil data stok masuk' });
      }

      db.all(
        `SELECT product_name, weight, departure_date
         FROM outgoing_stock
         WHERE departure_date < ?`,
        [nextMonth],
        (outErr, outgoingRows) => {
          if (outErr) {
            console.error('Error fetching outgoing stock for rekap stok:', outErr);
            return res.status(500).json({ error: 'Error mengambil data stok keluar' });
          }

          try {
            const data = buildRekapStokData(incomingRows || [], outgoingRows || [], month, year);
            const html = buildRekapStokHtml(data);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.send(html);
          } catch (buildErr) {
            console.error('Error building rekap stok:', buildErr);
            return res.status(500).json({ error: 'Error membuat rekap stok' });
          }
        }
      );
    }
  );
});

// One-time migration: restore incoming weights mutated by legacy potong-stok
runIncomingWeightRestoreMigration(
  restoreIncomingWeightsFromOutgoing,
  recalculateStock,
  () => {}
);

module.exports = router;

