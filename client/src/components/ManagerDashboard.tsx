import React, { useState, useEffect } from 'react';
import { toNumber } from '../utils/numberFormat';
import { overlayDismissProps } from '../utils/overlayDismiss';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import AccountManagement from './AccountManagement';
import TagihanSupplier from './TagihanSupplier';
import './ManagerDashboard.css';

interface DashboardData {
  incoming_stock_count: number;
  outgoing_stock_count: number;
  total_income: number;
  total_outcome: number;
  balance: number;
  plant_summaries?: {
    plant_id: number;
    plant_code: string;
    plant_name: string;
    total_income: number;
    total_outcome: number;
    balance: number;
  }[];
}

interface IncomingStock {
  id: number;
  supplier_name: string;
  goods_name: string;
  weight: number;
  price?: number;
  price_per_kg?: number;
  total_price?: number;
  code: string;
  arrival_date: string;
  created_by_name: string;
  information?: string;
  is_return_goods?: number;
  return_reason?: string;
  jumlah_karung?: number;
}

interface GroupedIncomingStock {
  date: string;
  supplier_name: string;
  code: string;
  goods_list: string;
  total_weight: number;
  total_price: number;
  items: IncomingStock[];
  created_by_name: string;
}

interface OutgoingStock {
  id: number;
  customer_name: string;
  departure_date: string;
  product_name: string;
  revenue_after_fee: number;
  payment_status: string | null;
  created_by_name: string;
  weight?: number;
  quantity?: number;
  buy_price?: number;
  sell_price?: number;
  revenue_before_fee?: number;
  account_name?: string;
  information?: string;
}

interface GroupedOutgoingStock {
  date: string;
  customer_name: string;
  product_list: string;
  total_revenue: number;
  items: OutgoingStock[];
  payment_status: string | null;
  created_by_name: string;
}

interface Cashflow {
  id: number;
  type: 'income' | 'outcome';
  amount: number;
  description: string;
  date: string;
  category?: string;
  plant_name?: string;
  plant_code?: string;
  created_by_name: string;
}

const ManagerDashboard: React.FC = () => {
  const { user, logout } = useAuth();
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [incomingStocks, setIncomingStocks] = useState<IncomingStock[]>([]);
  const [groupedIncomingStocks, setGroupedIncomingStocks] = useState<GroupedIncomingStock[]>([]);
  const [outgoingStocks, setOutgoingStocks] = useState<OutgoingStock[]>([]);
  const [groupedOutgoingStocks, setGroupedOutgoingStocks] = useState<GroupedOutgoingStock[]>([]);
  const [cashflows, setCashflows] = useState<Cashflow[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'overview' | 'purchasing' | 'sales' | 'accounting' | 'tagihan-supplier' | 'accounts'>('overview');
  const [selectedPO, setSelectedPO] = useState<GroupedOutgoingStock | null>(null);
  const [selectedPurchasingPO, setSelectedPurchasingPO] = useState<GroupedIncomingStock | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [showPurchasingModal, setShowPurchasingModal] = useState(false);

  useEffect(() => {
    fetchDashboardData();
  }, [activeTab]);

  const groupStocksByDateSupplier = (stocks: IncomingStock[]): GroupedIncomingStock[] => {
    const groupedMap = new Map<string, GroupedIncomingStock>();

    stocks.forEach((stock) => {
      const dateKey = new Date(stock.arrival_date).toLocaleDateString('id-ID');
      const key = `${dateKey}_${stock.supplier_name}`;

      if (groupedMap.has(key)) {
        const existing = groupedMap.get(key)!;
        existing.items.push(stock);
        existing.total_weight += toNumber(stock.weight);
        existing.total_price += toNumber(stock.total_price || stock.price);
        
        // Update goods list
        const goodsCount = new Map<string, number>();
        existing.items.forEach(item => {
          const count = goodsCount.get(item.goods_name) || 0;
          goodsCount.set(item.goods_name, count + 1);
        });
        
        const goodsList: string[] = [];
        goodsCount.forEach((count, goodsName) => {
          if (count > 1) {
            goodsList.push(`${count} ${goodsName}`);
          } else {
            goodsList.push(goodsName);
          }
        });
        existing.goods_list = goodsList.join(', ');
      } else {
        const price = toNumber(stock.total_price || stock.price);
        groupedMap.set(key, {
          date: dateKey,
          supplier_name: stock.supplier_name,
          code: stock.code,
          goods_list: stock.goods_name,
          total_weight: toNumber(stock.weight),
          total_price: price,
          items: [stock],
          created_by_name: stock.created_by_name,
        });
      }
    });

    return Array.from(groupedMap.values());
  };

  const buildOutgoingProductList = (items: OutgoingStock[]): string => {
    const productCount = new Map<string, number>();
    items.forEach((item) => {
      const name = item.product_name || '-';
      productCount.set(name, (productCount.get(name) || 0) + 1);
    });

    const productList: string[] = [];
    productCount.forEach((count, productName) => {
      productList.push(count > 1 ? `${count} ${productName}` : productName);
    });
    return productList.join(', ');
  };

  // Satu nota = customer + tanggal (bukan per produk)
  const groupStocksByDateCustomer = (stocks: OutgoingStock[]): GroupedOutgoingStock[] => {
    const groupedMap = new Map<string, GroupedOutgoingStock>();

    stocks.forEach((stock) => {
      const dateKey = new Date(stock.departure_date).toLocaleDateString('id-ID');
      const key = `${dateKey}_${stock.customer_name}`;

      if (groupedMap.has(key)) {
        const existing = groupedMap.get(key)!;
        existing.items.push(stock);
        existing.total_revenue += toNumber(stock.revenue_after_fee);
        existing.product_list = buildOutgoingProductList(existing.items);
        if (stock.payment_status !== 'paid') {
          existing.payment_status = 'unpaid';
        }
      } else {
        groupedMap.set(key, {
          date: dateKey,
          customer_name: stock.customer_name,
          product_list: stock.product_name,
          total_revenue: toNumber(stock.revenue_after_fee),
          items: [stock],
          payment_status: stock.payment_status || 'unpaid',
          created_by_name: stock.created_by_name,
        });
      }
    });

    return Array.from(groupedMap.values()).map((group) => {
      const allPaid = group.items.every((item) => item.payment_status === 'paid');
      return {
        ...group,
        product_list: buildOutgoingProductList(group.items),
        payment_status: allPaid ? 'paid' : 'unpaid',
      };
    });
  };

  const handleRowClick = (groupedStock: GroupedOutgoingStock) => {
    setSelectedPO(groupedStock);
    setShowModal(true);
  };

  const handlePurchasingRowClick = (groupedStock: GroupedIncomingStock) => {
    setSelectedPurchasingPO(groupedStock);
    setShowPurchasingModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setSelectedPO(null);
  };

  const closePurchasingModal = () => {
    setShowPurchasingModal(false);
    setSelectedPurchasingPO(null);
  };

  const fetchDashboardData = async () => {
    try {
      if (activeTab === 'overview') {
        const response = await axios.get('/api/manager/dashboard');
        setDashboardData(response.data.dashboard);
      } else if (activeTab === 'purchasing') {
        const response = await axios.get('/api/manager/incoming-stock');
        const stocks = response.data.data.slice(0, 10);
        setIncomingStocks(stocks);
        // Group stocks by date and supplier
        const grouped = groupStocksByDateSupplier(stocks);
        setGroupedIncomingStocks(grouped);
      } else if (activeTab === 'sales') {
        const response = await axios.get('/api/manager/outgoing-stock');
        const stocks = response.data.data || [];
        setOutgoingStocks(stocks);
        // Group by nota (customer + date), then take 10 latest notas
        const grouped = groupStocksByDateCustomer(stocks).slice(0, 10);
        setGroupedOutgoingStocks(grouped);
      } else if (activeTab === 'accounting') {
        const response = await axios.get('/api/manager/cashflow');
        setCashflows(response.data.data.slice(0, 10));
      }
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return <div className="loading">Memuat data...</div>;
  }

  return (
    <div className="dashboard">
      <header className="dashboard-header">
        <h1>CV. Flamboyant Plastik - Dashboard Manager</h1>
        <div className="header-actions">
          <span>Selamat datang, {user?.username}</span>
          <button onClick={logout} className="btn-logout">Logout</button>
        </div>
      </header>

      <div className="dashboard-content">
        <div className="tabs">
          <button
            className={activeTab === 'overview' ? 'tab active' : 'tab'}
            onClick={() => setActiveTab('overview')}
          >
            Overview
          </button>
          <button
            className={activeTab === 'purchasing' ? 'tab active' : 'tab'}
            onClick={() => setActiveTab('purchasing')}
          >
            Purchasing
          </button>
          <button
            className={activeTab === 'sales' ? 'tab active' : 'tab'}
            onClick={() => setActiveTab('sales')}
          >
            Sales
          </button>
          <button
            className={activeTab === 'accounting' ? 'tab active' : 'tab'}
            onClick={() => setActiveTab('accounting')}
          >
            Accounting
          </button>
          <button
            className={activeTab === 'tagihan-supplier' ? 'tab active' : 'tab'}
            onClick={() => setActiveTab('tagihan-supplier')}
          >
            Tagihan Supplier
          </button>
          <button
            className={activeTab === 'accounts' ? 'tab active' : 'tab'}
            onClick={() => setActiveTab('accounts')}
          >
            Manage Account
          </button>
        </div>

        {activeTab === 'overview' && dashboardData && (
          <div className="overview-section">
            <div className="summary-cards">
              <div className="summary-card">
                <h3>Stok Masuk</h3>
                <p>{dashboardData.incoming_stock_count}</p>
                <span>Total Transaksi</span>
              </div>
              <div className="summary-card">
                <h3>Stok Keluar</h3>
                <p>{dashboardData.outgoing_stock_count}</p>
                <span>Total Transaksi</span>
              </div>
              <div className="summary-card income">
                <h3>Total Pemasukan</h3>
                <p>Rp {dashboardData.total_income.toLocaleString('id-ID')}</p>
              </div>
              <div className="summary-card outcome">
                <h3>Total Pengeluaran</h3>
                <p>Rp {dashboardData.total_outcome.toLocaleString('id-ID')}</p>
              </div>
              <div className={`summary-card balance ${dashboardData.balance >= 0 ? 'positive' : 'negative'}`}>
                <h3>Saldo (Gabungan)</h3>
                <p>Rp {dashboardData.balance.toLocaleString('id-ID')}</p>
              </div>
            </div>
            {dashboardData.plant_summaries && dashboardData.plant_summaries.length > 0 && (
              <div className="plant-finance-section">
                <h3>Keuangan per Pabrik</h3>
                <div className="plant-finance-grid">
                  {dashboardData.plant_summaries.map((plant) => (
                    <div key={plant.plant_id} className={`plant-finance-card plant-finance-${plant.plant_code}`}>
                      <h4>{plant.plant_name}</h4>
                      <p>Pemasukan: <strong>Rp {plant.total_income.toLocaleString('id-ID')}</strong></p>
                      <p>Pengeluaran: <strong>Rp {plant.total_outcome.toLocaleString('id-ID')}</strong></p>
                      <p>Saldo: <strong className={plant.balance >= 0 ? 'amount-income' : 'amount-outcome'}>
                        Rp {plant.balance.toLocaleString('id-ID')}
                      </strong></p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'purchasing' && (
          <div className="table-section">
            <h2>Data Stok Masuk (10 Terbaru)</h2>
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>No</th>
                    <th>Supplier</th>
                    <th>Barang</th>
                    <th>Berat</th>
                    <th>Harga</th>
                    <th>Kode</th>
                    <th>Tanggal</th>
                    <th>Dibuat Oleh</th>
                  </tr>
                </thead>
                <tbody>
                  {groupedIncomingStocks.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="empty-state">Tidak ada data</td>
                    </tr>
                  ) : (
                    groupedIncomingStocks.map((groupedStock, index) => (
                      <tr 
                        key={`${groupedStock.date}_${groupedStock.supplier_name}`}
                        onClick={() => handlePurchasingRowClick(groupedStock)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td>{index + 1}</td>
                        <td>{groupedStock.supplier_name}</td>
                        <td>{groupedStock.goods_list}</td>
                        <td>{groupedStock.total_weight}</td>
                        <td>Rp {groupedStock.total_price.toLocaleString('id-ID')}</td>
                        <td>{groupedStock.code}</td>
                        <td>{groupedStock.date}</td>
                        <td>{groupedStock.created_by_name}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'sales' && (
          <div className="table-section">
            <h2>Data Stok Keluar (10 Terbaru)</h2>
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>No</th>
                    <th>Customer</th>
                    <th>Produk</th>
                    <th>Tanggal</th>
                    <th>Pendapatan</th>
                    <th>Status</th>
                    <th>Dibuat Oleh</th>
                  </tr>
                </thead>
                <tbody>
                  {groupedOutgoingStocks.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="empty-state">Tidak ada data</td>
                    </tr>
                  ) : (
                    groupedOutgoingStocks.map((groupedStock, index) => {
                      const paymentStatus = groupedStock.payment_status || 'unpaid';
                      
                      return (
                        <tr 
                          key={`${groupedStock.date}_${groupedStock.customer_name}`}
                          onClick={() => handleRowClick(groupedStock)}
                          style={{ cursor: 'pointer' }}
                        >
                          <td>{index + 1}</td>
                          <td>{groupedStock.customer_name}</td>
                          <td>{groupedStock.product_list}</td>
                          <td>{groupedStock.date}</td>
                          <td>Rp {groupedStock.total_revenue.toLocaleString('id-ID')}</td>
                          <td>
                            <span className={`status-badge ${paymentStatus}`}>
                              {paymentStatus === 'paid' ? 'Sudah Bayar' : 'Belum Bayar'}
                            </span>
                          </td>
                          <td>{groupedStock.created_by_name}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {showModal && selectedPO && (
          <div className="modal-overlay" {...overlayDismissProps(closeModal)}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2>Detail Purchase Order</h2>
                <button className="modal-close" onClick={closeModal}>×</button>
              </div>
              <div className="modal-body">
                <div className="po-info">
                  <div className="info-row">
                    <strong>Customer:</strong> {selectedPO.customer_name}
                  </div>
                  <div className="info-row">
                    <strong>Tanggal:</strong> {selectedPO.date}
                  </div>
                  <div className="info-row">
                    <strong>Produk:</strong> {selectedPO.product_list}
                  </div>
                  <div className="info-row">
                    <strong>Jumlah Item:</strong> {selectedPO.items.length}
                  </div>
                  <div className="info-row">
                    <strong>Total Pendapatan:</strong> Rp {selectedPO.total_revenue.toLocaleString('id-ID')}
                  </div>
                  <div className="info-row">
                    <strong>Status:</strong> 
                    <span className={`status-badge ${selectedPO.payment_status || 'unpaid'}`}>
                      {selectedPO.payment_status === 'paid' ? 'Sudah Bayar' : 'Belum Bayar'}
                    </span>
                  </div>
                </div>
                <div className="po-details-table">
                  <h3>Detail Item Nota:</h3>
                  <table>
                    <thead>
                      <tr>
                        <th>No</th>
                        <th>Produk</th>
                        <th>Berat (kg)</th>
                        <th>Quantity</th>
                        <th>Harga Beli</th>
                        <th>Harga Jual</th>
                        <th>Pendapatan</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedPO.items.map((item, idx) => (
                        <tr key={item.id}>
                          <td>{idx + 1}</td>
                          <td>{item.product_name}</td>
                          <td>{item.weight || '-'}</td>
                          <td>{item.quantity || '-'}</td>
                          <td>Rp {item.buy_price ? item.buy_price.toLocaleString('id-ID') : '-'}</td>
                          <td>Rp {item.sell_price ? item.sell_price.toLocaleString('id-ID') : '-'}</td>
                          <td>Rp {item.revenue_after_fee.toLocaleString('id-ID')}</td>
                          <td>
                            <span className={`status-badge ${item.payment_status || 'unpaid'}`}>
                              {item.payment_status === 'paid' ? 'Sudah Bayar' : 'Belum Bayar'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {showPurchasingModal && selectedPurchasingPO && (
          <div className="modal-overlay" {...overlayDismissProps(closePurchasingModal)}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2>Detail Purchase Order</h2>
                <button className="modal-close" onClick={closePurchasingModal}>×</button>
              </div>
              <div className="modal-body">
                <div className="po-info">
                  <div className="info-row">
                    <strong>Supplier:</strong> {selectedPurchasingPO.supplier_name}
                  </div>
                  <div className="info-row">
                    <strong>Tanggal:</strong> {selectedPurchasingPO.date}
                  </div>
                  <div className="info-row">
                    <strong>Kode:</strong> {selectedPurchasingPO.code}
                  </div>
                  <div className="info-row">
                    <strong>Jumlah Item:</strong> {selectedPurchasingPO.items.length}
                  </div>
                  <div className="info-row">
                    <strong>Total Berat:</strong> {selectedPurchasingPO.total_weight} kg
                  </div>
                  <div className="info-row">
                    <strong>Total Harga:</strong> Rp {selectedPurchasingPO.total_price.toLocaleString('id-ID')}
                  </div>
                </div>
                <div className="po-details-table">
                  <h3>Detail Item:</h3>
                  <table>
                    <thead>
                      <tr>
                        <th>No</th>
                        <th>Barang</th>
                        <th>Berat (kg)</th>
                        <th>Harga per kg</th>
                        <th>Total Harga</th>
                        <th>Jumlah Karung</th>
                        <th>Keterangan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedPurchasingPO.items.map((item, idx) => (
                        <tr key={item.id}>
                          <td>{idx + 1}</td>
                          <td>{item.goods_name}</td>
                          <td>{item.weight}</td>
                          <td>Rp {item.price_per_kg ? item.price_per_kg.toLocaleString('id-ID') : (item.price ? item.price.toLocaleString('id-ID') : '-')}</td>
                          <td>Rp {(item.total_price || item.price || 0).toLocaleString('id-ID')}</td>
                          <td>{item.jumlah_karung || '-'}</td>
                          <td>{item.information || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'accounting' && (
          <div className="table-section">
            <h2>Data Cashflow (10 Terbaru)</h2>
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>No</th>
                    <th>Pabrik</th>
                    <th>Tipe</th>
                    <th>Kategori</th>
                    <th>Jumlah</th>
                    <th>Deskripsi</th>
                    <th>Tanggal</th>
                    <th>Dibuat Oleh</th>
                  </tr>
                </thead>
                <tbody>
                  {cashflows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="empty-state">Tidak ada data</td>
                    </tr>
                  ) : (
                    cashflows.map((cashflow, index) => (
                      <tr key={cashflow.id}>
                        <td>{index + 1}</td>
                        <td>{cashflow.plant_name || '-'}</td>
                        <td>
                          <span className={`type-badge ${cashflow.type}`}>
                            {cashflow.type === 'income' ? 'Pemasukan' : 'Pengeluaran'}
                          </span>
                        </td>
                        <td>{cashflow.category || '-'}</td>
                        <td className={cashflow.type === 'income' ? 'amount-income' : 'amount-outcome'}>
                          {cashflow.type === 'income' ? '+' : '-'} Rp {cashflow.amount.toLocaleString('id-ID')}
                        </td>
                        <td>{cashflow.description}</td>
                        <td>{new Date(cashflow.date).toLocaleDateString('id-ID')}</td>
                        <td>{cashflow.created_by_name}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'tagihan-supplier' && <TagihanSupplier />}

        {activeTab === 'accounts' && <AccountManagement />}
      </div>
    </div>
  );
};

export default ManagerDashboard;

