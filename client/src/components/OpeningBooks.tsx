import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { formatCurrency, formatRupiahInput, parseRupiahInput } from '../utils/accountingUtils';
import './AccountingDashboard.css';
import './AccountingFormal.css';

interface Account {
  id: number;
  code: string;
  name: string;
  type: string;
  normal_balance: string;
}

interface InventoryRow {
  product_name: string;
  quantity: string;
  value: string;
}

const MAPPING_FIELDS: { key: string; label: string }[] = [
  { key: 'acc_kas', label: 'Kas' },
  { key: 'acc_bank', label: 'Bank' },
  { key: 'acc_piutang_usaha', label: 'Piutang Usaha' },
  { key: 'acc_piutang_karyawan', label: 'Piutang Karyawan' },
  { key: 'acc_persediaan', label: 'Persediaan' },
  { key: 'acc_uang_muka_supplier', label: 'Uang Muka Supplier' },
  { key: 'acc_hutang_usaha', label: 'Hutang Usaha' },
  { key: 'acc_hutang_gaji', label: 'Hutang Gaji' },
  { key: 'acc_uang_muka_customer', label: 'Uang Muka Customer' },
  { key: 'acc_penjualan', label: 'Penjualan' },
  { key: 'acc_pendapatan_lain', label: 'Pendapatan Lain' },
  { key: 'acc_hpp', label: 'HPP' },
  { key: 'acc_beban_gaji', label: 'Beban Gaji' },
  { key: 'acc_beban_operasional', label: 'Beban Operasional' },
  { key: 'acc_beban_utilitas', label: 'Beban Utilitas' },
  { key: 'acc_beban_perawatan', label: 'Beban Perawatan' },
  { key: 'acc_beban_transportasi', label: 'Beban Transportasi' },
  { key: 'acc_beban_lain', label: 'Beban Lain' },
  { key: 'acc_opening_equity', label: 'Penyeimbang Saldo Awal' },
];

const OpeningBooks: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [booksOpened, setBooksOpened] = useState(false);
  const [openingDate, setOpeningDate] = useState('');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [balances, setBalances] = useState<Record<string, string>>({});
  const [inventory, setInventory] = useState<InventoryRow[]>([{ product_name: '', quantity: '', value: '' }]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const res = await axios.get('/api/accounting/opening');
      setBooksOpened(res.data.books_opened);
      setOpeningDate(res.data.opening_date || new Date().toISOString().slice(0, 10));
      setAccounts(res.data.accounts || []);
      setSettings(res.data.settings || {});
      if (res.data.opening_entry?.lines) {
        const b: Record<string, string> = {};
        res.data.opening_entry.lines.forEach((l: any) => {
          const amount = Number(l.debit) || Number(l.credit) || 0;
          if (amount) b[l.account_code] = formatRupiahInput(String(amount));
        });
        setBalances(b);
      }
      if (res.data.inventory?.length) {
        setInventory(
          res.data.inventory.map((i: any) => ({
            product_name: i.product_name,
            quantity: String(i.quantity).replace('.', ','),
            value: formatRupiahInput(String(Math.round(Number(i.total_value)))),
          }))
        );
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const persediaanCode = settings.acc_persediaan || '1400';
  const equityCode = settings.acc_opening_equity || '3300';

  const editableAccounts = accounts.filter(
    (a) => a.code !== persediaanCode && a.type !== 'revenue' && a.type !== 'expense'
  );

  const inventoryTotal = inventory.reduce((s, r) => s + parseRupiahInput(r.value), 0);

  const totalDebit =
    editableAccounts
      .filter((a) => a.normal_balance === 'debit')
      .reduce((s, a) => s + parseRupiahInput(balances[a.code] || ''), 0) + inventoryTotal;
  const totalCredit = editableAccounts
    .filter((a) => a.normal_balance === 'credit')
    .reduce((s, a) => s + parseRupiahInput(balances[a.code] || ''), 0);
  const diff = totalDebit - totalCredit;

  const updateInv = (idx: number, field: keyof InventoryRow, value: string) => {
    setInventory((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: value } : r)));
  };
  const addInv = () => setInventory((prev) => [...prev, { product_name: '', quantity: '', value: '' }]);
  const removeInv = (idx: number) => setInventory((prev) => prev.filter((_, i) => i !== idx));

  const saveMapping = async (key: string, code: string) => {
    setSettings((prev) => ({ ...prev, [key]: code }));
    try {
      await axios.put('/api/accounting/settings', { [key]: code });
    } catch (e) {
      console.error(e);
    }
  };

  const submit = async () => {
    setError('');
    setMessage('');
    if (!openingDate) {
      setError('Tanggal pembukaan wajib diisi');
      return;
    }
    setSaving(true);
    try {
      const accPayload = editableAccounts
        .map((a) => ({ code: a.code, amount: parseRupiahInput(balances[a.code] || '') }))
        .filter((a) => a.amount > 0);
      const invPayload = inventory
        .filter((r) => r.product_name.trim() && (r.quantity || r.value))
        .map((r) => ({
          product_name: r.product_name.trim(),
          quantity: parseRupiahInput(r.quantity.replace(',', '.')),
          value: parseRupiahInput(r.value),
        }));
      const res = await axios.post('/api/accounting/opening', {
        opening_date: openingDate,
        accounts: accPayload,
        inventory: invPayload,
      });
      setMessage(res.data.message || 'Pembukaan buku berhasil');
      fetchData();
    } catch (e: any) {
      setError(e?.response?.data?.error || 'Gagal memproses pembukaan buku');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="dashboard"><div className="dashboard-content"><div className="loading">Memuat...</div></div></div>
    );
  }

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <div>
            <h2>Pembukaan Buku</h2>
            <p className="section-desc">Tetapkan tanggal mulai pembukuan, saldo awal, dan nilai persediaan awal</p>
          </div>
        </div>

        {booksOpened ? (
          <div className="ok-banner">
            Buku sudah dibuka sejak <strong>{openingDate}</strong>. Jurnal otomatis aktif untuk transaksi pada/sesudah tanggal ini.
            Anda masih dapat menyesuaikan saldo awal di bawah (akan mengganti jurnal pembukaan).
          </div>
        ) : (
          <div className="warn-banner">
            Buku belum dibuka. Laporan Neraca & Laba Rugi baru akurat setelah pembukaan buku diposting.
          </div>
        )}

        {message && <div className="ok-banner">{message}</div>}
        {error && <div className="error-message">{error}</div>}

        <div className="section-card" style={{ marginBottom: 18 }}>
          <h2>1. Tanggal Pembukaan</h2>
          <div className="filters">
            <div className="filter-group">
              <label>Tanggal Mulai Pembukuan</label>
              <input type="date" value={openingDate} onChange={(e) => setOpeningDate(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="section-card" style={{ marginBottom: 18 }}>
          <h2>2. Saldo Awal Akun</h2>
          <p className="section-desc">Isi saldo pada sisi normal masing-masing akun. Selisih otomatis masuk ke akun penyeimbang.</p>
          <div className="table-container" style={{ boxShadow: 'none', padding: 0 }}>
            <table>
              <thead>
                <tr><th>Kode</th><th>Akun</th><th>Saldo Normal</th><th className="text-right">Saldo Awal (Rp)</th></tr>
              </thead>
              <tbody>
                {editableAccounts.map((a) => (
                  <tr key={a.id}>
                    <td>{a.code}</td>
                    <td>{a.name}</td>
                    <td>{a.normal_balance === 'debit' ? 'Debit' : 'Kredit'}</td>
                    <td>
                      <input
                        type="text"
                        inputMode="numeric"
                        style={{ textAlign: 'right', width: '100%' }}
                        value={balances[a.code] || ''}
                        onChange={(e) =>
                          setBalances((prev) => ({ ...prev, [a.code]: formatRupiahInput(e.target.value) }))
                        }
                        placeholder="0"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="section-card" style={{ marginBottom: 18 }}>
          <h2>3. Persediaan Awal (Rata-rata Tertimbang)</h2>
          <p className="section-desc">Total nilai persediaan otomatis menjadi saldo awal akun Persediaan ({persediaanCode}).</p>
          <div className="jl-row-line" style={{ gridTemplateColumns: '2fr 1fr 1.5fr auto', fontWeight: 700, fontSize: 13 }}>
            <span>Nama Barang</span><span>Qty (kg)</span><span>Nilai Total (Rp)</span><span></span>
          </div>
          {inventory.map((row, idx) => (
            <div className="jl-row-line" style={{ gridTemplateColumns: '2fr 1fr 1.5fr auto' }} key={idx}>
              <input
                type="text"
                value={row.product_name}
                onChange={(e) => updateInv(idx, 'product_name', e.target.value)}
                placeholder="Nama barang"
              />
              <input
                type="text"
                inputMode="decimal"
                value={row.quantity}
                onChange={(e) => updateInv(idx, 'quantity', e.target.value)}
                placeholder="0"
              />
              <input
                type="text"
                inputMode="numeric"
                value={row.value}
                onChange={(e) => updateInv(idx, 'value', formatRupiahInput(e.target.value))}
                placeholder="0"
              />
              <button className="btn-small btn-danger" onClick={() => removeInv(idx)} disabled={inventory.length <= 1}>×</button>
            </div>
          ))}
          <button className="btn-small" onClick={addInv} style={{ marginTop: 4 }}>+ Barang</button>
          <p style={{ marginTop: 10, fontWeight: 600 }}>Total Nilai Persediaan: {formatCurrency(inventoryTotal)}</p>
        </div>

        <div className="section-card" style={{ marginBottom: 18 }}>
          <div className={`jl-balance-hint ${Math.abs(diff) < 0.01 ? 'balanced' : 'unbalanced'}`}>
            Total Debit: {formatCurrency(totalDebit)} · Total Kredit: {formatCurrency(totalCredit)}
            {Math.abs(diff) < 0.01
              ? ' · Seimbang ✓'
              : ` · Selisih ${formatCurrency(Math.abs(diff))} akan masuk akun penyeimbang (${equityCode})`}
          </div>
          <div style={{ marginTop: 14 }}>
            <button className="btn-primary" onClick={submit} disabled={saving}>
              {saving ? 'Memproses...' : booksOpened ? 'Perbarui Pembukaan Buku' : 'Posting Pembukaan Buku'}
            </button>
          </div>
        </div>

        <details className="section-card">
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Pengaturan Mapping Akun (lanjutan)</summary>
          <p className="section-desc" style={{ marginTop: 10 }}>
            Akun default yang dipakai posting otomatis. Ubah hanya bila diperlukan.
          </p>
          <div className="table-container" style={{ boxShadow: 'none', padding: 0 }}>
            <table>
              <thead><tr><th>Peran Akun</th><th>Akun</th></tr></thead>
              <tbody>
                {MAPPING_FIELDS.map((f) => (
                  <tr key={f.key}>
                    <td>{f.label}</td>
                    <td>
                      <select value={settings[f.key] || ''} onChange={(e) => saveMapping(f.key, e.target.value)}>
                        <option value="">-</option>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.code}>{a.code} - {a.name}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </div>
  );
};

export default OpeningBooks;
