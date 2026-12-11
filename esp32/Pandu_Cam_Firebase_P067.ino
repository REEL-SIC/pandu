/*
 * ======================================================================================
 * PANDU (KODE TONGKAT: P-067) — FIRMWARE AI-THINKER ESP32-CAM v2 (ANTI-HANG TLS 16KB)
 * ======================================================================================
 * Board            : AI Thinker ESP32-CAM
 * Partition Scheme : Huge APP (3MB No OTA/1MB SPIFFS)
 * Library Tambahan : TIDAK ADA (0 Library Eksternal)
 *
 * Perbaikan Akar Masalah Freeze/Putus Setelah WiFi Konek:
 * 1. Dedicated FreeRTOS Task 16 KB (firebaseWorkerTask): Enkripsi TLS mbedtls membutuhkan
 *    stack besar (>6 KB) yang membuat loop() standar (8 KB) rentan crash/hang. Sekarang
 *    HTTPS Firebase berjalan di task khusus 16 KB terpisah dari pembaca kabel DevKit!
 * 2. setHandshakeTimeout(6): Mencegah WiFiClientSecure menggantung 120 detik saat sinyal
 *    WiFi jauh (-70 dBm ke bawah).
 * 3. Urutan Startup Hemat Arus 5V: Jeda 300ms antara nyala kamera OV2640 dan WiFi, serta
 *    pemanggilan WiFi.setTxPower SETELAH WiFi.begin() (mencegah WATCHDOG/CRASH saat boot).
 * 4. Komunikasi Antar-Core Bebas String-Heap (char[] + spinlock) agar detak & PING/PONG
 *    ke DevKit TIDAK PERNAH BERHENTI sedetik pun walau sedang upload foto ke Firebase!
 * ======================================================================================
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include "esp_camera.h"
#include "esp_system.h"
#include "mbedtls/base64.h"
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"

// ======================= PENGATURAN PANDU & WIFI 2.4 GHZ =======================
// Pastikan KODE_TONGKAT sama persis dengan ID Tongkat di menu Pengaturan Web Pandu!
const char* KODE_TONGKAT  = "P-067";
const char* WIFI_SSID     = "ISI_NAMA_WIFI_2_4_GHZ";
const char* WIFI_PASS     = "ISI_PASSWORD_WIFI";
const char* FIREBASE_HOST = "https://pandu-server-default-rtdb.asia-southeast1.firebasedatabase.app";

static const int CAM_RX_PIN  = 13; // IO13 (Pin ke-4 kiri) <-- dari TX2 (D17) ESP32 DevKit
static const int CAM_TX_PIN  = 14; // IO14 (Pin ke-6 kiri, LOMPATI IO15!) --> ke RX2 (D16) ESP32 DevKit
static const int FLASH_LED   = 4;  // Lampu putih depan (kedip tipis 1x tanda listrik 5V masuk)
static const int RED_LED_PIN = 33; // Lampu merah kecil di belakang CAM (aktif LOW)

// Pin Kamera AI-Thinker OV2640 (JANGAN DIUBAH)
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27
#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

// Tahap kerja worker Firebase (dipantau live di DETAK tiap 3,5 detik)
enum TahapFirebase {
  FB_IDLE = 0,
  FB_TUNGGU_WIFI = 1,
  FB_KIRIM_DATA = 2,
  FB_JEPRET_FOTO = 3,
  FB_UPLOAD_FOTO = 4
};

portMUX_TYPE muxData = portMUX_INITIALIZER_UNLOCKED;

volatile bool adaSlotVoice = false; // Prioritas ultra-cepat tombol tahan (VOICE -> HOLD_VOICE_AI)

char slotPenting[196] = {0}; // Untuk SOS, SCAN, CLEAR, EVT (prioritas tinggi)
bool adaSlotPenting   = false;

char slotTelemetri[196] = {0}; // Untuk TEL terbaru
bool adaSlotTelemetri   = false;

char slotLogWorker[180] = {0}; // Pesan hasil HTTPS dari worker ke loop()
bool adaLogWorker       = false;

char urlFirebaseGlobal[180] = {0};
char kodeBersihGlobal[24]   = {0};

volatile int      tahapFbSekarang = FB_TUNGGU_WIFI;
volatile int      httpTerakhir    = 0;
volatile uint32_t suksesCount     = 0;
unsigned long     aksiSeqCounter  = 0;

bool cameraReady        = false;
bool statusWifiTerakhir = false;
bool ssidMasihDefault   = false;

String        uartBuf         = "";
unsigned long lastWifiRetryMs = 0;
unsigned long lastBeatMs      = 0;
unsigned long lastRedBlinkMs  = 0;
bool          redLedState     = false;
uint32_t      paketDiterima   = 0;

void laporKeDevKit(const String& msg) {
  Serial.println(msg);
  Serial1.println(msg);
}

void kirimLogDariWorker(const char* pesan) {
  portENTER_CRITICAL(&muxData);
  strncpy(slotLogWorker, pesan, sizeof(slotLogWorker) - 1);
  slotLogWorker[sizeof(slotLogWorker) - 1] = '\0';
  adaLogWorker = true;
  portEXIT_CRITICAL(&muxData);
}

const char* namaTahapFb(int t) {
  switch (t) {
    case FB_IDLE:        return "SIAP";
    case FB_TUNGGU_WIFI: return "TUNGGU_WIFI";
    case FB_KIRIM_DATA:  return "SEDANG_KIRIM_SENSOR";
    case FB_JEPRET_FOTO: return "JEPRET_KAMERA";
    case FB_UPLOAD_FOTO: return "SEDANG_UPLOAD_FOTO";
    default:             return "AKTIF";
  }
}

const char* teksAlasanReset(esp_reset_reason_t r) {
  switch (r) {
    case ESP_RST_POWERON:  return "POWER-ON NORMAL";
    case ESP_RST_BROWNOUT: return "BROWNOUT (Daya 5V ESP32-CAM Drop / Kurang Arus!)";
    case ESP_RST_EXT:      return "EXTERNAL RESET (Jangan colok GND ke pin GND/R!)";
    case ESP_RST_PANIC:
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT:      return "WATCHDOG/CRASH (Pasang Elco 1000uF di 5V-GND CAM!)";
    default:               return "RESET LAINNYA";
  }
}

String escapeJson(const String& s) {
  String out;
  out.reserve(s.length() + 8);
  for (size_t i = 0; i < s.length(); i++) {
    char c = s[i];
    if (c == '"' || c == '\\') { out += '\\'; out += c; }
    else if (c >= 32) { out += c; }
  }
  return out;
}

// Dipanggil HANYA dari dalam firebaseWorkerTask (stack lega 16 KB!)
bool patchKeFirebaseWorker(WiFiClientSecure& client, const String& jsonBody, const char* label) {
  if (WiFi.status() != WL_CONNECTED) return false;

  HTTPClient https;
  https.setConnectTimeout(5000);
  https.setTimeout(6000);
  https.setReuse(false); // Sesi bersih & bebas bocor memori

  if (!https.begin(client, urlFirebaseGlobal)) {
    char msg[140];
    snprintf(msg, sizeof(msg), "[PANDU-CAM -> %s GAGAL] %s: gagal buka URL HTTPS", kodeBersihGlobal, label);
    kirimLogDariWorker(msg);
    return false;
  }

  https.addHeader("Content-Type", "application/json");
  int code = https.sendRequest("PATCH", jsonBody);
  https.end();
  client.stop();

  httpTerakhir = code;
  char msg[160];
  if (code >= 200 && code < 300) {
    suksesCount++;
    snprintf(msg, sizeof(msg), "[PANDU-CAM -> %s SUKSES #%lu] %s (HTTP %d)",
             kodeBersihGlobal, (unsigned long)suksesCount, label, code);
    kirimLogDariWorker(msg);
    return true;
  } else {
    snprintf(msg, sizeof(msg), "[PANDU-CAM -> %s GAGAL] %s (HTTP %d - cek internet WiFi / sinyal)",
             kodeBersihGlobal, label, code);
    kirimLogDariWorker(msg);
    return false;
  }
}

bool captureFotoBase64(String& outDataUri) {
  if (!cameraReady) return false;

  tahapFbSekarang = FB_JEPRET_FOTO;
  camera_fb_t* stale = esp_camera_fb_get();
  if (stale) esp_camera_fb_return(stale);

  camera_fb_t* fb = esp_camera_fb_get();
  if (!fb) {
    kirimLogDariWorker("[PANDU-CAM] Gagal jepret frame kamera OV2640!");
    return false;
  }

  size_t b64Max = ((fb->len + 2) / 3) * 4 + 4;
  unsigned char* b64 = psramFound() ? (unsigned char*)ps_malloc(b64Max) : (unsigned char*)malloc(b64Max);
  if (!b64) {
    esp_camera_fb_return(fb);
    return false;
  }

  size_t outLen = 0;
  int rc = mbedtls_base64_encode(b64, b64Max, &outLen, fb->buf, fb->len);
  esp_camera_fb_return(fb);

  if (rc != 0 || outLen == 0) {
    free(b64);
    return false;
  }
  b64[outLen] = '\0';

  outDataUri = "";
  outDataUri.reserve(outLen + 32);
  outDataUri = "data:image/jpeg;base64,";
  outDataUri += (const char*)b64;
  free(b64);
  return true;
}

void uploadFotoWorker(WiFiClientSecure& client, const char* label) {
  if (!cameraReady || WiFi.status() != WL_CONNECTED) return;

  String dataUri;
  if (!captureFotoBase64(dataUri)) return;

  unsigned long nowTs = millis();
  String body;
  body.reserve(dataUri.length() + 96);
  body = "{\"foto\":\"";
  body += dataUri;
  body += "\",\"foto_ts\":" + String(nowTs);
  body += ",\"uptime_ms\":" + String(nowTs);
  body += ",\"last_seen\":{\".sv\":\"timestamp\"}}";

  tahapFbSekarang = FB_UPLOAD_FOTO;
  patchKeFirebaseWorker(client, body, label);
}

void prosesBarisPaketWorker(WiFiClientSecure& client, const String& line, unsigned long& lastFotoWorkerMs) {
  String cols[8];
  int idx = 0, st = 0;
  for (int i = 0; i <= (int)line.length() && idx < 8; i++) {
    if (i == (int)line.length() || line[i] == ',') {
      cols[idx++] = line.substring(st, i);
      st = i + 1;
    }
  }
  if (idx < 8) return;

  String mode    = cols[0]; mode.trim();
  double lat     = cols[1].toDouble();
  double lng     = cols[2].toDouble();
  String gpsSt   = cols[3]; gpsSt.trim();
  int    frontCm = cols[4].toInt();
  int    downCm  = cols[5].toInt();
  int    batPct  = cols[6].toInt();
  String status  = cols[7]; status.trim();

  bool bahayaDepan = (frontCm > 0 && frontCm < 200);
  bool bahayaBawah = (downCm > 0 && downCm < 200);
  bool isSos       = (mode == "SOS");
  bool isClear     = (mode == "CLEAR");
  bool isScan      = (mode == "SCAN");
  bool isEvt       = (mode == "EVT");
  bool isFall      = (status.indexOf("TERJATUH") >= 0 || status == "FALL_DETECTED");
  bool bahayaTotal = !isClear && (bahayaDepan || bahayaBawah || isSos || isFall);

  int jarakTampil = (frontCm > 0) ? frontCm : ((downCm > 0) ? downCm : 200);

  String ket;
  if (isSos && isFall) {
    ket = "DARURAT PANDU! Tongkat terjatuh 30 detik & belum diangkat!";
  } else if (isSos) {
    ket = "DARURAT PANDU! Tombol SOS ditekan pengguna!";
  } else if (bahayaDepan) {
    ket = "AWAS! Halangan di depan berjarak " + String(frontCm) + " cm";
  } else {
    ket = "Jalur aman (Jarak: " + (frontCm > 0 ? String(frontCm) + " cm" : ">200 cm") +
          " | GPS: " + gpsSt + ")";
  }

  unsigned long nowTs = millis();
  String json = "{";
  json += "\"latitude\":" + String(lat, 6) + ",";
  json += "\"longitude\":" + String(lng, 6) + ",";
  json += "\"gps_status\":\"" + escapeJson(gpsSt) + "\",";
  json += "\"jarak_cm\":" + String(jarakTampil) + ",";
  json += "\"jarak_depan_cm\":" + String(frontCm) + ",";
  json += "\"jarak_bawah_cm\":" + String(downCm) + ",";
  json += "\"battery\":" + String(batPct) + ",";
  json += "\"status_bahaya\":" + String(bahayaTotal ? "true" : "false") + ",";
  json += "\"uptime_ms\":" + String(nowTs) + ",";
  json += "\"last_seen\":{\".sv\":\"timestamp\"},";
  if (isSos) {
    json += "\"sos_aktif\":true,";
  } else if (isClear) {
    json += "\"sos_aktif\":false,";
    json += "\"jatuh\":false,";
    json += "\"prediksi_ai\":\"AI_AMAN_95\",";
  } else if (mode == "TEL" || isFall || status.startsWith("AI_")) {
    json += "\"prediksi_ai\":\"" + escapeJson(status) + "\",";
  }

  if (isScan) {
    String fotoUri;
    bool fotoOk = captureFotoBase64(fotoUri);
    aksiSeqCounter++;
    nowTs = millis();
    if (fotoOk) {
      String atomicJson;
      atomicJson.reserve(fotoUri.length() + json.length() + 140);
      atomicJson = json;
      atomicJson += "\"aksi_tombol\":\"" + escapeJson(status.length() ? status : "SCAN_2X_FOTO") + "\",";
      atomicJson += "\"aksi_ts\":" + String(nowTs) + ",";
      atomicJson += "\"aksi_seq\":" + String(aksiSeqCounter) + ",";
      atomicJson += "\"foto_ts\":" + String(nowTs) + ",";
      atomicJson += "\"foto\":\"" + fotoUri + "\",";
      atomicJson += "\"objek_sekitar\":\"" + escapeJson(ket) + "\"";
      atomicJson += "}";
      tahapFbSekarang = FB_UPLOAD_FOTO;
      patchKeFirebaseWorker(client, atomicJson, "SCAN_2X_FOTO");
    } else {
      json += "\"aksi_tombol\":\"SCAN_KAMERA_NO_FOTO\",";
      json += "\"aksi_ts\":" + String(nowTs) + ",";
      json += "\"aksi_seq\":" + String(aksiSeqCounter) + ",";
      json += "\"objek_sekitar\":\"" + escapeJson(ket) + "\"";
      json += "}";
      tahapFbSekarang = FB_KIRIM_DATA;
      patchKeFirebaseWorker(client, json, "SCAN_KAMERA_NO_FOTO");
    }
    lastFotoWorkerMs = millis();
    return;
  }

  if (isSos || isClear || isEvt) {
    aksiSeqCounter++;
    json += "\"aksi_tombol\":\"" + escapeJson(status) + "\",";
    json += "\"aksi_ts\":" + String(nowTs) + ",";
    json += "\"aksi_seq\":" + String(aksiSeqCounter) + ",";
  }
  json += "\"objek_sekitar\":\"" + escapeJson(ket) + "\"";
  json += "}";

  tahapFbSekarang = FB_KIRIM_DATA;
  if (isSos) {
    digitalWrite(FLASH_LED, HIGH); vTaskDelay(pdMS_TO_TICKS(30)); digitalWrite(FLASH_LED, LOW);
    patchKeFirebaseWorker(client, json, "DARURAT_SOS");
    vTaskDelay(pdMS_TO_TICKS(80));
    uploadFotoWorker(client, "FOTO_SOS");
    lastFotoWorkerMs = millis();
  } else if (isClear) {
    patchKeFirebaseWorker(client, json, "BATALKAN_ALARM");
  } else if (isEvt) {
    patchKeFirebaseWorker(client, json, "STATUS_1X");
  } else {
    patchKeFirebaseWorker(client, json, "TELEMETRI_PANDU");
  }
}

// Task latar belakang khusus HTTPS Firebase (Stack 16 KB, aman untuk mbedTLS!)
void firebaseWorkerTask(void* param) {
  (void)param;
  unsigned long lastTelWorkerMs  = 0;
  unsigned long lastFotoWorkerMs = 0;

  // Buat WiFiClientSecure secara lokal SETELAH FreeRTOS & TCP/IP siap!
  WiFiClientSecure client;
  client.setInsecure();
  client.setHandshakeTimeout(6); // Maksimal 6 detik handshake (bukan 120 detik!)
  client.setTimeout(6);

  for (;;) {
    if (ssidMasihDefault || WiFi.status() != WL_CONNECTED) {
      tahapFbSekarang = FB_TUNGGU_WIFI;
      vTaskDelay(pdMS_TO_TICKS(200));
      continue;
    }

    tahapFbSekarang = FB_IDLE;
    unsigned long now = millis();
    char bufAmbil[196] = {0};
    bool punyaVoice    = false;
    bool punyaPenting  = false;
    bool punyaTel      = false;

    // 1. Prioritas #0: Tahan tombol VOICE -> patch kilat tanpa foto!
    // 2. Prioritas #1: Paket penting (SOS / SCAN / CLEAR / EVT)
    portENTER_CRITICAL(&muxData);
    if (adaSlotVoice) {
      adaSlotVoice = false;
      punyaVoice = true;
    } else if (adaSlotPenting) {
      strncpy(bufAmbil, slotPenting, sizeof(bufAmbil) - 1);
      adaSlotPenting = false;
      punyaPenting = true;
    } else if (adaSlotTelemetri && (now - lastTelWorkerMs >= 4000)) {
      strncpy(bufAmbil, slotTelemetri, sizeof(bufAmbil) - 1);
      adaSlotTelemetri = false;
      punyaTel = true;
    }
    portEXIT_CRITICAL(&muxData);

    if (punyaVoice) {
      aksiSeqCounter++;
      unsigned long nowTs = millis();
      String voiceJson = "{";
      voiceJson += "\"aksi_tombol\":\"HOLD_VOICE_AI\",";
      voiceJson += "\"aksi_ts\":" + String(nowTs) + ",";
      voiceJson += "\"aksi_seq\":" + String(aksiSeqCounter) + ",";
      voiceJson += "\"uptime_ms\":" + String(nowTs) + ",";
      voiceJson += "\"last_seen\":{\".sv\":\"timestamp\"}";
      voiceJson += "}";
      tahapFbSekarang = FB_KIRIM_DATA;
      patchKeFirebaseWorker(client, voiceJson, "HOLD_VOICE_AI");
      vTaskDelay(pdMS_TO_TICKS(30));
      continue;
    }

    if (punyaPenting) {
      prosesBarisPaketWorker(client, String(bufAmbil), lastFotoWorkerMs);
      vTaskDelay(pdMS_TO_TICKS(60));
      continue;
    }

    if (punyaTel) {
      lastTelWorkerMs = now;
      prosesBarisPaketWorker(client, String(bufAmbil), lastFotoWorkerMs);
      vTaskDelay(pdMS_TO_TICKS(100));
    }

    // 2. Upload foto rutin tiap 9 detik (ukuran ringan agar arus 5V tetap adem)
    now = millis();
    if (WiFi.status() == WL_CONNECTED && cameraReady && (now - lastFotoWorkerMs >= 9000)) {
      lastFotoWorkerMs = now;
      uploadFotoWorker(client, "FOTO_RUTIN");
    }

    tahapFbSekarang = FB_IDLE;
    vTaskDelay(pdMS_TO_TICKS(120));
  }
}

void simpanKeSlotWorker(const String& baris, bool penting) {
  portENTER_CRITICAL(&muxData);
  if (penting) {
    strncpy(slotPenting, baris.c_str(), sizeof(slotPenting) - 1);
    slotPenting[sizeof(slotPenting) - 1] = '\0';
    adaSlotPenting = true;
  } else {
    strncpy(slotTelemetri, baris.c_str(), sizeof(slotTelemetri) - 1);
    slotTelemetri[sizeof(slotTelemetri) - 1] = '\0';
    adaSlotTelemetri = true;
  }
  portEXIT_CRITICAL(&muxData);
}

void pompaUartDariDevKit() {
  while (Serial1.available() > 0) {
    char c = (char)Serial1.read();
    if (c == '\r') continue;
    if (c == '\n') {
      uartBuf.trim();
      if (uartBuf.length() > 0) {
        paketDiterima++;
        if (uartBuf == "PING") {
          uartBuf = "";
          digitalWrite(RED_LED_PIN, LOW); delay(40); digitalWrite(RED_LED_PIN, HIGH);
          laporKeDevKit(String("[PANDU-CAM PONG] Kabel RX/TX NYAMBUNG 100%! StatusFB:") +
                        namaTahapFb(tahapFbSekarang) + " | HTTP:" + String(httpTerakhir));
        } else if (uartBuf == "VOICE" || uartBuf == "EVT,HOLD_VOICE_AI") {
          portENTER_CRITICAL(&muxData);
          adaSlotVoice = true;
          portEXIT_CRITICAL(&muxData);
          if (WiFi.status() != WL_CONNECTED) {
            laporKeDevKit("[PANDU-CAM RX OK] Sinyal VOICE diterima, menunggu WiFi CAM tersambung...");
          }
          uartBuf = "";
        } else if (uartBuf.startsWith("SOS,") || uartBuf.startsWith("SCAN,") || uartBuf.startsWith("CLEAR,") || uartBuf.startsWith("EVT,")) {
          simpanKeSlotWorker(uartBuf, true);
          if (WiFi.status() != WL_CONNECTED) {
            laporKeDevKit("[PANDU-CAM RX OK] Perintah penting diterima, menunggu WiFi CAM tersambung...");
          }
          uartBuf = "";
        } else if (uartBuf.startsWith("TEL,")) {
          simpanKeSlotWorker(uartBuf, false);
          uartBuf = "";
        } else {
          uartBuf = "";
        }
      }
    } else if (uartBuf.length() < 190) {
      uartBuf += c;
    }
  }
}

bool initKamera() {
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer   = LEDC_TIMER_0;
  config.pin_d0       = Y2_GPIO_NUM;
  config.pin_d1       = Y3_GPIO_NUM;
  config.pin_d2       = Y4_GPIO_NUM;
  config.pin_d3       = Y5_GPIO_NUM;
  config.pin_d4       = Y6_GPIO_NUM;
  config.pin_d5       = Y7_GPIO_NUM;
  config.pin_d6       = Y8_GPIO_NUM;
  config.pin_d7       = Y9_GPIO_NUM;
  config.pin_xclk     = XCLK_GPIO_NUM;
  config.pin_pclk     = PCLK_GPIO_NUM;
  config.pin_vsync    = VSYNC_GPIO_NUM;
  config.pin_href     = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn     = PWDN_GPIO_NUM;
  config.pin_reset    = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;

  if (psramFound()) {
    config.frame_size   = FRAMESIZE_QVGA; // 320x240 tajam di kartu kamera dashboard
    config.jpeg_quality = 24;             // ~4-5 KB per foto: sangat cepat & hemat arus 5V!
    config.fb_count     = 2;
    config.fb_location  = CAMERA_FB_IN_PSRAM;
    config.grab_mode    = CAMERA_GRAB_LATEST;
  } else {
    config.frame_size   = FRAMESIZE_QQVGA;
    config.jpeg_quality = 24;
    config.fb_count     = 1;
    config.fb_location  = CAMERA_FB_IN_DRAM;
  }

  return (esp_camera_init(&config) == ESP_OK);
}

void mulaiWiFiHematArus() {
  ssidMasihDefault = (strcmp(WIFI_SSID, "ISI_NAMA_WIFI_2_4_GHZ") == 0 || strlen(WIFI_SSID) == 0);
  if (ssidMasihDefault) {
    laporKeDevKit("[PANDU-CAM PERINGATAN!] WIFI_SSID di kode ESP32-CAM belum diisi! Isi nama & password WiFi 2.4GHz!");
    return;
  }

  // Beri jeda 300ms setelah kamera nyala agar lonjakan arus 5V tidak bertumpuk!
  delay(300);
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  delay(100);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  delay(80);
  // PENTING: Panggil setTxPower & setSleep SETELAH WiFi.begin() agar tidak WATCHDOG/CRASH!
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);
  WiFi.setTxPower(WIFI_POWER_11dBm); // Hemat ~120mA lonjakan arus 5V saat kirim HTTPS!

  lastWifiRetryMs = millis();
  laporKeDevKit(String("[PANDU-CAM] Mencari WiFi 2.4GHz: ") + WIFI_SSID + " (mode hemat arus 5V)...");
}

void pantauWiFiNonBlocking() {
  if (ssidMasihDefault) return;

  bool skrgKonek = (WiFi.status() == WL_CONNECTED);
  if (skrgKonek && !statusWifiTerakhir) {
    statusWifiTerakhir = true;
    laporKeDevKit(String("[PANDU-CAM] WIFI TERHUBUNG! IP: ") + WiFi.localIP().toString() +
                  " | RSSI: " + String(WiFi.RSSI()) + " dBm | Target: /tongkat/" + kodeBersihGlobal + ".json");
  } else if (!skrgKonek && statusWifiTerakhir) {
    statusWifiTerakhir = false;
    laporKeDevKit("[PANDU-CAM] WiFi terputus! Menyambung ulang otomatis...");
    lastWifiRetryMs = millis();
  }

  if (!skrgKonek && (millis() - lastWifiRetryMs >= 15000)) {
    lastWifiRetryMs = millis();
    laporKeDevKit(String("[PANDU-CAM] Mencoba ulang konek WiFi '") + WIFI_SSID + "'...");
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    WiFi.setTxPower(WIFI_POWER_11dBm);
  }
}

void setup() {
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);
  pinMode(FLASH_LED, OUTPUT);
  pinMode(RED_LED_PIN, OUTPUT);

  // Kedip tipis 1x (20ms) tanda listrik 5V masuk
  digitalWrite(RED_LED_PIN, LOW);
  digitalWrite(FLASH_LED, HIGH);
  delay(20);
  digitalWrite(FLASH_LED, LOW);

  Serial.begin(115200);
  Serial1.begin(9600, SERIAL_8N1, CAM_RX_PIN, CAM_TX_PIN);
  delay(300);

  String cleanKode = String(KODE_TONGKAT);
  cleanKode.trim();
  cleanKode.toUpperCase();
  strncpy(kodeBersihGlobal, cleanKode.c_str(), sizeof(kodeBersihGlobal) - 1);

  String u = String(FIREBASE_HOST) + "/tongkat/" + cleanKode + ".json?print=silent";
  strncpy(urlFirebaseGlobal, u.c_str(), sizeof(urlFirebaseGlobal) - 1);

  esp_reset_reason_t alasan = esp_reset_reason();
  laporKeDevKit(String("\n[PANDU-CAM BOOT] Menyala! Kode: ") + kodeBersihGlobal +
                " | Reset: " + teksAlasanReset(alasan));

  cameraReady = initKamera();
  laporKeDevKit(cameraReady
    ? "[PANDU-CAM] Kamera OV2640 SIAP!"
    : "[PANDU-CAM] Kamera OV2640 GAGAL init (cek soket pita kamera)!");

  mulaiWiFiHematArus();

  // Jalankan worker Firebase di task terpisah ber-stack 16 KB (16384 byte)
  xTaskCreatePinnedToCore(firebaseWorkerTask, "fbWorker", 16384, NULL, 1, NULL, 0);
}

void loop() {
  unsigned long now = millis();

  // 1. Selalu baca kabel UART dari DevKit (tidak akan pernah terblokir oleh HTTPS!)
  pompaUartDariDevKit();

  // 2. Cetak pesan hasil kerja dari firebaseWorkerTask jika ada
  char pesanWorker[180] = {0};
  bool adaPesan = false;
  portENTER_CRITICAL(&muxData);
  if (adaLogWorker) {
    strncpy(pesanWorker, slotLogWorker, sizeof(pesanWorker) - 1);
    adaLogWorker = false;
    adaPesan = true;
  }
  portEXIT_CRITICAL(&muxData);
  if (adaPesan) {
    laporKeDevKit(String(pesanWorker));
  }

  // 3. Pantau WiFi & LED merah belakang
  pantauWiFiNonBlocking();
  if (WiFi.status() != WL_CONNECTED && (now - lastRedBlinkMs >= 350)) {
    lastRedBlinkMs = now;
    redLedState = !redLedState;
    digitalWrite(RED_LED_PIN, redLedState ? LOW : HIGH);
  }

  // 4. Detak jantung NON-STOP tiap 3,5 detik ke DevKit
  if (now - lastBeatMs >= 3500) {
    lastBeatMs = now;
    if (WiFi.status() == WL_CONNECTED) {
      digitalWrite(RED_LED_PIN, LOW); delay(30); digitalWrite(RED_LED_PIN, HIGH);
    }
    if (ssidMasihDefault) {
      Serial1.println("[DETAK PANDU-CAM] CAM Hidup, TAPI WIFI_SSID di kode CAM belum diisi!");
    } else if (WiFi.status() == WL_CONNECTED) {
      Serial1.printf("[DETAK PANDU-CAM] Hidup | Kode:%s | WiFi:OK (%d dBm) | FB:%s | Sukses:%lu (HTTP:%d)\n",
                     kodeBersihGlobal, WiFi.RSSI(), namaTahapFb(tahapFbSekarang),
                     (unsigned long)suksesCount, httpTerakhir);
    } else {
      Serial1.printf("[DETAK PANDU-CAM] Hidup | Kode:%s | WiFi:MENCARI '%s' | PaketDevKit:%lu\n",
                     kodeBersihGlobal, WIFI_SSID, (unsigned long)paketDiterima);
    }
  }
}
