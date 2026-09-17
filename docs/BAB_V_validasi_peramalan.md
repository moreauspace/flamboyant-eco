# TEKS LAPORAN BAB V (siap salin ke Word)

Salin mulai heading **5.2**. Sisipkan gambar tepat di bawah kalimat yang menyebut nomor gambar itu. Caption dicetak miring di bawah gambar.

Data: kategori PP, 19 bulan (Januari 2025–Juli 2026), satuan ton, sama dengan sistem dan Excel.

---

## 5.2 Pengujian Perhitungan Metode Peramalan Demand

Bab ini tidak hanya menampilkan antarmuka sistem informasi, melainkan menguji apakah rumus peramalan yang dijalankan program sama dengan hitungan manual pada Microsoft Excel. Pengujian memakai data demand aktual kategori PP sebanyak 19 bulan. Lima metode yang diuji adalah Double Moving Average 3×3, Double Moving Average 4×4, Double Exponential Smoothing dengan α = 0,3, Double Exponential Smoothing dengan α = 0,4, dan regresi linear. Setiap metode dicontohkan minimal satu langkah perhitungan lengkap, kemudian MAPE dan MSE dibandingkan dengan keluaran sistem.

### 5.2.1 Analisis Kebutuhan Peramalan dan Dashboard

CV. Flamboyant Plastik menyalurkan gilingan plastik ke pabrik manufaktur. Volume permintaan tidak tetap dari bulan ke bulan. Pada kategori PP, demand terendah tercatat 118,387 ton dan demand tertinggi 315,227 ton selama 19 periode pengamatan. Jika bagian sales dan purchasing hanya melihat stok akhir hari atau kebiasaan pengadaan sebelumnya, keputusan menjadi reaktif. Keterlambatan beli ke supplier grinding berisiko kekurangan barang, sedangkan pembelian berlebih menumpuk stok dan menahan modal. Oleh sebab itu peramalan demand diperlukan. Tujuannya adalah menghitung kebutuhan periode berikutnya dari pola historis, bukan dari tebakan.

Peramalan yang hanya dikerjakan sekali di lembar kerja tidak memadai untuk operasi bulanan. Data stok keluar terus bertambah, metode yang paling akurat dapat berbeda antar kategori barang, dan hasilnya perlu dibaca bersama oleh sales dan manajer. Dashboard forecast dibangun agar data demand terbarui dari transaksi stok keluar yang sah, lima metode dihitung dengan persamaan yang sama dengan Excel, metode terbaik dipilih berdasarkan MAPE terendah, serta ramalan beserta interval keyakinan dapat dibaca tanpa menyusun ulang spreadsheet. Dengan demikian sistem informasi tidak menggantikan analisis; sistem menanamkan analisis itu ke dalam pekerjaan harian.

Alur dari pencatatan transaksi sampai perhitungan lima metode peramalan disajikan pada Gambar 5.3. Demand historis berasal dari stok keluar nyata (bukan mix stok dan bukan koreksi setel nol), ditambah input manual atau impor Excel bila diperlukan. Perhitungan dilakukan per kategori sehingga varian produk dalam kelompok yang sama digabung.

**[Sisipkan Gambar 5.3 di sini]**

*Gambar 5.3 Alur Pemrosesan Data Transaksi dan Perhitungan Forecasting*

Data yang dipakai pada validasi manual dan pada sistem ditampilkan pada Tabel 5.1. Baris dengan Dt ≤ 0 tidak diikutkan karena rumus MAPE membagi galat dengan Dt.

**Tabel 5.1 Demand aktual kategori PP (ton)**

| t | Periode | Dt | t | Periode | Dt |
|---|---|---|---|---|---|
| 1 | Jan 2025 | 222,850 | 11 | Nov 2025 | 118,387 |
| 2 | Feb 2025 | 189,945 | 12 | Des 2025 | 243,005 |
| 3 | Mar 2025 | 138,570 | 13 | Jan 2026 | 155,393 |
| 4 | Apr 2025 | 193,364 | 14 | Feb 2026 | 126,414 |
| 5 | Mei 2025 | 170,681 | 15 | Mar 2026 | 138,323 |
| 6 | Jun 2025 | 124,648 | 16 | Apr 2026 | 191,232 |
| 7 | Jul 2025 | 155,551 | 17 | Mei 2026 | 156,302 |
| 8 | Agu 2025 | 196,665 | 18 | Jun 2026 | 123,633 |
| 9 | Sep 2025 | 130,350 | 19 | Jul 2026 | 147,642 |
| 10 | Okt 2025 | 315,227 | | | |

Jumlah Dt pada 19 bulan tersebut adalah 3.238,182 ton. Persamaan MAPE dan MSE pada sistem dan pada Excel adalah

MAPE = rata-rata |Dt − Ft| / Dt × 100%, hanya untuk Dt > 0,

MSE = rata-rata (Dt − Ft)² pada baris yang sama.

### 5.2.2 Validasi Double Moving Average 3×3

Metode DMA 3×3 mengikuti rumus Brown. Rata-rata bergerak pertama dan kedua, level, tren, serta ramalan satu langkah dinyatakan sebagai berikut.

S′t = (Xt + Xt−1 + Xt−2) / 3

S″t = (S′t + S′t−1 + S′t−2) / 3

at = 2S′t − S″t

bt = 2/(3−1) × (S′t − S″t) = S′t − S″t

Ft+1 = at + bt

Contoh hitungan manual diambil pada periode ke-5 untuk meramal periode ke-6. Nilai S′ pada tiga periode yang diperlukan adalah

S′3 = (222,850 + 189,945 + 138,570) / 3 = 183,788

S′4 = (189,945 + 138,570 + 193,364) / 3 = 173,960

S′5 = (138,570 + 193,364 + 170,681) / 3 = 167,538

Sehingga

S″5 = (183,788 + 173,960 + 167,538) / 3 = 175,095

a5 = 2 × 167,538 − 175,095 = 159,981

b5 = 167,538 − 175,095 = −7,557

F6 = 159,981 + (−7,557) = 152,424 ton.

Demand aktual Juni 2025 (t = 6) sebesar 124,648 ton, maka galat e6 = 124,648 − 152,424 = −27,776. Nilai F6 hasil Excel sama dengan nilai yang dihitung sistem. Setelah seluruh ramalan one-step dihitung, MAPE DMA 3×3 pada kategori PP adalah 33,91% dan MSE sebesar 5.874,11. Metode ini mengikuti pola data, namun galat persentasenya masih lebih tinggi daripada regresi linear. Rincian kolom S′, S″, at, bt, Ft, dan et pada Excel disajikan pada Gambar 5.4.

**[Sisipkan Gambar 5.4 di sini — screenshot sheet DMA 3x3, bagian historis, file interval-keyakinan-forecast.xlsx]**

*Gambar 5.4 Validasi Perhitungan DMA 3×3 pada Microsoft Excel (Kategori PP)*

### 5.2.3 Validasi Double Moving Average 4×4

DMA 4×4 memakai rumus Brown yang sama dengan lebar jendela n = 4, sehingga

bt = 2/(4−1) × (S′t − S″t) = (2/3) × (S′t − S″t)

Ft+1 = at + bt.

Karena S″ membutuhkan empat nilai S′, pasangan level dan tren lengkap baru tersedia pada periode ke-7. Satu langkah manual pada t = 7 untuk meramal t = 8 menghasilkan

S′7 = 161,061  S″7 = 169,300

a7 = 2 × 161,061 − 169,300 = 152,822

b7 = (2/3) × (161,061 − 169,300) = −5,493

F8 = 152,822 − 5,493 = 147,330 ton.

Demand aktual Agustus 2025 sebesar 196,665 ton. MAPE DMA 4×4 pada sistem adalah 36,46% dan MSE sebesar 5.976,92, sama dengan Excel. Jendela 4×4 sedikit lebih buruk daripada DMA 3×3 pada data PP, sehingga metode ini tidak terpilih pada mode Auto. Perhitungan Excel DMA 4×4 disajikan pada Gambar 5.5.

**[Sisipkan Gambar 5.5 di sini — screenshot sheet DMA 4x4]**

*Gambar 5.5 Validasi Perhitungan DMA 4×4 pada Microsoft Excel (Kategori PP)*

### 5.2.4 Validasi Double Exponential Smoothing α = 0,3

Double Exponential Smoothing Brown diinisialisasi dengan S′1 = S″1 = X1. Persamaan yang dijalankan sistem, dan yang ditulis di Excel, adalah

S′t = α Xt + (1 − α) S′t−1

S″t = α S′t + (1 − α) S″t−1

at = 2S′t − S″t

bt = [α / (1 − α)] × (S′t − S″t)

Ft = at−1 + bt−1.

Pada α = 0,3, faktor tren α/(1 − α) = 0,3/0,7. Periode pertama memakai Dt = 222,850 sehingga S′1 = S″1 = 222,850, a1 = 222,850, dan b1 = 0. Kolom Ft dan et pada periode 1 dikosongkan, bukan diisi nol.

Satu langkah lengkap pada periode 2 dihitung sebagai berikut.

F2 = a1 + b1 = 222,850

S′2 = 0,3 × 189,945 + 0,7 × 222,850 = 212,979

S″2 = 0,3 × 212,979 + 0,7 × 222,850 = 219,889

a2 = 2 × 212,979 − 219,889 = 206,068

b2 = (0,3/0,7) × (212,979 − 219,889) = −2,961

e2 = 189,945 − 222,850 = −32,905

Pada periode 3, at tidak boleh meniru nilai periode 2. Perhitungan pada baris yang sama memberi a3 = 170,193 dan F3 = a2 + b2 = 203,107. Setelah 18 baris et (t = 2 sampai t = 19) dihitung, MAPE DES α = 0,3 adalah 29,43% dan MSE sebesar 4.094,53. Angka tersebut sama pada Excel dan pada sistem. Validasi lengkap kolom S′, S″, at, bt, Ft, dan et disajikan pada Gambar 5.6.

**[Sisipkan Gambar 5.6 di sini — screenshot des-alpha-03-pp.xlsx sheet Kunci sistem, termasuk MAPE 29,43 dan MSE 4.094,53]**

*Gambar 5.6 Validasi Perhitungan DES α=0,3 pada Microsoft Excel (Kategori PP)*

### 5.2.5 Validasi Double Exponential Smoothing α = 0,4

Persamaan DES α = 0,4 identik dengan subbab sebelumnya, hanya α berubah sehingga α/(1 − α) = 0,4/0,6. Periode 1 tetap F1 kosong dan b1 = 0. Satu langkah pada periode 2 dan 3 adalah

F2 = 222,850

S′2 = 0,4 × 189,945 + 0,6 × 222,850 = 209,688

S″2 = 0,4 × 209,688 + 0,6 × 222,850 = 217,585

a2 = 201,791  b2 = −5,265  e2 = −32,905

F3 = a2 + b2 = 196,526 ton.

MAPE DES α = 0,4 pada kategori PP adalah 32,75% dan MSE sebesar 4.901,83. Nilai α yang lebih besar membuat ramalan lebih peka terhadap data terbaru, tetapi pada data PP galatnya lebih tinggi daripada α = 0,3. Oleh karena itu α = 0,3 lebih sesuai untuk kategori ini. Perhitungan Excel DES α = 0,4 disajikan pada Gambar 5.7.

**[Sisipkan Gambar 5.7 di sini — screenshot sheet DES 0,4]**

*Gambar 5.7 Validasi Perhitungan DES α=0,4 pada Microsoft Excel (Kategori PP)*

### 5.2.6 Validasi Regresi Linear

Regresi linear memakai nomor periode t = 1, 2, …, n, sama dengan fungsi INTERCEPT dan SLOPE pada Excel. Persamaan ramalan historis adalah

Ft = a + b · t

dengan

b = Σ(t − t̄)(Dt − D̄) / Σ(t − t̄)²

a = D̄ − b · t̄.

Σ(t − t̄)² adalah jumlah kuadrat selisih nomor periode terhadap rata-ratanya, bukan jumlah demand. Untuk n = 19 diperoleh t̄ = 10 dan Σ(t − t̄)² = 570. Hasil perhitungan Excel dan sistem adalah a = 190,966 dan b = −2,054. Satu langkah pada t = 1 memberikan

F1 = 190,966 + (−2,054) × 1 = 188,912 ton.

MAPE regresi linear adalah 19,82% dan MSE sebesar 2.229,26, dihitung pada seluruh 19 periode dengan Dt > 0. MAPE ini terendah di antara lima metode pada kategori PP. Tabel t, Dt, Ft, dan et pada Excel disajikan pada Gambar 5.8.

**[Sisipkan Gambar 5.8 di sini — screenshot sheet Regresi Linear]**

*Gambar 5.8 Validasi Perhitungan Regresi Linear pada Microsoft Excel (Kategori PP)*

### 5.2.7 Perbandingan Akurasi dan Pemilihan Metode Auto

Ringkasan MAPE dan MSE kelima metode pada kategori PP disajikan pada Tabel 5.2.

**Tabel 5.2 Perbandingan MAPE dan MSE lima metode peramalan (kategori PP)**

| Metode | MAPE (%) | MSE | Keterangan |
|---|---|---|---|
| DMA 3×3 | 33,91 | 5.874,11 | Tidak terpilih |
| DMA 4×4 | 36,46 | 5.976,92 | Tidak terpilih |
| DES α = 0,3 | 29,43 | 4.094,53 | Tidak terpilih |
| DES α = 0,4 | 32,75 | 4.901,83 | Tidak terpilih |
| Regresi linear | 19,82 | 2.229,26 | Terpilih pada mode Auto |

Sistem tidak menetapkan metode secara subjektif. Mode Auto menghitung kelima rumus, kemudian memilih MAPE terendah. Pada kategori PP regresi linear terpilih. Perbandingan ini perlu ditampilkan karena pengguna harus melihat mengapa suatu metode dipakai, bukan hanya menerima satu angka ramalan. Ringkasan pada Tabel 5.2 sama dengan kartu perbandingan metode pada sistem, seperti ditunjukkan pada Gambar 5.9.

**[Sisipkan Gambar 5.9 di sini — tabel Word di atas sudah cukup; boleh ditambah screenshot kartu Perbandingan Metode di sistem sebagai bukti, bukan pengganti Tabel 5.2]**

*Gambar 5.9 Perbandingan MAPE dan MSE Lima Metode Peramalan (Kategori PP)*

### 5.2.8 Interval Keyakinan 95%

Selain titik ramalan Ft, sistem menampilkan interval keyakinan 95% pada grafik prediksi. Interval ini bukan MAPE. Rumusnya adalah

batas bawah = max(0 ; Ft+h − 1,96 × SEh)

batas atas = Ft+h + 1,96 × SEh.

Nilai 1,96 adalah z-score sebaran normal untuk tingkat keyakinan 95%. Batas bawah dipotong di nol karena demand tidak boleh negatif. SE adalah galat baku ramalan. Pada DMA dan DES, SEh = σ √h dengan σ = STDEV.S(et) dan h = 1, 2, 3, … sesuai jarak bulan ramalan dari data terakhir. Pada regresi linear,

SEh = σ √[1 + 1/n + (th − t̄)² / Σ(t − t̄)²],

dengan th = n + h.

Sebagai contoh, DMA 3×3 dengan data terakhir Juli 2026 memberi ramalan September 2026 (h = 2) sebesar 108,57 ton, batas bawah 0 ton, dan batas atas 328,96 ton. Hasil Excel sama dengan tooltip pada grafik sistem. Semakin jauh horizon, SEh pada DMA dan DES membesar seiring √h sehingga pita interval pada grafik melebar. Perhitungan interval untuk horizon tiga bulan disajikan pada Gambar 5.10.

**[Sisipkan Gambar 5.10 di sini — screenshot baris h=1 s.d. 3 sheet DMA 3x3 atau sheet Ringkasan 3 bulan]**

*Gambar 5.10 Interval Keyakinan 95% Prediksi DMA 3×3 untuk Agustus–Oktober 2026*

### 5.2.9 Implementasi pada Dashboard Sistem

Setelah rumus tervalidasi di Excel, persamaan yang sama dijalankan pada modul Forecast Demand. Gambar 5.11 menampilkan hasil komparasi metode, nilai MAPE dan MSE, serta grafik ramalan beserta interval keyakinan. Kesamaan angka Excel dan sistem menunjukkan bahwa dashboard adalah sarana penyajian analisis, bukan pengganti perhitungan.

**[Sisipkan Gambar 5.11 di sini — file docs/gambar-5-4-komparasi-forecast.png]**

*Gambar 5.11 Antarmuka Modul Komparasi Metode Forecasting pada Sistem*

Data demand yang menjadi masukan peramalan berasal dari transaksi stok keluar (sales order) yang sah. Pengelolaan transaksi dan data pelanggan manufaktur disajikan pada Gambar 5.12.

**[Sisipkan Gambar 5.12 di sini — file docs/gambar-5-5-sales-order-customer.png]**

*Gambar 5.12 Antarmuka Pengelolaan Data Transaksi Sales Order dan Pelanggan Manufaktur*

Pengujian pada subbab ini menunjukkan dua hal. Pertama, kelima metode dapat dihitung ulang secara manual di Excel dan menghasilkan MAPE serta MSE yang sama dengan sistem, sehingga implementasi bukan kotak hitam. Kedua, pada kategori PP regresi linear paling akurat dengan MAPE 19,82%, tetapi dashboard tetap menampilkan DMA dan DES karena kategori barang lain dapat menghasilkan urutan MAPE yang berbeda. Peramalan menjawab berapa ton yang perlu disiapkan pada periode berikutnya. Dashboard menjawab dari mana angka itu berasal, seberapa besar galatnya, dan seberapa lebar interval keyakinannya.
