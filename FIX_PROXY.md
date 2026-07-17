# 🔧 FIX PROXY ERROR - Login Masih Error

## Masalah
Server sudah berjalan tapi login masih error "Tidak dapat terhubung ke server"

## ✅ SOLUSI

### Langkah 1: Install http-proxy-middleware (jika belum)
```bash
cd client
npm install http-proxy-middleware
```

### Langkah 2: RESTART React Dev Server
**PENTING:** Setelah membuat file `setupProxy.js`, React dev server HARUS di-restart!

1. **Stop** React dev server (Ctrl+C di terminal yang menjalankan `npm start`)
2. **Start** lagi:
   ```bash
   cd client
   npm start
   ```

### Langkah 3: Cek Browser Console
Buka browser console (F12) dan coba login lagi. Anda akan melihat log:
- `[PROXY] POST /api/auth/login -> http://localhost:5000/api/auth/login`
- `[PROXY] Response: 200 /api/auth/login`

Jika muncul `[PROXY ERROR]`, berarti ada masalah koneksi ke server.

## ⚠️ TROUBLESHOOTING

### Masih error setelah restart?
1. **Cek server masih berjalan:**
   - Buka: http://localhost:5000/api/health
   - Harus muncul: `{"status":"OK","message":"Server is running"}`

2. **Cek browser console:**
   - Buka Developer Tools (F12)
   - Tab Console
   - Lihat error message yang muncul

3. **Cek Network tab:**
   - Buka Developer Tools (F12)
   - Tab Network
   - Coba login
   - Lihat request ke `/api/auth/login`
   - Cek Status Code dan Response

### Error "Cannot find module 'http-proxy-middleware'"
**Solusi:**
```bash
cd client
npm install http-proxy-middleware
```

### Proxy tidak bekerja
**Alternatif:** Gunakan baseURL langsung di axios:
```javascript
// Di client/src/context/AuthContext.tsx
axios.defaults.baseURL = 'http://localhost:5000';
```

## 📝 CATATAN

File `setupProxy.js` sudah dibuat di `client/src/setupProxy.js`. 
File ini akan otomatis digunakan oleh React saat dev server start.

**PENTING:** Setelah membuat/mengubah `setupProxy.js`, React dev server HARUS di-restart!

