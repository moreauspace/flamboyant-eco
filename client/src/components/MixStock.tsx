import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import SearchableSelect from './SearchableSelect';
import './AccountingDashboard.css';
import './MixStock.css';

interface ProductType {
  name: string;
}

interface StockLot {
  incoming_stock_id: number;
  supplier_code: string;
  supplier_name?: string;
  goods_name: string;
  arrival_date: string;
  weight: number;
  jumlah_karung: number;
  buy_price: number;
}

interface MixSource {
  key: string;
  product_name: string;
  supplier_code: string;
  supplier_name: string;
  arrival_date: string;
  incoming_stock_id: number;
  available_weight: number;
  available_karung: number;
  buy_price: number;
  take_weight: string;
  take_karung: string;
}

const today = () => new Date().toISOString().slice(0, 10);

const formatNumber = (value: number) =>
  Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 3 });

const formatDateId = (value?: string | null) => {
  if (!value) return '-';
  const parts = String(value).slice(0, 10).split('-');
  if (parts.length !== 3) return value;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const buildMixCodePreview = (goodsName: string, dateStr: string) => {
  const goods = String(goodsName || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
  if (!goods || !dateStr) return 'LAM-…-…';
  const parts = String(dateStr).slice(0, 10).split('-');
  const day =
    parts.length === 3 ? `${parts[2]}` : String(dateStr || '').replace(/-/g, '').slice(-2);
  return `LAM-${goods}-${day}`;
};

const MixStock: React.FC = () => {
  const [productTypes, setProductTypes] = useState<ProductType[]>([]);
  const [sourceProduct, setSourceProduct] = useState('');
  const [lots, setLots] = useState<StockLot[]>([]);
  const [lotsLoading, setLotsLoading] = useState(false);
  const [sources, setSources] = useState<MixSource[]>([]);
  const [mixDate, setMixDate] = useState(today());
  const [resultGoods, setResultGoods] = useState('');
  const [information, setInformation] = useState('');
  const [ongkosMix, setOngkosMix] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    axios
      .get('/api/purchasing/product-types')
      .then((res) => setProductTypes(res.data.data || []))
      .catch(console.error);
  }, []);

  useEffect(() => {
    if (!sourceProduct) {
      setLots([]);
      return;
    }
    let cancelled = false;
    const load = async () => {
      setLotsLoading(true);
      try {
        const res = await axios.get('/api/purchasing/mix-stock/lots', {
          params: { product: sourceProduct },
        });
        if (!cancelled) setLots(res.data.data || []);
      } catch (error: any) {
        if (!cancelled) {
          setLots([]);
          setMessage({
            type: 'error',
            text: error.response?.data?.error || 'Gagal memuat lot stok',
          });
        }
      } finally {
        if (!cancelled) setLotsLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [sourceProduct]);

  const productOptions = useMemo(
    () =>
      productTypes
        .map((p) => p.name)
        .filter(Boolean)
        .map((name) => ({ value: name, label: name })),
    [productTypes]
  );

  const addLotAsSource = (lot: StockLot) => {
    const key = `${lot.goods_name}@@${lot.supplier_code}@@${lot.incoming_stock_id}`;
    if (sources.some((s) => s.key === key)) {
      setMessage({ type: 'error', text: 'Lot ini sudah ditambahkan ke daftar mix' });
      return;
    }
    setSources((prev) => [
      ...prev,
      {
        key,
        product_name: lot.goods_name,
        supplier_code: lot.supplier_code,
        supplier_name: lot.supplier_name || '',
        arrival_date: lot.arrival_date,
        incoming_stock_id: lot.incoming_stock_id,
        available_weight: Number(lot.weight) || 0,
        available_karung: Number(lot.jumlah_karung) || 0,
        buy_price: Number(lot.buy_price) || 0,
        take_weight: String(lot.weight || ''),
        take_karung: String(lot.jumlah_karung || ''),
      },
    ]);
    setMessage(null);
  };

  const updateSource = (key: string, field: 'take_weight' | 'take_karung', value: string) => {
    setSources((prev) =>
      prev.map((s) => {
        if (s.key !== key) return s;
        if (field === 'take_weight') {
          const num = parseFloat(value);
          if (!isNaN(num) && num > s.available_weight) {
            return { ...s, take_weight: String(s.available_weight) };
          }
        }
        if (field === 'take_karung') {
          const num = parseInt(value, 10);
          if (!isNaN(num) && num > s.available_karung) {
            return { ...s, take_karung: String(s.available_karung) };
          }
        }
        return { ...s, [field]: value };
      })
    );
  };

  const removeSource = (key: string) => {
    setSources((prev) => prev.filter((s) => s.key !== key));
  };

  const totals = useMemo(() => {
    let weight = 0;
    let karung = 0;
    let totalPrice = 0;
    sources.forEach((s) => {
      const w = parseFloat(s.take_weight) || 0;
      const k = parseInt(s.take_karung, 10) || 0;
      const buyPrice = Number(s.buy_price) || 0;
      weight += w;
      karung += k;
      if (w > 0 && buyPrice > 0) {
        totalPrice += w * buyPrice;
      }
    });
    // Sama seperti H.Beli di Catat Barang Keluar: rata-rata tertimbang
    const avg = weight > 0 && totalPrice > 0 ? totalPrice / weight : 0;
    return { weight, karung, avg };
  }, [sources]);

  const ongkosMixPerKg = parseFloat(ongkosMix) || 0;
  const finalPricePerKg = totals.avg + ongkosMixPerKg;

  const avgPriceLabel =
    finalPricePerKg > 0 ? `Rp ${finalPricePerKg.toLocaleString('id-ID')}` : '-';

  const mixCodePreview = buildMixCodePreview(resultGoods, mixDate);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);

    if (sources.length === 0) {
      setMessage({ type: 'error', text: 'Tambahkan minimal 1 lot sumber' });
      return;
    }
    if (!resultGoods.trim()) {
      setMessage({ type: 'error', text: 'Pilih jenis barang hasil mix' });
      return;
    }
    if (!mixDate) {
      setMessage({ type: 'error', text: 'Tanggal mix wajib diisi' });
      return;
    }

    for (const s of sources) {
      const w = parseFloat(s.take_weight) || 0;
      const k = parseInt(s.take_karung, 10) || 0;
      if (w <= 0 || k <= 0) {
        setMessage({
          type: 'error',
          text: `Isi kg & karung ambil untuk ${s.supplier_code}`,
        });
        return;
      }
    }

    try {
      setSaving(true);
      const res = await axios.post('/api/purchasing/mix-stock', {
        mix_date: mixDate,
        result_goods_name: resultGoods.trim().toUpperCase(),
        information: information.trim(),
        ongkos_mix_per_kg: ongkosMixPerKg,
        sources: sources.map((s) => ({
          product_name: s.product_name,
          supplier_code: s.supplier_code,
          incoming_stock_id: s.incoming_stock_id,
          weight: parseFloat(s.take_weight) || 0,
          jumlah_karung: parseInt(s.take_karung, 10) || 0,
          buy_price: s.buy_price,
        })),
      });

      const data = res.data?.data;
      setMessage({
        type: 'success',
        text: `Mix berhasil → ${data?.code || mixCodePreview} · ${formatNumber(Number(data?.weight || totals.weight))} kg`,
      });
      setSources([]);
      setInformation('');
      setOngkosMix('');
      if (sourceProduct) {
        const lotsRes = await axios.get('/api/purchasing/mix-stock/lots', {
          params: { product: sourceProduct },
        });
        setLots(lotsRes.data.data || []);
      }
    } catch (error: any) {
      setMessage({
        type: 'error',
        text: error.response?.data?.error || 'Gagal menyimpan mix stok',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <div>
            <h2>Mix Stok</h2>
            <p className="section-desc">
              Keluarkan barang ber-kode tertentu → campur → masuk stok utama dengan kode{' '}
              <strong>LAM-jenis-tanggal</strong>
            </p>
          </div>
        </div>

        <div className="mix-flow-steps">
          <div className="mix-flow-step">1. Keluarkan lot</div>
          <div className="mix-flow-arrow">→</div>
          <div className="mix-flow-step mix-flow-step-mix">MIX</div>
          <div className="mix-flow-arrow">→</div>
          <div className="mix-flow-step">2. Masuk stok utama</div>
        </div>

        {message && (
          <div className={`mix-alert mix-alert-${message.type}`}>{message.text}</div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="mix-panel">
            <h3>1. Mengeluarkan barang dengan kode tertentu</h3>
            <div className="form-row">
              <div className="form-group">
                <label>Pilih produk sumber</label>
                <SearchableSelect
                  value={sourceProduct}
                  onChange={setSourceProduct}
                  options={productOptions}
                  placeholder="Pilih jenis barang"
                  searchPlaceholder="Cari produk…"
                />
              </div>
            </div>

            <div className="table-container mix-lots-table">
              <table>
                <thead>
                  <tr>
                    <th>Kode</th>
                    <th>Supplier</th>
                    <th>Tgl Masuk</th>
                    <th>Sisa (kg)</th>
                    <th>Sisa Karung</th>
                    <th>H.Beli</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {!sourceProduct ? (
                    <tr>
                      <td colSpan={7} className="empty-state">
                        Pilih produk sumber dulu
                      </td>
                    </tr>
                  ) : lotsLoading ? (
                    <tr>
                      <td colSpan={7} className="empty-state">
                        Memuat lot…
                      </td>
                    </tr>
                  ) : lots.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="empty-state">
                        Tidak ada sisa stok untuk produk ini
                      </td>
                    </tr>
                  ) : (
                    lots.map((lot) => (
                      <tr key={lot.incoming_stock_id}>
                        <td>{lot.supplier_code}</td>
                        <td>{lot.supplier_name || '-'}</td>
                        <td>{formatDateId(lot.arrival_date)}</td>
                        <td>{formatNumber(lot.weight)}</td>
                        <td>{formatNumber(lot.jumlah_karung)}</td>
                        <td>Rp {Math.round(lot.buy_price || 0).toLocaleString('id-ID')}</td>
                        <td>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => addLotAsSource(lot)}
                          >
                            + Tambah ke Mix
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <h4 className="mix-subtitle">Lot yang akan di-mix</h4>
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>Produk</th>
                    <th>Kode</th>
                    <th>Supplier</th>
                    <th>Ambil (kg)</th>
                    <th>Ambil Karung</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {sources.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="empty-state">
                        Belum ada lot dipilih
                      </td>
                    </tr>
                  ) : (
                    sources.map((s) => (
                      <tr key={s.key}>
                        <td>{s.product_name}</td>
                        <td>{s.supplier_code}</td>
                        <td>{s.supplier_name || '-'}</td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            step="0.001"
                            max={s.available_weight}
                            value={s.take_weight}
                            onChange={(e) => updateSource(s.key, 'take_weight', e.target.value)}
                          />
                          <small className="field-hint">max {formatNumber(s.available_weight)}</small>
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            max={s.available_karung}
                            value={s.take_karung}
                            onChange={(e) => updateSource(s.key, 'take_karung', e.target.value)}
                          />
                          <small className="field-hint">max {s.available_karung}</small>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn-delete"
                            onClick={() => removeSource(s.key)}
                          >
                            Hapus
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {sources.length > 0 && (
              <div className="mix-totals">
                Total ambil: <strong>{formatNumber(totals.weight)} kg</strong> ·{' '}
                <strong>{totals.karung} karung</strong> · H.Beli (average){' '}
                <strong>{avgPriceLabel}/kg</strong>
              </div>
            )}
          </div>

          <div className="mix-panel mix-panel-center">
            <div className="mix-badge">MIX</div>
          </div>

          <div className="mix-panel">
            <h3>2. Masukkan ke stok utama</h3>
            <div className="form-row">
              <div className="form-group">
                <label>Tanggal Mix *</label>
                <input
                  type="date"
                  value={mixDate}
                  onChange={(e) => setMixDate(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <label>Jenis Barang Hasil *</label>
                <SearchableSelect
                  value={resultGoods}
                  onChange={setResultGoods}
                  options={productOptions}
                  placeholder="Pilih jenis barang hasil"
                  searchPlaceholder="Cari jenis barang…"
                  required
                />
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>Kode hasil (otomatis)</label>
                <input type="text" value={mixCodePreview} readOnly className="mix-code-preview" />
              </div>
              <div className="form-group">
                <label>Ongkos Mix / kg</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={ongkosMix}
                  onChange={(e) => setOngkosMix(e.target.value)}
                  placeholder="0"
                />
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>Harga (average + ongkos)</label>
                <input
                  type="text"
                  value={finalPricePerKg > 0 ? `${avgPriceLabel}/kg` : '-'}
                  readOnly
                  className="mix-price-preview"
                  title="Rata-rata tertimbang + ongkos mix per kg"
                />
                {ongkosMixPerKg > 0 && totals.avg > 0 && (
                  <small className="field-hint">
                    Average Rp {totals.avg.toLocaleString('id-ID')} + Ongkos Rp {ongkosMixPerKg.toLocaleString('id-ID')}
                  </small>
                )}
              </div>
              <div className="form-group">
                <label>Keterangan</label>
                <input
                  type="text"
                  value={information}
                  onChange={(e) => setInformation(e.target.value)}
                  placeholder="Opsional"
                />
              </div>
            </div>

            <div className="form-actions">
              <button type="submit" className="btn-primary" disabled={saving || sources.length === 0}>
                {saving ? 'Menyimpan…' : 'Simpan Mix Stok'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default MixStock;
