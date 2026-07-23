import React, { useCallback, useEffect, useMemo, useState } from 'react';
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

interface FactoryReturnGroup {
  key: string;
  customer_name: string;
  departure_date: string;
  product_names: string[];
  retur_ball: number;
  retur_kg: number;
  retur_amount: number;
  ids: number[];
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

const groupFactoryReturns = (items: FactoryReturnItem[]): FactoryReturnGroup[] => {
  const map = new Map<string, FactoryReturnGroup>();

  items.forEach((item) => {
    const dateKey = String(item.departure_date || '').slice(0, 10);
    const customer = String(item.customer_name || '').trim();
    const key = `${dateKey}||${customer.toLowerCase()}`;
    const existing = map.get(key);

    if (!existing) {
      map.set(key, {
        key,
        customer_name: customer,
        departure_date: dateKey,
        product_names: [item.product_name],
        retur_ball: Number(item.retur_ball) || 0,
        retur_kg: Number(item.retur_kg) || 0,
        retur_amount: Number(item.retur_amount) || 0,
        ids: [item.id],
      });
      return;
    }

    if (item.product_name && !existing.product_names.includes(item.product_name)) {
      existing.product_names.push(item.product_name);
    }
    existing.retur_ball += Number(item.retur_ball) || 0;
    existing.retur_kg += Number(item.retur_kg) || 0;
    existing.retur_amount += Number(item.retur_amount) || 0;
    existing.ids.push(item.id);
  });

  return Array.from(map.values());
};

const FactoryReturnStock: React.FC = () => {
  const [items, setItems] = useState<FactoryReturnItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [status, setStatus] = useState<ListStatus>('pending');

  const groups = useMemo(() => groupFactoryReturns(items), [items]);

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

  const updateGroupStatus = async (
    group: FactoryReturnGroup,
    action: 'taken' | 'restore'
  ) => {
    const endpoint =
      action === 'taken'
        ? (id: number) => `/api/sales/factory-returns/${id}/taken`
        : (id: number) => `/api/sales/factory-returns/${id}/restore`;

    const results = await Promise.allSettled(
      group.ids.map((id) => axios.put(endpoint(id)))
    );
    const failed = results.filter((result) => result.status === 'rejected');
    if (failed.length > 0) {
      throw (failed[0] as PromiseRejectedResult).reason;
    }
  };

  const handleMarkTaken = async (group: FactoryReturnGroup) => {
    const itemLabel =
      group.product_names.length > 1
        ? `${group.product_names.length} barang`
        : group.product_names[0] || 'barang';
    const confirmed = window.confirm(
      `Tandai retur ${itemLabel} dari ${group.customer_name} (${formatDateId(group.departure_date)}) sudah diambil?\n\nSemua barang pada nota yang sama akan ditandai sekaligus. Data tetap tersimpan di Tanda Terima / Tagihan.`
    );
    if (!confirmed) return;

    try {
      setBusyKey(group.key);
      await updateGroupStatus(group, 'taken');
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menandai retur sudah diambil'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRestore = async (group: FactoryReturnGroup) => {
    const itemLabel =
      group.product_names.length > 1
        ? `${group.product_names.length} barang`
        : group.product_names[0] || 'barang';
    const confirmed = window.confirm(
      `Kembalikan retur ${itemLabel} dari ${group.customer_name} (${formatDateId(group.departure_date)}) ke daftar belum diambil?`
    );
    if (!confirmed) return;

    try {
      setBusyKey(group.key);
      await updateGroupStatus(group, 'restore');
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal mengembalikan data ke daftar'));
    } finally {
      setBusyKey(null);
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
              Satu baris = satu customer dan tanggal nota yang sama.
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
                {groups.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="factory-return-stock-message">
                      {status === 'pending'
                        ? 'Tidak ada barang retur yang belum diambil'
                        : 'Belum ada barang retur yang ditandai sudah diambil'}
                    </td>
                  </tr>
                ) : (
                  groups.map((group, index) => (
                    <tr key={group.key}>
                      <td>{index + 1}</td>
                      <td>{formatDateId(group.departure_date)}</td>
                      <td className="factory-return-stock-strong">{group.customer_name}</td>
                      <td>
                        <ul className="factory-return-stock-products">
                          {group.product_names.map((name) => (
                            <li key={name}>{name}</li>
                          ))}
                        </ul>
                      </td>
                      <td>{group.retur_ball || 0}</td>
                      <td>{Number(group.retur_kg || 0).toLocaleString('id-ID')}</td>
                      <td className="factory-return-stock-preview">
                        {formatRupiah(group.retur_amount)}
                      </td>
                      <td className="factory-return-stock-actions">
                        {status === 'pending' ? (
                          <button
                            type="button"
                            className="factory-return-stock-take"
                            onClick={() => handleMarkTaken(group)}
                            disabled={busyKey === group.key}
                          >
                            {busyKey === group.key ? 'Menyimpan...' : 'Sudah Diambil'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="factory-return-stock-restore"
                            onClick={() => handleRestore(group)}
                            disabled={busyKey === group.key}
                          >
                            {busyKey === group.key ? 'Menyimpan...' : 'Kembalikan'}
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
