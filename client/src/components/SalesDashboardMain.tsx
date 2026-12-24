import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine, ResponsiveContainer, Cell } from 'recharts';
import { isSameMonthJakarta } from '../utils/dateUtils';
import { toNumber, sumNumbers } from '../utils/numberFormat';
import './SalesDashboard.css';

interface OutgoingStock {
  id: number;
  customer_name: string;
  departure_date: string;
  account_name: string;
  product_name: string;
  weight: number;
  quantity: number;
  buy_price: number;
  sell_price: number;
  revenue_before_fee: number;
  revenue_after_fee: number;
  payment_status: 'paid' | 'unpaid';
  information: string;
  created_by_name: string;
}

interface StockSummary {
  goods_name: string;
  total_quantity: number;
  unit: string;
}

interface ChartData {
  goods_name: string;
  weight: number;
  color: string;
}

const SalesDashboardMain: React.FC = () => {
  const [stocks, setStocks] = useState<OutgoingStock[]>([]);
  const [stockSummary, setStockSummary] = useState<ChartData[]>([]);
  const [summary, setSummary] = useState<StockSummary[]>([]);
  const [totalWarehouse, setTotalWarehouse] = useState(0);
  const [totalNewGoods, setTotalNewGoods] = useState(0);
  const [totalReturnGoods, setTotalReturnGoods] = useState(0);
  const [stats, setStats] = useState({
    totalOutgoing: 0,
    totalWeight: 0,
    totalRevenue: 0,
    thisMonth: 0
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchDashboardData();
    // Auto-refresh summary and total every 3 seconds to stay synchronized with purchasing dashboard
    const interval = setInterval(() => {
      fetchStockSummary();
      fetchTotal();
      fetchTotalNewGoods();
      fetchTotalReturnGoods();
    }, 60000);
    
    return () => clearInterval(interval);
  }, []);

  const fetchStocks = async () => {
    try {
      const response = await axios.get('/api/sales/outgoing-stock');
      setStocks(response.data.data);
    } catch (error) {
      console.error('Error fetching stocks:', error);
    }
  };

  const fetchStockSummary = async () => {
    try {
      const response = await axios.get('/api/sales/stock/summary');
      const data = response.data.data || [];
      console.log('Sales Dashboard: Fetched stock summary:', data.length, 'items');
      
      // Filter out items with 0 stock and convert to chart format
      const filteredData: ChartData[] = data
        .filter((item: StockSummary) => (item.total_quantity || 0) > 0)
        .map((item: StockSummary): ChartData => ({
          goods_name: item.goods_name,
          weight: parseFloat(item.total_quantity.toString()) || 0,
          color: getStockColor(parseFloat(item.total_quantity.toString()) || 0)
        }))
        .sort((a: ChartData, b: ChartData) => b.weight - a.weight); // Sort by weight descending
      
      setStockSummary(filteredData);
      setSummary(data);
      console.log('Sales Dashboard: Updated chart with', filteredData.length, 'items');
    } catch (error) {
      console.error('Error fetching stock summary:', error);
    }
  };

  const getStockColor = (weight: number): string => {
    if (weight < 2000) return '#ef4444'; // Red - under-safe
    if (weight <= 4000) return '#f59e0b'; // Yellow - warning
    return '#10b981'; // Green - safe
  };

  const fetchDashboardData = async () => {
    try {
      // Fetch outgoing stock for stats
      const stocksResponse = await axios.get('/api/sales/outgoing-stock');
      const stocks = stocksResponse.data.data;
      setStocks(stocks);
      
      // Calculate stats
      const totalWeight = sumNumbers(stocks.map((stock: any) => stock.weight));
      const totalRevenue = sumNumbers(stocks.map((stock: any) => stock.revenue_after_fee));
      const thisMonth = stocks.filter((stock: any) =>
        isSameMonthJakarta(stock.departure_date)
      ).length;

      setStats({
        totalOutgoing: stocks.length,
        totalWeight,
        totalRevenue,
        thisMonth
      });

      // Fetch stock summary and total
      await fetchStockSummary();
      await fetchTotal();
      await fetchTotalNewGoods();
      await fetchTotalReturnGoods();
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    } finally {
      setLoading(false);
    }
  };


  const fetchSummary = async () => {
    try {
      const response = await axios.get('/api/sales/stock/summary');
      setSummary(response.data.data);
    } catch (error) {
      console.error('Error fetching summary:', error);
    }
  };

  const fetchTotal = async () => {
    try {
      const response = await axios.get('/api/sales/stock/total');
      const total = response.data?.total ?? 0;
      const totalNumber = typeof total === 'string' ? parseFloat(total) : Number(total);
      const finalTotal = isNaN(totalNumber) ? 0 : totalNumber;
      setTotalWarehouse(finalTotal);
    } catch (error) {
      console.error('Error fetching total:', error);
    }
  };

  const fetchTotalNewGoods = async () => {
    try {
      const response = await axios.get('/api/sales/stock/total-new-goods');
      const total = response.data?.total ?? 0;
      const totalNumber = typeof total === 'string' ? parseFloat(total) : Number(total);
      const finalTotal = isNaN(totalNumber) ? 0 : totalNumber;
      setTotalNewGoods(finalTotal);
    } catch (error) {
      console.error('Error fetching total new goods:', error);
    }
  };

  const fetchTotalReturnGoods = async () => {
    try {
      const response = await axios.get('/api/sales/stock/total-return-goods');
      const total = response.data?.total ?? 0;
      const totalNumber = typeof total === 'string' ? parseFloat(total) : Number(total);
      const finalTotal = isNaN(totalNumber) ? 0 : totalNumber;
      setTotalReturnGoods(finalTotal);
    } catch (error) {
      console.error('Error fetching total return goods:', error);
    }
  };

  if (loading) {
    return <div className="loading">Memuat data...</div>;
  }

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <h1>Dashboard Sales</h1>
        
        <div className="stats-grid">
          <div className="stat-card">
            <h3>Total Stok Keluar</h3>
            <p className="stat-value">{stats.totalOutgoing}</p>
          </div>
          <div className="stat-card">
            <h3>Total Berat</h3>
            <p className="stat-value">{stats.totalWeight.toLocaleString('id-ID')} kg</p>
          </div>
          <div className="stat-card">
            <h3>Total Pendapatan</h3>
            <p className="stat-value">Rp {stats.totalRevenue.toLocaleString('id-ID')}</p>
          </div>
          <div className="stat-card">
            <h3>Bulan Ini</h3>
            <p className="stat-value">{stats.thisMonth}</p>
          </div>
        </div>

        <div className="dashboard-sections">
          <div className="section-card">
            <h2>Summary Stock Warehouse</h2>
            <div className="stat-card" style={{ marginBottom: '15px' }}>
              <h3>Total Stock Warehouse</h3>
              <p className="stat-value">{totalWarehouse.toLocaleString('id-ID')} kg</p>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '15px', marginBottom: '20px' }}>
              <div className="stat-card" style={{ backgroundColor: '#e0f2fe', border: '1px solid #0ea5e9' }}>
                <h3 style={{ fontSize: '14px', color: '#0369a1' }}>Total Stok Barang Baru</h3>
                <p className="stat-value" style={{ color: '#0ea5e9' }}>{totalNewGoods.toLocaleString('id-ID')} kg</p>
              </div>
              <div className="stat-card" style={{ backgroundColor: '#fef3c7', border: '1px solid #f59e0b' }}>
                <h3 style={{ fontSize: '14px', color: '#92400e' }}>Total Stok Barang Return</h3>
                <p className="stat-value" style={{ color: '#f59e0b' }}>{totalReturnGoods.toLocaleString('id-ID')} kg</p>
              </div>
            </div>
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>Nama Produk</th>
                    <th>Total Quantity</th>
                    <th>Unit</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="empty-state">Tidak ada data</td>
                    </tr>
                  ) : (
                    summary.map((item, index) => (
                      <tr key={index}>
                        <td>{item.goods_name}</td>
                        <td>{item.total_quantity.toLocaleString('id-ID')}</td>
                        <td>{item.unit}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="section-card">
            <h2>Total Stok per Barang</h2>
            {stockSummary.length === 0 ? (
              <div className="empty-state" style={{ padding: '40px', textAlign: 'center' }}>
                Tidak ada stok tersedia
              </div>
            ) : (
              <div style={{ width: '100%', height: '500px', marginTop: '20px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={stockSummary}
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
                      {stockSummary.map((entry, index) => (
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
          </div>
        </div>
      </div>
    </div>
  );
};

export default SalesDashboardMain;

