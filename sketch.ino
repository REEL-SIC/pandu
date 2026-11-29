/*
 * ╔══════════════════════════════════════════════════════════╗
 * ║  TEMAN JALAN — Smart Blind Stick (Tongkat Tunanetra)    ║
 * ║  Firmware ESP32 untuk Simulator Wokwi                   ║
 * ║                                                         ║
 * ║  Komponen:                                              ║
 * ║  - 2× HC-SR04 (sensor jarak depan & bawah)              ║
 * ║  - 1× Buzzer pasif                                      ║
 * ║  - 1× LED (simulasi motor getar)                        ║
 * ║  - 1× Push Button (tombol SOS/panik)                    ║
 * ║                                                         ║
 * ║  Koneksi: WiFi → Firebase Realtime Database (REST API)  ║
 * ╚══════════════════════════════════════════════════════════╝
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

// ============================================================
//  KONFIGURASI — SESUAIKAN DENGAN PROYEK ANDA
// ============================================================

// WiFi (Wokwi menggunakan "Wokwi-GUEST" tanpa password)
const char* WIFI_SSID     = "Wokwi-GUEST";
const char* WIFI_PASSWORD = "";

// Firebase Realtime Database
// Ganti URL di bawah dengan URL database Firebase Anda
// Format: https://NAMA-PROYEK-default-rtdb.firebaseio.com
const char* FIREBASE_URL = "https://GANTI-DENGAN-PROJECT-ID-default-rtdb.firebaseio.com";

// Opsional: Database Secret untuk autentikasi
// Dapatkan dari Firebase Console → Project Settings → Service Accounts → Database Secrets
// Kosongkan jika rules database diset ke public (untuk testing)
const char* FIREBASE_AUTH = "";

// ============================================================
//  PIN ASSIGNMENT
// ============================================================
#define TRIG_FRONT    5     // HC-SR04 depan — trigger
#define ECHO_FRONT    18    // HC-SR04 depan — echo
#define TRIG_BOTTOM   19    // HC-SR04 bawah — trigger
#define ECHO_BOTTOM   21    // HC-SR04 bawah — echo
#define BUZZER_PIN    22    // Buzzer pasif
#define VIBRATION_PIN 23    // LED (simulasi motor getar)
#define SOS_PIN       4     // Tombol SOS (active LOW, internal pull-up)

// ============================================================
//  KONSTANTA & THRESHOLD
// ============================================================
#define DANGER_FRONT_CM   30    // Jarak bahaya depan (cm)
#define WARNING_FRONT_CM  80    // Jarak waspada depan (cm)
#define DANGER_BOTTOM_CM  20    // Jarak bahaya bawah (lubang/tangga)
#define SEND_INTERVAL_MS  2000  // Interval kirim data (ms)
#define SENSOR_SAMPLES    3     // Jumlah sampel sensor untuk rata-rata
#define BUZZER_FREQ_HIGH  2000  // Frekuensi buzzer bahaya (Hz)
#define BUZZER_FREQ_LOW   800   // Frekuensi buzzer waspada (Hz)
#define MAX_DISTANCE_CM   400   // Jarak maksimum sensor

// ============================================================
//  SIMULASI GPS — Rute di sekitar Monas, Jakarta
//  (Pada perangkat asli, gunakan modul GPS NEO-6M via Serial)
// ============================================================
const float GPS_PATH[][2] = {
    {-6.17560, 106.82720}, {-6.17555, 106.82740}, {-6.17548, 106.82760},
    {-6.17540, 106.82785}, {-6.17530, 106.82810}, {-6.17518, 106.82835},
    {-6.17510, 106.82855}, {-6.17500, 106.82875}, {-6.17488, 106.82895},
    {-6.17475, 106.82915}, {-6.17460, 106.82930}, {-6.17445, 106.82945},
    {-6.17428, 106.82958}, {-6.17410, 106.82968}, {-6.17390, 106.82975},
    {-6.17370, 106.82980}, {-6.17350, 106.82982}, {-6.17330, 106.82980},
    {-6.17312, 106.82975}, {-6.17295, 106.82965}, {-6.17280, 106.82950},
    {-6.17270, 106.82935}, {-6.17262, 106.82915}, {-6.17258, 106.82895},
    {-6.17255, 106.82875}, {-6.17255, 106.82855}, {-6.17258, 106.82835},
    {-6.17264, 106.82815}, {-6.17272, 106.82798}, {-6.17282, 106.82780},
    {-6.17295, 106.82765}, {-6.17310, 106.82752}, {-6.17328, 106.82742},
    {-6.17348, 106.82735}, {-6.17370, 106.82732}, {-6.17390, 106.82730},
    {-6.17410, 106.82732}, {-6.17430, 106.82738}, {-6.17448, 106.82748},
    {-6.17465, 106.82760}, {-6.17480, 106.82775}, {-6.17492, 106.82792},
    {-6.17502, 106.82810}, {-6.17510, 106.82830}, {-6.17516, 106.82850},
    {-6.17520, 106.82870}, {-6.17522, 106.82890}, {-6.17522, 106.82910},
};
const int GPS_PATH_LEN = sizeof(GPS_PATH) / sizeof(GPS_PATH[0]);
int gpsIndex = 0;

// ============================================================
//  VARIABEL GLOBAL
// ============================================================
unsigned long lastSendTime = 0;
float batteryLevel = 100.0;
bool sosPressed = false;
bool buzzerActive = false;
bool vibrationActive = false;

// ============================================================
//  SETUP
// ============================================================
void setup() {
    Serial.begin(115200);
    Serial.println();
    Serial.println("╔══════════════════════════════════════╗");
    Serial.println("║  TEMAN JALAN — Smart Blind Stick     ║");
    Serial.println("║  Firmware v1.0 (Wokwi Simulator)     ║");
    Serial.println("╚══════════════════════════════════════╝");

    // Setup pin modes
    pinMode(TRIG_FRONT, OUTPUT);
    pinMode(ECHO_FRONT, INPUT);
    pinMode(TRIG_BOTTOM, OUTPUT);
    pinMode(ECHO_BOTTOM, INPUT);
    pinMode(BUZZER_PIN, OUTPUT);
    pinMode(VIBRATION_PIN, OUTPUT);
    pinMode(SOS_PIN, INPUT_PULLUP);

    // Matikan output saat awal
    digitalWrite(BUZZER_PIN, LOW);
    digitalWrite(VIBRATION_PIN, LOW);

    // Koneksi WiFi
    connectWiFi();
}

// ============================================================
//  LOOP UTAMA
// ============================================================
void loop() {
    // Pastikan WiFi terhubung
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("⚠️  WiFi terputus, mencoba reconnect...");
        connectWiFi();
    }

    // Baca sensor ultrasonik
    float jarakDepan = readDistanceAvg(TRIG_FRONT, ECHO_FRONT);
    float jarakBawah = readDistanceAvg(TRIG_BOTTOM, ECHO_BOTTOM);

    // Baca tombol SOS
    sosPressed = (digitalRead(SOS_PIN) == LOW);

    // Logika peringatan
    handleAlerts(jarakDepan, jarakBawah);

    // Simulasi GPS (pindah ke titik berikutnya)
    float latitude  = GPS_PATH[gpsIndex][0];
    float longitude = GPS_PATH[gpsIndex][1];

    // Simulasi drain baterai
    batteryLevel = max(5.0f, batteryLevel - 0.05f);

    // Cetak ke Serial Monitor
    Serial.printf("📏 Depan: %.1f cm | Bawah: %.1f cm | 🔔 Buzzer: %s | 📳 Getar: %s | 🔋 Bat: %.0f%%\n",
                  jarakDepan, jarakBawah,
                  buzzerActive ? "ON" : "OFF",
                  vibrationActive ? "ON" : "OFF",
                  batteryLevel);
    Serial.printf("📍 GPS: %.5f, %.5f (simulasi titik %d/%d)\n",
                  latitude, longitude, gpsIndex + 1, GPS_PATH_LEN);

    if (sosPressed) {
        Serial.println("🆘 TOMBOL SOS DITEKAN!");
    }

    // Kirim data ke Firebase setiap SEND_INTERVAL_MS
    unsigned long now = millis();
    if (now - lastSendTime >= SEND_INTERVAL_MS) {
        lastSendTime = now;
        sendToFirebase(latitude, longitude, jarakDepan, jarakBawah);

        // Majukan GPS ke titik berikutnya
        gpsIndex = (gpsIndex + 1) % GPS_PATH_LEN;
    }

    delay(100);
}

// ============================================================
//  KONEKSI WIFI
// ============================================================
void connectWiFi() {
    Serial.printf("🔗 Menghubungkan ke WiFi '%s'...\n", WIFI_SSID);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    int attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 30) {
        delay(500);
        Serial.print(".");
        attempts++;
    }

    if (WiFi.status() == WL_CONNECTED) {
        Serial.println();
        Serial.printf("✅ WiFi terhubung! IP: %s\n", WiFi.localIP().toString().c_str());
    } else {
        Serial.println();
        Serial.println("❌ Gagal menghubungkan WiFi!");
    }
}

// ============================================================
//  BACA SENSOR ULTRASONIK (HC-SR04)
// ============================================================
float readDistance(int trigPin, int echoPin) {
    // Kirim pulse trigger 10μs
    digitalWrite(trigPin, LOW);
    delayMicroseconds(2);
    digitalWrite(trigPin, HIGH);
    delayMicroseconds(10);
    digitalWrite(trigPin, LOW);

    // Baca durasi echo (timeout 30ms ≈ ~510 cm)
    long duration = pulseIn(echoPin, HIGH, 30000);

    if (duration == 0) {
        return MAX_DISTANCE_CM;  // Tidak ada objek terdeteksi
    }

    // Hitung jarak: kecepatan suara 343 m/s → 0.0343 cm/μs
    // Bagi 2 karena pulang-pergi
    float distance = (duration * 0.0343) / 2.0;

    return constrain(distance, 0, MAX_DISTANCE_CM);
}

// Rata-rata beberapa pembacaan untuk akurasi
float readDistanceAvg(int trigPin, int echoPin) {
    float total = 0;
    for (int i = 0; i < SENSOR_SAMPLES; i++) {
        total += readDistance(trigPin, echoPin);
        delay(10);
    }
    return total / SENSOR_SAMPLES;
}

// ============================================================
//  LOGIKA PERINGATAN (BUZZER + GETAR)
// ============================================================
void handleAlerts(float jarakDepan, float jarakBawah) {
    bool danger = false;
    bool warning = false;

    // Cek jarak depan
    if (jarakDepan < DANGER_FRONT_CM) {
        danger = true;
    } else if (jarakDepan < WARNING_FRONT_CM) {
        warning = true;
    }

    // Cek jarak bawah (lubang atau tangga)
    if (jarakBawah < DANGER_BOTTOM_CM) {
        danger = true;
    }

    // Cek SOS
    if (sosPressed) {
        danger = true;
    }

    // Aktifkan output berdasarkan level
    if (danger) {
        // BAHAYA: buzzer cepat + getar
        tone(BUZZER_PIN, BUZZER_FREQ_HIGH, 200);
        digitalWrite(VIBRATION_PIN, HIGH);
        buzzerActive = true;
        vibrationActive = true;
    } else if (warning) {
        // WASPADA: buzzer lambat
        tone(BUZZER_PIN, BUZZER_FREQ_LOW, 100);
        digitalWrite(VIBRATION_PIN, HIGH);
        buzzerActive = true;
        vibrationActive = true;
    } else {
        // AMAN: matikan semua
        noTone(BUZZER_PIN);
        digitalWrite(VIBRATION_PIN, LOW);
        buzzerActive = false;
        vibrationActive = false;
    }
}

// ============================================================
//  KIRIM DATA KE FIREBASE (REST API)
// ============================================================
void sendToFirebase(float lat, float lng, float jarakDepan, float jarakBawah) {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("❌ WiFi tidak terhubung, skip pengiriman.");
        return;
    }

    // Susun JSON payload
    StaticJsonDocument<512> doc;

    // GPS
    JsonObject gps = doc.createNestedObject("gps");
    gps["latitude"]  = lat;
    gps["longitude"] = lng;
    gps["timestamp"] = millis();  // Pada perangkat asli, gunakan NTP time

    // Sensor
    JsonObject sensor = doc.createNestedObject("sensor");
    sensor["jarak_depan"] = round(jarakDepan);
    sensor["jarak_bawah"] = round(jarakBawah);
    sensor["buzzer"]      = buzzerActive;
    sensor["getaran"]     = vibrationActive;

    // Info tambahan
    doc["battery"]   = round(batteryLevel);
    doc["status"]    = "online";
    doc["last_seen"] = millis();
    doc["sos"]       = sosPressed;

    // Simulasi foto (pada perangkat asli, gunakan ESP32-CAM)
    // Kirim placeholder URL — ganti dengan data:image/jpeg;base64,... dari kamera
    doc["foto"] = "https://via.placeholder.com/640x480/1e293b/10b981?text=ESP32-CAM+Live";
    doc["foto_timestamp"] = millis();

    // Serialize ke string
    String jsonPayload;
    serializeJson(doc, jsonPayload);

    // Kirim ke Firebase via HTTP PUT
    HTTPClient http;
    String url = String(FIREBASE_URL) + "/smartStick.json";

    // Tambahkan auth token jika ada
    if (strlen(FIREBASE_AUTH) > 0) {
        url += "?auth=" + String(FIREBASE_AUTH);
    }

    Serial.printf("📤 Mengirim ke Firebase... (%d bytes)\n", jsonPayload.length());

    http.begin(url);
    http.addHeader("Content-Type", "application/json");

    int httpCode = http.PUT(jsonPayload);

    if (httpCode > 0) {
        if (httpCode == HTTP_CODE_OK) {
            Serial.println("✅ Data berhasil dikirim ke Firebase!");
        } else {
            Serial.printf("⚠️  HTTP Response: %d\n", httpCode);
            String response = http.getString();
            Serial.println(response);
        }
    } else {
        Serial.printf("❌ HTTP Error: %s\n", http.errorToString(httpCode).c_str());
    }

    http.end();
}
