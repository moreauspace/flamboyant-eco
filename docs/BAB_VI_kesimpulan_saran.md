# BAB VI — Kesimpulan dan Saran

## Versi PowerPoint (paragraf pendek)

### Kesimpulan

Hasil akhir sistem adalah aplikasi web monitoring stok CV. Flamboyant Plastik yang sudah dapat dipakai operasional, dengan modul Forecast Demand terpasang pada akun sales. Program berjalan dari transaksi stok keluar: berat kg dijumlah per bulan, dikonversi ke ton, digabung per kategori (PP, GELAS, dan seterusnya), lalu disimpan sebagai demand historis. Pengguna juga dapat menambah data manual atau mengimpor Excel. Setelah kategori dipilih, sistem menampilkan grafik demand aktual, kemudian menghitung DMA 3×3, DMA 4×4, DES α=0,3, DES α=0,4, dan regresi linear di server. Layar menampilkan Ft, MAPE, MSE, grafik prediksi, dan interval keyakinan 95%. Mode Auto memilih metode dengan MAPE terendah.

Pada kategori PP (19 bulan), regresi linear paling akurat (MAPE 19,82%), diikuti DES 0,3 (29,43%), DES 0,4 (32,75%), DMA 3×3 (33,91%), dan DMA 4×4 (36,46%). Hitungan Excel sama dengan sistem, sehingga forecast ini bukan hanya tampilan dashboard, melainkan alat bantu pengadaan yang rumusnya dapat dicek ulang.

Modul dikerjakan dengan Scrum. Pekerjaan dianggap selesai hanya jika rumus, MAPE, dan interval cocok dengan Excel, dan halaman dapat dijalankan pada peran sales.

### Saran

Setiap kategori barang harus dihitung ulang; hasil Auto pada PP tidak otomatis berlaku untuk GELAS, TUTUP, atau DECOLID. Jangan mengisi Dt = 0, dan jangan memakai batas atas interval sebagai target beli.

Pengembangan berikutnya dapat menguji semua kategori, menambah data, dan menghubungkan Ft ke rencana pembelian. Manfaat forecast sebaiknya diukur dari turunnya stockout atau overstock, bukan hanya dari MAPE.

---

## Versi laporan lengkap (Word)

---

## 6.1 Kesimpulan

Penelitian ini menghasilkan sistem informasi monitoring stok berbasis web pada CV. Flamboyant Plastik yang sudah terintegrasi dengan modul Forecast Demand. Program dijalankan melalui akun sales. Alurnya dimulai dari pencatatan stok keluar; berat dalam kilogram dijumlah per bulan, dikonversi menjadi ton, dan digabung menurut kategori barang. Data itu dapat dilengkapi input manual atau impor Excel. Pengguna memilih kategori, melihat grafik demand aktual, lalu menjalankan DMA 3×3, DMA 4×4, DES α = 0,3, DES α = 0,4, regresi linear, atau Auto. Perhitungan dilakukan di server sehingga rumus seragam. Hasil yang tampil adalah nilai ramalan, MAPE, MSE, grafik prediksi, dan interval keyakinan 95%. Kebutuhan peramalan muncul karena volume permintaan gilingan plastik fluktuatif. Pada kategori PP, demand aktual dalam 19 bulan berkisar antara 118,387 ton hingga 315,227 ton, sehingga pengadaan yang hanya mengandalkan stok akhir hari atau kebiasaan lama berisiko stockout atau penumpukan barang.

Lima metode yang diimplementasikan pada sistem adalah Double Moving Average 3×3, Double Moving Average 4×4, Double Exponential Smoothing α = 0,3, Double Exponential Smoothing α = 0,4, dan regresi linear dengan t = 1 sampai n. Persamaan pada program diselaraskan dengan hitungan Microsoft Excel, termasuk MAPE dan MSE dari Dt versus Ft historis serta interval keyakinan 95% pada ramalan ke depan. Validasi manual menunjukkan angka Excel sama dengan keluaran sistem. Pada kategori PP, DMA 3×3 menghasilkan MAPE 33,91%, DMA 4×4 sebesar 36,46%, DES α = 0,3 sebesar 29,43%, DES α = 0,4 sebesar 32,75%, dan regresi linear sebesar 19,82%. Mode Auto memilih regresi linear karena MAPE-nya terendah. Baris Dt ≤ 0 tidak diikutkan ke MAPE karena rumus membagi dengan Dt, dan demand operasional diambil dari stok keluar sah yang dikonversi ke ton per bulan per kategori.

Pengembangan modul forecast dilakukan secara iteratif mengikuti Scrum. Planning menetapkan user story dan kriteria penerimaan berupa kesamaan rumus serta angka error dengan Excel. Implementation membangun fitur secara bertahap dari pencatatan demand, sinkronisasi stok keluar, impor, kategori, lima metode, hingga interval keyakinan. Review membandingkan antarmuka dan hasil hitungan, sementara retrospective memperbaiki temuan seperti baris impor yang terlewat, Dt = 0, dan rumus Excel yang bergeser. Definition of done mensyaratkan rumus, MAPE/MSE, lima metode, data ton per kategori, interval 95%, dan kesesuaian angka dengan Excel sebelum pekerjaan dianggap selesai. Dengan demikian kesimpulan utamanya adalah bahwa sistem forecast pada penelitian ini layak dipakai sebagai alat bantu pengadaan hanya jika hasilnya dapat dihitung ulang secara analitis, bukan semata-mata karena dashboardnya tampil.

## 6.2 Saran

Bagi CV. Flamboyant Plastik, hasil Auto pada kategori PP jangan dianggap berlaku otomatis untuk semua jenis barang. Kategori lain seperti GELAS, TUTUP, atau DECOLID dapat menghasilkan urutan MAPE yang berbeda, sehingga setiap kategori tetap perlu dijalankan dan dibaca perbandingannya sebelum keputusan beli. Data Dt = 0 atau bulan tanpa penjualan sebaiknya dikosongkan, bukan diisi nol, agar MAPE tidak rusak. Interval keyakinan 95% hendaknya dibaca sebagai rentang ketidakpastian, bukan sebagai target pengadaan yang harus diambil di batas atas.

Bagi pengembangan sistem selanjutnya, disarankan menambah uji pada seluruh kategori forecast dan memperpanjang data historis agar tren musiman lebih terbaca. Metode lain seperti Holt-Winters dapat dibandingkan jika pola musiman sudah kuat. Hasil ramalan juga dapat dihubungkan langsung ke rencana pembelian atau peringatan stok minimum agar angka Ft tidak berhenti di grafik. Dokumentasi rumus dan file Excel validasi perlu dijaga agar setiap perubahan kode diuji ulang terhadap hitungan manual. Penelitian lanjutan dapat mengukur apakah pemakaian dashboard benar-benar menurunkan stockout atau overstock di gudang, sehingga manfaat forecast tidak hanya dibuktikan dari MAPE, tetapi dari kinerja operasional.
