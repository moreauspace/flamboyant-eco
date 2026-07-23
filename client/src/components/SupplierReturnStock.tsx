import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { formatSupplierReturnNotaName } from '../utils/notaPembelianHtml';
import './SupplierReturnStock.css';

interface SupplierReturnItem {
  id: number;
  supplier_name: string;
  goods_name: string;
  jumlah_karung: number;
  return_reason?: string;
  arrival_date: string;
  code?: string;
  supplier_return_taken_at?: string | null;
  created_by_name?: string;
}

type ListStatus = 'pending' | 'taken';

const getApiErrorMessage = (error: any, fallback: string) => {
  const status = error?.response?.status;
  const serverMessage = error?.response?.data?.error;
  if (serverMessage) return serverMessage;
  if (status === 404) {
    return 'Endpoint stok retur supplier belum aktif. Restart server, lalu coba lagi.';
  }
  if (status === 401 || status === 403) {
    return 'Sesi login tidak valid. Silakan login ulang.';
  }
  if (!error?.response) {
    return 'Tidak terhubung ke server. Pastikan server sudah dijalankan.';
  }
  return fallback;
};

const formatDateId = (value: string) => {
  if (!value) return '-';
  const parts = String(value).slice(0, 10).split('-');
  if (parts.length !== 3) return value;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const SupplierReturnStock: React.FC = () => {
  const [items, setItems] = useState<SupplierReturnItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [status, setStatus] = useState<ListStatus>('pending');

  const fetchItems = useCallback(async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/purchasing/supplier-returns', {
        params: { status }
      });
      setItems(response.data.data || []);
    } catch (error: any) {
      console.error('Error fetching supplier returns:', error);
      alert(getApiErrorMessage(error, 'Gagal mengambil stok retur supplier'));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const handleMarkTaken = async (item: SupplierReturnItem) => {
    const confirmed = window.confirm(
      `Tandai retur "${item.goods_name}" dari ${item.supplier_name} sudah diambil?\n\nData akan hilang dari daftar "Belum diambil", tetapi tetap tersimpan di nota pembelian.`
    );
    if (!confirmed) return;

    try {
      setBusyId(item.id);
      await axios.put(`/api/purchasing/supplier-returns/${item.id}/taken`);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menandai retur sudah diambil'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (item: SupplierReturnItem) => {
    const confirmed = window.confirm(
      `Kembalikan "${item.goods_name}" dari ${item.supplier_name} ke daftar belum diambil?`
    );
    if (!confirmed) return;

    try {
      setBusyId(item.id);
      await axios.put(`/api/purchasing/supplier-returns/${item.id}/restore`);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal mengembalikan data ke daftar'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="supplier-return-stock-page">
      <div className="supplier-return-stock-card">
        <div className="supplier-return-stock-header">
          <div>
            <h1>Stok Retur Supplier</h1>
            <p>
              Daftar barang retur yang masih disimpan untuk diambil supplier.
              Data masuk otomatis dari Tabel Barang Retur dari Supplier di Catat Barang Masuk.
            </p>
          </div>
          <div className="supplier-return-stock-tabs">
            <button
              type="button"
              className={status === 'pending' ? 'active' : ''}
              onClick={() => setStatus('pending')}
            >
              Belum diambil
            </button>
            <button
              type="button"
              className={status === 'taken' ? 'active' : ''}
              onClick={() => setStatus('taken')}
            >
              Sudah diambil
            </button>
          </div>
        </div>

        {loading ? (
          <p className="supplier-return-stock-message">Memuat data...</p>
        ) : (
          <div className="supplier-return-stock-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Tanggal</th>
                  <th>Supplier</th>
                  <th>Nama Barang</th>
                  <th>Jumlah Karung</th>
                  <th>Keterangan</th>
                  <th>Preview Nota</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="supplier-return-stock-message">
                      {status === 'pending'
                        ? 'Tidak ada barang retur yang belum diambil'
                        : 'Belum ada barang retur yang ditandai sudah diambil'}
                    </td>
                  </tr>
                ) : (
                  items.map((item, index) => (
                    <tr key={item.id}>
                      <td>{index + 1}</td>
                      <td>{formatDateId(item.arrival_date)}</td>
                      <td className="supplier-return-stock-strong">{item.supplier_name}</td>
                      <td>{item.goods_name}</td>
                      <td>{item.jumlah_karung || 0}</td>
                      <td>{item.return_reason || '-'}</td>
                      <td className="supplier-return-stock-preview">
                        {formatSupplierReturnNotaName(
                          item.goods_name,
                          item.jumlah_karung || 0,
                          item.return_reason || ''
                        )}
                      </td>
                      <td className="supplier-return-stock-actions">
                        {status === 'pending' ? (
                          <button
                            type="button"
                            className="supplier-return-stock-take"
                            onClick={() => handleMarkTaken(item)}
                            disabled={busyId === item.id}
                          >
                            {busyId === item.id ? 'Menyimpan...' : 'Sudah Diambil'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="supplier-return-stock-restore"
                            onClick={() => handleRestore(item)}
                            disabled={busyId === item.id}
                          >
                            {busyId === item.id ? 'Menyimpan...' : 'Kembalikan'}
                          </button>
                        )}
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

export default SupplierReturnStock;
