/*
 * ╔══════════════════════════════════════════════════════════════╗
 * ║  TEMAN JALAN — Smart Blind Stick (Tongkat Bantu Tunanetra)   ║
 * ║  Firmware ESP32 Simulator Wokwi + Firebase Realtime DB       ║
 * ║                                                              ║
 * ║  Komponen:                                                   ║
 * ║  - 1× HC-SR04 Sensor Jarak Depan (TRIG: 5, ECHO: 18)         ║
 * ║  - 1× HC-SR04 Sensor Bawah/Tangga (TRIG: 19, ECHO: 21)      ║
 * ║  - 1× Buzzer Pasif (Pin 22)                                 ║
 * ║  - 1× Motor Getar / LED (Pin 23)                            ║
 * ║  - 1× Push Button SOS Darurat (Pin 4, Internal PULLUP)      ║
 * ║                                                              ║
 * ║  Koneksi: WiFi Wokwi-GUEST -> Firebase REST API (PUT)        ║
 * ╚══════════════════════════════════════════════════════════════╝
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

// ============================================================
//  1. KONFIGURASI WIFI & FIREBASE REALTIME DATABASE
// ============================================================

// WiFi Wokwi (SSID Wokwi-GUEST tanpa password)
const char* WIFI_SSID     = "Wokwi-GUEST";
const char* WIFI_PASSWORD = "";

// URL Firebase Realtime Database
// Ganti dengan URL project Firebase Anda sendiri!
// Format: https://<PROJECT_ID>-default-rtdb.asia-southeast1.firebasedatabase.app/tongkat.json
// atau:   https://<PROJECT_ID>.firebaseio.com/tongkat.json
const char* FIREBASE_URL = "https://smart-blind-stick-default-rtdb.asia-southeast1.firebasedatabase.app/tongkat.json";

// Opsional: Database Secret / Auth Token jika Firebase Rules tidak diset publik
// Kosongkan "" jika menggunakan Test Mode (read & write = true)
const char* FIREBASE_AUTH = "";

// ============================================================
//  2. PIN ASSIGNMENT
// ============================================================
#define TRIG_FRONT    5     // HC-SR04 Depan (Trigger)
#define ECHO_FRONT    18    // HC-SR04 Depan (Echo)
#define TRIG_BOTTOM   19    // HC-SR04 Bawah (Trigger)
#define ECHO_BOTTOM   21    // HC-SR04 Bawah (Echo)
#define BUZZER_PIN    22    // Buzzer Pasif
#define VIBRATION_PIN 23    // LED Indikator / Motor Getar
#define SOS_PIN       4     // Tombol Push Button SOS (Active LOW)

// ============================================================
//  3. KONSTANTA & THRESHOLD
// ============================================================
#define DANGER_DISTANCE_CM  80    // Di bawah 80 cm dianggap bahaya/waspada
#define CRITICAL_DISTANCE_CM 30   // Di bawah 30 cm dianggap sangat kritis
#define SEND_INTERVAL_MS    2000  // Kirim data ke Firebase tiap 2 detik

// ============================================================
//  4. SIMULASI GPS (RUTE SEKITAR KOTA SURABAYA)
// ============================================================
const float GPS_COORDINATES[][2] = {
    {-7.257500, 112.752100},
    {-7.257850, 112.752520},
    {-7.258200, 112.752940},
    {-7.258550, 112.753360},
    {-7.258900, 112.753800},
    {-7.259250, 112.754200},
    {-7.259600, 112.754600},
    {-7.259950, 112.755000},
    {-7.260300, 112.755400},
    {-7.260650, 112.755800},
    {-7.261000, 112.756200},
    {-7.260700, 112.756700},
    {-7.260400, 112.757100},
    {-7.260000, 112.757400},
    {-7.259500, 112.757700},
    {-7.258900, 112.757900},
    {-7.258300, 112.757800},
    {-7.257800, 112.757400},
    {-7.257400, 112.756800},
    {-7.257200, 112.756000}
};
const int TOTAL_GPS_POINTS = sizeof(GPS_COORDINATES) / sizeof(GPS_COORDINATES[0]);
int currentGpsIndex = 0;

// Daftar simulasi foto kamera jalan
const char* FOTO_LIST[] = {
    "https://images.unsplash.com/photo-1513694203232-719a280e022f?w=500&q=80",
    "https://images.unsplash.com/photo-1517649763962-0c623066013b?w=500&q=80",
    "https://images.unsplash.com/photo-1570168007204-dfb528c6958f?w=500&q=80",
    "https://images.unsplash.com/photo-1476357471311-43c0db9fb2b4?w=500&q=80"
};
const int TOTAL_FOTO = sizeof(FOTO_LIST) / sizeof(FOTO_LIST[0]);
int currentFotoIndex = 0;

// Variabel Waktu
unsigned long lastSendTime = 0;

// ============================================================
//  FUNGSI BACA SENSOR ULTRASONIK (HC-SR04)
// ============================================================
int readUltrasonicDistance(int trigPin, int echoPin) {
    digitalWrite(trigPin, LOW);
    delayMicroseconds(2);
    digitalWrite(trigPin, HIGH);
    delayMicroseconds(10);
    digitalWrite(trigPin, LOW);

    long duration = pulseIn(echoPin, HIGH, 30000); // Timeout 30ms (maks ~5 meter)
    if (duration == 0) {
        return 400; // Tidak ada halangan (jarak maksimal 400 cm)
    }
    int distance = duration * 0.034 / 2;
    return constrain(distance, 2, 400);
}

// ============================================================
//  SETUP
// ============================================================
void setup() {
    Serial.begin(115200);
    delay(500);
    Serial.println("\n==============================================");
    Serial.println("  TEMAN JALAN - SMART BLIND STICK ESP32");
    Serial.println("  Integrasi Simulator Wokwi & Firebase RTDB");
    Serial.println("==============================================");

    // Konfigurasi Pin
    pinMode(TRIG_FRONT, OUTPUT);
    pinMode(ECHO_FRONT, INPUT);
    pinMode(TRIG_BOTTOM, OUTPUT);
    pinMode(ECHO_BOTTOM, INPUT);
    pinMode(BUZZER_PIN, OUTPUT);
    pinMode(VIBRATION_PIN, OUTPUT);
    pinMode(SOS_PIN, INPUT_PULLUP);

    digitalWrite(BUZZER_PIN, LOW);
    digitalWrite(VIBRATION_PIN, LOW);

    // Hubungkan ke WiFi
    connectToWiFi();
}

// ============================================================
//  KONEKSI WIFI
// ============================================================
void connectToWiFi() {
    Serial.print("Menghubungkan ke WiFi '");
    Serial.print(WIFI_SSID);
    Serial.print("'");
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    int attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 25) {
        delay(500);
        Serial.print(".");
        attempts++;
    }

    if (WiFi.status() == WL_CONNECTED) {
        Serial.println("\n[WiFi] Terhubung!");
        Serial.print("[WiFi] IP Address: ");
        Serial.println(WiFi.localIP());
    } else {
        Serial.println("\n[WiFi] Gagal terhubung (Akan mencoba lagi di loop).");
    }
}

// ============================================================
//  LOOP UTAMA
// ============================================================
void loop() {
    // 1. Baca Jarak Depan dan Bawah
    int jarakDepan = readUltrasonicDistance(TRIG_FRONT, ECHO_FRONT);
    int jarakBawah = readUltrasonicDistance(TRIG_BOTTOM, ECHO_BOTTOM);
    
    // Pilih jarak terkecil sebagai halangan utama
    int jarakCm = min(jarakDepan, jarakBawah);

    // 2. Baca Tombol SOS (Active LOW)
    bool sosAktif = (digitalRead(SOS_PIN) == LOW);

    // 3. Tentukan Status Bahaya
    bool statusBahaya = (jarakCm < DANGER_DISTANCE_CM) || sosAktif;

    // 4. Output Fisik (Buzzer & Motor Getar)
    if (sosAktif) {
        // Nada sirine SOS darurat cepat
        tone(BUZZER_PIN, 1800, 150);
        digitalWrite(VIBRATION_PIN, HIGH);
    } else if (statusBahaya) {
        // Frekuensi peringatan halangan
        int freq = (jarakCm < CRITICAL_DISTANCE_CM) ? 2200 : 1000;
        tone(BUZZER_PIN, freq, 100);
        digitalWrite(VIBRATION_PIN, HIGH);
    } else {
        noTone(BUZZER_PIN);
        digitalWrite(VIBRATION_PIN, LOW);
    }

    // 5. Kirim data ke Firebase tiap SEND_INTERVAL_MS
    unsigned long now = millis();
    if (now - lastSendTime >= SEND_INTERVAL_MS) {
        lastSendTime = now;

        // Ambil koordinat GPS simulasi saat ini
        float latitude  = GPS_COORDINATES[currentGpsIndex][0];
        float longitude = GPS_COORDINATES[currentGpsIndex][1];

        // Buat teks deskripsi objek sekitar berdasarkan kondisi sensor
        String objekSekitar = "";
        if (sosAktif) {
            objekSekitar = "🚨 DARURAT SOS! Pengguna menekan tombol bantuan! | Lokasi Terkini";
        } else if (jarakBawah < 30) {
            objekSekitar = "AWAS! Lubang/Tangga di Depan (" + String(jarakBawah) + " cm) | Kamera: Ada Tangga Turun";
        } else if (jarakCm < CRITICAL_DISTANCE_CM) {
            objekSekitar = "BAHAYA! Halangan sangat dekat (" + String(jarakCm) + " cm) | Kamera: Objek Menghalangi";
        } else if (jarakCm < DANGER_DISTANCE_CM) {
            objekSekitar = "AWAS! Halangan berjarak " + String(jarakCm) + " cm | Kamera: Ada Tangga di Depan";
        } else {
            objekSekitar = "Jalan Aman | Kamera: Trotoar Bersih Bebas Halangan";
        }

        const char* fotoUrl = FOTO_LIST[currentFotoIndex];

        // Cetak log ke Serial Monitor Wokwi
        Serial.println("\n----------------------------------------------");
        Serial.printf("[SENSOR] Jarak: %d cm | Bahaya: %s | SOS: %s\n", 
                      jarakCm, statusBahaya ? "TRUE" : "FALSE", sosAktif ? "AKTIF" : "OFF");
        Serial.printf("[GPS]    Lat: %.6f, Lng: %.6f\n", latitude, longitude);
        Serial.printf("[STATUS] %s\n", objekSekitar.c_str());

        // Kirim HTTP PUT ke Firebase
        sendJsonToFirebase(latitude, longitude, jarakCm, statusBahaya, sosAktif, objekSekitar, fotoUrl);

        // Geser rute perjalanan simulasi
        currentGpsIndex = (currentGpsIndex + 1) % TOTAL_GPS_POINTS;
        currentFotoIndex = (currentFotoIndex + 1) % TOTAL_FOTO;
    }

    delay(100);
}

// ============================================================
//  KIRIM DATA KE FIREBASE MENGGUNAKAN REST API (HTTP PUT)
// ============================================================
void sendJsonToFirebase(float lat, float lng, int jarak, bool bahaya, bool sos, String objek, const char* foto) {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[HTTP] WiFi belum terhubung, mencoba rekoneksi...");
        WiFi.reconnect();
        return;
    }

    // Siapkan Dokumen JSON sesuai struktur yang dibutuhkan Dashboard
    StaticJsonDocument<512> doc;
    doc["latitude"]      = lat;
    doc["longitude"]     = lng;
    doc["jarak_cm"]      = jarak;
    doc["status_bahaya"] = bahaya;
    doc["sos_aktif"]     = sos;
    doc["objek_sekitar"] = objek;
    doc["foto"]          = foto;

    String jsonString;
    serializeJson(doc, jsonString);

    // Bangun URL Firebase REST API
    String url = String(FIREBASE_URL);
    if (strlen(FIREBASE_AUTH) > 0) {
        url += "?auth=" + String(FIREBASE_AUTH);
    }

    HTTPClient http;
    http.begin(url);
    http.addHeader("Content-Type", "application/json");

    Serial.print("[HTTP PUT] Mengirim data ke Firebase... ");
    int httpResponseCode = http.PUT(jsonString);

    if (httpResponseCode > 0) {
        if (httpResponseCode == 200) {
            Serial.println("OK! (200 - Data tersimpan)");
        } else {
            Serial.printf("Response Code: %d\n", httpResponseCode);
            String response = http.getString();
            Serial.println(response);
        }
    } else {
        Serial.printf("Gagal, error: %s\n", http.errorToString(httpResponseCode).c_str());
    }

    http.end();
}
