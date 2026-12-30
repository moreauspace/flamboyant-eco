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
  party_kind?: string | null;
  supplier_code?: string | null;
}

interface SupplierDPSummary {
  supplier_name: string;
  total_credited: number;
  total_used: number;
  remaining: number;
  status: string;
  keterangan: string;
  payment_count: number;
  party_kind?: string | null;
  supplier_code?: string | null;
}

type DpPartyKind = 'supplier' | 'gelondong' | 'jasa';

interface DpSupplierOption {
  key: string;
  supplier_name: string;
  party_kind: DpPartyKind;
  supplier_code: string;
  label: string;
}

const normalizeCode = (value?: string | null) => String(value || '').trim().toUpperCase();

const normalizePartyKind = (value?: string | null): DpPartyKind => {
  const kind = String(value || '').trim().toLowerCase();
  if (kind === 'gelondong' || kind === 'jasa') return kind;
  return 'supplier';
};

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
  party_key: '',
  supplier_name: '',
  party_kind: 'supplier' as DpPartyKind,
  supplier_code: '',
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

  const fetchData = async (showError = true) => {
    try {
      const [dpResponse, supplierResponse, gelondongResponse, jasaResponse] = await Promise.all([
        axios.get('/api/purchasing/supplier-dp'),
        axios.get('/api/purchasing/suppliers'),
        axios.get('/api/purchasing/gelondong-suppliers').catch(() => ({ data: { data: [] } })),
        axios.get('/api/purchasing/jasa-giling').catch(() => ({ data: { data: [] } })),
      ]);
      const nextRecords = dpResponse.data.data || [];
      setRecords(nextRecords);
      setSummary((dpResponse.data.summary || []).filter((item: SupplierDPSummary) => item.status !== 'lunas'));
      setSupplierMasterList(supplierResponse.data.data || []);
      setGelondongSuppliers(gelondongResponse.data.data || []);
      setJasaGilingList(jasaResponse.data.data || []);
      return nextRecords as SupplierDPRecord[];
    } catch (error) {
      console.error('Error fetching supplier DP:', error);
      if (showError) alert('Error mengambil data DP supplier');
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const dpSupplierOptions: DpSupplierOption[] = [
    ...supplierMasterList.map((supplier) => ({
      key: `s-${supplier.id}`,
      supplier_name: supplier.supplier_name,
      party_kind: 'supplier' as const,
      supplier_code: normalizeCode(supplier.supplier_code),
      label: formatSupplierLabel(supplier),
    })),
    ...gelondongSuppliers.map((supplier) => ({
      key: `g-${supplier.id}`,
      supplier_name: String(supplier.name || '').trim(),
      party_kind: 'gelondong' as const,
      supplier_code: '',
      label: `${formatSupplierLabel({
        supplier_name: supplier.name,
        address: supplier.address,
      })} (Gelondong)`,
    })),
    ...jasaGilingList.map((jasa) => ({
      key: `j-${jasa.id}`,
      supplier_name: String(jasa.name || '').trim(),
      party_kind: 'jasa' as const,
      supplier_code: '',
      label: `${formatSupplierLabel({
        supplier_name: jasa.name,
        address: jasa.address,
      })} (Jasa Giling)`,
    })),
  ].filter((option) => option.supplier_name);

  const matchDpOption = (party: {
    supplier_name?: string | null;
    party_kind?: string | null;
    supplier_code?: string | null;
  }) => {
    const name = String(party.supplier_name || '').trim();
    const kind = normalizePartyKind(party.party_kind);
    const code = normalizeCode(party.supplier_code);
    const sameKindName = dpSupplierOptions.filter(
      (option) => option.party_kind === kind && option.supplier_name === name
    );
    if (kind === 'supplier' && code) {
      return sameKindName.find((option) => option.supplier_code === code) || null;
    }
    if (sameKindName.length === 1) return sameKindName[0];
    return null;
  };

  const getSupplierDisplayName = (party: {
    supplier_name?: string | null;
    party_kind?: string | null;
    supplier_code?: string | null;
  }) => {
    const matched = matchDpOption(party);
    if (matched) return matched.label;
    const name = String(party.supplier_name || '').trim();
    const code = normalizeCode(party.supplier_code);
    const kind = normalizePartyKind(party.party_kind);
    const base = formatSupplierLabel({ supplier_name: name, supplier_code: code });
    if (kind === 'gelondong') return `${base} (Gelondong)`;
    if (kind === 'jasa') return `${base} (Jasa Giling)`;
    return base;
  };

  const selectedPartyKey = () => {
    if (formData.party_key) return formData.party_key;
    return matchDpOption(formData)?.key || '';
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
    if (!formData.supplier_name.trim()) {
      alert('Nama supplier wajib diisi');
      return;
    }

    const payload = {
      supplier_name: formData.supplier_name,
      party_kind: formData.party_kind,
      supplier_code: formData.party_kind === 'supplier' ? formData.supplier_code : '',
      amount,
      payment_date: formData.payment_date,
      notes: formData.notes
    };
    const knownIds = new Set(records.map((record) => record.id));

    const saveLanded = async () => {
      const latest = await fetchData(false);
      if (!latest) return false;
      if (editingId) {
        return latest.some((record) =>
          record.id === editingId &&
          record.supplier_name === payload.supplier_name &&
          Number(record.amount) === Number(payload.amount) &&
          String(record.payment_date).slice(0, 10) === payload.payment_date
        );
      }
      return latest.some((record) =>
        !knownIds.has(record.id) &&
        record.supplier_name === payload.supplier_name &&
        Number(record.amount) === Number(payload.amount) &&
        String(record.payment_date).slice(0, 10) === payload.payment_date
      );
    };

    try {
      if (editingId) {
        await axios.put(`/api/purchasing/supplier-dp/${editingId}`, payload, { timeout: 60000 });
      } else {
        await axios.post('/api/purchasing/supplier-dp', payload, { timeout: 60000 });
      }
    } catch (error: any) {
      const recovered = await saveLanded();
      if (!recovered) {
        alert(error.response?.data?.error || 'Error menyimpan DP supplier');
        return;
      }
    }

    const reloaded = await fetchData();
    if (reloaded) resetForm();
  };

  const handleEdit = (record: SupplierDPRecord) => {
    const matched = matchDpOption(record);
    setEditingId(record.id);
    setFormData({
      party_key: matched?.key || '',
      supplier_name: record.supplier_name,
      party_kind: normalizePartyKind(record.party_kind),
      supplier_code: normalizeCode(record.supplier_code || matched?.supplier_code),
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
                value={selectedPartyKey()}
                onChange={(value) => {
                  const selected = dpSupplierOptions.find((s) => s.key === String(value));
                  setFormData({
                    ...formData,
                    party_key: selected?.key || '',
                    supplier_name: selected?.supplier_name || value,
                    party_kind: selected?.party_kind || 'supplier',
                    supplier_code: selected?.supplier_code || '',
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
                <tr key={`${item.party_kind || 'supplier'}::${item.supplier_code || ''}::${item.supplier_name}`}>
                  <td>{index + 1}</td>
                  <td>{getSupplierDisplayName(item)}</td>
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
                      <td>{getSupplierDisplayName(record)}</td>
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
