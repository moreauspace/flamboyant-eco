import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import SearchableSelect from './SearchableSelect';
import { exportHtmlAsImage } from '../utils/exportDocumentImage';
import {
  buildNotaJasaGilingHtml,
  buildNotaSupplierGelasHtml,
  GELONDONG_MILLED_WAREHOUSE_CODE,
} from '../utils/notaGelondongHtml';
import './GelondongStock.css';

interface GelondongItem {
  id: number;
  jasa_giling_name: string;
  supplier_gelas_name?: string | null;
  goods_name: string;
  weight: number;
  jumlah_karung: number;
  arrival_date: string;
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

type ListStatus = 'at_mill' | 'milled';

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

const emptyForm = {
  supplier_gelas_name: '',
  jasa_giling_name: '',
  goods_name: '',
  weight: '',
  jumlah_karung: '',
  arrival_date: today(),
  buy_price_per_kg: '',
  ongkos_giling_per_kg: '',
  information: '',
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
  const [productTypes, setProductTypes] = useState<{ name: string; latest_price?: number | null }[]>([]);
  const [suppliers, setSuppliers] = useState<
    { id?: number; supplier_name: string; supplier_code?: string | null }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [status, setStatus] = useState<ListStatus>('at_mill');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);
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

  /** Harga dari master Harga Barang (Stok Masuk → product_types.latest_price). */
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
      const response = await axios.get('/api/purchasing/gelondong-stock', {
        params: { status },
      });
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
  }, [status]);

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

  const handleSaveIncoming = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !form.supplier_gelas_name.trim() ||
      !form.jasa_giling_name.trim() ||
      !form.goods_name.trim() ||
      !form.arrival_date
    ) {
      alert('Supplier gelas, jasa giling, jenis gelondong, dan tanggal wajib diisi');
      return;
    }
    try {
      setSaving(true);
      await axios.post('/api/purchasing/gelondong-stock', {
        supplier_gelas_name: form.supplier_gelas_name.trim(),
        jasa_giling_name: form.jasa_giling_name.trim(),
        goods_name: form.goods_name.trim(),
        weight: parseFloat(form.weight) || 0,
        jumlah_karung: parseInt(form.jumlah_karung, 10) || 0,
        arrival_date: form.arrival_date,
        buy_price_per_kg: parseFloat(form.buy_price_per_kg) || 0,
        ongkos_giling_per_kg: parseFloat(form.ongkos_giling_per_kg) || 0,
        information: form.information.trim(),
      });
      setForm({ ...emptyForm, arrival_date: today() });
      setShowForm(false);
      setStatus('at_mill');
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal mencatat stok gelondong'));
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
      `Hapus pencatatan gelondong "${item.goods_name}" dari ${item.jasa_giling_name}?`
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

  const printNotaSupplierGelas = async (item: GelondongItem) => {
    const supplierName = String(item.supplier_gelas_name || '').trim();
    if (!supplierName) {
      alert('Isi nama Supplier Gelas dulu (catat ulang) sebelum cetak nota.');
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

  const printNotaJasaGiling = async (item: GelondongItem) => {
    const jasaName = String(item.jasa_giling_name || '').trim();
    if (!jasaName) {
      alert('Nama jasa giling kosong.');
      return;
    }
    // Ongkos dihitung dari kg hasil giling (bukan kg masuk). Susut = selisih kg saja.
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
      date: item.milled_date || item.arrival_date,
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
      milled_goods_name: item.milled_goods_name || '',
      milled_code: GELONDONG_MILLED_WAREHOUSE_CODE,
      milled_weight: Number(item.milled_weight) || 0,
    });
    await exportHtmlAsImage(
      html,
      `nota-jasa-giling-${item.arrival_date}-${jasaName}`,
      { download: false }
    );
  };

  const previewBuyTotal =
    (parseFloat(form.weight) || 0) * (parseFloat(form.buy_price_per_kg) || 0);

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
    <div className="gelondong-stock-page">
      <div className="gelondong-stock-card">
        <div className="gelondong-stock-header">
          <div>
            <h1>Stok Gelondong</h1>
            <p>
              Catat gelondong dari supplier gelas ke jasa giling, pantau stok di jasa giling,
              cetak nota supplier &amp; nota jasa giling, lalu setelah digiling masuk stok gudang.
            </p>
          </div>
          <div className="gelondong-stock-header-actions">
            <div className="gelondong-stock-tabs">
              <button
                type="button"
                className={status === 'at_mill' ? 'active' : ''}
                onClick={() => setStatus('at_mill')}
              >
                Di jasa giling
              </button>
              <button
                type="button"
                className={status === 'milled' ? 'active' : ''}
                onClick={() => setStatus('milled')}
              >
                Sudah digiling
              </button>
            </div>
            <button
              type="button"
              className="gelondong-stock-add"
              onClick={() => setShowForm((v) => !v)}
            >
              {showForm ? 'Tutup Form' : '+ Catat Barang Masuk'}
            </button>
          </div>
        </div>

        {summary.length > 0 && (
          <div className="gelondong-stock-summary">
            <h3>Ringkasan stok di jasa giling</h3>
            <div className="gelondong-stock-summary-grid">
              {summary.map((row) => (
                <div key={row.goods_name} className="gelondong-stock-summary-item">
                  <strong>{row.goods_name}</strong>
                  <span>{formatNumber(Number(row.total_weight))} kg</span>
                  <small>{formatNumber(Number(row.total_karung))} karung</small>
                </div>
              ))}
            </div>
          </div>
        )}

        {showForm && (
          <form className="gelondong-stock-form" onSubmit={handleSaveIncoming}>
            <h3>Catat Barang Masuk (Khusus Gelondong)</h3>
            <div className="gelondong-stock-form-grid">
              <div className="form-group">
                <label>Supplier Gelas *</label>
                <SearchableSelect
                  value={
                    (() => {
                      const match = suppliers.find(
                        (s) =>
                          String(s.supplier_name || '').trim() === form.supplier_gelas_name.trim()
                      );
                      return match ? String(match.id || match.supplier_name) : '';
                    })()
                  }
                  onChange={(value) => {
                    const selected = suppliers.find((s) => String(s.id) === String(value));
                    setForm({
                      ...form,
                      supplier_gelas_name: selected?.supplier_name || value,
                    });
                  }}
                  options={supplierOptions}
                  placeholder="Pilih supplier gelas"
                  searchPlaceholder="Cari supplier..."
                  required
                />
              </div>
              <div className="form-group">
                <label>Jasa Giling *</label>
                <input
                  type="text"
                  value={form.jasa_giling_name}
                  onChange={(e) => setForm({ ...form, jasa_giling_name: e.target.value.toUpperCase() })}
                  placeholder="Nama jasa giling"
                  required
                />
              </div>
              <div className="form-group">
                <label>Jenis Gelondong *</label>
                <SearchableSelect
                  value={form.goods_name}
                  onChange={(value) => {
                    const latest = getLatestPriceForGoods(value);
                    setForm({
                      ...form,
                      goods_name: value,
                      buy_price_per_kg:
                        latest != null ? String(latest) : form.buy_price_per_kg,
                    });
                  }}
                  options={gelondongOptions.map((name) => ({ value: name, label: name }))}
                  placeholder="Pilih jenis gelondong"
                />
              </div>
              <div className="form-group">
                <label>Tanggal Kirim *</label>
                <input
                  type="date"
                  value={form.arrival_date}
                  onChange={(e) => setForm({ ...form, arrival_date: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label>Berat (kg)</label>
                <input
                  type="number"
                  min="0"
                  step="0.001"
                  value={form.weight}
                  onChange={(e) => setForm({ ...form, weight: e.target.value })}
                  placeholder="0"
                />
              </div>
              <div className="form-group">
                <label>Jumlah Karung</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form.jumlah_karung}
                  onChange={(e) => setForm({ ...form, jumlah_karung: e.target.value })}
                  placeholder="0"
                />
              </div>
              <div className="form-group">
                <label>Harga Beli/kg (Supplier Gelas)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form.buy_price_per_kg}
                  onChange={(e) => setForm({ ...form, buy_price_per_kg: e.target.value })}
                  placeholder="0"
                />
                <small className="gelondong-stock-field-hint">
                  Dari Harga Barang (Stok Masuk). Bisa diubah manual.
                  {' · '}
                  Total beli: Rp {Math.round(previewBuyTotal).toLocaleString('id-ID')}
                </small>
              </div>
              <div className="form-group">
                <label>Ongkos Giling/kg (tarif)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form.ongkos_giling_per_kg}
                  onChange={(e) => setForm({ ...form, ongkos_giling_per_kg: e.target.value })}
                  placeholder="0"
                />
                <small className="gelondong-stock-field-hint">
                  Dihitung saat digiling: kg hasil × tarif (bukan kg masuk)
                </small>
              </div>
              <div className="form-group">
                <label>Keterangan</label>
                <input
                  type="text"
                  value={form.information}
                  onChange={(e) => setForm({ ...form, information: e.target.value })}
                  placeholder="Opsional"
                />
              </div>
            </div>
            <div className="gelondong-stock-form-actions">
              <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>
                Batal
              </button>
              <button type="submit" className="gelondong-stock-add" disabled={saving}>
                {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <p className="gelondong-stock-message">Memuat data...</p>
        ) : (
          <div className="gelondong-stock-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Tanggal</th>
                  <th>Supplier Gelas</th>
                  <th>Jasa Giling</th>
                  <th>Jenis Gelondong</th>
                  <th>Kg</th>
                  <th>Karung</th>
                  {status === 'milled' && (
                    <>
                      <th>Hasil Giling</th>
                      <th>Kode Gudang</th>
                    </>
                  )}
                  <th>Keterangan</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={status === 'milled' ? 11 : 9} className="gelondong-stock-message">
                      {status === 'at_mill'
                        ? 'Belum ada stok gelondong di jasa giling'
                        : 'Belum ada gelondong yang ditandai sudah digiling'}
                    </td>
                  </tr>
                ) : (
                  items.map((item, index) => (
                    <tr key={item.id}>
                      <td>{index + 1}</td>
                      <td>{formatDateId(item.arrival_date)}</td>
                      <td className="gelondong-stock-strong">{item.supplier_gelas_name || '-'}</td>
                      <td className="gelondong-stock-strong">{item.jasa_giling_name}</td>
                      <td>{item.goods_name}</td>
                      <td>{formatNumber(Number(item.weight))}</td>
                      <td>{formatNumber(Number(item.jumlah_karung))}</td>
                      {status === 'milled' && (
                        <>
                          <td>
                            {item.milled_goods_name || '-'}
                            <div className="gelondong-stock-muted">
                              {formatDateId(item.milled_date)} · {formatNumber(Number(item.milled_weight || 0))} kg
                            </div>
                          </td>
                          <td className="gelondong-stock-code">
                            {item.status === 'milled' ? GELONDONG_MILLED_WAREHOUSE_CODE : '-'}
                          </td>
                        </>
                      )}
                      <td>{item.information || '-'}</td>
                      <td className="gelondong-stock-actions">
                        <button
                          type="button"
                          className="gelondong-stock-nota-supplier"
                          onClick={() => printNotaSupplierGelas(item)}
                          title="Cetak Nota Supplier Gelas"
                        >
                          Nota Supplier
                        </button>
                        <button
                          type="button"
                          className="gelondong-stock-nota-jasa"
                          onClick={() => printNotaJasaGiling(item)}
                          title="Cetak Nota Jasa Giling"
                        >
                          Nota Jasa Giling
                        </button>
                        {status === 'at_mill' ? (
                          <>
                            <button
                              type="button"
                              className="gelondong-stock-mill"
                              onClick={() => openMillModal(item)}
                              disabled={busyId === item.id}
                            >
                              Sudah Digiling
                            </button>
                            <button
                              type="button"
                              className="gelondong-stock-delete"
                              onClick={() => handleDelete(item)}
                              disabled={busyId === item.id}
                            >
                              Hapus
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="gelondong-stock-restore"
                            onClick={() => handleRestore(item)}
                            disabled={busyId === item.id}
                          >
                            {busyId === item.id ? 'Menyimpan...' : 'Kembalikan'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {millItem && (
        <div className="gelondong-stock-modal-overlay" onClick={() => setMillItem(null)}>
          <div className="gelondong-stock-modal" onClick={(e) => e.stopPropagation()}>
            <div className="gelondong-stock-modal-header">
              <h2>Sudah Digiling → Masuk Stok Gudang</h2>
              <button type="button" onClick={() => setMillItem(null)}>×</button>
            </div>
            <p className="gelondong-stock-modal-hint">
              Dari <strong>{millItem.goods_name}</strong> · masuk{' '}
              <strong>{formatNumber(Number(millItem.weight))} kg</strong> · beli Rp{' '}
              {Math.round(
                Number(millItem.buy_total) ||
                  Number(millItem.weight) * Number(millItem.buy_price_per_kg || 0)
              ).toLocaleString('id-ID')}
              .
              <br />
              Susut = selisih kg saja (tanpa harga susut). HPP gudang =
              (total beli + ongkos giling atas kg hasil) ÷ kg hasil.
            </p>
            <form onSubmit={handleMill}>
              <div className="gelondong-stock-form-grid">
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
                  <input
                    type="text"
                    value={GELONDONG_MILLED_WAREHOUSE_CODE}
                    readOnly
                    className="gelondong-stock-readonly"
                  />
                </div>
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
                  <small className="gelondong-stock-field-hint">
                    Susut: {formatNumber(millCostPreview.susut)} kg
                  </small>
                </div>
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
                  <small className="gelondong-stock-field-hint">
                    Total ongkos: Rp {Math.round(millCostPreview.ongkosTotal).toLocaleString('id-ID')}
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
                  <strong>Rp {Math.round(millCostPreview.buyTotal).toLocaleString('id-ID')}</strong>
                </div>
                <div>
                  <span>+ Ongkos giling</span>
                  <strong>Rp {Math.round(millCostPreview.ongkosTotal).toLocaleString('id-ID')}</strong>
                </div>
                <div>
                  <span>= Total beban</span>
                  <strong>Rp {Math.round(millCostPreview.hppTotal).toLocaleString('id-ID')}</strong>
                </div>
                <div className="gelondong-stock-hpp-result">
                  <span>HPP / kg masuk gudang ({formatNumber(millCostPreview.outWeight)} kg)</span>
                  <strong>
                    Rp {millCostPreview.hppPerKg.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>
                </div>
              </div>

              <div className="gelondong-stock-form-actions">
                <button type="button" className="btn-secondary" onClick={() => setMillItem(null)}>
                  Batal
                </button>
                <button
                  type="submit"
                  className="gelondong-stock-mill"
                  disabled={busyId === millItem.id}
                >
                  {busyId === millItem.id ? 'Menyimpan...' : 'Masukkan ke Stok Gudang'}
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
