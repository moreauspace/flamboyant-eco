# BAB VI — Kesimpulan dan Saran

## Versi PowerPoint (paragraf pendek)

### Kesimpulan

Demand PP fluktuatif (118,387–315,227 ton dalam 19 bulan), sehingga pengadaan tidak cukup mengandalkan stok harian. Forecast menaksir kebutuhan periode berikutnya; dashboard memakai rumus yang sama dengan Excel agar hitungan bisa diulang dan dibandingkan.

Lima metode diuji pada kategori PP. MAPE terendah adalah regresi linear 19,82%, lalu DES 0,3 sebesar 29,43%, DES 0,4 sebesar 32,75%, DMA 3×3 sebesar 33,91%, dan DMA 4×4 sebesar 36,46%. Angka Excel sama dengan sistem, sehingga Auto memilih regresi linear.

Modul forecast dikerjakan dengan Scrum. Pekerjaan baru dianggap selesai jika rumus, MAPE, dan interval 95% cocok dengan Excel, bukan hanya karena dashboardnya tampil.

### Saran

Setiap kategori barang harus dihitung ulang; hasil Auto pada PP tidak otomatis berlaku untuk GELAS, TUTUP, atau DECOLID. Jangan mengisi Dt = 0, dan jangan memakai batas atas interval sebagai target beli.

Pengembangan berikutnya dapat menguji semua kategori, menambah data, dan menghubungkan Ft ke rencana pembelian. Manfaat forecast sebaiknya diukur dari turunnya stockout atau overstock, bukan hanya dari MAPE.

---

## Versi laporan lengkap (Word)

---

## 6.1 Kesimpulan

Penelitian ini menghasilkan sistem informasi monitoring stok pada CV. Flamboyant Plastik yang tidak hanya mencatat transaksi, tetapi juga menghitung peramalan demand. Kebutuhan peramalan muncul karena volume permintaan gilingan plastik fluktuatif. Pada kategori PP, demand aktual dalam 19 bulan berkisar antara 118,387 ton hingga 315,227 ton, sehingga pengadaan yang hanya mengandalkan stok akhir hari atau kebiasaan lama berisiko stockout atau penumpukan barang. Forecast dipakai untuk menaksir kebutuhan periode berikutnya dari data historis, sedangkan dashboard dipakai agar perhitungan itu dapat diulang setiap bulan, dibandingkan antar metode, dan dibaca bersama oleh sales serta manajer tanpa menyusun ulang spreadsheet.

Lima metode yang diimplementasikan pada sistem adalah Double Moving Average 3×3, Double Moving Average 4×4, Double Exponential Smoothing α = 0,3, Double Exponential Smoothing α = 0,4, dan regresi linear dengan t = 1 sampai n. Persamaan pada program diselaraskan dengan hitungan Microsoft Excel, termasuk MAPE dan MSE dari Dt versus Ft historis serta interval keyakinan 95% pada ramalan ke depan. Validasi manual menunjukkan angka Excel sama dengan keluaran sistem. Pada kategori PP, DMA 3×3 menghasilkan MAPE 33,91%, DMA 4×4 sebesar 36,46%, DES α = 0,3 sebesar 29,43%, DES α = 0,4 sebesar 32,75%, dan regresi linear sebesar 19,82%. Mode Auto memilih regresi linear karena MAPE-nya terendah. Baris Dt ≤ 0 tidak diikutkan ke MAPE karena rumus membagi dengan Dt, dan demand operasional diambil dari stok keluar sah yang dikonversi ke ton per bulan per kategori.

Pengembangan modul forecast dilakukan secara iteratif mengikuti Scrum. Planning menetapkan user story dan kriteria penerimaan berupa kesamaan rumus serta angka error dengan Excel. Implementation membangun fitur secara bertahap dari pencatatan demand, sinkronisasi stok keluar, impor, kategori, lima metode, hingga interval keyakinan. Review membandingkan antarmuka dan hasil hitungan, sementara retrospective memperbaiki temuan seperti baris impor yang terlewat, Dt = 0, dan rumus Excel yang bergeser. Definition of done mensyaratkan rumus, MAPE/MSE, lima metode, data ton per kategori, interval 95%, dan kesesuaian angka dengan Excel sebelum pekerjaan dianggap selesai. Dengan demikian kesimpulan utamanya adalah bahwa sistem forecast pada penelitian ini layak dipakai sebagai alat bantu pengadaan hanya jika hasilnya dapat dihitung ulang secara analitis, bukan semata-mata karena dashboardnya tampil.

## 6.2 Saran

Bagi CV. Flamboyant Plastik, hasil Auto pada kategori PP jangan dianggap berlaku otomatis untuk semua jenis barang. Kategori lain seperti GELAS, TUTUP, atau DECOLID dapat menghasilkan urutan MAPE yang berbeda, sehingga setiap kategori tetap perlu dijalankan dan dibaca perbandingannya sebelum keputusan beli. Data Dt = 0 atau bulan tanpa penjualan sebaiknya dikosongkan, bukan diisi nol, agar MAPE tidak rusak. Interval keyakinan 95% hendaknya dibaca sebagai rentang ketidakpastian, bukan sebagai target pengadaan yang harus diambil di batas atas.

Bagi pengembangan sistem selanjutnya, disarankan menambah uji pada seluruh kategori forecast dan memperpanjang data historis agar tren musiman lebih terbaca. Metode lain seperti Holt-Winters dapat dibandingkan jika pola musiman sudah kuat. Hasil ramalan juga dapat dihubungkan langsung ke rencana pembelian atau peringatan stok minimum agar angka Ft tidak berhenti di grafik. Dokumentasi rumus dan file Excel validasi perlu dijaga agar setiap perubahan kode diuji ulang terhadap hitungan manual. Penelitian lanjutan dapat mengukur apakah pemakaian dashboard benar-benar menurunkan stockout atau overstock di gudang, sehingga manfaat forecast tidak hanya dibuktikan dari MAPE, tetapi dari kinerja operasional.
