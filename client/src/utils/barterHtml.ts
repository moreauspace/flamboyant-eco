export interface BarterHtmlItem {
  product_name: string;
  weight: number;
  quantity?: number;
  price: number;
  line_total: number;
}

export interface BarterHtmlData {
  barter_code: string;
  customer_name: string;
  customer_address?: string;
  barter_date: string;
  account_name: string;
  notes?: string;
  total_nilai_keluar: number;
  total_nilai_masuk: number;
  selisih: number;
  settlement_direction: string;
  items_out: BarterHtmlItem[];
  items_in: BarterHtmlItem[];
}

const formatMoney = (n: number) =>
  new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Math.round(n || 0));

const formatQty = (n: number) =>
  new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 }).format(n || 0);

const formatDateId = (dateStr: string) => {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
};

const settlementText = (direction: string, selisih: number) => {
  if (direction === 'customer_pays' || selisih > 0) {
    return `Customer membayar selisih Rp ${formatMoney(Math.abs(selisih))}`;
  }
  if (direction === 'we_pay' || selisih < 0) {
    return `Kami membayar selisih Rp ${formatMoney(Math.abs(selisih))}`;
  }
  return 'Nilai seimbang — tanpa transfer';
};

const rowsHtml = (items: BarterHtmlItem[]) =>
  items
    .map(
      (it, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td>${it.product_name || '-'}</td>
      <td class="num">${formatQty(it.weight)}</td>
      <td class="num">${formatMoney(it.price)}</td>
      <td class="num">${formatMoney(it.line_total)}</td>
    </tr>`
    )
    .join('');

export const buildBarterHtml = (data: BarterHtmlData): string => {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>${data.barter_code}</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #111; margin: 24px; font-size: 13px; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    .meta { margin-bottom: 16px; color: #333; }
    .meta div { margin: 2px 0; }
    h2 { font-size: 14px; margin: 18px 0 8px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
    th, td { border: 1px solid #333; padding: 6px 8px; }
    th { background: #eef2f7; text-align: left; }
    td.num, th.num { text-align: right; }
    .summary { margin-top: 16px; border: 1px solid #333; padding: 10px 12px; }
    .summary strong { display: inline-block; min-width: 140px; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  <h1>BUKTI BARTER</h1>
  <div class="meta">
    <div><strong>Kode:</strong> ${data.barter_code}</div>
    <div><strong>Tanggal:</strong> ${formatDateId(data.barter_date)}</div>
    <div><strong>Customer:</strong> ${data.customer_name}</div>
    ${data.customer_address ? `<div><strong>Alamat:</strong> ${data.customer_address}</div>` : ''}
    <div><strong>Akun:</strong> ${data.account_name}</div>
    ${data.notes ? `<div><strong>Keterangan:</strong> ${data.notes}</div>` : ''}
  </div>

  <h2>Barang Keluar</h2>
  <table>
    <thead>
      <tr>
        <th style="width:40px">No</th>
        <th>Nama Barang</th>
        <th class="num">Berat (kg)</th>
        <th class="num">Harga</th>
        <th class="num">Jumlah</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml(data.items_out)}
      <tr>
        <td colspan="4"><strong>Total keluar</strong></td>
        <td class="num"><strong>${formatMoney(data.total_nilai_keluar)}</strong></td>
      </tr>
    </tbody>
  </table>

  <h2>Barang Masuk</h2>
  <table>
    <thead>
      <tr>
        <th style="width:40px">No</th>
        <th>Nama Barang</th>
        <th class="num">Berat (kg)</th>
        <th class="num">Harga</th>
        <th class="num">Jumlah</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml(data.items_in)}
      <tr>
        <td colspan="4"><strong>Total masuk</strong></td>
        <td class="num"><strong>${formatMoney(data.total_nilai_masuk)}</strong></td>
      </tr>
    </tbody>
  </table>

  <div class="summary">
    <div><strong>Selisih</strong> Rp ${formatMoney(Math.abs(data.selisih))}</div>
    <div>${settlementText(data.settlement_direction, data.selisih)}</div>
  </div>
</body>
</html>`;
};
