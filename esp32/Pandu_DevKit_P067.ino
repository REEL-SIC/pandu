/*
 * ======================================================================================
 * PANDU (KODE TONGKAT: P-067) — FIRMWARE ESP32 DEVKIT V1 (GYRO ANTI-BAPER AYUNAN TONGKAT)
 * ======================================================================================
 * Perbaikan Utama:
 * 1. Rebranding ke PANDU (Kode Tongkat P-067).
 * 2. Algoritma Deteksi Jatuh 3-Tahap Khusus Tunanetra (Anti-Baper Goyang/Meraba Jalan):
 *    - Ayunan kiri-kanan & ketukan ringan meraba jalan TIDAK AKAN memicu cek jatuh.
 *    - Bebas orientasi pasang (otomatis mengenali sudut pegang tongkat 3D baik X/Y/Z).
 *    - Hanya masuk Alarm Jatuh 30 Detik jika: (a) terjadi jatuh bebas / benturan keras,
 *      DAN (b) sudut tongkat rebah >= 42 derajat dari sudut pegang, DAN (c) tongkat
 *      DIAM TERGELETAK di lantai selama 3 detik (bukan sedang digenggam/diayun tangan!).
 * 3. Tombol Multi-Fungsi FreeRTOS 10ms (D32 & BOOT): 1x Status/Batal, 2x Foto, 3x SOS,
 *    Tahan >= 1 detik Rekam Suara AI.
 * 4. 1x VL53L0X Long-Range (< 200 cm), GPS Satelit, & Diagnostik Detail ESP32-CAM.
 * ======================================================================================
 */

#include <Arduino.h>
#include <Wire.h>
#include <Preferences.h>
#include <math.h>
#include <Adafruit_VL53L0X.h>
#include <TinyGPSPlus.h>

// ===================== MODEL EDGE AI (DIEKSPOR OTOMATIS DARI SCIKIT-LEARN) =====================
/*
 * ======================================================================================
 * PANDU_EDGEAI_MODEL.H — MODEL KLASIFIKASI EDGE AI SCIKIT-LEARN RANDOM FOREST (4 KELAS)
 * ======================================================================================
 * Jumlah Pohon   : 21 Decision Trees (RandomForestClassifier Scikit-learn)
 * Feature Select : jarak_cm, sudut_deg, gyro_mag (bebas orientasi pemasangan PCB)
 * Dataset Asli   : 182 baris sensor fisik (1x VL53L0X + MPU6050)
 * Akurasi Uji    : 100.00% | F1-Macro: 100.00%
 * Kelas Output   : 0=AMAN, 1=WASPADA_JAUH, 2=BAHAYA_DEKAT, 3=TERJATUH
 * ======================================================================================
 */

enum KelasEdgeAIPandu {
  AI_AMAN         = 0,
  AI_WASPADA_JAUH = 1,
  AI_BAHAYA_DEKAT = 2,
  AI_TERJATUH     = 3
};

static inline const char* labelKelasEdgeAI(int k) {
  switch (k) {
    case 0: return "AMAN";
    case 1: return "WASPADA_JAUH";
    case 2: return "BAHAYA_DEKAT";
    case 3: return "TERJATUH";
    default: return "AMAN";
  }
}

static inline int pohonEdgeAI_0(const float f[3]) {
  if (f[0] <= 14.50000f) { // jarak_cm
    return 3; // TERJATUH
  } else {
    if (f[0] <= 72.00000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      if (f[0] <= 193.00000f) { // jarak_cm
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  }
}

static inline int pohonEdgeAI_1(const float f[3]) {
  if (f[0] <= 193.00000f) { // jarak_cm
    if (f[0] <= 14.00000f) { // jarak_cm
      return 3; // TERJATUH
    } else {
      if (f[0] <= 70.50000f) { // jarak_cm
        return 2; // BAHAYA_DEKAT
      } else {
        return 1; // WASPADA_JAUH
      }
    }
  } else {
    return 0; // AMAN
  }
}

static inline int pohonEdgeAI_2(const float f[3]) {
  if (f[1] <= 52.65000f) { // sudut_deg
    if (f[1] <= 2.15000f) { // sudut_deg
      return 2; // BAHAYA_DEKAT
    } else {
      if (f[2] <= 0.22000f) { // gyro_mag
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  } else {
    return 3; // TERJATUH
  }
}

static inline int pohonEdgeAI_3(const float f[3]) {
  if (f[0] <= 192.00000f) { // jarak_cm
    if (f[0] <= 14.00000f) { // jarak_cm
      return 3; // TERJATUH
    } else {
      if (f[0] <= 71.00000f) { // jarak_cm
        return 2; // BAHAYA_DEKAT
      } else {
        return 1; // WASPADA_JAUH
      }
    }
  } else {
    return 0; // AMAN
  }
}

static inline int pohonEdgeAI_4(const float f[3]) {
  if (f[1] <= 52.30000f) { // sudut_deg
    if (f[0] <= 71.00000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      if (f[0] <= 191.00000f) { // jarak_cm
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  } else {
    return 3; // TERJATUH
  }
}

static inline int pohonEdgeAI_5(const float f[3]) {
  if (f[0] <= 193.00000f) { // jarak_cm
    if (f[1] <= 51.60000f) { // sudut_deg
      if (f[0] <= 70.50000f) { // jarak_cm
        return 2; // BAHAYA_DEKAT
      } else {
        return 1; // WASPADA_JAUH
      }
    } else {
      return 3; // TERJATUH
    }
  } else {
    return 0; // AMAN
  }
}

static inline int pohonEdgeAI_6(const float f[3]) {
  if (f[1] <= 52.15000f) { // sudut_deg
    if (f[0] <= 71.00000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      if (f[2] <= 0.31000f) { // gyro_mag
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  } else {
    return 3; // TERJATUH
  }
}

static inline int pohonEdgeAI_7(const float f[3]) {
  if (f[1] <= 5.65000f) { // sudut_deg
    if (f[0] <= 71.00000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      return 1; // WASPADA_JAUH
    }
  } else {
    if (f[1] <= 58.50000f) { // sudut_deg
      return 0; // AMAN
    } else {
      return 3; // TERJATUH
    }
  }
}

static inline int pohonEdgeAI_8(const float f[3]) {
  if (f[1] <= 52.30000f) { // sudut_deg
    if (f[2] <= 0.25000f) { // gyro_mag
      if (f[0] <= 70.50000f) { // jarak_cm
        return 2; // BAHAYA_DEKAT
      } else {
        return 1; // WASPADA_JAUH
      }
    } else {
      return 0; // AMAN
    }
  } else {
    return 3; // TERJATUH
  }
}

static inline int pohonEdgeAI_9(const float f[3]) {
  if (f[1] <= 2.15000f) { // sudut_deg
    return 2; // BAHAYA_DEKAT
  } else {
    if (f[0] <= 64.00000f) { // jarak_cm
      return 3; // TERJATUH
    } else {
      if (f[0] <= 193.00000f) { // jarak_cm
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  }
}

static inline int pohonEdgeAI_10(const float f[3]) {
  if (f[0] <= 192.50000f) { // jarak_cm
    if (f[1] <= 2.05000f) { // sudut_deg
      return 2; // BAHAYA_DEKAT
    } else {
      if (f[0] <= 72.50000f) { // jarak_cm
        if (f[1] <= 43.40000f) { // sudut_deg
          return 2; // BAHAYA_DEKAT
        } else {
          return 3; // TERJATUH
        }
      } else {
        return 1; // WASPADA_JAUH
      }
    }
  } else {
    return 0; // AMAN
  }
}

static inline int pohonEdgeAI_11(const float f[3]) {
  if (f[1] <= 2.15000f) { // sudut_deg
    if (f[0] <= 77.00000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      return 1; // WASPADA_JAUH
    }
  } else {
    if (f[1] <= 52.30000f) { // sudut_deg
      if (f[2] <= 0.22000f) { // gyro_mag
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    } else {
      return 3; // TERJATUH
    }
  }
}

static inline int pohonEdgeAI_12(const float f[3]) {
  if (f[0] <= 14.00000f) { // jarak_cm
    return 3; // TERJATUH
  } else {
    if (f[0] <= 72.00000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      if (f[0] <= 192.50000f) { // jarak_cm
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  }
}

static inline int pohonEdgeAI_13(const float f[3]) {
  if (f[0] <= 14.00000f) { // jarak_cm
    return 3; // TERJATUH
  } else {
    if (f[0] <= 192.00000f) { // jarak_cm
      if (f[0] <= 72.00000f) { // jarak_cm
        return 2; // BAHAYA_DEKAT
      } else {
        return 1; // WASPADA_JAUH
      }
    } else {
      return 0; // AMAN
    }
  }
}

static inline int pohonEdgeAI_14(const float f[3]) {
  if (f[1] <= 52.15000f) { // sudut_deg
    if (f[0] <= 71.00000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      if (f[0] <= 193.00000f) { // jarak_cm
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  } else {
    return 3; // TERJATUH
  }
}

static inline int pohonEdgeAI_15(const float f[3]) {
  if (f[1] <= 52.35000f) { // sudut_deg
    if (f[0] <= 73.00000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      if (f[0] <= 193.00000f) { // jarak_cm
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  } else {
    return 3; // TERJATUH
  }
}

static inline int pohonEdgeAI_16(const float f[3]) {
  if (f[0] <= 14.00000f) { // jarak_cm
    return 3; // TERJATUH
  } else {
    if (f[0] <= 71.00000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      if (f[2] <= 0.20500f) { // gyro_mag
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  }
}

static inline int pohonEdgeAI_17(const float f[3]) {
  if (f[0] <= 14.00000f) { // jarak_cm
    return 3; // TERJATUH
  } else {
    if (f[0] <= 71.00000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      if (f[2] <= 0.22000f) { // gyro_mag
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  }
}

static inline int pohonEdgeAI_18(const float f[3]) {
  if (f[1] <= 52.30000f) { // sudut_deg
    if (f[0] <= 72.00000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      if (f[1] <= 5.10000f) { // sudut_deg
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  } else {
    return 3; // TERJATUH
  }
}

static inline int pohonEdgeAI_19(const float f[3]) {
  if (f[1] <= 52.30000f) { // sudut_deg
    if (f[0] <= 71.00000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      if (f[2] <= 0.25000f) { // gyro_mag
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  } else {
    return 3; // TERJATUH
  }
}

static inline int pohonEdgeAI_20(const float f[3]) {
  if (f[1] <= 2.15000f) { // sudut_deg
    if (f[0] <= 78.50000f) { // jarak_cm
      return 2; // BAHAYA_DEKAT
    } else {
      return 1; // WASPADA_JAUH
    }
  } else {
    if (f[0] <= 65.00000f) { // jarak_cm
      return 3; // TERJATUH
    } else {
      if (f[0] <= 191.50000f) { // jarak_cm
        return 1; // WASPADA_JAUH
      } else {
        return 0; // AMAN
      }
    }
  }
}

static inline int prediksiEdgeAIPandu(
    float jarak_cm, float acc_x, float acc_y, float acc_z,
    float total_acc, float gyro_mag, float sudut_deg,
    int* confidencePctOut = nullptr) {
  (void)acc_x; (void)acc_y; (void)acc_z; (void)total_acc;
  const float f[3] = {jarak_cm, sudut_deg, gyro_mag};
  int votes[4] = {0, 0, 0, 0};
  votes[pohonEdgeAI_0(f)]++;
  votes[pohonEdgeAI_1(f)]++;
  votes[pohonEdgeAI_2(f)]++;
  votes[pohonEdgeAI_3(f)]++;
  votes[pohonEdgeAI_4(f)]++;
  votes[pohonEdgeAI_5(f)]++;
  votes[pohonEdgeAI_6(f)]++;
  votes[pohonEdgeAI_7(f)]++;
  votes[pohonEdgeAI_8(f)]++;
  votes[pohonEdgeAI_9(f)]++;
  votes[pohonEdgeAI_10(f)]++;
  votes[pohonEdgeAI_11(f)]++;
  votes[pohonEdgeAI_12(f)]++;
  votes[pohonEdgeAI_13(f)]++;
  votes[pohonEdgeAI_14(f)]++;
  votes[pohonEdgeAI_15(f)]++;
  votes[pohonEdgeAI_16(f)]++;
  votes[pohonEdgeAI_17(f)]++;
  votes[pohonEdgeAI_18(f)]++;
  votes[pohonEdgeAI_19(f)]++;
  votes[pohonEdgeAI_20(f)]++;
  int bestKelas = 0;
  for (int k = 1; k < 4; k++) {
    if (votes[k] > votes[bestKelas]) bestKelas = k;
  }
  if (confidencePctOut) {
    *confidencePctOut = (votes[bestKelas] * 100) / 21;
  }
  return bestKelas;
}

// ===================== AKHIR MODEL EDGE AI =====================

#define BUZZER_PASIF false
static const char* KODE_TONGKAT = "P-067";

// ======================= PIN RANGKAIAN PANDU (1x VL53L0X) =======================
static const int I2C_SDA_PIN     = 21; // D21 -> SDA (MPU6050 + 1x VL53L0X)
static const int I2C_SCL_PIN     = 22; // D22 -> SCL (MPU6050 + 1x VL53L0X)
static const int XSHUT_VL_PIN    = 25; // Opsional

static const int GPS_RX_PIN      = 34; // D34 <- TX GPS NEO-6M
static const int GPS_TX_PIN      = 13; // D13 -> RX GPS NEO-6M

static const int CAM_RX_PIN      = 16; // RX2 (D16) <- IO14 ESP32-CAM
static const int CAM_TX_PIN      = 17; // TX2 (D17) -> IO13 ESP32-CAM

static const int BUZZER_PIN      = 27; // D27 -> Kaki Panjang (+) Buzzer
static const int BTN_UTAMA_PIN   = 32; // D32 -> Kaki 1 Tombol Breadboard (Kaki 2 ke GND)
static const int BTN_BOOT_PIN    = 0;  // Tombol BOOT bawaan di papan ESP32
static const int PIN_BAT         = 35; // D35 <- Pembagi tegangan baterai
static const int LED_PIN         = 2;

static const int           BATAS_JARAK_VL_CM     = 200;   // < 200 cm (< 2 meter)
static const unsigned long WAKTU_TUNGGU_JATUH_MS = 30000; // 30 detik tidak diangkat -> SOS!
static const unsigned long BATAS_TAHAN_REKAM_MS  = 650;   // Tahan >= 650 ms = Trigger Bicara Pandu AI

// Variabel event tombol dari FreeRTOS task 10ms (bebas blokir sensor I2C)
volatile uint8_t  evPressedSrc     = 0;     // 1=D32, 2=BOOT
volatile uint8_t  evClickRecorded  = 0;     // 1..N klik tercatat
volatile uint8_t  evFinalClicks    = 0;     // Jumlah klik final setelah jeda 550ms
volatile bool     evRecStartFlag   = false;
volatile uint16_t evRecTickDeci    = 0;
volatile bool     evRecTickFlag    = false;
volatile uint16_t evRecStopDeci    = 0;
volatile bool     evRecStopFlag    = false;
bool              btnTaskStarted   = false;

Adafruit_VL53L0X lox = Adafruit_VL53L0X();
TinyGPSPlus gps;
Preferences prefs;

bool    loxOk = false;
bool    mpuOk = false;
uint8_t loxActiveAddr = 0x29;
uint8_t mpuAddr       = 0x68;

double latNow = -2.778900, lngNow = 115.265400;
String gpsSt  = "MENCARI";
uint32_t jmlSatelit = 0;

int   jarakCm = -1, batPct = 95;
float accX = 0, accY = 0, accZ = 0, gyroMag = 0;

int  hitObjek    = 0;
bool adaHalangan = false;

// ======================= STATE DETEKSI JATUH ANTI-AYUNAN + DETEKSI TERBALIK/REBAH =======================
bool  refGyroSiap             = false;
int   kalibrasiAwalTicks      = 0;
float sumKalX = 0, sumKalY = 0, sumKalZ = 0;
float gLPx = 0, gLPy = 0, gLPz = 9.81f;     // Vektor gravitasi terfilter saat ini
float refGx = 0, refGy = 0, refGz = 9.81f;  // Patokan sudut pegang normal (TIDAK ikut geser saat rebah/kebalik!)
float sudutRebahDeg           = 0.0f;       // Sudut kemiringan dari posisi pegang normal (0..180 deg)

bool suspectFall = false, fallCountdown = false, fallLatched = false;
unsigned long impactMs = 0, countMs = 0;
int rebahDiamTicks   = 0;
int tegakStabilTicks = 0;
int pulihCount       = 0;
int lastPrintedCountdownSec = -1;

unsigned long lastGpsCharsCount = 0;
unsigned long lastCamHeardMs    = 0;
bool pernahDengarCam            = false;
uint32_t camBootCount           = 0;

bool buzzerIsOn = false;
int  queuedBeeps = 0;
unsigned long beepOnMs = 75, beepOffMs = 65, lastBeepToggle = 0;
unsigned long lastObstBeepMs = 0, sosSirenUntilMs = 0;

bool sedangMerekamSuara = false;
int  clickCount = 0;

// ======================= STATE EDGE AI (SCIKIT-LEARN RANDOM FOREST 21 POHON) =======================
bool edgeAiAktif   = false;
int  kelasAIRaw    = 0;
int  kelasAI       = 0;   // Kelas stabil (2x prediksi berturut-turut sama)
int  confAI        = 0;   // Keyakinan = persentase suara pohon (0-100%)
int  calonKelasAI  = 0;
int  hitungCalonAI = 0;
int  kelasAITerakhirDiumumkan = -1;
bool safetyNetAktif = false; // true jika laser lihat objek tapi AI bilang AMAN

// Filter Integrator Kuhn 4ms (kebal gangguan noise kawat LAN kupasan & tetap responsif klik cepat 20ms!)
void buttonSamplerTask(void* param) {
  (void)param;
  int8_t integrator = 0;
  const int8_t BATAS_INTEGRATOR = 5; // 5 x 4ms = 20ms mayoritas penuh
  bool stablePressed = false;
  bool holdActive = false;
  uint8_t pendingClicks = 0;
  uint8_t lastSrc = 1;
  unsigned long pressStartMs = 0;
  unsigned long lastReleaseMs = 0;
  unsigned long lastRecTickTaskMs = 0;

  for (;;) {
    unsigned long tNow = millis();
    bool rawD32  = (digitalRead(BTN_UTAMA_PIN) == LOW);
    bool rawBoot = (digitalRead(BTN_BOOT_PIN) == LOW);
    bool rawNow  = (rawD32 || rawBoot);

    if (rawNow) {
      lastSrc = rawD32 ? 1 : 2;
      if (integrator < BATAS_INTEGRATOR) integrator++;
    } else {
      if (integrator > 0) integrator--;
    }

    if (integrator == BATAS_INTEGRATOR && !stablePressed) {
      stablePressed = true;
      pressStartMs = tNow;
      holdActive = false;
      evPressedSrc = lastSrc;
    } else if (integrator == 0 && stablePressed) {
      stablePressed = false;
      if (holdActive) {
        holdActive = false;
        evRecStopDeci = (uint16_t)((tNow - pressStartMs) / 100);
        evRecStopFlag = true;
      } else {
        pendingClicks++;
        lastReleaseMs = tNow;
        evClickRecorded = pendingClicks;
      }
    }

    if (stablePressed && !holdActive && pendingClicks == 0 && (tNow - pressStartMs >= BATAS_TAHAN_REKAM_MS)) {
      holdActive = true;
      lastRecTickTaskMs = tNow;
      evRecStartFlag = true;
    } else if (stablePressed && holdActive && (tNow - lastRecTickTaskMs >= 500)) {
      lastRecTickTaskMs = tNow;
      evRecTickDeci = (uint16_t)((tNow - pressStartMs) / 100);
      evRecTickFlag = true;
    }

    if (!stablePressed && !holdActive && pendingClicks > 0 && (tNow - lastReleaseMs >= 600)) {
      evFinalClicks = pendingClicks;
      pendingClicks = 0;
    }

    vTaskDelay(pdMS_TO_TICKS(4));
  }
}

unsigned long lastSensorMs = 0, lastPrintMs = 0, lastSendMs = 0, lastDiagKabelMs = 0, lastGpsSaveMs = 0;
String logDariCam = "";

void ucapkanSimulasiTws(const String& kalimat) {
  Serial.print(F("  [SUARA PANDU TWS] >> \""));
  Serial.print(kalimat);
  Serial.println(F("\""));
}

float hitungSudut3D(float ax, float ay, float az, float bx, float by, float bz) {
  float na = sqrtf(ax * ax + ay * ay + az * az);
  float nb = sqrtf(bx * bx + by * by + bz * bz);
  if (na < 0.5f || nb < 0.5f) return 0.0f;
  float c = (ax * bx + ay * by + az * bz) / (na * nb);
  if (c > 1.0f) c = 1.0f;
  if (c < -1.0f) c = -1.0f;
  return acosf(c) * 57.29578f;
}

// ======================= DRIVER UNIVERSAL MPU6050 / GY-521 =======================
bool cekI2C(uint8_t addr) {
  Wire.beginTransmission(addr);
  return (Wire.endTransmission() == 0);
}

void tulisRegMpu(uint8_t addr, uint8_t reg, uint8_t val) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  Wire.write(val);
  Wire.endTransmission(true);
}

void scanSemuaAlamatI2C(const char* label) {
  Serial.printf("  [SCAN I2C %s] Alamat aktif di D21(SDA)/D22(SCL): ", label);
  int jumlah = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    if (cekI2C(addr)) {
      Serial.printf("0x%02X ", addr);
      jumlah++;
    }
  }
  if (jumlah == 0) {
    Serial.println(F("(KOSONG! Tidak ada sensor terdeteksi di D21/D22!)"));
  } else {
    Serial.printf("(Total %d sensor)\n", jumlah);
  }
}

bool initMpuUniversal(bool cetakGagal) {
  uint8_t found = 0;
  if (cekI2C(0x68)) found = 0x68;
  else if (cekI2C(0x69)) found = 0x69;

  if (found == 0) {
    if (cetakGagal) {
      scanSemuaAlamatI2C("STARTUP");
      Serial.println(F("  [PERINGATAN KABEL GYRO] Alamat 0x68/0x69 TIDAK ditemukan di bus I2C!"));
    }
    return false;
  }

  mpuAddr = found;
  uint8_t whoAmI = 0xFF;
  Wire.beginTransmission(mpuAddr);
  Wire.write(0x75);
  if (Wire.endTransmission(false) == 0 && Wire.requestFrom(mpuAddr, (uint8_t)1, (uint8_t)true) == 1) {
    whoAmI = Wire.read();
  }

  tulisRegMpu(mpuAddr, 0x6B, 0x00); // Wake up
  delay(15);
  tulisRegMpu(mpuAddr, 0x1A, 0x04); // DLPF = 21 Hz (haluskan getaran ketukan jalan)
  tulisRegMpu(mpuAddr, 0x1C, 0x10); // +-8g (4096 LSB/g)
  tulisRegMpu(mpuAddr, 0x1B, 0x08); // +-500 deg/s (65.5 LSB/deg/s)

  Serial.printf("  [OK] Gyro MPU6050 AKTIF di 0x%02X (Chip ID: 0x%02X) — Mode Filter Ayunan Tunanetra!\n", mpuAddr, whoAmI);
  return true;
}

bool bacaMpuUniversal(float &axOut, float &ayOut, float &azOut, float &gyroMagOut) {
  Wire.beginTransmission(mpuAddr);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(mpuAddr, (uint8_t)14, (uint8_t)true) != 14) return false;

  int16_t rawAx = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rawAy = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rawAz = (int16_t)((Wire.read() << 8) | Wire.read());
  Wire.read(); Wire.read();
  int16_t rawGx = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rawGy = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rawGz = (int16_t)((Wire.read() << 8) | Wire.read());

  axOut = (rawAx / 4096.0f) * 9.80665f;
  ayOut = (rawAy / 4096.0f) * 9.80665f;
  azOut = (rawAz / 4096.0f) * 9.80665f;

  float gx = (rawGx / 65.5f) * 0.01745329f;
  float gy = (rawGy / 65.5f) * 0.01745329f;
  float gz = (rawGz / 65.5f) * 0.01745329f;
  gyroMagOut = sqrtf(gx * gx + gy * gy + gz * gz);
  return true;
}

// ======================= BUZZER NON-BLOCKING =======================
void setBuzzer(bool nyala, int freqHz = 2400) {
  buzzerIsOn = nyala;
  digitalWrite(LED_PIN, nyala ? HIGH : LOW);
#if BUZZER_PASIF
  if (nyala) tone(BUZZER_PIN, freqHz);
  else       noTone(BUZZER_PIN);
#else
  (void)freqHz;
  digitalWrite(BUZZER_PIN, nyala ? HIGH : LOW);
#endif
}

void triggerBeep(int jumlah, unsigned long nyalaMs = 75, unsigned long jedaMs = 65) {
  queuedBeeps = jumlah; beepOnMs = nyalaMs; beepOffMs = jedaMs;
  lastBeepToggle = millis();
  setBuzzer(true, 2500);
}

void updateBuzzer() {
  unsigned long now = millis();

  if (now < sosSirenUntilMs) {
    bool ph = ((now / 170) % 2) == 0;
    if (ph != buzzerIsOn) setBuzzer(ph, ph ? 2800 : 1800);
    return;
  }

  if (fallCountdown) {
    bool ph = ((now / 200) % 2) == 0;
    if (ph != buzzerIsOn) setBuzzer(ph, 2700);
    return;
  }

  if (queuedBeeps > 0) {
    if (buzzerIsOn && (now - lastBeepToggle >= beepOnMs)) {
      setBuzzer(false); lastBeepToggle = now; queuedBeeps--;
    } else if (!buzzerIsOn && queuedBeeps > 0 && (now - lastBeepToggle >= beepOffMs)) {
      setBuzzer(true, 2500); lastBeepToggle = now;
    }
    return;
  }

  if (adaHalangan && jarakCm > 0) {
    // Pola bunyi ditentukan oleh hasil prediksi Edge AI
    unsigned long period = 650;
    if (edgeAiAktif) {
      if (kelasAI == AI_BAHAYA_DEKAT) period = (jarakCm < 40) ? 160 : 300;
    } else {
      if (jarakCm < 50) period = 160;
      else if (jarakCm < 100) period = 350;
    }

    if (!buzzerIsOn && (now - lastObstBeepMs >= period)) {
      setBuzzer(true, 2400);
      lastObstBeepMs = now;
    } else if (buzzerIsOn && (now - lastObstBeepMs >= 70)) {
      setBuzzer(false);
    }
    return;
  }

  if (buzzerIsOn) setBuzzer(false);
}

// ======================= VL53L0X & KOMUNIKASI CAM =======================
int bacaVL53LongRangeCm() {
  if (!loxOk) return -1;
  VL53L0X_RangingMeasurementData_t m;
  lox.rangingTest(&m, false);
  if (m.RangeStatus != 4 && m.RangeMilliMeter >= 20 && m.RangeMilliMeter < 2000) {
    return (int)(m.RangeMilliMeter / 10);
  }
  return -1;
}

int bacaPersenBaterai() {
  long sumMv = 0;
  for (int i = 0; i < 8; i++) sumMv += analogReadMilliVolts(PIN_BAT);
  float mv = sumMv / 8.0f;
  if (mv < 400.0f) return 95;
  float vBat = (mv * 2.0f) / 1000.0f;
  return constrain((int)((vBat - 3.30f) / (4.15f - 3.30f) * 100.0f), 0, 100);
}

void kirimPaketKeCam(const char* mode, const char* statusLabel) {
  char pkt[140];
  snprintf(pkt, sizeof(pkt), "%s,%.6f,%.6f,%s,%d,-1,%d,%s",
           mode, latNow, lngNow, gpsSt.c_str(),
           jarakCm, batPct, statusLabel);
  Serial2.println(pkt);
}

void picuDaruratSos(const char* alasan) {
  sosSirenUntilMs = millis() + 4000;
  Serial.println(F("\n========================================================"));
  Serial.printf("  [DARURAT SOS PANDU (%s) -> DASHBOARD!] Alasan: %s\n", KODE_TONGKAT, alasan);
  Serial.println(F("========================================================"));
  ucapkanSimulasiTws(String("Sinyal darurat SOS Pandu dikirim ke keluarga! Alasan: ") + alasan);
  kirimPaketKeCam("SOS", alasan);
}

void initSensorI2C(bool cetakLengkap) {
  if (!loxOk) {
    pinMode(XSHUT_VL_PIN, OUTPUT);
    digitalWrite(XSHUT_VL_PIN, HIGH);
    delay(20);

    uint8_t candAddr = 0;
    if (cekI2C(0x29)) candAddr = 0x29;
    else if (cekI2C(0x30)) candAddr = 0x30;

    if (candAddr != 0 && lox.begin(candAddr, false, &Wire)) {
      lox.configSensor(Adafruit_VL53L0X::VL53L0X_SENSE_LONG_RANGE);
      lox.setMeasurementTimingBudgetMicroSeconds(45000);
      loxActiveAddr = candAddr;
      loxOk = true;
      Serial.printf("  [OK] Sensor Laser 1x VL53L0X NORMAL di 0x%02X (LONG RANGE 2 METER)!\n", candAddr);
    } else if (cetakLengkap) {
      Serial.println(F("  [PERINGATAN KABEL!] VL53L0X TIDAK DAPAT DAYA/DATA! Cek VIN->3V3, GND, SDA->D21, SCL->D22"));
    }
  }

  if (!mpuOk) {
    mpuOk = initMpuUniversal(cetakLengkap);
  }
}

void cekKesehatanKabelBerkala() {
  unsigned long now = millis();

  if (mpuOk && !cekI2C(mpuAddr)) {
    mpuOk = false; accX = accY = accZ = gyroMag = 0;
    Serial.println(F("[KABEL LEPAS!] Gyro MPU6050 kehilangan daya/koneksi!"));
  }
  if (loxOk && !cekI2C(loxActiveAddr)) {
    loxOk = false; jarakCm = -1;
    Serial.println(F("[KABEL LEPAS!] Sensor VL53L0X kehilangan daya/koneksi!"));
  }

  if (!mpuOk || !loxOk) initSensorI2C(false);

  if (!mpuOk) {
    scanSemuaAlamatI2C("CEK-BERKALA");
    Serial.println(F("[PERINGATAN GYRO] MPU6050 belum ketemu (harus muncul 0x68 atau 0x69 di atas)!"));
  }
  if (!loxOk) Serial.println(F("[PERINGATAN LASER] VL53L0X belum nyambung! Cek VIN->3V3, GND, D21(SDA), D22(SCL)."));

  unsigned long totalGps = gps.charsProcessed();
  if (totalGps == lastGpsCharsCount && now > 6000) {
    Serial.println(F("[PERINGATAN KABEL GPS] 0 data dari GPS! Cek VCC->5V, GND, dan TX GPS->D34."));
  }
  lastGpsCharsCount = totalGps;

  if (now > 9000 && (!pernahDengarCam || (now - lastCamHeardMs > 12000))) {
    Serial.println(F("[DIAGNOSTIK PANDU-CAM] Belum ada detak dari ESP32-CAM selama >12 detik!"));
    Serial.println(F("  -> Cek A (Kode CAM): Sudahkah Pandu_Cam_Firebase_P067.ino di-upload ke ESP32-CAM?"));
    Serial.println(F("  -> Cek B (Urutan Kaki Kiri CAM dari Atas): 1:5V | 2:GND | 3:IO12 | 4:IO13(ke TX2/D17) | 5:IO15(KOSONGKAN!) | 6:IO14(ke RX2/D16)!"));
    Serial.println(F("  -> Cek C (Daya): Pasang Elco 1000uF di 5V-GND CAM, atau nyalakan CAM lewat USB ESP32-CAM-MB (tetap satukan GND)!"));
  }
}

// ======================= SETUP & LOOP =======================
void setup() {
  Serial.begin(115200);
  delay(400);
  Serial.println(F("\n======================================================================"));
  Serial.printf("  TONGKAT TUNANETRA PANDU (%s) — DEVKIT V1 (GYRO ANTI-GOYANG JALAN)\n", KODE_TONGKAT);
  Serial.println(F("======================================================================"));

  pinMode(BTN_UTAMA_PIN, INPUT_PULLUP);
  pinMode(BTN_BOOT_PIN, INPUT_PULLUP);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(LED_PIN, OUTPUT);
  setBuzzer(false);

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_BAT, ADC_11db);

  prefs.begin("pandu", false);
  if (prefs.getBool("has_gps", false)) {
    latNow = prefs.getDouble("lat", -2.778900);
    lngNow = prefs.getDouble("lng", 115.265400);
  }

  Serial1.begin(9600, SERIAL_8N1, GPS_RX_PIN, GPS_TX_PIN);
  Serial2.begin(9600, SERIAL_8N1, CAM_RX_PIN, CAM_TX_PIN);

  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  Wire.setClock(100000);
  Wire.setTimeOut(50);

  Serial.println(F("\n[PEMERIKSAAN AWAL KABEL & DAYA SENSOR PANDU]"));
  if (digitalRead(BTN_UTAMA_PIN) == LOW) {
    Serial.println(F("  [PERINGATAN TOMBOL D32] Pin D32 NYAMBUNG TERUS (LOW) saat start! Cek kaki tombol 4-pin!"));
  }
  initSensorI2C(true);

  Serial.println(F("\n[INFO TOMBOL PANDU (D32 / BOOT)]"));
  Serial.println(F("  - 1x Klik       = Cek Status / Batalkan Alarm Jatuh"));
  Serial.println(F("  - 2x Klik Cepat = Jepret Foto Kamera ke Dashboard Pandu"));
  Serial.println(F("  - 3x Klik Cepat = SOS PAKSA ke Dashboard Pandu"));
  Serial.println(F("  - Tahan >= 1 dtk= Merekam Suara AI"));
  Serial.println(F("  - Ketik 'k' = Kunci sudut pegang | Ketik 'c' = Tes PING kabel ke ESP32-CAM\n"));

  triggerBeep(2, 90, 80);
}

void loop() {
  unsigned long now = millis();

  // 1. Baca GPS & Jumlah Satelit
  while (Serial1.available() > 0) gps.encode((char)Serial1.read());
  jmlSatelit = gps.satellites.value();

  if (gps.location.isValid() && gps.location.age() < 5000) {
    latNow = gps.location.lat();
    lngNow = gps.location.lng();
    gpsSt  = "LIVE";
    if (now - lastGpsSaveMs >= 15000) {
      lastGpsSaveMs = now;
      prefs.putDouble("lat", latNow);
      prefs.putDouble("lng", lngNow);
      prefs.putBool("has_gps", true);
    }
  } else {
    gpsSt = (gps.charsProcessed() > 10) ? "MENCARI_SATELIT" : "CEK_KABEL";
  }

  // 2. Baca laporan & detak dari ESP32-CAM
  while (Serial2.available() > 0) {
    char c = (char)Serial2.read();
    pernahDengarCam = true;
    lastCamHeardMs  = now;
    if (c == '\r') continue;
    if (c == '\n') {
      logDariCam.trim();
      if (logDariCam.length() > 0) {
        if (logDariCam.indexOf("PANDU-CAM BOOT") >= 0) {
          camBootCount++;
          if (camBootCount >= 2) {
            Serial.println(F("[PERINGATAN DAYA CAM!] ESP32-CAM terdeteksi REBOOT berulang! Daya 5V ke CAM kurang arus/drop saat WiFi aktif!"));
          }
        }
        Serial.println(logDariCam);
      }
      logDariCam = "";
    } else if (logDariCam.length() < 190) {
      logDariCam += c;
    }
  }

  // 3. Shortcut Keyboard Serial Monitor
  while (Serial.available() > 0) {
    char cmd = (char)Serial.read();
    if (cmd == 'b' || cmd == 'B') triggerBeep(3, 100, 80);
    else if (cmd == 'f' || cmd == 'F') {
      triggerBeep(1, 70, 50);
      kirimPaketKeCam("SCAN", "MANUAL_SCAN");
    } else if (cmd == 's' || cmd == 'S') picuDaruratSos("MANUAL_SOS");
    else if (cmd == 'a' || cmd == 'A') {
      fallLatched = false; fallCountdown = false; suspectFall = false; sosSirenUntilMs = 0;
      setBuzzer(false); triggerBeep(1, 70, 50);
      kirimPaketKeCam("CLEAR", "AMAN");
    } else if (cmd == 'k' || cmd == 'K') {
      refGx = gLPx; refGy = gLPy; refGz = gLPz;
      suspectFall = false; fallCountdown = false; fallLatched = false;
      rebahDiamTicks = 0; tegakStabilTicks = 0;
      Serial.println(F("[GYRO] Patokan posisi pegang normal Pandu berhasil dikunci ke posisi sekarang (0 derajat)!"));
      triggerBeep(2, 50, 50);
    } else if (cmd == 'c' || cmd == 'C') {
      Serial.println(F("[TES PING KE CAM] Mengirim 'PING' lewat TX2(D17)->IO13... Menunggu balasan PONG di RX2(D16)<-IO14..."));
      Serial2.println("PING");
    }
  }

  // 4. Jalankan task pembaca tombol 10ms sekali (anti-kehilangan klik)
  if (!btnTaskStarted) {
    btnTaskStarted = true;
    xTaskCreate(buttonSamplerTask, "btnTask", 2048, NULL, 2, NULL);
  }
  bool cancelFall = false;

  if (evPressedSrc != 0) {
    uint8_t src = evPressedSrc;
    evPressedSrc = 0;
    Serial.println(src == 1
      ? F("[KONTAK TOMBOL D32] >> Tombol ditekan!")
      : F("[KONTAK TOMBOL BOOT] >> Tombol ditekan!"));
  }

  if (evRecStartFlag) {
    evRecStartFlag = false;
    sedangMerekamSuara = true;
    clickCount = 0;
    triggerBeep(1, 140, 40);
    Serial2.println("VOICE");
    Serial.println(F("\n========================================================"));
    Serial.println(F("  [TAHAN TOMBOL >= 650 ms: KIRIM SINYAL 'VOICE' KE PANDU AI!]"));
    Serial.println(F("========================================================"));
    ucapkanSimulasiTws("Beep! Silakan bicara ke asisten suara Pandu...");
  }

  if (evRecTickFlag) {
    evRecTickFlag = false;
    float durDetik = evRecTickDeci / 10.0f;
    Serial.printf("  [REC *] Tombol ditahan... (%.1f detik)\n", durDetik);
  }

  if (evRecStopFlag) {
    evRecStopFlag = false;
    sedangMerekamSuara = false;
    float totalDetik = evRecStopDeci / 10.0f;
    Serial.printf("  [LEPAS TOMBOL] Total tahan: %.1f detik (AI mendengarkan dari HP)\n", totalDetik);
    Serial.println(F("========================================================\n"));
  }

  if (evClickRecorded != 0) {
    uint8_t k = evClickRecorded;
    evClickRecorded = 0;
    Serial.printf("  -> Klik ke-%d tercatat...\n", k);
  }

  if (evFinalClicks != 0) {
    clickCount = evFinalClicks;
    evFinalClicks = 0;
  }

  if (clickCount > 0) {
    int n = clickCount;
    clickCount = 0;

    if (n == 1) {
      Serial.println(F("\n--------------------------------------------------------"));
      Serial.println(F("  [AKSI 1x KLIK] CEK STATUS PANDU / BATALKAN ALARM"));
      Serial.println(F("--------------------------------------------------------"));
      triggerBeep(1, 60, 50);
      if (fallCountdown || fallLatched || now < sosSirenUntilMs) {
        cancelFall = true;
        suspectFall = false;
        rebahDiamTicks = 0;
        sosSirenUntilMs = 0;
        // Jika dibatalkan saat tongkat masih rebah, tahan alarm (fallLatched) sampai nanti tongkat diberdirikan lagi
        fallLatched = (sudutRebahDeg >= 35.0f);
        ucapkanSimulasiTws("Alarm darurat dibatalkan. Kondisi aman.");
        kirimPaketKeCam("CLEAR", "BATALKAN_ALARM");
      } else {
        String j = (jarakCm > 0) ? (String(jarakCm) + " cm") : "aman (>200 cm)";
        ucapkanSimulasiTws(String("Pandu ") + KODE_TONGKAT + " aktif. Baterai " + String(batPct) +
                           " persen, jarak objek " + j + ", satelit GPS " + String(jmlSatelit) + ".");
        kirimPaketKeCam("EVT", "STATUS_1X");
      }
    } else if (n == 2) {
      Serial.println(F("\n========================================================"));
      Serial.println(F("  [AKSI 2x KLIK] JEPRET FOTO KAMERA -> DASHBOARD PANDU!"));
      Serial.println(F("========================================================"));
      triggerBeep(2, 65, 65);
      ucapkanSimulasiTws("Jepret! Mengambil foto di depan dan mengirim ke dashboard Pandu.");
      kirimPaketKeCam("SCAN", "SCAN_2X_FOTO");
    } else if (n >= 3) {
      Serial.println(F("\n========================================================"));
      Serial.println(F("  [AKSI 3x KLIK] MENGIRIM SOS PAKSA KE DASHBOARD PANDU!"));
      Serial.println(F("========================================================"));
      picuDaruratSos("SOS_PAKSA_3X_KLIK");
    }
  }

  // 5. Baca Sensor 1x VL53L0X & Gyro Anti-Ayunan tiap 120 ms
  if (now - lastSensorMs >= 120) {
    lastSensorMs = now;
    bool prevHalangan = adaHalangan;

    jarakCm = bacaVL53LongRangeCm();
    if (jarakCm > 0 && jarakCm < BATAS_JARAK_VL_CM) {
      if (hitObjek < 10) hitObjek++;
    } else {
      hitObjek = 0;
    }

    if (mpuOk && bacaMpuUniversal(accX, accY, accZ, gyroMag)) {
      float totalAcc = sqrtf(accX * accX + accY * accY + accZ * accZ);

      // 1. Kalibrasi patokan posisi awal saat dinyalakan (rata-rata 5 sampel tenang pertama)
      if (!refGyroSiap) {
        if (totalAcc > 6.5f && totalAcc < 13.5f && gyroMag < 1.5f) {
          sumKalX += accX; sumKalY += accY; sumKalZ += accZ;
          kalibrasiAwalTicks++;
          if (kalibrasiAwalTicks >= 5) {
            refGx = gLPx = sumKalX / 5.0f;
            refGy = gLPy = sumKalY / 5.0f;
            refGz = gLPz = sumKalZ / 5.0f;
            refGyroSiap = true;
            Serial.println(F("  [GYRO SIAP] Patokan posisi normal terkunci! (Ayun meraba jalan = Aman | Rebah/Terbalik >= 48 deg = Alarm Jatuh)"));
          }
        }
      } else {
        gLPx = 0.70f * gLPx + 0.30f * accX;
        gLPy = 0.70f * gLPy + 0.30f * accY;
        gLPz = 0.70f * gLPz + 0.30f * accZ;
      }

      if (refGyroSiap) {
        sudutRebahDeg = hitungSudut3D(gLPx, gLPy, gLPz, refGx, refGy, refGz);

        // PENTING: Hanya koreksi halus jika masih dekat posisi pegang (<22 deg)!
        // DILARANG menggeser patokan saat tongkat miring/rebah/terbalik supaya posisi jatuh tidak dianggap normal!
        if (!suspectFall && !fallCountdown && !fallLatched &&
            sudutRebahDeg < 22.0f && fabsf(totalAcc - 9.81f) < 1.5f && gyroMag < 1.0f) {
          refGx = 0.98f * refGx + 0.02f * gLPx;
          refGy = 0.98f * refGy + 0.02f * gLPy;
          refGz = 0.98f * refGz + 0.02f * gLPz;
          sudutRebahDeg = hitungSudut3D(gLPx, gLPy, gLPz, refGx, refGy, refGz);
        }

        // ===== EDGE AI INFERENCE: Random Forest 21 pohon dijalankan LANGSUNG di chip ESP32 =====
        float jarakFitur = (jarakCm > 0) ? (float)jarakCm : 250.0f; // 250 = tidak ada objek (sama seperti saat rekam dataset)
        kelasAIRaw = prediksiEdgeAIPandu(jarakFitur, accX, accY, accZ, totalAcc, gyroMag, sudutRebahDeg, &confAI);
        if (kelasAIRaw == calonKelasAI) {
          if (hitungCalonAI < 10) hitungCalonAI++;
        } else {
          calonKelasAI = kelasAIRaw;
          hitungCalonAI = 1;
        }
        if (hitungCalonAI >= 2) kelasAI = calonKelasAI;
        edgeAiAktif = true;

        // Keputusan halangan dari AI
        adaHalangan = (kelasAI == AI_WASPADA_JAUH || kelasAI == AI_BAHAYA_DEKAT) && (jarakCm > 0);

        // Safety net: laser konsisten lihat objek < 2 m tapi AI bilang AMAN -> tetap peringatkan
        safetyNetAktif = (kelasAI == AI_AMAN && hitObjek >= 3 && jarakCm > 0 && jarakCm < BATAS_JARAK_VL_CM);
        if (safetyNetAktif) adaHalangan = true;

        // Buka kunci fallLatched otomatis begitu tongkat diangkat kembali ke posisi normal (<30 deg)
        if (fallLatched) {
          if (sudutRebahDeg < 30.0f) {
            pulihCount++;
            if (pulihCount >= 4) {
              fallLatched = false;
              pulihCount = 0;
              Serial.println(F("[GYRO] Tongkat sudah berdiri normal kembali — deteksi jatuh aktif lagi."));
            }
          } else {
            pulihCount = 0;
          }
        }

        // TAHAP 1: Deteksi guncangan/bantingan kuat & terus perpanjang timer selama goyangan ekstrem belum berhenti!
        bool adaGuncanganKuat = (totalAcc < 4.2f || totalAcc > 20.5f || gyroMag > 4.8f);
        if (!fallCountdown && !fallLatched && adaGuncanganKuat) {
          if (!suspectFall) {
            suspectFall = true;
            Serial.println(F("[GYRO] Guncangan ekstrem/benturan terdeteksi -> Menunggu gerakan berhenti untuk cek posisi akhir..."));
          }
          impactMs = now; // Terus perbarui selama tangan/tongkat masih terguncang hebat!
          rebahDiamTicks = 0;
          tegakStabilTicks = 0;
        }

        // TAHAP 2: Evaluasi posisi akhir (Rebah >= 48 deg atau Terbalik >= 105 deg & berhenti diayun)
        if (!fallCountdown && !fallLatched) {
          bool posisiTerbalik = (sudutRebahDeg >= 105.0f);
          bool posisiRebah    = (sudutRebahDeg >= 48.0f);
          bool tidakDiayun    = (gyroMag < 0.90f && fabsf(totalAcc - 9.81f) < 2.6f);

          // Edge AI harus setuju TERJATUH, aturan fisik sudut + diam jadi pengaman ganda
          bool aiSetujuJatuh = (kelasAI == AI_TERJATUH);
          if (aiSetujuJatuh && ((posisiTerbalik && gyroMag < 1.6f) || (posisiRebah && tidakDiayun))) {
            rebahDiamTicks++;
            tegakStabilTicks = 0;
          } else {
            if (rebahDiamTicks > 0) rebahDiamTicks--;
            if (sudutRebahDeg < 38.0f && gyroMag < 2.5f) {
              tegakStabilTicks++;
            } else {
              tegakStabilTicks = 0;
            }
          }

          // Picu Alarm Jatuh 30 Detik jika bertahan rebah/terbalik (~1.7 dtk pasca guncangan, atau ~2.2 dtk rebah diam)
          int targetTicks = suspectFall ? 14 : 18;
          if (rebahDiamTicks >= targetTicks) {
            suspectFall = false;
            rebahDiamTicks = 0;
            fallCountdown = true;
            countMs = now;
            pulihCount = 0;
            lastPrintedCountdownSec = -1;
            Serial.printf("\n[GYRO: TONGKAT PANDU JATUH!] Posisi %s (Sudut %.0f deg dari posisi normal)! Buzzer 30 DETIK -> SOS!\n",
                          posisiTerbalik ? "TERBALIK" : "REBAH", sudutRebahDeg);
            Serial.printf("  [EDGE AI] Random Forest memprediksi TERJATUH (keyakinan %d%%)\n", confAI);
            ucapkanSimulasiTws("Tongkat terjatuh! Angkat tongkat kembali atau klik tombol satu kali dalam tiga puluh detik untuk membatalkan SOS.");
          } else if (suspectFall && (now - impactMs > 1800) &&
                     (tegakStabilTicks >= 8 || (now - impactMs > 4000 && sudutRebahDeg < 45.0f))) {
            suspectFall = false;
            tegakStabilTicks = 0;
            Serial.printf("[GYRO AMAN] Guncangan berhenti & posisi tongkat kembali normal (Sudut %.0f deg < 48 deg) -> Diabaikan.\n",
                          sudutRebahDeg);
          }
        }

        // TAHAP 3: Hitung Mundur 30 Detik -> Auto-Batal jika dikembalikan ke posisi pegang (<30 deg), atau Kirim SOS!
        if (fallCountdown) {
          unsigned long elapsed = now - countMs;
          int sisa = 30 - (int)(elapsed / 1000);
          if (sisa >= 0 && sisa != lastPrintedCountdownSec && (sisa % 5 == 0 || sisa <= 5)) {
            lastPrintedCountdownSec = sisa;
            Serial.printf("  [HITUNG MUNDUR JATUH] %d detik lagi sebelum kirim SOS ke Dashboard Pandu...\n", sisa);
          }

          if (sudutRebahDeg < 30.0f) {
            pulihCount++;
          } else {
            pulihCount = 0;
          }

          if (cancelFall || pulihCount >= 4) {
            fallCountdown = false;
            pulihCount = 0;
            rebahDiamTicks = 0;
            setBuzzer(false);
            triggerBeep(2, 60, 60);
            Serial.println(F("[GYRO: AMAN] Tongkat kembali ke posisi normal sebelum 30 detik. SOS dibatalkan!"));
            ucapkanSimulasiTws("Tongkat kembali ke posisi normal, panggilan darurat dibatalkan.");
          } else if (elapsed >= WAKTU_TUNGGU_JATUH_MS) {
            fallCountdown = false;
            fallLatched = true;
            picuDaruratSos("TERJATUH_30_DETIK");
          }
        }
      }
    }

    // Fallback aturan jarak biasa jika MPU belum siap (AI butuh 7 fitur lengkap)
    if (!mpuOk || !refGyroSiap) edgeAiAktif = false;
    if (!edgeAiAktif) adaHalangan = (hitObjek >= 2);

    if (adaHalangan && !prevHalangan) {
      if (edgeAiAktif && !safetyNetAktif) {
        ucapkanSimulasiTws(String(kelasAI == AI_BAHAYA_DEKAT ? "Awas, bahaya dekat " : "Waspada, objek ") +
                           String(jarakCm) + " sentimeter.");
      } else {
        ucapkanSimulasiTws("Waspada, objek terdeteksi jarak " + String(jarakCm) + " sentimeter.");
      }
    }

    if (edgeAiAktif && kelasAI != kelasAITerakhirDiumumkan) {
      kelasAITerakhirDiumumkan = kelasAI;
      Serial.printf("[EDGE AI] Prediksi -> %s (keyakinan %d%%) | jarak:%d cm sudut:%.0f deg%s\n",
                    labelKelasEdgeAI(kelasAI), confAI, jarakCm, sudutRebahDeg,
                    safetyNetAktif ? " [SAFETY NET LASER]" : "");
    }
  } else if (cancelFall && fallCountdown) {
    fallCountdown = false;
    pulihCount = 0;
    setBuzzer(false);
    triggerBeep(2, 60, 60);
    Serial.println(F("[TOMBOL] Hitung mundur jatuh 30 detik dibatalkan!"));
  }

  // 6. Cetak Status Live tiap 2 detik
  if (now - lastPrintMs >= 2000) {
    lastPrintMs = now;
    Serial.printf("[PANDU %s] VL:%4d cm | Gyro(G:%.1f rad/s Sudut:%.0f deg) | AI:%s %d%% | Bat:%d%% | GPS:%s (Sat:%lu | %.5f,%.5f)\n",
                  KODE_TONGKAT, jarakCm, gyroMag, sudutRebahDeg,
                  edgeAiAktif ? labelKelasEdgeAI(kelasAI) : "OFF", edgeAiAktif ? confAI : 0,
                  batPct, gpsSt.c_str(), (unsigned long)jmlSatelit, latNow, lngNow);
  }

  if (now - lastDiagKabelMs >= 5000) {
    lastDiagKabelMs = now;
    cekKesehatanKabelBerkala();
  }

  if (now - lastSendMs >= 3500) {
    lastSendMs = now;
    batPct = bacaPersenBaterai();
    char stLabel[40];
    if (fallLatched || fallCountdown) {
      snprintf(stLabel, sizeof(stLabel), "AI_TERJATUH_%d", confAI);
    } else if (edgeAiAktif) {
      // REBAH dipakai (bukan TERJATUH) supaya dashboard tidak alarm sebelum verifikasi jatuh selesai
      const char* lbl = (kelasAI == AI_TERJATUH) ? "REBAH" : labelKelasEdgeAI(kelasAI);
      if (safetyNetAktif) lbl = "WASPADA_JAUH";
      snprintf(stLabel, sizeof(stLabel), "AI_%s_%d", lbl, confAI);
    } else if (adaHalangan && jarakCm < 80) {
      snprintf(stLabel, sizeof(stLabel), "BAHAYA_DEKAT");
    } else if (adaHalangan) {
      snprintf(stLabel, sizeof(stLabel), "WASPADA_JAUH");
    } else {
      snprintf(stLabel, sizeof(stLabel), "AMAN");
    }
    kirimPaketKeCam("TEL", stLabel);
  }

  updateBuzzer();
}
