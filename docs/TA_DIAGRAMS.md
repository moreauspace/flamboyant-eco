# Diagram Sistem — CV. Flamboyant Plastik (Monitoring Stok)

> **Versi lengkap semua akun:** lihat [`TA_DIAGRAMS_LENGKAP.md`](./TA_DIAGRAMS_LENGKAP.md)  
> (Purchasing · Sales · Accounting · Manager — use case, activity, sequence, class, DFD, state)

Dokumen di bawah ini adalah **ringkasan**. Untuk laporan TA disarankan memakai file lengkap.

Cara pakai: salin blok Mermaid ke [mermaid.live](https://mermaid.live) → Export PNG/SVG → sisipkan ke Word/LaTeX.

**Judul sistem (usulan):** Sistem Informasi Monitoring Stok dan Keuangan Multi-Role berbasis Web pada CV. Flamboyant Plastik

**Stack:** React (TypeScript) · Express.js · MySQL · JWT

---

## Daftar diagram

| No | Diagram | Untuk bab |
|----|---------|-----------|
| 1 | Use Case Diagram | Analisis & Perancangan |
| 2 | Diagram Arsitektur Sistem | Perancangan |
| 3 | Component Diagram | Perancangan |
| 4 | Deployment Diagram | Perancangan / Implementasi |
| 5 | ERD (Entity Relationship) | Basis Data |
| 6 | Class Diagram (domain) | Perancangan OOP |
| 7 | Activity — Login | Proses bisnis |
| 8 | Activity — Catat Barang Masuk | Proses bisnis |
| 9 | Activity — Catat Barang Keluar | Proses bisnis |
| 10 | Sequence — Login | Interaksi sistem |
| 11 | Sequence — Catat Barang Masuk + DP | Interaksi sistem |
| 12 | Sequence — Catat Barang Keluar | Interaksi sistem |
| 13 | Sequence — Cetak Nota Pembelian | Interaksi sistem |
| 14 | Sequence — Tagihan Customer | Interaksi sistem |
| 15 | Sequence — Tagihan Supplier | Interaksi sistem |
| 16 | DFD Level 0 (Context) | Analisis |
| 17 | DFD Level 1 | Analisis |
| 18 | State Diagram — Status DP / Pembayaran | Perilaku data |
| 19 | Gambar 5.3 Alur transaksi & forecasting | Hasil / pembahasan |
| 20 | Gambar 5.4 Antarmuka komparasi forecast | Hasil / pembahasan |
| 21 | Gambar 5.5 Antarmuka sales order & pelanggan | Hasil / pembahasan |
| 22 | Alur proses pemenuhan permintaan gilingan | Proses bisnis / pembahasan |

File gambar: [`docs/gambar-5-3-alur-forecast.png`](./gambar-5-3-alur-forecast.png) (PNG) · [`docs/gambar-5-3-alur-forecast.svg`](./gambar-5-3-alur-forecast.svg) (SVG)

Screenshot antarmuka: [`docs/gambar-5-4-komparasi-forecast.png`](./gambar-5-4-komparasi-forecast.png) · [`docs/gambar-5-5-sales-order-customer.png`](./gambar-5-5-sales-order-customer.png)

Alur proses (swimlane): [`docs/gambar-alur-proses-pemenuhan-permintaan.png`](./gambar-alur-proses-pemenuhan-permintaan.png)

---

## 1. Use Case Diagram

```mermaid
flowchart TB
  subgraph Actors
    M((Manager))
    P((Purchasing))
    S((Sales))
    A((Accounting))
  end

  subgraph System["Sistem Monitoring Stok & Keuangan"]
    UC1[Login / Autentikasi]
    UC2[Kelola Stok Masuk]
    UC3[Kelola DP Supplier]
    UC4[Kelola Supplier & Jenis Barang]
    UC5[Jadwal Pengambilan]
    UC6[Cetak Nota Pembelian / Rekap]
    UC7[Kelola Stok Keluar]
    UC8[Kelola DP Customer]
    UC9[Kelola Tagihan Customer]
    UC10[Kelola Customer & Akun Bayar]
    UC11[Kelola Cashflow / Kas / Mutasi]
    UC12[Presensi & Gaji Karyawan]
    UC13[Laporan Keuangan]
    UC14[Monitor Semua Modul]
    UC15[Tagihan Supplier]
    UC16[Kelola Akun User]
  end

  M --> UC1
  P --> UC1
  S --> UC1
  A --> UC1

  P --> UC2
  P --> UC3
  P --> UC4
  P --> UC5
  P --> UC6

  S --> UC7
  S --> UC8
  S --> UC9
  S --> UC10

  A --> UC11
  A --> UC12
  A --> UC13

  M --> UC14
  M --> UC15
  M --> UC16
  M -.->|akses semua modul| UC2
  M -.-> UC7
  M -.-> UC11
```

---

## 2. Diagram Arsitektur Sistem (3-Tier)

```mermaid
flowchart LR
  subgraph Client["Presentation Layer"]
    B[Browser]
    R[React SPA<br/>TypeScript]
  end

  subgraph Server["Application Layer"]
    E[Express.js API]
    MW[JWT Auth Middleware]
    RT[Routes:<br/>auth / purchasing / sales / accounting / manager]
    UT[Utils:<br/>nota HTML, rekap PDF, mutasi uang, DP]
  end

  subgraph Data["Data Layer"]
    DB[(MySQL<br/>flamboyant)]
  end

  B --> R
  R -->|HTTP REST + JWT| E
  E --> MW --> RT --> UT
  RT --> DB
  UT --> DB
```

---

## 3. Component Diagram

```mermaid
flowchart TB
  subgraph Frontend
    App[App.tsx + PrivateRoute]
    AuthCtx[AuthContext]
    Pur[PurchasingDashboard]
    Sal[SalesDashboard]
    Acc[AccountingDashboard]
    Man[ManagerDashboard]
    ISC[IncomingStockCalendar]
    OSC[OutgoingStockCalendar]
    App --> AuthCtx
    App --> Pur & Sal & Acc & Man
    Pur --> ISC
    Sal --> OSC
  end

  subgraph Backend
    Idx[server/index.js]
    AuthR[routes/auth.js]
    PurR[routes/purchasing.js]
    SalR[routes/sales.js]
    AccR[routes/accounting.js]
    ManR[routes/manager.js]
    DBAdapt[database/db.js]
    Idx --> AuthR & PurR & SalR & AccR & ManR
    PurR & SalR & AccR & ManR --> DBAdapt
  end

  ISC -->|/api/purchasing/*| PurR
  OSC -->|/api/sales/*| SalR
  AuthCtx -->|/api/auth/*| AuthR
```

---

## 4. Deployment Diagram

```mermaid
flowchart TB
  subgraph ClientPC["Client / User PC"]
    Browser[Web Browser<br/>Chrome / Edge]
  end

  subgraph AppServer["Application Server / LAN Host"]
    Node[Node.js Process]
    Express[Express :5000]
    Static[Static React build<br/>client/build]
    Node --> Express
    Express --> Static
  end

  subgraph DBServer["Database Server"]
    MySQL[(MySQL :3306<br/>Laragon / XAMPP)]
  end

  Browser -->|HTTP LAN<br/>192.168.x.x:5000| Express
  Express --> MySQL
```

---

## 5. ERD — Relasi Utama

```mermaid
erDiagram
  USERS ||--o{ USER_ROLES : has
  USERS ||--o{ INCOMING_STOCK : creates
  USERS ||--o{ OUTGOING_STOCK : creates
  USERS ||--o{ SUPPLIER_DP : creates
  USERS ||--o{ CUSTOMER_DP : creates
  USERS ||--o{ SUPPLIERS : manages
  USERS ||--o{ CUSTOMERS : manages

  SUPPLIERS ||--o{ INCOMING_STOCK : "supplier_name (logical)"
  SUPPLIERS ||--o{ SUPPLIER_DP : "supplier_name (logical)"

  CUSTOMERS ||--o{ OUTGOING_STOCK : "customer_name (logical)"
  CUSTOMERS ||--o{ CUSTOMER_DP : "customer_name (logical)"

  STOCK ||--o{ STOCK_TRANSACTIONS : logs
  INCOMING_STOCK }o--|| STOCK : sync_add
  OUTGOING_STOCK }o--|| STOCK : sync_subtract

  PLANTS ||--o{ CASHFLOW : belongs
  PLANTS ||--o{ EMPLOYEES : belongs
  PLANTS ||--o{ MONEY_ACCOUNTS : belongs
  EMPLOYEES ||--o{ ATTENDANCE : has
  EMPLOYEES ||--o{ WEEKLY_PAYROLL : has
  EMPLOYEES ||--o{ EMPLOYEE_DEBTS : has
  MONEY_ACCOUNTS ||--o{ MONEY_MUTATIONS : has

  USERS {
    int id PK
    string username
    string password
    string role
  }
  INCOMING_STOCK {
    int id PK
    string supplier_name
    date arrival_date
    float weight
    float total_price
    float dp_awal
    float sisa_dp
  }
  OUTGOING_STOCK {
    int id PK
    string customer_name
    date departure_date
    float revenue_after_fee
    string payment_status
    float dp_awal
    float sisa_dp
  }
  SUPPLIER_DP {
    int id PK
    string supplier_name
    float amount
    date payment_date
    string status
  }
  STOCK {
    int id PK
    string goods_name
    int month
    int year
    float quantity
  }
```

---

## 6. Class Diagram (Domain Ringkas)

```mermaid
classDiagram
  class User {
    +id: number
    +username: string
    +role: string
    +roles: string[]
  }
  class Supplier {
    +id: number
    +supplier_name: string
    +supplier_code: string
    +address: string
  }
  class IncomingStock {
    +id: number
    +supplier_name: string
    +goods_name: string
    +weight: number
    +price_per_kg: number
    +total_price: number
    +dp_awal: number
    +sisa_dp: number
    +arrival_date: date
  }
  class SupplierDP {
    +id: number
    +supplier_name: string
    +amount: number
    +payment_date: date
    +status: string
  }
  class Customer {
    +id: number
    +customer_name: string
    +address: string
  }
  class OutgoingStock {
    +id: number
    +customer_name: string
    +product_name: string
    +weight: number
    +sell_price: number
    +revenue_after_fee: number
    +payment_status: string
    +departure_date: date
  }
  class NotaPembelian {
    +supplier_name: string
    +date: date
    +items: IncomingStock[]
    +dp_awal: number
    +sisa_dp: number
    +final_payment: number
    +hitungTransfer()
  }
  class Stock {
    +goods_name: string
    +month: number
    +year: number
    +quantity: number
  }

  User --> IncomingStock : creates
  User --> SupplierDP : creates
  Supplier "1" --> "*" IncomingStock : supplies
  Supplier "1" --> "*" SupplierDP : receives
  IncomingStock "*" --> "1" NotaPembelian : grouped_by
  IncomingStock --> Stock : sync
  OutgoingStock --> Stock : sync
  Customer --> OutgoingStock : buys
```

---

## 7. Activity Diagram — Login

```mermaid
flowchart TD
  Start([Mulai]) --> A[Buka halaman Login]
  A --> B[Input username & password]
  B --> C{Data lengkap?}
  C -->|Tidak| B
  C -->|Ya| D[POST /api/auth/login]
  D --> E{User ditemukan & password cocok?}
  E -->|Tidak| F[Tampil error login]
  F --> B
  E -->|Ya| G[Generate JWT + load roles]
  G --> H[Simpan token di localStorage]
  H --> I{Role utama?}
  I -->|purchasing| J[Redirect /purchasing]
  I -->|sales| K[Redirect /sales]
  I -->|accounting| L[Redirect /accounting]
  I -->|manager| M[Redirect /manager]
  J & K & L & M --> End([Selesai])
```

---

## 8. Activity Diagram — Catat Barang Masuk

```mermaid
flowchart TD
  Start([Mulai]) --> A[Pilih tanggal & buka form]
  A --> B[Pilih supplier nama+alamat]
  B --> C[Sistem load Total DP otomatis<br/>Sisa DP default 0]
  C --> D[Isi barang: jenis, kg, harga, potongan]
  D --> E[Opsional: beban ongkos / barang retur]
  E --> F{Valid?}
  F -->|Tidak| D
  F -->|Ya| G[POST /api/purchasing/incoming-stock]
  G --> H[Hitung total_price]
  H --> I[Resolve & simpan DP]
  I --> J[Sync ke tabel stock]
  J --> K[Reconcile status DP supplier]
  K --> L[Notifikasi sukses]
  L --> M[Opsional: cetak nota PNG]
  M --> End([Selesai])
```

---

## 9. Activity Diagram — Catat Barang Keluar

```mermaid
flowchart TD
  Start([Mulai]) --> A[Pilih tanggal & customer]
  A --> B[Isi item produk, berat, harga jual]
  B --> C[Isi DP customer / sisa DP]
  C --> D[Opsional: potong stok dulu]
  D --> E[POST /api/sales/outgoing-stock]
  E --> F[Simpan outgoing_stock]
  F --> G[Kurangi stok gudang]
  G --> H[Reconcile DP customer]
  H --> I[Opsional: cetak surat jalan]
  I --> End([Selesai])
```

---

## 10. Sequence Diagram — Login

```mermaid
sequenceDiagram
  actor U as User
  participant UI as Login.tsx
  participant Auth as AuthContext
  participant API as POST /api/auth/login
  participant DB as MySQL users

  U->>UI: Input username, password
  UI->>Auth: login(username, password)
  Auth->>API: HTTP POST
  API->>DB: SELECT * FROM users WHERE username=?
  DB-->>API: user row
  API->>API: bcrypt.compare(password)
  alt sukses
    API->>DB: SELECT role FROM user_roles
    DB-->>API: roles[]
    API-->>Auth: { token, user }
    Auth->>Auth: localStorage.setItem(token)
    Auth-->>UI: User
    UI->>U: Redirect ke dashboard role
  else gagal
    API-->>Auth: 401 error
    Auth-->>UI: error
    UI->>U: Tampil pesan salah
  end
```

---

## 11. Sequence Diagram — Catat Barang Masuk + DP

```mermaid
sequenceDiagram
  actor P as Purchasing
  participant UI as IncomingStockCalendar
  participant API as purchasing.js
  participant DP as resolveDpFieldsForSupplier
  participant DB as MySQL

  P->>UI: Pilih supplier
  UI->>API: GET /supplier-dp/total/:supplier
  API->>DP: getSupplierDpBalance
  DP->>DB: supplier_dp + usage
  DB-->>DP: latest_dp, remaining
  DP-->>UI: Total DP (Sisa DP = 0)
  P->>UI: Isi barang & Simpan
  UI->>API: POST /incoming-stock
  API->>API: validate + hitung total_price
  API->>DP: resolve DP jika perlu
  API->>DB: INSERT incoming_stock
  API->>DB: UPDATE stock (sync)
  API->>DB: reconcile supplier_dp
  API-->>UI: sukses
  UI->>P: Notifikasi berhasil
```

---

## 12. Sequence Diagram — Catat Barang Keluar

```mermaid
sequenceDiagram
  actor S as Sales
  participant UI as OutgoingStockCalendar
  participant API as sales.js
  participant DB as MySQL

  S->>UI: Isi form stok keluar
  opt Potong stok dulu
    UI->>API: POST /potong-stok
    API->>DB: UPDATE stock quantity
  end
  UI->>API: POST /outgoing-stock
  API->>DB: INSERT outgoing_stock
  API->>DB: syncOutgoingStockToStock
  API->>DB: reconcileCustomerDpAfterNota
  API-->>UI: { id }
  UI->>S: Data tersimpan
```

---

## 13. Sequence Diagram — Cetak Nota Pembelian

```mermaid
sequenceDiagram
  actor P as Purchasing
  participant UI as IncomingStockCalendar
  participant API as GET /print-nota
  participant Look as supplierLookup
  participant HTML as notaPembelianHtml
  participant Prev as Preview PNG

  P->>UI: Klik cetak nota (supplier, tanggal)
  UI->>API: date, supplier, address
  API->>DB: SELECT incoming_stock WHERE date+supplier
  Note over API,DB: DB = MySQL
  API->>Look: lookupSupplierAddress
  Look-->>API: alamat
  API->>API: resolveDpFieldsForSupplier
  API->>API: hitung final_payment = total-(DP-sisa)-ongkos
  API->>HTML: buildNotaPembelianHtml(...)
  HTML-->>API: HTML string
  API-->>UI: HTML
  UI->>Prev: exportHtmlAsImage (preview)
  Prev-->>P: Tampil nota PNG
```

---

## 14. Sequence Diagram — Tagihan Customer

```mermaid
sequenceDiagram
  actor S as Sales
  participant UI as Tagihan.tsx
  participant API as sales.js tagihan
  participant DB as outgoing_stock
  participant Mut as money_mutations

  S->>UI: Buka menu Tagihan
  UI->>API: GET /tagihan-customer
  API->>DB: aggregate per customer/nota
  DB-->>UI: daftar tagihan
  S->>UI: Bayar sebagian / lunas
  UI->>API: PUT .../bayar-sebagian atau /lunas
  API->>DB: UPDATE payment_status, paid_amount
  API->>Mut: postTagihanCustomerPayment
  Mut-->>API: ok
  API-->>UI: sukses
```

---

## 15. Sequence Diagram — Tagihan Supplier

```mermaid
sequenceDiagram
  actor M as Manager
  participant UI as TagihanSupplier.tsx
  participant API as manager.js
  participant DB as incoming_stock
  participant Mut as money_mutations

  M->>UI: Buka Tagihan Supplier
  UI->>API: GET /tagihan-supplier
  API->>DB: aggregate nota pembelian
  DB-->>UI: daftar tagihan
  M->>UI: Lunas / bayar sebagian
  UI->>API: PUT .../lunas atau bayar-sebagian
  API->>DB: UPDATE payment_*
  API->>Mut: postTagihanSupplierPayment
  API-->>UI: sukses
```

---

## 16. DFD Level 0 (Context Diagram)

```mermaid
flowchart LR
  P[Purchasing]
  S[Sales]
  A[Accounting]
  M[Manager]

  SYS((Sistem Informasi<br/>Monitoring Stok<br/>& Keuangan))

  P -->|Data stok masuk, DP, supplier| SYS
  SYS -->|Nota, rekap, sisa stok| P
  S -->|Data stok keluar, tagihan| SYS
  SYS -->|Surat jalan, tagihan, stok| S
  A -->|Cashflow, gaji, mutasi| SYS
  SYS -->|Laporan keuangan| A
  M -->|Kelola user, pantau| SYS
  SYS -->|Dashboard ringkasan| M
```

---

## 17. DFD Level 1

```mermaid
flowchart TB
  P[Purchasing]
  S[Sales]
  A[Accounting]
  M[Manager]

  P1[1.0 Autentikasi]
  P2[2.0 Proses Pembelian / Stok Masuk]
  P3[3.0 Proses Penjualan / Stok Keluar]
  P4[4.0 Proses Keuangan & Karyawan]
  P5[5.0 Monitoring Manager]

  D1[(D1 Users)]
  D2[(D2 Incoming Stock / Supplier DP)]
  D3[(D3 Outgoing Stock / Customer DP)]
  D4[(D4 Stock)]
  D5[(D5 Cashflow / Mutasi / Karyawan)]

  P & S & A & M --> P1
  P1 --> D1
  P --> P2
  P2 --> D2
  P2 --> D4
  S --> P3
  P3 --> D3
  P3 --> D4
  A --> P4
  P4 --> D5
  M --> P5
  P5 --> D2 & D3 & D5
  P2 -->|Nota/rekap| P
  P3 -->|Tagihan| S
  P4 -->|Laporan| A
  P5 -->|Dashboard| M
```

---

## 18. State Diagram — Status DP Supplier / Pembayaran Nota

```mermaid
stateDiagram-v2
  [*] --> Aktif: Catat DP baru
  Aktif --> Aktif: Dipakai sebagian di nota\n(sisa_dp berkurang)
  Aktif --> Lunas: Sisa DP = 0\natau ditandai lunas
  Lunas --> [*]

  state "Status Tagihan Nota" as Tagihan {
    [*] --> BelumBayar
    BelumBayar --> Sebagian: Bayar sebagian
    BelumBayar --> LunasTagihan: Pelunasan
    Sebagian --> LunasTagihan: Pelunasan sisa
    Sebagian --> Sebagian: Bayar lagi
  }
```

---

## Catatan untuk penulisan TA

1. **Ganti judul** di halaman depan sesuai aturan kampus (bahasa Indonesia formal).
2. **Gambar**: export SVG/PNG dari mermaid.live dengan resolusi tinggi; beri nomor gambar (Gambar 3.1, dst.).
3. **Soft FK**: jelaskan bahwa `supplier_name` / `customer_name` adalah relasi logis (bukan FK database) — ini temuan teknis yang bagus untuk pembahasan.
4. **Role Manager**: explain privilege bypass di middleware.
5. **Rumus nota pembelian**:  
   `Jumlah Transfer = Total Barang − (Total DP − Sisa DP) − Ongkos` (boleh negatif).

## File terkait kode

| Modul | File penting |
|-------|----------------|
| Auth | `server/routes/auth.js`, `client/src/context/AuthContext.tsx` |
| Stok masuk | `server/routes/purchasing.js`, `IncomingStockCalendar.tsx` |
| Stok keluar | `server/routes/sales.js`, `OutgoingStockCalendar.tsx` |
| Schema | `server/database/flamboyant_mysql.sql` |
| Nota | `server/utils/notaPembelianHtml.js` |
