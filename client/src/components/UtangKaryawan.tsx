import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { formatCurrency, formatNumberDots, parseRupiahInput } from '../utils/accountingUtils';
import { overlayDismissProps } from '../utils/overlayDismiss';
import RupiahInput from './RupiahInput';
import './AccountingDashboard.css';
import './UtangKaryawan.css';

interface Plant {
  id: number;
  code: string;
  name: string;
}

interface Employee {
  id: number;
  name: string;
  plant_id: number;
  status: string;
}

interface EmployeeDebt {
  id: number;
  employee_id: number;
  employee_name: string;
  position: string;
  plant_id: number;
  plant_name: string;
  plant_code: string;
  amount: number;
  remaining_amount: number;
  description: string;
  debt_date: string;
  status: 'open' | 'partial' | 'paid';
}

const todayStr = () => new Date().toISOString().slice(0, 10);

const initialForm = {
  employee_id: '',
  amount: '',
  description: '',
  debt_date: todayStr(),
};

const UtangKaryawan: React.FC = () => {
  const [plants, setPlants] = useState<Plant[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [debts, setDebts] = useState<EmployeeDebt[]>([]);
  const [totalRemaining, setTotalRemaining] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filterPlant, setFilterPlant] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterEmployee, setFilterEmployee] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [formData, setFormData] = useState(initialForm);
  const [editTarget, setEditTarget] = useState<EmployeeDebt | null>(null);
  const [editForm, setEditForm] = useState({ amount: '', description: '', debt_date: todayStr() });
  const [payTarget, setPayTarget] = useState<EmployeeDebt | null>(null);
  const [payForm, setPayForm] = useState({ amount: '', payment_date: todayStr(), notes: '' });

  useEffect(() => {
    fetchPlants();
    fetchEmployees();
  }, []);

  useEffect(() => {
    fetchDebts();
  }, [filterPlant, filterStatus, filterEmployee]);

  const fetchPlants = async () => {
    try {
      const response = await axios.get('/api/accounting/plants');
      setPlants(response.data.data || []);
    } catch (error) {
      console.error('Error fetching plants:', error);
    }
  };

  const fetchEmployees = async () => {
    try {
      const response = await axios.get('/api/accounting/employees?status=active');
      setEmployees(response.data.data || []);
    } catch (error) {
      console.error('Error fetching employees:', error);
    }
  };

  const fetchDebts = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterPlant) params.append('plantId', filterPlant);
      if (filterStatus) params.append('status', filterStatus);
      if (filterEmployee) params.append('employeeId', filterEmployee);
      const response = await axios.get(`/api/accounting/employee-debts?${params.toString()}`);
      setDebts(response.data.data || []);
      setTotalRemaining(response.data.total_remaining || 0);
    } catch (error) {
      console.error('Error fetching debts:', error);
    } finally {
      setLoading(false);
    }
  };

  const resetAddForm = () => {
    setFormData(initialForm);
    setShowAddModal(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await axios.post('/api/accounting/employee-debts', {
        employee_id: parseInt(formData.employee_id, 10),
        amount: parseRupiahInput(formData.amount),
        description: formData.description,
        debt_date: formData.debt_date,
      });
      await fetchDebts();
      resetAddForm();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menyimpan utang');
    }
  };

  const openEdit = (debt: EmployeeDebt) => {
    setPayTarget(null);
    setEditTarget(debt);
    setEditForm({
      amount: formatNumberDots(debt.amount),
      description: debt.description || '',
      debt_date: debt.debt_date?.slice(0, 10) || todayStr(),
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    try {
      await axios.put(`/api/accounting/employee-debts/${editTarget.id}`, {
        amount: parseRupiahInput(editForm.amount),
        description: editForm.description,
        debt_date: editForm.debt_date,
      });
      setEditTarget(null);
      await fetchDebts();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menyimpan utang');
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Hapus catatan utang ini?')) return;
    try {
      await axios.delete(`/api/accounting/employee-debts/${id}`);
      await fetchDebts();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menghapus utang');
    }
  };

  const openPay = (debt: EmployeeDebt) => {
    setEditTarget(null);
    setPayTarget(debt);
    setPayForm({
      amount: formatNumberDots(debt.remaining_amount),
      payment_date: todayStr(),
      notes: '',
    });
  };

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    try {
      await axios.post(`/api/accounting/employee-debts/${payTarget.id}/payments`, {
        amount: parseRupiahInput(payForm.amount),
        payment_date: payForm.payment_date,
        notes: payForm.notes,
      });
      setPayTarget(null);
      await fetchDebts();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error mencatat pembayaran');
    }
  };

  const statusLabel = (status: string) => {
    if (status === 'paid') return 'Lunas';
    if (status === 'partial') return 'Sebagian';
    return 'Belum Lunas';
  };

  const filteredEmployees = filterPlant
    ? employees.filter((e) => e.plant_id.toString() === filterPlant)
    : employees;

  const addModal = showAddModal
    ? createPortal(
        <div className="utang-modal-overlay" {...overlayDismissProps(resetAddForm)}>
          <div className="utang-modal" onClick={(e) => e.stopPropagation()}>
            <div className="utang-modal-header">
              <h3>Tambah Utang</h3>
              <button type="button" className="utang-modal-close" onClick={resetAddForm} aria-label="Tutup">×</button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="utang-form-row">
                <div className="utang-form-group">
                  <label>Karyawan *</label>
                  <select
                    value={formData.employee_id}
                    onChange={(e) => setFormData({ ...formData, employee_id: e.target.value })}
                    required
                  >
                    <option value="">Pilih karyawan</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>{emp.name}</option>
                    ))}
                  </select>
                </div>
                <div className="utang-form-group">
                  <label>Jumlah *</label>
                  <RupiahInput
                    value={formData.amount}
                    onChange={(value) => setFormData({ ...formData, amount: value })}
                    required
                  />
                </div>
              </div>
              <div className="utang-form-row">
                <div className="utang-form-group">
                  <label>Tanggal *</label>
                  <input
                    type="date"
                    value={formData.debt_date}
                    onChange={(e) => setFormData({ ...formData, debt_date: e.target.value })}
                    required
                  />
                </div>
                <div className="utang-form-group">
                  <label>Keterangan</label>
                  <input
                    type="text"
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Mis. Kasbon / pinjaman"
                  />
                </div>
              </div>
              <div className="utang-modal-actions">
                <button type="submit" className="utang-btn-primary">Simpan</button>
                <button type="button" onClick={resetAddForm} className="utang-btn-secondary">Batal</button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )
    : null;

  const payModal = payTarget
    ? createPortal(
        <div className="utang-modal-overlay" {...overlayDismissProps(() => setPayTarget(null))}>
          <div className="utang-modal" onClick={(e) => e.stopPropagation()}>
            <div className="utang-modal-header">
              <h3>Bayar Utang — {payTarget.employee_name}</h3>
              <button type="button" className="utang-modal-close" onClick={() => setPayTarget(null)} aria-label="Tutup">×</button>
            </div>
            <p className="utang-modal-hint">Sisa: {formatCurrency(payTarget.remaining_amount)}</p>
            <form onSubmit={handlePay}>
              <div className="utang-form-row">
                <div className="utang-form-group">
                  <label>Jumlah Bayar *</label>
                  <RupiahInput
                    value={payForm.amount}
                    onChange={(value) => setPayForm({ ...payForm, amount: value })}
                    required
                  />
                </div>
                <div className="utang-form-group">
                  <label>Tanggal Bayar *</label>
                  <input
                    type="date"
                    value={payForm.payment_date}
                    onChange={(e) => setPayForm({ ...payForm, payment_date: e.target.value })}
                    required
                  />
                </div>
              </div>
              <div className="utang-form-group">
                <label>Catatan</label>
                <input
                  type="text"
                  value={payForm.notes}
                  onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
                />
              </div>
              <div className="utang-modal-actions">
                <button type="submit" className="utang-btn-primary">Catat Pembayaran</button>
                <button type="button" onClick={() => setPayTarget(null)} className="utang-btn-secondary">Batal</button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )
    : null;

  const editModal = editTarget
    ? createPortal(
        <div className="utang-modal-overlay" {...overlayDismissProps(() => setEditTarget(null))}>
          <div className="utang-modal" onClick={(e) => e.stopPropagation()}>
            <div className="utang-modal-header">
              <h3>Edit Utang — {editTarget.employee_name}</h3>
              <button type="button" className="utang-modal-close" onClick={() => setEditTarget(null)} aria-label="Tutup">×</button>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div className="utang-form-row">
                <div className="utang-form-group">
                  <label>Jumlah *</label>
                  <RupiahInput
                    value={editForm.amount}
                    onChange={(value) => setEditForm({ ...editForm, amount: value })}
                    required
                  />
                  <small className="utang-field-hint">Jumlah hanya bisa diubah jika belum ada pembayaran</small>
                </div>
                <div className="utang-form-group">
                  <label>Tanggal *</label>
                  <input
                    type="date"
                    value={editForm.debt_date}
                    onChange={(e) => setEditForm({ ...editForm, debt_date: e.target.value })}
                    required
                  />
                </div>
              </div>
              <div className="utang-form-group">
                <label>Keterangan</label>
                <input
                  type="text"
                  value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  placeholder="Mis. Kasbon / pinjaman"
                />
              </div>
              <div className="utang-modal-actions">
                <button type="submit" className="utang-btn-primary">Update</button>
                <button type="button" onClick={() => setEditTarget(null)} className="utang-btn-secondary">Batal</button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <div>
            <h2>Utang Karyawan</h2>
            <p className="section-desc">Catat utang, pelunasan manual, atau potong dari gaji mingguan</p>
          </div>
          <button type="button" className="btn-primary" onClick={() => setShowAddModal(true)}>
            + Tambah Utang
          </button>
        </div>

        <div className="stats-grid">
          <div className="stat-card">
            <h3>Total Sisa Utang</h3>
            <p className="stat-value outcome-text">{formatCurrency(totalRemaining)}</p>
          </div>
          <div className="stat-card">
            <h3>Jumlah Catatan</h3>
            <p className="stat-value">{debts.length}</p>
          </div>
        </div>

        <div className="filters">
          <div className="filter-group">
            <label>Pabrik:</label>
            <select value={filterPlant} onChange={(e) => setFilterPlant(e.target.value)}>
              <option value="">Semua</option>
              {plants.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div className="filter-group">
            <label>Status:</label>
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
              <option value="">Aktif (belum lunas)</option>
              <option value="open">Belum Lunas</option>
              <option value="partial">Sebagian</option>
              <option value="paid">Lunas</option>
            </select>
          </div>
          <div className="filter-group">
            <label>Karyawan:</label>
            <select value={filterEmployee} onChange={(e) => setFilterEmployee(e.target.value)}>
              <option value="">Semua</option>
              {filteredEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>{emp.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>No</th>
                <th>Tanggal</th>
                <th>Karyawan</th>
                <th>Pabrik</th>
                <th>Jumlah</th>
                <th>Sisa</th>
                <th>Status</th>
                <th>Keterangan</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading && debts.length === 0 ? (
                <tr><td colSpan={9} className="empty-state">Memuat data...</td></tr>
              ) : debts.length === 0 ? (
                <tr><td colSpan={9} className="empty-state">Belum ada data utang</td></tr>
              ) : (
                debts.map((debt, i) => (
                  <tr key={debt.id}>
                    <td>{i + 1}</td>
                    <td>{new Date(debt.debt_date).toLocaleDateString('id-ID')}</td>
                    <td>{debt.employee_name}</td>
                    <td>
                      <span className={`plant-badge plant-badge-${debt.plant_code}`}>
                        {debt.plant_code === 'gilingan' ? 'Gilingan' : (debt.plant_name || '-')}
                      </span>
                    </td>
                    <td>{formatCurrency(debt.amount)}</td>
                    <td className="amount-outcome">{formatCurrency(debt.remaining_amount)}</td>
                    <td>
                      <span className={`status-badge ${debt.status === 'paid' ? 'paid' : debt.status === 'partial' ? 'pending' : 'unpaid'}`}>
                        {statusLabel(debt.status)}
                      </span>
                    </td>
                    <td>{debt.description || '-'}</td>
                    <td>
                      <div className="utang-action-row">
                        {debt.remaining_amount > 0 && (
                          <button type="button" onClick={() => openPay(debt)} className="utang-btn-bayar">Bayar</button>
                        )}
                        <button type="button" onClick={() => openEdit(debt)} className="utang-btn-edit">Edit</button>
                        {debt.status === 'open' && debt.remaining_amount === debt.amount && (
                          <button type="button" onClick={() => handleDelete(debt.id)} className="utang-btn-hapus">Hapus</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {addModal}
      {payModal}
      {editModal}
    </div>
  );
};

export default UtangKaryawan;
