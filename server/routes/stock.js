const express = require('express');
const db = require('../database/db');
const { authenticateToken, checkRole } = require('../middleware/auth');
const { getFactoryReturnPendingSummary } = require('../utils/factoryReturnDirectShip');
const { getJakartaToday } = require('../utils/dateUtils');
const {
  getProductBookBalance,
  loadIncomingAndOutgoing,
  withRemainingStock,
  isRegularIncomingLot,
  isReturnIncomingLot,
  ZERO_RESET_CUSTOMER,
  ZERO_RESET_SUPPLIER,
  ZERO_RESET_ACCOUNT,
  ZERO_RESET_INFO,
} = require('../utils/stockAvailability');
const { toNumber } = require('../utils/numberFormat');

const router = express.Router();

// All routes require authentication and purchasing role (or manager)
router.use(authenticateToken);
router.use(checkRole('purchasing'));

// Get all stock grouped by month - ONLY manual additions (exclude calendar/incoming stock)
router.get('/stock', (req, res) => {
  const { month, year } = req.query;
  
  let query = `SELECT s.*, u.username as created_by_name 
               FROM stock s 
               LEFT JOIN users u ON s.created_by = u.id 
               WHERE (s.source = 'manual' OR s.source IS NULL)`;
  const params = [];

  if (month) {
    query += ' AND s.month = ?';
    params.push(month);
  }

  if (year) {
    query += ' AND s.year = ?';
    params.push(year);
  }

  query += ' ORDER BY s.year DESC, s.month DESC, s.goods_name';

  db.all(query, params, (err, rows) => {
    if (err) {
      return res.status(500).json({ error: 'Error mengambil data' });
    }
    res.json({ data: rows });
  });
});

// Get stock summary (calculate from source data: incoming - outgoing stock for accuracy)
router.get('/stock/summary', (req, res) => {
  // Calculate summary from incoming_stock - outgoing_stock for accuracy
  // This ensures deleted items from calendar are not counted
  // Stock Management should show actual current stock from calendar
  db.all(
    `SELECT 
      goods_name,
      SUM(weight) as total_quantity,
      SUM(weight * COALESCE(price_per_kg, 0)) as weighted_price_sum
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
            const weightedSum = typeof item.weighted_price_sum === 'string'
              ? parseFloat(item.weighted_price_sum)
              : (item.weighted_price_sum || 0);
            const averagePrice = quantity > 0 ? weightedSum / quantity : 0;
            stockMap.set(item.goods_name, {
              goods_name: item.goods_name,
              total_quantity: quantity,
              average_price: averagePrice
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
                average_price: 0
              });
            }
          });

          // Convert map to array (include zero / negative book qty)
          const summary = Array.from(stockMap.values())
            .map(item => ({
              goods_name: item.goods_name,
              total_quantity: Math.round((item.total_quantity || 0) * 1000) / 1000,
              average_price: Math.round(item.average_price || 0)
            }))
            .sort((a, b) => b.total_quantity - a.total_quantity);

          // Calculate total for logging
          const calculatedTotal = summary.reduce((sum, item) => sum + item.total_quantity, 0);
          console.log(`Stock summary calculated from incoming-outgoing: ${summary.length} items, total: ${calculatedTotal} kg`);
          res.json({ data: summary });
        }
      );
    }
  );
});

// Get total warehouse stock (calculate from incoming_stock - outgoing_stock for accuracy)
// This ensures deleted items from calendar are not counted
router.get('/stock/total', (req, res) => {
  console.log('[STOCK/TOTAL] Endpoint called');
  // Calculate from incoming_stock (excluding returns) - outgoing_stock
  // This ensures only current/active stock is counted (deleted items are automatically excluded)
  db.get(
    `SELECT SUM(weight) as total FROM incoming_stock
     WHERE is_return_goods = 0 AND COALESCE(return_type, '') != 'supplier'`,
    [],
    (incomingErr, incomingRow) => {
      if (incomingErr) {
        console.error('[STOCK/TOTAL] Error fetching incoming stock total:', incomingErr);
        return res.status(500).json({ error: 'Error mengambil total dari incoming stock' });
      }
      
      console.log('[STOCK/TOTAL] Incoming row result:', incomingRow);
      
      // Handle null result from SQLite (when no rows match)
      let incomingTotal = 0;
      if (incomingRow && incomingRow.total !== null && incomingRow.total !== undefined) {
        incomingTotal = typeof incomingRow.total === 'string' 
          ? parseFloat(incomingRow.total) 
          : Number(incomingRow.total);
        if (isNaN(incomingTotal)) incomingTotal = 0;
      }
      
      console.log('[STOCK/TOTAL] Incoming stock total:', incomingTotal, '(raw:', incomingRow?.total, ', type:', typeof incomingRow?.total, ')');
      
      // Get total outgoing stock
      db.get(
        `SELECT SUM(weight) as total FROM outgoing_stock WHERE COALESCE(bypass_warehouse, 0) = 0`,
        [],
        (outgoingErr, outgoingRow) => {
          if (outgoingErr) {
            console.error('[STOCK/TOTAL] Error fetching outgoing stock total:', outgoingErr);
            return res.status(500).json({ error: 'Error mengambil total dari outgoing stock' });
          }
          
          console.log('[STOCK/TOTAL] Outgoing row result:', outgoingRow);
          
          // Handle null result from SQLite (when no rows match)
          let outgoingTotal = 0;
          if (outgoingRow && outgoingRow.total !== null && outgoingRow.total !== undefined) {
            outgoingTotal = typeof outgoingRow.total === 'string'
              ? parseFloat(outgoingRow.total)
              : Number(outgoingRow.total);
            if (isNaN(outgoingTotal)) outgoingTotal = 0;
          }
          
          console.log('[STOCK/TOTAL] Outgoing stock total:', outgoingTotal, '(raw:', outgoingRow?.total, ', type:', typeof outgoingRow?.total, ')');
          
          const netTotal = Math.max(0, incomingTotal - outgoingTotal);
          console.log('[STOCK/TOTAL] Net total warehouse stock:', netTotal);
          console.log('[STOCK/TOTAL] Sending response:', { total: netTotal });
          
          res.json({ total: netTotal });
        }
      );
    }
  );
});

// Get total return goods stock (sisa retur di gudang)
router.get('/stock/total-return', (req, res) => {
  console.log('[STOCK/TOTAL-RETURN] Endpoint called');
  loadIncomingAndOutgoing((err, incomingRows, outgoingRows) => {
    if (err) {
      console.error('[STOCK/TOTAL-RETURN] Error fetching return goods total:', err);
      return res.status(500).json({ error: 'Error mengambil total return goods' });
    }

    const total = withRemainingStock(incomingRows || [], outgoingRows || [])
      .filter((lot) => isRegularIncomingLot(lot) && isReturnIncomingLot(lot))
      .reduce((sum, lot) => sum + toNumber(lot.remaining_weight), 0);

    const finalTotal = Math.round(Math.max(0, total) * 1000) / 1000;
    console.log('[STOCK/TOTAL-RETURN] Total return goods stock (remaining):', finalTotal);
    res.json({ total: finalTotal });
  });
});

// Total stok retur masih di pabrik (belum masuk gudang) — halaman Sales Stok Retur Pabrik
router.get('/stock/total-factory-return', (req, res) => {
  getFactoryReturnPendingSummary((err, summary) => {
    if (err) {
      console.error('[STOCK/TOTAL-FACTORY-RETURN] Error:', err);
      return res.status(500).json({ error: 'Error mengambil total stok retur di gudang' });
    }
    res.json({
      total: summary.total_kg,
      total_ball: summary.total_ball,
      total_amount: summary.total_amount,
      note_count: summary.note_count,
    });
  });
});

// Get summary for return goods (sisa di gudang = masuk retur − bagian keluar)
router.get('/stock/summary-return', (req, res) => {
  loadIncomingAndOutgoing((err, incomingRows, outgoingRows) => {
    if (err) {
      console.error('Error fetching return goods summary:', err);
      return res.status(500).json({ error: 'Error mengambil summary return goods' });
    }

    const withRemaining = withRemainingStock(incomingRows || [], outgoingRows || [])
      .filter((lot) => isRegularIncomingLot(lot) && isReturnIncomingLot(lot));

    const byProduct = new Map();
    withRemaining.forEach((lot) => {
      const name = String(lot.goods_name || '').trim();
      if (!name) return;
      const remW = toNumber(lot.remaining_weight);
      const buy = toNumber(lot.price_per_kg);
      if (!byProduct.has(name)) {
        byProduct.set(name, { goods_name: name, total_quantity: 0, weighted_price_sum: 0 });
      }
      const row = byProduct.get(name);
      row.total_quantity += remW;
      row.weighted_price_sum += remW * buy;
    });

    const summary = Array.from(byProduct.values())
      .map((row) => {
        const quantity = Math.round((row.total_quantity || 0) * 1000) / 1000;
        const averagePrice = quantity > 0.0001 ? row.weighted_price_sum / quantity : 0;
        return {
          goods_name: row.goods_name,
          total_quantity: quantity,
          average_price: Math.round(averagePrice),
        };
      })
      .filter((row) => Math.abs(row.total_quantity) > 0.0001)
      .sort((a, b) => b.total_quantity - a.total_quantity);

    console.log(`Return goods summary (remaining): ${summary.length} items`);
    res.json({ data: summary });
  });
});

// Add stock
router.post('/stock', (req, res) => {
  const {
    goods_name,
    quantity,
    unit,
    month,
    year
  } = req.body;

  if (!goods_name || !quantity || !month || !year) {
    return res.status(400).json({ error: 'Data tidak lengkap' });
  }

  // Check if month is closed
  db.get(
    'SELECT * FROM month_closures WHERE month = ? AND year = ?',
    [month, year],
    (err, closure) => {
      if (err) {
        return res.status(500).json({ error: 'Error checking month closure' });
      }
      if (closure) {
        return res.status(400).json({ error: 'Bulan ini sudah ditutup' });
      }

      db.run(
        `INSERT INTO stock (goods_name, quantity, unit, month, year, created_by, source) 
         VALUES (?, ?, ?, ?, ?, ?, 'manual')`,
        [goods_name, quantity, unit || 'kg', month, year, req.user.id],
        function(err) {
          if (err) {
            return res.status(500).json({ error: 'Error menyimpan data' });
          }
          res.json({ 
            message: 'Data berhasil ditambahkan',
            id: this.lastID 
          });
        }
      );
    }
  );
});

// Update stock
router.put('/stock/:id', (req, res) => {
  const { id } = req.params;
  const {
    goods_name,
    quantity,
    unit,
    month,
    year
  } = req.body;

  if (!goods_name || !quantity || !month || !year) {
    return res.status(400).json({ error: 'Data tidak lengkap' });
  }

  db.run(
    `UPDATE stock 
     SET goods_name = ?, quantity = ?, unit = ?, month = ?, year = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [goods_name, quantity, unit || 'kg', month, year, id],
    function(err) {
      if (err) {
        return res.status(500).json({ error: 'Error mengupdate data' });
      }
      if (this.changes === 0) {
        return res.status(404).json({ error: 'Data tidak ditemukan' });
      }
      res.json({ message: 'Data berhasil diupdate' });
    }
  );
});

// Delete stock
router.delete('/stock/:id', (req, res) => {
  const { id } = req.params;

  db.run('DELETE FROM stock WHERE id = ?', [id], function(err) {
    if (err) {
      return res.status(500).json({ error: 'Error menghapus data' });
    }
    if (this.changes === 0) {
      return res.status(404).json({ error: 'Data tidak ditemukan' });
    }
    res.json({ message: 'Data berhasil dihapus' });
  });
});

// Close month
router.post('/stock/close-month', (req, res) => {
  const { month, year } = req.body;

  if (!month || !year) {
    return res.status(400).json({ error: 'Bulan dan tahun diperlukan' });
  }

  db.run(
    `INSERT INTO month_closures (month, year, closed_by) 
     VALUES (?, ?, ?)`,
    [month, year, req.user.id],
    function(err) {
      if (err) {
        if (err.message.includes('UNIQUE constraint')) {
          return res.status(400).json({ error: 'Bulan ini sudah ditutup sebelumnya' });
        }
        return res.status(500).json({ error: 'Error menutup bulan' });
      }
      res.json({ message: 'Bulan berhasil ditutup' });
    }
  );
});

// Check month closure status
router.get('/stock/month-status', (req, res) => {
  const { month, year } = req.query;

  db.get(
    'SELECT * FROM month_closures WHERE month = ? AND year = ?',
    [month, year],
    (err, row) => {
      if (err) {
        return res.status(500).json({ error: 'Error checking status' });
      }
      res.json({ isClosed: !!row });
    }
  );
});

/**
 * Samakan sisa buku satu jenis ke hasil hitung fisik (target_weight).
 * - target < buku → koreksi keluar (tanpa H.Beli)
 * - target > buku → koreksi masuk (wajib H.Beli untuk lot penyesuaian)
 * - target = 0 → sama seperti setel ke 0
 * Tidak membuat jurnal akuntansi.
 *
 * Body: { product_name, target_weight, buy_price?, confirm: true }
 * Alias lama: POST /stock/zero-reset → target_weight = 0
 */
const applyPhysicalStockMatch = (req, res, forcedTarget = null) => {
  const productName = String(req.body?.product_name || '').trim();
  const confirmed = req.body?.confirm === true || req.body?.confirm === 1 || req.body?.confirm === '1';
  const targetRaw = forcedTarget != null ? forcedTarget : req.body?.target_weight;
  const targetWeight = Math.round((parseFloat(targetRaw) || 0) * 1000) / 1000;
  const buyPriceRaw = req.body?.buy_price;
  const buyPriceNum = buyPriceRaw === undefined || buyPriceRaw === null || buyPriceRaw === ''
    ? null
    : Math.ceil(Math.max(0, parseFloat(buyPriceRaw) || 0));

  if (!productName) {
    return res.status(400).json({ error: 'Nama jenis barang wajib diisi' });
  }
  if (!confirmed) {
    return res.status(400).json({ error: 'Konfirmasi wajib sebelum menyamakan stok ke fisik' });
  }
  if (isNaN(targetWeight) || targetWeight < 0) {
    return res.status(400).json({ error: 'Berat fisik (kg) tidak valid' });
  }

  getProductBookBalance(productName, (balErr, balance) => {
    if (balErr) {
      console.error('Error computing book balance for physical match:', balErr);
      return res.status(500).json({ error: balErr.message || 'Error menghitung sisa stok' });
    }

    const remaining = Number(balance.remaining) || 0;
    const goodsName = balance.product_name || productName;
    const delta = Math.round((targetWeight - remaining) * 1000) / 1000;

    if (Math.abs(delta) <= 0.001) {
      return res.json({
        message: `${goodsName} sudah sama dengan fisik (${targetWeight} kg)`,
        data: {
          product_name: goodsName,
          before: remaining,
          after: targetWeight,
          action: 'none',
        },
      });
    }

    const today = getJakartaToday();
    const userId = req.user && req.user.id ? req.user.id : null;
    const infoText = targetWeight === 0
      ? ZERO_RESET_INFO
      : `Koreksi stok: samakan ke fisik ${targetWeight} kg. Tanpa jurnal.`;

    // Buku lebih besar dari fisik → kurangi dengan keluar koreksi
    if (delta < 0) {
      const weightNum = Math.round(Math.abs(delta) * 1000) / 1000;
      const notaUid = `phys-match:${Date.now().toString(36)}`;

      db.run(
        `INSERT INTO outgoing_stock
         (customer_name, customer_address, departure_date, account_name, product_name, supplier_code,
          nama_sopir, jenis_kendaraan, plat_nomor, weight, speleng, quantity,
          buy_price, sell_price, revenue_before_fee, revenue_after_fee, payment_status,
          information, created_by, dp_awal, sisa_dp, ongkos, is_barter, nota_uid, bypass_warehouse)
         VALUES (?, '', ?, ?, ?, NULL, '', '', '', ?, 0, 0, 0, 0, 0, 0, 'paid', ?, ?, 0, 0, 0, 0, ?, 0)`,
        [
          ZERO_RESET_CUSTOMER,
          today,
          ZERO_RESET_ACCOUNT,
          goodsName,
          weightNum,
          infoText,
          userId,
          notaUid,
        ],
        function (insErr) {
          if (insErr) {
            console.error('Error inserting physical-match outgoing:', insErr);
            return res.status(500).json({ error: 'Gagal menyimpan koreksi keluar' });
          }

          res.json({
            message: `${goodsName}: buku ${remaining} kg → fisik ${targetWeight} kg (koreksi keluar ${weightNum} kg)`,
            data: {
              product_name: goodsName,
              before: remaining,
              after: targetWeight,
              action: 'outgoing_correction',
              weight: weightNum,
              outgoing_id: this.lastID,
            },
          });
        }
      );
      return;
    }

    // Buku lebih kecil dari fisik → tambah masuk koreksi (perlu H.Beli)
    const weightNum = Math.round(delta * 1000) / 1000;

    const finishIncoming = (pricePerKg) => {
      const price = Math.ceil(Math.max(0, Number(pricePerKg) || 0));
      if (price <= 0) {
        return res.status(400).json({
          error: 'H.Beli wajib diisi (Rp/kg) karena fisik lebih besar dari buku — dipakai untuk lot penyesuaian',
        });
      }
      const totalPrice = Math.round(weightNum * price * 1000) / 1000;
      const stamp = Date.now().toString(36).toUpperCase();
      const code = `PHYS-${stamp}`;

      db.run(
        `INSERT INTO incoming_stock
           (supplier_name, goods_name, weight, price_per_kg, total_price, code, arrival_date, information,
            is_return_goods, return_reason, return_type, jumlah_karung, created_by, price,
            dp_awal, sisa_dp, potongan_persen)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', NULL, 0, ?, ?, 0, 0, 0)`,
        [
          ZERO_RESET_SUPPLIER,
          goodsName,
          weightNum,
          price,
          totalPrice,
          code,
          today,
          infoText,
          userId,
          price,
        ],
        function (insErr) {
          if (insErr) {
            console.error('Error inserting physical-match incoming:', insErr);
            return res.status(500).json({ error: 'Gagal menyimpan koreksi masuk' });
          }

          res.json({
            message: `${goodsName}: buku ${remaining} kg → fisik ${targetWeight} kg (koreksi masuk ${weightNum} kg @ Rp ${price})`,
            data: {
              product_name: goodsName,
              before: remaining,
              after: targetWeight,
              action: 'incoming_correction',
              weight: weightNum,
              buy_price: price,
              incoming_id: this.lastID,
              code,
            },
          });
        }
      );
    };

    if (buyPriceNum != null && buyPriceNum > 0) {
      return finishIncoming(buyPriceNum);
    }

    // Default: harga rata-rata lot yang ada, lalu latest_price jenis barang
    db.get(
      `SELECT
         CASE WHEN SUM(weight) > 0
           THEN SUM(weight * COALESCE(price_per_kg, 0)) / SUM(weight)
           ELSE NULL
         END AS avg_price
       FROM incoming_stock
       WHERE UPPER(TRIM(goods_name)) = UPPER(TRIM(?))
         AND COALESCE(is_return_goods, 0) = 0
         AND COALESCE(return_type, '') != 'supplier'
         AND COALESCE(price_per_kg, 0) > 0`,
      [goodsName],
      (avgErr, avgRow) => {
        if (avgErr) {
          console.error('Error fetching avg buy price:', avgErr);
        }
        const avg = avgRow && avgRow.avg_price != null ? Number(avgRow.avg_price) : 0;
        if (avg > 0) {
          return finishIncoming(Math.ceil(avg));
        }

        db.get(
          `SELECT latest_price FROM product_types
           WHERE UPPER(TRIM(name)) = UPPER(TRIM(?))
           LIMIT 1`,
          [goodsName],
          (ptErr, ptRow) => {
            if (ptErr) {
              console.error('Error fetching product type price:', ptErr);
            }
            const latest = ptRow && ptRow.latest_price != null ? Number(ptRow.latest_price) : 0;
            if (latest > 0) {
              return finishIncoming(Math.ceil(latest));
            }
            finishIncoming(0);
          }
        );
      }
    );
  });
};

router.post('/stock/set-physical', (req, res) => applyPhysicalStockMatch(req, res, null));

router.post('/stock/zero-reset', (req, res) => applyPhysicalStockMatch(req, res, 0));

module.exports = router;

