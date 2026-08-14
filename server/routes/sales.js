const express = require('express');
const isBlankValue = (value) => value === undefined || value === null || value === '';
const toBarterFlag = (value) => {
  if (value === true || value === 1 || value === '1') return 1;
  return 0;
};

/** Simpan kode supplier utuh (boleh banyak kode dipisah koma). Jangan potong dengan ".....". */
const truncateSupplierCode = (value, maxLen = 4000) => {
  const text = String(value || '').trim();
  if (!text) return null;
  if (text.length <= maxLen) return text;
  // Ambil sebanyak mungkin kode utuh agar tidak putus di tengah kode
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  const kept = [];
  let len = 0;
  for (const part of parts) {
    const add = (kept.length ? 1 : 0) + part.length;
    if (len + add > maxLen) break;
    kept.push(part);
    len += add;
  }
  return kept.length > 0 ? kept.join(',') : text.slice(0, maxLen);
};

const { toNumber, normalizeOutgoingStockRow } = require('../utils/numberFormat');
const db = require('../database/db');
const { authenticateToken, checkRole } = require('../middleware/auth');
const { listProductTypes } = require('../utils/productTypes');
const { syncDemandAfterOutgoingChange } = require('../utils/syncDemandFromOutgoing');

const router = express.Router();

// All routes require authentication and sales role (or manager)
router.use(authenticateToken);
router.use(checkRole('sales'));

const { parseLocalDate } = require('../utils/dateUtils');
const {
  getCustomerDpBalance,
  reconcileCustomerDpAfterNota,
  reconcileCustomerDpRecords,
  reconcileAllCustomerDpData
} = require('../utils/customerDp');
const { computeNotaPayment } = require('../utils/notaPayment');
const { buildRekapPenjualan } = require('../utils/rekapPenjualan');
const { buildRekapPenjualanPdfBuffer } = require('../utils/rekapPenjualanPdf');
const { postTagihanCustomerPayment } = require('../utils/moneyMutation');
const accountingPost = require('../utils/accountingPost');
const {
  normalizeCode,
  fetchLotsWithRemainingForProduct,
  withRemainingStock,
  isRegularIncomingLot,
  aggregateStockInfoByCode,
  parseSupplierCodes,
  getProductAvailableWeight,
  formatReturnDisplayCode,
  isReturnIncomingLot,
} = require('../utils/stockAvailability');
const {
  customerBillableAmount,
  getBarterByNotaOut,
} = require('../utils/barterHelpers');

// Read-only product types for Stok Keluar dropdowns (managed in Purchasing)
router.get('/product-types', (req, res) => {
  listProductTypes((err, rows) => {
    if (err) {
      console.error('Error fetching product types for sales:', err);
      return res.status(500).json({ error: 'Error mengambil jenis barang' });
    }
    res.json({ data: rows || [] });
  });
});

// Helper function to sync outgoing stock to stock management (subtract from stock)
const syncOutgoingStockToStock = (goods_name, weight, departure_date, callback) => {
  const { year, month } = parseLocalDate(departure_date);

  // Find stock entry for this goods_name, month, and year
  db.get(
    'SELECT id, quantity FROM stock WHERE goods_name = ? AND month = ? AND year = ?',
    [goods_name, month, year],
    (err, existingStock) => {
      if (err) {
        console.error('Error checking existing stock:', err);
        return callback(err);
      }

      if (existingStock) {
        // Update existing stock by subtracting weight
        const newQuantity = Math.max(0, existingStock.quantity - weight);
        db.run(
          'UPDATE stock SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [newQuantity, existingStock.id],
          (updateErr) => {
            if (updateErr) {
              console.error('Error updating stock:', updateErr);
              return callback(updateErr);
            }
            console.log(`Stock updated: ${goods_name} - Month: ${month}/${year} - Subtracted: ${weight}kg - New Total: ${newQuantity}kg`);
            callback(null);
          }
        );
      } else {
        // If no stock entry exists, we can't subtract - log warning but don't fail
        console.warn(`Warning: No stock entry found for ${goods_name} - Month: ${month}/${year}. Cannot subtract outgoing stock.`);
        callback(null); // Don't fail the request, just log the warning
      }
    }
  );
};

// Helper function to restore stock when outgoing stock is deleted or updated
const restoreStockFromOutgoingStock = (goods_name, weight, departure_date, callback) => {
  const { year, month } = parseLocalDate(departure_date);

  db.get(
    'SELECT id, quantity FROM stock WHERE goods_name = ? AND month = ? AND year = ?',
    [goods_name, month, year],
    (err, existingStock) => {
      if (err || !existingStock) {
        // If stock doesn't exist, we can't restore - log warning but don't fail
        console.warn(`Warning: No stock entry found for ${goods_name} - Month: ${month}/${year}. Cannot restore stock.`);
        return callback(null);
      }

      const newQuantity = existingStock.quantity + weight;
      db.run(
        'UPDATE stock SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [newQuantity, existingStock.id],
        (updateErr) => {
          if (updateErr) {
            console.error('Error restoring stock:', updateErr);
            return callback(updateErr);
          }
          console.log(`Stock restored: ${goods_name} - Month: ${month}/${year} - Added: ${weight}kg - New Total: ${newQuantity}kg`);
          callback(null);
        }
      );
    }
  );
};

const normalizeCodeLocal = normalizeCode;

const fetchIncomingStocksForCut = (productName, supplierCodes, callback, options = {}) => {
  const normalizedCodes = [...new Set(supplierCodes.map(normalizeCodeLocal).filter(Boolean))];
  if (normalizedCodes.length === 0) {
    return callback(new Error('Kode supplier wajib dipilih'));
  }

  fetchLotsWithRemainingForProduct(productName, normalizedCodes, (err, lotsForCut) => {
    if (err) return callback(err);
    callback(null, lotsForCut || []);
  }, options);
};

const allocateStockCuts = (stocks, cutWeight, cutKarung) => {
  const totalAvailWeight = stocks.reduce((sum, row) => sum + (parseFloat(row.weight) || 0), 0);
  const totalAvailKarung = stocks.reduce((sum, row) => sum + (parseInt(row.jumlah_karung, 10) || 0), 0);
  const hasKarungStock = totalAvailKarung > 0;

  if (cutWeight > totalAvailWeight + 0.0001) {
    throw new Error(`Berat melebihi stok tersedia (${totalAvailWeight} kg)`);
  }
  if (hasKarungStock && cutKarung > totalAvailKarung) {
    throw new Error(`Jumlah karung melebihi stok tersedia (${totalAvailKarung} karung)`);
  }

  const allocations = [];
  let remainingWeight = cutWeight;
  let remainingKarung = hasKarungStock ? cutKarung : 0;

  stocks.forEach((stock, index) => {
    const stockWeight = parseFloat(stock.weight) || 0;
    const stockKarung = parseInt(stock.jumlah_karung, 10) || 0;
    const isLast = index === stocks.length - 1;

    let weightToCut;
    let karungToCut;

    if (isLast) {
      weightToCut = remainingWeight;
      karungToCut = hasKarungStock ? remainingKarung : 0;
    } else if (totalAvailWeight > 0) {
      const ratio = stockWeight / totalAvailWeight;
      weightToCut = Math.min(remainingWeight, Math.round(cutWeight * ratio * 100) / 100, stockWeight);
      if (hasKarungStock) {
        karungToCut = Math.min(remainingKarung, Math.round(cutKarung * ratio), stockKarung);
      } else {
        karungToCut = 0;
      }
    } else {
      weightToCut = 0;
      karungToCut = 0;
    }

    weightToCut = Math.min(weightToCut, stockWeight);
    if (hasKarungStock) {
      karungToCut = Math.min(karungToCut, stockKarung);
    } else {
      karungToCut = 0;
    }

    if (weightToCut > 0 || karungToCut > 0) {
      allocations.push({
        id: stock.id,
        code: stock.code,
        cutWeight: weightToCut,
        cutKarung: karungToCut,
        pricePerKg: parseFloat(stock.price_per_kg) || 0
      });
      remainingWeight -= weightToCut;
      remainingKarung -= karungToCut;
    }
  });

  if (remainingWeight > 0.0001 || (hasKarungStock && remainingKarung > 0)) {
    throw new Error('Gagal mengalokasikan pemotongan stok');
  }

  return allocations;
};

// Potong stok no longer mutates incoming_stock weights (avoids double-count with masuk-keluar).
// Validation + allocation only; availability = original incoming − outgoing sales.

// Get all outgoing stock
router.get('/outgoing-stock', (req, res) => {
  db.all(
    `SELECT o.*, u.username as created_by_name 
     FROM outgoing_stock o 
     LEFT JOIN users u ON o.created_by = u.id 
     ORDER BY o.created_at DESC`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data' });
      }
      res.json({ data: (rows || []).map((row) => normalizeOutgoingStockRow(row)) });
    }
  );
});

router.post('/outgoing-stock', (req, res) => {
  const {
    customer_name,
    customer_address,
    departure_date,
    account_name,
    product_name,
    supplier_code,
    nama_sopir,
    jenis_kendaraan,
    plat_nomor,
    weight,
    speleng,
    quantity,
    buy_price,
    sell_price,
    revenue_before_fee,
    revenue_after_fee,
    payment_status,
    information,
    stock_already_cut,
    dp_awal,
    sisa_dp,
    ongkos,
    is_barter,
    nota_uid
  } = req.body;

  if (!customer_name || !departure_date || !account_name || !product_name || 
      !weight || !quantity || buy_price === undefined || buy_price === null || buy_price === '' ||
      sell_price === undefined || sell_price === null || sell_price === '' ||
      isBlankValue(revenue_before_fee) || isBlankValue(revenue_after_fee) || !payment_status) {
    return res.status(400).json({ error: 'Data tidak lengkap' });
  }

  if (!['paid', 'unpaid'].includes(payment_status)) {
    return res.status(400).json({ error: 'Status pembayaran tidak valid' });
  }

  const weightNum = parseFloat(weight);
  if (isNaN(weightNum) || weightNum <= 0) {
    return res.status(400).json({ error: 'Berat tidak valid' });
  }

  const spelengNum = speleng != null && speleng !== '' ? parseFloat(speleng) : 0;
  if (isNaN(spelengNum) || spelengNum < 0) {
    return res.status(400).json({ error: 'Speleng tidak valid' });
  }

  const dpAwalNum = dp_awal !== undefined && dp_awal !== null && dp_awal !== ''
    ? parseFloat(dp_awal)
    : 0;
  const sisaDpNum = sisa_dp !== undefined && sisa_dp !== null && sisa_dp !== ''
    ? parseFloat(sisa_dp)
    : 0;
  const ongkosNum = ongkos !== undefined && ongkos !== null && ongkos !== ''
    ? parseFloat(ongkos)
    : 0;
  const ongkosSafe = !isNaN(ongkosNum) && ongkosNum >= 0 ? ongkosNum : 0;
  const supplierCodeSafe = truncateSupplierCode(supplier_code);
  const isBarterFlag = toBarterFlag(is_barter);
  const notaUidSafe = String(nota_uid || '').trim() || null;
  const codesForCheck = parseSupplierCodes(supplierCodeSafe);

  const insertOutgoing = () => {
    db.run(
      `INSERT INTO outgoing_stock 
       (customer_name, customer_address, departure_date, account_name, product_name, supplier_code, nama_sopir, jenis_kendaraan, plat_nomor, weight, speleng, quantity, 
        buy_price, sell_price, revenue_before_fee, revenue_after_fee, payment_status, information, created_by, dp_awal, sisa_dp, ongkos, is_barter, nota_uid) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        customer_name, customer_address || '', departure_date, account_name, product_name, supplierCodeSafe, nama_sopir || '', jenis_kendaraan || '', plat_nomor || '', weightNum, spelengNum, quantity,
        buy_price, sell_price, revenue_before_fee, revenue_after_fee, payment_status,
        information || '', req.user.id, dpAwalNum, sisaDpNum, ongkosSafe, isBarterFlag, notaUidSafe
      ],
      function(err) {
        if (err) {
          console.error('Error saving outgoing stock:', err.message, err);
          const isDataTooLong =
            /data too long|ER_DATA_TOO_LONG/i.test(String(err.message || '')) ||
            err.code === 'ER_DATA_TOO_LONG';
          return res.status(500).json({
            error: isDataTooLong
              ? 'Kode supplier terlalu panjang'
              : 'Error menyimpan data',
            details: err.message,
          });
        }

        const newOutgoingId = this.lastID;
        accountingPost
          .postSaleOutgoing({
            outgoingId: newOutgoingId,
            productName: product_name,
            date: departure_date,
            quantityKg: weightNum,
            revenue: toNumber(revenue_after_fee),
            createdBy: req.user.id,
            customerName: customer_name,
          })
          .catch((jErr) => console.error('Jurnal penjualan gagal:', jErr.message));

        const finishResponse = () => {
          syncDemandAfterOutgoingChange({
            product_name,
            departure_date,
            customer_name,
            account_name,
          });
          reconcileCustomerDpAfterNota(customer_name, departure_date, (dpErr) => {
            if (dpErr) {
              console.error('Warning: Error reconciling customer DP:', dpErr);
            }
            res.json({
              message: 'Data berhasil ditambahkan',
              id: newOutgoingId
            });
          });
        };

        // Potong-stok no longer mutates incoming or stock cache — always sync on save.
        syncOutgoingStockToStock(product_name, weightNum, departure_date, (syncErr) => {
          if (syncErr) {
            console.error('Warning: Error syncing to stock management:', syncErr);
          }
          finishResponse();
        });
      }
    );
  };

  getProductAvailableWeight(product_name, codesForCheck, [], (availErr, available) => {
    if (availErr) {
      console.error('Error checking stock availability:', availErr);
      return res.status(500).json({ error: 'Error memeriksa stok tersedia' });
    }
    const sisa = Number(available) || 0;
    if (weightNum > sisa + 0.001) {
      const kodeLabel = codesForCheck.length > 0 ? ` (kode: ${codesForCheck.join(', ')})` : '';
      return res.status(400).json({
        error: `Stok tidak cukup untuk ${product_name}${kodeLabel}. Sisa tersedia ${sisa} kg, diminta ${weightNum} kg. Periksa Barang Masuk / koreksi nota lama yang minus.`,
        available: sisa,
        requested: weightNum,
      });
    }
    insertOutgoing();
  });
});

// Update outgoing stock
router.put('/outgoing-stock/:id', (req, res) => {
  const { id } = req.params;
  const {
    customer_name,
    customer_address,
    departure_date,
    account_name,
    product_name,
    supplier_code,
    nama_sopir,
    jenis_kendaraan,
    plat_nomor,
    weight,
    speleng,
    quantity,
    buy_price,
    sell_price,
    revenue_before_fee,
    revenue_after_fee,
    payment_status,
    information,
    dp_awal,
    sisa_dp,
    ongkos,
    is_barter,
    nota_uid
  } = req.body;

  if (!customer_name || !departure_date || !account_name || !product_name || 
      !weight || !quantity || buy_price === undefined || buy_price === null || buy_price === '' ||
      sell_price === undefined || sell_price === null || sell_price === '' ||
      isBlankValue(revenue_before_fee) || isBlankValue(revenue_after_fee) || !payment_status) {
    return res.status(400).json({ error: 'Data tidak lengkap' });
  }

  if (!['paid', 'unpaid'].includes(payment_status)) {
    return res.status(400).json({ error: 'Status pembayaran tidak valid' });
  }

  const weightNum = parseFloat(weight);
  if (isNaN(weightNum) || weightNum <= 0) {
    return res.status(400).json({ error: 'Berat tidak valid' });
  }

  const spelengNum = speleng != null && speleng !== '' ? parseFloat(speleng) : 0;
  if (isNaN(spelengNum) || spelengNum < 0) {
    return res.status(400).json({ error: 'Speleng tidak valid' });
  }

  const dpAwalProvided = dp_awal !== undefined && dp_awal !== null && dp_awal !== '';
  const sisaDpProvided = sisa_dp !== undefined && sisa_dp !== null && sisa_dp !== '';
  const ongkosProvided = ongkos !== undefined && ongkos !== null && ongkos !== '';
  const dpAwalNum = dpAwalProvided ? parseFloat(dp_awal) : 0;
  const sisaDpNum = sisaDpProvided ? parseFloat(sisa_dp) : 0;
  const ongkosNum = ongkosProvided ? parseFloat(ongkos) : 0;
  const dpAwalSafe = !isNaN(dpAwalNum) && dpAwalNum >= 0 ? dpAwalNum : 0;
  const sisaDpSafe = !isNaN(sisaDpNum) && sisaDpNum >= 0 ? sisaDpNum : 0;
  const ongkosSafe = !isNaN(ongkosNum) && ongkosNum >= 0 ? ongkosNum : 0;
  const isBarterProvided = is_barter !== undefined && is_barter !== null && is_barter !== '';
  const isBarterFlag = toBarterFlag(is_barter);
  const notaUidProvided = nota_uid !== undefined;
  const notaUidSafe = String(nota_uid || '').trim() || null;

  // Get old data first to restore stock
  db.get(
    'SELECT product_name, weight, departure_date, supplier_code, dp_awal, sisa_dp, ongkos, is_barter, nota_uid, bypass_warehouse FROM outgoing_stock WHERE id = ?',
    [id],
    (getErr, oldData) => {
      if (getErr) {
        return res.status(500).json({ error: 'Error mengambil data lama' });
      }
      if (!oldData) {
        return res.status(404).json({ error: 'Data tidak ditemukan' });
      }

      const finalDpAwal = dpAwalProvided ? dpAwalSafe : (Number(oldData.dp_awal) || 0);
      const finalSisaDp = sisaDpProvided ? sisaDpSafe : (Number(oldData.sisa_dp) || 0);
      const finalOngkos = ongkosProvided ? ongkosSafe : (Number(oldData.ongkos) || 0);
      const finalIsBarter = isBarterProvided ? isBarterFlag : toBarterFlag(oldData.is_barter);
      const finalNotaUid = notaUidProvided ? notaUidSafe : (oldData.nota_uid || null);
      const supplierCodeSafe =
        supplier_code !== undefined && supplier_code !== null
          ? truncateSupplierCode(supplier_code)
          : null;
      const codesForCheck = parseSupplierCodes(
        supplierCodeSafe != null ? supplierCodeSafe : oldData.supplier_code
      );
      const skipStockCheck =
        Number(oldData.bypass_warehouse) === 1 || oldData.bypass_warehouse === true;

      const applyUpdate = () => {
        // Restore old stock first
        restoreStockFromOutgoingStock(oldData.product_name, oldData.weight, oldData.departure_date, (restoreErr) => {
          if (restoreErr) {
            console.error('Warning: Error restoring old stock:', restoreErr);
          }

          // Update outgoing stock
          db.run(
            `UPDATE outgoing_stock 
             SET customer_name = ?, customer_address = ?, departure_date = ?, account_name = ?, product_name = ?, 
                 supplier_code = COALESCE(?, supplier_code), nama_sopir = ?, jenis_kendaraan = ?, plat_nomor = ?, weight = ?, speleng = ?, quantity = ?, buy_price = ?, sell_price = ?, 
                 revenue_before_fee = ?, revenue_after_fee = ?, payment_status = ?, information = ?, dp_awal = ?, sisa_dp = ?, ongkos = ?, is_barter = ?, nota_uid = ?
             WHERE id = ?`,
            [
              customer_name, customer_address || '', departure_date, account_name, product_name, supplierCodeSafe, nama_sopir || '', jenis_kendaraan || '', plat_nomor || '', weightNum, spelengNum, quantity,
              buy_price, sell_price, revenue_before_fee, revenue_after_fee, payment_status,
              information || '', finalDpAwal, finalSisaDp, finalOngkos, finalIsBarter, finalNotaUid, id
            ],
              function(updateErr) {
                if (updateErr) {
                  console.error('Error updating outgoing stock:', updateErr.message, updateErr);
                  const isDataTooLong =
                    /data too long|ER_DATA_TOO_LONG/i.test(String(updateErr.message || '')) ||
                    updateErr.code === 'ER_DATA_TOO_LONG';
                  return res.status(500).json({
                    error: isDataTooLong
                      ? 'Kode supplier terlalu panjang untuk disimpan. Silakan refresh halaman lalu coba lagi.'
                      : 'Error mengupdate data',
                    details: updateErr.message,
                  });
                }
              if (this.changes === 0) {
                return res.status(404).json({ error: 'Data tidak ditemukan' });
              }

              // Sync new stock (subtract new weight)
              syncOutgoingStockToStock(product_name, weightNum, departure_date, (syncErr) => {
                if (syncErr) {
                  console.error('Warning: Error syncing to stock management:', syncErr);
                }
              });

              // Re-sync jurnal & HPP penjualan
              accountingPost
                .removeSaleOutgoing(id)
                .then(() =>
                  accountingPost.postSaleOutgoing({
                    outgoingId: id,
                    productName: product_name,
                    date: departure_date,
                    quantityKg: weightNum,
                    revenue: toNumber(revenue_after_fee),
                    createdBy: req.user.id,
                    customerName: customer_name,
                  })
                )
                .catch((jErr) => console.error('Jurnal update penjualan gagal:', jErr.message));

              syncDemandAfterOutgoingChange([
                {
                  product_name: oldData.product_name,
                  departure_date: oldData.departure_date,
                  customer_name,
                  account_name,
                },
                {
                  product_name,
                  departure_date,
                  customer_name,
                  account_name,
                },
              ]);

              reconcileCustomerDpAfterNota(customer_name, departure_date, (dpErr) => {
                if (dpErr) {
                  console.error('Warning: Error reconciling customer DP:', dpErr);
                }
                res.json({ message: 'Data berhasil diupdate' });
              });
            }
          );
        });
      };

      if (skipStockCheck) {
        return applyUpdate();
      }

      getProductAvailableWeight(product_name, codesForCheck, [id], (availErr, available) => {
        if (availErr) {
          console.error('Error checking stock availability on update:', availErr);
          return res.status(500).json({ error: 'Error memeriksa stok tersedia' });
        }
        const sisa = Number(available) || 0;
        if (weightNum > sisa + 0.001) {
          const kodeLabel = codesForCheck.length > 0 ? ` (kode: ${codesForCheck.join(', ')})` : '';
          return res.status(400).json({
            error: `Stok tidak cukup untuk ${product_name}${kodeLabel}. Sisa tersedia ${sisa} kg, diminta ${weightNum} kg. Periksa Barang Masuk / koreksi nota lama yang minus.`,
            available: sisa,
            requested: weightNum,
          });
        }
        applyUpdate();
      });
    }
  );
});

// Delete outgoing stock
router.delete('/outgoing-stock/:id', (req, res) => {
  const { id } = req.params;

  // Get data first to restore stock
  db.get(
    'SELECT product_name, weight, departure_date, customer_name, bypass_warehouse, source_factory_return_id FROM outgoing_stock WHERE id = ?',
    [id],
    (getErr, data) => {
      if (getErr) {
        return res.status(500).json({ error: 'Error mengambil data' });
      }
      if (!data) {
        return res.status(404).json({ error: 'Data tidak ditemukan' });
      }

      // Delete outgoing stock
      db.run('DELETE FROM outgoing_stock WHERE id = ?', [id], function(deleteErr) {
        if (deleteErr) {
          return res.status(500).json({ error: 'Error menghapus data' });
        }
        if (this.changes === 0) {
          return res.status(404).json({ error: 'Data tidak ditemukan' });
        }

        const afterDelete = () => {
          accountingPost.removeSaleOutgoing(id).catch(() => {});
          syncDemandAfterOutgoingChange({
            product_name: data.product_name,
            departure_date: data.departure_date,
            customer_name: data.customer_name,
          });

          reconcileCustomerDpRecords(data.customer_name, (dpErr) => {
            if (dpErr) {
              console.error('Warning: Error reconciling customer DP:', dpErr);
            }
            res.json({ message: 'Data berhasil dihapus' });
          });
        };

        // Kirim langsung: jangan restore stok gudang; buka kembali retur sumber jika perlu
        if (Number(data.bypass_warehouse) === 1 || data.bypass_warehouse === true) {
          const sourceId = data.source_factory_return_id;
          if (sourceId) {
            db.run(
              `UPDATE outgoing_stock SET factory_return_taken_at = NULL WHERE id = ?`,
              [sourceId],
              () => afterDelete()
            );
          } else {
            afterDelete();
          }
          return;
        }

        // Restore stock
        restoreStockFromOutgoingStock(data.product_name, data.weight, data.departure_date, (restoreErr) => {
          if (restoreErr) {
            console.error('Warning: Error restoring stock:', restoreErr);
          }
          afterDelete();
        });
      });
    }
  );
});

// Get stock summary (read-only for sales)
router.get('/stock/summary', (req, res) => {
  // Calculate summary from incoming_stock (excluding return goods) - outgoing_stock for accuracy (same as purchasing)
  // This ensures deleted items from calendar are not counted and data is synchronized
  db.all(
    `SELECT 
      goods_name,
      SUM(weight) as total_quantity,
      'kg' as unit
     FROM incoming_stock
     WHERE is_return_goods = 0
       AND COALESCE(return_type, '') != 'supplier'
     GROUP BY goods_name`,
    [],
    (incomingErr, incomingRows) => {
      if (incomingErr) {
        console.error('Error fetching incoming stock for summary:', incomingErr);
        return res.status(500).json({ error: 'Error mengambil summary dari incoming stock' });
      }

      // Get all outgoing stock grouped by product_name
      db.all(
        `SELECT 
          product_name as goods_name,
          SUM(weight) as total_quantity
         FROM outgoing_stock
         WHERE COALESCE(bypass_warehouse, 0) = 0
         GROUP BY product_name`,
        [],
        (outgoingErr, outgoingRows) => {
          if (outgoingErr) {
            console.error('Error fetching outgoing stock for summary:', outgoingErr);
            return res.status(500).json({ error: 'Error mengambil summary dari outgoing stock' });
          }

          // Create a map to calculate net stock
          const stockMap = new Map();

          // Add incoming stock
          incomingRows.forEach((item) => {
            const quantity = typeof item.total_quantity === 'string' 
              ? parseFloat(item.total_quantity) 
              : (item.total_quantity || 0);
            stockMap.set(item.goods_name, {
              goods_name: item.goods_name,
              total_quantity: quantity,
              unit: item.unit || 'kg'
            });
          });

          // Subtract outgoing stock
          outgoingRows.forEach((item) => {
            const goodsName = item.goods_name;
            const quantity = typeof item.total_quantity === 'string'
              ? parseFloat(item.total_quantity)
              : (item.total_quantity || 0);
            if (stockMap.has(goodsName)) {
              stockMap.get(goodsName).total_quantity -= quantity;
            } else {
              // If no incoming stock exists, create entry with negative quantity
              stockMap.set(goodsName, {
                goods_name: goodsName,
                total_quantity: -quantity,
                unit: 'kg'
              });
            }
          });

          // Convert map to array and filter out items with 0 or negative quantity
          const summary = Array.from(stockMap.values())
            .filter(item => item.total_quantity > 0)
            .map(item => ({
              goods_name: item.goods_name,
              total_quantity: Math.max(0, item.total_quantity),
              unit: item.unit
            }))
            .sort((a, b) => b.total_quantity - a.total_quantity);

          // Calculate total for logging
          const calculatedTotal = summary.reduce((sum, item) => sum + item.total_quantity, 0);
          console.log(`Sales: Stock summary calculated from incoming-outgoing: ${summary.length} items, total: ${calculatedTotal} kg`);
          res.json({ data: summary });
        }
      );
    }
  );
});

// Get total warehouse stock (calculate from ALL incoming_stock - outgoing_stock for accuracy, same as purchasing)
// This ensures deleted items from calendar are not counted and data is synchronized
// Total Warehouse = (New Goods - Outgoing) + Return Goods = All Incoming - Outgoing
router.get('/stock/total', (req, res) => {
  console.log('[SALES/STOCK/TOTAL] Endpoint called');
  // Calculate from ALL incoming_stock (new goods + return factory) - outgoing_stock
  // Exclude retur supplier (weight 0 / not warehouse stock)
  db.get(
    `SELECT SUM(weight) as total FROM incoming_stock
     WHERE COALESCE(return_type, '') != 'supplier'`,
    [],
    (incomingErr, incomingRow) => {
      if (incomingErr) {
        console.error('[SALES/STOCK/TOTAL] Error fetching incoming stock total:', incomingErr);
        return res.status(500).json({ error: 'Error mengambil total dari incoming stock' });
      }
      
      console.log('[SALES/STOCK/TOTAL] Incoming row result:', incomingRow);
      
      // Handle null result from SQLite (when no rows match)
      let incomingTotal = 0;
      if (incomingRow && incomingRow.total !== null && incomingRow.total !== undefined) {
        incomingTotal = typeof incomingRow.total === 'string' 
          ? parseFloat(incomingRow.total) 
          : Number(incomingRow.total);
        if (isNaN(incomingTotal)) incomingTotal = 0;
      }
      
      console.log('[SALES/STOCK/TOTAL] Incoming stock total (all):', incomingTotal);
      
      // Get total outgoing stock
      db.get(
        `SELECT SUM(weight) as total FROM outgoing_stock WHERE COALESCE(bypass_warehouse, 0) = 0`,
        [],
        (outgoingErr, outgoingRow) => {
          if (outgoingErr) {
            console.error('[SALES/STOCK/TOTAL] Error fetching outgoing stock total:', outgoingErr);
            return res.status(500).json({ error: 'Error mengambil total dari outgoing stock' });
          }
          
          console.log('[SALES/STOCK/TOTAL] Outgoing row result:', outgoingRow);
          
          // Handle null result from SQLite (when no rows match)
          let outgoingTotal = 0;
          if (outgoingRow && outgoingRow.total !== null && outgoingRow.total !== undefined) {
            outgoingTotal = typeof outgoingRow.total === 'string'
              ? parseFloat(outgoingRow.total)
              : Number(outgoingRow.total);
            if (isNaN(outgoingTotal)) outgoingTotal = 0;
          }
          
          console.log('[SALES/STOCK/TOTAL] Outgoing stock total:', outgoingTotal);
          
          // Total Warehouse = All Incoming - Outgoing = (New Goods - Outgoing) + Return Goods
          const netTotal = Math.max(0, incomingTotal - outgoingTotal);
          console.log('[SALES/STOCK/TOTAL] Net total warehouse stock:', netTotal);
          
          res.json({ total: netTotal });
        }
      );
    }
  );
});

// Get total new goods stock (incoming_stock where is_return_goods = 0 - outgoing_stock)
// This calculates net new goods stock after subtracting outgoing stock
router.get('/stock/total-new-goods', (req, res) => {
  console.log('[SALES/STOCK/TOTAL-NEW-GOODS] Endpoint called');
  // Get total incoming new goods (excluding return goods / retur supplier)
  db.get(
    `SELECT SUM(weight) as total FROM incoming_stock
     WHERE is_return_goods = 0 AND COALESCE(return_type, '') != 'supplier'`,
    [],
    (incomingErr, incomingRow) => {
      if (incomingErr) {
        console.error('[SALES/STOCK/TOTAL-NEW-GOODS] Error fetching incoming new goods:', incomingErr);
        return res.status(500).json({ error: 'Error mengambil total new goods' });
      }
      
      // Handle null result
      let incomingTotal = 0;
      if (incomingRow && incomingRow.total !== null && incomingRow.total !== undefined) {
        incomingTotal = typeof incomingRow.total === 'string' 
          ? parseFloat(incomingRow.total) 
          : Number(incomingRow.total);
        if (isNaN(incomingTotal)) incomingTotal = 0;
      }
      
      // Get total outgoing stock (subtract from new goods)
      db.get(
        `SELECT SUM(weight) as total FROM outgoing_stock WHERE COALESCE(bypass_warehouse, 0) = 0`,
        [],
        (outgoingErr, outgoingRow) => {
          if (outgoingErr) {
            console.error('[SALES/STOCK/TOTAL-NEW-GOODS] Error fetching outgoing stock:', outgoingErr);
            return res.status(500).json({ error: 'Error mengambil total outgoing stock' });
          }
          
          // Handle null result
          let outgoingTotal = 0;
          if (outgoingRow && outgoingRow.total !== null && outgoingRow.total !== undefined) {
            outgoingTotal = typeof outgoingRow.total === 'string'
              ? parseFloat(outgoingRow.total)
              : Number(outgoingRow.total);
            if (isNaN(outgoingTotal)) outgoingTotal = 0;
          }
          
          // Net new goods = incoming new goods - outgoing stock
          const netNewGoods = Math.max(0, incomingTotal - outgoingTotal);
          console.log(`[SALES/STOCK/TOTAL-NEW-GOODS] Incoming: ${incomingTotal}kg, Outgoing: ${outgoingTotal}kg, Net: ${netNewGoods}kg`);
          
          res.json({ total: netNewGoods });
        }
      );
    }
  );
});

// Get total return goods stock (from incoming_stock where is_return_goods = 1)
router.get('/stock/total-return-goods', (req, res) => {
  db.get(
    `SELECT SUM(weight) as total FROM incoming_stock WHERE is_return_goods = 1`,
    [],
    (err, row) => {
      if (err) {
        console.error('[SALES/STOCK/TOTAL-RETURN-GOODS] Error:', err);
        return res.status(500).json({ error: 'Error mengambil total return goods' });
      }
      const total = row?.total || 0;
      const totalNumber = typeof total === 'string' ? parseFloat(total) : Number(total);
      const finalTotal = isNaN(totalNumber) ? 0 : totalNumber;
      res.json({ total: finalTotal });
    }
  );
});

// Get outgoing stock by date
router.get('/outgoing-stock/by-date/:date', (req, res) => {
  const { date } = req.params;
  
  db.all(
    `SELECT o.*, u.username as created_by_name 
     FROM outgoing_stock o 
     LEFT JOIN users u ON o.created_by = u.id 
     WHERE o.departure_date = ?
       AND COALESCE(o.tt_manual, 0) = 0
       AND o.customer_name <> 'KOREKSI SETEL NOL'
     ORDER BY o.customer_name, o.created_at, o.id`,
    [date],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data' });
      }

      const toMs = (value) => {
        const t = new Date(value).getTime();
        return Number.isFinite(t) ? t : 0;
      };

      // Satu simpanan form = satu nota (nota_uid). Data lama tanpa uid: cluster per customer+akun+waktu dekat.
      const groupMap = new Map();
      const legacyClusters = [];

      (rows || []).forEach((row) => {
        const uid = String(row.nota_uid || '').trim();
        if (uid) {
          if (!groupMap.has(uid)) {
            groupMap.set(uid, {
              customer_name: row.customer_name,
              account_name: row.account_name,
              nota_uid: uid,
              items: [],
              total_weight: 0,
              total_quantity: 0,
              total_revenue: 0,
              is_barter: false,
              barter_id: null,
              is_direct_return_ship: false,
            });
          }
          const group = groupMap.get(uid);
          group.items.push(row);
          if (row.barter_id || toBarterFlag(row.is_barter) === 1) {
            group.is_barter = true;
            if (row.barter_id) group.barter_id = row.barter_id;
          }
          if (Number(row.bypass_warehouse) === 1 || row.bypass_warehouse === true || row.source_factory_return_id) {
            group.is_direct_return_ship = true;
          }
          group.total_weight += toNumber(row.weight);
          group.total_quantity += toNumber(row.quantity);
          group.total_revenue += toNumber(row.revenue_after_fee);
          return;
        }

        const createdMs = toMs(row.created_at);
        let cluster = legacyClusters.find(
          (c) =>
            c.customer_name === row.customer_name &&
            c.account_name === row.account_name &&
            Math.abs(createdMs - c.anchorMs) <= 120000
        );
        if (!cluster) {
          cluster = {
            customer_name: row.customer_name,
            account_name: row.account_name,
            nota_uid: null,
            anchorMs: createdMs,
            items: [],
            total_weight: 0,
            total_quantity: 0,
            total_revenue: 0,
            is_barter: false,
            barter_id: null,
            is_direct_return_ship: false,
          };
          legacyClusters.push(cluster);
        }
        cluster.items.push(row);
        if (row.barter_id || toBarterFlag(row.is_barter) === 1) {
          cluster.is_barter = true;
          if (row.barter_id) cluster.barter_id = row.barter_id;
        }
        if (Number(row.bypass_warehouse) === 1 || row.bypass_warehouse === true || row.source_factory_return_id) {
          cluster.is_direct_return_ship = true;
        }
        cluster.total_weight += toNumber(row.weight);
        cluster.total_quantity += toNumber(row.quantity);
        cluster.total_revenue += toNumber(row.revenue_after_fee);
      });

      const customers = [
        ...Array.from(groupMap.values()),
        ...legacyClusters.map((c, idx) => ({
          ...c,
          // kunci stabil untuk edit/hapus data lama tanpa nota_uid
          nota_uid: `legacy:${c.customer_name}|${c.account_name}|${c.anchorMs}|${idx}`,
          legacy_item_ids: c.items.map((it) => it.id),
        })),
      ].sort((a, b) => {
        const nameCmp = String(a.customer_name || '').localeCompare(String(b.customer_name || ''));
        if (nameCmp !== 0) return nameCmp;
        return String(a.account_name || '').localeCompare(String(b.account_name || ''));
      });

      res.json({ data: customers });
    }
  );
});

// Get outgoing stock by date and customer (opsional filter nota_uid / ids)
router.get('/outgoing-stock/by-date-customer/:date/:customer', (req, res) => {
  const { date, customer } = req.params;
  const decodedCustomer = decodeURIComponent(customer);
  const notaUid = String(req.query.nota_uid || '').trim();
  const idsRaw = String(req.query.ids || '').trim();
  const ids = idsRaw
    ? idsRaw.split(',').map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0)
    : [];

  reconcileCustomerDpAfterNota(decodedCustomer, date, (dpErr) => {
    if (dpErr) {
      console.error('Warning: Error reconciling customer DP:', dpErr);
    }

    let sql = `SELECT o.*, u.username as created_by_name 
       FROM outgoing_stock o 
       LEFT JOIN users u ON o.created_by = u.id 
       WHERE o.departure_date = ? AND o.customer_name = ?
         AND COALESCE(o.tt_manual, 0) = 0`;
    const params = [date, decodedCustomer];

    if (notaUid && !notaUid.startsWith('legacy:')) {
      sql += ' AND o.nota_uid = ?';
      params.push(notaUid);
    } else if (ids.length > 0) {
      sql += ` AND o.id IN (${ids.map(() => '?').join(',')})`;
      params.push(...ids);
    }

    sql += ' ORDER BY o.created_at, o.id';

    db.all(sql, params, (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data' });
      }
      res.json({ data: rows });
    });
  });
});

// Delete outgoing stock for a customer on a date (opsional satu nota saja)
router.delete('/outgoing-stock/by-date-customer/:date/:customer', (req, res) => {
  const { date, customer } = req.params;
  const decodedCustomer = decodeURIComponent(customer);
  const notaUid = String(req.query.nota_uid || '').trim();
  const idsRaw = String(req.query.ids || '').trim();
  const ids = idsRaw
    ? idsRaw.split(',').map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0)
    : [];

  let sql = 'SELECT id, product_name, weight, departure_date, customer_name, barter_id FROM outgoing_stock WHERE departure_date = ? AND customer_name = ?';
  const params = [date, decodedCustomer];
  if (notaUid && !notaUid.startsWith('legacy:')) {
    sql += ' AND nota_uid = ?';
    params.push(notaUid);
  } else if (ids.length > 0) {
    sql += ` AND id IN (${ids.map(() => '?').join(',')})`;
    params.push(...ids);
  }

  db.all(
    sql,
    params,
    (err, items) => {
      if (err) {
        console.error('Error fetching outgoing items to delete:', err);
        return res.status(500).json({ error: 'Error mengambil data' });
      }

      if (items.length === 0) {
        return res.status(404).json({ error: 'Tidak ada data untuk dihapus' });
      }

      if (items.some((item) => item.barter_id)) {
        return res.status(400).json({
          error: 'Data ini berasal dari Barter. Hapus lewat menu Barter agar stok masuk & tagihan ikut dibersihkan.',
        });
      }

      let errors = 0;
      const processItem = (index) => {
        if (index >= items.length) {
          if (errors > 0) {
            return res.status(500).json({ error: `Error menghapus ${errors} dari ${items.length} data` });
          }
          syncDemandAfterOutgoingChange(items);
          reconcileCustomerDpRecords(decodedCustomer, (dpErr) => {
            if (dpErr) {
              console.error('Warning: Error reconciling customer DP after bulk delete:', dpErr);
            }
            return res.json({
              message: `${items.length} data berhasil dihapus`,
              deleted: items.length,
            });
          });
          return;
        }

        const item = items[index];
        restoreStockFromOutgoingStock(item.product_name, item.weight, item.departure_date, (restoreErr) => {
          if (restoreErr) {
            console.error(`Warning: Error restoring stock for ${item.product_name}:`, restoreErr);
          }

          db.run('DELETE FROM outgoing_stock WHERE id = ?', [item.id], (deleteErr) => {
            if (deleteErr) {
              errors += 1;
              console.error(`Error deleting outgoing stock ID ${item.id}:`, deleteErr);
            }
            processItem(index + 1);
          });
        });
      };

      processItem(0);
    }
  );
});

// Debug endpoint to see available products in incoming stock
router.get('/stock-info-debug', (req, res) => {
  db.all(
    `SELECT DISTINCT goods_name, code, arrival_date, weight, jumlah_karung, price_per_kg, return_type
     FROM incoming_stock
     WHERE COALESCE(return_type, '') != 'supplier'
     ORDER BY goods_name, arrival_date DESC`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data' });
      }
      res.json({ data: rows });
    }
  );
});

// Get stock information by supplier code (remaining = masuk − keluar)
router.get('/stock-info-by-code/:supplierCode', (req, res) => {
  const { supplierCode } = req.params;
  const decodedCode = decodeURIComponent(supplierCode).trim();
  if (!decodedCode) {
    return res.status(400).json({ error: 'Kode supplier wajib diisi' });
  }

  console.log('Fetching stock info by supplier code:', decodedCode);

  db.all(
    `SELECT i.id,
            i.code,
            i.goods_name,
            i.supplier_name,
            i.arrival_date,
            i.weight,
            i.jumlah_karung,
            i.price_per_kg,
            i.is_return_goods,
            i.return_type
     FROM incoming_stock i
     WHERE UPPER(TRIM(i.code)) = UPPER(TRIM(?))
       AND COALESCE(i.return_type, '') != 'supplier'
     ORDER BY i.arrival_date DESC, i.created_at DESC`,
    [decodedCode],
    (err, incomingRows) => {
      if (err) {
        console.error('Error fetching stock info by code:', err);
        return res.status(500).json({ error: 'Error mengambil data stock', details: err.message });
      }

      db.all(
        `SELECT product_name, supplier_code, weight, quantity FROM outgoing_stock
         WHERE COALESCE(bypass_warehouse, 0) = 0`,
        [],
        (outErr, outgoingRows) => {
          if (outErr) {
            return res.status(500).json({ error: 'Error mengambil data stock keluar' });
          }

          const withRemaining = withRemainingStock(incomingRows || [], outgoingRows || [])
            .filter((lot) => isRegularIncomingLot(lot))
            .filter((lot) => toNumber(lot.remaining_weight) > 0.0001 || toNumber(lot.remaining_karung) > 0);

          const stockInfo = aggregateStockInfoByCode(
            withRemaining.map((row) => {
              const isReturn = isReturnIncomingLot(row);
              const origin = String(row.supplier_name || '').trim();
              return {
                incoming_stock_id: row.id,
                supplier_code: row.code || '',
                display_code: formatReturnDisplayCode(row.code, isReturn),
                supplier_name: isReturn
                  ? (origin ? `Retur · ${origin}` : 'Retur Gudang')
                  : (origin || ''),
                goods_name: row.goods_name || '',
                arrival_date: row.arrival_date || '',
                is_return_goods: isReturn,
                return_origin: isReturn ? origin : '',
                weight: toNumber(row.remaining_weight),
                jumlah_karung: toNumber(row.remaining_karung),
                original_weight: toNumber(row.original_weight ?? row.weight),
                original_jumlah_karung: toNumber(row.original_jumlah_karung ?? row.jumlah_karung),
                buy_price: toNumber(row.price_per_kg)
              };
            })
          );

          res.json({ data: stockInfo });
        }
      );
    }
  );
});

// Cut stock validation only — does NOT mutate incoming_stock (sisa = masuk − keluar)
router.post('/potong-stok', (req, res) => {
  const {
    product_name,
    supplier_codes,
    supplier_code,
    incoming_stock_ids,
    incoming_stock_id,
    arrival_date,
    weight,
    quantity,
    departure_date
  } = req.body;

  if (!product_name || !String(product_name).trim()) {
    return res.status(400).json({ error: 'Nama produk wajib diisi' });
  }

  const codes = Array.isArray(supplier_codes)
    ? supplier_codes
    : (supplier_code ? String(supplier_code).split(',').map((c) => c.trim()).filter(Boolean) : []);

  if (codes.length === 0) {
    return res.status(400).json({ error: 'Kode supplier wajib dipilih' });
  }

  const cutWeight = parseFloat(weight);
  const cutKarung = parseInt(quantity, 10);

  if (isNaN(cutWeight) || cutWeight <= 0) {
    return res.status(400).json({ error: 'Berat potong tidak valid' });
  }
  if (isNaN(cutKarung) || cutKarung <= 0) {
    return res.status(400).json({ error: 'Jumlah karung potong tidak valid' });
  }

  const incomingIds = Array.isArray(incoming_stock_ids)
    ? incoming_stock_ids
    : (incoming_stock_id ? [incoming_stock_id] : []);
  const arrivalDates = arrival_date ? [arrival_date] : [];

  fetchIncomingStocksForCut(
    String(product_name).trim(),
    codes,
    (fetchErr, stocks) => {
      if (fetchErr) {
        return res.status(400).json({ error: fetchErr.message || 'Error mengambil stok' });
      }
      if (!stocks || stocks.length === 0) {
        return res.status(400).json({ error: 'Stok untuk produk dan kode tersebut tidak ditemukan / sudah habis' });
      }

      let allocations;
      try {
        allocations = allocateStockCuts(stocks, cutWeight, cutKarung);
      } catch (allocErr) {
        return res.status(400).json({ error: allocErr.message || 'Gagal mengalokasikan potong stok' });
      }

      // Important: do not UPDATE incoming_stock and do not subtract from stock cache here.
      // Available stock is derived from incoming − outgoing; cutting is confirmed when nota is saved.
      return res.json({
        message: 'Alokasi stok valid (berat masuk tidak diubah)',
        departure_date: departure_date || null,
        remaining: allocations.map((item) => ({
          code: item.code,
          cut_weight: item.cutWeight,
          cut_karung: item.cutKarung
        }))
      });
    },
    {
      incomingStockIds: incomingIds,
      arrivalDates
    }
  );
});

// Get stock information by product name (remaining = masuk − keluar per kode)
router.get('/stock-info/:productName', (req, res) => {
  const { productName } = req.params;
  const decodedProductName = decodeURIComponent(productName);

  console.log('Fetching stock info for product:', decodedProductName);

  fetchLotsWithRemainingForProduct(decodedProductName, [], (err, _forCut, allLots) => {
    if (err) {
      console.error('Error fetching stock info:', err);
      return res.status(500).json({ error: 'Error mengambil data stock', details: err.message });
    }

    const stockInfo = aggregateStockInfoByCode(
      (allLots || [])
        .filter((lot) => toNumber(lot.remaining_weight) > 0.0001 || toNumber(lot.remaining_karung) > 0)
        .map((lot) => {
          const isReturn = isReturnIncomingLot(lot);
          const origin = String(lot.supplier_name || '').trim();
          return {
            incoming_stock_id: lot.id,
            supplier_code: lot.code || '',
            display_code: formatReturnDisplayCode(lot.code, isReturn),
            supplier_name: isReturn
              ? (origin ? `Retur · ${origin}` : 'Retur Gudang')
              : (origin || ''),
            goods_name: lot.goods_name || '',
            arrival_date: lot.arrival_date || '',
            is_return_goods: isReturn,
            return_origin: isReturn ? origin : '',
            weight: toNumber(lot.remaining_weight),
            jumlah_karung: toNumber(lot.remaining_karung),
            original_weight: toNumber(lot.original_weight ?? lot.weight),
            original_jumlah_karung: toNumber(lot.original_jumlah_karung ?? lot.jumlah_karung),
            buy_price: toNumber(lot.price_per_kg)
          };
        })
    );

    res.json({ data: stockInfo });
  });
});

/**
 * Darurat: sales boleh menaikkan/menurunkan stok masuk (kg + karung)
 * agar sisa tersedia (masuk − keluar) sesuai yang diisi di modal.
 */
router.post('/adjust-stock', (req, res) => {
  const { incoming_stock_id, weight, jumlah_karung } = req.body || {};
  const id = Number(incoming_stock_id);
  const desiredRemainingWeight = parseFloat(weight);
  const desiredRemainingKarung = parseInt(jumlah_karung, 10);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID stok masuk tidak valid' });
  }
  if (isNaN(desiredRemainingWeight) || desiredRemainingWeight < 0) {
    return res.status(400).json({ error: 'Stok (kg) tidak valid' });
  }
  if (isNaN(desiredRemainingKarung) || desiredRemainingKarung < 0) {
    return res.status(400).json({ error: 'Stok karung tidak valid' });
  }

  db.get(
    `SELECT id, goods_name, code, weight, jumlah_karung, price_per_kg, return_type
     FROM incoming_stock
     WHERE id = ?`,
    [id],
    (findErr, row) => {
      if (findErr) {
        console.error('Error loading incoming stock for adjust:', findErr);
        return res.status(500).json({ error: 'Error mengambil data stok' });
      }
      if (!row) {
        return res.status(404).json({ error: 'Data stok tidak ditemukan' });
      }
      if (String(row.return_type || '').trim().toLowerCase() === 'supplier') {
        return res.status(400).json({ error: 'Stok retur supplier tidak bisa diubah dari sini' });
      }

      fetchLotsWithRemainingForProduct(row.goods_name, [row.code], (lotErr, _forCut, allLots) => {
        if (lotErr) {
          console.error('Error computing remaining for adjust:', lotErr);
          return res.status(500).json({ error: 'Error menghitung sisa stok' });
        }

        const lot = (allLots || []).find((item) => Number(item.id) === id);
        if (!lot) {
          return res.status(404).json({ error: 'Lot stok tidak ditemukan' });
        }

        const currentRemainingWeight = toNumber(lot.remaining_weight);
        const currentRemainingKarung = toNumber(lot.remaining_karung);
        const currentOriginalWeight = toNumber(lot.original_weight ?? lot.weight);
        const currentOriginalKarung = toNumber(lot.original_jumlah_karung ?? lot.jumlah_karung);

        const soldWeight = Math.max(0, currentOriginalWeight - currentRemainingWeight);
        const soldKarung = Math.max(0, currentOriginalKarung - currentRemainingKarung);

        const nextWeight = Math.round((desiredRemainingWeight + soldWeight) * 1000) / 1000;
        const nextKarung = Math.max(0, Math.round(desiredRemainingKarung + soldKarung));
        const pricePerKg = toNumber(row.price_per_kg);
        const nextTotal = Math.round(nextWeight * pricePerKg * 1000) / 1000;

        db.run(
          `UPDATE incoming_stock
           SET weight = ?, jumlah_karung = ?, total_price = ?
           WHERE id = ?`,
          [nextWeight, nextKarung, nextTotal, id],
          function (updErr) {
            if (updErr) {
              console.error('Error adjusting incoming stock:', updErr);
              return res.status(500).json({ error: 'Gagal menyimpan penyesuaian stok' });
            }

            res.json({
              message: 'Stok berhasil disesuaikan',
              data: {
                incoming_stock_id: id,
                supplier_code: row.code || '',
                goods_name: row.goods_name || '',
                weight: desiredRemainingWeight,
                jumlah_karung: desiredRemainingKarung,
                original_weight: nextWeight,
                original_jumlah_karung: nextKarung,
              },
            });
          }
        );
      });
    }
  );
});

/**
 * Koreksi human error: barang keluar tanpa kode supplier.
 * Menambah stok masuk (lot khusus), lalu dialokasikan ke nota keluar
 * sehingga net stok gudang tetap (tambah lalu potong saat simpan).
 */
router.post('/uncoded-stock', (req, res) => {
  const { product_name, weight, jumlah_karung, buy_price, arrival_date } = req.body || {};
  const goodsName = String(product_name || '').trim();
  const weightNum = Math.round((parseFloat(weight) || 0) * 1000) / 1000;
  const karungNum = Math.max(0, parseInt(jumlah_karung, 10) || 0);
  const priceNum = Math.max(0, parseFloat(buy_price) || 0);
  const dateStr = String(arrival_date || new Date().toISOString().slice(0, 10)).slice(0, 10);

  if (!goodsName) {
    return res.status(400).json({ error: 'Nama produk wajib diisi' });
  }
  if (weightNum <= 0) {
    return res.status(400).json({ error: 'Berat (kg) harus lebih dari 0' });
  }
  if (karungNum <= 0) {
    return res.status(400).json({ error: 'Jumlah karung harus lebih dari 0' });
  }

  const stamp = Date.now().toString(36).toUpperCase();
  const supplierCode = `TK-${stamp}`;
  const totalPrice = Math.round(weightNum * priceNum * 1000) / 1000;
  const infoText = 'Koreksi human error: barang tanpa kode supplier (tambah & potong net-nol)';

  db.run(
    `INSERT INTO incoming_stock
       (supplier_name, goods_name, weight, price_per_kg, total_price, code, arrival_date, information,
        is_return_goods, return_reason, return_type, jumlah_karung, created_by, price,
        dp_awal, sisa_dp, potongan_persen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', NULL, ?, ?, ?, 0, 0, 0)`,
    [
      'TANPA KODE',
      goodsName,
      weightNum,
      priceNum,
      totalPrice,
      supplierCode,
      dateStr,
      infoText,
      karungNum,
      req.user.id,
      priceNum,
    ],
    function (insErr) {
      if (insErr) {
        console.error('Error creating uncoded stock lot:', insErr);
        return res.status(500).json({ error: 'Gagal membuat lot koreksi tanpa kode' });
      }

      const incomingId = this.lastID;
      res.json({
        message: 'Lot tanpa kode dibuat (akan dipotong saat dialokasikan ke nota)',
        data: {
          incoming_stock_id: incomingId,
          supplier_code: supplierCode,
          supplier_name: 'TANPA KODE',
          goods_name: goodsName,
          arrival_date: dateStr,
          weight: weightNum,
          jumlah_karung: karungNum,
          original_weight: weightNum,
          original_jumlah_karung: karungNum,
          buy_price: priceNum,
          is_uncoded_correction: true,
        },
      });
    }
  );
});

// =========================
// Master Customers
// =========================

router.get('/customers', (req, res) => {
  db.all(
    `SELECT id, customer_name, phone, address, information, created_at, updated_at
     FROM customers
     ORDER BY customer_name ASC`,
    [],
    (err, rows) => {
      if (err) {
        console.error('Error fetching customers:', err);
        return res.status(500).json({ error: 'Error mengambil data customer' });
      }
      res.json({ data: rows || [] });
    }
  );
});

router.post('/customers', (req, res) => {
  const { customer_name, phone, address, information } = req.body;

  if (!customer_name || !String(customer_name).trim()) {
    return res.status(400).json({ error: 'Nama customer wajib diisi' });
  }

  db.run(
    `INSERT INTO customers (customer_name, phone, address, information, created_by)
     VALUES (?, ?, ?, ?, ?)`,
    [
      String(customer_name).trim(),
      phone ? String(phone).trim() : null,
      address ? String(address).trim() : null,
      information ? String(information).trim() : null,
      req.user.id
    ],
    function(err) {
      if (err) {
        if (err.message && err.message.includes('UNIQUE constraint failed')) {
          return res.status(400).json({ error: 'Nama customer sudah ada' });
        }
        console.error('Error adding customer:', err);
        return res.status(500).json({ error: 'Error menambah customer' });
      }
      res.json({ message: 'Customer berhasil ditambahkan', id: this.lastID });
    }
  );
});

router.put('/customers/:id', (req, res) => {
  const { id } = req.params;
  const { customer_name, phone, address, information } = req.body;

  if (!customer_name || !String(customer_name).trim()) {
    return res.status(400).json({ error: 'Nama customer wajib diisi' });
  }

  db.run(
    `UPDATE customers
     SET customer_name = ?, phone = ?, address = ?, information = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      String(customer_name).trim(),
      phone ? String(phone).trim() : null,
      address ? String(address).trim() : null,
      information ? String(information).trim() : null,
      id
    ],
    function(err) {
      if (err) {
        if (err.message && err.message.includes('UNIQUE constraint failed')) {
          return res.status(400).json({ error: 'Nama customer sudah ada' });
        }
        console.error('Error updating customer:', err);
        return res.status(500).json({ error: 'Error mengupdate customer' });
      }
      if (this.changes === 0) {
        return res.status(404).json({ error: 'Customer tidak ditemukan' });
      }
      res.json({ message: 'Customer berhasil diupdate' });
    }
  );
});

router.delete('/customers/:id', (req, res) => {
  const { id } = req.params;

  db.run('DELETE FROM customers WHERE id = ?', [id], function(err) {
    if (err) {
      console.error('Error deleting customer:', err);
      return res.status(500).json({ error: 'Error menghapus customer' });
    }
    if (this.changes === 0) {
      return res.status(404).json({ error: 'Customer tidak ditemukan' });
    }
    res.json({ message: 'Customer berhasil dihapus' });
  });
});

// =========================
// Master Payment Accounts
// =========================

router.get('/payment-accounts', (req, res) => {
  db.all(
    `SELECT id, account_name, bank_name, account_number, COALESCE(is_invoice, 0) AS is_invoice, created_at, updated_at
     FROM payment_accounts
     ORDER BY account_name ASC`,
    [],
    (err, rows) => {
      if (err) {
        console.error('Error fetching payment accounts:', err);
        return res.status(500).json({ error: 'Error mengambil data akun pembayaran' });
      }
      const data = (rows || []).map((row) => ({
        ...row,
        is_invoice: row.is_invoice === 1 || row.is_invoice === true || row.is_invoice === '1',
      }));
      res.json({ data });
    }
  );
});

router.post('/payment-accounts', (req, res) => {
  const { account_name, bank_name, account_number, is_invoice } = req.body;

  if (!account_name || !String(account_name).trim()) {
    return res.status(400).json({ error: 'Nama rekening wajib diisi' });
  }
  if (!bank_name || !String(bank_name).trim()) {
    return res.status(400).json({ error: 'Nama bank wajib diisi' });
  }
  if (!account_number || !String(account_number).trim()) {
    return res.status(400).json({ error: 'Nomor rekening wajib diisi' });
  }

  const isInvoiceFlag = is_invoice === true || is_invoice === 1 || is_invoice === '1' ? 1 : 0;

  db.run(
    `INSERT INTO payment_accounts (account_name, bank_name, account_number, is_invoice, created_by)
     VALUES (?, ?, ?, ?, ?)`,
    [
      String(account_name).trim(),
      String(bank_name).trim(),
      String(account_number).trim(),
      isInvoiceFlag,
      req.user.id
    ],
    function(err) {
      if (err) {
        console.error('Error adding payment account:', err);
        return res.status(500).json({ error: 'Error menambah akun pembayaran' });
      }
      res.json({ message: 'Akun pembayaran berhasil ditambahkan', id: this.lastID });
    }
  );
});

router.put('/payment-accounts/:id', (req, res) => {
  const { id } = req.params;
  const { account_name, bank_name, account_number, is_invoice } = req.body;

  if (!account_name || !String(account_name).trim()) {
    return res.status(400).json({ error: 'Nama rekening wajib diisi' });
  }
  if (!bank_name || !String(bank_name).trim()) {
    return res.status(400).json({ error: 'Nama bank wajib diisi' });
  }
  if (!account_number || !String(account_number).trim()) {
    return res.status(400).json({ error: 'Nomor rekening wajib diisi' });
  }

  const isInvoiceFlag = is_invoice === true || is_invoice === 1 || is_invoice === '1' ? 1 : 0;

  db.run(
    `UPDATE payment_accounts
     SET account_name = ?, bank_name = ?, account_number = ?, is_invoice = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      String(account_name).trim(),
      String(bank_name).trim(),
      String(account_number).trim(),
      isInvoiceFlag,
      id
    ],
    function(err) {
      if (err) {
        console.error('Error updating payment account:', err);
        return res.status(500).json({ error: 'Error mengupdate akun pembayaran' });
      }
      if (this.changes === 0) {
        return res.status(404).json({ error: 'Akun pembayaran tidak ditemukan' });
      }
      res.json({ message: 'Akun pembayaran berhasil diupdate' });
    }
  );
});

router.delete('/payment-accounts/:id', (req, res) => {
  const { id } = req.params;

  db.run('DELETE FROM payment_accounts WHERE id = ?', [id], function(err) {
    if (err) {
      console.error('Error deleting payment account:', err);
      return res.status(500).json({ error: 'Error menghapus akun pembayaran' });
    }
    if (this.changes === 0) {
      return res.status(404).json({ error: 'Akun pembayaran tidak ditemukan' });
    }
    res.json({ message: 'Akun pembayaran berhasil dihapus' });
  });
});

// =========================
// Tagihan Customer
// =========================

const fetchNotaTagihanSummary = (customerName, departureDate, accountName, callback) => {
  db.all(
    `SELECT SUM(COALESCE(revenue_before_fee, 0)) AS total_amount,
            MAX(COALESCE(dp_awal, 0)) AS dp_awal,
            MAX(COALESCE(sisa_dp, 0)) AS sisa_dp,
            MAX(COALESCE(payment_paid_amount, 0)) AS payment_paid_amount,
            MAX(COALESCE(potongan_kualitas, 0)) AS potongan_kualitas,
            MAX(potongan_alasan) AS potongan_alasan,
            COALESCE(MAX(payment_status), 'unpaid') AS payment_status,
            MAX(barter_id) AS barter_id,
            MAX(COALESCE(is_barter, 0)) AS is_barter_flag
     FROM outgoing_stock
     WHERE customer_name = ? AND departure_date = ? AND account_name = ?`,
    [customerName, departureDate, accountName],
    (err, rows) => {
      if (err) {
        return callback(err);
      }
      const row = rows?.[0];
      if (!row || row.total_amount == null) {
        return callback(null, null);
      }

      const finish = (totalAmount, barterMeta = null) => {
        const hasBarterTxn = Boolean(barterMeta);
        const paymentInfo = computeNotaPayment(
          totalAmount,
          hasBarterTxn ? 0 : Number(row.dp_awal) || 0,
          hasBarterTxn ? 0 : Number(row.sisa_dp) || 0,
          row.payment_paid_amount,
          hasBarterTxn ? 0 : row.potongan_kualitas
        );
        callback(null, {
          ...row,
          total_amount: totalAmount,
          ...paymentInfo,
          potongan_alasan: hasBarterTxn ? '' : (row.potongan_alasan || ''),
          is_barter: hasBarterTxn || toBarterFlag(row.is_barter_flag) === 1,
          barter_id: barterMeta?.id || row.barter_id || null,
          barter_code: barterMeta?.barter_code || null,
          barter_selisih: barterMeta ? Number(barterMeta.selisih) || 0 : null,
        });
      };

      if (row.barter_id) {
        return getBarterByNotaOut(customerName, departureDate, accountName, (bErr, barter) => {
          if (bErr) return callback(bErr);
          const billable = barter ? customerBillableAmount(barter.selisih) : Number(row.total_amount) || 0;
          finish(billable, barter || null);
        });
      }
      finish(Number(row.total_amount) || 0);
    }
  );
};

const mapTagihanListRow = (row) => {
  const hasBarterTxn = Boolean(row.barter_id);
  const isBarter = hasBarterTxn || toBarterFlag(row.is_barter_flag) === 1;
  const totalAmount = hasBarterTxn
    ? customerBillableAmount(row.barter_selisih)
    : Number(row.total_amount) || 0;
  const dpAwal = hasBarterTxn ? 0 : Number(row.dp_awal) || 0;
  const sisaDp = hasBarterTxn ? 0 : Number(row.sisa_dp) || 0;
  const potonganKualitas = hasBarterTxn ? 0 : Number(row.potongan_kualitas) || 0;
  const paymentInfo = computeNotaPayment(
    totalAmount,
    dpAwal,
    sisaDp,
    row.payment_paid_amount,
    potonganKualitas
  );
  const itemCount = Number(row.item_count) || 0;
  const ttCount = Number(row.tt_count) || 0;

  return {
    customer_name: row.customer_name,
    customer_address: row.customer_address || '',
    departure_date: row.departure_date,
    account_name: row.account_name,
    total_amount: totalAmount,
    total_weight: Number(row.total_weight) || 0,
    total_quantity: Number(row.total_quantity) || 0,
    item_count: itemCount,
    dp_awal: dpAwal,
    sisa_dp: sisaDp,
    dp_used: paymentInfo.dp_used,
    potongan_kualitas: paymentInfo.potongan_kualitas,
    potongan_alasan: hasBarterTxn ? '' : row.potongan_alasan || '',
    pendapatan_bersih: paymentInfo.pendapatan_bersih,
    nominal_total: paymentInfo.nominal_total,
    payment_paid_amount: paymentInfo.payment_paid_amount,
    nominal: paymentInfo.nominal,
    payment_status: paymentInfo.payment_status,
    tanda_terima_complete: itemCount > 0 && ttCount >= itemCount,
    tt_count: ttCount,
    is_invoice: row.is_invoice === 1 || row.is_invoice === true || row.is_invoice === '1',
    bank_name: row.bank_name || '',
    account_number: row.account_number || '',
    is_barter: isBarter,
    barter_id: row.barter_id || null,
    barter_code: row.barter_code || null,
    barter_selisih: hasBarterTxn ? Number(row.barter_selisih) || 0 : null,
    created_at: row.created_at,
  };
};

router.get('/tagihan-customer', (req, res) => {
  const statusFilter = req.query.status === 'paid' ? 'paid' : req.query.status === 'all' ? null : 'unpaid';

  db.all(
    `SELECT
       o.customer_name,
       o.departure_date,
       o.account_name,
       MAX(o.customer_address) AS customer_address,
       SUM(COALESCE(o.revenue_before_fee, 0)) AS total_amount,
       SUM(COALESCE(o.weight, 0)) AS total_weight,
       SUM(COALESCE(o.quantity, 0)) AS total_quantity,
       COUNT(*) AS item_count,
       SUM(CASE WHEN o.received_weight IS NOT NULL THEN 1 ELSE 0 END) AS tt_count,
       MAX(COALESCE(o.dp_awal, 0)) AS dp_awal,
       MAX(COALESCE(o.sisa_dp, 0)) AS sisa_dp,
       MAX(COALESCE(o.payment_paid_amount, 0)) AS payment_paid_amount,
       MAX(COALESCE(o.potongan_kualitas, 0)) AS potongan_kualitas,
       MAX(o.potongan_alasan) AS potongan_alasan,
       COALESCE(MAX(o.payment_status), 'unpaid') AS payment_status,
       MIN(o.created_at) AS created_at,
       MAX(COALESCE(pa.is_invoice, 0)) AS is_invoice,
       MAX(pa.bank_name) AS bank_name,
       MAX(pa.account_number) AS account_number,
       MAX(o.barter_id) AS barter_id,
       MAX(bt.barter_code) AS barter_code,
       MAX(bt.selisih) AS barter_selisih,
       MAX(COALESCE(o.is_barter, 0)) AS is_barter_flag
     FROM outgoing_stock o
     LEFT JOIN payment_accounts pa ON pa.account_name = o.account_name
     LEFT JOIN barter_transactions bt ON bt.id = o.barter_id
     WHERE o.customer_name <> 'KOREKSI SETEL NOL'
     GROUP BY o.customer_name, o.departure_date, o.account_name
     ORDER BY o.departure_date DESC, o.customer_name ASC`,
    [],
    (err, rows) => {
      if (err) {
        console.error('Error fetching tagihan customer:', err);
        return res.status(500).json({ error: 'Error mengambil data tagihan customer' });
      }

      const data = (rows || []).map(mapTagihanListRow).filter((row) => {
        if (statusFilter === 'paid') {
          return row.payment_status === 'paid';
        }
        if (statusFilter === 'unpaid') {
          return row.payment_status !== 'paid';
        }
        return true;
      });

      res.json({ data });
    }
  );
});

router.get('/tagihan-customer/detail', (req, res) => {
  const { customer_name, departure_date, account_name } = req.query;

  if (!customer_name || !departure_date || !account_name) {
    return res.status(400).json({ error: 'Customer, tanggal, dan akun diperlukan' });
  }

  db.all(
    `SELECT o.*, u.username AS created_by_name
     FROM outgoing_stock o
     LEFT JOIN users u ON o.created_by = u.id
     WHERE o.customer_name = ? AND o.departure_date = ? AND o.account_name = ?
     ORDER BY o.created_at ASC`,
    [customer_name, departure_date, account_name],
    (err, items) => {
      if (err) {
        console.error('Error fetching tagihan customer detail:', err);
        return res.status(500).json({ error: 'Error mengambil detail nota' });
      }

      if (!items || items.length === 0) {
        return res.status(404).json({ error: 'Nota tidak ditemukan' });
      }

      const barterId = items.find((i) => i.barter_id)?.barter_id || null;
      const flagBarter = items.some((i) => toBarterFlag(i.is_barter) === 1);
      const grossAmount = items.reduce((sum, i) => sum + (Number(i.revenue_before_fee) || 0), 0);
      const totalWeight = items.reduce((sum, i) => sum + (Number(i.weight) || 0), 0);
      const totalQuantity = items.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
      const totalSjAmount = items.reduce(
        (sum, i) => sum + (Number(i.weight) || 0) * (Number(i.sell_price) || 0),
        0
      );
      const ttItems = items.filter((i) => i.received_weight != null);
      const totalTtAmount = ttItems.reduce(
        (sum, i) => sum + (Number(i.received_weight) || 0) * (Number(i.sell_price) || 0),
        0
      );
      const tandaTerimaComplete = items.length > 0 && ttItems.length >= items.length;

      const respondDetail = (totalAmount, barterMeta = null) => {
        const hasBarterTxn = Boolean(barterMeta);
        const isBarter = hasBarterTxn || flagBarter;
        const dpAwal = hasBarterTxn ? 0 : Number(items[0].dp_awal) || 0;
        const sisaDp = hasBarterTxn ? 0 : Number(items[0].sisa_dp) || 0;
        const paymentPaidAmount = Number(items[0].payment_paid_amount) || 0;
        const potonganKualitas = hasBarterTxn ? 0 : Number(items[0].potongan_kualitas) || 0;
        const potonganAlasan = hasBarterTxn ? '' : items[0].potongan_alasan || '';
        const paymentInfo = computeNotaPayment(
          totalAmount,
          dpAwal,
          sisaDp,
          paymentPaidAmount,
          potonganKualitas
        );

        db.get(
          `SELECT account_name, bank_name, account_number, COALESCE(is_invoice, 0) AS is_invoice
           FROM payment_accounts
           WHERE account_name = ?
           LIMIT 1`,
          [account_name],
          (accountErr, accountRow) => {
            if (accountErr) {
              console.error('Error fetching payment account for nota detail:', accountErr);
            }

            res.json({
              nota: {
                customer_name,
                customer_address: items[0].customer_address || '',
                departure_date,
                account_name,
                total_amount: totalAmount,
                gross_amount: grossAmount,
                total_sj_amount: Math.round(totalSjAmount * 1000) / 1000,
                total_tt_amount: tandaTerimaComplete ? Math.round(totalTtAmount * 1000) / 1000 : null,
                total_weight: totalWeight,
                total_quantity: totalQuantity,
                dp_awal: dpAwal,
                sisa_dp: sisaDp,
                dp_used: paymentInfo.dp_used,
                potongan_kualitas: paymentInfo.potongan_kualitas,
                potongan_alasan: potonganAlasan,
                pendapatan_bersih: paymentInfo.pendapatan_bersih,
                nominal_total: paymentInfo.nominal_total,
                payment_paid_amount: paymentInfo.payment_paid_amount,
                nominal: paymentInfo.nominal,
                payment_status: paymentInfo.payment_status,
                tanda_terima_complete: tandaTerimaComplete,
                is_invoice:
                  accountRow?.is_invoice === 1 ||
                  accountRow?.is_invoice === true ||
                  accountRow?.is_invoice === '1',
                bank_name: accountRow?.bank_name || '',
                account_number: accountRow?.account_number || '',
                is_barter: isBarter,
                barter_id: barterMeta?.id || barterId,
                barter_code: barterMeta?.barter_code || null,
                barter_selisih: barterMeta ? Number(barterMeta.selisih) || 0 : null,
                settlement_direction: barterMeta?.settlement_direction || null,
              },
              items: items.map((i) => normalizeOutgoingStockRow(i)),
            });
          }
        );
      };

      if (barterId) {
        return getBarterByNotaOut(customer_name, departure_date, account_name, (bErr, barter) => {
          if (bErr) {
            console.error('Error fetching barter for tagihan detail:', bErr);
            return res.status(500).json({ error: 'Error mengambil detail nota' });
          }
          respondDetail(barter ? customerBillableAmount(barter.selisih) : grossAmount, barter || null);
        });
      }

      respondDetail(grossAmount);
    }
  );
});

router.put('/tagihan-customer/tanda-terima', (req, res) => {
  const { customer_name, departure_date, account_name, items } = req.body;

  if (!customer_name || !departure_date || !account_name) {
    return res.status(400).json({ error: 'Customer, tanggal, dan akun diperlukan' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Daftar barang Tanda Terima diperlukan' });
  }

  const calcPotonganPct = (bruto, kg) => {
    const b = Number(bruto);
    const k = Number(kg);
    if (!Number.isFinite(b) || b <= 0 || !Number.isFinite(k) || k < 0) return 0;
    const pct = ((b - k) / b) * 100;
    if (!Number.isFinite(pct)) return 0;
    return Math.round(Math.min(100, Math.max(0, pct)) * 1000) / 1000;
  };

  db.all(
    `SELECT id, weight, quantity, sell_price, customer_address, dp_awal, sisa_dp,
            nama_sopir, jenis_kendaraan, plat_nomor, payment_status,
            COALESCE(tt_manual, 0) AS tt_manual
     FROM outgoing_stock
     WHERE customer_name = ? AND departure_date = ? AND account_name = ?`,
    [customer_name, departure_date, account_name],
    (err, notaRows) => {
      if (err) {
        console.error('Error loading nota for tanda terima:', err);
        return res.status(500).json({ error: 'Error menyimpan Tanda Terima' });
      }
      if (!notaRows || notaRows.length === 0) {
        return res.status(404).json({ error: 'Nota tidak ditemukan' });
      }

      const allowedIds = new Set(notaRows.map((r) => Number(r.id)));
      const template = notaRows[0];
      const keepIds = new Set();

      for (const item of items) {
        const id = Number(item.id);
        const isNew = !Number.isInteger(id) || id <= 0;
        if (!isNew) {
          if (!allowedIds.has(id)) {
            return res.status(400).json({ error: `Barang #${item.id} tidak termasuk nota ini` });
          }
          keepIds.add(id);
        }
        const productName = String(item.product_name || '').trim();
        if (!productName) {
          return res.status(400).json({ error: 'Nama barang wajib diisi' });
        }
        const rw = parseFloat(item.received_weight);
        const rq = parseInt(item.received_quantity, 10);
        const returAmount = Math.max(0, parseFloat(item.retur_amount) || 0);
        const sellPrice = parseFloat(item.sell_price);
        const bruto = item.tt_bruto == null || item.tt_bruto === ''
          ? NaN
          : parseFloat(item.tt_bruto);
        if (Number.isNaN(rw) || rw < 0) {
          return res.status(400).json({ error: `Berat (KG) tidak valid untuk ${productName}` });
        }
        if (Number.isNaN(rq) || rq < 0) {
          return res.status(400).json({ error: `J.KRG tidak valid untuk ${productName}` });
        }
        if (Number.isNaN(sellPrice) || sellPrice < 0) {
          return res.status(400).json({ error: `Harga tidak valid untuk ${productName}` });
        }
        if (!Number.isNaN(bruto) && bruto < 0) {
          return res.status(400).json({ error: `Bruto tidak valid untuk ${productName}` });
        }
        if (Number.isNaN(returAmount) || returAmount < 0) {
          return res.status(400).json({ error: 'Nilai retur tidak valid' });
        }
      }

      const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
      let index = 0;

      const respondSaved = () => {
        fetchNotaTagihanSummary(customer_name, departure_date, account_name, (sumErr, summary) => {
          if (sumErr) {
            return res.json({ message: 'Tanda Terima berhasil disimpan' });
          }
          res.json({
            message: 'Tanda Terima berhasil disimpan',
            summary: summary
              ? {
                  total_amount: Number(summary.total_amount) || 0,
                  nominal: Number(summary.nominal) || 0,
                  pendapatan_bersih: Number(summary.pendapatan_bersih) || 0,
                  payment_status: summary.payment_status,
                }
              : null,
          });
        });
      };

      const ttRowSignature = (r) => {
        const name = String(r.product_name || '').trim().toUpperCase();
        const kg = Math.round((Number(r.received_weight) || 0) * 1000) / 1000;
        const qty = parseInt(r.received_quantity, 10) || 0;
        const bruto = Math.round((Number(r.tt_bruto) || Number(r.received_weight) || 0) * 1000) / 1000;
        return `${name}|${kg}|${qty}|${bruto}`;
      };

      const finishSave = () => {
        // 1) Hapus baris TT manual yang tidak ikut tersimpan (orphan)
        const manualOrphans = (notaRows || []).filter(
          (r) => Number(r.tt_manual) === 1 && !keepIds.has(Number(r.id))
        );
        let delIndex = 0;
        const deleteNextOrphan = () => {
          if (delIndex >= manualOrphans.length) {
            return cleanupShadowDuplicates();
          }
          const orphan = manualOrphans[delIndex++];
          db.run(
            `DELETE FROM outgoing_stock
             WHERE id = ? AND customer_name = ? AND departure_date = ? AND account_name = ?
               AND COALESCE(tt_manual, 0) = 1`,
            [orphan.id, customer_name, departure_date, account_name],
            (delErr) => {
              if (delErr) {
                console.error('Error deleting orphan tanda terima row:', delErr);
              }
              deleteNextOrphan();
            }
          );
        };

        // 2) Hapus duplikat tt_manual yang meniru baris SJ / manual lain (bug edit tanpa %)
        const cleanupShadowDuplicates = () => {
          db.all(
            `SELECT id, product_name, received_weight, received_quantity, tt_bruto,
                    COALESCE(tt_manual, 0) AS tt_manual
             FROM outgoing_stock
             WHERE customer_name = ? AND departure_date = ? AND account_name = ?
             ORDER BY id ASC`,
            [customer_name, departure_date, account_name],
            (loadErr, allRows) => {
              if (loadErr || !allRows) {
                if (loadErr) console.error('Error loading rows for TT duplicate cleanup:', loadErr);
                return respondSaved();
              }

              const seenSj = new Set();
              const seenManual = new Set();
              const shadowIds = [];

              for (const row of allRows) {
                const sig = ttRowSignature(row);
                const isManual = Number(row.tt_manual) === 1;
                if (!isManual) {
                  seenSj.add(sig);
                  continue;
                }
                // Manual yang sama persis dengan baris SJ, atau manual kedua dengan signature sama
                if (seenSj.has(sig) || seenManual.has(sig)) {
                  shadowIds.push(Number(row.id));
                } else {
                  seenManual.add(sig);
                }
              }

              let shadowIndex = 0;
              const deleteNextShadow = () => {
                if (shadowIndex >= shadowIds.length) {
                  return respondSaved();
                }
                const shadowId = shadowIds[shadowIndex++];
                db.run(
                  `DELETE FROM outgoing_stock
                   WHERE id = ? AND customer_name = ? AND departure_date = ? AND account_name = ?
                     AND COALESCE(tt_manual, 0) = 1`,
                  [shadowId, customer_name, departure_date, account_name],
                  (delErr) => {
                    if (delErr) {
                      console.error('Error deleting duplicate tanda terima row:', delErr);
                    }
                    deleteNextShadow();
                  }
                );
              };
              deleteNextShadow();
            }
          );
        };

        deleteNextOrphan();
      };

      const saveNext = () => {
        if (index >= items.length) {
          return finishSave();
        }

        const item = items[index++];
        const id = Number(item.id);
        const isNew = !Number.isInteger(id) || id <= 0;
        const productName = String(item.product_name || '').trim();
        const receivedWeight = parseFloat(item.received_weight);
        const receivedQuantity = parseInt(item.received_quantity, 10);
        const returAmount = Math.max(0, parseFloat(item.retur_amount) || 0);
        const sellPrice = parseFloat(item.sell_price) || 0;
        const brutoRaw = item.tt_bruto == null || item.tt_bruto === ''
          ? null
          : parseFloat(item.tt_bruto);
        const bruto = brutoRaw == null || Number.isNaN(brutoRaw) ? receivedWeight : brutoRaw;
        const potongan = calcPotonganPct(bruto, receivedWeight);
        const disc = Math.max(0, parseFloat(item.tt_disc_persen) || 0);
        const hargaAkhir = sellPrice * (1 - disc / 100);
        const revenue = Math.round(receivedWeight * hargaAkhir * 1000) / 1000;

        if (isNew) {
          // Baris TT tambahan: bukan stok keluar gudang (weight/qty = 0, tt_manual = 1)
          const shipWeight = 0;
          const shipQty = 0;
          const susutKg = 0;
          const returKet = String(item.retur_keterangan || '').trim() || null;
          db.run(
            `INSERT INTO outgoing_stock
             (customer_name, customer_address, departure_date, account_name, product_name,
              supplier_code, nama_sopir, jenis_kendaraan, plat_nomor, weight, speleng, quantity,
              buy_price, sell_price, revenue_before_fee, revenue_after_fee, payment_status,
              information, created_by, dp_awal, sisa_dp,
              received_weight, received_quantity, tanda_terima_at, susut_kg, retur_amount,
              tt_bruto, tt_potongan_persen, tt_disc_persen, tt_manual, retur_keterangan)
             VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?,
                     ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
            [
              customer_name,
              template.customer_address || '',
              departure_date,
              account_name,
              productName,
              template.nama_sopir || '',
              template.jenis_kendaraan || '',
              template.plat_nomor || '',
              shipWeight,
              shipQty,
              sellPrice,
              revenue,
              revenue,
              template.payment_status || 'unpaid',
              'Ditambah dari Edit Tanda Terima',
              req.user.id,
              Number(template.dp_awal) || 0,
              Number(template.sisa_dp) || 0,
              receivedWeight,
              receivedQuantity,
              now,
              susutKg,
              returAmount,
              bruto,
              potongan,
              disc,
              returKet,
            ],
            function (insErr) {
              if (insErr) {
                console.error('Error inserting tanda terima row:', insErr);
                return res.status(500).json({ error: 'Error menambah baris Tanda Terima' });
              }
              if (this.lastID) keepIds.add(Number(this.lastID));
              saveNext();
            }
          );
          return;
        }

        const row = notaRows.find((r) => Number(r.id) === id);
        const shipWeight = parseFloat(row?.weight) || 0;
        const susutKg = Math.max(0, Math.round((shipWeight - receivedWeight) * 1000) / 1000);
        const returKet = String(item.retur_keterangan || '').trim() || null;

        // Jangan ubah weight/quantity gudang — TT hanya mencatat yang diterima customer
        db.run(
          `UPDATE outgoing_stock
           SET product_name = ?,
               sell_price = ?,
               received_weight = ?,
               received_quantity = ?,
               tanda_terima_at = ?,
               susut_kg = ?,
               retur_amount = ?,
               revenue_before_fee = ?,
               revenue_after_fee = ?,
               tt_bruto = ?,
               tt_potongan_persen = ?,
               tt_disc_persen = ?,
               retur_keterangan = ?
           WHERE id = ? AND customer_name = ? AND departure_date = ? AND account_name = ?`,
          [
            productName,
            sellPrice,
            receivedWeight,
            receivedQuantity,
            now,
            susutKg,
            returAmount,
            revenue,
            revenue,
            bruto,
            potongan,
            disc,
            returKet,
            id,
            customer_name,
            departure_date,
            account_name,
          ],
          (updErr) => {
            if (updErr) {
              console.error('Error updating tanda terima item:', updErr);
              return res.status(500).json({ error: 'Error menyimpan Tanda Terima' });
            }
            saveNext();
          }
        );
      };

      saveNext();
    }
  );
});

const { attachFactoryReturnRoutes } = require('../utils/factoryReturnDirectShip');
attachFactoryReturnRoutes(router);

router.put('/tagihan-customer/lunas', (req, res) => {
  const { customer_name, departure_date, account_name, amount, informasi_tambahan } = req.body;

  if (!customer_name || !departure_date || !account_name) {
    return res.status(400).json({ error: 'Customer, tanggal, dan akun diperlukan' });
  }

  fetchNotaTagihanSummary(customer_name, departure_date, account_name, (err, summary) => {
    if (err) {
      console.error('Error fetching nota for lunas:', err);
      return res.status(500).json({ error: 'Error menandai lunas' });
    }
    if (!summary) {
      return res.status(404).json({ error: 'Nota tidak ditemukan' });
    }

    if (summary.payment_status === 'paid') {
      return res.status(400).json({ error: 'Tagihan sudah lunas' });
    }

    const gross = Number(summary.total_amount) || 0;
    const dpUsed = Number(summary.dp_used) || 0;
    const alreadyPaid = Number(summary.payment_paid_amount) || 0;

    let payAmount = amount !== undefined && amount !== null && amount !== ''
      ? Number(amount)
      : Math.max(0, gross - dpUsed - alreadyPaid);

    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      return res.status(400).json({ error: 'Nominal pembayaran harus lebih dari 0' });
    }

    const newTotalPaid = alreadyPaid + payAmount;
    const tagihanSebelumPotongan = Math.max(0, gross - dpUsed);

    if (newTotalPaid > tagihanSebelumPotongan) {
      return res.status(400).json({
        error: `Nominal melebihi tagihan (Rp ${tagihanSebelumPotongan.toLocaleString('id-ID')})`,
      });
    }

    const potonganKualitas = Math.max(0, tagihanSebelumPotongan - newTotalPaid);
    const infoText = informasi_tambahan ? String(informasi_tambahan).trim() : '';

    if (potonganKualitas > 0 && !infoText) {
      return res.status(400).json({
        error: 'Informasi tambahan wajib diisi jika ada potongan kualitas',
      });
    }

    const updatedInfo = computeNotaPayment(
      gross,
      Number(summary.dp_awal) || 0,
      Number(summary.sisa_dp) || 0,
      newTotalPaid,
      potonganKualitas
    );

    db.run(
      `UPDATE outgoing_stock
       SET payment_status = 'paid',
           payment_paid_amount = ?,
           potongan_kualitas = ?,
           potongan_alasan = ?
       WHERE customer_name = ? AND departure_date = ? AND account_name = ?`,
      [
        newTotalPaid,
        potonganKualitas,
        potonganKualitas > 0 ? infoText : null,
        customer_name,
        departure_date,
        account_name,
      ],
      function(updateErr) {
        if (updateErr) {
          console.error('Error marking tagihan lunas:', updateErr);
          return res.status(500).json({ error: 'Error menandai lunas' });
        }
        if (this.changes === 0) {
          return res.status(404).json({ error: 'Nota tidak ditemukan' });
        }

        postTagihanCustomerPayment(
          {
            customer: customer_name,
            date: departure_date,
            accountName: account_name,
            payAmount,
            plantId: null,
            createdBy: req.user.id,
            moneyAccountId: req.body.account_id || null,
          },
          (mErr) => {
            if (mErr) console.error('Error mutasi tagihan customer:', mErr.message);
            accountingPost
              .postCustomerPayment({
                paymentKey: `tc_${customer_name}_${departure_date}_${account_name}_${Date.now()}_${payAmount}`,
                amount: payAmount,
                date: departure_date,
                cashType: 'bank',
                createdBy: req.user.id,
                customerName: customer_name,
              })
              .catch((jErr) => console.error('Jurnal pembayaran customer gagal:', jErr.message));
            res.json({
              message: potonganKualitas > 0
                ? 'Tagihan lunas dengan potongan kualitas otomatis'
                : 'Tagihan berhasil ditandai lunas',
              potongan_kualitas: potonganKualitas,
              payment_paid_amount: newTotalPaid,
              payment_status: updatedInfo.payment_status,
            });
          }
        );
      }
    );
  });
});

router.put('/tagihan-customer/bayar-sebagian', (req, res) => {
  const { customer_name, departure_date, account_name, amount } = req.body;

  if (!customer_name || !departure_date || !account_name) {
    return res.status(400).json({ error: 'Customer, tanggal, dan akun diperlukan' });
  }

  const payAmount = Number(amount);
  if (!Number.isFinite(payAmount) || payAmount <= 0) {
    return res.status(400).json({ error: 'Nominal pembayaran harus lebih dari 0' });
  }

  fetchNotaTagihanSummary(customer_name, departure_date, account_name, (err, summary) => {
    if (err) {
      console.error('Error fetching nota for partial payment:', err);
      return res.status(500).json({ error: 'Error memproses pembayaran sebagian' });
    }
    if (!summary) {
      return res.status(404).json({ error: 'Nota tidak ditemukan' });
    }

    if (summary.payment_status === 'paid') {
      return res.status(400).json({ error: 'Tagihan sudah lunas' });
    }

    if (payAmount > summary.nominal) {
      return res.status(400).json({
        error: `Nominal melebihi sisa tagihan (Rp ${summary.nominal.toLocaleString('id-ID')})`,
      });
    }

    const newPaidAmount = summary.payment_paid_amount + payAmount;
    const updatedInfo = computeNotaPayment(
      Number(summary.total_amount) || 0,
      Number(summary.dp_awal) || 0,
      Number(summary.sisa_dp) || 0,
      newPaidAmount,
      summary.potongan_kualitas
    );

    const dbPaymentStatus = updatedInfo.payment_status === 'paid' ? 'paid' : 'unpaid';

    db.run(
      `UPDATE outgoing_stock
       SET payment_paid_amount = ?,
           payment_status = ?
       WHERE customer_name = ? AND departure_date = ? AND account_name = ?`,
      [newPaidAmount, dbPaymentStatus, customer_name, departure_date, account_name],
      function(updateErr) {
        if (updateErr) {
          console.error('Error processing partial payment:', updateErr);
          return res.status(500).json({ error: 'Error memproses pembayaran sebagian' });
        }
        if (this.changes === 0) {
          return res.status(404).json({ error: 'Nota tidak ditemukan' });
        }

        postTagihanCustomerPayment(
          {
            customer: customer_name,
            date: departure_date,
            accountName: account_name,
            payAmount,
            plantId: null,
            createdBy: req.user.id,
            moneyAccountId: req.body.account_id || null,
          },
          (mErr) => {
            if (mErr) console.error('Error mutasi bayar sebagian customer:', mErr.message);
            accountingPost
              .postCustomerPayment({
                paymentKey: `tc_${customer_name}_${departure_date}_${account_name}_${Date.now()}_${payAmount}`,
                amount: payAmount,
                date: departure_date,
                cashType: 'bank',
                createdBy: req.user.id,
                customerName: customer_name,
              })
              .catch((jErr) => console.error('Jurnal pembayaran customer gagal:', jErr.message));
            res.json({
              message: updatedInfo.payment_status === 'paid'
                ? 'Tagihan berhasil dilunasi'
                : 'Pembayaran sebagian berhasil dicatat',
              payment_status: updatedInfo.payment_status,
              payment_paid_amount: updatedInfo.payment_paid_amount,
              sisa_tagihan: updatedInfo.nominal,
            });
          }
        );
      }
    );
  });
});

router.put('/tagihan-customer/potongan-kualitas', (req, res) => {
  const { customer_name, departure_date, account_name, potongan_kualitas, potongan_alasan } = req.body;

  if (!customer_name || !departure_date || !account_name) {
    return res.status(400).json({ error: 'Customer, tanggal, dan akun diperlukan' });
  }

  const potonganNum = potongan_kualitas !== undefined && potongan_kualitas !== null && potongan_kualitas !== ''
    ? Number(potongan_kualitas)
    : 0;

  if (!Number.isFinite(potonganNum) || potonganNum < 0) {
    return res.status(400).json({ error: 'Nominal potongan tidak valid' });
  }

  const alasanText = potongan_alasan ? String(potongan_alasan).trim() : '';
  if (potonganNum > 0 && !alasanText) {
    return res.status(400).json({ error: 'Alasan potongan wajib diisi' });
  }

  fetchNotaTagihanSummary(customer_name, departure_date, account_name, (err, summary) => {
    if (err) {
      console.error('Error fetching nota for potongan:', err);
      return res.status(500).json({ error: 'Error menyimpan potongan kualitas' });
    }
    if (!summary) {
      return res.status(404).json({ error: 'Nota tidak ditemukan' });
    }

    if (summary.payment_status === 'paid') {
      return res.status(400).json({ error: 'Nota sudah lunas, potongan tidak dapat diubah' });
    }

    const gross = Number(summary.total_amount) || 0;
    if (potonganNum > gross) {
      return res.status(400).json({
        error: `Potongan melebihi total pendapatan (Rp ${gross.toLocaleString('id-ID')})`,
      });
    }

    const updatedInfo = computeNotaPayment(
      gross,
      Number(summary.dp_awal) || 0,
      Number(summary.sisa_dp) || 0,
      summary.payment_paid_amount,
      potonganNum
    );

    const dbPaymentStatus = updatedInfo.payment_status === 'paid' ? 'paid' : 'unpaid';
    const paidAmount = updatedInfo.payment_status === 'paid'
      ? updatedInfo.nominal_total
      : Math.min(summary.payment_paid_amount, updatedInfo.nominal_total);

    db.run(
      `UPDATE outgoing_stock
       SET potongan_kualitas = ?,
           potongan_alasan = ?,
           payment_paid_amount = ?,
           payment_status = ?
       WHERE customer_name = ? AND departure_date = ? AND account_name = ?`,
      [
        potonganNum,
        potonganNum > 0 ? alasanText : null,
        paidAmount,
        dbPaymentStatus,
        customer_name,
        departure_date,
        account_name,
      ],
      function(updateErr) {
        if (updateErr) {
          console.error('Error saving potongan kualitas:', updateErr);
          return res.status(500).json({ error: 'Error menyimpan potongan kualitas' });
        }
        if (this.changes === 0) {
          return res.status(404).json({ error: 'Nota tidak ditemukan' });
        }

        res.json({
          message: potonganNum > 0
            ? 'Potongan kualitas berhasil disimpan'
            : 'Potongan kualitas berhasil dihapus',
          potongan_kualitas: potonganNum,
          potongan_alasan: potonganNum > 0 ? alasanText : '',
          nominal_total: updatedInfo.nominal_total,
          nominal: updatedInfo.nominal,
          payment_status: updatedInfo.payment_status,
        });
      }
    );
  });
});

// =========================
// Customer DP (Down Payment)
// =========================

router.get('/customer-dp', (req, res) => {
  reconcileAllCustomerDpData((reconcileErr) => {
    if (reconcileErr) {
      console.error('Error reconciling customer DP:', reconcileErr);
    }

    db.all(
      `SELECT cd.id, cd.customer_name, cd.amount, cd.payment_date, cd.notes,
              COALESCE(cd.status, 'aktif') as status,
              cd.created_at, cd.updated_at, u.username as created_by_name
       FROM customer_dp cd
       LEFT JOIN users u ON cd.created_by = u.id
       ORDER BY cd.payment_date DESC, cd.created_at DESC`,
      [],
      (err, rows) => {
        if (err) {
          console.error('Error fetching customer DP:', err);
          return res.status(500).json({ error: 'Error mengambil data DP customer' });
        }

        const creditMap = new Map();
        (rows || []).forEach((row) => {
          const current = creditMap.get(row.customer_name) || {
            customer_name: row.customer_name,
            total_credited: 0,
            payment_count: 0
          };
          current.total_credited += Number(row.amount) || 0;
          current.payment_count += 1;
          creditMap.set(row.customer_name, current);
        });

        db.all(
          `SELECT lp.customer_name,
                  COALESCE(SUM(o.used), 0) as total_used,
                  lp.latest_amount,
                  lp.latest_payment_date
           FROM (
             SELECT customer_name,
                    COALESCE(SUM(amount), 0) as latest_amount,
                    MAX(payment_date) as latest_payment_date
             FROM customer_dp
             WHERE (customer_name, payment_date) IN (
               SELECT customer_name, MAX(payment_date)
               FROM customer_dp
               GROUP BY customer_name
             )
             GROUP BY customer_name
           ) lp
           LEFT JOIN (
             SELECT customer_name, departure_date,
                    CASE
                      WHEN (MAX(COALESCE(dp_awal, 0)) - MAX(COALESCE(sisa_dp, 0))) > 0
                      THEN MAX(COALESCE(dp_awal, 0)) - MAX(COALESCE(sisa_dp, 0))
                      WHEN MAX(COALESCE(dp_awal, 0)) > 0
                        AND SUM(COALESCE(revenue_after_fee, 0)) > 0
                      THEN LEAST(
                        MAX(COALESCE(dp_awal, 0)),
                        SUM(COALESCE(revenue_after_fee, 0))
                      )
                      ELSE 0
                    END as used
             FROM outgoing_stock
             GROUP BY customer_name, departure_date
           ) o ON o.customer_name = lp.customer_name AND o.departure_date >= lp.latest_payment_date
           GROUP BY lp.customer_name, lp.latest_amount, lp.latest_payment_date`,
          [],
          (usageErr, usageRows) => {
            if (usageErr) {
              console.error('Error fetching customer DP usage:', usageErr);
              return res.status(500).json({ error: 'Error mengambil pemakaian DP customer' });
            }

            const usageMap = new Map();
            (usageRows || []).forEach((row) => {
              usageMap.set(row.customer_name, {
                total_used: Number(row.total_used) || 0,
                latest_amount: Number(row.latest_amount) || 0
              });
            });

            const summary = Array.from(creditMap.values())
              .map((item) => {
                const usageInfo = usageMap.get(item.customer_name) || { total_used: 0, latest_amount: 0 };
                const totalUsed = usageInfo.total_used;
                const remaining = Math.max(0, usageInfo.latest_amount - totalUsed);
                const status = usageInfo.latest_amount > 0 && remaining <= 0 ? 'lunas' : 'aktif';
                return {
                  customer_name: item.customer_name,
                  total_credited: item.total_credited,
                  latest_dp_amount: usageInfo.latest_amount,
                  total_used: totalUsed,
                  remaining,
                  status,
                  keterangan: status === 'lunas' ? 'Lunas' : 'Aktif',
                  payment_count: item.payment_count
                };
              })
              .sort((a, b) => a.customer_name.localeCompare(b.customer_name));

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

router.get('/customer-dp/total/:customer', (req, res) => {
  const decodedCustomer = decodeURIComponent(req.params.customer);

  reconcileCustomerDpRecords(decodedCustomer, (reconcileErr) => {
    if (reconcileErr) {
      console.error('Error reconciling customer DP:', reconcileErr);
    }

    getCustomerDpBalance(decodedCustomer, (err, balance) => {
      if (err) {
        console.error('Error fetching customer DP total:', err);
        return res.status(500).json({ error: 'Error mengambil total DP customer' });
      }
      res.json({
        total_dp: balance.remaining,
        total_credited: balance.total_credited,
        total_used: balance.total_used,
        remaining: balance.remaining,
        status: balance.status
      });
    });
  });
});

router.post('/customer-dp', (req, res) => {
  const { customer_name, amount, payment_date, notes } = req.body;

  if (!customer_name || !String(customer_name).trim()) {
    return res.status(400).json({ error: 'Nama customer wajib diisi' });
  }
  if (!payment_date) {
    return res.status(400).json({ error: 'Tanggal DP wajib diisi' });
  }

  const amountNum = parseFloat(amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    return res.status(400).json({ error: 'Jumlah DP harus berupa angka lebih dari 0' });
  }

  db.run(
    `INSERT INTO customer_dp (customer_name, amount, payment_date, notes, created_by)
     VALUES (?, ?, ?, ?, ?)`,
    [
      String(customer_name).trim(),
      amountNum,
      payment_date,
      notes ? String(notes).trim() : null,
      req.user.id
    ],
    function(err) {
      if (err) {
        console.error('Error adding customer DP:', err);
        return res.status(500).json({ error: 'Error menambah DP customer' });
      }
      res.json({ message: 'DP customer berhasil dicatat', id: this.lastID });
    }
  );
});

router.put('/customer-dp/:id', (req, res) => {
  const { id } = req.params;
  const { customer_name, amount, payment_date, notes } = req.body;

  if (!customer_name || !String(customer_name).trim()) {
    return res.status(400).json({ error: 'Nama customer wajib diisi' });
  }
  if (!payment_date) {
    return res.status(400).json({ error: 'Tanggal DP wajib diisi' });
  }

  const amountNum = parseFloat(amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    return res.status(400).json({ error: 'Jumlah DP harus berupa angka lebih dari 0' });
  }

  db.run(
    `UPDATE customer_dp
     SET customer_name = ?, amount = ?, payment_date = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      String(customer_name).trim(),
      amountNum,
      payment_date,
      notes ? String(notes).trim() : null,
      id
    ],
    function(err) {
      if (err) {
        console.error('Error updating customer DP:', err);
        return res.status(500).json({ error: 'Error mengupdate DP customer' });
      }
      if (this.changes === 0) {
        return res.status(404).json({ error: 'Data tidak ditemukan' });
      }
      res.json({ message: 'DP customer berhasil diupdate' });
    }
  );
});

router.delete('/customer-dp/:id', (req, res) => {
  const { id } = req.params;

  db.run('DELETE FROM customer_dp WHERE id = ?', [id], function(err) {
    if (err) {
      console.error('Error deleting customer DP:', err);
      return res.status(500).json({ error: 'Error menghapus DP customer' });
    }
    if (this.changes === 0) {
      return res.status(404).json({ error: 'Data tidak ditemukan' });
    }
    res.json({ message: 'DP customer berhasil dihapus' });
  });
});

const fetchRekapPenjualanData = (month, year, callback) => {
  const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
  const nextMonthDate = new Date(Number(year), Number(month), 1);
  const nextMonth = `${nextMonthDate.getFullYear()}-${String(nextMonthDate.getMonth() + 1).padStart(2, '0')}-01`;

  db.all(
    `SELECT *
     FROM outgoing_stock
     WHERE departure_date >= ? AND departure_date < ?
       AND customer_name <> 'KOREKSI SETEL NOL'
     ORDER BY departure_date ASC, plat_nomor ASC, customer_name ASC, id ASC`,
    [monthStart, nextMonth],
    (err, rows) => {
      if (err) {
        return callback(err);
      }
      callback(null, buildRekapPenjualan(rows || [], month, year));
    }
  );
};

router.get('/rekap-penjualan', (req, res) => {
  const month = Number(req.query.month);
  const year = Number(req.query.year);

  if (!month || !year || month < 1 || month > 12) {
    return res.status(400).json({ error: 'Bulan dan tahun diperlukan' });
  }

  fetchRekapPenjualanData(month, year, (err, data) => {
    if (err) {
      console.error('Error fetching rekap penjualan:', err);
      return res.status(500).json({ error: 'Error mengambil rekap penjualan' });
    }
    res.json(data);
  });
});

router.get('/rekap-penjualan/pdf', (req, res) => {
  let month = Number(req.query.month);
  let year = Number(req.query.year);

  // Support ?month=YYYY-MM as well as separate month/year
  if ((!month || !year) && typeof req.query.month === 'string' && req.query.month.includes('-')) {
    const parts = String(req.query.month).split('-');
    year = Number(parts[0]);
    month = Number(parts[1]);
  }

  if (!month || !year || month < 1 || month > 12) {
    return res.status(400).json({ error: 'Bulan dan tahun diperlukan' });
  }

  fetchRekapPenjualanData(month, year, (err, data) => {
    if (err) {
      console.error('Error exporting rekap penjualan pdf:', err);
      return res.status(500).json({ error: 'Error membuat file rekap penjualan' });
    }

    try {
      const buffer = buildRekapPenjualanPdfBuffer(data);
      const monthLabel = String(month).padStart(2, '0');
      const filename = `rekap-penjualan-${year}-${monthLabel}.pdf`;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (pdfErr) {
      console.error('Error building rekap penjualan pdf:', pdfErr);
      return res.status(500).json({ error: 'Error membuat file PDF rekap penjualan' });
    }
  });
});

router.use(require('./barter'));

module.exports = router;

