import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { overlayDismissProps } from '../utils/overlayDismiss';
import './ProductTypeList.css';

interface ProductType {
  id: number;
  name: string;
  sort_order: number;
}

const getApiErrorMessage = (error: any, fallback: string) => {
  const status = error?.response?.status;
  const serverMessage = error?.response?.data?.error;
  if (serverMessage) return serverMessage;
  if (status === 404) {
    return 'Endpoint jenis barang belum aktif. Restart server, lalu coba lagi.';
  }
  if (status === 401 || status === 403) {
    return 'Sesi login tidak valid. Silakan login ulang.';
  }
  if (!error?.response) {
    return 'Tidak terhubung ke server. Pastikan server sudah dijalankan.';
  }
  return fallback;
};

const ProductTypeList: React.FC = () => {
  const [productTypes, setProductTypes] = useState<ProductType[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [editingItem, setEditingItem] = useState<ProductType | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [name, setName] = useState('');

  const fetchProductTypes = useCallback(async () => {
    try {
      const response = await axios.get('/api/purchasing/product-types');
      setProductTypes(response.data.data || []);
    } catch (error: any) {
      console.error('Error fetching product types:', error);
      alert(getApiErrorMessage(error, 'Gagal mengambil jenis barang'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProductTypes();
  }, [fetchProductTypes]);

  const openAddModal = () => {
    setEditingItem(null);
    setName('');
    setShowModal(true);
  };

  const openEditModal = (item: ProductType) => {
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
        await axios.put(`/api/purchasing/product-types/${editingItem.id}`, {
          name: normalizedName
        });
      } else {
        await axios.post('/api/purchasing/product-types', {
          name: normalizedName
        });
      }
      await fetchProductTypes();
      setShowModal(false);
      setEditingItem(null);
      setName('');
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menyimpan jenis barang'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (item: ProductType) => {
    const confirmed = window.confirm(
      `Hapus jenis barang "${item.name}"?\n\nData transaksi lama tidak akan ikut terhapus.`
    );
    if (!confirmed) return;

    try {
      await axios.delete(`/api/purchasing/product-types/${item.id}`);
      await fetchProductTypes();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menghapus jenis barang'));
    }
  };

  return (
    <div className="product-type-page">
      <div className="product-type-card">
        <div className="product-type-header">
          <div>
            <h1>Jenis Barang</h1>
            <p>Daftar ini digunakan pada pilihan Nama Barang di Tabel Barang Baru.</p>
          </div>
          <button type="button" className="product-type-add" onClick={openAddModal}>
            + Tambah Jenis Barang
          </button>
        </div>

        {loading ? (
          <p className="product-type-message">Memuat data...</p>
        ) : (
          <div className="product-type-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Nama Jenis Barang</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {productTypes.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="product-type-message">
                      Belum ada jenis barang
                    </td>
                  </tr>
                ) : (
                  productTypes.map((item, index) => (
                    <tr key={item.id}>
                      <td>{index + 1}</td>
                      <td className="product-type-name">{item.name}</td>
                      <td className="product-type-actions">
                        <button
                          type="button"
                          className="product-type-edit"
                          onClick={() => openEditModal(item)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="product-type-delete"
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
        <div className="product-type-modal-overlay" {...overlayDismissProps(closeModal)}>
          <div
            className="product-type-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-type-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="product-type-modal-header">
              <h2 id="product-type-modal-title">
                {editingItem ? 'Edit Jenis Barang' : 'Tambah Jenis Barang'}
              </h2>
              <button
                type="button"
                className="product-type-close"
                aria-label="Tutup"
                onClick={closeModal}
                disabled={submitting}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSubmit}>
              <label htmlFor="product-type-name">Nama Jenis Barang *</label>
              <input
                id="product-type-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value.toUpperCase())}
                placeholder="CONTOH: PPW MERAH"
                maxLength={255}
                required
                autoFocus
                disabled={submitting}
              />
              <div className="product-type-modal-actions">
                <button type="button" className="product-type-cancel" onClick={closeModal}>
                  Batal
                </button>
                <button type="submit" className="product-type-save" disabled={submitting}>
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

export default ProductTypeList;
