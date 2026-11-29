# 🦯 TEMAN JALAN — Smart Blind Stick Dashboard

> **Proyek IoT Real-Time** — Tongkat bantu jalan tunanetra berbasis ESP32 dengan dashboard web monitoring.

Sistem ini menghubungkan tongkat pintar (ESP32 + sensor ultrasonik + buzzer + motor getar) ke **Firebase Realtime Database**, kemudian menampilkan data secara real-time melalui **Web Dashboard** yang interaktif.

---

## 📂 Struktur Proyek

```
TEMAN JALAN IOT/
├── web/
│   └── index.html          ← Dashboard web (buka langsung di browser)
├── esp32/
│   ├── sketch.ino           ← Firmware ESP32 (upload ke Wokwi)
│   └── diagram.json         ← Konfigurasi rangkaian Wokwi
└── README.md                ← Dokumentasi ini
```

---

## 🏗️ Arsitektur Sistem

```
┌──────────────┐     WiFi/HTTP      ┌──────────────────┐    Realtime     ┌────────────────┐
│   ESP32      │ ─────────────────► │  Firebase RTDB   │ ◄────────────► │  Web Dashboard │
│   (Wokwi)   │   PUT /smartStick  │  (Google Cloud)  │   onValue()    │  (Browser)     │
│              │                    │                  │                │                │
│ • HC-SR04 ×2 │                    │  smartStick/     │                │ • Peta Leaflet │
│ • Buzzer     │                    │  ├── gps/        │                │ • Panel Foto   │
│ • Motor Getar│                    │  ├── sensor/     │                │ • Sensor Cards │
│ • Tombol SOS │                    │  ├── foto        │                │ • Alert Log    │
│ • GPS (sim)  │                    │  ├── battery     │                │ • Dark/Light   │
└──────────────┘                    │  └── status      │                └────────────────┘
                                    └──────────────────┘
```

---

## 🚀 Panduan Setup Lengkap

### Langkah 1: Buat Proyek Firebase

1. Buka [Firebase Console](https://console.firebase.google.com/)
2. Klik **"Add project"** → beri nama (misal: `teman-jalan-iot`)
3. Ikuti wizard sampai selesai

### Langkah 2: Aktifkan Realtime Database

1. Di sidebar kiri, klik **Build → Realtime Database**
2. Klik **"Create Database"**
3. Pilih lokasi server (misal: `asia-southeast1`)
4. Pilih **"Start in test mode"** (untuk development)
5. Klik **"Enable"**

> ⚠️ **Test mode** membuat database terbuka untuk semua. Untuk produksi, ubah rules menjadi:
> ```json
> {
>   "rules": {
>     "smartStick": {
>       ".read": true,
>       ".write": true
>     }
>   }
> }
> ```

### Langkah 3: Dapatkan Firebase Config

1. Klik ikon ⚙️ **Settings** (di samping "Project Overview")
2. Scroll ke **"Your apps"** → klik ikon **Web** (`</>`)
3. Beri nama app (misal: `dashboard`) → klik **"Register app"**
4. Salin konfigurasi yang muncul:
   ```javascript
   const firebaseConfig = {
     apiKey: "AIzaSy...",
     authDomain: "teman-jalan-iot.firebaseapp.com",
     databaseURL: "https://teman-jalan-iot-default-rtdb.asia-southeast1.firebasedatabase.app",
     projectId: "teman-jalan-iot",
     storageBucket: "teman-jalan-iot.appspot.com",
     messagingSenderId: "123456789",
     appId: "1:123456789:web:abcdef"
   };
   ```

### Langkah 4: Konfigurasi Dashboard Web

1. Buka file `web/index.html` dengan text editor
2. Cari bagian `FIREBASE_CONFIG` (sekitar baris 300)
3. Ganti semua nilai placeholder `GANTI_DENGAN_...` dengan config dari Langkah 3
4. Simpan file

### Langkah 5: Konfigurasi ESP32 (Wokwi)

1. Buka file `esp32/sketch.ino`
2. Ganti `FIREBASE_URL` dengan URL database Anda:
   ```cpp
   const char* FIREBASE_URL = "https://teman-jalan-iot-default-rtdb.asia-southeast1.firebasedatabase.app";
   ```
3. (Opsional) Isi `FIREBASE_AUTH` dengan Database Secret:
   - Firebase Console → Project Settings → Service Accounts → Database Secrets
   - Klik **"Show"** → salin secret

### Langkah 6: Jalankan Simulasi Wokwi

1. Buka [Wokwi Simulator](https://wokwi.com/)
2. Klik **"New Project"** → pilih **ESP32**
3. Klik tab **diagram.json** → paste isi file `esp32/diagram.json`
4. Klik tab **sketch.ino** → paste isi file `esp32/sketch.ino`
5. Klik **▶ Start Simulation**
6. Tunggu hingga WiFi terhubung (lihat Serial Monitor)

### Langkah 7: Buka Dashboard

1. Buka file `web/index.html` langsung di browser (double-click)
2. Dashboard akan otomatis menerima data real-time dari Firebase
3. Atau aktifkan **Demo Mode** (tombol Flask di navbar) untuk melihat preview tanpa Firebase

---

## 🗺️ Fitur Dashboard

| Fitur | Deskripsi |
|-------|-----------|
| 🗺️ **Peta Real-Time** | Leaflet.js + OpenStreetMap/CARTO (tanpa API key berbayar) |
| 📍 **Marker Animasi** | Pin posisi bergeser halus dengan ease-out cubic |
| 📏 **Jejak Perjalanan** | Polyline rute yang sudah dilalui |
| 🎯 **Center Map** | Tombol fokus kamera ke posisi tongkat |
| 📷 **Panel Foto** | Mendukung URL gambar dan `data:image/jpeg;base64,...` |
| 📊 **Sensor Cards** | Jarak depan, jarak bawah, buzzer, getaran, baterai, status |
| 🚨 **Alert Log** | Log peringatan otomatis dengan throttling 5 detik |
| 🌙 **Dark/Light Mode** | Toggle tema gelap/terang (tersimpan di localStorage) |
| 🧪 **Demo Mode** | Simulasi data tanpa perlu Firebase/ESP32 |
| 📱 **Responsif** | Layout adaptif untuk desktop, tablet, dan mobile |
| 🔔 **Toast Notifikasi** | Pop-up notifikasi untuk peringatan bahaya |

---

## 🔌 Pin Assignment ESP32

| Komponen | Pin ESP32 | Keterangan |
|----------|-----------|------------|
| HC-SR04 Depan (TRIG) | GPIO 5 | Sensor jarak halangan depan |
| HC-SR04 Depan (ECHO) | GPIO 18 | |
| HC-SR04 Bawah (TRIG) | GPIO 19 | Sensor jarak lubang/tangga |
| HC-SR04 Bawah (ECHO) | GPIO 21 | |
| Buzzer | GPIO 22 | Peringatan suara |
| LED (Motor Getar) | GPIO 23 | Simulasi motor vibrasi |
| Tombol SOS | GPIO 4 | Tombol darurat (pull-up) |

---

## 📊 Struktur Data Firebase

```json
{
  "smartStick": {
    "gps": {
      "latitude": -6.17560,
      "longitude": 106.82720,
      "timestamp": 1234567890
    },
    "sensor": {
      "jarak_depan": 45,
      "jarak_bawah": 120,
      "buzzer": false,
      "getaran": false
    },
    "foto": "https://example.com/photo.jpg",
    "foto_timestamp": 1234567890,
    "battery": 85,
    "status": "online",
    "last_seen": 1234567890,
    "sos": false
  }
}
```

---

## 🎨 Threshold Peringatan

| Level | Jarak Depan | Jarak Bawah | Warna | Aksi |
|-------|-------------|-------------|-------|------|
| 🟢 AMAN | > 80 cm | > 20 cm | Hijau | Tidak ada |
| 🟡 WASPADA | 30–80 cm | — | Kuning | Buzzer lambat + getar |
| 🔴 BAHAYA | < 30 cm | < 20 cm | Merah | Buzzer cepat + getar + alert |

---

## 🛠️ Troubleshooting

### Dashboard tidak menampilkan data
- Pastikan Firebase config sudah benar (bukan placeholder)
- Buka Console browser (F12) → cek error di tab Console
- Pastikan Realtime Database rules mengizinkan `.read: true`

### ESP32 gagal konek WiFi di Wokwi
- Gunakan SSID `Wokwi-GUEST` dan password kosong
- Pastikan simulasi sedang berjalan (tombol ▶)

### Data tidak masuk ke Firebase
- Periksa URL Firebase (harus diakhiri `.firebaseio.com` atau `.firebasedatabase.app`)
- Periksa Serial Monitor di Wokwi untuk pesan error HTTP
- Pastikan rules database mengizinkan `.write: true`

### Peta tidak muncul
- Pastikan browser terhubung ke internet (untuk memuat tile peta)
- Coba refresh halaman (Ctrl+F5)

---

## 📄 Lisensi

Proyek ini dibuat untuk keperluan edukasi.  
**TEMAN JALAN** — Tongkat Elektronik Mandiri Aman Navigasi untuk Jalan  
© 2026
