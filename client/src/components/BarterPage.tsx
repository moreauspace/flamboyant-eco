import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import SearchableSelect from './SearchableSelect';
import { formatDateDisplayId } from '../utils/dateUtils';
import { printHtmlDocument } from '../utils/exportDocumentImage';
import { overlayDismissProps } from '../utils/overlayDismiss';
import { buildBarterHtml } from '../utils/barterHtml';
import './BarterPage.css';

interface CustomerMaster {
  id: number;
  customer_name: string;
  address?: string | null;
}

interface PaymentAccount {
  id: number;
  account_name: string;
}

interface ProductType {
  id: number;
  name: string;
}

interface BarterLine {
  product_name: string;
  weight: string;
  quantity: string;
  price: string;
}

interface BarterListItem {
  id: number;
  barter_code: string;
  customer_name: string;
  barter_date: string;
  account_name: string;
  total_nilai_keluar: number;
  total_nilai_masuk: number;
  selisih: number;
  settlement_direction: string;
  notes?: string | null;
  created_by_name?: string;
}

interface BarterDetail extends BarterListItem {
  customer_address?: string;
  items: Array<{
    id: number;
    direction: 'out' | 'in';
    product_name: string;
    weight: number;
    quantity: number;
    price: number;
    line_total: number;
  }>;
}

const emptyLine = (): BarterLine => ({
  product_name: '',
  weight: '',
  quantity: '',
  price: '',
});

const formatMoney = (n: number) =>
  new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Math.round(n || 0));

const formatMoneyInput = (raw: string): string => {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  const trimmed = digits.replace(/^0+(?=\d)/, '') || '0';
  return trimmed.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const parseMoney = (value: string): number => {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
};

const parseQty = (value: string): number => {
  const n = Number(String(value || '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

const settlementLabel = (direction: string, selisih: number) => {
  if (direction === 'customer_pays' || selisih > 0) return 'Customer bayar selisih';
  if (direction === 'we_pay' || selisih < 0) return 'Kami bayar selisih';
  return 'Seimbang (tanpa transfer)';
};

const BarterPage: React.FC = () => {
  const navigate = useNavigate();
  const [customers, setCustomers] = useState<CustomerMaster[]>([]);
  const [accounts, setAccounts] = useState<PaymentAccount[]>([]);
  const [products, setProducts] = useState<ProductType[]>([]);
  const [list, setList] = useState<BarterListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<BarterDetail | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [barterDate, setBarterDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [accountName, setAccountName] = useState('');
  const [notes, setNotes] = useState('');
  const [itemsOut, setItemsOut] = useState<BarterLine[]>([emptyLine()]);
  const [itemsIn, setItemsIn] = useState<BarterLine[]>([emptyLine()]);

  const customerOptions = useMemo(
    () => customers.map((c) => ({ value: c.customer_name, label: c.customer_name })),
    [customers]
  );
  const accountOptions = useMemo(
    () => accounts.map((a) => ({ value: a.account_name, label: a.account_name })),
    [accounts]
  );

  const calcLineTotal = (line: BarterLine) => parseQty(line.weight) * parseMoney(line.price);
  const totalOut = itemsOut.reduce((s, l) => s + calcLineTotal(l), 0);
  const totalIn = itemsIn.reduce((s, l) => s + calcLineTotal(l), 0);
  const selisih = Math.round((totalOut - totalIn) * 1000) / 1000;

  const fetchAll = async () => {
    try {
      const [cRes, aRes, pRes, bRes] = await Promise.all([
        axios.get('/api/sales/customers'),
        axios.get('/api/sales/payment-accounts'),
        axios.get('/api/sales/product-types'),
        axios.get('/api/sales/barter'),
      ]);
      setCustomers(cRes.data.data || []);
      setAccounts(aRes.data.data || []);
      setProducts(pRes.data.data || []);
      setList(bRes.data.data || []);
    } catch (err) {
      console.error(err);
      alert('Gagal memuat data barter');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const onSelectCustomer = (name: string) => {
    setCustomerName(name);
    const found = customers.find((c) => c.customer_name === name);
    setCustomerAddress(found?.address || '');
  };

  const updateLine = (
    side: 'out' | 'in',
    index: number,
    patch: Partial<BarterLine>
  ) => {
    const setter = side === 'out' ? setItemsOut : setItemsIn;
    setter((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const addLine = (side: 'out' | 'in') => {
    const setter = side === 'out' ? setItemsOut : setItemsIn;
    setter((prev) => [...prev, emptyLine()]);
  };

  const removeLine = (side: 'out' | 'in', index: number) => {
    const setter = side === 'out' ? setItemsOut : setItemsIn;
    setter((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  };

  const resetForm = () => {
    setCustomerName('');
    setCustomerAddress('');
    setBarterDate(new Date().toISOString().slice(0, 10));
    setAccountName('');
    setNotes('');
    setItemsOut([emptyLine()]);
    setItemsIn([emptyLine()]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName || !barterDate || !accountName) {
      alert('Customer, tanggal, dan akun pembayaran wajib diisi');
      return;
    }
    const outPayload = itemsOut
      .filter((l) => l.product_name.trim())
      .map((l) => ({
        product_name: l.product_name.trim(),
        weight: parseQty(l.weight),
        quantity: Math.round(parseQty(l.quantity)),
        price: parseMoney(l.price),
        line_total: calcLineTotal(l),
      }));
    const inPayload = itemsIn
      .filter((l) => l.product_name.trim())
      .map((l) => ({
        product_name: l.product_name.trim(),
        weight: parseQty(l.weight),
        quantity: Math.round(parseQty(l.quantity)),
        price: parseMoney(l.price),
        line_total: calcLineTotal(l),
      }));

    if (outPayload.length === 0 || inPayload.length === 0) {
      alert('Isi minimal 1 barang keluar dan 1 barang masuk');
      return;
    }
    if (outPayload.some((l) => l.weight <= 0) || inPayload.some((l) => l.weight <= 0)) {
      alert('Berat setiap baris harus lebih dari 0');
      return;
    }

    setSaving(true);
    try {
      await axios.post('/api/sales/barter', {
        customer_name: customerName,
        customer_address: customerAddress,
        barter_date: barterDate,
        account_name: accountName,
        notes,
        items_out: outPayload,
        items_in: inPayload,
      });
      alert('Barter berhasil dicatat');
      resetForm();
      await fetchAll();
    } catch (err: any) {
      console.error(err);
      alert(err?.response?.data?.error || 'Gagal menyimpan barter');
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: number) => {
    try {
      const res = await axios.get(`/api/sales/barter/${id}`);
      setDetail(res.data.data);
    } catch (err: any) {
      console.error(err);
      alert(err?.response?.data?.error || 'Gagal memuat detail');
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Hapus barter ini? Stok akan dikembalikan.')) return;
    try {
      await axios.delete(`/api/sales/barter/${id}`);
      if (detail?.id === id) setDetail(null);
      await fetchAll();
    } catch (err: any) {
      console.error(err);
      alert(err?.response?.data?.error || 'Gagal menghapus barter');
    }
  };

  const handlePrint = async () => {
    if (!detail) return;
    const html = buildBarterHtml({
      barter_code: detail.barter_code,
      customer_name: detail.customer_name,
      customer_address: detail.customer_address || '',
      barter_date: detail.barter_date,
      account_name: detail.account_name,
      notes: detail.notes || '',
      total_nilai_keluar: detail.total_nilai_keluar,
      total_nilai_masuk: detail.total_nilai_masuk,
      selisih: detail.selisih,
      settlement_direction: detail.settlement_direction,
      items_out: detail.items.filter((i) => i.direction === 'out'),
      items_in: detail.items.filter((i) => i.direction === 'in'),
    });
    await printHtmlDocument(html);
  };

  const renderLines = (side: 'out' | 'in', rows: BarterLine[]) => (
    <div className="barter-lines">
      <div className="barter-lines-head">
        <h3>{side === 'out' ? 'Barang Keluar (ke customer)' : 'Barang Masuk (dari customer)'}</h3>
        <button type="button" className="btn-add-line" onClick={() => addLine(side)}>
          + Tambah baris
        </button>
      </div>
      <div className="barter-lines-table">
        <div className="barter-line-row barter-line-header">
          <span>Nama barang</span>
          <span>Berat (kg)</span>
          <span>Qty</span>
          <span>Harga</span>
          <span>Jumlah</span>
          <span />
        </div>
        {rows.map((row, idx) => (
          <div className="barter-line-row" key={`${side}-${idx}`}>
            <input
              list="barter-product-list"
              value={row.product_name}
              onChange={(e) => updateLine(side, idx, { product_name: e.target.value })}
              placeholder="Nama barang"
            />
            <input
              value={row.weight}
              onChange={(e) => updateLine(side, idx, { weight: e.target.value.replace(/[^\d.,]/g, '') })}
              placeholder="0"
            />
            <input
              value={row.quantity}
              onChange={(e) => updateLine(side, idx, { quantity: e.target.value.replace(/\D/g, '') })}
              placeholder="0"
            />
            <input
              value={row.price}
              onChange={(e) => updateLine(side, idx, { price: formatMoneyInput(e.target.value) })}
              placeholder="0"
            />
            <span className="barter-line-total">{formatMoney(calcLineTotal(row))}</span>
            <button type="button" className="btn-remove-line" onClick={() => removeLine(side, idx)}>
              ×
            </button>
          </div>
        ))}
      </div>
    </div>
  );

  if (loading) return <div className="barter-page">Memuat...</div>;

  return (
    <div className="barter-page">
      <button type="button" className="btn-back-barter" onClick={() => navigate('/sales')}>
        ← Kembali ke Stok Keluar
      </button>
      <h1>Kirim Barang Untuk Barter</h1>
      <p className="barter-intro">
        Tukar barang dengan customer. Selisih nilai otomatis masuk Tagihan Customer (jika customer
        bayar) atau Tagihan Supplier atas nama customer (jika kami bayar).
      </p>

      <form className="barter-form-card" onSubmit={handleSubmit}>
        <datalist id="barter-product-list">
          {products.map((p) => (
            <option key={p.id} value={p.name} />
          ))}
        </datalist>
        <div className="barter-form-grid">
          <div className="form-group">
            <label>Customer</label>
            <SearchableSelect
              options={customerOptions}
              value={customerName}
              onChange={onSelectCustomer}
              placeholder="Pilih customer"
            />
          </div>
          <div className="form-group">
            <label>Tanggal</label>
            <input type="date" value={barterDate} onChange={(e) => setBarterDate(e.target.value)} required />
          </div>
          <div className="form-group">
            <label>Akun pembayaran</label>
            <SearchableSelect
              options={accountOptions}
              value={accountName}
              onChange={setAccountName}
              placeholder="Pilih akun"
            />
          </div>
          <div className="form-group">
            <label>Alamat</label>
            <input value={customerAddress} onChange={(e) => setCustomerAddress(e.target.value)} />
          </div>
          <div className="form-group barter-notes">
            <label>Keterangan</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opsional" />
          </div>
        </div>

        {renderLines('out', itemsOut)}
        {renderLines('in', itemsIn)}

        <div className="barter-summary">
          <div>
            <span>Total keluar</span>
            <strong>Rp {formatMoney(totalOut)}</strong>
          </div>
          <div>
            <span>Total masuk</span>
            <strong>Rp {formatMoney(totalIn)}</strong>
          </div>
          <div className={selisih === 0 ? 'even' : selisih > 0 ? 'customer-pays' : 'we-pay'}>
            <span>Selisih</span>
            <strong>Rp {formatMoney(Math.abs(selisih))}</strong>
            <em>{settlementLabel('', selisih)}</em>
          </div>
        </div>

        <div className="barter-form-actions">
          <button type="submit" className="btn-save" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan Barter'}
          </button>
          <button type="button" className="btn-cancel" onClick={resetForm}>
            Reset
          </button>
        </div>
      </form>

      <div className="barter-table-card">
        <h2>Riwayat Barter</h2>
        <table>
          <thead>
            <tr>
              <th>Kode</th>
              <th>Tanggal</th>
              <th>Customer</th>
              <th>Keluar</th>
              <th>Masuk</th>
              <th>Selisih</th>
              <th>Arah</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr>
                <td colSpan={8}>Belum ada barter</td>
              </tr>
            ) : (
              list.map((row) => (
                <tr key={row.id}>
                  <td>{row.barter_code}</td>
                  <td>{formatDateDisplayId(row.barter_date)}</td>
                  <td>{row.customer_name}</td>
                  <td>Rp {formatMoney(row.total_nilai_keluar)}</td>
                  <td>Rp {formatMoney(row.total_nilai_masuk)}</td>
                  <td>Rp {formatMoney(Math.abs(row.selisih))}</td>
                  <td>{settlementLabel(row.settlement_direction, row.selisih)}</td>
                  <td className="barter-actions">
                    <button type="button" className="btn-edit" onClick={() => openDetail(row.id)}>
                      Detail
                    </button>
                    <button type="button" className="btn-delete" onClick={() => handleDelete(row.id)}>
                      Hapus
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {detail && (
        <div className="barter-modal-overlay" {...overlayDismissProps(() => setDetail(null))}>
          <div className="barter-modal" onClick={(e) => e.stopPropagation()}>
            <div className="barter-modal-header">
              <h2>{detail.barter_code}</h2>
              <button type="button" className="barter-modal-close" onClick={() => setDetail(null)}>
                ×
              </button>
            </div>
            <p>
              {detail.customer_name} · {formatDateDisplayId(detail.barter_date)} · {detail.account_name}
            </p>
            <p className="barter-detail-settlement">
              {settlementLabel(detail.settlement_direction, detail.selisih)} — Rp{' '}
              {formatMoney(Math.abs(detail.selisih))}
            </p>
            <h4>Keluar</h4>
            <ul>
              {detail.items
                .filter((i) => i.direction === 'out')
                .map((i) => (
                  <li key={`o-${i.id}`}>
                    {i.product_name} — {i.weight} kg × {formatMoney(i.price)} = Rp{' '}
                    {formatMoney(i.line_total)}
                  </li>
                ))}
            </ul>
            <h4>Masuk</h4>
            <ul>
              {detail.items
                .filter((i) => i.direction === 'in')
                .map((i) => (
                  <li key={`i-${i.id}`}>
                    {i.product_name} — {i.weight} kg × {formatMoney(i.price)} = Rp{' '}
                    {formatMoney(i.line_total)}
                  </li>
                ))}
            </ul>
            <div className="barter-modal-actions">
              <button type="button" className="btn-save" onClick={handlePrint}>
                Cetak
              </button>
              <button type="button" className="btn-delete" onClick={() => handleDelete(detail.id)}>
                Hapus
              </button>
              <button type="button" className="btn-cancel" onClick={() => setDetail(null)}>
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BarterPage;
