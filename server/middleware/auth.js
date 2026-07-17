const jwt = require('jsonwebtoken');
const db = require('../database/db');

const JWT_SECRET = process.env.JWT_SECRET || 'flamboyant-secret-key-2024';

// Verify JWT token
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Token tidak ditemukan' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Token tidak valid' });
    }
    req.user = user;
    next();
  });
};

// Check role access (supports multiple roles via user_roles table)
const checkRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Tidak terautentikasi' });
    }

    // Manager always has access
    if (req.user.role === 'manager') {
      return next();
    }

    // Check primary role
    if (allowedRoles.includes(req.user.role)) {
      return next();
    }

    // Check user_roles table for additional roles
    const db = require('../database/db');
    db.all(
      'SELECT role FROM user_roles WHERE user_id = ?',
      [req.user.id],
      (err, roles) => {
        if (err) {
          return res.status(500).json({ error: 'Error memeriksa roles' });
        }

        const userRoles = roles.map(r => r.role);
        const hasAccess = userRoles.some(role => allowedRoles.includes(role));

        if (hasAccess) {
          next();
        } else {
          res.status(403).json({ error: 'Akses ditolak. Role tidak sesuai.' });
        }
      }
    );
  };
};

module.exports = { authenticateToken, checkRole };

