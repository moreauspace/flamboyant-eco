/**
 * Seed data demo akuntansi formal LOKAL saja — angka acak multi-bulan.
 * Tidak menyentuh transaksi operasional nyata (stok/tagihan).
 *
 * Jalankan: node server/_seed_demo_accounting.js
 */
const {
  ready,
  postJournal,
  getAccountByCode,
  setSetting,
  dbAll,
  dbRun,
  dbGet,
} = require('./utils/accountingJournal');
const { setOpeningInventory, removeMovementsBySource } = require('./utils/accountingInventory');

/** Pembukaan di awal tahun agar laporan bulan sebelumnya terisi */
const OPENING_DATE = '2026-01-01';
/** Bulan yang diisi (YYYY-MM) — bulan-bulan sebelumnya + bulan berjalan */
const MONTHS = [
  '2026-01',
  '2026-02',
  '2026-03',
  '2026-04',
  '2026-05',
  '2026-06',
  '2026-07',
];

const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const round = (n) => Math.round(Number(n) * 100) / 100;

function daysInMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

function randomDateInMonth(ym) {
  const day = rand(1, daysInMonth(ym));
  return `${ym}-${String(day).padStart(2, '0')}`;
}

async function clearDemoData() {
  const demoEntries = await dbAll(
    `SELECT id FROM journal_entries
     WHERE source_type LIKE 'demo_%' OR (source_type = 'opening' AND source_key LIKE 'opening_%')`
  );
  for (const e of demoEntries) {
    await dbRun('DELETE FROM journal_lines WHERE entry_id = ?', [e.id]);
    await dbRun('DELETE FROM journal_entries WHERE id = ?', [e.id]);
  }

  const products = await dbAll(
    `SELECT DISTINCT product_name FROM inventory_valuation WHERE product_name LIKE 'Demo %'`
  );
  for (const row of products) {
    const name = row.product_name;
    await removeMovementsBySource('opening', `opening_${name}`).catch(() => {});
    await dbRun('DELETE FROM inventory_valuation WHERE product_name = ?', [name]).catch(() => {});
  }
  await dbRun(`DELETE FROM inventory_cost_movements WHERE source_type LIKE 'demo_%'`).catch(() => {});
}

async function postOpeningForPlant(plantId, plantCode, scale) {
  const openingBalances = {
    '1100': rand(25, 60) * 1_000_000 * scale,
    '1200': rand(80, 200) * 1_000_000 * scale,
    '1300': rand(40, 140) * 1_000_000 * scale,
    '1310': rand(2, 8) * 1_000_000 * scale,
    '1500': rand(5, 20) * 1_000_000 * scale,
    '1600': rand(150, 400) * 1_000_000 * scale,
    '1700': rand(20, 90) * 1_000_000 * scale,
    '2100': rand(30, 100) * 1_000_000 * scale,
    '2200': rand(5, 18) * 1_000_000 * scale,
    '2300': rand(3, 15) * 1_000_000 * scale,
    '2900': rand(40, 160) * 1_000_000 * scale,
    '3100': rand(200, 450) * 1_000_000 * scale,
    '3200': rand(20, 100) * 1_000_000 * scale,
  };

  const inventory = [
    { product_name: `Demo ${plantCode.toUpperCase()} Plastik A`, quantity: rand(8000, 18000), unit_cost: rand(8000, 12000) },
    { product_name: `Demo ${plantCode.toUpperCase()} Plastik B`, quantity: rand(5000, 12000), unit_cost: rand(10000, 14000) },
  ].map((p) => ({
    product_name: p.product_name,
    quantity: p.quantity,
    value: round(p.quantity * p.unit_cost),
  }));
  const inventoryTotal = round(inventory.reduce((s, i) => s + i.value, 0));

  const lines = [];
  let totalDebit = 0;
  let totalCredit = 0;

  for (const [code, amount] of Object.entries(openingBalances)) {
    const acc = await getAccountByCode(code);
    if (!acc) throw new Error(`Akun ${code} tidak ada`);
    const amt = round(amount);
    if (acc.normal_balance === 'debit') {
      lines.push({ code, debit: amt, credit: 0, memo: `Saldo awal ${plantCode}`, plant_id: plantId });
      totalDebit = round(totalDebit + amt);
    } else {
      lines.push({ code, debit: 0, credit: amt, memo: `Saldo awal ${plantCode}`, plant_id: plantId });
      totalCredit = round(totalCredit + amt);
    }
  }

  lines.push({
    code: '1400',
    debit: inventoryTotal,
    credit: 0,
    memo: `Persediaan awal ${plantCode}`,
    plant_id: plantId,
  });
  totalDebit = round(totalDebit + inventoryTotal);

  const diff = round(totalDebit - totalCredit);
  if (diff > 0) {
    lines.push({ code: '3300', debit: 0, credit: diff, memo: `Penyeimbang ${plantCode}`, plant_id: plantId });
  } else if (diff < 0) {
    lines.push({ code: '3300', debit: -diff, credit: 0, memo: `Penyeimbang ${plantCode}`, plant_id: plantId });
  }

  await postJournal({
    date: OPENING_DATE,
    description: `Jurnal Pembukaan Demo ${plantCode.toUpperCase()}`,
    entry_type: 'opening',
    source_type: 'opening',
    source_key: `opening_${plantCode}`,
    plant_id: plantId,
    created_by: null,
    lines,
  });

  for (const item of inventory) {
    await setOpeningInventory({
      productName: item.product_name,
      quantity: item.quantity,
      value: item.value,
      date: OPENING_DATE,
      sourceKey: `opening_${item.product_name}`,
    });
  }

  return inventory;
}

async function postMonthOps(plantId, plantCode, scale, ym) {
  const tag = plantCode.toUpperCase();
  const monthKey = ym.replace('-', '');

  // Penjualan + HPP (4–6 kali / bulan)
  const saleCount = rand(4, 6);
  for (let i = 1; i <= saleCount; i++) {
    const date = randomDateInMonth(ym);
    const salesAmt = round(rand(80, 350) * 1_000_000 * scale);
    const cogsAmt = round(salesAmt * (rand(55, 78) / 100));

    await postJournal({
      date,
      description: `Demo ${tag} penjualan ${ym} #${i}`,
      entry_type: 'automatic',
      source_type: 'demo_sale',
      source_key: `demo_sale_${plantCode}_${monthKey}_${i}`,
      plant_id: plantId,
      created_by: null,
      lines: [
        { code: '1300', debit: salesAmt, credit: 0, memo: 'Piutang', plant_id: plantId },
        { code: '4100', debit: 0, credit: salesAmt, memo: 'Penjualan', plant_id: plantId },
      ],
    });

    await postJournal({
      date,
      description: `Demo ${tag} HPP ${ym} #${i}`,
      entry_type: 'automatic',
      source_type: 'demo_cogs',
      source_key: `demo_cogs_${plantCode}_${monthKey}_${i}`,
      plant_id: plantId,
      created_by: null,
      lines: [
        { code: '5100', debit: cogsAmt, credit: 0, memo: 'HPP', plant_id: plantId },
        { code: '1400', debit: 0, credit: cogsAmt, memo: 'Persediaan keluar', plant_id: plantId },
      ],
    });
  }

  // Terima pembayaran customer
  for (let i = 1; i <= rand(2, 4); i++) {
    const date = randomDateInMonth(ym);
    const amt = round(rand(40, 200) * 1_000_000 * scale);
    await postJournal({
      date,
      description: `Demo ${tag} terima bayar ${ym} #${i}`,
      entry_type: 'automatic',
      source_type: 'demo_ar_pay',
      source_key: `demo_ar_pay_${plantCode}_${monthKey}_${i}`,
      plant_id: plantId,
      created_by: null,
      lines: [
        { code: i % 2 === 0 ? '1200' : '1100', debit: amt, credit: 0, memo: 'Terima bayar', plant_id: plantId },
        { code: '1300', debit: 0, credit: amt, memo: 'Kurangi piutang', plant_id: plantId },
      ],
    });
  }

  // Pembelian
  for (let i = 1; i <= rand(3, 5); i++) {
    const date = randomDateInMonth(ym);
    const amt = round(rand(50, 220) * 1_000_000 * scale);
    await postJournal({
      date,
      description: `Demo ${tag} pembelian ${ym} #${i}`,
      entry_type: 'automatic',
      source_type: 'demo_purchase',
      source_key: `demo_purchase_${plantCode}_${monthKey}_${i}`,
      plant_id: plantId,
      created_by: null,
      lines: [
        { code: '1400', debit: amt, credit: 0, memo: 'Persediaan masuk', plant_id: plantId },
        { code: '2100', debit: 0, credit: amt, memo: 'Hutang usaha', plant_id: plantId },
      ],
    });
  }

  // Bayar supplier
  for (let i = 1; i <= rand(2, 3); i++) {
    const date = randomDateInMonth(ym);
    const amt = round(rand(40, 180) * 1_000_000 * scale);
    await postJournal({
      date,
      description: `Demo ${tag} bayar supplier ${ym} #${i}`,
      entry_type: 'automatic',
      source_type: 'demo_ap_pay',
      source_key: `demo_ap_pay_${plantCode}_${monthKey}_${i}`,
      plant_id: plantId,
      created_by: null,
      lines: [
        { code: '2100', debit: amt, credit: 0, memo: 'Bayar hutang', plant_id: plantId },
        { code: '1200', debit: 0, credit: amt, memo: 'Keluar bank', plant_id: plantId },
      ],
    });
  }

  // Beban bulanan
  const expenses = [
    ['6100', 'Gaji karyawan', rand(35, 55)],
    ['6200', 'Operasional', rand(8, 25)],
    ['6300', 'Listrik & utilitas', rand(5, 18)],
    ['6400', 'Perawatan', rand(3, 15)],
    ['6500', 'Transportasi', rand(5, 20)],
    ['6900', 'Lain-lain', rand(2, 12)],
  ];
  let ei = 0;
  for (const [code, desc, juta] of expenses) {
    ei += 1;
    const date = randomDateInMonth(ym);
    const amt = round(juta * 1_000_000 * scale);
    await postJournal({
      date,
      description: `Demo ${tag} ${desc} ${ym}`,
      entry_type: 'automatic',
      source_type: 'demo_expense',
      source_key: `demo_expense_${plantCode}_${monthKey}_${ei}`,
      plant_id: plantId,
      created_by: null,
      lines: [
        { code, debit: amt, credit: 0, memo: desc, plant_id: plantId },
        { code: '1100', debit: 0, credit: amt, memo: 'Bayar kas', plant_id: plantId },
      ],
    });
  }

  // Pendapatan lain (kadang)
  if (rand(0, 1) === 1) {
    const date = randomDateInMonth(ym);
    const amt = round(rand(2, 15) * 1_000_000 * scale);
    await postJournal({
      date,
      description: `Demo ${tag} pendapatan lain ${ym}`,
      entry_type: 'automatic',
      source_type: 'demo_other_rev',
      source_key: `demo_other_rev_${plantCode}_${monthKey}`,
      plant_id: plantId,
      created_by: null,
      lines: [
        { code: '1200', debit: amt, credit: 0, memo: 'Masuk bank', plant_id: plantId },
        { code: '4900', debit: 0, credit: amt, memo: 'Pendapatan lain', plant_id: plantId },
      ],
    });
  }
}

async function main() {
  await ready();
  console.log('Membersihkan data demo akuntansi lokal lama...');
  await clearDemoData();

  const plants = await dbAll('SELECT id, code, name FROM plants ORDER BY id');
  if (!plants.length) throw new Error('Tabel plants kosong');

  for (const plant of plants) {
    if (String(plant.code || '').toLowerCase() === 'pet' || Number(plant.id) === 2) continue;
    const scale = 1;
    console.log(`\n=== ${plant.name} ===`);
    console.log('  Pembukaan buku...');
    await postOpeningForPlant(plant.id, plant.code, scale);

    for (const ym of MONTHS) {
      process.stdout.write(`  Isi bulan ${ym}...`);
      await postMonthOps(plant.id, plant.code, scale, ym);
      console.log(' ok');
    }
  }

  await setSetting('opening_date', OPENING_DATE);
  await setSetting('books_opened', '1');

  const entryCount = await dbGet(
    `SELECT COUNT(*) AS c FROM journal_entries WHERE source_type = 'opening' OR source_type LIKE 'demo_%'`
  );
  const range = await dbGet(
    `SELECT MIN(entry_date) AS mn, MAX(entry_date) AS mx
     FROM journal_entries WHERE source_type = 'opening' OR source_type LIKE 'demo_%'`
  );

  console.log('\n=== SEED LOKAL SELESAI ===');
  console.log(`Pembukaan      : ${OPENING_DATE}`);
  console.log(`Rentang jurnal : ${range?.mn} s/d ${range?.mx}`);
  console.log(`Total entries  : ${entryCount?.c || 0}`);
  console.log('Bulan terisi   :', MONTHS.join(', '));
  console.log('\nCek di UI Accounting → Laporan Keuangan');
  console.log('  Filter: 2026-01-01 s/d 2026-07-31');
  console.log('  Tab: Gilingan / PET');
}

main()
  .then(() => setTimeout(() => process.exit(0), 400))
  .catch((err) => {
    console.error('GAGAL seed:', err);
    setTimeout(() => process.exit(1), 400);
  });
