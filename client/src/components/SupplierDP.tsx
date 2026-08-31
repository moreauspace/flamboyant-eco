import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { formatDateDisplayId } from '../utils/dateUtils';
import SearchableSelect from './SearchableSelect';
import './SupplierDP.css';

interface SupplierMaster {
  id: number;
  supplier_name: string;
  supplier_code?: string | null;
  address?: string | null;
}

interface GelondongSupplier {
  id: number;
  name: string;
  address?: string | null;
}

interface JasaGiling {
  id: number;
  name: string;
  address?: string | null;
}

interface SupplierDPRecord {
  id: number;
  supplier_name: string;
  amount: number;
  payment_date: string;
  notes?: string | null;
  status?: string;
  created_by_name?: string;
}

interface SupplierDPSummary {
  supplier_name: string;
  total_credited: number;
  total_used: number;
  remaining: number;
  status: string;
  keterangan: string;
  payment_count: number;
}

const formatSupplierLabel = (
  supplier: {
    supplier_name?: string;
    name?: string;
    supplier_code?: string | null;
    address?: string | null;
  } | null | undefined,
): string => {
  if (!supplier) return 'Supplier';
  const name = String(supplier.supplier_name || supplier.name || '').trim();
  const code = String(supplier.supplier_code || '').trim();
  const address = String(supplier.address || '').trim();
  const base = code ? `${name} [${code}]` : name;
  if (base && address) return `${base} — ${address}`;
  return base || address || 'Supplier';
};

const getDpKeterangan = (record: SupplierDPRecord) => {
  if (record.status === 'lunas') {
    return 'Lunas';
  }
  return record.notes || '-';
};

const initialForm = {
  supplier_name: '',
  amount: '',
  payment_date: '',
  notes: ''
};

const formatIntegerRupiahInput = (raw: string): string => {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  const trimmed = digits.replace(/^0+(?=\d)/, '');
  const core = trimmed || '0';
  return core.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const parseMoneyDisplayToNumber = (value: string): number => {
  const digits = value.replace(/\D/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
};

const SupplierDP: React.FC = () => {
  const [records, setRecords] = useState<SupplierDPRecord[]>([]);
  const [summary, setSummary] = useState<SupplierDPSummary[]>([]);
  const [supplierMasterList, setSupplierMasterList] = useState<SupplierMaster[]>([]);
  const [gelondongSuppliers, setGelondongSuppliers] = useState<GelondongSupplier[]>([]);
  const [jasaGilingList, setJasaGilingList] = useState<JasaGiling[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState(initialForm);

  const fetchData = async () => {
    try {
      const [dpResponse, supplierResponse, gelondongResponse, jasaResponse] = await Promise.all([
        axios.get('/api/purchasing/supplier-dp'),
        axios.get('/api/purchasing/suppliers'),
        axios.get('/api/purchasing/gelondong-suppliers').catch(() => ({ data: { data: [] } })),
        axios.get('/api/purchasing/jasa-giling').catch(() => ({ data: { data: [] } })),
      ]);
      setRecords(dpResponse.data.data || []);
      setSummary((dpResponse.data.summary || []).filter((item: SupplierDPSummary) => item.status !== 'lunas'));
      setSupplierMasterList(supplierResponse.data.data || []);
      setGelondongSuppliers(gelondongResponse.data.data || []);
      setJasaGilingList(jasaResponse.data.data || []);
    } catch (error) {
      console.error('Error fetching supplier DP:', error);
      alert('Error mengambil data DP supplier');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const dpSupplierOptions = [
    ...supplierMasterList.map((supplier) => ({
      key: `s-${supplier.id}`,
      supplier_name: supplier.supplier_name,
      label: formatSupplierLabel(supplier),
    })),
    ...gelondongSuppliers.map((supplier) => ({
      key: `g-${supplier.id}`,
      supplier_name: String(supplier.name || '').trim(),
      label: `${formatSupplierLabel({
        supplier_name: supplier.name,
        address: supplier.address,
      })} (Gelondong)`,
    })),
    ...jasaGilingList.map((jasa) => ({
      key: `j-${jasa.id}`,
      supplier_name: String(jasa.name || '').trim(),
      label: `${formatSupplierLabel({
        supplier_name: jasa.name,
        address: jasa.address,
      })} (Jasa Giling)`,
    })),
  ].filter((option) => option.supplier_name);

  const getSupplierDisplayName = (supplierName: string) => {
    const master = supplierMasterList.find((s) => s.supplier_name === supplierName);
    if (master) return formatSupplierLabel(master);
    const gelondong = gelondongSuppliers.find(
      (s) => String(s.name || '').trim() === String(supplierName || '').trim()
    );
    if (gelondong) {
      return `${formatSupplierLabel({
        supplier_name: gelondong.name,
        address: gelondong.address,
      })} (Gelondong)`;
    }
    const jasa = jasaGilingList.find(
      (s) => String(s.name || '').trim() === String(supplierName || '').trim()
    );
    if (jasa) {
      return `${formatSupplierLabel({
        supplier_name: jasa.name,
        address: jasa.address,
      })} (Jasa Giling)`;
    }
    return formatSupplierLabel({ supplier_name: supplierName });
  };

  const resetForm = () => {
    setFormData(initialForm);
    setEditingId(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseMoneyDisplayToNumber(formData.amount);
    if (amount <= 0) {
      alert('Jumlah DP harus lebih dari 0');
      return;
    }

    try {
      const payload = {
        supplier_name: formData.supplier_name,
        amount,
        payment_date: formData.payment_date,
        notes: formData.notes
      };

      if (editingId) {
        await axios.put(`/api/purchasing/supplier-dp/${editingId}`, payload);
      } else {
        await axios.post('/api/purchasing/supplier-dp', payload);
      }
      await fetchData();
      resetForm();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menyimpan DP supplier');
    }
  };

  const handleEdit = (record: SupplierDPRecord) => {
    setEditingId(record.id);
    setFormData({
      supplier_name: record.supplier_name,
      amount: formatIntegerRupiahInput(String(Math.round(record.amount))),
      payment_date: record.payment_date,
      notes: record.notes || ''
    });
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus catatan DP ini?')) return;
    try {
      await axios.delete(`/api/purchasing/supplier-dp/${id}`);
      await fetchData();
      if (editingId === id) {
        resetForm();
      }
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menghapus DP supplier');
    }
  };

  return (
    <div className="supplier-dp-page">
      <h1>DP Supplier</h1>
      <p className="supplier-dp-hint">
        Satu tempat untuk DP supplier biasa, supplier gelondong, dan jasa giling.
      </p>

      <div className="supplier-dp-form-card">
        <h2>{editingId ? 'Update DP Supplier' : 'Catat DP Supplier'}</h2>
        <form onSubmit={handleSubmit}>
          <div className="supplier-dp-form-grid">
            <div className="form-group">
              <label>Nama *</label>
              <SearchableSelect
                value={
                  dpSupplierOptions.find((s) => s.supplier_name === formData.supplier_name)?.key || ''
                }
                onChange={(value) => {
                  const selected = dpSupplierOptions.find((s) => s.key === String(value));
                  setFormData({
                    ...formData,
                    supplier_name: selected?.supplier_name || value,
                  });
                }}
                required
                placeholder="Pilih supplier atau jasa giling"
                searchPlaceholder="Cari supplier…"
                options={dpSupplierOptions.map((supplier) => ({
                  value: supplier.key,
                  label: supplier.label,
                }))}
              />
            </div>
            <div className="form-group">
              <label>Tanggal DP *</label>
              <input
                type="date"
                value={formData.payment_date}
                onChange={(e) => setFormData({ ...formData, payment_date: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label>Jumlah DP *</label>
              <input
                type="text"
                inputMode="numeric"
                value={formData.amount}
                onChange={(e) => setFormData({ ...formData, amount: formatIntegerRupiahInput(e.target.value) })}
                placeholder="0"
                required
              />
            </div>
          </div>
          <div className="form-group">
            <label>Keterangan</label>
            <textarea
              rows={3}
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder="Catatan tambahan (opsional)"
            />
          </div>
          <div className="supplier-dp-form-actions">
            <button type="submit" className="btn-save">
              {editingId ? 'Update' : 'Simpan'}
            </button>
            {editingId && (
              <button type="button" className="btn-cancel" onClick={resetForm}>
                Batal
              </button>
            )}
          </div>
        </form>
      </div>

      {summary.length > 0 && (
        <div className="supplier-dp-summary-card">
          <h2>Ringkasan DP per Supplier</h2>
          <table>
            <thead>
              <tr>
                <th>No</th>
                <th>Nama Supplier</th>
                <th>Total DP Diberikan</th>
                <th>DP Terpakai (Nota Berikutnya)</th>
                <th>Sisa DP Terbaru</th>
                <th>Keterangan</th>
                <th>Jumlah Pembayaran</th>
              </tr>
            </thead>
            <tbody>
              {summary.map((item, index) => (
                <tr key={item.supplier_name}>
                  <td>{index + 1}</td>
                  <td>{getSupplierDisplayName(item.supplier_name)}</td>
                  <td>Rp {item.total_credited.toLocaleString('id-ID')}</td>
                  <td>Rp {item.total_used.toLocaleString('id-ID')}</td>
                  <td className="amount-cell">Rp {item.remaining.toLocaleString('id-ID')}</td>
                  <td>{item.keterangan}</td>
                  <td>{item.payment_count}x</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="supplier-dp-table-card">
        <h2>Riwayat DP Supplier</h2>
        {loading ? (
          <p>Memuat data...</p>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Nama Supplier</th>
                  <th>Jumlah DP</th>
                  <th>Tanggal DP</th>
                  <th>Keterangan</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {records.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="empty-state">Belum ada catatan DP supplier</td>
                  </tr>
                ) : (
                  records.map((record, index) => (
                    <tr key={record.id}>
                      <td>{index + 1}</td>
                      <td>{getSupplierDisplayName(record.supplier_name)}</td>
                      <td className="amount-cell">Rp {record.amount.toLocaleString('id-ID')}</td>
                      <td>{formatDateDisplayId(record.payment_date)}</td>
                      <td className={record.status === 'lunas' ? 'status-lunas' : ''}>
                        {getDpKeterangan(record)}
                      </td>
                      <td>
                        <button className="btn-edit" onClick={() => handleEdit(record)}>Edit</button>
                        <button className="btn-delete" onClick={() => handleDelete(record.id)}>Hapus</button>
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

export default SupplierDP;
