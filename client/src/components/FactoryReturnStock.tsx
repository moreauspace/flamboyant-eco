import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import './FactoryReturnStock.css';

interface FactoryReturnItem {
  id: number;
  customer_name: string;
  product_name: string;
  departure_date: string;
  account_name?: string;
  weight: number;
  quantity: number;
  received_weight: number;
  received_quantity: number;
  retur_kg: number;
  retur_ball: number;
  retur_amount: number;
  sell_price?: number;
  tanda_terima_at?: string | null;
  factory_return_taken_at?: string | null;
}

type ListStatus = 'pending' | 'taken';

const getApiErrorMessage = (error: any, fallback: string) => {
  const status = error?.response?.status;
  const serverMessage = error?.response?.data?.error;
  if (serverMessage) return serverMessage;
  if (status === 404) {
    return 'Endpoint stok retur pabrik belum aktif. Restart server, lalu coba lagi.';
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

const formatRupiah = (value: number) =>
  `Rp ${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;

const FactoryReturnStock: React.FC = () => {
  const [items, setItems] = useState<FactoryReturnItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [status, setStatus] = useState<ListStatus>('pending');

  const fetchItems = useCallback(async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/sales/factory-returns', {
        params: { status }
      });
      setItems(response.data.data || []);
    } catch (error: any) {
      console.error('Error fetching factory returns:', error);
      alert(getApiErrorMessage(error, 'Gagal mengambil stok retur pabrik'));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const handleMarkTaken = async (item: FactoryReturnItem) => {
    const confirmed = window.confirm(
      `Tandai retur "${item.product_name}" dari ${item.customer_name} sudah diambil?\n\nData akan hilang dari daftar "Belum diambil", tetapi tetap tersimpan di Tanda Terima / Tagihan.`
    );
    if (!confirmed) return;

    try {
      setBusyId(item.id);
      await axios.put(`/api/sales/factory-returns/${item.id}/taken`);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menandai retur sudah diambil'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (item: FactoryReturnItem) => {
    const confirmed = window.confirm(
      `Kembalikan "${item.product_name}" dari ${item.customer_name} ke daftar belum diambil?`
    );
    if (!confirmed) return;

    try {
      setBusyId(item.id);
      await axios.put(`/api/sales/factory-returns/${item.id}/restore`);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal mengembalikan data ke daftar'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="factory-return-stock-page">
      <div className="factory-return-stock-card">
        <div className="factory-return-stock-header">
          <div>
            <h1>Stok Retur Pabrik</h1>
            <p>
              Daftar barang retur dari customer/pabrik yang masih disimpan.
              Data masuk otomatis dari tombol Retur pada Tanda Terima.
            </p>
          </div>
          <div className="factory-return-stock-tabs">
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
          <p className="factory-return-stock-message">Memuat data...</p>
        ) : (
          <div className="factory-return-stock-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Tanggal</th>
                  <th>Customer</th>
                  <th>Nama Barang</th>
                  <th>Karung Retur</th>
                  <th>Kg Retur</th>
                  <th>Nilai Retur</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="factory-return-stock-message">
                      {status === 'pending'
                        ? 'Tidak ada barang retur yang belum diambil'
                        : 'Belum ada barang retur yang ditandai sudah diambil'}
                    </td>
                  </tr>
                ) : (
                  items.map((item, index) => (
                    <tr key={item.id}>
                      <td>{index + 1}</td>
                      <td>{formatDateId(item.departure_date)}</td>
                      <td className="factory-return-stock-strong">{item.customer_name}</td>
                      <td>{item.product_name}</td>
                      <td>{item.retur_ball || 0}</td>
                      <td>{Number(item.retur_kg || 0).toLocaleString('id-ID')}</td>
                      <td className="factory-return-stock-preview">
                        {formatRupiah(item.retur_amount)}
                      </td>
                      <td className="factory-return-stock-actions">
                        {status === 'pending' ? (
                          <button
                            type="button"
                            className="factory-return-stock-take"
                            onClick={() => handleMarkTaken(item)}
                            disabled={busyId === item.id}
                          >
                            {busyId === item.id ? 'Menyimpan...' : 'Sudah Diambil'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="factory-return-stock-restore"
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

export default FactoryReturnStock;
