# Sistem Monitoring CV. Flamboyant Plastik

Sistem monitoring untuk manajemen purchasing, sales, dan accounting CV. Flamboyant Plastik.

## Fitur

1. **Autentikasi dengan OTP**
   - Login dengan username dan password
   - Verifikasi OTP yang dikirim ke nomor telepon
   - Setiap role memiliki akses terpisah

2. **Role-based Access Control**
   - **Purchasing**: Mengelola stok masuk
   - **Sales**: Mengelola stok keluar
   - **Accounting**: Mengelola cashflow
   - **Manager**: Akses ke semua modul

3. **Modul Purchasing**
   - Input data stok masuk
   - Informasi: supplier, nama barang, berat, harga, kode, tanggal kedatangan, keterangan

4. **Modul Sales**
   - Input data stok keluar
   - Informasi: customer, tanggal keberangkatan, akun pembayaran, produk, berat, jumlah, harga beli/jual, pendapatan, status pembayaran

5. **Modul Accounting**
   - Manajemen cashflow (pemasukan & pengeluaran)
   - Summary total pemasukan, pengeluaran, dan saldo
   - Filter berdasarkan tipe dan tanggal

## Instalasi

1. Install dependencies untuk backend:
```bash
npm install
```

2. Install dependencies untuk frontend:
```bash
cd client
npm install
```

3. Setup environment variables (opsional):
```bash
cp .env.example .env
```

## Menjalankan Aplikasi

### Development Mode

Jalankan backend dan frontend secara bersamaan:
```bash
npm run dev
```

Atau jalankan secara terpisah:

Backend (port 5000):
```bash
npm run server
```

Frontend (port 3000):
```bash
npm run client
```

## Akun Default

Sistem sudah dilengkapi dengan akun default untuk testing:

- **Manager**: 
  - Username: `manager`
  - Password: `manager123`

- **Purchasing**: 
  - Username: `purchasing`
  - Password: `purchasing123`

- **Sales**: 
  - Username: `sales`
  - Password: `sales123`

- **Accounting**: 
  - Username: `accounting`
  - Password: `accounting123`

**Catatan**: OTP akan ditampilkan di console dan response API untuk development. Untuk production, setup Twilio untuk mengirim SMS.

## Teknologi

- **Backend**: Node.js, Express, SQLite
- **Frontend**: React, TypeScript
- **Authentication**: JWT, OTP (Speakeasy)
- **Database**: SQLite

## Struktur Proyek

```
.
├── server/
│   ├── database/
│   │   └── db.js          # Database setup
│   ├── middleware/
│   │   └── auth.js        # Authentication middleware
│   ├── routes/
│   │   ├── auth.js        # Authentication routes
│   │   ├── purchasing.js  # Purchasing routes
│   │   ├── sales.js       # Sales routes
│   │   ├── accounting.js  # Accounting routes
│   │   └── manager.js     # Manager routes
│   └── index.js           # Server entry point
├── client/
│   ├── src/
│   │   ├── components/    # React components
│   │   ├── context/      # React context
│   │   └── App.tsx        # Main app component
│   └── public/
└── package.json
```

## Catatan Penting

- Database SQLite akan dibuat otomatis saat pertama kali menjalankan server
- OTP untuk development ditampilkan di response API (hapus di production)
- Untuk production, setup Twilio API untuk mengirim SMS OTP
- Semua teks dalam Bahasa Indonesia
- Font menggunakan Times New Roman

