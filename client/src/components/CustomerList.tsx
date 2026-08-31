import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { overlayDismissProps } from '../utils/overlayDismiss';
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
  const [showFormModal, setShowFormModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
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

  const closeFormModal = () => {
    if (submitting) return;
    setShowFormModal(false);
    setFormData(initialForm);
    setEditingId(null);
  };

  const openAddModal = () => {
    setEditingId(null);
    setFormData(initialForm);
    setShowFormModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      if (editingId) {
        await axios.put(`/api/sales/customers/${editingId}`, formData);
      } else {
        await axios.post('/api/sales/customers', formData);
      }
      await fetchCustomers();
      setShowFormModal(false);
      setFormData(initialForm);
      setEditingId(null);
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menyimpan customer');
    } finally {
      setSubmitting(false);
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
    setShowFormModal(true);
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus customer ini?')) return;
    try {
      await axios.delete(`/api/sales/customers/${id}`);
      await fetchCustomers();
      if (editingId === id) {
        closeFormModal();
      }
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menghapus customer');
    }
  };

  return (
    <div className="customer-list-page">
      <div className="customer-table-card">
        <div className="customer-table-header">
          <h1>Daftar Customer</h1>
          <button type="button" className="btn-add" onClick={openAddModal}>
            Tambah
          </button>
        </div>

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
                      <td className="action-cell">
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

      {showFormModal && (
        <div className="customer-modal-overlay" {...overlayDismissProps(closeFormModal)}>
          <div className="customer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="customer-modal-header">
              <h2>{editingId ? 'Edit Customer' : 'Tambah Customer'}</h2>
              <button
                type="button"
                className="customer-modal-close"
                onClick={closeFormModal}
                disabled={submitting}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="customer-form-grid">
                <div className="form-group">
                  <label>Nama Customer *</label>
                  <input
                    type="text"
                    value={formData.customer_name}
                    onChange={(e) => setFormData({ ...formData, customer_name: e.target.value })}
                    required
                    disabled={submitting}
                    autoFocus
                  />
                </div>
                <div className="form-group">
                  <label>No. Telepon</label>
                  <input
                    type="text"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    disabled={submitting}
                  />
                </div>
                <div className="form-group">
                  <label>Alamat</label>
                  <input
                    type="text"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    disabled={submitting}
                  />
                </div>
              </div>
              <div className="form-group">
                <label>Informasi</label>
                <textarea
                  rows={3}
                  value={formData.information}
                  onChange={(e) => setFormData({ ...formData, information: e.target.value })}
                  disabled={submitting}
                />
              </div>
              <div className="customer-form-actions">
                <button type="button" className="btn-cancel" onClick={closeFormModal} disabled={submitting}>
                  Batal
                </button>
                <button type="submit" className="btn-save" disabled={submitting}>
                  {submitting ? 'Menyimpan...' : editingId ? 'Simpan Perubahan' : 'Tambah'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomerList;
