const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors({
  origin: ['http://localhost:3000', 'http://127.0.0.1:3000'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Import routes
const authRoutes = require('./routes/auth');
const purchasingRoutes = require('./routes/purchasing');
const salesRoutes = require('./routes/sales');
const accountingRoutes = require('./routes/accounting');
const managerRoutes = require('./routes/manager');
const stockRoutes = require('./routes/stock');
const db = require('./database/db');

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/purchasing', purchasingRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/accounting', accountingRoutes);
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

// Start server
const server = app.listen(PORT, () => {
  console.log('='.repeat(50));
  console.log(`✅ Server berjalan di port ${PORT}`);
  console.log(`✅ Health check: http://localhost:${PORT}/api/health`);
  console.log(`✅ Login endpoint: http://localhost:${PORT}/api/auth/login`);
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

