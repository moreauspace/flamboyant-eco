# Cara Menjalankan Server

## Quick Start

1. **Jalankan server backend:**
   ```bash
   npm run server
   ```
   Atau gunakan file `START_SERVER.bat` (double-click)

2. **Jalankan client (di terminal terpisah):**
   ```bash
   npm run client
   ```

3. **Atau jalankan keduanya sekaligus:**
   ```bash
   npm run dev
   ```

## Kredensial Login

- **Purchasing:** username: `purchasing` / password: `purchasing123`
- **Sales:** username: `sales` / password: `sales123`
- **Accounting:** username: `accounting` / password: `accounting123`
- **Manager:** username: `manager` / password: `manager123`

## Troubleshooting

Jika login error "Tidak dapat terhubung ke server":
1. Pastikan server berjalan di port 5000
2. Cek terminal untuk pesan "Server berjalan di port 5000"
3. Buka browser dan akses: http://localhost:5000/api/health
4. Jika tidak bisa diakses, cek firewall atau port yang digunakan

