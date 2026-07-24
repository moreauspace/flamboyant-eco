import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useLanguage } from '../context/LanguageContext';
import { formatDateDisplayId } from '../utils/dateUtils';
import { parseThousandsNumber, formatPricePerKgInput } from '../utils/numberFormat';
import SearchableSelect from './SearchableSelect';
import './PurchasingDashboard.css';

interface IncomingStock {
  id: number;
  supplier_name: string;
  goods_name: string;
  weight: number;
  price_per_kg: number;
  total_price: number;
  code: string;
  arrival_date: string;
  information: string;
  is_return_goods: boolean;
  return_reason?: string;
  jumlah_karung?: number;
  created_by_name: string;
}

interface ProductType {
  id: number;
  name: string;
}

const PurchasingDashboardPage: React.FC = () => {
  const { t } = useLanguage();
  const [stocks, setStocks] = useState<IncomingStock[]>([]);
  const [productTypes, setProductTypes] = useState<ProductType[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState({
    supplier_name: '',
    goods_name: '',
    weight: '',
    price_per_kg: '',
    code: '',
    arrival_date: '',
    information: '',
    is_return_goods: false,
    return_reason: '',
    jumlah_karung: ''
  });

  useEffect(() => {
    fetchStocks();
    fetchProductTypes();
  }, []);

  const fetchStocks = async () => {
    try {
      const response = await axios.get('/api/purchasing/incoming-stock');
      setStocks(response.data.data);
    } catch (error) {
      console.error('Error fetching stocks:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchProductTypes = async () => {
    try {
      const response = await axios.get('/api/purchasing/product-types');
      setProductTypes(response.data.data || []);
    } catch (error) {
      console.error('Error fetching product types:', error);
      setProductTypes([]);
    }
  };

  const calculateTotal = () => {
    const weight = parseThousandsNumber(formData.weight);
    const pricePerKg = parseThousandsNumber(formData.price_per_kg);
    return weight * pricePerKg;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      // Parse numbers and format data properly
      const dataToSend = {
        supplier_name: formData.supplier_name,
        goods_name: formData.goods_name,
        weight: parseThousandsNumber(formData.weight),
        price_per_kg: parseThousandsNumber(formData.price_per_kg),
        code: formData.code,
        arrival_date: formData.arrival_date,
        information: formData.information || '',
        is_return_goods: formData.is_return_goods || false,
        return_reason: formData.is_return_goods ? (formData.return_reason || '') : '',
        jumlah_karung: parseInt(formData.jumlah_karung) || 0
      };

      if (editingId) {
        await axios.put(`/api/purchasing/incoming-stock/${editingId}`, dataToSend);
      } else {
        await axios.post('/api/purchasing/incoming-stock', dataToSend);
      }
      fetchStocks();
      resetForm();
    } catch (error: any) {
      console.error('Error saving data:', error);
      console.error('Error response:', error.response?.data);
      console.error('Full error:', JSON.stringify(error.response?.data, null, 2));
      
      let errorMessage = 'Error menyimpan data';
      
      if (error.response?.data) {
        if (error.response.data.details) {
          errorMessage = `${error.response.data.error || 'Error menyimpan data'}\n\nDetail: ${error.response.data.details}`;
        } else if (error.response.data.error) {
          errorMessage = error.response.data.error;
        } else {
          errorMessage = JSON.stringify(error.response.data);
        }
      } else if (error.message) {
        errorMessage = error.message;
      }
      
      alert(errorMessage);
    }
  };

  const handleEdit = (stock: IncomingStock) => {
    setFormData({
      supplier_name: stock.supplier_name,
      goods_name: stock.goods_name,
      weight: stock.weight.toString(),
      price_per_kg: stock.price_per_kg.toString(),
      code: stock.code,
      arrival_date: stock.arrival_date,
      information: stock.information || '',
      is_return_goods: stock.is_return_goods || false,
      return_reason: stock.return_reason || '',
      jumlah_karung: (stock.jumlah_karung || 0).toString()
    });
    setEditingId(stock.id);
    setShowForm(true);
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus data ini?')) return;
    try {
      await axios.delete(`/api/purchasing/incoming-stock/${id}`);
      fetchStocks();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menghapus data');
    }
  };

  const resetForm = () => {
    setFormData({
      supplier_name: '',
      goods_name: '',
      weight: '',
      price_per_kg: '',
      code: '',
      arrival_date: '',
      information: '',
      is_return_goods: false,
      return_reason: '',
      jumlah_karung: ''
    });
    setEditingId(null);
    setShowForm(false);
  };

  if (loading) {
    return <div className="loading">Memuat data...</div>;
  }

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <h2>{t('incoming_stock')}</h2>
          <button onClick={() => setShowForm(!showForm)} className="btn-primary">
            {showForm ? t('close') : `${t('add')} ${t('incoming_stock')}`}
          </button>
        </div>

        {showForm && (
          <div className="form-container">
            <form onSubmit={handleSubmit}>
              <div className="form-row">
                <div className="form-group">
                  <label>{t('supplier_name')} *</label>
                  <input
                    type="text"
                    value={formData.supplier_name}
                    onChange={(e) => setFormData({ ...formData, supplier_name: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>{t('goods_name')} *</label>
                  <SearchableSelect
                    value={formData.goods_name}
                    onChange={(value) => setFormData({ ...formData, goods_name: value })}
                    required
                    placeholder="-- Pilih Barang --"
                    searchPlaceholder="Cari jenis barang…"
                    options={[
                      ...(formData.goods_name &&
                      !productTypes.some((productType) => productType.name === formData.goods_name)
                        ? [{ value: formData.goods_name, label: formData.goods_name }]
                        : []),
                      ...productTypes.map((productType) => ({
                        value: productType.name,
                        label: productType.name,
                      })),
                    ]}
                  />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>{t('weight')} *</label>
                  <input
                    type="number"
                    step="0.01"
                    value={formData.weight}
                    onChange={(e) => setFormData({ ...formData, weight: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>{t('price_per_kg')} *</label>
                  <input
                    type="number"
                    step="0.01"
                    value={formData.price_per_kg}
                    onChange={(e) => setFormData({ ...formData, price_per_kg: formatPricePerKgInput(e.target.value) })}
                    required
                  />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>{t('total_price')}</label>
                  <input
                    type="text"
                    value={`Rp ${calculateTotal().toLocaleString('id-ID')}`}
                    readOnly
                    style={{ backgroundColor: '#f0f0f0', fontWeight: 'bold' }}
                  />
                </div>
                <div className="form-group">
                  <label>{t('code')} *</label>
                  <input
                    type="text"
                    value={formData.code}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                    required
                  />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>{t('arrival_date')} *</label>
                  <input
                    type="date"
                    value={formData.arrival_date}
                    onChange={(e) => setFormData({ ...formData, arrival_date: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Jumlah Karung</label>
                  <input
                    type="number"
                    min="0"
                    value={formData.jumlah_karung}
                    onChange={(e) => setFormData({ ...formData, jumlah_karung: e.target.value })}
                    placeholder="0"
                  />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>
                    <input
                      type="checkbox"
                      checked={formData.is_return_goods}
                      onChange={(e) => setFormData({ ...formData, is_return_goods: e.target.checked })}
                      style={{ marginRight: '8px' }}
                    />
                    {t('is_return_goods')}
                  </label>
                </div>
              </div>
              {formData.is_return_goods && (
                <div className="form-group">
                  <label>{t('return_reason')}</label>
                  <input
                    type="text"
                    value={formData.return_reason}
                    onChange={(e) => setFormData({ ...formData, return_reason: e.target.value })}
                    placeholder="Masukkan alasan return"
                  />
                </div>
              )}
              <div className="form-group">
                <label>{t('information')}</label>
                <textarea
                  value={formData.information}
                  onChange={(e) => setFormData({ ...formData, information: e.target.value })}
                  rows={3}
                />
              </div>
              <div className="form-actions">
                <button type="submit" className="btn-primary">
                  {editingId ? t('update') : t('save')}
                </button>
                <button type="button" onClick={resetForm} className="btn-secondary">
                  {t('cancel')}
                </button>
              </div>
            </form>
          </div>
        )}

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>No</th>
                <th>{t('supplier_name')}</th>
                <th>{t('goods_name')}</th>
                <th>{t('weight')}</th>
                <th>{t('price_per_kg')}</th>
                <th>{t('total_price')}</th>
                <th>{t('code')}</th>
                <th>{t('arrival_date')}</th>
                <th>Jumlah Karung</th>
                <th>{t('information')}</th>
                <th>Return</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {stocks.length === 0 ? (
                <tr>
                  <td colSpan={12} className="empty-state">Tidak ada data</td>
                </tr>
              ) : (
                stocks.map((stock, index) => (
                  <tr key={stock.id}>
                    <td>{index + 1}</td>
                    <td>{stock.supplier_name}</td>
                    <td>{stock.goods_name}</td>
                    <td>{stock.weight}</td>
                    <td>Rp {stock.price_per_kg.toLocaleString('id-ID')}</td>
                    <td>Rp {stock.total_price.toLocaleString('id-ID')}</td>
                    <td>{stock.code}</td>
                    <td>{formatDateDisplayId(stock.arrival_date)}</td>
                    <td>{stock.jumlah_karung || 0}</td>
                    <td>{stock.information || '-'}</td>
                    <td>{stock.is_return_goods ? '✓' : '-'}</td>
                    <td>
                      <button onClick={() => handleEdit(stock)} className="btn-edit">{t('edit')}</button>
                      <button onClick={() => handleDelete(stock.id)} className="btn-delete">{t('delete')}</button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default PurchasingDashboardPage;
