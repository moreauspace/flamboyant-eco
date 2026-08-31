import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import SearchableSelect from './SearchableSelect';
import { overlayDismissProps } from '../utils/overlayDismiss';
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
  available_kg?: number;
  available_ball?: number;
  shipped_kg?: number;
  shipped_qty?: number;
  retur_amount: number;
  buy_price?: number;
  sell_price?: number;
  tanda_terima_at?: string | null;
  factory_return_taken_at?: string | null;
}

interface FactoryReturnGroup {
  key: string;
  customer_name: string;
  /** Rentang tanggal nota retur (YYYY-MM-DD) */
  date_from: string;
  date_to: string;
  note_count: number;
  product_names: string[];
  retur_ball: number;
  retur_kg: number;
  available_ball: number;
  available_kg: number;
  retur_amount: number;
  ids: number[];
  items: FactoryReturnItem[];
}

interface ShipLine {
  source_id: number;
  product_name: string;
  departure_date: string;
  available_kg: number;
  available_ball: number;
  weight: string;
  quantity: string;
  sell_price: string;
  selected: boolean;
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

const todayIso = () => new Date().toISOString().slice(0, 10);

const parseNum = (value: string) => {
  const cleaned = String(value || '').replace(/\./g, '').replace(',', '.');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
};

const formatDateRange = (from: string, to: string) => {
  if (!from && !to) return '-';
  if (from === to || !to) return formatDateId(from);
  return `${formatDateId(from)} – ${formatDateId(to)}`;
};

/** Satu baris per pabrik/customer — total stok retur dari semua nota */
const groupFactoryReturns = (items: FactoryReturnItem[]): FactoryReturnGroup[] => {
  const map = new Map<string, FactoryReturnGroup>();

  items.forEach((item) => {
    const dateKey = String(item.departure_date || '').slice(0, 10);
    const customer = String(item.customer_name || '').trim();
    const key = customer.toLowerCase();
    const availableKg = Number(item.available_kg != null ? item.available_kg : item.retur_kg) || 0;
    const availableBall = Number(item.available_ball != null ? item.available_ball : item.retur_ball) || 0;
    const existing = map.get(key);

    if (!existing) {
      map.set(key, {
        key,
        customer_name: customer,
        date_from: dateKey,
        date_to: dateKey,
        note_count: 1,
        product_names: item.product_name ? [item.product_name] : [],
        retur_ball: Number(item.retur_ball) || 0,
        retur_kg: Number(item.retur_kg) || 0,
        available_ball: availableBall,
        available_kg: availableKg,
        retur_amount: Number(item.retur_amount) || 0,
        ids: [item.id],
        items: [item],
      });
      return;
    }

    if (item.product_name && !existing.product_names.includes(item.product_name)) {
      existing.product_names.push(item.product_name);
    }
    if (dateKey && dateKey < existing.date_from) existing.date_from = dateKey;
    if (dateKey && dateKey > existing.date_to) existing.date_to = dateKey;
    existing.note_count += 1;
    existing.retur_ball += Number(item.retur_ball) || 0;
    existing.retur_kg += Number(item.retur_kg) || 0;
    existing.available_ball += availableBall;
    existing.available_kg += availableKg;
    existing.retur_amount += Number(item.retur_amount) || 0;
    existing.ids.push(item.id);
    existing.items.push(item);
  });

  return Array.from(map.values()).sort((a, b) =>
    a.customer_name.localeCompare(b.customer_name, 'id')
  );
};

const FactoryReturnStock: React.FC = () => {
  const [items, setItems] = useState<FactoryReturnItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [status, setStatus] = useState<ListStatus>('pending');
  const [shipGroup, setShipGroup] = useState<FactoryReturnGroup | null>(null);
  const [shipLines, setShipLines] = useState<ShipLine[]>([]);
  const [shipCustomer, setShipCustomer] = useState('');
  const [shipAccount, setShipAccount] = useState('');
  const [shipDate, setShipDate] = useState(todayIso());
  const [shipSaving, setShipSaving] = useState(false);
  const [customers, setCustomers] = useState<{ customer_name: string; address?: string }[]>([]);
  const [accounts, setAccounts] = useState<{ account_name: string }[]>([]);

  const groups = useMemo(() => groupFactoryReturns(items), [items]);

  const fetchItems = useCallback(async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/sales/factory-returns', {
        params: { status },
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

  useEffect(() => {
    axios.get('/api/sales/customers').then((res) => setCustomers(res.data.data || [])).catch(() => {});
    axios.get('/api/sales/payment-accounts').then((res) => setAccounts(res.data.data || [])).catch(() => {});
  }, []);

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
    const confirmed = window.confirm(
      `Tandai semua retur dari ${group.customer_name} sudah diambil?\n\n` +
        `Total: ${group.available_kg.toLocaleString('id-ID')} kg dari ${group.note_count} nota.\n` +
        `Data tetap tersimpan di Tanda Terima / Tagihan.`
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
    const confirmed = window.confirm(
      `Kembalikan semua retur ${group.customer_name} ke daftar belum diambil?\n\n` +
        `Total: ${group.retur_kg.toLocaleString('id-ID')} kg dari ${group.note_count} nota.\n` +
        `Jika pernah Kirim Langsung, barang keluar + tagihan terkait dibatalkan otomatis.`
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

  const openDirectShip = (group: FactoryReturnGroup) => {
    setShipGroup(group);
    setShipCustomer('');
    setShipAccount(accounts[0]?.account_name || '');
    setShipDate(todayIso());
    setShipLines(
      group.items.map((item) => {
        const availableKg = Number(item.available_kg != null ? item.available_kg : item.retur_kg) || 0;
        const availableBall = Number(item.available_ball != null ? item.available_ball : item.retur_ball) || 0;
        return {
          source_id: item.id,
          product_name: item.product_name,
          departure_date: String(item.departure_date || '').slice(0, 10),
          available_kg: availableKg,
          available_ball: availableBall,
          weight: String(availableKg),
          quantity: String(availableBall),
          sell_price: String(item.sell_price || 0),
          selected: availableKg > 0 || availableBall > 0,
        };
      })
    );
  };

  const closeDirectShip = () => {
    if (shipSaving) return;
    setShipGroup(null);
    setShipLines([]);
  };

  const updateShipLine = (index: number, field: keyof ShipLine, value: string | boolean) => {
    setShipLines((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const handleDirectShipSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shipGroup) return;
    if (!shipCustomer.trim()) {
      alert('Pilih pabrik/customer tujuan');
      return;
    }
    if (!shipAccount.trim()) {
      alert('Pilih akun pembayaran');
      return;
    }

    const selected = shipLines.filter((line) => line.selected);
    if (selected.length === 0) {
      alert('Centang minimal satu barang untuk dikirim');
      return;
    }

    const payloadItems = selected.map((line) => ({
      source_id: line.source_id,
      weight: parseNum(line.weight),
      quantity: Math.round(parseNum(line.quantity)),
      sell_price: parseNum(line.sell_price),
    }));

    for (const item of payloadItems) {
      const line = selected.find((l) => l.source_id === item.source_id)!;
      if (item.weight <= 0) {
        alert(`Berat kirim ${line.product_name} harus lebih dari 0`);
        return;
      }
      if (item.weight > line.available_kg + 0.0005) {
        alert(`Berat kirim ${line.product_name} melebihi sisa ${line.available_kg} kg`);
        return;
      }
      if (item.quantity > line.available_ball) {
        alert(`Karung kirim ${line.product_name} melebihi sisa ${line.available_ball}`);
        return;
      }
    }

    const customer = customers.find((c) => c.customer_name === shipCustomer);

    try {
      setShipSaving(true);
      await axios.post('/api/sales/factory-returns/direct-ship', {
        customer_name: shipCustomer,
        customer_address: customer?.address || '',
        account_name: shipAccount,
        departure_date: shipDate,
        items: payloadItems,
      });
      alert('Retur berhasil dikirim langsung. Stok gudang tidak berubah. Tagihan customer sudah dibuat.');
      setShipGroup(null);
      setShipLines([]);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal mengirim retur langsung'));
    } finally {
      setShipSaving(false);
    }
  };

  return (
    <div className="factory-return-stock-page">
      <div className="factory-return-stock-card">
        <div className="factory-return-stock-header">
          <div>
            <h1>Stok Retur Pabrik</h1>
            <p>
              Satu baris = total stok retur per pabrik/customer (gabungan semua nota).
              Bisa ditandai diambil ke gudang, atau <strong>Kirim Langsung</strong> ke pabrik lain tanpa masuk gudang.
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
                  <th>Customer / Pabrik</th>
                  <th>Nota</th>
                  <th>Periode Retur</th>
                  <th>Nama Barang</th>
                  <th>Karung</th>
                  <th>Kg Retur</th>
                  <th>Nilai Retur</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {groups.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="factory-return-stock-message">
                      {status === 'pending'
                        ? 'Tidak ada barang retur yang belum diambil'
                        : 'Belum ada barang retur yang ditandai sudah diambil'}
                    </td>
                  </tr>
                ) : (
                  groups.map((group, index) => (
                    <tr key={group.key}>
                      <td>{index + 1}</td>
                      <td className="factory-return-stock-strong">{group.customer_name}</td>
                      <td className="factory-return-stock-note-count">{group.note_count}</td>
                      <td>{formatDateRange(group.date_from, group.date_to)}</td>
                      <td>
                        <ul className="factory-return-stock-products">
                          {group.product_names.map((name) => (
                            <li key={name}>{name}</li>
                          ))}
                        </ul>
                      </td>
                      <td>
                        {status === 'pending' ? group.available_ball || 0 : group.retur_ball || 0}
                      </td>
                      <td>
                        {Number(
                          status === 'pending' ? group.available_kg || 0 : group.retur_kg || 0
                        ).toLocaleString('id-ID')}
                      </td>
                      <td className="factory-return-stock-preview">
                        {formatRupiah(group.retur_amount)}
                      </td>
                      <td className="factory-return-stock-actions">
                        {status === 'pending' ? (
                          <>
                            <button
                              type="button"
                              className="factory-return-stock-ship"
                              onClick={() => openDirectShip(group)}
                              disabled={busyKey === group.key}
                            >
                              Kirim Langsung
                            </button>
                            <button
                              type="button"
                              className="factory-return-stock-take"
                              onClick={() => handleMarkTaken(group)}
                              disabled={busyKey === group.key}
                            >
                              {busyKey === group.key ? 'Menyimpan...' : 'Sudah Diambil'}
                            </button>
                          </>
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

      {shipGroup && (
        <div className="factory-return-ship-overlay" {...overlayDismissProps(closeDirectShip)}>
          <div
            className="factory-return-ship-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="factory-return-ship-modal-header">
              <div>
                <h2>Kirim Langsung ke Pabrik Lain</h2>
                <p>
                  Dari retur <strong>{shipGroup.customer_name}</strong>
                  {' '}({shipGroup.note_count} nota, total{' '}
                  {shipGroup.available_kg.toLocaleString('id-ID')} kg). Stok gudang tidak berubah.
                </p>
              </div>
              <button type="button" className="factory-return-ship-close" onClick={closeDirectShip}>
                ×
              </button>
            </div>

            <form onSubmit={handleDirectShipSubmit}>
              <div className="factory-return-ship-grid">
                <label>
                  Pabrik / Customer Tujuan *
                  <SearchableSelect
                    options={customers.map((c) => ({ value: c.customer_name, label: c.customer_name }))}
                    value={shipCustomer}
                    onChange={setShipCustomer}
                    placeholder="Pilih customer"
                    searchPlaceholder="Cari customer…"
                  />
                </label>
                <label>
                  Akun Pembayaran *
                  <select
                    value={shipAccount}
                    onChange={(e) => setShipAccount(e.target.value)}
                    required
                  >
                    <option value="">Pilih akun</option>
                    {accounts.map((a) => (
                      <option key={a.account_name} value={a.account_name}>
                        {a.account_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Tanggal Kirim *
                  <input
                    type="date"
                    value={shipDate}
                    onChange={(e) => setShipDate(e.target.value)}
                    required
                  />
                </label>
              </div>

              <div className="factory-return-ship-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th></th>
                      <th>Tanggal Nota</th>
                      <th>Barang</th>
                      <th>Sisa Kg</th>
                      <th>Kirim Kg</th>
                      <th>Sisa Karung</th>
                      <th>Kirim Karung</th>
                      <th>Harga/kg</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shipLines.map((line, index) => (
                      <tr key={line.source_id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={line.selected}
                            onChange={(e) => updateShipLine(index, 'selected', e.target.checked)}
                          />
                        </td>
                        <td>{formatDateId(line.departure_date)}</td>
                        <td>{line.product_name}</td>
                        <td>{line.available_kg.toLocaleString('id-ID')}</td>
                        <td>
                          <input
                            type="text"
                            value={line.weight}
                            disabled={!line.selected}
                            onChange={(e) => updateShipLine(index, 'weight', e.target.value)}
                          />
                        </td>
                        <td>{line.available_ball}</td>
                        <td>
                          <input
                            type="text"
                            value={line.quantity}
                            disabled={!line.selected}
                            onChange={(e) => updateShipLine(index, 'quantity', e.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            value={line.sell_price}
                            disabled={!line.selected}
                            onChange={(e) => updateShipLine(index, 'sell_price', e.target.value)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="factory-return-ship-actions">
                <button type="button" className="factory-return-ship-cancel" onClick={closeDirectShip}>
                  Batal
                </button>
                <button type="submit" className="factory-return-ship-submit" disabled={shipSaving}>
                  {shipSaving ? 'Mengirim...' : 'Kirim & Buat Tagihan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default FactoryReturnStock;
