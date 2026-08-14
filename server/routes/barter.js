const express = require('express');
const db = require('../database/db');
const { toNumber } = require('../utils/numberFormat');
const {
  settlementFromSelisih,
  generateBarterCode,
  addStockQuantity,
  subtractStockQuantity,
} = require('../utils/barterHelpers');
const accountingPost = require('../utils/accountingPost');
const { syncDemandAfterOutgoingChange } = require('../utils/syncDemandFromOutgoing');

const router = express.Router();

const normalizeItem = (raw, direction) => {
  const product_name = String(raw?.product_name || raw?.goods_name || '').trim();
  const weight = toNumber(raw?.weight);
  const quantity = Math.max(0, Math.round(toNumber(raw?.quantity ?? raw?.jumlah_karung)));
  const price = toNumber(raw?.price ?? raw?.sell_price ?? raw?.price_per_kg);
  const line_total =
    raw?.line_total != null && raw?.line_total !== ''
      ? toNumber(raw.line_total)
      : Math.round(weight * price * 1000) / 1000;
  return {
    direction,
    product_name,
    supplier_code: raw?.supplier_code ? String(raw.supplier_code).trim() : null,
    weight,
    quantity,
    price,
    line_total,
  };
};

const runSeries = (tasks, done) => {
  let i = 0;
  const next = (err) => {
    if (err) return done(err);
    if (i >= tasks.length) return done(null);
    const task = tasks[i++];
    task(next);
  };
  next(null);
};

router.get('/barter', (req, res) => {
  const { customer_name, from, to } = req.query;
  const where = [];
  const params = [];
  if (customer_name) {
    where.push('bt.customer_name = ?');
    params.push(customer_name);
  }
  if (from) {
    where.push('bt.barter_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('bt.barter_date <= ?');
    params.push(to);
  }
  const sql = `
    SELECT bt.*, u.username AS created_by_name
    FROM barter_transactions bt
    LEFT JOIN users u ON u.id = bt.created_by
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY bt.barter_date DESC, bt.id DESC
  `;
  db.all(sql, params, (err, rows) => {
    if (err) {
      console.error('Error listing barter:', err);
      return res.status(500).json({ error: 'Error mengambil data barter' });
    }
    res.json({
      data: (rows || []).map((r) => ({
        ...r,
        total_nilai_keluar: toNumber(r.total_nilai_keluar),
        total_nilai_masuk: toNumber(r.total_nilai_masuk),
        selisih: toNumber(r.selisih),
      })),
    });
  });
});

router.get('/barter/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID barter tidak valid' });

  db.get(
    `SELECT bt.*, u.username AS created_by_name
     FROM barter_transactions bt
     LEFT JOIN users u ON u.id = bt.created_by
     WHERE bt.id = ?`,
    [id],
    (err, header) => {
      if (err) {
        console.error('Error fetching barter:', err);
        return res.status(500).json({ error: 'Error mengambil detail barter' });
      }
      if (!header) return res.status(404).json({ error: 'Barter tidak ditemukan' });

      db.all(
        'SELECT * FROM barter_items WHERE barter_id = ? ORDER BY direction ASC, id ASC',
        [id],
        (itemErr, items) => {
          if (itemErr) {
            console.error('Error fetching barter items:', itemErr);
            return res.status(500).json({ error: 'Error mengambil item barter' });
          }
          res.json({
            data: {
              ...header,
              total_nilai_keluar: toNumber(header.total_nilai_keluar),
              total_nilai_masuk: toNumber(header.total_nilai_masuk),
              selisih: toNumber(header.selisih),
              items: (items || []).map((it) => ({
                ...it,
                weight: toNumber(it.weight),
                quantity: toNumber(it.quantity),
                price: toNumber(it.price),
                line_total: toNumber(it.line_total),
              })),
            },
          });
        }
      );
    }
  );
});

router.post('/barter', (req, res) => {
  const customer_name = String(req.body?.customer_name || '').trim();
  const customer_address = String(req.body?.customer_address || '').trim();
  const barter_date = String(req.body?.barter_date || '').trim();
  const account_name = String(req.body?.account_name || '').trim();
  const notes = String(req.body?.notes || '').trim();
  const outRaw = Array.isArray(req.body?.items_out) ? req.body.items_out : [];
  const inRaw = Array.isArray(req.body?.items_in) ? req.body.items_in : [];

  if (!customer_name || !barter_date || !account_name) {
    return res.status(400).json({ error: 'Customer, tanggal, dan akun pembayaran wajib diisi' });
  }
  if (outRaw.length === 0 || inRaw.length === 0) {
    return res.status(400).json({ error: 'Minimal 1 barang keluar dan 1 barang masuk' });
  }

  const itemsOut = outRaw.map((r) => normalizeItem(r, 'out'));
  const itemsIn = inRaw.map((r) => normalizeItem(r, 'in'));

  if (itemsOut.some((i) => !i.product_name || i.weight <= 0)) {
    return res.status(400).json({ error: 'Barang keluar: nama dan berat wajib valid' });
  }
  if (itemsIn.some((i) => !i.product_name || i.weight <= 0)) {
    return res.status(400).json({ error: 'Barang masuk: nama dan berat wajib valid' });
  }

  const totalOut = itemsOut.reduce((s, i) => s + i.line_total, 0);
  const totalIn = itemsIn.reduce((s, i) => s + i.line_total, 0);
  const selisih = Math.round((totalOut - totalIn) * 1000) / 1000;
  const settlement_direction = settlementFromSelisih(selisih);
  const outPaymentStatus = selisih > 0 ? 'unpaid' : 'paid';
  const inPaymentStatus = selisih < 0 ? 'unpaid' : 'paid';
  const userId = req.user.id;

  // Validasi: jangan campur dengan nota biasa / barter lain di kunci yang sama
  db.get(
    `SELECT id, barter_id FROM outgoing_stock
     WHERE customer_name = ? AND departure_date = ? AND account_name = ?
     LIMIT 1`,
    [customer_name, barter_date, account_name],
    (existOutErr, existOut) => {
      if (existOutErr) {
        console.error(existOutErr);
        return res.status(500).json({ error: 'Error validasi stok keluar' });
      }
      if (existOut) {
        return res.status(400).json({
          error:
            'Sudah ada stok keluar untuk customer + tanggal + akun ini. Pilih tanggal/akun lain agar barter tidak tercampur dengan nota biasa.',
        });
      }

      db.get(
        `SELECT id, barter_id FROM incoming_stock
         WHERE supplier_name = ? AND arrival_date = ?
         LIMIT 1`,
        [customer_name, barter_date],
        (existInErr, existIn) => {
          if (existInErr) {
            console.error(existInErr);
            return res.status(500).json({ error: 'Error validasi stok masuk' });
          }
          if (existIn) {
            return res.status(400).json({
              error:
                'Sudah ada stok masuk atas nama customer ini di tanggal tersebut. Pilih tanggal lain agar barter tidak tercampur.',
            });
          }

          generateBarterCode(barter_date, (codeErr, barter_code) => {
            if (codeErr) {
              console.error(codeErr);
              return res.status(500).json({ error: 'Error membuat kode barter' });
            }

            db.run(
              `INSERT INTO barter_transactions
               (barter_code, customer_name, customer_address, barter_date, account_name,
                total_nilai_keluar, total_nilai_masuk, selisih, settlement_direction, notes, created_by)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                barter_code,
                customer_name,
                customer_address,
                barter_date,
                account_name,
                totalOut,
                totalIn,
                selisih,
                settlement_direction,
                notes || null,
                userId,
              ],
              function (headerErr) {
                if (headerErr) {
                  console.error('Error inserting barter:', headerErr);
                  return res.status(500).json({ error: 'Error menyimpan barter' });
                }
                const barterId = this.lastID;

                const createdOutgoingIds = [];
                const createdIncomingIds = [];
                const createdItemMeta = [];

                const insertOutTasks = itemsOut.map((item) => (done) => {
                  db.run(
                    `INSERT INTO outgoing_stock
                     (customer_name, customer_address, departure_date, account_name, product_name, supplier_code,
                      nama_sopir, jenis_kendaraan, plat_nomor, weight, speleng, quantity,
                      buy_price, sell_price, revenue_before_fee, revenue_after_fee, payment_status,
                      information, created_by, dp_awal, sisa_dp, barter_id)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                      customer_name,
                      customer_address,
                      barter_date,
                      account_name,
                      item.product_name,
                      item.supplier_code,
                      '',
                      '',
                      '',
                      item.weight,
                      0,
                      item.quantity || 0,
                      0,
                      item.price,
                      item.line_total,
                      item.line_total,
                      outPaymentStatus,
                      `Barter ${barter_code}`,
                      userId,
                      0,
                      0,
                      barterId,
                    ],
                    function (outErr) {
                      if (outErr) return done(outErr);
                      const outId = this.lastID;
                      createdOutgoingIds.push(outId);
                      subtractStockQuantity(item.product_name, item.weight, barter_date, (stockErr) => {
                        if (stockErr) console.error('Barter out stock sync:', stockErr);
                        db.run(
                          `INSERT INTO barter_items
                           (barter_id, direction, product_name, supplier_code, weight, quantity, price, line_total, outgoing_stock_id)
                           VALUES (?, 'out', ?, ?, ?, ?, ?, ?, ?)`,
                          [
                            barterId,
                            item.product_name,
                            item.supplier_code,
                            item.weight,
                            item.quantity,
                            item.price,
                            item.line_total,
                            outId,
                          ],
                          function (itemErr) {
                            if (itemErr) return done(itemErr);
                            createdItemMeta.push({ id: this.lastID, direction: 'out' });
                            done(null);
                          }
                        );
                      });
                    }
                  );
                });

                const insertInTasks = itemsIn.map((item) => (done) => {
                  const pricePerKg = item.weight > 0 ? item.line_total / item.weight : item.price;
                  db.run(
                    `INSERT INTO incoming_stock
                     (supplier_name, goods_name, weight, price_per_kg, total_price, code, arrival_date, information,
                      is_return_goods, return_reason, return_type, jumlah_karung, created_by, price,
                      dp_awal, sisa_dp, potongan_persen, ongkos_mode, ongkos_total_berat, ongkos_harga, ongkos_total,
                      ongkos_harga_tonase, ongkos_harga_non_tonase, ongkos_keterangan, ongkos_keterangan_non_tonase,
                      ongkos_ditanggung, ongkos_ditanggung_tonase, ongkos_ditanggung_non_tonase,
                      payment_status, payment_paid_amount, barter_id, synced)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?, ?, 0, 0, 0, 'none', 0, 0, 0, 0, 0, NULL, NULL,
                             'supplier', 'supplier', 'supplier', ?, 0, ?, 1)`,
                    [
                      customer_name,
                      item.product_name,
                      item.weight,
                      pricePerKg,
                      item.line_total,
                      barter_code,
                      barter_date,
                      `Barter ${barter_code}`,
                      item.quantity || 0,
                      userId,
                      pricePerKg,
                      inPaymentStatus,
                      barterId,
                    ],
                    function (inErr) {
                      if (inErr) return done(inErr);
                      const inId = this.lastID;
                      createdIncomingIds.push(inId);
                      addStockQuantity(item.product_name, item.weight, barter_date, userId, (stockErr) => {
                        if (stockErr) console.error('Barter in stock sync:', stockErr);
                        db.run(
                          `INSERT INTO barter_items
                           (barter_id, direction, product_name, supplier_code, weight, quantity, price, line_total, incoming_stock_id)
                           VALUES (?, 'in', ?, ?, ?, ?, ?, ?, ?)`,
                          [
                            barterId,
                            item.product_name,
                            item.supplier_code,
                            item.weight,
                            item.quantity,
                            item.price,
                            item.line_total,
                            inId,
                          ],
                          function (itemErr) {
                            if (itemErr) return done(itemErr);
                            createdItemMeta.push({ id: this.lastID, direction: 'in' });
                            done(null);
                          }
                        );
                      });
                    }
                  );
                });

                runSeries([...insertOutTasks, ...insertInTasks], (seriesErr) => {
                  if (seriesErr) {
                    console.error('Error creating barter lines:', seriesErr);
                    // Best-effort cleanup
                    createdOutgoingIds.forEach((oid) => {
                      db.run('DELETE FROM outgoing_stock WHERE id = ?', [oid], () => {});
                    });
                    createdIncomingIds.forEach((iid) => {
                      db.run('DELETE FROM incoming_stock WHERE id = ?', [iid], () => {});
                    });
                    db.run('DELETE FROM barter_items WHERE barter_id = ?', [barterId], () => {});
                    db.run('DELETE FROM barter_transactions WHERE id = ?', [barterId], () => {});
                    return res.status(500).json({ error: 'Error menyimpan baris barter' });
                  }

                  // Jurnal otomatis barter (penjualan, HPP, persediaan diterima, selisih)
                  db.all(
                    'SELECT id, direction, product_name, weight, line_total FROM barter_items WHERE barter_id = ?',
                    [barterId],
                    (biErr, biRows) => {
                      if (!biErr && biRows) {
                        accountingPost
                          .postBarter({
                            barter: {
                              id: barterId,
                              barter_code,
                              customer_name,
                              barter_date,
                              total_nilai_keluar: totalOut,
                              total_nilai_masuk: totalIn,
                            },
                            outItems: biRows.filter((r) => r.direction === 'out'),
                            inItems: biRows.filter((r) => r.direction === 'in'),
                            createdBy: userId,
                          })
                          .catch((jErr) => console.error('Jurnal barter gagal:', jErr.message));
                      }
                    }
                  );

                  syncDemandAfterOutgoingChange(
                    itemsOut.map((item) => ({
                      product_name: item.product_name,
                      departure_date: barter_date,
                      customer_name,
                      account_name,
                    }))
                  );

                  res.status(201).json({
                    message: 'Barter berhasil dicatat',
                    data: {
                      id: barterId,
                      barter_code,
                      customer_name,
                      barter_date,
                      account_name,
                      total_nilai_keluar: totalOut,
                      total_nilai_masuk: totalIn,
                      selisih,
                      settlement_direction,
                    },
                  });
                });
              }
            );
          });
        }
      );
    }
  );
});

router.delete('/barter/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID barter tidak valid' });

  db.get('SELECT * FROM barter_transactions WHERE id = ?', [id], (err, header) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ error: 'Error mengambil barter' });
    }
    if (!header) return res.status(404).json({ error: 'Barter tidak ditemukan' });

    db.all('SELECT * FROM barter_items WHERE barter_id = ?', [id], (itemErr, items) => {
      if (itemErr) {
        console.error(itemErr);
        return res.status(500).json({ error: 'Error mengambil item barter' });
      }

      db.get(
        `SELECT MAX(COALESCE(payment_paid_amount, 0)) AS paid_out
         FROM outgoing_stock WHERE barter_id = ?`,
        [id],
        (paidOutErr, paidOutRow) => {
          if (paidOutErr) {
            console.error(paidOutErr);
            return res.status(500).json({ error: 'Error cek pembayaran' });
          }
          db.get(
            `SELECT MAX(COALESCE(payment_paid_amount, 0)) AS paid_in
             FROM incoming_stock WHERE barter_id = ?`,
            [id],
            (paidInErr, paidInRow) => {
              if (paidInErr) {
                console.error(paidInErr);
                return res.status(500).json({ error: 'Error cek pembayaran' });
              }
              const paidOut = toNumber(paidOutRow?.paid_out);
              const paidIn = toNumber(paidInRow?.paid_in);
              if (paidOut > 0 || paidIn > 0) {
                return res.status(400).json({
                  error:
                    'Barter tidak bisa dihapus karena tagihan terkait sudah ada pembayaran. Batalkan pembayaran terlebih dahulu.',
                });
              }

              const rollbackTasks = (items || []).map((item) => (done) => {
                if (item.direction === 'out') {
                  addStockQuantity(
                    item.product_name,
                    item.weight,
                    header.barter_date,
                    req.user.id,
                    () => {
                      if (item.outgoing_stock_id) {
                        db.run('DELETE FROM outgoing_stock WHERE id = ?', [item.outgoing_stock_id], () =>
                          done(null)
                        );
                      } else done(null);
                    }
                  );
                } else {
                  subtractStockQuantity(item.product_name, item.weight, header.barter_date, () => {
                    if (item.incoming_stock_id) {
                      db.run('DELETE FROM incoming_stock WHERE id = ?', [item.incoming_stock_id], () =>
                        done(null)
                      );
                    } else done(null);
                  });
                }
              });

              runSeries(rollbackTasks, () => {
                accountingPost
                  .removeBarter(
                    id,
                    (items || []).filter((it) => it.direction === 'out'),
                    (items || []).filter((it) => it.direction === 'in')
                  )
                  .catch(() => {});
                db.run('DELETE FROM outgoing_stock WHERE barter_id = ?', [id], () => {
                  syncDemandAfterOutgoingChange(
                    (items || [])
                      .filter((it) => it.direction === 'out')
                      .map((it) => ({
                        product_name: it.product_name,
                        departure_date: header.barter_date,
                        customer_name: header.customer_name,
                        account_name: header.account_name,
                      }))
                  );
                  db.run('DELETE FROM incoming_stock WHERE barter_id = ?', [id], () => {
                    db.run('DELETE FROM barter_items WHERE barter_id = ?', [id], () => {
                      db.run('DELETE FROM barter_transactions WHERE id = ?', [id], (delErr) => {
                        if (delErr) {
                          console.error(delErr);
                          return res.status(500).json({ error: 'Error menghapus barter' });
                        }
                        res.json({ message: 'Barter berhasil dihapus' });
                      });
                    });
                  });
                });
              });
            }
          );
        }
      );
    });
  });
});

module.exports = router;
