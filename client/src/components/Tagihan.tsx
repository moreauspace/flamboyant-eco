import React, { useState, useEffect } from 'react';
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
  information?: string;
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
                    {item.payment_status !== 'paid' ? (
                      <button
                        className="btn-mark-paid"
                        onClick={(e) => openConfirmPayment(item, e)}
                      >
                        Bayar
                      </button>
                    ) : (
                      <span className="paid-label">—</span>
                    )}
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
