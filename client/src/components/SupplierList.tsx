import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { overlayDismissProps } from '../utils/overlayDismiss';
import './SupplierList.css';

interface Supplier {
  id: number;
  supplier_name: string;
  supplier_code?: string | null;
  phone?: string | null;
  address?: string | null;
  account_owner?: string | null;
  bank_name?: string | null;
  account_number?: string | null;
  information?: string | null;
}

const initialForm = {
  supplier_name: '',
  supplier_code: '',
  phone: '',
  address: '',
  account_owner: '',
  bank_name: '',
  account_number: '',
  information: ''
};

const SupplierList: React.FC = () => {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showFormModal, setShowFormModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formData, setFormData] = useState(initialForm);

  const fetchSuppliers = async () => {
    try {
      const response = await axios.get('/api/purchasing/suppliers');
      setSuppliers(response.data.data || []);
    } catch (error) {
      console.error('Error fetching suppliers:', error);
      alert('Error mengambil daftar supplier');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSuppliers();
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

    const name = formData.supplier_name.trim();
    const code = formData.supplier_code.trim().toUpperCase();
    if (!name) {
      alert('Nama supplier wajib diisi');
      return;
    }
    if (!code) {
      alert('Kode supplier wajib diisi');
      return;
    }

    const duplicateCode = suppliers.find(
      (s) =>
        String(s.supplier_code || '').trim().toUpperCase() === code &&
        s.id !== editingId
    );
    if (duplicateCode) {
      alert(`Kode "${code}" sudah dipakai supplier "${duplicateCode.supplier_name}"`);
      return;
    }

    try {
      setSubmitting(true);
      const payload = { ...formData, supplier_name: name, supplier_code: code };
      if (editingId) {
        await axios.put(`/api/purchasing/suppliers/${editingId}`, payload);
      } else {
        await axios.post('/api/purchasing/suppliers', payload);
      }
      await fetchSuppliers();
      setShowFormModal(false);
      setFormData(initialForm);
      setEditingId(null);
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menyimpan supplier');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (supplier: Supplier) => {
    setEditingId(supplier.id);
    setFormData({
      supplier_name: (supplier.supplier_name || '').toUpperCase(),
      supplier_code: (supplier.supplier_code || '').toUpperCase(),
      phone: (supplier.phone || '').toUpperCase(),
      address: (supplier.address || '').toUpperCase(),
      account_owner: (supplier.account_owner || '').toUpperCase(),
      bank_name: (supplier.bank_name || '').toUpperCase(),
      account_number: (supplier.account_number || '').toUpperCase(),
      information: (supplier.information || '').toUpperCase()
    });
    setShowFormModal(true);
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus supplier ini?')) return;
    try {
      await axios.delete(`/api/purchasing/suppliers/${id}`);
      await fetchSuppliers();
      if (editingId === id) {
        closeFormModal();
      }
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menghapus supplier');
    }
  };

  return (
    <div className="supplier-list-page">
      <div className="supplier-table-card">
        <div className="supplier-table-header">
          <h1>Data Supplier</h1>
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
                  <th>Nama Supplier</th>
                  <th>Kode</th>
                  <th>Telepon</th>
                  <th>Alamat</th>
                  <th>Pemilik Rekening</th>
                  <th>Nama Bank</th>
                  <th>Nomor Rekening</th>
                  <th>Informasi</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {suppliers.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="empty-state">Belum ada supplier</td>
                  </tr>
                ) : (
                  suppliers.map((supplier, index) => (
                    <tr key={supplier.id}>
                      <td>{index + 1}</td>
                      <td>{supplier.supplier_name}</td>
                      <td>{supplier.supplier_code || '-'}</td>
                      <td>{supplier.phone || '-'}</td>
                      <td>{supplier.address || '-'}</td>
                      <td>{supplier.account_owner || '-'}</td>
                      <td>{supplier.bank_name || '-'}</td>
                      <td>{supplier.account_number || '-'}</td>
                      <td>{supplier.information || '-'}</td>
                      <td className="action-cell">
                        <button className="btn-edit" onClick={() => handleEdit(supplier)}>Edit</button>
                        <button className="btn-delete" onClick={() => handleDelete(supplier.id)}>Hapus</button>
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
        <div className="supplier-modal-overlay" {...overlayDismissProps(closeFormModal)}>
          <div className="supplier-modal" onClick={(e) => e.stopPropagation()}>
            <div className="supplier-modal-header">
              <h2>{editingId ? 'Edit Supplier' : 'Tambah Supplier'}</h2>
              <button
                type="button"
                className="supplier-modal-close"
                onClick={closeFormModal}
                disabled={submitting}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="supplier-form-grid">
                <div className="form-group">
                  <label>Nama Supplier *</label>
                  <input
                    type="text"
                    value={formData.supplier_name}
                    onChange={(e) => setFormData({ ...formData, supplier_name: e.target.value.toUpperCase() })}
                    required
                    disabled={submitting}
                    autoFocus
                  />
                </div>
                <div className="form-group">
                  <label>Kode Supplier *</label>
                  <input
                    type="text"
                    value={formData.supplier_code}
                    onChange={(e) => setFormData({ ...formData, supplier_code: e.target.value.toUpperCase() })}
                    disabled={submitting}
                    required
                    placeholder="Isi kode sendiri, mis. EK"
                  />
                  <small style={{ color: '#64748b', display: 'block', marginTop: 4 }}>
                    Nama boleh sama. Kode tidak boleh sama dengan supplier lain.
                  </small>
                </div>
                <div className="form-group">
                  <label>No. Telepon</label>
                  <input
                    type="text"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value.toUpperCase() })}
                    disabled={submitting}
                  />
                </div>
                <div className="form-group">
                  <label>Alamat</label>
                  <input
                    type="text"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value.toUpperCase() })}
                    disabled={submitting}
                  />
                </div>
                <div className="form-group">
                  <label>Pemilik Rekening</label>
                  <input
                    type="text"
                    value={formData.account_owner}
                    onChange={(e) => setFormData({ ...formData, account_owner: e.target.value.toUpperCase() })}
                    disabled={submitting}
                  />
                </div>
                <div className="form-group">
                  <label>Nama Bank</label>
                  <input
                    type="text"
                    value={formData.bank_name}
                    onChange={(e) => setFormData({ ...formData, bank_name: e.target.value.toUpperCase() })}
                    disabled={submitting}
                  />
                </div>
                <div className="form-group">
                  <label>Nomor Rekening</label>
                  <input
                    type="text"
                    value={formData.account_number}
                    onChange={(e) => setFormData({ ...formData, account_number: e.target.value.toUpperCase() })}
                    disabled={submitting}
                  />
                </div>
              </div>
              <div className="form-group">
                <label>Informasi</label>
                <textarea
                  rows={3}
                  value={formData.information}
                  onChange={(e) => setFormData({ ...formData, information: e.target.value.toUpperCase() })}
                  disabled={submitting}
                />
              </div>
              <div className="supplier-form-actions">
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

export default SupplierList;
