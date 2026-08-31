import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import {
  INCOME_CATEGORIES,
  OUTCOME_CATEGORIES,
  formatCurrency,
  formatNumberDots,
  parseRupiahInput,
} from '../utils/accountingUtils';
import { overlayDismissProps } from '../utils/overlayDismiss';
import RupiahInput from './RupiahInput';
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
  information: string;
  plant_id: number;
  plant_name: string;
  plant_code: string;
  category: string;
  created_by_name: string;
}

const CashflowManagement: React.FC = () => {
  const [plants, setPlants] = useState<Plant[]>([]);
  const [selectedPlantId, setSelectedPlantId] = useState<string>('');
  const [cashflows, setCashflows] = useState<Cashflow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [filters, setFilters] = useState({
    type: '',
    startDate: '',
    endDate: '',
    category: '',
  });
  const [formData, setFormData] = useState({
    type: 'income' as 'income' | 'outcome',
    amount: '',
    description: '',
    date: '',
    information: '',
    plant_id: '1',
    category: 'Penjualan',
  });

  const queryParams = useMemo(() => {
    const params = new URLSearchParams();
    if (filters.type) params.append('type', filters.type);
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.category) params.append('category', filters.category);
    if (selectedPlantId) params.append('plantId', selectedPlantId);
    return params;
  }, [filters, selectedPlantId]);

  useEffect(() => {
    fetchPlants();
  }, []);

  useEffect(() => {
    if (plants.length === 0) return;
    fetchCashflows();
  }, [plants, queryParams]);

  const fetchPlants = async () => {
    try {
      const response = await axios.get('/api/accounting/plants');
      setPlants(response.data.data);
    } catch (error) {
      console.error('Error fetching plants:', error);
    }
  };

  const fetchCashflows = async () => {
    setLoading(true);
    try {
      const response = await axios.get(`/api/accounting/cashflow?${queryParams.toString()}`);
      setCashflows(response.data.data);
    } catch (error) {
      console.error('Error fetching cashflows:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...formData,
        plant_id: parseInt(formData.plant_id, 10),
        amount: parseRupiahInput(formData.amount),
      };
      if (editingId) {
        await axios.put(`/api/accounting/cashflow/${editingId}`, payload);
      } else {
        await axios.post('/api/accounting/cashflow', payload);
      }
      fetchCashflows();
      resetForm();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menyimpan data');
    }
  };

  const handleEdit = (cashflow: Cashflow) => {
    setFormData({
      type: cashflow.type,
      amount: formatNumberDots(cashflow.amount),
      description: cashflow.description,
      date: cashflow.date,
      information: cashflow.information || '',
      plant_id: cashflow.plant_id.toString(),
      category: cashflow.category || 'Lain-lain',
    });
    setEditingId(cashflow.id);
    setShowForm(true);
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus data ini?')) return;
    try {
      await axios.delete(`/api/accounting/cashflow/${id}`);
      fetchCashflows();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menghapus data');
    }
  };

  const resetForm = () => {
    setFormData({
      type: 'income',
      amount: '',
      description: '',
      date: '',
      information: '',
      plant_id: selectedPlantId || '1',
      category: 'Penjualan',
    });
    setEditingId(null);
    setShowForm(false);
  };

  const handleTypeChange = (type: 'income' | 'outcome') => {
    setFormData({
      ...formData,
      type,
      category: type === 'income' ? 'Penjualan' : 'Operasional',
    });
  };

  const exportCSV = () => {
    if (cashflows.length === 0) {
      alert('Tidak ada data untuk diekspor');
      return;
    }
    const headers = ['No', 'Pabrik', 'Tipe', 'Kategori', 'Jumlah', 'Deskripsi', 'Tanggal', 'Keterangan'];
    const rows = cashflows.map((c, i) => [
      i + 1,
      c.plant_name,
      c.type === 'income' ? 'Pemasukan' : 'Pengeluaran',
      c.category,
      c.amount,
      `"${c.description.replace(/"/g, '""')}"`,
      c.date,
      `"${(c.information || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cashflow_${selectedPlantId || 'semua'}_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const categoryOptions = formData.type === 'income' ? INCOME_CATEGORIES : OUTCOME_CATEGORIES;

  if (loading && plants.length === 0) {
    return <div className="loading">Memuat data...</div>;
  }

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <h2>Manajemen Cashflow</h2>
          <div className="section-actions">
            <button onClick={exportCSV} className="btn-secondary">Export CSV</button>
            <button onClick={() => { resetForm(); setShowForm(true); }} className="btn-primary">
              Tambah Cashflow
            </button>
          </div>
        </div>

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

        <div className="filters">
          <div className="filter-group">
            <label>Tipe:</label>
            <select value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })}>
              <option value="">Semua</option>
              <option value="income">Pemasukan</option>
              <option value="outcome">Pengeluaran</option>
            </select>
          </div>
          <div className="filter-group">
            <label>Kategori:</label>
            <select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
              <option value="">Semua</option>
              {[...INCOME_CATEGORIES, ...OUTCOME_CATEGORIES]
                .filter((v, i, a) => a.indexOf(v) === i)
                .map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
            </select>
          </div>
          <div className="filter-group">
            <label>Dari Tanggal:</label>
            <input type="date" value={filters.startDate} onChange={(e) => setFilters({ ...filters, startDate: e.target.value })} />
          </div>
          <div className="filter-group">
            <label>Sampai Tanggal:</label>
            <input type="date" value={filters.endDate} onChange={(e) => setFilters({ ...filters, endDate: e.target.value })} />
          </div>
        </div>

        {showForm && (
          <div className="acct-modal-overlay" {...overlayDismissProps(resetForm)}>
            <div className="acct-modal" onClick={(e) => e.stopPropagation()}>
              <div className="acct-modal-header">
                <h3>{editingId ? 'Update Cashflow' : 'Tambah Cashflow'}</h3>
                <button type="button" className="acct-modal-close" onClick={resetForm} aria-label="Tutup">×</button>
              </div>
              <form onSubmit={handleSubmit}>
                <div className="form-row">
                  <div className="form-group">
                    <label>Pabrik *</label>
                    <select
                      value={formData.plant_id}
                      onChange={(e) => setFormData({ ...formData, plant_id: e.target.value })}
                      required
                    >
                      {plants.map((plant) => (
                        <option key={plant.id} value={plant.id}>{plant.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Tipe *</label>
                    <select
                      value={formData.type}
                      onChange={(e) => handleTypeChange(e.target.value as 'income' | 'outcome')}
                      required
                    >
                      <option value="income">Pemasukan</option>
                      <option value="outcome">Pengeluaran</option>
                    </select>
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Kategori *</label>
                    <select
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      required
                    >
                      {categoryOptions.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Jumlah *</label>
                    <RupiahInput
                      value={formData.amount}
                      onChange={(value) => setFormData({ ...formData, amount: value })}
                      required
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label>Deskripsi *</label>
                  <input
                    type="text"
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    required
                  />
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Tanggal *</label>
                    <input
                      type="date"
                      value={formData.date}
                      onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                      required
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label>Keterangan</label>
                  <textarea
                    value={formData.information}
                    onChange={(e) => setFormData({ ...formData, information: e.target.value })}
                    rows={3}
                  />
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn-primary">{editingId ? 'Update' : 'Simpan'}</button>
                  <button type="button" onClick={resetForm} className="btn-secondary">Batal</button>
                </div>
              </form>
            </div>
          </div>
        )}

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
                <th>Keterangan</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {cashflows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="empty-state">Tidak ada data</td>
                </tr>
              ) : (
                cashflows.map((cashflow, index) => (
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
                    <td>{cashflow.information || '-'}</td>
                    <td>
                      <button onClick={() => handleEdit(cashflow)} className="btn-edit">Edit</button>
                      <button onClick={() => handleDelete(cashflow.id)} className="btn-delete">Hapus</button>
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

export default CashflowManagement;
