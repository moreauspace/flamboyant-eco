const { jsPDF } = require('jspdf');
const { autoTable } = require('jspdf-autotable');

const formatNum = (value) => {
  if (value === '' || value === null || value === undefined) return '';
  const num = Number(value);
  if (Number.isNaN(num)) return String(value);
  return Math.round(num).toLocaleString('id-ID');
};

const formatPot = (pot) => {
  if (pot === '' || pot === null || pot === undefined) return '';
  const num = Number(pot);
  if (Number.isNaN(num) || num <= 0) return '';
  return `${num}%`;
};

const toDisplay = (value) => {
  if (value === '' || value === null || value === undefined) return '';
  return String(value).toUpperCase();
};

const buildRekapPembelianPdfBuffer = (data) => {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const title = 'REKAP PEMBELIAN';
  const subtitle = String(data.month_label || '').toUpperCase();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(30, 64, 175);
  doc.text(title, pageWidth / 2, 14, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(55, 65, 81);
  doc.text(subtitle, pageWidth / 2, 21, { align: 'center' });

  const body = (data.rows || []).map((row) => {
    const isPayment = row.row_type === 'payment';
    const isNegativeJumlah = Number(row.jumlah) < 0;
    const isNegativeBelum = Number(row.belum_lunas) < 0;

    return [
      {
        content: row.no === '' || row.no === null || row.no === undefined ? '' : String(row.no),
        styles: { halign: 'center' }
      },
      {
        content: row.is_first_in_nota ? toDisplay(row.tanggal_label) : '',
        styles: { fontStyle: 'bold' }
      },
      {
        content: row.is_first_in_nota ? toDisplay(row.supplier_name) : '',
        styles: { fontStyle: 'bold' }
      },
      {
        content: toDisplay(row.barang),
        styles: {
          textColor: row.row_type === 'ongkos' || row.row_type === 'dp' ? [185, 28, 28] : [17, 24, 39],
          fontStyle: row.row_type === 'ongkos' || row.row_type === 'dp' ? 'bold' : 'normal'
        }
      },
      {
        content: row.bal === '' || row.bal === null || row.bal === undefined ? '' : formatNum(row.bal),
        styles: { halign: 'center' }
      },
      {
        content: row.kg === '' || row.kg === null || row.kg === undefined ? '' : formatNum(row.kg),
        styles: { halign: 'right' }
      },
      {
        content: formatPot(row.pot),
        styles: { halign: 'center' }
      },
      {
        content: row.harga === '' || row.harga === null || row.harga === undefined ? '' : formatNum(row.harga),
        styles: { halign: 'right' }
      },
      {
        content: row.jumlah === '' || row.jumlah === null || row.jumlah === undefined ? '' : formatNum(row.jumlah),
        styles: {
          halign: 'right',
          textColor: isNegativeJumlah ? [185, 28, 28] : [17, 24, 39],
          fontStyle: isNegativeJumlah ? 'bold' : 'normal'
        }
      },
      {
        content: row.belum_lunas === '' || row.belum_lunas === null || row.belum_lunas === undefined
          ? ''
          : formatNum(row.belum_lunas),
        styles: {
          halign: 'right',
          textColor: isNegativeBelum ? [185, 28, 28] : [17, 24, 39],
          fontStyle: isPayment || isNegativeBelum ? 'bold' : 'normal',
          fillColor: isPayment ? [254, 243, 199] : undefined
        }
      },
      {
        content: row.tf1 === '' || row.tf1 === null || row.tf1 === undefined ? '' : formatNum(row.tf1),
        styles: {
          halign: 'right',
          fontStyle: isPayment && row.tf1 ? 'bold' : 'normal',
          fillColor: isPayment ? [219, 234, 254] : undefined
        }
      },
      {
        content: row.tf2 === '' || row.tf2 === null || row.tf2 === undefined ? '' : formatNum(row.tf2),
        styles: { halign: 'right', fillColor: isPayment ? [219, 234, 254] : undefined }
      },
      {
        content: row.tf3 === '' || row.tf3 === null || row.tf3 === undefined ? '' : formatNum(row.tf3),
        styles: { halign: 'right', fillColor: isPayment ? [219, 234, 254] : undefined }
      },
      {
        content: toDisplay(row.keterangan),
        styles: { fillColor: isPayment ? [243, 244, 246] : undefined }
      }
    ];
  });

  autoTable(doc, {
    startY: 26,
    head: [[
      'No',
      'Tanggal',
      'Supplier/Pabrik',
      'Barang',
      'Bal',
      'Kg',
      'Pot',
      'Harga',
      'Jumlah',
      'Jumlah Belum Lunas',
      'TF1',
      'TF2',
      'TF3',
      'Keterangan'
    ]],
    body,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      cellPadding: 1.4,
      overflow: 'linebreak',
      valign: 'middle',
      textColor: [17, 24, 39],
      lineColor: [209, 213, 219],
      lineWidth: 0.2
    },
    headStyles: {
      fillColor: [37, 99, 235],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
      fontSize: 7.5
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252]
    },
    columnStyles: {
      0: { cellWidth: 8 },
      1: { cellWidth: 22 },
      2: { cellWidth: 24 },
      3: { cellWidth: 30 },
      4: { cellWidth: 10, halign: 'center' },
      5: { cellWidth: 14, halign: 'right' },
      6: { cellWidth: 10, halign: 'center' },
      7: { cellWidth: 16, halign: 'right' },
      8: { cellWidth: 18, halign: 'right' },
      9: { cellWidth: 24, halign: 'right' },
      10: { cellWidth: 16, halign: 'right' },
      11: { cellWidth: 16, halign: 'right' },
      12: { cellWidth: 16, halign: 'right' },
      13: { cellWidth: 'auto' }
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
    margin: { top: 26, left: 10, right: 10, bottom: 12 }
  });

  const arrayBuffer = doc.output('arraybuffer');
  return Buffer.from(arrayBuffer);
};

module.exports = {
  buildRekapPembelianPdfBuffer
};
