const { jsPDF } = require('jspdf');
const { autoTable } = require('jspdf-autotable');

const formatNum = (value) => {
  if (value === '' || value === null || value === undefined) return '';
  const num = Number(value);
  if (Number.isNaN(num)) return String(value);
  return Math.round(num).toLocaleString('id-ID');
};

const formatDec = (value) => {
  if (value === '' || value === null || value === undefined) return '';
  const num = Number(value);
  if (Number.isNaN(num)) return String(value);
  if (Number.isInteger(num)) return num.toLocaleString('id-ID');
  return num.toLocaleString('id-ID', { maximumFractionDigits: 3 });
};

const toDisplay = (value) => {
  if (value === '' || value === null || value === undefined) return '';
  return String(value).toUpperCase();
};

const buildRekapPenjualanPdfBuffer = (data) => {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a3',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const title = 'REKAP PENJUALAN';
  const subtitle = String(data.month_label || '').toUpperCase();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(30, 64, 175);
  doc.text(title, pageWidth / 2, 12, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(55, 65, 81);
  doc.text(subtitle, pageWidth / 2, 18, { align: 'center' });

  const body = (data.rows || []).map((row) => {
    const labaNeg = Number(row.laba_stlh_ongkos) < 0;
    return [
      { content: row.no === '' || row.no == null ? '' : String(row.no), styles: { halign: 'center' } },
      { content: row.is_first_in_group ? toDisplay(row.tanggal_label) : '', styles: { fontStyle: 'bold', fontSize: 6 } },
      { content: row.is_first_in_group ? toDisplay(row.no_kend) : '', styles: { fontStyle: 'bold', fontSize: 6 } },
      { content: row.is_first_in_group ? toDisplay(row.pabrik) : '', styles: { fontStyle: 'bold', fontSize: 6 } },
      { content: toDisplay(row.bek), styles: { fontSize: 6 } },
      { content: toDisplay(row.jenis), styles: { fontSize: 6 } },
      { content: formatNum(row.harga_jual), styles: { halign: 'right', fontSize: 6 } },
      { content: formatNum(row.sj_ball), styles: { halign: 'center', fontSize: 6 } },
      { content: formatDec(row.sj_kg), styles: { halign: 'right', fontSize: 6 } },
      { content: formatNum(row.sj_jumlah), styles: { halign: 'right', fontSize: 6 } },
      { content: row.tt_ball == null ? '' : formatNum(row.tt_ball), styles: { halign: 'center', fontSize: 6 } },
      { content: row.tt_kg == null ? '' : formatDec(row.tt_kg), styles: { halign: 'right', fontSize: 6 } },
      { content: row.tt_jumlah == null ? '' : formatNum(row.tt_jumlah), styles: { halign: 'right', fontSize: 6 } },
      {
        content: row.tt_total == null || row.tt_total === '' ? '' : formatNum(row.tt_total),
        styles: { halign: 'right', fontStyle: 'bold', fontSize: 6 },
      },
      { content: row.potongan === '' || row.potongan == null ? '' : formatNum(row.potongan), styles: { halign: 'right', fontSize: 6 } },
      { content: row.susut == null || row.susut === '' ? '' : formatDec(row.susut), styles: { halign: 'right', fontSize: 6 } },
      { content: row.pot ? formatNum(row.pot) : '', styles: { halign: 'right', fontSize: 6 } },
      { content: row.retur === '' || row.retur == null ? '' : formatNum(row.retur), styles: { halign: 'right', fontSize: 6 } },
      { content: formatNum(row.hpp), styles: { halign: 'right', fontSize: 6 } },
      { content: formatNum(row.laba_sblm_ongkos), styles: { halign: 'right', fontSize: 6 } },
      { content: row.ongkos === '' || row.ongkos == null ? '' : formatNum(row.ongkos), styles: { halign: 'right', fontSize: 6 } },
      {
        content: formatNum(row.laba_stlh_ongkos),
        styles: {
          halign: 'right',
          fontStyle: 'bold',
          fontSize: 6,
          textColor: labaNeg ? [185, 28, 28] : [17, 24, 39],
        },
      },
      { content: toDisplay(row.keterangan), styles: { fontSize: 5.5 } },
    ];
  });

  autoTable(doc, {
    startY: 22,
    head: [
      [
        { content: 'NO', rowSpan: 2 },
        { content: 'TANGGAL KIRIM', rowSpan: 2 },
        { content: 'NO KEND', rowSpan: 2 },
        { content: 'PABRIK', rowSpan: 2 },
        { content: 'BEK', rowSpan: 2 },
        { content: 'JENIS', rowSpan: 2 },
        { content: 'HARGA JUAL', rowSpan: 2 },
        { content: 'SURAT JALAN', colSpan: 3, styles: { fillColor: [30, 64, 175] } },
        { content: 'TANDA TERIMA', colSpan: 3, styles: { fillColor: [202, 138, 4] } },
        { content: 'TT TOTAL', rowSpan: 2, styles: { fillColor: [202, 138, 4] } },
        { content: 'POTONGAN', rowSpan: 2 },
        { content: 'SUSUT', rowSpan: 2 },
        { content: 'POT', rowSpan: 2 },
        { content: 'RETUR', rowSpan: 2 },
        { content: 'HPP', rowSpan: 2 },
        { content: 'LABA SBLM ONGKOS', rowSpan: 2 },
        { content: 'ONGKOS', rowSpan: 2 },
        { content: 'LABA STLH ONGKOS', rowSpan: 2 },
        { content: 'KETERANGAN', rowSpan: 2 },
      ],
      [
        { content: 'BALL', styles: { fillColor: [37, 99, 235] } },
        { content: 'KG', styles: { fillColor: [37, 99, 235] } },
        { content: 'JUMLAH', styles: { fillColor: [37, 99, 235] } },
        { content: 'BALL', styles: { fillColor: [234, 179, 8], textColor: [17, 24, 39] } },
        { content: 'KG', styles: { fillColor: [234, 179, 8], textColor: [17, 24, 39] } },
        { content: 'JUMLAH', styles: { fillColor: [234, 179, 8], textColor: [17, 24, 39] } },
      ],
    ],
    body,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 6,
      cellPadding: 0.8,
      overflow: 'linebreak',
      valign: 'middle',
      textColor: [17, 24, 39],
      lineColor: [209, 213, 219],
      lineWidth: 0.15,
    },
    headStyles: {
      fillColor: [30, 64, 175],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
      fontSize: 5.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    didDrawPage: (hookData) => {
      const pageCount = doc.internal.getNumberOfPages();
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(107, 114, 128);
      doc.text(
        `Halaman ${hookData.pageNumber} / ${pageCount}`,
        pageWidth - 14,
        pageHeight - 6,
        { align: 'right' }
      );
      doc.text('CV. Flamboyant Plastik', 14, pageHeight - 6);
    },
    margin: { top: 22, left: 6, right: 6, bottom: 10 },
  });

  const arrayBuffer = doc.output('arraybuffer');
  return Buffer.from(arrayBuffer);
};

module.exports = {
  buildRekapPenjualanPdfBuffer,
};
