/**
 * Jembatan posting jurnal otomatis dari transaksi operasional.
 * Semua fungsi bersifat non-blocking bila dipanggil dengan .catch(),
 * idempoten via source_key, dan menjadi no-op bila buku belum dibuka
 * atau tanggal transaksi sebelum tanggal pembukaan (prospektif).
 */
const {
  round3,
  getSettings,
  shouldAutoPost,
  postJournal,
  deleteJournalBySource,
} = require('./accountingJournal');
const {
  receiveInventory,
  issueInventory,
  removeMovementsBySource,
} = require('./accountingInventory');

const code = (settings, key, fallback) => settings[key] || fallback;

// Kategori cashflow -> kode akun lawan Kas/Bank
const CASHFLOW_CATEGORY_ACCOUNT = {
  income: {
    Penjualan: 'acc_penjualan',
    'Pendapatan Lain': 'acc_pendapatan_lain',
    'Lain-lain': 'acc_pendapatan_lain',
  },
  outcome: {
    'Bahan Baku': 'acc_beban_operasional',
    'Gaji & Upah': 'acc_beban_gaji',
    Operasional: 'acc_beban_operasional',
    'Listrik & Utilitas': 'acc_beban_utilitas',
    'Perawatan & Mesin': 'acc_beban_perawatan',
    Transportasi: 'acc_beban_transportasi',
    'Lain-lain': 'acc_beban_lain',
  },
};

const cashCodeFor = (settings, type) =>
  type === 'bank' ? code(settings, 'acc_bank', '1200') : code(settings, 'acc_kas', '1100');

// ---------------------------------------------------------------------------
// Pembelian (barang masuk)
// ---------------------------------------------------------------------------
async function postPurchaseIncoming({
  incomingId, productName, date, quantityKg, totalPrice, plantId, createdBy, supplierName,
}) {
  if (!(await shouldAutoPost(date))) return;
  const amount = round3(totalPrice);
  if (amount <= 0) return;
  const settings = await getSettings();
  const sourceKey = `in_${incomingId}`;

  await receiveInventory({
    productName,
    quantity: quantityKg,
    value: amount,
    date,
    sourceType: 'purchase',
    sourceKey,
  });

  await postJournal({
    date,
    description: `Pembelian dari ${supplierName || 'supplier'}: ${productName}`,
    entry_type: 'automatic',
    source_type: 'purchase',
    source_key: sourceKey,
    plant_id: plantId || null,
    created_by: createdBy || null,
    lines: [
      { code: code(settings, 'acc_persediaan', '1400'), debit: amount, credit: 0, memo: 'Persediaan masuk' },
      { code: code(settings, 'acc_hutang_usaha', '2100'), debit: 0, credit: amount, memo: 'Hutang usaha' },
    ],
  });
}

async function removePurchaseIncoming(incomingId) {
  const sourceKey = `in_${incomingId}`;
  await removeMovementsBySource('purchase', sourceKey).catch(() => {});
  await deleteJournalBySource('purchase', sourceKey).catch(() => {});
}

// ---------------------------------------------------------------------------
// Penjualan (barang keluar) — pendapatan + piutang + HPP + persediaan
// ---------------------------------------------------------------------------
async function postSaleOutgoing({
  outgoingId, productName, date, quantityKg, revenue, plantId, createdBy, customerName,
  skipInventory = false,
}) {
  if (!(await shouldAutoPost(date))) return;
  const rev = round3(revenue);
  const settings = await getSettings();
  const sourceKey = `out_${outgoingId}`;

  let cogs = 0;
  if (!skipInventory) {
    // HPP berdasarkan biaya rata-rata tertimbang saat ini
    const issue = await issueInventory({
      productName,
      quantity: quantityKg,
      date,
      sourceType: 'sale',
      sourceKey,
    });
    cogs = round3(issue.cogs || 0);
  }
  // skipInventory (kirim langsung dari retur): hanya jurnal penjualan,
  // tanpa HPP/persediaan — stok gudang & valuasi tidak berubah.

  const lines = [];
  if (rev > 0) {
    lines.push({ code: code(settings, 'acc_piutang_usaha', '1300'), debit: rev, credit: 0, memo: 'Piutang penjualan' });
    lines.push({ code: code(settings, 'acc_penjualan', '4100'), debit: 0, credit: rev, memo: 'Penjualan' });
  }
  if (cogs > 0) {
    lines.push({ code: code(settings, 'acc_hpp', '5100'), debit: cogs, credit: 0, memo: 'HPP' });
    lines.push({ code: code(settings, 'acc_persediaan', '1400'), debit: 0, credit: cogs, memo: 'Persediaan keluar' });
  }
  if (lines.length < 2) return;

  await postJournal({
    date,
    description: `Penjualan ke ${customerName || 'customer'}: ${productName}`,
    entry_type: 'automatic',
    source_type: 'sale',
    source_key: sourceKey,
    plant_id: plantId || null,
    created_by: createdBy || null,
    lines,
  });
}

async function removeSaleOutgoing(outgoingId) {
  const sourceKey = `out_${outgoingId}`;
  await removeMovementsBySource('sale', sourceKey).catch(() => {});
  await deleteJournalBySource('sale', sourceKey).catch(() => {});
}

// ---------------------------------------------------------------------------
// Pembayaran customer (Kas/Bank <- Piutang)
// ---------------------------------------------------------------------------
async function postCustomerPayment({ paymentKey, amount, date, cashType, plantId, createdBy, customerName }) {
  if (!(await shouldAutoPost(date))) return;
  const amt = round3(amount);
  if (amt <= 0) return;
  const settings = await getSettings();
  await postJournal({
    date,
    description: `Pembayaran customer ${customerName || ''}`.trim(),
    entry_type: 'automatic',
    source_type: 'customer_payment',
    source_key: paymentKey,
    plant_id: plantId || null,
    created_by: createdBy || null,
    lines: [
      { code: cashCodeFor(settings, cashType || 'bank'), debit: amt, credit: 0, memo: 'Terima pembayaran' },
      { code: code(settings, 'acc_piutang_usaha', '1300'), debit: 0, credit: amt, memo: 'Pelunasan piutang' },
    ],
  });
}

// ---------------------------------------------------------------------------
// Pembayaran supplier (Hutang -> Kas/Bank)
// ---------------------------------------------------------------------------
async function postSupplierPayment({ paymentKey, amount, date, cashType, plantId, createdBy, supplierName }) {
  if (!(await shouldAutoPost(date))) return;
  const amt = round3(amount);
  if (amt <= 0) return;
  const settings = await getSettings();
  await postJournal({
    date,
    description: `Pembayaran ke supplier ${supplierName || ''}`.trim(),
    entry_type: 'automatic',
    source_type: 'supplier_payment',
    source_key: paymentKey,
    plant_id: plantId || null,
    created_by: createdBy || null,
    lines: [
      { code: code(settings, 'acc_hutang_usaha', '2100'), debit: amt, credit: 0, memo: 'Bayar hutang' },
      { code: cashCodeFor(settings, cashType || 'bank'), debit: 0, credit: amt, memo: 'Kas/Bank keluar' },
    ],
  });
}

// ---------------------------------------------------------------------------
// Cashflow manual (Kas/Bank <-> akun kategori)
// ---------------------------------------------------------------------------
async function postCashflow({ cashflowId, type, amount, date, category, plantId, createdBy, cashType, description }) {
  if (!(await shouldAutoPost(date))) return;
  const amt = round3(amount);
  if (amt <= 0) return;
  if (category === 'Transfer') return; // ditangani transfer
  const settings = await getSettings();
  const sourceKey = `cashflow_${cashflowId}`;
  await deleteJournalBySource('cashflow', sourceKey).catch(() => {}); // re-sync on update

  const isIncome = type === 'income';
  const mapKey = (CASHFLOW_CATEGORY_ACCOUNT[isIncome ? 'income' : 'outcome'] || {})[category]
    || (isIncome ? 'acc_pendapatan_lain' : 'acc_beban_lain');
  const counterCode = code(settings, mapKey, isIncome ? '4900' : '6900');
  const cashCode = cashCodeFor(settings, cashType || (isIncome ? 'bank' : 'kas'));

  const lines = isIncome
    ? [
        { code: cashCode, debit: amt, credit: 0, memo: description || 'Pemasukan' },
        { code: counterCode, debit: 0, credit: amt, memo: category || 'Pendapatan' },
      ]
    : [
        { code: counterCode, debit: amt, credit: 0, memo: category || 'Beban' },
        { code: cashCode, debit: 0, credit: amt, memo: description || 'Pengeluaran' },
      ];

  await postJournal({
    date,
    description: description || `Cashflow ${category || ''}`.trim(),
    entry_type: 'automatic',
    source_type: 'cashflow',
    source_key: sourceKey,
    plant_id: plantId || null,
    created_by: createdBy || null,
    lines,
  });
}

async function removeCashflow(cashflowId) {
  await deleteJournalBySource('cashflow', `cashflow_${cashflowId}`).catch(() => {});
}

// ---------------------------------------------------------------------------
// Transfer antar akun kas/bank
// ---------------------------------------------------------------------------
async function postTransfer({ transferKey, amount, date, fromType, toType, createdBy, description }) {
  if (!(await shouldAutoPost(date))) return;
  const amt = round3(amount);
  if (amt <= 0) return;
  const settings = await getSettings();
  const fromCode = cashCodeFor(settings, fromType || 'kas');
  const toCode = cashCodeFor(settings, toType || 'bank');
  if (fromCode === toCode) return;
  await postJournal({
    date,
    description: description || 'Transfer antar akun',
    entry_type: 'automatic',
    source_type: 'transfer',
    source_key: transferKey,
    created_by: createdBy || null,
    lines: [
      { code: toCode, debit: amt, credit: 0, memo: 'Transfer masuk' },
      { code: fromCode, debit: 0, credit: amt, memo: 'Transfer keluar' },
    ],
  });
}

// ---------------------------------------------------------------------------
// Payroll — saat dibayar: Beban Gaji -> Kas
// ---------------------------------------------------------------------------
async function postPayrollPaid({ payrollId, amount, date, plantId, createdBy, employeeName }) {
  if (!(await shouldAutoPost(date))) return;
  const amt = round3(amount);
  if (amt <= 0) return;
  const settings = await getSettings();
  await postJournal({
    date,
    description: `Pembayaran gaji ${employeeName || ''}`.trim(),
    entry_type: 'automatic',
    source_type: 'payroll',
    source_key: `payroll_${payrollId}`,
    plant_id: plantId || null,
    created_by: createdBy || null,
    lines: [
      { code: code(settings, 'acc_beban_gaji', '6100'), debit: amt, credit: 0, memo: 'Beban gaji' },
      { code: cashCodeFor(settings, 'kas'), debit: 0, credit: amt, memo: 'Kas keluar' },
    ],
  });
}

async function removePayroll(payrollId) {
  await deleteJournalBySource('payroll', `payroll_${payrollId}`).catch(() => {});
}

// ---------------------------------------------------------------------------
// Utang karyawan — pemberian utang: Piutang Karyawan <- Kas
// ---------------------------------------------------------------------------
async function postEmployeeDebt({ debtId, amount, date, createdBy, employeeName }) {
  if (!(await shouldAutoPost(date))) return;
  const amt = round3(amount);
  if (amt <= 0) return;
  const settings = await getSettings();
  await postJournal({
    date,
    description: `Utang karyawan ${employeeName || ''}`.trim(),
    entry_type: 'automatic',
    source_type: 'employee_debt',
    source_key: `edebt_${debtId}`,
    created_by: createdBy || null,
    lines: [
      { code: code(settings, 'acc_piutang_karyawan', '1310'), debit: amt, credit: 0, memo: 'Piutang karyawan' },
      { code: cashCodeFor(settings, 'kas'), debit: 0, credit: amt, memo: 'Kas keluar' },
    ],
  });
}

async function removeEmployeeDebt(debtId) {
  await deleteJournalBySource('employee_debt', `edebt_${debtId}`).catch(() => {});
}

async function postEmployeeDebtPayment({ paymentId, amount, date, createdBy, employeeName }) {
  if (!(await shouldAutoPost(date))) return;
  const amt = round3(amount);
  if (amt <= 0) return;
  const settings = await getSettings();
  await postJournal({
    date,
    description: `Pelunasan utang karyawan ${employeeName || ''}`.trim(),
    entry_type: 'automatic',
    source_type: 'employee_debt_payment',
    source_key: `edebtpay_${paymentId}`,
    created_by: createdBy || null,
    lines: [
      { code: cashCodeFor(settings, 'kas'), debit: amt, credit: 0, memo: 'Kas masuk' },
      { code: code(settings, 'acc_piutang_karyawan', '1310'), debit: 0, credit: amt, memo: 'Pengurang piutang karyawan' },
    ],
  });
}

// ---------------------------------------------------------------------------
// Barter — penjualan + HPP + persediaan diterima + piutang/hutang selisih
// ---------------------------------------------------------------------------
async function postBarter({ barter, outItems, inItems, createdBy }) {
  if (!(await shouldAutoPost(barter.barter_date))) return;
  const settings = await getSettings();
  const sourceKey = `barter_${barter.id}`;
  const date = barter.barter_date;
  const nilaiKeluar = round3(barter.total_nilai_keluar);
  const nilaiMasuk = round3(barter.total_nilai_masuk);

  // HPP barang keluar (weighted average)
  let totalCogs = 0;
  for (const item of outItems || []) {
    const issue = await issueInventory({
      productName: item.product_name,
      quantity: item.weight || 0,
      date,
      sourceType: 'barter',
      sourceKey: `${sourceKey}_out_${item.id}`,
    });
    totalCogs = round3(totalCogs + (issue.cogs || 0));
  }
  // Persediaan barang diterima
  for (const item of inItems || []) {
    await receiveInventory({
      productName: item.product_name,
      quantity: item.weight || 0,
      value: round3(item.line_total || 0),
      date,
      sourceType: 'barter',
      sourceKey: `${sourceKey}_in_${item.id}`,
    });
  }

  const lines = [];
  // Persediaan barang diterima (debit)
  if (nilaiMasuk > 0) {
    lines.push({ code: code(settings, 'acc_persediaan', '1400'), debit: nilaiMasuk, credit: 0, memo: 'Persediaan barter masuk' });
  }
  // Selisih -> piutang (customer bayar) atau hutang (kami bayar)
  const selisih = round3(nilaiKeluar - nilaiMasuk);
  if (selisih > 0) {
    lines.push({ code: code(settings, 'acc_piutang_usaha', '1300'), debit: selisih, credit: 0, memo: 'Piutang selisih barter' });
  } else if (selisih < 0) {
    lines.push({ code: code(settings, 'acc_hutang_usaha', '2100'), debit: 0, credit: -selisih, memo: 'Hutang selisih barter' });
  }
  // Penjualan (kredit) sebesar nilai barang keluar
  if (nilaiKeluar > 0) {
    lines.push({ code: code(settings, 'acc_penjualan', '4100'), debit: 0, credit: nilaiKeluar, memo: 'Penjualan barter' });
  }
  // HPP
  if (totalCogs > 0) {
    lines.push({ code: code(settings, 'acc_hpp', '5100'), debit: totalCogs, credit: 0, memo: 'HPP barter' });
    lines.push({ code: code(settings, 'acc_persediaan', '1400'), debit: 0, credit: totalCogs, memo: 'Persediaan barter keluar' });
  }

  if (lines.length < 2) return;

  await postJournal({
    date,
    description: `Barter ${barter.barter_code} - ${barter.customer_name}`,
    entry_type: 'automatic',
    source_type: 'barter',
    source_key: sourceKey,
    created_by: createdBy || null,
    lines,
  });
}

async function removeBarter(barterId, outItems, inItems) {
  const sourceKey = `barter_${barterId}`;
  for (const item of outItems || []) {
    await removeMovementsBySource('barter', `${sourceKey}_out_${item.id}`).catch(() => {});
  }
  for (const item of inItems || []) {
    await removeMovementsBySource('barter', `${sourceKey}_in_${item.id}`).catch(() => {});
  }
  await deleteJournalBySource('barter', sourceKey).catch(() => {});
}

module.exports = {
  postPurchaseIncoming,
  removePurchaseIncoming,
  postSaleOutgoing,
  removeSaleOutgoing,
  postCustomerPayment,
  postSupplierPayment,
  postCashflow,
  removeCashflow,
  postTransfer,
  postPayrollPaid,
  removePayroll,
  postEmployeeDebt,
  removeEmployeeDebt,
  postEmployeeDebtPayment,
  postBarter,
  removeBarter,
};
