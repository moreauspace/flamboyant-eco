import React, { createContext, useContext, useState, useEffect } from 'react';
import axios from 'axios';

// Use same host as the browser (works on localhost, WiFi/LAN, and ngrok)
axios.defaults.baseURL = process.env.REACT_APP_API_URL || '';
axios.defaults.timeout = 30000;

const isNgrokHost = () => {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host.includes('ngrok-free.app') ||
    host.includes('ngrok-free.dev') ||
    host.includes('ngrok.app') ||
    host.includes('ngrok.io')
  );
};

// Free ngrok shows an HTML interstitial that breaks login/API unless this header is set
if (isNgrokHost()) {
  axios.defaults.headers.common['ngrok-skip-browser-warning'] = 'true';
  axios.defaults.timeout = 30000;
}

interface User {
  id: number;
  username: string;
  role: string;
  roles?: string[];
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (username: string, password: string) => Promise<User>;
  logout: () => void;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (token) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
      fetchUser();
    } else {
      setLoading(false);
    }
  }, [token]);

  const fetchUser = async () => {
    try {
      const response = await axios.get('/api/auth/me');
      setUser(response.data.user);
    } catch (error) {
      localStorage.removeItem('token');
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  const login = async (username: string, password: string): Promise<User> => {
    try {
      console.log('Attempting login...', { username });
      const loginUrl = '/api/auth/login';
      console.log('Login URL:', loginUrl);
      
      const response = await axios.post(loginUrl, { username, password }, {
        timeout: 10000,
        headers: {
          'Content-Type': 'application/json'
        }
      });
      console.log('Login response:', response.status, response.data);
      
      if (!response.data || !response.data.token || !response.data.user) {
        throw new Error('Invalid response from server');
      }
      const { token: newToken, user: newUser } = response.data;
      setToken(newToken);
      setUser(newUser);
      localStorage.setItem('token', newToken);
      axios.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
      return newUser;
    } catch (error: any) {
      console.error('Login error details:', {
        message: error.message,
        code: error.code,
        response: error.response?.data,
        request: error.request ? 'Request made but no response' : null,
        stack: error.stack
      });
      
      // Re-throw with more context
      if (error.response) {
        // Server responded with error status
        throw error;
      } else if (error.request) {
        // Request was made but no response received
        const connectionError = new Error(
          'Tidak dapat terhubung ke server. Jika memakai ngrok, pastikan URL dari jendela ngrok dipakai (https://….ngrok-free.app) dan server di port 5000 sedang berjalan.'
        );
        (connectionError as any).request = error.request;
        throw connectionError;
      } else if (error.code === 'ECONNABORTED') {
        throw new Error('Request timeout. Server mungkin tidak merespons.');
      } else {
        // Error setting up request
        throw error;
      }
    }
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('token');
    delete axios.defaults.headers.common['Authorization'];
  };

  return (
    <AuthContext.Provider value={{ user, token, login, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

