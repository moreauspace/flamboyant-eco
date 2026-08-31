import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { overlayDismissProps } from '../utils/overlayDismiss';
import './SupplierReminder.css';

interface ReminderRow {
  supplier_id: number;
  supplier_name: string;
  supplier_code?: string | null;
  phone?: string | null;
  enabled: boolean;
  notes?: string;
  custom_interval_days: number | null;
  interval_days: number;
  last_arrival_date: string | null;
  days_since: number | null;
  overdue_days: number | null;
  status: 'never' | 'overdue' | 'due_soon' | 'ok' | 'disabled' | string;
}

interface Summary {
  total: number;
  overdue: number;
  due_soon: number;
  ok: number;
  disabled: number;
}

const getApiErrorMessage = (error: any, fallback: string) => {
  const status = error?.response?.status;
  const serverMessage = error?.response?.data?.error;
  if (serverMessage) return serverMessage;
  if (status === 404) {
    return 'Endpoint reminder belum aktif. Restart server, lalu coba lagi.';
  }
  if (status === 401 || status === 403) {
    return 'Sesi login tidak valid. Silakan login ulang.';
  }
  if (!error?.response) {
    return 'Tidak terhubung ke server. Pastikan server sudah dijalankan.';
  }
  return fallback;
};

const formatDateId = (value?: string | null) => {
  if (!value) return '—';
  const parts = String(value).slice(0, 10).split('-');
  if (parts.length !== 3) return value;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const statusLabel = (status: string) => {
  switch (status) {
    case 'never':
      return 'Belum pernah kirim';
    case 'overdue':
      return 'Perlu diingatkan';
    case 'due_soon':
      return 'Hampir jatuh tempo';
    case 'ok':
      return 'Masih aman';
    case 'disabled':
      return 'Nonaktif';
    default:
      return status;
  }
};

const SupplierReminder: React.FC = () => {
  const [rows, setRows] = useState<ReminderRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [defaultInterval, setDefaultInterval] = useState(7);
  const [intervalDraft, setIntervalDraft] = useState('7');
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [filter, setFilter] = useState<'all' | 'need' | 'due_soon' | 'ok' | 'disabled'>('all');
  const [editRow, setEditRow] = useState<ReminderRow | null>(null);
  const [editForm, setEditForm] = useState({
    interval_days: '',
    use_default: true,
    enabled: true,
    notes: '',
  });

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/purchasing/supplier-reminders');
      const days = Number(response.data.default_interval_days) || 7;
      setDefaultInterval(days);
      setIntervalDraft(String(days));
      setSummary(response.data.summary || null);
      setRows(response.data.data || []);
    } catch (error: any) {
      console.error('Error fetching supplier reminders:', error);
      alert(getApiErrorMessage(error, 'Gagal mengambil reminder supplier'));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const saveDefaultInterval = async (e: React.FormEvent) => {
    e.preventDefault();
    const days = Math.max(1, parseInt(intervalDraft, 10) || 0);
    if (!days) {
      alert('Interval minimal 1 hari');
      return;
    }
    try {
      setSavingConfig(true);
      await axios.put('/api/purchasing/supplier-reminders/config', {
        default_interval_days: days,
      });
      await fetchData();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menyimpan interval default'));
    } finally {
      setSavingConfig(false);
    }
  };

  const openEdit = (row: ReminderRow) => {
    setEditRow(row);
    setEditForm({
      interval_days: String(row.custom_interval_days || row.interval_days || defaultInterval),
      use_default: row.custom_interval_days == null,
      enabled: row.enabled,
      notes: row.notes || '',
    });
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRow) return;
    try {
      setBusyId(editRow.supplier_id);
      await axios.put(`/api/purchasing/supplier-reminders/${editRow.supplier_id}`, {
        enabled: editForm.enabled,
        use_default_interval: editForm.use_default,
        interval_days: editForm.use_default
          ? null
          : Math.max(1, parseInt(editForm.interval_days, 10) || defaultInterval),
        notes: editForm.notes,
      });
      setEditRow(null);
      await fetchData();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menyimpan pengaturan supplier'));
    } finally {
      setBusyId(null);
    }
  };

  const toggleEnabled = async (row: ReminderRow) => {
    try {
      setBusyId(row.supplier_id);
      await axios.put(`/api/purchasing/supplier-reminders/${row.supplier_id}`, {
        enabled: !row.enabled,
      });
      await fetchData();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal mengubah status reminder'));
    } finally {
      setBusyId(null);
    }
  };

  const filtered = rows.filter((row) => {
    if (filter === 'need') return row.status === 'overdue' || row.status === 'never';
    if (filter === 'due_soon') return row.status === 'due_soon';
    if (filter === 'ok') return row.status === 'ok';
    if (filter === 'disabled') return row.status === 'disabled';
    return true;
  });

  return (
    <div className="dashboard reminder-page">
      <div className="dashboard-content reminder-inner">
        <header className="rm-hero">
          <div>
            <h2>Reminder Supplier</h2>
            <p>
              Supplier yang lama tidak kirim barang naik ke atas. Setelah ada stok masuk, otomatis turun ke bawah.
            </p>
          </div>
        </header>

        <section className="rm-config">
          <form className="rm-config-form" onSubmit={saveDefaultInterval}>
            <div className="rm-config-field">
              <label htmlFor="rm-default-interval">Interval default (hari)</label>
              <div className="rm-config-row">
                <input
                  id="rm-default-interval"
                  type="number"
                  min={1}
                  step={1}
                  value={intervalDraft}
                  onChange={(e) => setIntervalDraft(e.target.value)}
                />
                <button type="submit" className="rm-btn-primary" disabled={savingConfig}>
                  {savingConfig ? 'Menyimpan…' : 'Simpan'}
                </button>
              </div>
              <small>
                Contoh: 7 = reminder jika supplier belum kirim selama 7 hari atau lebih.
                Interval per supplier bisa diganti di tombol Atur.
              </small>
            </div>
          </form>

          {summary && (
            <div className="rm-summary">
              <div className="rm-chip rm-chip-danger">
                <strong>{summary.overdue}</strong>
                <span>Perlu diingatkan</span>
              </div>
              <div className="rm-chip rm-chip-warn">
                <strong>{summary.due_soon}</strong>
                <span>Hampir tempo</span>
              </div>
              <div className="rm-chip rm-chip-ok">
                <strong>{summary.ok}</strong>
                <span>Aman</span>
              </div>
              <div className="rm-chip">
                <strong>{summary.total}</strong>
                <span>Total supplier</span>
              </div>
            </div>
          )}
        </section>

        <div className="rm-toolbar">
          <div className="rm-tabs">
            {(
              [
                ['all', 'Semua'],
                ['need', 'Perlu diingatkan'],
                ['due_soon', 'Hampir Jatuh Tempo'],
                ['ok', 'Aman'],
                ['disabled', 'Nonaktif'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={filter === key ? 'active' : ''}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="rm-table-card">
          <table className="rm-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Supplier</th>
                <th>Terakhir kirim</th>
                <th className="num">Hari lalu</th>
                <th className="num">Interval</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="rm-empty">
                    Memuat...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="rm-empty">
                    Tidak ada data pada filter ini
                  </td>
                </tr>
              ) : (
                filtered.map((row, index) => (
                  <tr key={row.supplier_id} className={`rm-row rm-row-${row.status}`}>
                    <td className="num">{index + 1}</td>
                    <td>
                      <div className="rm-name">{row.supplier_name}</div>
                      <div className="rm-meta">
                        {row.supplier_code || '—'}
                        {row.phone ? ` · ${row.phone}` : ''}
                      </div>
                      {row.notes ? <div className="rm-notes">{row.notes}</div> : null}
                    </td>
                    <td>{formatDateId(row.last_arrival_date)}</td>
                    <td className="num">
                      {row.days_since == null ? '∞' : row.days_since}
                    </td>
                    <td className="num">
                      {row.interval_days}h
                      {row.custom_interval_days == null ? (
                        <span className="rm-default-tag"> default</span>
                      ) : null}
                    </td>
                    <td>
                      <span className={`rm-badge rm-badge-${row.status}`}>
                        {statusLabel(row.status)}
                      </span>
                      {row.status === 'overdue' && row.overdue_days != null && row.overdue_days > 0 && (
                        <div className="rm-overdue-hint">+{row.overdue_days} hari lewat</div>
                      )}
                    </td>
                    <td>
                      <div className="rm-actions">
                        <button
                          type="button"
                          className="rm-btn-quiet"
                          onClick={() => openEdit(row)}
                          disabled={busyId === row.supplier_id}
                        >
                          Atur
                        </button>
                        <button
                          type="button"
                          className={row.enabled ? 'rm-btn-ghost' : 'rm-btn-primary'}
                          onClick={() => toggleEnabled(row)}
                          disabled={busyId === row.supplier_id}
                        >
                          {row.enabled ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {editRow && (
        <div className="rm-modal-overlay" {...overlayDismissProps(() => setEditRow(null))}>
          <div className="rm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="rm-modal-header">
              <h3>Atur Reminder — {editRow.supplier_name}</h3>
              <button type="button" className="rm-modal-close" onClick={() => setEditRow(null)}>
                ×
              </button>
            </div>
            <form onSubmit={saveEdit}>
              <label className="rm-check">
                <input
                  type="checkbox"
                  checked={editForm.enabled}
                  onChange={(e) => setEditForm({ ...editForm, enabled: e.target.checked })}
                />
                Reminder aktif
              </label>

              <label className="rm-check">
                <input
                  type="checkbox"
                  checked={editForm.use_default}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      use_default: e.target.checked,
                      interval_days: e.target.checked
                        ? String(defaultInterval)
                        : editForm.interval_days || String(defaultInterval),
                    })
                  }
                />
                Pakai interval default ({defaultInterval} hari)
              </label>

              {!editForm.use_default && (
                <div className="rm-field">
                  <label htmlFor="rm-edit-interval">Interval khusus (hari)</label>
                  <input
                    id="rm-edit-interval"
                    type="number"
                    min={1}
                    step={1}
                    value={editForm.interval_days}
                    onChange={(e) => setEditForm({ ...editForm, interval_days: e.target.value })}
                    required
                  />
                </div>
              )}

              <div className="rm-field">
                <label htmlFor="rm-edit-notes">Catatan</label>
                <textarea
                  id="rm-edit-notes"
                  rows={3}
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  placeholder="Opsional, mis. kontak WA / jadwal ambil"
                />
              </div>

              <div className="rm-modal-actions">
                <button
                  type="submit"
                  className="rm-btn-primary"
                  disabled={busyId === editRow.supplier_id}
                >
                  Simpan
                </button>
                <button type="button" className="rm-btn-ghost" onClick={() => setEditRow(null)}>
                  Batal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SupplierReminder;
