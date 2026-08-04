const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

// Daftar jenis barang, urutan dan penomoran mengikuti contoh rekap stok.
// kind menentukan warna sel nama: main (hijau muda), keleman (oranye),
// retur (hijau), special (kuning)
const CATALOG = [
  { no: 1, name: 'PPW MERAH', kind: 'main' },
  { name: 'KELEMAN PPW MERAH', kind: 'keleman' },
  { no: 2, name: 'PPW HIJAU', kind: 'main' },
  { name: 'KELEMAN PPW HIJAU', kind: 'keleman' },
  { no: 3, name: 'PPW BIRU', kind: 'main' },
  { name: 'KELEMAN PPW BIRU', kind: 'keleman' },
  { name: 'RETUR PPW', kind: 'retur' },
  { no: 4, name: 'PPW MERAH 2', kind: 'retur' },
  { no: 5, name: 'PPW HIJAU 2', kind: 'retur' },
  { no: 6, name: 'PPW BIRU 2', kind: 'retur' },
  { name: 'CUCIAN SAPON', kind: 'special' },
  { no: 7, name: 'PP BENING', kind: 'main' },
  { name: 'PP BENING 2', kind: 'retur' },
  { name: 'RETUR PP BENING', kind: 'retur' },
  { no: 8, name: 'PP KUNING', kind: 'main' },
  { name: 'RETUR PP KUNING', kind: 'retur' },
  { no: 9, name: 'PPW MAMBO BLEJET', kind: 'main' },
  { name: 'KELEMAN BLEJET', kind: 'keleman' },
  { name: 'RETUR PPW MAMBO BLEJET/SEMBUR', kind: 'retur' },
  { no: 10, name: 'PPH', kind: 'main' },
  { name: 'KELEMAN PPH', kind: 'keleman' },
  { name: 'RETUR PPH', kind: 'retur' },
  { no: 11, name: 'P3', kind: 'main' },
  { name: 'KELEMAN P3', kind: 'keleman' },
  { name: 'RETUR P3', kind: 'retur' },
  { no: 12, name: 'GELAS A', kind: 'main' },
  { name: 'RETUR GELAS A', kind: 'retur' },
  { no: 13, name: 'GELAS B', kind: 'main' },
  { name: 'RETUR GELAS B', kind: 'retur' },
  { no: 14, name: 'GINASTEL', kind: 'main' },
  { no: 15, name: 'MONTY', kind: 'main' },
  { name: 'RETUR MONTY', kind: 'retur' },
  { no: 16, name: 'BLW MERAH', kind: 'main' },
  { no: 17, name: 'BLW HIJAU/KUNING', kind: 'main' },
  { no: 18, name: 'BLW BIRU', kind: 'main' },
  { no: 19, name: 'BLW HITAM', kind: 'main' },
  { name: 'RETUR BLW', kind: 'retur' },
  { name: 'TONG/JUGEN', kind: 'retur' },
  { no: 20, name: 'BLP', kind: 'main' },
  { name: 'RETUR BLP', kind: 'retur' },
  { name: 'NASO SUPER', kind: 'retur' },
  { no: 21, name: 'NASO 1', kind: 'main' },
  { name: 'RETUR NASO 1', kind: 'retur' },
  { name: 'NASO 2', kind: 'retur' },
  { name: 'NASO KALIMANTAN 2', kind: 'keleman' },
  { name: 'RETUR NASO 2', kind: 'retur' },
  { no: 22, name: 'MESRAN MERAH', kind: 'main' },
  { name: 'RETUR MESRAN MERAH', kind: 'retur' },
  { no: 23, name: 'MESRAN HIJAU/KUNING/OREN/GOLD', kind: 'main' },
  { name: 'RETUR MESRAN HIJAU/KUNING', kind: 'retur' },
  { no: 24, name: 'MESRAN BIRU', kind: 'main' },
  { name: 'RETUR MESRAN BIRU', kind: 'retur' },
  { no: 25, name: 'MESRAN ABU/HITAM', kind: 'main' },
  { no: 26, name: 'RETUR ABU/HITAM', kind: 'retur' },
  { no: 27, name: 'TUTUP', kind: 'main' },
  { name: 'RETUR TUTUP', kind: 'retur' },
  { no: 28, name: 'DECOLID', kind: 'main' },
  { name: 'RETUR DECOLID', kind: 'retur' },
  { no: 29, name: 'TUTUP GALON/LD GALON', kind: 'main' },
  { no: 30, name: 'GALON', kind: 'main' },
  { no: 31, name: 'LDH', kind: 'main' },
  { no: 32, name: 'LD MERAH', kind: 'main' },
  { no: 33, name: 'LD ORANGE', kind: 'main' },
  { no: 34, name: 'LD HIJAU', kind: 'main' },
  { no: 35, name: 'LD MAMBO', kind: 'main' },
  { no: 36, name: 'CINCIN', kind: 'main' },
  { no: 37, name: 'KELEMAN PK', kind: 'keleman' },
  { no: 38, name: 'INFUS', kind: 'main' },
  { no: 39, name: 'RUM', kind: 'main' },
  { no: 40, name: 'PP ABU', kind: 'main' }
];

const formatQty = (value) => {
  const num = Number(value) || 0;
  if (num === 0) return '0';
  return num.toLocaleString('id-ID', { maximumFractionDigits: 2 });
};

const formatRp = (value) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return 'Rp -';
  const num = Number(value);
  if (num === 0) return 'Rp -';
  return `Rp ${num.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
};

const normalizeName = (name) => String(name || '').trim().toUpperCase().replace(/\s+/g, ' ');

const pad2 = (n) => String(n).padStart(2, '0');

/** Tanggal lokal bisnis (Asia/Jakarta) → YYYY-MM-DD */
const getTodayKeyJakarta = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

/** YYYY-MM-DD → DD/MM/YYYY */
const formatDateDisplay = (dateKey) => {
  const [y, m, d] = String(dateKey).split('-');
  if (!y || !m || !d) return dateKey;
  return `${d}/${m}/${y}`;
};

/**
 * Ringkasan kedatangan di bawah rekap:
 * - barangDatangHari: stok masuk pada tanggal as-of (hari cetak, dibatasi bulan rekap)
 * - totalKedatangan: akumulasi stok masuk dari awal bulan s/d tanggal as-of
 */
const buildArrivalSummary = (incomingRows, month, year, asOfDateInput) => {
  const monthStart = `${year}-${pad2(month)}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const monthEnd = `${year}-${pad2(month)}-${pad2(lastDay)}`;

  const today = asOfDateInput || getTodayKeyJakarta();
  let asOfDate = today;
  if (today < monthStart) asOfDate = monthStart;
  else if (today > monthEnd) asOfDate = monthEnd;

  let barangDatangHari = 0;
  let totalKedatangan = 0;

  (incomingRows || []).forEach((row) => {
    const date = String(row.arrival_date || '').slice(0, 10);
    const weight = Number(row.weight) || 0;
    if (!date || weight === 0) return;
    if (date >= monthStart && date <= asOfDate) {
      totalKedatangan += weight;
    }
    if (date === asOfDate) {
      barangDatangHari += weight;
    }
  });

  return {
    asOfDate,
    asOfDateLabel: formatDateDisplay(asOfDate),
    barangDatangHari,
    totalKedatangan,
  };
};

/**
 * Cari baris katalog untuk suatu nama produk.
 * 1. Exact match.
 * 2. Untuk retur: cari nama katalog retur yang merupakan prefix
 *    (dengan batas kata) dari nama produk, ambil yang terpanjang.
 *    Contoh: "RETUR PPW MERAH" -> "RETUR PPW", "RETUR BLW HITAM" -> "RETUR BLW".
 */
const findCatalogIndex = (name) => {
  const exact = CATALOG.findIndex((entry) => entry.name === name);
  if (exact !== -1) return exact;

  if (name.startsWith('RETUR ')) {
    let bestIdx = -1;
    let bestLen = -1;
    CATALOG.forEach((entry, idx) => {
      if (!entry.name.startsWith('RETUR ')) return;
      if (name === entry.name || name.startsWith(entry.name + ' ')) {
        if (entry.name.length > bestLen) {
          bestLen = entry.name.length;
          bestIdx = idx;
        }
      }
    });
    return bestIdx;
  }

  return -1;
};

const emptyStats = () => ({
  saldo: 0,
  masuk: 0,
  keluar: 0,
  totalPembelian: 0,
  beratPembelian: 0
});

/**
 * Build rekap stok data.
 * - saldo: sisa stok sebelum bulan berjalan (masuk - keluar)
 * - masuk: barang masuk bulan ini (baru & retur; retur jadi baris terpisah)
 * - keluar: barang keluar bulan ini
 * - stok akhir: saldo + masuk - keluar
 * - harga beli: exclusive/weighted average bulan ini:
 *   sum(total_price) / sum(weight), bukan rata-rata dari harga satuan
 */
const buildRekapStokData = (incomingRows, outgoingRows, month, year, options = {}) => {
  const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
  const nextMonth = month === 12
    ? `${year + 1}-01-01`
    : `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const arrivalSummary = buildArrivalSummary(
    incomingRows,
    month,
    year,
    options.asOfDate || null
  );

  const catalogStats = CATALOG.map(() => emptyStats());
  const extras = new Map();

  const getStats = (rawName, isReturn) => {
    let key = normalizeName(rawName);
    if (isReturn && !key.startsWith('RETUR ')) {
      key = `RETUR ${key}`;
    }
    const idx = findCatalogIndex(key);
    if (idx !== -1) return catalogStats[idx];
    if (!extras.has(key)) {
      extras.set(key, { name: key, ...emptyStats() });
    }
    return extras.get(key);
  };

  incomingRows.forEach((row) => {
    const date = String(row.arrival_date || '');
    const weight = Number(row.weight) || 0;
    const isReturn = Number(row.is_return_goods) === 1 || row.is_return_goods === true;
    const stats = getStats(row.goods_name, isReturn);

    if (date < monthStart) {
      stats.saldo += weight;
    } else if (date >= monthStart && date < nextMonth) {
      stats.masuk += weight;
      stats.totalPembelian += Number(row.total_price) || 0;
      stats.beratPembelian += weight;
    }
  });

  outgoingRows.forEach((row) => {
    const date = String(row.departure_date || '');
    const weight = Number(row.weight) || 0;
    const stats = getStats(row.product_name, false);

    if (date < monthStart) {
      stats.saldo -= weight;
    } else if (date >= monthStart && date < nextMonth) {
      stats.keluar += weight;
    }
  });

  const finalizeRow = (base, stats) => {
    const stokAkhir = stats.saldo + stats.masuk - stats.keluar;
    const rawAvg = stats.beratPembelian > 0 ? stats.totalPembelian / stats.beratPembelian : null;
    const avgHargaBeli = rawAvg != null ? Math.ceil(rawAvg) : null;
    const nilaiStokAkhir = avgHargaBeli != null ? avgHargaBeli * stokAkhir : null;
    return { ...base, ...stats, stokAkhir, avgHargaBeli, nilaiStokAkhir };
  };

  const rows = CATALOG.map((entry, idx) => finalizeRow(
    { no: entry.no || null, name: entry.name, kind: entry.kind },
    catalogStats[idx]
  ));

  // Produk di luar daftar tetap ditampilkan di bawah agar tidak ada data hilang
  let nextNo = 41;
  Array.from(extras.values())
    .filter((p) => p.saldo !== 0 || p.masuk !== 0 || p.keluar !== 0)
    .sort((a, b) => a.name.localeCompare(b.name))
    .forEach((p) => {
      const { name, ...stats } = p;
      rows.push(finalizeRow({ no: nextNo++, name, kind: 'main' }, stats));
    });

  const totals = rows.reduce(
    (acc, row) => {
      acc.saldo += row.saldo;
      acc.masuk += row.masuk;
      acc.keluar += row.keluar;
      acc.stokAkhir += row.stokAkhir;
      acc.totalPembelian += row.totalPembelian;
      acc.nilaiStokAkhir += row.nilaiStokAkhir || 0;
      return acc;
    },
    { saldo: 0, masuk: 0, keluar: 0, stokAkhir: 0, totalPembelian: 0, nilaiStokAkhir: 0 }
  );

  const negativeRows = rows
    .filter((row) => Number(row.stokAkhir) < -0.0001)
    .map((row) => ({
      name: row.name,
      stokAkhir: row.stokAkhir,
      saldo: row.saldo,
      masuk: row.masuk,
      keluar: row.keluar,
    }));

  return {
    month_label: `${MONTH_NAMES_ID[Number(month) - 1] || month} ${year}`,
    rows,
    totals,
    arrivalSummary,
    negativeRows,
  };
};

const NAME_BG = {
  main: '#c6e0b4',
  keleman: '#f8cbad',
  retur: '#a9d08e',
  special: '#ffff00'
};

const RETUR_BG = '#f4b084';

const buildRekapStokHtml = (data) => {
  const bodyRowsHtml = data.rows
    .map((row) => {
      const isReturName = String(row.name || '').toUpperCase().includes('RETUR');
      const nameBg = isReturName ? RETUR_BG : (NAME_BG[row.kind] || NAME_BG.main);
      const dataBg = row.no != null ? '#fce4d6' : '#ffffff';
      const isNeg = Number(row.stokAkhir) < -0.0001;
      const akhirClass = isNeg ? 'c-num c-akhir c-akhir-neg' : 'c-num c-akhir';
      return `
      <tr${isNeg ? ' class="row-neg"' : ''}>
        <td class="c-no">${row.no != null ? row.no : ''}</td>
        <td class="c-name" style="background:${nameBg};">${row.name}</td>
        <td class="c-num" style="background:${dataBg};">${formatQty(row.saldo)}</td>
        <td class="c-num" style="background:${dataBg};">${formatQty(row.masuk)}</td>
        <td class="c-num" style="background:${dataBg};">${formatQty(row.keluar)}</td>
        <td class="${akhirClass}">${formatQty(row.stokAkhir)}</td>
        <td class="c-money" style="background:${dataBg};">${row.avgHargaBeli != null ? formatRp(row.avgHargaBeli) : 'Rp -'}</td>
        <td class="c-money" style="background:${dataBg};">${formatRp(row.totalPembelian)}</td>
        <td class="c-money" style="background:${dataBg};">${row.nilaiStokAkhir != null ? formatRp(row.nilaiStokAkhir) : 'Rp -'}</td>
      </tr>`;
    })
    .join('');

  const negativeList = Array.isArray(data.negativeRows) ? data.negativeRows : [];
  const warningHtml = negativeList.length > 0
    ? `<div class="warn-box">
        <div class="warn-title">PERINGATAN: STOK AKHIR MINUS</div>
        <div class="warn-desc">OUT lebih besar dari SALDO + IN. Perbaiki dengan menambah Barang Masuk yang kurang, atau koreksi/hapus nota keluar yang salah. Transaksi baru yang melebihi sisa stok sudah diblokir sistem.</div>
        <ul>
          ${negativeList.map((r) =>
            `<li><strong>${r.name}</strong>: ${formatQty(r.stokAkhir)} kg (saldo ${formatQty(r.saldo)} + in ${formatQty(r.masuk)} − out ${formatQty(r.keluar)})</li>`
          ).join('')}
        </ul>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>REKAP STOK</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: Calibri, Arial, sans-serif;
      margin: 0;
      padding: 20px;
      color: #000;
      background: #fff;
    }
    .header {
      text-align: center;
      margin-bottom: 12px;
    }
    .header h1 {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: 0.5px;
    }
    .header .subtitle {
      margin-top: 2px;
      font-size: 14px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      table-layout: fixed;
    }
    th, td {
      border: 1px solid #000;
      padding: 3px 6px;
      vertical-align: middle;
    }
    thead th {
      font-weight: 700;
      text-align: center;
      font-size: 12px;
    }
    .h-plain { background: #d9d9d9; }
    .h-saldo { background: #bdd7ee; }
    .h-in { background: #fff2cc; }
    .h-out { background: #fff2cc; }
    .h-akhir { background: #ed7d31; color: #fff; }
    .h-beli { background: #ffd966; }
    .h-nilai { background: #ffe699; }
    .c-no { width: 32px; text-align: center; background: #fff; }
    .c-name { text-align: center; font-weight: 600; }
    .c-num { text-align: right; }
    .c-money { text-align: right; white-space: nowrap; }
    .c-akhir { background: #fdeadd; font-weight: 700; }
    .c-akhir-neg { background: #c00000; color: #fff; }
    tr.row-neg td.c-num { background: #fde7e7; }
    tfoot td {
      font-weight: 700;
      background: #70ad47;
      color: #fff;
    }
    .warn-box {
      margin-bottom: 14px;
      padding: 10px 12px;
      border: 2px solid #c00000;
      background: #fff2f2;
      color: #5a0000;
      font-size: 12px;
    }
    .warn-title {
      font-weight: 700;
      font-size: 13px;
      margin-bottom: 4px;
      color: #c00000;
    }
    .warn-desc { margin-bottom: 6px; }
    .warn-box ul {
      margin: 0;
      padding-left: 18px;
    }
    .arrival-box {
      margin-top: 14px;
      width: 320px;
      max-width: 100%;
      border: 1.5px solid #000;
      background: #ffff00;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 13px;
      font-weight: 700;
      text-transform: uppercase;
      color: #000;
    }
    .arrival-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 6px 10px;
      line-height: 1.35;
    }
    .arrival-row + .arrival-row {
      border-top: 1px solid #000;
    }
    .arrival-label {
      text-align: left;
      white-space: nowrap;
    }
    .arrival-value {
      text-align: right;
      white-space: nowrap;
    }
  </style>
</head>
<body>
  <div class="header">
    <h1>REKAP STOK</h1>
    <div class="subtitle">${data.month_label}</div>
  </div>
  ${warningHtml}
  <table>
    <colgroup>
      <col style="width:32px" />
      <col style="width:210px" />
      <col style="width:65px" />
      <col style="width:65px" />
      <col style="width:65px" />
      <col style="width:75px" />
      <col style="width:90px" />
      <col style="width:115px" />
      <col style="width:115px" />
    </colgroup>
    <thead>
      <tr>
        <th class="h-plain">NO</th>
        <th class="h-plain">JENIS</th>
        <th class="h-saldo">SALDO</th>
        <th class="h-in">IN</th>
        <th class="h-out">OUT</th>
        <th class="h-akhir">STOK AKHIR</th>
        <th class="h-beli" colspan="2">HARGA BELI</th>
        <th class="h-nilai">TOTAL STOK AKHIR</th>
      </tr>
    </thead>
    <tbody>
      ${bodyRowsHtml}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="2" style="text-align:center;">TOTAL</td>
        <td class="c-num">${formatQty(data.totals.saldo)}</td>
        <td class="c-num">${formatQty(data.totals.masuk)}</td>
        <td class="c-num">${formatQty(data.totals.keluar)}</td>
        <td class="c-num">${formatQty(data.totals.stokAkhir)}</td>
        <td class="c-money">JUMLAH</td>
        <td class="c-money">${formatRp(data.totals.totalPembelian)}</td>
        <td class="c-money">${formatRp(data.totals.nilaiStokAkhir)}</td>
      </tr>
    </tfoot>
  </table>
  ${data.arrivalSummary ? `
  <div class="arrival-box">
    <div class="arrival-row">
      <span class="arrival-label">BARANG DTG ${data.arrivalSummary.asOfDateLabel} :</span>
      <span class="arrival-value">${formatQty(data.arrivalSummary.barangDatangHari)}</span>
    </div>
    <div class="arrival-row">
      <span class="arrival-label">TOTAL KEDATANGAN :</span>
      <span class="arrival-value">${formatQty(data.arrivalSummary.totalKedatangan)}</span>
    </div>
  </div>` : ''}
</body>
</html>`;
};

module.exports = {
  buildRekapStokData,
  buildRekapStokHtml,
  buildArrivalSummary,
};
