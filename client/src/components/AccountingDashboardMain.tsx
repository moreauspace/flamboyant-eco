import React, { useState, useEffect } from 'react';
import axios from 'axios';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer, PieChart, Pie, Cell,
} from 'recharts';
import {
  CHART_COLORS, formatCurrency, formatMonth,
} from '../utils/accountingUtils';
import { getWeekMonday, formatWeekRange } from '../utils/weekUtils';
import './AccountingDashboard.css';

interface Plant {
  id: number;
  code: string;
  name: string;
}

interface Cashflow {
  id: number;
  type: 'income' | 'outcome';
  amount: number;
  description: string;
  date: string;
  plant_name: string;
  plant_code: string;
  category: string;
}

interface Summary {
  total_income: number;
  total_outcome: number;
  balance: number;
}

interface PlantSummary extends Summary {
  plant_id: number;
  plant_code: string;
  plant_name: string;
}

interface MonthlyData {
  month: string;
  income: number;
  outcome: number;
  balance: number;
}

interface CategoryData {
  category: string;
  type: string;
  total: number;
}

interface SalarySummary {
  total_employees: number;
  total_payroll: number;
  total_paid: number;
  total_unpaid: number;
  paid_count: number;
  unpaid_count: number;
  without_record: number;
}

const AccountingDashboardMain: React.FC = () => {
  const [plants, setPlants] = useState<Plant[]>([]);
  const [selectedPlantId, setSelectedPlantId] = useState<string>('');
  const [summary, setSummary] = useState<Summary>({ total_income: 0, total_outcome: 0, balance: 0 });
  const [plantSummaries, setPlantSummaries] = useState<PlantSummary[]>([]);
  const [monthlyData, setMonthlyData] = useState<MonthlyData[]>([]);
  const [categoryData, setCategoryData] = useState<CategoryData[]>([]);
  const [recentCashflows, setRecentCashflows] = useState<Cashflow[]>([]);
  const [salarySummary, setSalarySummary] = useState<SalarySummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchPlants();
  }, []);

  useEffect(() => {
    if (plants.length === 0) return;
    fetchDashboardData();
    const interval = setInterval(fetchDashboardData, 60000);
    return () => clearInterval(interval);
  }, [plants, selectedPlantId]);

  const fetchPlants = async () => {
    try {
      const response = await axios.get('/api/accounting/plants');
      setPlants(response.data.data);
    } catch (error) {
      console.error('Error fetching plants:', error);
    }
  };

  const fetchDashboardData = async () => {
    try {
      const params = new URLSearchParams();
      if (selectedPlantId) params.append('plantId', selectedPlantId);

      const now = new Date();
      const salaryParams = new URLSearchParams({
        weekStart: getWeekMonday(now),
      });
      if (selectedPlantId) salaryParams.append('plantId', selectedPlantId);

      const requests = [
        axios.get(`/api/accounting/cashflow/summary?${params.toString()}`),
        axios.get(`/api/accounting/cashflow/monthly?${params.toString()}`),
        axios.get(`/api/accounting/cashflow/by-category?${params.toString()}`),
        axios.get(`/api/accounting/cashflow?${params.toString()}`),
        axios.get(`/api/accounting/salary/summary?${salaryParams.toString()}`),
      ];

      if (!selectedPlantId) {
        requests.push(axios.get('/api/accounting/cashflow/summary/by-plant'));
      }

      const results = await Promise.all(requests);
      setSummary(results[0].data.summary);
      setMonthlyData(results[1].data.data);
      setCategoryData(results[2].data.data);
      setRecentCashflows(results[3].data.data.slice(0, 10));
      setSalarySummary(results[4].data.summary);

      if (!selectedPlantId && results[5]) {
        setPlantSummaries(results[5].data.data);
      } else {
        setPlantSummaries([]);
      }
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    } finally {
      setLoading(false);
    }
  };

  const outcomeCategories = categoryData.filter((c) => c.type === 'outcome');
  const pieData = outcomeCategories.map((c) => ({ name: c.category, value: c.total }));
  const thisMonthCount = recentCashflows.filter((c) => {
    const d = new Date(c.date);
    const now = new Date();
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;

  if (loading && plants.length === 0) {
    return <div className="loading">Memuat data...</div>;
  }

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <h1>Dashboard Accounting</h1>

        <div className="plant-tabs">
          <button
            className={`plant-tab ${selectedPlantId === '' ? 'active' : ''}`}
            onClick={() => setSelectedPlantId('')}
          >
            Semua Pabrik
          </button>
          {plants.map((plant) => (
            <button
              key={plant.id}
              className={`plant-tab ${selectedPlantId === plant.id.toString() ? 'active' : ''} plant-tab-${plant.code}`}
              onClick={() => setSelectedPlantId(plant.id.toString())}
            >
              {plant.name}
            </button>
          ))}
        </div>

        <div className="stats-grid">
          <div className="stat-card">
            <h3>Total Pemasukan</h3>
            <p className="stat-value income-text">{formatCurrency(summary.total_income)}</p>
          </div>
          <div className="stat-card">
            <h3>Total Pengeluaran</h3>
            <p className="stat-value outcome-text">{formatCurrency(summary.total_outcome)}</p>
          </div>
          <div className="stat-card">
            <h3>Saldo</h3>
            <p className={`stat-value ${summary.balance >= 0 ? 'income-text' : 'outcome-text'}`}>
              {formatCurrency(summary.balance)}
            </p>
          </div>
          <div className="stat-card">
            <h3>Transaksi Bulan Ini</h3>
            <p className="stat-value">{thisMonthCount}</p>
          </div>
        </div>

        {!selectedPlantId && plantSummaries.length > 0 && (
          <div className="plant-comparison">
            {plantSummaries.map((ps) => (
              <div key={ps.plant_id} className={`plant-card plant-card-${ps.plant_code}`}>
                <h3>{ps.plant_name}</h3>
                <div className="plant-stats">
                  <div><span>Pemasukan</span><strong className="income-text">{formatCurrency(ps.total_income)}</strong></div>
                  <div><span>Pengeluaran</span><strong className="outcome-text">{formatCurrency(ps.total_outcome)}</strong></div>
                  <div><span>Saldo</span><strong className={ps.balance >= 0 ? 'income-text' : 'outcome-text'}>{formatCurrency(ps.balance)}</strong></div>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="dashboard-sections">
          {salarySummary && (
            <div className="section-card">
              <h2>Pembayaran Gaji — {formatWeekRange(getWeekMonday())}</h2>
              <p className="section-desc">Per hitungan hari · Dibayar setiap Sabtu</p>
              <div className="stats-grid" style={{ marginBottom: 0 }}>
                <div className="stat-card">
                  <h3>Karyawan Aktif</h3>
                  <p className="stat-value">{salarySummary.total_employees}</p>
                </div>
                <div className="stat-card">
                  <h3>Total Gaji</h3>
                  <p className="stat-value">{formatCurrency(salarySummary.total_payroll)}</p>
                </div>
                <div className="stat-card">
                  <h3>Sudah Dibayar</h3>
                  <p className="stat-value income-text">{formatCurrency(salarySummary.total_paid)}</p>
                  <span className="stat-sub">{salarySummary.paid_count} orang</span>
                </div>
                <div className="stat-card">
                  <h3>Belum Dibayar</h3>
                  <p className="stat-value outcome-text">{formatCurrency(salarySummary.total_unpaid)}</p>
                  <span className="stat-sub">{salarySummary.unpaid_count + salarySummary.without_record} orang</span>
                </div>
              </div>
            </div>
          )}

          <div className="section-card">
            <h2>Tren Bulanan</h2>
            {monthlyData.length === 0 ? (
              <p className="chart-empty">Belum ada data untuk ditampilkan</p>
            ) : (
              <div style={{ width: '100%', height: '400px', marginTop: '20px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" tickFormatter={formatMonth} fontSize={12} />
                    <YAxis tickFormatter={(v) => `${(Number(v) / 1000000).toFixed(0)}jt`} fontSize={12} />
                    <Tooltip formatter={(v) => formatCurrency(Number(v ?? 0))} labelFormatter={formatMonth} />
                    <Legend />
                    <Bar dataKey="income" name="Pemasukan" fill="#10b981" />
                    <Bar dataKey="outcome" name="Pengeluaran" fill="#ef4444" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="section-card">
            <h2>Pengeluaran per Kategori</h2>
            {pieData.length === 0 ? (
              <p className="chart-empty">Belum ada data pengeluaran</p>
            ) : (
              <div style={{ width: '100%', height: '400px', marginTop: '20px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={120}
                      label={({ name, percent }) => `${name} (${((percent ?? 0) * 100).toFixed(0)}%)`}
                    >
                      {pieData.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v) => formatCurrency(Number(v ?? 0))} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="section-card">
            <h2>Transaksi Terbaru ({recentCashflows.length})</h2>
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>No</th>
                    <th>Pabrik</th>
                    <th>Tipe</th>
                    <th>Kategori</th>
                    <th>Jumlah</th>
                    <th>Deskripsi</th>
                    <th>Tanggal</th>
                  </tr>
                </thead>
                <tbody>
                  {recentCashflows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="empty-state">Tidak ada data</td>
                    </tr>
                  ) : (
                    recentCashflows.map((cashflow, index) => (
                      <tr key={cashflow.id}>
                        <td>{index + 1}</td>
                        <td>
                          <span className={`plant-badge plant-badge-${cashflow.plant_code}`}>
                            {cashflow.plant_code === 'gilingan' ? 'Gilingan' : (cashflow.plant_name || '-')}
                          </span>
                        </td>
                        <td>
                          <span className={`type-badge ${cashflow.type}`}>
                            {cashflow.type === 'income' ? 'Pemasukan' : 'Pengeluaran'}
                          </span>
                        </td>
                        <td>{cashflow.category || '-'}</td>
                        <td className={cashflow.type === 'income' ? 'amount-income' : 'amount-outcome'}>
                          {cashflow.type === 'income' ? '+' : '-'} {formatCurrency(cashflow.amount)}
                        </td>
                        <td>{cashflow.description}</td>
                        <td>{new Date(cashflow.date).toLocaleDateString('id-ID')}</td>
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

export default AccountingDashboardMain;
