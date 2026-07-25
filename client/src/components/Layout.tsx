import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import './Layout.css';

interface LayoutProps {
  children: React.ReactNode;
}

const Layout: React.FC<LayoutProps> = ({ children }) => {
  const { user, logout } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Tutup drawer setiap pindah halaman (mobile)
  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  const getBasePath = () => {
    if (user?.role === 'purchasing') return '/purchasing';
    if (user?.role === 'sales') return '/sales';
    if (user?.role === 'accounting') return '/accounting';
    if (user?.role === 'manager') return '/manager';
    return '/dashboard';
  };

  const basePath = getBasePath();
  const isActive = (path: string) => location.pathname === path;

  return (
    <div className="layout">
      <header className="mobile-topbar">
        <button
          type="button"
          className="sidebar-toggle"
          aria-label="Buka menu"
          onClick={() => setSidebarOpen((open) => !open)}
        >
          ☰
        </button>
        <span className="mobile-topbar-title">CV. Flamboyant Plastik</span>
      </header>
      {sidebarOpen && (
        <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} />
      )}
      <nav className={`sidebar${sidebarOpen ? ' sidebar-open' : ''}`}>
        <div className="sidebar-header">
          <h2>CV. Flamboyant Plastik</h2>
          <p className="user-info">{user?.role === 'purchasing' ? 'purchasing' : user?.role === 'sales' ? 'sales' : user?.role === 'accounting' ? 'accounting' : user?.role === 'manager' ? 'manager' : ''}</p>
        </div>
        <ul className="nav-menu">
          {user?.role === 'purchasing' && (
            <>
              <li>
                <Link 
                  to={`${basePath}/dashboard`} 
                  className={isActive(`${basePath}/dashboard`) ? 'active' : ''}
                >
                  📊 Dashboard
                </Link>
              </li>
              <li>
                <Link 
                  to={`${basePath}/stock`} 
                  className={isActive(`${basePath}/stock`) ? 'active' : ''}
                >
                  📦 Stock
                </Link>
              </li>
              <li>
                <Link 
                  to={`${basePath}`} 
                  className={isActive(`${basePath}`) && !location.pathname.includes('/dashboard') && !location.pathname.includes('/stock') && !location.pathname.includes('/suppliers') && !location.pathname.includes('/dp-supplier') && !location.pathname.includes('/jadwal-pengambilan') && !location.pathname.includes('/product-types') && !location.pathname.includes('/retur-pabrik') && !location.pathname.includes('/stok-retur-supplier') ? 'active' : ''}
                >
                  📥 Stok Masuk
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/dp-supplier`}
                  className={isActive(`${basePath}/dp-supplier`) ? 'active' : ''}
                >
                  💳 DP Supplier
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/suppliers`}
                  className={isActive(`${basePath}/suppliers`) ? 'active' : ''}
                >
                  🏢 Daftar Supplier
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/jadwal-pengambilan`}
                  className={isActive(`${basePath}/jadwal-pengambilan`) ? 'active' : ''}
                >
                  🗓️ Jadwal Pengambilan
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/product-types`}
                  className={isActive(`${basePath}/product-types`) ? 'active' : ''}
                >
                  🏷️ Jenis Barang
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/retur-pabrik`}
                  className={isActive(`${basePath}/retur-pabrik`) ? 'active' : ''}
                >
                  ↩️ Daftar Retur Pabrik
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/stok-retur-supplier`}
                  className={isActive(`${basePath}/stok-retur-supplier`) ? 'active' : ''}
                >
                  📦 Stok Retur Supplier
                </Link>
              </li>
            </>
          )}
          {user?.role === 'sales' && (
            <>
              <li>
                <Link 
                  to={`${basePath}/dashboard`} 
                  className={isActive(`${basePath}/dashboard`) ? 'active' : ''}
                >
                  📊 Dashboard
                </Link>
              </li>
              <li>
                <Link 
                  to={`${basePath}`} 
                  className={isActive(`${basePath}`) && !location.pathname.includes('/dashboard') && !location.pathname.includes('/tagihan') && !location.pathname.includes('/customers') && !location.pathname.includes('/payment-accounts') && !location.pathname.includes('/customer-dp') && !location.pathname.includes('/stok-retur-pabrik') && !location.pathname.includes('/barter') ? 'active' : ''}
                >
                  📤 Stok Keluar
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/barter`}
                  className={isActive(`${basePath}/barter`) ? 'active' : ''}
                >
                  🔄 Barter
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/customer-dp`}
                  className={isActive(`${basePath}/customer-dp`) ? 'active' : ''}
                >
                  💳 DP Customer
                </Link>
              </li>
              <li>
                <Link 
                  to={`${basePath}/tagihan`} 
                  className={isActive(`${basePath}/tagihan`) ? 'active' : ''}
                >
                  💰 Tagihan
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/stok-retur-pabrik`}
                  className={isActive(`${basePath}/stok-retur-pabrik`) ? 'active' : ''}
                >
                  📦 Stok Retur Pabrik
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/customers`}
                  className={isActive(`${basePath}/customers`) ? 'active' : ''}
                >
                  👥 Daftar Customer
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/payment-accounts`}
                  className={isActive(`${basePath}/payment-accounts`) ? 'active' : ''}
                >
                  🏦 Daftar Akun Pembayaran
                </Link>
              </li>
            </>
          )}
          {user?.role === 'accounting' && (
            <>
              <li>
                <Link
                  to={`${basePath}/dashboard`}
                  className={isActive(`${basePath}/dashboard`) ? 'active' : ''}
                >
                  📊 Dashboard
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/laporan`}
                  className={isActive(`${basePath}/laporan`) ? 'active' : ''}
                >
                  📈 Laporan Keuangan
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/mutasi`}
                  className={isActive(`${basePath}/mutasi`) ? 'active' : ''}
                >
                  🏦 Mutasi Bank
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/kas-tunai`}
                  className={isActive(`${basePath}/kas-tunai`) ? 'active' : ''}
                >
                  💵 Kas (Tunai)
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/akun-uang`}
                  className={isActive(`${basePath}/akun-uang`) ? 'active' : ''}
                >
                  ⚙️ Kas & Rekening
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/presensi`}
                  className={isActive(`${basePath}/presensi`) ? 'active' : ''}
                >
                  📋 Presensi
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/gaji`}
                  className={isActive(`${basePath}/gaji`) ? 'active' : ''}
                >
                  💵 Pembayaran Gaji
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/utang-karyawan`}
                  className={isActive(`${basePath}/utang-karyawan`) ? 'active' : ''}
                >
                  🧾 Utang Karyawan
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}/karyawan`}
                  className={isActive(`${basePath}/karyawan`) ? 'active' : ''}
                >
                  👥 Daftar Karyawan
                </Link>
              </li>
              <li>
                <Link
                  to={`${basePath}`}
                  className={
                    isActive(`${basePath}`) &&
                    !location.pathname.includes('/dashboard') &&
                    !location.pathname.includes('/presensi') &&
                    !location.pathname.includes('/gaji') &&
                    !location.pathname.includes('/utang-karyawan') &&
                    !location.pathname.includes('/karyawan') &&
                    !location.pathname.includes('/akun-uang') &&
                    !location.pathname.includes('/mutasi') &&
                    !location.pathname.includes('/kas-tunai') &&
                    !location.pathname.includes('/laporan')
                      ? 'active'
                      : ''
                  }
                >
                  💰 Cashflow
                </Link>
              </li>
            </>
          )}
        </ul>
        <div className="sidebar-footer">
          <div className="language-selector">
            <label>Language:</label>
            <select 
              value={language} 
              onChange={(e) => setLanguage(e.target.value as 'id' | 'en')}
              className="language-select"
            >
              <option value="id">Bahasa Indonesia</option>
              <option value="en">English</option>
            </select>
          </div>
          <button onClick={logout} className="btn-logout-sidebar">
            🚪 {t('logout')}
          </button>
        </div>
      </nav>
      <main className="main-content">
        {children}
      </main>
    </div>
  );
};

export default Layout;

