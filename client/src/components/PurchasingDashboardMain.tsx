import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine, ResponsiveContainer, Cell } from 'recharts';
import { toNumber, sumNumbers } from '../utils/numberFormat';
import { formatDateDisplayId } from '../utils/dateUtils';
import './PurchasingDashboard.css';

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

const PurchasingDashboardMain: React.FC = () => {
  const [stockSummary, setStockSummary] = useState<ChartData[]>([]);
  const [returnGoods, setReturnGoods] = useState<any[]>([]);
  const [stats, setStats] = useState({
    totalWeight: 0,
    totalValue: 0
  });

  useEffect(() => {
    fetchDashboardData();
    // Refresh all dashboard data every 3 seconds to stay synchronized
    const interval = setInterval(() => {
      fetchTotalWeight();
      fetchTotalValue();
      fetchStockSummary();
      fetchReturnGoods();
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  const fetchStockSummary = async () => {
    try {
      const response = await axios.get('/api/purchasing/stock/summary');
      const data = response.data.data || [];
      console.log('Dashboard: Fetched stock summary:', data.length, 'items');
      // Filter out items with 0 stock and convert to chart format
      const filteredData: ChartData[] = data
        .filter((item: StockSummary) => (item.total_quantity || 0) > 0)
        .map((item: StockSummary): ChartData => ({
          goods_name: item.goods_name,
          weight: toNumber(item.total_quantity),
          color: getStockColor(toNumber(item.total_quantity))
        }))
        .sort((a: ChartData, b: ChartData) => b.weight - a.weight); // Sort by weight descending
      setStockSummary(filteredData);
      console.log('Dashboard: Updated chart with', filteredData.length, 'items');
    } catch (error) {
      console.error('Error fetching stock summary:', error);
    }
  };

  const getStockColor = (weight: number): string => {
    if (weight < 2000) return '#ef4444'; // Red - under-safe
    if (weight <= 4000) return '#f59e0b'; // Yellow - warning
    return '#10b981'; // Green - safe
  };

  const fetchTotalWeight = async () => {
    try {
      const response = await axios.get('/api/purchasing/dashboard/total-weight');
      const totalWeight = response.data.totalWeight || 0;
      setStats(prev => ({
        ...prev,
        totalWeight: toNumber(totalWeight)
      }));
      console.log('Dashboard: Updated total weight:', totalWeight, 'kg');
    } catch (error) {
      console.error('Error fetching total weight:', error);
    }
  };

  const fetchTotalValue = async () => {
    try {
      const response = await axios.get('/api/purchasing/incoming-stock');
      const allStocks = response.data.data || [];
      // Calculate total value (only for new goods, excluding return goods)
      const totalValue = sumNumbers(
        allStocks
          .filter((stock: any) => !stock.is_return_goods)
          .map((stock: any) => stock.total_price)
      );
      setStats(prev => ({
        ...prev,
        totalValue
      }));
    } catch (error) {
      console.error('Error fetching total value:', error);
    }
  };

  const fetchReturnGoods = async () => {
    try {
      const returnGoodsResponse = await axios.get('/api/purchasing/return-goods');
      setReturnGoods(returnGoodsResponse.data.data.slice(0, 10));
    } catch (error) {
      console.error('Error fetching return goods:', error);
    }
  };

  const fetchDashboardData = async () => {
    try {
      // Fetch all data on initial load
      await Promise.all([
        fetchTotalWeight(),
        fetchTotalValue(),
        fetchStockSummary(),
        fetchReturnGoods()
      ]);
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    }
  };

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <h1>Dashboard Purchasing</h1>
        
        <div className="stats-grid">
          <div className="stat-card">
            <h3>Total Berat</h3>
            <p className="stat-value">{stats.totalWeight.toLocaleString('id-ID')} kg</p>
          </div>
          <div className="stat-card">
            <h3>Total Nilai</h3>
            <p className="stat-value">Rp {stats.totalValue.toLocaleString('id-ID')}</p>
          </div>
        </div>

        <div className="dashboard-sections">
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

          <div className="section-card">
            <h2>Barang Return ({returnGoods.length})</h2>
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>No</th>
                    <th>Nama Supplier</th>
                    <th>Nama Barang</th>
                    <th>Alasan Return</th>
                    <th>Tanggal</th>
                  </tr>
                </thead>
                <tbody>
                  {returnGoods.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="empty-state">Tidak ada barang return</td>
                    </tr>
                  ) : (
                    returnGoods.map((good, index) => (
                      <tr key={good.id}>
                        <td>{index + 1}</td>
                        <td>{good.supplier_name}</td>
                        <td>{good.goods_name}</td>
                        <td>{good.return_reason || '-'}</td>
                        <td>{formatDateDisplayId(good.arrival_date)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PurchasingDashboardMain;

