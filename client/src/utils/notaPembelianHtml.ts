import { toNumber } from './numberFormat';
import { formatDateDisplayId } from './dateUtils';

export interface NotaItemRow {
  goods_name: string;
  bal: number;
  kg: number;
  potongan: number;
  price: number;
  total: number;
  /** Baris retur ke supplier: tanpa nomor/volume/harga, jumlah "-" */
  is_supplier_return?: boolean;
}

export const formatSupplierReturnNotaName = (
  goodsName: string,
  jumlahKarung: number,
  returnReason?: string,
): string => {
  const name = String(goodsName || '').trim();
  const reason = String(returnReason || '').trim();
  const karung = Number(jumlahKarung) || 0;
  const detail = reason ? `${name} ${reason}` : name;
  const karungPart = karung > 0 ? `${karung} karung` : '';
  return `RETUR ${detail}${karungPart ? ` ${karungPart}` : ''}`.trim();
};

export interface NotaOngkosLine {
  label: string;
  harga: number | null;
  total: number;
  ditanggung?: 'supplier' | 'company';
}

export interface NotaPembelianData {
  supplier_name: string;
  supplier_address?: string;
  date: string;
  notaOrder: number;
  items: NotaItemRow[];
  total_bal: number;
  total_kg: number;
  total_amount: number;
  ongkos_lines: NotaOngkosLine[];
  dp_awal: number;
  sisa_dp: number;
  final_payment: number;
  ongkos_ditanggung?: 'supplier' | 'company';
}

export const buildOngkosLines = (params: {
  ongkos_mode?: string;
  ongkos_harga_tonase?: number;
  ongkos_harga_non_tonase?: number;
  ongkos_keterangan?: string;
  ongkos_keterangan_non_tonase?: string;
  total_berat?: number;
  ongkos_ditanggung?: 'supplier' | 'company';
}): NotaOngkosLine[] => {
  const modes = new Set(
    String(params.ongkos_mode || '')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean)
  );
  const ditanggung =
    String(params.ongkos_ditanggung || 'supplier').toLowerCase() === 'company'
      ? 'company'
      : 'supplier';
  const lines: NotaOngkosLine[] = [];

  if (modes.has('tonase')) {
    const harga = Number(params.ongkos_harga_tonase) || 0;
    const berat = Number(params.total_berat) || 0;
    const total = berat * harga;
    const keterangan = String(params.ongkos_keterangan || '').trim();
    if (total > 0 || keterangan) {
      lines.push({
        label: `ONGKOS ${keterangan.toUpperCase()}`.trim(),
        harga,
        total,
        ditanggung,
      });
    }
  }

  if (modes.has('non_tonase')) {
    const total = Number(params.ongkos_harga_non_tonase) || 0;
    const keterangan = String(params.ongkos_keterangan_non_tonase || '').trim();
    if (total > 0 || keterangan) {
      lines.push({
        label: `ONGKOS ${keterangan.toUpperCase()}`.trim(),
        harga: null,
        total,
        ditanggung,
      });
    }
  }

  return lines;
};

const formatRupiah = (value: number) => `Rp ${Math.round(value).toLocaleString('id-ID')}`;

export const buildNotaPembelianHtml = (data: NotaPembelianData) => {
  const formattedDate = formatDateDisplayId(data.date);
  const dateForNo = formattedDate.replace(/\//g, '');
  const noNota = `${dateForNo}-${String(data.notaOrder || 1).padStart(2, '0')}`;

  const ongkosDeductible = data.ongkos_lines.filter(
    (line) => (line.ditanggung || data.ongkos_ditanggung || 'supplier') !== 'company'
  );
  const ongkosCompany = data.ongkos_lines.filter(
    (line) => (line.ditanggung || data.ongkos_ditanggung || 'supplier') === 'company'
  );
  const ongkosTotal = ongkosDeductible.reduce((sum, line) => sum + toNumber(line.total), 0);
  const ongkosCompanyTotal = ongkosCompany.reduce((sum, line) => sum + toNumber(line.total), 0);
  const netJumlah = toNumber(data.total_amount) - ongkosTotal;

  const formatQty = (value: number) => {
    const n = toNumber(value);
    if (n === 0) return '';
    return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
  };

  let regularRowNo = 0;
  const itemRowsHtml = data.items
    .map((item) => {
      if (item.is_supplier_return) {
        return `
      <tr class="supplier-return-row">
        <td class="col-no"></td>
        <td class="col-name">${item.goods_name}</td>
        <td class="col-bal"></td>
        <td class="col-kg"></td>
        <td class="col-pot"></td>
        <td class="col-money"></td>
        <td class="col-money">-</td>
      </tr>`;
      }
      regularRowNo += 1;
      return `
      <tr>
        <td class="col-no">${regularRowNo}</td>
        <td class="col-name">${item.goods_name}</td>
        <td class="col-bal">${item.bal || ''}</td>
        <td class="col-kg">${formatQty(item.kg)}</td>
        <td class="col-pot">${item.potongan ? `${item.potongan}%` : ''}</td>
        <td class="col-money">${item.price ? formatRupiah(item.price) : ''}</td>
        <td class="col-money">${item.total ? formatRupiah(item.total) : ''}</td>
      </tr>`;
    })
    .join('');

  const ongkosRowsHtml = [
    ...ongkosDeductible.map(
      (line) => `
      <tr class="ongkos-row">
        <td class="col-no"></td>
        <td class="col-name">${line.label}</td>
        <td class="col-bal"></td>
        <td class="col-kg"></td>
        <td class="col-pot"></td>
        <td class="col-money">${line.harga != null && line.harga > 0 ? line.harga.toLocaleString('id-ID') : ''}</td>
        <td class="col-money">-${formatRupiah(line.total)}</td>
      </tr>`
    ),
    ...ongkosCompany.map(
      (line) => `
      <tr class="ongkos-row ongkos-company-row">
        <td class="col-no"></td>
        <td class="col-name">${line.label} (DITANGGUNG PERUSAHAAN)</td>
        <td class="col-bal"></td>
        <td class="col-kg"></td>
        <td class="col-pot"></td>
        <td class="col-money">${line.harga != null && line.harga > 0 ? line.harga.toLocaleString('id-ID') : ''}</td>
        <td class="col-money">${formatRupiah(line.total)}</td>
      </tr>`
    ),
  ].join('');

  const usedRows = data.items.length + ongkosDeductible.length + ongkosCompany.length;
  const minBodyRows = 10;
  const fillerCount = Math.max(0, minBodyRows - usedRows);
  const fillerRowsHtml = Array.from({ length: fillerCount })
    .map(
      () => `
      <tr class="filler-row">
        <td class="col-no"></td>
        <td class="col-name"></td>
        <td class="col-bal"></td>
        <td class="col-kg"></td>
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
  <title>NOTA PEMBELIAN</title>
  <style>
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
      font-size: 13px;
    }
    table.nota-table th,
    table.nota-table td {
      border: 1px solid #000;
      padding: 4px 6px;
      vertical-align: middle;
    }
    table.nota-table .col-no,
    table.nota-table .col-bal,
    table.nota-table .col-kg,
    table.nota-table .col-pot {
      padding: 4px 2px;
    }
    table.nota-table thead th {
      background: #c6e0b4;
      color: #000;
      font-weight: 700;
      text-align: center;
    }
    col.c-no { width: 3%; }
    col.c-name { width: 40%; }
    col.c-bal { width: 4%; }
    col.c-kg { width: 7%; }
    col.c-pot { width: 4%; }
    col.c-harga { width: 19%; }
    col.c-jumlah { width: 23%; }
    .col-no { text-align: center; }
    .col-name { text-align: left; }
    .col-bal, .col-kg, .col-pot { text-align: center; font-size: 12px; }
    .col-money { text-align: right; white-space: nowrap; }
    .summary-row td {
      font-weight: 700;
      background: #fff;
    }
    .ongkos-row td {
      color: #c00000;
      font-weight: 600;
    }
    .filler-row td {
      height: 22px;
    }
    .footer-wrap {
      display: flex;
      justify-content: space-between;
      margin-top: 18px;
      align-items: flex-start;
    }
    .footer-left {
      width: 42%;
      font-size: 13px;
      line-height: 1.6;
    }
    .footer-right {
      width: 42%;
      font-size: 13px;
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
      width: 45%;
      font-weight: 600;
    }
    .pay-table .value {
      text-align: right;
      font-weight: 600;
    }
    .pay-highlight {
      background: #f4b084;
    }
  </style>
</head>
<body>
  <div class="top-meta">
    <div></div>
    <div class="recipient">
      <strong>Kepada Yth.</strong><br />
      ${data.supplier_name.split(' ').map((n) => n.toUpperCase()).join('<br />')}
      ${
        String(data.supplier_address || '').trim()
          ? `<br />${String(data.supplier_address).trim().toUpperCase()}`
          : ''
      }
    </div>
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
      <col class="c-pot" />
      <col class="c-harga" />
      <col class="c-jumlah" />
    </colgroup>
    <thead>
      <tr>
        <th rowspan="2" class="col-no">NO</th>
        <th rowspan="2" class="col-name">Nama Barang</th>
        <th colspan="2">Volume</th>
        <th rowspan="2" class="col-pot">Pot %</th>
        <th rowspan="2" class="col-money">Harga</th>
        <th rowspan="2" class="col-money">Jumlah</th>
      </tr>
      <tr>
        <th class="col-bal">Bal</th>
        <th class="col-kg">Kg</th>
      </tr>
    </thead>
    <tbody>
      ${itemRowsHtml}
      ${ongkosRowsHtml}
      ${fillerRowsHtml}
      <tr class="summary-row">
        <td colspan="2">Jumlah</td>
        <td class="col-bal">${data.total_bal}</td>
        <td class="col-kg">${formatQty(data.total_kg)}</td>
        <td class="col-pot"></td>
        <td></td>
        <td class="col-money">${formatRupiah(netJumlah)}</td>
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
          <td class="value">${formatRupiah(data.dp_awal)}</td>
        </tr>
        <tr class="pay-highlight">
          <td class="label">Jumlah Transfer</td>
          <td class="value">${formatRupiah(data.final_payment)}</td>
        </tr>
        <tr>
          <td class="label">Sisa DP</td>
          <td class="value">${formatRupiah(data.sisa_dp)}</td>
        </tr>
      </table>
    </div>
  </div>
</body>
</html>`;
};
