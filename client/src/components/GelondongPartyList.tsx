import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { overlayDismissProps } from '../utils/overlayDismiss';
import './GelondongPartyList.css';

export type GelondongPartyKind = 'suppliers' | 'jasa';

interface PartyRow {
  id: number;
  name: string;
  phone?: string | null;
  address?: string | null;
  information?: string | null;
}

interface GelondongPartyListProps {
  kind: GelondongPartyKind;
}

const CONFIG: Record<
  GelondongPartyKind,
  { title: string; subtitle: string; api: string; label: string }
> = {
  suppliers: {
    title: 'List Supplier Gelondong',
    subtitle: 'Master data supplier gelas/gelondong untuk Barang Masuk.',
    api: '/api/purchasing/gelondong-suppliers',
    label: 'supplier gelondong',
  },
  jasa: {
    title: 'List Jasa Giling',
    subtitle: 'Master data jasa giling untuk proses Sudah Digiling.',
    api: '/api/purchasing/jasa-giling',
    label: 'jasa giling',
  },
};

const emptyForm = { name: '', phone: '', address: '', information: '' };

const getApiErrorMessage = (error: any, fallback: string) => {
  const status = error?.response?.status;
  const serverMessage = error?.response?.data?.error;
  if (serverMessage) return serverMessage;
  if (status === 404) {
    return 'Endpoint belum aktif. Restart server, lalu coba lagi.';
  }
  if (status === 401 || status === 403) {
    return 'Sesi login tidak valid. Silakan login ulang.';
  }
  if (!error?.response) {
    return 'Tidak terhubung ke server. Pastikan server sudah dijalankan.';
  }
  return fallback;
};

const GelondongPartyList: React.FC<GelondongPartyListProps> = ({ kind }) => {
  const config = CONFIG[kind];
  const [rows, setRows] = useState<PartyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(emptyForm);

  const fetchRows = useCallback(async () => {
    try {
      const response = await axios.get(config.api);
      setRows(response.data.data || []);
    } catch (error: any) {
      console.error(`Error fetching ${config.label}:`, error);
      alert(getApiErrorMessage(error, `Gagal mengambil ${config.label}`));
    } finally {
      setLoading(false);
    }
  }, [config.api, config.label]);

  useEffect(() => {
    setLoading(true);
    fetchRows();
  }, [fetchRows]);

  const openAdd = () => {
    setEditingId(null);
    setForm(emptyForm);
    setShowModal(true);
  };

  const openEdit = (row: PartyRow) => {
    setEditingId(row.id);
    setForm({
      name: (row.name || '').toUpperCase(),
      phone: (row.phone || '').toUpperCase(),
      address: (row.address || '').toUpperCase(),
      information: (row.information || '').toUpperCase(),
    });
    setShowModal(true);
  };

  const closeModal = () => {
    if (submitting) return;
    setShowModal(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.name.trim().toUpperCase();
    if (!name) {
      alert('Nama wajib diisi');
      return;
    }
    try {
      setSubmitting(true);
      const payload = {
        name,
        phone: form.phone.trim().toUpperCase(),
        address: form.address.trim().toUpperCase(),
        information: form.information.trim().toUpperCase(),
      };
      if (editingId) {
        await axios.put(`${config.api}/${editingId}`, payload);
      } else {
        await axios.post(config.api, payload);
      }
      await fetchRows();
      setShowModal(false);
      setEditingId(null);
      setForm(emptyForm);
    } catch (error: any) {
      alert(getApiErrorMessage(error, `Gagal menyimpan ${config.label}`));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (row: PartyRow) => {
    const confirmed = window.confirm(
      `Hapus ${config.label} "${row.name}"?\n\nData transaksi lama tidak ikut terhapus.`
    );
    if (!confirmed) return;
    try {
      await axios.delete(`${config.api}/${row.id}`);
      await fetchRows();
      if (editingId === row.id) closeModal();
    } catch (error: any) {
      alert(getApiErrorMessage(error, `Gagal menghapus ${config.label}`));
    }
  };

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="gelondong-party-page">
          <div className="gelondong-party-card">
            <div className="gelondong-party-header">
              <div>
                <Link to="/purchasing/stok-gelondong" className="gelondong-party-back">
                  ← Kembali ke Stok Gelondong
                </Link>
                <h1>{config.title}</h1>
                <p>{config.subtitle}</p>
              </div>
              <button type="button" className="gelondong-party-add" onClick={openAdd}>
                + Tambah
              </button>
            </div>

            {loading ? (
              <p>Memuat data...</p>
            ) : (
              <div className="gelondong-party-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>No</th>
                      <th>Nama</th>
                      <th>Telepon</th>
                      <th>Alamat</th>
                      <th>Keterangan</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="empty-state">
                          Belum ada data. Klik + Tambah untuk menambah.
                        </td>
                      </tr>
                    ) : (
                      rows.map((row, index) => (
                        <tr key={row.id}>
                          <td>{index + 1}</td>
                          <td>{row.name}</td>
                          <td>{row.phone || '-'}</td>
                          <td>{row.address || '-'}</td>
                          <td>{row.information || '-'}</td>
                          <td className="action-cell">
                            <button type="button" className="btn-edit" onClick={() => openEdit(row)}>
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn-delete"
                              onClick={() => handleDelete(row)}
                            >
                              Hapus
                            </button>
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
      </div>

      {showModal && (
        <div className="gelondong-party-modal-overlay" {...overlayDismissProps(closeModal)}>
          <div className="gelondong-party-modal" onClick={(e) => e.stopPropagation()}>
            <div className="gelondong-party-modal-header">
              <h2>{editingId ? `Edit ${config.label}` : `Tambah ${config.label}`}</h2>
              <button type="button" className="acct-modal-close" onClick={closeModal} aria-label="Tutup">
                ×
              </button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label>Nama *</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value.toUpperCase() })}
                  required
                  autoFocus
                />
              </div>
              <div className="form-group">
                <label>Telepon</label>
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value.toUpperCase() })}
                />
              </div>
              <div className="form-group">
                <label>Alamat</label>
                <textarea
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value.toUpperCase() })}
                  rows={2}
                />
              </div>
              <div className="form-group">
                <label>Keterangan</label>
                <textarea
                  value={form.information}
                  onChange={(e) => setForm({ ...form, information: e.target.value.toUpperCase() })}
                  rows={2}
                />
              </div>
              <div className="form-actions">
                <button type="submit" className="btn-primary" disabled={submitting}>
                  {submitting ? 'Menyimpan…' : 'Simpan'}
                </button>
                <button type="button" className="btn-secondary" onClick={closeModal} disabled={submitting}>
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

export default GelondongPartyList;
