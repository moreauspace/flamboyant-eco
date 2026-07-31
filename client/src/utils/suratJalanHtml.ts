export type SuratJalanItem = {
  product_name?: string;
  quantity?: number | string;
  weight?: number | string;
  speleng?: number | string;
  information?: string;
};

export type SuratJalanPrintParams = {
  suratJalanNo: string;
  tanggalDisplay: string;
  customerName: string;
  customerAddress?: string;
  accountName?: string;
  jenisKendaraan?: string;
  platNomor?: string;
  items: SuratJalanItem[];
  origin?: string;
  /** Jumlah kopi per lembar A4. Default 1 (sisa kertas kosong). */
  copiesPerPage?: 1 | 2 | 3;
};

/**
 * Nama customer di surat jalan bisa disederhanakan.
 * Contoh: NASO SUPER / NASO 1 / NASO 2 / NASO KALIMANTAN 2 → "NASO"
 */
export const formatCustomerNameForSuratJalan = (name: string): string => {
  const raw = String(name || '').trim();
  if (!raw) return raw;
  const upper = raw.toUpperCase().replace(/\s+/g, ' ');
  if (upper === 'NASO' || upper.startsWith('NASO ')) {
    return 'NASO';
  }
  return raw;
};

const getTonase = (weight?: number | string, speleng?: number | string) =>
  (parseFloat(String(weight ?? 0)) || 0) + (parseFloat(String(speleng ?? 0)) || 0);

const LAYOUT_THIRD = {
  // Ukuran ~1/3 A4; jika copies=1, sisa kertas dibiarkan kosong
  halfHeightMm: 95,
  padding: '2.5mm 5mm 3.5mm',
  logoPx: 36,
  companyFs: 14,
  titleFs: 13,
  metaFs: 11,
  tableFs: 11,
  tablePad: '2px 4px',
  sigFs: 11,
  sigSpace: 12,
  sigHolder: 20,
  sigImgMaxH: 24,
  sigImgMaxW: 90,
} as const;

const LAYOUT = {
  1: LAYOUT_THIRD,
  2: {
    halfHeightMm: 144,
    padding: '5mm 7mm 4mm',
    logoPx: 54,
    companyFs: 18,
    titleFs: 17,
    metaFs: 13,
    tableFs: 13,
    tablePad: '4px 6px',
    sigFs: 12,
    sigSpace: 28,
    sigHolder: 34,
    sigImgMaxH: 38,
    sigImgMaxW: 130,
  },
  3: LAYOUT_THIRD,
} as const;

const buildCopyHtml = (params: SuratJalanPrintParams & { origin: string }) => {
  const {
    suratJalanNo,
    tanggalDisplay,
    customerName,
    customerAddress,
    accountName,
    jenisKendaraan,
    platNomor,
    items,
    origin,
  } = params;

  const displayCustomerName = formatCustomerNameForSuratJalan(customerName);

  const rowsHtml = items
    .map(
      (item, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>${item.product_name || '-'}</td>
        <td>${item.quantity || '0'}</td>
        <td>${getTonase(item.weight, item.speleng)}</td>
        <td>${item.information || '-'}</td>
      </tr>`
    )
    .join('');

  return `
    <div class="sj-half">
      <div class="header">
        <div class="logo-wrap">
          <img src="${origin}/images/company-logo.png" alt="Company Logo" />
          <div>
            <div class="company-name">CV. Flamboyant Plastik</div>
          </div>
        </div>
        <div class="right-info">
          <div class="meta-line">${tanggalDisplay}</div>
          <div class="meta-line">Kepada Yth.</div>
          <div class="meta-line customer-name">${displayCustomerName}</div>
          <div class="meta-line address">${customerAddress || '-'}</div>
        </div>
      </div>

      <div class="title">SURAT JALAN NO. ${suratJalanNo}</div>
      <div class="meta-line vehicle">
        Kami kirimkan barang barang tersebut di bawah ini dengan kendaraan ${jenisKendaraan || '-'} No. ${platNomor || '-'}
      </div>

      <table class="table">
        <thead>
          <tr>
            <th>No</th>
            <th>Nama Barang</th>
            <th>Jumlah Karung</th>
            <th>Total Berat</th>
            <th>Keterangan</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>

      <div class="signatures">
        <div class="sig-block">
          <div>Yang Menerima,</div>
          <div class="sig-space"></div>
          <div class="sig-name">(_____________________)</div>
        </div>
        <div class="sig-block">
          <div>Hormat kami,</div>
          <div class="signature-holder">
            <img class="signature-img" src="${origin}/images/company-signature.png" alt="Tanda Tangan" />
          </div>
          <div class="sig-name">(${accountName || '_____________________'})</div>
        </div>
      </div>
    </div>
  `;
};

/** Satu A4; copiesPerPage=1 (default) mencetak satu SJ, sisa kertas kosong */
export const buildSuratJalanHtml = (params: SuratJalanPrintParams): string => {
  const origin = params.origin || (typeof window !== 'undefined' ? window.location.origin : '');
  const copiesPerPage =
    params.copiesPerPage === 2 || params.copiesPerPage === 3 ? params.copiesPerPage : 1;
  const L = LAYOUT[copiesPerPage];
  const copy = buildCopyHtml({ ...params, origin });
  const copiesHtml = Array.from({ length: copiesPerPage }, () => copy).join('\n');

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Surat Jalan ${params.suratJalanNo}</title>
    <style>
      @page {
        size: A4 portrait;
        /* Cadangan margin printer fisik agar isi bawah tidak terpotong */
        margin: 4mm 4mm 5mm 4mm;
      }
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        width: 202mm;
        min-height: 288mm;
        color: #111;
        font-family: Arial, Helvetica, sans-serif;
        background: #fff;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .sj-page {
        width: 202mm;
        min-height: 288mm;
        height: 288mm;
        margin: 0;
        padding: 0;
        overflow: hidden;
        background: #fff;
      }
      .sj-half {
        width: 202mm;
        height: ${L.halfHeightMm}mm;
        max-height: ${L.halfHeightMm}mm;
        padding: ${L.padding};
        overflow: hidden;
        display: flex;
        flex-direction: column;
        position: relative;
        border-bottom: 1px dashed #999;
        background: #fff;
      }
      .sj-half:last-child {
        border-bottom: ${copiesPerPage === 1 ? '1px dashed #999' : 'none'};
      }
      .header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 6px;
        flex-shrink: 0;
      }
      .logo-wrap {
        display: flex;
        gap: 6px;
        align-items: center;
        min-width: 0;
      }
      .logo-wrap img {
        width: ${L.logoPx}px;
        height: ${L.logoPx}px;
        object-fit: contain;
        flex-shrink: 0;
      }
      .company-name {
        font-size: ${L.companyFs}px;
        font-weight: 700;
        line-height: 1.15;
      }
      .right-info {
        text-align: right;
        margin-left: auto;
        align-self: flex-start;
        min-width: 0;
        max-width: 55%;
        font-size: ${L.metaFs}px;
        line-height: 1.25;
      }
      .right-info .customer-name { font-weight: 700; }
      .right-info .address { word-break: break-word; }
      .title {
        margin: 2px 0 1px;
        font-size: ${L.titleFs}px;
        font-weight: 700;
        flex-shrink: 0;
      }
      .meta-line {
        margin: 0;
        font-size: ${L.metaFs}px;
        line-height: 1.25;
      }
      .meta-line.vehicle {
        margin-bottom: 2px;
        flex-shrink: 0;
      }
      .table {
        width: 100%;
        border-collapse: collapse;
        margin-top: 1px;
        /* Tabel mengisi sisa ruang; tandatangan selalu tetap terlihat */
        flex: 1 1 0;
        min-height: 0;
      }
      .table th,
      .table td {
        border: 1px solid #222;
        padding: ${L.tablePad};
        font-size: ${L.tableFs}px;
        vertical-align: top;
      }
      .table th {
        text-align: center;
        background: #f5f5f5;
        font-weight: 700;
      }
      .table td:nth-child(1) {
        width: 24px;
        text-align: center;
      }
      .table td:nth-child(3),
      .table td:nth-child(4) {
        text-align: center;
        white-space: nowrap;
      }
      .signatures {
        margin-top: 2mm;
        padding-top: 1px;
        padding-bottom: 0.5mm;
        display: flex;
        justify-content: space-between;
        flex-shrink: 0;
      }
      .sig-block {
        width: 40%;
        text-align: center;
        font-size: ${L.sigFs}px;
      }
      .sig-space { height: ${L.sigSpace}px; }
      .signature-holder {
        height: ${L.sigHolder}px;
        display: flex;
        align-items: center;
        justify-content: center;
        margin: 1px 0 2px;
      }
      .signature-img {
        max-width: ${L.sigImgMaxW}px;
        max-height: ${L.sigImgMaxH}px;
        object-fit: contain;
      }
      .sig-name {
        line-height: 1.2;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 100%;
      }
      @media print {
        html, body {
          width: 202mm;
          min-height: 288mm;
          background: #fff;
        }
        .sj-page {
          width: 202mm;
          height: 288mm;
          min-height: 288mm;
        }
        .sj-half {
          break-inside: avoid;
          page-break-inside: avoid;
        }
      }
    </style>
  </head>
  <body>
    <div class="sj-page">
      ${copiesHtml}
    </div>
  </body>
</html>`;
};
