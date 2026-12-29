# Teks kesimpulan laporan (siap salin ke Word)

- **5.3** = penutup BAB V (setelah pengujian forecast)  
- **6.1–6.2** = BAB VI Kesimpulan dan Saran (bagian forecast; gabungkan dengan kesimpulan modul lain jika ada)

---

## 5.3 Kesimpulan Pengujian Forecast

Pengujian perhitungan peramalan pada kategori PP menunjukkan bahwa kelima metode dapat diulang secara manual di Microsoft Excel dan menghasilkan MAPE serta MSE yang sama dengan sistem. Dengan demikian modul forecast bukan sekadar tampilan dashboard, melainkan implementasi rumus yang dapat divalidasi.

Pada 19 bulan data PP, regresi linear memberikan galat terendah (MAPE 19,82%; MSE 2.229,26) sehingga mode Auto memilih metode tersebut. DES α = 0,3 menempati urutan kedua (MAPE 29,43%), diikuti DES α = 0,4 (32,75%), DMA 3×3 (33,91%), dan DMA 4×4 (36,46%). Perbedaan itu menegaskan mengapa peramalan diperlukan: demand PP berfluktuasi (118,387–315,227 ton), sehingga pengadaan tidak dapat mengandalkan stok akhir hari. Dashboard diperlukan agar perbandingan metode, sumber data stok keluar, dan interval keyakinan 95% dapat dibaca setiap bulan tanpa menyusun ulang spreadsheet. Interval bukan pengganti MAPE; pada contoh DMA 3×3 bulan September 2026 ramalan 108,57 ton berada pada rentang 0–328,96 ton, yang menunjukkan ketidakpastian ramalan tetap harus dipertimbangkan saat merencanakan pengadaan.

Pengembangan mengikuti Scrum. Planning menetapkan rumus dan kriteria angka; implementasi menambah kemampuan secara bertahap; review membandingkan Excel dengan sistem; retrospective memperbaiki impor, kasus Dt = 0, dan rumus yang bergeser; definition of done menolak pekerjaan yang antarmukanya sudah ada tetapi hitungannya belum sama. Kesimpulan subbab ini adalah bahwa forecast menjawab berapa ton yang disiapkan, sedangkan dashboard dan validasi Excel menjawab dari mana angka itu berasal serta seberapa besar galatnya.

---

## BAB VI KESIMPULAN DAN SARAN

### 6.1 Kesimpulan

Berdasarkan perancangan, implementasi, dan pengujian modul peramalan demand pada sistem monitoring CV. Flamboyant Plastik, diperoleh kesimpulan sebagai berikut.

1. Peramalan demand diperlukan karena permintaan gilingan plastik bersifat fluktuatif. Tanpa ramalan, keputusan pengadaan bersifat reaktif dan berisiko stockout atau kelebihan stok. Dashboard forecast diperlukan karena perhitungan Excel sekali pakai tidak mencukupi untuk operasi bulanan yang melibatkan beberapa metode, beberapa kategori barang, dan beberapa peran pengguna.

2. Modul forecast mengimplementasikan lima metode yang sama dengan Excel skripsi, yaitu DMA 3×3, DMA 4×4, DES α = 0,3, DES α = 0,4, dan regresi linear (t = 1 … n). MAPE dan MSE dihitung dari Dt versus Ft historis; bulan dengan Dt ≤ 0 dilewati. Mode Auto memilih metode ber-MAPE terendah. Ramalan ke depan dilengkapi interval keyakinan 95%.

3. Validasi manual pada kategori PP (19 bulan, Januari 2025–Juli 2026) menunjukkan kesamaan hasil Excel dan sistem. MAPE berturut-turut adalah 33,91% (DMA 3×3), 36,46% (DMA 4×4), 29,43% (DES α = 0,3), 32,75% (DES α = 0,4), dan 19,82% (regresi linear). Pada data tersebut regresi linear paling akurat, tetapi dashboard tetap menampilkan seluruh metode karena urutan MAPE dapat berbeda pada kategori lain.

4. Data demand berasal dari stok keluar nyata (kg dikonversi ke ton, tanpa mix stok dan tanpa koreksi setel nol), serta dapat dilengkapi input manual atau impor Excel. Perhitungan dilakukan per kategori barang, bukan per satu SKU, agar sesuai kebutuhan perencanaan.

5. Pengembangan modul mengikuti Scrum. Planning merinci kebutuhan menjadi user story dan kriteria penerimaan berupa angka Excel. Implementation menghasilkan increment (historis, sinkron stok keluar, impor, rumus lima metode, grafik, interval). Review menguji kesamaan Excel–sistem, bukan hanya kelengkapan layar. Retrospective memperbaiki rumus yang bergeser, baris impor yang terlewat, dan kasus Dt = 0. Definition of done mensyaratkan rumus, MAPE/MSE, lima metode, data ton per kategori, interval 95%, dan bukti validasi; antarmuka tanpa hitungan yang sama dinyatakan belum selesai.

6. Secara keseluruhan, penelitian ini menunjukkan bahwa sistem informasi monitoring stok dapat memuat analisis peramalan yang dapat dipertanggungjawabkan. Forecast menyediakan angka kebutuhan periode berikutnya; dashboard dan Scrum menjamin angka itu dihitung, dibandingkan, dan diperbarui secara berulang, bukan hanya dilampirkan sebagai hasil kerja layar.

### 6.2 Saran

1. Pengguna operasional hendaknya membaca MAPE dan interval keyakinan bersama nilai Ft, tidak hanya memakai satu angka ramalan sebagai target beli.

2. Metode Auto pada satu kategori tidak boleh dianggap terbaik untuk semua barang. Setiap kategori (PP, GELAS, TUTUP, dan seterusnya) perlu dilihat tabel perbandingan metodenya sendiri.

3. Data Dt = 0 jangan diisi nol pada Excel maupun pada basis data; bulan tanpa penjualan dikosongkan agar MAPE tetap terdefinisi.

4. Penelitian lanjutan dapat menambah uji akurasi out-of-sample (menahan beberapa bulan terakhir sebagai data uji), memperbarui α atau lebar DMA per kategori, atau mengaitkan hasil ramalan dengan rencana pembelian ke supplier grinding.

5. Evaluasi Scrum pada pengembangan berikutnya dapat menambahkan metrik velocity dan durasi sprint yang tercatat formal, agar proses iterasi terdokumentasi lebih rapi di luar bukti increment pada repositori.
