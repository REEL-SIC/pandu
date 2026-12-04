/*
 * ╔══════════════════════════════════════════════════════════════╗
 * ║  TEMAN JALAN — Smart Blind Stick (Tongkat Bantu Tunanetra)   ║
 * ║  Firmware ESP32 Perangkat Real-Life + Firebase Realtime DB   ║
 * ║                                                              ║
 * ║  Komponen Hardware:                                          ║
 * ║  - ESP32 DevKit V1                                           ║
 * ║  - 1× Modul GPS NEO-6M / NEO-8M (UART2: RX=16, TX=17)        ║
 * ║  - 1× HC-SR04 Sensor Jarak Depan (TRIG: 5, ECHO: 18)         ║
 * ║  - 1× HC-SR04 Sensor Bawah/Tangga (TRIG: 19, ECHO: 21)       ║
 * ║  - 1× Buzzer (GPIO 22)                                       ║
 * ║  - 1× Motor Getar / Coin Vibration Motor (GPIO 23)           ║
 * ║  - 1× Push Button SOS Darurat (GPIO 4, Internal PULLUP)      ║
 * ║  - 1× Pembaca Tegangan Baterai ADC (GPIO 34, opsional)       ║
 * ║                                                              ║
 * ║  Library Arduino IDE yang dibutuhkan:                        ║
 * ║  - TinyGPSPlus (oleh Mikal Hart)                             ║
 * ║  - ArduinoJson (oleh Benoit Blanchon, v6/v7)                 ║
 * ║                                                              ║
 * ║  Catatan ESP32-CAM:                                          ║
 * ║  Firmware ini menggunakan HTTP PATCH agar tidak menimpa      ║
 * ║  field "foto" yang dikirim terpisah oleh modul ESP32-CAM.    ║
 * ╚══════════════════════════════════════════════════════════════╝
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <TinyGPSPlus.h>

// ============================================================
//  1. KONFIGURASI WIFI & FIREBASE REALTIME DATABASE
// ============================================================

// Ganti dengan SSID & Password WiFi / Hotspot HP yang digunakan tongkat
const char* WIFI_SSID     = "NAMA_WIFI_ANDA";
const char* WIFI_PASSWORD = "PASSWORD_WIFI_ANDA";

// URL Firebase Realtime Database (endpoint node tongkat)
const char* FIREBASE_URL = "https://reel-teman-jalan-default-rtdb.asia-southeast1.firebasedatabase.app/tongkat.json";

// Opsional: Database Secret / Auth Token jika Firebase Rules diproteksi
const char* FIREBASE_AUTH = "";

// ============================================================
//  2. PIN ASSIGNMENT (ESP32 DEVKIT V1)
// ============================================================
#define GPS_RX_PIN    16    // Hubungkan ke TX modul GPS NEO-6M
#define GPS_TX_PIN    17    // Hubungkan ke RX modul GPS NEO-6M
#define GPS_BAUD      9600

#define TRIG_FRONT    5     // HC-SR04 Depan (Trigger)
#define ECHO_FRONT    18    // HC-SR04 Depan (Echo)
#define TRIG_BOTTOM   19    // HC-SR04 Bawah/Tangga (Trigger)
#define ECHO_BOTTOM   21    // HC-SR04 Bawah/Tangga (Echo)

#define BUZZER_PIN    22    // Buzzer
#define VIBRATION_PIN 23    // Motor Getar (via transistor/MOSFET driver)
#define SOS_PIN       4     // Tombol Push Button SOS (Active LOW)
#define BATTERY_PIN   34    // ADC1 pembagi tegangan baterai Li-Ion (opsional)

// ============================================================
//  3. KONSTANTA & THRESHOLD
// ============================================================
#define DANGER_DISTANCE_CM   80    // < 80 cm dianggap bahaya/waspada
#define CRITICAL_DISTANCE_CM 30    // < 30 cm dianggap sangat dekat
#define BOTTOM_DROP_CM       35    // Deteksi lubang/tangga turun
#define SEND_INTERVAL_MS     2000  // Interval kirim data ke Firebase (2 detik)

// ============================================================
//  4. OBJEK & VARIABEL GLOBAL
// ============================================================
TinyGPSPlus gps;
HardwareSerial gpsSerial(2); // UART2 ESP32

unsigned long lastSendTime = 0;
double lastValidLat = 0.0;
double lastValidLng = 0.0;
bool hasGpsFix = false;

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
        return 400; // Tidak ada halangan dalam jangkauan
    }
    int distance = (int)(duration * 0.034 / 2.0);
    return constrain(distance, 2, 400);
}

// ============================================================
//  FUNGSI BACA PERSENTASE BATERAI (LI-ION 3.3V - 4.2V)
// ============================================================
int readBatteryPercent() {
    int raw = analogRead(BATTERY_PIN);
    if (raw < 100) {
        // Jika pin ADC tidak dihubungkan ke pembagi tegangan, tampilkan default
        return 100;
    }
    // Asumsi pembagi tegangan 1:1 (dua resistor 100kOhm) pada 3.3V ADC 12-bit
    float voltage = (raw / 4095.0f) * 3.3f * 2.0f;
    int pct = (int)(((voltage - 3.3f) / (4.2f - 3.3f)) * 100.0f);
    return constrain(pct, 0, 100);
}

// ============================================================
//  KONEKSI WIFI
// ============================================================
void connectToWiFi() {
    Serial.print("[WiFi] Menghubungkan ke '");
    Serial.print(WIFI_SSID);
    Serial.print("'");
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    int attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 30) {
        delay(500);
        Serial.print(".");
        attempts++;
    }

    if (WiFi.status() == WL_CONNECTED) {
        Serial.println("\n[WiFi] Terhubung!");
        Serial.print("[WiFi] IP Address: ");
        Serial.println(WiFi.localIP());
    } else {
        Serial.println("\n[WiFi] Gagal terhubung (akan mencoba rekoneksi otomatis).");
    }
}

// ============================================================
//  SETUP
// ============================================================
void setup() {
    Serial.begin(115200);
    delay(500);
    Serial.println("\n==============================================");
    Serial.println("  TEMAN JALAN - SMART BLIND STICK ESP32");
    Serial.println("  Firmware Perangkat Real-Life + Firebase RTDB");
    Serial.println("==============================================");

    // Inisialisasi UART2 untuk modul GPS NEO-6M
    gpsSerial.begin(GPS_BAUD, SERIAL_8N1, GPS_RX_PIN, GPS_TX_PIN);
    Serial.println("[GPS] UART2 aktif (RX=16, TX=17, 9600 bps). Menunggu sinyal satelit...");

    // Konfigurasi Pin
    pinMode(TRIG_FRONT, OUTPUT);
    pinMode(ECHO_FRONT, INPUT);
    pinMode(TRIG_BOTTOM, OUTPUT);
    pinMode(ECHO_BOTTOM, INPUT);
    pinMode(BUZZER_PIN, OUTPUT);
    pinMode(VIBRATION_PIN, OUTPUT);
    pinMode(SOS_PIN, INPUT_PULLUP);
    pinMode(BATTERY_PIN, INPUT);

    digitalWrite(BUZZER_PIN, LOW);
    digitalWrite(VIBRATION_PIN, LOW);

    connectToWiFi();
}

// ============================================================
//  LOOP UTAMA
// ============================================================
void loop() {
    // 1. Baca stream NMEA dari modul GPS NEO-6M secara kontinu
    while (gpsSerial.available() > 0) {
        if (gps.encode(gpsSerial.read())) {
            if (gps.location.isValid()) {
                lastValidLat = gps.location.lat();
                lastValidLng = gps.location.lng();
                hasGpsFix = true;
            }
        }
    }

    // 2. Baca Jarak Depan dan Bawah
    int jarakDepan = readUltrasonicDistance(TRIG_FRONT, ECHO_FRONT);
    int jarakBawah = readUltrasonicDistance(TRIG_BOTTOM, ECHO_BOTTOM);
    int jarakCm = min(jarakDepan, jarakBawah);

    // 3. Baca Tombol SOS (Active LOW)
    bool sosAktif = (digitalRead(SOS_PIN) == LOW);

    // 4. Tentukan Status Bahaya
    bool statusBahaya = (jarakCm < DANGER_DISTANCE_CM) || sosAktif;

    // 5. Output Fisik (Buzzer & Motor Getar)
    if (sosAktif) {
        tone(BUZZER_PIN, 1800, 150);
        digitalWrite(VIBRATION_PIN, HIGH);
    } else if (statusBahaya) {
        int freq = (jarakCm < CRITICAL_DISTANCE_CM) ? 2200 : 1000;
        tone(BUZZER_PIN, freq, 100);
        digitalWrite(VIBRATION_PIN, HIGH);
    } else {
        noTone(BUZZER_PIN);
        digitalWrite(VIBRATION_PIN, LOW);
    }

    // 6. Kirim data ke Firebase tiap SEND_INTERVAL_MS
    unsigned long now = millis();
    if (now - lastSendTime >= SEND_INTERVAL_MS) {
        lastSendTime = now;

        int batteryPct = readBatteryPercent();

        String objekSekitar = "";
        if (sosAktif) {
            objekSekitar = "DARURAT SOS! Pengguna menekan tombol bantuan!";
        } else if (jarakBawah < BOTTOM_DROP_CM) {
            objekSekitar = "AWAS! Lubang/Tangga di Depan (" + String(jarakBawah) + " cm)";
        } else if (jarakCm < CRITICAL_DISTANCE_CM) {
            objekSekitar = "BAHAYA! Halangan sangat dekat (" + String(jarakCm) + " cm)";
        } else if (jarakCm < DANGER_DISTANCE_CM) {
            objekSekitar = "AWAS! Halangan berjarak " + String(jarakCm) + " cm";
        } else {
            objekSekitar = "Jalan Aman • Tidak ada halangan dekat";
        }

        Serial.println("\n----------------------------------------------");
        Serial.printf("[SENSOR] Depan: %d cm | Bawah: %d cm | Bahaya: %s | SOS: %s | Bat: %d%%\n",
                      jarakDepan, jarakBawah,
                      statusBahaya ? "TRUE" : "FALSE",
                      sosAktif ? "AKTIF" : "OFF",
                      batteryPct);
        if (hasGpsFix) {
            Serial.printf("[GPS]    Fix OK -> Lat: %.6f, Lng: %.6f (Sat: %d)\n",
                          lastValidLat, lastValidLng, gps.satellites.value());
        } else {
            Serial.println("[GPS]    Belum mendapat sinyal satelit (pastikan di ruang terbuka).");
        }
        Serial.printf("[STATUS] %s\n", objekSekitar.c_str());

        sendJsonToFirebase(jarakCm, statusBahaya, sosAktif, objekSekitar, batteryPct);
    }

    delay(50);
}

// ============================================================
//  KIRIM DATA KE FIREBASE MENGGUNAKAN REST API (HTTPS PATCH)
// ============================================================
void sendJsonToFirebase(int jarak, bool bahaya, bool sos, const String& objek, int batteryPct) {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[HTTP] WiFi terputus, mencoba rekoneksi...");
        WiFi.reconnect();
        return;
    }

    StaticJsonDocument<512> doc;

    // Hanya kirim latitude & longitude jika GPS sudah mendapat sinyal fix
    if (hasGpsFix) {
        doc["latitude"]  = lastValidLat;
        doc["longitude"] = lastValidLng;
    }

    doc["jarak_cm"]      = jarak;
    doc["status_bahaya"] = bahaya;
    doc["sos_aktif"]     = sos;
    doc["objek_sekitar"] = objek;
    doc["battery"]       = batteryPct;

    String jsonString;
    serializeJson(doc, jsonString);

    String url = String(FIREBASE_URL);
    if (strlen(FIREBASE_AUTH) > 0) {
        url += "?auth=" + String(FIREBASE_AUTH);
    }

    WiFiClientSecure client;
    client.setInsecure(); // Mengizinkan koneksi HTTPS ke Firebase tanpa hardcode root CA

    HTTPClient http;
    http.begin(client, url);
    http.addHeader("Content-Type", "application/json");

    Serial.print("[HTTPS PATCH] Mengirim data ke Firebase... ");
    int httpResponseCode = http.PATCH(jsonString);

    if (httpResponseCode > 0) {
        if (httpResponseCode == 200) {
            Serial.println("OK! (200 - Data tersimpan)");
        } else {
            Serial.printf("Response Code: %d\n", httpResponseCode);
            Serial.println(http.getString());
        }
    } else {
        Serial.printf("Gagal, error: %s\n", http.errorToString(httpResponseCode).c_str());
    }

    http.end();
}
