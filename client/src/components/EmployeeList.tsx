import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { formatCurrency, formatNumberDots, parseRupiahInput } from '../utils/accountingUtils';
import { overlayDismissProps } from '../utils/overlayDismiss';
import RupiahInput from './RupiahInput';
import './AccountingDashboard.css';

interface Plant {
  id: number;
  code: string;
  name: string;
}

interface Employee {
  id: number;
  name: string;
  position: string;
  plant_id: number;
  plant_name: string;
  plant_code: string;
  base_salary: number;
  salary_type: 'daily' | 'monthly';
  phone: string;
  status: 'active' | 'inactive';
}

const initialForm = {
  name: '',
  position: '',
  plant_id: '1',
  salary_type: 'daily' as 'daily' | 'monthly',
  base_salary: '',
  phone: '',
  status: 'active' as 'active' | 'inactive',
};

const EmployeeList: React.FC = () => {
  const [plants, setPlants] = useState<Plant[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterPlant, setFilterPlant] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState(initialForm);

  useEffect(() => {
    fetchPlants();
  }, []);

  useEffect(() => {
    fetchEmployees();
  }, [filterPlant, filterStatus]);

  const fetchPlants = async () => {
    try {
      const response = await axios.get('/api/accounting/plants');
      setPlants(response.data.data);
    } catch (error) {
      console.error('Error fetching plants:', error);
    }
  };

  const fetchEmployees = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterPlant) params.append('plantId', filterPlant);
      if (filterStatus) params.append('status', filterStatus);
      const response = await axios.get(`/api/accounting/employees?${params.toString()}`);
      setEmployees(response.data.data);
    } catch (error) {
      console.error('Error fetching employees:', error);
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setFormData(initialForm);
    setEditingId(null);
    setShowForm(false);
  };

  const openAdd = () => {
    setFormData({
      ...initialForm,
      plant_id: plants[0]?.id?.toString() || '1',
    });
    setEditingId(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...formData,
        plant_id: parseInt(formData.plant_id, 10),
        base_salary: parseRupiahInput(formData.base_salary),
      };
      if (editingId) {
        await axios.put(`/api/accounting/employees/${editingId}`, payload);
      } else {
        await axios.post('/api/accounting/employees', payload);
      }
      await fetchEmployees();
      resetForm();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menyimpan karyawan');
    }
  };

  const handleEdit = (emp: Employee) => {
    setEditingId(emp.id);
    setFormData({
      name: emp.name,
      position: emp.position,
      plant_id: emp.plant_id.toString(),
      salary_type: emp.salary_type === 'monthly' ? 'monthly' : 'daily',
      base_salary: formatNumberDots(emp.base_salary),
      phone: emp.phone || '',
      status: emp.status,
    });
    setShowForm(true);
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Hapus karyawan ini? Data gaji terkait juga akan terhapus.')) return;
    try {
      await axios.delete(`/api/accounting/employees/${id}`);
      await fetchEmployees();
      if (editingId === id) resetForm();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menghapus karyawan');
    }
  };

  if (loading && employees.length === 0 && plants.length === 0) {
    return <div className="loading">Memuat data...</div>;
  }

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <h2>Daftar Karyawan</h2>
          <button type="button" className="btn-primary" onClick={openAdd}>+ Tambah Karyawan</button>
        </div>

        {showForm && (
          <div className="acct-modal-overlay" {...overlayDismissProps(resetForm)}>
            <div className="acct-modal" onClick={(e) => e.stopPropagation()}>
              <div className="acct-modal-header">
                <h3>{editingId ? 'Update Karyawan' : 'Tambah Karyawan'}</h3>
                <button type="button" className="acct-modal-close" onClick={resetForm} aria-label="Tutup">×</button>
              </div>
              <form onSubmit={handleSubmit}>
                <div className="form-row">
                  <div className="form-group">
                    <label>Nama *</label>
                    <input type="text" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} required />
                  </div>
                  <div className="form-group">
                    <label>Jabatan *</label>
                    <input type="text" value={formData.position} onChange={(e) => setFormData({ ...formData, position: e.target.value })} required />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Pabrik *</label>
                    <select value={formData.plant_id} onChange={(e) => setFormData({ ...formData, plant_id: e.target.value })} required>
                      {plants.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>No. Telepon</label>
                    <input type="text" value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} />
                  </div>
                </div>
                <div className="form-group">
                  <label>Tipe Gaji *</label>
                  <div className="salary-type-toggle" role="group" aria-label="Tipe gaji">
                    <button
                      type="button"
                      className={`salary-type-btn ${formData.salary_type === 'daily' ? 'active' : ''}`}
                      onClick={() => setFormData({ ...formData, salary_type: 'daily' })}
                    >
                      Per Hari
                    </button>
                    <button
                      type="button"
                      className={`salary-type-btn ${formData.salary_type === 'monthly' ? 'active' : ''}`}
                      onClick={() => setFormData({ ...formData, salary_type: 'monthly' })}
                    >
                      Per Bulan
                    </button>
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>{formData.salary_type === 'monthly' ? 'Gaji Per Bulan *' : 'Gaji Per Hari *'}</label>
                    <RupiahInput
                      value={formData.base_salary}
                      onChange={(value) => setFormData({ ...formData, base_salary: value })}
                      required
                    />
                    <small className="field-hint">
                      {formData.salary_type === 'monthly'
                        ? 'Tarif harian = gaji bulanan ÷ 26 · Dibayar setiap Sabtu (akumulasi Sen–Min)'
                        : 'Dihitung per hari kerja · Dibayar setiap Sabtu (akumulasi Sen–Min)'}
                    </small>
                  </div>
                  <div className="form-group">
                    <label>Status</label>
                    <select value={formData.status} onChange={(e) => setFormData({ ...formData, status: e.target.value as 'active' | 'inactive' })}>
                      <option value="active">Aktif</option>
                      <option value="inactive">Nonaktif</option>
                    </select>
                  </div>
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn-primary">{editingId ? 'Update' : 'Simpan'}</button>
                  <button type="button" onClick={resetForm} className="btn-secondary">Batal</button>
                </div>
              </form>
            </div>
          </div>
        )}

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
              <option value="">Semua</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </select>
          </div>
        </div>

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>No</th>
                <th>Nama</th>
                <th>Jabatan</th>
                <th>Pabrik</th>
                <th>Tipe</th>
                <th>Gaji</th>
                <th>Telepon</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {employees.length === 0 ? (
                <tr><td colSpan={9} className="empty-state">Belum ada karyawan</td></tr>
              ) : (
                employees.map((emp, i) => (
                  <tr key={emp.id}>
                    <td>{i + 1}</td>
                    <td>{emp.name}</td>
                    <td>{emp.position}</td>
                    <td>
                      <span className={`plant-badge plant-badge-${emp.plant_code}`}>
                        {emp.plant_code === 'gilingan' ? 'Gilingan' : (emp.plant_name || '-')}
                      </span>
                    </td>
                    <td>{emp.salary_type === 'monthly' ? 'Bulanan' : 'Harian'}</td>
                    <td>{formatCurrency(emp.base_salary)}</td>
                    <td>{emp.phone || '-'}</td>
                    <td>
                      <span className={`status-badge ${emp.status}`}>
                        {emp.status === 'active' ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td>
                      <button onClick={() => handleEdit(emp)} className="btn-edit">Edit</button>
                      <button onClick={() => handleDelete(emp.id)} className="btn-delete">Hapus</button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default EmployeeList;
