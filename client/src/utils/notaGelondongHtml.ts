import { formatDateDisplayId } from './dateUtils';
import { toNumber } from './numberFormat';

export const GELONDONG_MILLED_WAREHOUSE_CODE = 'DW';

export interface NotaGelondongItem {
  goods_name: string;
  bal: number;
  kg: number;
  price: number;
  total: number;
  potongan?: number;
  information?: string;
}

export interface NotaSupplierGelasData {
  supplier_name: string;
  supplier_address?: string;
  date: string;
  notaOrder?: number;
  jasa_giling_name?: string;
  items: NotaGelondongItem[];
  total_bal: number;
  total_kg: number;
  total_amount: number;
  dp_awal?: number;
  sisa_dp?: number;
  final_payment?: number;
}

export interface NotaJasaGilingData {
  jasa_giling_name: string;
  jasa_address?: string;
  date: string;
  notaOrder?: number;
  supplier_gelas_name?: string;
  items: NotaGelondongItem[];
  total_bal: number;
  total_kg: number;
  total_amount: number;
  milled_goods_name?: string;
  milled_code?: string;
  milled_weight?: number;
  dp_awal?: number;
  sisa_dp?: number;
  final_payment?: number;
}

const formatRupiah = (value: number) => `Rp ${Math.round(toNumber(value)).toLocaleString('id-ID')}`;

const formatQty = (value: number) => {
  const n = toNumber(value);
  if (n === 0) return '';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
};

const sharedStyles = `
  * { box-sizing: border-box; }
  body {
    font-family: Calibri, Arial, sans-serif;
    margin: 0;
    padding: 24px;
    color: #000;
    background: #fff;
  }
  .top-meta {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 8px;
  }
  .meta-left {
    font-size: 13px;
    line-height: 1.45;
  }
  .recipient {
    text-align: right;
    font-size: 14px;
    line-height: 1.4;
  }
  .header {
    text-align: center;
    margin: 4px 0 10px;
  }
  .header h1 {
    margin: 0;
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 0.5px;
  }
  .header .no-nota {
    margin-top: 4px;
    font-size: 13px;
  }
  .date-line {
    text-align: right;
    font-size: 14px;
    margin-bottom: 6px;
  }
  table.nota-table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  table.nota-table th,
  table.nota-table td {
    border: 1px solid #000;
    padding: 4px 6px;
    font-size: 13px;
    vertical-align: middle;
  }
  table.nota-table thead th {
    text-align: center;
    font-weight: 700;
    background: #fff;
  }
  .c-no { width: 40px; }
  .c-name { width: auto; }
  .c-bal { width: 70px; }
  .c-kg { width: 90px; }
  .c-harga { width: 110px; }
  .c-pot { width: 70px; }
  .c-jumlah { width: 130px; }
  .col-no { text-align: center; }
  .col-name { text-align: left; }
  .col-bal, .col-kg { text-align: center; }
  .col-pot { text-align: center; }
  .col-money { text-align: right; white-space: nowrap; }
  .summary-row td {
    font-weight: 700;
    background: #fff;
  }
  .filler-row td { height: 22px; }
  .footer-wrap {
    display: flex;
    justify-content: space-between;
    margin-top: 18px;
    align-items: flex-start;
  }
  .footer-left, .footer-right {
    width: 42%;
    font-size: 13px;
    line-height: 1.6;
  }
  .pay-table {
    width: 100%;
    border-collapse: collapse;
    margin-left: auto;
  }
  .pay-table td {
    border: 1px solid #000;
    padding: 6px 8px;
  }
  .pay-table .label {
    width: 50%;
    font-weight: 600;
  }
  .pay-table .value {
    text-align: right;
    font-weight: 600;
  }
  .pay-highlight { background: #f4b084; }
  .note-line {
    margin-top: 10px;
    font-size: 12px;
    color: #333;
  }
`;

const buildItemRows = (items: NotaGelondongItem[], withPotongan = false) =>
  items
    .map(
      (item, index) => `
      <tr>
        <td class="col-no">${index + 1}</td>
        <td class="col-name">${item.goods_name}${
          item.information ? `<div style="font-size:11px;color:#444">${item.information}</div>` : ''
        }</td>
        <td class="col-bal">${item.bal || ''}</td>
        <td class="col-kg">${formatQty(item.kg)}</td>
        <td class="col-money">${item.price ? formatRupiah(item.price) : ''}</td>
        ${withPotongan ? `<td class="col-pot">${item.potongan ? `${item.potongan}%` : ''}</td>` : ''}
        <td class="col-money">${item.total ? formatRupiah(item.total) : ''}</td>
      </tr>`
    )
    .join('');

const buildFillerRows = (usedRows: number, minRows = 8, extraCols = 0) => {
  const count = Math.max(0, minRows - usedRows);
  const extra = extraCols > 0 ? '<td class="col-pot"></td>' : '';
  return Array.from({ length: count })
    .map(
      () => `
      <tr class="filler-row">
        <td class="col-no"></td>
        <td class="col-name"></td>
        <td class="col-bal"></td>
        <td class="col-kg"></td>
        <td class="col-money"></td>
        ${extra}
        <td class="col-money"></td>
      </tr>`
    )
    .join('');
};

const recipientBlock = (name: string, address?: string) => `
  <div class="recipient">
    <strong>Kepada Yth.</strong><br />
    ${String(name || '')
      .split(' ')
      .map((n) => n.toUpperCase())
      .join('<br />')}
    ${
      String(address || '').trim()
        ? `<br />${String(address).trim().toUpperCase()}`
        : ''
    }
  </div>`;

/** Nota pembelian gelondong dari supplier gelas */
export const buildNotaSupplierGelasHtml = (data: NotaSupplierGelasData) => {
  const formattedDate = formatDateDisplayId(data.date);
  const dateForNo = formattedDate.replace(/\//g, '');
  const noNota = `${dateForNo}-${String(data.notaOrder || 1).padStart(2, '0')}`;
  const itemRowsHtml = buildItemRows(data.items, true);
  const fillerRowsHtml = buildFillerRows(data.items.length, 8, 1);
  const dpAwal = toNumber(data.dp_awal);
  const sisaDp = toNumber(data.sisa_dp);
  const finalPayment =
    data.final_payment != null
      ? toNumber(data.final_payment)
      : toNumber(data.total_amount) - (dpAwal - sisaDp);

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>NOTA PEMBELIAN</title>
  <style>${sharedStyles}</style>
</head>
<body>
  <div class="top-meta">
    <div class="meta-left"></div>
    ${recipientBlock(data.supplier_name, data.supplier_address)}
  </div>
  <div class="header">
    <h1>NOTA PEMBELIAN</h1>
    <div class="no-nota">No.${noNota}</div>
  </div>
  <div class="date-line">${formattedDate}</div>
  <table class="nota-table">
    <colgroup>
      <col class="c-no" />
      <col class="c-name" />
      <col class="c-bal" />
      <col class="c-kg" />
      <col class="c-harga" />
      <col class="c-pot" />
      <col class="c-jumlah" />
    </colgroup>
    <thead>
      <tr>
        <th rowspan="2" class="col-no">NO</th>
        <th rowspan="2" class="col-name">Nama Barang (Gelondong)</th>
        <th colspan="2">Volume</th>
        <th rowspan="2" class="col-money">Harga/kg</th>
        <th rowspan="2" class="col-pot">Pot %</th>
        <th rowspan="2" class="col-money">Jumlah</th>
      </tr>
      <tr>
        <th class="col-bal">Bal</th>
        <th class="col-kg">Kg</th>
      </tr>
    </thead>
    <tbody>
      ${itemRowsHtml}
      ${fillerRowsHtml}
      <tr class="summary-row">
        <td colspan="2">Jumlah</td>
        <td class="col-bal">${data.total_bal || ''}</td>
        <td class="col-kg">${formatQty(data.total_kg)}</td>
        <td></td>
        <td class="col-pot"></td>
        <td class="col-money">${formatRupiah(data.total_amount)}</td>
      </tr>
    </tbody>
  </table>
  <div class="footer-wrap">
    <div class="footer-left">
      <strong>Yang Menerima</strong><br />
      Bagian Pembelian<br /><br /><br />
      (_________________)
    </div>
    <div class="footer-right">
      <table class="pay-table">
        <tr>
          <td class="label">DP</td>
          <td class="value">${formatRupiah(dpAwal)}</td>
        </tr>
        <tr class="pay-highlight">
          <td class="label">Jumlah Transfer</td>
          <td class="value">${formatRupiah(finalPayment)}</td>
        </tr>
        <tr>
          <td class="label">Sisa DP</td>
          <td class="value">${formatRupiah(sisaDp)}</td>
        </tr>
      </table>
      <div class="note-line">Nota pembelian gelondong (barang belum digiling).</div>
    </div>
  </div>
</body>
</html>`;
};

/** Nota ongkos / jasa giling */
export const buildNotaJasaGilingHtml = (data: NotaJasaGilingData) => {
  const formattedDate = formatDateDisplayId(data.date);
  const dateForNo = formattedDate.replace(/\//g, '');
  const noNota = `JG-${dateForNo}-${String(data.notaOrder || 1).padStart(2, '0')}`;
  const itemRowsHtml = buildItemRows(data.items, false);
  const fillerRowsHtml = buildFillerRows(data.items.length, 8, 0);
  const dpAwal = toNumber(data.dp_awal);
  const sisaDp = toNumber(data.sisa_dp);
  const finalPayment =
    data.final_payment != null
      ? toNumber(data.final_payment)
      : toNumber(data.total_amount) - (dpAwal - sisaDp);

  const millNote =
    data.milled_goods_name || data.milled_code
      ? `<div class="note-line">Hasil giling: <strong>${
          data.milled_goods_name || '-'
        }</strong>${data.milled_code ? ` · Kode gudang <strong>${GELONDONG_MILLED_WAREHOUSE_CODE}</strong>` : ''}${
          data.milled_weight ? ` · ${formatQty(data.milled_weight)} kg` : ''
        }</div>`
      : '<div class="note-line">Nota pembelian jasa giling gelondong.</div>';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>NOTA PEMBELIAN</title>
  <style>${sharedStyles}</style>
</head>
<body>
  <div class="top-meta">
    <div class="meta-left"></div>
    ${recipientBlock(data.jasa_giling_name, data.jasa_address)}
  </div>
  <div class="header">
    <h1>NOTA PEMBELIAN</h1>
    <div class="no-nota">No.${noNota}</div>
  </div>
  <div class="date-line">${formattedDate}</div>
  <table class="nota-table">
    <colgroup>
      <col class="c-no" />
      <col class="c-name" />
      <col class="c-bal" />
      <col class="c-kg" />
      <col class="c-harga" />
      <col class="c-jumlah" />
    </colgroup>
    <thead>
      <tr>
        <th rowspan="2" class="col-no">NO</th>
        <th rowspan="2" class="col-name">Jenis Gelondong</th>
        <th colspan="2">Volume</th>
        <th rowspan="2" class="col-money">Ongkos/kg</th>
        <th rowspan="2" class="col-money">Jumlah</th>
      </tr>
      <tr>
        <th class="col-bal">Bal</th>
        <th class="col-kg">Kg</th>
      </tr>
    </thead>
    <tbody>
      ${itemRowsHtml}
      ${fillerRowsHtml}
      <tr class="summary-row">
        <td colspan="2">Jumlah</td>
        <td class="col-bal">${data.total_bal || ''}</td>
        <td class="col-kg">${formatQty(data.total_kg)}</td>
        <td></td>
        <td class="col-money">${formatRupiah(data.total_amount)}</td>
      </tr>
    </tbody>
  </table>
  <div class="footer-wrap">
    <div class="footer-left">
      <strong>Yang Menyerahkan</strong><br />
      CV. Flamboyant Plastik<br /><br /><br />
      (_________________)
    </div>
    <div class="footer-right">
      <table class="pay-table">
        <tr>
          <td class="label">DP</td>
          <td class="value">${formatRupiah(dpAwal)}</td>
        </tr>
        <tr class="pay-highlight">
          <td class="label">Jumlah Transfer</td>
          <td class="value">${formatRupiah(finalPayment)}</td>
        </tr>
        <tr>
          <td class="label">Sisa DP</td>
          <td class="value">${formatRupiah(sisaDp)}</td>
        </tr>
      </table>
      ${millNote}
    </div>
  </div>
</body>
</html>`;
};
