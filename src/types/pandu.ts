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
  tujuan_lat?: number;
  tujuan_lng?: number;
  jarak_tujuan_m?: number;
  foto?: string;
  foto_ts?: number;
  battery?: number;
  last_seen?: number;
  updated_at?: number;
  uptime_ms?: number;
  aksi_tombol?: string;
  aksi_ts?: number;
  aksi_seq?: number;
  prediksi_ai?: string;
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

export interface DirectionStep {
  instruction: string;
  distanceM: number;
  distLabel: string;
  location?: Coords;
}

export interface RouteAlternativeSummary {
  rank: number;
  label: string;
  distanceM: number;
  distLabel: string;
  durationMin: number;
  turnCount: number;
  majorRoadCount: number;
  safetyScore: number;
  safetyLabel: string;
  safetyReason: string;
  geometry: [number, number][];
  isWinner: boolean;
}

export interface RouteRecommendation {
  rank: number;
  placeName: string;
  address: string;
  destCoords: Coords;
  distanceM: number;
  distLabel: string;
  durationMin: number;
  durationLabel: string;
  steps: number;
  safetyScore: number;
  safetyLabel: string;
  safetyReason?: string;
  turnCount?: number;
  majorRoadCount?: number;
  geometry?: [number, number][];
  alternatives?: RouteAlternativeSummary[];
  firstStepText: string;
  directions: DirectionStep[];
}

export interface RouteDashboardSync {
  placeName: string;
  destCoords: Coords;
  winnerGeometry: [number, number][];
  alternativeGeometries: [number, number][][];
  winnerScore: number;
  winnerReason: string;
  alternatives: RouteAlternativeSummary[];
  updatedAt: number;
}

export type ConversationRole = "user" | "assistant";

export interface ConversationMessage {
  role: ConversationRole;
  text: string;
}

export type PanduAction = "vision" | "route" | "chat" | "converse";

export type PanduIntentType =
  | "find_place"
  | "select_recommendation"
  | "ask_recommendation_detail"
  | "start_favorite"
  | "go_home"
  | "save_favorite"
  | "vision"
  | "nav_status"
  | "cancel_nav"
  | "device_status"
  | "sos"
  | "chitchat";

export interface FavoritePlaceSummary {
  id: string;
  name: string;
  category: string;
  address: string;
  coords: Coords;
}

export interface PanduAiResponse {
  ok: boolean;
  actionType?:
    | "speak"
    | "recommend"
    | "start_nav"
    | "cancel_nav"
    | "vision"
    | "save_favorite"
    | "sos";
  intent?: PanduIntentType;
  found?: boolean;
  text: string;
  recommendations?: RouteRecommendation[];
  selectedRecommendation?: RouteRecommendation;
  favoriteName?: string;
  usedGemini?: boolean;
  modelUsed?: string;
  error?: string;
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

export function getRouteDashboardFirebaseUrl(stickCode: string): string {
  const base = FIREBASE_BASE_URL.replace(/\/+$/, "");
  const cleanCode = (stickCode || DEFAULT_STICK_CODE).trim().toUpperCase();
  return `${base}/rute_dashboard/${encodeURIComponent(cleanCode)}.json`;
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

const EDGE_AI_LABEL_MAP: Record<EdgeAiClass, string> = {
  AMAN: "Jalur Aman",
  WASPADA_JAUH: "Waspada Hambatan Jauh",
  BAHAYA_DEKAT: "Bahaya Hambatan Dekat",
  TERJATUH: "Terdeteksi Terjatuh",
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
    return {
      kelas: data.edge_ai_kelas,
      label: data.edge_ai_label || EDGE_AI_LABEL_MAP[data.edge_ai_kelas],
      confidence:
        typeof data.edge_ai_conf === "number"
          ? Math.min(100, Math.max(0, Math.round(data.edge_ai_conf)))
          : 94,
      jarakDepanCm: jarakDepan,
      jarakBawahCm: jarakBawah,
    };
  }

  const rawPred = (data?.prediksi_ai || "").trim().toUpperCase();
  const predMatch = rawPred.match(
    /^AI_(AMAN|WASPADA_JAUH|BAHAYA_DEKAT|TERJATUH|REBAH)_(\d{1,3})$/
  );
  if (predMatch) {
    const token = predMatch[1];
    const conf = Math.min(100, Math.max(0, Number(predMatch[2])));
    const isRebah = token === "REBAH";
    const kelas: EdgeAiClass = isRebah ? "TERJATUH" : (token as EdgeAiClass);
    return {
      kelas,
      label: isRebah ? "Tongkat Miring / Rebah" : EDGE_AI_LABEL_MAP[kelas],
      confidence: conf,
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

  if (data?.status_bahaya === true || (jarakDepan !== null && jarakDepan > 0 && jarakDepan <= 60)) {
    return {
      kelas: "BAHAYA_DEKAT",
      label: "Bahaya Hambatan Dekat",
      confidence: 93,
      jarakDepanCm: jarakDepan,
      jarakBawahCm: jarakBawah,
    };
  }

  if (jarakDepan !== null && jarakDepan > 0 && jarakDepan <= 130) {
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
