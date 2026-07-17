import React, { useEffect, useState } from 'react';
import axios from 'axios';
import './CustomerList.css';

interface Customer {
  id: number;
  customer_name: string;
  phone?: string | null;
  address?: string | null;
  information?: string | null;
}

const initialForm = {
  customer_name: '',
  phone: '',
  address: '',
  information: ''
};

const CustomerList: React.FC = () => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState(initialForm);

  const fetchCustomers = async () => {
    try {
      const response = await axios.get('/api/sales/customers');
      setCustomers(response.data.data || []);
    } catch (error) {
      console.error('Error fetching customers:', error);
      alert('Error mengambil daftar customer');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers();
  }, []);

  const resetForm = () => {
    setFormData(initialForm);
    setEditingId(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingId) {
        await axios.put(`/api/sales/customers/${editingId}`, formData);
      } else {
        await axios.post('/api/sales/customers', formData);
      }
      await fetchCustomers();
      resetForm();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menyimpan customer');
    }
  };

  const handleEdit = (customer: Customer) => {
    setEditingId(customer.id);
    setFormData({
      customer_name: customer.customer_name || '',
      phone: customer.phone || '',
      address: customer.address || '',
      information: customer.information || ''
    });
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus customer ini?')) return;
    try {
      await axios.delete(`/api/sales/customers/${id}`);
      await fetchCustomers();
      if (editingId === id) {
        resetForm();
      }
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menghapus customer');
    }
  };

  return (
    <div className="customer-list-page">
      <h1>Daftar Customer</h1>

      <div className="customer-form-card">
        <h2>{editingId ? 'Update Customer' : 'Tambah Customer'}</h2>
        <form onSubmit={handleSubmit}>
          <div className="customer-form-grid">
            <div className="form-group">
              <label>Nama Customer *</label>
              <input
                type="text"
                value={formData.customer_name}
                onChange={(e) => setFormData({ ...formData, customer_name: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label>No. Telepon</label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label>Alamat</label>
              <input
                type="text"
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              />
            </div>
          </div>
          <div className="form-group">
            <label>Informasi</label>
            <textarea
              rows={3}
              value={formData.information}
              onChange={(e) => setFormData({ ...formData, information: e.target.value })}
            />
          </div>
          <div className="customer-form-actions">
            <button type="submit" className="btn-save">
              {editingId ? 'Update' : 'Tambah'}
            </button>
            {editingId && (
              <button type="button" className="btn-cancel" onClick={resetForm}>
                Batal
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="customer-table-card">
        <h2>Data Customer</h2>
        {loading ? (
          <p>Memuat data...</p>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Nama Customer</th>
                  <th>Telepon</th>
                  <th>Alamat</th>
                  <th>Informasi</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {customers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="empty-state">Belum ada customer</td>
                  </tr>
                ) : (
                  customers.map((customer, index) => (
                    <tr key={customer.id}>
                      <td>{index + 1}</td>
                      <td>{customer.customer_name}</td>
                      <td>{customer.phone || '-'}</td>
                      <td>{customer.address || '-'}</td>
                      <td>{customer.information || '-'}</td>
                      <td>
                        <button className="btn-edit" onClick={() => handleEdit(customer)}>Edit</button>
                        <button className="btn-delete" onClick={() => handleDelete(customer.id)}>Hapus</button>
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

export default CustomerList;
