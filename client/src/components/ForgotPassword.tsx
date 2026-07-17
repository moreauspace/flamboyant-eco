import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import axios from 'axios';
import './Login.css';

const ForgotPassword: React.FC = () => {
  const [username, setUsername] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [step, setStep] = useState<'username' | 'otp' | 'reset'>('username');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const navigate = useNavigate();

  const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';

  const handleRequestOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    if (!username) {
      setError('Username diperlukan');
      setLoading(false);
      return;
    }

    try {
      const response = await axios.post(`${API_URL}/auth/forgot-password/request`, {
        username
      });
      
      setSuccess(response.data.message || 'OTP telah dikirim ke nomor telepon Anda');
      setOtpSent(true);
      setStep('otp');
      
      // For development - show OTP in console/alert
      if (response.data.otp) {
        console.log(`OTP untuk reset password: ${response.data.otp}`);
        alert(`OTP (untuk development): ${response.data.otp}`);
      }
    } catch (err: any) {
      console.error('Request OTP error:', err);
      let errorMessage = 'Error meminta OTP';
      
      if (err.response) {
        errorMessage = err.response.data?.error || err.response.data?.message || 'Error meminta OTP';
      } else if (err.request) {
        errorMessage = 'Tidak dapat terhubung ke server. Pastikan server sedang berjalan di port 5000.';
      } else {
        errorMessage = err.message || 'Error meminta OTP';
      }
      
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!otp) {
      setError('OTP diperlukan');
      return;
    }

    try {
      const response = await axios.post(`${API_URL}/auth/forgot-password/verify-otp`, {
        username,
        otp
      });
      
      setSuccess('OTP berhasil diverifikasi. Silakan masukkan password baru.');
      setStep('reset');
      setError('');
    } catch (err: any) {
      console.error('Verify OTP error:', err);
      let errorMessage = 'OTP tidak valid';
      
      if (err.response) {
        errorMessage = err.response.data?.error || err.response.data?.message || 'OTP tidak valid';
      } else if (err.request) {
        errorMessage = 'Tidak dapat terhubung ke server. Pastikan server sedang berjalan di port 5000.';
      } else {
        errorMessage = err.message || 'Error verifikasi OTP';
      }
      
      setError(errorMessage);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    if (!newPassword || !confirmPassword) {
      setError('Password baru dan konfirmasi password diperlukan');
      setLoading(false);
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Password baru dan konfirmasi password tidak cocok');
      setLoading(false);
      return;
    }

    if (newPassword.length < 6) {
      setError('Password minimal 6 karakter');
      setLoading(false);
      return;
    }

    try {
      const response = await axios.post(`${API_URL}/auth/forgot-password/reset`, {
        username,
        otp,
        newPassword
      });
      
      setSuccess(response.data.message || 'Password berhasil direset');
      setError('');
      
      // Redirect to login after 2 seconds
      setTimeout(() => {
        navigate('/login');
      }, 2000);
    } catch (err: any) {
      console.error('Reset password error:', err);
      let errorMessage = 'Error reset password';
      
      if (err.response) {
        errorMessage = err.response.data?.error || err.response.data?.message || 'Error reset password';
      } else if (err.request) {
        errorMessage = 'Tidak dapat terhubung ke server. Pastikan server sedang berjalan di port 5000.';
      } else {
        errorMessage = err.message || 'Error reset password';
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
        <h2>Reset Password</h2>
        
        {step === 'username' && (
          <form onSubmit={handleRequestOTP}>
            <div className="form-group">
              <label>Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                placeholder="Masukkan username Anda"
              />
            </div>
            {error && <div className="error-message">{error}</div>}
            {success && <div className="success-message">{success}</div>}
            <button type="submit" disabled={loading} className="btn-primary">
              {loading ? 'Memproses...' : 'Kirim OTP'}
            </button>
            <div className="forgot-password-link">
              <Link to="/login">Kembali ke Login</Link>
            </div>
          </form>
        )}

        {step === 'otp' && (
          <form onSubmit={handleVerifyOTP}>
            <div className="form-group">
              <label>OTP</label>
              <input
                type="text"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                required
                placeholder="Masukkan OTP yang diterima"
                maxLength={6}
              />
              <small>OTP telah dikirim ke nomor telepon terdaftar</small>
            </div>
            {error && <div className="error-message">{error}</div>}
            {success && <div className="success-message">{success}</div>}
            <button type="submit" disabled={loading} className="btn-primary">
              {loading ? 'Memverifikasi...' : 'Verifikasi OTP'}
            </button>
            <button 
              type="button" 
              onClick={() => {
                setStep('username');
                setOtp('');
                setError('');
                setSuccess('');
              }} 
              className="btn-secondary"
              style={{ marginTop: '10px' }}
            >
              Kembali
            </button>
          </form>
        )}

        {step === 'reset' && (
          <form onSubmit={handleResetPassword}>
            <div className="form-group">
              <label>Password Baru</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                placeholder="Masukkan password baru"
                minLength={6}
              />
            </div>
            <div className="form-group">
              <label>Konfirmasi Password</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                placeholder="Konfirmasi password baru"
                minLength={6}
              />
            </div>
            {error && <div className="error-message">{error}</div>}
            {success && <div className="success-message">{success}</div>}
            <button type="submit" disabled={loading} className="btn-primary">
              {loading ? 'Memproses...' : 'Reset Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default ForgotPassword;
