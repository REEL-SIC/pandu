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

export type MapProvider = "osm" | "carto" | "mapbox" | "stadia" | "custom";

export type ConnectionState = "idle" | "online" | "waiting" | "error";

export interface UserAccount {
  fullName: string;
  email: string;
  password: string;
  stickUserName: string;
  deviceName: string;
  stickCode: string;
}

export interface Coords {
  lat: number;
  lng: number;
}

export interface FirebaseStickData {
  latitude?: number;
  longitude?: number;
  jarak_cm?: number;
  status_bahaya?: boolean;
  sos_aktif?: boolean;
  objek_sekitar?: string;
  foto?: string;
  battery?: number;
}

export interface RouteInfo {
  placeName: string;
  distanceM: number;
  minutes: number;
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

export const DEFAULT_FIREBASE_URL =
  "https://reel-teman-jalan-default-rtdb.asia-southeast1.firebasedatabase.app/tongkat.json";

export const DEFAULT_COORDS: Coords = {
  lat: -6.8905,
  lng: 107.6105,
};
