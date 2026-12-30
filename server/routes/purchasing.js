const express = require('express');
const db = require('../database/db');
const { authenticateToken, checkRole } = require('../middleware/auth');

const router = express.Router();

const { parseLocalDate, formatDateId } = require('../utils/dateUtils');
const { buildNotaPembelianHtml, buildOngkosLines, calculateNotaTransfer, formatSupplierReturnNotaName, stringifyOngkosExtra } = require('../utils/notaPembelianHtml');
const { buildRekapPembelian } = require('../utils/rekapPembelian');
const { buildRekapPembelianPdfBuffer } = require('../utils/rekapPembelianPdf');
const { buildRekapStokData, buildRekapStokHtml } = require('../utils/rekapStokHtml');
const { restoreIncomingWeightsFromOutgoing, fetchLotsWithRemainingForProduct, stringifyLotCuts } = require('../utils/stockAvailability');
const { runIncomingWeightRestoreMigration, clearMigration, MIGRATION_ID } = require('../utils/incomingWeightRestoreMigration');
const { extractSupplierCodeFromItemCode, lookupSupplierAddress, resolveSupplierCanonicalName, normalizeSupplierCode: normalizeLookupSupplierCode, rowMatchesSupplierCode } = require('../utils/supplierLookup');
const { toNumber, parseThousandsNumber, normalizeIncomingStockRow } = require('../utils/numberFormat');
const accountingPost = require('../utils/accountingPost');
const {
  ensureProductTypesTable,
  listProductTypes,
  isDuplicateError
} = require('../utils/productTypes');
const {
  ensureFactoryReturnTypesTable,
  listFactoryReturnTypes
} = require('../utils/factoryReturnTypes');
const {
  checkSupplierCodeAvailable,
  duplicateSupplierErrorMessage,
  normalizeSupplierCode,
} = require('../utils/supplierMaster');
const {
  DEFAULT_INTERVAL_DAYS,
  ensureSupplierReminderTables,
  parseDateOnly,
  daysBetween,
  todayLocal,
} = require('../utils/supplierReminder');
const { ensureGelondongStockTable } = require('../utils/gelondongStock');
const { publicDbError } = require('../utils/dbError');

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

  const newCode = normalizeSupplierCode(supplier_code);
  if (!newCode) {
    return res.status(400).json({ error: 'Kode supplier wajib diisi' });
  }

  checkSupplierCodeAvailable(newCode, null, (checkErr, taken, takenRow) => {
    if (checkErr) {
      console.error('Error checking supplier code:', checkErr);
      return res.status(500).json({ error: 'Error menambah supplier' });
    }
    if (taken) {
      return res.status(400).json({
        error: `Kode "${newCode}" sudah dipakai${takenRow?.supplier_name ? ` (${takenRow.supplier_name})` : ''}`,
      });
    }

    db.run(
      `INSERT INTO suppliers (supplier_name, supplier_code, phone, address, account_owner, bank_name, account_number, information, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(supplier_name).trim(),
        newCode,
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
            return res.status(400).json({ error: duplicateSupplierErrorMessage(err) });
          }
          console.error('Error adding supplier:', err);
          return res.status(500).json({ error: 'Error menambah supplier' });
        }
        res.json({ message: 'Supplier berhasil ditambahkan', id: this.lastID });
      }
    );
  });
});

const rewriteStockItemCode = (oldItemCode, oldSupplierCode, newSupplierCode, arrivalDate) => {
  const code = String(oldItemCode || '').trim();
  const oldBase = String(oldSupplierCode || '').trim();
  const newBase = String(newSupplierCode || '').trim();
  if (!newBase) return code;

  const upperCode = code.toUpperCase();
  const upperOld = oldBase.toUpperCase();

  if (oldBase && (upperCode === upperOld || upperCode.startsWith(`${upperOld}-`))) {
    const suffix = code.slice(oldBase.length); // '' or '-DD...'
    if (suffix) return `${newBase}${suffix}`;
    const day = String(arrivalDate || '').slice(8, 10);
    return day ? `${newBase}-${day}` : newBase;
  }

  // Kode lama tanpa prefix yang cocok: bangun ulang dari tanggal masuk
  const day = String(arrivalDate || '').slice(8, 10);
  return day ? `${newBase}-${day}` : newBase;
};

const rewriteOutgoingSupplierCodes = (value, oldSupplierCode, newSupplierCode) => {
  const oldBase = String(oldSupplierCode || '').trim();
  const newBase = String(newSupplierCode || '').trim();
  if (!oldBase || !newBase || oldBase.toUpperCase() === newBase.toUpperCase()) {
    return String(value || '');
  }

  return String(value || '')
    .split(',')
    .map((part) => {
      const trimmed = part.trim();
      if (!trimmed) return '';
      const upper = trimmed.toUpperCase();
      const upperOld = oldBase.toUpperCase();
      if (upper === upperOld || upper.startsWith(`${upperOld}-`)) {
        return `${newBase}${trimmed.slice(oldBase.length)}`;
      }
      return trimmed;
    })
    .filter(Boolean)
    .join(',');
};

// Update supplier
router.put('/suppliers/:id', (req, res) => {
  const { id } = req.params;
  const { supplier_name, supplier_code, phone, address, account_owner, bank_name, account_number, information } = req.body;

  if (!supplier_name || !String(supplier_name).trim()) {
    return res.status(400).json({ error: 'Nama supplier wajib diisi' });
  }

  const newName = String(supplier_name).trim();
  const newCode = normalizeSupplierCode(supplier_code);
  if (!newCode) {
    return res.status(400).json({ error: 'Kode supplier wajib diisi' });
  }

  checkSupplierCodeAvailable(newCode, id, (checkErr, taken, takenRow) => {
    if (checkErr) {
      console.error('Error checking supplier code:', checkErr);
      return res.status(500).json({ error: 'Error mengupdate supplier' });
    }
    if (taken) {
      return res.status(400).json({
        error: `Kode "${newCode}" sudah dipakai${takenRow?.supplier_name ? ` (${takenRow.supplier_name})` : ''}`,
      });
    }

  db.get('SELECT * FROM suppliers WHERE id = ?', [id], (findErr, oldSupplier) => {
    if (findErr) {
      console.error('Error fetching supplier before update:', findErr);
      return res.status(500).json({ error: 'Error mengupdate supplier' });
    }
    if (!oldSupplier) {
      return res.status(404).json({ error: 'Supplier tidak ditemukan' });
    }

    const oldName = String(oldSupplier.supplier_name || '').trim();
    const oldCode = String(oldSupplier.supplier_code || '').trim();

    db.run(
      `UPDATE suppliers
       SET supplier_name = ?, supplier_code = ?, phone = ?, address = ?, account_owner = ?, bank_name = ?, account_number = ?, information = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        newName,
        newCode,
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
            return res.status(400).json({ error: duplicateSupplierErrorMessage(err) });
          }
          console.error('Error updating supplier:', err);
          return res.status(500).json({ error: 'Error mengupdate supplier' });
        }
        if (this.changes === 0) {
          return res.status(404).json({ error: 'Supplier tidak ditemukan' });
        }

        const nameChanged = oldName.toUpperCase() !== newName.toUpperCase();
        const codeChanged = oldCode.toUpperCase() !== String(newCode || '').toUpperCase();

        // Tanpa kode lama: jangan cascade ke stok berdasarkan nama saja
        // (bisa ada beberapa supplier dengan nama sama, mis. beberapa "EKO").
        if (!oldCode) {
          return res.json({ message: 'Supplier berhasil diupdate' });
        }

        if (!codeChanged && !nameChanged) {
          return res.json({ message: 'Supplier berhasil diupdate' });
        }

        if (!newCode && !nameChanged) {
          return res.json({ message: 'Supplier berhasil diupdate' });
        }

        db.all(
          `SELECT id, code, arrival_date, supplier_name
           FROM incoming_stock
           WHERE TRIM(supplier_name) = TRIM(?)
              OR LOWER(TRIM(supplier_name)) = LOWER(TRIM(?))
              OR TRIM(supplier_name) = TRIM(?)
              OR LOWER(TRIM(supplier_name)) = LOWER(TRIM(?))`,
          [oldName, oldName, newName, newName],
          (inErr, incomingRowsRaw) => {
            if (inErr) {
              console.error('Error cascading supplier to incoming_stock:', inErr);
              return res.json({
                message: 'Supplier berhasil diupdate, tetapi gagal memperbarui kode di stok masuk',
              });
            }

            // Hanya stok milik kode supplier ini (jangan sentuh EKO lain).
            const incomingRows = (incomingRowsRaw || []).filter((row) => {
              const codeBase = extractSupplierCodeFromItemCode(row.code);
              return codeBase.toUpperCase() === oldCode.toUpperCase();
            });

            const updateIncomingNext = (index) => {
              if (index >= (incomingRows || []).length) {
                if (!codeChanged || !newCode) {
                  return res.json({
                    message: 'Supplier berhasil diupdate. Kode di Catat Barang Keluar ikut diperbarui.',
                  });
                }

                db.all(
                  `SELECT id, supplier_code FROM outgoing_stock
                   WHERE supplier_code IS NOT NULL AND TRIM(supplier_code) <> ''`,
                  [],
                  (outErr, outgoingRows) => {
                    if (outErr) {
                      console.error('Error cascading supplier to outgoing_stock:', outErr);
                      return res.json({
                        message: 'Supplier berhasil diupdate (kode stok masuk sudah diperbarui)',
                      });
                    }

                    const updateOutgoingNext = (outIndex) => {
                      if (outIndex >= (outgoingRows || []).length) {
                        return res.json({
                          message: 'Supplier berhasil diupdate. Kode di Catat Barang Keluar ikut diperbarui.',
                        });
                      }

                      const row = outgoingRows[outIndex];
                      const nextCodes = rewriteOutgoingSupplierCodes(row.supplier_code, oldCode, newCode);
                      if (nextCodes === String(row.supplier_code || '')) {
                        return updateOutgoingNext(outIndex + 1);
                      }

                      db.run(
                        'UPDATE outgoing_stock SET supplier_code = ? WHERE id = ?',
                        [nextCodes, row.id],
                        (updOutErr) => {
                          if (updOutErr) {
                            console.error('Error updating outgoing supplier_code:', updOutErr);
                          }
                          updateOutgoingNext(outIndex + 1);
                        }
                      );
                    };

                    updateOutgoingNext(0);
                  }
                );
                return;
              }

              const row = incomingRows[index];
              const nextCode = newCode
                ? rewriteStockItemCode(row.code, oldCode, newCode, row.arrival_date)
                : String(row.code || '');
              const nextName = nameChanged ? newName : String(row.supplier_name || oldName);

              if (nextCode === String(row.code || '') && nextName === String(row.supplier_name || '')) {
                return updateIncomingNext(index + 1);
              }

              db.run(
                'UPDATE incoming_stock SET code = ?, supplier_name = ? WHERE id = ?',
                [nextCode, nextName, row.id],
                (updErr) => {
                  if (updErr) {
                    console.error('Error updating incoming stock code:', updErr);
                  }
                  updateIncomingNext(index + 1);
                }
              );
            };

            updateIncomingNext(0);
          }
        );
      }
    );
  });
  });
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
// Reminder Supplier (kirim barang lagi)
// =========================

router.get('/supplier-reminders', (req, res) => {
  ensureSupplierReminderTables((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel reminder supplier belum siap' });
    }

    db.get(
      'SELECT default_interval_days FROM supplier_reminder_config WHERE id = 1',
      [],
      (cfgErr, cfgRow) => {
        if (cfgErr) {
          console.error('Error reading reminder config:', cfgErr);
          return res.status(500).json({ error: 'Gagal membaca pengaturan reminder' });
        }

        const defaultInterval = Math.max(
          1,
          parseInt(cfgRow?.default_interval_days, 10) || DEFAULT_INTERVAL_DAYS
        );

        db.all(
          `SELECT
             s.id AS supplier_id,
             s.supplier_name,
             s.supplier_code,
             s.phone,
             s.address,
             r.interval_days AS custom_interval_days,
             COALESCE(r.enabled, 1) AS enabled,
             r.notes,
             (
               SELECT MAX(i.arrival_date)
               FROM incoming_stock i
               WHERE COALESCE(i.is_return_goods, 0) = 0
                 AND UPPER(TRIM(i.supplier_name)) = UPPER(TRIM(s.supplier_name))
             ) AS last_arrival_date
           FROM suppliers s
           LEFT JOIN supplier_reminder r ON r.supplier_id = s.id
           ORDER BY s.supplier_name ASC`,
          [],
          (listErr, rows) => {
            if (listErr) {
              console.error('Error fetching supplier reminders:', listErr);
              return res.status(500).json({ error: 'Gagal mengambil reminder supplier' });
            }

            const today = todayLocal();
            const data = (rows || []).map((row) => {
              const enabled = Number(row.enabled) !== 0;
              const intervalDays = Math.max(
                1,
                parseInt(row.custom_interval_days, 10) || defaultInterval
              );
              const lastArrival = parseDateOnly(row.last_arrival_date);
              const daysSince =
                lastArrival == null ? null : Math.max(0, daysBetween(lastArrival, today) || 0);
              const overdueDays =
                daysSince == null ? null : Math.max(0, daysSince - intervalDays);

              let status = 'ok';
              if (!enabled) status = 'disabled';
              else if (lastArrival == null) status = 'never';
              else if (daysSince >= intervalDays) status = 'overdue';
              else if (daysSince >= Math.max(1, intervalDays - 2)) status = 'due_soon';

              return {
                supplier_id: row.supplier_id,
                supplier_name: row.supplier_name,
                supplier_code: row.supplier_code,
                phone: row.phone,
                address: row.address,
                enabled,
                notes: row.notes || '',
                custom_interval_days:
                  row.custom_interval_days == null || row.custom_interval_days === ''
                    ? null
                    : Math.max(1, parseInt(row.custom_interval_days, 10) || intervalDays),
                interval_days: intervalDays,
                last_arrival_date: row.last_arrival_date
                  ? String(row.last_arrival_date).slice(0, 10)
                  : null,
                days_since: daysSince,
                overdue_days: overdueDays,
                status,
                sort_key: daysSince == null ? Number.POSITIVE_INFINITY : daysSince,
              };
            });

            data.sort((a, b) => {
              // Nonaktif ke bawah
              if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
              // Lama tidak kirim → atas; baru kirim → bawah
              if (b.sort_key !== a.sort_key) return b.sort_key - a.sort_key;
              return String(a.supplier_name || '').localeCompare(String(b.supplier_name || ''), 'id');
            });

            const summary = {
              total: data.length,
              overdue: data.filter((d) => d.status === 'overdue' || d.status === 'never').length,
              due_soon: data.filter((d) => d.status === 'due_soon').length,
              ok: data.filter((d) => d.status === 'ok').length,
              disabled: data.filter((d) => d.status === 'disabled').length,
            };

            res.json({
              default_interval_days: defaultInterval,
              summary,
              data,
            });
          }
        );
      }
    );
  });
});

router.put('/supplier-reminders/config', (req, res) => {
  ensureSupplierReminderTables((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel reminder supplier belum siap' });
    }

    const days = Math.max(1, parseInt(req.body?.default_interval_days, 10) || 0);
    if (!days) {
      return res.status(400).json({ error: 'Interval hari wajib diisi (minimal 1)' });
    }

    db.run(
      `UPDATE supplier_reminder_config
       SET default_interval_days = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = 1`,
      [days],
      function (updErr) {
        if (updErr) {
          console.error('Error updating reminder config:', updErr);
          return res.status(500).json({ error: 'Gagal menyimpan interval default' });
        }
        if (this.changes === 0) {
          db.run(
            `INSERT INTO supplier_reminder_config (id, default_interval_days) VALUES (1, ?)`,
            [days],
            (insErr) => {
              if (insErr) {
                return res.status(500).json({ error: 'Gagal menyimpan interval default' });
              }
              res.json({ message: 'Interval default disimpan', default_interval_days: days });
            }
          );
          return;
        }
        res.json({ message: 'Interval default disimpan', default_interval_days: days });
      }
    );
  });
});

router.put('/supplier-reminders/:supplierId', (req, res) => {
  ensureSupplierReminderTables((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel reminder supplier belum siap' });
    }

    const supplierId = parseInt(req.params.supplierId, 10);
    if (!supplierId) {
      return res.status(400).json({ error: 'Supplier tidak valid' });
    }

    db.get('SELECT id FROM suppliers WHERE id = ?', [supplierId], (findErr, supplier) => {
      if (findErr) {
        return res.status(500).json({ error: 'Gagal memeriksa supplier' });
      }
      if (!supplier) {
        return res.status(404).json({ error: 'Supplier tidak ditemukan' });
      }

      const enabled =
        req.body?.enabled === undefined || req.body?.enabled === null
          ? 1
          : req.body.enabled === false || req.body.enabled === 0 || req.body.enabled === '0'
            ? 0
            : 1;

      let intervalDays = null;
      if (
        req.body?.interval_days !== undefined &&
        req.body?.interval_days !== null &&
        String(req.body.interval_days).trim() !== ''
      ) {
        intervalDays = Math.max(1, parseInt(req.body.interval_days, 10) || 0);
        if (!intervalDays) {
          return res.status(400).json({ error: 'Interval hari minimal 1' });
        }
      }

      const useDefault = Boolean(req.body?.use_default_interval);
      if (useDefault) intervalDays = null;

      const notes =
        req.body?.notes === undefined || req.body?.notes === null
          ? null
          : String(req.body.notes).trim() || null;

      db.get(
        'SELECT supplier_id FROM supplier_reminder WHERE supplier_id = ?',
        [supplierId],
        (getErr, existing) => {
          if (getErr) {
            return res.status(500).json({ error: 'Gagal membaca reminder' });
          }

          const finishSave = (saveErr) => {
            if (saveErr) {
              console.error('Error saving supplier reminder:', saveErr);
              return res.status(500).json({ error: 'Gagal menyimpan reminder supplier' });
            }
            res.json({ message: 'Reminder supplier disimpan' });
          };

          if (existing) {
            // Preserve notes/interval if not provided
            db.get(
              'SELECT * FROM supplier_reminder WHERE supplier_id = ?',
              [supplierId],
              (curErr, cur) => {
                if (curErr) return finishSave(curErr);
                const nextInterval = useDefault
                  ? null
                  : intervalDays != null
                    ? intervalDays
                    : cur.interval_days;
                const nextNotes = notes !== null || req.body?.notes !== undefined ? notes : cur.notes;
                const nextEnabled =
                  req.body?.enabled === undefined || req.body?.enabled === null
                    ? cur.enabled
                    : enabled;
                db.run(
                  `UPDATE supplier_reminder
                   SET interval_days = ?, enabled = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
                   WHERE supplier_id = ?`,
                  [nextInterval, nextEnabled, nextNotes, supplierId],
                  finishSave
                );
              }
            );
          } else {
            db.run(
              `INSERT INTO supplier_reminder (supplier_id, interval_days, enabled, notes)
               VALUES (?, ?, ?, ?)`,
              [supplierId, intervalDays, enabled, notes],
              finishSave
            );
          }
        }
      );
    });
  });
});

// =========================
// Supplier DP (Down Payment)
// =========================

const incomingDpUsageSelect = (nameFilter) => `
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
  ${nameFilter}
  GROUP BY arrival_date
`;

const gelondongDpUsageSelect = (nameFilter) => `
  SELECT arrival_date,
    CASE
      WHEN (MAX(COALESCE(dp_awal, 0)) - MAX(COALESCE(sisa_dp, 0))) > 0
      THEN MAX(COALESCE(dp_awal, 0)) - MAX(COALESCE(sisa_dp, 0))
      WHEN MAX(COALESCE(dp_awal, 0)) > 0
        AND SUM(COALESCE(buy_total, 0)) > 0
      THEN LEAST(MAX(COALESCE(dp_awal, 0)), SUM(COALESCE(buy_total, 0)))
      ELSE 0
    END as used
  FROM gelondong_stock
  ${nameFilter}
  GROUP BY arrival_date
`;

const jasaGilingDpUsageSelect = (nameFilter) => `
  SELECT COALESCE(milled_date, departure_date) AS arrival_date,
    CASE
      WHEN (MAX(COALESCE(jasa_dp_awal, 0)) - MAX(COALESCE(jasa_sisa_dp, 0))) > 0
      THEN MAX(COALESCE(jasa_dp_awal, 0)) - MAX(COALESCE(jasa_sisa_dp, 0))
      WHEN MAX(COALESCE(jasa_dp_awal, 0)) > 0
        AND SUM(COALESCE(ongkos_giling_total, 0)) > 0
      THEN LEAST(MAX(COALESCE(jasa_dp_awal, 0)), SUM(COALESCE(ongkos_giling_total, 0)))
      ELSE 0
    END as used
  FROM gelondong_stock
  ${nameFilter}
  GROUP BY COALESCE(milled_date, departure_date)
`;

const dpCodePrefixExpr = () =>
  db.adapterInfo?.type === 'mysql'
    ? "UPPER(TRIM(SUBSTRING_INDEX(COALESCE(code, ''), '-', 1)))"
    : `UPPER(TRIM(CASE WHEN INSTR(COALESCE(code, ''), '-') > 0 THEN SUBSTR(code, 1, INSTR(code, '-') - 1) ELSE COALESCE(code, '') END))`;

const normalizeDpPartyKind = (value) => {
  const kind = String(value || '').trim().toLowerCase();
  if (kind === 'gelondong' || kind === 'jasa') return kind;
  return 'supplier';
};

const normalizeDpSupplierCode = (value) => String(value || '').trim().toUpperCase();

const dpIdentityKey = (name, kind, code) =>
  `${normalizeDpPartyKind(kind)}::${normalizeDpSupplierCode(code)}::${String(name || '').trim()}`;

let supplierDpPartyKindReady = false;
let supplierDpPartyKindWaiters = [];

const ensureSupplierDpPartyKind = (callback) => {
  if (supplierDpPartyKindReady) {
    return callback();
  }
  if (supplierDpPartyKindWaiters.length) {
    supplierDpPartyKindWaiters.push(callback);
    return;
  }
  supplierDpPartyKindWaiters.push(callback);

  const finishEnsure = () => {
    supplierDpPartyKindReady = true;
    const waiters = supplierDpPartyKindWaiters.splice(0);
    waiters.forEach((cb) => cb());
  };

  db.get('SELECT party_kind, supplier_code FROM supplier_dp LIMIT 1', [], (probeErr) => {
    if (!probeErr) {
      return finishEnsure();
    }

  const isMySql = db.adapterInfo?.type === 'mysql';
  const alters = isMySql
    ? [
        "ALTER TABLE supplier_dp ADD COLUMN party_kind VARCHAR(20) NOT NULL DEFAULT 'supplier'",
        "ALTER TABLE supplier_dp ADD COLUMN supplier_code VARCHAR(64) NULL",
      ]
    : [
        "ALTER TABLE supplier_dp ADD COLUMN party_kind TEXT NOT NULL DEFAULT 'supplier'",
        "ALTER TABLE supplier_dp ADD COLUMN supplier_code TEXT",
      ];

  const runAlter = (index, done) => {
    if (index >= alters.length) return done();
    db.run(alters[index], [], (alterErr) => {
      if (alterErr && !/duplicate column/i.test(String(alterErr.message || ''))) {
        console.error('Error altering supplier_dp:', alterErr);
      }
      runAlter(index + 1, done);
    });
  };

  const backfill = () => {
    db.run(
      `UPDATE supplier_dp
       SET party_kind = 'jasa'
       WHERE COALESCE(party_kind, 'supplier') = 'supplier'
         AND TRIM(supplier_name) IN (SELECT TRIM(name) FROM jasa_giling)
         AND TRIM(supplier_name) NOT IN (SELECT TRIM(supplier_name) FROM suppliers)`,
      [],
      () => {
        db.run(
          `UPDATE supplier_dp
           SET party_kind = 'gelondong'
           WHERE COALESCE(party_kind, 'supplier') = 'supplier'
             AND TRIM(supplier_name) IN (SELECT TRIM(name) FROM gelondong_suppliers)
             AND TRIM(supplier_name) NOT IN (SELECT TRIM(supplier_name) FROM suppliers)`,
          [],
          () => {
            db.all(
              `SELECT id, supplier_name FROM supplier_dp
               WHERE COALESCE(party_kind, 'supplier') = 'supplier'
                 AND TRIM(COALESCE(supplier_code, '')) = ''`,
              [],
              (dpErr, dpRows) => {
                if (dpErr || !dpRows || dpRows.length === 0) {
                  return finishEnsure();
                }
                db.all(
                  `SELECT supplier_name, supplier_code FROM suppliers`,
                  [],
                  (supErr, suppliers) => {
                    if (supErr) return finishEnsure();
                    const byName = new Map();
                    (suppliers || []).forEach((row) => {
                      const name = String(row.supplier_name || '').trim();
                      if (!name) return;
                      const list = byName.get(name) || [];
                      list.push(String(row.supplier_code || '').trim().toUpperCase());
                      byName.set(name, list);
                    });
                    let pending = dpRows.length;
                    dpRows.forEach((row) => {
                      const codes = byName.get(String(row.supplier_name || '').trim()) || [];
                      const unique = Array.from(new Set(codes.filter(Boolean)));
                      if (unique.length !== 1) {
                        pending -= 1;
                        if (pending <= 0) finishEnsure();
                        return;
                      }
                      db.run(
                        `UPDATE supplier_dp SET supplier_code = ? WHERE id = ?`,
                        [unique[0], row.id],
                        () => {
                          pending -= 1;
                          if (pending <= 0) finishEnsure();
                        }
                      );
                    });
                  }
                );
              }
            );
          }
        );
      }
    );
  };

    runAlter(0, () => ensureGelondongStockTable(() => backfill()));
  });
};

const parseDpIdentityArgs = (partyKind, supplierCode, callback) => {
  if (typeof partyKind === 'function') {
    return { kind: 'supplier', code: '', callback: partyKind };
  }
  if (typeof supplierCode === 'function') {
    return { kind: normalizeDpPartyKind(partyKind), code: '', callback: supplierCode };
  }
  return {
    kind: normalizeDpPartyKind(partyKind),
    code: normalizeDpSupplierCode(supplierCode),
    callback,
  };
};

const dpIdentityWhereSql = (alias = '') => {
  const col = alias ? `${alias}.` : '';
  return `${col}supplier_name = ?
    AND COALESCE(${col}party_kind, 'supplier') = ?
    AND UPPER(TRIM(COALESCE(${col}supplier_code, ''))) = ?`;
};

const dpIdentityParams = (supplierName, partyKind, supplierCode) => [
  String(supplierName || '').trim(),
  normalizeDpPartyKind(partyKind),
  normalizeDpSupplierCode(supplierCode),
];

const incomingUsageWhereSql = (supplierCode) => {
  const code = normalizeDpSupplierCode(supplierCode);
  if (code) {
    return `WHERE supplier_name = ? AND arrival_date >= ? AND ${dpCodePrefixExpr()} = ?`;
  }
  return 'WHERE supplier_name = ? AND arrival_date >= ?';
};

const incomingUsageParams = (supplierName, fromDate, supplierCode) => {
  const code = normalizeDpSupplierCode(supplierCode);
  return code ? [supplierName, fromDate, code] : [supplierName, fromDate];
};

const getSupplierDpUsageAfterDate = (supplierName, fromDate, partyKind, supplierCode, callback) => {
  const parsed = parseDpIdentityArgs(partyKind, supplierCode, callback);
  const kind = parsed.kind;
  const code = parsed.code;
  callback = parsed.callback;
  if (!fromDate) {
    return callback(null, 0);
  }

  const incomingSql = incomingDpUsageSelect(incomingUsageWhereSql(code));
  const gelondongSql = gelondongDpUsageSelect(
    `WHERE TRIM(COALESCE(supplier_gelas_name, '')) = ? AND arrival_date >= ?`
  );
  const jasaSql = jasaGilingDpUsageSelect(
    `WHERE TRIM(COALESCE(jasa_giling_name, '')) = ? AND COALESCE(milled_date, departure_date) >= ? AND status = 'milled'`
  );

  const runIncomingOnly = () => {
    db.get(
      `SELECT COALESCE(SUM(used), 0) as total_used FROM (${incomingSql}) AS usage_by_date`,
      incomingUsageParams(supplierName, fromDate, code),
      (err, row) => {
        if (err) return callback(err);
        callback(null, Number(row?.total_used) || 0);
      }
    );
  };

  if (kind === 'gelondong') {
    return ensureGelondongStockTable((readyErr) => {
      if (readyErr) return callback(null, 0);
      db.get(
        `SELECT COALESCE(SUM(used), 0) as total_used FROM (${gelondongSql}) AS usage_by_date`,
        [supplierName, fromDate],
        (err, row) => {
          if (err) return callback(err);
          callback(null, Number(row?.total_used) || 0);
        }
      );
    });
  }

  if (kind === 'jasa') {
    return ensureGelondongStockTable((readyErr) => {
      if (readyErr) return callback(null, 0);
      db.get(
        `SELECT COALESCE(SUM(used), 0) as total_used FROM (${jasaSql}) AS usage_by_date`,
        [supplierName, fromDate],
        (err, row) => {
          if (err) return callback(err);
          callback(null, Number(row?.total_used) || 0);
        }
      );
    });
  }

  runIncomingOnly();
};

const reconcileNotaDpRows = (supplierName, arrivalDate, callback) => {
  // Sisa DP dikelola manual dari form Stok Masuk
  callback(null);
};

const reconcileSupplierDpStatus = (supplierName, partyKind, supplierCode, callback) => {
  const parsed = parseDpIdentityArgs(partyKind, supplierCode, callback);
  const kind = parsed.kind;
  const code = parsed.code;
  callback = parsed.callback;
  getSupplierDpBalance(supplierName, kind, code, (err, balance) => {
    if (err) {
      return callback(err);
    }

    const isLunas = balance.latest_dp_amount > 0 && balance.remaining <= 0;
    const status = isLunas ? 'lunas' : 'aktif';
    const identity = dpIdentityParams(supplierName, kind, code);

    db.run(
      `UPDATE supplier_dp
       SET status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE ${dpIdentityWhereSql()}
         AND payment_date = (
           SELECT max_date FROM (
             SELECT MAX(payment_date) AS max_date
             FROM supplier_dp
             WHERE ${dpIdentityWhereSql()}
           ) latest
         )`,
      [status, ...identity, ...identity],
      callback
    );
  });
};

const reconcileSupplierDpRecords = (supplierName, partyKind, supplierCode, callback) => {
  const parsed = parseDpIdentityArgs(partyKind, supplierCode, callback);
  const kind = parsed.kind;
  const code = parsed.code;
  callback = parsed.callback;
  const incomingWhere = code
    ? `WHERE supplier_name = ? AND COALESCE(dp_awal, 0) > 0 AND ${dpCodePrefixExpr()} = ?`
    : `WHERE supplier_name = ? AND COALESCE(dp_awal, 0) > 0`;
  const incomingParams = code ? [supplierName, code] : [supplierName];
  db.all(
    `SELECT DISTINCT arrival_date
     FROM incoming_stock
     ${incomingWhere}`,
    incomingParams,
    (err, dates) => {
      if (err) {
        return callback(err);
      }

      if (!dates || dates.length === 0) {
        return reconcileSupplierDpStatus(supplierName, kind, code, callback);
      }

      let done = 0;
      dates.forEach((row) => {
        reconcileNotaDpRows(supplierName, row.arrival_date, () => {
          done += 1;
          if (done === dates.length) {
            reconcileSupplierDpStatus(supplierName, kind, code, callback);
          }
        });
      });
    }
  );
};

const reconcileSupplierDpAfterNota = (supplierName, arrivalDate, supplierCode, callback) => {
  if (typeof supplierCode === 'function') {
    callback = supplierCode;
    supplierCode = '';
  }
  const code = normalizeDpSupplierCode(supplierCode);
  reconcileNotaDpRows(supplierName, arrivalDate, (notaErr) => {
    if (notaErr) {
      return callback(notaErr);
    }
    reconcileSupplierDpStatus(supplierName, 'supplier', code, callback);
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
        db.all(
          `SELECT DISTINCT supplier_name,
                  COALESCE(party_kind, 'supplier') AS party_kind,
                  UPPER(TRIM(COALESCE(supplier_code, ''))) AS supplier_code
           FROM supplier_dp`,
          [],
          (supErr, suppliers) => {
          if (supErr) {
            return callback(supErr);
          }
          if (!suppliers || suppliers.length === 0) {
            return callback(null);
          }
          let done = 0;
          suppliers.forEach((row) => {
            reconcileSupplierDpStatus(row.supplier_name, row.party_kind, row.supplier_code, () => {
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

const getLatestDpBatch = (supplierName, partyKind, supplierCode, callback) => {
  const parsed = parseDpIdentityArgs(partyKind, supplierCode, callback);
  const kind = parsed.kind;
  const code = parsed.code;
  callback = parsed.callback;
  const identity = dpIdentityParams(supplierName, kind, code);
  db.get(
    `SELECT COALESCE(SUM(amount), 0) as latest_amount, MAX(payment_date) as latest_payment_date
     FROM supplier_dp
     WHERE ${dpIdentityWhereSql()}
       AND payment_date = (
         SELECT MAX(payment_date) FROM supplier_dp
         WHERE ${dpIdentityWhereSql()}
       )`,
    [...identity, ...identity],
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

const getSupplierDpBalance = (supplierName, partyKind, supplierCode, callback) => {
  const parsed = parseDpIdentityArgs(partyKind, supplierCode, callback);
  const kind = parsed.kind;
  const code = parsed.code;
  callback = parsed.callback;
  const identity = dpIdentityParams(supplierName, kind, code);
  db.get(
    `SELECT COALESCE(SUM(amount), 0) as total_credited
     FROM supplier_dp
     WHERE ${dpIdentityWhereSql()}`,
    identity,
    (creditErr, creditRow) => {
      if (creditErr) {
        return callback(creditErr);
      }

      getLatestDpBatch(supplierName, kind, code, (batchErr, batch) => {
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
             WHERE ${dpIdentityWhereSql()}
             ORDER BY payment_date DESC, created_at DESC
             LIMIT 1`,
            identity,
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

              getSupplierDpUsageAfterDate(supplierName, fallbackDate, kind, code, (usageErr, totalUsed) => {
                if (usageErr) {
                  return callback(usageErr);
                }
                finishBalance(fallbackAmount, fallbackDate, totalUsed);
              });
            },
          );
          return;
        }

        getSupplierDpUsageAfterDate(supplierName, batch.latest_payment_date, kind, code, (usageErr, totalUsed) => {
          if (usageErr) {
            return callback(usageErr);
          }

          finishBalance(latestAmount, batch.latest_payment_date, totalUsed);
        });
      });
    }
  );
};

const dpCodePrefixValue = (code) => {
  const value = String(code || '').trim();
  const idx = value.indexOf('-');
  return (idx >= 0 ? value.slice(0, idx) : value).toUpperCase();
};

const addUsageGroup = (map, key, date, dpValue, sisaValue, amountValue) => {
  const groupKey = `${key}::${date}`;
  const current = map.get(groupKey) || {
    key,
    date,
    maxDp: 0,
    maxSisa: 0,
    sumAmount: 0,
  };
  current.maxDp = Math.max(current.maxDp, Number(dpValue) || 0);
  current.maxSisa = Math.max(current.maxSisa, Number(sisaValue) || 0);
  current.sumAmount += Number(amountValue) || 0;
  map.set(groupKey, current);
};

const usageAfterDate = (groups, key, fromDate) => {
  if (!fromDate) return 0;
  let total = 0;
  groups.forEach((group) => {
    if (group.key !== key || String(group.date || '') < String(fromDate)) return;
    if (group.maxDp - group.maxSisa > 0) {
      total += group.maxDp - group.maxSisa;
    } else if (group.maxDp > 0 && group.sumAmount > 0) {
      total += Math.min(group.maxDp, group.sumAmount);
    }
  });
  return total;
};

const latestDpFromRows = (rows) => {
  let latestDate = null;
  (rows || []).forEach((row) => {
    const date = String(row.payment_date || '');
    if (!latestDate || date > latestDate) latestDate = date;
  });
  if (!latestDate) {
    return { latest_amount: 0, latest_payment_date: null };
  }
  const latestRows = (rows || []).filter((row) => String(row.payment_date || '') === latestDate);
  const latestAmount = latestRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  if (latestAmount > 0) {
    return { latest_amount: latestAmount, latest_payment_date: latestDate };
  }
  const fallback = [...(rows || [])].sort((a, b) => {
    const dateCmp = String(b.payment_date || '').localeCompare(String(a.payment_date || ''));
    if (dateCmp !== 0) return dateCmp;
    return String(b.created_at || '').localeCompare(String(a.created_at || ''));
  })[0];
  return {
    latest_amount: Number(fallback?.amount) || 0,
    latest_payment_date: fallback?.payment_date || null,
  };
};

const getAllSupplierDpBalances = (identities, listRows, callback) => {
  const prefixExpr = dpCodePrefixExpr();
  db.all(
    `SELECT TRIM(COALESCE(supplier_name, '')) AS supplier_name,
            ${prefixExpr} AS prefix,
            arrival_date,
            MAX(COALESCE(dp_awal, 0)) AS max_dp,
            MAX(COALESCE(sisa_dp, 0)) AS max_sisa,
            SUM(CASE WHEN COALESCE(is_return_goods, 0) = 0 THEN COALESCE(total_price, 0) ELSE 0 END) AS sum_amount
     FROM incoming_stock
     GROUP BY TRIM(COALESCE(supplier_name, '')), ${prefixExpr}, arrival_date`,
    [],
    (inErr, incomingRows) => {
      if (inErr) return callback(inErr);

      ensureGelondongStockTable(() => {
        db.all(
          `SELECT supplier_gelas_name, jasa_giling_name, arrival_date, milled_date, departure_date,
                  status, dp_awal, sisa_dp, buy_total, jasa_dp_awal, jasa_sisa_dp, ongkos_giling_total
           FROM gelondong_stock`,
          [],
          (gelErr, gelondongRows) => {
            if (gelErr) return callback(gelErr);

            try {
              const incomingGroups = new Map();
              (incomingRows || []).forEach((row) => {
                const name = String(row.supplier_name || '').trim();
                const prefix = String(row.prefix || '').trim().toUpperCase();
                const date = String(row.arrival_date || '');
                addUsageGroup(incomingGroups, `${name}::`, date, row.max_dp, row.max_sisa, row.sum_amount);
                if (prefix) {
                  addUsageGroup(incomingGroups, `${name}::${prefix}`, date, row.max_dp, row.max_sisa, row.sum_amount);
                }
              });

              const gelondongGroups = new Map();
              const jasaGroups = new Map();
              (gelondongRows || []).forEach((row) => {
                addUsageGroup(
                  gelondongGroups,
                  String(row.supplier_gelas_name || '').trim(),
                  String(row.arrival_date || ''),
                  row.dp_awal,
                  row.sisa_dp,
                  row.buy_total
                );
                if (String(row.status || '') === 'milled') {
                  addUsageGroup(
                    jasaGroups,
                    String(row.jasa_giling_name || '').trim(),
                    String(row.milled_date || row.departure_date || ''),
                    row.jasa_dp_awal,
                    row.jasa_sisa_dp,
                    row.ongkos_giling_total
                  );
                }
              });

              const rowsByIdentity = new Map();
              (listRows || []).forEach((row) => {
                const key = dpIdentityKey(row.supplier_name, row.party_kind, row.supplier_code);
                const bucket = rowsByIdentity.get(key) || [];
                bucket.push(row);
                rowsByIdentity.set(key, bucket);
              });

              const balances = new Map();
              (identities || []).forEach((item) => {
                const key = dpIdentityKey(item.supplier_name, item.party_kind, item.supplier_code);
                const rows = rowsByIdentity.get(key) || [];
                const totalCredited = rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
                const latest = latestDpFromRows(rows);
                const kind = normalizeDpPartyKind(item.party_kind);
                const code = normalizeDpSupplierCode(item.supplier_code);
                const name = String(item.supplier_name || '').trim();
                let totalUsed = 0;
                if (latest.latest_payment_date && latest.latest_amount > 0) {
                  if (kind === 'gelondong') {
                    totalUsed = usageAfterDate(gelondongGroups, name, latest.latest_payment_date);
                  } else if (kind === 'jasa') {
                    totalUsed = usageAfterDate(jasaGroups, name, latest.latest_payment_date);
                  } else {
                    totalUsed = usageAfterDate(
                      incomingGroups,
                      `${name}::${code}`,
                      latest.latest_payment_date
                    );
                  }
                }
                const remaining = Math.max(0, latest.latest_amount - totalUsed);
                balances.set(key, {
                  total_credited: totalCredited,
                  latest_dp_amount: latest.latest_amount,
                  latest_payment_date: latest.latest_payment_date,
                  total_used: totalUsed,
                  remaining,
                  status: latest.latest_amount > 0 && remaining <= 0 ? 'lunas' : 'aktif',
                });
              });

              callback(null, balances);
            } catch (computeErr) {
              callback(computeErr);
            }
          }
        );
      });
    }
  );
};

const resolveDpFieldsForSupplier = (supplierName, storedDpAwal, storedSisaDp, callback) => {
  const storedAwal = Number(storedDpAwal) || 0;
  const storedSisa = Number(storedSisaDp) || 0;

  // Hormati nilai tersimpan / isian user. Jangan inject DP dari master jika kosong.
  if (storedAwal > 0) {
    callback(null, {
      dp_awal: storedAwal,
      sisa_dp: storedSisa,
    });
    return;
  }

  callback(null, { dp_awal: 0, sisa_dp: storedSisa > 0 ? 0 : storedSisa });
};

const emptyDpBalance = {
  total_credited: 0,
  latest_dp_amount: 0,
  latest_payment_date: null,
  total_used: 0,
  remaining: 0,
  status: 'aktif',
};

const respondSupplierDpTotal = (res, supplierName, partyKind, supplierCode, balance) => {
  res.json({
    supplier_name: supplierName,
    party_kind: partyKind,
    supplier_code: supplierCode || '',
    total_dp: balance.remaining,
    total_credited: balance.total_credited,
    latest_dp_amount: balance.latest_dp_amount,
    total_used: balance.total_used,
    remaining: balance.remaining,
    status: balance.status,
    dp_awal_for_nota: balance.remaining > 0 ? balance.remaining : 0,
    sisa_dp_for_nota: 0,
  });
};

const remainingJasaGilingDp = (jasaName, callback) => {
  const name = String(jasaName || '').trim();
  if (!name) return callback(null, 0);
  getSupplierDpBalance(name, 'jasa', '', (err, jasaBal) => {
    if (err) return callback(err, 0);
    const jasaRem = Math.max(0, Number(jasaBal?.remaining) || 0);
    if (jasaRem > 0) return callback(null, jasaRem);
    getSupplierDpBalance(name, 'supplier', '', (err2, supplierBal) => {
      if (err2) return callback(null, 0);
      callback(null, Math.max(0, Number(supplierBal?.remaining) || 0));
    });
  });
};

const persistJasaNotaDp = (jasaName, millDate, dpAwal, sisaDp, callback) => {
  const name = String(jasaName || '').trim();
  const date = String(millDate || '').slice(0, 10);
  if (!name || !date) return callback && callback(null);
  db.run(
    `UPDATE gelondong_stock
     SET jasa_dp_awal = ?, jasa_sisa_dp = ?, updated_at = CURRENT_TIMESTAMP
     WHERE TRIM(jasa_giling_name) = ? AND milled_date = ? AND status = 'milled'`,
    [Math.max(0, Number(dpAwal) || 0), Math.max(0, Number(sisaDp) || 0), name, date],
    (err) => callback && callback(err)
  );
};

/** DP nota jasa giling: isian user, DP nota hari itu, atau sisa DP jasa. Jangan timpa DP nota dengan 0. */
const resolveJasaGilingNotaDp = (jasaName, millDate, requestedAwal, requestedSisa, callback) => {
  const name = String(jasaName || '').trim();
  const date = String(millDate || '').slice(0, 10);
  const reqAwal = Math.max(0, Number(requestedAwal) || 0);
  const reqSisa = Math.max(0, Number(requestedSisa) || 0);
  if (reqAwal > 0) {
    return callback(null, { jasa_dp_awal: reqAwal, jasa_sisa_dp: reqSisa });
  }

  const fromRemaining = () => {
    remainingJasaGilingDp(name, (err, remaining) => {
      if (err) return callback(null, { jasa_dp_awal: 0, jasa_sisa_dp: 0 });
      callback(null, { jasa_dp_awal: remaining, jasa_sisa_dp: 0 });
    });
  };

  if (!name || !date) return fromRemaining();

  db.get(
    `SELECT MAX(COALESCE(jasa_dp_awal, 0)) AS dp_awal,
            MAX(COALESCE(jasa_sisa_dp, 0)) AS sisa_dp
     FROM gelondong_stock
     WHERE TRIM(jasa_giling_name) = ? AND milled_date = ? AND status = 'milled'`,
    [name, date],
    (err, row) => {
      if (err) return fromRemaining();
      const existingAwal = Math.max(0, Number(row?.dp_awal) || 0);
      const existingSisa = Math.max(0, Number(row?.sisa_dp) || 0);
      if (existingAwal > 0) {
        return callback(null, { jasa_dp_awal: existingAwal, jasa_sisa_dp: existingSisa });
      }
      fromRemaining();
    }
  );
};

router.get('/supplier-dp', (req, res) => {
  ensureSupplierDpPartyKind(() => {
      db.all(
        `SELECT sd.id, sd.supplier_name, sd.amount, sd.payment_date, sd.notes,
                COALESCE(sd.status, 'aktif') as status,
                COALESCE(sd.party_kind, 'supplier') as party_kind,
                COALESCE(sd.supplier_code, '') as supplier_code,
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

          const list = rows || [];
          const creditMap = new Map();
          const identities = [];
          list.forEach((row) => {
            const partyKind = normalizeDpPartyKind(row.party_kind);
            const supplierCode = normalizeDpSupplierCode(row.supplier_code);
            const key = dpIdentityKey(row.supplier_name, partyKind, supplierCode);
            const current = creditMap.get(key) || {
              supplier_name: row.supplier_name,
              party_kind: partyKind,
              supplier_code: supplierCode,
              total_credited: 0,
              payment_count: 0,
            };
            current.total_credited += Number(row.amount) || 0;
            current.payment_count += 1;
            if (!creditMap.has(key)) {
              identities.push({ supplier_name: row.supplier_name, party_kind: partyKind, supplier_code: supplierCode });
            }
            creditMap.set(key, current);
          });

          const sendSummary = (balances) => {
            const summary = identities
              .map((item) => {
                const key = dpIdentityKey(item.supplier_name, item.party_kind, item.supplier_code);
                const credit = creditMap.get(key);
                const balance = balances.get(key) || emptyDpBalance;
                return {
                  supplier_name: item.supplier_name,
                  party_kind: item.party_kind,
                  supplier_code: item.supplier_code,
                  total_credited: credit?.total_credited || 0,
                  latest_dp_amount: balance.latest_dp_amount,
                  total_used: balance.total_used,
                  remaining: balance.remaining,
                  status: balance.status,
                  keterangan: balance.status === 'lunas' ? 'Lunas' : 'Aktif',
                  payment_count: credit?.payment_count || 0,
                };
              })
              .sort((a, b) => {
                const nameCmp = String(a.supplier_name || '').localeCompare(String(b.supplier_name || ''));
                if (nameCmp !== 0) return nameCmp;
                return String(a.supplier_code || '').localeCompare(String(b.supplier_code || ''));
              });

            const data = list.map((row) => {
              const key = dpIdentityKey(row.supplier_name, row.party_kind, row.supplier_code);
              const balance = balances.get(key);
              return balance ? { ...row, status: balance.status } : row;
            });

            res.json({ data, summary });
          };

          if (identities.length === 0) {
            return res.json({ data: [], summary: [] });
          }

          getAllSupplierDpBalances(identities, list, (balErr, balances) => {
            if (balErr) {
              console.error('Error computing supplier DP balance:', balErr);
              return res.status(500).json({ error: publicDbError(balErr, 'Error mengambil data DP supplier') });
            }
            try {
              sendSummary(balances || new Map());
            } catch (sendErr) {
              console.error('Error sending supplier DP:', sendErr);
              if (!res.headersSent) {
                res.status(500).json({ error: 'Error mengambil data DP supplier' });
              }
            }
          });
        }
      );
  });
});

router.get('/supplier-dp/total/:supplier', (req, res) => {
  const decodedSupplier = decodeURIComponent(req.params.supplier);
  const partyKind = normalizeDpPartyKind(req.query.kind || req.query.party_kind);
  const requestedCode = normalizeDpSupplierCode(req.query.code || req.query.supplier_code);

  const finishTotal = (supplierName, code) => {
    reconcileSupplierDpRecords(supplierName, partyKind, code, (reconcileErr) => {
      if (reconcileErr) {
        console.error('Error reconciling supplier DP:', reconcileErr);
      }

    getSupplierDpBalance(supplierName, partyKind, code, (err, balance) => {
      if (err) {
        console.error('Error fetching supplier DP total:', err);
        return res.status(500).json({ error: publicDbError(err, 'Error mengambil total DP supplier') });
      }
      const remaining = Math.max(0, Number(balance?.remaining) || 0);
      if (partyKind === 'jasa' && remaining <= 0) {
        return getSupplierDpBalance(supplierName, 'supplier', '', (fallbackErr, fallbackBal) => {
          if (fallbackErr) {
            return respondSupplierDpTotal(res, supplierName, partyKind, code, balance);
          }
          const fallbackRemaining = Math.max(0, Number(fallbackBal?.remaining) || 0);
          respondSupplierDpTotal(
            res,
            supplierName,
            partyKind,
            code,
            fallbackRemaining > 0 ? fallbackBal : balance
          );
        });
      }
      respondSupplierDpTotal(res, supplierName, partyKind, code, balance);
    });
    });
  };

  if (partyKind === 'gelondong' || partyKind === 'jasa' || requestedCode) {
    return ensureSupplierDpPartyKind(() => finishTotal(decodedSupplier, requestedCode));
  }

  resolveSupplierCanonicalName(decodedSupplier, (resolveErr, canonicalName) => {
    if (resolveErr) {
      console.error('Error resolving supplier name for DP:', resolveErr);
      return res.status(500).json({ error: 'Error mencari data supplier' });
    }
    ensureSupplierDpPartyKind(() => finishTotal(canonicalName || decodedSupplier, requestedCode));
  });
});

router.post('/supplier-dp', (req, res) => {
  const { supplier_name, amount, payment_date, notes, party_kind, supplier_code } = req.body;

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

  const supplierName = String(supplier_name).trim();
  const partyKind = normalizeDpPartyKind(party_kind);
  const supplierCode = partyKind === 'supplier' ? normalizeDpSupplierCode(supplier_code) : '';

  ensureSupplierDpPartyKind(() => {
    db.run(
      `INSERT INTO supplier_dp (supplier_name, amount, payment_date, notes, created_by, party_kind, supplier_code)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        supplierName,
        amountNum,
        payment_date,
        notes ? String(notes).trim() : null,
        req.user.id,
        partyKind,
        supplierCode || null,
      ],
      function(err) {
        if (err) {
          console.error('Error adding supplier DP:', err);
          return res.status(500).json({ error: publicDbError(err, 'Error menambah DP supplier') });
        }
        res.json({ message: 'DP supplier berhasil dicatat', id: this.lastID });
      }
    );
  });
});

router.put('/supplier-dp/:id', (req, res) => {
  const { id } = req.params;
  const { supplier_name, amount, payment_date, notes, party_kind, supplier_code } = req.body;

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

  const supplierName = String(supplier_name).trim();
  const partyKind = normalizeDpPartyKind(party_kind);
  const supplierCode = partyKind === 'supplier' ? normalizeDpSupplierCode(supplier_code) : '';

  ensureSupplierDpPartyKind(() => {
    db.run(
      `UPDATE supplier_dp
       SET supplier_name = ?, amount = ?, payment_date = ?, notes = ?,
           party_kind = ?, supplier_code = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        supplierName,
        amountNum,
        payment_date,
        notes ? String(notes).trim() : null,
        partyKind,
        supplierCode || null,
        id,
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

router.get('/incoming-stock/dates', (req, res) => {
  db.all(
    `SELECT DISTINCT arrival_date
     FROM incoming_stock
     WHERE arrival_date IS NOT NULL AND arrival_date != ''
     ORDER BY arrival_date`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: publicDbError(err, 'Error mengambil data') });
      }
      res.json({ data: (rows || []).map((row) => row.arrival_date) });
    }
  );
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

router.get('/dashboard/total-value', (req, res) => {
  db.get(
    `SELECT COALESCE(SUM(total_price), 0) as total_value
     FROM incoming_stock
     WHERE COALESCE(is_return_goods, 0) = 0`,
    [],
    (err, row) => {
      if (err) {
        return res.status(500).json({ error: publicDbError(err, 'Error mengambil total nilai') });
      }
      res.json({ totalValue: Number(row?.total_value) || 0 });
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
         WHERE COALESCE(bypass_warehouse, 0) = 0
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
        return res.status(500).json({ error: publicDbError(err, 'Error mengambil data') });
      }
      
      // Group by supplier_name + supplier_code (dari prefix kode barang) agar nama ganda tidak menyatu
      const supplierMap = new Map();
      rows.forEach(row => {
        const supplier = row.supplier_name;
        const supplierCode = extractSupplierCodeFromItemCode(row.code) || '';
        const groupKey = supplierCode ? `${supplier}::${supplierCode}` : supplier;
        if (!supplierMap.has(groupKey)) {
          supplierMap.set(groupKey, {
            supplier_name: supplier,
            supplier_code: supplierCode,
            code: row.code,
            items: [],
            total_bal: 0,
            total_kg: 0,
            total_amount: 0,
            is_barter: Boolean(row.barter_id),
            barter_id: row.barter_id || null,
            has_regular: false,
            has_factory_return: false,
          });
        }
        const group = supplierMap.get(groupKey);
        const normalized = normalizeIncomingStockRow({
          ...row,
        });
        group.items.push(normalized);
        if (row.barter_id) {
          group.is_barter = true;
          group.barter_id = row.barter_id;
        }
        const isFactory =
          Boolean(normalized.is_return_goods) || normalized.return_type === 'factory';
        const isSupplierReturn = normalized.return_type === 'supplier';
        if (isFactory) group.has_factory_return = true;
        else if (!isSupplierReturn) group.has_regular = true;
        group.total_bal += toNumber(row.jumlah_karung);
        group.total_kg += toNumber(row.weight);
        group.total_amount += toNumber(row.total_price);
      });
      
      const suppliers = Array.from(supplierMap.values()).map((group) => ({
        supplier_name: group.supplier_name,
        supplier_code: group.supplier_code || '',
        code: group.code,
        items: group.items,
        total_bal: group.total_bal,
        total_kg: group.total_kg,
        total_amount: group.total_amount,
        is_barter: group.is_barter,
        barter_id: group.barter_id,
        // Retur pabrik jika ada barang retur & tidak ada barang masuk biasa
        is_factory_return: group.has_factory_return && !group.has_regular,
      }));
      res.json({ data: suppliers });
    }
  );
});

// Get incoming stock by date and supplier
router.get('/incoming-stock/by-date-supplier/:date/:supplier', (req, res) => {
  const { date, supplier } = req.params;
  const decodedSupplier = decodeURIComponent(supplier);
  const supplierCode = normalizeLookupSupplierCode(req.query.supplier_code || req.query.code || '');
  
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
      const filtered = supplierCode
        ? rows.filter((row) => rowMatchesSupplierCode(row.code, supplierCode))
        : rows;
      const formattedRows = filtered.map((row) => normalizeIncomingStockRow(row));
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
           WHERE COALESCE(bypass_warehouse, 0) = 0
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
    ongkos_ditanggung_non_tonase,
    ongkos_extra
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
  const ongkosExtraSafe = stringifyOngkosExtra(ongkos_extra);

  // Check if old 'price' column exists and handle it
  const jumlahKarungNum = parseInt(jumlah_karung) || 0;

  const persistIncomingStock = (finalDpAwal, finalSisaDp) => {
    db.run(
    `INSERT INTO incoming_stock 
     (supplier_name, goods_name, weight, price_per_kg, total_price, code, arrival_date, information, is_return_goods, return_reason, return_type, jumlah_karung, created_by, price, dp_awal, sisa_dp, potongan_persen, ongkos_mode, ongkos_total_berat, ongkos_harga, ongkos_total, ongkos_harga_tonase, ongkos_harga_non_tonase, ongkos_keterangan, ongkos_keterangan_non_tonase, ongkos_ditanggung, ongkos_ditanggung_tonase, ongkos_ditanggung_non_tonase, ongkos_extra) 
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [supplier_name, goods_name, weightNum, pricePerKgNum, total_price, code, arrival_date, information || '', isReturnFlag, return_reason || '', returnTypeSafe, jumlahKarungNum, req.user.id, pricePerKgNum, finalDpAwal, finalSisaDp, potonganSafe, ongkosModeSafe, ongkosTotalBeratSafe, ongkosHargaSafe, ongkosTotalSafe, ongkosHargaTonaseSafe, ongkosHargaNonTonaseSafe, ongkosKeteranganSafe, ongkosKeteranganNonTonaseSafe, ongkosDitanggungSafe, ongkosDitanggungTonaseSafe, ongkosDitanggungNonTonaseSafe, ongkosExtraSafe],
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

      const newIncomingId = this.lastID;
      // Jurnal otomatis hanya untuk pembelian barang baru (bukan retur)
      if (!isReturnFlag && returnTypeSafe == null && total_price > 0) {
        accountingPost
          .postPurchaseIncoming({
            incomingId: newIncomingId,
            productName: goods_name,
            date: arrival_date,
            quantityKg: weightNum,
            totalPrice: total_price,
            createdBy: req.user.id,
            supplierName: supplier_name,
          })
          .catch((jErr) => console.error('Jurnal pembelian gagal:', jErr.message));
      }

      reconcileSupplierDpAfterNota(supplier_name, arrival_date, extractSupplierCodeFromItemCode(code), (dpErr) => {
        if (dpErr) {
          console.error('Warning: Error reconciling supplier DP:', dpErr);
        }
        res.json({
          message: 'Data berhasil ditambahkan',
          id: newIncomingId
        });
      });
    }
  );
  };

  if (dpAwalSafe > 0) {
    persistIncomingStock(dpAwalSafe, sisaDpSafe);
    return;
  }

  // DP kosong dari form = benar-benar tanpa DP (jangan inject dari master)
  persistIncomingStock(0, sisaDpSafe);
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
    ongkos_ditanggung_non_tonase,
    ongkos_extra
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
  const ongkosExtraSafe = stringifyOngkosExtra(ongkos_extra);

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
  const ongkosExtraProvided = ongkos_extra !== undefined;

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
    const mergedOngkosExtra = ongkosExtraProvided ? ongkosExtraSafe : (oldData.ongkos_extra || null);

    // Update incoming stock
    const jumlahKarungNum = parseInt(jumlah_karung) || 0;

    const persistUpdate = (finalDpAwal, finalSisaDp) => {
    db.run(
      `UPDATE incoming_stock 
       SET supplier_name = ?, goods_name = ?, weight = ?, price_per_kg = ?, total_price = ?, code = ?, 
           arrival_date = ?, information = ?, is_return_goods = ?, return_reason = ?, return_type = ?, jumlah_karung = ?, price = ?, potongan_persen = ?, dp_awal = ?, sisa_dp = ?, ongkos_mode = ?, ongkos_total_berat = ?, ongkos_harga = ?, ongkos_total = ?, ongkos_harga_tonase = ?, ongkos_harga_non_tonase = ?, ongkos_keterangan = ?, ongkos_keterangan_non_tonase = ?, ongkos_ditanggung = ?, ongkos_ditanggung_tonase = ?, ongkos_ditanggung_non_tonase = ?, ongkos_extra = ?
       WHERE id = ?`,
      [supplier_name, goods_name, weightNum, pricePerKgNum, total_price, code, arrival_date, information || '', isReturnFlag, return_reason || '', returnTypeSafe, jumlahKarungNum, pricePerKgNum, potonganSafe, finalDpAwal, finalSisaDp, mergedOngkosMode, mergedOngkosTotalBerat, mergedOngkosHarga, mergedOngkosTotal, mergedOngkosHargaTonase, mergedOngkosHargaNonTonase, mergedOngkosKeterangan, mergedOngkosKeteranganNonTonase, mergedOngkosDitanggung, mergedOngkosDitanggungTonase, mergedOngkosDitanggungNonTonase, mergedOngkosExtra, id],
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

        // Re-sync jurnal & valuasi persediaan: batalkan lama lalu posting ulang
        accountingPost
          .removePurchaseIncoming(id)
          .then(() => {
            if (!isReturnFlag && returnTypeSafe == null && total_price > 0) {
              return accountingPost.postPurchaseIncoming({
                incomingId: id,
                productName: goods_name,
                date: arrival_date,
                quantityKg: weightNum,
                totalPrice: total_price,
                createdBy: req.user.id,
                supplierName: supplier_name,
              });
            }
          })
          .catch((jErr) => console.error('Jurnal update pembelian gagal:', jErr.message));

        reconcileSupplierDpAfterNota(supplier_name, arrival_date, extractSupplierCodeFromItemCode(code), (dpErr) => {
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

    // Tidak ada isian DP di request dan data lama tanpa DP → tetap 0
    persistUpdate(0, mergedSisaDp);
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

      accountingPost.removePurchaseIncoming(id).catch(() => {});

      reconcileSupplierDpRecords(data.supplier_name, 'supplier', extractSupplierCodeFromItemCode(data.code), (dpErr) => {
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
  const supplierCode = normalizeLookupSupplierCode(req.query.supplier_code || req.query.code || '');

  // Get all incoming stock items for this supplier and date (including return goods)
  db.all(
    'SELECT id, goods_name, weight, arrival_date, is_return_goods, barter_id, code FROM incoming_stock WHERE arrival_date = ? AND supplier_name = ?',
    [date, decodedSupplier],
    (err, items) => {
      if (err) {
        console.error('Error fetching items to delete:', err);
        return res.status(500).json({ error: 'Error mengambil data' });
      }

      const scopedItems = supplierCode
        ? items.filter((item) => rowMatchesSupplierCode(item.code, supplierCode))
        : items;

      if (scopedItems.length === 0) {
        return res.status(404).json({ error: 'Tidak ada data untuk dihapus' });
      }

      if (scopedItems.some((item) => item.barter_id)) {
        return res.status(400).json({
          error: 'Data ini berasal dari Barter. Hapus lewat menu Sales → Barter.',
        });
      }

      // Process deletions sequentially to avoid race conditions
      let processed = 0;
      let errors = 0;
      const processItem = (index) => {
        if (index >= scopedItems.length) {
          // All items processed
          if (errors > 0) {
            return res.status(500).json({ error: `Error menghapus ${errors} dari ${scopedItems.length} data` });
          }
          reconcileSupplierDpRecords(decodedSupplier, 'supplier', supplierCode, (dpErr) => {
            if (dpErr) {
              console.error('Warning: Error reconciling supplier DP after bulk delete:', dpErr);
            }
            return res.json({
              message: `${scopedItems.length} data berhasil dihapus`,
              deleted: scopedItems.length,
            });
          });
          return;
        }

        const item = scopedItems[index];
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
              accountingPost.removePurchaseIncoming(item.id).catch(() => {});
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

  const supplierCodeHint = normalizeLookupSupplierCode(
    req.query.supplier_code || req.query.code || '',
  );
  
  db.all(
    `SELECT i.* 
     FROM incoming_stock i 
     WHERE i.arrival_date = ? AND i.supplier_name = ?
     ORDER BY CASE
       WHEN COALESCE(i.return_type, '') = 'supplier' THEN 2
       WHEN COALESCE(i.is_return_goods, 0) = 1 OR COALESCE(i.return_type, '') = 'factory' THEN 1
       ELSE 0
     END, i.created_at`,
    [date, supplier],
    (err, allRows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data' });
      }

      const rows = supplierCodeHint
        ? allRows.filter((row) => rowMatchesSupplierCode(row.code, supplierCodeHint))
        : allRows;
      
      if (rows.length === 0) {
        return res.status(404).json({ error: 'Data tidak ditemukan' });
      }

      const codeHint =
        supplierCodeHint || extractSupplierCodeFromItemCode(rows[0].code);
      const addressOverride = String(req.query.supplier_address || req.query.address || '').trim();

      lookupSupplierAddress(supplier, codeHint, (lookupErr, lookedUpAddress) => {
        // Utamakan alamat dari master yang ter-resolve via kode; fallback override client
        const supplierAddress = lookedUpAddress || addressOverride;

      const isFactoryRow = (row) =>
        Boolean(row.is_return_goods) || String(row.return_type || '').toLowerCase() === 'factory';

      const regularRows = rows.filter((row) => !isFactoryRow(row) && row.return_type !== 'supplier');
      const factoryReturnRows = rows.filter((row) => isFactoryRow(row));
      const supplierReturnRows = rows.filter((row) => row.return_type === 'supplier');
      const useFactoryNota = regularRows.length === 0 && factoryReturnRows.length > 0;

      // Calculate totals
      let totalBal = 0;
      let totalKg = 0;
      let totalAmount = 0;
      const sourceRows = useFactoryNota ? factoryReturnRows : regularRows;
      
      const mappedItems = sourceRows.map((row) => {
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

      const supplierReturnItems = useFactoryNota
        ? []
        : supplierReturnRows.map((row) => ({
            goods_name: formatSupplierReturnNotaName(row.goods_name, row.jumlah_karung, row.return_reason),
            bal: 0,
            kg: 0,
            potongan: 0,
            price: 0,
            total: 0,
            is_supplier_return: true
          }));

      const items = [...mappedItems, ...supplierReturnItems];
      const firstRow = sourceRows[0] || rows[0];
      const dpAwalFromRows = rows.reduce((m, r) => Math.max(m, Number(r.dp_awal) || 0), 0);
      const sisaDpFromRows = rows.reduce((m, r) => Math.max(m, Number(r.sisa_dp) || 0), 0);
      const ongkos_lines = useFactoryNota
        ? []
        : buildOngkosLines({
            ongkos_mode: firstRow.ongkos_mode,
            ongkos_harga_tonase: firstRow.ongkos_harga_tonase,
            ongkos_harga_non_tonase: firstRow.ongkos_harga_non_tonase,
            ongkos_keterangan: firstRow.ongkos_keterangan,
            ongkos_keterangan_non_tonase: firstRow.ongkos_keterangan_non_tonase,
            total_berat: firstRow.ongkos_total_berat,
            ongkos_ditanggung: firstRow.ongkos_ditanggung,
            ongkos_ditanggung_tonase: firstRow.ongkos_ditanggung_tonase,
            ongkos_ditanggung_non_tonase: firstRow.ongkos_ditanggung_non_tonase,
            ongkos_extra: firstRow.ongkos_extra
          });

      resolveDpFieldsForSupplier(supplier, dpAwalFromRows, sisaDpFromRows, (dpErr, dpFields) => {
        if (dpErr) {
          console.error('Error resolving DP for nota:', dpErr);
        }
        const dpAwal = useFactoryNota ? 0 : (dpFields?.dp_awal ?? dpAwalFromRows);
        const sisaDp = useFactoryNota ? 0 : (dpFields?.sisa_dp ?? sisaDpFromRows);
        // Transfer: total - (DP - sisa) - ongkos supplier + ongkos perusahaan
        const finalTransfer = calculateNotaTransfer(totalAmount, dpAwal, sisaDp, ongkos_lines);

      const renderNotaHTML = (notaOrder) => {
        const html = buildNotaPembelianHtml({
          title: useFactoryNota ? 'NOTA RETUR PABRIK' : 'NOTA PEMBELIAN',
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
         AND supplier_name = ?`,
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
               WHERE arrival_date = ?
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
              
              console.log(`[PRINT-NOTA] Supplier: ${supplier}, Date: ${date}, First Created: ${supplierFirstCreated}, Order: ${finalOrder}, Factory: ${useFactoryNota}`);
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
         WHERE departure_date < ?
           AND COALESCE(bypass_warehouse, 0) = 0`,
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

// ---------------------------------------------------------------------------
// Stok Gelondong (di jasa giling → setelah digiling masuk gudang)
// ---------------------------------------------------------------------------
const registerGelondongPartyCrud = (basePath, tableName, label) => {
  router.get(basePath, (req, res) => {
    ensureGelondongStockTable((readyErr) => {
      if (readyErr) {
        return res.status(500).json({ error: `Tabel ${label} belum siap` });
      }
      db.all(
        `SELECT * FROM ${tableName} ORDER BY name ASC`,
        [],
        (err, rows) => {
          if (err) {
            console.error(`Error fetching ${tableName}:`, err);
            return res.status(500).json({ error: `Error mengambil ${label}` });
          }
          res.json({ data: rows || [] });
        }
      );
    });
  });

  router.post(basePath, (req, res) => {
    ensureGelondongStockTable((readyErr) => {
      if (readyErr) {
        return res.status(500).json({ error: `Tabel ${label} belum siap` });
      }
      const name = String(req.body?.name || '').trim().toUpperCase();
      if (!name) {
        return res.status(400).json({ error: `Nama ${label} wajib diisi` });
      }
      const phone = String(req.body?.phone || '').trim().toUpperCase() || null;
      const address = String(req.body?.address || '').trim().toUpperCase() || null;
      const information = String(req.body?.information || '').trim().toUpperCase() || null;

      db.run(
        `INSERT INTO ${tableName} (name, phone, address, information) VALUES (?, ?, ?, ?)`,
        [name, phone, address, information],
        function (err) {
          if (err) {
            if (isDuplicateError(err)) {
              return res.status(400).json({ error: `Nama ${label} sudah ada` });
            }
            console.error(`Error creating ${tableName}:`, err);
            return res.status(500).json({ error: `Gagal menambah ${label}` });
          }
          const newId = this.lastID;
          db.get(`SELECT * FROM ${tableName} WHERE id = ?`, [newId], (getErr, row) => {
            if (getErr) {
              return res.status(500).json({ error: `Gagal mengambil ${label}` });
            }
            res.json({ message: `${label} ditambahkan`, data: row });
          });
        }
      );
    });
  });

  router.put(`${basePath}/:id`, (req, res) => {
    ensureGelondongStockTable((readyErr) => {
      if (readyErr) {
        return res.status(500).json({ error: `Tabel ${label} belum siap` });
      }
      const { id } = req.params;
      const name = String(req.body?.name || '').trim().toUpperCase();
      if (!name) {
        return res.status(400).json({ error: `Nama ${label} wajib diisi` });
      }
      const phone = String(req.body?.phone || '').trim().toUpperCase() || null;
      const address = String(req.body?.address || '').trim().toUpperCase() || null;
      const information = String(req.body?.information || '').trim().toUpperCase() || null;

      db.run(
        `UPDATE ${tableName}
         SET name = ?, phone = ?, address = ?, information = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [name, phone, address, information, id],
        function (err) {
          if (err) {
            if (isDuplicateError(err)) {
              return res.status(400).json({ error: `Nama ${label} sudah ada` });
            }
            console.error(`Error updating ${tableName}:`, err);
            return res.status(500).json({ error: `Gagal mengubah ${label}` });
          }
          if (this.changes === 0) {
            return res.status(404).json({ error: `${label} tidak ditemukan` });
          }
          db.get(`SELECT * FROM ${tableName} WHERE id = ?`, [id], (getErr, row) => {
            if (getErr) {
              return res.status(500).json({ error: `Gagal mengambil ${label}` });
            }
            res.json({ message: `${label} diubah`, data: row });
          });
        }
      );
    });
  });

  router.delete(`${basePath}/:id`, (req, res) => {
    ensureGelondongStockTable((readyErr) => {
      if (readyErr) {
        return res.status(500).json({ error: `Tabel ${label} belum siap` });
      }
      const { id } = req.params;
      db.run(`DELETE FROM ${tableName} WHERE id = ?`, [id], function (err) {
        if (err) {
          console.error(`Error deleting ${tableName}:`, err);
          return res.status(500).json({ error: `Gagal menghapus ${label}` });
        }
        if (this.changes === 0) {
          return res.status(404).json({ error: `${label} tidak ditemukan` });
        }
        res.json({ message: `${label} dihapus` });
      });
    });
  });
};

registerGelondongPartyCrud('/gelondong-suppliers', 'gelondong_suppliers', 'supplier gelondong');
registerGelondongPartyCrud('/jasa-giling', 'jasa_giling', 'jasa giling');

const gelondongLineTotal = (weight, pricePerKg, potonganPersen = 0) => {
  const w = Math.max(0, parseFloat(weight) || 0);
  const p = Math.max(0, parseFloat(pricePerKg) || 0);
  const pct = Math.min(100, Math.max(0, parseFloat(potonganPersen) || 0));
  return Math.round(w * p * (1 - pct / 100) * 1000) / 1000;
};

const parseGelondongMoney = (value, fallback = 0) => {
  if (value === undefined || value === null || value === '') return fallback;
  const n = parseFloat(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

router.get('/gelondong-stock/jasa-nota-dp', (req, res) => {
  ensureGelondongStockTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel stok gelondong belum siap' });
    }
    const jasaName = String(req.query.jasa || req.query.jasa_giling_name || '').trim();
    const millDate = String(req.query.date || req.query.milled_date || '').slice(0, 10);
    if (!jasaName) {
      return res.status(400).json({ error: 'Nama jasa giling wajib diisi' });
    }
    resolveJasaGilingNotaDp(jasaName, millDate, 0, 0, (err, dp) => {
      if (err) {
        console.error('Error resolving jasa nota DP:', err);
        return res.status(500).json({ error: 'Error mengambil DP jasa giling' });
      }
      const jasa_dp_awal = Math.max(0, Number(dp?.jasa_dp_awal) || 0);
      const jasa_sisa_dp = Math.max(0, Number(dp?.jasa_sisa_dp) || 0);
      const respond = () =>
        res.json({
          jasa_giling_name: jasaName,
          milled_date: millDate,
          jasa_dp_awal,
          jasa_sisa_dp,
        });
      if (jasa_dp_awal <= 0 || !millDate) return respond();
      persistJasaNotaDp(jasaName, millDate, jasa_dp_awal, jasa_sisa_dp, (persistErr) => {
        if (persistErr) {
          console.error('Warning: persist jasa nota DP failed:', persistErr);
        }
        respond();
      });
    });
  });
});

router.get('/gelondong-stock', (req, res) => {
  ensureGelondongStockTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel stok gelondong belum siap' });
    }

    const status = String(req.query.status || 'all').trim().toLowerCase();
    const startDate = String(req.query.startDate || '').trim().slice(0, 10);
    const endDate = String(req.query.endDate || '').trim().slice(0, 10);
    let where = 'WHERE 1=1';
    const params = [];

    if (status === 'at_mill' || status === 'milled') {
      where += ' AND g.status = ?';
      params.push(status);
    } else if (status === 'masuk') {
      where += ` AND g.status = 'at_mill'`;
    }

    if (startDate) {
      where += ' AND COALESCE(g.departure_date, g.arrival_date) >= ?';
      params.push(startDate);
    }
    if (endDate) {
      where += ' AND COALESCE(g.departure_date, g.arrival_date) <= ?';
      params.push(endDate);
    }

    db.all(
      `SELECT g.*, u.username AS created_by_name
       FROM gelondong_stock g
       LEFT JOIN users u ON u.id = g.created_by
       ${where}
       ORDER BY COALESCE(g.departure_date, g.arrival_date) DESC, g.id DESC`,
      params,
      (err, rows) => {
        if (err) {
          console.error('Error fetching gelondong stock:', err);
          return res.status(500).json({ error: 'Error mengambil stok gelondong' });
        }

        db.all(
          `SELECT goods_name, COALESCE(SUM(weight), 0) AS total_weight, COALESCE(SUM(jumlah_karung), 0) AS total_karung
           FROM gelondong_stock
           WHERE status = 'at_mill'
           GROUP BY goods_name
           ORDER BY goods_name ASC`,
          [],
          (sumErr, summaryRows) => {
            if (sumErr) {
              console.error('Error summarizing gelondong stock:', sumErr);
              return res.status(500).json({ error: 'Error mengambil ringkasan stok gelondong' });
            }
            res.json({
              data: rows || [],
              summary: summaryRows || [],
            });
          }
        );
      }
    );
  });
});

router.get('/gelondong-stock/by-date/:date', (req, res) => {
  ensureGelondongStockTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel stok gelondong belum siap' });
    }
    const date = String(req.params.date || '').slice(0, 10);
    if (!date) {
      return res.status(400).json({ error: 'Tanggal wajib diisi' });
    }
    db.all(
      `SELECT g.*, u.username AS created_by_name
       FROM gelondong_stock g
       LEFT JOIN users u ON u.id = g.created_by
       WHERE g.arrival_date = ? OR g.milled_date = ?
       ORDER BY g.supplier_gelas_name, g.id`,
      [date, date],
      (err, rows) => {
        if (err) {
          console.error('Error fetching gelondong by date:', err);
          return res.status(500).json({ error: 'Error mengambil stok gelondong' });
        }
        res.json({ data: rows || [] });
      }
    );
  });
});

router.get('/gelondong-stock/next-nota-order/:date', (req, res) => {
  ensureGelondongStockTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel stok gelondong belum siap' });
    }
    const date = String(req.params.date || '').slice(0, 10);
    db.get(
      `SELECT COUNT(*) AS next_order
       FROM (
         SELECT supplier_gelas_name
         FROM gelondong_stock
         WHERE arrival_date = ?
         GROUP BY supplier_gelas_name
       ) AS nota`,
      [date],
      (err, result) => {
        if (err) {
          return res.status(500).json({ error: 'Error menghitung nomor nota' });
        }
        res.json({ nextOrder: (Number(result && result.next_order) || 0) + 1 });
      }
    );
  });
});

/** Barang Masuk: dari supplier gelas (belum wajib isi jasa giling). */
router.post('/gelondong-stock', (req, res) => {
  ensureGelondongStockTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel stok gelondong belum siap' });
    }

    const { supplier_gelas_name, arrival_date, items, dp_awal, sisa_dp } = req.body || {};

    if (isBlank(supplier_gelas_name) || isBlank(arrival_date)) {
      return res.status(400).json({ error: 'Supplier dan tanggal masuk wajib diisi' });
    }

    // Support both single-item (legacy) and multi-item format
    const rawItems = Array.isArray(items)
      ? items
      : [{
          goods_name: req.body.goods_name,
          weight: req.body.weight,
          jumlah_karung: req.body.jumlah_karung,
          buy_price_per_kg: req.body.buy_price_per_kg,
          potongan_persen: req.body.potongan_persen,
          information: req.body.information,
        }];

    if (rawItems.length === 0) {
      return res.status(400).json({ error: 'Minimal 1 item barang' });
    }

    const supplierStr = String(supplier_gelas_name).trim();
    const dateStr = String(arrival_date).slice(0, 10);
    const userId = req.user.id;
    const dpAwalNum = parseGelondongMoney(dp_awal, 0);
    const sisaDpNum = parseGelondongMoney(sisa_dp, 0);
    const savedRows = [];

    const saveNext = (index, existingRows, claimedIds) => {
      if (index >= rawItems.length) {
        return res.json({ message: `${savedRows.length} item berhasil dicatat`, data: savedRows });
      }
      const raw = rawItems[index];
      const goodsName = String(raw.goods_name || '').trim();
      const weightNum = Math.max(0, parseFloat(raw.weight) || 0);
      const karungNum = Math.max(0, parseInt(raw.jumlah_karung, 10) || 0);
      const buyPrice = Math.max(0, parseFloat(raw.buy_price_per_kg) || 0);
      const potonganNum = Math.min(100, Math.max(0, parseFloat(raw.potongan_persen) || 0));
      const infoStr = String(raw.information || '').trim() || null;
      if (!goodsName || weightNum <= 0) {
        return res.status(400).json({ error: `Item #${index + 1}: jenis barang dan tonase wajib diisi` });
      }
      const buyTotal = gelondongLineTotal(weightNum, buyPrice, potonganNum);
      const match = (existingRows || []).find((row) => (
        !claimedIds.has(row.id)
        && String(row.goods_name || '').trim().toUpperCase() === goodsName.toUpperCase()
        && Math.abs((parseFloat(row.weight) || 0) - weightNum) < 0.001
      ));

      const afterSave = (rowId) => {
        db.get('SELECT * FROM gelondong_stock WHERE id = ?', [rowId], (getErr, row) => {
          savedRows.push(row || { id: rowId });
          saveNext(index + 1, existingRows, claimedIds);
        });
      };

      if (match) {
        claimedIds.add(match.id);
        db.run(
          `UPDATE gelondong_stock
           SET goods_name = ?, weight = ?, jumlah_karung = ?, buy_price_per_kg = ?, buy_total = ?,
               information = ?, potongan_persen = ?, dp_awal = ?, sisa_dp = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND status = 'at_mill'`,
          [
            goodsName,
            weightNum,
            karungNum,
            buyPrice,
            buyTotal,
            infoStr,
            potonganNum,
            dpAwalNum,
            sisaDpNum,
            match.id,
          ],
          function (updErr) {
            if (updErr) {
              console.error('Error updating existing gelondong stock item:', updErr);
              return res.status(500).json({ error: 'Error menyimpan stok gelondong' });
            }
            afterSave(match.id);
          }
        );
        return;
      }

      db.run(
        `INSERT INTO gelondong_stock
           (jasa_giling_name, supplier_gelas_name, goods_name, weight, jumlah_karung, arrival_date, information,
            buy_price_per_kg, buy_total, ongkos_giling_per_kg, ongkos_giling_total, status, created_by,
            potongan_persen, dp_awal, sisa_dp)
         VALUES ('', ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'at_mill', ?, ?, ?, ?)`,
        [
          supplierStr,
          goodsName,
          weightNum,
          karungNum,
          dateStr,
          infoStr,
          buyPrice,
          buyTotal,
          userId,
          potonganNum,
          dpAwalNum,
          sisaDpNum,
        ],
        function (err) {
          if (err) {
            console.error('Error saving gelondong stock item:', err);
            return res.status(500).json({ error: 'Error menyimpan stok gelondong' });
          }
          afterSave(this.lastID);
        }
      );
    };

    db.all(
      `SELECT * FROM gelondong_stock
       WHERE arrival_date = ? AND TRIM(COALESCE(supplier_gelas_name, '')) = ? AND status = 'at_mill'`,
      [dateStr, supplierStr],
      (existErr, existingRows) => {
        if (existErr) {
          console.error('Error checking existing gelondong nota:', existErr);
          return res.status(500).json({ error: 'Error menyimpan stok gelondong' });
        }
        saveNext(0, existingRows || [], new Set());
      }
    );
  });
});

/** Barang Keluar: kirim ke jasa giling (isi jasa, tanggal keluar, ongkos). */
router.put('/gelondong-stock/:id/keluar', (req, res) => {
  ensureGelondongStockTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel stok gelondong belum siap' });
    }

    const { id } = req.params;
    const {
      jasa_giling_name,
      goods_name,
      departure_weight,
      departure_karung,
      departure_date,
      ongkos_giling_per_kg,
      information,
    } = req.body || {};

    if (isBlank(jasa_giling_name) || isBlank(departure_date)) {
      return res.status(400).json({ error: 'Jasa giling dan tanggal keluar wajib diisi' });
    }

    db.get('SELECT * FROM gelondong_stock WHERE id = ?', [id], (findErr, row) => {
      if (findErr) {
        console.error('Error fetching gelondong row:', findErr);
        return res.status(500).json({ error: 'Error mengambil data gelondong' });
      }
      if (!row) return res.status(404).json({ error: 'Data gelondong tidak ditemukan' });
      if (String(row.status) === 'milled') {
        return res.status(400).json({ error: 'Barang sudah digiling, tidak bisa diubah keluar' });
      }

      const depWeight = departure_weight != null && departure_weight !== ''
        ? Math.max(0, parseFloat(departure_weight) || 0)
        : Math.max(0, Number(row.weight) || 0);
      const depKarung = departure_karung != null && departure_karung !== ''
        ? Math.max(0, parseInt(departure_karung, 10) || 0)
        : Math.max(0, parseInt(row.jumlah_karung, 10) || 0);
      const ongkosRate = Math.max(0, parseFloat(ongkos_giling_per_kg) || 0);
      const goods = isBlank(goods_name) ? String(row.goods_name || '').trim() : String(goods_name).trim();
      const depDate = String(departure_date).slice(0, 10);
      const info =
        information != null && String(information).trim()
          ? String(information).trim()
          : row.information || null;

      db.run(
        `UPDATE gelondong_stock
         SET jasa_giling_name = ?,
             goods_name = ?,
             departure_date = ?,
             departure_weight = ?,
             departure_karung = ?,
             ongkos_giling_per_kg = ?,
             information = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          String(jasa_giling_name).trim(),
          goods,
          depDate,
          depWeight,
          depKarung,
          ongkosRate,
          info,
          id,
        ],
        (updErr) => {
          if (updErr) {
            console.error('Error updating gelondong keluar:', updErr);
            return res.status(500).json({ error: 'Gagal mencatat barang keluar' });
          }
          db.get('SELECT * FROM gelondong_stock WHERE id = ?', [id], (getErr, updated) => {
            if (getErr) {
              return res.json({ message: 'Barang keluar berhasil dicatat', id: Number(id) });
            }
            res.json({ message: 'Barang keluar berhasil dicatat', id: Number(id), data: updated });
          });
        }
      );
    });
  });
});

router.put('/gelondong-stock/:id/milled', (req, res) => {
  ensureGelondongStockTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel stok gelondong belum siap' });
    }

    const { id } = req.params;
    const {
      jasa_giling_name,
      milled_goods_name,
      milled_code,
      milled_date,
      milled_weight,
      ongkos_giling_per_kg,
      information,
      jasa_dp_awal,
      jasa_sisa_dp,
    } = req.body || {};

    if (isBlank(milled_goods_name) || isBlank(milled_date)) {
      return res.status(400).json({
        error: 'Nama barang hasil giling dan tanggal digiling wajib diisi',
      });
    }
    if (isBlank(jasa_giling_name)) {
      return res.status(400).json({ error: 'Nama jasa giling wajib diisi' });
    }

    db.get('SELECT * FROM gelondong_stock WHERE id = ?', [id], (findErr, row) => {
      if (findErr) {
        console.error('Error fetching gelondong row:', findErr);
        return res.status(500).json({ error: 'Error mengambil data gelondong' });
      }
      if (!row) return res.status(404).json({ error: 'Data gelondong tidak ditemukan' });
      if (String(row.status) === 'milled') {
        return res.status(400).json({ error: 'Barang ini sudah ditandai digiling' });
      }

      const inWeight = Math.max(0, Number(row.weight) || 0);
      const outWeight = Math.max(0, parseFloat(milled_weight != null ? milled_weight : inWeight) || 0);
      if (outWeight <= 0) {
        return res.status(400).json({ error: 'Berat hasil giling harus lebih dari 0' });
      }
      if (outWeight > inWeight + 0.0001) {
        return res.status(400).json({
          error: `Berat hasil (${outWeight} kg) tidak boleh lebih besar dari berat masuk (${inWeight} kg)`,
        });
      }

      // HPP = (total beli gelondong + ongkos giling atas kg hasil) / kg hasil
      // Susut = selisih kg saja, tidak ada harga susut terpisah.
      const buyTotal =
        Math.round(
          (Number(row.buy_total) > 0
            ? Number(row.buy_total)
            : inWeight * (Number(row.buy_price_per_kg) || 0)) * 1000
        ) / 1000;
      const ongkosRate =
        ongkos_giling_per_kg != null && ongkos_giling_per_kg !== ''
          ? Math.max(0, parseFloat(ongkos_giling_per_kg) || 0)
          : Math.max(0, Number(row.ongkos_giling_per_kg) || 0);
      const ongkosTotal = Math.round(outWeight * ongkosRate * 1000) / 1000;
      const hppTotal = Math.round((buyTotal + ongkosTotal) * 1000) / 1000;
      const hppPerKg = Math.round((hppTotal / outWeight) * 100) / 100; // 2 desimal (Rp)

      const millDate = String(milled_date).slice(0, 10);
      const milledGoods = String(milled_goods_name).trim();
      const milledCode = 'DW';
      const jasaName = String(jasa_giling_name).trim();
      const supplierName = jasaName;
      const susutKg = Math.round((inWeight - outWeight) * 1000) / 1000;
      const infoText =
        information != null && String(information).trim()
          ? String(information).trim()
          : `Hasil giling dari ${row.goods_name}` +
            ` (masuk ${inWeight} kg → hasil ${outWeight} kg` +
            (susutKg > 0 ? `, susut ${susutKg} kg` : '') +
            `; beli Rp ${buyTotal.toLocaleString('id-ID')} + ongkos Rp ${ongkosTotal.toLocaleString('id-ID')}` +
            ` = HPP Rp ${hppPerKg.toLocaleString('id-ID')}/kg)` +
            `${row.information ? ` — ${row.information}` : ''}`;

      resolveJasaGilingNotaDp(jasaName, millDate, jasa_dp_awal, jasa_sisa_dp, (dpResolveErr, dpFields) => {
        if (dpResolveErr) {
          console.error('Warning: resolve jasa giling DP failed:', dpResolveErr);
        }
        const jasaDpAwal = Math.max(0, Number(dpFields?.jasa_dp_awal) || 0);
        const jasaSisaDp = Math.max(0, Number(dpFields?.jasa_sisa_dp) || 0);

      // Masuk stok gudang via incoming_stock (akan dihitung ulang seperti stok biasa)
      db.run(
        `INSERT INTO incoming_stock
           (supplier_name, goods_name, weight, price_per_kg, total_price, code, arrival_date, information,
            is_return_goods, return_reason, return_type, jumlah_karung, created_by, price,
            dp_awal, sisa_dp, potongan_persen)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', NULL, ?, ?, ?, 0, 0, 0)`,
        [
          supplierName,
          milledGoods,
          outWeight,
          hppPerKg,
          hppTotal,
          milledCode,
          millDate,
          infoText,
          Math.max(0, parseInt(row.jumlah_karung, 10) || 0),
          req.user.id,
          hppPerKg,
        ],
        function (insErr) {
          if (insErr) {
            console.error('Error inserting milled gelondong to incoming_stock:', insErr);
            return res.status(500).json({ error: 'Gagal memasukkan hasil giling ke stok gudang' });
          }

          const incomingId = this.lastID;
          syncIncomingStockToStock(
            incomingId,
            milledGoods,
            outWeight,
            millDate,
            false,
            req.user.id,
            (syncErr) => {
              if (syncErr) {
                console.error('Warning: sync milled gelondong stock failed:', syncErr);
              }

              const nowIso = new Date().toISOString().slice(0, 19).replace('T', ' ');
              db.run(
                `UPDATE gelondong_stock
                 SET status = 'milled',
                     jasa_giling_name = ?,
                     milled_at = ?,
                     milled_date = ?,
                     milled_goods_name = ?,
                     milled_code = ?,
                     milled_weight = ?,
                     ongkos_giling_per_kg = ?,
                     ongkos_giling_total = ?,
                     incoming_stock_id = ?,
                     jasa_dp_awal = ?,
                     jasa_sisa_dp = ?,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?`,
                [
                  jasaName,
                  nowIso,
                  millDate,
                  milledGoods,
                  milledCode,
                  outWeight,
                  ongkosRate,
                  ongkosTotal,
                  incomingId,
                  jasaDpAwal,
                  jasaSisaDp,
                  id,
                ],
                (updErr) => {
                  if (updErr) {
                    console.error('Error marking gelondong milled:', updErr);
                    return res.status(500).json({ error: 'Gagal menandai gelondong sudah digiling' });
                  }
                  const sendOk = () =>
                    res.json({
                      message: 'Gelondong berhasil digiling dan masuk stok gudang',
                      incoming_stock_id: incomingId,
                      costing: {
                        buy_total: buyTotal,
                        ongkos_giling_total: ongkosTotal,
                        hpp_total: hppTotal,
                        hpp_per_kg: hppPerKg,
                        milled_weight: outWeight,
                        susut_kg: susutKg,
                      },
                    });
                  db.run(
                    `UPDATE gelondong_stock
                     SET jasa_dp_awal = ?, jasa_sisa_dp = ?, updated_at = CURRENT_TIMESTAMP
                     WHERE TRIM(jasa_giling_name) = ? AND milled_date = ? AND status = 'milled'`,
                    [jasaDpAwal, jasaSisaDp, jasaName, millDate],
                    (syncDpErr) => {
                      if (syncDpErr) {
                        console.error('Warning: sync jasa giling DP failed:', syncDpErr);
                      }
                      sendOk();
                    }
                  );
                }
              );
            },
            null
          );
        }
      );
      });
    });
  });
});

router.put('/gelondong-stock/:id/restore', (req, res) => {
  ensureGelondongStockTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel stok gelondong belum siap' });
    }

    const { id } = req.params;
    db.get('SELECT * FROM gelondong_stock WHERE id = ?', [id], (findErr, row) => {
      if (findErr) {
        return res.status(500).json({ error: 'Error mengambil data gelondong' });
      }
      if (!row) return res.status(404).json({ error: 'Data gelondong tidak ditemukan' });
      if (String(row.status) !== 'milled') {
        return res.status(400).json({ error: 'Hanya data sudah digiling yang bisa dikembalikan' });
      }

      const finishRestore = () => {
        db.run(
          `UPDATE gelondong_stock
           SET status = 'at_mill',
               milled_at = NULL,
               milled_date = NULL,
               milled_goods_name = NULL,
               milled_code = NULL,
               milled_weight = NULL,
               incoming_stock_id = NULL,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [id],
          (updErr) => {
            if (updErr) {
              return res.status(500).json({ error: 'Gagal mengembalikan status gelondong' });
            }
            res.json({ message: 'Gelondong dikembalikan ke daftar di jasa giling' });
          }
        );
      };

      if (!row.incoming_stock_id) {
        return finishRestore();
      }

      db.get('SELECT * FROM incoming_stock WHERE id = ?', [row.incoming_stock_id], (inErr, incoming) => {
        if (inErr) {
          return res.status(500).json({ error: 'Error memeriksa stok gudang terkait' });
        }
        if (!incoming) {
          return finishRestore();
        }

        removeStockFromIncomingStock(
          incoming.goods_name,
          Number(incoming.weight) || 0,
          incoming.arrival_date,
          false,
          (rmErr) => {
            if (rmErr) {
              console.error('Warning: remove milled stock failed:', rmErr);
            }
            db.run('DELETE FROM incoming_stock WHERE id = ?', [row.incoming_stock_id], (delErr) => {
              if (delErr) {
                return res.status(500).json({ error: 'Gagal menghapus stok gudang hasil giling' });
              }
              finishRestore();
            });
          },
          null
        );
      });
    });
  });
});

/** Update barang masuk (hanya status at_mill / belum digiling). */
router.put('/gelondong-stock/:id', (req, res) => {
  ensureGelondongStockTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel stok gelondong belum siap' });
    }

    const { id } = req.params;
    const {
      supplier_gelas_name,
      arrival_date,
      goods_name,
      weight,
      jumlah_karung,
      buy_price_per_kg,
      information,
      potongan_persen,
      dp_awal,
      sisa_dp,
    } = req.body || {};

    db.get('SELECT * FROM gelondong_stock WHERE id = ?', [id], (findErr, row) => {
      if (findErr) {
        console.error('Error fetching gelondong row:', findErr);
        return res.status(500).json({ error: 'Error mengambil data gelondong' });
      }
      if (!row) return res.status(404).json({ error: 'Data gelondong tidak ditemukan' });
      if (String(row.status) === 'milled') {
        return res.status(400).json({
          error: 'Data sudah digiling tidak bisa diubah. Kembalikan dulu, lalu edit.',
        });
      }

      const supplierStr = isBlank(supplier_gelas_name)
        ? String(row.supplier_gelas_name || '').trim()
        : String(supplier_gelas_name).trim();
      const dateStr = isBlank(arrival_date)
        ? String(row.arrival_date || '').slice(0, 10)
        : String(arrival_date).slice(0, 10);
      const goodsName = isBlank(goods_name)
        ? String(row.goods_name || '').trim()
        : String(goods_name).trim();
      const weightNum =
        weight === undefined || weight === null || weight === ''
          ? Math.max(0, parseFloat(row.weight) || 0)
          : Math.max(0, parseFloat(weight) || 0);
      const karungNum =
        jumlah_karung === undefined || jumlah_karung === null || jumlah_karung === ''
          ? Math.max(0, parseInt(row.jumlah_karung, 10) || 0)
          : Math.max(0, parseInt(jumlah_karung, 10) || 0);
      const buyPrice =
        buy_price_per_kg === undefined || buy_price_per_kg === null || buy_price_per_kg === ''
          ? Math.max(0, parseFloat(row.buy_price_per_kg) || 0)
          : Math.max(0, parseFloat(buy_price_per_kg) || 0);
      const potonganNum =
        potongan_persen === undefined || potongan_persen === null || potongan_persen === ''
          ? Math.min(100, Math.max(0, parseFloat(row.potongan_persen) || 0))
          : Math.min(100, Math.max(0, parseFloat(potongan_persen) || 0));
      const dpAwalNum =
        dp_awal === undefined || dp_awal === null || dp_awal === ''
          ? parseGelondongMoney(row.dp_awal, 0)
          : parseGelondongMoney(dp_awal, 0);
      const sisaDpNum =
        sisa_dp === undefined || sisa_dp === null || sisa_dp === ''
          ? parseGelondongMoney(row.sisa_dp, 0)
          : parseGelondongMoney(sisa_dp, 0);
      const infoStr =
        information === undefined || information === null
          ? row.information || null
          : String(information).trim() || null;

      if (!supplierStr || !dateStr || !goodsName || weightNum <= 0) {
        return res.status(400).json({
          error: 'Supplier, tanggal, jenis barang, dan tonase > 0 wajib diisi',
        });
      }

      const buyTotal = gelondongLineTotal(weightNum, buyPrice, potonganNum);

      db.run(
        `UPDATE gelondong_stock
         SET supplier_gelas_name = ?,
             arrival_date = ?,
             goods_name = ?,
             weight = ?,
             jumlah_karung = ?,
             buy_price_per_kg = ?,
             buy_total = ?,
             information = ?,
             potongan_persen = ?,
             dp_awal = ?,
             sisa_dp = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          supplierStr,
          dateStr,
          goodsName,
          weightNum,
          karungNum,
          buyPrice,
          buyTotal,
          infoStr,
          potonganNum,
          dpAwalNum,
          sisaDpNum,
          id,
        ],
        function (updErr) {
          if (updErr) {
            console.error('Error updating gelondong stock:', updErr);
            return res.status(500).json({ error: 'Gagal mengubah data gelondong' });
          }

          const syncNotaDp = (done) => {
            const oldSupplier = String(row.supplier_gelas_name || '').trim();
            const oldDate = String(row.arrival_date || '').slice(0, 10);
            db.run(
              `UPDATE gelondong_stock
               SET dp_awal = ?, sisa_dp = ?, updated_at = CURRENT_TIMESTAMP
               WHERE arrival_date = ? AND TRIM(COALESCE(supplier_gelas_name, '')) = ?
                 AND status = 'at_mill'`,
              [dpAwalNum, sisaDpNum, dateStr, supplierStr],
              () => {
                if (oldSupplier && oldDate && (oldSupplier !== supplierStr || oldDate !== dateStr)) {
                  db.run(
                    `UPDATE gelondong_stock
                     SET dp_awal = ?, sisa_dp = ?, updated_at = CURRENT_TIMESTAMP
                     WHERE arrival_date = ? AND TRIM(COALESCE(supplier_gelas_name, '')) = ?
                       AND status = 'at_mill' AND id != ?`,
                    [
                      parseGelondongMoney(row.dp_awal, 0),
                      parseGelondongMoney(row.sisa_dp, 0),
                      oldDate,
                      oldSupplier,
                      id,
                    ],
                    () => done()
                  );
                } else {
                  done();
                }
              }
            );
          };

          syncNotaDp(() => {
            db.get('SELECT * FROM gelondong_stock WHERE id = ?', [id], (getErr, updated) => {
              if (getErr) {
                return res.status(500).json({ error: 'Gagal mengambil data gelondong' });
              }
              res.json({ message: 'Data gelondong berhasil diubah', data: updated });
            });
          });
        }
      );
    });
  });
});

router.delete('/gelondong-stock/:id', (req, res) => {
  ensureGelondongStockTable((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel stok gelondong belum siap' });
    }

    const { id } = req.params;
    db.get('SELECT * FROM gelondong_stock WHERE id = ?', [id], (findErr, row) => {
      if (findErr) {
        return res.status(500).json({ error: 'Error mengambil data gelondong' });
      }
      if (!row) return res.status(404).json({ error: 'Data gelondong tidak ditemukan' });
      if (String(row.status) === 'milled') {
        return res.status(400).json({
          error: 'Data sudah digiling tidak bisa dihapus langsung. Kembalikan dulu ke jasa giling.',
        });
      }

      db.run('DELETE FROM gelondong_stock WHERE id = ?', [id], function (delErr) {
        if (delErr) {
          return res.status(500).json({ error: 'Gagal menghapus data gelondong' });
        }
        res.json({ message: 'Data gelondong berhasil dihapus' });
      });
    });
  });
});

// ---------------------------------------------------------------------------
// Mix Stok: keluarkan lot tertentu → campur → masuk stok utama LAM-jenis-tanggal
// ---------------------------------------------------------------------------
const buildMixCode = (goodsName, dateStr) => {
  const goods = String(goodsName || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
  const parts = String(dateStr || '').slice(0, 10).split('-');
  const day =
    parts.length === 3 ? `${parts[2]}` : String(dateStr || '').replace(/-/g, '').slice(-2);
  return `LAM-${goods}-${day}`;
};

const ensureUniqueMixCode = (baseCode, callback) => {
  const tryCode = (code, suffix) => {
    const candidate = suffix <= 1 ? code : `${code}-${suffix}`;
    db.get(
      `SELECT id FROM incoming_stock WHERE UPPER(TRIM(code)) = UPPER(TRIM(?)) LIMIT 1`,
      [candidate],
      (err, row) => {
        if (err) return callback(err);
        if (!row) return callback(null, candidate);
        tryCode(code, suffix + 1);
      }
    );
  };
  tryCode(baseCode, 1);
};

router.get('/mix-stock/lots', (req, res) => {
  const productName = String(req.query.product || req.query.product_name || '').trim();
  if (!productName) {
    return res.status(400).json({ error: 'Nama produk wajib diisi' });
  }

  fetchLotsWithRemainingForProduct(productName, [], (err, forCut) => {
    if (err) {
      console.error('Error fetching mix stock lots:', err);
      return res.status(500).json({ error: err.message || 'Gagal mengambil lot stok' });
    }

    const data = (forCut || []).map((lot) => ({
      incoming_stock_id: lot.id,
      supplier_code: lot.code || '',
      supplier_name: lot.supplier_name || '',
      goods_name: lot.goods_name || productName,
      arrival_date: lot.arrival_date || '',
      weight: toNumber(lot.remaining_weight ?? lot.weight),
      jumlah_karung: toNumber(lot.remaining_karung ?? lot.jumlah_karung),
      buy_price: toNumber(lot.price_per_kg),
    }));

    res.json({ data });
  });
});

router.post('/mix-stock', (req, res) => {
  const {
    mix_date,
    result_goods_name,
    sources,
    information,
    ongkos_mix_per_kg,
  } = req.body || {};

  const mixDate = String(mix_date || '').slice(0, 10);
  const resultGoods = String(result_goods_name || '').trim().toUpperCase();
  const sourceList = Array.isArray(sources) ? sources : [];
  const ongkosMixPerKg = Math.max(0, parseFloat(ongkos_mix_per_kg) || 0);

  if (!mixDate) {
    return res.status(400).json({ error: 'Tanggal mix wajib diisi' });
  }
  if (!resultGoods) {
    return res.status(400).json({ error: 'Jenis barang hasil mix wajib dipilih' });
  }
  if (sourceList.length === 0) {
    return res.status(400).json({ error: 'Pilih minimal 1 lot sumber untuk di-mix' });
  }

  const normalizedSources = [];
  for (const raw of sourceList) {
    const productName = String(raw.product_name || raw.goods_name || '').trim();
    const supplierCode = String(raw.supplier_code || '').trim();
    const weightNum = Math.round((parseFloat(raw.weight) || 0) * 1000) / 1000;
    const karungNum = Math.max(0, parseInt(raw.jumlah_karung, 10) || 0);
    const buyPrice = Math.max(0, parseFloat(raw.buy_price) || 0);
    if (!productName || !supplierCode) {
      return res.status(400).json({ error: 'Setiap sumber wajib punya produk dan kode' });
    }
    if (weightNum <= 0) {
      return res.status(400).json({ error: `Berat ambil untuk ${supplierCode} harus > 0` });
    }
    if (karungNum <= 0) {
      return res.status(400).json({ error: `Karung ambil untuk ${supplierCode} harus > 0` });
    }
    const incomingId = Number(raw.incoming_stock_id) || 0;
    normalizedSources.push({
      product_name: productName,
      supplier_code: supplierCode,
      weight: weightNum,
      jumlah_karung: karungNum,
      buy_price: buyPrice,
      incoming_stock_id: incomingId > 0 ? incomingId : 0,
    });
  }

  // Validasi sisa stok per sumber
  const validateNext = (index) => {
    if (index >= normalizedSources.length) {
      return createMix();
    }
    const src = normalizedSources[index];
    fetchLotsWithRemainingForProduct(src.product_name, [src.supplier_code], (err, forCut) => {
      if (err) {
        return res.status(500).json({ error: err.message || 'Gagal validasi stok sumber' });
      }
      const availableWeight = (forCut || []).reduce((sum, lot) => sum + toNumber(lot.weight), 0);
      const availableKarung = (forCut || []).reduce((sum, lot) => sum + toNumber(lot.jumlah_karung), 0);
      if (src.weight > availableWeight + 0.0001) {
        return res.status(400).json({
          error: `Stok ${src.product_name} / ${src.supplier_code} tidak cukup (tersedia ${availableWeight} kg)`,
        });
      }
      if (src.jumlah_karung > availableKarung) {
        return res.status(400).json({
          error: `Karung ${src.product_name} / ${src.supplier_code} tidak cukup (tersedia ${availableKarung})`,
        });
      }
      if ((forCut || []).length > 0 && src.buy_price <= 0) {
        src.buy_price = toNumber(forCut[0].price_per_kg);
      }
      validateNext(index + 1);
    });
  };

  const createMix = () => {
    const totalWeight = normalizedSources.reduce((sum, s) => sum + s.weight, 0);
    const totalKarung = normalizedSources.reduce((sum, s) => sum + s.jumlah_karung, 0);
    const totalValue = normalizedSources.reduce((sum, s) => {
      if (s.weight > 0 && s.buy_price > 0) return sum + s.weight * s.buy_price;
      return sum;
    }, 0);
    // Rata-rata tertimbang sama seperti H.Beli di Catat Barang Keluar
    const avgBuy =
      (totalWeight > 0 && totalValue > 0 ? totalValue / totalWeight : 0) + ongkosMixPerKg;
    const baseCode = buildMixCode(resultGoods, mixDate);

    ensureUniqueMixCode(baseCode, (codeErr, mixCode) => {
      if (codeErr) {
        console.error('Error ensuring mix code:', codeErr);
        return res.status(500).json({ error: 'Gagal membuat kode mix' });
      }

      const infoText =
        String(information || '').trim() ||
        `Hasil mix dari: ${normalizedSources
          .map((s) => `${s.product_name}/${s.supplier_code} ${s.weight}kg`)
          .join('; ')}`;

      const insertOutgoingNext = (index, outgoingIds) => {
        if (index >= normalizedSources.length) {
          return insertIncoming(outgoingIds);
        }
        const src = normalizedSources[index];
        const mixLotCuts = stringifyLotCuts([
          {
            incoming_stock_id: src.incoming_stock_id || null,
            incoming_stock_ids: src.incoming_stock_id ? [src.incoming_stock_id] : [],
            code: src.supplier_code,
            weight: src.weight,
            karung: src.jumlah_karung,
          },
        ]);
        db.run(
          `INSERT INTO outgoing_stock
             (customer_name, customer_address, departure_date, account_name, product_name, supplier_code,
              nama_sopir, jenis_kendaraan, plat_nomor, weight, speleng, quantity,
              buy_price, sell_price, revenue_before_fee, revenue_after_fee, payment_status,
              information, created_by, dp_awal, sisa_dp, ongkos, lot_cuts)
           VALUES (?, '', ?, 'MIX STOK', ?, ?, '', '', '', ?, 0, ?, ?, 0, 0, 0, 'paid', ?, ?, 0, 0, 0, ?)`,
          [
            'MIX STOK',
            mixDate,
            src.product_name,
            src.supplier_code,
            src.weight,
            src.jumlah_karung,
            src.buy_price,
            `Mix → ${mixCode}`,
            req.user.id,
            mixLotCuts,
          ],
          function (outErr) {
            if (outErr) {
              console.error('Error inserting mix outgoing:', outErr);
              return res.status(500).json({ error: 'Gagal mencatat pengeluaran sumber mix' });
            }
            insertOutgoingNext(index + 1, [...outgoingIds, this.lastID]);
          }
        );
      };

      const insertIncoming = (outgoingIds) => {
        const totalPrice = Math.round(totalWeight * avgBuy * 1000) / 1000;
        db.run(
          `INSERT INTO incoming_stock
             (supplier_name, goods_name, weight, price_per_kg, total_price, code, arrival_date, information,
              is_return_goods, return_reason, return_type, jumlah_karung, created_by, price,
              dp_awal, sisa_dp, potongan_persen)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', NULL, ?, ?, ?, 0, 0, 0)`,
          [
            'MIX STOK',
            resultGoods,
            totalWeight,
            avgBuy,
            totalPrice,
            mixCode,
            mixDate,
            infoText,
            totalKarung,
            req.user.id,
            avgBuy,
          ],
          function (inErr) {
            if (inErr) {
              console.error('Error inserting mix incoming:', inErr);
              return res.status(500).json({ error: 'Gagal memasukkan hasil mix ke stok utama' });
            }

            const incomingId = this.lastID;
            syncIncomingStockToStock(
              incomingId,
              resultGoods,
              totalWeight,
              mixDate,
              false,
              req.user.id,
              (syncErr) => {
                if (syncErr) {
                  console.error('Warning: sync mix stock failed:', syncErr);
                }
                recalculateStock((recalcErr) => {
                  if (recalcErr) {
                    console.error('Warning: recalculate after mix failed:', recalcErr);
                  }
                  res.json({
                    message: 'Mix stok berhasil',
                    data: {
                      incoming_stock_id: incomingId,
                      outgoing_ids: outgoingIds,
                      code: mixCode,
                      goods_name: resultGoods,
                      weight: totalWeight,
                      jumlah_karung: totalKarung,
                      buy_price_per_kg: avgBuy,
                      mix_date: mixDate,
                    },
                  });
                });
              },
              null
            );
          }
        );
      };

      insertOutgoingNext(0, []);
    });
  };

  validateNext(0);
});

const {
  ensureJadwalTables,
  loadAllJadwalData,
  mapDriver,
  mapFactory,
  mapSchedule,
  toSqlDateTime,
  toSqlDate,
} = require('../utils/jadwalPengambilan');

const newJadwalId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Ambil semua data jadwal pengambilan (driver, pabrik, jadwal) dari DB. */
router.get('/jadwal-pengambilan', (req, res) => {
  loadAllJadwalData((err, data) => {
    if (err) {
      console.error('Error loading jadwal pengambilan:', err);
      return res.status(500).json({ error: 'Gagal mengambil data jadwal pengambilan' });
    }
    res.json({ data });
  });
});

/**
 * Import / migrasi bulk: ganti seluruh data jadwal di DB.
 * Dipakai saat migrasi dari localStorage atau restore cadangan.
 */
router.put('/jadwal-pengambilan', (req, res) => {
  ensureJadwalTables((readyErr) => {
    if (readyErr) {
      return res.status(500).json({ error: 'Tabel jadwal belum siap' });
    }

    const body = req.body || {};
    const drivers = Array.isArray(body.drivers) ? body.drivers : [];
    const factories = Array.isArray(body.factories) ? body.factories : [];
    const schedules = Array.isArray(body.schedules) ? body.schedules : [];

    const clearAndInsert = () => {
      db.run('DELETE FROM jadwal_schedules', [], (sDelErr) => {
        if (sDelErr) {
          console.error('Error clearing jadwal_schedules:', sDelErr);
          return res.status(500).json({ error: 'Gagal menyimpan jadwal' });
        }
        db.run('DELETE FROM jadwal_drivers', [], (dDelErr) => {
          if (dDelErr) {
            console.error('Error clearing jadwal_drivers:', dDelErr);
            return res.status(500).json({ error: 'Gagal menyimpan jadwal' });
          }
          db.run('DELETE FROM jadwal_factories', [], (fDelErr) => {
            if (fDelErr) {
              console.error('Error clearing jadwal_factories:', fDelErr);
              return res.status(500).json({ error: 'Gagal menyimpan jadwal' });
            }

            const insertDrivers = (index, done) => {
              if (index >= drivers.length) return done();
              const d = drivers[index];
              const name = String(d.name || '').trim();
              if (!name) return insertDrivers(index + 1, done);
              const id = String(d.id || newJadwalId()).slice(0, 64);
              const createdAt = toSqlDateTime(d.createdAt);
              db.run(
                `INSERT INTO jadwal_drivers (id, name, phone, vehicle, plate_number, created_at)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [
                  id,
                  name,
                  String(d.phone || '').trim().slice(0, 100),
                  String(d.vehicle || '').trim().slice(0, 255),
                  String(d.plateNumber || '').trim().slice(0, 100),
                  createdAt,
                ],
                (err) => {
                  if (err) return done(err);
                  insertDrivers(index + 1, done);
                }
              );
            };

            const insertFactories = (index, done) => {
              if (index >= factories.length) return done();
              const f = factories[index];
              const name = String(f.name || '').trim();
              if (!name) return insertFactories(index + 1, done);
              const id = String(f.id || newJadwalId()).slice(0, 64);
              const createdAt = toSqlDateTime(f.createdAt);
              db.run(
                `INSERT INTO jadwal_factories (id, name, address, phone, contact_person, created_at)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [
                  id,
                  name,
                  String(f.address || '').trim(),
                  String(f.phone || '').trim().slice(0, 100),
                  String(f.contactPerson || '').trim().slice(0, 255),
                  createdAt,
                ],
                (err) => {
                  if (err) return done(err);
                  insertFactories(index + 1, done);
                }
              );
            };

            const insertSchedules = (index, done) => {
              if (index >= schedules.length) return done();
              const s = schedules[index];
              const id = String(s.id || newJadwalId()).slice(0, 64);
              const createdAt = toSqlDateTime(s.createdAt);
              const date = toSqlDate(s.date);
              const supplierId = String(s.supplierId || '').slice(0, 64);
              const driverId = String(s.driverId || '').slice(0, 64);
              if (!date || !supplierId || !driverId) return insertSchedules(index + 1, done);
              db.run(
                `INSERT INTO jadwal_schedules
                   (id, date, supplier_id, driver_id, factory_id, time, notes, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                  id,
                  date,
                  supplierId,
                  driverId,
                  String(s.factoryId || '').slice(0, 64) || null,
                  String(s.time || '').slice(0, 20),
                  String(s.notes || ''),
                  createdAt,
                ],
                (err) => {
                  if (err) return done(err);
                  insertSchedules(index + 1, done);
                }
              );
            };

            insertDrivers(0, (dErr) => {
              if (dErr) {
                console.error('Error inserting jadwal drivers:', dErr);
                return res.status(500).json({
                  error: 'Gagal menyimpan driver',
                  detail: dErr.message || String(dErr),
                });
              }
              insertFactories(0, (fErr) => {
                if (fErr) {
                  console.error('Error inserting jadwal factories:', fErr);
                  return res.status(500).json({
                    error: 'Gagal menyimpan pabrik',
                    detail: fErr.message || String(fErr),
                  });
                }
                insertSchedules(0, (sErr) => {
                  if (sErr) {
                    console.error('Error inserting jadwal schedules:', sErr);
                    return res.status(500).json({
                      error: 'Gagal menyimpan jadwal',
                      detail: sErr.message || String(sErr),
                    });
                  }
                  loadAllJadwalData((loadErr, data) => {
                    if (loadErr) {
                      return res.json({ message: 'Jadwal berhasil disimpan' });
                    }
                    res.json({ message: 'Jadwal berhasil disimpan', data });
                  });
                });
              });
            });
          });
        });
      });
    };

    clearAndInsert();
  });
});

router.post('/jadwal-pengambilan/drivers', (req, res) => {
  ensureJadwalTables((readyErr) => {
    if (readyErr) return res.status(500).json({ error: 'Tabel jadwal belum siap' });
    const { name, phone, vehicle, plateNumber } = req.body || {};
    if (!String(name || '').trim()) {
      return res.status(400).json({ error: 'Nama driver wajib diisi' });
    }
    const id = newJadwalId();
    const createdAt = toSqlDateTime(null);
    db.run(
      `INSERT INTO jadwal_drivers (id, name, phone, vehicle, plate_number, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        id,
        String(name).trim(),
        String(phone || '').trim().slice(0, 100),
        String(vehicle || '').trim().slice(0, 255),
        String(plateNumber || '').trim().slice(0, 100),
        createdAt,
      ],
      (err) => {
        if (err) {
          console.error('Error creating jadwal driver:', err);
          return res.status(500).json({
            error: 'Gagal menambah driver',
            detail: err.message || String(err),
          });
        }
        db.get('SELECT * FROM jadwal_drivers WHERE id = ?', [id], (getErr, row) => {
          if (getErr || !row) {
            return res.json({
              data: {
                id,
                name: String(name).trim(),
                phone: String(phone || '').trim(),
                vehicle: String(vehicle || '').trim(),
                plateNumber: String(plateNumber || '').trim(),
                createdAt,
              },
            });
          }
          res.json({ data: mapDriver(row) });
        });
      }
    );
  });
});

router.put('/jadwal-pengambilan/drivers/:id', (req, res) => {
  ensureJadwalTables((readyErr) => {
    if (readyErr) return res.status(500).json({ error: 'Tabel jadwal belum siap' });
    const { id } = req.params;
    const { name, phone, vehicle, plateNumber } = req.body || {};
    if (!String(name || '').trim()) {
      return res.status(400).json({ error: 'Nama driver wajib diisi' });
    }
    db.run(
      `UPDATE jadwal_drivers
       SET name = ?, phone = ?, vehicle = ?, plate_number = ?
       WHERE id = ?`,
      [
        String(name).trim(),
        String(phone || '').trim(),
        String(vehicle || '').trim(),
        String(plateNumber || '').trim(),
        id,
      ],
      function (err) {
        if (err) {
          console.error('Error updating jadwal driver:', err);
          return res.status(500).json({ error: 'Gagal mengubah driver' });
        }
        if (!this.changes) return res.status(404).json({ error: 'Driver tidak ditemukan' });
        db.get('SELECT * FROM jadwal_drivers WHERE id = ?', [id], (getErr, row) => {
          if (getErr || !row) return res.json({ message: 'Driver diperbarui' });
          res.json({ data: mapDriver(row) });
        });
      }
    );
  });
});

router.delete('/jadwal-pengambilan/drivers/:id', (req, res) => {
  ensureJadwalTables((readyErr) => {
    if (readyErr) return res.status(500).json({ error: 'Tabel jadwal belum siap' });
    const { id } = req.params;
    db.run('DELETE FROM jadwal_schedules WHERE driver_id = ?', [id], (sErr) => {
      if (sErr) {
        console.error('Error deleting schedules for driver:', sErr);
        return res.status(500).json({ error: 'Gagal menghapus jadwal terkait driver' });
      }
      db.run('DELETE FROM jadwal_drivers WHERE id = ?', [id], function (err) {
        if (err) {
          console.error('Error deleting jadwal driver:', err);
          return res.status(500).json({ error: 'Gagal menghapus driver' });
        }
        res.json({ message: 'Driver dihapus', deleted: this.changes || 0 });
      });
    });
  });
});

router.post('/jadwal-pengambilan/factories', (req, res) => {
  ensureJadwalTables((readyErr) => {
    if (readyErr) return res.status(500).json({ error: 'Tabel jadwal belum siap' });
    const { name, address, phone, contactPerson } = req.body || {};
    if (!String(name || '').trim()) {
      return res.status(400).json({ error: 'Nama pabrik wajib diisi' });
    }
    const id = newJadwalId();
    const createdAt = toSqlDateTime(null);
    db.run(
      `INSERT INTO jadwal_factories (id, name, address, phone, contact_person, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        id,
        String(name).trim(),
        String(address || '').trim(),
        String(phone || '').trim().slice(0, 100),
        String(contactPerson || '').trim().slice(0, 255),
        createdAt,
      ],
      (err) => {
        if (err) {
          console.error('Error creating jadwal factory:', err);
          return res.status(500).json({ error: 'Gagal menambah pabrik' });
        }
        db.get('SELECT * FROM jadwal_factories WHERE id = ?', [id], (getErr, row) => {
          if (getErr || !row) {
            return res.json({
              data: {
                id,
                name: String(name).trim(),
                address: '',
                phone: '',
                contactPerson: '',
                createdAt,
              },
            });
          }
          res.json({ data: mapFactory(row) });
        });
      }
    );
  });
});

router.put('/jadwal-pengambilan/factories/:id', (req, res) => {
  ensureJadwalTables((readyErr) => {
    if (readyErr) return res.status(500).json({ error: 'Tabel jadwal belum siap' });
    const { id } = req.params;
    const { name, address, phone, contactPerson } = req.body || {};
    if (!String(name || '').trim()) {
      return res.status(400).json({ error: 'Nama pabrik wajib diisi' });
    }
    db.run(
      `UPDATE jadwal_factories
       SET name = ?, address = ?, phone = ?, contact_person = ?
       WHERE id = ?`,
      [
        String(name).trim(),
        String(address || '').trim(),
        String(phone || '').trim(),
        String(contactPerson || '').trim(),
        id,
      ],
      function (err) {
        if (err) {
          console.error('Error updating jadwal factory:', err);
          return res.status(500).json({ error: 'Gagal mengubah pabrik' });
        }
        if (!this.changes) return res.status(404).json({ error: 'Pabrik tidak ditemukan' });
        db.get('SELECT * FROM jadwal_factories WHERE id = ?', [id], (getErr, row) => {
          if (getErr || !row) return res.json({ message: 'Pabrik diperbarui' });
          res.json({ data: mapFactory(row) });
        });
      }
    );
  });
});

router.delete('/jadwal-pengambilan/factories/:id', (req, res) => {
  ensureJadwalTables((readyErr) => {
    if (readyErr) return res.status(500).json({ error: 'Tabel jadwal belum siap' });
    const { id } = req.params;
    db.run('DELETE FROM jadwal_schedules WHERE factory_id = ?', [id], (sErr) => {
      if (sErr) {
        console.error('Error deleting schedules for factory:', sErr);
        return res.status(500).json({ error: 'Gagal menghapus jadwal terkait pabrik' });
      }
      db.run('DELETE FROM jadwal_factories WHERE id = ?', [id], function (err) {
        if (err) {
          console.error('Error deleting jadwal factory:', err);
          return res.status(500).json({ error: 'Gagal menghapus pabrik' });
        }
        res.json({ message: 'Pabrik dihapus', deleted: this.changes || 0 });
      });
    });
  });
});

router.post('/jadwal-pengambilan/schedules', (req, res) => {
  ensureJadwalTables((readyErr) => {
    if (readyErr) return res.status(500).json({ error: 'Tabel jadwal belum siap' });
    const { date, supplierId, driverId, factoryId, time, notes } = req.body || {};
    if (!String(date || '').trim() || !String(supplierId || '').trim() || !String(driverId || '').trim()) {
      return res.status(400).json({ error: 'Tanggal, supplier, dan driver wajib diisi' });
    }
    const id = newJadwalId();
    const createdAt = toSqlDateTime(null);
    db.run(
      `INSERT INTO jadwal_schedules
         (id, date, supplier_id, driver_id, factory_id, time, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        toSqlDate(date),
        String(supplierId).slice(0, 64),
        String(driverId).slice(0, 64),
        String(factoryId || '').slice(0, 64) || null,
        String(time || '').slice(0, 20),
        String(notes || ''),
        createdAt,
      ],
      (err) => {
        if (err) {
          console.error('Error creating jadwal schedule:', err);
          return res.status(500).json({ error: 'Gagal menambah jadwal' });
        }
        db.get('SELECT * FROM jadwal_schedules WHERE id = ?', [id], (getErr, row) => {
          if (getErr || !row) {
            return res.json({
              data: {
                id,
                date: toSqlDate(date),
                supplierId: String(supplierId),
                driverId: String(driverId),
                factoryId: String(factoryId || ''),
                time: String(time || ''),
                notes: String(notes || ''),
                createdAt,
              },
            });
          }
          res.json({ data: mapSchedule(row) });
        });
      }
    );
  });
});

router.put('/jadwal-pengambilan/schedules/:id', (req, res) => {
  ensureJadwalTables((readyErr) => {
    if (readyErr) return res.status(500).json({ error: 'Tabel jadwal belum siap' });
    const { id } = req.params;
    const { date, supplierId, driverId, factoryId, time, notes } = req.body || {};
    if (!String(date || '').trim() || !String(supplierId || '').trim() || !String(driverId || '').trim()) {
      return res.status(400).json({ error: 'Tanggal, supplier, dan driver wajib diisi' });
    }
    db.run(
      `UPDATE jadwal_schedules
       SET date = ?, supplier_id = ?, driver_id = ?, factory_id = ?, time = ?, notes = ?
       WHERE id = ?`,
      [
        toSqlDate(date),
        String(supplierId).slice(0, 64),
        String(driverId).slice(0, 64),
        String(factoryId || '').slice(0, 64) || null,
        String(time || '').slice(0, 20),
        String(notes || ''),
        id,
      ],
      function (err) {
        if (err) {
          console.error('Error updating jadwal schedule:', err);
          return res.status(500).json({ error: 'Gagal mengubah jadwal' });
        }
        if (!this.changes) return res.status(404).json({ error: 'Jadwal tidak ditemukan' });
        db.get('SELECT * FROM jadwal_schedules WHERE id = ?', [id], (getErr, row) => {
          if (getErr || !row) return res.json({ message: 'Jadwal diperbarui' });
          res.json({ data: mapSchedule(row) });
        });
      }
    );
  });
});

router.delete('/jadwal-pengambilan/schedules/:id', (req, res) => {
  ensureJadwalTables((readyErr) => {
    if (readyErr) return res.status(500).json({ error: 'Tabel jadwal belum siap' });
    const { id } = req.params;
    db.run('DELETE FROM jadwal_schedules WHERE id = ?', [id], function (err) {
      if (err) {
        console.error('Error deleting jadwal schedule:', err);
        return res.status(500).json({ error: 'Gagal menghapus jadwal' });
      }
      res.json({ message: 'Jadwal dihapus', deleted: this.changes || 0 });
    });
  });
});

// One-time migration: restore incoming weights mutated by legacy potong-stok
runIncomingWeightRestoreMigration(
  restoreIncomingWeightsFromOutgoing,
  recalculateStock,
  () => {}
);

module.exports = router;

