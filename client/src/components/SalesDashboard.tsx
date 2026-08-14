import React from 'react';
import { Routes, Route } from 'react-router-dom';
import Layout from './Layout';
import SalesDashboardMain from './SalesDashboardMain';
import OutgoingStockCalendar from './OutgoingStockCalendar';
import Tagihan from './Tagihan';
import CustomerList from './CustomerList';
import PaymentAccountList from './PaymentAccountList';
import CustomerDP from './CustomerDP';
import FactoryReturnStock from './FactoryReturnStock';
import BarterPage from './BarterPage';
import DemandForecast from './DemandForecast';

const SalesDashboard: React.FC = () => {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<OutgoingStockCalendar />} />
        <Route path="/dashboard" element={<SalesDashboardMain />} />
        <Route path="/tagihan" element={<Tagihan />} />
        <Route path="/barter" element={<BarterPage />} />
        <Route path="/stok-retur-pabrik" element={<FactoryReturnStock />} />
        <Route path="/customers" element={<CustomerList />} />
        <Route path="/payment-accounts" element={<PaymentAccountList />} />
        <Route path="/customer-dp" element={<CustomerDP />} />
        <Route path="/demand-forecast" element={<DemandForecast />} />
      </Routes>
    </Layout>
  );
};

export default SalesDashboard;
