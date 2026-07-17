# 🔍 CHECK SERVER ERROR - 500 Internal Server Error

## Error yang Terjadi:
- **Status:** 500 Internal Server Error
- **Endpoint:** `/api/purchasing/incoming-stock`
- **Artinya:** Server menerima request tapi ada error di server side

## ✅ LANGKAH DEBUGGING:

### 1. CEK SERVER TERMINAL
**PENTING:** Buka terminal yang menjalankan backend server dan lihat error message!

Setelah coba simpan data, di terminal server akan muncul:
```
==================================================
ERROR SAVING INCOMING STOCK:
Error: [error details]
Error message: [message]
Error code: [code]
Data being saved: { ... }
==================================================
```

**Screenshot error message tersebut dan kirim ke saya!**

### 2. CEK BROWSER CONSOLE
Buka browser console (F12 → Console) dan lihat:
- Error response object
- Full error response (sudah ditambahkan logging)

### 3. KEMUNGKINAN MASALAH:

**A. Database Error:**
- Kolom tidak ada
- Foreign key constraint
- Data type mismatch

**B. Authentication Error:**
- User tidak terautentikasi
- Token expired

**C. Data Format Error:**
- Format tanggal salah
- Format angka salah

## 📝 YANG PERLU DILAKUKAN:

1. ✅ **Buka terminal backend server**
2. ✅ **Coba simpan data lagi**
3. ✅ **Screenshot error message dari terminal server**
4. ✅ **Kirim screenshot ke saya**

Error message di terminal server akan menunjukkan penyebab sebenarnya!

