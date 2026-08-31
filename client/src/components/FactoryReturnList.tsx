import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { overlayDismissProps } from '../utils/overlayDismiss';
import './FactoryReturnList.css';

interface FactoryReturnType {
  id: number;
  name: string;
  sort_order: number;
}

const getApiErrorMessage = (error: any, fallback: string) => {
  const status = error?.response?.status;
  const serverMessage = error?.response?.data?.error;
  if (serverMessage) return serverMessage;
  if (status === 404) {
    return 'Endpoint daftar retur pabrik belum aktif. Restart server, lalu coba lagi.';
  }
  if (status === 401 || status === 403) {
    return 'Sesi login tidak valid. Silakan login ulang.';
  }
  if (!error?.response) {
    return 'Tidak terhubung ke server. Pastikan server sudah dijalankan.';
  }
  return fallback;
};

const FactoryReturnList: React.FC = () => {
  const [items, setItems] = useState<FactoryReturnType[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [editingItem, setEditingItem] = useState<FactoryReturnType | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [name, setName] = useState('');

  const fetchItems = useCallback(async () => {
    try {
      const response = await axios.get('/api/purchasing/factory-return-types');
      setItems(response.data.data || []);
    } catch (error: any) {
      console.error('Error fetching factory return types:', error);
      alert(getApiErrorMessage(error, 'Gagal mengambil daftar retur pabrik'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const openAddModal = () => {
    setEditingItem(null);
    setName('');
    setShowModal(true);
  };

  const openEditModal = (item: FactoryReturnType) => {
    setEditingItem(item);
    setName(item.name);
    setShowModal(true);
  };

  const closeModal = () => {
    if (submitting) return;
    setShowModal(false);
    setEditingItem(null);
    setName('');
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const normalizedName = name.trim().toUpperCase();
    if (!normalizedName) return;

    try {
      setSubmitting(true);
      if (editingItem) {
        await axios.put(`/api/purchasing/factory-return-types/${editingItem.id}`, {
          name: normalizedName
        });
      } else {
        await axios.post('/api/purchasing/factory-return-types', {
          name: normalizedName
        });
      }
      await fetchItems();
      setShowModal(false);
      setEditingItem(null);
      setName('');
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menyimpan barang retur pabrik'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (item: FactoryReturnType) => {
    const confirmed = window.confirm(
      `Hapus barang retur pabrik "${item.name}"?\n\nData transaksi lama tidak akan ikut terhapus.`
    );
    if (!confirmed) return;

    try {
      await axios.delete(`/api/purchasing/factory-return-types/${item.id}`);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menghapus barang retur pabrik'));
    }
  };

  return (
    <div className="factory-return-page">
      <div className="factory-return-card">
        <div className="factory-return-header">
          <div>
            <h1>Daftar Retur Pabrik</h1>
            <p>Daftar ini digunakan pada pilihan Lokasi Retur Pabrik di Catat Barang Retur Pabrik.</p>
          </div>
          <button type="button" className="factory-return-add" onClick={openAddModal}>
            + Tambah Lokasi Retur
          </button>
        </div>

        {loading ? (
          <p className="factory-return-message">Memuat data...</p>
        ) : (
          <div className="factory-return-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Nama Lokasi Retur Pabrik</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="factory-return-message">
                      Belum ada lokasi retur pabrik
                    </td>
                  </tr>
                ) : (
                  items.map((item, index) => (
                    <tr key={item.id}>
                      <td>{index + 1}</td>
                      <td className="factory-return-name">{item.name}</td>
                      <td className="factory-return-actions">
                        <button
                          type="button"
                          className="factory-return-edit"
                          onClick={() => openEditModal(item)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="factory-return-delete"
                          onClick={() => handleDelete(item)}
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

      {showModal && (
        <div className="factory-return-modal-overlay" {...overlayDismissProps(closeModal)}>
          <div
            className="factory-return-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="factory-return-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="factory-return-modal-header">
              <h2 id="factory-return-modal-title">
                {editingItem ? 'Edit Lokasi Retur Pabrik' : 'Tambah Lokasi Retur Pabrik'}
              </h2>
              <button
                type="button"
                className="factory-return-close"
                aria-label="Tutup"
                onClick={closeModal}
                disabled={submitting}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSubmit}>
              <label htmlFor="factory-return-name">Nama Lokasi Retur Pabrik *</label>
              <input
                id="factory-return-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value.toUpperCase())}
                placeholder="CONTOH: NUSANTARA"
                maxLength={255}
                required
                autoFocus
                disabled={submitting}
              />
              <div className="factory-return-modal-actions">
                <button type="button" className="factory-return-cancel" onClick={closeModal}>
                  Batal
                </button>
                <button type="submit" className="factory-return-save" disabled={submitting}>
                  {submitting ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default FactoryReturnList;
