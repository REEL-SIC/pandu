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
#pragma once
#include <Arduino.h>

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
