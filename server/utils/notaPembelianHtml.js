const { formatDateId } = require('./dateUtils');
const { toNumber } = require('./numberFormat');

const normalizeDitanggung = (value) =>
  String(value || 'supplier').toLowerCase() === 'company' ? 'company' : 'supplier';

const parseOngkosExtra = (raw) => {
  if (!raw) return [];
  let parsed = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((row) => {
      const kind = String(row?.kind || '').trim();
      if (kind !== 'tonase' && kind !== 'non_tonase') return null;
      return {
        kind,
        harga: Number(row?.harga) || 0,
        keterangan: String(row?.keterangan || '').trim(),
        ditanggung: normalizeDitanggung(row?.ditanggung),
      };
    })
    .filter(Boolean);
};

const stringifyOngkosExtra = (raw) => {
  const rows = parseOngkosExtra(raw);
  return rows.length > 0 ? JSON.stringify(rows) : null;
};

const buildOngkosLines = (params) => {
  const modes = new Set(
    String(params.ongkos_mode || '')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean)
  );
  const fallback = normalizeDitanggung(params.ongkos_ditanggung);
  const ditanggungTonase = normalizeDitanggung(
    params.ongkos_ditanggung_tonase != null ? params.ongkos_ditanggung_tonase : fallback
  );
  const ditanggungNonTonase = normalizeDitanggung(
    params.ongkos_ditanggung_non_tonase != null ? params.ongkos_ditanggung_non_tonase : fallback
  );
  const lines = [];

  if (modes.has('tonase')) {
    const harga = Number(params.ongkos_harga_tonase) || 0;
    const berat = Number(params.total_berat) || 0;
    const total = berat * harga;
    const keterangan = String(params.ongkos_keterangan || '').trim();
    if (total > 0 || keterangan) {
      lines.push({
        label: keterangan.toUpperCase(),
        harga,
        total,
        ditanggung: ditanggungTonase
      });
    }
  }

  if (modes.has('non_tonase')) {
    const total = Number(params.ongkos_harga_non_tonase) || 0;
    const keterangan = String(params.ongkos_keterangan_non_tonase || '').trim();
    if (total > 0 || keterangan) {
      lines.push({
        label: keterangan.toUpperCase(),
        harga: null,
        total,
        ditanggung: ditanggungNonTonase
      });
    }
  }

  parseOngkosExtra(params.ongkos_extra).forEach((row) => {
    if (row.kind === 'tonase') {
      const berat = Number(params.total_berat) || 0;
      const total = berat * row.harga;
      if (total > 0 || row.keterangan) {
        lines.push({
          label: row.keterangan.toUpperCase(),
          harga: row.harga,
          total,
          ditanggung: row.ditanggung,
        });
      }
      return;
    }
    if (row.harga > 0 || row.keterangan) {
      lines.push({
        label: row.keterangan.toUpperCase(),
        harga: null,
        total: row.harga,
        ditanggung: row.ditanggung,
      });
    }
  });

  return lines;
};

const summarizeOngkosLines = (lines = []) => {
  let supplierTotal = 0;
  let companyTotal = 0;
  lines.forEach((line) => {
    const total = toNumber(line.total);
    if (normalizeDitanggung(line.ditanggung) === 'company') {
      companyTotal += total;
    } else {
      supplierTotal += total;
    }
  });
  return { supplierTotal, companyTotal, allTotal: supplierTotal + companyTotal };
};

/** Transfer = total barang - (DP - sisa DP) - ongkos supplier + ongkos perusahaan */
const calculateNotaTransfer = (totalAmount, dpAwal, sisaDp, ongkosLines = []) => {
  const { supplierTotal, companyTotal } = summarizeOngkosLines(ongkosLines);
  return toNumber(totalAmount) - (toNumber(dpAwal) - toNumber(sisaDp)) - supplierTotal + companyTotal;
};

const formatRupiah = (value) => `Rp ${Math.round(toNumber(value)).toLocaleString('id-ID')}`;

const formatSupplierReturnNotaName = (goodsName, jumlahKarung, returnReason) => {
  const name = String(goodsName || '').trim();
  const reason = String(returnReason || '').trim();
  const karung = Number(jumlahKarung) || 0;
  const detail = reason ? `${name} ${reason}` : name;
  const karungPart = karung > 0 ? `${karung} karung` : '';
  return `RETUR ${detail}${karungPart ? ` ${karungPart}` : ''}`.trim();
};

const formatSupplierReturnNotaNameHtml = (goodsName) => {
  const text = String(goodsName || '').trim();
  if (/^RETUR\b/i.test(text)) {
    return text.replace(/^RETUR\b/i, '<strong>RETUR</strong>');
  }
  return `<strong>RETUR</strong> ${text}`.trim();
};

const formatQty = (value) => {
  const n = toNumber(value);
  if (n === 0) return '';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
};

const buildNotaPembelianHtml = (data) => {
  const formattedDate = formatDateId(data.date);
  const dateForNo = formattedDate.replace(/\//g, '');
  const noNota = `${dateForNo}-${String(data.notaOrder || 1).padStart(2, '0')}`;

  const ongkosLines = data.ongkos_lines || [];
  const { supplierTotal, companyTotal } = summarizeOngkosLines(ongkosLines);
  const ongkosDeductible = ongkosLines.filter(
    (line) => normalizeDitanggung(line.ditanggung) !== 'company'
  );
  const ongkosCompany = ongkosLines.filter(
    (line) => normalizeDitanggung(line.ditanggung) === 'company'
  );
  const netJumlah = toNumber(data.total_amount) - supplierTotal + companyTotal;

  let regularRowNo = 0;
  const itemRowsHtml = data.items
    .map((item) => {
      if (item.is_supplier_return) {
        return `
      <tr class="supplier-return-row">
        <td class="col-no"></td>
        <td class="col-name">${formatSupplierReturnNotaNameHtml(item.goods_name)}</td>
        <td class="col-bal"></td>
        <td class="col-kg"></td>
        <td class="col-money"></td>
        <td class="col-pot"></td>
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
        <td class="col-money">${item.price ? formatRupiah(item.price) : ''}</td>
        <td class="col-pot">${item.potongan ? `${item.potongan}%` : ''}</td>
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
        <td class="col-money">${line.harga != null && line.harga > 0 ? line.harga.toLocaleString('id-ID') : ''}</td>
        <td class="col-pot"></td>
        <td class="col-money">-${formatRupiah(line.total)}</td>
      </tr>`
    ),
    ...ongkosCompany.map(
      (line) => `
      <tr class="ongkos-row ongkos-company-row">
        <td class="col-no"></td>
        <td class="col-name">${line.label ? `${line.label} (DITANGGUNG PERUSAHAAN)` : '(DITANGGUNG PERUSAHAAN)'}</td>
        <td class="col-bal"></td>
        <td class="col-kg"></td>
        <td class="col-money">${line.harga != null && line.harga > 0 ? line.harga.toLocaleString('id-ID') : ''}</td>
        <td class="col-pot"></td>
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
        <td class="col-money"></td>
        <td class="col-pot"></td>
        <td class="col-money"></td>
      </tr>`
    )
    .join('');

  const docTitle = String(data.title || 'NOTA PEMBELIAN').trim() || 'NOTA PEMBELIAN';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${docTitle}</title>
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
    .supplier-return-row td {
      font-weight: 700;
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
      ${String(data.supplier_name || '')
        .split(' ')
        .map((n) => n.toUpperCase())
        .join('<br />')}
      ${
        String(data.supplier_address || '').trim()
          ? `<br />${String(data.supplier_address).trim().toUpperCase()}`
          : ''
      }
    </div>
  </div>
  <div class="header">
    <h1>${docTitle}</h1>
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
        <th rowspan="2" class="col-name">Nama Barang</th>
        <th colspan="2">Volume</th>
        <th rowspan="2" class="col-money">Harga</th>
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
      ${ongkosRowsHtml}
      ${fillerRowsHtml}
      <tr class="summary-row">
        <td colspan="2">Jumlah</td>
        <td class="col-bal">${data.total_bal}</td>
        <td class="col-kg">${formatQty(data.total_kg)}</td>
        <td></td>
        <td class="col-pot"></td>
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

module.exports = {
  buildOngkosLines,
  parseOngkosExtra,
  stringifyOngkosExtra,
  summarizeOngkosLines,
  calculateNotaTransfer,
  buildNotaPembelianHtml,
  formatSupplierReturnNotaName
};
