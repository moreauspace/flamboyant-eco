/**
 * Stok Retur Pabrik — kirim langsung ke pabrik lain (bypass gudang).
 */
const db = require('../database/db');
const { toNumber, normalizeOutgoingStockRow } = require('./numberFormat');
const accountingPost = require('./accountingPost');
const { syncDemandAfterOutgoingChange } = require('./syncDemandFromOutgoing');

const listFactoryReturns = (status, callback) => {
  const normalizedStatus = String(status || 'pending').toLowerCase();
  let statusClause = 'AND o.factory_return_taken_at IS NULL';
  if (normalizedStatus === 'taken') {
    statusClause = 'AND o.factory_return_taken_at IS NOT NULL';
  } else if (normalizedStatus === 'all') {
    statusClause = '';
  }

  db.all(
    `SELECT o.*, u.username as created_by_name,
            COALESCE((
              SELECT SUM(d.weight) FROM outgoing_stock d
              WHERE d.source_factory_return_id = o.id
            ), 0) AS shipped_kg,
            COALESCE((
              SELECT SUM(d.quantity) FROM outgoing_stock d
              WHERE d.source_factory_return_id = o.id
            ), 0) AS shipped_qty
     FROM outgoing_stock o
     LEFT JOIN users u ON o.created_by = u.id
     WHERE o.retur_amount > 0
       AND o.tanda_terima_at IS NOT NULL
       AND COALESCE(o.bypass_warehouse, 0) = 0
       ${statusClause}
     ORDER BY o.departure_date DESC, o.customer_name ASC, o.created_at DESC`,
    [],
    (err, rows) => {
      if (err) return callback(err);

      const data = (rows || [])
        .map((row) => {
          const weight = toNumber(row.weight);
          const quantity = toNumber(row.quantity);
          const receivedWeight = row.received_weight == null ? weight : toNumber(row.received_weight);
          const receivedQuantity = row.received_quantity == null ? quantity : toNumber(row.received_quantity);
          const returKg = Math.max(0, weight - receivedWeight);
          const returBall = Math.max(0, quantity - receivedQuantity);
          const shippedKg = toNumber(row.shipped_kg);
          const shippedQty = toNumber(row.shipped_qty);
          const availableKg = Math.max(0, Math.round((returKg - shippedKg) * 1000) / 1000);
          const availableBall = Math.max(0, Math.round(returBall - shippedQty));
          return {
            ...normalizeOutgoingStockRow(row),
            received_weight: receivedWeight,
            received_quantity: receivedQuantity,
            retur_kg: returKg,
            retur_ball: returBall,
            shipped_kg: shippedKg,
            shipped_qty: shippedQty,
            available_kg: availableKg,
            available_ball: availableBall,
            retur_amount: toNumber(row.retur_amount),
            factory_return_taken_at: row.factory_return_taken_at || null,
            tanda_terima_at: row.tanda_terima_at || null,
            created_by_name: row.created_by_name || null,
            buy_price: toNumber(row.buy_price),
            sell_price: toNumber(row.sell_price),
          };
        })
        .filter((row) => {
          if (normalizedStatus === 'pending') {
            return row.available_kg > 0.0005 || row.available_ball > 0;
          }
          return true;
        });

      callback(null, data);
    }
  );
};

const getFactoryReturnPendingSummary = (callback) => {
  listFactoryReturns('pending', (err, rows) => {
    if (err) return callback(err);

    const summary = (rows || []).reduce(
      (acc, row) => {
        acc.total_kg += Number(row.available_kg) || 0;
        acc.total_ball += Number(row.available_ball) || 0;
        acc.total_amount += Number(row.retur_amount) || 0;
        acc.note_count += 1;
        return acc;
      },
      { total_kg: 0, total_ball: 0, total_amount: 0, note_count: 0 }
    );

    summary.total_kg = Math.round(summary.total_kg * 1000) / 1000;
    callback(null, summary);
  });
};

const attachFactoryReturnRoutes = (router) => {
  router.get('/factory-returns', (req, res) => {
    const status = String(req.query.status || 'pending').toLowerCase();
    listFactoryReturns(status, (err, data) => {
      if (err) {
        console.error('Error fetching factory returns:', err);
        return res.status(500).json({ error: 'Error mengambil stok retur pabrik' });
      }
      res.json({ data });
    });
  });

  router.post('/factory-returns/direct-ship', (req, res) => {
    const {
      customer_name,
      customer_address,
      account_name,
      departure_date,
      items = [],
    } = req.body || {};

    if (!customer_name || !account_name || !departure_date) {
      return res.status(400).json({ error: 'Customer, akun pembayaran, dan tanggal kirim wajib diisi' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Minimal satu barang retur harus dikirim' });
    }

    const cleaned = items
      .map((item) => ({
        source_id: Number(item.source_id),
        weight: toNumber(item.weight),
        quantity: Math.round(toNumber(item.quantity)),
        sell_price: toNumber(item.sell_price),
      }))
      .filter((item) => item.source_id > 0 && item.weight > 0);

    if (cleaned.length === 0) {
      return res.status(400).json({ error: 'Berat kirim harus lebih dari 0' });
    }

    const sourceIds = [...new Set(cleaned.map((i) => i.source_id))];
    const placeholders = sourceIds.map(() => '?').join(',');

    db.all(
      `SELECT o.*,
              COALESCE((
                SELECT SUM(d.weight) FROM outgoing_stock d WHERE d.source_factory_return_id = o.id
              ), 0) AS shipped_kg,
              COALESCE((
                SELECT SUM(d.quantity) FROM outgoing_stock d WHERE d.source_factory_return_id = o.id
              ), 0) AS shipped_qty
       FROM outgoing_stock o
       WHERE o.id IN (${placeholders})`,
      sourceIds,
      (err, sources) => {
        if (err) {
          console.error('Error loading factory return sources:', err);
          return res.status(500).json({ error: 'Error memeriksa data retur sumber' });
        }
        if (!sources || sources.length !== sourceIds.length) {
          return res.status(404).json({ error: 'Sebagian data retur sumber tidak ditemukan' });
        }

        const sourceMap = new Map(sources.map((row) => [Number(row.id), row]));
        for (const item of cleaned) {
          const src = sourceMap.get(item.source_id);
          if (!src || !(toNumber(src.retur_amount) > 0) || !src.tanda_terima_at) {
            return res.status(400).json({ error: `Retur #${item.source_id} tidak valid` });
          }
          if (src.factory_return_taken_at) {
            return res.status(400).json({ error: `Retur ${src.product_name} sudah ditandai diambil` });
          }
          const weight = toNumber(src.weight);
          const quantity = toNumber(src.quantity);
          const receivedWeight = src.received_weight == null ? weight : toNumber(src.received_weight);
          const receivedQuantity = src.received_quantity == null ? quantity : toNumber(src.received_quantity);
          const returKg = Math.max(0, weight - receivedWeight);
          const returBall = Math.max(0, quantity - receivedQuantity);
          const availableKg = Math.max(0, returKg - toNumber(src.shipped_kg));
          const availableBall = Math.max(0, returBall - toNumber(src.shipped_qty));
          if (item.weight > availableKg + 0.0005) {
            return res.status(400).json({
              error: `Berat kirim ${src.product_name} melebihi sisa retur (${availableKg} kg)`,
            });
          }
          if (item.quantity > availableBall) {
            return res.status(400).json({
              error: `Karung kirim ${src.product_name} melebihi sisa retur (${availableBall})`,
            });
          }
          if (item.sell_price < 0) {
            return res.status(400).json({ error: `Harga jual ${src.product_name} tidak valid` });
          }
        }

        const createdIds = [];
        let idx = 0;

        const markSourceTakenIfFullyShipped = (sourceId, done) => {
          db.get(
            `SELECT
               (COALESCE(o.weight,0) - COALESCE(o.received_weight, o.weight)) -
               COALESCE((SELECT SUM(d.weight) FROM outgoing_stock d WHERE d.source_factory_return_id = o.id), 0)
               AS remain_kg
             FROM outgoing_stock o WHERE o.id = ?`,
            [sourceId],
            (remainErr, remainRow) => {
              if (remainErr) return done(remainErr);
              const remain = toNumber(remainRow?.remain_kg);
              if (remain > 0.0005) return done(null);
              db.run(
                `UPDATE outgoing_stock
                 SET factory_return_taken_at = CURRENT_TIMESTAMP
                 WHERE id = ? AND factory_return_taken_at IS NULL`,
                [sourceId],
                (updErr) => done(updErr || null)
              );
            }
          );
        };

        const insertNext = () => {
          if (idx >= cleaned.length) {
            return res.json({
              message: 'Retur berhasil dikirim langsung ke pabrik tujuan (tanpa masuk gudang)',
              ids: createdIds,
            });
          }

          const item = cleaned[idx++];
          const src = sourceMap.get(item.source_id);
          const buyPrice = toNumber(src.buy_price);
          const sellPrice = item.sell_price;
          const revenue = Math.round(item.weight * sellPrice * 1000) / 1000;
          const info = `Kirim langsung dari retur ${src.customer_name} (${String(src.departure_date).slice(0, 10)})`;

          db.run(
            `INSERT INTO outgoing_stock
             (customer_name, customer_address, departure_date, account_name, product_name, supplier_code,
              nama_sopir, jenis_kendaraan, plat_nomor, weight, speleng, quantity,
              buy_price, sell_price, revenue_before_fee, revenue_after_fee, payment_status, information,
              created_by, dp_awal, sisa_dp, bypass_warehouse, source_factory_return_id)
             VALUES (?, ?, ?, ?, ?, ?, '', '', '', ?, 0, ?, ?, ?, ?, ?, 'unpaid', ?, ?, 0, 0, 1, ?)`,
            [
              customer_name,
              customer_address || '',
              String(departure_date).slice(0, 10),
              account_name,
              src.product_name,
              src.supplier_code || null,
              item.weight,
              item.quantity,
              buyPrice,
              sellPrice,
              revenue,
              revenue,
              info,
              req.user.id,
              item.source_id,
            ],
            function (insertErr) {
              if (insertErr) {
                console.error('Error creating direct-ship outgoing:', insertErr);
                return res.status(500).json({ error: 'Error menyimpan barang keluar kirim langsung' });
              }
              const newId = this.lastID;
              createdIds.push(newId);

              accountingPost
                .postSaleOutgoing({
                  outgoingId: newId,
                  productName: src.product_name,
                  date: String(departure_date).slice(0, 10),
                  quantityKg: item.weight,
                  revenue,
                  createdBy: req.user.id,
                  customerName: customer_name,
                  skipInventory: true,
                })
                .catch((jErr) => console.error('Jurnal kirim langsung gagal:', jErr.message));

              syncDemandAfterOutgoingChange({
                product_name: src.product_name,
                departure_date: String(departure_date).slice(0, 10),
                customer_name,
                account_name,
              });

              src.shipped_kg = toNumber(src.shipped_kg) + item.weight;
              src.shipped_qty = toNumber(src.shipped_qty) + item.quantity;

              markSourceTakenIfFullyShipped(item.source_id, (markErr) => {
                if (markErr) console.error('Warning mark taken after direct-ship:', markErr);
                insertNext();
              });
            }
          );
        };

        insertNext();
      }
    );
  });

  router.put('/factory-returns/:id/taken', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID retur pabrik tidak valid' });
    }

    db.get(
      `SELECT id, retur_amount, tanda_terima_at, factory_return_taken_at
       FROM outgoing_stock WHERE id = ?`,
      [id],
      (err, row) => {
        if (err) {
          return res.status(500).json({ error: 'Error memeriksa data retur pabrik' });
        }
        if (!row || !(toNumber(row.retur_amount) > 0) || !row.tanda_terima_at) {
          return res.status(404).json({ error: 'Data retur pabrik tidak ditemukan' });
        }
        if (row.factory_return_taken_at) {
          return res.json({ message: 'Retur sudah ditandai diambil sebelumnya' });
        }
        db.run(
          `UPDATE outgoing_stock SET factory_return_taken_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [id],
          function (updateErr) {
            if (updateErr) {
              console.error('Error marking factory return taken:', updateErr);
              return res.status(500).json({ error: 'Error menandai retur sudah diambil' });
            }
            res.json({ message: 'Retur pabrik ditandai sudah diambil' });
          }
        );
      }
    );
  });

  router.put('/factory-returns/:id/restore', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID retur pabrik tidak valid' });
    }

    db.get(
      `SELECT id, retur_amount, tanda_terima_at
       FROM outgoing_stock WHERE id = ?`,
      [id],
      (err, row) => {
        if (err) {
          return res.status(500).json({ error: 'Error memeriksa data retur pabrik' });
        }
        if (!row || !(toNumber(row.retur_amount) > 0) || !row.tanda_terima_at) {
          return res.status(404).json({ error: 'Data retur pabrik tidak ditemukan' });
        }

        // Batalkan semua kiriman langsung terkait (beserta tagihan/jurnalnya)
        db.all(
          `SELECT id, customer_name FROM outgoing_stock WHERE source_factory_return_id = ?`,
          [id],
          (shipErr, ships) => {
            if (shipErr) {
              console.error('Error listing direct-ship links:', shipErr);
              return res.status(500).json({ error: 'Error memeriksa kiriman langsung terkait' });
            }

            const linked = ships || [];
            let idx = 0;

            const clearTaken = () => {
              db.run(
                `UPDATE outgoing_stock SET factory_return_taken_at = NULL WHERE id = ?`,
                [id],
                function (updateErr) {
                  if (updateErr) {
                    console.error('Error restoring factory return:', updateErr);
                    return res.status(500).json({ error: 'Error mengembalikan retur ke daftar' });
                  }
                  res.json({
                    message:
                      linked.length > 0
                        ? `Retur dikembalikan. ${linked.length} kiriman langsung + tagihan terkait dibatalkan.`
                        : 'Retur pabrik dikembalikan ke daftar stok retur',
                    cancelled_shipments: linked.length,
                  });
                }
              );
            };

            const deleteNextShip = () => {
              if (idx >= linked.length) return clearTaken();
              const ship = linked[idx++];
              db.run('DELETE FROM outgoing_stock WHERE id = ?', [ship.id], (delErr) => {
                if (delErr) {
                  console.error('Error deleting direct-ship outgoing:', delErr);
                  return res.status(500).json({ error: 'Error membatalkan kiriman langsung terkait' });
                }
                accountingPost.removeSaleOutgoing(ship.id).catch(() => {});
                deleteNextShip();
              });
            };

            deleteNextShip();
          }
        );
      }
    );
  });
};

module.exports = {
  attachFactoryReturnRoutes,
  listFactoryReturns,
  getFactoryReturnPendingSummary,
};
