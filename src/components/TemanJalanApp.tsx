"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import AuthScreen from "./AuthScreen";
import SettingsView from "./SettingsView";
import {
  DEFAULT_COORDS,
  getStickFirebaseUrl,
  type ConnectionState,
  type Coords,
  type FirebaseStickData,
  type RouteInfo,
  type TabId,
  type ToastItem,
  type TripRekap,
  type UserAccount,
} from "@/types/teman-jalan";

interface PlaceSuggestion {
  placeId: string;
  name: string;
  detail: string;
  lat: number;
  lng: number;
}

function haversineMeters(a: Coords, b: Coords): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}

function formatDuration(seconds: number, mode: "walking" | "driving"): string {
  const totalMin = Math.max(1, Math.round(seconds / 60));
  const suffix = mode === "walking" ? " jalan kaki" : "";
  if (totalMin < 60) return `±${totalMin} menit${suffix}`;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0
    ? `±${hours} jam ${mins} menit${suffix}`
    : `±${hours} jam${suffix}`;
}

const LeafletMap = dynamic(() => import("./LeafletMap"), { ssr: false });

const ACCOUNTS_KEY = "tj_accounts_v1";
const SESSION_KEY = "tj_session_v1";

const NAV_ITEMS: { id: TabId; label: string; icon: string }[] = [
  { id: "beranda", label: "Beranda", icon: "fa-house" },
  { id: "kamera", label: "Kamera", icon: "fa-video" },
  { id: "rute", label: "Rute", icon: "fa-route" },
  { id: "riwayat", label: "Riwayat", icon: "fa-clock-rotate-left" },
];

export default function TemanJalanApp() {
  // Auth & Theme state
  const [hydrated, setHydrated] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [darkMode, setDarkMode] = useState(false);

  // Navigation & Settings popover
  const [activeTab, setActiveTab] = useState<TabId>("beranda");
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);

  // In-app Reset Password (3 steps — real Gmail OTP API)
  const [resetStep, setResetStep] = useState<1 | 2 | 3>(1);
  const [resetToken, setResetToken] = useState("");
  const [resetCodeInput, setResetCodeInput] = useState("");
  const [resetNewPw, setResetNewPw] = useState("");
  const [resetConfirmPw, setResetConfirmPw] = useState("");
  const [resetError, setResetError] = useState("");
  const [resetInfo, setResetInfo] = useState("");
  const [resetSending, setResetSending] = useState(false);
  const [resetVerifying, setResetVerifying] = useState(false);

  // Live ESP32 & Firebase state (dynamic per stickCode)
  const firebaseUrl = getStickFirebaseUrl(currentUser?.stickCode || "TJ-024");
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("idle");
  const [gpsActive, setGpsActive] = useState(false);
  const [coords, setCoords] = useState<Coords>(DEFAULT_COORDS);
  const [trail, setTrail] = useState<[number, number][]>([
    [DEFAULT_COORDS.lat, DEFAULT_COORDS.lng],
  ]);
  const [jarakCm, setJarakCm] = useState<number | null>(null);
  const [statusBahaya, setStatusBahaya] = useState(false);
  const [sosActive, setSosActive] = useState(false);
  const [sosTime, setSosTime] = useState("09.41 WIB");
  const [objekSekitar, setObjekSekitar] = useState("Menunggu data sensor...");
  const [battery, setBattery] = useState<number | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [addressMain, setAddressMain] = useState("Lokasi belum tersedia");
  const [addressSub, setAddressSub] = useState(
    "Menunggu sinyal GPS dari perangkat"
  );
  const [lastUpdatedSec, setLastUpdatedSec] = useState<number | null>(null);

  // UI Helpers
  const [recenterTrigger, setRecenterTrigger] = useState(0);
  const [cameraTime, setCameraTime] = useState("--:--:--");
  const [cameraRefreshing, setCameraRefreshing] = useState(false);
  const [routeSearch, setRouteSearch] = useState("");
  const [routeSearching, setRouteSearching] = useState(false);
  const [routeError, setRouteError] = useState("");
  const [routeSuggestions, setRouteSuggestions] = useState<PlaceSuggestion[]>(
    []
  );
  const [activeRoute, setActiveRoute] = useState<RouteInfo | null>(null);
  const [tripHistory, setTripHistory] = useState<TripRekap[]>([]);
  const [selectedRekap, setSelectedRekap] = useState<TripRekap | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const lastGeocodeRef = useRef<{ lat: number; lng: number }>({
    lat: 0,
    lng: 0,
  });
  const prevSosRef = useRef(false);
  const lastUpdateTimeRef = useRef<number>(Date.now());
  const toastIdRef = useRef(0);
  const skipNextSuggestRef = useRef(false);

  const showToast = useCallback(
    (msg: string, type: ToastItem["type"] = "info") => {
      const id = ++toastIdRef.current;
      setToasts((prev) => [...prev, { id, msg, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3500);
    },
    []
  );

  // Hydrate theme and saved session on mount
  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem("tj_theme");
      if (savedTheme === "dark") {
        setDarkMode(true);
      }

      const rawSession =
        localStorage.getItem(SESSION_KEY) ||
        sessionStorage.getItem(SESSION_KEY);
      if (rawSession) {
        const parsed = JSON.parse(rawSession) as Partial<UserAccount>;
        if (parsed && parsed.email) {
          const cleanStickName = (parsed.stickUserName || "Budi").replace(
            /^Tongkat\s+/i,
            ""
          );
          setCurrentUser({
            fullName: parsed.fullName || "Keluarga",
            email: parsed.email,
            password: parsed.password || "",
            stickUserName: cleanStickName,
            deviceName: cleanStickName,
            stickCode: parsed.stickCode || "TJ-024",
          });
        }
      }
    } catch {
      // ignore
    }
    setHydrated(true);
  }, []);

  // Sync dark class on <html>
  useEffect(() => {
    const html = document.documentElement;
    if (darkMode) {
      html.classList.add("dark");
      html.classList.remove("light");
    } else {
      html.classList.remove("dark");
      html.classList.add("light");
    }
    try {
      localStorage.setItem("tj_theme", darkMode ? "dark" : "light");
    } catch {
      // ignore
    }
  }, [darkMode]);

  // Camera clock & relative seconds counter (only updates lastUpdatedSec when connected)
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setCameraTime(now.toTimeString().split(" ")[0]);
      if (gpsActive) {
        const diffSec = Math.max(
          1,
          Math.floor((Date.now() - lastUpdateTimeRef.current) / 1000)
        );
        setLastUpdatedSec(diffSec);
      }
    };
    updateClock();
    const id = setInterval(updateClock, 1000);
    return () => clearInterval(id);
  }, [gpsActive]);

  // Reverse geocode via Nominatim (OSM)
  const reverseGeocode = useCallback(async (lat: number, lng: number) => {
    const last = lastGeocodeRef.current;
    if (
      Math.abs(lat - last.lat) < 0.0005 &&
      Math.abs(lng - last.lng) < 0.0005
    ) {
      return;
    }
    lastGeocodeRef.current = { lat, lng };
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`
      );
      if (!res.ok) return;
      const data = await res.json();
      if (data?.address) {
        const road =
          data.address.road ||
          data.address.pedestrian ||
          data.address.suburb ||
          "Area Sekitar";
        const suburb =
          data.address.suburb ||
          data.address.village ||
          data.address.city_district ||
          "";
        const city =
          data.address.city || data.address.town || data.address.county || "";
        setAddressMain(road);
        setAddressSub([suburb, city].filter(Boolean).join(", ") || "Indonesia");
      }
    } catch {
      // ignore network error
    }
  }, []);

  // Apply Firebase data from real ESP32
  const applyFirebaseData = useCallback(
    (data: FirebaseStickData) => {
      lastUpdateTimeRef.current = Date.now();
      setLastUpdatedSec(2);

      if (
        typeof data.latitude === "number" &&
        typeof data.longitude === "number" &&
        !Number.isNaN(data.latitude) &&
        !Number.isNaN(data.longitude)
      ) {
        const newLat = data.latitude;
        const newLng = data.longitude;
        setGpsActive(true);
        setCoords({ lat: newLat, lng: newLng });
        setTrail((prev) => {
          const last = prev[prev.length - 1];
          if (
            !last ||
            Math.abs(last[0] - newLat) > 0.00001 ||
            Math.abs(last[1] - newLng) > 0.00001
          ) {
            return [...prev, [newLat, newLng] as [number, number]].slice(-150);
          }
          return prev;
        });
        reverseGeocode(newLat, newLng);
      }

      if (typeof data.jarak_cm === "number") {
        setJarakCm(data.jarak_cm);
      }
      if (typeof data.status_bahaya === "boolean") {
        setStatusBahaya(data.status_bahaya);
      }
      if (typeof data.objek_sekitar === "string" && data.objek_sekitar) {
        setObjekSekitar(data.objek_sekitar);
      }
      if (typeof data.battery === "number") {
        setBattery(data.battery);
      }
      if (typeof data.foto === "string" && data.foto.length > 20) {
        setFotoUrl(data.foto);
      }

      const isSos = data.sos_aktif === true;
      setSosActive(isSos);
      if (isSos && !prevSosRef.current) {
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, "0");
        const mm = String(now.getMinutes()).padStart(2, "0");
        setSosTime(`${hh}.${mm} WIB`);
        showToast("DARURAT! Pengguna tongkat menekan tombol SOS!", "danger");
      }
      prevSosRef.current = isSos;
    },
    [reverseGeocode, showToast]
  );

  // Live Firebase Polling (every 2 seconds when logged in)
  useEffect(() => {
    if (!currentUser) return;
    let active = true;

    const poll = async () => {
      try {
        const res = await fetch(firebaseUrl, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as FirebaseStickData | null;
        if (!active) return;

        if (!data || typeof data !== "object") {
          setConnectionState("waiting");
          setGpsActive(false);
          return;
        }
        setConnectionState("online");
        applyFirebaseData(data);
      } catch {
        if (!active) return;
        setConnectionState("error");
        setGpsActive(false);
      }
    };

    poll();
    const id = setInterval(poll, 2000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [currentUser, firebaseUrl, applyFirebaseData]);

  function persistAccount(updated: UserAccount) {
    try {
      const raw = localStorage.getItem(ACCOUNTS_KEY);
      const list: UserAccount[] = raw ? JSON.parse(raw) : [];
      const nextList = list.map((acc) =>
        acc.email.toLowerCase() === currentUser?.email.toLowerCase()
          ? updated
          : acc
      );
      if (
        !nextList.some(
          (acc) => acc.email.toLowerCase() === updated.email.toLowerCase()
        )
      ) {
        nextList.push(updated);
      }
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(nextList));

      if (localStorage.getItem(SESSION_KEY)) {
        localStorage.setItem(SESSION_KEY, JSON.stringify(updated));
      } else {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(updated));
      }
    } catch {
      // ignore
    }
  }

  function handleLoginSuccess(account: UserAccount, rememberMe: boolean) {
    setCurrentUser(account);
    setActiveTab("beranda");
    setSettingsMenuOpen(false);
    try {
      if (rememberMe) {
        localStorage.setItem(SESSION_KEY, JSON.stringify(account));
        sessionStorage.removeItem(SESSION_KEY);
      } else {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(account));
        localStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // ignore
    }
  }

  function handleSignOut() {
    setSettingsMenuOpen(false);
    setCurrentUser(null);
    setActiveTab("beranda");
    try {
      localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
  }

  function handleSaveSettings(updated: UserAccount) {
    setCurrentUser(updated);
    persistAccount(updated);
    showToast("Perubahan profil berhasil disimpan", "success");
    setActiveTab("beranda");
  }

  function openInAppResetPassword() {
    setResetStep(1);
    setResetToken("");
    setResetCodeInput("");
    setResetNewPw("");
    setResetConfirmPw("");
    setResetError("");
    setResetInfo("");
    setActiveTab("reset-password");
  }

  async function handleInAppSendCode(e: React.FormEvent) {
    e.preventDefault();
    setResetError("");
    setResetInfo("");
    if (!currentUser?.email) return;

    setResetSending(true);
    try {
      const res = await fetch("/api/send-reset-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: currentUser.email }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.token) {
        setResetError(
          data.error || "Gagal mengirim kode verifikasi ke Gmail Anda."
        );
        return;
      }
      setResetToken(data.token);
      setResetStep(2);
      setResetInfo(
        `Kode verifikasi 6 digit telah dikirim ke ${currentUser.email}.`
      );
    } catch {
      setResetError("Terjadi kesalahan jaringan saat mengirim kode verifikasi.");
    } finally {
      setResetSending(false);
    }
  }

  async function handleInAppVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    setResetError("");
    if (!currentUser?.email) return;

    const code = resetCodeInput.trim();
    if (code.length !== 6) {
      setResetError("Masukkan 6 digit kode verifikasi dari Gmail Anda.");
      return;
    }

    setResetVerifying(true);
    try {
      const res = await fetch("/api/verify-reset-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: currentUser.email,
          code,
          token: resetToken,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setResetError(data.error || "Kode verifikasi 6 digit tidak sesuai.");
        return;
      }
      setResetInfo("");
      setResetStep(3);
    } catch {
      setResetError("Terjadi kesalahan saat memverifikasi kode.");
    } finally {
      setResetVerifying(false);
    }
  }

  function handleInAppSavePassword(e: React.FormEvent) {
    e.preventDefault();
    setResetError("");
    if (resetNewPw.length < 8) {
      setResetError("Password baru minimal 8 karakter.");
      return;
    }
    if (resetNewPw !== resetConfirmPw) {
      setResetError("Konfirmasi password baru tidak cocok.");
      return;
    }
    if (!currentUser) return;
    const updated: UserAccount = { ...currentUser, password: resetNewPw };
    setCurrentUser(updated);
    persistAccount(updated);
    showToast("Password baru berhasil disimpan", "success");
    setActiveTab("pengaturan");
  }

  async function handleResolveSos() {
    setSosActive(false);
    prevSosRef.current = false;
    try {
      await fetch(firebaseUrl, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sos_aktif: false }),
      });
    } catch {
      // ignore
    }
    showToast("Status darurat telah ditandai selesai.", "success");
    setActiveTab("beranda");
  }

  function handleCallStickUser() {
    const targetName = currentUser?.stickUserName || "Pak Budi";
    showToast(`Memulai panggilan suara ke ${targetName}...`, "info");
  }

  function handleRefreshCamera() {
    setCameraRefreshing(true);
    setTimeout(() => {
      setCameraRefreshing(false);
      showToast("Foto terbaru dari ESP32-CAM diperbarui", "success");
    }, 600);
  }

  // Live autocomplete search for Rute (debounced, like Google Maps)
  useEffect(() => {
    if (activeTab !== "rute") return;
    if (skipNextSuggestRef.current) {
      skipNextSuggestRef.current = false;
      return;
    }
    const q = routeSearch.trim();
    if (q.length < 3) {
      setRouteSuggestions([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const delta = 0.25;
        const viewbox = `${coords.lng - delta},${coords.lat + delta},${coords.lng + delta},${coords.lat - delta}`;
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&countrycodes=id&viewbox=${viewbox}&q=${encodeURIComponent(q)}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as Array<{
          place_id: number;
          lat: string;
          lon: string;
          name?: string;
          display_name: string;
          address?: {
            road?: string;
            suburb?: string;
            village?: string;
            city_district?: string;
            municipality?: string;
            city?: string;
            town?: string;
            county?: string;
            state?: string;
          };
        }>;
        const list: PlaceSuggestion[] = data.map((item) => {
          const parts = item.display_name.split(",").map((s) => s.trim());
          const mainName = item.name || parts[0] || q;
          const a = item.address;
          const regionParts = [
            a?.road && a.road !== mainName ? a.road : "",
            a?.village || a?.suburb || a?.city_district || a?.municipality || "",
            a?.city || a?.town || a?.county || "",
            a?.state || "",
          ].filter(Boolean);
          const detail =
            regionParts.length > 0
              ? Array.from(new Set(regionParts)).join(", ")
              : parts.slice(1, 5).join(", ");
          return {
            placeId: String(item.place_id),
            name: mainName,
            detail,
            lat: parseFloat(item.lat),
            lng: parseFloat(item.lon),
          };
        });
        setRouteSuggestions(list);
      } catch {
        // ignore abort or transient network error
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [routeSearch, activeTab, coords.lat, coords.lng]);

  async function calculateRouteToPlace(place: PlaceSuggestion) {
    setRouteSearching(true);
    setRouteError("");
    setRouteSuggestions([]);
    skipNextSuggestRef.current = true;
    setRouteSearch(place.name);

    try {
      const dest: Coords = { lat: place.lat, lng: place.lng };
      const labelName = place.detail
        ? `${place.name} — ${place.detail.split(",").slice(0, 2).join(",").trim()}`
        : place.name;
      const straightM = haversineMeters(coords, dest);
      const travelMode: "walking" | "driving" =
        straightM >= 3000 ? "driving" : "walking";
      const osrmProfile = travelMode === "walking" ? "foot" : "driving";

      let distanceM = straightM;
      let durationSec =
        travelMode === "walking" ? straightM / 1.25 : straightM / 13.8;
      let geometry: [number, number][] = [
        [coords.lat, coords.lng],
        [dest.lat, dest.lng],
      ];

      try {
        const osrmRes = await fetch(
          `https://router.project-osrm.org/route/v1/${osrmProfile}/${coords.lng},${coords.lat};${dest.lng},${dest.lat}?overview=full&geometries=geojson`
        );
        if (osrmRes.ok) {
          const osrmData = (await osrmRes.json()) as {
            routes?: Array<{
              distance: number;
              duration: number;
              geometry?: { coordinates?: [number, number][] };
            }>;
          };
          const best = osrmData.routes?.[0];
          if (best) {
            distanceM = best.distance;
            durationSec =
              travelMode === "walking"
                ? Math.max(60, Math.round(best.distance / 1.25))
                : best.duration;
            if (best.geometry?.coordinates?.length) {
              const roadCoords: [number, number][] =
                best.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
              // Snap start and end precisely to user pin and destination pin (no floating gap)
              geometry = [
                [coords.lat, coords.lng],
                ...roadCoords,
                [dest.lat, dest.lng],
              ];
            }
          }
        }
      } catch {
        // Fallback to Haversine distance & straight polyline
      }

      setActiveRoute({
        placeName: labelName,
        destCoords: dest,
        distanceM,
        durationSec,
        mode: travelMode,
        geometry,
      });
      showToast(`Rute ke ${place.name} berhasil dihitung`, "success");
    } catch {
      setRouteError("Gagal menghitung rute. Periksa koneksi internet Anda.");
    } finally {
      setRouteSearching(false);
    }
  }

  async function handleSearchRoute() {
    const q = routeSearch.trim();
    if (!q) return;

    setRouteSearching(true);
    setRouteError("");

    try {
      const delta = 0.25;
      const viewbox = `${coords.lng - delta},${coords.lat + delta},${coords.lng + delta},${coords.lat - delta}`;
      const geoRes = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&countrycodes=id&viewbox=${viewbox}&q=${encodeURIComponent(q)}`
      );
      if (!geoRes.ok) throw new Error("Gagal mencari lokasi");
      const geoData = (await geoRes.json()) as Array<{
        place_id: number;
        lat: string;
        lon: string;
        name?: string;
        display_name: string;
        address?: {
          road?: string;
          suburb?: string;
          village?: string;
          city_district?: string;
          municipality?: string;
          city?: string;
          town?: string;
          county?: string;
          state?: string;
        };
      }>;

      if (!geoData || geoData.length === 0) {
        setRouteSuggestions([]);
        setRouteError(
          `Lokasi "${q}" tidak ditemukan. Coba ketik nama tempat, kecamatan, atau kota yang lebih jelas.`
        );
        return;
      }

      const list: PlaceSuggestion[] = geoData.map((item) => {
        const parts = item.display_name.split(",").map((s) => s.trim());
        const mainName = item.name || parts[0] || q;
        const a = item.address;
        const regionParts = [
          a?.road && a.road !== mainName ? a.road : "",
          a?.village || a?.suburb || a?.city_district || a?.municipality || "",
          a?.city || a?.town || a?.county || "",
          a?.state || "",
        ].filter(Boolean);
        const detail =
          regionParts.length > 0
            ? Array.from(new Set(regionParts)).join(", ")
            : parts.slice(1, 5).join(", ");
        return {
          placeId: String(item.place_id),
          name: mainName,
          detail,
          lat: parseFloat(item.lat),
          lng: parseFloat(item.lon),
        };
      });

      if (list.length === 1) {
        await calculateRouteToPlace(list[0]);
      } else {
        setRouteSuggestions(list);
      }
    } catch {
      setRouteError("Gagal mencari lokasi. Periksa koneksi internet Anda.");
    } finally {
      setRouteSearching(false);
    }
  }

  // Load saved trip history per stickCode
  useEffect(() => {
    if (!currentUser?.stickCode) return;
    try {
      const key = `tj_history_${currentUser.stickCode.toUpperCase()}`;
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as TripRekap[];
        if (Array.isArray(parsed)) {
          setTripHistory(parsed);
          return;
        }
      }
      setTripHistory([]);
    } catch {
      setTripHistory([]);
    }
  }, [currentUser?.stickCode]);

  async function handleSendRouteToStick() {
    if (!activeRoute) return;
    try {
      await fetch(firebaseUrl, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tujuan: activeRoute.placeName,
          tujuan_lat: activeRoute.destCoords.lat,
          tujuan_lng: activeRoute.destCoords.lng,
          jarak_tujuan_m: Math.round(activeRoute.distanceM),
        }),
      });
    } catch {
      // ignore
    }

    const now = new Date();
    const dateStr = now.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    const newTrip: TripRekap = {
      title: `Menuju ${activeRoute.placeName}`,
      dateStr,
      jarak: formatDistance(activeRoute.distanceM),
      durasi: formatDuration(activeRoute.durationSec, activeRoute.mode).replace(
        /^±/,
        ""
      ),
      langkah: `${Math.max(1, Math.round(activeRoute.distanceM / 0.72)).toLocaleString("id-ID")}`,
    };
    setTripHistory((prev) => {
      const next = [newTrip, ...prev].slice(0, 30);
      if (currentUser?.stickCode) {
        try {
          localStorage.setItem(
            `tj_history_${currentUser.stickCode.toUpperCase()}`,
            JSON.stringify(next)
          );
        } catch {
          // ignore
        }
      }
      return next;
    });

    showToast(
      `Panduan suara ke ${activeRoute.placeName} dikirim ke tongkat`,
      "success"
    );
  }

  function handleOpenRekap(rekap: TripRekap) {
    setSelectedRekap(rekap);
    setActiveTab("detail-rekap");
  }

  if (!hydrated) {
    return <div className="min-h-screen bg-white dark:bg-[#050608]" />;
  }

  // Startup Authentication Gate
  if (!currentUser) {
    return (
      <AuthScreen
        darkMode={darkMode}
        coords={coords}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  const firstName = currentUser.fullName.split(" ")[0] || "Keluarga";
  const stickUserName = (currentUser.stickUserName || "Budi").replace(
    /^Tongkat\s+/i,
    ""
  );
  const stickCode = currentUser.stickCode || "TJ-024";
  const deviceName = stickUserName;
  const isOnline = connectionState === "online";
  const stickStatusText = isOnline ? "Terhubung" : "Tidak terhubung";

  // Dedicated Reset Password Page (from Profil akun)
  if (activeTab === "reset-password") {
    return (
      <div className="min-h-screen flex flex-col bg-white dark:bg-[#050608] text-[#1b2028] dark:text-[#f4f4f5]">
        <header className="w-full px-5 sm:px-8 lg:px-10 h-16 flex items-center bg-white dark:bg-[#12161d] border-b border-transparent dark:border-[#1f2630]">
          <div className="flex items-center gap-2.5 text-sm">
            <span className="font-extrabold text-xl tracking-tight text-[#1b2028] dark:text-white">
              temanjalan
            </span>
            <span className="text-slate-300 dark:text-slate-600">/</span>
            <span className="text-[#5b616e] dark:text-slate-400 text-xs sm:text-sm">
              Pengaturan akun
            </span>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-5 py-10">
          <div className="w-full max-w-[420px] space-y-5">
            <div className="flex items-center gap-2 text-[11px] font-semibold">
              <span
                className={`px-2.5 py-1 rounded-md ${
                  resetStep === 1
                    ? "bg-[#e7dec8] text-[#1b2028]"
                    : "text-[#5b616e] dark:text-slate-400"
                }`}
              >
                01 Gmail
              </span>
              <span
                className={`px-2.5 py-1 rounded-md ${
                  resetStep === 2
                    ? "bg-[#e7dec8] text-[#1b2028]"
                    : "text-[#5b616e] dark:text-slate-400"
                }`}
              >
                02 Verifikasi
              </span>
              <span
                className={`px-2.5 py-1 rounded-md ${
                  resetStep === 3
                    ? "bg-[#e7dec8] text-[#1b2028]"
                    : "text-[#5b616e] dark:text-slate-400"
                }`}
              >
                03 Password baru
              </span>
            </div>

            {resetError && (
              <div className="p-3.5 rounded-xl bg-[#f3efe4] dark:bg-[#252c37] border border-[#dcd1b6] dark:border-[#343e4d] text-xs font-medium text-[#991b1b] dark:text-red-300">
                {resetError}
              </div>
            )}

            {resetInfo && (
              <div className="p-3.5 rounded-xl bg-[#f3efe4] dark:bg-[#252c37] border border-[#e8e2d2] dark:border-[#343e4d] text-xs font-semibold text-[#1b2028] dark:text-[#e7dec8]">
                {resetInfo}
              </div>
            )}

            {resetStep === 1 && (
              <form onSubmit={handleInAppSendCode} className="space-y-4">
                <div>
                  <h1 className="text-3xl font-extrabold text-[#1b2028] dark:text-white">
                    Reset password Anda
                  </h1>
                  <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-1.5">
                    Kirim kode verifikasi ke Gmail yang terhubung dengan akun
                    Anda.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Gmail akun Anda
                  </label>
                  <div className="relative">
                    <i className="far fa-envelope absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                    <input
                      type="email"
                      value={currentUser.email}
                      readOnly
                      className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={resetSending}
                  className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] disabled:opacity-60 dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm cursor-pointer"
                >
                  {resetSending ? "Mengirim kode..." : "Kirim kode"}
                </button>

                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setActiveTab("pengaturan")}
                    className="text-xs font-bold text-[#1b2028] dark:text-white underline cursor-pointer"
                  >
                    Kembali ke Pengaturan
                  </button>
                </div>
              </form>
            )}

            {resetStep === 2 && (
              <form onSubmit={handleInAppVerifyCode} className="space-y-4">
                <div>
                  <h1 className="text-3xl font-extrabold text-[#1b2028] dark:text-white">
                    Masukkan kode verifikasi
                  </h1>
                  <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-1.5">
                    Cek kotak masuk Gmail Anda, lalu masukkan 6 digit kode
                    verifikasi yang dikirim.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Kode verifikasi
                  </label>
                  <input
                    type="text"
                    value={resetCodeInput}
                    onChange={(e) => setResetCodeInput(e.target.value)}
                    placeholder="Masukkan 6 digit kode"
                    maxLength={6}
                    className="w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={resetVerifying}
                  className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] disabled:opacity-60 dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm cursor-pointer"
                >
                  {resetVerifying ? "Memverifikasi..." : "Verifikasi kode"}
                </button>

                <div className="flex items-center justify-between text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setActiveTab("pengaturan")}
                    className="underline cursor-pointer"
                  >
                    Kembali ke Pengaturan
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetStep(1)}
                    className="underline cursor-pointer"
                  >
                    Kirim ulang kode
                  </button>
                </div>
              </form>
            )}

            {resetStep === 3 && (
              <form onSubmit={handleInAppSavePassword} className="space-y-4">
                <div>
                  <h1 className="text-3xl font-extrabold text-[#1b2028] dark:text-white">
                    Buat password baru
                  </h1>
                  <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-1.5">
                    Kode Gmail sudah terverifikasi. Buat password baru untuk
                    akun Anda.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Password baru
                  </label>
                  <input
                    type="password"
                    value={resetNewPw}
                    onChange={(e) => setResetNewPw(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Konfirmasi password baru
                  </label>
                  <input
                    type="password"
                    value={resetConfirmPw}
                    onChange={(e) => setResetConfirmPw(e.target.value)}
                    placeholder="Ulangi password baru"
                    className="w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm cursor-pointer"
                >
                  Simpan password baru
                </button>

                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setActiveTab("pengaturan")}
                    className="text-xs font-bold underline cursor-pointer"
                  >
                    Kembali ke Pengaturan
                  </button>
                </div>
              </form>
            )}
          </div>
        </main>

        <footer className="w-full px-5 sm:px-8 lg:px-10 py-5 flex items-center justify-between text-xs text-[#5b616e] dark:text-slate-500">
          <span>© 2026 TemanJalan</span>
          <span>Privasi · Bantuan</span>
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#050608] text-[#1b2028] dark:text-[#f4f4f5] transition-colors">
      {/* Top Horizontal Navbar */}
      <header className="sticky top-0 z-30 h-16 bg-white dark:bg-[#12161d] border-b border-transparent dark:border-[#1f2630] px-4 sm:px-6 lg:px-8">
        <div className="max-w-[1200px] mx-auto h-full flex items-center justify-between relative">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => {
                setActiveTab("beranda");
                setSettingsMenuOpen(false);
              }}
              className="font-extrabold text-xl tracking-tight text-[#1b2028] dark:text-white cursor-pointer"
            >
              temanjalan
            </button>

            <nav className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const isActive =
                  activeTab === item.id ||
                  (item.id === "riwayat" && activeTab === "detail-rekap");
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setSettingsMenuOpen(false);
                    }}
                    className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? "bg-[#1b2028] text-white dark:bg-[#2b3340] dark:text-white"
                        : "text-[#5b616e] dark:text-slate-400 hover:text-[#1b2028] dark:hover:text-white"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Gear Icon Button */}
          <button
            type="button"
            onClick={() => setSettingsMenuOpen((v) => !v)}
            aria-label="Menu pengaturan"
            className="w-10 h-10 rounded-xl bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] text-[#1b2028] dark:text-slate-200 hover:bg-[#e7dec8] dark:hover:bg-[#252c37] flex items-center justify-center transition-colors cursor-pointer"
          >
            <i className="fas fa-gear text-sm" />
          </button>

          {/* Settings Dropdown Menu (Menu pengaturan from ui.zip) */}
          {settingsMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setSettingsMenuOpen(false)}
              />
              <div className="absolute right-0 top-14 z-50 w-[calc(100vw-2rem)] max-w-72 bg-white dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl shadow-xl p-4 space-y-3">
                {/* Header */}
                <div className="flex items-center justify-between pb-3 border-b border-[#ece7da] dark:border-[#2a323e]">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#f3efe4] dark:bg-[#2b3340] flex items-center justify-center text-[#1b2028] dark:text-slate-200 shrink-0">
                      <i className="far fa-user text-sm" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] text-[#5b616e] dark:text-slate-400">
                        Pengaturan
                      </p>
                      <p className="text-sm font-extrabold text-[#1b2028] dark:text-white truncate">
                        {currentUser.fullName}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettingsMenuOpen(false)}
                    aria-label="Tutup menu"
                    className="w-8 h-8 rounded-lg bg-[#f3efe4] dark:bg-[#2b3340] text-[#1b2028] dark:text-slate-200 flex items-center justify-center cursor-pointer"
                  >
                    <i className="fas fa-xmark text-xs" />
                  </button>
                </div>

                {/* Items */}
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("pengaturan");
                      setSettingsMenuOpen(false);
                    }}
                    className="w-full px-2.5 py-2.5 rounded-xl hover:bg-[#f3efe4] dark:hover:bg-[#252c37] flex items-center gap-3 text-sm font-medium text-[#1b2028] dark:text-white transition-colors cursor-pointer"
                  >
                    <i className="far fa-user w-4 text-center text-sm" />
                    <span>Profil</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDarkMode((d) => !d)}
                    className="w-full px-2.5 py-2.5 rounded-xl hover:bg-[#f3efe4] dark:hover:bg-[#252c37] flex items-center justify-between text-sm font-medium text-[#1b2028] dark:text-white transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-3">
                      <i
                        className={`far ${darkMode ? "fa-moon" : "fa-sun"} w-4 text-center text-sm`}
                      />
                      <span>Ganti tampilan</span>
                    </span>
                    <span className="text-xs font-bold text-[#1b2028] dark:text-slate-200">
                      {darkMode ? "Gelap" : "Terang"}
                    </span>
                  </button>
                </div>

                {/* Sign out */}
                <div className="pt-2 border-t border-[#ece7da] dark:border-[#2a323e]">
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="w-full px-2.5 py-2 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/30 text-left text-sm font-bold text-[#991b1b] dark:text-red-400 transition-colors cursor-pointer"
                  >
                    Sign out
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 md:pb-10">
        {/* ================= BERANDA ================= */}
        {activeTab === "beranda" && (
          <div className="space-y-5">
            {/* Greeting */}
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#1b2028] dark:text-white">
                Tetap dekat, dari jauh.
              </h1>
              <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-1">
                Halo, {firstName}. Pantau perjalanan {stickUserName} di satu
                tempat.
              </p>
            </div>

            {/* SOS Alert Banner — ONLY rendered when ESP32 sends sos_aktif === true */}
            {sosActive && (
              <div className="rounded-2xl bg-[#e7dec8] border border-[#dcd1b6] p-4 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[#1b2028]">
                <div className="flex items-start sm:items-center gap-3">
                  <i className="fas fa-triangle-exclamation text-[#1b2028] text-base mt-0.5 sm:mt-0" />
                  <div>
                    <p className="font-bold text-sm text-[#1b2028]">
                      {stickUserName} meminta bantuan
                    </p>
                    <p className="text-xs text-[#4e535e] mt-0.5">
                      {sosTime} • Segera periksa kondisi pengguna.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("sos")}
                  className="w-full sm:w-auto px-5 h-10 rounded-xl bg-[#1b2028] hover:bg-[#11151b] text-white font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>Lihat &amp; tanggapi</span>
                </button>
              </div>
            )}

            {/* Desktop 3 KPI Cards */}
            <div className="hidden md:grid md:grid-cols-3 gap-4">
              <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-5 flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-[#1b2028] dark:bg-[#e7dec8] flex items-center justify-center text-white dark:text-[#1b2028] shrink-0">
                  <i className="fas fa-qrcode text-sm" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#5b616e] dark:text-slate-400">
                    Status tongkat
                  </p>
                  <p className="text-xl font-extrabold text-[#1b2028] dark:text-white leading-tight mt-0.5">
                    {stickStatusText}
                  </p>
                  <p className="text-[11px] text-[#5b616e] dark:text-slate-400 truncate mt-0.5">
                    {isOnline
                      ? `${stickCode} · ${deviceName}`
                      : `${stickCode} · Menunggu perangkat`}
                  </p>
                </div>
              </div>

              <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-5 flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-[#1b2028] dark:bg-[#e7dec8] flex items-center justify-center text-white dark:text-[#1b2028] shrink-0">
                  <i className="fas fa-battery-three-quarters text-sm" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#5b616e] dark:text-slate-400">
                    Baterai perangkat
                  </p>
                  <p className="text-xl font-extrabold text-[#1b2028] dark:text-white leading-tight mt-0.5">
                    {isOnline && battery !== null ? `${battery}%` : "--"}
                  </p>
                  <p className="text-[11px] text-[#5b616e] dark:text-slate-400 truncate mt-0.5">
                    {isOnline && battery !== null
                      ? battery >= 25
                        ? "Daya cukup untuk perjalanan"
                        : "Baterai lemah, segera isi daya"
                      : "Menunggu data perangkat"}
                  </p>
                </div>
              </div>

              <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-5 flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-[#1b2028] dark:bg-[#e7dec8] flex items-center justify-center text-white dark:text-[#1b2028] shrink-0">
                  <i className="fas fa-location-dot text-sm" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#5b616e] dark:text-slate-400">
                    Akurasi lokasi
                  </p>
                  <p className="text-xl font-extrabold text-[#1b2028] dark:text-white leading-tight mt-0.5">
                    {gpsActive ? "±5 meter" : "--"}
                  </p>
                  <p className="text-[11px] text-[#5b616e] dark:text-slate-400 truncate mt-0.5">
                    {gpsActive && lastUpdatedSec !== null
                      ? `GPS aktif · Diperbarui ${lastUpdatedSec} detik lalu`
                      : "GPS tidak aktif · Belum ada data"}
                  </p>
                </div>
              </div>
            </div>

            {/* Mobile KPI Cards */}
            <div className="md:hidden space-y-3">
              <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4 flex items-center justify-between">
                <div>
                  <p className="font-bold text-sm text-[#1b2028] dark:text-white">
                    {deviceName}
                  </p>
                  <p className="text-xs text-[#5b616e] dark:text-slate-400 mt-0.5">
                    {stickCode} · {stickStatusText}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                    isOnline
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-red-600 dark:text-red-400"
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isOnline ? "bg-emerald-500" : "bg-red-500"
                    }`}
                  />
                  {isOnline ? "Online" : "Offline"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4">
                  <p className="text-[11px] text-[#5b616e] dark:text-slate-400">
                    Baterai perangkat
                  </p>
                  <p className="text-2xl font-extrabold text-[#1b2028] dark:text-white mt-1">
                    {isOnline && battery !== null ? `${battery}%` : "--"}
                  </p>
                  <p className="text-[11px] text-[#5b616e] dark:text-slate-400 mt-1">
                    {isOnline && battery !== null
                      ? battery >= 25
                        ? "Daya cukup untuk perjalanan"
                        : "Baterai lemah"
                      : "Menunggu data perangkat"}
                  </p>
                </div>

                <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4">
                  <p className="text-[11px] text-[#5b616e] dark:text-slate-400">
                    Akurasi lokasi
                  </p>
                  <p className="text-2xl font-extrabold text-[#1b2028] dark:text-white mt-1">
                    {gpsActive ? "±5 meter" : "--"}
                  </p>
                  <p className="text-[11px] text-[#5b616e] dark:text-slate-400 mt-1">
                    {gpsActive && lastUpdatedSec !== null
                      ? `GPS aktif · ${lastUpdatedSec} detik lalu`
                      : "GPS tidak aktif"}
                  </p>
                </div>
              </div>
            </div>

            {/* Main 2-Column Section: Map + Device Panel */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* Left Map Card */}
              <div className="lg:col-span-8 bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-base font-bold text-[#1b2028] dark:text-white">
                    Lokasi {stickUserName}
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                      gpsActive
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-red-600 dark:text-red-400"
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        gpsActive ? "bg-emerald-500" : "bg-red-500"
                      }`}
                    />
                    {gpsActive ? "GPS aktif" : "GPS tidak aktif"}
                  </span>
                </div>

                <div className="relative rounded-xl overflow-hidden border border-[#e0d9c8] dark:border-[#2a323e]">
                  <LeafletMap
                    mode="beranda"
                    coords={coords}
                    trail={trail}
                    sosActive={sosActive}
                    darkMode={darkMode}
                    visible={activeTab === "beranda"}
                    recenterTrigger={recenterTrigger}
                    label={stickUserName}
                  />

                  <button
                    type="button"
                    onClick={() => setRecenterTrigger((n) => n + 1)}
                    className="hidden sm:inline-flex items-center gap-1.5 absolute bottom-3 left-3 z-[20] bg-white/95 dark:bg-[#2b3340]/95 text-[#1b2028] dark:text-slate-200 px-3 py-1.5 rounded-lg text-[11px] font-semibold shadow-sm border border-[#e8e2d2] dark:border-[#394354] cursor-pointer"
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        gpsActive ? "bg-emerald-500" : "bg-red-500"
                      }`}
                    />
                    <span>
                      {gpsActive
                        ? "GPS aktif • akurasi ±5 m"
                        : "GPS tidak aktif"}
                    </span>
                  </button>
                </div>

                <div className="flex items-center justify-between mt-3.5 gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <i className="fas fa-location-dot text-[#1b2028] dark:text-[#e7dec8] text-sm shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1b2028] dark:text-white truncate">
                        {addressMain}
                      </p>
                      <p className="text-xs text-[#5b616e] dark:text-slate-400 truncate">
                        {addressSub}
                      </p>
                    </div>
                  </div>
                  <span className="hidden sm:inline text-[11px] text-[#5b616e] dark:text-slate-400 shrink-0">
                    OpenStreetMap
                  </span>
                </div>
              </div>

              {/* Right Device Card (Desktop) */}
              <div className="hidden lg:flex lg:col-span-4 bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] text-[#1b2028] dark:text-white rounded-2xl p-6 flex-col justify-between">
                <div>
                  <div className="flex items-center gap-3 pb-5 border-b border-[#e2dbc9] dark:border-[#2a323e]">
                    <div className="w-10 h-10 rounded-xl bg-[#e7dec8] dark:bg-[#2b3340] flex items-center justify-center shrink-0">
                      <i className="fas fa-qrcode text-sm text-[#1b2028] dark:text-[#e7dec8]" />
                    </div>
                    <div>
                      <p className="font-bold text-sm text-[#1b2028] dark:text-white">
                        {deviceName}
                      </p>
                      <p className="text-xs text-[#5b616e] dark:text-slate-400">
                        {stickCode} · {isOnline ? "Online" : "Offline"}
                      </p>
                    </div>
                  </div>

                  <div className="py-5 space-y-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-xs text-[#5b616e] dark:text-slate-400">
                          Kondisi saat ini
                        </p>
                        <p className="text-2xl font-extrabold text-[#1b2028] dark:text-white mt-1">
                          {!isOnline
                            ? "Tidak diketahui"
                            : statusBahaya
                              ? "Hambatan dekat"
                              : "Aman"}
                        </p>
                        <p className="text-xs text-[#5b616e] dark:text-slate-400 mt-1">
                          {!isOnline
                            ? "Perangkat belum terhubung"
                            : jarakCm !== null
                              ? `Jarak sensor depan · ${jarakCm} cm`
                              : "Sensor aktif memantau"}
                        </p>
                      </div>
                      <i className="fas fa-shield-halved text-[#5b616e] dark:text-slate-400 text-lg mt-1" />
                    </div>

                    <p className="text-xs text-[#5b616e] dark:text-slate-400 pt-1">
                      {gpsActive
                        ? "Lokasi GPS aktif terpantau"
                        : "Status zona tidak diketahui"}
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={handleCallStickUser}
                    className="w-full h-11 rounded-xl bg-[#1b2028] hover:bg-[#11151b] dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-xs transition-colors cursor-pointer"
                  >
                    Hubungi {stickUserName}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("kamera")}
                    className="w-full h-11 rounded-xl bg-white hover:bg-slate-50 dark:bg-[#252c37] dark:hover:bg-[#2b3340] border border-[#e0d9c8] dark:border-[#343e4d] text-[#1b2028] dark:text-white font-bold text-xs transition-colors cursor-pointer"
                  >
                    Lihat kamera
                  </button>
                </div>
              </div>

              {/* Mobile Movement & Action Buttons */}
              <div className="lg:hidden space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4">
                    <p className="text-[11px] text-[#5b616e] dark:text-slate-400">
                      Pergerakan
                    </p>
                    <p className="text-base font-extrabold text-[#1b2028] dark:text-white mt-1">
                      {!isOnline
                        ? "Tidak diketahui"
                        : statusBahaya
                          ? "Hambatan"
                          : "Aman"}
                    </p>
                    <p className="text-[11px] text-[#5b616e] dark:text-slate-400 mt-0.5">
                      {!isOnline
                        ? "Perangkat tidak terhubung"
                        : jarakCm !== null
                          ? `Jarak ${jarakCm} cm`
                          : "Sensor aktif"}
                    </p>
                  </div>

                  <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4">
                    <p className="text-[11px] text-[#5b616e] dark:text-slate-400">
                      Zona keluarga
                    </p>
                    <p className="text-base font-extrabold text-[#1b2028] dark:text-white mt-1">
                      {gpsActive ? "Terpantau" : "Tidak diketahui"}
                    </p>
                    <p className="text-[11px] text-[#5b616e] dark:text-slate-400 mt-0.5">
                      {gpsActive ? "GPS aktif" : "GPS tidak aktif"}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCallStickUser}
                  className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <i className="fas fa-phone text-xs" />
                  <span>Hubungi {stickUserName}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("kamera")}
                  className="w-full h-12 rounded-xl bg-white dark:bg-[#252c37] border border-[#e0d9c8] dark:border-[#343e4d] text-[#1b2028] dark:text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <i className="fas fa-video text-xs" />
                  <span>Lihat kamera</span>
                </button>
              </div>
            </div>

            {/* Bottom 3 Quick-Nav Cards (Desktop) */}
            <div className="hidden md:grid md:grid-cols-3 gap-4">
              <button
                type="button"
                onClick={() => setActiveTab("kamera")}
                className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4 px-5 flex items-center gap-3.5 hover:border-[#dcd1b6] dark:hover:border-[#394354] transition-colors text-left cursor-pointer"
              >
                <i className="fas fa-video text-[#1b2028] dark:text-[#e7dec8] text-sm" />
                <div>
                  <p className="text-sm font-bold text-[#1b2028] dark:text-white">
                    Kamera langsung
                  </p>
                  <p className="text-xs text-[#5b616e] dark:text-slate-400">
                    Lihat keadaan sekitar
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("rute")}
                className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4 px-5 flex items-center gap-3.5 hover:border-[#dcd1b6] dark:hover:border-[#394354] transition-colors text-left cursor-pointer"
              >
                <i className="fas fa-route text-[#1b2028] dark:text-[#e7dec8] text-sm" />
                <div>
                  <p className="text-sm font-bold text-[#1b2028] dark:text-white">
                    Rute perjalanan
                  </p>
                  <p className="text-xs text-[#5b616e] dark:text-slate-400">
                    Ikuti arah langkahnya
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("riwayat")}
                className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4 px-5 flex items-center gap-3.5 hover:border-[#dcd1b6] dark:hover:border-[#394354] transition-colors text-left cursor-pointer"
              >
                <i className="fas fa-location-dot text-[#1b2028] dark:text-[#e7dec8] text-sm" />
                <div>
                  <p className="text-sm font-bold text-[#1b2028] dark:text-white">
                    Riwayat perjalanan
                  </p>
                  <p className="text-xs text-[#5b616e] dark:text-slate-400">
                    Lihat perjalanan sebelumnya
                  </p>
                </div>
              </button>
            </div>

            <div className="hidden md:flex justify-end">
              <span className="text-[11px] text-[#5b616e] dark:text-slate-500">
                temanjalan.id
              </span>
            </div>
          </div>
        )}

        {/* ================= PROFIL AKUN (PENGATURAN) ================= */}
        {activeTab === "pengaturan" && (
          <SettingsView
            user={currentUser}
            onSave={handleSaveSettings}
            onCancel={() => setActiveTab("beranda")}
            onOpenResetPassword={openInAppResetPassword}
          />
        )}

        {/* ================= KAMERA ================= */}
        {activeTab === "kamera" && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#1b2028] dark:text-white">
                Kamera langsung
              </h1>
              <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-1">
                Tangkapan visual langsung dari ESP32-CAM pada {deviceName} (
                {stickCode}).
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8 bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl overflow-hidden">
                <div className="relative w-full aspect-video bg-[#1b2028] dark:bg-[#12161d] flex items-center justify-center overflow-hidden">
                  {fotoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={fotoUrl}
                      alt="Kamera Tongkat ESP32-CAM"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center p-6">
                      <i className="fas fa-video text-3xl text-slate-400 mb-3" />
                      <p className="text-sm font-bold text-white">
                        Menunggu tangkapan ESP32-CAM
                      </p>
                      <p className="text-xs text-slate-400 mt-1">
                        Foto akan tampil otomatis saat kamera mengirimkan data
                        ke Firebase.
                      </p>
                    </div>
                  )}

                  <div className="absolute top-3 left-3 bg-black/60 backdrop-blur-md text-white px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#e7dec8] animate-pulse" />
                    <span>ESP32-CAM</span>
                    <span>•</span>
                    <span className="font-mono">{cameraTime}</span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-4 space-y-4">
                <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-[#5b616e] dark:text-slate-400">
                      Deteksi sensor depan
                    </p>
                    <span className="text-xs font-bold text-[#1b2028] dark:text-[#e7dec8]">
                      {jarakCm !== null ? `${jarakCm} cm` : "-- cm"}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-[#1b2028] dark:text-white">
                    {objekSekitar}
                  </p>
                  <button
                    type="button"
                    onClick={handleRefreshCamera}
                    className="w-full h-11 rounded-xl bg-[#1b2028] hover:bg-[#11151b] dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <i
                      className={`fas fa-rotate ${cameraRefreshing ? "animate-spin" : ""}`}
                    />
                    <span>Perbarui tangkapan</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCallStickUser}
                    className="w-full h-11 rounded-xl border border-[#e0d9c8] dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-[#1b2028] dark:text-white font-bold text-xs transition-colors cursor-pointer"
                  >
                    Hubungi {stickUserName}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= RUTE ================= */}
        {activeTab === "rute" && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#1b2028] dark:text-white">
                Rute perjalanan
              </h1>
              <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-1">
                Ikuti arah langkah dan kirim tujuan panduan suara ke tongkat.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="order-2 lg:order-1 lg:col-span-8 bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-3.5 sm:p-5">
                <div className="rounded-xl overflow-hidden border border-[#e0d9c8] dark:border-[#2a323e]">
                  <LeafletMap
                    mode="rute"
                    coords={coords}
                    routePoints={activeRoute?.geometry || []}
                    destination={
                      activeRoute
                        ? {
                            lat: activeRoute.destCoords.lat,
                            lng: activeRoute.destCoords.lng,
                            name: activeRoute.placeName,
                          }
                        : null
                    }
                    sosActive={sosActive}
                    darkMode={darkMode}
                    visible={activeTab === "rute"}
                    label={stickUserName}
                  />
                </div>
              </div>

              <div className="order-1 lg:order-2 lg:col-span-4 space-y-4">
                <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-5 space-y-4">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={routeSearch}
                      onChange={(e) => setRouteSearch(e.target.value)}
                      onKeyDown={(e) =>
                        e.key === "Enter" && handleSearchRoute()
                      }
                      placeholder="Cari tujuan (mis. Jogja, Malioboro)..."
                      className="flex-1 h-10 px-3.5 rounded-xl border border-[#e0d9c8] dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-xs text-[#1b2028] dark:text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={routeSearching}
                      onClick={handleSearchRoute}
                      className="px-4 h-10 rounded-xl bg-[#1b2028] disabled:opacity-60 dark:bg-[#e7dec8] text-white dark:text-[#1b2028] font-bold text-xs cursor-pointer"
                    >
                      {routeSearching ? "..." : "Cari"}
                    </button>
                  </div>

                  {routeError && (
                    <div className="p-3 rounded-xl bg-white dark:bg-[#252c37] border border-[#dcd1b6] dark:border-[#343e4d] text-xs text-[#991b1b] dark:text-red-300">
                      {routeError}
                    </div>
                  )}

                  {routeSuggestions.length > 0 && (
                    <div className="rounded-xl border border-[#e0d9c8] dark:border-[#343e4d] bg-white dark:bg-[#252c37] divide-y divide-[#ece7da] dark:divide-[#2a323e] max-h-60 overflow-y-auto">
                      {routeSuggestions.map((place) => (
                        <button
                          key={place.placeId}
                          type="button"
                          onClick={() => calculateRouteToPlace(place)}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-[#f3efe4] dark:hover:bg-[#2b3340] transition-colors flex items-start gap-2.5 cursor-pointer"
                        >
                          <i className="fas fa-location-dot text-xs text-[#5b616e] dark:text-[#e7dec8] mt-1 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#1b2028] dark:text-white truncate">
                              {place.name}
                            </p>
                            {place.detail && (
                              <p className="text-[11px] text-[#5b616e] dark:text-slate-400 line-clamp-2 mt-0.5">
                                {place.detail}
                              </p>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {activeRoute ? (
                    <div className="pt-2 border-t border-[#e2dbc9] dark:border-[#2a323e] space-y-1">
                      <p className="text-xs text-[#5b616e] dark:text-slate-400">
                        Tujuan aktif
                      </p>
                      <p className="text-base font-extrabold text-[#1b2028] dark:text-white">
                        {activeRoute.placeName}
                      </p>
                      <p className="text-xs text-[#5b616e] dark:text-slate-400">
                        {formatDistance(activeRoute.distanceM)} ·{" "}
                        {formatDuration(
                          activeRoute.durationSec,
                          activeRoute.mode
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={handleSendRouteToStick}
                        className="mt-3 w-full h-11 rounded-xl bg-[#1b2028] hover:bg-[#11151b] dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-xs cursor-pointer"
                      >
                        Kirim panduan ke tongkat
                      </button>
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-[#e2dbc9] dark:border-[#2a323e]">
                      <p className="text-xs text-[#5b616e] dark:text-slate-400 leading-relaxed">
                        Ketik nama tempat, jalan, atau kota tujuan lalu klik{" "}
                        <span className="font-bold text-[#1b2028] dark:text-white">
                          Cari
                        </span>{" "}
                        untuk menghitung jarak dan rute jalan asli.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= RIWAYAT ================= */}
        {activeTab === "riwayat" && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#1b2028] dark:text-white">
                Riwayat perjalanan
              </h1>
              <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-1">
                Catatan perjalanan yang telah ditempuh bersama {deviceName}.
              </p>
            </div>

            {tripHistory.length === 0 ? (
              <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-8 text-center">
                <p className="text-sm font-bold text-[#1b2028] dark:text-white">
                  Belum ada riwayat perjalanan
                </p>
                <p className="text-xs text-[#5b616e] dark:text-slate-400 mt-1">
                  Riwayat akan tercatat otomatis saat panduan rute dikirim atau
                  perjalanan berlangsung.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {tripHistory.map((trip, idx) => (
                  <button
                    key={`${trip.title}-${trip.dateStr}-${idx}`}
                    type="button"
                    onClick={() => handleOpenRekap(trip)}
                    className="w-full bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-5 flex items-center justify-between hover:border-[#dcd1b6] dark:hover:border-[#394354] transition-colors text-left cursor-pointer"
                  >
                    <div>
                      <p className="text-xs text-[#5b616e] dark:text-slate-400">
                        {trip.dateStr}
                      </p>
                      <p className="text-base font-bold text-[#1b2028] dark:text-white mt-0.5">
                        {trip.title}
                      </p>
                      <p className="text-xs text-[#5b616e] dark:text-slate-400 mt-1">
                        {trip.jarak} · {trip.durasi} · {trip.langkah} langkah
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================= DETAIL REKAP ================= */}
        {activeTab === "detail-rekap" && selectedRekap && (
          <div className="space-y-5">
            <button
              type="button"
              onClick={() => setActiveTab("riwayat")}
              className="text-xs font-bold text-[#1b2028] dark:text-[#e7dec8] hover:underline cursor-pointer"
            >
              Kembali ke riwayat
            </button>

            <div>
              <h1 className="text-2xl font-extrabold text-[#1b2028] dark:text-white">
                {selectedRekap.title}
              </h1>
              <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-1">
                {selectedRekap.dateStr}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4">
                <p className="text-xs text-[#5b616e] dark:text-slate-400">
                  Jarak tempuh
                </p>
                <p className="text-xl font-extrabold text-[#1b2028] dark:text-white mt-1">
                  {selectedRekap.jarak}
                </p>
              </div>
              <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4">
                <p className="text-xs text-[#5b616e] dark:text-slate-400">
                  Durasi
                </p>
                <p className="text-xl font-extrabold text-[#1b2028] dark:text-white mt-1">
                  {selectedRekap.durasi}
                </p>
              </div>
              <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4">
                <p className="text-xs text-[#5b616e] dark:text-slate-400">
                  Langkah
                </p>
                <p className="text-xl font-extrabold text-[#1b2028] dark:text-white mt-1">
                  {selectedRekap.langkah}
                </p>
              </div>
            </div>

            <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4">
              <div className="rounded-xl overflow-hidden border border-[#e0d9c8] dark:border-[#2a323e]">
                <LeafletMap
                  mode="rekap"
                  coords={coords}
                  darkMode={darkMode}
                  visible={activeTab === "detail-rekap"}
                />
              </div>
            </div>
          </div>
        )}

        {/* ================= SOS DETAIL ================= */}
        {activeTab === "sos" && (
          <div className="space-y-5">
            <button
              type="button"
              onClick={() => setActiveTab("beranda")}
              className="text-xs font-bold text-[#1b2028] dark:text-[#e7dec8] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>←</span>
              <span>Kembali ke beranda</span>
            </button>

            <div className="rounded-2xl bg-[#e7dec8] border border-[#dcd1b6] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[#1b2028]">
              <div>
                <p className="font-extrabold text-lg">
                  {stickUserName} meminta bantuan
                </p>
                <p className="text-xs text-[#4e535e] mt-1">
                  {sosTime} • {addressMain}, {addressSub}
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCallStickUser}
                  className="px-4 h-10 rounded-xl bg-[#1b2028] text-white font-bold text-xs cursor-pointer"
                >
                  Hubungi {stickUserName}
                </button>
                <button
                  type="button"
                  onClick={handleResolveSos}
                  className="px-4 h-10 rounded-xl bg-white border border-[#dcd1b6] text-[#1b2028] font-bold text-xs cursor-pointer"
                >
                  Tandai selesai
                </button>
              </div>
            </div>

            <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-4">
              <div className="rounded-xl overflow-hidden border border-[#e0d9c8] dark:border-[#2a323e]">
                <LeafletMap
                  mode="sos"
                  coords={coords}
                  sosActive={sosActive}
                  darkMode={darkMode}
                  visible={activeTab === "sos"}
                  label={stickUserName}
                />
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation (4 items) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white dark:bg-[#12161d] border-t border-[#ece7da] dark:border-[#1f2630] px-3 py-2 pb-safe">
        <div className="grid grid-cols-4 gap-1">
          {NAV_ITEMS.map((item) => {
            const isActive =
              activeTab === item.id ||
              (item.id === "riwayat" && activeTab === "detail-rekap");
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[#f3efe4] text-[#1b2028] dark:bg-[#2b3340] dark:text-[#e7dec8]"
                    : "text-[#5b616e] dark:text-slate-400"
                }`}
              >
                <i className={`fas ${item.icon} text-sm`} />
                <span className="text-[11px] font-semibold">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast Notifications */}
      <div className="fixed bottom-20 md:bottom-6 right-4 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-3 rounded-xl shadow-lg text-xs font-bold flex items-center gap-2 pointer-events-auto ${
              t.type === "danger"
                ? "bg-[#991b1b] text-white"
                : "bg-[#1b2028] dark:bg-[#e7dec8] text-white dark:text-[#1b2028]"
            }`}
          >
            <span>{t.msg}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
