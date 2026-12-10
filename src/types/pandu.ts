export type TabId =
  | "beranda"
  | "kamera"
  | "rute"
  | "riwayat"
  | "detail-rekap"
  | "sos"
  | "pengaturan"
  | "reset-password";

export type AuthView = "login" | "register" | "forgot";

export type AccountMode = "keluarga" | "pengguna";

export type MapProvider = "osm" | "carto" | "mapbox" | "stadia" | "custom";

export type ConnectionState = "idle" | "online" | "waiting" | "error";

export type EdgeAiClass =
  | "AMAN"
  | "WASPADA_JAUH"
  | "BAHAYA_DEKAT"
  | "TERJATUH";

export interface EdgeAiPrediction {
  kelas: EdgeAiClass;
  label: string;
  confidence: number;
  jarakDepanCm: number | null;
  jarakBawahCm: number | null;
}

export interface UserAccount {
  fullName: string;
  email: string;
  password: string;
  stickUserName: string;
  deviceName: string;
  stickCode: string;
  homeAddress?: string;
  accountMode?: AccountMode;
  avatarUrl?: string;
}

export interface Coords {
  lat: number;
  lng: number;
}

export interface FirebaseStickData {
  latitude?: number;
  longitude?: number;
  jarak_cm?: number;
  jarak_bawah_cm?: number;
  status_bahaya?: boolean;
  sos_aktif?: boolean;
  objek_sekitar?: string;
  tujuan?: string;
  foto?: string;
  battery?: number;
  last_seen?: number;
  updated_at?: number;
  uptime_ms?: number;
  aksi_tombol?: string;
  aksi_ts?: number;
  edge_ai_kelas?: string;
  edge_ai_conf?: number;
  edge_ai_label?: string;
  jatuh?: boolean;
}

export interface RouteInfo {
  placeName: string;
  destCoords: Coords;
  distanceM: number;
  durationSec: number;
  mode: "walking" | "driving";
  geometry: [number, number][];
}

export interface TripRekap {
  title: string;
  dateStr: string;
  jarak: string;
  durasi: string;
  langkah: string;
}

export interface ToastItem {
  id: number;
  msg: string;
  type: "info" | "success" | "danger";
}

export const DEFAULT_STICK_CODE = "P-067";

export const STICK_CODE_REGEX = /^P-\d{3}$/;

export function isValidStickCode(code: string): boolean {
  return STICK_CODE_REGEX.test(code.trim().toUpperCase());
}

export const FIREBASE_BASE_URL =
  "https://pandu-server-default-rtdb.asia-southeast1.firebasedatabase.app";

export function getStickFirebaseUrl(stickCode: string): string {
  const base = FIREBASE_BASE_URL.replace(/\/+$/, "");
  const cleanCode = (stickCode || DEFAULT_STICK_CODE).trim().toUpperCase();
  return `${base}/tongkat/${encodeURIComponent(cleanCode)}.json`;
}

export interface StickOwnerRecord {
  email: string;
  fullName: string;
  claimedAt: string;
}

export function getStickOwnerFirebaseUrl(stickCode: string): string {
  const base = FIREBASE_BASE_URL.replace(/\/+$/, "");
  const cleanCode = (stickCode || "").trim().toUpperCase();
  return `${base}/stick_owners/${encodeURIComponent(cleanCode)}.json`;
}

export function getUserFirebaseKey(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "_");
}

export function getUserFirebaseUrl(email: string): string {
  const base = FIREBASE_BASE_URL.replace(/\/+$/, "");
  return `${base}/users/${getUserFirebaseKey(email)}.json`;
}

export const DEFAULT_COORDS: Coords = {
  lat: -6.8905,
  lng: 107.6105,
};

export function deriveEdgeAiPrediction(
  data: FirebaseStickData | null | undefined
): EdgeAiPrediction {
  const jarakDepan =
    typeof data?.jarak_cm === "number" ? data.jarak_cm : null;
  const jarakBawah =
    typeof data?.jarak_bawah_cm === "number" ? data.jarak_bawah_cm : null;

  if (
    data?.edge_ai_kelas === "AMAN" ||
    data?.edge_ai_kelas === "WASPADA_JAUH" ||
    data?.edge_ai_kelas === "BAHAYA_DEKAT" ||
    data?.edge_ai_kelas === "TERJATUH"
  ) {
    const labelMap: Record<EdgeAiClass, string> = {
      AMAN: "Jalur Aman",
      WASPADA_JAUH: "Waspada Hambatan Jauh",
      BAHAYA_DEKAT: "Bahaya Hambatan Dekat",
      TERJATUH: "Terdeteksi Terjatuh",
    };
    return {
      kelas: data.edge_ai_kelas,
      label: data.edge_ai_label || labelMap[data.edge_ai_kelas],
      confidence:
        typeof data.edge_ai_conf === "number"
          ? Math.min(100, Math.max(0, Math.round(data.edge_ai_conf)))
          : 94,
      jarakDepanCm: jarakDepan,
      jarakBawahCm: jarakBawah,
    };
  }

  if (data?.jatuh === true || data?.sos_aktif === true) {
    return {
      kelas: "TERJATUH",
      label: "Terdeteksi Terjatuh / Darurat",
      confidence: 96,
      jarakDepanCm: jarakDepan,
      jarakBawahCm: jarakBawah,
    };
  }

  if (data?.status_bahaya === true || (jarakDepan !== null && jarakDepan <= 60)) {
    return {
      kelas: "BAHAYA_DEKAT",
      label: "Bahaya Hambatan Dekat",
      confidence: 93,
      jarakDepanCm: jarakDepan,
      jarakBawahCm: jarakBawah,
    };
  }

  if (jarakDepan !== null && jarakDepan <= 130) {
    return {
      kelas: "WASPADA_JAUH",
      label: "Waspada Hambatan Jauh",
      confidence: 89,
      jarakDepanCm: jarakDepan,
      jarakBawahCm: jarakBawah,
    };
  }

  return {
    kelas: "AMAN",
    label: "Jalur Aman",
    confidence: 95,
    jarakDepanCm: jarakDepan,
    jarakBawahCm: jarakBawah,
  };
}
