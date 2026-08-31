import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { formatCurrency, formatRupiahInput, parseRupiahInput } from '../utils/accountingUtils';
import { overlayDismissProps } from '../utils/overlayDismiss';
import './AccountingDashboard.css';
import './AccountingFormal.css';

interface JournalEntry {
  id: number;
  entry_no: string;
  entry_date: string;
  description: string;
  entry_type: string;
  status: string;
  source_type: string | null;
  total_debit: number;
  created_by_name?: string;
}

interface JournalLine {
  id: number;
  account_code: string;
  account_name: string;
  debit: number;
  credit: number;
  memo: string;
}

interface Account {
  id: number;
  code: string;
  name: string;
}

interface FormLine {
  code: string;
  debit: string;
  credit: string;
  memo: string;
}

const SOURCE_LABELS: Record<string, string> = {
  opening: 'Pembukaan',
  manual_journal: 'Manual',
  sale: 'Penjualan',
  purchase: 'Pembelian',
  customer_payment: 'Bayar Customer',
  supplier_payment: 'Bayar Supplier',
  cashflow: 'Cashflow',
  transfer: 'Transfer',
  payroll: 'Gaji',
  employee_debt: 'Utang Karyawan',
  employee_debt_payment: 'Bayar Utang Karyawan',
  barter: 'Barter',
  reversal: 'Pembalik',
};

const todayStr = () => new Date().toISOString().slice(0, 10);
const firstOfMonthStr = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-01`;
};

const GeneralJournal: React.FC = () => {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState(firstOfMonthStr());
  const [endDate, setEndDate] = useState(todayStr());
  const [sourceType, setSourceType] = useState('');

  const [detail, setDetail] = useState<(JournalEntry & { lines: JournalLine[] }) | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [formDate, setFormDate] = useState(todayStr());
  const [formDesc, setFormDesc] = useState('');
  const [formLines, setFormLines] = useState<FormLine[]>([
    { code: '', debit: '', credit: '', memo: '' },
    { code: '', debit: '', credit: '', memo: '' },
  ]);
  const [formError, setFormError] = useState('');

  const fetchEntries = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (startDate) params.append('startDate', startDate);
      if (endDate) params.append('endDate', endDate);
      if (sourceType) params.append('sourceType', sourceType);
      const res = await axios.get(`/api/accounting/journal?${params}`);
      setEntries(res.data.data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const fetchAccounts = async () => {
    try {
      const res = await axios.get('/api/accounting/coa');
      setAccounts(res.data.data || []);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    fetchAccounts();
  }, []);

  useEffect(() => {
    fetchEntries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate, endDate, sourceType]);

  const openDetail = async (id: number) => {
    try {
      const res = await axios.get(`/api/accounting/journal/${id}`);
      setDetail(res.data.data);
    } catch (e) {
      console.error(e);
    }
  };

  const reverse = async (id: number) => {
    if (!window.confirm('Buat jurnal pembalik untuk jurnal ini?')) return;
    try {
      await axios.post(`/api/accounting/journal/${id}/reverse`, {});
      setDetail(null);
      fetchEntries();
    } catch (e: any) {
      alert(e?.response?.data?.error || 'Gagal membalik jurnal');
    }
  };

  const updateLine = (idx: number, field: keyof FormLine, value: string) => {
    setFormLines((prev) => prev.map((l, i) => (i === idx ? { ...l, [field]: value } : l)));
  };

  const addLine = () => setFormLines((prev) => [...prev, { code: '', debit: '', credit: '', memo: '' }]);
  const removeLine = (idx: number) => setFormLines((prev) => prev.filter((_, i) => i !== idx));

  const totalDebit = formLines.reduce((s, l) => s + parseRupiahInput(l.debit), 0);
  const totalCredit = formLines.reduce((s, l) => s + parseRupiahInput(l.credit), 0);
  const balanced = Math.abs(totalDebit - totalCredit) < 0.01 && totalDebit > 0;

  const openForm = () => {
    setFormDate(todayStr());
    setFormDesc('');
    setFormLines([
      { code: '', debit: '', credit: '', memo: '' },
      { code: '', debit: '', credit: '', memo: '' },
    ]);
    setFormError('');
    setShowForm(true);
  };

  const saveForm = async () => {
    setFormError('');
    const lines = formLines
      .filter((l) => l.code && (parseRupiahInput(l.debit) > 0 || parseRupiahInput(l.credit) > 0))
      .map((l) => ({
        code: l.code,
        debit: parseRupiahInput(l.debit),
        credit: parseRupiahInput(l.credit),
        memo: l.memo,
      }));
    if (lines.length < 2) {
      setFormError('Minimal 2 baris berisi akun dan nilai');
      return;
    }
    try {
      await axios.post('/api/accounting/journal', {
        date: formDate,
        description: formDesc,
        lines,
      });
      setShowForm(false);
      fetchEntries();
    } catch (e: any) {
      setFormError(e?.response?.data?.error || 'Gagal posting jurnal');
    }
  };

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <div>
            <h2>Jurnal Umum</h2>
            <p className="section-desc">Semua jurnal (otomatis & manual) dalam pembukuan double-entry</p>
          </div>
          <button className="btn-primary" onClick={openForm}>+ Jurnal Manual</button>
        </div>

        <div className="filters">
          <div className="filter-group">
            <label>Dari Tanggal</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="filter-group">
            <label>Sampai Tanggal</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div className="filter-group">
            <label>Sumber</label>
            <select value={sourceType} onChange={(e) => setSourceType(e.target.value)}>
              <option value="">Semua</option>
              {Object.entries(SOURCE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="loading">Memuat jurnal...</div>
        ) : (
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>No. Jurnal</th>
                  <th>Tanggal</th>
                  <th>Keterangan</th>
                  <th>Sumber</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {entries.length === 0 ? (
                  <tr><td colSpan={7} className="empty-state">Belum ada jurnal pada periode ini</td></tr>
                ) : (
                  entries.map((e) => (
                    <tr key={e.id} style={{ opacity: e.status === 'void' ? 0.55 : 1 }}>
                      <td><strong>{e.entry_no}</strong></td>
                      <td>{e.entry_date}</td>
                      <td>{e.description}</td>
                      <td>{SOURCE_LABELS[e.source_type || ''] || e.source_type || '-'}</td>
                      <td>{formatCurrency(Number(e.total_debit) || 0)}</td>
                      <td>{e.status === 'void' ? 'Dibatalkan' : 'Posted'}</td>
                      <td>
                        <button className="btn-small" onClick={() => openDetail(e.id)}>Detail</button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {detail && (
        <div className="modal-overlay" {...overlayDismissProps(() => setDetail(null))}>
          <div className="modal modal-lg" onClick={(ev) => ev.stopPropagation()}>
            <h2>{detail.entry_no}</h2>
            <p className="section-desc">
              {detail.entry_date} · {detail.description} · {SOURCE_LABELS[detail.source_type || ''] || detail.source_type}
              {detail.status === 'void' ? ' · (Dibatalkan)' : ''}
            </p>
            <div className="table-container" style={{ boxShadow: 'none', padding: 0 }}>
              <table>
                <thead>
                  <tr>
                    <th>Akun</th>
                    <th className="text-right">Debit</th>
                    <th className="text-right">Kredit</th>
                    <th>Memo</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.lines.map((l) => (
                    <tr key={l.id}>
                      <td>{l.account_code} - {l.account_name}</td>
                      <td className="text-right">{l.debit ? formatCurrency(l.debit) : '-'}</td>
                      <td className="text-right">{l.credit ? formatCurrency(l.credit) : '-'}</td>
                      <td>{l.memo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="modal-actions">
              {detail.status !== 'void' && detail.entry_type !== 'reversal' && (
                <button className="btn-small btn-danger" onClick={() => reverse(detail.id)}>
                  Buat Jurnal Pembalik
                </button>
              )}
              <button className="btn-secondary" onClick={() => setDetail(null)}>Tutup</button>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <div className="modal-overlay" {...overlayDismissProps(() => setShowForm(false))}>
          <div className="modal modal-lg" onClick={(ev) => ev.stopPropagation()}>
            <h2>Jurnal Manual</h2>
            {formError && <div className="error-message">{formError}</div>}
            <div className="filters" style={{ marginBottom: 12 }}>
              <div className="filter-group">
                <label>Tanggal</label>
                <input type="date" value={formDate} onChange={(e) => setFormDate(e.target.value)} />
              </div>
              <div className="filter-group" style={{ flex: 1 }}>
                <label>Keterangan</label>
                <input type="text" value={formDesc} onChange={(e) => setFormDesc(e.target.value)} placeholder="Keterangan jurnal" />
              </div>
            </div>

            <div className="jl-row-line" style={{ fontWeight: 700, fontSize: 13 }}>
              <span>Akun</span><span>Debit</span><span>Kredit</span><span>Memo</span><span></span>
            </div>
            {formLines.map((line, idx) => (
              <div className="jl-row-line" key={idx}>
                <select value={line.code} onChange={(e) => updateLine(idx, 'code', e.target.value)}>
                  <option value="">Pilih akun...</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.code}>{a.code} - {a.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  inputMode="numeric"
                  value={line.debit}
                  onChange={(e) => updateLine(idx, 'debit', formatRupiahInput(e.target.value))}
                  placeholder="0"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={line.credit}
                  onChange={(e) => updateLine(idx, 'credit', formatRupiahInput(e.target.value))}
                  placeholder="0"
                />
                <input
                  type="text"
                  value={line.memo}
                  onChange={(e) => updateLine(idx, 'memo', e.target.value)}
                  placeholder="memo"
                />
                <button className="btn-small btn-danger" onClick={() => removeLine(idx)} disabled={formLines.length <= 2}>×</button>
              </div>
            ))}
            <button className="btn-small" onClick={addLine} style={{ marginTop: 4 }}>+ Baris</button>

            <div className={`jl-balance-hint ${balanced ? 'balanced' : 'unbalanced'}`}>
              Total Debit: {formatCurrency(totalDebit)} · Total Kredit: {formatCurrency(totalCredit)}
              {balanced ? ' · Seimbang ✓' : ' · Belum seimbang'}
            </div>

            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setShowForm(false)}>Batal</button>
              <button className="btn-primary" onClick={saveForm} disabled={!balanced}>Posting Jurnal</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default GeneralJournal;
