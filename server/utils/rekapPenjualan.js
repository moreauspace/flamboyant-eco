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

const round3 = (value) => Math.round((Number(value) || 0) * 1000) / 1000;

const paymentLabel = (status) => {
  if (status === 'paid') return 'LUNAS';
  if (status === 'partial') return 'SEBAGIAN';
  return 'BELUM LUNAS';
};

const buildRekapPenjualan = (rows, month, year) => {
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const monthItems = (rows || []).filter((row) =>
    String(row.departure_date || '').startsWith(monthPrefix)
  );

  const groupMap = new Map();

  monthItems.forEach((row) => {
    const key = `${row.departure_date}__${row.plat_nomor || ''}__${row.customer_name}`;
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        departure_date: row.departure_date,
        plat_nomor: row.plat_nomor || '',
        customer_name: row.customer_name,
        items: [],
      });
    }
    groupMap.get(key).items.push(row);
  });

  const groups = Array.from(groupMap.values()).sort((a, b) => {
    const dateCompare = String(a.departure_date).localeCompare(String(b.departure_date));
    if (dateCompare !== 0) return dateCompare;
    const platCompare = String(a.plat_nomor).localeCompare(String(b.plat_nomor));
    if (platCompare !== 0) return platCompare;
    return String(a.customer_name).localeCompare(String(b.customer_name));
  });

  const sheetRows = [];
  let groupNo = 0;

  groups.forEach((group) => {
    groupNo += 1;
    const items = group.items;
    const potonganNota = Math.max(...items.map((i) => Number(i.potongan_kualitas) || 0), 0);
    const ongkosNota = Math.max(...items.map((i) => Number(i.ongkos) || 0), 0);
    const totalAmount = items.reduce((sum, i) => sum + (Number(i.revenue_before_fee) || 0), 0);
    const dpAwal = Math.max(...items.map((i) => Number(i.dp_awal) || 0), 0);
    const sisaDp = Math.max(...items.map((i) => Number(i.sisa_dp) || 0), 0);
    const paidAmount = Math.max(...items.map((i) => Number(i.payment_paid_amount) || 0), 0);
    const paymentInfo = computeNotaPayment(totalAmount, dpAwal, sisaDp, paidAmount, potonganNota);

    let ttTotalGroup = 0;
    let hasAnyTt = false;
    items.forEach((item) => {
      const hasTt = item.received_weight != null && item.received_weight !== '';
      if (hasTt) {
        hasAnyTt = true;
        ttTotalGroup += round3((Number(item.received_weight) || 0) * (Number(item.sell_price) || 0));
      }
    });

    items.forEach((item, itemIndex) => {
      const isFirst = itemIndex === 0;
      const sellPrice = Number(item.sell_price) || 0;
      const buyPrice = Number(item.buy_price) || 0;
      const sjBall = Number(item.quantity) || 0;
      const sjKg = Number(item.weight) || 0;
      const sjJumlah = round3(sjKg * sellPrice);
      const hasTt = item.received_weight != null && item.received_weight !== '';
      const ttBall = hasTt ? Number(item.received_quantity) || 0 : null;
      const ttKg = hasTt ? Number(item.received_weight) || 0 : null;
      const ttJumlah = hasTt ? round3(ttKg * sellPrice) : null;
      const susut =
        item.susut_kg != null && item.susut_kg !== ''
          ? Number(item.susut_kg) || 0
          : hasTt
            ? Math.max(0, round3(sjKg - ttKg))
            : null;
      const retur = Number(item.retur_amount) || 0;
      const ongkos = isFirst ? ongkosNota : 0;
      const weightForHpp = hasTt ? ttKg : sjKg;
      const hpp = round3(buyPrice * weightForHpp);
      const potongan = isFirst ? potonganNota : 0;
      const ttAmountForLaba = hasTt ? ttJumlah : sjJumlah;
      const labaSblm = round3(ttAmountForLaba - hpp - potongan - retur);
      const labaStlh = round3(labaSblm - ongkos);
      const notes = [item.rekap_notes, isFirst ? paymentLabel(paymentInfo.payment_status) : '']
        .filter(Boolean)
        .join(' · ');

      sheetRows.push({
        row_type: 'item',
        group_no: groupNo,
        is_first_in_group: isFirst,
        no: isFirst ? groupNo : '',
        tanggal_kirim: group.departure_date,
        tanggal_label: formatTanggalLabel(group.departure_date),
        no_kend: group.plat_nomor,
        pabrik: group.customer_name,
        bek: item.bek || item.account_name || '',
        jenis: item.product_name || '',
        harga_jual: sellPrice,
        sj_ball: sjBall,
        sj_kg: sjKg,
        sj_jumlah: sjJumlah,
        tt_ball: ttBall,
        tt_kg: ttKg,
        tt_jumlah: ttJumlah,
        tt_total: isFirst && hasAnyTt ? ttTotalGroup : null,
        potongan: potongan > 0 ? potongan : '',
        susut,
        pot: 0,
        retur: retur > 0 ? retur : '',
        hpp,
        laba_sblm_ongkos: labaSblm,
        ongkos: ongkos > 0 ? ongkos : '',
        laba_stlh_ongkos: labaStlh,
        keterangan: notes,
      });
    });
  });

  return {
    month: Number(month),
    year: Number(year),
    month_label: `${MONTH_NAMES_ID[Number(month) - 1] || month} ${year}`,
    rows: sheetRows,
  };
};

module.exports = {
  buildRekapPenjualan,
  formatTanggalLabel,
  MONTH_NAMES_ID,
};
