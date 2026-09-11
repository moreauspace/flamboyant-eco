const express = require('express');
const db = require('../database/db');
const { authenticateToken, checkRole } = require('../middleware/auth');
const { computeNotaPayment } = require('../utils/notaPayment');
const { buildOngkosLines, summarizeOngkosLines } = require('../utils/notaPembelianHtml');
const { supplierBillableAmount } = require('../utils/barterHelpers');
const {
  extractSupplierCodeFromItemCode,
  normalizeSupplierCode,
  rowMatchesSupplierCode,
} = require('../utils/supplierLookup');
const accountingPost = require('../utils/accountingPost');

const router = express.Router();

// All routes require authentication and manager role
router.use(authenticateToken);
router.use(checkRole('manager'));

// Get dashboard data (all modules)
router.get('/dashboard', (req, res) => {
  const dashboard = {};

  // Get incoming stock count
  db.get('SELECT COUNT(*) as count FROM incoming_stock', [], (err, incoming) => {
    if (err) {
      return res.status(500).json({ error: 'Error mengambil data dashboard' });
    }
    dashboard.incoming_stock_count = incoming.count;

    // Get outgoing stock count
    db.get('SELECT COUNT(*) as count FROM outgoing_stock', [], (err, outgoing) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data dashboard' });
      }
      dashboard.outgoing_stock_count = outgoing.count;

      // Get cashflow summary
      db.all(
        `SELECT type, SUM(amount) as total FROM cashflow GROUP BY type`,
        [],
        (err, cashflow) => {
          if (err) {
            return res.status(500).json({ error: 'Error mengambil data dashboard' });
          }

          dashboard.total_income = 0;
          dashboard.total_outcome = 0;

          cashflow.forEach(item => {
            if (item.type === 'income') {
              dashboard.total_income = item.total;
            } else {
              dashboard.total_outcome = item.total;
            }
          });

          dashboard.balance = dashboard.total_income - dashboard.total_outcome;

          // Per-plant cashflow summary
          db.all(
            `SELECT p.id as plant_id, p.code as plant_code, p.name as plant_name, c.type, SUM(c.amount) as total
             FROM plants p
             LEFT JOIN cashflow c ON c.plant_id = p.id
             GROUP BY p.id, p.code, p.name, c.type
             ORDER BY p.id`,
            [],
            (plantErr, plantRows) => {
              if (plantErr) {
                dashboard.plant_summaries = [];
                return res.json({ dashboard });
              }

              db.all('SELECT id, code, name FROM plants ORDER BY id', [], (listErr, plants) => {
                if (listErr) {
                  dashboard.plant_summaries = [];
                  return res.json({ dashboard });
                }

                const plantSummaries = plants.map((plant) => ({
                  plant_id: plant.id,
                  plant_code: plant.code,
                  plant_name: plant.name,
                  total_income: 0,
                  total_outcome: 0,
                  balance: 0,
                }));

                plantRows.forEach((row) => {
                  const plant = plantSummaries.find((p) => p.plant_id === row.plant_id);
                  if (!plant || !row.type) return;
                  if (row.type === 'income') plant.total_income = row.total || 0;
                  else plant.total_outcome = row.total || 0;
                });

                plantSummaries.forEach((plant) => {
                  plant.balance = plant.total_income - plant.total_outcome;
                });

                dashboard.plant_summaries = plantSummaries;
                res.json({ dashboard });
              });
            }
          );
        }
      );
    });
  });
});

// Get all incoming stock (manager can view)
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
      res.json({ data: rows });
    }
  );
});

// Get all outgoing stock (manager can view)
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
      res.json({ data: rows });
    }
  );
});

// =========================
// Tagihan Supplier
// =========================

const mapSupplierTagihanRow = (row) => {
  const isBarter = Boolean(row.barter_id);
  const totalAmount = isBarter
    ? supplierBillableAmount(row.barter_selisih)
    : Number(row.total_amount) || 0;
  const totalWeight = Number(row.total_weight) || 0;
  const ongkosLines = isBarter
    ? []
    : buildOngkosLines({
        ongkos_mode: row.ongkos_mode,
        ongkos_harga_tonase: Number(row.ongkos_harga_tonase) || 0,
        ongkos_harga_non_tonase: Number(row.ongkos_harga_non_tonase) || 0,
        ongkos_keterangan: row.ongkos_keterangan,
        ongkos_keterangan_non_tonase: row.ongkos_keterangan_non_tonase,
        total_berat: Number(row.ongkos_total_berat) || totalWeight,
        ongkos_ditanggung: row.ongkos_ditanggung,
        ongkos_ditanggung_tonase: row.ongkos_ditanggung_tonase,
        ongkos_ditanggung_non_tonase: row.ongkos_ditanggung_non_tonase,
        ongkos_extra: row.ongkos_extra,
      });
  const { supplierTotal, companyTotal, allTotal: ongkosTotal } = summarizeOngkosLines(ongkosLines);
  const tagihanSebelumDp = isBarter
    ? totalAmount
    : Math.max(0, totalAmount - supplierTotal + companyTotal);
  const paymentInfo = computeNotaPayment(
    tagihanSebelumDp,
    isBarter ? 0 : Number(row.dp_awal) || 0,
    isBarter ? 0 : Number(row.sisa_dp) || 0,
    Number(row.payment_paid_amount) || 0
  );

  return {
    supplier_name: row.supplier_name,
    arrival_date: row.arrival_date,
    code: row.code || '',
    supplier_code: row.supplier_code || extractSupplierCodeFromItemCode(row.code) || '',
    nama_rekening: row.account_owner || '-',
    nama_bank: row.bank_name || '-',
    nomor_rekening: row.account_number || '-',
    total_amount: totalAmount,
    total_weight: totalWeight,
    total_karung: Number(row.total_karung) || 0,
    item_count: Number(row.item_count) || 0,
    ongkos_lines: ongkosLines,
    ongkos_total: ongkosTotal,
    dp_awal: isBarter ? 0 : Number(row.dp_awal) || 0,
    sisa_dp: isBarter ? 0 : Number(row.sisa_dp) || 0,
    nominal_total: paymentInfo.nominal_total,
    payment_paid_amount: paymentInfo.payment_paid_amount,
    nominal: paymentInfo.nominal,
    payment_status: paymentInfo.payment_status,
    is_barter: isBarter,
    barter_id: row.barter_id || null,
    barter_code: row.barter_code || null,
    barter_selisih: isBarter ? Number(row.barter_selisih) || 0 : null,
    created_at: row.created_at,
    created_by_name: row.created_by_name || '',
  };
};

/** Aggregate incoming rows for one nota (supplier + date + optional code). No suppliers JOIN. */
const aggregateIncomingNotaRows = (rows) => {
  const list = rows || [];
  if (list.length === 0) return null;

  let total_amount = 0;
  let total_weight = 0;
  let total_karung = 0;
  let item_count = 0;
  let dp_awal = 0;
  let sisa_dp = 0;
  let payment_paid_amount = 0;
  let ongkos_total_berat = 0;
  let ongkos_harga_tonase = 0;
  let ongkos_harga_non_tonase = 0;
  let ongkos_mode = null;
  let ongkos_keterangan = null;
  let ongkos_keterangan_non_tonase = null;
  let ongkos_ditanggung = null;
  let ongkos_ditanggung_tonase = null;
  let ongkos_ditanggung_non_tonase = null;
  let ongkos_extra = null;
  let created_at = null;
  let created_by_name = '';
  let code = '';
  let barter_id = null;
  let barter_code = null;
  let barter_selisih = null;

  for (const row of list) {
    const isReturn = Number(row.is_return_goods) === 1;
    if (!isReturn) {
      total_amount += Number(row.total_price) || 0;
      total_weight += Number(row.weight) || 0;
      total_karung += Number(row.jumlah_karung) || 0;
      item_count += 1;
    }
    dp_awal = Math.max(dp_awal, Number(row.dp_awal) || 0);
    sisa_dp = Math.max(sisa_dp, Number(row.sisa_dp) || 0);
    payment_paid_amount = Math.max(payment_paid_amount, Number(row.payment_paid_amount) || 0);
    ongkos_total_berat = Math.max(ongkos_total_berat, Number(row.ongkos_total_berat) || 0);
    const hargaTonase = Number(row.ongkos_harga_tonase ?? row.ongkos_harga) || 0;
    ongkos_harga_tonase = Math.max(ongkos_harga_tonase, hargaTonase);
    ongkos_harga_non_tonase = Math.max(
      ongkos_harga_non_tonase,
      Number(row.ongkos_harga_non_tonase) || 0
    );
    if (row.ongkos_mode) ongkos_mode = row.ongkos_mode;
    if (row.ongkos_keterangan) ongkos_keterangan = row.ongkos_keterangan;
    if (row.ongkos_keterangan_non_tonase) {
      ongkos_keterangan_non_tonase = row.ongkos_keterangan_non_tonase;
    }
    if (row.ongkos_ditanggung) ongkos_ditanggung = row.ongkos_ditanggung;
    if (row.ongkos_ditanggung_tonase) ongkos_ditanggung_tonase = row.ongkos_ditanggung_tonase;
    if (row.ongkos_ditanggung_non_tonase) {
      ongkos_ditanggung_non_tonase = row.ongkos_ditanggung_non_tonase;
    }
    if (row.ongkos_extra) ongkos_extra = row.ongkos_extra;
    if (!created_at || (row.created_at && row.created_at < created_at)) {
      created_at = row.created_at;
    }
    if (row.created_by_name) created_by_name = row.created_by_name;
    if (row.code && !code) code = row.code;
    if (row.barter_id) {
      barter_id = row.barter_id;
      barter_code = row.barter_code || barter_code;
      barter_selisih = row.barter_selisih != null ? row.barter_selisih : barter_selisih;
    }
  }

  const supplier_code = extractSupplierCodeFromItemCode(code) || '';

  return {
    supplier_name: list[0].supplier_name,
    arrival_date: list[0].arrival_date,
    code,
    supplier_code,
    total_amount,
    total_weight,
    total_karung,
    item_count,
    dp_awal,
    sisa_dp,
    payment_paid_amount,
    ongkos_total_berat,
    ongkos_harga_tonase,
    ongkos_harga_non_tonase,
    ongkos_mode,
    ongkos_keterangan,
    ongkos_keterangan_non_tonase,
    ongkos_ditanggung,
    ongkos_ditanggung_tonase,
    ongkos_ditanggung_non_tonase,
    ongkos_extra,
    created_at,
    created_by_name,
    barter_id,
    barter_code,
    barter_selisih,
    account_owner: null,
    bank_name: null,
    account_number: null,
  };
};

const lookupSupplierBankFields = (supplierName, supplierCodeHint, callback) => {
  const name = String(supplierName || '').trim();
  const code = normalizeSupplierCode(supplierCodeHint);

  const finish = (row) => {
    callback(null, {
      account_owner: row?.account_owner || null,
      bank_name: row?.bank_name || null,
      account_number: row?.account_number || null,
    });
  };

  if (code) {
    return db.get(
      `SELECT account_owner, bank_name, account_number
       FROM suppliers
       WHERE UPPER(TRIM(COALESCE(supplier_code, ''))) = ?
       LIMIT 1`,
      [code],
      (err, row) => {
        if (err) return callback(err);
        if (row) return finish(row);
        if (!name) return finish(null);
        db.all(
          `SELECT account_owner, bank_name, account_number
           FROM suppliers
           WHERE TRIM(supplier_name) = TRIM(?)
              OR LOWER(TRIM(supplier_name)) = LOWER(TRIM(?))`,
          [name, name],
          (nameErr, rows) => {
            if (nameErr) return callback(nameErr);
            // Nama ganda tanpa kode unik → jangan tebak rekening
            if ((rows || []).length === 1) return finish(rows[0]);
            finish(null);
          }
        );
      }
    );
  }

  if (!name) return finish(null);
  db.all(
    `SELECT account_owner, bank_name, account_number
     FROM suppliers
     WHERE TRIM(supplier_name) = TRIM(?)
        OR LOWER(TRIM(supplier_name)) = LOWER(TRIM(?))`,
    [name, name],
    (err, rows) => {
      if (err) return callback(err);
      if ((rows || []).length === 1) return finish(rows[0]);
      finish(null);
    }
  );
};

const fetchSupplierNotaSummary = (supplierName, arrivalDate, supplierCodeHint, callback) => {
  // Back-compat: old callers used 3 args (name, date, cb)
  if (typeof supplierCodeHint === 'function') {
    callback = supplierCodeHint;
    supplierCodeHint = '';
  }
  const wantCode = normalizeSupplierCode(supplierCodeHint);

  db.all(
    `SELECT i.*, u.username AS created_by_name,
            bt.barter_code, bt.selisih AS barter_selisih
     FROM incoming_stock i
     LEFT JOIN users u ON u.id = i.created_by
     LEFT JOIN barter_transactions bt ON bt.id = i.barter_id
     WHERE i.supplier_name = ? AND i.arrival_date = ?
     ORDER BY i.created_at ASC, i.id ASC`,
    [supplierName, arrivalDate],
    (err, rows) => {
      if (err) return callback(err);
      const filtered = (rows || []).filter((row) =>
        rowMatchesSupplierCode(row.code, wantCode)
      );
      const agg = aggregateIncomingNotaRows(filtered);
      if (!agg) return callback(null, null);

      lookupSupplierBankFields(agg.supplier_name, agg.supplier_code || wantCode, (bankErr, bank) => {
        if (bankErr) {
          console.error('Warning: lookup supplier bank for tagihan:', bankErr);
        }
        callback(
          null,
          mapSupplierTagihanRow({
            ...agg,
            account_owner: bank?.account_owner,
            bank_name: bank?.bank_name,
            account_number: bank?.account_number,
          })
        );
      });
    }
  );
};

router.get('/tagihan-supplier', (req, res) => {
  const statusFilter = req.query.status === 'paid' ? 'paid' : req.query.status === 'all' ? null : 'unpaid';

  db.all(
    `SELECT i.*, u.username AS created_by_name,
            bt.barter_code, bt.selisih AS barter_selisih
     FROM incoming_stock i
     LEFT JOIN users u ON u.id = i.created_by
     LEFT JOIN barter_transactions bt ON bt.id = i.barter_id
     ORDER BY i.arrival_date DESC, i.supplier_name ASC, i.created_at ASC, i.id ASC`,
    [],
    (err, rows) => {
      if (err) {
        console.error('Error fetching tagihan supplier:', err);
        return res.status(500).json({ error: 'Error mengambil data tagihan supplier' });
      }

      // Group by supplier + date + kode (sama Stok Masuk) — hindari JOIN nama ganda
      const groupMap = new Map();
      (rows || []).forEach((row) => {
        const supplierCode = extractSupplierCodeFromItemCode(row.code) || '';
        const key = `${row.supplier_name}\0${row.arrival_date}\0${supplierCode}`;
        if (!groupMap.has(key)) groupMap.set(key, []);
        groupMap.get(key).push(row);
      });

      const groups = Array.from(groupMap.values());
      let pending = groups.length;
      if (pending === 0) {
        return res.json({ data: [] });
      }

      const results = new Array(groups.length);
      let failed = false;

      groups.forEach((groupRows, index) => {
        const agg = aggregateIncomingNotaRows(groupRows);
        if (!agg) {
          results[index] = null;
          pending -= 1;
          if (pending === 0 && !failed) {
            const data = results.filter(Boolean).filter((row) => {
              if (statusFilter === 'paid') return row.payment_status === 'paid';
              if (statusFilter === 'unpaid') return row.payment_status !== 'paid';
              return true;
            });
            res.json({ data });
          }
          return;
        }

        lookupSupplierBankFields(agg.supplier_name, agg.supplier_code, (bankErr, bank) => {
          if (failed) return;
          if (bankErr) {
            failed = true;
            console.error('Error looking up supplier bank:', bankErr);
            return res.status(500).json({ error: 'Error mengambil data tagihan supplier' });
          }

          results[index] = mapSupplierTagihanRow({
            ...agg,
            account_owner: bank?.account_owner,
            bank_name: bank?.bank_name,
            account_number: bank?.account_number,
          });

          pending -= 1;
          if (pending === 0) {
            const data = results.filter(Boolean).filter((row) => {
              if (statusFilter === 'paid') return row.payment_status === 'paid';
              if (statusFilter === 'unpaid') return row.payment_status !== 'paid';
              return true;
            });
            // Keep newest dates first
            data.sort((a, b) => {
              const d = String(b.arrival_date || '').localeCompare(String(a.arrival_date || ''));
              if (d !== 0) return d;
              return String(a.supplier_name || '').localeCompare(String(b.supplier_name || ''));
            });
            res.json({ data });
          }
        });
      });
    }
  );
});

router.get('/tagihan-supplier/detail', (req, res) => {
  const { supplier_name, arrival_date } = req.query;
  const supplierCode = normalizeSupplierCode(req.query.supplier_code || req.query.code || '');

  if (!supplier_name || !arrival_date) {
    return res.status(400).json({ error: 'Supplier dan tanggal diperlukan' });
  }

  db.all(
    `SELECT i.*, u.username AS created_by_name,
            bt.barter_code, bt.selisih AS barter_selisih
     FROM incoming_stock i
     LEFT JOIN users u ON i.created_by = u.id
     LEFT JOIN barter_transactions bt ON bt.id = i.barter_id
     WHERE i.supplier_name = ? AND i.arrival_date = ?
     ORDER BY i.is_return_goods ASC, i.created_at ASC, i.id ASC`,
    [supplier_name, arrival_date],
    (err, items) => {
      if (err) {
        console.error('Error fetching tagihan supplier detail:', err);
        return res.status(500).json({ error: 'Error mengambil detail nota' });
      }

      const scoped = (items || []).filter((item) =>
        rowMatchesSupplierCode(item.code, supplierCode)
      );
      if (scoped.length === 0) {
        return res.status(404).json({ error: 'Nota tidak ditemukan' });
      }

      // Dedup fisik: id unik (jaga-jaga data lama)
      const seenIds = new Set();
      const uniqueItems = scoped.filter((item) => {
        const id = Number(item.id);
        if (!Number.isInteger(id) || id <= 0) return true;
        if (seenIds.has(id)) return false;
        seenIds.add(id);
        return true;
      });

      fetchSupplierNotaSummary(supplier_name, arrival_date, supplierCode, (summaryErr, summary) => {
        if (summaryErr) {
          console.error('Error fetching tagihan supplier summary:', summaryErr);
          return res.status(500).json({ error: 'Error mengambil detail nota' });
        }
        if (!summary) {
          return res.status(404).json({ error: 'Nota tidak ditemukan' });
        }

        const regularItems = uniqueItems.filter((item) => Number(item.is_return_goods) !== 1);
        const returnItems = uniqueItems.filter((item) => Number(item.is_return_goods) === 1);

        res.json({
          nota: summary,
          items: regularItems.map((i) => ({
            id: i.id,
            goods_name: i.goods_name,
            weight: Number(i.weight) || 0,
            price_per_kg: Number(i.price_per_kg) || 0,
            total_price: Number(i.total_price) || 0,
            jumlah_karung: Number(i.jumlah_karung) || 0,
            potongan_persen: Number(i.potongan_persen) || 0,
            information: i.information || '',
          })),
          return_items: returnItems.map((i) => ({
            id: i.id,
            goods_name: i.goods_name,
            weight: Number(i.weight) || 0,
            price_per_kg: Number(i.price_per_kg) || 0,
            total_price: Number(i.total_price) || 0,
            jumlah_karung: Number(i.jumlah_karung) || 0,
            return_reason: i.return_reason || '',
          })),
        });
      });
    }
  );
});

const updateIncomingPaymentForNota = (
  supplierName,
  arrivalDate,
  supplierCodeHint,
  paidAmount,
  paymentStatus,
  callback
) => {
  const wantCode = normalizeSupplierCode(supplierCodeHint);
  db.all(
    `SELECT id, code FROM incoming_stock
     WHERE supplier_name = ? AND arrival_date = ?`,
    [supplierName, arrivalDate],
    (err, rows) => {
      if (err) return callback(err);
      const ids = (rows || [])
        .filter((row) => rowMatchesSupplierCode(row.code, wantCode))
        .map((row) => Number(row.id))
        .filter((id) => Number.isInteger(id) && id > 0);
      if (ids.length === 0) {
        return callback(null, 0);
      }

      let remaining = ids.length;
      let changes = 0;
      let failed = null;
      ids.forEach((id) => {
        db.run(
          `UPDATE incoming_stock
           SET payment_paid_amount = ?,
               payment_status = ?
           WHERE id = ?`,
          [paidAmount, paymentStatus, id],
          function (updErr) {
            if (failed) return;
            if (updErr) {
              failed = updErr;
              return callback(updErr);
            }
            changes += this.changes || 0;
            remaining -= 1;
            if (remaining === 0) callback(null, changes);
          }
        );
      });
    }
  );
};

router.put('/tagihan-supplier/lunas', (req, res) => {
  const { supplier_name, arrival_date } = req.body;
  const supplierCode = normalizeSupplierCode(req.body.supplier_code || req.body.code || '');

  if (!supplier_name || !arrival_date) {
    return res.status(400).json({ error: 'Supplier dan tanggal diperlukan' });
  }

  fetchSupplierNotaSummary(supplier_name, arrival_date, supplierCode, (err, summary) => {
    if (err) {
      console.error('Error fetching supplier nota for lunas:', err);
      return res.status(500).json({ error: 'Error menandai lunas' });
    }
    if (!summary) {
      return res.status(404).json({ error: 'Nota tidak ditemukan' });
    }
    if (summary.payment_status === 'paid') {
      return res.status(400).json({ error: 'Tagihan sudah lunas' });
    }

    updateIncomingPaymentForNota(
      supplier_name,
      arrival_date,
      supplierCode || summary.supplier_code,
      summary.nominal_total,
      'paid',
      (updateErr, changes) => {
        if (updateErr) {
          console.error('Error marking tagihan supplier lunas:', updateErr);
          return res.status(500).json({ error: 'Error menandai lunas' });
        }
        if (!changes) {
          return res.status(404).json({ error: 'Nota tidak ditemukan' });
        }

        const payAmount = Math.max(
          0,
          (summary.nominal_total || 0) - (Number(summary.payment_paid_amount) || 0)
        );

        accountingPost
          .postSupplierPayment({
            paymentKey: `ts_${supplier_name}_${arrival_date}_${Date.now()}_${payAmount || summary.nominal_total}`,
            amount: payAmount || summary.nominal_total,
            date: arrival_date,
            cashType: 'bank',
            createdBy: req.user.id,
            supplierName: supplier_name,
          })
          .catch((jErr) => console.error('Jurnal pembayaran supplier gagal:', jErr.message));

        res.json({
          message: 'Tagihan supplier berhasil ditandai lunas',
          payment_status: 'paid',
          payment_paid_amount: summary.nominal_total,
        });
      }
    );
  });
});

router.put('/tagihan-supplier/bayar-sebagian', (req, res) => {
  const { supplier_name, arrival_date, amount } = req.body;
  const supplierCode = normalizeSupplierCode(req.body.supplier_code || req.body.code || '');

  if (!supplier_name || !arrival_date) {
    return res.status(400).json({ error: 'Supplier dan tanggal diperlukan' });
  }

  const payAmount = Number(amount);
  if (!Number.isFinite(payAmount) || payAmount <= 0) {
    return res.status(400).json({ error: 'Nominal pembayaran harus lebih dari 0' });
  }

  fetchSupplierNotaSummary(supplier_name, arrival_date, supplierCode, (err, summary) => {
    if (err) {
      console.error('Error fetching supplier nota for partial payment:', err);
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
    // Reconstruct tagihan sebelum DP (sama basis list/detail)
    const tagihanSebelumDp =
      (Number(summary.nominal_total) || 0) +
      Math.max(0, (Number(summary.dp_awal) || 0) - (Number(summary.sisa_dp) || 0));
    const paymentRecalc = computeNotaPayment(
      tagihanSebelumDp,
      summary.dp_awal,
      summary.sisa_dp,
      newPaidAmount
    );
    const dbPaymentStatus = paymentRecalc.payment_status === 'paid' ? 'paid' : 'unpaid';

    updateIncomingPaymentForNota(
      supplier_name,
      arrival_date,
      supplierCode || summary.supplier_code,
      newPaidAmount,
      dbPaymentStatus,
      (updateErr, changes) => {
        if (updateErr) {
          console.error('Error processing supplier partial payment:', updateErr);
          return res.status(500).json({ error: 'Error memproses pembayaran sebagian' });
        }
        if (!changes) {
          return res.status(404).json({ error: 'Nota tidak ditemukan' });
        }

        accountingPost
          .postSupplierPayment({
            paymentKey: `ts_${supplier_name}_${arrival_date}_${Date.now()}_${payAmount}`,
            amount: payAmount,
            date: arrival_date,
            cashType: 'bank',
            createdBy: req.user.id,
            supplierName: supplier_name,
          })
          .catch((jErr) => console.error('Jurnal pembayaran supplier gagal:', jErr.message));

        res.json({
          message: paymentRecalc.payment_status === 'paid'
            ? 'Tagihan supplier berhasil dilunasi'
            : 'Pembayaran sebagian supplier berhasil dicatat',
          payment_status: paymentRecalc.payment_status,
          payment_paid_amount: paymentRecalc.payment_paid_amount,
          sisa_tagihan: paymentRecalc.nominal,
        });
      }
    );
  });
});

// Get all cashflow (manager can view)
router.get('/cashflow', (req, res) => {
  db.all(
    `SELECT c.*, u.username as created_by_name, p.name as plant_name, p.code as plant_code
     FROM cashflow c
     LEFT JOIN users u ON c.created_by = u.id
     LEFT JOIN plants p ON c.plant_id = p.id
     ORDER BY c.date DESC, c.created_at DESC`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data' });
      }
      res.json({ data: rows });
    }
  );
});

// Account Management Routes
const bcrypt = require('bcryptjs');

// Get all users with their roles
router.get('/accounts', (req, res) => {
  db.all(
    `SELECT u.id, u.username, u.phone_number, u.created_at, u.role,
            u.password_plain,
            GROUP_CONCAT(ur.role) as roles
     FROM users u
     LEFT JOIN user_roles ur ON u.id = ur.user_id
     GROUP BY u.id, u.username, u.phone_number, u.created_at, u.role, u.password_plain
     ORDER BY u.created_at DESC`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data akun' });
      }
      // Format roles as array; expose password_plain only to manager UI
      const formattedRows = (rows || []).map(row => ({
        id: row.id,
        username: row.username,
        phone_number: row.phone_number,
        created_at: row.created_at,
        password_plain: row.password_plain || '',
        roles: row.roles ? row.roles.split(',') : [row.role || 'purchasing'],
      }));
      res.json({ data: formattedRows });
    }
  );
});

// Get single user with roles
router.get('/accounts/:id', (req, res) => {
  const { id } = req.params;
  
  db.get(
    'SELECT id, username, phone_number, role, created_at, password_plain FROM users WHERE id = ?',
    [id],
    (err, user) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data akun' });
      }
      if (!user) {
        return res.status(404).json({ error: 'Akun tidak ditemukan' });
      }

      // Get user roles
      db.all('SELECT role FROM user_roles WHERE user_id = ?', [id], (err, roles) => {
        if (err) {
          return res.status(500).json({ error: 'Error mengambil roles' });
        }
        res.json({
          ...user,
          roles: (roles || []).map(r => r.role),
        });
      });
    }
  );
});

// Create new account
router.post('/accounts', (req, res) => {
  const { username, password, phone_number, role } = req.body;

  if (!username || !password || !phone_number || !role) {
    return res.status(400).json({ error: 'Username, password, phone_number, dan role diperlukan' });
  }

  // Validate role
  const validRoles = ['purchasing', 'sales', 'accounting', 'manager'];
  if (!validRoles.includes(role)) {
    return res.status(400).json({ error: 'Role tidak valid' });
  }

  // Hash password for login; keep plain copy for manager visibility
  const hashedPassword = bcrypt.hashSync(password, 10);

  // Insert user
  db.run(
    'INSERT INTO users (username, password, password_plain, role, phone_number) VALUES (?, ?, ?, ?, ?)',
    [username, hashedPassword, password, role, phone_number],
    function(err) {
      if (err) {
        if (err.message.includes('UNIQUE constraint failed') || err.message.includes('Duplicate')) {
          return res.status(400).json({ error: 'Username sudah digunakan' });
        }
        return res.status(500).json({ error: 'Error membuat akun' });
      }

      const userId = this.lastID;

      // Insert role in user_roles table (for consistency)
      db.run('INSERT INTO user_roles (user_id, role) VALUES (?, ?)', [userId, role], (err) => {
        if (err) {
          // Rollback user creation if role fails
          db.run('DELETE FROM users WHERE id = ?', [userId], () => {});
          return res.status(500).json({ error: 'Error menambahkan role' });
        }
        res.json({ message: 'Akun berhasil dibuat', id: userId });
      });
    }
  );
});

// Update account
router.put('/accounts/:id', (req, res) => {
  const { id } = req.params;
  const { username, password, phone_number, role } = req.body;

  // Check if user exists
  db.get('SELECT * FROM users WHERE id = ?', [id], (err, user) => {
    if (err) {
      return res.status(500).json({ error: 'Error mengambil data akun' });
    }
    if (!user) {
      return res.status(404).json({ error: 'Akun tidak ditemukan' });
    }

    // Validate role if provided
    if (role) {
      const validRoles = ['purchasing', 'sales', 'accounting', 'manager'];
      if (!validRoles.includes(role)) {
        return res.status(400).json({ error: 'Role tidak valid' });
      }
    }

    // Prevent demoting the last remaining manager account
    if (role && role !== 'manager' && user.role === 'manager') {
      return db.get(
        `SELECT COUNT(*) AS cnt FROM users WHERE role = 'manager' AND id != ?`,
        [id],
        (countErr, countRow) => {
          if (countErr) {
            return res.status(500).json({ error: 'Error memeriksa akun manager' });
          }
          if ((Number(countRow?.cnt) || 0) === 0) {
            return res.status(400).json({
              error: 'Tidak dapat mengubah role: ini adalah akun manager terakhir',
            });
          }
          applyAccountUpdate();
        }
      );
    }

    return applyAccountUpdate();

    function applyAccountUpdate() {
    // Update user
    const updates = [];
    const values = [];

    if (username) {
      updates.push('username = ?');
      values.push(username);
    }
    if (password) {
      updates.push('password = ?');
      values.push(bcrypt.hashSync(password, 10));
      updates.push('password_plain = ?');
      values.push(password);
    }
    if (phone_number) {
      updates.push('phone_number = ?');
      values.push(phone_number);
    }
    if (role) {
      updates.push('role = ?');
      values.push(role);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'Tidak ada data yang diupdate' });
    }

    values.push(id);

    db.run(
      `UPDATE users SET ${updates.join(', ')} WHERE id = ?`,
      values,
      function(err) {
        if (err) {
          if (err.message.includes('UNIQUE constraint failed') || err.message.includes('Duplicate')) {
            return res.status(400).json({ error: 'Username sudah digunakan' });
          }
          return res.status(500).json({ error: 'Error mengupdate akun' });
        }

        // Update role in user_roles table if role was provided
        if (role) {
          // Delete existing roles
          db.run('DELETE FROM user_roles WHERE user_id = ?', [id], (err) => {
            if (err) {
              return res.status(500).json({ error: 'Error menghapus role lama' });
            }

            // Insert new role
            db.run('INSERT INTO user_roles (user_id, role) VALUES (?, ?)', [id, role], (err) => {
              if (err) {
                return res.status(500).json({ error: 'Error menambahkan role baru' });
              }
              res.json({ message: 'Akun berhasil diupdate' });
            });
          });
        } else {
          res.json({ message: 'Akun berhasil diupdate' });
        }
      }
    );
    }
  });
});

// Delete account
router.delete('/accounts/:id', (req, res) => {
  const { id } = req.params;

  // Prevent deleting own account
  if (parseInt(id) === req.user.id) {
    return res.status(400).json({ error: 'Tidak dapat menghapus akun sendiri' });
  }

  db.run('DELETE FROM users WHERE id = ?', [id], function(err) {
    if (err) {
      return res.status(500).json({ error: 'Error menghapus akun' });
    }
    if (this.changes === 0) {
      return res.status(404).json({ error: 'Akun tidak ditemukan' });
    }
    // user_roles will be deleted automatically due to CASCADE
    res.json({ message: 'Akun berhasil dihapus' });
  });
});

module.exports = router;

