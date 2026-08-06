import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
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
  departure_weight?: number | null;
  departure_karung?: number | null;
  created_by_name?: string;
}

interface SummaryRow {
  goods_name: string;
  total_weight: number;
  total_karung: number;
}

interface PartyOption {
  id: number;
  name: string;
}

type FilterStatus = 'all' | 'masuk' | 'milled';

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

const getPhase = (item: GelondongItem): 'masuk' | 'milled' => {
  if (String(item.status) === 'milled') return 'milled';
  return 'masuk';
};

/** Satu nota = supplier + tanggal (masuk) atau jasa + tanggal giling (digiling). */
const getNotaGroupKey = (item: GelondongItem): string => {
  const phase = getPhase(item);
  if (phase === 'masuk') {
    return `masuk|${String(item.arrival_date || '').slice(0, 10)}|${String(item.supplier_gelas_name || '').trim().toUpperCase()}`;
  }
  return `milled|${String(item.milled_date || item.arrival_date || '').slice(0, 10)}|${String(item.jasa_giling_name || '').trim().toUpperCase()}|${String(item.supplier_gelas_name || '').trim().toUpperCase()}`;
};

interface NotaGroup {
  key: string;
  phase: 'masuk' | 'milled';
  dateShown: string;
  party: string;
  items: GelondongItem[];
}

interface MasukItem {
  key: string;
  goods_name: string;
  weight: string;
  jumlah_karung: string;
  buy_price_per_kg: string;
}

let masukItemKey = 0;
const newMasukItem = (): MasukItem => ({
  key: String(++masukItemKey),
  goods_name: '',
  weight: '',
  jumlah_karung: '',
  buy_price_per_kg: '',
});

const emptyMillForm = {
  jasa_giling_name: '',
  milled_goods_name: '',
  milled_code: GELONDONG_MILLED_WAREHOUSE_CODE,
  milled_date: today(),
  milled_weight: '',
  ongkos_giling_per_kg: '',
  information: '',
};

const emptyEditForm = {
  supplier_gelas_name: '',
  arrival_date: today(),
  goods_name: '',
  weight: '',
  jumlah_karung: '',
  buy_price_per_kg: '',
  information: '',
};

const GelondongStock: React.FC = () => {
  const [items, setItems] = useState<GelondongItem[]>([]);
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [productTypes, setProductTypes] = useState<{ name: string; latest_price?: number | null }[]>([]);
  const [gelondongSuppliers, setGelondongSuppliers] = useState<PartyOption[]>([]);
  const [jasaGilingList, setJasaGilingList] = useState<PartyOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [filters, setFilters] = useState({ status: 'all' as FilterStatus, startDate: '', endDate: '' });
  const [showMasuk, setShowMasuk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [masukDate, setMasukDate] = useState(today());
  const [masukSupplier, setMasukSupplier] = useState('');
  const [masukItems, setMasukItems] = useState<MasukItem[]>([newMasukItem()]);
  const [millItem, setMillItem] = useState<GelondongItem | null>(null);
  const [millForm, setMillForm] = useState(emptyMillForm);
  const [editItem, setEditItem] = useState<GelondongItem | null>(null);
  const [editForm, setEditForm] = useState(emptyEditForm);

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
      gelondongSuppliers
        .filter((s) => String(s.name || '').trim())
        .map((s) => ({
          value: String(s.id),
          label: String(s.name || '').trim(),
          name: String(s.name || '').trim(),
        })),
    [gelondongSuppliers]
  );

  const jasaOptions = useMemo(
    () =>
      jasaGilingList
        .filter((j) => String(j.name || '').trim())
        .map((j) => ({
          value: String(j.id),
          label: String(j.name || '').trim(),
          name: String(j.name || '').trim(),
        })),
    [jasaGilingList]
  );

  const milledOptions = useMemo(
    () => productTypes.map((p) => p.name).filter(Boolean),
    [productTypes]
  );

  const notaGroups = useMemo((): NotaGroup[] => {
    const map = new Map<string, NotaGroup>();
    items.forEach((item) => {
      const key = getNotaGroupKey(item);
      const phase = getPhase(item);
      const dateShown = phase === 'milled'
        ? item.milled_date || item.arrival_date
        : item.arrival_date;
      const party = phase === 'masuk'
        ? item.supplier_gelas_name || '-'
        : `${item.supplier_gelas_name || '-'} → ${item.jasa_giling_name || '-'}`;
      const existing = map.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(key, { key, phase, dateShown: dateShown || '', party, items: [item] });
      }
    });
    return Array.from(map.values());
  }, [items]);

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

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  useEffect(() => {
    axios
      .get('/api/purchasing/product-types')
      .then((res) => setProductTypes(res.data.data || []))
      .catch(console.error);
    axios
      .get('/api/purchasing/gelondong-suppliers')
      .then((res) => setGelondongSuppliers(res.data.data || []))
      .catch(console.error);
    axios
      .get('/api/purchasing/jasa-giling')
      .then((res) => setJasaGilingList(res.data.data || []))
      .catch(console.error);
  }, []);

  const openMasukModal = () => {
    setMasukDate(today());
    setMasukSupplier('');
    setMasukItems([newMasukItem()]);
    setShowMasuk(true);
  };

  const updateMasukItem = (key: string, field: keyof MasukItem, value: string) => {
    setMasukItems((prev) => prev.map((item) => item.key === key ? { ...item, [field]: value } : item));
  };

  const removeMasukItem = (key: string) => {
    setMasukItems((prev) => prev.length > 1 ? prev.filter((item) => item.key !== key) : prev);
  };

  const printNotaSupplier = async (itemOrItems: GelondongItem | GelondongItem[]) => {
    const list = Array.isArray(itemOrItems) ? itemOrItems : [itemOrItems];
    if (list.length === 0) return;
    const first = list[0];
    const supplierName = String(first.supplier_gelas_name || '').trim();
    if (!supplierName) {
      alert('Supplier kosong, tidak bisa cetak nota.');
      return;
    }
    const notaItems = list.map((item) => {
      const w = Number(item.weight) || 0;
      const p = Number(item.buy_price_per_kg) || 0;
      return {
        goods_name: item.goods_name,
        bal: Number(item.jumlah_karung) || 0,
        kg: w,
        price: p,
        total: Number(item.buy_total) || w * p,
        information: item.information || '',
      };
    });
    const totalBal = notaItems.reduce((s, i) => s + i.bal, 0);
    const totalKg = notaItems.reduce((s, i) => s + i.kg, 0);
    const totalAmount = notaItems.reduce((s, i) => s + i.total, 0);
    const html = buildNotaSupplierGelasHtml({
      supplier_name: supplierName,
      date: first.arrival_date,
      notaOrder: 1,
      items: notaItems,
      total_bal: totalBal,
      total_kg: totalKg,
      total_amount: totalAmount,
    });
    await exportHtmlAsImage(
      html,
      `nota-supplier-gelas-${first.arrival_date}-${supplierName}`,
      { download: false }
    );
  };

  const printNotaJasa = async (itemOrItems: GelondongItem | GelondongItem[]) => {
    const list = Array.isArray(itemOrItems) ? itemOrItems : [itemOrItems];
    if (list.length === 0) return;
    const first = list[0];
    const jasaName = String(first.jasa_giling_name || '').trim();
    if (!jasaName) {
      alert('Jasa giling belum diisi.');
      return;
    }
    const notaItems = list.map((item) => {
      const milledWeight = Number(item.milled_weight) || 0;
      const milledKarung = Number(item.jumlah_karung) || 0;
      const price = Number(item.ongkos_giling_per_kg) || 0;
      const total =
        Number(item.ongkos_giling_total) > 0
          ? Number(item.ongkos_giling_total)
          : milledWeight * price;
      return {
        goods_name: item.goods_name,
        bal: milledKarung,
        kg: milledWeight,
        price,
        total,
        information: item.information || '',
      };
    });
    const totalBal = notaItems.reduce((s, i) => s + i.bal, 0);
    const totalKg = notaItems.reduce((s, i) => s + i.kg, 0);
    const totalAmount = notaItems.reduce((s, i) => s + i.total, 0);
    const milledNames = Array.from(
      new Set(list.map((i) => String(i.milled_goods_name || '').trim()).filter(Boolean))
    ).join(', ');
    const html = buildNotaJasaGilingHtml({
      jasa_giling_name: jasaName,
      date: first.milled_date || first.arrival_date,
      notaOrder: 1,
      supplier_gelas_name: first.supplier_gelas_name || '',
      items: notaItems,
      total_bal: totalBal,
      total_kg: totalKg,
      total_amount: totalAmount,
      milled_goods_name: milledNames,
      milled_code: GELONDONG_MILLED_WAREHOUSE_CODE,
      milled_weight: totalKg,
    });
    await exportHtmlAsImage(
      html,
      `nota-jasa-giling-${first.milled_date || first.arrival_date}-${jasaName}`,
      { download: false }
    );
  };

  const handleSaveMasuk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!masukSupplier.trim() || !masukDate) {
      alert('Tanggal masuk dan supplier wajib diisi');
      return;
    }
    for (const item of masukItems) {
      if (!item.goods_name.trim() || !(parseFloat(item.weight) > 0)) {
        alert('Setiap item harus punya jenis barang dan tonase > 0');
        return;
      }
    }
    try {
      setSaving(true);
      const response = await axios.post('/api/purchasing/gelondong-stock', {
        supplier_gelas_name: masukSupplier.trim(),
        arrival_date: masukDate,
        items: masukItems.map((item) => ({
          goods_name: item.goods_name.trim(),
          weight: parseFloat(item.weight) || 0,
          jumlah_karung: parseInt(item.jumlah_karung, 10) || 0,
          buy_price_per_kg: parseFloat(item.buy_price_per_kg) || 0,
        })),
      });
      setShowMasuk(false);
      setMasukDate(today());
      setMasukSupplier('');
      setMasukItems([newMasukItem()]);
      await fetchItems();
      const savedItems = response.data.data as GelondongItem[] | undefined;
      if (savedItems && savedItems.length > 0) {
        await printNotaSupplier(savedItems);
      }
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal mencatat barang masuk'));
    } finally {
      setSaving(false);
    }
  };

  const openMillModal = (item: GelondongItem) => {
    setMillItem(item);
    setMillForm({
      jasa_giling_name: String(item.jasa_giling_name || ''),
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
    if (!millForm.jasa_giling_name.trim()) {
      alert('Nama jasa giling wajib diisi');
      return;
    }
    try {
      setBusyId(millItem.id);
      await axios.put(`/api/purchasing/gelondong-stock/${millItem.id}/milled`, {
        jasa_giling_name: millForm.jasa_giling_name.trim(),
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

  const openEditModal = (item: GelondongItem) => {
    setEditItem(item);
    setEditForm({
      supplier_gelas_name: String(item.supplier_gelas_name || ''),
      arrival_date: String(item.arrival_date || '').slice(0, 10) || today(),
      goods_name: String(item.goods_name || ''),
      weight: String(item.weight ?? ''),
      jumlah_karung: String(item.jumlah_karung ?? ''),
      buy_price_per_kg: String(item.buy_price_per_kg ?? ''),
      information: String(item.information || ''),
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem) return;
    if (!editForm.supplier_gelas_name.trim() || !editForm.arrival_date || !editForm.goods_name.trim()) {
      alert('Supplier, tanggal, dan jenis barang wajib diisi');
      return;
    }
    if (!(parseFloat(editForm.weight) > 0)) {
      alert('Tonase harus lebih dari 0');
      return;
    }
    try {
      setBusyId(editItem.id);
      await axios.put(`/api/purchasing/gelondong-stock/${editItem.id}`, {
        supplier_gelas_name: editForm.supplier_gelas_name.trim(),
        arrival_date: editForm.arrival_date,
        goods_name: editForm.goods_name.trim(),
        weight: parseFloat(editForm.weight) || 0,
        jumlah_karung: parseInt(editForm.jumlah_karung, 10) || 0,
        buy_price_per_kg: parseFloat(editForm.buy_price_per_kg) || 0,
        information: editForm.information.trim(),
      });
      setEditItem(null);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal mengubah data gelondong'));
    } finally {
      setBusyId(null);
    }
  };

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
    <div className="dashboard gelondong-page">
      <div className="dashboard-content gelondong-page-inner">
        <header className="gd-hero">
          <div className="gd-hero-text">
            <h2>Stok Gelondong</h2>
            <p>
              Catat masuk dari supplier, giling, lalu masuk gudang. Nota otomatis.
            </p>
          </div>
          <div className="gd-hero-actions">
            <div className="gd-hero-links">
              <Link to="/purchasing/gelondong-suppliers" className="gd-link-btn">
                Supplier Gelondong
              </Link>
              <Link to="/purchasing/jasa-giling" className="gd-link-btn">
                Jasa Giling
              </Link>
            </div>
            <button type="button" className="gd-primary-btn" onClick={openMasukModal}>
              + Barang Masuk
            </button>
          </div>
        </header>

        {summary.length > 0 && (
          <section className="gd-summary" aria-label="Ringkasan stok di jasa">
            <div className="gd-summary-label">Belum digiling</div>
            <div className="gd-summary-row">
              {summary.map((row) => (
                <div className="gd-summary-chip" key={row.goods_name}>
                  <span className="gd-summary-name">{row.goods_name}</span>
                  <strong>{formatNumber(Number(row.total_weight))} kg</strong>
                  <span className="gd-summary-meta">{formatNumber(Number(row.total_karung))} karung</span>
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="gd-toolbar">
          <div className="gd-filter">
            <label htmlFor="gd-status">Status</label>
            <select
              id="gd-status"
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value as FilterStatus })}
            >
              <option value="all">Semua</option>
              <option value="masuk">Masuk (belum digiling)</option>
              <option value="milled">Sudah digiling</option>
            </select>
          </div>
          <div className="gd-filter">
            <label htmlFor="gd-from">Dari</label>
            <input
              id="gd-from"
              type="date"
              value={filters.startDate}
              onChange={(e) => setFilters({ ...filters, startDate: e.target.value })}
            />
          </div>
          <div className="gd-filter">
            <label htmlFor="gd-to">Sampai</label>
            <input
              id="gd-to"
              type="date"
              value={filters.endDate}
              onChange={(e) => setFilters({ ...filters, endDate: e.target.value })}
            />
          </div>
          {(filters.startDate || filters.endDate || filters.status !== 'all') && (
            <button
              type="button"
              className="gd-filter-reset"
              onClick={() => setFilters({ status: 'all', startDate: '', endDate: '' })}
            >
              Reset
            </button>
          )}
        </div>

        {showMasuk && (
          <div className="acct-modal-overlay" onClick={() => setShowMasuk(false)}>
            <div className="acct-modal acct-modal-wide" onClick={(e) => e.stopPropagation()}>
              <div className="acct-modal-header">
                <h3>Barang Masuk</h3>
                <button type="button" className="acct-modal-close" onClick={() => setShowMasuk(false)} aria-label="Tutup">
                  ×
                </button>
              </div>
              <p className="acct-modal-hint">
                Catat gelondong dari supplier. Bisa lebih dari 1 jenis barang. Nota otomatis dibuat.
              </p>
              <form onSubmit={handleSaveMasuk}>
                <div className="form-row">
                  <div className="form-group">
                    <label>Tanggal Masuk *</label>
                    <input
                      type="date"
                      value={masukDate}
                      onChange={(e) => setMasukDate(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Supplier *</label>
                    <SearchableSelect
                      value={
                        (() => {
                          const match = gelondongSuppliers.find(
                            (s) => String(s.name || '').trim() === masukSupplier.trim()
                          );
                          return match ? String(match.id) : '';
                        })()
                      }
                      onChange={(value) => {
                        const selected = gelondongSuppliers.find((s) => String(s.id) === String(value));
                        setMasukSupplier(selected?.name || value);
                      }}
                      options={supplierOptions}
                      placeholder="Pilih supplier gelondong"
                      searchPlaceholder="Cari supplier..."
                      required
                    />
                    {supplierOptions.length === 0 && (
                      <small className="field-hint">
                        Belum ada master. Tambah dulu di{' '}
                        <Link to="/purchasing/gelondong-suppliers">List Supplier Gelondong</Link>.
                      </small>
                    )}
                  </div>
                </div>

                <table className="masuk-items-table">
                  <thead>
                    <tr>
                      <th>Jenis Barang *</th>
                      <th style={{ width: 100 }}>Tonase (kg) *</th>
                      <th style={{ width: 80 }}>Karung *</th>
                      <th style={{ width: 110 }}>Harga/kg *</th>
                      <th style={{ width: 120 }}>Total</th>
                      <th style={{ width: 40 }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {masukItems.map((mi) => {
                      const w = parseFloat(mi.weight) || 0;
                      const p = parseFloat(mi.buy_price_per_kg) || 0;
                      return (
                        <tr key={mi.key}>
                          <td>
                            <SearchableSelect
                              value={mi.goods_name}
                              onChange={(value) => {
                                const latest = getLatestPriceForGoods(value);
                                updateMasukItem(mi.key, 'goods_name', value);
                                if (latest != null) updateMasukItem(mi.key, 'buy_price_per_kg', String(latest));
                              }}
                              options={gelondongOptions.map((name) => ({ value: name, label: name }))}
                              placeholder="Pilih"
                            />
                          </td>
                          <td>
                            <input type="number" min="0" step="0.001" value={mi.weight}
                              onChange={(e) => updateMasukItem(mi.key, 'weight', e.target.value)} placeholder="0" required />
                          </td>
                          <td>
                            <input type="number" min="0" step="1" value={mi.jumlah_karung}
                              onChange={(e) => updateMasukItem(mi.key, 'jumlah_karung', e.target.value)} placeholder="0" required />
                          </td>
                          <td>
                            <input type="number" min="0" step="1" value={mi.buy_price_per_kg}
                              onChange={(e) => updateMasukItem(mi.key, 'buy_price_per_kg', e.target.value)} placeholder="0" required />
                          </td>
                          <td className="masuk-item-total">{formatRp(w * p)}</td>
                          <td>
                            {masukItems.length > 1 && (
                              <button type="button" className="btn-delete btn-sm" onClick={() => removeMasukItem(mi.key)}>×</button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={6}>
                        <button type="button" className="btn-secondary btn-sm" onClick={() => setMasukItems([...masukItems, newMasukItem()])}>
                          + Tambah Item
                        </button>
                      </td>
                    </tr>
                  </tfoot>
                </table>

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

        <div className="gd-table-card">
          <table className="gd-table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Status</th>
                <th>Supplier / Jasa</th>
                <th>Jenis Barang</th>
                <th className="num">Tonase</th>
                <th className="num">Karung</th>
                <th className="num">Harga</th>
                <th>Keterangan</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9} className="gd-empty">
                    Memuat...
                  </td>
                </tr>
              ) : notaGroups.length === 0 ? (
                <tr>
                  <td colSpan={9} className="gd-empty">
                    Belum ada mutasi gelondong
                  </td>
                </tr>
              ) : (
                notaGroups.map((group) => {
                  const rowSpan = group.items.length;
                  return group.items.map((item, index) => {
                    const isFirst = index === 0;
                    const price = group.phase === 'masuk'
                      ? Number(item.buy_price_per_kg) || 0
                      : Number(item.ongkos_giling_per_kg) || 0;
                    const tonase = Number(
                      group.phase === 'milled' ? (item.milled_weight || item.weight) : item.weight
                    );

                    return (
                      <tr
                        key={item.id}
                        className={[
                          isFirst ? 'gd-group-start' : 'gd-group-cont',
                          group.phase === 'milled' ? 'gd-row-milled' : 'gd-row-masuk',
                        ].join(' ')}
                      >
                        {isFirst && (
                          <>
                            <td rowSpan={rowSpan} className="gd-cell-date">
                              {formatDateId(group.dateShown)}
                            </td>
                            <td rowSpan={rowSpan}>
                              <span className={`gd-badge gd-badge-${group.phase}`}>
                                {group.phase === 'masuk' ? 'Masuk' : 'Digiling'}
                              </span>
                              {rowSpan > 1 && (
                                <div className="gd-nota-hint">{rowSpan} item · 1 nota</div>
                              )}
                            </td>
                            <td rowSpan={rowSpan} className="gd-cell-party">{group.party}</td>
                          </>
                        )}
                        <td>
                          <div className="gd-goods">{item.goods_name}</div>
                          {group.phase === 'milled' && item.milled_goods_name && (
                            <div className="gd-goods-sub">
                              → {item.milled_goods_name} · {GELONDONG_MILLED_WAREHOUSE_CODE}
                            </div>
                          )}
                        </td>
                        <td className={`num gd-tonase gd-tonase-${group.phase}`}>
                          {group.phase === 'masuk' ? '+' : '−'}
                          {formatNumber(tonase)} kg
                        </td>
                        <td className="num">{formatNumber(Number(item.jumlah_karung))}</td>
                        <td className="num gd-price">{formatRp(price)}/kg</td>
                        <td className="gd-info">{item.information || '—'}</td>
                        <td className="gd-actions-cell">
                          <div className="gd-actions">
                            {isFirst && (
                              <div className="gd-actions-docs">
                                {group.phase === 'masuk' && (
                                  <button
                                    type="button"
                                    className="gd-btn gd-btn-ghost"
                                    onClick={() => printNotaSupplier(group.items)}
                                    title="Cetak nota masuk"
                                  >
                                    Nota
                                  </button>
                                )}
                                {group.phase === 'milled' && (
                                  <>
                                    <button
                                      type="button"
                                      className="gd-btn gd-btn-ghost"
                                      onClick={() => printNotaSupplier(group.items)}
                                      title="Cetak nota beli supplier"
                                    >
                                      Nota beli
                                    </button>
                                    <button
                                      type="button"
                                      className="gd-btn gd-btn-ghost"
                                      onClick={() => printNotaJasa(group.items)}
                                      title="Cetak nota jasa giling"
                                    >
                                      Nota giling
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                            {group.phase === 'masuk' && (
                              <div className="gd-actions-main">
                                <button
                                  type="button"
                                  className="gd-btn gd-btn-accent"
                                  onClick={() => openMillModal(item)}
                                  disabled={busyId === item.id}
                                >
                                  Digiling
                                </button>
                                <button
                                  type="button"
                                  className="gd-btn gd-btn-quiet"
                                  onClick={() => openEditModal(item)}
                                  disabled={busyId === item.id}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="gd-btn gd-btn-danger"
                                  onClick={() => handleDelete(item)}
                                  disabled={busyId === item.id}
                                >
                                  Hapus
                                </button>
                              </div>
                            )}
                            {group.phase === 'milled' && (
                              <div className="gd-actions-main">
                                <button
                                  type="button"
                                  className="gd-btn gd-btn-quiet"
                                  onClick={() => handleRestore(item)}
                                  disabled={busyId === item.id}
                                >
                                  {busyId === item.id ? '…' : 'Kembalikan'}
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  });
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
                  <label>Jasa Giling *</label>
                  <SearchableSelect
                    value={
                      (() => {
                        const match = jasaGilingList.find(
                          (j) =>
                            String(j.name || '').trim() ===
                            String(millForm.jasa_giling_name || '').trim()
                        );
                        return match ? String(match.id) : '';
                      })()
                    }
                    onChange={(value) => {
                      const selected = jasaGilingList.find((j) => String(j.id) === String(value));
                      setMillForm({
                        ...millForm,
                        jasa_giling_name: selected?.name || value,
                      });
                    }}
                    options={jasaOptions}
                    placeholder="Pilih jasa giling"
                    searchPlaceholder="Cari jasa giling..."
                    required
                  />
                  {jasaOptions.length === 0 && (
                    <small className="field-hint">
                      Belum ada master. Tambah dulu di{' '}
                      <Link to="/purchasing/jasa-giling">List Jasa Giling</Link>.
                    </small>
                  )}
                </div>
                <div className="form-group">
                  <label>Nama Barang Hasil Giling *</label>
                  <SearchableSelect
                    value={millForm.milled_goods_name}
                    onChange={(value) => setMillForm({ ...millForm, milled_goods_name: value })}
                    options={milledOptions.map((name) => ({ value: name, label: name }))}
                    placeholder="Contoh: GELAS A / TUTUP"
                  />
                </div>
              </div>
              <div className="form-row">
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

      {editItem && (
        <div className="acct-modal-overlay" onClick={() => setEditItem(null)}>
          <div className="acct-modal" onClick={(e) => e.stopPropagation()}>
            <div className="acct-modal-header">
              <h3>Edit Barang Masuk</h3>
              <button
                type="button"
                className="acct-modal-close"
                onClick={() => setEditItem(null)}
                aria-label="Tutup"
              >
                ×
              </button>
            </div>
            <p className="acct-modal-hint">
              Ubah data gelondong sebelum digiling. Data yang sudah digiling harus dikembalikan dulu.
            </p>
            <form onSubmit={handleSaveEdit}>
              <div className="form-row">
                <div className="form-group">
                  <label>Tanggal Masuk *</label>
                  <input
                    type="date"
                    value={editForm.arrival_date}
                    onChange={(e) => setEditForm({ ...editForm, arrival_date: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Supplier *</label>
                  <SearchableSelect
                    value={
                      (() => {
                        const match = gelondongSuppliers.find(
                          (s) =>
                            String(s.name || '').trim() ===
                            String(editForm.supplier_gelas_name || '').trim()
                        );
                        return match ? String(match.id) : '';
                      })()
                    }
                    onChange={(value) => {
                      const selected = gelondongSuppliers.find((s) => String(s.id) === String(value));
                      setEditForm({
                        ...editForm,
                        supplier_gelas_name: selected?.name || value,
                      });
                    }}
                    options={supplierOptions}
                    placeholder="Pilih supplier gelondong"
                    searchPlaceholder="Cari supplier..."
                    required
                  />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Jenis Barang *</label>
                  <SearchableSelect
                    value={editForm.goods_name}
                    onChange={(value) => {
                      const latest = getLatestPriceForGoods(value);
                      setEditForm({
                        ...editForm,
                        goods_name: value,
                        buy_price_per_kg:
                          latest != null && !editForm.buy_price_per_kg
                            ? String(latest)
                            : editForm.buy_price_per_kg,
                      });
                    }}
                    options={gelondongOptions.map((name) => ({ value: name, label: name }))}
                    placeholder="Pilih jenis gelondong"
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Harga Beli / kg</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={editForm.buy_price_per_kg}
                    onChange={(e) => setEditForm({ ...editForm, buy_price_per_kg: e.target.value })}
                  />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Tonase (kg) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={editForm.weight}
                    onChange={(e) => setEditForm({ ...editForm, weight: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Karung</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={editForm.jumlah_karung}
                    onChange={(e) => setEditForm({ ...editForm, jumlah_karung: e.target.value })}
                  />
                </div>
              </div>
              <div className="form-group">
                <label>Keterangan</label>
                <input
                  type="text"
                  value={editForm.information}
                  onChange={(e) => setEditForm({ ...editForm, information: e.target.value })}
                  placeholder="Opsional"
                />
              </div>
              <div className="form-actions">
                <button type="submit" className="btn-primary" disabled={busyId === editItem.id}>
                  {busyId === editItem.id ? 'Menyimpan…' : 'Simpan Perubahan'}
                </button>
                <button type="button" className="btn-secondary" onClick={() => setEditItem(null)}>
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
