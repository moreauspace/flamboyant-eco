import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { formatDateDisplayId } from '../utils/dateUtils';
import SearchableSelect from './SearchableSelect';
import './CustomerDP.css';

interface CustomerMaster {
  id: number;
  customer_name: string;
  address?: string | null;
}

interface CustomerDPRecord {
  id: number;
  customer_name: string;
  amount: number;
  payment_date: string;
  notes?: string | null;
  status?: string;
  created_by_name?: string;
}

interface CustomerDPSummary {
  customer_name: string;
  total_credited: number;
  total_used: number;
  remaining: number;
  status: string;
  keterangan: string;
  payment_count: number;
}

const getDpKeterangan = (record: CustomerDPRecord) => {
  if (record.status === 'lunas') {
    return 'Lunas';
  }
  return record.notes || '-';
};

const initialForm = {
  customer_name: '',
  amount: '',
  payment_date: '',
  notes: ''
};

const formatIntegerRupiahInput = (raw: string): string => {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  const trimmed = digits.replace(/^0+(?=\d)/, '');
  const core = trimmed || '0';
  return core.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const parseMoneyDisplayToNumber = (value: string): number => {
  const digits = value.replace(/\D/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
};

const CustomerDP: React.FC = () => {
  const [records, setRecords] = useState<CustomerDPRecord[]>([]);
  const [summary, setSummary] = useState<CustomerDPSummary[]>([]);
  const [customerMasterList, setCustomerMasterList] = useState<CustomerMaster[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState(initialForm);

  const fetchData = async () => {
    try {
      const [dpResponse, customerResponse] = await Promise.all([
        axios.get('/api/sales/customer-dp'),
        axios.get('/api/sales/customers')
      ]);
      setRecords(dpResponse.data.data || []);
      setSummary(dpResponse.data.summary || []);
      setCustomerMasterList(customerResponse.data.data || []);
    } catch (error) {
      console.error('Error fetching customer DP:', error);
      alert('Error mengambil data DP customer');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const resetForm = () => {
    setFormData(initialForm);
    setEditingId(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseMoneyDisplayToNumber(formData.amount);
    if (amount <= 0) {
      alert('Jumlah DP harus lebih dari 0');
      return;
    }

    try {
      const payload = {
        customer_name: formData.customer_name,
        amount,
        payment_date: formData.payment_date,
        notes: formData.notes
      };

      if (editingId) {
        await axios.put(`/api/sales/customer-dp/${editingId}`, payload);
      } else {
        await axios.post('/api/sales/customer-dp', payload);
      }
      await fetchData();
      resetForm();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menyimpan DP customer');
    }
  };

  const handleEdit = (record: CustomerDPRecord) => {
    setEditingId(record.id);
    setFormData({
      customer_name: record.customer_name,
      amount: formatIntegerRupiahInput(String(Math.round(record.amount))),
      payment_date: record.payment_date,
      notes: record.notes || ''
    });
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus catatan DP ini?')) return;
    try {
      await axios.delete(`/api/sales/customer-dp/${id}`);
      await fetchData();
      if (editingId === id) {
        resetForm();
      }
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menghapus DP customer');
    }
  };

  const activeSummary = summary.filter((item) => item.status !== 'lunas');

  return (
    <div className="customer-dp-page">
      <h1>DP Customer</h1>

      <div className="customer-dp-form-card">
        <h2>{editingId ? 'Update DP Customer' : 'Catat DP Customer'}</h2>
        <form onSubmit={handleSubmit}>
          <div className="customer-dp-form-grid">
            <div className="form-group">
              <label>Nama Customer *</label>
              <SearchableSelect
                value={formData.customer_name}
                onChange={(value) => setFormData({ ...formData, customer_name: value })}
                required
                placeholder="Pilih Customer"
                searchPlaceholder="Cari customer…"
                options={customerMasterList.map((customer) => ({
                  value: customer.customer_name,
                  label: customer.customer_name,
                }))}
              />
            </div>
            <div className="form-group">
              <label>Tanggal DP *</label>
              <input
                type="date"
                value={formData.payment_date}
                onChange={(e) => setFormData({ ...formData, payment_date: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label>Jumlah DP *</label>
              <input
                type="text"
                inputMode="numeric"
                value={formData.amount}
                onChange={(e) => setFormData({ ...formData, amount: formatIntegerRupiahInput(e.target.value) })}
                placeholder="0"
                required
              />
            </div>
          </div>
          <div className="form-group">
            <label>Keterangan</label>
            <textarea
              rows={3}
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder="Catatan tambahan (opsional)"
            />
          </div>
          <div className="customer-dp-form-actions">
            <button type="submit" className="btn-save">
              {editingId ? 'Update' : 'Simpan'}
            </button>
            {editingId && (
              <button type="button" className="btn-cancel" onClick={resetForm}>
                Batal
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="customer-dp-summary-card">
        <h2>Ringkasan DP per Customer</h2>
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>Nama Customer</th>
              <th>Total DP Diterima</th>
              <th>DP Terpakai (Nota Berikutnya)</th>
              <th>Sisa DP Terbaru</th>
              <th>Keterangan</th>
              <th>Jumlah Pembayaran</th>
            </tr>
          </thead>
          <tbody>
            {activeSummary.length === 0 ? (
              <tr>
                <td colSpan={7} className="empty-state">Tidak ada customer dengan DP aktif</td>
              </tr>
            ) : (
              activeSummary.map((item, index) => (
                <tr key={item.customer_name}>
                  <td>{index + 1}</td>
                  <td>{item.customer_name}</td>
                  <td>Rp {item.total_credited.toLocaleString('id-ID')}</td>
                  <td>Rp {item.total_used.toLocaleString('id-ID')}</td>
                  <td className="amount-cell">Rp {item.remaining.toLocaleString('id-ID')}</td>
                  <td>{item.keterangan}</td>
                  <td>{item.payment_count}x</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="customer-dp-table-card">
        <h2>Riwayat DP Customer</h2>
        {loading ? (
          <p>Memuat data...</p>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Nama Customer</th>
                  <th>Jumlah DP</th>
                  <th>Tanggal DP</th>
                  <th>Keterangan</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {records.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="empty-state">Belum ada catatan DP customer</td>
                  </tr>
                ) : (
                  records.map((record, index) => (
                    <tr key={record.id}>
                      <td>{index + 1}</td>
                      <td>{record.customer_name}</td>
                      <td className="amount-cell">Rp {record.amount.toLocaleString('id-ID')}</td>
                      <td>{formatDateDisplayId(record.payment_date)}</td>
                      <td className={record.status === 'lunas' ? 'status-lunas' : ''}>
                        {getDpKeterangan(record)}
                      </td>
                      <td>
                        <button className="btn-edit" onClick={() => handleEdit(record)}>Edit</button>
                        <button className="btn-delete" onClick={() => handleDelete(record.id)}>Hapus</button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default CustomerDP;
