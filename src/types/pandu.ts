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
  status_bahaya?: boolean;
  sos_aktif?: boolean;
  objek_sekitar?: string;
  tujuan?: string;
  foto?: string;
  battery?: number;
  last_seen?: number;
  updated_at?: number;
  uptime_ms?: number;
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

export const FIREBASE_BASE_URL =
  "https://pandu-server-default-rtdb.asia-southeast1.firebasedatabase.app";

export function getStickFirebaseUrl(stickCode: string): string {
  const base = FIREBASE_BASE_URL.replace(/\/+$/, "");
  const cleanCode = (stickCode || "TJ-024").trim().toUpperCase();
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
