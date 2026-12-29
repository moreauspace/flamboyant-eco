import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import {
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from 'recharts';
import './DemandForecast.css';

const API_BASE = '/api/sales/demand-forecast';

const METHOD_LABELS: Record<string, string> = {
  auto: 'Auto (error terendah)',
  dma: 'DMA 3×3',
  dma3: 'DMA 3×3',
  dma4: 'DMA 4×4',
  des: 'DES α=0,3',
  des03: 'DES α=0,3',
  des04: 'DES α=0,4',
  linear: 'Regresi Linear'
};

const METHOD_OPTIONS = [
  { value: 'auto', label: METHOD_LABELS.auto },
  { value: 'dma3', label: METHOD_LABELS.dma3 },
  { value: 'dma4', label: METHOD_LABELS.dma4 },
  { value: 'des03', label: METHOD_LABELS.des03 },
  { value: 'des04', label: METHOD_LABELS.des04 },
  { value: 'linear', label: METHOD_LABELS.linear }
];

interface ProductType {
  id: number;
  name: string;
}

interface ForecastCategory {
  category: string;
  products: string[];
}

interface ActualHistoryData {
  category: string;
  member_products: string[];
  history: SeriesPoint[];
  months: number;
  total: number;
}

interface DemandRecord {
  id: number;
  product_name: string;
  record_date: string;
  quantity: number;
  unit: string;
  notes?: string | null;
}

interface SeriesPoint {
  date: string;
  value: number;
}

interface ForecastPoint {
  date: string;
  value: number;
  lower: number;
  upper: number;
}

interface MethodComparison {
  method: string;
  mape: number | null;
  mse: number | null;
}

interface ForecastResult {
  id?: number;
  product_name: string;
  category?: string;
  member_products?: string[];
  method: string;
  method_label: string;
  horizon_months: number;
  history: SeriesPoint[];
  points: ForecastPoint[];
  mape: number | null;
  mse: number | null;
  intercept?: number | null;
  slope?: number | null;
  alpha?: number | null;
  window?: number | null;
  comparison: MethodComparison[];
}

interface SavedForecast {
  id: number;
  product_name: string;
  method: string;
  method_label: string;
  horizon_months: number;
  forecast_date: string;
  mape: number | null;
  mse: number | null;
  created_at: string;
  result: ForecastResult | null;
}

const numberFormatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const tonFormatter = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

const formatNumber = (value: number | null | undefined) =>
  (value === null || value === undefined || !Number.isFinite(value) ? '-' : numberFormatter.format(value));

const formatTon = (value: number | null | undefined) =>
  (value === null || value === undefined || !Number.isFinite(value) ? '-' : tonFormatter.format(value));

const formatMonthLabel = (dateStr: string) => {
  const date = new Date(`${String(dateStr).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', { year: 'numeric', month: 'short' }).format(date);
};

const currentMonthValue = () => new Date().toISOString().slice(0, 7);

const mapeClass = (value: number | null) => {
  if (value === null || !Number.isFinite(value)) return '';
  if (value <= 10) return 'good';
  if (value <= 25) return 'warn';
  return 'bad';
};

const readFileAsBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').split(',').pop() || '');
    reader.onerror = () => reject(new Error('Gagal membaca file'));
    reader.readAsDataURL(file);
  });

const extractErrorMessage = (error: unknown, fallback: string) => {
  const axiosError = error as { response?: { data?: { error?: string } } };
  return axiosError?.response?.data?.error || fallback;
};

const emptyForm = {
  product_name: '',
  record_month: currentMonthValue(),
  quantity: '',
  notes: ''
};

const DemandForecast: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'data' | 'forecast'>('data');
  const [products, setProducts] = useState<ProductType[]>([]);
  const [categories, setCategories] = useState<ForecastCategory[]>([]);
  const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // --- Data Demand
  const [demandFilter, setDemandFilter] = useState('');
  const [demandRows, setDemandRows] = useState<DemandRecord[]>([]);
  const [loadingDemand, setLoadingDemand] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [importUnit, setImportUnit] = useState<'ton' | 'kg'>('ton');
  const [importing, setImporting] = useState(false);
  const [syncingOutgoing, setSyncingOutgoing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // --- Forecast
  const [forecastCategory, setForecastCategory] = useState('');
  const [method, setMethod] = useState('auto');
  const [horizon, setHorizon] = useState(3);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ForecastResult | null>(null);
  const [savedForecasts, setSavedForecasts] = useState<SavedForecast[]>([]);
  const [actualHistory, setActualHistory] = useState<ActualHistoryData | null>(null);
  const [loadingActual, setLoadingActual] = useState(false);

  const notify = useCallback((type: 'error' | 'success', text: string) => {
    setMessage({ type, text });
  }, []);

  const fetchProducts = useCallback(async () => {
    try {
      const response = await axios.get(`${API_BASE}/products`);
      setProducts(response.data.data || []);
    } catch (error) {
      notify('error', extractErrorMessage(error, 'Gagal memuat jenis barang'));
    }
  }, [notify]);

  const fetchCategories = useCallback(async () => {
    try {
      const response = await axios.get(`${API_BASE}/categories`);
      setCategories(response.data.data || []);
    } catch (error) {
      notify('error', extractErrorMessage(error, 'Gagal memuat kategori forecast'));
    }
  }, [notify]);

  const fetchDemand = useCallback(async () => {
    setLoadingDemand(true);
    try {
      const response = await axios.get(`${API_BASE}/demand`, {
        params: demandFilter ? { product_name: demandFilter } : {}
      });
      setDemandRows(response.data.data || []);
      setSelectedIds([]);
    } catch (error) {
      notify('error', extractErrorMessage(error, 'Gagal memuat data demand'));
    } finally {
      setLoadingDemand(false);
    }
  }, [demandFilter, notify]);

  const fetchSavedForecasts = useCallback(async () => {
    try {
      const response = await axios.get(`${API_BASE}/saved`);
      setSavedForecasts(response.data.data || []);
    } catch (error) {
      notify('error', extractErrorMessage(error, 'Gagal memuat forecast tersimpan'));
    }
  }, [notify]);

  const fetchActualHistory = useCallback(async (category: string) => {
    if (!category) {
      setActualHistory(null);
      return;
    }
    setLoadingActual(true);
    try {
      const response = await axios.get(`${API_BASE}/history`, {
        params: { category }
      });
      setActualHistory(response.data.data || null);
    } catch (error) {
      setActualHistory(null);
      notify('error', extractErrorMessage(error, 'Gagal memuat grafik demand aktual'));
    } finally {
      setLoadingActual(false);
    }
  }, [notify]);

  useEffect(() => {
    fetchProducts();
    fetchCategories();
    fetchSavedForecasts();
  }, [fetchProducts, fetchCategories, fetchSavedForecasts]);

  useEffect(() => {
    fetchDemand();
  }, [fetchDemand]);

  useEffect(() => {
    setResult(null);
    fetchActualHistory(forecastCategory);
  }, [forecastCategory, fetchActualHistory]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 6000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const productOptions = useMemo(() => {
    const names = new Set(products.map((product) => product.name));
    demandRows.forEach((row) => names.add(row.product_name));
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [products, demandRows]);

  const demandRowsVisible = useMemo(
    () => demandRows.filter((row) => Number(row.quantity) > 0),
    [demandRows]
  );

  const totalQuantity = useMemo(
    () => demandRowsVisible.reduce((sum, row) => sum + Number(row.quantity), 0),
    [demandRowsVisible]
  );

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
  };

  const handleSubmitDemand = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.product_name || !form.record_month || form.quantity === '') {
      notify('error', 'Jenis barang, periode, dan jumlah wajib diisi');
      return;
    }
    if (!(Number(form.quantity) > 0)) {
      notify('error', 'Jumlah demand harus lebih dari 0. Dt = 0 membuat MAPE tidak terdefinisi.');
      return;
    }

    setSaving(true);
    const payload = {
      product_name: form.product_name,
      record_date: form.record_month,
      quantity: form.quantity,
      unit: 'ton',
      notes: form.notes
    };

    try {
      if (editingId) {
        await axios.put(`${API_BASE}/demand/${editingId}`, payload);
        notify('success', 'Data demand diperbarui');
      } else {
        await axios.post(`${API_BASE}/demand`, { items: [payload] });
        notify('success', 'Data demand tersimpan');
      }
      resetForm();
      await fetchDemand();
    } catch (error) {
      notify('error', extractErrorMessage(error, 'Gagal menyimpan data demand'));
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (row: DemandRecord) => {
    setEditingId(row.id);
    setForm({
      product_name: row.product_name,
      record_month: row.record_date.slice(0, 7),
      quantity: String(row.quantity),
      notes: row.notes || ''
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (ids: number[]) => {
    if (!ids.length) return;
    const confirmed = window.confirm(
      ids.length === 1 ? 'Hapus data demand ini?' : `Hapus ${ids.length} data demand terpilih?`
    );
    if (!confirmed) return;

    try {
      await axios.delete(`${API_BASE}/demand`, { params: { ids: ids.join(',') } });
      notify('success', 'Data demand dihapus');
      if (editingId && ids.includes(editingId)) resetForm();
      await fetchDemand();
    } catch (error) {
      notify('error', extractErrorMessage(error, 'Gagal menghapus data demand'));
    }
  };

  const toggleSelected = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    setSelectedIds((prev) =>
      (prev.length === demandRowsVisible.length ? [] : demandRowsVisible.map((row) => row.id))
    );
  };

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    setImporting(true);
    let totalSaved = 0;
    const errors: string[] = [];

    try {
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        try {
          const fileBase64 = await readFileAsBase64(file);
          const response = await axios.post(`${API_BASE}/import`, {
            file_base64: fileBase64,
            unit: importUnit,
          });
          const saved = Number(response.data?.saved);
          if (Number.isFinite(saved) && saved > 0) {
            totalSaved += saved;
          } else {
            const match = String(response.data?.message || '').match(/(\d+)/);
            totalSaved += match ? Number(match[1]) : 0;
          }
        } catch (error) {
          errors.push(`${file.name}: ${extractErrorMessage(error, 'gagal')}`);
        }
      }

      await fetchDemand();
      await fetchCategories();
      if (forecastCategory) await fetchActualHistory(forecastCategory);

      if (errors.length === 0) {
        notify(
          'success',
          files.length === 1
            ? `${totalSaved} baris demand berhasil diimport`
            : `${files.length} file berhasil diimport (${totalSaved} baris)`
        );
      } else if (errors.length < files.length) {
        notify(
          'success',
          `${files.length - errors.length}/${files.length} file berhasil (${totalSaved} baris). Gagal: ${errors.join('; ')}`
        );
      } else {
        notify('error', `Semua file gagal diimport. ${errors.join('; ')}`);
      }
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSyncFromOutgoing = async () => {
    setSyncingOutgoing(true);
    try {
      const response = await axios.post(`${API_BASE}/sync-from-outgoing`);
      notify('success', response.data.message || 'Sinkronisasi dari stok keluar selesai');
      await fetchDemand();
      await fetchCategories();
      if (forecastCategory) await fetchActualHistory(forecastCategory);
    } catch (error) {
      notify('error', extractErrorMessage(error, 'Gagal sinkronisasi dari stok keluar'));
    } finally {
      setSyncingOutgoing(false);
    }
  };

  const handleRunForecast = async (save: boolean) => {
    if (!forecastCategory) {
      notify('error', 'Pilih kategori barang terlebih dahulu');
      return;
    }

    setRunning(true);
    try {
      const response = await axios.post(`${API_BASE}/run`, {
        product_name: forecastCategory,
        category: forecastCategory,
        method,
        horizon_months: horizon,
        save
      });
      setResult(response.data.data);
      notify('success', save ? 'Forecast dijalankan dan disimpan' : 'Forecast berhasil dijalankan');
      if (save) await fetchSavedForecasts();
    } catch (error) {
      setResult(null);
      notify('error', extractErrorMessage(error, 'Gagal menjalankan forecast'));
    } finally {
      setRunning(false);
    }
  };

  const handleDeleteSaved = async (id: number) => {
    if (!window.confirm('Hapus forecast tersimpan ini?')) return;
    try {
      await axios.delete(`${API_BASE}/saved`, { params: { ids: String(id) } });
      notify('success', 'Forecast dihapus');
      await fetchSavedForecasts();
    } catch (error) {
      notify('error', extractErrorMessage(error, 'Gagal menghapus forecast'));
    }
  };

  const chartData = useMemo(() => {
    if (!result) return [];
    const history = result.history || [];
    const points = result.points || [];

    const rows: Array<{
      label: string;
      aktual: number | null;
      forecast: number | null;
      range: [number, number] | null;
    }> = history.map((point, index) => ({
      label: formatMonthLabel(point.date),
      aktual: point.value,
      // Sambungkan garis forecast mulai dari titik historis terakhir
      forecast: index === history.length - 1 ? point.value : null,
      range: null
    }));

    points.forEach((point) => {
      rows.push({
        label: formatMonthLabel(point.date),
        aktual: null,
        forecast: point.value,
        range: [point.lower, point.upper]
      });
    });

    return rows;
  }, [result]);

  const actualChartData = useMemo(
    () =>
      (actualHistory?.history || []).map((point) => ({
        label: formatMonthLabel(point.date),
        aktual: point.value
      })),
    [actualHistory]
  );

  const forecastTotal = useMemo(
    () => (result?.points || []).reduce((sum, point) => sum + (Number(point.value) || 0), 0),
    [result]
  );

  const renderDataTab = () => (
    <>
      <div className="df-card">
        <h3>{editingId ? 'Ubah Data Demand' : 'Tambah Data Demand'}</h3>
        <p className="df-card-subtitle">
          Data demand dicatat per bulan dalam satuan ton. Menyimpan periode yang sama akan menimpa data lama.
        </p>
        <form onSubmit={handleSubmitDemand}>
          <div className="df-form-grid">
            <div className="form-group">
              <label>Jenis Barang</label>
              <select
                value={form.product_name}
                onChange={(e) => setForm({ ...form, product_name: e.target.value })}
              >
                <option value="">-- Pilih Jenis Barang --</option>
                {productOptions.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>Periode (Bulan)</label>
              <input
                type="month"
                min="2010-01"
                max={`${new Date().getFullYear() + 2}-12`}
                value={form.record_month}
                onChange={(e) => setForm({ ...form, record_month: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label>Jumlah (ton)</label>
              <input
                type="number"
                step="0.001"
                min="0"
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                placeholder="0"
              />
            </div>
            <div className="form-group">
              <label>Keterangan</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Opsional"
              />
            </div>
          </div>
          <div className="df-actions" style={{ marginTop: 18 }}>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? 'Menyimpan...' : editingId ? 'Simpan Perubahan' : 'Tambah Data'}
            </button>
            {editingId && (
              <button type="button" className="btn-secondary" onClick={resetForm}>
                Batal
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="df-card">
        <h3>Import Data</h3>
        <p className="df-card-subtitle">
          Mendukung file .xlsx, .xls, dan .csv (bisa pilih lebih dari satu sekaligus). Format bulanan:
          kolom jenis barang + kolom per bulan ("Januari 2025", "Februari 2025", ...), atau format baris:
          Jenis Barang, Tanggal, Jumlah. Header bulan harus teks periode (bukan angka tonase).
          Pilih satuan Kg bila file memakai kilogram (otomatis dibagi 1.000 menjadi ton).
        </p>
        <div className="df-form-grid">
          <div className="form-group">
            <label>Satuan pada File</label>
            <select value={importUnit} onChange={(e) => setImportUnit(e.target.value as 'ton' | 'kg')}>
              <option value="ton">Ton</option>
              <option value="kg">Kg (dikonversi ke ton)</option>
            </select>
          </div>
          <div className="form-group">
            <label>Pilih File</label>
            <input
              ref={fileInputRef}
              className="df-file-input"
              type="file"
              accept=".xlsx,.xls,.csv"
              multiple
              onChange={handleImport}
              disabled={importing}
            />
          </div>
        </div>
        {importing && (
          <p className="df-hint" style={{ marginTop: 12 }}>
            Mengunggah dan memproses file...
          </p>
        )}
      </div>

      <div className="df-card">
        <h3>Sinkron dari Stok Keluar</h3>
        <p className="df-card-subtitle">
          Demand bulanan dihitung otomatis dari total barang keluar (kg → ton). Setiap catatan barang
          keluar baru/ubah/hapus akan memperbarui demand. Gunakan tombol ini untuk menyelaraskan ulang
          semua data historis.
        </p>
        <div className="df-actions">
          <button
            type="button"
            className="btn-primary"
            onClick={handleSyncFromOutgoing}
            disabled={syncingOutgoing}
          >
            {syncingOutgoing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
          </button>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <h3>Jumlah Baris</h3>
          <div className="stat-value">{demandRowsVisible.length}</div>
        </div>
        <div className="stat-card">
          <h3>Total Demand</h3>
          <div className="stat-value">{formatTon(totalQuantity)}</div>
          <div className="stat-hint">ton</div>
        </div>
        <div className="stat-card">
          <h3>Jenis Barang Tercatat</h3>
          <div className="stat-value">{new Set(demandRowsVisible.map((row) => row.product_name)).size}</div>
        </div>
      </div>

      <div className="table-container">
        <div className="df-toolbar">
          <div className="form-group" style={{ minWidth: 260 }}>
            <label>Filter Jenis Barang</label>
            <select value={demandFilter} onChange={(e) => setDemandFilter(e.target.value)}>
              <option value="">-- Semua Jenis Barang --</option>
              {productOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </div>
          <div className="df-actions">
            <button
              type="button"
              className="btn-delete"
              disabled={!selectedIds.length}
              onClick={() => handleDelete(selectedIds)}
            >
              Hapus Terpilih ({selectedIds.length})
            </button>
            <button type="button" className="btn-secondary" onClick={fetchDemand}>
              Muat Ulang
            </button>
          </div>
        </div>

        {loadingDemand ? (
          <div className="empty-state">Memuat data...</div>
        ) : demandRowsVisible.length === 0 ? (
          <div className="empty-state">Belum ada data demand. Tambahkan manual atau import file.</div>
        ) : (
          <table className="df-table">
            <thead>
              <tr>
                <th style={{ width: 40 }}>
                  <input
                    type="checkbox"
                    checked={selectedIds.length === demandRowsVisible.length && demandRowsVisible.length > 0}
                    onChange={toggleSelectAll}
                  />
                </th>
                <th>Jenis Barang</th>
                <th>Periode</th>
                <th className="num">Jumlah (ton)</th>
                <th>Keterangan</th>
                <th style={{ width: 160 }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {demandRowsVisible.map((row) => (
                <tr key={row.id}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(row.id)}
                      onChange={() => toggleSelected(row.id)}
                    />
                  </td>
                  <td>{row.product_name}</td>
                  <td>{formatMonthLabel(row.record_date)}</td>
                  <td className="num">{formatTon(row.quantity)}</td>
                  <td>{row.notes || '-'}</td>
                  <td>
                    <button type="button" className="btn-edit" onClick={() => handleEdit(row)}>
                      Ubah
                    </button>
                    <button type="button" className="btn-delete" onClick={() => handleDelete([row.id])}>
                      Hapus
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );

  const selectedCategoryInfo = useMemo(
    () => categories.find((item) => item.category === forecastCategory) || null,
    [categories, forecastCategory]
  );

  const renderForecastTab = () => (
    <>
      <div className="df-card">
        <h3>Jalankan Forecast</h3>
        <p className="df-card-subtitle">
          Pilih kategori terlebih dahulu untuk melihat grafik demand aktual.
          Forecast memakai kategori gabungan (contoh: semua PPW digabung jadi PP).
          Minimal 3 bulan data historis. Metode Auto membandingkan DMA 3×3, DMA 4×4, DES α=0,3, DES α=0,4, dan Regresi Linear, lalu memilih MAPE terendah.
        </p>
        <div className="df-form-grid">
          <div className="form-group">
            <label>Kategori Barang</label>
            <select value={forecastCategory} onChange={(e) => setForecastCategory(e.target.value)}>
              <option value="">-- Pilih Kategori --</option>
              {categories.map((item) => (
                <option key={item.category} value={item.category}>
                  {item.category}
                  {item.products.length > 1 ? ` (${item.products.length} jenis)` : ''}
                </option>
              ))}
            </select>
            {selectedCategoryInfo && selectedCategoryInfo.products.length > 0 && (
              <p className="df-hint" style={{ marginTop: 8 }}>
                Termasuk: {selectedCategoryInfo.products.join(', ')}
              </p>
            )}
          </div>
        </div>
      </div>

      {forecastCategory && (
        <div className="df-card">
          <h3>Grafik Demand Aktual — {forecastCategory}</h3>
          <p className="df-card-subtitle">
            Data historis sebelum metode forecasting diterapkan
            {actualHistory?.member_products?.length
              ? ` (digabung dari: ${actualHistory.member_products.join(', ')})`
              : ''}
            .
          </p>
          {loadingActual ? (
            <p className="df-hint">Memuat demand aktual...</p>
          ) : !actualChartData.length ? (
            <div className="empty-state">Belum ada data demand aktual untuk kategori ini.</div>
          ) : (
            <>
              <div className="stats-grid" style={{ marginBottom: 16 }}>
                <div className="stat-card">
                  <h3>Jumlah Bulan</h3>
                  <div className="stat-value">{actualHistory?.months || 0}</div>
                </div>
                <div className="stat-card">
                  <h3>Total Demand Aktual</h3>
                  <div className="stat-value">{formatTon(actualHistory?.total)}</div>
                  <div className="stat-hint">ton</div>
                </div>
              </div>
              <div className="df-chart-wrapper">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={actualChartData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip
                      formatter={(value: any) => [`${formatNumber(Number(value))} ton`, 'Demand Aktual']}
                    />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="aktual"
                      name="Demand Aktual"
                      stroke="#1e3a8a"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <div className="table-container" style={{ marginTop: 16 }}>
                <table className="df-table">
                  <thead>
                    <tr>
                      <th>Periode</th>
                      <th className="num">Demand Aktual (ton)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(actualHistory?.history || []).map((point) => (
                      <tr key={point.date}>
                        <td>{formatMonthLabel(point.date)}</td>
                        <td className="num">{formatNumber(point.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {forecastCategory && (
        <div className="df-card">
          <h3>Terapkan Metode Forecasting</h3>
          <p className="df-card-subtitle">
            Setelah melihat demand aktual di atas, pilih metode lalu jalankan prediksi.
            Rumus MAPE/MSE sama dengan Excel: Ft historis vs Dt (DMA one-step, DES one-step, regresi Ft = a + b·t).
            Baris Dt = 0 dilewati (tidak boleh dibagi 0).
          </p>
          <div className="df-form-grid">
            <div className="form-group">
              <label>Metode</label>
              <select value={method} onChange={(e) => setMethod(e.target.value)}>
                {METHOD_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>Horizon (bulan)</label>
              <input
                type="number"
                min="1"
                max="24"
                value={horizon}
                onChange={(e) => setHorizon(Math.max(1, Math.min(24, Number(e.target.value) || 1)))}
              />
            </div>
          </div>
          <div className="df-actions" style={{ marginTop: 18 }}>
            <button
              type="button"
              className="btn-primary"
              onClick={() => handleRunForecast(false)}
              disabled={running || (actualHistory?.months || 0) < 3}
            >
              {running ? 'Memproses...' : 'Jalankan Forecast'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => handleRunForecast(true)}
              disabled={running || (actualHistory?.months || 0) < 3}
            >
              Jalankan &amp; Simpan
            </button>
          </div>
          {(actualHistory?.months || 0) > 0 && (actualHistory?.months || 0) < 3 && (
            <p className="df-hint" style={{ marginTop: 12 }}>
              Minimal 3 bulan data historis dibutuhkan (tersedia {actualHistory?.months || 0}).
            </p>
          )}
        </div>
      )}

      {result && (
        <>
          <div className="stats-grid">
            <div className="stat-card">
              <h3>Metode Terpilih</h3>
              <div className="stat-value" style={{ fontSize: 20 }}>{result.method_label}</div>
            </div>
            <div className="stat-card">
              <h3>MAPE</h3>
              <div className={`stat-value ${mapeClass(result.mape)}`}>
                {result.mape === null ? '-' : `${formatNumber(result.mape)}%`}
              </div>
              <div className="stat-hint">Semakin kecil semakin akurat</div>
            </div>
            <div className="stat-card">
              <h3>MSE</h3>
              <div className="stat-value">{formatNumber(result.mse)}</div>
            </div>
            {(result.intercept != null || result.slope != null) && (
              <div className="stat-card">
                <h3>{result.method === 'linear' ? 'a (INTERCEPT) / b (SLOPE)' : 'a / b terakhir'}</h3>
                <div className="stat-value" style={{ fontSize: 18 }}>
                  {formatNumber(result.intercept)} / {formatNumber(result.slope)}
                </div>
                <div className="stat-hint">
                  {result.window ? `DMA ${result.window}×${result.window}` : ''}
                  {result.alpha != null ? `α = ${String(result.alpha).replace('.', ',')}` : ''}
                  {result.method === 'linear' ? 't = 1…n' : ''}
                </div>
              </div>
            )}
            <div className="stat-card">
              <h3>Total Prediksi {result.horizon_months} Bulan</h3>
              <div className="stat-value">{formatNumber(forecastTotal)}</div>
              <div className="stat-hint">ton</div>
            </div>
          </div>

          {!!(result.member_products && result.member_products.length) && (
            <div className="df-card">
              <h3>Anggota Kategori {result.category || result.product_name}</h3>
              <p className="df-card-subtitle">
                Demand digabung dari: {result.member_products.join(', ')}
              </p>
            </div>
          )}

          <div className="df-card">
            <h3>Grafik Demand &amp; Prediksi — {result.product_name}</h3>
            <div className="df-chart-wrapper">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip
                    formatter={(value: any, name: any) => {
                      if (Array.isArray(value)) {
                        return [`${formatNumber(value[0])} - ${formatNumber(value[1])} ton`, name];
                      }
                      return [`${formatNumber(Number(value))} ton`, name];
                    }}
                  />
                  <Legend />
                  <Area
                    type="monotone"
                    dataKey="range"
                    name="Interval Keyakinan"
                    stroke="none"
                    fill="#3b82f6"
                    fillOpacity={0.15}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="aktual"
                    name="Demand Aktual"
                    stroke="#1e3a8a"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="forecast"
                    name="Prediksi"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                    dot={{ r: 3 }}
                    connectNulls
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="df-card">
            <h3>Detail Prediksi</h3>
            <table className="df-table">
              <thead>
                <tr>
                  <th>Periode</th>
                  <th className="num">Prediksi (ton)</th>
                  <th className="num">Batas Bawah</th>
                  <th className="num">Batas Atas</th>
                </tr>
              </thead>
              <tbody>
                {result.points.map((point) => (
                  <tr key={point.date}>
                    <td>
                      {formatMonthLabel(point.date)} <span className="badge forecast">prediksi</span>
                    </td>
                    <td className="num">{formatNumber(point.value)}</td>
                    <td className="num">{formatNumber(point.lower)}</td>
                    <td className="num">{formatNumber(point.upper)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {result.comparison && result.comparison.length > 0 && (
            <div className="df-card">
              <h3>Perbandingan Metode</h3>
              <p className="df-card-subtitle">
                Hitungan Excel: DMA 3×3, DMA 4×4, DES α=0,3, DES α=0,4, dan regresi linear (t = 1…n).
                MAPE = rata-rata |Dt−Ft|/Dt×100; MSE = rata-rata (Dt−Ft)².
                Baris Dt = 0 dilewati.
              </p>
              <table className="df-table">
                <thead>
                  <tr>
                    <th>Metode</th>
                    <th className="num">MAPE (%)</th>
                    <th className="num">MSE</th>
                  </tr>
                </thead>
                <tbody>
                  {result.comparison.map((item) => (
                    <tr key={item.method} className={item.method === result.method ? 'is-best' : ''}>
                      <td>
                        {METHOD_LABELS[item.method] || item.method}
                        {item.method === result.method && <span className="badge" style={{ marginLeft: 8 }}>terpilih</span>}
                      </td>
                      <td className="num">{formatNumber(item.mape)}</td>
                      <td className="num">{formatNumber(item.mse)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <div className="table-container">
        <div className="df-toolbar">
          <h3 style={{ margin: 0 }}>Forecast Tersimpan</h3>
          <button type="button" className="btn-secondary" onClick={fetchSavedForecasts}>
            Muat Ulang
          </button>
        </div>
        {savedForecasts.length === 0 ? (
          <div className="empty-state">Belum ada forecast tersimpan.</div>
        ) : (
          <table className="df-table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Kategori</th>
                <th>Metode</th>
                <th className="num">Horizon</th>
                <th className="num">MAPE (%)</th>
                <th className="num">MSE</th>
                <th style={{ width: 180 }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {savedForecasts.map((item) => (
                <tr key={item.id}>
                  <td>{item.forecast_date}</td>
                  <td>{item.product_name}</td>
                  <td>{item.method_label}</td>
                  <td className="num">{item.horizon_months} bulan</td>
                  <td className="num">{formatNumber(item.mape)}</td>
                  <td className="num">{formatNumber(item.mse)}</td>
                  <td>
                    <button
                      type="button"
                      className="btn-edit"
                      disabled={!item.result}
                      onClick={() => {
                        if (!item.result) return;
                        setResult(item.result);
                        setForecastCategory(item.product_name);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      Lihat
                    </button>
                    <button type="button" className="btn-delete" onClick={() => handleDeleteSaved(item.id)}>
                      Hapus
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <div>
            <h2>📈 Forecast Demand</h2>
            <p>Perencanaan permintaan barang berdasarkan data demand bulanan (satuan ton).</p>
          </div>
        </div>

        {message && <div className={`df-alert ${message.type}`}>{message.text}</div>}

        <div className="df-tabs">
          <button
            type="button"
            className={`df-tab ${activeTab === 'data' ? 'active' : ''}`}
            onClick={() => setActiveTab('data')}
          >
            📋 Data Demand
          </button>
          <button
            type="button"
            className={`df-tab ${activeTab === 'forecast' ? 'active' : ''}`}
            onClick={() => setActiveTab('forecast')}
          >
            📈 Forecast
          </button>
        </div>

        {activeTab === 'data' ? renderDataTab() : renderForecastTab()}
      </div>
    </div>
  );
};

export default DemandForecast;
