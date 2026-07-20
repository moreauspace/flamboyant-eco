import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { formatDateDisplayId } from '../utils/dateUtils';
import './Tagihan.css';

interface CustomerTagihan {
  customer_name: string;
  customer_address?: string;
  departure_date: string;
  account_name: string;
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
  information?: string;
}

interface TtFormRow {
  id: number;
  product_name: string;
  weight: number;
  quantity: number;
  sell_price: number;
  received_weight: string;
  received_quantity: string;
  retur_amount: number;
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
  const [openReturMenuId, setOpenReturMenuId] = useState<number | null>(null);
  const [returPartialRow, setReturPartialRow] = useState<TtFormRow | null>(null);
  const [returPartialKg, setReturPartialKg] = useState('');
  const [returPartialBall, setReturPartialBall] = useState('');
  const [returPartialError, setReturPartialError] = useState('');
  const returMenuRef = useRef<HTMLDivElement | null>(null);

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
      setTtItems(
        rows.map((row) => ({
          id: row.id,
          product_name: row.product_name,
          weight: Number(row.weight) || 0,
          quantity: Number(row.quantity) || 0,
          sell_price: Number(row.sell_price) || 0,
          received_weight:
            row.received_weight != null
              ? String(row.received_weight)
              : String(row.weight ?? ''),
          received_quantity:
            row.received_quantity != null
              ? String(row.received_quantity)
              : String(row.quantity ?? ''),
          retur_amount: Number(row.retur_amount) || 0,
        }))
      );
    } catch (error: any) {
      setTtError(error.response?.data?.error || 'Gagal memuat data Tanda Terima');
    } finally {
      setTtLoading(false);
    }
  };

  const closeTandaTerima = () => {
    if (ttSaving) return;
    setTtNota(null);
    setTtItems([]);
    setTtError('');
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

  const handleReturSemua = (row: TtFormRow) => {
    const returAmount = Math.round(row.weight * row.sell_price);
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
    const returAmount = Math.round(returKg * returPartialRow.sell_price);

    applyTtRowUpdate(returPartialRow.id, {
      received_weight: String(receivedWeight),
      received_quantity: String(receivedQuantity),
      retur_amount: returAmount,
    });
    closeReturSebagian();
  };

  const updateTtField = (id: number, field: 'received_weight' | 'received_quantity', value: string) => {
    setTtItems((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, [field]: value };
        const kg = parseTtNumber(field === 'received_weight' ? value : row.received_weight);
        if (!Number.isNaN(kg)) {
          const sjKg = row.weight;
          const returKg = Math.max(0, sjKg - kg);
          next.retur_amount = returKg > 0 ? Math.round(returKg * row.sell_price) : 0;
        }
        return next;
      })
    );
  };

  const parseTtNumber = (value: string) => {
    const cleaned = String(value || '').replace(/\./g, '').replace(',', '.');
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? num : NaN;
  };

  const ttPreviewTotal = ttItems.reduce((sum, row) => {
    const kg = parseTtNumber(row.received_weight);
    if (Number.isNaN(kg)) return sum;
    return sum + kg * (Number(row.sell_price) || 0);
  }, 0);

  const saveTandaTerima = async () => {
    if (!ttNota) return;
    setTtError('');

    const payloadItems = [];
    for (const row of ttItems) {
      const receivedWeight = parseTtNumber(row.received_weight);
      const receivedQuantity = parseInt(String(row.received_quantity).replace(/\./g, ''), 10);
      if (Number.isNaN(receivedWeight) || receivedWeight < 0) {
        setTtError(`Berat terima tidak valid untuk ${row.product_name}`);
        return;
      }
      if (Number.isNaN(receivedQuantity) || receivedQuantity < 0) {
        setTtError(`Ball terima tidak valid untuk ${row.product_name}`);
        return;
      }
      payloadItems.push({
        id: row.id,
        received_weight: receivedWeight,
        received_quantity: receivedQuantity,
        retur_amount: Number(row.retur_amount) || 0,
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
          <div className="tt-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="confirm-header">
              <h3>Tanda Terima</h3>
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
                          <th>Produk</th>
                          <th>Ball SJ</th>
                          <th>Kg SJ</th>
                          <th>Harga Jual</th>
                          <th>Ball Terima</th>
                          <th>Kg Terima</th>
                          <th>Jumlah TT</th>
                          <th className="tt-retur-col">Retur</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ttItems.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="empty-state">Tidak ada barang</td>
                          </tr>
                        ) : (
                          ttItems.map((row) => {
                            const kg = parseTtNumber(row.received_weight);
                            const jumlahTt = Number.isNaN(kg) ? 0 : kg * (Number(row.sell_price) || 0);
                            return (
                              <tr key={row.id}>
                                <td>{row.product_name}</td>
                                <td>{row.quantity.toLocaleString('id-ID')}</td>
                                <td>{row.weight.toLocaleString('id-ID')}</td>
                                <td>Rp {row.sell_price.toLocaleString('id-ID')}</td>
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
                                  <div>Rp {Math.round(jumlahTt).toLocaleString('id-ID')}</div>
                                  {row.retur_amount > 0 && (
                                    <div className="tt-retur-hint">
                                      Retur: Rp {row.retur_amount.toLocaleString('id-ID')}
                                    </div>
                                  )}
                                </td>
                                <td className="tt-retur-cell">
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
                                        <button
                                          type="button"
                                          onClick={() => handleReturSemua(row)}
                                        >
                                          Retur Semua
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => openReturSebagian(row)}
                                        >
                                          Retur Sebagian
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="tt-total-preview">
                    <span>Total Nota TT</span>
                    <strong>Rp {Math.round(ttPreviewTotal).toLocaleString('id-ID')}</strong>
                  </div>
                </>
              )}

              {ttError && <div className="confirm-error">{ttError}</div>}
            </div>
            <div className="confirm-actions">
              <button type="button" className="btn-confirm-cancel" onClick={closeTandaTerima} disabled={ttSaving}>
                Batal
              </button>
              <button
                type="button"
                className="btn-confirm-ok"
                onClick={saveTandaTerima}
                disabled={ttSaving || ttLoading || ttItems.length === 0}
              >
                {ttSaving ? 'Menyimpan...' : 'Simpan Tanda Terima'}
              </button>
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
