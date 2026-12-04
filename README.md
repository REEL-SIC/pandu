# 🦯 TemanJalan — Smart Blind Stick IoT Real-Time Dashboard

Aplikasi Web Dashboard IoT Real-Time berbasis **Next.js 16 (App Router + TypeScript + Tailwind CSS v4)** untuk proyek **Smart Blind Stick (Tongkat Bantu Jalan Tunanetra)** yang terintegrasi dengan perangkat fisik **ESP32 (GPS NEO-6M, Sensor Ultrasonik HC-SR04, Tombol SOS, ESP32-CAM)** dan **Firebase Realtime Database**.

---

## 🌟 Fitur Utama

1. **Pantau Lokasi Real-Time (Leaflet.js + OpenStreetMap):**
   - Peta interaktif gratis tanpa memerlukan API key (mendukung pergantian layer ke Carto, Mapbox, Stadia, atau Custom Tile URL).
   - Marker posisi pengguna bergerak halus (`setLatLng` & `panTo`) mengikuti koordinat GPS real-time, lengkap dengan jejak perjalanan (*Polyline*) dan nama jalan otomatis via OpenStreetMap Nominatim.
2. **Kamera Langsung (ESP32-CAM):**
   - Menampilkan foto terbaru dari field `foto` di Firebase (mendukung URL HTTPS maupun Base64 `data:image/jpeg;base64,...`).
   - Menampilkan keterangan kondisi/objek sekitar dan layar penuh (*fullscreen*).
3. **Pusat Peringatan SOS (`sos_aktif`):**
   - Tampil netral/aman saat tidak ada sinyal darurat dari ESP32.
   - Otomatis berubah menjadi peringatan merah berkedip disertai bunyi alarm darurat (**Web Audio API**) ketika tombol SOS pada tongkat ditekan.
4. **Area Sekitar, Rute Perjalanan, & Riwayat:**
   - Pencarian tempat penting sekitar, panduan rute jalan kaki, dan rekap riwayat perjalanan.
5. **Mode Gelap / Terang & Pengaturan Koneksi:**
   - Toggle Dark/Light Mode tersimpan di `localStorage` dan menyinkronkan tema peta.
   - Modal pengaturan untuk URL Firebase Realtime Database dengan verifikasi koneksi real-time.

---

## 📊 Struktur JSON Firebase Realtime Database

Perangkat ESP32 mengirim data melalui HTTPS `PATCH` ke endpoint `/tongkat.json` (sehingga ESP32 utama dan ESP32-CAM tidak saling menimpa data):

```json
{
  "latitude": -6.890500,
  "longitude": 107.610500,
  "jarak_cm": 85,
  "status_bahaya": true,
  "sos_aktif": false,
  "objek_sekitar": "AWAS! Halangan berjarak 85 cm",
  "battery": 82,
  "foto": "data:image/jpeg;base64,..."
}
```

---

## 🚀 Menjalankan Web Dashboard (Next.js 16)

```bash
npm install
npm run dev
```

Buka `http://localhost:3000` di browser. Untuk build produksi / deploy ke **Vercel**:

```bash
npm run build
npm run start
```

---

## 🛠️ Konfigurasi Perangkat Fisik ESP32 (`sketch.ino`)

### Library Arduino IDE yang Dibutuhkan
- **TinyGPSPlus** (oleh Mikal Hart)
- **ArduinoJson** (oleh Benoit Blanchon)

### Rangkaian Pin ESP32 DevKit V1

| Komponen | Pin ESP32 | Keterangan |
|---|---|---|
| GPS NEO-6M (TX → RX2) | GPIO 16 | Menerima data NMEA satelit |
| GPS NEO-6M (RX → TX2) | GPIO 17 | Transmit ke modul GPS |
| HC-SR04 Depan (TRIG / ECHO) | GPIO 5 / GPIO 18 | Sensor halangan depan |
| HC-SR04 Bawah (TRIG / ECHO) | GPIO 19 / GPIO 21 | Sensor tangga / lubang |
| Buzzer | GPIO 22 | Alarm peringatan & SOS |
| Motor Getar (via driver) | GPIO 23 | Peringatan taktil getaran |
| Push Button SOS | GPIO 4 | Tombol darurat (`INPUT_PULLUP`, Active LOW) |
| Pembagi Tegangan Baterai | GPIO 34 | ADC1 pembaca persentase baterai (opsional) |

### Langkah Upload ke ESP32
1. Buka `sketch.ino` di Arduino IDE.
2. Isi `WIFI_SSID` dan `WIFI_PASSWORD` sesuai WiFi / hotspot yang dipakai tongkat.
3. Pastikan `FIREBASE_URL` mengarah ke database Firebase Anda (`https://<PROJECT_ID>-default-rtdb.asia-southeast1.firebasedatabase.app/tongkat.json`).
4. Pilih board **ESP32 Dev Module** dan upload ke perangkat.
