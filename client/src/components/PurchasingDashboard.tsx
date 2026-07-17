import React from 'react';
import { Routes, Route } from 'react-router-dom';
import Layout from './Layout';
import PurchasingDashboardMain from './PurchasingDashboardMain';
import IncomingStockCalendar from './IncomingStockCalendar';
import StockManagement from './StockManagement';
import SupplierList from './SupplierList';
import SupplierDP from './SupplierDP';

const PurchasingDashboard: React.FC = () => {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<IncomingStockCalendar />} />
        <Route path="/dashboard" element={<PurchasingDashboardMain />} />
        <Route path="/stock" element={<StockManagement />} />
        <Route path="/dp-supplier" element={<SupplierDP />} />
        <Route path="/suppliers" element={<SupplierList />} />
      </Routes>
    </Layout>
  );
};

export default PurchasingDashboard;
