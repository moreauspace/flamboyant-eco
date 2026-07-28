import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import SearchableSelect from './SearchableSelect';
import { exportHtmlAsImage } from '../utils/exportDocumentImage';
import {
  buildNotaJasaGilingHtml,
  buildNotaSupplierGelasHtml,
  GELONDONG_MILLED_WAREHOUSE_CODE,
} from '../utils/notaGelondongHtml';
import './AccountingDashboard.css';
import './GelondongStock.css';

interface GelondongItem {
  id: number;
  jasa_giling_name: string;
  supplier_gelas_name?: string | null;
  goods_name: string;
  weight: number;
  jumlah_karung: number;
  arrival_date: string;
  departure_date?: string | null;
  information?: string | null;
  buy_price_per_kg?: number;
  buy_total?: number;
  ongkos_giling_per_kg?: number;
  ongkos_giling_total?: number;
  status: 'at_mill' | 'milled' | string;
  milled_date?: string | null;
  milled_goods_name?: string | null;
  milled_code?: string | null;
  milled_weight?: number | null;
  created_by_name?: string;
}

interface SummaryRow {
  goods_name: string;
  total_weight: number;
  total_karung: number;
}

type FilterStatus = 'all' | 'masuk' | 'keluar' | 'milled';

const getApiErrorMessage = (error: any, fallback: string) => {
  const status = error?.response?.status;
  const serverMessage = error?.response?.data?.error;
  if (serverMessage) return serverMessage;
  if (status === 404) {
    return 'Endpoint stok gelondong belum aktif. Restart server, lalu coba lagi.';
  }
  if (status === 401 || status === 403) {
    return 'Sesi login tidak valid. Silakan login ulang.';
  }
  if (!error?.response) {
    return 'Tidak terhubung ke server. Pastikan server sudah dijalankan.';
  }
  return fallback;
};

const formatDateId = (value?: string | null) => {
  if (!value) return '-';
  const parts = String(value).slice(0, 10).split('-');
  if (parts.length !== 3) return value;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const today = () => new Date().toISOString().slice(0, 10);

const formatNumber = (value: number) =>
  Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 3 });

const formatRp = (value: number) =>
  `Rp ${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;

const hasKeluar = (item: GelondongItem) =>
  Boolean(String(item.jasa_giling_name || '').trim());

const getPhase = (item: GelondongItem): 'masuk' | 'keluar' | 'milled' => {
  if (String(item.status) === 'milled') return 'milled';
  if (hasKeluar(item)) return 'keluar';
  return 'masuk';
};

const emptyMasukForm = {
  arrival_date: today(),
  supplier_gelas_name: '',
  goods_name: '',
  weight: '',
  jumlah_karung: '',
  buy_price_per_kg: '',
};

const emptyKeluarForm = {
  stock_id: '',
  departure_date: today(),
  jasa_giling_name: '',
  goods_name: '',
  weight: '',
  jumlah_karung: '',
  ongkos_giling_per_kg: '',
};

const emptyMillForm = {
  milled_goods_name: '',
  milled_code: GELONDONG_MILLED_WAREHOUSE_CODE,
  milled_date: today(),
  milled_weight: '',
  ongkos_giling_per_kg: '',
  information: '',
};

const GelondongStock: React.FC = () => {
  const [items, setItems] = useState<GelondongItem[]>([]);
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [availableForKeluar, setAvailableForKeluar] = useState<GelondongItem[]>([]);
  const [productTypes, setProductTypes] = useState<{ name: string; latest_price?: number | null }[]>([]);
  const [suppliers, setSuppliers] = useState<
    { id?: number; supplier_name: string; supplier_code?: string | null }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [filters, setFilters] = useState({ status: 'all' as FilterStatus, startDate: '', endDate: '' });
  const [showMasuk, setShowMasuk] = useState(false);
  const [showKeluar, setShowKeluar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [masukForm, setMasukForm] = useState(emptyMasukForm);
  const [keluarForm, setKeluarForm] = useState(emptyKeluarForm);
  const [millItem, setMillItem] = useState<GelondongItem | null>(null);
  const [millForm, setMillForm] = useState(emptyMillForm);

  const gelondongOptions = useMemo(() => {
    const names = productTypes
      .map((p) => p.name)
      .filter((name) => String(name).toUpperCase().includes('GELONDONG'));
    const unique = Array.from(new Set(names));
    if (unique.length === 0) {
      return [
        'GELONDONG GELAS BERSIH',
        'GELONDONG GELAS KOTOR',
        'GELONDONG TUTUP BERSIH',
        'GELONDONG TUTUP KOTOR',
      ];
    }
    return unique;
  }, [productTypes]);

  const supplierOptions = useMemo(
    () =>
      suppliers
        .filter((s) => String(s.supplier_name || '').trim())
        .map((s) => {
          const name = String(s.supplier_name || '').trim();
          const code = String(s.supplier_code || '').trim();
          return {
            value: String(s.id || `${name}__${code}`),
            label: code ? `${name} [${code}]` : name,
            name,
          };
        }),
    [suppliers]
  );

  const milledOptions = useMemo(
    () => productTypes.map((p) => p.name).filter(Boolean),
    [productTypes]
  );

  const getLatestPriceForGoods = (goodsName: string): number | null => {
    const match = productTypes.find(
      (item) => String(item.name || '').trim().toUpperCase() === String(goodsName || '').trim().toUpperCase()
    );
    const price = Number(match?.latest_price);
    return Number.isFinite(price) && price > 0 ? price : null;
  };

  const fetchItems = useCallback(async () => {
    try {
      setLoading(true);
      const params: Record<string, string> = { status: filters.status };
      if (filters.startDate) params.startDate = filters.startDate;
      if (filters.endDate) params.endDate = filters.endDate;
      const response = await axios.get('/api/purchasing/gelondong-stock', { params });
      setItems(response.data.data || []);
      setSummary(response.data.summary || []);
    } catch (error: any) {
      console.error('Error fetching gelondong stock:', error);
      alert(getApiErrorMessage(error, 'Gagal mengambil stok gelondong'));
      setItems([]);
      setSummary([]);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  const fetchAvailableForKeluar = useCallback(async () => {
    try {
      const response = await axios.get('/api/purchasing/gelondong-stock', {
        params: { status: 'masuk' },
      });
      setAvailableForKeluar(response.data.data || []);
    } catch {
      setAvailableForKeluar([]);
    }
  }, []);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  useEffect(() => {
    axios
      .get('/api/purchasing/product-types')
      .then((res) => setProductTypes(res.data.data || []))
      .catch(console.error);
    axios
      .get('/api/purchasing/suppliers')
      .then((res) => setSuppliers(res.data.data || []))
      .catch(console.error);
  }, []);

  const openMasukModal = () => {
    setMasukForm({ ...emptyMasukForm, arrival_date: today() });
    setShowKeluar(false);
    setShowMasuk(true);
  };

  const openKeluarModal = async (prefill?: GelondongItem) => {
    await fetchAvailableForKeluar();
    if (prefill) {
      setKeluarForm({
        stock_id: String(prefill.id),
        departure_date: today(),
        jasa_giling_name: '',
        goods_name: prefill.goods_name || '',
        weight: String(prefill.weight || ''),
        jumlah_karung: String(prefill.jumlah_karung || ''),
        ongkos_giling_per_kg: String(prefill.ongkos_giling_per_kg || ''),
      });
    } else {
      setKeluarForm({ ...emptyKeluarForm, departure_date: today() });
    }
    setShowMasuk(false);
    setShowKeluar(true);
  };

  const printNotaSupplier = async (item: GelondongItem) => {
    const supplierName = String(item.supplier_gelas_name || '').trim();
    if (!supplierName) {
      alert('Supplier kosong, tidak bisa cetak nota.');
      return;
    }
    const weight = Number(item.weight) || 0;
    const price = Number(item.buy_price_per_kg) || 0;
    const total = Number(item.buy_total) || weight * price;
    const html = buildNotaSupplierGelasHtml({
      supplier_name: supplierName,
      date: item.arrival_date,
      notaOrder: 1,
      items: [
        {
          goods_name: item.goods_name,
          bal: Number(item.jumlah_karung) || 0,
          kg: weight,
          price,
          total,
          information: item.information || '',
        },
      ],
      total_bal: Number(item.jumlah_karung) || 0,
      total_kg: weight,
      total_amount: total,
    });
    await exportHtmlAsImage(
      html,
      `nota-supplier-gelas-${item.arrival_date}-${supplierName}`,
      { download: false }
    );
  };

  const printNotaJasa = async (item: GelondongItem) => {
    const jasaName = String(item.jasa_giling_name || '').trim();
    if (!jasaName) {
      alert('Jasa giling belum diisi. Catat barang keluar dulu.');
      return;
    }
    const weight =
      item.status === 'milled' && Number(item.milled_weight) > 0
        ? Number(item.milled_weight)
        : Number(item.weight) || 0;
    const price = Number(item.ongkos_giling_per_kg) || 0;
    const total =
      item.status === 'milled' && Number(item.ongkos_giling_total) > 0
        ? Number(item.ongkos_giling_total)
        : weight * price;
    const html = buildNotaJasaGilingHtml({
      jasa_giling_name: jasaName,
      date: item.departure_date || item.milled_date || item.arrival_date,
      notaOrder: 1,
      supplier_gelas_name: item.supplier_gelas_name || '',
      items: [
        {
          goods_name: item.goods_name,
          bal: Number(item.jumlah_karung) || 0,
          kg: weight,
          price,
          total,
          information: item.information || '',
        },
      ],
      total_bal: Number(item.jumlah_karung) || 0,
      total_kg: weight,
      total_amount: total,
      milled_goods_name: item.milled_goods_name || '',
      milled_code: GELONDONG_MILLED_WAREHOUSE_CODE,
      milled_weight: Number(item.milled_weight) || 0,
    });
    await exportHtmlAsImage(
      html,
      `nota-jasa-giling-${item.departure_date || item.arrival_date}-${jasaName}`,
      { download: false }
    );
  };

  const handleSaveMasuk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !masukForm.supplier_gelas_name.trim() ||
      !masukForm.goods_name.trim() ||
      !masukForm.arrival_date
    ) {
      alert('Tanggal masuk, supplier, dan jenis barang wajib diisi');
      return;
    }
    try {
      setSaving(true);
      const response = await axios.post('/api/purchasing/gelondong-stock', {
        supplier_gelas_name: masukForm.supplier_gelas_name.trim(),
        goods_name: masukForm.goods_name.trim(),
        weight: parseFloat(masukForm.weight) || 0,
        jumlah_karung: parseInt(masukForm.jumlah_karung, 10) || 0,
        arrival_date: masukForm.arrival_date,
        buy_price_per_kg: parseFloat(masukForm.buy_price_per_kg) || 0,
      });
      setShowMasuk(false);
      setMasukForm({ ...emptyMasukForm, arrival_date: today() });
      await fetchItems();
      const saved = response.data.data as GelondongItem | undefined;
      if (saved) {
        await printNotaSupplier(saved);
      }
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal mencatat barang masuk'));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveKeluar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keluarForm.stock_id) {
      alert('Pilih barang masuk yang akan dikirim ke jasa giling');
      return;
    }
    if (!keluarForm.jasa_giling_name.trim() || !keluarForm.departure_date) {
      alert('Tanggal keluar dan jasa giling wajib diisi');
      return;
    }
    try {
      setSaving(true);
      const response = await axios.put(`/api/purchasing/gelondong-stock/${keluarForm.stock_id}/keluar`, {
        jasa_giling_name: keluarForm.jasa_giling_name.trim(),
        goods_name: keluarForm.goods_name.trim(),
        weight: parseFloat(keluarForm.weight) || 0,
        jumlah_karung: parseInt(keluarForm.jumlah_karung, 10) || 0,
        departure_date: keluarForm.departure_date,
        ongkos_giling_per_kg: parseFloat(keluarForm.ongkos_giling_per_kg) || 0,
      });
      setShowKeluar(false);
      setKeluarForm({ ...emptyKeluarForm, departure_date: today() });
      await fetchItems();
      const saved = response.data.data as GelondongItem | undefined;
      if (saved) {
        await printNotaJasa(saved);
      }
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal mencatat barang keluar'));
    } finally {
      setSaving(false);
    }
  };

  const openMillModal = (item: GelondongItem) => {
    setMillItem(item);
    setMillForm({
      milled_goods_name: '',
      milled_code: GELONDONG_MILLED_WAREHOUSE_CODE,
      milled_date: today(),
      milled_weight: String(item.weight || ''),
      ongkos_giling_per_kg: String(item.ongkos_giling_per_kg || ''),
      information: '',
    });
  };

  const handleMill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!millItem) return;
    if (!millForm.milled_goods_name.trim()) {
      alert('Nama barang hasil giling wajib diisi');
      return;
    }
    try {
      setBusyId(millItem.id);
      await axios.put(`/api/purchasing/gelondong-stock/${millItem.id}/milled`, {
        milled_goods_name: millForm.milled_goods_name.trim(),
        milled_code: GELONDONG_MILLED_WAREHOUSE_CODE,
        milled_date: millForm.milled_date,
        milled_weight: parseFloat(millForm.milled_weight) || 0,
        ongkos_giling_per_kg: parseFloat(millForm.ongkos_giling_per_kg) || 0,
        information: millForm.information.trim(),
      });
      setMillItem(null);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menandai sudah digiling'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (item: GelondongItem) => {
    const confirmed = window.confirm(
      `Kembalikan "${item.goods_name}" ke stok di jasa giling?\n\nStok gudang hasil giling (kode ${GELONDONG_MILLED_WAREHOUSE_CODE}) akan dihapus.`
    );
    if (!confirmed) return;
    try {
      setBusyId(item.id);
      await axios.put(`/api/purchasing/gelondong-stock/${item.id}/restore`);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal mengembalikan data'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: GelondongItem) => {
    const confirmed = window.confirm(
      `Hapus pencatatan gelondong "${item.goods_name}"?`
    );
    if (!confirmed) return;
    try {
      setBusyId(item.id);
      await axios.delete(`/api/purchasing/gelondong-stock/${item.id}`);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menghapus data'));
    } finally {
      setBusyId(null);
    }
  };

  const onSelectKeluarStock = (stockId: string) => {
    const stock = availableForKeluar.find((s) => String(s.id) === String(stockId));
    setKeluarForm({
      ...keluarForm,
      stock_id: stockId,
      goods_name: stock?.goods_name || '',
      weight: stock ? String(stock.weight || '') : '',
      jumlah_karung: stock ? String(stock.jumlah_karung || '') : '',
      ongkos_giling_per_kg: stock ? String(stock.ongkos_giling_per_kg || '') : keluarForm.ongkos_giling_per_kg,
    });
  };

  const previewMasukTotal =
    (parseFloat(masukForm.weight) || 0) * (parseFloat(masukForm.buy_price_per_kg) || 0);

  const previewKeluarTotal =
    (parseFloat(keluarForm.weight) || 0) * (parseFloat(keluarForm.ongkos_giling_per_kg) || 0);

  const millCostPreview = (() => {
    if (!millItem) {
      return { susut: 0, buyTotal: 0, ongkosTotal: 0, hppTotal: 0, hppPerKg: 0, outWeight: 0 };
    }
    const inWeight = Number(millItem.weight) || 0;
    const outWeight = parseFloat(millForm.milled_weight) || 0;
    const buyTotal =
      Number(millItem.buy_total) > 0
        ? Number(millItem.buy_total)
        : inWeight * (Number(millItem.buy_price_per_kg) || 0);
    const ongkosRate = parseFloat(millForm.ongkos_giling_per_kg) || 0;
    const ongkosTotal = outWeight * ongkosRate;
    const hppTotal = buyTotal + ongkosTotal;
    const hppPerKg = outWeight > 0 ? Math.round((hppTotal / outWeight) * 100) / 100 : 0;
    return {
      susut: Math.max(0, inWeight - outWeight),
      buyTotal,
      ongkosTotal,
      hppTotal,
      hppPerKg,
      outWeight,
    };
  })();

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <div>
            <h2>Stok Gelondong</h2>
            <p className="section-desc">
              Mutasi masuk dari supplier &amp; keluar ke jasa giling · Setiap transaksi otomatis membuat nota ·
              Setelah digiling masuk stok gudang
            </p>
          </div>
          <div className="section-actions">
            <button type="button" className="btn-secondary" onClick={() => openKeluarModal()}>
              + Barang Keluar
            </button>
            <button type="button" className="btn-primary" onClick={openMasukModal}>
              + Barang Masuk
            </button>
          </div>
        </div>

        {summary.length > 0 && (
          <div className="stats-grid" style={{ marginBottom: 16 }}>
            {summary.map((row) => (
              <div className="stat-card" key={row.goods_name}>
                <div className="stat-info">
                  <h3>{row.goods_name}</h3>
                  <p className="stat-value">{formatNumber(Number(row.total_weight))} kg</p>
                  <small>{formatNumber(Number(row.total_karung))} karung</small>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="filters">
          <div className="filter-group">
            <label>Status</label>
            <select
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value as FilterStatus })}
            >
              <option value="all">Semua</option>
              <option value="masuk">Masuk (belum keluar)</option>
              <option value="keluar">Keluar (di jasa giling)</option>
              <option value="milled">Sudah digiling</option>
            </select>
          </div>
          <div className="filter-group">
            <label>Dari</label>
            <input
              type="date"
              value={filters.startDate}
              onChange={(e) => setFilters({ ...filters, startDate: e.target.value })}
            />
          </div>
          <div className="filter-group">
            <label>Sampai</label>
            <input
              type="date"
              value={filters.endDate}
              onChange={(e) => setFilters({ ...filters, endDate: e.target.value })}
            />
          </div>
        </div>

        {showMasuk && (
          <div className="acct-modal-overlay" onClick={() => setShowMasuk(false)}>
            <div className="acct-modal" onClick={(e) => e.stopPropagation()}>
              <div className="acct-modal-header">
                <h3>Barang Masuk</h3>
                <button type="button" className="acct-modal-close" onClick={() => setShowMasuk(false)} aria-label="Tutup">
                  ×
                </button>
              </div>
              <p className="acct-modal-hint">
                Catat gelondong dari supplier. Setelah disimpan, nota supplier otomatis dibuat.
              </p>
              <form onSubmit={handleSaveMasuk}>
                <div className="form-row">
                  <div className="form-group">
                    <label>Tanggal Masuk *</label>
                    <input
                      type="date"
                      value={masukForm.arrival_date}
                      onChange={(e) => setMasukForm({ ...masukForm, arrival_date: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Supplier *</label>
                    <SearchableSelect
                      value={
                        (() => {
                          const match = suppliers.find(
                            (s) =>
                              String(s.supplier_name || '').trim() === masukForm.supplier_gelas_name.trim()
                          );
                          return match ? String(match.id || match.supplier_name) : '';
                        })()
                      }
                      onChange={(value) => {
                        const selected = suppliers.find((s) => String(s.id) === String(value));
                        setMasukForm({
                          ...masukForm,
                          supplier_gelas_name: selected?.supplier_name || value,
                        });
                      }}
                      options={supplierOptions}
                      placeholder="Pilih supplier"
                      searchPlaceholder="Cari supplier..."
                      required
                    />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Jenis Barang *</label>
                    <SearchableSelect
                      value={masukForm.goods_name}
                      onChange={(value) => {
                        const latest = getLatestPriceForGoods(value);
                        setMasukForm({
                          ...masukForm,
                          goods_name: value,
                          buy_price_per_kg:
                            latest != null ? String(latest) : masukForm.buy_price_per_kg,
                        });
                      }}
                      options={gelondongOptions.map((name) => ({ value: name, label: name }))}
                      placeholder="Pilih jenis gelondong"
                    />
                  </div>
                  <div className="form-group">
                    <label>Harga / kg *</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={masukForm.buy_price_per_kg}
                      onChange={(e) => setMasukForm({ ...masukForm, buy_price_per_kg: e.target.value })}
                      placeholder="0"
                      required
                    />
                    <small className="field-hint">Total: {formatRp(previewMasukTotal)}</small>
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Tonase (kg) *</label>
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      value={masukForm.weight}
                      onChange={(e) => setMasukForm({ ...masukForm, weight: e.target.value })}
                      placeholder="0"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Jumlah Karung *</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={masukForm.jumlah_karung}
                      onChange={(e) => setMasukForm({ ...masukForm, jumlah_karung: e.target.value })}
                      placeholder="0"
                      required
                    />
                  </div>
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn-primary" disabled={saving}>
                    {saving ? 'Menyimpan…' : 'Simpan & Buat Nota'}
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setShowMasuk(false)}>
                    Batal
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {showKeluar && (
          <div className="acct-modal-overlay" onClick={() => setShowKeluar(false)}>
            <div className="acct-modal" onClick={(e) => e.stopPropagation()}>
              <div className="acct-modal-header">
                <h3>Barang Keluar</h3>
                <button type="button" className="acct-modal-close" onClick={() => setShowKeluar(false)} aria-label="Tutup">
                  ×
                </button>
              </div>
              <p className="acct-modal-hint">
                Kirim gelondong ke jasa giling. Setelah disimpan, nota jasa giling otomatis dibuat.
              </p>
              <form onSubmit={handleSaveKeluar}>
                <div className="form-group">
                  <label>Pilih Barang Masuk *</label>
                  <select
                    value={keluarForm.stock_id}
                    onChange={(e) => onSelectKeluarStock(e.target.value)}
                    required
                  >
                    <option value="">Pilih stok masuk</option>
                    {availableForKeluar.map((s) => (
                      <option key={s.id} value={s.id}>
                        #{s.id} · {formatDateId(s.arrival_date)} · {s.supplier_gelas_name || '-'} ·{' '}
                        {s.goods_name} · {formatNumber(Number(s.weight))} kg
                      </option>
                    ))}
                  </select>
                  {availableForKeluar.length === 0 && (
                    <small className="field-hint">Tidak ada stok masuk yang belum keluar. Catat barang masuk dulu.</small>
                  )}
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Tanggal Keluar *</label>
                    <input
                      type="date"
                      value={keluarForm.departure_date}
                      onChange={(e) => setKeluarForm({ ...keluarForm, departure_date: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Jasa Giling *</label>
                    <input
                      type="text"
                      value={keluarForm.jasa_giling_name}
                      onChange={(e) =>
                        setKeluarForm({ ...keluarForm, jasa_giling_name: e.target.value.toUpperCase() })
                      }
                      placeholder="Nama jasa giling"
                      required
                    />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Jenis Barang *</label>
                    <SearchableSelect
                      value={keluarForm.goods_name}
                      onChange={(value) => setKeluarForm({ ...keluarForm, goods_name: value })}
                      options={gelondongOptions.map((name) => ({ value: name, label: name }))}
                      placeholder="Jenis gelondong"
                    />
                  </div>
                  <div className="form-group">
                    <label>Harga / kg (ongkos) *</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={keluarForm.ongkos_giling_per_kg}
                      onChange={(e) => setKeluarForm({ ...keluarForm, ongkos_giling_per_kg: e.target.value })}
                      placeholder="0"
                      required
                    />
                    <small className="field-hint">Total: {formatRp(previewKeluarTotal)}</small>
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Tonase (kg) *</label>
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      value={keluarForm.weight}
                      onChange={(e) => setKeluarForm({ ...keluarForm, weight: e.target.value })}
                      placeholder="0"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Jumlah Karung *</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={keluarForm.jumlah_karung}
                      onChange={(e) => setKeluarForm({ ...keluarForm, jumlah_karung: e.target.value })}
                      placeholder="0"
                      required
                    />
                  </div>
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn-primary" disabled={saving || availableForKeluar.length === 0}>
                    {saving ? 'Menyimpan…' : 'Simpan & Buat Nota'}
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setShowKeluar(false)}>
                    Batal
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Arah</th>
                <th>Supplier / Jasa</th>
                <th>Jenis Barang</th>
                <th>Tonase</th>
                <th>Karung</th>
                <th>Harga</th>
                <th>Keterangan</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9} className="empty-state">
                    Memuat...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="empty-state">
                    Belum ada mutasi gelondong
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const phase = getPhase(item);
                  const dateShown =
                    phase === 'milled'
                      ? item.milled_date || item.departure_date || item.arrival_date
                      : phase === 'keluar'
                        ? item.departure_date || item.arrival_date
                        : item.arrival_date;
                  const party =
                    phase === 'masuk'
                      ? item.supplier_gelas_name || '-'
                      : item.jasa_giling_name || item.supplier_gelas_name || '-';
                  const price =
                    phase === 'masuk'
                      ? Number(item.buy_price_per_kg) || 0
                      : Number(item.ongkos_giling_per_kg) || 0;

                  return (
                    <tr key={item.id}>
                      <td>{formatDateId(dateShown)}</td>
                      <td>
                        <span
                          className={`type-badge ${
                            phase === 'masuk' ? 'income' : phase === 'keluar' ? 'outcome' : 'milled'
                          }`}
                        >
                          {phase === 'masuk' ? 'Masuk' : phase === 'keluar' ? 'Keluar' : 'Digiling'}
                        </span>
                      </td>
                      <td>{party}</td>
                      <td>
                        {item.goods_name}
                        {phase === 'milled' && item.milled_goods_name && (
                          <div>
                            <small>→ {item.milled_goods_name} ({GELONDONG_MILLED_WAREHOUSE_CODE})</small>
                          </div>
                        )}
                      </td>
                      <td className={phase === 'masuk' ? 'amount-income' : 'amount-outcome'}>
                        {phase === 'masuk' ? '+' : '-'} {formatNumber(Number(item.weight))} kg
                      </td>
                      <td>{formatNumber(Number(item.jumlah_karung))}</td>
                      <td>{formatRp(price)}/kg</td>
                      <td>{item.information || '-'}</td>
                      <td>
                        <div className="gelondong-mutasi-actions">
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => printNotaSupplier(item)}
                            title="Cetak Nota Supplier"
                          >
                            Nota Masuk
                          </button>
                          {hasKeluar(item) && (
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() => printNotaJasa(item)}
                              title="Cetak Nota Jasa Giling"
                            >
                              Nota Keluar
                            </button>
                          )}
                          {phase === 'masuk' && (
                            <>
                              <button
                                type="button"
                                className="btn-primary"
                                onClick={() => openKeluarModal(item)}
                              >
                                Keluar
                              </button>
                              <button
                                type="button"
                                className="btn-delete"
                                onClick={() => handleDelete(item)}
                                disabled={busyId === item.id}
                              >
                                Hapus
                              </button>
                            </>
                          )}
                          {phase === 'keluar' && (
                            <button
                              type="button"
                              className="btn-primary"
                              onClick={() => openMillModal(item)}
                              disabled={busyId === item.id}
                            >
                              Sudah Digiling
                            </button>
                          )}
                          {phase === 'milled' && (
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() => handleRestore(item)}
                              disabled={busyId === item.id}
                            >
                              {busyId === item.id ? 'Menyimpan...' : 'Kembalikan'}
                            </button>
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
      </div>

      {millItem && (
        <div className="acct-modal-overlay" onClick={() => setMillItem(null)}>
          <div className="acct-modal" onClick={(e) => e.stopPropagation()}>
            <div className="acct-modal-header">
              <h3>Sudah Digiling → Masuk Stok Gudang</h3>
              <button type="button" className="acct-modal-close" onClick={() => setMillItem(null)} aria-label="Tutup">
                ×
              </button>
            </div>
            <p className="acct-modal-hint">
              Dari <strong>{millItem.goods_name}</strong> · masuk{' '}
              <strong>{formatNumber(Number(millItem.weight))} kg</strong> · beli{' '}
              {formatRp(
                Number(millItem.buy_total) ||
                  Number(millItem.weight) * Number(millItem.buy_price_per_kg || 0)
              )}
              .
              <br />
              Susut = selisih kg saja. HPP gudang = (total beli + ongkos atas kg hasil) ÷ kg hasil.
            </p>
            <form onSubmit={handleMill}>
              <div className="form-row">
                <div className="form-group">
                  <label>Nama Barang Hasil Giling *</label>
                  <SearchableSelect
                    value={millForm.milled_goods_name}
                    onChange={(value) => setMillForm({ ...millForm, milled_goods_name: value })}
                    options={milledOptions.map((name) => ({ value: name, label: name }))}
                    placeholder="Contoh: GELAS A / TUTUP"
                  />
                </div>
                <div className="form-group">
                  <label>Kode Gudang</label>
                  <input type="text" value={GELONDONG_MILLED_WAREHOUSE_CODE} readOnly />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Tanggal Digiling *</label>
                  <input
                    type="date"
                    value={millForm.milled_date}
                    onChange={(e) => setMillForm({ ...millForm, milled_date: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Berat Hasil Giling (kg) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    max={Number(millItem.weight) || undefined}
                    value={millForm.milled_weight}
                    onChange={(e) => setMillForm({ ...millForm, milled_weight: e.target.value })}
                    required
                  />
                  <small className="field-hint">Susut: {formatNumber(millCostPreview.susut)} kg</small>
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Ongkos Giling/kg *</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={millForm.ongkos_giling_per_kg}
                    onChange={(e) => setMillForm({ ...millForm, ongkos_giling_per_kg: e.target.value })}
                    placeholder="1000"
                    required
                  />
                  <small className="field-hint">
                    Total ongkos: {formatRp(millCostPreview.ongkosTotal)}
                  </small>
                </div>
                <div className="form-group">
                  <label>Keterangan</label>
                  <input
                    type="text"
                    value={millForm.information}
                    onChange={(e) => setMillForm({ ...millForm, information: e.target.value })}
                    placeholder="Opsional"
                  />
                </div>
              </div>

              <div className="gelondong-stock-hpp-box">
                <div>
                  <span>Total beli gelondong</span>
                  <strong>{formatRp(millCostPreview.buyTotal)}</strong>
                </div>
                <div>
                  <span>+ Ongkos giling</span>
                  <strong>{formatRp(millCostPreview.ongkosTotal)}</strong>
                </div>
                <div>
                  <span>= Total beban</span>
                  <strong>{formatRp(millCostPreview.hppTotal)}</strong>
                </div>
                <div className="gelondong-stock-hpp-result">
                  <span>HPP / kg masuk gudang ({formatNumber(millCostPreview.outWeight)} kg)</span>
                  <strong>
                    Rp{' '}
                    {millCostPreview.hppPerKg.toLocaleString('id-ID', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </strong>
                </div>
              </div>

              <div className="form-actions">
                <button type="submit" className="btn-primary" disabled={busyId === millItem.id}>
                  {busyId === millItem.id ? 'Menyimpan...' : 'Masukkan ke Stok Gudang'}
                </button>
                <button type="button" className="btn-secondary" onClick={() => setMillItem(null)}>
                  Batal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default GelondongStock;
