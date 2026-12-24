const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const speakeasy = require('speakeasy');
const db = require('../database/db');
const { authenticateToken } = require('../middleware/auth');
const { sendPasswordResetOtpEmail, isEmailConfigured } = require('../utils/email');
const { publicDbError } = require('../utils/dbError');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'flamboyant-secret-key-2024';

/** Format local time as MySQL/SQLite DATETIME: YYYY-MM-DD HH:MM:SS */
function toSqlDateTime(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// Generate and send OTP
router.post('/request-otp', (req, res) => {
  const { username } = req.body;

  if (!username) {
    return res.status(400).json({ error: 'Username diperlukan' });
  }

  // Check if user exists
  db.get('SELECT * FROM users WHERE username = ?', [username], (err, user) => {
    if (err) {
      return res.status(500).json({ error: publicDbError(err, 'Error database') });
    }

    if (!user) {
      return res.status(404).json({ error: 'User tidak ditemukan' });
    }

    // Generate OTP
    const secret = speakeasy.generateSecret({ length: 20 });
    const otp = speakeasy.totp({
      secret: secret.base32,
      encoding: 'base32',
      step: 300 // 5 minutes
    });

    // For demo purposes, we'll use a simple 6-digit OTP
    const simpleOTP = Math.floor(100000 + Math.random() * 900000).toString();

    // Store OTP in database (expires in 5 minutes)
    const expiresAt = toSqlDateTime(new Date(Date.now() + 5 * 60 * 1000));
    
    db.run(
      'INSERT INTO otp_codes (username, code, expires_at) VALUES (?, ?, ?)',
      [username, simpleOTP, expiresAt],
      function(err) {
        if (err) {
          console.error('Error saving OTP:', err);
          return res.status(500).json({ error: 'Error menyimpan OTP' });
        }

        // In production, send OTP via SMS using Twilio
        // For now, we'll return it in the response (remove this in production)
        console.log(`OTP untuk ${username}: ${simpleOTP}`);
        
        res.json({ 
          message: 'OTP telah dikirim ke nomor telepon Anda',
          // Remove this in production - only for development
          otp: simpleOTP,
          phone_number: user.phone_number
        });
      }
    );
  });
});

// Login without OTP
router.post('/login', (req, res) => {
  const { username, password } = req.body;

  console.log('Login attempt:', { username, hasPassword: !!password });

  if (!username || !password) {
    return res.status(400).json({ error: 'Username dan password diperlukan' });
  }

  // Check user
  db.get('SELECT * FROM users WHERE username = ?', [username], (err, user) => {
    if (err) {
      console.error('Database error:', err);
      return res.status(500).json({ error: publicDbError(err, 'Error database') });
    }

    if (!user) {
      console.log('User not found:', username);
      return res.status(401).json({ error: 'Username atau password salah' });
    }

    // Verify password
    bcrypt.compare(password, user.password, (err, isMatch) => {
      if (err) {
        console.error('Bcrypt error:', err);
        return res.status(500).json({ error: 'Error verifikasi password' });
      }

      if (!isMatch) {
        console.log('Password mismatch for user:', username);
        return res.status(401).json({ error: 'Username atau password salah' });
      }

      // Generate JWT token
      const token = jwt.sign(
        { id: user.id, username: user.username, role: user.role },
        JWT_SECRET,
        { expiresIn: '24h' }
      );

      db.all('SELECT role FROM user_roles WHERE user_id = ?', [user.id], (rolesErr, roleRows) => {
        if (rolesErr) {
          console.error('Error fetching user roles:', rolesErr);
          return res.status(500).json({ error: publicDbError(rolesErr, 'Error database') });
        }

        const extraRoles = (roleRows || []).map((row) => row.role);
        const roles = Array.from(new Set([user.role, ...extraRoles]));

        console.log('Login successful for user:', username);
        res.json({
          message: 'Login berhasil',
          token,
          user: {
            id: user.id,
            username: user.username,
            role: user.role,
            roles,
          },
        });
      });
    });
  });
});

// Get current user
router.get('/me', authenticateToken, (req, res) => {
  db.get('SELECT id, username, role, phone_number FROM users WHERE id = ?', [req.user.id], (err, user) => {
    if (err) {
      return res.status(500).json({ error: publicDbError(err, 'Error database') });
    }
    if (!user) {
      return res.status(404).json({ error: 'User tidak ditemukan' });
    }

    db.all('SELECT role FROM user_roles WHERE user_id = ?', [req.user.id], (rolesErr, roleRows) => {
      if (rolesErr) {
        return res.status(500).json({ error: publicDbError(err, 'Error database') });
      }

      const extraRoles = (roleRows || []).map((row) => row.role);
      const roles = Array.from(new Set([user.role, ...extraRoles]));
      res.json({ user: { ...user, roles } });
    });
  });
});

// Forgot password - Request OTP
router.post('/forgot-password/request', (req, res) => {
  const { username } = req.body;

  if (!username) {
    return res.status(400).json({ error: 'Username diperlukan' });
  }

  // Check if user exists
  db.get('SELECT * FROM users WHERE username = ?', [username], (err, user) => {
    if (err) {
      console.error('Database error:', err);
      return res.status(500).json({ error: publicDbError(err, 'Error database') });
    }

    if (!user) {
      // Don't reveal if user exists or not for security
      return res.json({ 
        message: 'Jika username terdaftar, OTP telah dikirim ke email admin',
      });
    }

    // Generate OTP
    const simpleOTP = Math.floor(100000 + Math.random() * 900000).toString();

    // Store OTP in database (expires in 10 minutes for password reset)
    const expiresAt = toSqlDateTime(new Date(Date.now() + 10 * 60 * 1000));
    
    // Mark old OTPs as used, then insert the new one (must be sequential)
    db.run(
      'UPDATE otp_codes SET used = 1 WHERE username = ? AND used = 0',
      [username],
      (err) => {
        if (err) {
          console.error('Error updating old OTPs:', err);
          return res.status(500).json({ error: 'Error menyimpan OTP' });
        }

        db.run(
          'INSERT INTO otp_codes (username, code, expires_at, used) VALUES (?, ?, ?, 0)',
          [username, simpleOTP, expiresAt],
          function(insertErr) {
            if (insertErr) {
              console.error('Error saving OTP:', insertErr);
              return res.status(500).json({ error: 'Error menyimpan OTP' });
            }

            console.log(`Password Reset OTP untuk ${username}: ${simpleOTP}`);

            if (!isEmailConfigured()) {
              console.error('RESEND_API_KEY / SMTP_PASS belum diisi — OTP tidak bisa dikirim ke email');
              return res.status(500).json({
                error: 'Pengiriman email belum dikonfigurasi. Isi RESEND_API_KEY di file .env',
              });
            }

            sendPasswordResetOtpEmail({ username, otp: simpleOTP, expiresMinutes: 10 })
              .then((sent) => {
                console.log(`OTP dikirim ke ${sent.to} via ${sent.provider} (messageId: ${sent.messageId})`);
                res.json({
                  message: 'Jika username terdaftar, OTP telah dikirim ke email admin',
                  emailSent: true,
                });
              })
              .catch((mailErr) => {
                console.error('Gagal kirim OTP email:', mailErr.message);
                res.status(500).json({
                  error: 'Gagal mengirim OTP ke email. Periksa RESEND_API_KEY di .env',
                });
              });
          }
        );
      }
    );
  });
});

// Forgot password - Verify OTP
router.post('/forgot-password/verify-otp', (req, res) => {
  const { username, otp } = req.body;

  if (!username || !otp) {
    return res.status(400).json({ error: 'Username dan OTP diperlukan' });
  }

  const now = toSqlDateTime();

  // Check if OTP is valid and not expired
  db.get(
    'SELECT * FROM otp_codes WHERE username = ? AND code = ? AND used = 0 AND expires_at > ? ORDER BY id DESC LIMIT 1',
    [username, otp, now],
    (err, otpRecord) => {
      if (err) {
        console.error('Database error:', err);
        return res.status(500).json({ error: publicDbError(err, 'Error database') });
      }

      if (!otpRecord) {
        return res.status(401).json({ error: 'OTP tidak valid atau sudah kadaluarsa' });
      }

      res.json({ 
        message: 'OTP berhasil diverifikasi',
      });
    }
  );
});

// Forgot password - Reset password
router.post('/forgot-password/reset', (req, res) => {
  const { username, otp, newPassword } = req.body;

  if (!username || !otp || !newPassword) {
    return res.status(400).json({ error: 'Username, OTP, dan password baru diperlukan' });
  }

  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'Password minimal 6 karakter' });
  }

  const now = toSqlDateTime();

  // Verify OTP again
  db.get(
    'SELECT * FROM otp_codes WHERE username = ? AND code = ? AND used = 0 AND expires_at > ? ORDER BY id DESC LIMIT 1',
    [username, otp, now],
    (err, otpRecord) => {
      if (err) {
        console.error('Database error:', err);
        return res.status(500).json({ error: publicDbError(err, 'Error database') });
      }

      if (!otpRecord) {
        return res.status(401).json({ error: 'OTP tidak valid atau sudah kadaluarsa' });
      }

      // Check if user exists
      db.get('SELECT * FROM users WHERE username = ?', [username], (err, user) => {
        if (err) {
          console.error('Database error:', err);
          return res.status(500).json({ error: publicDbError(err, 'Error database') });
        }

        if (!user) {
          return res.status(404).json({ error: 'User tidak ditemukan' });
        }

        // Hash new password
        bcrypt.hash(newPassword, 10, (err, hashedPassword) => {
          if (err) {
            console.error('Bcrypt error:', err);
            return res.status(500).json({ error: 'Error hashing password' });
          }

          // Update password (hash for login + plain for manager visibility)
          db.run(
            'UPDATE users SET password = ?, password_plain = ? WHERE username = ?',
            [hashedPassword, newPassword, username],
            function(err) {
              if (err) {
                console.error('Database error:', err);
                return res.status(500).json({ error: publicDbError(err, 'Error update password') });
              }

              // Mark OTP as used
              db.run(
                'UPDATE otp_codes SET used = 1 WHERE id = ?',
                [otpRecord.id],
                (err) => {
                  if (err) {
                    console.error('Error marking OTP as used:', err);
                  }
                }
              );

              console.log(`Password reset successful for user: ${username}`);
              res.json({ 
                message: 'Password berhasil direset. Silakan login dengan password baru.',
              });
            }
          );
        });
      });
    }
  );
});

module.exports = router;

