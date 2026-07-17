# ⚡ SQL Quick Reference - Flamboyant Project

## 🚀 Cara Mengakses SQL

```bash
# Double-click file ini:
SQL_ACCESS.bat

# Atau via command line:
node server/database/sql-access.js
```

## 📋 Command SQL Access Tool

| Command | Deskripsi |
|---------|-----------|
| `.tables` | Lihat semua tabel |
| `.schema <table>` | Lihat struktur tabel |
| `.help` | Tampilkan bantuan |
| `.exit` / `.quit` | Keluar |

## 🔍 Query Dasar

### SELECT (Membaca Data)

```sql
-- Lihat semua data
SELECT * FROM users;

-- Lihat kolom tertentu
SELECT username, role FROM users;

-- Dengan kondisi
SELECT * FROM users WHERE role = 'purchasing';

-- Hitung jumlah
SELECT COUNT(*) FROM users;

-- Urutkan
SELECT * FROM incoming_stock ORDER BY arrival_date DESC;

-- Batasi hasil
SELECT * FROM incoming_stock LIMIT 10;
```

### INSERT (Tambah Data)

```sql
INSERT INTO users (username, password, role, phone_number) 
VALUES ('newuser', '$2a$10$...', 'purchasing', '+6289999999999');
```

### UPDATE (Ubah Data)

```sql
UPDATE users 
SET phone_number = '+6288888888888' 
WHERE username = 'purchasing';
```

### DELETE (Hapus Data)

```sql
DELETE FROM users WHERE username = 'newuser';
```

⚠️ **PERINGATAN:** Selalu gunakan WHERE pada UPDATE/DELETE!

## 📊 Query Lanjutan

### JOIN (Gabung Tabel)

```sql
-- Stok masuk dengan nama user
SELECT i.*, u.username 
FROM incoming_stock i
JOIN users u ON i.created_by = u.id;
```

### GROUP BY (Kelompokkan)

```sql
-- Total per supplier
SELECT supplier_name, SUM(total_price) as total
FROM incoming_stock
GROUP BY supplier_name;
```

### WHERE dengan Kondisi

```sql
-- Lebih dari
WHERE total_price > 1000000

-- Antara tanggal
WHERE arrival_date BETWEEN '2024-01-01' AND '2024-01-31'

-- Pencarian
WHERE username LIKE '%admin%'

-- Multiple kondisi
WHERE role = 'purchasing' AND created_at > '2024-01-01'
```

## 📁 Tabel di Database Flamboyant

1. **users** - Data pengguna
2. **incoming_stock** - Stok masuk (Purchasing)
3. **outgoing_stock** - Stok keluar (Sales)
4. **cashflow** - Pemasukan & pengeluaran
5. **stock** - Manajemen stok
6. **stock_transactions** - Transaksi stok
7. **messages** - Pesan antar user
8. **otp_codes** - Kode OTP

## 💡 Contoh Query Praktis

### Laporan Stok Masuk Bulan Ini
```sql
SELECT * FROM incoming_stock
WHERE strftime('%Y-%m', arrival_date) = strftime('%Y-%m', 'now')
ORDER BY arrival_date DESC;
```

### Total Cashflow
```sql
SELECT type, SUM(amount) as total
FROM cashflow
GROUP BY type;
```

### Stok Paling Sering Dibeli
```sql
SELECT goods_name, COUNT(*) as frekuensi, SUM(weight) as total_berat
FROM incoming_stock
GROUP BY goods_name
ORDER BY frekuensi DESC;
```

### User Activity
```sql
SELECT u.username, u.role,
       COUNT(DISTINCT i.id) as stok_masuk,
       COUNT(DISTINCT o.id) as stok_keluar
FROM users u
LEFT JOIN incoming_stock i ON u.id = i.created_by
LEFT JOIN outgoing_stock o ON u.id = o.created_by
GROUP BY u.id;
```

## 🎯 Fungsi SQL Umum

| Fungsi | Contoh | Hasil |
|--------|--------|-------|
| `COUNT()` | `SELECT COUNT(*) FROM users;` | Jumlah baris |
| `SUM()` | `SELECT SUM(total_price) FROM incoming_stock;` | Total nilai |
| `AVG()` | `SELECT AVG(price_per_kg) FROM incoming_stock;` | Rata-rata |
| `MAX()` | `SELECT MAX(total_price) FROM incoming_stock;` | Nilai maksimum |
| `MIN()` | `SELECT MIN(total_price) FROM incoming_stock;` | Nilai minimum |
| `strftime()` | `strftime('%Y-%m', date)` | Format tanggal |

## ⚠️ Tips Penting

✅ **DO:**
- Selalu gunakan WHERE pada UPDATE/DELETE
- Test dengan SELECT sebelum UPDATE/DELETE
- Backup database sebelum operasi besar

❌ **DON'T:**
- Jangan hapus tanpa WHERE
- Jangan update tanpa WHERE
- Jangan hardcode password

## 🔗 Relasi Tabel

- `incoming_stock.created_by` → `users.id`
- `outgoing_stock.created_by` → `users.id`
- `cashflow.created_by` → `users.id`
- `stock_transactions.stock_id` → `stock.id`

---

**Untuk panduan lengkap, lihat:** `SQL_GUIDE.md`
