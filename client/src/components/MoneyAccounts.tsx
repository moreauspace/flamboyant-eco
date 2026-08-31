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

interface MoneyAccount {
  id: number;
  name: string;
  type: 'kas' | 'bank';
  bank_name?: string;
  account_number?: string;
  plant_id?: number | null;
  plant_name?: string;
  plant_code?: string;
  opening_balance: number;
  balance: number;
  total_in: number;
  total_out: number;
}

const emptyForm = {
  name: '',
  type: 'kas' as 'kas' | 'bank',
  bank_name: '',
  account_number: '',
  plant_id: '',
  opening_balance: '0',
};

const MoneyAccounts: React.FC = () => {
  const [plants, setPlants] = useState<Plant[]>([]);
  const [accounts, setAccounts] = useState<MoneyAccount[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    axios.get('/api/accounting/plants').then((r) => setPlants(r.data.data || [])).catch(() => {});
    fetchAccounts();
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchAccounts();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', fetchAccounts);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', fetchAccounts);
    };
  }, []);

  const fetchAccounts = async () => {
    setLoading(true);
    try {
      const res = await axios.get('/api/accounting/money-accounts');
      setAccounts(res.data.data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const reset = () => {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(false);
  };

  const openAdd = () => {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name: form.name,
      type: form.type,
      bank_name: form.bank_name || null,
      account_number: form.account_number || null,
      plant_id: form.plant_id ? parseInt(form.plant_id, 10) : null,
      opening_balance: parseRupiahInput(form.opening_balance),
    };
    try {
      if (editingId) {
        await axios.put(`/api/accounting/money-accounts/${editingId}`, payload);
      } else {
        await axios.post('/api/accounting/money-accounts', payload);
      }
      reset();
      fetchAccounts();
    } catch (err: any) {
      alert(err.response?.data?.error || 'Error menyimpan akun');
    }
  };

  const handleEdit = (acc: MoneyAccount) => {
    setEditingId(acc.id);
    setForm({
      name: acc.name,
      type: acc.type,
      bank_name: acc.bank_name || '',
      account_number: acc.account_number || '',
      plant_id: acc.plant_id ? String(acc.plant_id) : '',
      opening_balance: formatNumberDots(acc.opening_balance || 0),
    });
    setShowForm(true);
  };

  const handleDeactivate = async (id: number) => {
    const acc = accounts.find((a) => a.id === id);
    if (!acc || !window.confirm(`Nonaktifkan akun "${acc.name}"?`)) return;
    try {
      await axios.put(`/api/accounting/money-accounts/${id}`, {
        ...acc,
        is_active: 0,
      });
      fetchAccounts();
    } catch (err: any) {
      alert(err.response?.data?.error || 'Error');
    }
  };

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <div>
            <h2>Kas & Rekening Bank</h2>
            <p className="section-desc">Dompet perusahaan — sumber mutasi & laporan keuangan otomatis</p>
          </div>
          <button type="button" className="btn-primary" onClick={openAdd}>+ Tambah Akun</button>
        </div>

        <div className="stats-grid">
          <div className="stat-card">
            <h3>Total Kas</h3>
            <p className="stat-value income-text">
              {formatCurrency(accounts.filter((a) => a.type === 'kas').reduce((s, a) => s + (a.balance || 0), 0))}
            </p>
          </div>
          <div className="stat-card">
            <h3>Total Bank</h3>
            <p className="stat-value">
              {formatCurrency(accounts.filter((a) => a.type === 'bank').reduce((s, a) => s + (a.balance || 0), 0))}
            </p>
          </div>
          <div className="stat-card">
            <h3>Gabungan</h3>
            <p className="stat-value">
              {formatCurrency(accounts.reduce((s, a) => s + (a.balance || 0), 0))}
            </p>
          </div>
        </div>

        {showForm && (
          <div className="acct-modal-overlay" {...overlayDismissProps(reset)}>
            <div className="acct-modal" onClick={(e) => e.stopPropagation()}>
              <div className="acct-modal-header">
                <h3>{editingId ? 'Update Akun' : 'Tambah Kas / Rekening'}</h3>
                <button type="button" className="acct-modal-close" onClick={reset} aria-label="Tutup">×</button>
              </div>
              <form onSubmit={handleSubmit}>
                <div className="form-row">
                  <div className="form-group">
                    <label>Nama *</label>
                    <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder="Kas Gilingan / BCA Operasional" />
                  </div>
                  <div className="form-group">
                    <label>Tipe *</label>
                    <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as 'kas' | 'bank' })}>
                      <option value="kas">Kas (tunai)</option>
                      <option value="bank">Bank</option>
                    </select>
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Nama Bank{form.type === 'bank' ? ' *' : ''}</label>
                    <input
                      value={form.bank_name}
                      onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                      placeholder={form.type === 'bank' ? 'BCA, Mandiri, BRI…' : 'Opsional untuk kas'}
                      required={form.type === 'bank'}
                    />
                  </div>
                  <div className="form-group">
                    <label>No. Rekening{form.type === 'bank' ? ' *' : ''}</label>
                    <input
                      value={form.account_number}
                      onChange={(e) => setForm({ ...form, account_number: e.target.value })}
                      placeholder={form.type === 'bank' ? 'Nomor rekening' : 'Opsional untuk kas'}
                      required={form.type === 'bank'}
                    />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Pabrik (opsional)</label>
                    <select value={form.plant_id} onChange={(e) => setForm({ ...form, plant_id: e.target.value })}>
                      <option value="">Semua / Perusahaan</option>
                      {plants.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Saldo Awal</label>
                    <RupiahInput value={form.opening_balance} onChange={(v) => setForm({ ...form, opening_balance: v })} />
                  </div>
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn-primary">{editingId ? 'Update' : 'Simpan'}</button>
                  <button type="button" className="btn-secondary" onClick={reset}>Batal</button>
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
                <th>Nama</th>
                <th>Tipe</th>
                <th>Bank / No Rek</th>
                <th>Pabrik</th>
                <th>Saldo Awal</th>
                <th>Masuk</th>
                <th>Keluar</th>
                <th>Saldo</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={10} className="empty-state">Memuat...</td></tr>
              ) : accounts.length === 0 ? (
                <tr><td colSpan={10} className="empty-state">Belum ada akun</td></tr>
              ) : (
                accounts.map((acc, i) => (
                  <tr key={acc.id}>
                    <td>{i + 1}</td>
                    <td><strong>{acc.name}</strong></td>
                    <td>
                      <span className={`status-badge acct-type-${acc.type}`}>
                        {acc.type === 'kas' ? 'Kas' : 'Bank'}
                      </span>
                    </td>
                    <td>{acc.type === 'bank' ? `${acc.bank_name || '-'} / ${acc.account_number || '-'}` : '-'}</td>
                    <td>
                      {acc.plant_code ? (
                        <span className={`plant-badge plant-badge-${acc.plant_code}`}>
                          {acc.plant_code === 'gilingan' ? 'GILINGAN' : (acc.plant_name || '-')}
                        </span>
                      ) : (
                        <span className="plant-badge plant-badge-all">SEMUA</span>
                      )}
                    </td>
                    <td>{formatCurrency(acc.opening_balance || 0)}</td>
                    <td className="amount-income">{formatCurrency(acc.total_in || 0)}</td>
                    <td className="amount-outcome">{formatCurrency(acc.total_out || 0)}</td>
                    <td><strong>{formatCurrency(acc.balance || 0)}</strong></td>
                    <td>
                      <button className="btn-edit" onClick={() => handleEdit(acc)}>Edit</button>
                      <button className="btn-delete" onClick={() => handleDeactivate(acc.id)}>Nonaktif</button>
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

export default MoneyAccounts;
