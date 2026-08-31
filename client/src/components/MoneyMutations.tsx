import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { formatCurrency, parseRupiahInput, INCOME_CATEGORIES, OUTCOME_CATEGORIES } from '../utils/accountingUtils';
import { overlayDismissProps } from '../utils/overlayDismiss';
import RupiahInput from './RupiahInput';
import './AccountingDashboard.css';

interface Account {
  id: number;
  name: string;
  type: string;
  balance?: number;
}

interface Mutation {
  id: number;
  account_id: number;
  account_name: string;
  account_type: string;
  direction: 'in' | 'out';
  amount: number;
  date: string;
  category: string;
  description: string;
  plant_name?: string;
  source_type: string;
  created_by_name?: string;
}

const SOURCE_LABEL: Record<string, string> = {
  manual: 'Manual',
  cashflow: 'Cashflow',
  tagihan_customer: 'Tagihan Customer (lama)',
  payroll: 'Gaji',
  transfer: 'Transfer',
  klikbca: 'KlikBCA',
};

interface MoneyMutationsProps {
  accountType?: 'kas' | 'bank';
  title?: string;
  description?: string;
}

const MoneyMutations: React.FC<MoneyMutationsProps> = ({ accountType, title, description }) => {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [mutations, setMutations] = useState<Mutation[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ accountId: '', startDate: '', endDate: '', direction: '' });
  const [showForm, setShowForm] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importAccountId, setImportAccountId] = useState('');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    account_id: '',
    direction: 'in' as 'in' | 'out',
    amount: '',
    date: new Date().toISOString().slice(0, 10),
    category: 'Lain-lain',
    description: '',
  });
  const [transfer, setTransfer] = useState({
    from_account_id: '',
    to_account_id: '',
    amount: '',
    date: new Date().toISOString().slice(0, 10),
    description: '',
  });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDescription, setEditDescription] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    axios.get('/api/accounting/money-accounts').then((r) => setAccounts(r.data.data || [])).catch(() => {});
  }, []);

  useEffect(() => {
    fetchMutations();
  }, [filters, accountType]);

  const typedAccounts = accountType ? accounts.filter((a) => a.type === accountType) : accounts;

  const fetchMutations = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filters.accountId) params.append('accountId', filters.accountId);
      if (accountType) params.append('accountType', accountType);
      if (filters.startDate) params.append('startDate', filters.startDate);
      if (filters.endDate) params.append('endDate', filters.endDate);
      if (filters.direction) params.append('direction', filters.direction);
      const res = await axios.get(`/api/accounting/mutations?${params}`);
      setMutations(res.data.data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const categories = form.direction === 'in' ? INCOME_CATEGORIES : [...OUTCOME_CATEGORIES, 'Transfer'];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await axios.post('/api/accounting/mutations', {
        account_id: parseInt(form.account_id, 10),
        direction: form.direction,
        amount: parseRupiahInput(form.amount),
        date: form.date,
        category: form.category,
        description: form.description,
      });
      setShowForm(false);
      setForm({ ...form, amount: '', description: '' });
      fetchMutations();
      axios.get('/api/accounting/money-accounts').then((r) => setAccounts(r.data.data || []));
    } catch (err: any) {
      alert(err.response?.data?.error || 'Error menyimpan mutasi');
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await axios.post('/api/accounting/mutations/transfer', {
        from_account_id: parseInt(transfer.from_account_id, 10),
        to_account_id: parseInt(transfer.to_account_id, 10),
        amount: parseRupiahInput(transfer.amount),
        date: transfer.date,
        description: transfer.description,
      });
      setShowTransfer(false);
      fetchMutations();
      axios.get('/api/accounting/money-accounts').then((r) => setAccounts(r.data.data || []));
    } catch (err: any) {
      alert(err.response?.data?.error || 'Error transfer');
    }
  };

  const handleImportKlikBca = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importAccountId || !importFile) return;
    if (importFile.size > 2 * 1024 * 1024) {
      alert('Ukuran CSV maksimal 2 MB');
      return;
    }

    setImporting(true);
    try {
      const content = await importFile.text();
      const response = await axios.post('/api/accounting/mutations/import-klikbca', {
        account_id: Number(importAccountId),
        filename: importFile.name,
        content,
      });
      alert(response.data.message);
      setShowImport(false);
      setImportFile(null);
      setImportAccountId('');
      fetchMutations();
      axios.get('/api/accounting/money-accounts').then((r) => setAccounts(r.data.data || []));
    } catch (err: any) {
      alert(err.response?.data?.error || 'CSV KlikBCA gagal diimpor');
    } finally {
      setImporting(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Hapus mutasi manual ini?')) return;
    try {
      await axios.delete(`/api/accounting/mutations/${id}`);
      fetchMutations();
    } catch (err: any) {
      alert(err.response?.data?.error || 'Tidak bisa dihapus');
    }
  };

  const startEditDescription = (m: Mutation) => {
    setEditingId(m.id);
    setEditDescription(m.description || '');
  };

  const cancelEditDescription = () => {
    setEditingId(null);
    setEditDescription('');
  };

  const saveEditDescription = async (id: number) => {
    setSavingEdit(true);
    try {
      await axios.put(`/api/accounting/mutations/${id}`, {
        description: editDescription,
      });
      setMutations((prev) =>
        prev.map((row) => (row.id === id ? { ...row, description: editDescription } : row))
      );
      cancelEditDescription();
    } catch (err: any) {
      alert(err.response?.data?.error || 'Gagal menyimpan keterangan');
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <div>
            <h2>{title || 'Mutasi Kas & Bank'}</h2>
            <p className="section-desc">
              {description || 'Otomatis dari tagihan / gaji / cashflow · Atau input manual · Dasar laporan tanpa rekap ulang'}
            </p>
          </div>
          <div className="section-actions">
            {accountType === 'bank' && (
              <button
                className="btn-secondary"
                onClick={() => {
                  setShowImport(true);
                  setShowTransfer(false);
                  setShowForm(false);
                }}
              >
                Import CSV KlikBCA
              </button>
            )}
            <button className="btn-secondary" onClick={() => { setShowTransfer(true); setShowForm(false); setShowImport(false); }}>Transfer</button>
            <button className="btn-primary" onClick={() => { setShowForm(true); setShowTransfer(false); setShowImport(false); }}>+ Mutasi Manual</button>
          </div>
        </div>

        {showImport && (
          <div className="acct-modal-overlay" {...overlayDismissProps(() => { if (!importing) setShowImport(false); })}>
            <div className="acct-modal" onClick={(e) => e.stopPropagation()}>
              <div className="acct-modal-header">
                <h3>Import Mutasi KlikBCA</h3>
                <button
                  type="button"
                  className="acct-modal-close"
                  onClick={() => setShowImport(false)}
                  disabled={importing}
                  aria-label="Tutup"
                >
                  ×
                </button>
              </div>
              <p className="acct-modal-hint">
                Pilih rekening tujuan dan CSV hasil unduhan mutasi rekening KlikBCA. Transaksi yang pernah diimpor akan dilewati.
              </p>
              <form onSubmit={handleImportKlikBca}>
                <div className="form-group">
                  <label>Rekening Bank *</label>
                  <select value={importAccountId} onChange={(e) => setImportAccountId(e.target.value)} required>
                    <option value="">Pilih rekening</option>
                    {typedAccounts.map((account) => (
                      <option key={account.id} value={account.id}>{account.name}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group" style={{ marginTop: 16 }}>
                  <label>File CSV KlikBCA *</label>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                    required
                  />
                  <small className="field-hint">
                    Maksimal 2 MB. File hanya dibaca di browser dan tidak disimpan di server.
                  </small>
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn-primary" disabled={importing}>
                    {importing ? 'Mengimpor…' : 'Import Sekarang'}
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setShowImport(false)} disabled={importing}>
                    Batal
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {typedAccounts.length > 0 && (
          <div className="stats-grid" style={{ marginBottom: 16 }}>
            {typedAccounts.map((a) => (
              <div className="stat-card" key={a.id}>
                <div className="stat-info">
                  <h3>{a.name}</h3>
                  <p className="stat-value">{formatCurrency(a.balance || 0)}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="filters">
          <div className="filter-group">
            <label>Akun</label>
            <select value={filters.accountId} onChange={(e) => setFilters({ ...filters, accountId: e.target.value })}>
              <option value="">Semua</option>
              {typedAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} ({a.type})</option>
              ))}
            </select>
          </div>
          <div className="filter-group">
            <label>Arah</label>
            <select value={filters.direction} onChange={(e) => setFilters({ ...filters, direction: e.target.value })}>
              <option value="">Semua</option>
              <option value="in">Masuk</option>
              <option value="out">Keluar</option>
            </select>
          </div>
          <div className="filter-group">
            <label>Dari</label>
            <input type="date" value={filters.startDate} onChange={(e) => setFilters({ ...filters, startDate: e.target.value })} />
          </div>
          <div className="filter-group">
            <label>Sampai</label>
            <input type="date" value={filters.endDate} onChange={(e) => setFilters({ ...filters, endDate: e.target.value })} />
          </div>
        </div>

        {showForm && (
          <div className="acct-modal-overlay" {...overlayDismissProps(() => setShowForm(false))}>
            <div className="acct-modal" onClick={(e) => e.stopPropagation()}>
              <div className="acct-modal-header">
                <h3>Mutasi Manual</h3>
                <button type="button" className="acct-modal-close" onClick={() => setShowForm(false)} aria-label="Tutup">×</button>
              </div>
              <form onSubmit={handleSubmit}>
                <div className="form-row">
                  <div className="form-group">
                    <label>Akun Kas/Bank *</label>
                    <select value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })} required>
                      <option value="">Pilih akun</option>
                      {typedAccounts.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Arah *</label>
                    <select value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value as 'in' | 'out', category: e.target.value === 'in' ? 'Penjualan' : 'Operasional' })}>
                      <option value="in">Masuk</option>
                      <option value="out">Keluar</option>
                    </select>
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Jumlah *</label>
                    <RupiahInput value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} required />
                  </div>
                  <div className="form-group">
                    <label>Tanggal *</label>
                    <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Kategori</label>
                    <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                      {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Keterangan</label>
                    <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                  </div>
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn-primary">Simpan</button>
                  <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>Batal</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {showTransfer && (
          <div className="acct-modal-overlay" {...overlayDismissProps(() => setShowTransfer(false))}>
            <div className="acct-modal" onClick={(e) => e.stopPropagation()}>
              <div className="acct-modal-header">
                <h3>Transfer antar Kas/Bank</h3>
                <button type="button" className="acct-modal-close" onClick={() => setShowTransfer(false)} aria-label="Tutup">×</button>
              </div>
              <form onSubmit={handleTransfer}>
                <div className="form-row">
                  <div className="form-group">
                    <label>Dari *</label>
                    <select value={transfer.from_account_id} onChange={(e) => setTransfer({ ...transfer, from_account_id: e.target.value })} required>
                      <option value="">Pilih</option>
                      {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Ke *</label>
                    <select value={transfer.to_account_id} onChange={(e) => setTransfer({ ...transfer, to_account_id: e.target.value })} required>
                      <option value="">Pilih</option>
                      {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Jumlah *</label>
                    <RupiahInput value={transfer.amount} onChange={(v) => setTransfer({ ...transfer, amount: v })} required />
                  </div>
                  <div className="form-group">
                    <label>Tanggal *</label>
                    <input type="date" value={transfer.date} onChange={(e) => setTransfer({ ...transfer, date: e.target.value })} required />
                  </div>
                </div>
                <div className="form-group">
                  <label>Keterangan</label>
                  <input value={transfer.description} onChange={(e) => setTransfer({ ...transfer, description: e.target.value })} />
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn-primary">Transfer</button>
                  <button type="button" className="btn-secondary" onClick={() => setShowTransfer(false)}>Batal</button>
                </div>
              </form>
            </div>
          </div>
        )}

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Akun</th>
                <th>Arah</th>
                <th>Kategori</th>
                <th>Jumlah</th>
                <th>Keterangan</th>
                <th>Sumber</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} className="empty-state">Memuat...</td></tr>
              ) : mutations.length === 0 ? (
                <tr><td colSpan={8} className="empty-state">Belum ada mutasi</td></tr>
              ) : (
                mutations.map((m) => (
                  <tr key={m.id}>
                    <td>{new Date(m.date).toLocaleDateString('id-ID')}</td>
                    <td>{m.account_name}</td>
                    <td>
                      <span className={`type-badge ${m.direction === 'in' ? 'income' : 'outcome'}`}>
                        {m.direction === 'in' ? 'Masuk' : 'Keluar'}
                      </span>
                    </td>
                    <td>{m.category}</td>
                    <td className={m.direction === 'in' ? 'amount-income' : 'amount-outcome'}>
                      {m.direction === 'in' ? '+' : '-'} {formatCurrency(m.amount)}
                    </td>
                    <td>
                      {editingId === m.id ? (
                        <input
                          className="mutasi-edit-input"
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              saveEditDescription(m.id);
                            }
                            if (e.key === 'Escape') cancelEditDescription();
                          }}
                          autoFocus
                        />
                      ) : (
                        m.description || '-'
                      )}
                    </td>
                    <td><small>{SOURCE_LABEL[m.source_type] || m.source_type}</small></td>
                    <td className="mutasi-aksi">
                      {editingId === m.id ? (
                        <>
                          <button
                            type="button"
                            className="btn-primary"
                            disabled={savingEdit}
                            onClick={() => saveEditDescription(m.id)}
                          >
                            Simpan
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            disabled={savingEdit}
                            onClick={cancelEditDescription}
                          >
                            Batal
                          </button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="btn-edit" onClick={() => startEditDescription(m)}>
                            Edit
                          </button>
                          {(m.source_type === 'manual' || m.source_type === 'transfer') && (
                            <button type="button" className="btn-delete" onClick={() => handleDelete(m.id)}>
                              Hapus
                            </button>
                          )}
                        </>
                      )}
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

export default MoneyMutations;
