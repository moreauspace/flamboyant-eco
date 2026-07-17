# 🔧 FIX LOGIN ERROR - Panduan Lengkap

## Masalah: Login Error "Tidak dapat terhubung ke server"

**Penyebab:** Server backend tidak berjalan di port 5000

## ✅ SOLUSI - Ikuti Langkah Berikut:

### Langkah 1: Buka Terminal Baru
Buka PowerShell atau Command Prompt di folder project:
```
d:\Cursor Code\Project Stok Flamboyant
```

### Langkah 2: Jalankan Server
Pilih salah satu cara:

**Cara A - Menggunakan npm (RECOMMENDED):**
```bash
npm run server
```

**Cara B - Menggunakan file batch:**
Double-click file `START_SERVER.bat`

**Cara C - Manual:**
```bash
node server/index.js
```

### Langkah 3: Verifikasi Server Berjalan
Setelah menjalankan server, Anda harus melihat:
```
==================================================
✅ Server berjalan di port 5000
✅ Health check: http://localhost:5000/api/health
✅ Login endpoint: http://localhost:5000/api/auth/login
==================================================
Database connected successfully
Database initialization completed
```

### Langkah 4: Test Server
Buka browser dan akses: http://localhost:5000/api/health
Harus muncul: `{"status":"OK","message":"Server is running"}`

### Langkah 5: Login
Sekarang coba login dengan:
- Username: `purchasing`
- Password: `purchasing123`

## ⚠️ TROUBLESHOOTING

### Error: "Port 5000 sudah digunakan"
**Solusi:** 
1. Tutup aplikasi lain yang menggunakan port 5000
2. Atau ubah PORT di file `.env` (jika ada)

### Error: "Cannot find module"
**Solusi:**
```bash
npm install
```

### Error: "Database error"
**Solusi:**
1. Hapus file `server/database/flamboyant.db`
2. Restart server (database akan dibuat ulang otomatis)

### Server tidak start
**Cek:**
1. Node.js terinstall? Cek dengan: `node --version`
2. Dependencies terinstall? Jalankan: `npm install`
3. Tidak ada error di terminal saat start server

## 📝 CATATAN PENTING

**Server HARUS berjalan sebelum login!**

- Server berjalan di **port 5000**
- Frontend (React) berjalan di **port 3000**
- Frontend akan proxy request ke server di port 5000

**Jangan tutup terminal server!** Biarkan tetap berjalan saat menggunakan aplikasi.

## 🎯 Quick Test

Jalankan script ini untuk test:
```bash
node check-server.js
```

Jika muncul "✅ Server is running!" berarti server OK.
Jika muncul "❌ Server is NOT running" berarti server belum start.

