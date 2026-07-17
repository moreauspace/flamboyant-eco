const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const speakeasy = require('speakeasy');
const db = require('../database/db');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'flamboyant-secret-key-2024';

// Generate and send OTP
router.post('/request-otp', (req, res) => {
  const { username } = req.body;

  if (!username) {
    return res.status(400).json({ error: 'Username diperlukan' });
  }

  // Check if user exists
  db.get('SELECT * FROM users WHERE username = ?', [username], (err, user) => {
    if (err) {
      return res.status(500).json({ error: 'Error database' });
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
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    
    db.run(
      'INSERT INTO otp_codes (username, code, expires_at) VALUES (?, ?, ?)',
      [username, simpleOTP, expiresAt],
      function(err) {
        if (err) {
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
      return res.status(500).json({ error: 'Error database' });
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

      console.log('Login successful for user:', username);
      res.json({
        message: 'Login berhasil',
        token,
        user: {
          id: user.id,
          username: user.username,
          role: user.role
        }
      });
    });
  });
});

// Get current user
router.get('/me', authenticateToken, (req, res) => {
  db.get('SELECT id, username, role, phone_number FROM users WHERE id = ?', [req.user.id], (err, user) => {
    if (err) {
      return res.status(500).json({ error: 'Error database' });
    }
    res.json({ user });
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
      return res.status(500).json({ error: 'Error database' });
    }

    if (!user) {
      // Don't reveal if user exists or not for security
      return res.json({ 
        message: 'Jika username terdaftar, OTP telah dikirim ke nomor telepon Anda',
        // Don't return phone number in production
      });
    }

    // Generate OTP
    const simpleOTP = Math.floor(100000 + Math.random() * 900000).toString();

    // Store OTP in database (expires in 10 minutes for password reset)
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    
    // Mark old OTPs as used for this username (password reset)
    db.run(
      'UPDATE otp_codes SET used = 1 WHERE username = ? AND used = 0',
      [username],
      (err) => {
        if (err) {
          console.error('Error updating old OTPs:', err);
        }
      }
    );

    // Insert new OTP
    db.run(
      'INSERT INTO otp_codes (username, code, expires_at, used) VALUES (?, ?, ?, 0)',
      [username, simpleOTP, expiresAt],
      function(err) {
        if (err) {
          console.error('Error saving OTP:', err);
          return res.status(500).json({ error: 'Error menyimpan OTP' });
        }

        // In production, send OTP via SMS using Twilio
        // For now, we'll return it in the response (remove this in production)
        console.log(`Password Reset OTP untuk ${username}: ${simpleOTP}`);
        
        res.json({ 
          message: 'Jika username terdaftar, OTP telah dikirim ke nomor telepon Anda',
          // Remove this in production - only for development
          otp: simpleOTP,
          phone_number: user.phone_number
        });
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

  // Check if OTP is valid and not expired
  db.get(
    'SELECT * FROM otp_codes WHERE username = ? AND code = ? AND used = 0 AND expires_at > datetime("now") ORDER BY id DESC LIMIT 1',
    [username, otp],
    (err, otpRecord) => {
      if (err) {
        console.error('Database error:', err);
        return res.status(500).json({ error: 'Error database' });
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

  // Verify OTP again
  db.get(
    'SELECT * FROM otp_codes WHERE username = ? AND code = ? AND used = 0 AND expires_at > datetime("now") ORDER BY id DESC LIMIT 1',
    [username, otp],
    (err, otpRecord) => {
      if (err) {
        console.error('Database error:', err);
        return res.status(500).json({ error: 'Error database' });
      }

      if (!otpRecord) {
        return res.status(401).json({ error: 'OTP tidak valid atau sudah kadaluarsa' });
      }

      // Check if user exists
      db.get('SELECT * FROM users WHERE username = ?', [username], (err, user) => {
        if (err) {
          console.error('Database error:', err);
          return res.status(500).json({ error: 'Error database' });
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

          // Update password
          db.run(
            'UPDATE users SET password = ? WHERE username = ?',
            [hashedPassword, username],
            function(err) {
              if (err) {
                console.error('Database error:', err);
                return res.status(500).json({ error: 'Error update password' });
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

