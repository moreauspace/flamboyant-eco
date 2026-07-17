import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import './Login.css';

const Login: React.FC = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    if (!username || !password) {
      setError('Username dan password diperlukan');
      setLoading(false);
      return;
    }

    try {
      const loggedInUser = await login(username, password);
      if (loggedInUser.role === 'manager') navigate('/manager');
      else if (loggedInUser.role === 'purchasing') navigate('/purchasing');
      else if (loggedInUser.role === 'sales') navigate('/sales');
      else if (loggedInUser.role === 'accounting') navigate('/accounting');
      else navigate('/dashboard');
    } catch (err: any) {
      console.error('Login error:', err);
      let errorMessage = 'Error login';
      
      if (err.response) {
        // Server responded with error
        errorMessage = err.response.data?.error || err.response.data?.message || 'Error login';
      } else if (err.request) {
        // Request was made but no response
        errorMessage = 'Tidak dapat terhubung ke server. Pastikan server sedang berjalan di port 5000.';
      } else {
        // Error in request setup
        errorMessage = err.message || 'Error login';
      }
      
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const backgroundImageStyle = {
    backgroundImage: `url(${process.env.PUBLIC_URL}/images/wallpaper.jpeg)`
  };

  return (
    <div className="login-container" style={backgroundImageStyle}>
      <div className="login-box">
        <h1>CV. Flamboyant Plastik</h1>
        <h2>Sistem Monitoring</h2>
        
        <form onSubmit={handleLogin}>
          <div className="form-group">
            <label>Username</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              placeholder="Masukkan username"
            />
          </div>
          <div className="form-group">
            <label>Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="Masukkan password"
            />
          </div>
          {error && <div className="error-message">{error}</div>}
          <button type="submit" disabled={loading} className="btn-primary">
            {loading ? 'Memproses...' : 'Login'}
          </button>
          <div className="forgot-password-link">
            <Link to="/forgot-password">Lupa password?</Link>
          </div>
          <div className="test-link">
            <Link to="/test-accounts">🧪 Test Multiple Accounts</Link>
          </div>
        </form>
      </div>
    </div>
  );
};

export default Login;

