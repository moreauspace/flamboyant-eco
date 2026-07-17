# 🚀 Flamboyant Plastik - All-in-One Launcher

## 📋 Deskripsi

Tool akses tunggal untuk menjalankan semua komponen sistem Flamboyant Plastik dengan mudah.

## 🎯 File Launcher

### 1. **LAUNCHER.bat** - Menu Interaktif (RECOMMENDED)
Launcher dengan menu interaktif untuk memilih opsi yang diinginkan.

**Cara menggunakan:**
- Double-click file `LAUNCHER.bat`
- Pilih opsi dari menu (1-7)

**Fitur:**
- ✅ Start Everything (Server + Client)
- ✅ Start Backend Server Only
- ✅ Start Frontend Client Only
- ✅ Open SQL Access Tool
- ✅ Check Server Status
- ✅ Install Dependencies
- ✅ Exit

### 2. **START_EVERYTHING.bat** - Auto Start (Quick)
Launcher yang otomatis menjalankan semua service tanpa menu.

**Cara menggunakan:**
- Double-click file `START_EVERYTHING.bat`
- Semua service akan otomatis dimulai

**Fitur:**
- ✅ Auto-check Node.js
- ✅ Auto-install dependencies (jika belum ada)
- ✅ Auto-start Backend + Frontend
- ✅ Check database

## 📖 Cara Menggunakan

### Opsi 1: Menu Interaktif (LAUNCHER.bat)

1. **Double-click `LAUNCHER.bat`**
2. **Pilih opsi:**
   - **Opsi 1** - Start Everything (RECOMMENDED)
     - Menjalankan backend server dan frontend client sekaligus
     - Menggunakan `npm run dev` (concurrently)
     - Membuka di window baru
   
   - **Opsi 2** - Start Backend Server Only
     - Hanya menjalankan backend di port 5000
     - Berguna untuk testing API saja
   
   - **Opsi 3** - Start Frontend Client Only
     - Hanya menjalankan frontend di port 3000
     - Pastikan backend sudah running di port 5000
   
   - **Opsi 4** - Open SQL Access Tool
     - Membuka SQL Access Tool untuk query database
     - Pastikan database sudah dibuat (jalankan server dulu)
   
   - **Opsi 5** - Check Server Status
     - Mengecek status semua komponen
     - Node.js, dependencies, database, server status
   
   - **Opsi 6** - Install Dependencies
     - Install semua dependencies untuk backend dan frontend
     - Berguna setelah clone project atau update
   
   - **Opsi 7** - Exit
     - Keluar dari launcher

### Opsi 2: Auto Start (START_EVERYTHING.bat)

1. **Double-click `START_EVERYTHING.bat`**
2. **Tunggu beberapa detik**
3. **Service akan otomatis dimulai di window baru**
4. **Browser akan otomatis terbuka untuk frontend**

## 🎯 Quick Start (Paling Mudah)

**Untuk pertama kali:**
1. Double-click `START_EVERYTHING.bat`
2. Tunggu dependencies terinstall (jika perlu)
3. Service akan otomatis start
4. Login di browser yang terbuka

**Untuk penggunaan sehari-hari:**
1. Double-click `LAUNCHER.bat`
2. Pilih opsi **1** (Start Everything)
3. Atau langsung double-click `START_EVERYTHING.bat`

## 📊 Status Check

Launcher akan mengecek:
- ✅ Node.js installation
- ✅ Backend dependencies (node_modules)
- ✅ Frontend dependencies (client/node_modules)
- ✅ Database file (flamboyant.db)
- ✅ Backend server status (port 5000)
- ✅ Frontend server status (port 3000)

## 🔧 Troubleshooting

### Error: "Node.js is not installed"
**Solusi:**
1. Install Node.js dari https://nodejs.org
2. Restart komputer
3. Jalankan launcher lagi

### Error: "Dependencies not installed"
**Solusi:**
1. Pilih opsi **6** (Install Dependencies) di menu
2. Atau jalankan manual:
   ```bash
   npm install
   cd client
   npm install
   ```

### Error: "Port 5000 already in use"
**Solusi:**
1. Tutup aplikasi lain yang menggunakan port 5000
2. Atau restart komputer
3. Jalankan launcher lagi

### Error: "Database not found"
**Solusi:**
1. Ini normal untuk pertama kali
2. Database akan dibuat otomatis saat server pertama kali start
3. Jalankan opsi **1** (Start Everything) atau **2** (Start Server)

### Service tidak start
**Solusi:**
1. Cek status dengan opsi **5** (Check Server Status)
2. Install dependencies dengan opsi **6** (Install Dependencies)
3. Restart komputer jika perlu

## 🌐 URL Akses

Setelah service berjalan:

- **Backend API:** http://localhost:5000
- **Backend Health Check:** http://localhost:5000/api/health
- **Frontend:** http://localhost:3000

## 🔐 Kredensial Login

- **Purchasing:** username: `purchasing` / password: `purchasing123`
- **Sales:** username: `sales` / password: `sales123`
- **Accounting:** username: `accounting` / password: `accounting123`
- **Manager:** username: `manager` / password: `manager123`

## 📝 Catatan Penting

1. **Backend harus running sebelum frontend** (kecuali jika menggunakan opsi 1 yang start keduanya)
2. **Database dibuat otomatis** saat pertama kali server start
3. **Dependencies diinstall otomatis** jika belum ada (START_EVERYTHING.bat)
4. **Service berjalan di window terpisah** - tutup window untuk stop service
5. **Browser akan otomatis terbuka** untuk frontend (jika menggunakan npm start)

## 🎨 Fitur Launcher

### LAUNCHER.bat (Menu Interaktif)
- ✅ Menu interaktif dengan pilihan
- ✅ Status checking
- ✅ Dependency installation
- ✅ Individual service control
- ✅ SQL access integration

### START_EVERYTHING.bat (Auto Start)
- ✅ Auto-check prerequisites
- ✅ Auto-install dependencies
- ✅ Auto-start all services
- ✅ Quick and simple

## 💡 Tips

1. **Gunakan START_EVERYTHING.bat** untuk quick start sehari-hari
2. **Gunakan LAUNCHER.bat** jika perlu kontrol lebih (start individual service, check status, dll)
3. **Check status** dengan opsi 5 jika ada masalah
4. **Install dependencies** dengan opsi 6 setelah clone/update project

## 🆘 Bantuan

Jika ada masalah:
1. Cek status dengan opsi **5** (Check Server Status)
2. Install dependencies dengan opsi **6** (Install Dependencies)
3. Restart komputer
4. Cek firewall/antivirus tidak memblokir port 5000 dan 3000

---

**Selamat menggunakan!** 🎉
