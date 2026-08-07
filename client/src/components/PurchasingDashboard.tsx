import React from 'react';
import { Routes, Route } from 'react-router-dom';
import Layout from './Layout';
import PurchasingDashboardMain from './PurchasingDashboardMain';
import IncomingStockCalendar from './IncomingStockCalendar';
import StockManagement from './StockManagement';
import SupplierList from './SupplierList';
import SupplierDP from './SupplierDP';
import ProductTypeList from './ProductTypeList';
import FactoryReturnList from './FactoryReturnList';
import SupplierReturnStock from './SupplierReturnStock';
import GelondongStock from './GelondongStock';
import GelondongPartyList from './GelondongPartyList';
import SupplierReminder from './SupplierReminder';
import MixStock from './MixStock';
import JadwalPengambilan from './jadwalPengambilan/JadwalPengambilan';

const PurchasingDashboard: React.FC = () => {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<IncomingStockCalendar />} />
        <Route path="/dashboard" element={<PurchasingDashboardMain />} />
        <Route path="/stock" element={<StockManagement />} />
        <Route path="/reminder-supplier" element={<SupplierReminder />} />
        <Route path="/dp-supplier" element={<SupplierDP />} />
        <Route path="/suppliers" element={<SupplierList />} />
        <Route path="/jadwal-pengambilan" element={<JadwalPengambilan />} />
        <Route path="/product-types" element={<ProductTypeList />} />
        <Route path="/retur-pabrik" element={<FactoryReturnList />} />
        <Route path="/stok-retur-supplier" element={<SupplierReturnStock />} />
        <Route path="/stok-gelondong" element={<GelondongStock />} />
        <Route path="/gelondong-suppliers" element={<GelondongPartyList kind="suppliers" />} />
        <Route path="/jasa-giling" element={<GelondongPartyList kind="jasa" />} />
        <Route path="/mix-stok" element={<MixStock />} />
      </Routes>
    </Layout>
  );
};

export default PurchasingDashboard;
