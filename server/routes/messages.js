const express = require('express');
const db = require('../database/db');
const { authenticateToken } = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const router = express.Router();

// Configure multer for file uploads
const uploadsDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const upload = multer({
  dest: uploadsDir,
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

// All routes require authentication
router.use(authenticateToken);

// Get all users for chat
router.get('/users', (req, res) => {
  db.all(
    'SELECT id, username, role FROM users WHERE id != ?',
    [req.user.id],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil data users' });
      }
      res.json({ data: rows });
    }
  );
});

// Get messages between current user and another user
router.get('/chat/:userId', (req, res) => {
  const { userId } = req.params;
  const currentUserId = req.user.id;

  db.all(
    `SELECT m.*, 
     sender.username as sender_name,
     receiver.username as receiver_name
     FROM messages m
     LEFT JOIN users sender ON m.sender_id = sender.id
     LEFT JOIN users receiver ON m.receiver_id = receiver.id
     WHERE (m.sender_id = ? AND m.receiver_id = ?) 
        OR (m.sender_id = ? AND m.receiver_id = ?)
     ORDER BY m.created_at ASC`,
    [currentUserId, userId, userId, currentUserId],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Error mengambil pesan' });
      }
      res.json({ data: rows });
    }
  );
});

// Send text message
router.post('/send', (req, res) => {
  const { receiver_id, message } = req.body;

  if (!receiver_id || !message) {
    return res.status(400).json({ error: 'Receiver ID dan pesan diperlukan' });
  }

  db.run(
    `INSERT INTO messages (sender_id, receiver_id, message, message_type) 
     VALUES (?, ?, ?, 'text')`,
    [req.user.id, receiver_id, message],
    function(err) {
      if (err) {
        return res.status(500).json({ error: 'Error mengirim pesan' });
      }
      res.json({ 
        message: 'Pesan berhasil dikirim',
        id: this.lastID 
      });
    }
  );
});

// Send image message
router.post('/send-image', upload.single('image'), (req, res) => {
  const { receiver_id } = req.body;

  if (!receiver_id || !req.file) {
    return res.status(400).json({ error: 'Receiver ID dan gambar diperlukan' });
  }

  const imageUrl = `/uploads/${req.file.filename}`;

  db.run(
    `INSERT INTO messages (sender_id, receiver_id, message, message_type, image_url) 
     VALUES (?, ?, ?, 'image', ?)`,
    [req.user.id, receiver_id, 'Image', 'image', imageUrl],
    function(err) {
      if (err) {
        return res.status(500).json({ error: 'Error mengirim gambar' });
      }
      res.json({ 
        message: 'Gambar berhasil dikirim',
        id: this.lastID,
        imageUrl 
      });
    }
  );
});


module.exports = router;

