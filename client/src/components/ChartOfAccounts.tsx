import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { overlayDismissProps } from '../utils/overlayDismiss';
import './AccountingDashboard.css';
import './AccountingFormal.css';

interface Account {
  id: number;
  code: string;
  name: string;
  type: string;
  subtype: string | null;
  normal_balance: string;
  is_active: number;
  is_system: number;
}

const TYPE_OPTIONS = [
  { value: 'asset', label: 'Aset' },
  { value: 'liability', label: 'Kewajiban' },
  { value: 'equity', label: 'Ekuitas' },
  { value: 'revenue', label: 'Pendapatan' },
  { value: 'expense', label: 'Beban' },
];

const TYPE_LABELS: Record<string, string> = {
  asset: 'Aset',
  liability: 'Kewajiban',
  equity: 'Ekuitas',
  revenue: 'Pendapatan',
  expense: 'Beban',
};

const emptyForm = {
  code: '',
  name: '',
  type: 'asset',
  subtype: '',
  normal_balance: 'debit',
};

const ChartOfAccounts: React.FC = () => {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [error, setError] = useState('');

  const fetchAccounts = async () => {
    setLoading(true);
    try {
      const res = await axios.get('/api/accounting/coa?includeInactive=1');
      setAccounts(res.data.data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAccounts();
  }, []);

  const openNew = () => {
    setEditId(null);
    setForm({ ...emptyForm });
    setError('');
    setShowModal(true);
  };

  const openEdit = (acc: Account) => {
    setEditId(acc.id);
    setForm({
      code: acc.code,
      name: acc.name,
      type: acc.type,
      subtype: acc.subtype || '',
      normal_balance: acc.normal_balance,
    });
    setError('');
    setShowModal(true);
  };

  const save = async () => {
    setError('');
    try {
      if (editId) {
        await axios.put(`/api/accounting/coa/${editId}`, form);
      } else {
        await axios.post('/api/accounting/coa', form);
      }
      setShowModal(false);
      fetchAccounts();
    } catch (e: any) {
      setError(e?.response?.data?.error || 'Gagal menyimpan akun');
    }
  };

  const toggleActive = async (acc: Account) => {
    try {
      await axios.put(`/api/accounting/coa/${acc.id}`, {
        name: acc.name,
        type: acc.type,
        subtype: acc.subtype,
        normal_balance: acc.normal_balance,
        is_active: acc.is_active ? 0 : 1,
      });
      fetchAccounts();
    } catch (e) {
      console.error(e);
    }
  };

  const remove = async (acc: Account) => {
    if (!window.confirm(`Hapus akun ${acc.code} - ${acc.name}?`)) return;
    try {
      await axios.delete(`/api/accounting/coa/${acc.id}`);
      fetchAccounts();
    } catch (e: any) {
      alert(e?.response?.data?.error || 'Gagal menghapus akun');
    }
  };

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <div>
            <h2>Daftar Akun (Chart of Accounts)</h2>
            <p className="section-desc">Struktur akun untuk pembukuan double-entry</p>
          </div>
          <button className="btn-primary" onClick={openNew}>+ Tambah Akun</button>
        </div>

        {loading ? (
          <div className="loading">Memuat daftar akun...</div>
        ) : (
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Kode</th>
                  <th>Nama Akun</th>
                  <th>Tipe</th>
                  <th>Saldo Normal</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((acc) => (
                  <tr key={acc.id} style={{ opacity: acc.is_active ? 1 : 0.5 }}>
                    <td><strong>{acc.code}</strong></td>
                    <td>{acc.name}</td>
                    <td>{TYPE_LABELS[acc.type] || acc.type}</td>
                    <td>{acc.normal_balance === 'debit' ? 'Debit' : 'Kredit'}</td>
                    <td>{acc.is_active ? 'Aktif' : 'Nonaktif'}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button className="btn-small" onClick={() => openEdit(acc)}>Edit</button>
                        <button className="btn-small" onClick={() => toggleActive(acc)}>
                          {acc.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                        {!acc.is_system && (
                          <button className="btn-small btn-danger" onClick={() => remove(acc)}>Hapus</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <div className="modal-overlay" {...overlayDismissProps(() => setShowModal(false))}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>{editId ? 'Edit Akun' : 'Tambah Akun'}</h2>
            {error && <div className="error-message">{error}</div>}
            <div className="form-group">
              <label>Kode Akun</label>
              <input
                type="text"
                value={form.code}
                disabled={!!editId}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="mis. 1150"
              />
            </div>
            <div className="form-group">
              <label>Nama Akun</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="mis. Kas Kecil"
              />
            </div>
            <div className="form-group">
              <label>Tipe</label>
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                {TYPE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>Sub-tipe (opsional)</label>
              <input
                type="text"
                value={form.subtype}
                onChange={(e) => setForm({ ...form, subtype: e.target.value })}
                placeholder="current_asset / fixed_asset / operating_expense ..."
              />
            </div>
            <div className="form-group">
              <label>Saldo Normal</label>
              <select
                value={form.normal_balance}
                onChange={(e) => setForm({ ...form, normal_balance: e.target.value })}
              >
                <option value="debit">Debit</option>
                <option value="credit">Kredit</option>
              </select>
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setShowModal(false)}>Batal</button>
              <button className="btn-primary" onClick={save}>Simpan</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ChartOfAccounts;
