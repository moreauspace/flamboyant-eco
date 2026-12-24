const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const fs = require('fs');
const { getLanIpv4Addresses } = require('./utils/lan');
const IS_WORKER =
  Boolean(globalThis.__FLAMBOYANT_WORKER) ||
  (typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers');
if (!IS_WORKER) {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
}

const app = express();
const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '0.0.0.0';
const SERVE_CLIENT = !IS_WORKER && process.env.SERVE_CLIENT === 'true';
const clientBuildPath = IS_WORKER ? '' : path.join(__dirname, '..', 'client', 'build');

function isPrivateLanHost(hostname) {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(hostname)
  );
}

function isPublicTunnelHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return (
    host.endsWith('.ngrok-free.app') ||
    host.endsWith('.ngrok-free.dev') ||
    host.endsWith('.ngrok.app') ||
    host.endsWith('.ngrok.io') ||
    host.endsWith('.loca.lt') ||
    host.endsWith('.trycloudflare.com') ||
    host.endsWith('.workers.dev') ||
    host.endsWith('.pages.dev')
  );
}

function isAllowedOriginHost(hostname) {
  if (isPrivateLanHost(hostname) || isPublicTunnelHost(hostname)) return true;
  const extra = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return extra.some((allowed) => {
    try {
      return new URL(allowed).hostname.toLowerCase() === hostname.toLowerCase();
    } catch (_) {
      return allowed === hostname.toLowerCase();
    }
  });
}

// Middleware
app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    try {
      const { hostname } = new URL(origin);
      if (isAllowedOriginHost(hostname)) return callback(null, true);
    } catch (_) {
      return callback(null, true);
    }
    callback(new Error(`Origin not allowed by CORS: ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'ngrok-skip-browser-warning']
}));
app.use(bodyParser.json({ limit: '3mb' }));
app.use(bodyParser.urlencoded({ extended: true }));

// Import routes
const authRoutes = require('./routes/auth');
const purchasingRoutes = require('./routes/purchasing');
const salesRoutes = require('./routes/sales');
const accountingRoutes = require('./routes/accounting');
const accountingFormalRoutes = require('./routes/accountingFormal');
const managerRoutes = require('./routes/manager');
const stockRoutes = require('./routes/stock');
const demandForecastRoutes = require('./routes/demandForecast');
const db = require('./database/db');
const { ensurePasswordPlainColumn } = require('./utils/passwordVisible');
const { ensureProductTypesTable } = require('./utils/productTypes');
const { ensureFactoryReturnTypesTable } = require('./utils/factoryReturnTypes');
const { ensureGelondongStockTable } = require('./utils/gelondongStock');
const { ensureAccountingTables } = require('./utils/accountingSchema');
const { ensureSuppliersSchema } = require('./utils/supplierMaster');
const { ensureD1Indexes } = require('./utils/d1Indexes');

// Ensure manager-visible password column exists (MySQL + SQLite)
ensurePasswordPlainColumn(db);
ensureSuppliersSchema((err) => {
  if (err) {
    console.error('❌ Gagal menyiapkan skema suppliers:', err.message);
  } else {
    console.log('✅ Skema suppliers siap (nama boleh duplikat, kode unik)');
  }
});
ensureProductTypesTable((err) => {
  if (err) {
    console.error('❌ Gagal menyiapkan tabel product_types:', err.message);
  } else {
    console.log('✅ Tabel product_types siap');
  }
});
ensureFactoryReturnTypesTable((err) => {
  if (err) {
    console.error('❌ Gagal menyiapkan tabel factory_return_types:', err.message);
  } else {
    console.log('✅ Tabel factory_return_types siap');
  }
});
ensureGelondongStockTable((err) => {
  if (err) {
    console.error('❌ Gagal menyiapkan tabel gelondong_stock:', err.message);
  } else {
    console.log('✅ Tabel gelondong_stock siap');
  }
});
ensureAccountingTables((err) => {
  if (err) {
    console.error('❌ Gagal menyiapkan tabel akuntansi:', err.message);
  }
});
ensureD1Indexes((err) => {
  if (err) {
    console.error('❌ Gagal menyiapkan index database:', err.message);
  }
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/purchasing', purchasingRoutes);
app.use('/api/sales/demand-forecast', demandForecastRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/accounting', accountingRoutes);
app.use('/api/accounting', accountingFormalRoutes);
app.use('/api/manager', managerRoutes);
app.use('/api/purchasing', stockRoutes);

// Health check
app.get('/api/health', (req, res) => {
  const info = db.adapterInfo || { type: 'unknown' };
  db.get('SELECT 1 AS ok', [], (err) => {
    res.json({
      status: err ? 'ERROR' : 'OK',
      message: err ? 'Database connection failed' : 'Server is running',
      database: {
        type: info.type,
        ...(info.type === 'mysql'
          ? { host: info.host, port: info.port, name: info.database }
          : { path: info.path }),
        connected: !err,
        error: err ? err.message : undefined,
      },
    });
  });
});

// Serve built React app (LAN mode — satu port untuk frontend + API)
if (SERVE_CLIENT) {
  const indexHtmlPath = path.join(clientBuildPath, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    console.error('❌ client/build/index.html tidak ditemukan.');
    console.error('   Jalankan: npm run build:client');
    console.error('   Atau double-klik START_EVERYTHING.bat (akan build otomatis).');
    process.exit(1);
  }
  app.use(express.static(clientBuildPath));
  app.get(/^\/(?!api).*/, (req, res) => {
    if (!fs.existsSync(indexHtmlPath)) {
      return res.status(503).type('text/plain').send(
        'Frontend build hilang (client/build/index.html). Jalankan: npm run build:client'
      );
    }
    res.sendFile(indexHtmlPath, (err) => {
      if (err) {
        console.error('Gagal kirim index.html:', err.message);
        if (!res.headersSent) {
          res.status(503).type('text/plain').send(
            'Frontend belum siap. Jalankan: npm run build:client'
          );
        }
      }
    });
  });
}

// Start server
if (IS_WORKER) {
  app.listen(8080);
} else {
  const server = app.listen(PORT, HOST, () => {
    const lanIps = getLanIpv4Addresses();
    console.log('='.repeat(50));
    console.log(`✅ Server berjalan di ${HOST}:${PORT}`);
    if (SERVE_CLIENT) {
      console.log(`✅ Mode LAN:    frontend + API di port ${PORT}`);
      console.log(`✅ Lokal:       http://localhost:${PORT}`);
      lanIps.forEach((ip) => {
        console.log(`✅ WiFi/LAN:    http://${ip}:${PORT}`);
      });
    } else {
      console.log(`✅ Lokal:       http://localhost:${PORT}/api/health`);
      lanIps.forEach((ip) => {
        console.log(`✅ WiFi/LAN:    http://${ip}:${PORT}/api/health`);
      });
      console.log('   Untuk akses WiFi, jalankan START_EVERYTHING.bat → pilih mode 2 (LAN)');
    }
    console.log('='.repeat(50));
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`❌ Port ${PORT} sudah digunakan!`);
      console.error('   Tutup aplikasi lain yang menggunakan port ini atau ubah PORT di .env');
    } else {
      console.error('❌ Error starting server:', err);
    }
    process.exit(1);
  });
}

