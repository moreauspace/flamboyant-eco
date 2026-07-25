import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { formatDateDisplayId } from '../utils/dateUtils';
import { printHtmlDocument } from '../utils/exportDocumentImage';
import { buildInvoicePenjualanHtml } from '../utils/invoicePenjualanHtml';
import './Tagihan.css';

interface CustomerTagihan {
  customer_name: string;
  customer_address?: string;
  departure_date: string;
  account_name: string;
  bank_name?: string;
  account_number?: string;
  is_invoice?: boolean;
  is_barter?: boolean;
  barter_id?: number | null;
  barter_code?: string | null;
  barter_selisih?: number | null;
  total_amount: number;
  total_weight: number;
  total_quantity: number;
  item_count: number;
  dp_awal: number;
  sisa_dp: number;
  dp_used: number;
  potongan_kualitas: number;
  potongan_alasan?: string;
  pendapatan_bersih: number;
  nominal_total: number;
  payment_paid_amount: number;
  nominal: number;
  payment_status: 'paid' | 'unpaid' | 'partial';
  tanda_terima_complete?: boolean;
  created_at: string;
}

interface NotaItem {
  id: number;
  product_name: string;
  weight: number;
  quantity: number;
  sell_price: number;
  revenue_before_fee: number;
  revenue_after_fee: number;
  received_weight?: number | null;
  received_quantity?: number | null;
  retur_amount?: number;
  tt_bruto?: number | null;
  tt_potongan_persen?: number;
  tt_disc_persen?: number;
  tt_manual?: boolean;
  information?: string;
}

interface TtFormRow {
  id: number;
  product_name: string;
  weight: number;
  quantity: number;
  sell_price: string;
  received_weight: string;
  received_quantity: string;
  tt_bruto: string;
  tt_potongan_persen: string;
  tt_disc_persen: string;
  retur_amount: number;
  tt_manual: boolean;
  isNew?: boolean;
}

interface NotaDetail {
  nota: CustomerTagihan & { created_by_name?: string };
  items: NotaItem[];
}

const Tagihan: React.FC = () => {
  const [tagihanList, setTagihanList] = useState<CustomerTagihan[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'unpaid' | 'paid' | 'all'>('unpaid');
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmItem, setConfirmItem] = useState<CustomerTagihan | null>(null);
  const [paymentMode, setPaymentMode] = useState<'full' | 'partial'>('full');
  const [fullPaymentAmount, setFullPaymentAmount] = useState('');
  const [fullPaymentInfo, setFullPaymentInfo] = useState('');
  const [partialAmount, setPartialAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notaDetail, setNotaDetail] = useState<NotaDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [ttNota, setTtNota] = useState<CustomerTagihan | null>(null);
  const [ttItems, setTtItems] = useState<TtFormRow[]>([]);
  const [ttLoading, setTtLoading] = useState(false);
  const [ttSaving, setTtSaving] = useState(false);
  const [ttError, setTtError] = useState('');
  const [ttEditMode, setTtEditMode] = useState(false);
  const [ttPrinting, setTtPrinting] = useState(false);
  const [openReturMenuId, setOpenReturMenuId] = useState<number | null>(null);
  const [returPartialRow, setReturPartialRow] = useState<TtFormRow | null>(null);
  const [returPartialKg, setReturPartialKg] = useState('');
  const [returPartialBall, setReturPartialBall] = useState('');
  const [returPartialError, setReturPartialError] = useState('');
  const returMenuRef = useRef<HTMLDivElement | null>(null);
  const ttTempIdRef = useRef(-1);

  useEffect(() => {
    if (openReturMenuId == null) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (returMenuRef.current && !returMenuRef.current.contains(event.target as Node)) {
        setOpenReturMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openReturMenuId]);

  useEffect(() => {
    fetchTagihan();
  }, [filter]);

  const fetchTagihan = async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/sales/tagihan-customer', {
        params: { status: filter },
      });
      setTagihanList(response.data.data || []);
    } catch (error) {
      console.error('Error fetching tagihan customer:', error);
    } finally {
      setLoading(false);
    }
  };

  const openNotaDetail = async (item: CustomerTagihan) => {
    try {
      setLoadingDetail(true);
      const response = await axios.get('/api/sales/tagihan-customer/detail', {
        params: {
          customer_name: item.customer_name,
          departure_date: item.departure_date,
          account_name: item.account_name,
        },
      });
      setNotaDetail(response.data);
    } catch (error) {
      console.error('Error fetching nota detail:', error);
    } finally {
      setLoadingDetail(false);
    }
  };

  const closeNotaDetail = () => {
    setNotaDetail(null);
  };

  const getTagihanSebelumPotongan = (item: CustomerTagihan) =>
    Math.max(0, item.total_amount - item.dp_used);

  const computeAutoPotongan = (item: CustomerTagihan, payThisTransaction: number) => {
    const alreadyPaid = item.payment_paid_amount || 0;
    const newTotalPaid = alreadyPaid + payThisTransaction;
    const tagihanRef = getTagihanSebelumPotongan(item);
    return Math.max(0, tagihanRef - newTotalPaid);
  };

  const openConfirmPayment = (item: CustomerTagihan, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setActionError('');
    setPaymentMode('full');
    setPartialAmount('');
    setFullPaymentInfo('');
    setFullPaymentAmount(
      item.nominal > 0 ? item.nominal.toLocaleString('id-ID') : ''
    );
    setConfirmItem(item);
  };

  const openTandaTerima = async (item: CustomerTagihan, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setTtError('');
    setTtNota(item);
    setTtItems([]);
    setTtEditMode(false);
    setOpenReturMenuId(null);
    setReturPartialRow(null);
    setTtLoading(true);
    try {
      const response = await axios.get('/api/sales/tagihan-customer/detail', {
        params: {
          customer_name: item.customer_name,
          departure_date: item.departure_date,
          account_name: item.account_name,
        },
      });
      const rows: NotaItem[] = response.data.items || [];
      const notaFromApi = response.data.nota || {};
      setTtNota({
        ...item,
        customer_address: notaFromApi.customer_address || item.customer_address,
        is_invoice: Boolean(notaFromApi.is_invoice ?? item.is_invoice),
        bank_name: notaFromApi.bank_name || item.bank_name || '',
        account_number: notaFromApi.account_number || item.account_number || '',
      });
      setTtItems(
        rows.map((row) => {
          const receivedWeight =
            row.received_weight != null
              ? String(row.received_weight)
              : String(row.weight ?? '');
          const bruto =
            row.tt_bruto != null ? String(row.tt_bruto) : String(row.weight ?? receivedWeight);
          return {
            id: row.id,
            product_name: row.product_name,
            weight: Number(row.weight) || 0,
            quantity: Number(row.quantity) || 0,
            sell_price: String(row.sell_price ?? ''),
            received_weight: receivedWeight,
            received_quantity:
              row.received_quantity != null
                ? String(row.received_quantity)
                : String(row.quantity ?? ''),
            tt_bruto: bruto,
            tt_potongan_persen: String(row.tt_potongan_persen ?? 0),
            tt_disc_persen: String(row.tt_disc_persen ?? 0),
            retur_amount: Number(row.retur_amount) || 0,
            tt_manual: Boolean(row.tt_manual),
            isNew: false,
          };
        })
      );
    } catch (error: any) {
      setTtError(error.response?.data?.error || 'Gagal memuat data Tanda Terima');
    } finally {
      setTtLoading(false);
    }
  };

  const closeTandaTerima = () => {
    if (ttSaving || ttPrinting) return;
    setTtNota(null);
    setTtItems([]);
    setTtError('');
    setTtEditMode(false);
    setOpenReturMenuId(null);
    setReturPartialRow(null);
    setReturPartialKg('');
    setReturPartialBall('');
    setReturPartialError('');
  };

  const applyTtRowUpdate = (id: number, patch: Partial<TtFormRow>) => {
    setTtItems((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  };

  const parseTtNumber = (value: string) => {
    const cleaned = String(value || '').replace(/\./g, '').replace(',', '.');
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? num : NaN;
  };

  const getTtSellPrice = (row: TtFormRow) => {
    const price = parseTtNumber(row.sell_price);
    return Number.isNaN(price) ? 0 : price;
  };

  const getTtDiscPersen = (row: TtFormRow) => {
    const disc = parseTtNumber(row.tt_disc_persen);
    if (Number.isNaN(disc) || disc < 0) return 0;
    return Math.min(100, disc);
  };

  const getTtHargaAkhir = (row: TtFormRow) => {
    const harga = getTtSellPrice(row);
    const disc = getTtDiscPersen(row);
    return Math.round(harga * (1 - disc / 100) * 1000) / 1000;
  };

  const getTtJumlah = (row: TtFormRow) => {
    const kg = parseTtNumber(row.received_weight);
    if (Number.isNaN(kg)) return 0;
    return kg * getTtHargaAkhir(row);
  };

  const calcNetFromBruto = (brutoStr: string, potonganStr: string) => {
    const bruto = parseTtNumber(brutoStr);
    const potongan = parseTtNumber(potonganStr);
    if (Number.isNaN(bruto) || bruto < 0) return null;
    const pct = Number.isNaN(potongan) ? 0 : Math.min(100, Math.max(0, potongan));
    return Math.round(bruto * (1 - pct / 100) * 1000) / 1000;
  };

  const recomputeReturAmount = (row: TtFormRow, receivedWeight: number) => {
    const returKg = Math.max(0, row.weight - receivedWeight);
    const harga = getTtSellPrice(row);
    return returKg > 0 ? Math.round(returKg * harga) : 0;
  };

  const handleReturSemua = (row: TtFormRow) => {
    const harga = getTtSellPrice(row);
    const returAmount = Math.round(row.weight * harga);
    applyTtRowUpdate(row.id, {
      received_weight: '0',
      received_quantity: '0',
      retur_amount: returAmount,
    });
    setOpenReturMenuId(null);
    setReturPartialRow(null);
  };

  const openReturSebagian = (row: TtFormRow) => {
    setOpenReturMenuId(null);
    setReturPartialRow(row);
    setReturPartialKg('');
    setReturPartialBall('');
    setReturPartialError('');
  };

  const closeReturSebagian = () => {
    setReturPartialRow(null);
    setReturPartialKg('');
    setReturPartialBall('');
    setReturPartialError('');
  };

  const applyReturSebagian = () => {
    if (!returPartialRow) return;
    const returKg = parseTtNumber(returPartialKg);
    const returBall = parseInt(String(returPartialBall).replace(/\./g, ''), 10);
    const harga = getTtSellPrice(returPartialRow);

    if (Number.isNaN(returKg) || returKg <= 0) {
      setReturPartialError('Kg retur harus lebih dari 0');
      return;
    }
    if (returKg >= returPartialRow.weight) {
      setReturPartialError(`Kg retur harus kurang dari ${returPartialRow.weight.toLocaleString('id-ID')} kg (SJ)`);
      return;
    }
    if (Number.isNaN(returBall) || returBall <= 0) {
      setReturPartialError('Ball retur harus lebih dari 0');
      return;
    }
    if (returBall >= returPartialRow.quantity) {
      setReturPartialError(`Ball retur harus kurang dari ${returPartialRow.quantity} (SJ)`);
      return;
    }

    const receivedWeight = Math.max(0, returPartialRow.weight - returKg);
    const receivedQuantity = Math.max(0, returPartialRow.quantity - returBall);
    const returAmount = Math.round(returKg * harga);

    applyTtRowUpdate(returPartialRow.id, {
      received_weight: String(receivedWeight),
      received_quantity: String(receivedQuantity),
      retur_amount: returAmount,
    });
    closeReturSebagian();
  };

  const updateTtField = (
    id: number,
    field:
      | 'received_weight'
      | 'received_quantity'
      | 'product_name'
      | 'sell_price'
      | 'tt_bruto'
      | 'tt_potongan_persen'
      | 'tt_disc_persen',
    value: string
  ) => {
    setTtItems((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next: TtFormRow = { ...row, [field]: value };

        if (field === 'tt_bruto' || field === 'tt_potongan_persen') {
          const net = calcNetFromBruto(
            field === 'tt_bruto' ? value : row.tt_bruto,
            field === 'tt_potongan_persen' ? value : row.tt_potongan_persen
          );
          if (net != null) {
            next.received_weight = String(net);
            next.retur_amount = recomputeReturAmount(next, net);
          }
        } else if (field === 'received_weight') {
          const kg = parseTtNumber(value);
          if (!Number.isNaN(kg)) {
            next.retur_amount = recomputeReturAmount(next, kg);
          }
        } else if (field === 'sell_price') {
          const kg = parseTtNumber(row.received_weight);
          if (!Number.isNaN(kg)) {
            next.retur_amount = recomputeReturAmount(next, kg);
          }
        }

        return next;
      })
    );
  };

  const addTtRow = () => {
    const newId = ttTempIdRef.current--;
    setTtItems((prev) => [
      ...prev,
      {
        id: newId,
        product_name: '',
        weight: 0,
        quantity: 0,
        sell_price: '',
        received_weight: '',
        received_quantity: '',
        tt_bruto: '',
        tt_potongan_persen: '0',
        tt_disc_persen: '0',
        retur_amount: 0,
        tt_manual: true,
        isNew: true,
      },
    ]);
    setTtEditMode(true);
  };

  const removeTtRow = (id: number) => {
    setTtItems((prev) => prev.filter((row) => row.id !== id));
  };

  const ttPreviewTotal = ttItems.reduce((sum, row) => sum + getTtJumlah(row), 0);
  const ttTotalJkrg = ttItems.reduce((sum, row) => {
    const qty = parseInt(String(row.received_quantity).replace(/\./g, ''), 10);
    return sum + (Number.isNaN(qty) ? 0 : qty);
  }, 0);
  const ttTotalBruto = ttItems.reduce((sum, row) => {
    const bruto = parseTtNumber(row.tt_bruto);
    return sum + (Number.isNaN(bruto) ? 0 : bruto);
  }, 0);
  const ttTotalKg = ttItems.reduce((sum, row) => {
    const kg = parseTtNumber(row.received_weight);
    return sum + (Number.isNaN(kg) ? 0 : kg);
  }, 0);
  const ttTotalSebelumDisc = ttItems.reduce((sum, row) => {
    const kg = parseTtNumber(row.received_weight);
    if (Number.isNaN(kg)) return sum;
    return sum + kg * getTtSellPrice(row);
  }, 0);
  const ttTotalDisc = Math.max(0, ttTotalSebelumDisc - ttPreviewTotal);

  const formatInvoiceNotaNo = (dateStr: string) => {
    const display = formatDateDisplayId(dateStr).replace(/\//g, '');
    return `${display}-01`;
  };

  const handlePrintInvoiceFromTt = async () => {
    if (!ttNota || !ttNota.is_invoice) return;
    if (ttItems.length === 0) {
      setTtError('Tidak ada baris untuk dicetak');
      return;
    }

    const invoiceItems = ttItems.map((row) => {
      const volume = parseTtNumber(row.received_weight);
      const harga = getTtSellPrice(row);
      const potongan = parseTtNumber(row.tt_potongan_persen);
      const disc = parseTtNumber(row.tt_disc_persen);
      const pot =
        !Number.isNaN(potongan) && potongan > 0
          ? `${potongan}%`
          : !Number.isNaN(disc) && disc > 0
            ? `${disc}%`
            : '';
      return {
        product_name: row.product_name,
        volume_kg: Number.isNaN(volume) ? 0 : volume,
        pot,
        harga,
        jumlah: getTtJumlah(row),
      };
    });

    const html = buildInvoicePenjualanHtml({
      notaNo: formatInvoiceNotaNo(ttNota.departure_date),
      customerName: ttNota.customer_name,
      customerAddress: ttNota.customer_address || '',
      date: ttNota.departure_date,
      bankName: ttNota.bank_name || '',
      accountNumber: ttNota.account_number || '',
      accountName: ttNota.account_name,
      items: invoiceItems,
    });

    try {
      setTtPrinting(true);
      setTtError('');
      await printHtmlDocument(html);
    } catch (error: any) {
      setTtError(error?.message || 'Gagal mencetak invoice');
    } finally {
      setTtPrinting(false);
    }
  };

  const saveTandaTerima = async () => {
    if (!ttNota) return;
    setTtError('');

    const payloadItems = [];
    for (const row of ttItems) {
      const productName = String(row.product_name || '').trim();
      if (!productName) {
        setTtError('Nama barang wajib diisi pada semua baris');
        return;
      }
      const receivedWeight = parseTtNumber(row.received_weight);
      const receivedQuantity = parseInt(String(row.received_quantity).replace(/\./g, ''), 10);
      const sellPrice = parseTtNumber(row.sell_price);
      const bruto = parseTtNumber(row.tt_bruto);
      const potongan = parseTtNumber(row.tt_potongan_persen);
      const disc = parseTtNumber(row.tt_disc_persen);
      if (Number.isNaN(receivedWeight) || receivedWeight < 0) {
        setTtError(`KG tidak valid untuk ${productName}`);
        return;
      }
      if (Number.isNaN(receivedQuantity) || receivedQuantity < 0) {
        setTtError(`J.KRG tidak valid untuk ${productName}`);
        return;
      }
      if (Number.isNaN(sellPrice) || sellPrice < 0) {
        setTtError(`Harga tidak valid untuk ${productName}`);
        return;
      }
      payloadItems.push({
        id: row.isNew || row.id <= 0 ? undefined : row.id,
        product_name: productName,
        received_weight: receivedWeight,
        received_quantity: receivedQuantity,
        sell_price: sellPrice,
        retur_amount: Number(row.retur_amount) || 0,
        tt_bruto: Number.isNaN(bruto) ? receivedWeight : bruto,
        tt_potongan_persen: Number.isNaN(potongan) ? 0 : potongan,
        tt_disc_persen: Number.isNaN(disc) ? 0 : disc,
      });
    }

    try {
      setTtSaving(true);
      await axios.put('/api/sales/tagihan-customer/tanda-terima', {
        customer_name: ttNota.customer_name,
        departure_date: ttNota.departure_date,
        account_name: ttNota.account_name,
        items: payloadItems,
      });
      setTtNota(null);
      setTtItems([]);
      setTtEditMode(false);
      fetchTagihan();
    } catch (error: any) {
      setTtError(error.response?.data?.error || 'Gagal menyimpan Tanda Terima');
    } finally {
      setTtSaving(false);
    }
  };

  const closeConfirmPayment = () => {
    if (submitting) return;
    setConfirmItem(null);
    setActionError('');
    setPaymentMode('full');
    setPartialAmount('');
    setFullPaymentAmount('');
    setFullPaymentInfo('');
  };

  const parsePartialAmount = (value: string): number => {
    const digits = value.replace(/[^\d]/g, '');
    return digits ? Number(digits) : 0;
  };

  const formatPartialAmountInput = (value: string): string => {
    const amount = parsePartialAmount(value);
    return amount > 0 ? amount.toLocaleString('id-ID') : '';
  };

  const getPaymentStatusLabel = (status: CustomerTagihan['payment_status']) => {
    if (status === 'paid') return 'Sudah Bayar';
    if (status === 'partial') return 'Sebagian';
    return 'Belum Bayar';
  };

  const handleConfirmPayment = async () => {
    if (!confirmItem) return;

    try {
      setSubmitting(true);
      setActionError('');

      const payload = {
        customer_name: confirmItem.customer_name,
        departure_date: confirmItem.departure_date,
        account_name: confirmItem.account_name,
      };

      if (paymentMode === 'full') {
        const amount = parsePartialAmount(fullPaymentAmount);
        if (amount <= 0) {
          setActionError('Masukkan nominal pembayaran yang valid');
          return;
        }

        const autoPotongan = computeAutoPotongan(confirmItem, amount);
        const infoText = fullPaymentInfo.trim();
        if (autoPotongan > 0 && !infoText) {
          setActionError('Informasi tambahan wajib diisi jika pembayaran di bawah tagihan (ada potongan otomatis)');
          return;
        }

        const tagihanMax = getTagihanSebelumPotongan(confirmItem);
        if ((confirmItem.payment_paid_amount || 0) + amount > tagihanMax) {
          setActionError(`Nominal melebihi tagihan (Rp ${tagihanMax.toLocaleString('id-ID')})`);
          return;
        }

        await axios.put('/api/sales/tagihan-customer/lunas', {
          ...payload,
          amount,
          informasi_tambahan: infoText,
        });
      } else {
        const amount = parsePartialAmount(partialAmount);
        if (amount <= 0) {
          setActionError('Masukkan nominal pembayaran yang valid');
          return;
        }
        if (amount > confirmItem.nominal) {
          setActionError(`Nominal melebihi sisa tagihan (Rp ${confirmItem.nominal.toLocaleString('id-ID')})`);
          return;
        }

        await axios.put('/api/sales/tagihan-customer/bayar-sebagian', {
          ...payload,
          amount,
        });
      }

      setConfirmItem(null);
      setNotaDetail(null);
      setPaymentMode('full');
      setPartialAmount('');
      setFullPaymentAmount('');
      setFullPaymentInfo('');
      fetchTagihan();
    } catch (error: any) {
      setActionError(error.response?.data?.error || 'Error memproses pembayaran');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredList = tagihanList.filter((item) => {
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    return (
      item.customer_name.toLowerCase().includes(term) ||
      item.account_name.toLowerCase().includes(term)
    );
  });

  const unpaidTotal = filteredList
    .filter((item) => item.payment_status !== 'paid')
    .reduce((sum, item) => sum + item.nominal, 0);

  if (loading) {
    return <div className="loading">Memuat data...</div>;
  }

  return (
    <div className="tagihan-container">
      <div className="tagihan-header">
        <h1>Tagihan</h1>
        <p className="tagihan-hint">Klik baris untuk melihat detail nota</p>
        <div className="tagihan-filters">
          <div className="filter-group">
            <label>Filter Status:</label>
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as 'unpaid' | 'paid' | 'all')}
            >
              <option value="unpaid">Belum Bayar</option>
              <option value="paid">Sudah Bayar</option>
              <option value="all">Semua</option>
            </select>
          </div>
          <div className="filter-group">
            <label>Cari:</label>
            <input
              type="text"
              placeholder="Cari customer atau akun..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="tagihan-stats">
        <div className="stat-card unpaid">
          <h3>Total Belum Dibayar</h3>
          <p className="stat-value">Rp {unpaidTotal.toLocaleString('id-ID')}</p>
          <p className="stat-count">
            {filteredList.filter((item) => item.payment_status !== 'paid').length} nota
          </p>
        </div>
        <div className="stat-card">
          <h3>Total Nota</h3>
          <p className="stat-value">{filteredList.length}</p>
          <p className="stat-count">ditampilkan</p>
        </div>
      </div>

      <div className="tagihan-table-container">
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>Tanggal</th>
              <th>Customer</th>
              <th>Berat (kg)</th>
              <th>Jumlah Karung</th>
              <th>Pendapatan</th>
              <th>Tagihan (net)</th>
              <th>Akun</th>
              <th className="status-col">Status</th>
              <th className="action-col">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {filteredList.length === 0 ? (
              <tr>
                <td colSpan={10} className="empty-state">Tidak ada data</td>
              </tr>
            ) : (
              filteredList.map((item, index) => (
                <tr
                  key={`${item.customer_name}_${item.departure_date}_${item.account_name}`}
                  className="tagihan-row-clickable"
                  onClick={() => openNotaDetail(item)}
                >
                  <td>{index + 1}</td>
                  <td>{formatDateDisplayId(item.departure_date)}</td>
                  <td>
                    <div className="note-customer">{item.customer_name}</div>
                    <div className="note-item-count">{item.item_count} barang</div>
                    {item.is_barter && (
                      <span className="barter-badge" title={item.barter_code || 'Barter'}>
                        Barter{item.barter_code ? ` ${item.barter_code}` : ''}
                      </span>
                    )}
                    {item.tanda_terima_complete && (
                      <span className="tt-badge">TT OK</span>
                    )}
                  </td>
                  <td>{item.total_weight.toLocaleString('id-ID')}</td>
                  <td>{item.total_quantity.toLocaleString('id-ID')}</td>
                  <td>Rp {item.total_amount.toLocaleString('id-ID')}</td>
                  <td className="amount-outcome">
                    Rp {item.nominal.toLocaleString('id-ID')}
                    {item.potongan_kualitas > 0 && (
                      <div className="note-potongan-hint">
                        Potongan: Rp {item.potongan_kualitas.toLocaleString('id-ID')}
                      </div>
                    )}
                    {item.dp_used > 0 && (
                      <div className="note-dp-hint">
                        DP: Rp {item.dp_used.toLocaleString('id-ID')}
                      </div>
                    )}
                    {item.payment_status === 'partial' && (
                      <div className="partial-payment-note">
                        dari Rp {item.nominal_total.toLocaleString('id-ID')}
                      </div>
                    )}
                  </td>
                  <td>{item.account_name}</td>
                  <td className="status-col">
                    <span className={`status-badge ${item.payment_status}`}>
                      {getPaymentStatusLabel(item.payment_status)}
                    </span>
                  </td>
                  <td className="action-col">
                    <div className="action-buttons">
                      <button
                        type="button"
                        className="btn-tanda-terima"
                        onClick={(e) => openTandaTerima(item, e)}
                      >
                        Tanda Terima
                      </button>
                      {item.payment_status !== 'paid' ? (
                        <button
                          type="button"
                          className="btn-mark-paid"
                          onClick={(e) => openConfirmPayment(item, e)}
                        >
                          Bayar
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {loadingDetail && (
        <div className="confirm-overlay">
          <div className="confirm-dialog confirm-loading">
            <p>Memuat detail nota...</p>
          </div>
        </div>
      )}

      {notaDetail && !loadingDetail && (
        <div className="confirm-overlay" onClick={closeNotaDetail}>
          <div className="nota-detail-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="confirm-header">
              <h3>Detail Nota Penjualan</h3>
              <button type="button" className="confirm-close" onClick={closeNotaDetail}>×</button>
            </div>
            <div className="nota-detail-body">
              <div className="confirm-details">
                <div className="confirm-row">
                  <span>Customer</span>
                  <strong>{notaDetail.nota.customer_name}</strong>
                </div>
                <div className="confirm-row">
                  <span>Tanggal</span>
                  <strong>{formatDateDisplayId(notaDetail.nota.departure_date)}</strong>
                </div>
                <div className="confirm-row">
                  <span>Alamat</span>
                  <strong>{notaDetail.nota.customer_address || '-'}</strong>
                </div>
                <div className="confirm-row">
                  <span>Akun Pembayaran</span>
                  <strong>{notaDetail.nota.account_name}</strong>
                </div>
                {notaDetail.nota.is_barter && (
                  <div className="confirm-row">
                    <span>Barter</span>
                    <strong>
                      <span className="barter-badge">{notaDetail.nota.barter_code || 'Barter'}</span>
                      {' '}
                      Tagihan = selisih Rp {(notaDetail.nota.barter_selisih != null
                        ? Math.max(0, notaDetail.nota.barter_selisih)
                        : notaDetail.nota.total_amount
                      ).toLocaleString('id-ID')}
                    </strong>
                  </div>
                )}
                <div className="confirm-row">
                  <span>Total Berat</span>
                  <strong>{notaDetail.nota.total_weight.toLocaleString('id-ID')} kg</strong>
                </div>
                <div className="confirm-row">
                  <span>Total Pendapatan</span>
                  <strong>Rp {notaDetail.nota.total_amount.toLocaleString('id-ID')}</strong>
                </div>
                {notaDetail.nota.potongan_kualitas > 0 && (
                  <>
                    <div className="confirm-row">
                      <span>Potongan Kualitas</span>
                      <strong className="amount-potongan">Rp {notaDetail.nota.potongan_kualitas.toLocaleString('id-ID')}</strong>
                    </div>
                    <div className="confirm-row">
                      <span>Informasi Tambahan</span>
                      <strong>{notaDetail.nota.potongan_alasan || '-'}</strong>
                    </div>
                    <div className="confirm-row">
                      <span>Pendapatan Bersih</span>
                      <strong>Rp {notaDetail.nota.pendapatan_bersih.toLocaleString('id-ID')}</strong>
                    </div>
                  </>
                )}
                {notaDetail.nota.dp_used > 0 && (
                  <>
                    <div className="confirm-row">
                      <span>DP Customer (dipakai)</span>
                      <strong className="amount-income">Rp {notaDetail.nota.dp_used.toLocaleString('id-ID')}</strong>
                    </div>
                  </>
                )}
                <div className="confirm-row">
                  <span>Total Tagihan</span>
                  <strong>Rp {(notaDetail.nota.nominal_total ?? notaDetail.nota.nominal).toLocaleString('id-ID')}</strong>
                </div>
                {notaDetail.nota.payment_paid_amount > 0 && (
                  <div className="confirm-row">
                    <span>Sudah Dibayar</span>
                    <strong className="amount-income">Rp {notaDetail.nota.payment_paid_amount.toLocaleString('id-ID')}</strong>
                  </div>
                )}
                <div className="confirm-row">
                  <span>Sisa Tagihan</span>
                  <strong className="amount-outcome">Rp {notaDetail.nota.nominal.toLocaleString('id-ID')}</strong>
                </div>
                <div className="confirm-row">
                  <span>Status</span>
                  <span className={`status-badge ${notaDetail.nota.payment_status}`}>
                    {getPaymentStatusLabel(notaDetail.nota.payment_status)}
                  </span>
                </div>
              </div>

              <div className="nota-items-table">
                <h4>Barang</h4>
                <table>
                  <thead>
                    <tr>
                      <th>No</th>
                      <th>Produk</th>
                      <th>Berat (kg)</th>
                      <th>Karung</th>
                      <th>Harga Jual</th>
                      <th>Pendapatan</th>
                      <th>Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {notaDetail.items.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="empty-state">Tidak ada barang</td>
                      </tr>
                    ) : (
                      notaDetail.items.map((item, idx) => (
                        <tr key={item.id}>
                          <td>{idx + 1}</td>
                          <td>{item.product_name}</td>
                          <td>{item.weight}</td>
                          <td>{item.quantity}</td>
                          <td>Rp {(item.sell_price || 0).toLocaleString('id-ID')}</td>
                          <td>Rp {(item.revenue_before_fee || 0).toLocaleString('id-ID')}</td>
                          <td>{item.information || '-'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="confirm-actions">
              {notaDetail.nota.payment_status !== 'paid' && (
                <button
                  type="button"
                  className="btn-confirm-ok"
                  onClick={() => openConfirmPayment(notaDetail.nota)}
                >
                  Bayar
                </button>
              )}
              <button type="button" className="btn-confirm-cancel" onClick={closeNotaDetail}>
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {ttNota && (
        <div className="confirm-overlay" onClick={closeTandaTerima}>
          <div className={`tt-dialog ${ttEditMode ? 'tt-dialog-wide' : ''}`} onClick={(e) => e.stopPropagation()}>
            <div className="confirm-header">
              <h3>Tanda Terima{ttEditMode ? ' — Mode Edit' : ''}</h3>
              <button type="button" className="confirm-close" onClick={closeTandaTerima} disabled={ttSaving}>
                ×
              </button>
            </div>
            <div className="tt-dialog-body">
              <div className="confirm-details">
                <div className="confirm-row">
                  <span>Customer</span>
                  <strong>{ttNota.customer_name}</strong>
                </div>
                <div className="confirm-row">
                  <span>Tanggal</span>
                  <strong>{formatDateDisplayId(ttNota.departure_date)}</strong>
                </div>
                <div className="confirm-row">
                  <span>Akun</span>
                  <strong>{ttNota.account_name}</strong>
                </div>
              </div>

              {ttLoading ? (
                <p className="tt-loading">Memuat barang nota...</p>
              ) : (
                <>
                  <div className="tt-items-table">
                    <table>
                      <thead>
                        <tr>
                          <th>J.KRG</th>
                          <th>NAMA BARANG</th>
                          <th>BRUTO</th>
                          <th>KG</th>
                          <th>HARGA</th>
                          <th>DISC%</th>
                          <th>HARGA AKHIR</th>
                          <th>TOTAL</th>
                          <th className="tt-retur-col">Retur</th>
                          {ttEditMode && <th>Aksi</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {ttItems.length === 0 ? (
                          <tr>
                            <td colSpan={ttEditMode ? 10 : 9} className="empty-state">
                              Tidak ada barang. Klik Edit Tanda Terima lalu + Tambah Baris.
                            </td>
                          </tr>
                        ) : (
                          ttItems.map((row) => {
                            const jumlahTt = getTtJumlah(row);
                            const hargaAkhir = getTtHargaAkhir(row);
                            const canEditStructure = ttEditMode || Boolean(row.isNew);
                            return (
                              <tr key={row.id}>
                                <td>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    className="tt-input"
                                    value={row.received_quantity}
                                    onChange={(e) => updateTtField(row.id, 'received_quantity', e.target.value)}
                                    disabled={ttSaving}
                                  />
                                </td>
                                <td>
                                  {canEditStructure ? (
                                    <input
                                      type="text"
                                      className="tt-input tt-input-name"
                                      value={row.product_name}
                                      onChange={(e) => updateTtField(row.id, 'product_name', e.target.value)}
                                      disabled={ttSaving}
                                      placeholder="Nama barang"
                                    />
                                  ) : (
                                    <div>
                                      <div className="tt-product-name">{row.product_name}</div>
                                      {!row.tt_manual && row.weight > 0 && (
                                        <div className="tt-sj-hint">
                                          SJ: {row.quantity} ball · {row.weight.toLocaleString('id-ID')} kg
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </td>
                                <td className="tt-bruto-cell">
                                  <div className="tt-bruto-inputs">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      className="tt-input"
                                      value={row.tt_bruto}
                                      onChange={(e) => updateTtField(row.id, 'tt_bruto', e.target.value)}
                                      disabled={ttSaving || !ttEditMode}
                                      placeholder="Bruto"
                                    />
                                    <span className="tt-bruto-sep">-</span>
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      className="tt-input tt-input-pct"
                                      value={row.tt_potongan_persen}
                                      onChange={(e) => updateTtField(row.id, 'tt_potongan_persen', e.target.value)}
                                      disabled={ttSaving || !ttEditMode}
                                      placeholder="%"
                                    />
                                    <span className="tt-bruto-sep">%</span>
                                  </div>
                                </td>
                                <td>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    className="tt-input"
                                    value={row.received_weight}
                                    onChange={(e) => updateTtField(row.id, 'received_weight', e.target.value)}
                                    disabled={ttSaving}
                                  />
                                </td>
                                <td>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    className="tt-input"
                                    value={row.sell_price}
                                    onChange={(e) => updateTtField(row.id, 'sell_price', e.target.value)}
                                    disabled={ttSaving || !ttEditMode}
                                  />
                                </td>
                                <td>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    className="tt-input tt-input-pct"
                                    value={row.tt_disc_persen}
                                    onChange={(e) => updateTtField(row.id, 'tt_disc_persen', e.target.value)}
                                    disabled={ttSaving || !ttEditMode}
                                  />
                                </td>
                                <td>Rp {Math.round(hargaAkhir).toLocaleString('id-ID')}</td>
                                <td>
                                  <div>Rp {Math.round(jumlahTt).toLocaleString('id-ID')}</div>
                                  {row.retur_amount > 0 && (
                                    <div className="tt-retur-hint">
                                      Retur: Rp {row.retur_amount.toLocaleString('id-ID')}
                                    </div>
                                  )}
                                </td>
                                <td className="tt-retur-cell">
                                  {!row.isNew && row.weight > 0 ? (
                                    <div
                                      className="tt-retur-wrap"
                                      ref={openReturMenuId === row.id ? returMenuRef : null}
                                    >
                                      <button
                                        type="button"
                                        className="btn-tt-retur"
                                        onClick={() =>
                                          setOpenReturMenuId((prev) => (prev === row.id ? null : row.id))
                                        }
                                        disabled={ttSaving}
                                      >
                                        Retur
                                      </button>
                                      {openReturMenuId === row.id && (
                                        <div className="tt-retur-menu">
                                          <button type="button" onClick={() => handleReturSemua(row)}>
                                            Retur Semua
                                          </button>
                                          <button type="button" onClick={() => openReturSebagian(row)}>
                                            Retur Sebagian
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="tt-retur-na">—</span>
                                  )}
                                </td>
                                {ttEditMode && (
                                  <td>
                                    {(row.isNew || row.tt_manual) && (
                                      <button
                                        type="button"
                                        className="btn-tt-remove-row"
                                        onClick={() => removeTtRow(row.id)}
                                        disabled={ttSaving}
                                        title="Hapus baris"
                                      >
                                        Hapus
                                      </button>
                                    )}
                                  </td>
                                )}
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {ttEditMode && (
                    <button type="button" className="btn-tt-add-row" onClick={addTtRow} disabled={ttSaving}>
                      + Tambah Baris
                    </button>
                  )}

                  <div className="tt-summary-bar">
                    <div className="tt-summary-left">
                      <span>Total J.KRG: <strong>{ttTotalJkrg.toLocaleString('id-ID')}</strong></span>
                      <span>Total BRUTO: <strong>{ttTotalBruto.toLocaleString('id-ID')} KG</strong></span>
                      <span>Total KG: <strong>{ttTotalKg.toLocaleString('id-ID')} KG</strong></span>
                    </div>
                    <div className="tt-summary-right">
                      <div className="tt-summary-line">
                        <span>TOTAL Rp.</span>
                        <strong>{Math.round(ttTotalSebelumDisc).toLocaleString('id-ID')}</strong>
                      </div>
                      <div className="tt-summary-line">
                        <span>DISC Rp.</span>
                        <strong>{Math.round(ttTotalDisc).toLocaleString('id-ID')}</strong>
                      </div>
                      <div className="tt-summary-line tt-summary-final">
                        <span>TOTAL Rp.</span>
                        <strong>{Math.round(ttPreviewTotal).toLocaleString('id-ID')}</strong>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {ttError && <div className="confirm-error">{ttError}</div>}
              {ttNota.is_invoice && (
                <div className="tt-invoice-hint">
                  Akun Invoice: nama barang, volume (KG), dan harga jual bisa diedit lewat Edit Tanda Terima, lalu cetak ulang invoice.
                </div>
              )}
            </div>
            <div className="confirm-actions tt-actions">
              <button
                type="button"
                className={`btn-tt-edit ${ttEditMode ? 'active' : ''}`}
                onClick={() => setTtEditMode((prev) => !prev)}
                disabled={ttSaving || ttLoading || ttPrinting}
              >
                {ttEditMode ? 'Selesai Edit' : 'Edit Tanda Terima'}
              </button>
              <div className="tt-actions-right">
                {ttNota.is_invoice && (
                  <button
                    type="button"
                    className="btn-tt-print-invoice"
                    onClick={handlePrintInvoiceFromTt}
                    disabled={ttSaving || ttLoading || ttPrinting || ttItems.length === 0}
                  >
                    {ttPrinting ? 'Mencetak...' : 'Cetak Invoice'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn-confirm-cancel"
                  onClick={closeTandaTerima}
                  disabled={ttSaving || ttPrinting}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="btn-confirm-ok"
                  onClick={saveTandaTerima}
                  disabled={ttSaving || ttLoading || ttPrinting || ttItems.length === 0}
                >
                  {ttSaving ? 'Menyimpan...' : 'Simpan Tanda Terima'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {returPartialRow && (
        <div className="confirm-overlay tt-retur-partial-overlay" onClick={closeReturSebagian}>
          <div className="tt-retur-partial-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="confirm-header">
              <h3>Retur Sebagian — {returPartialRow.product_name}</h3>
              <button type="button" className="confirm-close" onClick={closeReturSebagian}>×</button>
            </div>
            <div className="tt-dialog-body">
              <p className="tt-retur-partial-hint">
                SJ: {returPartialRow.quantity} ball · {returPartialRow.weight.toLocaleString('id-ID')} kg
              </p>
              <div className="tt-retur-partial-fields">
                <label>
                  Kg Retur
                  <input
                    type="text"
                    inputMode="decimal"
                    className="tt-input tt-input-wide"
                    value={returPartialKg}
                    onChange={(e) => setReturPartialKg(e.target.value)}
                    placeholder="Masukkan kg yang diretur"
                  />
                </label>
                <label>
                  Ball Retur
                  <input
                    type="text"
                    inputMode="numeric"
                    className="tt-input tt-input-wide"
                    value={returPartialBall}
                    onChange={(e) => setReturPartialBall(e.target.value)}
                    placeholder="Masukkan ball yang diretur"
                  />
                </label>
              </div>
              {returPartialError && <div className="confirm-error">{returPartialError}</div>}
            </div>
            <div className="confirm-actions">
              <button type="button" className="btn-confirm-cancel" onClick={closeReturSebagian}>
                Batal
              </button>
              <button type="button" className="btn-confirm-ok" onClick={applyReturSebagian}>
                Terapkan Retur
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmItem && (
        <div className="confirm-overlay" onClick={closeConfirmPayment}>
          <div className="confirm-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="confirm-header">
              <h3>Konfirmasi Pembayaran</h3>
              <button type="button" className="confirm-close" onClick={closeConfirmPayment} disabled={submitting}>
                ×
              </button>
            </div>
            <div className="confirm-body">
              <p className="confirm-message">
                Pilih jenis pembayaran untuk tagihan berikut:
              </p>
              <div className="confirm-details">
                <div className="confirm-row">
                  <span>Customer</span>
                  <strong>{confirmItem.customer_name}</strong>
                </div>
                <div className="confirm-row">
                  <span>Tanggal</span>
                  <strong>{formatDateDisplayId(confirmItem.departure_date)}</strong>
                </div>
                <div className="confirm-row">
                  <span>Total Pendapatan</span>
                  <strong>Rp {confirmItem.total_amount.toLocaleString('id-ID')}</strong>
                </div>
                {confirmItem.potongan_kualitas > 0 && (
                  <div className="confirm-row">
                    <span>Potongan Kualitas</span>
                    <strong className="amount-potongan">Rp {confirmItem.potongan_kualitas.toLocaleString('id-ID')}</strong>
                  </div>
                )}
                <div className="confirm-row">
                  <span>Total Tagihan</span>
                  <strong>Rp {(confirmItem.nominal_total ?? confirmItem.nominal).toLocaleString('id-ID')}</strong>
                </div>
                {confirmItem.dp_used > 0 && (
                  <div className="confirm-row">
                    <span>DP Customer (sudah dipakai)</span>
                    <strong className="amount-income">Rp {confirmItem.dp_used.toLocaleString('id-ID')}</strong>
                  </div>
                )}
                {confirmItem.payment_paid_amount > 0 && (
                  <div className="confirm-row">
                    <span>Sudah Dibayar</span>
                    <strong className="amount-income">Rp {confirmItem.payment_paid_amount.toLocaleString('id-ID')}</strong>
                  </div>
                )}
                <div className="confirm-row">
                  <span>Sisa Tagihan</span>
                  <strong className="amount-outcome">Rp {confirmItem.nominal.toLocaleString('id-ID')}</strong>
                </div>
                <div className="confirm-row">
                  <span>Akun Pembayaran</span>
                  <strong>{confirmItem.account_name}</strong>
                </div>
              </div>

              <div className="payment-mode-options">
                <label className={`payment-mode-option ${paymentMode === 'full' ? 'active' : ''}`}>
                  <input
                    type="radio"
                    name="paymentMode"
                    value="full"
                    checked={paymentMode === 'full'}
                    onChange={() => {
                      setPaymentMode('full');
                      setPartialAmount('');
                      setFullPaymentAmount(
                        confirmItem.nominal > 0
                          ? confirmItem.nominal.toLocaleString('id-ID')
                          : ''
                      );
                      setActionError('');
                    }}
                    disabled={submitting}
                  />
                  <span>Bayar Lunas</span>
                </label>
                <label className={`payment-mode-option ${paymentMode === 'partial' ? 'active' : ''}`}>
                  <input
                    type="radio"
                    name="paymentMode"
                    value="partial"
                    checked={paymentMode === 'partial'}
                    onChange={() => {
                      setPaymentMode('partial');
                      setActionError('');
                    }}
                    disabled={submitting}
                  />
                  <span>Bayar Sebagian</span>
                </label>
              </div>

              {paymentMode === 'full' && (() => {
                const payAmount = parsePartialAmount(fullPaymentAmount);
                const autoPotongan = computeAutoPotongan(confirmItem, payAmount);
                const totalDiterima = (confirmItem.payment_paid_amount || 0) + payAmount;
                const diBawahTotalPendapatan = payAmount > 0 && totalDiterima + confirmItem.dp_used < confirmItem.total_amount;

                return (
                  <>
                    <div className="partial-payment-field">
                      <label htmlFor="fullPaymentAmount">Nominal Pembayaran Diterima</label>
                      <input
                        id="fullPaymentAmount"
                        type="text"
                        inputMode="numeric"
                        placeholder="Masukkan nominal yang diterima dari customer"
                        value={fullPaymentAmount}
                        onChange={(e) => setFullPaymentAmount(formatPartialAmountInput(e.target.value))}
                        disabled={submitting}
                      />
                      <small>
                        Sisa tagihan: Rp {confirmItem.nominal.toLocaleString('id-ID')}
                        {' · '}
                        Total Pendapatan: Rp {confirmItem.total_amount.toLocaleString('id-ID')}
                      </small>
                    </div>

                    {autoPotongan > 0 && (
                      <div className="auto-potongan-preview">
                        <strong>Potongan kualitas otomatis: Rp {autoPotongan.toLocaleString('id-ID')}</strong>
                        <p className="note-potongan-hint">
                          {diBawahTotalPendapatan
                            ? 'Pembayaran di bawah Total Pendapatan — selisih dicatat sebagai potongan kualitas.'
                            : 'Pembayaran di bawah sisa tagihan — selisih dicatat sebagai potongan kualitas.'}
                        </p>
                      </div>
                    )}

                    <div className="partial-payment-field">
                      <label htmlFor="fullPaymentInfo">
                        Informasi Tambahan{autoPotongan > 0 ? ' *' : ''}
                      </label>
                      <textarea
                        id="fullPaymentInfo"
                        rows={3}
                        placeholder={
                          autoPotongan > 0
                            ? 'Contoh: PPW MERAH lembek, pabrik bayar sudah dipotong kualitas'
                            : 'Opsional — catatan pembayaran'
                        }
                        value={fullPaymentInfo}
                        onChange={(e) => setFullPaymentInfo(e.target.value)}
                        disabled={submitting}
                      />
                    </div>
                  </>
                );
              })()}

              {paymentMode === 'partial' && (
                <div className="partial-payment-field">
                  <label htmlFor="partialAmount">Nominal Pembayaran</label>
                  <input
                    id="partialAmount"
                    type="text"
                    inputMode="numeric"
                    placeholder="Masukkan nominal"
                    value={partialAmount}
                    onChange={(e) => setPartialAmount(formatPartialAmountInput(e.target.value))}
                    disabled={submitting}
                  />
                  <small>Maksimal Rp {confirmItem.nominal.toLocaleString('id-ID')}</small>
                </div>
              )}

              {actionError && <div className="confirm-error">{actionError}</div>}
            </div>
            <div className="confirm-actions">
              <button type="button" className="btn-confirm-cancel" onClick={closeConfirmPayment} disabled={submitting}>
                Batal
              </button>
              <button type="button" className="btn-confirm-ok" onClick={handleConfirmPayment} disabled={submitting}>
                {submitting
                  ? 'Memproses...'
                  : paymentMode === 'full'
                    ? 'Ya, Lunas'
                    : 'Bayar Sebagian'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Tagihan;
