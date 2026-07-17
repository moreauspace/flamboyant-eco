import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import './Dashboard.css';

const Dashboard: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!user) return;

    // Redirect based on role
    switch (user.role) {
      case 'purchasing':
        navigate('/purchasing');
        break;
      case 'sales':
        navigate('/sales');
        break;
      case 'accounting':
        navigate('/accounting');
        break;
      case 'manager':
        navigate('/manager');
        break;
      default:
        break;
    }
  }, [user, navigate]);

  return (
    <div className="dashboard-container">
      <div className="loading">Memuat dashboard...</div>
    </div>
  );
};

export default Dashboard;

