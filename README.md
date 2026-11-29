# 🦯 TEMAN JALAN — Smart Blind Stick IoT Real-Time Dashboard

Aplikasi Web Dashboard IoT Real-Time untuk proyek **Smart Blind Stick (Tongkat Bantu Jalan Tunanetra)** yang terintegrasi dengan simulator **ESP32 (Wokwi)** dan **Firebase Realtime Database**.

---

## 🌟 Fitur Utama Dashboard

1. **Banner Peringatan Darurat SOS (`sos_aktif`):**
   - Jika `sos_aktif` bernilai `true`, muncul banner merah besar berkedip di bagian atas layar dengan teks:
     > *"🚨 DARURAT SOS! PENGGUNA TONGKAT MEMBUTUHKAN BANTUAN SEGERA!"*
   - Dilengkapi alarm darurat audio menggunakan **Web Audio API** (dapat dibisukan).
2. **Peta Lokasi Real-Time (Leaflet.js + OpenStreetMap):**
   - Marker posisi pengguna bergerak dinamis dan mulus (*smooth transition*).
   - Jalur jejak perjalanan (*Polyline*) yang sudah dilalui.
   - Tombol **"Kunci Posisi (Auto-Center)"** dan **"Hapus Jejak"**.
3. **Panel Foto Kamera Real-Time:**
   - Menampilkan gambar dari field `foto` (mendukung URL gambar & Base64 dari ESP32-CAM).
   - Menampilkan deskripsi objek yang dideteksi kamera dan timestamp pembaruan.
4. **Panel Sensor Jarak & Status Sekitar:**
   - Indikator jarak numerik (`jarak_cm`) dan visual progress bar.
   - Keterangan teks lengkap dari `objek_sekitar`.
   - Indikator Status Bahaya: Hijau (**AMAN**) atau Merah (**BAHAYA / WASPADA**).
   - Tabel **Riwayat Log Real-Time** yang mencatat 10 data terakhir yang masuk.
5. **Koneksi Firebase & Mode Demo:**
   - Kolom konfigurasi input URL Firebase dengan penyimpanan `localStorage`.
   - Melakukan polling `GET` otomatis setiap 2 detik.
   - Tombol **Mode Simulasi Lokal (Demo)** untuk menguji tampilan peta, sensor, foto, dan alarm SOS secara langsung tanpa koneksi Wokwi/Firebase.

---

## 📊 Struktur JSON Firebase Realtime Database

ESP32 mengirim data via REST API (HTTP `PUT`) dan Dashboard membaca data (HTTP `GET`) dengan format JSON berikut:

```json
{
  "latitude": -7.257500,
  "longitude": 112.752100,
  "jarak_cm": 85,
  "status_bahaya": true,
  "sos_aktif": false,
  "objek_sekitar": "AWAS! Halangan berjarak 85 cm | Kamera: Ada Tangga di Depan",
  "foto": "https://images.unsplash.com/photo-1513694203232-719a280e022f?w=500&q=80"
}
```

---

## 🔗 Panduan Membuat & Menghubungkan Link Firebase

### 1. Buat Realtime Database di Firebase Console
1. Buka [Firebase Console](https://console.firebase.google.com/).
2. Buat project baru (contoh nama: `smart-blind-stick-iot`).
3. Pada menu sidebar, pilih **Build** > **Realtime Database**.
4. Klik **Create Database**, pilih lokasi server (disarankan: `asia-southeast1` Singapore).
5. Pada langkah Security Rules, pilih **Start in test mode** agar ESP32 dan Web dapat membaca/menulis data tanpa autentikasi login terlebih dahulu.

### 2. Dapatkan URL Database Firebase
URL database Anda akan berbentuk:
```text
https://<NAMA-PROJECT>-default-rtdb.asia-southeast1.firebasedatabase.app
```
Tambahkan path `/tongkat.json` di ujung URL:
```text
https://<NAMA-PROJECT>-default-rtdb.asia-southeast1.firebasedatabase.app/tongkat.json
```

### 3. Masukkan Link ke ESP32 & Dashboard
- **Di ESP32 (`sketch.ino`):**
  Ubah baris konfigurasi:
  ```cpp
  const char* FIREBASE_URL = "https://<NAMA-PROJECT>-default-rtdb.asia-southeast1.firebasedatabase.app/tongkat.json";
  ```
- **Di Web Dashboard (`index.html`):**
  Buka `index.html` di browser, klik ikon **⚙️ (Pengaturan)** di pojok kanan atas, masukkan link Firebase tersebut lalu klik **Simpan & Hubungkan**.

---

## 🚀 Menjalankan Simulator di Wokwi

1. Buka website [Wokwi ESP32 Simulator](https://wokwi.com/).
2. Buat proyek baru dengan memilih board **ESP32**.
3. Salin isi file `diagram.json` ke tab **diagram.json** di Wokwi.
4. Salin isi file `sketch.ino` ke tab **sketch.ino** di Wokwi.
5. Klik tombol **▶ Start Simulation**.
6. Buka `index.html` di browser untuk memantau data secara langsung!

---

## 📦 Push Proyek ke GitHub

Untuk mengunggah kode ini ke akun GitHub Anda:

1. Buat repository baru di [GitHub](https://github.com/new) (misal: `smart-blind-stick-iot`).
2. Jalankan perintah berikut di terminal:
```bash
git remote add origin https://github.com/USERNAME_ANDA/smart-blind-stick-iot.git
git add .
git commit -m "feat: complete smart blind stick iot dashboard and wokwi esp32 firmware"
git push -u origin main
```
*(Ganti `USERNAME_ANDA` dengan username GitHub Anda).*

---

## 🛠️ Rangkaian Pin ESP32 (Wokwi)

| Komponen | Pin ESP32 | Keterangan |
|---|---|---|
| HC-SR04 Depan (TRIG) | GPIO 5 | Trigger Ultrasonik Depan |
| HC-SR04 Depan (ECHO) | GPIO 18 | Echo Ultrasonik Depan |
| HC-SR04 Bawah (TRIG) | GPIO 19 | Trigger Ultrasonik Bawah (Tangga/Lubang) |
| HC-SR04 Bawah (ECHO) | GPIO 21 | Echo Ultrasonik Bawah |
| Buzzer Pasif | GPIO 22 | Alarm Suara Peringatan / SOS |
| LED / Motor Getar | GPIO 23 | Indikator Getaran Taktil |
| Push Button SOS | GPIO 4 | Tombol Darurat (Active LOW) |
