import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, PieChart, Pie, Cell,
} from 'recharts';
import { formatCurrency, formatMonth, CHART_COLORS } from '../utils/accountingUtils';
import LabaRugiReport from './LabaRugiReport';
import NeracaReport from './NeracaReport';
import NeracaSaldoReport from './NeracaSaldoReport';
import BukuBesarReport from './BukuBesarReport';
import './AccountingDashboard.css';
import './AccountingFormal.css';

type ReportTab = 'arus-kas' | 'laba-rugi' | 'neraca' | 'neraca-saldo' | 'buku-besar';

interface Summary {
  total_in: number;
  total_out: number;
  balance: number;
}

interface AccountRow {
  id: number;
  name: string;
  type: string;
  plant_name?: string;
  balance: number;
  total_in: number;
  total_out: number;
  opening_balance: number;
}

const FinancialReport: React.FC = () => {
  const now = new Date();
  const firstOfMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const today = now.toISOString().slice(0, 10);

  const [startDate, setStartDate] = useState(firstOfMonth);
  const [endDate, setEndDate] = useState(today);
  const [summary, setSummary] = useState<Summary>({ total_in: 0, total_out: 0, balance: 0 });
  const [byCategory, setByCategory] = useState<{ category: string; direction: string; total: number }[]>([]);
  const [byAccount, setByAccount] = useState<AccountRow[]>([]);
  const [monthly, setMonthly] = useState<{ month: string; income: number; outcome: number; balance: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ReportTab>('arus-kas');

  useEffect(() => {
    if (tab === 'arus-kas') fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate, endDate, tab]);

  const TABS: { id: ReportTab; label: string }[] = [
    { id: 'arus-kas', label: 'Arus Kas' },
    { id: 'laba-rugi', label: 'Laba Rugi' },
    { id: 'neraca', label: 'Neraca' },
    { id: 'neraca-saldo', label: 'Neraca Saldo' },
    { id: 'buku-besar', label: 'Buku Besar' },
  ];

  const fetchAll = async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (startDate) params.append('startDate', startDate);
    if (endDate) params.append('endDate', endDate);
    try {
      const [s, c, a, m] = await Promise.all([
        axios.get(`/api/accounting/laporan/summary?${params}`),
        axios.get(`/api/accounting/laporan/by-category?${params}`),
        axios.get('/api/accounting/laporan/by-account'),
        axios.get('/api/accounting/laporan/monthly'),
      ]);
      setSummary(s.data.summary);
      setByCategory(c.data.data || []);
      setByAccount(a.data.data || []);
      setMonthly(m.data.data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const outcomePie = byCategory
    .filter((r) => r.direction === 'out')
    .map((r) => ({ name: r.category, value: r.total }));

  const exportCSV = () => {
    const lines = [
      'Laporan dari Mutasi Kas/Bank',
      `Periode,${startDate},${endDate}`,
      `Total Masuk,${summary.total_in}`,
      `Total Keluar,${summary.total_out}`,
      `Saldo Bersih,${summary.balance}`,
      '',
      'Kategori,Arah,Total',
      ...byCategory.map((r) => `${r.category},${r.direction === 'in' ? 'Masuk' : 'Keluar'},${r.total}`),
      '',
      'Akun,Tipe,Saldo',
      ...byAccount.map((a) => `${a.name},${a.type},${a.balance}`),
    ];
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan_keuangan_${startDate}_${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="af-tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`af-tab ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'laba-rugi' && <LabaRugiReport />}
        {tab === 'neraca' && <NeracaReport />}
        {tab === 'neraca-saldo' && <NeracaSaldoReport />}
        {tab === 'buku-besar' && <BukuBesarReport />}

        {tab === 'arus-kas' && (
        <>
        <div className="section-header">
          <div>
            <h2>Laporan Arus Kas</h2>
            <p className="section-desc">
              Otomatis dari mutasi kas & bank (tagihan, gaji, cashflow) — tanpa rekap manual
            </p>
          </div>
          <button className="btn-secondary" onClick={exportCSV}>Export CSV</button>
        </div>

        <div className="filters">
          <div className="filter-group">
            <label>Dari Tanggal</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="filter-group">
            <label>Sampai Tanggal</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
        </div>

        {loading ? (
          <div className="loading">Memuat laporan...</div>
        ) : (
          <>
            <div className="stats-grid">
              <div className="stat-card">
                <h3>Total Masuk</h3>
                <p className="stat-value income-text">{formatCurrency(summary.total_in)}</p>
              </div>
              <div className="stat-card">
                <h3>Total Keluar</h3>
                <p className="stat-value outcome-text">{formatCurrency(summary.total_out)}</p>
              </div>
              <div className="stat-card">
                <h3>Saldo Bersih Periode</h3>
                <p className={`stat-value ${summary.balance >= 0 ? 'income-text' : 'outcome-text'}`}>
                  {formatCurrency(summary.balance)}
                </p>
              </div>
            </div>

            <div className="section-card" style={{ marginBottom: 20 }}>
              <h2>Saldo Kas & Bank Saat Ini</h2>
              <div className="table-container" style={{ boxShadow: 'none', padding: 0 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Akun</th>
                      <th>Tipe</th>
                      <th>Pabrik</th>
                      <th>Masuk</th>
                      <th>Keluar</th>
                      <th>Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byAccount.map((a) => (
                      <tr key={a.id}>
                        <td><strong>{a.name}</strong></td>
                        <td>{a.type === 'kas' ? 'Kas' : 'Bank'}</td>
                        <td>{a.plant_name || 'Semua'}</td>
                        <td className="amount-income">{formatCurrency(a.total_in || 0)}</td>
                        <td className="amount-outcome">{formatCurrency(a.total_out || 0)}</td>
                        <td><strong>{formatCurrency(a.balance || 0)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="dashboard-sections">
              <div className="section-card">
                <h2>Tren Bulanan (dari Mutasi)</h2>
                {monthly.length === 0 ? (
                  <p className="chart-empty">Belum ada data</p>
                ) : (
                  <div style={{ width: '100%', height: 360 }}>
                    <ResponsiveContainer>
                      <BarChart data={monthly}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="month" tickFormatter={formatMonth} fontSize={12} />
                        <YAxis tickFormatter={(v) => `${(Number(v) / 1e6).toFixed(0)}jt`} fontSize={12} />
                        <Tooltip formatter={(v) => formatCurrency(Number(v ?? 0))} labelFormatter={formatMonth} />
                        <Legend />
                        <Bar dataKey="income" name="Masuk" fill="#10b981" />
                        <Bar dataKey="outcome" name="Keluar" fill="#ef4444" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="section-card">
                <h2>Pengeluaran per Kategori (Periode)</h2>
                {outcomePie.length === 0 ? (
                  <p className="chart-empty">Belum ada pengeluaran</p>
                ) : (
                  <div style={{ width: '100%', height: 360 }}>
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie
                          data={outcomePie}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={110}
                          label={({ name, percent }) => `${name} (${((percent ?? 0) * 100).toFixed(0)}%)`}
                        >
                          {outcomePie.map((_, i) => (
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
                <h2>Rincian Kategori Periode</h2>
                <div className="table-container" style={{ boxShadow: 'none', padding: 0 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Kategori</th>
                        <th>Arah</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {byCategory.length === 0 ? (
                        <tr><td colSpan={3} className="empty-state">Tidak ada data periode ini</td></tr>
                      ) : (
                        byCategory.map((r, i) => (
                          <tr key={`${r.category}-${r.direction}-${i}`}>
                            <td>{r.category}</td>
                            <td>{r.direction === 'in' ? 'Masuk' : 'Keluar'}</td>
                            <td className={r.direction === 'in' ? 'amount-income' : 'amount-outcome'}>
                              {formatCurrency(r.total)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </>
        )}
        </>
        )}
      </div>
    </div>
  );
};

export default FinancialReport;
