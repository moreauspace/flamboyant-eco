const { buildOngkosLines, calculateNotaTransfer, summarizeOngkosLines } = require('./notaPembelianHtml');
const { computeNotaPayment } = require('./notaPayment');

const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const formatTanggalLabel = (dateStr) => {
  if (!dateStr) return '';
  const [year, month, day] = String(dateStr).split('-');
  if (!year || !month || !day) return dateStr;
  const monthName = MONTH_NAMES_ID[Number(month) - 1] || month;
  return `${String(day).padStart(2, '0')} ${monthName} ${year}`;
};

const formatDpKeterangan = (dpUsed) => {
  if (!dpUsed || dpUsed <= 0) return '';
  return `DP dipakai: Rp ${Math.round(dpUsed).toLocaleString('id-ID')}`;
};

const buildRekapPembelian = (rows, month, year) => {
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const monthItems = rows.filter((row) => String(row.arrival_date || '').startsWith(monthPrefix));

  const notaMap = new Map();

  monthItems.forEach((row) => {
    const key = `${row.arrival_date}__${row.supplier_name}`;
    if (!notaMap.has(key)) {
      notaMap.set(key, {
        arrival_date: row.arrival_date,
        supplier_name: row.supplier_name,
        items: [],
        dp_awal: 0,
        sisa_dp: 0,
        ongkos_mode: row.ongkos_mode,
        ongkos_harga_tonase: 0,
        ongkos_harga_non_tonase: 0,
        ongkos_keterangan: row.ongkos_keterangan,
        ongkos_keterangan_non_tonase: row.ongkos_keterangan_non_tonase,
        ongkos_ditanggung: row.ongkos_ditanggung,
        ongkos_ditanggung_tonase: row.ongkos_ditanggung_tonase,
        ongkos_ditanggung_non_tonase: row.ongkos_ditanggung_non_tonase,
        ongkos_extra: row.ongkos_extra,
        ongkos_total_berat: 0,
        ongkos_total: 0,
        payment_paid_amount: 0,
        information: row.information || ''
      });
    }

    const nota = notaMap.get(key);
    nota.items.push(row);
    nota.dp_awal = Math.max(nota.dp_awal, Number(row.dp_awal) || 0);
    nota.sisa_dp = Math.max(nota.sisa_dp, Number(row.sisa_dp) || 0);
    nota.ongkos_harga_tonase = Math.max(nota.ongkos_harga_tonase, Number(row.ongkos_harga_tonase) || 0);
    nota.ongkos_harga_non_tonase = Math.max(nota.ongkos_harga_non_tonase, Number(row.ongkos_harga_non_tonase) || 0);
    nota.ongkos_total_berat = Math.max(nota.ongkos_total_berat, Number(row.ongkos_total_berat) || 0);
    nota.ongkos_total = Math.max(nota.ongkos_total, Number(row.ongkos_total) || 0);
    nota.payment_paid_amount = Math.max(nota.payment_paid_amount, Number(row.payment_paid_amount) || 0);
    if (row.ongkos_ditanggung) nota.ongkos_ditanggung = row.ongkos_ditanggung;
    if (row.ongkos_ditanggung_tonase) nota.ongkos_ditanggung_tonase = row.ongkos_ditanggung_tonase;
    if (row.ongkos_ditanggung_non_tonase) nota.ongkos_ditanggung_non_tonase = row.ongkos_ditanggung_non_tonase;
    if (row.ongkos_extra) nota.ongkos_extra = row.ongkos_extra;
    if (row.information && !nota.information) {
      nota.information = row.information;
    }
  });

  const notas = Array.from(notaMap.values()).sort((a, b) => {
    const dateCompare = String(a.arrival_date).localeCompare(String(b.arrival_date));
    if (dateCompare !== 0) return dateCompare;
    return String(a.supplier_name).localeCompare(String(b.supplier_name));
  });

  const sheetRows = [];
  let rowNo = 0;

  notas.forEach((nota, notaIndex) => {
    const regularItems = nota.items.filter((item) => !item.is_return_goods && Number(item.is_return_goods) !== 1);
    const totalAmount = regularItems.reduce((sum, item) => sum + (Number(item.total_price) || 0), 0);
    const totalBerat = regularItems.reduce((sum, item) => sum + (Number(item.weight) || 0), 0);

    const ongkosLines = buildOngkosLines({
      ongkos_mode: nota.ongkos_mode,
      ongkos_harga_tonase: nota.ongkos_harga_tonase,
      ongkos_harga_non_tonase: nota.ongkos_harga_non_tonase,
      ongkos_keterangan: nota.ongkos_keterangan,
      ongkos_keterangan_non_tonase: nota.ongkos_keterangan_non_tonase,
      total_berat: nota.ongkos_total_berat || totalBerat,
      ongkos_ditanggung: nota.ongkos_ditanggung,
      ongkos_ditanggung_tonase: nota.ongkos_ditanggung_tonase,
      ongkos_ditanggung_non_tonase: nota.ongkos_ditanggung_non_tonase,
      ongkos_extra: nota.ongkos_extra
    });
    const { supplierTotal, companyTotal } = summarizeOngkosLines(ongkosLines);
    const dpAwal = Number(nota.dp_awal) || 0;
    const sisaDp = Number(nota.sisa_dp) || 0;
    const dpUsed = dpAwal > 0 ? Math.max(0, dpAwal - sisaDp) : 0;
    const nominalTransfer = calculateNotaTransfer(totalAmount, dpAwal, sisaDp, ongkosLines);
    const paymentInfo = computeNotaPayment(
      totalAmount - supplierTotal + companyTotal,
      nota.dp_awal,
      nota.sisa_dp,
      nota.payment_paid_amount
    );
    const sisaTagihan = Math.max(0, nominalTransfer - (Number(nota.payment_paid_amount) || 0));

    regularItems.forEach((item, itemIndex) => {
      rowNo += 1;
      sheetRows.push({
        row_type: 'item',
        nota_index: notaIndex,
        is_first_in_nota: itemIndex === 0,
        is_last_in_nota: false,
        no: rowNo,
        tanggal: nota.arrival_date,
        tanggal_label: formatTanggalLabel(nota.arrival_date),
        supplier_name: nota.supplier_name,
        barang: item.goods_name,
        bal: Number(item.jumlah_karung) || 0,
        kg: Number(item.weight) || 0,
        pot: Number(item.potongan_persen) > 0 ? Number(item.potongan_persen) : '',
        harga: Number(item.price_per_kg) || 0,
        jumlah: Number(item.total_price) || 0,
        belum_lunas: null,
        tf1: null,
        tf2: null,
        tf3: null,
        keterangan: item.information || ''
      });
    });

    ongkosLines.forEach((line) => {
      rowNo += 1;
      const isCompany = String(line.ditanggung || '').toLowerCase() === 'company';
      const lineTotal = Number(line.total) || 0;
      sheetRows.push({
        row_type: 'ongkos',
        nota_index: notaIndex,
        is_first_in_nota: regularItems.length === 0,
        is_last_in_nota: false,
        no: rowNo,
        tanggal: nota.arrival_date,
        tanggal_label: formatTanggalLabel(nota.arrival_date),
        supplier_name: nota.supplier_name,
        barang: isCompany
          ? (line.label ? `${line.label} (DITANGGUNG PERUSAHAAN)` : '(DITANGGUNG PERUSAHAAN)')
          : line.label,
        bal: '',
        kg: '',
        pot: '',
        harga: line.harga != null ? line.harga : '',
        jumlah: isCompany ? lineTotal : -lineTotal,
        belum_lunas: null,
        tf1: null,
        tf2: null,
        tf3: null,
        keterangan: ''
      });
    });

    if (dpUsed > 0) {
      rowNo += 1;
      sheetRows.push({
        row_type: 'dp',
        nota_index: notaIndex,
        is_first_in_nota: regularItems.length === 0 && ongkosLines.length === 0,
        is_last_in_nota: false,
        no: rowNo,
        tanggal: nota.arrival_date,
        tanggal_label: formatTanggalLabel(nota.arrival_date),
        supplier_name: nota.supplier_name,
        barang: 'DP',
        bal: '',
        kg: '',
        pot: '',
        harga: '',
        jumlah: -dpUsed,
        belum_lunas: null,
        tf1: null,
        tf2: null,
        tf3: null,
        keterangan: formatDpKeterangan(dpUsed)
      });
    }

    if (sheetRows.length > 0) {
      const lastRow = sheetRows[sheetRows.length - 1];
      if (lastRow.nota_index === notaIndex) {
        lastRow.is_last_in_nota = true;
      }
    }

    rowNo += 1;
    const paidAmount = Number(nota.payment_paid_amount) || 0;
    sheetRows.push({
      row_type: 'payment',
      nota_index: notaIndex,
      is_first_in_nota: regularItems.length === 0 && ongkosLines.length === 0,
      is_last_in_nota: true,
      no: '',
      tanggal: nota.arrival_date,
      tanggal_label: formatTanggalLabel(nota.arrival_date),
      supplier_name: nota.supplier_name,
      barang: '',
      bal: '',
      kg: '',
      pot: '',
      harga: '',
      jumlah: '',
      belum_lunas: sisaTagihan > 0 ? -sisaTagihan : 0,
      tf1: paidAmount > 0 ? paidAmount : '',
      tf2: '',
      tf3: '',
      keterangan: nota.information || ''
    });
  });

  return {
    month: Number(month),
    year: Number(year),
    month_label: `${MONTH_NAMES_ID[Number(month) - 1] || month} ${year}`,
    rows: sheetRows
  };
};

module.exports = {
  buildRekapPembelian,
  formatTanggalLabel,
  MONTH_NAMES_ID
};
