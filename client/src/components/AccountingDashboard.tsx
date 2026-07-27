import React from 'react';
import { Routes, Route } from 'react-router-dom';
import Layout from './Layout';
import AccountingDashboardMain from './AccountingDashboardMain';
import CashflowManagement from './CashflowManagement';
import EmployeeList from './EmployeeList';
import SalaryMonitor from './SalaryMonitor';
import UtangKaryawan from './UtangKaryawan';
import AttendancePresensi from './AttendancePresensi';
import MoneyAccounts from './MoneyAccounts';
import MoneyMutations from './MoneyMutations';
import FinancialReport from './FinancialReport';
import ChartOfAccounts from './ChartOfAccounts';
import GeneralJournal from './GeneralJournal';
import OpeningBooks from './OpeningBooks';

const AccountingDashboard: React.FC = () => {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<CashflowManagement />} />
        <Route path="/dashboard" element={<AccountingDashboardMain />} />
        <Route path="/presensi" element={<AttendancePresensi />} />
        <Route path="/gaji" element={<SalaryMonitor />} />
        <Route path="/utang-karyawan" element={<UtangKaryawan />} />
        <Route path="/karyawan" element={<EmployeeList />} />
        <Route path="/akun-uang" element={<MoneyAccounts />} />
        <Route
          path="/mutasi"
          element={
            <MoneyMutations
              accountType="bank"
              title="Mutasi Bank"
              description="Semua transaksi lewat rekening bank · Otomatis dari tagihan / gaji / cashflow · Atau input manual"
            />
          }
        />
        <Route
          path="/kas-tunai"
          element={
            <MoneyMutations
              accountType="kas"
              title="Kas (Tunai)"
              description="Semua transaksi uang tunai · Otomatis dari tagihan / gaji / cashflow · Atau input manual"
            />
          }
        />
        <Route path="/laporan" element={<FinancialReport />} />
        <Route path="/daftar-akun" element={<ChartOfAccounts />} />
        <Route path="/jurnal" element={<GeneralJournal />} />
        <Route path="/pembukaan" element={<OpeningBooks />} />
      </Routes>
    </Layout>
  );
};

export default AccountingDashboard;
