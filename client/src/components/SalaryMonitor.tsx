import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { formatCurrency, formatNumberDots, parseRupiahInput } from '../utils/accountingUtils';
import RupiahInput from './RupiahInput';
import {
  getWeekMonday,
  formatWeekRange,
  nextWeekMonday,
  prevWeekMonday,
  parseDateLocal,
} from '../utils/weekUtils';
import './AccountingDashboard.css';

interface Plant {
  id: number;
  code: string;
  name: string;
}

interface SalaryRow {
  employee_id: number;
  name: string;
  position: string;
  daily_salary: number;
  plant_id: number;
  plant_name: string;
  plant_code: string;
  salary_id: number | null;
  daily_rate: number | null;
  days_present: number | null;
  days_expected: number;
  live_days_present?: number;
  earned_amount: number | null;
  bonus: number | null;
  deduction: number | null;
  total_amount: number | null;
  payment_status: string | null;
  payment_date: string | null;
  notes: string | null;
  week_end: string | null;
}

interface SalarySummary {
  week_start: string;
  week_end: string;
  total_employees: number;
  with_record: number;
  without_record: number;
  total_payroll: number;
  total_paid: number;
  total_unpaid: number;
  paid_count: number;
  unpaid_count: number;
}

const SalaryMonitor: React.FC = () => {
  const [plants, setPlants] = useState<Plant[]>([]);
  const [weekStart, setWeekStart] = useState(getWeekMonday());
  const [weekEnd, setWeekEnd] = useState('');
  const [rows, setRows] = useState<SalaryRow[]>([]);
  const [summary, setSummary] = useState<SalarySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPlantId, setSelectedPlantId] = useState('');
  const [editingRow, setEditingRow] = useState<SalaryRow | null>(null);
  const [editForm, setEditForm] = useState({ bonus: '0', deduction: '0', notes: '' });

  useEffect(() => {
    fetchPlants();
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 5000);
    return () => clearInterval(interval);
  }, [weekStart, selectedPlantId]);

  const fetchPlants = async () => {
    try {
      const response = await axios.get('/api/accounting/plants');
      setPlants(response.data.data);
    } catch (error) {
      console.error('Error fetching plants:', error);
    }
  };

  const fetchData = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ weekStart });
      if (selectedPlantId) params.append('plantId', selectedPlantId);

      const [monitorRes, summaryRes] = await Promise.all([
        axios.get(`/api/accounting/salary/monitor?${params.toString()}`),
        axios.get(`/api/accounting/salary/summary?${params.toString()}`),
      ]);
      setRows(monitorRes.data.data);
      setWeekEnd(monitorRes.data.week_end);
      setSummary(summaryRes.data.summary);
    } catch (error) {
      console.error('Error fetching salary data:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = async () => {
    if (!window.confirm(`Hitung gaji minggu ${formatWeekRange(weekStart)} dari presensi?`)) return;
    try {
      const response = await axios.post('/api/accounting/salary/generate', {
        weekStart,
        plantId: selectedPlantId || undefined,
      });
      alert(response.data.message);
      fetchData();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error generate gaji');
    }
  };

  const handleMarkPaid = async (salaryId: number) => {
    try {
      await axios.put(`/api/accounting/salary/${salaryId}/mark-paid`, {});
      fetchData();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error update status');
    }
  };

  const openEdit = (row: SalaryRow) => {
    if (!row.salary_id) return;
    setEditingRow(row);
    setEditForm({
      bonus: formatNumberDots(row.bonus ?? 0),
      deduction: formatNumberDots(row.deduction ?? 0),
      notes: row.notes || '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow?.salary_id) return;
    try {
      await axios.put(`/api/accounting/salary/${editingRow.salary_id}`, {
        bonus: parseRupiahInput(editForm.bonus),
        deduction: parseRupiahInput(editForm.deduction),
        notes: editForm.notes,
      });
      setEditingRow(null);
      fetchData();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error update gaji');
    }
  };

  const getDaysPresent = (row: SalaryRow) =>
    row.salary_id ? (row.days_present ?? 0) : (row.live_days_present ?? 0);

  const getDailyRate = (row: SalaryRow) => row.daily_rate ?? row.daily_salary;

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <div>
            <h2>Pembayaran Gaji Mingguan</h2>
            <p className="section-desc">Gaji dihitung per hari × hari hadir · Dibayar setiap Sabtu</p>
          </div>
          <button onClick={handleGenerate} className="btn-primary">Hitung Gaji dari Presensi</button>
        </div>

        <div className="week-nav">
          <button type="button" className="btn-secondary" onClick={() => setWeekStart(prevWeekMonday(weekStart))}>
            ← Minggu Sebelumnya
          </button>
          <div className="week-nav-label">
            <strong>{formatWeekRange(weekStart)}</strong>
            {weekEnd && (
              <span>Bayar: {parseDateLocal(weekEnd).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
            )}
          </div>
          <button type="button" className="btn-secondary" onClick={() => setWeekStart(nextWeekMonday(weekStart))}>
            Minggu Berikutnya →
          </button>
        </div>

        <div className="plant-tabs">
          <button className={`plant-tab ${selectedPlantId === '' ? 'active' : ''}`} onClick={() => setSelectedPlantId('')}>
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

        {summary && (
          <div className="stats-grid">
            <div className="stat-card">
              <h3>Karyawan Aktif</h3>
              <p className="stat-value">{summary.total_employees}</p>
            </div>
            <div className="stat-card">
              <h3>Total Gaji Minggu Ini</h3>
              <p className="stat-value">{formatCurrency(summary.total_payroll)}</p>
            </div>
            <div className="stat-card">
              <h3>Sudah Dibayar (Sabtu)</h3>
              <p className="stat-value income-text">{formatCurrency(summary.total_paid)}</p>
              <span className="stat-sub">{summary.paid_count} karyawan</span>
            </div>
            <div className="stat-card">
              <h3>Belum Dibayar</h3>
              <p className="stat-value outcome-text">{formatCurrency(summary.total_unpaid)}</p>
              <span className="stat-sub">{summary.unpaid_count + summary.without_record} karyawan</span>
            </div>
          </div>
        )}

        {editingRow && (
          <div className="form-container">
            <h3 style={{ marginTop: 0 }}>Edit Gaji — {editingRow.name}</h3>
            <p className="section-desc">
              Hadir: {getDaysPresent(editingRow)}/6 · Tarif/hari: {formatCurrency(getDailyRate(editingRow))}
            </p>
            <form onSubmit={handleSaveEdit}>
              <div className="form-row">
                <div className="form-group">
                  <label>Bonus</label>
                  <RupiahInput value={editForm.bonus} onChange={(value) => setEditForm({ ...editForm, bonus: value })} />
                </div>
                <div className="form-group">
                  <label>Potongan</label>
                  <RupiahInput value={editForm.deduction} onChange={(value) => setEditForm({ ...editForm, deduction: value })} />
                </div>
              </div>
              <div className="form-group">
                <label>Catatan</label>
                <textarea value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} rows={2} />
              </div>
              <div className="form-actions">
                <button type="submit" className="btn-primary">Simpan</button>
                <button type="button" onClick={() => setEditingRow(null)} className="btn-secondary">Batal</button>
              </div>
            </form>
          </div>
        )}

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>No</th>
                <th>Nama</th>
                <th>Jabatan</th>
                <th>Pabrik</th>
                <th>Gaji/Hari</th>
                <th>Hadir</th>
                <th>Subtotal</th>
                <th>Bonus</th>
                <th>Potongan</th>
                <th>Total</th>
                <th>Status</th>
                <th>Tgl Bayar</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr><td colSpan={13} className="empty-state">Memuat data...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={13} className="empty-state">Belum ada karyawan. Isi presensi lalu hitung gaji.</td></tr>
              ) : (
                rows.map((row, i) => {
                  const daysPresent = getDaysPresent(row);
                  const dailyRate = getDailyRate(row);
                  const earned = row.earned_amount ?? dailyRate * daysPresent;
                  return (
                    <tr key={row.employee_id}>
                      <td>{i + 1}</td>
                      <td>{row.name}</td>
                      <td>{row.position}</td>
                      <td>
                        <span className={`plant-badge plant-badge-${row.plant_code}`}>
                          {row.plant_code === 'gilingan' ? 'Gilingan' : 'PET'}
                        </span>
                      </td>
                      <td>{formatCurrency(getDailyRate(row))}</td>
                      <td><strong>{daysPresent}/6</strong></td>
                      <td>{row.salary_id ? formatCurrency(earned) : formatCurrency(getDailyRate(row) * daysPresent)}</td>
                      <td>{formatCurrency(row.bonus ?? 0)}</td>
                      <td>{formatCurrency(row.deduction ?? 0)}</td>
                      <td className="amount-outcome">
                        {row.salary_id ? formatCurrency(row.total_amount ?? 0) : '-'}
                      </td>
                      <td>
                        {!row.salary_id ? (
                          <span className="status-badge pending">Belum Dihitung</span>
                        ) : (
                          <span className={`status-badge ${row.payment_status}`}>
                            {row.payment_status === 'paid' ? 'Sudah Dibayar' : 'Belum Dibayar'}
                          </span>
                        )}
                      </td>
                      <td>{row.payment_date ? new Date(row.payment_date).toLocaleDateString('id-ID') : '-'}</td>
                      <td>
                        {row.salary_id && row.payment_status !== 'paid' && (
                          <>
                            <button onClick={() => handleMarkPaid(row.salary_id!)} className="btn-edit">Bayar</button>
                            <button onClick={() => openEdit(row)} className="btn-secondary btn-sm">Edit</button>
                          </>
                        )}
                        {row.salary_id && row.payment_status === 'paid' && (
                          <button onClick={() => openEdit(row)} className="btn-secondary btn-sm">Edit</button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default SalaryMonitor;
