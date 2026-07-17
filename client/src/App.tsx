import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Login from './components/Login';
import ForgotPassword from './components/ForgotPassword';
import MultiAccountTest from './components/MultiAccountTest';
import Dashboard from './components/Dashboard';
import PurchasingDashboard from './components/PurchasingDashboard';
import SalesDashboard from './components/SalesDashboard';
import AccountingDashboard from './components/AccountingDashboard';
import ManagerDashboard from './components/ManagerDashboard';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import './App.css';

const PrivateRoute: React.FC<{ children: React.ReactNode; allowedRoles: string[] }> = ({ 
  children, 
  allowedRoles 
}) => {
  const { user, loading } = useAuth();

  if (loading) {
    return <div className="loading">Memuat...</div>;
  }

  if (!user) {
    return <Navigate to="/login" />;
  }

  if (!allowedRoles.includes(user.role) && user.role !== 'manager') {
    return <Navigate to="/dashboard" />;
  }

  return <>{children}</>;
};

function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <Router>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/test-accounts" element={<MultiAccountTest />} />
          <Route 
            path="/dashboard" 
            element={
              <PrivateRoute allowedRoles={['purchasing', 'sales', 'accounting', 'manager']}>
                <Dashboard />
              </PrivateRoute>
            } 
          />
          <Route 
            path="/purchasing/*" 
            element={
              <PrivateRoute allowedRoles={['purchasing']}>
                <PurchasingDashboard />
              </PrivateRoute>
            } 
          />
          <Route 
            path="/sales/*" 
            element={
              <PrivateRoute allowedRoles={['sales']}>
                <SalesDashboard />
              </PrivateRoute>
            } 
          />
          <Route 
            path="/accounting/*" 
            element={
              <PrivateRoute allowedRoles={['accounting']}>
                <AccountingDashboard />
              </PrivateRoute>
            } 
          />
          <Route 
            path="/manager" 
            element={
              <PrivateRoute allowedRoles={['manager']}>
                <ManagerDashboard />
              </PrivateRoute>
            } 
          />
          <Route path="/" element={<Navigate to="/login" />} />
        </Routes>
      </Router>
      </AuthProvider>
    </LanguageProvider>
  );
}

export default App;

