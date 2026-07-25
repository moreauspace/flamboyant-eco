import { formatDateDisplayId } from './dateUtils';

export interface InvoicePenjualanItem {
  product_name: string;
  volume_kg: number;
  pot?: number | string | null;
  harga: number;
  jumlah?: number;
}

export interface InvoicePenjualanData {
  notaNo: string;
  customerName: string;
  customerAddress?: string;
  date: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  companyName?: string;
  items: InvoicePenjualanItem[];
  ppnRate?: number;
}

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const toNumber = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const formatQty = (value: number) => {
  const n = toNumber(value);
  if (n === 0) return '';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
};

const formatMoneyPlain = (value: number) =>
  Math.round(toNumber(value)).toLocaleString('id-ID');

export const formatInvoiceLongDateId = (dateStr: string) => {
  const raw = String(dateStr || '').trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    return formatDateDisplayId(dateStr);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return `${day} ${MONTHS_ID[month - 1] || ''} ${year}`.trim();
};

export const buildInvoicePenjualanHtml = (data: InvoicePenjualanData) => {
  const companyName = data.companyName || 'CV. FLAMBOYANT SEJAHTERA PLASTIK';
  const ppnRate = data.ppnRate != null ? Number(data.ppnRate) : 0.11;
  const dateDisplay = formatDateDisplayId(data.date);
  const longDate = formatInvoiceLongDateId(data.date);
  const address = String(data.customerAddress || '').trim();
  const addressLine = address
    ? address.toLowerCase().startsWith('di ')
      ? address
      : `di ${address}`
    : '';

  const normalizedItems = data.items.map((item) => {
    const volume = toNumber(item.volume_kg);
    const harga = toNumber(item.harga);
    const jumlah = item.jumlah != null ? toNumber(item.jumlah) : volume * harga;
    const pot = item.pot != null && item.pot !== '' ? item.pot : '';
    return {
      product_name: String(item.product_name || '').trim() || '-',
      volume,
      harga,
      jumlah,
      pot,
    };
  });

  const totalVolume = normalizedItems.reduce((sum, item) => sum + item.volume, 0);
  const subtotal = normalizedItems.reduce((sum, item) => sum + item.jumlah, 0);
  const ppn = Math.round(subtotal * ppnRate);
  const grandTotal = subtotal + ppn;

  const itemRows = normalizedItems
    .map(
      (item, index) => `
      <tr>
        <td class="col-no">${index + 1}</td>
        <td class="col-name">${item.product_name}</td>
        <td class="col-num">${formatQty(item.volume)}</td>
        <td class="col-pot">${item.pot !== '' ? item.pot : ''}</td>
        <td class="col-money">${formatMoneyPlain(item.harga)}</td>
        <td class="col-money">${formatMoneyPlain(item.jumlah)}</td>
      </tr>`
    )
    .join('');

  const fillerCount = 2;
  const fillerRows = Array.from({ length: fillerCount })
    .map(
      () => `
      <tr class="filler-row">
        <td class="col-no"></td>
        <td class="col-name"></td>
        <td class="col-num"></td>
        <td class="col-pot"></td>
        <td class="col-money"></td>
        <td class="col-money"></td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>INVOICE</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: "Times New Roman", Times, serif;
      margin: 0;
      padding: 16px 20px;
      color: #111;
      background: #fff;
    }
    .top-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 4px;
    }
    .company-name {
      color: #7a8da1;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.2px;
      max-width: 42%;
      line-height: 1.25;
    }
    .title-block {
      text-align: center;
      flex: 1;
    }
    .title-block h1 {
      margin: 0;
      font-size: 24px;
      font-weight: 700;
      letter-spacing: 1px;
      line-height: 1.1;
    }
    .title-block .no-invoice {
      margin-top: 2px;
      font-size: 13px;
      font-weight: 600;
    }
    .recipient {
      text-align: right;
      font-size: 13px;
      line-height: 1.3;
      min-width: 160px;
    }
    .intro {
      margin: 8px 0 6px;
      font-size: 13px;
    }
    table.invoice-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 12px;
    }
    table.invoice-table th,
    table.invoice-table td {
      border: 1px solid #111;
      padding: 3px 4px;
      vertical-align: middle;
      line-height: 1.25;
    }
    table.invoice-table thead th {
      background: #d9e2f3;
      font-weight: 700;
      text-align: center;
      padding: 4px 4px;
      color: #000;
    }
    .c-no { width: 8%; }
    .c-name { width: 34%; }
    .c-vol { width: 14%; }
    .c-pot { width: 8%; }
    .c-harga { width: 16%; }
    .c-jumlah { width: 20%; }
    .col-no,
    .col-pot,
    .col-num,
    .col-money {
      text-align: center;
    }
    .col-name { text-align: left; }
    .filler-row td { height: 16px; }
    .summary-row td { font-weight: 700; }
    .grand-row td {
      background: #d9e2f3;
      font-weight: 700;
      color: #000;
    }
    .grand-row .grand-label {
      text-align: center;
      letter-spacing: 1px;
    }
    .footer-wrap {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      margin-top: 12px;
    }
    .footer-left {
      width: 48%;
      font-size: 13px;
      line-height: 1.4;
    }
    .footer-right {
      width: 42%;
      text-align: center;
      font-size: 13px;
      line-height: 1.35;
    }
    .sign-space {
      height: 42px;
    }
  </style>
</head>
<body>
  <div class="top-row">
    <div class="company-name">${companyName}</div>
    <div class="title-block">
      <h1>INVOICE</h1>
      <div class="no-invoice">NO : ${data.notaNo}</div>
    </div>
    <div class="recipient">
      <div>Kepada</div>
      <div><strong>${String(data.customerName || '').toUpperCase()}</strong></div>
      ${addressLine ? `<div>${addressLine}</div>` : ''}
    </div>
  </div>

  <div class="intro">Dengan ini kami tagihkan barang-barang, sebagai berikut :</div>

  <table class="invoice-table">
    <colgroup>
      <col class="c-no" />
      <col class="c-name" />
      <col class="c-vol" />
      <col class="c-pot" />
      <col class="c-harga" />
      <col class="c-jumlah" />
    </colgroup>
    <thead>
      <tr>
        <th>No. Urut</th>
        <th>Nama Barang</th>
        <th>Volume (Kg)</th>
        <th>Pot</th>
        <th>Harga</th>
        <th>Jumlah</th>
      </tr>
    </thead>
    <tbody>
      ${itemRows}
      ${fillerRows}
      <tr class="summary-row">
        <td></td>
        <td>Jumlah</td>
        <td class="col-num">${formatQty(totalVolume)}</td>
        <td></td>
        <td></td>
        <td class="col-money">${formatMoneyPlain(subtotal)}</td>
      </tr>
      <tr class="summary-row">
        <td></td>
        <td>PPN ${Math.round(ppnRate * 100)}%</td>
        <td></td>
        <td></td>
        <td></td>
        <td class="col-money">${formatMoneyPlain(ppn)}</td>
      </tr>
      <tr class="grand-row">
        <td colspan="5" class="grand-label">JUMLAH</td>
        <td class="col-money">${formatMoneyPlain(grandTotal)}</td>
      </tr>
    </tbody>
  </table>

  <div class="footer-wrap">
    <div class="footer-left">
      <div>Pembayaran Mohon Ditransfer ke :</div>
      <div>${String(data.bankName || '-').toUpperCase()}</div>
      <div>Norek. ${data.accountNumber || '-'}</div>
      <div>Atas Nama ${String(data.accountName || '-').toUpperCase()}</div>
    </div>
    <div class="footer-right">
      <div>Surakarta, ${longDate || dateDisplay}</div>
      <div>Hormat Kami,</div>
      <div class="sign-space"></div>
      <div><strong>${companyName}</strong></div>
    </div>
  </div>
</body>
</html>`;
};
