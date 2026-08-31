import React, { useState, useEffect, useMemo, useRef } from 'react';
import axios from 'axios';
import { formatDateDisplayId } from '../utils/dateUtils';
import { overlayDismissProps } from '../utils/overlayDismiss';
import './Tagihan.css';

interface OngkosLine {
  label: string;
  harga: number | null;
  total: number;
}

interface SupplierTagihan {
  supplier_name: string;
  arrival_date: string;
  code: string;
  supplier_code?: string;
  nama_rekening: string;
  nama_bank: string;
  nomor_rekening: string;
  total_amount: number;
  dp_awal: number;
  sisa_dp: number;
  nominal_total: number;
  payment_paid_amount: number;
  nominal: number;
  payment_status: 'paid' | 'unpaid' | 'partial';
  created_at: string;
  ongkos_lines?: OngkosLine[];
  ongkos_total?: number;
  is_barter?: boolean;
  barter_id?: number | null;
  barter_code?: string | null;
  barter_selisih?: number | null;
}

interface NotaItem {
  id: number;
  goods_name: string;
  weight: number;
  price_per_kg: number;
  total_price: number;
  jumlah_karung?: number;
  potongan_persen?: number;
  information?: string;
  return_reason?: string;
}

interface NotaDetail {
  nota: SupplierTagihan & {
    total_weight: number;
    total_karung: number;
    created_by_name?: string;
  };
  items: NotaItem[];
  return_items: NotaItem[];
}

interface ColumnFilters {
  tanggal: string;
  supplier: string;
  rekening: string;
  banks: string[];
  nomorRekening: string;
}

const emptyColumnFilters: ColumnFilters = {
  tanggal: '',
  supplier: '',
  rekening: '',
  banks: [],
  nomorRekening: '',
};

const TagihanSupplier: React.FC = () => {
  const [tagihanList, setTagihanList] = useState<SupplierTagihan[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'unpaid' | 'paid' | 'all'>('unpaid');
  const [searchTerm, setSearchTerm] = useState('');
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>(emptyColumnFilters);
  const [bankDropdownOpen, setBankDropdownOpen] = useState(false);
  const bankDropdownRef = useRef<HTMLDivElement>(null);
  const [confirmItem, setConfirmItem] = useState<SupplierTagihan | null>(null);
  const [paymentMode, setPaymentMode] = useState<'full' | 'partial'>('full');
  const [partialAmount, setPartialAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notaDetail, setNotaDetail] = useState<NotaDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  useEffect(() => {
    fetchTagihan();
  }, [filter]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (bankDropdownRef.current && !bankDropdownRef.current.contains(event.target as Node)) {
        setBankDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const fetchTagihan = async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/manager/tagihan-supplier', {
        params: { status: filter },
      });
      setTagihanList(response.data.data || []);
    } catch (error) {
      console.error('Error fetching tagihan supplier:', error);
    } finally {
      setLoading(false);
    }
  };

  const availableBanks = useMemo(() => {
    const banks = new Set<string>();
    tagihanList.forEach((item) => {
      const bank = (item.nama_bank || '').trim();
      if (bank && bank !== '-') banks.add(bank);
    });
    return Array.from(banks).sort((a, b) => a.localeCompare(b, 'id'));
  }, [tagihanList]);

  const toggleBankFilter = (bank: string) => {
    setColumnFilters((prev) => {
      const exists = prev.banks.includes(bank);
      return {
        ...prev,
        banks: exists ? prev.banks.filter((b) => b !== bank) : [...prev.banks, bank],
      };
    });
  };

  const clearColumnFilters = () => {
    setColumnFilters(emptyColumnFilters);
    setSearchTerm('');
  };

  const hasActiveColumnFilters =
    Boolean(columnFilters.tanggal.trim()) ||
    Boolean(columnFilters.supplier.trim()) ||
    Boolean(columnFilters.rekening.trim()) ||
    Boolean(columnFilters.nomorRekening.trim()) ||
    columnFilters.banks.length > 0 ||
    Boolean(searchTerm.trim());

  const openNotaDetail = async (item: SupplierTagihan) => {
    try {
      setLoadingDetail(true);
      const response = await axios.get('/api/manager/tagihan-supplier/detail', {
        params: {
          supplier_name: item.supplier_name,
          arrival_date: item.arrival_date,
          supplier_code: item.supplier_code || item.code || '',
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

  const openConfirmLunas = (item: SupplierTagihan, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setActionError('');
    setPaymentMode('full');
    setPartialAmount('');
    setConfirmItem(item);
  };

  const closeConfirmLunas = () => {
    if (submitting) return;
    setConfirmItem(null);
    setActionError('');
    setPaymentMode('full');
    setPartialAmount('');
  };

  const parsePartialAmount = (value: string): number => {
    const digits = value.replace(/[^\d]/g, '');
    return digits ? Number(digits) : 0;
  };

  const formatPartialAmountInput = (value: string): string => {
    const amount = parsePartialAmount(value);
    return amount > 0 ? amount.toLocaleString('id-ID') : '';
  };

  const getPaymentStatusLabel = (status: SupplierTagihan['payment_status']) => {
    if (status === 'paid') return 'Lunas';
    if (status === 'partial') return 'Sebagian';
    return 'Belum Bayar';
  };

  const handleConfirmPayment = async () => {
    if (!confirmItem) return;

    try {
      setSubmitting(true);
      setActionError('');

      if (paymentMode === 'full') {
        await axios.put('/api/manager/tagihan-supplier/lunas', {
          supplier_name: confirmItem.supplier_name,
          arrival_date: confirmItem.arrival_date,
          supplier_code: confirmItem.supplier_code || confirmItem.code || '',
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

        await axios.put('/api/manager/tagihan-supplier/bayar-sebagian', {
          supplier_name: confirmItem.supplier_name,
          arrival_date: confirmItem.arrival_date,
          supplier_code: confirmItem.supplier_code || confirmItem.code || '',
          amount,
        });
      }

      setConfirmItem(null);
      setNotaDetail(null);
      setPaymentMode('full');
      setPartialAmount('');
      fetchTagihan();
    } catch (error: any) {
      setActionError(error.response?.data?.error || 'Error memproses pembayaran');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredList = tagihanList.filter((item) => {
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      const matchesSearch =
        item.supplier_name.toLowerCase().includes(term) ||
        item.nama_rekening.toLowerCase().includes(term) ||
        item.nama_bank.toLowerCase().includes(term) ||
        item.nomor_rekening.toLowerCase().includes(term);
      if (!matchesSearch) return false;
    }

    if (columnFilters.tanggal.trim()) {
      const dateDisplay = formatDateDisplayId(item.arrival_date).toLowerCase();
      if (!dateDisplay.includes(columnFilters.tanggal.trim().toLowerCase())) return false;
    }

    if (columnFilters.supplier.trim()) {
      if (!item.supplier_name.toLowerCase().includes(columnFilters.supplier.trim().toLowerCase())) {
        return false;
      }
    }

    if (columnFilters.rekening.trim()) {
      if (!item.nama_rekening.toLowerCase().includes(columnFilters.rekening.trim().toLowerCase())) {
        return false;
      }
    }

    if (columnFilters.banks.length > 0) {
      if (!columnFilters.banks.includes(item.nama_bank)) return false;
    }

    if (columnFilters.nomorRekening.trim()) {
      if (!item.nomor_rekening.toLowerCase().includes(columnFilters.nomorRekening.trim().toLowerCase())) {
        return false;
      }
    }

    return true;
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
        <h1>Tagihan Supplier</h1>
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
              placeholder="Cari supplier, rekening, atau bank..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          {hasActiveColumnFilters && (
            <button type="button" className="btn-clear-filters" onClick={clearColumnFilters}>
              Reset Filter
            </button>
          )}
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
              <th>Nama Supplier</th>
              <th>Nama Rekening</th>
              <th>Nama Bank</th>
              <th>Nomor Rekening</th>
              <th>Nominal Transfer</th>
              <th className="status-col">Status</th>
              <th className="action-col">Aksi</th>
            </tr>
            <tr className="column-filter-row">
              <th></th>
              <th>
                <input
                  type="text"
                  className="column-filter-input"
                  placeholder="Filter tanggal..."
                  value={columnFilters.tanggal}
                  onChange={(e) => setColumnFilters({ ...columnFilters, tanggal: e.target.value })}
                />
              </th>
              <th>
                <input
                  type="text"
                  className="column-filter-input"
                  placeholder="Filter supplier..."
                  value={columnFilters.supplier}
                  onChange={(e) => setColumnFilters({ ...columnFilters, supplier: e.target.value })}
                />
              </th>
              <th>
                <input
                  type="text"
                  className="column-filter-input"
                  placeholder="Filter rekening..."
                  value={columnFilters.rekening}
                  onChange={(e) => setColumnFilters({ ...columnFilters, rekening: e.target.value })}
                />
              </th>
              <th>
                <div className="bank-multiselect" ref={bankDropdownRef}>
                  <button
                    type="button"
                    className={`bank-multiselect-toggle ${columnFilters.banks.length > 0 ? 'has-value' : ''}`}
                    onClick={() => setBankDropdownOpen((open) => !open)}
                  >
                    {columnFilters.banks.length === 0
                      ? 'Pilih bank...'
                      : columnFilters.banks.length === 1
                        ? columnFilters.banks[0]
                        : `${columnFilters.banks.length} bank dipilih`}
                    <span className="bank-multiselect-caret">{bankDropdownOpen ? '▲' : '▼'}</span>
                  </button>
                  {bankDropdownOpen && (
                    <div className="bank-multiselect-dropdown">
                      {availableBanks.length === 0 ? (
                        <div className="bank-multiselect-empty">Tidak ada bank</div>
                      ) : (
                        <>
                          <label className="bank-multiselect-option bank-multiselect-all">
                            <input
                              type="checkbox"
                              checked={
                                availableBanks.length > 0 &&
                                availableBanks.every((bank) => columnFilters.banks.includes(bank))
                              }
                              onChange={(e) => {
                                setColumnFilters((prev) => ({
                                  ...prev,
                                  banks: e.target.checked ? [...availableBanks] : [],
                                }));
                              }}
                            />
                            <span>Semua bank</span>
                          </label>
                          {availableBanks.map((bank) => (
                            <label key={bank} className="bank-multiselect-option">
                              <input
                                type="checkbox"
                                checked={columnFilters.banks.includes(bank)}
                                onChange={() => toggleBankFilter(bank)}
                              />
                              <span>{bank}</span>
                            </label>
                          ))}
                        </>
                      )}
                      {columnFilters.banks.length > 0 && (
                        <button
                          type="button"
                          className="bank-multiselect-clear"
                          onClick={() => setColumnFilters((prev) => ({ ...prev, banks: [] }))}
                        >
                          Hapus pilihan
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </th>
              <th>
                <input
                  type="text"
                  className="column-filter-input"
                  placeholder="Filter no. rekening..."
                  value={columnFilters.nomorRekening}
                  onChange={(e) =>
                    setColumnFilters({ ...columnFilters, nomorRekening: e.target.value })
                  }
                />
              </th>
              <th></th>
              <th className="status-col"></th>
              <th className="action-col"></th>
            </tr>
          </thead>
          <tbody>
            {filteredList.length === 0 ? (
              <tr>
                <td colSpan={9} className="empty-state">Tidak ada data</td>
              </tr>
            ) : (
              filteredList.map((item, index) => (
                <tr
                  key={`${item.supplier_name}_${item.arrival_date}_${item.supplier_code || item.code || ''}`}
                  className="tagihan-row-clickable"
                  onClick={() => openNotaDetail(item)}
                >
                  <td>{index + 1}</td>
                  <td>{formatDateDisplayId(item.arrival_date)}</td>
                  <td>
                    {item.supplier_name}
                    {item.is_barter && (
                      <div>
                        <span className="barter-badge" title={item.barter_code || 'Barter'}>
                          Barter{item.barter_code ? ` ${item.barter_code}` : ''}
                        </span>
                      </div>
                    )}
                  </td>
                  <td>{item.nama_rekening}</td>
                  <td>{item.nama_bank}</td>
                  <td>{item.nomor_rekening}</td>
                  <td className="amount-outcome">
                    Rp {item.nominal.toLocaleString('id-ID')}
                    {item.payment_status === 'partial' && (
                      <div className="partial-payment-note">
                        dari Rp {item.nominal_total.toLocaleString('id-ID')}
                      </div>
                    )}
                  </td>
                  <td className="status-col">
                    <span className={`status-badge ${item.payment_status}`}>
                      {getPaymentStatusLabel(item.payment_status)}
                    </span>
                  </td>
                  <td className="action-col">
                    {item.payment_status !== 'paid' ? (
                      <button
                        className="btn-mark-paid"
                        onClick={(e) => openConfirmLunas(item, e)}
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
        <div className="confirm-overlay" {...overlayDismissProps(closeNotaDetail)}>
          <div className="nota-detail-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="confirm-header">
              <h3>Detail Nota Pembelian</h3>
              <button type="button" className="confirm-close" onClick={closeNotaDetail}>×</button>
            </div>
            <div className="nota-detail-body">
              <div className="confirm-details">
                <div className="confirm-row">
                  <span>Supplier</span>
                  <strong>{notaDetail.nota.supplier_name}</strong>
                </div>
                <div className="confirm-row">
                  <span>Tanggal</span>
                  <strong>{formatDateDisplayId(notaDetail.nota.arrival_date)}</strong>
                </div>
                <div className="confirm-row">
                  <span>Kode Nota</span>
                  <strong>{notaDetail.nota.code || '-'}</strong>
                </div>
                {notaDetail.nota.is_barter && (
                  <div className="confirm-row">
                    <span>Barter</span>
                    <strong>
                      <span className="barter-badge">{notaDetail.nota.barter_code || 'Barter'}</span>
                      {' '}
                      Tagihan = selisih yang kami bayar
                    </strong>
                  </div>
                )}
                <div className="confirm-row">
                  <span>Rekening</span>
                  <strong>
                    {notaDetail.nota.nama_rekening} — {notaDetail.nota.nama_bank} {notaDetail.nota.nomor_rekening}
                  </strong>
                </div>
                <div className="confirm-row">
                  <span>Total Berat</span>
                  <strong>{notaDetail.nota.total_weight} kg</strong>
                </div>
                <div className="confirm-row">
                  <span>Total Harga Barang</span>
                  <strong>Rp {notaDetail.nota.total_amount.toLocaleString('id-ID')}</strong>
                </div>
                {(notaDetail.nota.ongkos_lines || []).map((line, idx) => (
                  <div className="confirm-row" key={`ongkos-summary-${idx}`}>
                    <span>{line.label}</span>
                    <strong className="amount-outcome">
                      -Rp {line.total.toLocaleString('id-ID')}
                      {line.harga != null && line.harga > 0 ? ` (@${line.harga.toLocaleString('id-ID')}/kg)` : ''}
                    </strong>
                  </div>
                ))}
                {(notaDetail.nota.ongkos_total || 0) > 0 && (
                  <div className="confirm-row">
                    <span>Total Potongan Ongkos</span>
                    <strong className="amount-outcome">
                      -Rp {(notaDetail.nota.ongkos_total || 0).toLocaleString('id-ID')}
                    </strong>
                  </div>
                )}
                {notaDetail.nota.dp_awal > 0 && (
                  <>
                    <div className="confirm-row">
                      <span>DP Awal</span>
                      <strong>Rp {notaDetail.nota.dp_awal.toLocaleString('id-ID')}</strong>
                    </div>
                    <div className="confirm-row">
                      <span>Sisa DP</span>
                      <strong>Rp {notaDetail.nota.sisa_dp.toLocaleString('id-ID')}</strong>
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
                      <th>Barang</th>
                      <th>Berat (kg)</th>
                      <th>Harga/kg</th>
                      <th>Potongan</th>
                      <th>Total</th>
                      <th>Karung</th>
                      <th>Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {notaDetail.items.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="empty-state">Tidak ada barang</td>
                      </tr>
                    ) : (
                      notaDetail.items.map((item, idx) => (
                        <tr key={item.id}>
                          <td>{idx + 1}</td>
                          <td>{item.goods_name}</td>
                          <td>{item.weight}</td>
                          <td>Rp {(item.price_per_kg || 0).toLocaleString('id-ID')}</td>
                          <td>{item.potongan_persen ? `${item.potongan_persen}%` : '-'}</td>
                          <td>Rp {(item.total_price || 0).toLocaleString('id-ID')}</td>
                          <td>{item.jumlah_karung ?? '-'}</td>
                          <td>{item.information || '-'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {(notaDetail.nota.ongkos_lines || []).length > 0 && (
                <div className="nota-items-table">
                  <h4>Potongan Ongkos</h4>
                  <table>
                    <thead>
                      <tr>
                        <th>No</th>
                        <th>Keterangan</th>
                        <th>Harga/kg</th>
                        <th>Jumlah</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(notaDetail.nota.ongkos_lines || []).map((line, idx) => (
                        <tr key={`ongkos-row-${idx}`} className="ongkos-detail-row">
                          <td>{idx + 1}</td>
                          <td>{line.label}</td>
                          <td>
                            {line.harga != null && line.harga > 0
                              ? `Rp ${line.harga.toLocaleString('id-ID')}`
                              : '-'}
                          </td>
                          <td className="amount-outcome">-Rp {line.total.toLocaleString('id-ID')}</td>
                        </tr>
                      ))}
                      <tr className="ongkos-total-row">
                        <td colSpan={3}><strong>Total Potongan Ongkos</strong></td>
                        <td className="amount-outcome">
                          <strong>-Rp {(notaDetail.nota.ongkos_total || 0).toLocaleString('id-ID')}</strong>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              {notaDetail.return_items.length > 0 && (
                <div className="nota-items-table">
                  <h4>Barang Retur</h4>
                  <table>
                    <thead>
                      <tr>
                        <th>No</th>
                        <th>Barang</th>
                        <th>Berat (kg)</th>
                        <th>Alasan Retur</th>
                      </tr>
                    </thead>
                    <tbody>
                      {notaDetail.return_items.map((item, idx) => (
                        <tr key={item.id}>
                          <td>{idx + 1}</td>
                          <td>{item.goods_name}</td>
                          <td>{item.weight}</td>
                          <td>{item.return_reason || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="confirm-actions">
              {notaDetail.nota.payment_status !== 'paid' && (
                <button
                  type="button"
                  className="btn-confirm-ok"
                  onClick={() => openConfirmLunas(notaDetail.nota)}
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
        <div className="confirm-overlay" {...overlayDismissProps(closeConfirmLunas)}>
          <div className="confirm-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="confirm-header">
              <h3>Konfirmasi Pembayaran</h3>
              <button type="button" className="confirm-close" onClick={closeConfirmLunas} disabled={submitting}>
                ×
              </button>
            </div>
            <div className="confirm-body">
              <p className="confirm-message">
                Pilih jenis pembayaran untuk tagihan berikut:
              </p>
              <div className="confirm-details">
                <div className="confirm-row">
                  <span>Supplier</span>
                  <strong>{confirmItem.supplier_name}</strong>
                </div>
                <div className="confirm-row">
                  <span>Tanggal</span>
                  <strong>{formatDateDisplayId(confirmItem.arrival_date)}</strong>
                </div>
                <div className="confirm-row">
                  <span>Total Tagihan</span>
                  <strong>Rp {(confirmItem.nominal_total ?? confirmItem.nominal).toLocaleString('id-ID')}</strong>
                </div>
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
                {confirmItem.nama_bank !== '-' && (
                  <div className="confirm-row">
                    <span>Rekening</span>
                    <strong>{confirmItem.nama_rekening} — {confirmItem.nama_bank} {confirmItem.nomor_rekening}</strong>
                  </div>
                )}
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
              <button type="button" className="btn-confirm-cancel" onClick={closeConfirmLunas} disabled={submitting}>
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

export default TagihanSupplier;
