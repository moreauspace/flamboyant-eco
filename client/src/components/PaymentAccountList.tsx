import React, { useEffect, useState } from 'react';
import axios from 'axios';
import './PaymentAccountList.css';

interface PaymentAccount {
  id: number;
  account_name: string;
  bank_name: string;
  account_number: string;
  is_invoice?: boolean | number;
}

const initialForm = {
  account_name: '',
  bank_name: '',
  account_number: '',
  is_invoice: false,
};

const PaymentAccountList: React.FC = () => {
  const [accounts, setAccounts] = useState<PaymentAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState(initialForm);

  const fetchAccounts = async () => {
    try {
      const response = await axios.get('/api/sales/payment-accounts');
      setAccounts(response.data.data || []);
    } catch (error) {
      console.error('Error fetching payment accounts:', error);
      alert('Error mengambil daftar akun pembayaran');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAccounts();
  }, []);

  const resetForm = () => {
    setFormData(initialForm);
    setEditingId(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingId) {
        await axios.put(`/api/sales/payment-accounts/${editingId}`, formData);
      } else {
        await axios.post('/api/sales/payment-accounts', formData);
      }
      await fetchAccounts();
      resetForm();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menyimpan akun pembayaran');
    }
  };

  const handleEdit = (account: PaymentAccount) => {
    setEditingId(account.id);
    setFormData({
      account_name: account.account_name || '',
      bank_name: account.bank_name || '',
      account_number: account.account_number || '',
      is_invoice: Boolean(account.is_invoice),
    });
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus akun pembayaran ini?')) return;
    try {
      await axios.delete(`/api/sales/payment-accounts/${id}`);
      await fetchAccounts();
      if (editingId === id) {
        resetForm();
      }
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menghapus akun pembayaran');
    }
  };

  return (
    <div className="payment-account-list-page">
      <h1>Daftar Akun Pembayaran</h1>

      <div className="payment-account-form-card">
        <h2>{editingId ? 'Update Akun Pembayaran' : 'Tambah Akun Pembayaran'}</h2>
        <form onSubmit={handleSubmit}>
          <div className="payment-account-form-grid">
            <div className="form-group">
              <label>Nama Rekening *</label>
              <input
                type="text"
                value={formData.account_name}
                onChange={(e) => setFormData({ ...formData, account_name: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label>Nama Bank *</label>
              <input
                type="text"
                value={formData.bank_name}
                onChange={(e) => setFormData({ ...formData, bank_name: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label>Nomor Rekening *</label>
              <input
                type="text"
                value={formData.account_number}
                onChange={(e) => setFormData({ ...formData, account_number: e.target.value })}
                required
              />
              <label className="payment-account-invoice-check">
                <input
                  type="checkbox"
                  checked={formData.is_invoice}
                  onChange={(e) => setFormData({ ...formData, is_invoice: e.target.checked })}
                />
                <span>Invoice</span>
              </label>
            </div>
          </div>
          <div className="payment-account-form-actions">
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

      <div className="payment-account-table-card">
        <h2>Data Akun Pembayaran</h2>
        {loading ? (
          <p>Memuat data...</p>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Nama Rekening</th>
                  <th>Nama Bank</th>
                  <th>Nomor Rekening</th>
                  <th>Invoice</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {accounts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="empty-state">Belum ada akun pembayaran</td>
                  </tr>
                ) : (
                  accounts.map((account, index) => (
                    <tr key={account.id}>
                      <td>{index + 1}</td>
                      <td>{account.account_name}</td>
                      <td>{account.bank_name}</td>
                      <td>{account.account_number}</td>
                      <td>{account.is_invoice ? 'Ya' : '-'}</td>
                      <td>
                        <button className="btn-edit" onClick={() => handleEdit(account)}>Edit</button>
                        <button className="btn-delete" onClick={() => handleDelete(account.id)}>Hapus</button>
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

export default PaymentAccountList;
