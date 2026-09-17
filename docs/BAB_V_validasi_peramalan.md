# BAB V — Teks validasi hitungan + letak gambar

Salin ke Word. Angka di bawah **kategori PP**, 19 bulan (Jan 2025–Jul 2026), **sama dengan sistem dan file Excel**.

File kerja:

- `docs/des-alpha-03-pp.xlsx` — DES α=0,3 (sheet **Kunci sistem**)
- `docs/interval-keyakinan-forecast.xlsx` — DMA 3×3, DMA 4×4, DES 0,3, DES 0,4, regresi, interval 95%
- `docs/gambar-5-3-alur-forecast.mmd` — alur proses (bukan screenshot dashboard)
- `docs/gambar-5-4-komparasi-forecast.png` — antarmuka (dipindah nomornya, lihat akhir)
- `docs/gambar-5-5-sales-order-customer.png` — sales order (dipindah nomornya)

**Jangan** menaruh screenshot dashboard sebelum ada contoh hitungan manual. Urutan: rumus → Excel → cocokkan ke sistem → baru antarmuka.

---

## Penomoran gambar yang disarankan

| No baru | Isi | File / cara dapat |
|---|---|---|
| **Gambar 5.3** | Alur data transaksi → demand → metode forecast | Export mermaid `gambar-5-3-alur-forecast.mmd` |
| **Gambar 5.4** | Excel DMA 3×3 (tabel S′, S″, at, bt, Ft, et) | Screenshot sheet **DMA 3x3** di `interval-keyakinan-forecast.xlsx` (bagian historis) |
| **Gambar 5.5** | Excel DMA 4×4 | Screenshot sheet **DMA 4x4** |
| **Gambar 5.6** | Excel DES α=0,3 | Screenshot sheet **Kunci sistem** di `des-alpha-03-pp.xlsx` |
| **Gambar 5.7** | Excel DES α=0,4 | Screenshot sheet **DES 0,4** di `interval-keyakinan-forecast.xlsx` |
| **Gambar 5.8** | Excel regresi linear (t, Dt, Ft, et, a, b) | Screenshot sheet **Regresi Linear** |
| **Gambar 5.9** | Tabel perbandingan MAPE/MSE lima metode | Tabel Word (angka di bawah) atau screenshot kartu **Perbandingan Metode** *setelah* tabel Excel |
| **Gambar 5.10** | Interval keyakinan 95% (contoh DMA 3×3 Agu–Okt 2026) | Screenshot prediksi sheet **DMA 3x3** atau **Ringkasan 3 bulan** |
| **Gambar 5.11** | Antarmuka komparasi metode di sistem | File lama `gambar-5-4-komparasi-forecast.png` |
| **Gambar 5.12** | Antarmuka stok keluar & pelanggan | File lama `gambar-5-5-sales-order-customer.png` |

Caption Word (salin):

- *Gambar 5.3 Alur Pemrosesan Data Transaksi dan Perhitungan Forecasting*
- *Gambar 5.4 Validasi Perhitungan DMA 3×3 pada Microsoft Excel (Kategori PP)*
- *Gambar 5.5 Validasi Perhitungan DMA 4×4 pada Microsoft Excel (Kategori PP)*
- *Gambar 5.6 Validasi Perhitungan DES α=0,3 pada Microsoft Excel (Kategori PP)*
- *Gambar 5.7 Validasi Perhitungan DES α=0,4 pada Microsoft Excel (Kategori PP)*
- *Gambar 5.8 Validasi Perhitungan Regresi Linear pada Microsoft Excel (Kategori PP)*
- *Gambar 5.9 Perbandingan MAPE dan MSE Lima Metode Peramalan (Kategori PP)*
- *Gambar 5.10 Interval Keyakinan 95% Prediksi DMA 3×3 untuk Agustus–Oktober 2026*
- *Gambar 5.11 Antarmuka Modul Komparasi Metode Forecasting pada Sistem*
- *Gambar 5.12 Antarmuka Pengelolaan Data Transaksi Sales Order dan Pelanggan Manufaktur*

Jika Gambar 5.1–5.2 sudah terpakai untuk hal lain, **jangan geser 5.3**. Yang digeser hanya antarmuka lama (dahulu 5.4 dan 5.5 menjadi 5.11 dan 5.12).

---

## 5.x Analisis kebutuhan peramalan dan dashboard

*(Letak: awal subbab hasil forecast, **sebelum** screenshot sistem.)*

Permintaan gilingan plastik pada CV. Flamboyant Plastik bersifat fluktuatif antar bulan. Pada kategori PP, demand aktual berkisar dari 118,387 ton hingga 315,227 ton dalam 19 bulan pengamatan. Fluktuasi tersebut menyulitkan bagian sales dan purchasing jika hanya mengandalkan stok akhir hari atau intuisi. Keterlambatan pengadaan bahan dari supplier grinding berisiko stockout, sedangkan pembelian berlebih berisiko menumpuk stok. Oleh karena itu diperlukan **peramalan demand** agar kuantitas pengadaan pada periode berikutnya dapat dihitung dari pola historis, bukan dari tebakan.

Peramalan saja tidak cukup jika hasilnya hanya dihitung sekali di Excel. Keputusan operasional diulang setiap bulan, melibatkan lebih dari satu metode, dan harus dapat diawasi oleh sales maupun manajer. **Dashboard forecast** dipakai agar (1) data demand terbarui dari stok keluar nyata, (2) lima metode dihitung dengan rumus yang sama dengan Excel, (3) metode terbaik dipilih secara objektif melalui MAPE, dan (4) hasil ramalan beserta interval keyakinan dapat dibaca tanpa mengulang penyusunan spreadsheet. Dengan demikian sistem informasi tidak menggantikan analisis, melainkan menanamkan analisis tersebut ke dalam operasi harian.

Validasi dilakukan dengan menghitung ulang minimal satu langkah penuh setiap metode di Microsoft Excel, kemudian membandingkannya dengan keluaran sistem. Persamaan di sistem disalin dari rumus Excel; yang diuji adalah kesamaan angka, bukan sekadar kemiripan tampilan.

**Letak Gambar 5.3:** setelah dua paragraf di atas, sebelum tabel data. Kalimat pengantar:

> Alur pemrosesan data dari pencatatan stok keluar hingga perhitungan lima metode peramalan disajikan pada Gambar 5.3.

---

## Data yang dipakai (tulis sebagai tabel Word, bukan screenshot)

Kategori **PP**, satuan **ton**, n = 19, ΣDt = 3.238,182.

| t | Periode | Dt (ton) |
|---|---|---|
| 1 | Jan 2025 | 222,850 |
| 2 | Feb 2025 | 189,945 |
| 3 | Mar 2025 | 138,570 |
| 4 | Apr 2025 | 193,364 |
| 5 | Mei 2025 | 170,681 |
| 6 | Jun 2025 | 124,648 |
| … | … | … |
| 19 | Jul 2026 | 147,642 |

Kalimat:

> Data demand aktual kategori PP yang digunakan pada validasi manual dan pada sistem ditampilkan pada Tabel 5.x. Baris Dt ≤ 0 tidak dipakai karena rumus MAPE membagi dengan Dt.

---

## 5.x.1 Double Moving Average 3×3

Persamaan sistem (Brown), sama dengan Excel:

\[
S'_t = \frac{X_t+X_{t-1}+X_{t-2}}{3},\quad
S''_t = \frac{S'_t+S'_{t-1}+S'_{t-2}}{3}
\]

\[
a_t = 2S'_t-S''_t,\quad
b_t = \frac{2}{3-1}(S'_t-S''_t),\quad
F_{t+1}=a_t+b_t
\]

Contoh hitungan manual **satu langkah lengkap** (periode t = 5 → ramalan t = 6):

\[
S'_3=\frac{222{,}850+189{,}945+138{,}570}{3}=183{,}788
\]

\[
S'_4=\frac{189{,}945+138{,}570+193{,}364}{3}=173{,}960
\]

\[
S'_5=\frac{138{,}570+193{,}364+170{,}681}{3}=167{,}538
\]

\[
S''_5=\frac{183{,}788+173{,}960+167{,}538}{3}=175{,}095
\]

\[
a_5=2(167{,}538)-175{,}095=159{,}981
\]

\[
b_5=1\times(167{,}538-175{,}095)=-7{,}557
\]

\[
F_6=159{,}981+(-7{,}557)=152{,}424
\]

Dt aktual Juni 2025 = 124,648 ton, sehingga \(e_6=124{,}648-152{,}424=-27{,}776\).

Kalimat pembahasan:

> Perhitungan DMA 3×3 pada Excel untuk periode ke-5 menghasilkan \(F_6=152{,}424\) ton. Nilai yang sama diperoleh pada mesin forecast sistem. Setelah seluruh baris one-step dihitung, MAPE DMA 3×3 kategori PP adalah **33,91%** dan MSE **5.874,11**. Hasil tersebut menunjukkan bahwa metode ini mengikuti pola data, tetapi galat persentase masih lebih tinggi daripada regresi linear.

**Letak Gambar 5.4:** tepat setelah contoh \(F_6\).

> Rincian kolom \(S'\), \(S''\), \(a_t\), \(b_t\), \(F_t\), dan \(e_t\) pada Excel disajikan pada Gambar 5.4.

---

## 5.x.2 Double Moving Average 4×4

Persamaan sama, n = 4:

\[
b_t=\frac{2}{4-1}(S'_t-S''_t)=\frac{2}{3}(S'_t-S''_t),\quad F_{t+1}=a_t+b_t
\]

Contoh **satu langkah** pada t = 7 (S″ pertama lengkap) untuk meramal t = 8:

\[
S'_7=161{,}061,\quad S''_7=169{,}300
\]

\[
a_7=2(161{,}061)-169{,}300=152{,}822
\]

\[
b_7=\frac{2}{3}(161{,}061-169{,}300)=-5{,}493
\]

\[
F_8=152{,}822-5{,}493=147{,}330
\]

Dt Agustus 2025 = 196,665 ton. MAPE sistem DMA 4×4 = **36,46%**, MSE = **5.976,92**.

Kalimat:

> DMA 4×4 memakai jendela yang lebih panjang sehingga \(S''\) baru tersedia pada periode ke-7. Satu langkah manual menghasilkan \(F_8=147{,}330\) ton, sesuai Excel dan sistem. MAPE 36,46% sedikit lebih buruk daripada DMA 3×3 pada data PP, sehingga jendela 4×4 tidak dipilih sebagai metode Auto.

**Letak Gambar 5.5:** setelah paragraf itu.

---

## 5.x.3 Double Exponential Smoothing α = 0,3

Persamaan sistem:

\[
S'_1=S''_1=X_1
\]

\[
S'_t=\alpha X_t+(1-\alpha)S'_{t-1},\quad
S''_t=\alpha S'_t+(1-\alpha)S''_{t-1}
\]

\[
a_t=2S'_t-S''_t,\quad
b_t=\frac{\alpha}{1-\alpha}(S'_t-S''_t),\quad
F_t=a_{t-1}+b_{t-1}
\]

α = 0,3 sehingga \(\alpha/(1-\alpha)=0{,}3/0{,}7\). **Period 1:** \(S'=S''=222{,}850\), \(a_1=222{,}850\), \(b_1=0\), \(F_1\) kosong.

Period 2 (satu langkah penuh):

\[
F_2=a_1+b_1=222{,}850
\]

\[
S'_2=0{,}3(189{,}945)+0{,}7(222{,}850)=212{,}979
\]

\[
S''_2=0{,}3(212{,}979)+0{,}7(222{,}850)=219{,}889
\]

\[
a_2=2(212{,}979)-219{,}889=206{,}068,\quad
b_2=\frac{0{,}3}{0{,}7}(212{,}979-219{,}889)=-2{,}961
\]

\[
e_2=189{,}945-222{,}850=-32{,}905
\]

Period 3: \(a_3=170{,}193\) (bukan meniru \(a_2\)). \(F_3=a_2+b_2=203{,}107\). MAPE DES 0,3 = **29,43%**, MSE = **4.094,53** (18 baris et, t = 2…19).

Kalimat:

> Inisialisasi Brown memakai \(S'_1=S''_1=X_1\). Kesalahan yang sering terjadi di Excel adalah menyalin \(a_t\) periode sebelumnya, sehingga \(F_t\) bergeser. Setelah rumus \(a_t=2S'_t-S''_t\) dihitung pada baris yang sama, MAPE Excel sama dengan sistem, yaitu 29,43%.

**Letak Gambar 5.6:** screenshot `des-alpha-03-pp.xlsx` sheet **Kunci sistem** (MAPE 29,43 dan MSE 4.094,53 terlihat di bawah tabel).

---

## 5.x.4 Double Exponential Smoothing α = 0,4

Rumus identik, α = 0,4 sehingga \(\alpha/(1-\alpha)=0{,}4/0{,}6\). Period 1 sama: \(F_1\) kosong, \(b_1=0\).

Period 2:

\[
F_2=222{,}850
\]

\[
S'_2=0{,}4(189{,}945)+0{,}6(222{,}850)=209{,}688
\]

\[
S''_2=0{,}4(209{,}688)+0{,}6(222{,}850)=217{,}585
\]

\[
a_2=201{,}791,\quad b_2=-5{,}265,\quad e_2=-32{,}905
\]

Period 3: \(F_3=a_2+b_2=196{,}526\). MAPE DES 0,4 = **32,75%**, MSE = **4.901,83**.

Kalimat:

> Alpha yang lebih besar membuat ramalan lebih peka terhadap data terbaru. Pada kategori PP, DES α=0,4 menghasilkan MAPE 32,75%, lebih tinggi daripada α=0,3 (29,43%), sehingga α=0,3 lebih sesuai untuk data ini.

**Letak Gambar 5.7:** sheet **DES 0,4**.

---

## 5.x.5 Regresi linear (t = 1 … n)

Persamaan sistem sama dengan `INTERCEPT` / `SLOPE` Excel:

\[
\hat{Y}_t=a+b\cdot t,\quad t=1,2,\ldots,n
\]

\[
b=\frac{\sum(t-\bar t)(D_t-\bar D)}{\sum(t-\bar t)^2},\quad
a=\bar D-b\cdot\bar t
\]

Untuk n = 19: \(\bar t=10\), \(\sum(t-\bar t)^2=570\). Hasil sistem: **a = 190,966**, **b = −2,054**.

Satu langkah (t = 1):

\[
F_1=190{,}966+(-2{,}054)(1)=188{,}912\text{ ton}
\]

MAPE = **19,82%**, MSE = **2.229,26** (seluruh 19 periode, Dt > 0).

Kalimat:

> \(\sum(t-\bar t)^2\) mengukur sebaran nomor periode, bukan jumlah demand. Nilai 570 dipakai sebagai penyebut slope dan sebagai bagian rumus interval prediksi. Intercept dan slope Excel (`INTERCEPT`, `SLOPE`) sama dengan sistem. MAPE 19,82% terendah di antara lima metode pada kategori PP, sehingga mode Auto memilih regresi linear.

**Letak Gambar 5.8:** sheet **Regresi Linear**.

---

## 5.x.6 Perbandingan metode dan pemilihan Auto

| Metode | MAPE | MSE | Terpilih Auto? |
|---|---|---|---|
| DMA 3×3 | 33,91% | 5.874,11 | Tidak |
| DMA 4×4 | 36,46% | 5.976,92 | Tidak |
| DES α=0,3 | 29,43% | 4.094,53 | Tidak |
| DES α=0,4 | 32,75% | 4.901,83 | Tidak |
| Regresi linear | **19,82%** | **2.229,26** | **Ya** |

Kalimat:

> Sistem tidak menetapkan metode secara subjektif. Mode Auto menghitung kelima rumus, lalu memilih MAPE terendah. Pada kategori PP, regresi linear terpilih. Dashboard menampilkan perbandingan itu agar pengguna melihat mengapa suatu metode dipakai, bukan hanya angka ramalan.

**Letak Gambar 5.9:** tabel di atas (Word) **lalu** boleh screenshot kartu perbandingan di sistem sebagai bukti implementasi, bukan sebagai pengganti tabel.

---

## 5.x.7 Interval keyakinan 95%

Bukan MAPE. Pita prediksi di sekitar \(F_{t+h}\):

\[
\text{bawah}=\max(0,\; F_{t+h}-1{,}96\cdot SE_h),\quad
\text{atas}=F_{t+h}+1{,}96\cdot SE_h
\]

DMA/DES: \(SE_h=\sigma\sqrt{h}\), \(\sigma=\) `STDEV.S(et)`.  
Regresi: \(SE_h=\sigma\sqrt{1+1/n+(t_h-\bar t)^2/\sum(t-\bar t)^2}\), \(t_h=n+h\).

Contoh **DMA 3×3**, data terakhir Juli 2026, h = 2 (September 2026):

\(F=108{,}57\) ton, bawah = **0**, atas = **328,96** ton (sama dengan tooltip grafik).

Kalimat:

> Interval 95% menunjukkan rentang ketidakpastian ramalan. Pada DMA 3×3 bulan September 2026, batas bawah terpotong di nol karena demand tidak negatif, sedangkan batas atas 328,96 ton. Semakin jauh horizon (h makin besar), \(SE_h\) DMA/DES membesar seiring \(\sqrt{h}\), sehingga pita pada grafik melebar.

**Letak Gambar 5.10:** screenshot baris h=1…3 sheet DMA 3×3 atau **Ringkasan 3 bulan**.

---

## 5.x.8 Implementasi pada dashboard *(baru di sini)*

Kalimat pengantar **Gambar 5.11**:

> Setelah rumus tervalidasi di Excel, persamaan yang sama dijalankan pada modul Forecast Demand. Gambar 5.11 menampilkan hasil komparasi metode, MAPE, MSE, dan grafik ramalan beserta interval keyakinan. Kesamaan angka Excel dan sistem menunjukkan bahwa dashboard merupakan sarana penyajian analisis, bukan pengganti perhitungan.

Kalimat **Gambar 5.12**:

> Data demand yang menjadi masukan peramalan berasal dari transaksi stok keluar (sales order) yang sah, tanpa mix stok dan tanpa koreksi setel nol. Pengelolaan transaksi dan data pelanggan disajikan pada Gambar 5.12.

---

## Kalimat penutup subbab (pembahasan)

Pengujian menunjukkan dua hal. Pertama, kelima metode dapat dihitung ulang secara manual di Excel dan menghasilkan MAPE/MSE yang sama dengan sistem; dengan demikian implementasi tidak “kotak hitam”. Kedua, pada kategori PP regresi linear paling akurat (MAPE 19,82%), tetapi dashboard tetap menampilkan DMA dan DES karena kategori lain dapat menghasilkan urutan MAPE yang berbeda, dan pengguna perlu melihat perbandingan itu sebelum memutuskan pengadaan. Forecast menjawab pertanyaan “berapa ton yang perlu disiapkan bulan depan”; dashboard menjawab pertanyaan “dari mana angka itu berasal, seberapa besar galatnya, dan seberapa lebar intervalnya”.
