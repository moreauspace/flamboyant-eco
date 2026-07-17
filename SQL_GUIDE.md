# 📚 Panduan SQL - Cara Kerja SQL di Project Flamboyant

## Apa itu SQL?

**SQL (Structured Query Language)** adalah bahasa pemrograman yang digunakan untuk mengelola dan memanipulasi data dalam database relasional. SQL memungkinkan Anda untuk:

- **Membaca data** (SELECT)
- **Menambah data** (INSERT)
- **Mengubah data** (UPDATE)
- **Menghapus data** (DELETE)
- **Membuat struktur database** (CREATE TABLE, ALTER TABLE)

## Konsep Dasar SQL

### 1. **Database & Tabel**

Database seperti **lemari arsip**, dan tabel seperti **laci-laci** di dalam lemari tersebut.

```
Database: flamboyant.db
├── Tabel: users
├── Tabel: incoming_stock
├── Tabel: outgoing_stock
├── Tabel: cashflow
├── Tabel: stock
└── Tabel: stock_transactions
```

### 2. **Baris (Rows) & Kolom (Columns)**

Setiap tabel memiliki:
- **Kolom (Columns)**: Nama field/data (contoh: `username`, `password`, `role`)
- **Baris (Rows)**: Data aktual (contoh: satu user dengan username "purchasing")

**Contoh tabel `users`:**
```
id | username    | password | role       | phone_number
---|-------------|----------|------------|------------------
1  | purchasing  | $2a$...  | purchasing | +6281111111111
2  | sales       | $2a$...  | sales      | +6282222222222
3  | accounting  | $2a$...  | accounting | +6283333333333
4  | manager     | $2a$...  | manager    | +6281234567890
```

## Operasi SQL Dasar

### 1. **SELECT - Membaca Data**

**Sintaks:**
```sql
SELECT kolom1, kolom2, ... FROM nama_tabel WHERE kondisi;
```

**Contoh:**

```sql
-- Lihat semua user
SELECT * FROM users;

-- Lihat hanya username dan role
SELECT username, role FROM users;

-- Lihat user dengan role 'purchasing'
SELECT * FROM users WHERE role = 'purchasing';

-- Hitung jumlah user
SELECT COUNT(*) FROM users;

-- Lihat stok masuk bulan ini
SELECT * FROM incoming_stock 
WHERE arrival_date >= date('now', 'start of month');
```

### 2. **INSERT - Menambah Data**

**Sintaks:**
```sql
INSERT INTO nama_tabel (kolom1, kolom2, ...) VALUES (nilai1, nilai2, ...);
```

**Contoh:**

```sql
-- Tambah user baru
INSERT INTO users (username, password, role, phone_number) 
VALUES ('newuser', '$2a$10$...', 'purchasing', '+6289999999999');

-- Tambah stok masuk
INSERT INTO incoming_stock 
(supplier_name, goods_name, weight, price_per_kg, total_price, code, arrival_date, created_by)
VALUES 
('Supplier ABC', 'Plastik PP', 100.5, 15000, 1507500, 'PP-001', '2024-01-15', 1);
```

### 3. **UPDATE - Mengubah Data**

**Sintaks:**
```sql
UPDATE nama_tabel SET kolom1 = nilai1, kolom2 = nilai2 WHERE kondisi;
```

**Contoh:**

```sql
-- Ubah nomor telepon user
UPDATE users 
SET phone_number = '+6288888888888' 
WHERE username = 'purchasing';

-- Ubah harga per kg stok masuk
UPDATE incoming_stock 
SET price_per_kg = 16000, total_price = weight * 16000 
WHERE id = 1;
```

### 4. **DELETE - Menghapus Data**

**Sintaks:**
```sql
DELETE FROM nama_tabel WHERE kondisi;
```

**Contoh:**

```sql
-- Hapus user tertentu
DELETE FROM users WHERE username = 'newuser';

-- Hapus stok masuk yang sudah di-return
DELETE FROM incoming_stock WHERE is_return_goods = 1;
```

⚠️ **PERINGATAN:** Hati-hati dengan DELETE! Selalu gunakan WHERE clause, atau semua data akan terhapus!

## Query Lanjutan

### 1. **JOIN - Menggabungkan Tabel**

Menggabungkan data dari beberapa tabel menggunakan foreign key.

**Contoh:**

```sql
-- Lihat stok masuk beserta nama user yang membuatnya
SELECT 
    i.*, 
    u.username, 
    u.role 
FROM incoming_stock i
JOIN users u ON i.created_by = u.id;

-- Lihat cashflow dengan nama user
SELECT 
    c.*, 
    u.username 
FROM cashflow c
JOIN users u ON c.created_by = u.id
ORDER BY c.date DESC;
```

### 2. **GROUP BY - Mengelompokkan Data**

Mengelompokkan data dan melakukan perhitungan.

**Contoh:**

```sql
-- Total stok masuk per supplier
SELECT 
    supplier_name, 
    COUNT(*) as jumlah_transaksi,
    SUM(weight) as total_berat,
    SUM(total_price) as total_harga
FROM incoming_stock
GROUP BY supplier_name;

-- Total cashflow per bulan
SELECT 
    strftime('%Y-%m', date) as bulan,
    type,
    SUM(amount) as total
FROM cashflow
GROUP BY bulan, type
ORDER BY bulan DESC;
```

### 3. **WHERE dengan Kondisi Kompleks**

**Contoh:**

```sql
-- Stok masuk dengan harga di atas 1 juta
SELECT * FROM incoming_stock 
WHERE total_price > 1000000;

-- Stok masuk antara tanggal tertentu
SELECT * FROM incoming_stock 
WHERE arrival_date BETWEEN '2024-01-01' AND '2024-01-31';

-- User dengan role tertentu atau username tertentu
SELECT * FROM users 
WHERE role IN ('purchasing', 'sales') 
   OR username LIKE '%admin%';
```

### 4. **ORDER BY - Mengurutkan Data**

**Contoh:**

```sql
-- Urutkan stok masuk berdasarkan tanggal (terbaru dulu)
SELECT * FROM incoming_stock 
ORDER BY arrival_date DESC;

-- Urutkan user berdasarkan role, lalu username
SELECT * FROM users 
ORDER BY role, username;
```

### 5. **LIMIT - Membatasi Jumlah Hasil**

**Contoh:**

```sql
-- 10 stok masuk terbaru
SELECT * FROM incoming_stock 
ORDER BY created_at DESC 
LIMIT 10;

-- 5 user pertama
SELECT * FROM users 
LIMIT 5;
```

## Contoh Query Praktis untuk Project Flamboyant

### 1. **Laporan Stok Masuk Bulan Ini**

```sql
SELECT 
    supplier_name,
    goods_name,
    weight,
    price_per_kg,
    total_price,
    arrival_date
FROM incoming_stock
WHERE strftime('%Y-%m', arrival_date) = strftime('%Y-%m', 'now')
ORDER BY arrival_date DESC;
```

### 2. **Total Pendapatan vs Pengeluaran**

```sql
SELECT 
    type,
    SUM(amount) as total
FROM cashflow
GROUP BY type;
```

### 3. **Stok yang Paling Sering Dibeli**

```sql
SELECT 
    goods_name,
    COUNT(*) as frekuensi,
    SUM(weight) as total_berat,
    AVG(price_per_kg) as harga_rata_rata
FROM incoming_stock
GROUP BY goods_name
ORDER BY frekuensi DESC;
```

### 4. **User Activity (Siapa yang paling aktif)**

```sql
SELECT 
    u.username,
    u.role,
    COUNT(DISTINCT i.id) as stok_masuk,
    COUNT(DISTINCT o.id) as stok_keluar,
    COUNT(DISTINCT c.id) as cashflow
FROM users u
LEFT JOIN incoming_stock i ON u.id = i.created_by
LEFT JOIN outgoing_stock o ON u.id = o.created_by
LEFT JOIN cashflow c ON u.id = c.created_by
GROUP BY u.id, u.username, u.role;
```

### 5. **Stok dengan Return Goods**

```sql
SELECT 
    supplier_name,
    goods_name,
    return_reason,
    arrival_date
FROM incoming_stock
WHERE is_return_goods = 1
ORDER BY arrival_date DESC;
```

## Cara Menggunakan SQL Access Tool

### 1. **Jalankan SQL Access Tool**

**Cara 1 - Menggunakan Batch File:**
```
Double-click: SQL_ACCESS.bat
```

**Cara 2 - Menggunakan Command Line:**
```bash
node server/database/sql-access.js
```

### 2. **Command yang Tersedia**

- `.tables` - Lihat semua tabel
- `.schema <table>` - Lihat struktur tabel
- `.help` - Tampilkan bantuan
- `.exit` atau `.quit` - Keluar

### 3. **Contoh Penggunaan**

```
SQL> .tables

Tables:
  - cashflow
  - incoming_stock
  - messages
  - month_closures
  - otp_codes
  - outgoing_stock
  - stock
  - stock_transactions
  - users

SQL> .schema users

Schema for table "users":
  id                  INTEGER         NOT NULL
  username            TEXT            NOT NULL
  password            TEXT            NOT NULL
  role                TEXT            NOT NULL
  phone_number        TEXT            NOT NULL
  created_at          DATETIME

SQL> SELECT username, role FROM users;

username         | role
-----------------|------------
purchasing       | purchasing
sales            | sales
accounting       | accounting
manager          | manager

(4 rows)

SQL> .exit
```

## Tips & Best Practices

### ✅ **DO (Lakukan):**

1. **Selalu gunakan WHERE pada UPDATE/DELETE**
   ```sql
   UPDATE users SET phone_number = '123' WHERE id = 1;  -- ✅ Benar
   ```

2. **Gunakan parameterized queries** (di code, bukan di SQL tool)
   ```javascript
   // ✅ Benar - di code
   db.run('INSERT INTO users (username) VALUES (?)', [username]);
   ```

3. **Backup database sebelum operasi besar**
   ```bash
   # Copy file database
   copy server\database\flamboyant.db server\database\flamboyant.db.backup
   ```

4. **Test query dengan SELECT sebelum UPDATE/DELETE**
   ```sql
   -- Test dulu
   SELECT * FROM users WHERE username = 'test';
   -- Baru hapus jika benar
   DELETE FROM users WHERE username = 'test';
   ```

### ❌ **DON'T (Jangan):**

1. **Jangan hapus tanpa WHERE**
   ```sql
   DELETE FROM users;  -- ❌ Akan hapus SEMUA user!
   ```

2. **Jangan update tanpa WHERE**
   ```sql
   UPDATE users SET role = 'manager';  -- ❌ Semua user jadi manager!
   ```

3. **Jangan hardcode password di SQL**
   ```sql
   -- ❌ Jangan lakukan ini
   INSERT INTO users (password) VALUES ('plaintext123');
   ```

## Struktur Database Flamboyant

### Tabel Utama:

1. **users** - Data pengguna sistem
2. **incoming_stock** - Stok masuk (Purchasing)
3. **outgoing_stock** - Stok keluar (Sales)
4. **cashflow** - Pemasukan & pengeluaran (Accounting)
5. **stock** - Manajemen stok
6. **stock_transactions** - Transaksi stok
7. **messages** - Pesan antar user
8. **otp_codes** - Kode OTP untuk login

### Relasi (Foreign Keys):

- `incoming_stock.created_by` → `users.id`
- `outgoing_stock.created_by` → `users.id`
- `cashflow.created_by` → `users.id`
- `stock.created_by` → `users.id`
- `stock_transactions.stock_id` → `stock.id`
- `stock_transactions.created_by` → `users.id`

## Referensi Cepat

| Operasi | Sintaks |
|---------|---------|
| Lihat semua data | `SELECT * FROM tabel;` |
| Lihat dengan kondisi | `SELECT * FROM tabel WHERE kolom = nilai;` |
| Tambah data | `INSERT INTO tabel (kolom) VALUES (nilai);` |
| Ubah data | `UPDATE tabel SET kolom = nilai WHERE kondisi;` |
| Hapus data | `DELETE FROM tabel WHERE kondisi;` |
| Hitung jumlah | `SELECT COUNT(*) FROM tabel;` |
| Jumlahkan | `SELECT SUM(kolom) FROM tabel;` |
| Rata-rata | `SELECT AVG(kolom) FROM tabel;` |
| Gabung tabel | `SELECT * FROM t1 JOIN t2 ON t1.id = t2.id;` |
| Urutkan | `SELECT * FROM tabel ORDER BY kolom DESC;` |
| Batasi hasil | `SELECT * FROM tabel LIMIT 10;` |

## Troubleshooting

### Error: "no such table"
- Pastikan tabel sudah dibuat (jalankan server sekali untuk inisialisasi)
- Cek nama tabel dengan `.tables`

### Error: "no such column"
- Cek struktur tabel dengan `.schema <table>`
- Pastikan nama kolom benar (case-sensitive di SQLite)

### Error: "FOREIGN KEY constraint failed"
- Pastikan nilai yang di-insert ada di tabel referensi
- Contoh: `created_by` harus ada di tabel `users`

---

**Selamat belajar SQL!** 🎉

Untuk pertanyaan lebih lanjut, gunakan SQL Access Tool dan eksperimen dengan query-query di atas.
