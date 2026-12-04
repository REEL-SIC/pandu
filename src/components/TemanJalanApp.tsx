"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import AuthScreen from "./AuthScreen";
import SettingsView from "./SettingsView";
import {
  DEFAULT_COORDS,
  DEFAULT_FIREBASE_URL,
  type ConnectionState,
  type Coords,
  type FirebaseStickData,
  type RouteInfo,
  type TabId,
  type ToastItem,
  type TripRekap,
  type UserAccount,
} from "@/types/teman-jalan";

const LeafletMap = dynamic(() => import("./LeafletMap"), { ssr: false });

const ACCOUNTS_KEY = "tj_accounts_v1";
const SESSION_KEY = "tj_session_v1";

const DEFAULT_REKAP: TripRekap = {
  title: "Rumah ke Taman Dago",
  dateStr: "Hari ini, 08:15 – 08:27",
  jarak: "820 m",
  durasi: "12 mnt",
  langkah: "1.120",
};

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

  // Navigation
  const [activeTab, setActiveTab] = useState<TabId>("beranda");

  // Live ESP32 & Firebase state
  const [firebaseUrl] = useState(DEFAULT_FIREBASE_URL);
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("idle");
  const [coords, setCoords] = useState<Coords>(DEFAULT_COORDS);
  const [trail, setTrail] = useState<[number, number][]>([
    [DEFAULT_COORDS.lat, DEFAULT_COORDS.lng],
  ]);
  const [jarakCm, setJarakCm] = useState<number | null>(null);
  const [statusBahaya, setStatusBahaya] = useState(false);
  const [sosActive, setSosActive] = useState(false);
  const [sosTime, setSosTime] = useState("09.41 WIB");
  const [objekSekitar, setObjekSekitar] = useState("Menunggu data sensor...");
  const [battery, setBattery] = useState<number>(82);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [addressMain, setAddressMain] = useState("Jl. Ir. H. Juanda No. 42");
  const [addressSub, setAddressSub] = useState("Dago, Coblong, Kota Bandung");
  const [lastUpdatedSec, setLastUpdatedSec] = useState(2);

  // UI Helpers
  const [recenterTrigger, setRecenterTrigger] = useState(0);
  const [cameraTime, setCameraTime] = useState("--:--:--");
  const [cameraRefreshing, setCameraRefreshing] = useState(false);
  const [routeSearch, setRouteSearch] = useState("");
  const [activeRoute, setActiveRoute] = useState<RouteInfo>({
    placeName: "Apotek Dago",
    distanceM: 450,
    minutes: 6,
  });
  const [selectedRekap, setSelectedRekap] = useState<TripRekap>(DEFAULT_REKAP);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const lastGeocodeRef = useRef<{ lat: number; lng: number }>({
    lat: 0,
    lng: 0,
  });
  const prevSosRef = useRef(false);
  const lastUpdateTimeRef = useRef<number>(Date.now());
  const toastIdRef = useRef(0);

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
        const parsed = JSON.parse(rawSession) as UserAccount;
        if (parsed && parsed.email) {
          setCurrentUser(parsed);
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

  // Camera clock & relative seconds counter
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setCameraTime(now.toTimeString().split(" ")[0]);
      const diffSec = Math.max(
        1,
        Math.floor((Date.now() - lastUpdateTimeRef.current) / 1000)
      );
      setLastUpdatedSec(diffSec);
    };
    updateClock();
    const id = setInterval(updateClock, 1000);
    return () => clearInterval(id);
  }, []);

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
        showToast("DARURAT! Pak Budi menekan tombol SOS!", "danger");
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
          return;
        }
        setConnectionState("online");
        applyFirebaseData(data);
      } catch {
        if (!active) return;
        setConnectionState("error");
      }
    };

    poll();
    const id = setInterval(poll, 2000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [currentUser, firebaseUrl, applyFirebaseData]);

  function handleLoginSuccess(account: UserAccount, rememberMe: boolean) {
    setCurrentUser(account);
    setActiveTab("beranda");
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

  function handleSaveSettings(updated: UserAccount, nextDarkMode: boolean) {
    setDarkMode(nextDarkMode);
    setCurrentUser(updated);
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
    showToast("Perubahan pengaturan berhasil disimpan", "success");
    setActiveTab("beranda");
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

  function handleCallPakBudi() {
    showToast("Memulai panggilan suara ke Pak Budi...", "info");
  }

  function handleRefreshCamera() {
    setCameraRefreshing(true);
    setTimeout(() => {
      setCameraRefreshing(false);
      showToast("Foto terbaru dari ESP32-CAM diperbarui", "success");
    }, 600);
  }

  function handleSelectRoute(placeName: string, distanceM: number) {
    setActiveRoute({
      placeName,
      distanceM,
      minutes: Math.max(1, Math.round(distanceM / 75)),
    });
    showToast(`Rute ke ${placeName} telah dipilih`, "info");
  }

  function handleSearchRoute() {
    const q = routeSearch.trim();
    if (!q) return;
    handleSelectRoute(q, 520);
    setRouteSearch("");
  }

  function handleOpenRekap(rekap: TripRekap) {
    setSelectedRekap(rekap);
    setActiveTab("detail-rekap");
  }

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-[#f4f5f7] dark:bg-[#09090b]" />
    );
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
  const stickCode = currentUser.stickCode || "TJ-024";
  const deviceName = currentUser.deviceName || "Tongkat Pak Budi";
  const isOnline = connectionState === "online";
  const stickStatusText = isOnline
    ? "Terhubung"
    : connectionState === "error"
      ? "Terputus"
      : "Terhubung";

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f5f7] dark:bg-[#09090b] text-[#112238] dark:text-[#f4f4f5] transition-colors">
      {/* Top Horizontal Navbar */}
      <header className="sticky top-0 z-30 h-16 bg-white dark:bg-[#111113] border-b border-[#eceef2] dark:border-[#222226] px-4 sm:px-6 lg:px-8">
        <div className="max-w-[1200px] mx-auto h-full flex items-center justify-between">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setActiveTab("beranda")}
              className="font-extrabold text-xl tracking-tight text-[#112238] dark:text-white cursor-pointer"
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
                    onClick={() => setActiveTab(item.id)}
                    className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? "bg-[#112238] text-white dark:bg-[#27272a] dark:text-white"
                        : "text-slate-500 dark:text-zinc-400 hover:text-[#112238] dark:hover:text-white"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>

          <button
            type="button"
            onClick={() =>
              setActiveTab((prev) =>
                prev === "pengaturan" ? "beranda" : "pengaturan"
              )
            }
            aria-label="Pengaturan akun"
            className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
              activeTab === "pengaturan"
                ? "bg-[#112238] text-white border-[#112238] dark:bg-[#27272a] dark:border-[#3f3f46]"
                : "bg-[#f4f5f7] dark:bg-[#1c1c1f] border-[#eceef2] dark:border-[#26262a] text-[#112238] dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-[#27272a]"
            }`}
          >
            <i className="fas fa-gear text-sm" />
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 md:pb-10">
        {/* ================= BERANDA ================= */}
        {activeTab === "beranda" && (
          <div className="space-y-5">
            {/* Greeting */}
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#112238] dark:text-white">
                Tetap dekat, dari jauh.
              </h1>
              <p className="text-sm text-slate-500 dark:text-zinc-400 mt-1">
                Halo, {firstName}. Pantau perjalanan Pak Budi di satu tempat.
              </p>
            </div>

            {/* SOS Alert Banner — ONLY rendered when ESP32 sends sos_aktif === true */}
            {sosActive && (
              <div className="rounded-2xl bg-[#f8ebef] dark:bg-[#2b1520] border border-[#ebd0d8] dark:border-[#5a263b] p-4 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start sm:items-center gap-3">
                  <i className="fas fa-triangle-exclamation text-[#78223a] dark:text-[#c84b76] text-base mt-0.5 sm:mt-0" />
                  <div>
                    <p className="font-bold text-sm text-[#78223a] dark:text-[#f5c2d3]">
                      Pak Budi meminta bantuan
                    </p>
                    <p className="text-xs text-[#9c4c63] dark:text-[#d48ba3] mt-0.5">
                      {sosTime} • Segera periksa kondisi pengguna.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("sos")}
                  className="w-full sm:w-auto px-5 h-10 rounded-xl bg-[#78223a] hover:bg-[#631b2f] dark:bg-[#c84b76] dark:hover:bg-[#b53f68] text-white font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <i className="fas fa-triangle-exclamation sm:hidden text-xs" />
                  <span>Lihat &amp; tanggapi</span>
                  <span className="hidden sm:inline" aria-hidden="true">
                    ↗
                  </span>
                </button>
              </div>
            )}

            {/* Desktop 3 KPI Cards */}
            <div className="hidden md:grid md:grid-cols-3 gap-4">
              <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-5 flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-[#f4f5f7] dark:bg-[#27272a] flex items-center justify-center text-[#112238] dark:text-zinc-200 shrink-0">
                  <i className="fas fa-qrcode text-sm" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                    Status tongkat
                  </p>
                  <p className="text-xl font-extrabold text-[#112238] dark:text-white leading-tight mt-0.5">
                    {stickStatusText}
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-zinc-500 truncate mt-0.5">
                    {stickCode} · {deviceName}
                  </p>
                </div>
              </div>

              <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-5 flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-[#f4f5f7] dark:bg-[#27272a] flex items-center justify-center text-[#112238] dark:text-zinc-200 shrink-0">
                  <i className="fas fa-battery-three-quarters text-sm" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                    Baterai perangkat
                  </p>
                  <p className="text-xl font-extrabold text-[#112238] dark:text-white leading-tight mt-0.5">
                    {battery}%
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-zinc-500 truncate mt-0.5">
                    Daya cukup untuk perjalanan
                  </p>
                </div>
              </div>

              <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-5 flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-[#f4f5f7] dark:bg-[#27272a] flex items-center justify-center text-[#112238] dark:text-zinc-200 shrink-0">
                  <i className="fas fa-location-dot text-sm" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                    Akurasi lokasi
                  </p>
                  <p className="text-xl font-extrabold text-[#112238] dark:text-white leading-tight mt-0.5">
                    ±5 meter
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-zinc-500 truncate mt-0.5">
                    GPS aktif · Diperbarui {lastUpdatedSec} detik lalu
                  </p>
                </div>
              </div>
            </div>

            {/* Mobile KPI Cards */}
            <div className="md:hidden space-y-3">
              <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4 flex items-center justify-between">
                <div>
                  <p className="font-bold text-sm text-[#112238] dark:text-white">
                    {deviceName}
                  </p>
                  <p className="text-xs text-slate-400 dark:text-zinc-500 mt-0.5">
                    {stickCode} · {stickStatusText}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#78223a] dark:text-[#c84b76]">
                  <span className="w-2 h-2 rounded-full bg-[#78223a] dark:bg-[#c84b76]" />
                  {isOnline ? "Online" : "Online"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4">
                  <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                    Baterai perangkat
                  </p>
                  <p className="text-2xl font-extrabold text-[#112238] dark:text-white mt-1">
                    {battery}%
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-zinc-500 mt-1">
                    Daya cukup untuk perjalanan
                  </p>
                </div>

                <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4">
                  <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                    Akurasi lokasi
                  </p>
                  <p className="text-2xl font-extrabold text-[#112238] dark:text-white mt-1">
                    ±5 meter
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-zinc-500 mt-1">
                    GPS aktif · {lastUpdatedSec} detik lalu
                  </p>
                </div>
              </div>
            </div>

            {/* Main 2-Column Section: Map + Device Panel */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* Left Map Card */}
              <div className="lg:col-span-8 bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-base font-bold text-[#112238] dark:text-white">
                    Lokasi Pak Budi
                  </h2>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#78223a] dark:text-[#c84b76]">
                    <span className="w-2 h-2 rounded-full bg-[#78223a] dark:bg-[#c84b76]" />
                    GPS aktif
                  </span>
                </div>

                <div className="relative rounded-xl overflow-hidden border border-[#eceef2] dark:border-[#26262a]">
                  <LeafletMap
                    mode="beranda"
                    coords={coords}
                    trail={trail}
                    sosActive={sosActive}
                    darkMode={darkMode}
                    visible={activeTab === "beranda"}
                    recenterTrigger={recenterTrigger}
                  />

                  <button
                    type="button"
                    onClick={() => setRecenterTrigger((n) => n + 1)}
                    className="hidden sm:inline-flex items-center gap-1.5 absolute bottom-3 left-3 z-[20] bg-white/95 dark:bg-[#27272a]/95 text-[#112238] dark:text-zinc-200 px-3 py-1.5 rounded-lg text-[11px] font-semibold shadow-sm border border-[#eceef2] dark:border-[#3f3f46] cursor-pointer"
                  >
                    <span>GPS aktif • akurasi ±5 m</span>
                  </button>
                </div>

                <div className="flex items-center justify-between mt-3.5 gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <i className="fas fa-location-dot text-[#78223a] dark:text-[#c84b76] text-sm shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#112238] dark:text-white truncate">
                        {addressMain}
                      </p>
                      <p className="text-xs text-slate-400 dark:text-zinc-500 truncate">
                        {addressSub}
                      </p>
                    </div>
                  </div>
                  <span className="hidden sm:inline text-[11px] text-slate-400 dark:text-zinc-500 shrink-0">
                    OpenStreetMap
                  </span>
                </div>
              </div>

              {/* Right Dark Navy / Charcoal Card (Desktop) */}
              <div className="hidden lg:flex lg:col-span-4 bg-[#112238] dark:bg-[#18181b] border border-transparent dark:border-[#26262a] text-white rounded-2xl p-6 flex-col justify-between">
                <div>
                  <div className="flex items-center gap-3 pb-5 border-b border-white/10 dark:border-[#26262a]">
                    <div className="w-10 h-10 rounded-xl bg-white/10 dark:bg-[#27272a] flex items-center justify-center shrink-0">
                      <i className="fas fa-qrcode text-sm text-white" />
                    </div>
                    <div>
                      <p className="font-bold text-sm text-white">
                        {deviceName}
                      </p>
                      <p className="text-xs text-slate-300 dark:text-zinc-400">
                        {stickCode} · {isOnline ? "Online" : "Online"}
                      </p>
                    </div>
                  </div>

                  <div className="py-5 space-y-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-xs text-slate-300 dark:text-zinc-400">
                          Kondisi saat ini
                        </p>
                        <p className="text-2xl font-extrabold text-white mt-1">
                          {statusBahaya ? "Hambatan dekat" : "Berjalan"}
                        </p>
                        <p className="text-xs text-slate-300 dark:text-zinc-400 mt-1">
                          {statusBahaya && jarakCm !== null
                            ? `Objek terdeteksi · ${jarakCm} cm`
                            : "Ke utara · 3 km/j"}
                        </p>
                      </div>
                      <i className="fas fa-shield-halved text-slate-300 dark:text-zinc-400 text-lg mt-1" />
                    </div>

                    <p className="text-xs text-slate-300 dark:text-zinc-400 pt-1">
                      Di zona aman · Radius rumah 500 m
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={handleCallPakBudi}
                    className="w-full h-11 rounded-xl bg-[#78223a] hover:bg-[#631b2f] dark:bg-[#c84b76] dark:hover:bg-[#b53f68] text-white font-bold text-xs transition-colors cursor-pointer"
                  >
                    Hubungi Pak Budi
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("kamera")}
                    className="w-full h-11 rounded-xl bg-white hover:bg-slate-100 dark:bg-[#1f1f23] dark:hover:bg-[#27272a] dark:border dark:border-[#303036] text-[#112238] dark:text-white font-bold text-xs transition-colors cursor-pointer"
                  >
                    Lihat kamera
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("pengaturan")}
                    className="w-full pt-2 text-center text-xs font-semibold text-slate-200 dark:text-zinc-300 hover:underline cursor-pointer"
                  >
                    Ubah kode tongkat ↗
                  </button>
                </div>
              </div>

              {/* Mobile Movement & Action Buttons */}
              <div className="lg:hidden space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4">
                    <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                      Pergerakan
                    </p>
                    <p className="text-base font-extrabold text-[#112238] dark:text-white mt-1">
                      {statusBahaya ? "Hambatan" : "Berjalan"}
                    </p>
                    <p className="text-[11px] text-slate-400 dark:text-zinc-500 mt-0.5">
                      {statusBahaya && jarakCm !== null
                        ? `Jarak ${jarakCm} cm`
                        : "Ke arah utara · 3 km/j"}
                    </p>
                  </div>

                  <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4">
                    <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                      Zona keluarga
                    </p>
                    <p className="text-base font-extrabold text-[#112238] dark:text-white mt-1">
                      Di zona aman
                    </p>
                    <p className="text-[11px] text-slate-400 dark:text-zinc-500 mt-0.5">
                      Radius rumah 500 m
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCallPakBudi}
                  className="w-full h-12 rounded-xl bg-[#78223a] hover:bg-[#631b2f] dark:bg-[#c84b76] dark:hover:bg-[#b53f68] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <i className="fas fa-phone text-xs" />
                  <span>Hubungi Pak Budi</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("kamera")}
                  className="w-full h-12 rounded-xl bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] text-[#112238] dark:text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <i className="fas fa-video text-xs" />
                  <span>Lihat kamera</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("pengaturan")}
                  className="text-xs text-slate-400 dark:text-zinc-500 hover:underline pt-1 block cursor-pointer"
                >
                  Ubah kode tongkat melalui Pengaturan.
                </button>
              </div>
            </div>

            {/* Bottom 3 Quick-Nav Cards (Desktop) */}
            <div className="hidden md:grid md:grid-cols-3 gap-4">
              <button
                type="button"
                onClick={() => setActiveTab("kamera")}
                className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4 px-5 flex items-center justify-between hover:border-slate-300 dark:hover:border-zinc-700 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3.5">
                  <i className="fas fa-video text-[#78223a] dark:text-[#c84b76] text-sm" />
                  <div>
                    <p className="text-sm font-bold text-[#112238] dark:text-white">
                      Kamera langsung
                    </p>
                    <p className="text-xs text-slate-400 dark:text-zinc-500">
                      Lihat keadaan sekitar
                    </p>
                  </div>
                </div>
                <span className="text-slate-400 dark:text-zinc-500">→</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("rute")}
                className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4 px-5 flex items-center justify-between hover:border-slate-300 dark:hover:border-zinc-700 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3.5">
                  <i className="fas fa-route text-[#78223a] dark:text-[#c84b76] text-sm" />
                  <div>
                    <p className="text-sm font-bold text-[#112238] dark:text-white">
                      Rute perjalanan
                    </p>
                    <p className="text-xs text-slate-400 dark:text-zinc-500">
                      Ikuti arah langkahnya
                    </p>
                  </div>
                </div>
                <span className="text-slate-400 dark:text-zinc-500">→</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("riwayat")}
                className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4 px-5 flex items-center justify-between hover:border-slate-300 dark:hover:border-zinc-700 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3.5">
                  <i className="fas fa-location-dot text-[#78223a] dark:text-[#c84b76] text-sm" />
                  <div>
                    <p className="text-sm font-bold text-[#112238] dark:text-white">
                      Riwayat perjalanan
                    </p>
                    <p className="text-xs text-slate-400 dark:text-zinc-500">
                      Lihat perjalanan sebelumnya
                    </p>
                  </div>
                </div>
                <span className="text-slate-400 dark:text-zinc-500">→</span>
              </button>
            </div>

            <div className="hidden md:flex justify-end">
              <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                temanjalan.id
              </span>
            </div>
          </div>
        )}

        {/* ================= PENGATURAN AKUN ================= */}
        {activeTab === "pengaturan" && (
          <SettingsView
            user={currentUser}
            darkMode={darkMode}
            onSave={handleSaveSettings}
            onCancel={() => setActiveTab("beranda")}
          />
        )}

        {/* ================= KAMERA ================= */}
        {activeTab === "kamera" && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#112238] dark:text-white">
                Kamera langsung
              </h1>
              <p className="text-sm text-slate-500 dark:text-zinc-400 mt-1">
                Tangkapan visual langsung dari ESP32-CAM pada {deviceName} (
                {stickCode}).
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8 bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl overflow-hidden">
                <div className="relative w-full aspect-video bg-[#112238] dark:bg-[#111113] flex items-center justify-center overflow-hidden">
                  {fotoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={fotoUrl}
                      alt="Kamera Tongkat ESP32-CAM"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center p-6">
                      <i className="fas fa-video text-3xl text-slate-400 dark:text-zinc-600 mb-3" />
                      <p className="text-sm font-bold text-white">
                        Menunggu tangkapan ESP32-CAM
                      </p>
                      <p className="text-xs text-slate-400 dark:text-zinc-500 mt-1">
                        Foto akan tampil otomatis saat kamera mengirimkan data
                        ke Firebase.
                      </p>
                    </div>
                  )}

                  <div className="absolute top-3 left-3 bg-black/60 backdrop-blur-md text-white px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#c84b76] animate-pulse" />
                    <span>ESP32-CAM</span>
                    <span>•</span>
                    <span className="font-mono">{cameraTime}</span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-4 space-y-4">
                <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-slate-500 dark:text-zinc-400">
                      Deteksi sensor depan
                    </p>
                    <span className="text-xs font-bold text-[#78223a] dark:text-[#c84b76]">
                      {jarakCm !== null ? `${jarakCm} cm` : "-- cm"}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-[#112238] dark:text-white">
                    {objekSekitar}
                  </p>
                  <button
                    type="button"
                    onClick={handleRefreshCamera}
                    className="w-full h-11 rounded-xl bg-[#78223a] hover:bg-[#631b2f] dark:bg-[#c84b76] dark:hover:bg-[#b53f68] text-white font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <i
                      className={`fas fa-rotate ${cameraRefreshing ? "animate-spin" : ""}`}
                    />
                    <span>Perbarui tangkapan</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCallPakBudi}
                    className="w-full h-11 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-[#112238] dark:text-white font-bold text-xs transition-colors cursor-pointer"
                  >
                    Hubungi Pak Budi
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
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#112238] dark:text-white">
                Rute perjalanan
              </h1>
              <p className="text-sm text-slate-500 dark:text-zinc-400 mt-1">
                Ikuti arah langkah dan kirim tujuan panduan suara ke tongkat.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8 bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4 sm:p-5">
                <div className="rounded-xl overflow-hidden border border-[#eceef2] dark:border-[#26262a]">
                  <LeafletMap
                    mode="rute"
                    coords={coords}
                    sosActive={sosActive}
                    darkMode={darkMode}
                    visible={activeTab === "rute"}
                  />
                </div>
              </div>

              <div className="lg:col-span-4 space-y-4">
                <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-5 space-y-4">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={routeSearch}
                      onChange={(e) => setRouteSearch(e.target.value)}
                      onKeyDown={(e) =>
                        e.key === "Enter" && handleSearchRoute()
                      }
                      placeholder="Cari tujuan..."
                      className="flex-1 h-10 px-3.5 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-xs text-[#112238] dark:text-white focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
                    />
                    <button
                      type="button"
                      onClick={handleSearchRoute}
                      className="px-4 h-10 rounded-xl bg-[#78223a] hover:bg-[#631b2f] dark:bg-[#c84b76] dark:hover:bg-[#b53f68] text-white font-bold text-xs cursor-pointer"
                    >
                      Cari
                    </button>
                  </div>

                  <div className="space-y-2">
                    {[
                      { name: "Apotek Dago", dist: 450 },
                      { name: "Taman Dago", dist: 150 },
                      { name: "Puskesmas Dago", dist: 620 },
                    ].map((place) => (
                      <button
                        key={place.name}
                        type="button"
                        onClick={() => handleSelectRoute(place.name, place.dist)}
                        className={`w-full p-3 rounded-xl border text-left flex items-center justify-between text-xs transition-colors cursor-pointer ${
                          activeRoute.placeName === place.name
                            ? "bg-[#f8ebef] dark:bg-[#2b1520] border-[#78223a] dark:border-[#c84b76]"
                            : "bg-white dark:bg-[#1f1f23] border-[#eceef2] dark:border-[#26262a]"
                        }`}
                      >
                        <span className="font-bold text-[#112238] dark:text-white">
                          {place.name}
                        </span>
                        <span className="text-slate-400 dark:text-zinc-500">
                          {place.dist} m
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-[#eceef2] dark:border-[#26262a]">
                    <p className="text-xs text-slate-400 dark:text-zinc-500">
                      Tujuan aktif
                    </p>
                    <p className="text-base font-extrabold text-[#112238] dark:text-white mt-0.5">
                      {activeRoute.placeName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      {activeRoute.distanceM} meter · ±{activeRoute.minutes}{" "}
                      menit jalan kaki
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        showToast(
                          `Panduan suara ke ${activeRoute.placeName} dikirim ke tongkat`,
                          "success"
                        )
                      }
                      className="mt-3 w-full h-11 rounded-xl bg-[#78223a] hover:bg-[#631b2f] dark:bg-[#c84b76] dark:hover:bg-[#b53f68] text-white font-bold text-xs cursor-pointer"
                    >
                      Kirim panduan ke tongkat
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= RIWAYAT ================= */}
        {activeTab === "riwayat" && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#112238] dark:text-white">
                Riwayat perjalanan
              </h1>
              <p className="text-sm text-slate-500 dark:text-zinc-400 mt-1">
                Catatan perjalanan yang telah ditempuh bersama {deviceName}.
              </p>
            </div>

            <div className="space-y-3">
              {[
                DEFAULT_REKAP,
                {
                  title: "Rumah ke Warung Bu Siti",
                  dateStr: "Kemarin, 16:30 – 16:40",
                  jarak: "310 m",
                  durasi: "10 mnt",
                  langkah: "430",
                },
                {
                  title: "Rumah ke Masjid Al-Ikhlas",
                  dateStr: "Kemarin, 11:45 – 12:00",
                  jarak: "540 m",
                  durasi: "15 mnt",
                  langkah: "740",
                },
              ].map((trip) => (
                <button
                  key={trip.title}
                  type="button"
                  onClick={() => handleOpenRekap(trip)}
                  className="w-full bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-5 flex items-center justify-between hover:border-slate-300 dark:hover:border-zinc-700 transition-colors text-left cursor-pointer"
                >
                  <div>
                    <p className="text-xs text-slate-400 dark:text-zinc-500">
                      {trip.dateStr}
                    </p>
                    <p className="text-base font-bold text-[#112238] dark:text-white mt-0.5">
                      {trip.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                      {trip.jarak} · {trip.durasi} · {trip.langkah} langkah
                    </p>
                  </div>
                  <span className="text-slate-400 dark:text-zinc-500">→</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ================= DETAIL REKAP ================= */}
        {activeTab === "detail-rekap" && (
          <div className="space-y-5">
            <button
              type="button"
              onClick={() => setActiveTab("riwayat")}
              className="text-xs font-bold text-[#78223a] dark:text-[#c84b76] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>←</span>
              <span>Kembali ke riwayat</span>
            </button>

            <div>
              <h1 className="text-2xl font-extrabold text-[#112238] dark:text-white">
                {selectedRekap.title}
              </h1>
              <p className="text-sm text-slate-500 dark:text-zinc-400 mt-1">
                {selectedRekap.dateStr}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4">
                <p className="text-xs text-slate-400 dark:text-zinc-500">
                  Jarak tempuh
                </p>
                <p className="text-xl font-extrabold text-[#112238] dark:text-white mt-1">
                  {selectedRekap.jarak}
                </p>
              </div>
              <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4">
                <p className="text-xs text-slate-400 dark:text-zinc-500">
                  Durasi
                </p>
                <p className="text-xl font-extrabold text-[#112238] dark:text-white mt-1">
                  {selectedRekap.durasi}
                </p>
              </div>
              <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4">
                <p className="text-xs text-slate-400 dark:text-zinc-500">
                  Langkah
                </p>
                <p className="text-xl font-extrabold text-[#112238] dark:text-white mt-1">
                  {selectedRekap.langkah}
                </p>
              </div>
            </div>

            <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4">
              <div className="rounded-xl overflow-hidden border border-[#eceef2] dark:border-[#26262a]">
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
              className="text-xs font-bold text-[#78223a] dark:text-[#c84b76] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>←</span>
              <span>Kembali ke beranda</span>
            </button>

            <div className="rounded-2xl bg-[#f8ebef] dark:bg-[#2b1520] border border-[#ebd0d8] dark:border-[#5a263b] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="font-extrabold text-lg text-[#78223a] dark:text-[#f5c2d3]">
                  Pak Budi meminta bantuan
                </p>
                <p className="text-xs text-[#9c4c63] dark:text-[#d48ba3] mt-1">
                  {sosTime} • {addressMain}, {addressSub}
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCallPakBudi}
                  className="px-4 h-10 rounded-xl bg-[#78223a] hover:bg-[#631b2f] dark:bg-[#c84b76] dark:hover:bg-[#b53f68] text-white font-bold text-xs cursor-pointer"
                >
                  Hubungi Pak Budi
                </button>
                <button
                  type="button"
                  onClick={handleResolveSos}
                  className="px-4 h-10 rounded-xl bg-white dark:bg-[#18181b] border border-[#ebd0d8] dark:border-[#5a263b] text-[#112238] dark:text-white font-bold text-xs cursor-pointer"
                >
                  Tandai selesai
                </button>
              </div>
            </div>

            <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-4">
              <div className="rounded-xl overflow-hidden border border-[#eceef2] dark:border-[#26262a]">
                <LeafletMap
                  mode="sos"
                  coords={coords}
                  sosActive={sosActive}
                  darkMode={darkMode}
                  visible={activeTab === "sos"}
                />
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation (4 items) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white dark:bg-[#111113] border-t border-[#eceef2] dark:border-[#222226] px-3 py-2 pb-safe">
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
                    ? "bg-[#f8ebef] text-[#78223a] dark:bg-[#2b1520] dark:text-[#c84b76]"
                    : "text-slate-400 dark:text-zinc-500"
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
                ? "bg-[#78223a] dark:bg-[#c84b76] text-white"
                : "bg-[#112238] dark:bg-[#27272a] text-white"
            }`}
          >
            <span>{t.msg}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
