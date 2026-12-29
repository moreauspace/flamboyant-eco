# Teks laporan — Scrum pada pembuatan modul forecast

Salin ke BAB III (metodologi) atau BAB IV (implementasi). Jika nomor subbab bentrok, ganti 3.x menjadi nomor bab Anda.

---

## 3.x Pengembangan Modul Forecast dengan Scrum

Modul Forecast Demand dikembangkan secara iteratif mengikuti kerangka Scrum. Product Owner adalah pihak CV. Flamboyant Plastik bersama pembimbing, yang menetapkan kebutuhan bisnis (peramalan demand untuk pengadaan). Peneliti berperan sebagai tim pengembang. Setiap siklus terdiri atas *sprint planning*, implementasi, *sprint review*, dan *sprint retrospective*, dengan *definition of done* yang disepakati sebelum pekerjaan dianggap selesai. Pendekatan ini dipilih karena rumus peramalan, sumber data, dan tampilan dashboard tidak dapat ditetapkan sekaligus; setiap tinjauan menghasilkan perbaikan yang harus masuk sprint berikutnya.

### 3.x.1 Sprint Planning

Sprint planning merinci *product backlog* menjadi *sprint backlog* yang dapat diselesaikan dalam satu iterasi. Backlog modul forecast disusun sebagai *user story* berikut.

1. Sebagai petugas sales, saya ingin mencatat demand bulanan dalam satuan ton agar data historis tersedia untuk peramalan.
2. Sebagai petugas sales, saya ingin demand terisi otomatis dari stok keluar (kg dikonversi ke ton, tanpa mix stok dan tanpa koreksi setel nol) agar data tidak diketik ulang.
3. Sebagai petugas sales, saya ingin mengimpor file Excel demand agar data skripsi dan data operasional dapat diselaraskan.
4. Sebagai petugas sales, saya ingin melihat grafik demand aktual per kategori (PP, GELAS, dan seterusnya) sebelum metode dijalankan.
5. Sebagai petugas sales dan manajer, saya ingin sistem menghitung DMA 3×3, DMA 4×4, DES α = 0,3, DES α = 0,4, dan regresi linear dengan rumus yang sama dengan Excel.
6. Sebagai pengguna, saya ingin MAPE dan MSE ditampilkan untuk setiap metode, dan mode Auto memilih MAPE terendah, agar pemilihan metode objektif.
7. Sebagai pengguna, saya ingin melihat interval keyakinan 95% pada grafik prediksi agar ketidakpastian ramalan terbaca.

Pada planning, setiap story dipecah menjadi tugas teknis: skema tabel `demand_history`, mesin rumus pada server, API, antarmuka React, serta lembar Excel untuk validasi. Kriteria penerimaan ditetapkan di awal, misalnya “MAPE DES α = 0,3 kategori PP harus 29,43% seperti Excel” dan “Dt ≤ 0 tidak boleh masuk MAPE”. Story yang belum rinci rumusnya (misalnya interval keyakinan) tidak dimasukkan ke sprint yang sama dengan pembangunan halaman kosong; rumus harus sudah disepakati pada planning.

### 3.x.2 Implementation (Sprint)

Implementasi mengikuti urutan backlog, bukan membangun dashboard utuh pada hari pertama. Increment yang dihasilkan secara berurutan adalah sebagai berikut.

Increment pertama membangun halaman Forecast Demand: input demand bulanan, penyimpanan historis, dan kerangka prediksi. Increment kedua menyinkronkan demand dari stok keluar secara otomatis (agregasi per produk per bulan, konversi kg ke ton). Increment ketiga menambahkan impor banyak file Excel. Increment keempat mengubah satuan analisis dari SKU tunggal menjadi kategori (PP, GELAS, MESRAN, BLW, NASO, DECOLID, TUTUP) dan menanamkan DMA, DES, serta regresi linear. Increment kelima menampilkan grafik demand aktual sebelum metode dipilih. Increment keenam menyelaraskan rumus dengan Excel skripsi: DMA 3×3 dan 4×4, DES α = 0,3 dan 0,4, t = 1 … n pada regresi, serta MAPE/MSE dari Ft versus Dt. Increment ketujuh menangani kasus Dt = 0 (dilewati pada MAPE/MSE dan tidak diimpor) serta menambahkan interval keyakinan 95%.

Setiap increment diintegrasikan ke cabang utama setelah dapat dijalankan pada lingkungan lokal (API dan antarmuka). Mesin hitung berada di sisi server agar rumus tidak menyimpang antar peramban, sedangkan Excel dipakai sebagai alat uji, bukan sebagai pengganti program.

### 3.x.3 Sprint Review

Sprint review memeriksa increment bersama kriteria penerimaan, bukan hanya melihat apakah halaman tampil. Tinjauan modul forecast dilakukan dengan tiga cara.

Pertama, uji fungsional pada peran sales: login, pilih kategori, jalankan Auto dan masing-masing metode, baca MAPE, MSE, grafik, dan interval. Kedua, uji kesamaan angka dengan Excel. Contoh yang dipakai sebagai acuan adalah kategori PP: DES α = 0,3 menghasilkan MAPE 29,43% dan MSE 4.094,53; DMA 3×3 menghasilkan ramalan September 2026 sebesar 108,57 ton dengan interval 0–328,96 ton. Jika Excel dan sistem berbeda, increment dinyatakan belum selesai meskipun antarmuka sudah ada. Ketiga, tinjauan terhadap kelengkapan metode. Pada salah satu review ditemukan bahwa antarmuka lokal masih menampilkan dua metode (DMA dan DES) sementara Excel skripsi memakai lima metode; temuan itu menjadi masukan sprint berikutnya, bukan dianggap selesai.

Review juga memeriksa kualitas data. Selisih total demand 8.040,67 versus 8.062,196 ton ditelusuri sampai ketahuan satu baris TUTUP Juli 2026 yang terlewat pada impor. Baris Dt = 0 pada TUTUP/DECOLID ditolak karena memecah MAPE. Temuan semacam ini dibawa ke retrospective, lalu direncanakan ulang pada planning sprint berikutnya.

### 3.x.4 Sprint Retrospective

Retrospective menilai proses pengerjaan, bukan hanya produk. Beberapa temuan pada pengembangan forecast dan perbaikannya adalah sebagai berikut.

Perhitungan di Excel mudah bergeser jika rumus `at` disalin dari baris sebelumnya, sehingga MAPE DES tidak sama dengan sistem. Kesepakatan retrospective adalah menempatkan rumus pada sistem sebagai acuan, lalu Excel disesuaikan (inisialisasi S′1 = S″1 = X1, Ft = a_{t−1} + b_{t−1}). Impor Excel sempat melewatkan baris terakhir karena rentang sheet tidak mencakup baris paling bawah; impor kemudian diperluas agar seluruh sel terpakai terbaca. Nilai Dt = 0 merusak MAPE; sprint berikutnya menolak impor nol, melewati bulan nol pada error, dan membersihkan baris ≤ 0. Perbedaan lingkungan pratinjau (salinan proyek lain yang masih memakai dua metode) menunda review yang sah; retrospective menetapkan bahwa uji selalu dilakukan pada repositori kerja yang sama. Akhirnya, screenshot dashboard tanpa hitungan manual dinilai tidak cukup untuk bab hasil; sprint dokumentasi menambahkan validasi Excel per metode sebelum antarmuka.

Setiap retrospective menghasilkan tindakan konkret yang masuk backlog sprint berikutnya, sehingga rumus, data, dan laporan bergerak bersama.

### 3.x.5 Definition of Done

Sebuah *user story* modul forecast dinyatakan selesai hanya jika seluruh butir berikut terpenuhi.

1. Rumus pada server sama dengan rumus Excel yang disepakati (DMA n×n Brown, DES Brown, regresi t = 1 … n).
2. MAPE dan MSE terhitung dari Dt versus Ft historis; baris Dt ≤ 0 dilewati.
3. Lima metode tampil pada antarmuka, termasuk mode Auto yang memilih MAPE terendah.
4. Demand historis dapat berasal dari stok keluar, input manual, atau impor Excel, dalam satuan ton per bulan per kategori.
5. Grafik demand aktual tampil sebelum prediksi; grafik prediksi menampilkan interval keyakinan 95% dengan batas bawah tidak negatif.
6. Hasil uji angka pada kategori PP cocok dengan Excel (contoh: DES α = 0,3 MAPE 29,43%; regresi linear MAPE 19,82%).
7. Halaman dapat dijalankan pada peran sales di lingkungan lokal repositori ini, tanpa mengandalkan salinan proyek lain.
8. Perubahan terintegrasi ke repositori utama, dan bukti validasi (tabel Excel atau cuplikan perhitungan) tersedia untuk laporan.

Jika salah satu butir gagal—misalnya antarmuka sudah ada tetapi MAPE berbeda dari Excel—pekerjaan dikembalikan ke sprint backlog dan tidak dianggap *done*.

### 3.x.6 Keterkaitan Scrum dengan Analisis Forecast

Scrum pada modul ini bukan formalitas manajemen proyek. Planning memaksa rumus dan kriteria error disepakati sebelum kode ditulis. Review memaksa perbandingan Excel–sistem, sehingga analisis (MAPE, pemilihan metode, interval) tidak terpisah dari implementasi. Retrospective menjelaskan mengapa rumus sempat salah dan bagaimana data nol ditangani. Definition of done mencegah bab hasil hanya berisi screenshot dashboard tanpa validasi hitungan. Dengan siklus itu, pembuatan forecast memenuhi dua tujuan sekaligus: sistem dapat dipakai operasional, dan perhitungan dapat dipertanggungjawabkan secara analitis.
