# Diagram Sistem Lengkap — Semua Akun
## CV. Flamboyant Plastik (Monitoring Stok & Keuangan)

Cara pakai: salin blok `mermaid` ke [mermaid.live](https://mermaid.live) → Export PNG/SVG → sisipkan ke laporan TA.

**Akun yang digambarkan:** Manager · Purchasing · Sales · Accounting

---

# BAGIAN A — DIAGRAM UMUM (SEMUA ROLE)

## A1. Use Case Diagram — Seluruh Sistem

```mermaid
flowchart TB
  subgraph Actors
    M((Manager))
    P((Purchasing))
    S((Sales))
    A((Accounting))
  end

  UC0[Login / Logout]

  subgraph UC_P["Modul Purchasing"]
    P1[Lihat Dashboard Purchasing]
    P2[Kelola Stok Gudang]
    P3[Catat / Edit / Hapus Stok Masuk]
    P4[Cetak Nota Pembelian]
    P5[Rekap Pembelian & Rekap Stok]
    P6[Kelola DP Supplier]
    P7[Kelola Daftar Supplier]
    P8[Kelola Jadwal Pengambilan]
    P9[Kelola Jenis Barang]
  end

  subgraph UC_S["Modul Sales"]
    S1[Lihat Dashboard Sales]
    S2[Catat / Edit / Hapus Stok Keluar]
    S3[Cetak Surat Jalan]
    S4[Kelola DP Customer]
    S5[Kelola Tagihan Customer]
    S6[Kelola Daftar Customer]
    S7[Kelola Akun Pembayaran]
  end

  subgraph UC_A["Modul Accounting"]
    A1[Lihat Dashboard Accounting]
    A2[Kelola Cashflow]
    A3[Lihat Laporan Keuangan]
    A4[Kelola Mutasi Bank]
    A5[Kelola Kas Tunai]
    A6[Kelola Kas & Rekening]
    A7[Kelola Presensi]
    A8[Kelola Pembayaran Gaji]
    A9[Kelola Utang Karyawan]
    A10[Kelola Daftar Karyawan]
  end

  subgraph UC_M["Modul Manager"]
    M1[Monitor Overview]
    M2[Monitor Data Purchasing]
    M3[Monitor Data Sales]
    M4[Monitor Data Accounting]
    M5[Kelola Tagihan Supplier]
    M6[Kelola Akun User]
  end

  M & P & S & A --> UC0
  P --> P1 & P2 & P3 & P4 & P5 & P6 & P7 & P8 & P9
  S --> S1 & S2 & S3 & S4 & S5 & S6 & S7
  A --> A1 & A2 & A3 & A4 & A5 & A6 & A7 & A8 & A9 & A10
  M --> M1 & M2 & M3 & M4 & M5 & M6
  M -.->|bypass role| P3
  M -.-> S2
  M -.-> A2
```

## A2. Matriks Hak Akses Role × Fitur

| Fitur | Purchasing | Sales | Accounting | Manager |
|-------|:----------:|:-----:|:----------:|:-------:|
| Login / JWT | ✓ | ✓ | ✓ | ✓ |
| Dashboard role sendiri | ✓ | ✓ | ✓ | ✓ |
| Stok Masuk + Nota + Rekap | ✓ | | | pantau |
| Stock gudang + tutup bulan | ✓ | | | |
| DP Supplier | ✓ | | | |
| Supplier / Jenis Barang / Jadwal | ✓ | | | |
| Stok Keluar + Surat Jalan | | ✓ | | pantau |
| DP Customer | | ✓ | | |
| Tagihan Customer | | ✓ | | |
| Customer / Akun Bayar | | ✓ | | |
| Cashflow | | | ✓ | pantau |
| Laporan / Mutasi / Kas | | | ✓ | |
| Presensi / Gaji / Utang / Karyawan | | | ✓ | |
| Tagihan Supplier | | | | ✓ |
| Kelola User | | | | ✓ |

## A3. Arsitektur 3-Tier

```mermaid
flowchart LR
  subgraph Presentation
    UI[React SPA TypeScript<br/>4 Dashboard Role]
  end
  subgraph Application
    API[Express.js :5000]
    AUTH[JWT + checkRole]
    R1[/api/auth]
    R2[/api/purchasing]
    R3[/api/sales]
    R4[/api/accounting]
    R5[/api/manager]
  end
  subgraph Data
    DB[(MySQL flamboyant)]
  end
  UI --> API --> AUTH
  AUTH --> R1 & R2 & R3 & R4 & R5
  R1 & R2 & R3 & R4 & R5 --> DB
```

## A4. Deployment

```mermaid
flowchart TB
  U1[PC Purchasing]
  U2[PC Sales]
  U3[PC Accounting]
  U4[PC Manager]
  SRV[App Server Node.js<br/>Static build + API :5000]
  MY[(MySQL :3306)]
  U1 & U2 & U3 & U4 -->|LAN HTTP| SRV --> MY
```

## A5. Sequence — Login (semua akun)

```mermaid
sequenceDiagram
  actor U as User (semua role)
  participant Login as Login.tsx
  participant Ctx as AuthContext
  participant API as POST /api/auth/login
  participant DB as users + user_roles

  U->>Login: username + password
  Login->>Ctx: login()
  Ctx->>API: POST
  API->>DB: verifikasi bcrypt
  API->>DB: load roles
  API-->>Ctx: token + user.roles
  Ctx->>Ctx: simpan localStorage
  alt role purchasing
    Login->>U: /purchasing
  else sales
    Login->>U: /sales
  else accounting
    Login->>U: /accounting
  else manager
    Login->>U: /manager
  end
```

## A6. ERD Ringkas Lintas Modul

```mermaid
erDiagram
  USERS ||--o{ USER_ROLES : has
  USERS ||--o{ INCOMING_STOCK : creates
  USERS ||--o{ OUTGOING_STOCK : creates
  USERS ||--o{ SUPPLIER_DP : creates
  USERS ||--o{ CUSTOMER_DP : creates
  USERS ||--o{ CASHFLOW : creates
  SUPPLIERS ||--o{ INCOMING_STOCK : logical_name
  SUPPLIERS ||--o{ SUPPLIER_DP : logical_name
  CUSTOMERS ||--o{ OUTGOING_STOCK : logical_name
  CUSTOMERS ||--o{ CUSTOMER_DP : logical_name
  STOCK ||--o{ STOCK_TRANSACTIONS : logs
  PLANTS ||--o{ EMPLOYEES : has
  PLANTS ||--o{ MONEY_ACCOUNTS : has
  EMPLOYEES ||--o{ ATTENDANCE : has
  EMPLOYEES ||--o{ WEEKLY_PAYROLL : has
  EMPLOYEES ||--o{ EMPLOYEE_DEBTS : has
  MONEY_ACCOUNTS ||--o{ MONEY_MUTATIONS : has
```

---

# BAGIAN B — AKUN PURCHASING

**Menu UI:** Dashboard · Stock · Stok Masuk · DP Supplier · Daftar Supplier · Jadwal Pengambilan · Jenis Barang  
**API:** `/api/purchasing/*`

## B1. Use Case — Purchasing

```mermaid
flowchart LR
  P((Purchasing))
  P --> UC1[Login]
  P --> UC2[Lihat Dashboard]
  P --> UC3[Lihat & Tutup Stok Bulanan]
  P --> UC4[CRUD Stok Masuk]
  P --> UC5[Cetak Nota Pembelian]
  P --> UC6[Rekap Pembelian PDF]
  P --> UC7[Rekap Stok]
  P --> UC8[CRUD DP Supplier]
  P --> UC9[CRUD Supplier]
  P --> UC10[CRUD Jadwal Pengambilan]
  P --> UC11[CRUD Jenis Barang]
  UC4 -.->|include| UC8
  UC5 -.->|include| UC4
```

## B2. Activity — Catat Stok Masuk (lengkap)

```mermaid
flowchart TD
  Start([Mulai]) --> A[Buka Stok Masuk / kalender]
  A --> B[Pilih tanggal kedatangan]
  B --> C[Klik Catat Barang Masuk]
  C --> D[Pilih supplier Nama+Alamat]
  D --> E[Sistem isi Total DP otomatis<br/>Sisa DP = 0 editable]
  E --> F[Isi baris barang]
  F --> G{Ada ongkos?}
  G -->|Ya| H[Centang tonase / non-tonase]
  G -->|Tidak| I[Isi retur opsional]
  H --> I
  I --> J{Validasi OK?}
  J -->|Tidak| F
  J -->|Ya| K[Simpan POST incoming-stock]
  K --> L[Hitung total_price]
  L --> M[Simpan dp_awal & sisa_dp]
  M --> N[Sync stock gudang]
  N --> O[Reconcile DP supplier]
  O --> P[Notifikasi sukses]
  P --> Q{Cetak nota?}
  Q -->|Ya| R[GET print-nota → PNG preview]
  Q -->|Tidak| End([Selesai])
  R --> End
```

## B3. Activity — Kelola DP Supplier

```mermaid
flowchart TD
  Start([Mulai]) --> A[Buka menu DP Supplier]
  A --> B[Pilih supplier Nama+Alamat]
  B --> C[Isi tanggal & jumlah DP]
  C --> D[Simpan POST supplier-dp]
  D --> E[Tampil di ringkasan & riwayat]
  E --> F{Edit / Hapus?}
  F -->|Edit| G[PUT supplier-dp/:id]
  F -->|Hapus| H[DELETE supplier-dp/:id]
  F -->|Selesai| End([Selesai])
  G --> E
  H --> E
```

## B4. Activity — Jadwal Pengambilan

```mermaid
flowchart TD
  Start([Mulai]) --> A[Buka Jadwal Pengambilan]
  A --> B{Master data lengkap?}
  B -->|Belum| C[Isi Sopir / pastikan Supplier ada]
  C --> B
  B -->|Ya| D[Pilih tanggal di kalender]
  D --> E[Tambah jadwal: supplier, sopir, pabrik opsional, jam]
  E --> F[Simpan ke storage jadwal]
  F --> G[Reminder H-1 / H-2]
  G --> End([Selesai])
```

## B5. Sequence — Stok Masuk + DP + Nota

```mermaid
sequenceDiagram
  actor P as Purchasing
  participant UI as IncomingStockCalendar
  participant DP as SupplierDP API
  participant API as purchasing incoming-stock
  participant Nota as print-nota
  participant DB as MySQL

  P->>UI: Pilih supplier
  UI->>DP: GET /supplier-dp/total/:name
  DP->>DB: hitung saldo DP
  DP-->>UI: Total DP, Sisa default 0
  P->>UI: Isi barang + Simpan
  UI->>API: POST /incoming-stock
  API->>DB: INSERT + sync stock + reconcile DP
  API-->>UI: OK
  P->>UI: Cetak nota
  UI->>Nota: GET /print-nota
  Nota->>DB: load items + alamat + DP
  Nota-->>UI: HTML
  UI->>P: Preview PNG
```

## B6. Sequence — Kelola Stock & Tutup Bulan

```mermaid
sequenceDiagram
  actor P as Purchasing
  participant UI as StockManagement
  participant API as /api/purchasing/stock*
  participant DB as stock + month_closures

  P->>UI: Buka Stock
  UI->>API: GET summary / total
  API->>DB: aggregate
  DB-->>UI: stok per jenis
  P->>UI: Tutup bulan
  UI->>API: POST close-month
  API->>DB: INSERT month_closures
  API-->>UI: sukses
```

## B7. Sequence — CRUD Supplier / Jenis Barang

```mermaid
sequenceDiagram
  actor P as Purchasing
  participant UI as SupplierList / ProductTypeList
  participant API as purchasing.js
  participant DB as suppliers / product_types

  P->>UI: Tambah / Edit / Hapus
  UI->>API: POST / PUT / DELETE
  API->>DB: persist
  API-->>UI: hasil
```

## B8. Class Diagram — Domain Purchasing

```mermaid
classDiagram
  class Supplier {
    +supplier_name
    +supplier_code
    +address
  }
  class SupplierDP {
    +amount
    +payment_date
    +status
  }
  class IncomingStock {
    +goods_name
    +weight
    +price_per_kg
    +potongan_persen
    +dp_awal
    +sisa_dp
    +ongkos_*
  }
  class NotaPembelian {
    +items[]
    +final_payment
    +hitungTransfer()
  }
  class Stock {
    +goods_name
    +month
    +year
    +quantity
  }
  class ProductType {
    +name
  }
  class JadwalPengambilan {
    +date
    +supplierId
    +driverId
    +factoryId
    +time
  }
  Supplier "1" --> "*" SupplierDP
  Supplier "1" --> "*" IncomingStock
  IncomingStock "*" --> "1" NotaPembelian : group date+supplier
  IncomingStock --> Stock : sync
  ProductType --> IncomingStock : goods_name
```

---

# BAGIAN C — AKUN SALES

**Menu UI:** Dashboard · Stok Keluar · DP Customer · Tagihan · Daftar Customer · Daftar Akun Pembayaran  
**API:** `/api/sales/*`

## C1. Use Case — Sales

```mermaid
flowchart LR
  S((Sales))
  S --> U1[Login]
  S --> U2[Lihat Dashboard]
  S --> U3[CRUD Stok Keluar]
  S --> U4[Potong Stok]
  S --> U5[Cetak Surat Jalan]
  S --> U6[CRUD DP Customer]
  S --> U7[Lihat Tagihan]
  S --> U8[Bayar Sebagian Tagihan]
  S --> U9[Pelunasan Tagihan]
  S --> U10[Cetak Tanda Terima]
  S --> U11[CRUD Customer]
  S --> U12[CRUD Akun Pembayaran]
```

## C2. Activity — Catat Stok Keluar

```mermaid
flowchart TD
  Start([Mulai]) --> A[Buka Stok Keluar]
  A --> B[Pilih tanggal & customer]
  B --> C[Isi produk, berat, harga, akun bayar]
  C --> D[Isi DP / Sisa DP]
  D --> E[Isi data surat jalan opsional]
  E --> F{Potong stok dulu?}
  F -->|Ya| G[POST /potong-stok]
  F -->|Tidak| H[POST /outgoing-stock]
  G --> H
  H --> I[Kurangi stock + reconcile DP customer]
  I --> J{Cetak surat jalan?}
  J -->|Ya| K[Generate HTML surat jalan]
  J -->|Tidak| End([Selesai])
  K --> End
```

## C3. Activity — Tagihan Customer

```mermaid
flowchart TD
  Start([Mulai]) --> A[Buka Tagihan]
  A --> B[Lihat daftar nota per customer]
  B --> C[Buka detail nota]
  C --> D{Aksi}
  D -->|Bayar sebagian| E[Input nominal]
  D -->|Lunas| F[Tandai lunas]
  D -->|Potongan kualitas| G[Input potongan]
  D -->|Tanda terima| H[Cetak dokumen]
  E --> I[UPDATE payment + mutasi uang]
  F --> I
  G --> I
  I --> B
  H --> End([Selesai])
```

## C4. Sequence — Stok Keluar

```mermaid
sequenceDiagram
  actor S as Sales
  participant UI as OutgoingStockCalendar
  participant API as sales.js
  participant DB as MySQL

  S->>UI: Isi form keluar
  opt potong stok
    UI->>API: POST /potong-stok
    API->>DB: UPDATE stock
  end
  UI->>API: POST /outgoing-stock
  API->>DB: INSERT outgoing_stock
  API->>DB: syncOutgoingStockToStock
  API->>DB: reconcileCustomerDpAfterNota
  API-->>UI: OK
```

## C5. Sequence — Tagihan Customer

```mermaid
sequenceDiagram
  actor S as Sales
  participant UI as Tagihan.tsx
  participant API as /api/sales/tagihan-customer*
  participant DB as outgoing_stock
  participant MUT as money_mutations

  S->>UI: Buka tagihan
  UI->>API: GET list / detail
  API->>DB: aggregate nota
  DB-->>UI: data
  S->>UI: Bayar / Lunas
  UI->>API: PUT bayar-sebagian / lunas
  API->>DB: UPDATE payment_*
  API->>MUT: postTagihanCustomerPayment
  API-->>UI: sukses
```

## Gambar 5.3 — Alur Pemrosesan Data Transaksi dan Perhitungan Forecasting

Teks laporan, contoh hitungan Excel per metode, dan **penomoran ulang gambar 5.4–5.12** (validasi dulu, antarmuka belakangan): [`BAB_V_validasi_peramalan.md`](./BAB_V_validasi_peramalan.md)

Sumber mermaid siap-export: [`gambar-5-3-alur-forecast.mmd`](./gambar-5-3-alur-forecast.mmd)

```mermaid
flowchart TB
  Start([Mulai]) --> A[Catat transaksi stok masuk<br/>atau stok keluar]
  A --> B[Simpan ke basis data<br/>incoming_stock / outgoing_stock]
  B --> C[Sinkronisasi kuantitas<br/>stok gudang]
  C --> D{Transaksi penjualan<br/>stok keluar?}
  D -->|Tidak| EndStok([Selesai pemrosesan stok])
  D -->|Ya| E[Abaikan MIX STOK<br/>dan koreksi stok]
  E --> F[Jumlahkan berat kg<br/>per produk per bulan]
  F --> G[Konversi kg menjadi ton]
  G --> H[(demand_history)]
  I[Input manual / import Excel] --> H
  H --> J[Pilih kategori forecast<br/>PP, GELAS, MESRAN, dst.]
  J --> K[Gabungkan varian produk<br/>dalam satu kategori]
  K --> L[Agregasi demand bulanan]
  L --> M{Data historis<br/>minimal 3 bulan?}
  M -->|Tidak| Err[Tampil pesan:<br/>data historis kurang]
  Err --> EndErr([Selesai])
  M -->|Ya| N{Metode perhitungan?}
  N -->|DMA 3×3 / 4×4| DMA[Double Moving Average<br/>F t+m = a + b·m]
  N -->|DES α=0,3 / 0,4| DES[Double Exponential Smoothing<br/>F t+m = a + b·m]
  N -->|Regresi Linear| LIN[Regresi Linear<br/>Ŷ = a + b·t]
  N -->|Auto| AUTO[Hitung DMA 3×3, DMA 4×4,<br/>DES 0,3, DES 0,4, dan Linear]
  AUTO --> CMP[Bandingkan nilai MAPE]
  CMP --> BEST[Pilih metode error terendah]
  DMA --> O[Hitung ramalan F t+m<br/>dan interval 95%]
  DES --> O
  LIN --> O
  BEST --> O
  O --> P[Hitung MAPE dan MSE]
  P --> Q[Tampilkan hasil forecast]
  Q --> R{Simpan hasil?}
  R -->|Ya| S[(demand_forecasts)]
  R -->|Tidak| EndAll([Selesai])
  S --> EndAll
```

**Keterangan:** demand historis berasal dari stok keluar nyata (bukan mix/koreksi), ditambah input manual atau impor Excel. Forecast dihitung per kategori (varian digabung) dengan DMA 3×3, DMA 4×4, DES α=0,3, DES α=0,4, regresi linear (t = 1…n), atau Auto (MAPE terendah).

## Gambar 5.4 — Antarmuka Modul Komparasi Metode Forecasting (DMA, DES, dan Regresi Linier)

File: [`gambar-5-4-komparasi-forecast.png`](./gambar-5-4-komparasi-forecast.png)

Caption Word: *Gambar 5.4 Antarmuka Modul Komparasi Metode Forecasting (DMA, DES, dan Regresi Linier)*

Tab Forecast, metode Auto, kategori PP. Kartu hasil menampilkan metode terpilih, MAPE, MSE, dan total prediksi. Tabel **Perbandingan Metode** menampilkan DMA 3×3, DMA 4×4, DES α=0,3, DES α=0,4, dan regresi linear beserta MAPE/MSE; baris terpilih ditandai.

## Gambar 5.5 — Antarmuka Pengelolaan Data Transaksi Sales Order dan Pelanggan Manufaktur

File: [`gambar-5-5-sales-order-customer.png`](./gambar-5-5-sales-order-customer.png)

Caption Word: *Gambar 5.5 Antarmuka Pengelolaan Data Transaksi Sales Order dan Pelanggan Manufaktur*

(a) Kalender Stok Keluar (sales order) — tanggal bertanda biru memiliki transaksi. (b) Daftar Customer manufaktur (tambah/edit/hapus).

## Diagram Alur Proses Pemenuhan Permintaan Gilingan Plastik

File: [`gambar-alur-proses-pemenuhan-permintaan.png`](./gambar-alur-proses-pemenuhan-permintaan.png) · [`gambar-alur-proses-pemenuhan-permintaan.svg`](./gambar-alur-proses-pemenuhan-permintaan.svg) · sumber mermaid: [`gambar-alur-proses-pemenuhan-permintaan.mmd`](./gambar-alur-proses-pemenuhan-permintaan.mmd)

Caption Word: *Diagram Alur Proses Pemenuhan Permintaan Gilingan Plastik*

Swimlane per divisi (gaya process flow chart):

1. **Sales & Marketing** menerima inquiry dan spesifikasi dari pabrik manufaktur.
2. **Warehouse & Logistics** mengecek fisik dan ketersediaan stok.
3. Jika stok tidak cukup, **Purchasing** mencari dan membeli ke grinding suppliers, lalu gudang melakukan Quality Inspection; retur kembali ke supplier, lolos disimpan di warehouse.
4. Jika stok cukup (atau setelah barang lolos QI), **Sales Admin & Finance** menerbitkan SO dan memproses pembayaran/penagihan.
5. Warehouse menyiapkan material dan mengirim ke pabrik pelanggan.
6. Sales meminta konfirmasi penerimaan dan menangani feedback.

## C6. Sequence — DP Customer

## C6. Sequence — DP Customer

```mermaid
sequenceDiagram
  actor S as Sales
  participant UI as CustomerDP
  participant API as /api/sales/customer-dp*
  participant DB as customer_dp

  S->>UI: Catat DP customer
  UI->>API: POST
  API->>DB: INSERT
  Note over API,DB: Dipakai otomatis saat stok keluar / nota
```

## C7. Class Diagram — Domain Sales

```mermaid
classDiagram
  class Customer {
    +customer_name
    +address
  }
  class CustomerDP {
    +amount
    +payment_date
    +status
  }
  class OutgoingStock {
    +product_name
    +weight
    +sell_price
    +revenue_after_fee
    +payment_status
    +dp_awal
    +sisa_dp
  }
  class PaymentAccount {
    +account_name
    +bank_name
  }
  class TagihanNota {
    +customer_name
    +date
    +items[]
    +dp_used
    +sisa_tagihan
  }
  Customer --> CustomerDP
  Customer --> OutgoingStock
  PaymentAccount --> OutgoingStock
  OutgoingStock --> TagihanNota : group
```

---

# BAGIAN D — AKUN ACCOUNTING

**Menu UI:** Dashboard · Laporan Keuangan · Mutasi Bank · Kas Tunai · Kas & Rekening · Presensi · Pembayaran Gaji · Utang Karyawan · Daftar Karyawan · Cashflow  
**API:** `/api/accounting/*`

## D1. Use Case — Accounting

```mermaid
flowchart LR
  A((Accounting))
  A --> U1[Login]
  A --> U2[Dashboard]
  A --> U3[CRUD Cashflow]
  A --> U4[Laporan Keuangan]
  A --> U5[Mutasi Bank manual/import]
  A --> U6[Kas Tunai]
  A --> U7[Transfer antar rekening]
  A --> U8[CRUD Kas & Rekening]
  A --> U9[Input Presensi Mingguan]
  A --> U10[Generate & Bayar Gaji]
  A --> U11[CRUD Utang Karyawan]
  A --> U12[Bayar Cicilan Utang]
  A --> U13[CRUD Karyawan]
```

## D2. Activity — Cashflow

```mermaid
flowchart TD
  Start([Mulai]) --> A[Buka Cashflow]
  A --> B[Pilih pabrik / filter tanggal]
  B --> C[Tambah transaksi income/outcome]
  C --> D[Pilih kategori & akun]
  D --> E[POST /cashflow]
  E --> F[Update ringkasan dashboard]
  F --> End([Selesai])
```

## D3. Activity — Presensi → Gaji

```mermaid
flowchart TD
  Start([Mulai]) --> A[Buka Presensi]
  A --> B[Pilih minggu kerja]
  B --> C[Tandai kehadiran per hari]
  C --> D[PUT /attendance]
  D --> E[Buka Pembayaran Gaji]
  E --> F[Generate gaji minggu]
  F --> G[POST /salary/generate]
  G --> H[Review nominal]
  H --> I[Mark paid]
  I --> J[PUT /salary/:id/mark-paid]
  J --> K[Catat mutasi pembayaran]
  K --> End([Selesai])
```

## D4. Activity — Mutasi Bank / Kas

```mermaid
flowchart TD
  Start([Mulai]) --> A{Jenis}
  A -->|Manual| B[Input mutasi]
  A -->|Transfer| C[Pilih akun asal & tujuan]
  A -->|Import KlikBCA| D[Upload CSV]
  B --> E[POST /mutations]
  C --> F[POST /mutations/transfer]
  D --> G[POST /mutations/import-klikbca]
  E & F & G --> H[Update saldo akun]
  H --> End([Selesai])
```

## D5. Sequence — Cashflow

```mermaid
sequenceDiagram
  actor A as Accounting
  participant UI as CashflowManagement
  participant API as /api/accounting/cashflow*
  participant DB as cashflow + plants

  A->>UI: Tambah transaksi
  UI->>API: POST /cashflow
  API->>DB: INSERT
  UI->>API: GET summary / monthly
  API-->>UI: grafik & total
```

## D6. Sequence — Gaji Karyawan

```mermaid
sequenceDiagram
  actor A as Accounting
  participant Pres as AttendancePresensi
  participant Gaji as SalaryMonitor
  participant API as accounting.js
  participant DB as attendance + weekly_payroll
  participant MUT as money_mutations

  A->>Pres: isi kehadiran minggu
  Pres->>API: PUT /attendance
  API->>DB: simpan
  A->>Gaji: generate gaji
  Gaji->>API: POST /salary/generate
  API->>DB: hitung dari attendance
  A->>Gaji: tandai dibayar
  Gaji->>API: PUT /salary/:id/mark-paid
  API->>MUT: post payroll payment
  API-->>Gaji: OK
```

## D7. Sequence — Utang Karyawan

```mermaid
sequenceDiagram
  actor A as Accounting
  participant UI as UtangKaryawan
  participant API as /employee-debts*
  participant DB as employee_debts + payments

  A->>UI: Catat utang
  UI->>API: POST /employee-debts
  API->>DB: INSERT
  A->>UI: Bayar cicilan
  UI->>API: POST /employee-debts/:id/payments
  API->>DB: INSERT payment + update sisa
```

## D8. Sequence — Laporan Keuangan

```mermaid
sequenceDiagram
  actor A as Accounting
  participant UI as FinancialReport
  participant API as /laporan/*
  participant DB as money_mutations / cashflow

  A->>UI: Pilih filter pabrik/periode
  UI->>API: GET summary, by-category, monthly
  API->>DB: aggregate
  API-->>UI: data laporan
```

## D9. Class Diagram — Domain Accounting

```mermaid
classDiagram
  class Plant {
    +plant_code
    +plant_name
  }
  class Employee {
    +name
    +daily_wage
  }
  class Attendance {
    +date
    +status
  }
  class WeeklyPayroll {
    +week_start
    +amount
    +paid
  }
  class EmployeeDebt {
    +amount
    +remaining
  }
  class MoneyAccount {
    +name
    +type
    +balance
  }
  class MoneyMutation {
    +direction
    +amount
    +category
  }
  class Cashflow {
    +type
    +amount
    +category
  }
  Plant --> Employee
  Plant --> MoneyAccount
  Plant --> Cashflow
  Employee --> Attendance
  Employee --> WeeklyPayroll
  Employee --> EmployeeDebt
  MoneyAccount --> MoneyMutation
```

---

# BAGIAN E — AKUN MANAGER

**UI:** Tab Overview · Purchasing · Sales · Accounting · Tagihan Supplier · Manage Account  
**API:** `/api/manager/*` (+ akses bypass ke modul lain)

## E1. Use Case — Manager

```mermaid
flowchart LR
  M((Manager))
  M --> U1[Login]
  M --> U2[Overview ringkasan]
  M --> U3[Pantau Stok Masuk terbaru]
  M --> U4[Pantau Stok Keluar terbaru]
  M --> U5[Pantau Cashflow terbaru]
  M --> U6[Kelola Tagihan Supplier]
  M --> U7[Bayar Tagihan Supplier]
  M --> U8[CRUD Akun User]
  M --> U9[Akses semua modul role lain]
```

## E2. Activity — Monitoring Dashboard

```mermaid
flowchart TD
  Start([Mulai]) --> A[Buka /manager]
  A --> B[Tab Overview: hitung stok & saldo]
  B --> C[Tab Purchasing: 10 nota masuk]
  C --> D[Tab Sales: 10 nota keluar]
  D --> E[Tab Accounting: 10 cashflow]
  E --> F[Klik baris → detail modal]
  F --> End([Selesai])
```

## E3. Activity — Tagihan Supplier

```mermaid
flowchart TD
  Start([Mulai]) --> A[Tab Tagihan Supplier]
  A --> B[Lihat daftar nota pembelian]
  B --> C[Buka detail]
  C --> D{Bayar sebagian / Lunas?}
  D -->|Sebagian| E[Input nominal]
  D -->|Lunas| F[Konfirmasi]
  E --> G[PUT tagihan-supplier]
  F --> G
  G --> H[Update incoming_stock.payment_*]
  H --> I[Catat money_mutations]
  I --> End([Selesai])
```

## E4. Sequence — Overview Manager

```mermaid
sequenceDiagram
  actor M as Manager
  participant UI as ManagerDashboard
  participant API as /api/manager/*
  participant DB as MySQL

  M->>UI: Tab Overview
  UI->>API: GET /dashboard
  API->>DB: count & sum
  API-->>UI: ringkasan
  M->>UI: Tab Sales
  UI->>API: GET /outgoing-stock
  API-->>UI: data → group per nota
```

## E5. Sequence — Tagihan Supplier

```mermaid
sequenceDiagram
  actor M as Manager
  participant UI as TagihanSupplier
  participant API as manager tagihan-supplier
  participant DB as incoming_stock
  participant MUT as money_mutations

  M->>UI: buka tagihan
  UI->>API: GET list/detail
  API->>DB: aggregate by supplier+date
  M->>UI: lunas / bayar sebagian
  UI->>API: PUT
  API->>DB: UPDATE payment
  API->>MUT: postTagihanSupplierPayment
  API-->>UI: OK
```

## E6. Sequence — Kelola User

```mermaid
sequenceDiagram
  actor M as Manager
  participant UI as AccountManagement
  participant API as /api/manager/users*
  participant DB as users + user_roles

  M->>UI: Tambah user
  UI->>API: POST user + role
  API->>DB: INSERT users, user_roles
  M->>UI: Edit / Hapus
  UI->>API: PUT / DELETE
  API->>DB: update
```

## E7. Sequence — Bypass Akses Modul Lain

```mermaid
sequenceDiagram
  actor M as Manager
  participant UI as Modul Purchasing/Sales/Accounting
  participant MW as checkRole middleware
  participant API as route handler

  M->>UI: akses fitur role lain
  UI->>API: request + JWT role=manager
  API->>MW: checkRole(...)
  MW->>MW: role manager → allow
  MW-->>API: next()
  API-->>UI: data
```

---

# BAGIAN F — SEQUENCE INTEGRASI LINTAS AKUN

## F1. Alur Uang: Pembelian → Tagihan Supplier → Mutasi

```mermaid
sequenceDiagram
  participant Pur as Purchasing
  participant Nota as incoming_stock
  participant Mgr as Manager
  participant Acc as money_mutations

  Pur->>Nota: catat barang masuk + DP
  Note over Nota: muncul tagihan supplier
  Mgr->>Nota: bayar tagihan
  Mgr->>Acc: mutasi keluar (pembayaran supplier)
```

## F2. Alur Uang: Penjualan → Tagihan Customer → Mutasi

```mermaid
sequenceDiagram
  participant Sal as Sales
  participant OS as outgoing_stock
  participant Acc as money_mutations

  Sal->>OS: catat barang keluar + DP
  Sal->>OS: terima pembayaran tagihan
  Sal->>Acc: mutasi masuk (pembayaran customer)
```

## F3. Alur Stok Lintas Role

```mermaid
flowchart LR
  P[Purchasing<br/>Stok Masuk] -->|tambah qty| ST[(stock)]
  S[Sales<br/>Stok Keluar] -->|kurang qty| ST
  P2[Purchasing<br/>Menu Stock] -->|monitor / tutup bulan| ST
  M[Manager] -->|pantau| ST
```

---

# BAGIAN G — STATE DIAGRAM

## G1. Status DP Supplier / Customer

```mermaid
stateDiagram-v2
  [*] --> Aktif: Catat DP
  Aktif --> Aktif: Dipakai di nota
  Aktif --> Lunas: Sisa habis / ditandai
  Lunas --> [*]
```

## G2. Status Pembayaran Nota / Tagihan

```mermaid
stateDiagram-v2
  [*] --> BelumBayar: Nota dibuat
  BelumBayar --> Sebagian: Bayar sebagian
  BelumBayar --> Lunas: Pelunasan
  Sebagian --> Sebagian: Bayar lagi
  Sebagian --> Lunas: Lunasi sisa
  Lunas --> [*]
```

## G3. Status Kehadiran → Gaji

```mermaid
stateDiagram-v2
  [*] --> BelumPresensi
  BelumPresensi --> PresensiTerisi: Input attendance
  PresensiTerisi --> GajiDigenerate: generate salary
  GajiDigenerate --> GajiDibayar: mark-paid
  GajiDibayar --> [*]
```

---

# BAGIAN H — DFD

## H1. DFD Level 0

```mermaid
flowchart TB
  P[Purchasing]
  S[Sales]
  A[Accounting]
  M[Manager]
  SYS((Sistem Monitoring<br/>Stok & Keuangan))
  P <-->|stok masuk, DP, jadwal| SYS
  S <-->|stok keluar, tagihan| SYS
  A <-->|kas, gaji, laporan| SYS
  M <-->|monitor, user, tagihan supplier| SYS
```

## H2. DFD Level 1

```mermaid
flowchart TB
  subgraph Proses
    P1[1 Autentikasi]
    P2[2 Pembelian & Stok Masuk]
    P3[3 Penjualan & Tagihan Customer]
    P4[4 Keuangan & Karyawan]
    P5[5 Monitoring & Tagihan Supplier]
  end
  D1[(Users)]
  D2[(Incoming + Supplier DP)]
  D3[(Outgoing + Customer DP)]
  D4[(Stock)]
  D5[(Cashflow / Mutasi / Karyawan)]
  P1 --> D1
  P2 --> D2 & D4
  P3 --> D3 & D4
  P4 --> D5
  P5 --> D2 & D3 & D5 & D1
```

---

# RINGKASAN UNTUK BAB LAPORAN

| Bab | Diagram yang dipakai |
|-----|----------------------|
| Analisis sistem | A1 Use Case all, H1–H2 DFD, matriks A2 |
| Perancangan arsitektur | A3, A4, Component di docs lama |
| Perancangan per role | B1, C1, D1, E1 |
| Basis data | A6 ERD + class B8/C7/D9 |
| Proses bisnis | Activity B2–B4, C2–C3, D2–D4, E2–E3; swimlane pemenuhan permintaan gilingan |
| Implementasi interaksi | Sequence semua bagian B–F |
| Status data | State G1–G3 |
| Forecasting | Gambar 5.3 alur transaksi → demand_history → DMA 3×3/4×4, DES 0,3/0,4, linear; Gambar 5.4 antarmuka komparasi metode |
| Sales order & pelanggan | Gambar 5.5 kalender stok keluar + daftar customer |

**Rumus nota pembelian:**  
`Jumlah Transfer = Total − (Total DP − Sisa DP) − Ongkos` (boleh negatif)

**Grouping nota:**  
- Pembelian = 1 supplier + 1 tanggal  
- Penjualan = 1 customer + 1 tanggal  

File ini melengkapi `docs/TA_DIAGRAMS.md` (versi ringkas sebelumnya).
