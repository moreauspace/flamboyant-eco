import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useLanguage } from '../context/LanguageContext';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine, ResponsiveContainer, Cell } from 'recharts';
import './PurchasingDashboard.css';

interface ChartData {
  goods_name: string;
  weight: number;
  color?: string;
}

const mergeWithAllProducts = (apiItems: any[], productNames: string[]) => {
  const stockMap = new Map(
    apiItems.map((item) => [item.goods_name, item])
  );

  const allNames = new Set<string>([
    ...productNames,
    ...apiItems.map((item) => item.goods_name)
  ]);

  return Array.from(allNames)
    .map((goodsName) => {
      const existing = stockMap.get(goodsName);
      return {
        goods_name: goodsName,
        total_quantity: existing?.total_quantity ?? 0,
        average_price: existing?.average_price ?? 0
      };
    })
    .sort((a, b) => {
      if (b.total_quantity !== a.total_quantity) {
        return b.total_quantity - a.total_quantity;
      }
      return a.goods_name.localeCompare(b.goods_name);
    });
};

const StockManagement: React.FC = () => {
  const { t } = useLanguage();
  const [summary, setSummary] = useState<any[]>([]);
  const [summaryReturn, setSummaryReturn] = useState<any[]>([]);
  const [totalWarehouse, setTotalWarehouse] = useState<number>(0);
  const [totalReturn, setTotalReturn] = useState<number>(0);
  const [totalFactoryReturn, setTotalFactoryReturn] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [chartDataNewGoods, setChartDataNewGoods] = useState<ChartData[]>([]);
  const [chartDataReturnGoods, setChartDataReturnGoods] = useState<ChartData[]>([]);
  const [productNames, setProductNames] = useState<string[]>([]);
  const [zeroResetBusy, setZeroResetBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const fetchProductTypes = async () => {
    try {
      const response = await axios.get('/api/purchasing/product-types');
      const names = (response.data.data || []).map((item: { name: string }) => item.name);
      setProductNames(names);
      return names as string[];
    } catch (error) {
      console.error('Error fetching product types:', error);
      setProductNames([]);
      return [] as string[];
    }
  };

  useEffect(() => {
    const load = async () => {
      const names = await fetchProductTypes();
      await Promise.all([
        fetchSummary(names),
        fetchSummaryReturn(names),
        fetchTotal(),
        fetchTotalReturn(),
        fetchTotalFactoryReturn(),
      ]);
      setLoading(false);
    };
    load();

    // Auto-refresh summary and total every 3 seconds to stay synchronized with dashboard
    const interval = setInterval(async () => {
      const names = await fetchProductTypes();
      fetchSummary(names);
      fetchSummaryReturn(names);
      fetchTotal();
      fetchTotalReturn();
      fetchTotalFactoryReturn();
    }, 3000);

    return () => clearInterval(interval);
  }, []);

  // Update total whenever summary changes (ensures consistency - total always matches summary)
  useEffect(() => {
    if (summary.length > 0) {
      const calculatedTotal = summary.reduce((sum, item) => {
        const qty = typeof item.total_quantity === 'string' ? parseFloat(item.total_quantity) : Number(item.total_quantity);
        return sum + (isNaN(qty) ? 0 : qty);
      }, 0);
      // Only update if calculated total is different to avoid unnecessary re-renders
      if (Math.abs(calculatedTotal - totalWarehouse) > 0.01) {
        setTotalWarehouse(calculatedTotal);
      }
    }
  }, [summary, totalWarehouse]);

  const getStockColor = (weight: number): string => {
    if (weight < 2000) return '#ef4444'; // Red - under-safe
    if (weight <= 4000) return '#f59e0b'; // Yellow - warning
    return '#10b981'; // Green - safe
  };

  const fetchSummary = async (names: string[] = productNames) => {
    try {
      const response = await axios.get('/api/purchasing/stock/summary');
      const data = response.data.data || [];
      const sortedData = mergeWithAllProducts(data, names);
      setSummary(sortedData);
      
      // Convert to chart data format with color coding (same as dashboard)
      const chartData: ChartData[] = sortedData
        .filter((item: any) => (item.total_quantity || 0) > 0)
        .map((item: any): ChartData => ({
          goods_name: item.goods_name,
          weight: parseFloat(item.total_quantity.toString()) || 0,
          color: getStockColor(parseFloat(item.total_quantity.toString()) || 0)
        }));
      setChartDataNewGoods(chartData);
      
      console.log('Stock Management: Updated summary table with', sortedData.length, 'items');
    } catch (error) {
      console.error('Error fetching summary:', error);
    }
  };

  const fetchTotal = async () => {
    try {
      // Always fetch from API to ensure accuracy and synchronization
      console.log('[STOCK MANAGEMENT] Fetching total warehouse stock from API...');
      const response = await axios.get('/api/purchasing/stock/total');
      console.log('[STOCK MANAGEMENT] Response received:', response.status, response.data);
      const total = response.data?.total ?? 0;
      const totalNumber = typeof total === 'string' ? parseFloat(total) : Number(total);
      const finalTotal = isNaN(totalNumber) ? 0 : totalNumber;
      console.log('[STOCK MANAGEMENT] Parsed total from API:', finalTotal);
      setTotalWarehouse(finalTotal);
    } catch (error: any) {
      console.error('[STOCK MANAGEMENT] Error fetching total:', error);
      // If API fails, calculate from summary as fallback
      if (summary.length > 0) {
        const calculatedTotal = summary.reduce((sum, item) => {
          const qty = typeof item.total_quantity === 'string' ? parseFloat(item.total_quantity) : Number(item.total_quantity);
          return sum + (isNaN(qty) ? 0 : qty);
        }, 0);
        console.log('[STOCK MANAGEMENT] Using fallback calculation from summary:', calculatedTotal);
        setTotalWarehouse(calculatedTotal);
      }
    }
  };

  const fetchSummaryReturn = async (names: string[] = productNames) => {
    try {
      const response = await axios.get('/api/purchasing/stock/summary-return');
      const data = response.data.data || [];
      const sortedData = mergeWithAllProducts(data, names);
      setSummaryReturn(sortedData);
      
      // Convert to chart data format (normal bar chart, no color coding)
      const chartData: ChartData[] = sortedData
        .filter((item: any) => (item.total_quantity || 0) > 0)
        .map((item: any): ChartData => ({
          goods_name: item.goods_name,
          weight: parseFloat(item.total_quantity.toString()) || 0
        }));
      setChartDataReturnGoods(chartData);
      
      console.log('Stock Management: Updated return goods summary table with', sortedData.length, 'items');
    } catch (error) {
      console.error('Error fetching return goods summary:', error);
    }
  };

  const fetchTotalReturn = async () => {
    try {
      console.log('[STOCK MANAGEMENT] Fetching total return goods stock from API...');
      const response = await axios.get('/api/purchasing/stock/total-return');
      console.log('[STOCK MANAGEMENT] Return goods response received:', response.status, response.data);
      const total = response.data?.total ?? 0;
      const totalNumber = typeof total === 'string' ? parseFloat(total) : Number(total);
      const finalTotal = isNaN(totalNumber) ? 0 : totalNumber;
      console.log('[STOCK MANAGEMENT] Parsed return goods total from API:', finalTotal);
      setTotalReturn(finalTotal);
    } catch (error: any) {
      console.error('[STOCK MANAGEMENT] Error fetching return goods total:', error);
      // If API fails, calculate from summary as fallback
      if (summaryReturn.length > 0) {
        const calculatedTotal = summaryReturn.reduce((sum, item) => {
          const qty = typeof item.total_quantity === 'string' ? parseFloat(item.total_quantity) : Number(item.total_quantity);
          return sum + (isNaN(qty) ? 0 : qty);
        }, 0);
        console.log('[STOCK MANAGEMENT] Using fallback calculation from return goods summary:', calculatedTotal);
        setTotalReturn(calculatedTotal);
      }
    }
  };

  const fetchTotalFactoryReturn = async () => {
    try {
      const response = await axios.get('/api/purchasing/stock/total-factory-return');
      const total = response.data?.total ?? 0;
      const totalNumber = typeof total === 'string' ? parseFloat(total) : Number(total);
      setTotalFactoryReturn(Number.isFinite(totalNumber) ? totalNumber : 0);
    } catch (error) {
      console.error('[STOCK MANAGEMENT] Error fetching factory return total:', error);
      setTotalFactoryReturn(0);
    }
  };

  const refreshAll = async () => {
    const names = await fetchProductTypes();
    await Promise.all([
      fetchSummary(names),
      fetchSummaryReturn(names),
      fetchTotal(),
      fetchTotalReturn(),
      fetchTotalFactoryReturn(),
    ]);
  };

  const handleZeroReset = async (goodsName: string, bookQty: number) => {
    const qtyLabel = Number(bookQty || 0).toLocaleString('id-ID');
    const ok = window.confirm(
      `Pastikan fisik "${goodsName}" sudah HABIS di gudang.\n\n` +
      `Sisa buku saat ini: ${qtyLabel} kg\n` +
      `Sistem akan menyesuaikan agar menjadi 0 kg.\n\n` +
      `Tanpa jurnal akuntansi. Lanjutkan?`
    );
    if (!ok) return;

    setZeroResetBusy(goodsName);
    try {
      const response = await axios.post('/api/purchasing/stock/zero-reset', {
        product_name: goodsName,
        confirm: true,
      });
      setToast({
        message: response.data?.message || `${goodsName} disetel ke 0`,
        type: 'success',
      });
      await refreshAll();
    } catch (error: any) {
      console.error('Error zero-reset stock:', error);
      setToast({
        message: error.response?.data?.error || `Gagal setel ${goodsName} ke 0`,
        type: 'error',
      });
    } finally {
      setZeroResetBusy(null);
      setTimeout(() => setToast(null), 4000);
    }
  };

  if (loading) {
    return <div className="loading">Memuat data...</div>;
  }

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <h2>Manajemen Stock</h2>
        </div>

        {toast && (
          <div
            style={{
              marginBottom: 16,
              padding: '10px 14px',
              borderRadius: 6,
              background: toast.type === 'success' ? '#ecfdf5' : '#fef2f2',
              color: toast.type === 'success' ? '#065f46' : '#991b1b',
              border: `1px solid ${toast.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
            }}
          >
            {toast.message}
          </div>
        )}

        <div className="stats-grid" style={{ marginBottom: '30px' }}>
          <div className="stat-card">
            <h3>Total Stock Warehouse (New Goods)</h3>
            <p className="stat-value">{typeof totalWarehouse === 'number' && !isNaN(totalWarehouse) ? totalWarehouse.toLocaleString('id-ID') : '0'} kg</p>
          </div>
          <div className="stat-card">
            <h3>Total Stock Warehouse (Return Goods)</h3>
            <p className="stat-value">{typeof totalReturn === 'number' && !isNaN(totalReturn) ? totalReturn.toLocaleString('id-ID') : '0'} kg</p>
          </div>
          <div className="stat-card">
            <h3>Total Stok Retur di Pabrik</h3>
            <p className="stat-value">
              {typeof totalFactoryReturn === 'number' && !isNaN(totalFactoryReturn)
                ? totalFactoryReturn.toLocaleString('id-ID')
                : '0'}{' '}
              kg
            </p>
          </div>
        </div>

        <div className="section-card" style={{ marginBottom: '20px' }}>
          <h3>Summary per Produk (New Goods)</h3>
          <p style={{ margin: '0 0 12px', fontSize: 13, color: '#4b5563', lineHeight: 1.45 }}>
            Jika fisik suatu jenis sudah habis, klik <strong>Setel ke 0</strong> agar sisa buku ikut menjadi nol
            (tanpa jurnal). Hanya lakukan saat gudang benar-benar kosong untuk jenis itu.
          </p>
          
          {/* Bar Chart for New Goods */}
          {chartDataNewGoods.length === 0 ? (
            <div className="empty-state" style={{ padding: '40px', textAlign: 'center' }}>
              Tidak ada stok tersedia
            </div>
          ) : (
            <div style={{ width: '100%', height: '500px', marginTop: '20px', marginBottom: '30px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartDataNewGoods}
                  margin={{ top: 20, right: 30, left: 20, bottom: 80 }}
                >
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    dataKey="goods_name"
                    angle={-45}
                    textAnchor="end"
                    height={120}
                    interval={0}
                    style={{ fontSize: '12px' }}
                  />
                  <YAxis
                    label={{ value: 'Berat (kg)', angle: -90, position: 'insideLeft' }}
                    style={{ fontSize: '12px' }}
                  />
                  <Tooltip
                    formatter={(value: number | undefined) => value ? [`${value.toLocaleString('id-ID')} kg`, 'Berat'] : ['', '']}
                    labelFormatter={(label: string) => `Barang: ${label}`}
                  />
                  <Legend />
                  <ReferenceLine y={2000} stroke="#ef4444" strokeDasharray="5 5" label={{ value: "Under-Safe (2000kg)", position: "top" }} />
                  <ReferenceLine y={4000} stroke="#f59e0b" strokeDasharray="5 5" label={{ value: "Warning (4000kg)", position: "top" }} />
                  <Bar
                    dataKey="weight"
                    name="Berat (kg)"
                  >
                    {chartDataNewGoods.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              <div style={{ marginTop: '20px', display: 'flex', justifyContent: 'center', gap: '20px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ width: '20px', height: '20px', backgroundColor: '#ef4444', borderRadius: '4px' }}></div>
                  <span style={{ fontSize: '14px' }}>&lt; 2000kg (Under-Safe)</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ width: '20px', height: '20px', backgroundColor: '#f59e0b', borderRadius: '4px' }}></div>
                  <span style={{ fontSize: '14px' }}>2000-4000kg (Warning)</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ width: '20px', height: '20px', backgroundColor: '#10b981', borderRadius: '4px' }}></div>
                  <span style={{ fontSize: '14px' }}>&gt; 4000kg (Safe)</span>
                </div>
              </div>
            </div>
          )}

          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Nama Produk</th>
                  <th>Total Quantity</th>
                  <th>Harga</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {summary.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="empty-state">Tidak ada data</td>
                  </tr>
                ) : (
                  summary.map((item) => {
                    const qty = Number(item.total_quantity) || 0;
                    const isBusy = zeroResetBusy === item.goods_name;
                    const canZero = Math.abs(qty) > 0.001;
                    return (
                      <tr key={item.goods_name}>
                        <td>{item.goods_name}</td>
                        <td style={{ color: qty < -0.001 ? '#b91c1c' : undefined, fontWeight: qty < -0.001 ? 700 : undefined }}>
                          {qty.toLocaleString('id-ID')} kg
                        </td>
                        <td>{item.average_price > 0 ? `Rp ${item.average_price.toLocaleString('id-ID')}` : '-'}</td>
                        <td>
                          <button
                            type="button"
                            disabled={!canZero || !!zeroResetBusy}
                            onClick={() => handleZeroReset(item.goods_name, qty)}
                            style={{
                              padding: '6px 10px',
                              fontSize: 12,
                              borderRadius: 4,
                              border: '1px solid #9ca3af',
                              background: canZero ? '#fff7ed' : '#f3f4f6',
                              color: canZero ? '#9a3412' : '#9ca3af',
                              cursor: canZero && !zeroResetBusy ? 'pointer' : 'not-allowed',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {isBusy ? 'Menyetel…' : 'Setel ke 0'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="section-card" style={{ marginBottom: '20px' }}>
          <h3>Summary per Produk (Return Goods)</h3>
          
          {/* Bar Chart for Return Goods (Normal Bar Chart) */}
          {chartDataReturnGoods.length === 0 ? (
            <div className="empty-state" style={{ padding: '40px', textAlign: 'center' }}>
              Tidak ada stok return tersedia
            </div>
          ) : (
            <div style={{ width: '100%', height: '500px', marginTop: '20px', marginBottom: '30px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartDataReturnGoods}
                  margin={{ top: 20, right: 30, left: 20, bottom: 80 }}
                >
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    dataKey="goods_name"
                    angle={-45}
                    textAnchor="end"
                    height={120}
                    interval={0}
                    style={{ fontSize: '12px' }}
                  />
                  <YAxis
                    label={{ value: 'Berat (kg)', angle: -90, position: 'insideLeft' }}
                    style={{ fontSize: '12px' }}
                  />
                  <Tooltip
                    formatter={(value: number | undefined) => value ? [`${value.toLocaleString('id-ID')} kg`, 'Berat'] : ['', '']}
                    labelFormatter={(label: string) => `Barang: ${label}`}
                  />
                  <Legend />
                  <Bar
                    dataKey="weight"
                    name="Berat (kg)"
                    fill="#8884d8"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Nama Produk</th>
                  <th>Total Quantity</th>
                  <th>Harga</th>
                </tr>
              </thead>
              <tbody>
                {summaryReturn.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="empty-state">Tidak ada data</td>
                  </tr>
                ) : (
                  summaryReturn.map((item) => (
                    <tr key={item.goods_name}>
                      <td>{item.goods_name}</td>
                      <td>{item.total_quantity.toLocaleString('id-ID')} kg</td>
                      <td>{item.average_price > 0 ? `Rp ${item.average_price.toLocaleString('id-ID')}` : '-'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StockManagement;
