"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import ConfigModal from "@/components/ConfigModal";

const LeafletMap = dynamic(() => import("@/components/LeafletMap"), {
  ssr: false,
  loading: () => (
    <div className="tj-map-container flex items-center justify-center bg-slate-100 dark:bg-slate-900 text-xs font-semibold text-slate-400">
      Memuat peta Leaflet + OpenStreetMap...
    </div>
  ),
});
import {
  DEFAULT_COORDS,
  DEFAULT_FIREBASE_URL,
  type ConnectionState,
  type Coords,
  type FirebaseStickData,
  type MapProvider,
  type RouteInfo,
  type TabId,
  type ToastItem,
  type TripRekap,
} from "@/types/teman-jalan";

const TAB_TITLES: Record<TabId, string> = {
  pantau: "Pantau lokasi",
  kamera: "Kamera langsung",
  sekitar: "Area sekitar",
  rute: "Rute perjalanan",
  riwayat: "Riwayat perjalanan",
  "detail-rekap": "Detail rekap perjalanan",
  sos: "Pusat SOS",
};

const DEFAULT_CAM_IMAGE =
  "https://images.unsplash.com/photo-1513694203232-719a280e022f?w=1000&q=80";

function formatWibTime(): string {
  return (
    new Date().toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    }) + " WIB"
  );
}

export default function TemanJalanApp() {
  const [currentTab, setCurrentTab] = useState<TabId>("pantau");
  const [darkMode, setDarkMode] = useState(false);
  const [clockWib, setClockWib] = useState("--.-- WIB");
  const [configOpen, setConfigOpen] = useState(false);

  // Settings
  const [firebaseUrl, setFirebaseUrl] = useState<string>(DEFAULT_FIREBASE_URL);
  const [mapProvider, setMapProvider] = useState<MapProvider>("osm");
  const [mapApiKey, setMapApiKey] = useState<string>("");
  const [customTileUrl, setCustomTileUrl] = useState<string>("");

  // Connection status
  const [connState, setConnState] = useState<ConnectionState>("idle");
  const [connLabel, setConnLabel] = useState<string>("Belum Terhubung");

  // Live IoT data state
  const [coords, setCoords] = useState<Coords>(DEFAULT_COORDS);
  const [trail, setTrail] = useState<[number, number][]>([]);
  const [recenterTrigger, setRecenterTrigger] = useState(0);
  const [address, setAddress] = useState("Jl. Ir. H. Juanda No. 42");
  const [addressSub, setAddressSub] = useState("Dago, Coblong, Kota Bandung");
  const [lastUpdateText, setLastUpdateText] = useState("Diperbarui baru saja");

  const [battery, setBattery] = useState(82);
  const [kondisiGerak, setKondisiGerak] = useState("Berjalan");
  const [kondisiGerakSub, setKondisiGerakSub] = useState("Ke arah utara • 3 km/j");
  const [kondisiZona, setKondisiZona] = useState("Di zona aman");
  const [kondisiZonaSub, setKondisiZonaSub] = useState("Radius rumah 500 m");

  const [camImage, setCamImage] = useState(DEFAULT_CAM_IMAGE);
  const [camOverlay, setCamOverlay] = useState("09:41:08 WIB • Jl. Ir. H. Juanda");
  const [deteksiTrotoar, setDeteksiTrotoar] = useState(
    "Jalur pejalan kaki terlihat jelas"
  );

  // SOS state
  const [sosActive, setSosActive] = useState(false);
  const [sosHandled, setSosHandled] = useState(false);
  const [sosHandledTime, setSosHandledTime] = useState("");
  const [sosTimeTag, setSosTimeTag] = useState("Baru saja");

  // Route & History state
  const [routeInfo, setRouteInfo] = useState<RouteInfo>({
    placeName: "Apotek Dago",
    distanceM: 450,
    minutes: 9,
  });
  const [detailRekap, setDetailRekap] = useState<TripRekap>({
    title: "Taman Dago → Apotek Dago",
    dateStr: "07.30 – 07.39",
    jarak: "450 m",
    durasi: "9 menit",
    langkah: "±640",
  });

  // Search filter in Sekitar
  const [searchQuery, setSearchQuery] = useState("");
  const [placeFilter, setPlaceFilter] = useState<"semua" | "kesehatan" | "publik">(
    "semua"
  );

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const camImgRef = useRef<HTMLImageElement | null>(null);

  // Refs for audio & reverse geocoding throttle
  const audioCtxRef = useRef<AudioContext | null>(null);
  const alarmIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastGeocodeRef = useRef<{ time: number; lat: number | null; lng: number | null }>({
    time: 0,
    lat: null,
    lng: null,
  });
  const toastIdRef = useRef(0);

  const addToast = useCallback(
    (msg: string, type: ToastItem["type"] = "info") => {
      const id = ++toastIdRef.current;
      setToasts((prev) => [...prev, { id, msg, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3500);
    },
    []
  );

  // Audio alarm helpers
  const stopAlarmSound = useCallback(() => {
    if (alarmIntervalRef.current) {
      clearInterval(alarmIntervalRef.current);
      alarmIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {
        // ignore close error
      }
      audioCtxRef.current = null;
    }
  }, []);

  const playAlarmSound = useCallback(() => {
    if (alarmIntervalRef.current) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      alarmIntervalRef.current = setInterval(() => {
        if (!audioCtxRef.current) return;
        const osc = audioCtxRef.current.createOscillator();
        const gain = audioCtxRef.current.createGain();
        osc.connect(gain);
        gain.connect(audioCtxRef.current.destination);
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(700, audioCtxRef.current.currentTime);
        osc.frequency.exponentialRampToValueAtTime(
          1100,
          audioCtxRef.current.currentTime + 0.3
        );
        gain.gain.setValueAtTime(0.08, audioCtxRef.current.currentTime);
        osc.start();
        osc.stop(audioCtxRef.current.currentTime + 0.35);
      }, 600);
    } catch (e) {
      console.warn("Audio API:", e);
    }
  }, []);

  // Load theme & settings from localStorage on mount
  useEffect(() => {
    const savedTheme = localStorage.getItem("tj-theme");
    const isDark = savedTheme === "dark";
    setDarkMode(isDark);
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.classList.toggle("light", !isDark);

    const savedUrl = localStorage.getItem("tj-firebase-url");
    const isCleared = localStorage.getItem("tj-firebase-cleared") === "1";
    if (savedUrl) {
      setFirebaseUrl(savedUrl);
    } else if (isCleared) {
      setFirebaseUrl("");
    } else {
      setFirebaseUrl(DEFAULT_FIREBASE_URL);
    }

    const savedProv = localStorage.getItem("tj-map-provider") as MapProvider | null;
    if (savedProv) setMapProvider(savedProv);

    const savedKey = localStorage.getItem("tj-map-apikey");
    if (savedKey) setMapApiKey(savedKey);

    const savedCustom = localStorage.getItem("tj-map-customurl");
    if (savedCustom) setCustomTileUrl(savedCustom);
  }, []);

  // Live WIB Clock
  useEffect(() => {
    setClockWib(formatWibTime());
    const id = setInterval(() => {
      setClockWib(formatWibTime());
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Cleanup alarm on unmount
  useEffect(() => {
    return () => {
      stopAlarmSound();
    };
  }, [stopAlarmSound]);

  // Reverse geocoding via OpenStreetMap Nominatim (throttled)
  const updateAddressFromCoords = useCallback(async (lat: number, lng: number) => {
    const coordText = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
    const prev = lastGeocodeRef.current;

    if (prev.lat === null) {
      setAddressSub(`Koordinat: ${coordText}`);
    }

    const now = Date.now();
    const movedEnough =
      prev.lat === null ||
      prev.lng === null ||
      Math.abs(lat - prev.lat) > 0.0005 ||
      Math.abs(lng - prev.lng) > 0.0005;

    if (!movedEnough || now - prev.time < 15000) return;

    lastGeocodeRef.current = { time: now, lat, lng };

    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`
      );
      if (!res.ok) return;
      const geo = await res.json();
      const a = geo.address || {};
      const road =
        a.road || a.pedestrian || a.footway || a.suburb || a.village || "Lokasi GPS";
      const area = [
        a.suburb || a.village || a.neighbourhood,
        a.city || a.town || a.county,
        a.state,
      ]
        .filter(Boolean)
        .join(", ");

      setAddress(road);
      setAddressSub(`${area || "Koordinat: " + coordText} • ${coordText}`);
      setCamOverlay(`${formatWibTime()} • ${road}`);
    } catch {
      setAddress("Koordinat GPS Aktif");
      setAddressSub(coordText);
    }
  }, []);

  // Process incoming Firebase JSON payload
  const processIncomingData = useCallback(
    (d: FirebaseStickData) => {
      if (d.latitude !== undefined && d.longitude !== undefined) {
        const lat = Number(d.latitude);
        const lng = Number(d.longitude);
        if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
          setCoords({ lat, lng });
          setTrail((prev) => {
            const last = prev[prev.length - 1];
            if (last && last[0] === lat && last[1] === lng) return prev;
            return [...prev.slice(-199), [lat, lng]];
          });
          updateAddressFromCoords(lat, lng);
        }
      }

      if (d.jarak_cm !== undefined) {
        setKondisiGerak(d.status_bahaya ? "Waspada Halangan" : "Jalur Aman");
        setKondisiGerakSub(`Jarak sensor: ${d.jarak_cm} cm`);
      }

      if (d.status_bahaya !== undefined) {
        setKondisiZona(d.status_bahaya ? "Terdeteksi Halangan" : "Di zona aman");
        setKondisiZonaSub(
          d.status_bahaya
            ? "Periksa kamera atau sekitar"
            : "Tidak ada halangan dekat"
        );
      }

      if (d.objek_sekitar) {
        setDeteksiTrotoar(d.objek_sekitar);
      }

      if (d.foto) {
        setCamImage(d.foto);
      }

      if (d.battery !== undefined) {
        setBattery(Math.round(Number(d.battery)));
      }

      if (d.sos_aktif !== undefined) {
        const active = Boolean(d.sos_aktif);
        setSosActive(active);
        if (active) {
          setSosTimeTag(formatWibTime());
          playAlarmSound();
        } else {
          setSosHandled(false);
          stopAlarmSound();
        }
      }

      setLastUpdateText(`Diperbarui baru saja (${formatWibTime()})`);
    },
    [playAlarmSound, stopAlarmSound, updateAddressFromCoords]
  );

  // Fetch Firebase data once
  const fetchFirebaseOnce = useCallback(
    async (urlToFetch: string) => {
      if (!urlToFetch) {
        setConnState("idle");
        setConnLabel("Belum Terhubung");
        return { ok: false, hasData: false, error: "URL kosong" };
      }

      try {
        const res = await fetch(urlToFetch);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: FirebaseStickData | null = await res.json();
        if (data) {
          setConnState("online");
          setConnLabel("Online");
          processIncomingData(data);
          return { ok: true, hasData: true, error: "" };
        } else {
          setConnState("waiting");
          setConnLabel("Menunggu Data");
          return { ok: true, hasData: false, error: "" };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Network error";
        setConnState("error");
        setConnLabel(msg);
        return { ok: false, hasData: false, error: msg };
      }
    },
    [processIncomingData]
  );

  // Poll Firebase every 2 seconds
  useEffect(() => {
    if (!firebaseUrl) {
      setConnState("idle");
      setConnLabel("Belum Terhubung");
      return;
    }

    fetchFirebaseOnce(firebaseUrl);
    const id = setInterval(() => {
      fetchFirebaseOnce(firebaseUrl);
    }, 2000);
    return () => clearInterval(id);
  }, [firebaseUrl, fetchFirebaseOnce]);

  // Toggle Dark Mode
  const toggleDarkMode = () => {
    const next = !darkMode;
    setDarkMode(next);
    localStorage.setItem("tj-theme", next ? "dark" : "light");
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.classList.toggle("light", !next);
    addToast(next ? "Mode Gelap diaktifkan" : "Mode Terang diaktifkan", "info");
  };

  // Save settings from modal
  const handleSaveSettings = async (settings: {
    firebaseUrl: string;
    mapProvider: MapProvider;
    mapApiKey: string;
    customTileUrl: string;
  }) => {
    let fb = settings.firebaseUrl.trim().replace(/^["']|["']$/g, "").trim();
    if (fb) {
      if (!fb.startsWith("http")) {
        return {
          ok: false,
          type: "error" as const,
          message: "URL Firebase harus diawali http:// atau https://",
        };
      }
      fb = fb.replace(/\/+$/, "");
      if (!fb.endsWith(".json")) {
        fb += fb.endsWith("/tongkat") ? ".json" : "/tongkat.json";
      }
      localStorage.setItem("tj-firebase-url", fb);
      localStorage.removeItem("tj-firebase-cleared");
      setFirebaseUrl(fb);
    } else {
      localStorage.removeItem("tj-firebase-url");
      localStorage.setItem("tj-firebase-cleared", "1");
      setFirebaseUrl("");
      setConnState("idle");
      setConnLabel("Belum Terhubung");
    }

    setMapProvider(settings.mapProvider);
    setMapApiKey(settings.mapApiKey.trim());
    setCustomTileUrl(settings.customTileUrl.trim());
    localStorage.setItem("tj-map-provider", settings.mapProvider);
    localStorage.setItem("tj-map-apikey", settings.mapApiKey.trim());
    localStorage.setItem("tj-map-customurl", settings.customTileUrl.trim());

    if (fb) {
      const res = await fetchFirebaseOnce(fb);
      if (res.ok) {
        const msg = res.hasData
          ? "Terhubung ke Firebase dan data ESP32 terbaca!"
          : "Terhubung ke Firebase (200 OK), menunggu data dari ESP32.";
        addToast(msg, "success");
        return { ok: true, type: "success" as const, message: msg };
      }
      addToast(`Gagal terhubung ke Firebase (${res.error})`, "danger");
      return {
        ok: false,
        type: "error" as const,
        message: `Gagal terhubung ke Firebase: ${res.error}`,
      };
    }

    addToast("Pengaturan peta diperbarui", "success");
    return {
      ok: true,
      type: "success" as const,
      message: "Pengaturan peta disimpan!",
    };
  };

  const handleResetSettings = () => {
    localStorage.removeItem("tj-firebase-url");
    localStorage.setItem("tj-firebase-cleared", "1");
    localStorage.removeItem("tj-map-provider");
    localStorage.removeItem("tj-map-apikey");
    localStorage.removeItem("tj-map-customurl");
    setFirebaseUrl("");
    setMapProvider("osm");
    setMapApiKey("");
    setCustomTileUrl("");
    setConnState("idle");
    setConnLabel("Belum Terhubung");
  };

  // UI Actions
  const selectRouteTo = (placeName: string, distanceM: number, minutes: number) => {
    setRouteInfo({ placeName, distanceM, minutes });
    setCurrentTab("rute");
  };

  const startRuteNavigation = () => {
    addToast("Memulai navigasi panduan rute...", "success");
    setTimeout(() => setCurrentTab("pantau"), 800);
  };

  const openDetailRekap = (rekap: TripRekap) => {
    setDetailRekap(rekap);
    setCurrentTab("detail-rekap");
  };

  const shareRekap = () => {
    if (navigator.share) {
      navigator.share({
        title: "Rekap Perjalanan Pak Budi",
        text: "Lihat rekap aktivitas perjalanan di TemanJalan",
      });
    } else {
      addToast("Link rekap disalin ke clipboard!", "info");
    }
  };

  const tanganiSos = () => {
    setSosHandled(true);
    setSosHandledTime(formatWibTime());
    stopAlarmSound();
    addToast("Terima kasih! Anda telah merespons panggilan.", "success");
  };

  const openExternalGmaps = () => {
    window.open(
      `https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lng}`,
      "_blank"
    );
  };

  const toggleFullscreenCam = () => {
    if (camImgRef.current?.requestFullscreen) {
      camImgRef.current.requestFullscreen();
    }
  };

  // Connection Badge Styles
  const connBadgeStyles: Record<
    ConnectionState,
    { sidebar: string; card: string; dot: string }
  > = {
    online: {
      sidebar:
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400",
      card: "px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center gap-1",
      dot: "w-1.5 h-1.5 rounded-full bg-emerald-500",
    },
    waiting: {
      sidebar:
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400",
      card: "px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center gap-1",
      dot: "w-1.5 h-1.5 rounded-full bg-amber-500",
    },
    error: {
      sidebar:
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400",
      card: "px-2.5 py-1 rounded-full text-xs font-bold bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center gap-1",
      dot: "w-1.5 h-1.5 rounded-full bg-red-500",
    },
    idle: {
      sidebar:
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400",
      card: "px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center gap-1",
      dot: "w-1.5 h-1.5 rounded-full bg-slate-400",
    },
  };

  const activeBadgeStyle = connBadgeStyles[connState];

  // Nearby places list
  const nearbyPlaces = [
    {
      name: "Taman Dago",
      category: "publik" as const,
      subtitle: "Ruang publik • Jl. Ir. H. Juanda",
      distanceM: 180,
      minutes: 4,
      icon: "fa-tree",
      iconWrap:
        "bg-brand-50 dark:bg-brand-950/60 text-brand-900 dark:text-brand-400",
    },
    {
      name: "Apotek Dago",
      category: "kesehatan" as const,
      subtitle: "Kesehatan • Jl. Ganesa",
      distanceM: 450,
      minutes: 9,
      icon: "fa-plus",
      iconWrap:
        "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400",
    },
    {
      name: "Puskesmas Dago",
      category: "kesehatan" as const,
      subtitle: "Kesehatan • Jl. Ir. H. Juanda",
      distanceM: 800,
      minutes: 16,
      icon: "fa-hospital",
      iconWrap:
        "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400",
    },
  ].filter((p) => {
    const matchCat = placeFilter === "semua" || p.category === placeFilter;
    const matchText =
      !searchQuery.trim() ||
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.subtitle.toLowerCase().includes(searchQuery.toLowerCase());
    return matchCat && matchText;
  });

  const desktopNavClass = (tab: TabId) =>
    currentTab === tab
      ? "w-full flex items-center gap-3.5 px-3.5 py-2.5 rounded-xl text-sm transition bg-brand-50 dark:bg-slate-800 text-brand-900 dark:text-white font-bold"
      : "w-full flex items-center gap-3.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60";

  const mobileNavClass = (tab: TabId) =>
    currentTab === tab
      ? "flex flex-col items-center gap-1 py-1.5 px-3 rounded-xl transition text-brand-900 dark:text-white bg-brand-50 dark:bg-slate-800 font-bold"
      : "flex flex-col items-center gap-1 py-1.5 px-3 rounded-xl transition text-slate-400";

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* ╔══════════════════════════════════════════════════════════════╗ */}
      {/* ║                     DESKTOP SIDEBAR                          ║ */}
      {/* ╚══════════════════════════════════════════════════════════════╝ */}
      <aside className="hidden lg:flex w-64 bg-white dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800 flex-col shrink-0 min-h-screen sticky top-0 h-screen z-30 transition-colors duration-300">
        {/* Logo Header */}
        <div className="p-6 pb-2">
          <div
            className="flex items-center gap-2 cursor-pointer"
            onClick={() => setCurrentTab("pantau")}
          >
            <span className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
              Teman
              <span className="text-brand-900 dark:text-brand-500">Jalan</span>
            </span>
          </div>
          <p className="text-xs text-slate-400 dark:text-slate-500 font-medium mt-0.5">
            Ruang keluarga
          </p>
        </div>

        {/* Navigation Group */}
        <div className="flex-1 px-4 py-6 space-y-1.5 overflow-y-auto">
          <div className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider px-3 mb-2">
            Pemantauan
          </div>

          <button
            onClick={() => setCurrentTab("pantau")}
            className={desktopNavClass("pantau")}
          >
            <i className="far fa-compass text-base w-5 text-center" />
            <span>Pantau lokasi</span>
          </button>

          <button
            onClick={() => setCurrentTab("kamera")}
            className={desktopNavClass("kamera")}
          >
            <i className="fas fa-video text-base w-5 text-center" />
            <span>Kamera langsung</span>
          </button>

          <button
            onClick={() => setCurrentTab("sekitar")}
            className={desktopNavClass("sekitar")}
          >
            <i className="far fa-compass text-base w-5 text-center" />
            <span>Area sekitar</span>
          </button>

          <button
            onClick={() => setCurrentTab("rute")}
            className={desktopNavClass("rute")}
          >
            <i className="fas fa-route text-base w-5 text-center" />
            <span>Rute perjalanan</span>
          </button>

          <button
            onClick={() => setCurrentTab("riwayat")}
            className={desktopNavClass(
              currentTab === "detail-rekap" ? "detail-rekap" : "riwayat"
            )}
          >
            <i className="fas fa-clock-rotate-left text-base w-5 text-center" />
            <span>Riwayat</span>
          </button>

          {/* SOS Sidebar Button */}
          <button
            onClick={() => setCurrentTab("sos")}
            className={
              sosActive
                ? "w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 hover:bg-red-100"
                : currentTab === "sos"
                  ? "w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm transition bg-brand-50 dark:bg-slate-800 text-brand-900 dark:text-white font-bold"
                  : "w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60"
            }
          >
            <div className="flex items-center gap-3.5">
              <i
                className={
                  sosActive
                    ? "fas fa-triangle-exclamation text-base w-5 text-center text-red-600"
                    : "fas fa-shield-halved text-base w-5 text-center text-slate-400 dark:text-slate-500"
                }
              />
              <span>Pusat SOS</span>
            </div>
            {sosActive && (
              <span className="w-5 h-5 rounded-full bg-red-600 text-white text-[11px] font-bold flex items-center justify-center">
                1
              </span>
            )}
          </button>
        </div>

        {/* Device Status Card in Sidebar Bottom */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800">
          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-3.5 border border-slate-100 dark:border-slate-800 relative group">
            <div className="flex items-center justify-between mb-1.5 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <i className="fas fa-wand-magic-sparkles text-slate-400 text-xs shrink-0" />
                <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                  Tongkat Pak Budi
                </span>
              </div>
              <span className={activeBadgeStyle.sidebar}>
                <span className={activeBadgeStyle.dot} /> {connLabel}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              TJ-024 • Baterai {battery}%
            </p>
            <div className="mt-2.5 flex items-center justify-between text-[10px] text-slate-400">
              <span>Akses khusus keluarga</span>
              <button
                onClick={() => setConfigOpen(true)}
                title="Pengaturan Firebase & Peta"
                className="hover:text-slate-700 dark:hover:text-slate-200 p-1"
              >
                <i className="fas fa-gear" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* ╔══════════════════════════════════════════════════════════════╗ */}
      {/* ║                     MAIN CONTENT AREA                        ║ */}
      {/* ╚══════════════════════════════════════════════════════════════╝ */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-6">
        {/* Top Header Bar */}
        <header className="bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 px-4 sm:px-8 py-3.5 sticky top-0 z-20 flex items-center justify-between transition-colors duration-300">
          <div className="flex items-center gap-3">
            <div className="lg:hidden flex items-center gap-2">
              <span className="text-xl font-black text-slate-900 dark:text-white">
                Teman
                <span className="text-brand-900 dark:text-brand-500">
                  Jalan
                </span>
              </span>
            </div>
            <div className="hidden lg:flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>Ruang keluarga</span>
              <span>/</span>
              <span className="text-slate-900 dark:text-white font-semibold">
                {TAB_TITLES[currentTab]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Dark/Light Mode Toggle */}
            <button
              onClick={toggleDarkMode}
              className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 transition"
              title="Ganti Tema Gelap/Terang"
            >
              <i
                className={
                  darkMode
                    ? "fas fa-sun text-xs text-amber-400"
                    : "fas fa-moon text-xs text-slate-600"
                }
              />
            </button>

            {/* SOS Top Pill */}
            <button
              onClick={() => setCurrentTab("sos")}
              className={
                sosActive
                  ? "px-3 py-1.5 rounded-full text-xs font-bold border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 transition flex items-center gap-1.5 animate-pulse shadow-sm"
                  : "px-3 py-1.5 rounded-full text-xs font-semibold border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 transition flex items-center gap-1.5 shadow-sm"
              }
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  sosActive ? "bg-red-600" : "bg-emerald-500"
                }`}
              />
              <span>{sosActive ? "SOS Aktif" : "SOS Aman"}</span>
              {sosActive && (
                <span className="w-4 h-4 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center ml-0.5">
                  1
                </span>
              )}
            </button>

            {/* Time */}
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 rounded-full font-mono">
              {clockWib}
            </div>

            {/* Config trigger */}
            <button
              onClick={() => setConfigOpen(true)}
              className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center text-xs hover:bg-slate-200 dark:hover:bg-slate-700 transition"
              title="Pengaturan"
            >
              <i className="fas fa-gear" />
            </button>
          </div>
        </header>

        {/* Main Inner Container */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {/* ══════════════════════════════════════════════════════════ */}
          {/* TAB 1: PANTAU LOKASI                                      */}
          {/* ══════════════════════════════════════════════════════════ */}
          <section
            className={`space-y-6 ${currentTab === "pantau" ? "" : "hidden"}`}
          >
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Tetap dekat, dari jauh.
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 font-medium">
                Lokasi tongkat dalam satu genggaman
              </p>
            </div>

            {/* SOS Alert Banner (only shown if sosActive) */}
            {sosActive && (
              <div
                onClick={() => setCurrentTab("sos")}
                className="cursor-pointer bg-red-50 dark:bg-red-950/40 border border-red-200/80 dark:border-red-900/60 rounded-2xl p-4 flex items-center justify-between transition hover:bg-red-100/60 shadow-sm animate-pulse"
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
                    <i className="fas fa-triangle-exclamation text-sm" />
                  </div>
                  <div>
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-red-600 dark:text-red-400">
                      Peringatan SOS Darurat
                    </span>
                    <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-white mt-0.5">
                      Pak Budi meminta bantuan
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                      {sosTimeTag} • Klik untuk melihat &amp; menanggapi
                    </p>
                  </div>
                </div>
                <button className="hidden sm:flex px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition shadow-sm shadow-red-600/20">
                  Lihat &amp; tanggapi
                </button>
                <i className="fas fa-chevron-right text-slate-400 sm:hidden" />
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Map Card */}
              <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col">
                <div className="p-4 sm:p-5 pb-3 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
                  <h2 className="font-bold text-base text-slate-900 dark:text-white">
                    Lokasi tongkat
                  </h2>
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>GPS aktif</span>
                  </div>
                </div>

                <div className="relative w-full h-[340px] sm:h-[420px] bg-slate-100 dark:bg-slate-950">
                  <LeafletMap
                    mode="pantau"
                    coords={coords}
                    trail={trail}
                    sosActive={sosActive}
                    darkMode={darkMode}
                    mapProvider={mapProvider}
                    mapApiKey={mapApiKey}
                    customTileUrl={customTileUrl}
                    visible={currentTab === "pantau"}
                    recenterTrigger={recenterTrigger}
                  />

                  <div className="absolute bottom-4 right-4 z-[400] flex flex-col gap-2">
                    <button
                      onClick={() => setRecenterTrigger((n) => n + 1)}
                      className="w-10 h-10 rounded-2xl bg-white dark:bg-slate-900 shadow-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-95 transition"
                      title="Pusatkan posisi"
                    >
                      <i className="fas fa-crosshairs text-sm" />
                    </button>
                  </div>
                  <div className="absolute bottom-4 left-4 z-[400] bg-white/95 dark:bg-slate-900/95 backdrop-blur px-3 py-1.5 rounded-full shadow-sm border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    <span>GPS aktif • akurasi ±5 m</span>
                  </div>
                </div>

                <div className="p-4 sm:p-5 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Lokasi Terkini
                    </p>
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                      {address}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      {addressSub}
                    </p>
                  </div>
                  <div className="text-xs text-slate-400 dark:text-slate-500 font-medium flex items-center gap-1 self-start sm:self-center">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
                    <span>{lastUpdateText}</span>
                  </div>
                </div>
              </div>

              {/* Right Column */}
              <div className="space-y-6">
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-brand-50 dark:bg-brand-950/60 flex items-center justify-center text-brand-900 dark:text-brand-400">
                        <i className="fas fa-wand-magic-sparkles text-sm" />
                      </div>
                      <div>
                        <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                          Tongkat Pak Budi
                        </h3>
                        <p className="text-xs text-slate-400 dark:text-slate-500 font-medium">
                          TJ-024 • Baterai {battery}%
                        </p>
                      </div>
                    </div>
                    <span className={activeBadgeStyle.card}>
                      <span className={activeBadgeStyle.dot} /> {connLabel}
                    </span>
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white px-1">
                    Kondisi saat ini
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-brand-50/70 dark:bg-brand-950/30 border border-brand-100 dark:border-brand-900/40 rounded-2xl p-4">
                      <div className="w-8 h-8 rounded-xl bg-brand-100 dark:bg-brand-900/60 text-brand-900 dark:text-brand-300 flex items-center justify-center mb-2.5">
                        <i className="fas fa-person-walking text-sm" />
                      </div>
                      <p className="font-bold text-sm text-slate-900 dark:text-white">
                        {kondisiGerak}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {kondisiGerakSub}
                      </p>
                    </div>

                    <div className="bg-amber-50/60 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/40 rounded-2xl p-4">
                      <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 flex items-center justify-center mb-2.5">
                        <i className="fas fa-shield-halved text-sm" />
                      </div>
                      <p className="font-bold text-sm text-slate-900 dark:text-white">
                        {kondisiZona}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {kondisiZonaSub}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
                    Informasi perangkat
                  </h3>
                  <div className="flex items-center justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">
                      Perangkat
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      TJ-024
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">
                      Baterai
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {battery}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs py-1">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">
                      Akurasi GPS
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      ±5 m
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <a
                    href="tel:08123456789"
                    className="w-full py-3.5 px-4 rounded-2xl bg-brand-900 hover:bg-brand-950 dark:bg-brand-700 dark:hover:bg-brand-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition shadow-md shadow-brand-900/10"
                  >
                    <i className="fas fa-phone text-xs" />
                    <span>Hubungi Pak Budi</span>
                  </a>
                  <button
                    onClick={() => setCurrentTab("kamera")}
                    className="w-full py-3.5 px-4 rounded-2xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-sm flex items-center justify-center gap-2 transition"
                  >
                    <i className="fas fa-video text-xs" />
                    <span>Lihat kamera</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* ══════════════════════════════════════════════════════════ */}
          {/* TAB 2: KAMERA LANGSUNG                                    */}
          {/* ══════════════════════════════════════════════════════════ */}
          <section
            className={`space-y-6 ${currentTab === "kamera" ? "" : "hidden"}`}
          >
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Lihat dari sudutnya.
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 font-medium">
                Pantau lingkungan lewat kamera tongkat
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-4">
                <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden p-4 sm:p-5">
                  <div className="flex items-center justify-between mb-3.5">
                    <h3 className="font-bold text-base text-slate-900 dark:text-white">
                      Kamera tongkat Pak Budi
                    </h3>
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-full">
                      720p
                    </span>
                  </div>

                  <div className="relative w-full aspect-video bg-slate-900 rounded-2xl overflow-hidden shadow-inner flex items-center justify-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      ref={camImgRef}
                      src={camImage}
                      alt="ESP32 Live Camera"
                      className="w-full h-full object-cover"
                    />

                    <div className="absolute top-3 left-3 flex items-center gap-2">
                      <div className="px-3 py-1 rounded-full bg-brand-900/80 backdrop-blur text-white text-xs font-bold flex items-center gap-1.5 shadow">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                        <span>LIVE</span>
                      </div>
                    </div>

                    <div className="absolute bottom-0 inset-x-0 p-4 bg-gradient-to-t from-black/80 via-black/40 to-transparent text-white">
                      <p className="text-xs sm:text-sm font-semibold">
                        {camOverlay}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between mt-4 px-2">
                    <div className="flex items-center gap-3">
                      <button className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 transition">
                        <i className="fas fa-pause text-xs" />
                      </button>
                      <div className="flex items-center gap-2">
                        <i className="fas fa-wifi text-emerald-600 text-sm" />
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            Terhubung
                          </p>
                          <p className="text-[10px] text-slate-400 font-medium">
                            Jeda tayang ±2 detik
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                        title="Audio"
                      >
                        <i className="fas fa-volume-high text-xs" />
                      </button>
                      <button
                        onClick={toggleFullscreenCam}
                        className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                        title="Layar penuh"
                      >
                        <i className="fas fa-expand text-xs" />
                      </button>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-400 dark:text-slate-500 text-center font-medium">
                  Kamera tidak menggantikan kewaspadaan pengguna.
                </p>
              </div>

              <div className="space-y-6">
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                  <div>
                    <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                      Kondisi terpantau
                    </h3>
                    <p className="text-xs text-slate-400 dark:text-slate-500 font-medium mt-0.5">
                      Gambaran lingkungan dari kamera
                    </p>
                  </div>

                  <div className="bg-brand-50/70 dark:bg-brand-950/30 border border-brand-100 dark:border-brand-900/40 rounded-2xl p-4 flex items-start gap-3">
                    <div className="w-8 h-8 rounded-xl bg-brand-100 dark:bg-brand-900/60 text-brand-900 dark:text-brand-300 flex items-center justify-center shrink-0 mt-0.5">
                      <i className="fas fa-person-walking text-sm" />
                    </div>
                    <div>
                      <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                        Trotoar di depan
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {deteksiTrotoar}
                      </p>
                    </div>
                  </div>

                  <div className="bg-amber-50/60 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/40 rounded-2xl p-4 flex items-start gap-3">
                    <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                      <i className="fas fa-car text-sm" />
                    </div>
                    <div>
                      <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                        Lalu lintas ringan
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Tetap waspada saat menyeberang
                      </p>
                    </div>
                  </div>

                  <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 flex items-start gap-3">
                    <i className="fas fa-lock text-slate-400 text-xs mt-1 shrink-0" />
                    <div>
                      <h4 className="font-bold text-xs text-slate-800 dark:text-slate-200">
                        Hanya untuk keluarga
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        Kamera dibagikan atas persetujuan Pak Budi untuk
                        keamanan perjalanan.
                      </p>
                    </div>
                  </div>
                </div>

                <a
                  href="tel:08123456789"
                  className="w-full py-3.5 px-4 rounded-2xl bg-brand-900 hover:bg-brand-950 dark:bg-brand-700 dark:hover:bg-brand-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition shadow-md shadow-brand-900/10"
                >
                  <i className="fas fa-phone text-xs" />
                  <span>Hubungi Pak Budi</span>
                </a>
              </div>
            </div>
          </section>

          {/* ══════════════════════════════════════════════════════════ */}
          {/* TAB 3: AREA SEKITAR                                       */}
          {/* ══════════════════════════════════════════════════════════ */}
          <section
            className={`space-y-6 ${currentTab === "sekitar" ? "" : "hidden"}`}
          >
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Kenali area sekitar.
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 font-medium">
                Tempat penting di dekat Pak Budi
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari tempat di sekitar Pak Budi"
                  className="w-full pl-11 pr-4 py-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-900"
                />
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
                {(
                  [
                    { id: "semua", label: "Semua" },
                    { id: "kesehatan", label: "Kesehatan" },
                    { id: "publik", label: "Ruang publik" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setPlaceFilter(f.id)}
                    className={
                      placeFilter === f.id
                        ? "px-5 py-2.5 rounded-full text-xs font-bold bg-brand-900 text-white whitespace-nowrap"
                        : "px-5 py-2.5 rounded-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    }
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col">
                <div className="p-4 sm:p-5 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">
                    Area sekitar Pak Budi
                  </h3>
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-full">
                    Radius 1 km
                  </span>
                </div>
                <div className="relative w-full h-[360px] sm:h-[420px] bg-slate-100 dark:bg-slate-950">
                  <LeafletMap
                    mode="sekitar"
                    coords={coords}
                    darkMode={darkMode}
                    mapProvider={mapProvider}
                    mapApiKey={mapApiKey}
                    customTileUrl={customTileUrl}
                    visible={currentTab === "sekitar"}
                  />
                </div>
                <div className="p-4 text-xs text-slate-400 dark:text-slate-500 flex items-center gap-2 border-t border-slate-100 dark:border-slate-800">
                  <i className="fas fa-location-dot text-brand-900 dark:text-brand-500" />
                  <span>Dari lokasi tongkat • Jarak &amp; estimasi jalan kaki</span>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between px-1">
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">
                    Dekat dari Pak Budi
                  </h3>
                  <span className="text-xs text-slate-400 font-medium">
                    {nearbyPlaces.length} tempat
                  </span>
                </div>

                {nearbyPlaces.map((place) => (
                  <div
                    key={place.name}
                    onClick={() =>
                      selectRouteTo(place.name, place.distanceM, place.minutes)
                    }
                    className="cursor-pointer bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 hover:border-brand-500 shadow-sm transition flex items-center justify-between group"
                  >
                    <div className="flex items-center gap-3.5">
                      <div
                        className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${place.iconWrap}`}
                      >
                        <i className={`fas ${place.icon} text-base`} />
                      </div>
                      <div>
                        <h4 className="font-bold text-sm text-slate-900 dark:text-white group-hover:text-brand-900 dark:group-hover:text-brand-400 transition">
                          {place.name}
                        </h4>
                        <p className="text-xs text-slate-400 dark:text-slate-500 font-medium mt-0.5">
                          {place.subtitle}
                        </p>
                        <p className="text-xs font-semibold text-brand-900 dark:text-brand-400 mt-1">
                          {place.distanceM} m • ±{place.minutes} menit berjalan
                        </p>
                      </div>
                    </div>
                    <i className="fas fa-chevron-right text-slate-400 group-hover:translate-x-1 transition text-xs" />
                  </div>
                ))}

                <p className="text-xs text-slate-400 dark:text-slate-500 px-1 font-medium">
                  Pilih tempat untuk melihat rute perjalanan.
                </p>
              </div>
            </div>
          </section>

          {/* ══════════════════════════════════════════════════════════ */}
          {/* TAB 4: RUTE PERJALANAN                                    */}
          {/* ══════════════════════════════════════════════════════════ */}
          <section
            className={`space-y-6 ${currentTab === "rute" ? "" : "hidden"}`}
          >
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Temani sampai tujuan.
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 font-medium">
                Rencanakan perjalanan bersama
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-4">
                <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col">
                  <div className="p-4 sm:p-5 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
                    <h3 className="font-bold text-base text-slate-900 dark:text-white">
                      Rute jalan kaki
                    </h3>
                    <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/60 px-3 py-1 rounded-full">
                      Disarankan
                    </span>
                  </div>
                  <div className="relative w-full h-[340px] sm:h-[400px] bg-slate-100 dark:bg-slate-950">
                    <LeafletMap
                      mode="rute"
                      coords={coords}
                      darkMode={darkMode}
                      mapProvider={mapProvider}
                      mapApiKey={mapApiKey}
                      customTileUrl={customTileUrl}
                      visible={currentTab === "rute"}
                    />
                  </div>
                  <div className="p-5 bg-brand-900 dark:bg-brand-950 text-white rounded-b-3xl grid grid-cols-3 divide-x divide-white/10 text-center">
                    <div>
                      <p className="text-xl sm:text-2xl font-black">
                        {routeInfo.minutes} menit
                      </p>
                      <p className="text-xs text-white/70 font-medium mt-0.5">
                        Waktu tempuh
                      </p>
                    </div>
                    <div>
                      <p className="text-xl sm:text-2xl font-black">
                        {routeInfo.distanceM} m
                      </p>
                      <p className="text-xs text-white/70 font-medium mt-0.5">
                        Jarak
                      </p>
                    </div>
                    <div>
                      <p className="text-xl sm:text-2xl font-black">
                        ±{Math.round(routeInfo.distanceM / 0.7)}
                      </p>
                      <p className="text-xs text-white/70 font-medium mt-0.5">
                        Langkah
                      </p>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-400 dark:text-slate-500 font-medium">
                  Langkah bergantung pada panjang langkah pengguna.
                </p>
              </div>

              <div className="space-y-5">
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-2">
                    Rencanakan perjalanan
                  </h3>

                  <div className="relative pl-6 space-y-4 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
                    <div className="relative">
                      <span className="absolute -left-6 top-1 w-2.5 h-2.5 rounded-full bg-brand-900 dark:bg-brand-500 border-2 border-white dark:border-slate-900 shadow" />
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Dari Lokasi Tongkat
                      </p>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        Pak Budi • {address}
                      </p>
                    </div>
                    <div className="relative">
                      <span className="absolute -left-6 top-1 w-2.5 h-2.5 rounded-full bg-amber-500 border-2 border-white dark:border-slate-900 shadow" />
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Tujuan
                      </p>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {routeInfo.placeName}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white px-1">
                    Petunjuk perjalanan
                  </h3>

                  <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-start gap-3.5">
                    <div className="w-9 h-9 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-900 dark:text-brand-400 flex items-center justify-center shrink-0">
                      <i className="fas fa-arrow-up text-sm" />
                    </div>
                    <div>
                      <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                        Lurus sejauh 300 m
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Ikuti Jl. Ir. H. Juanda
                      </p>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-start gap-3.5">
                    <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <i className="fas fa-arrow-turn-down -rotate-90 text-sm" />
                    </div>
                    <div>
                      <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                        Belok kanan, lanjut 150 m
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {routeInfo.placeName} berada di sebelah kiri
                      </p>
                    </div>
                  </div>

                  <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-2xl p-3.5 flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-300 font-medium">
                    <i className="fas fa-triangle-exclamation text-amber-600" />
                    <span>1 penyeberangan • Konfirmasi kondisi jalan</span>
                  </div>
                </div>

                <button
                  onClick={startRuteNavigation}
                  className="w-full py-3.5 px-4 rounded-2xl bg-brand-900 hover:bg-brand-950 dark:bg-brand-700 dark:hover:bg-brand-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition shadow-md shadow-brand-900/10"
                >
                  <i className="fas fa-person-walking text-sm" />
                  <span>Mulai pantau perjalanan</span>
                </button>
              </div>
            </div>
          </section>

          {/* ══════════════════════════════════════════════════════════ */}
          {/* TAB 5: RIWAYAT PERJALANAN                                 */}
          {/* ══════════════════════════════════════════════════════════ */}
          <section
            className={`space-y-6 ${currentTab === "riwayat" ? "" : "hidden"}`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                  Jejak perjalanan.
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 font-medium">
                  Lihat kembali aktivitas harian Pak Budi
                </p>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto">
                <div className="flex items-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-3 py-1.5 shadow-sm text-xs font-bold text-slate-700 dark:text-slate-300 gap-3">
                  <button className="hover:text-brand-900 dark:hover:text-white">
                    <i className="fas fa-chevron-left text-[10px]" />
                  </button>
                  <span>Kamis, 26 November 2026</span>
                  <button className="hover:text-brand-900 dark:hover:text-white">
                    <i className="fas fa-chevron-right text-[10px]" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button className="px-5 py-2 rounded-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50">
                Hari ini
              </button>
              <button className="px-5 py-2 rounded-full text-xs font-bold bg-brand-900 dark:bg-brand-700 text-white">
                Kemarin
              </button>
              <button className="px-5 py-2 rounded-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 flex items-center gap-1.5">
                <i className="far fa-calendar text-[11px]" />
                <span>Pilih tanggal</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="bg-brand-900 dark:bg-brand-950 text-white rounded-3xl p-5 flex flex-col justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-white/70">
                  Rekap Kemarin
                </span>
                <div className="mt-4">
                  <p className="text-2xl font-black">3 perjalanan</p>
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                <span className="text-xs text-slate-400 font-medium">
                  Total jarak
                </span>
                <div className="mt-3">
                  <p className="text-2xl font-black text-slate-900 dark:text-white">
                    1,8 km
                  </p>
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                <span className="text-xs text-slate-400 font-medium">
                  Waktu berjalan
                </span>
                <div className="mt-3">
                  <p className="text-2xl font-black text-slate-900 dark:text-white">
                    36 mnt
                  </p>
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                <span className="text-xs text-slate-400 font-medium">
                  Langkah
                </span>
                <div className="mt-3">
                  <p className="text-2xl font-black text-slate-900 dark:text-white">
                    ±2.570
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden p-5 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                <h3 className="font-bold text-base text-slate-900 dark:text-white">
                  Perjalanan Pak Budi
                </h3>
                <span className="text-xs text-slate-400 font-medium">
                  3 perjalanan • WIB
                </span>
              </div>

              <div className="space-y-3">
                {[
                  {
                    title: "Rumah → Taman Dago",
                    dateStr: "07.00 – 07.12",
                    jarak: "600 m",
                    durasi: "12 menit",
                    langkah: "±860",
                  },
                  {
                    title: "Taman Dago → Apotek Dago",
                    dateStr: "07.30 – 07.39",
                    jarak: "450 m",
                    durasi: "9 menit",
                    langkah: "±640",
                  },
                  {
                    title: "Apotek Dago → Rumah",
                    dateStr: "07.50 – 08.05",
                    jarak: "750 m",
                    durasi: "15 menit",
                    langkah: "±1.070",
                  },
                ].map((trip) => (
                  <div
                    key={trip.title}
                    onClick={() => openDetailRekap(trip)}
                    className="cursor-pointer p-4 rounded-2xl border border-slate-100 dark:border-slate-800 hover:border-brand-500 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition flex items-center justify-between"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0">
                        <i className="fas fa-person-walking text-sm" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-400">
                            {trip.dateStr}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                            ✓ Selesai
                          </span>
                        </div>
                        <h4 className="font-bold text-sm text-slate-900 dark:text-white mt-0.5">
                          {trip.title}
                        </h4>
                        <p className="text-xs text-slate-400 font-medium">
                          {trip.jarak} • {trip.durasi} • {trip.langkah} langkah
                        </p>
                      </div>
                    </div>
                    <i className="fas fa-chevron-right text-slate-400 text-xs" />
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* ══════════════════════════════════════════════════════════ */}
          {/* TAB 5B: DETAIL REKAP PERJALANAN                           */}
          {/* ══════════════════════════════════════════════════════════ */}
          <section
            className={`space-y-6 ${
              currentTab === "detail-rekap" ? "" : "hidden"
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                  Rekap perjalanan.
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 font-medium">
                  Rute, waktu, dan tempat yang dikunjungi
                </p>
              </div>
              <button
                onClick={() => setCurrentTab("riwayat")}
                className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-2 rounded-xl hover:bg-slate-50 transition"
              >
                <i className="fas fa-arrow-left" />
                <span>Kembali ke riwayat</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-4">
                <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col">
                  <div className="p-5 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <h3 className="font-extrabold text-base text-slate-900 dark:text-white">
                        {detailRekap.title}
                      </h3>
                      <p className="text-xs text-slate-400 font-medium mt-0.5">
                        26 Nov 2026 • {detailRekap.dateStr} WIB
                      </p>
                    </div>
                    <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1 rounded-full">
                      ✓ Selesai
                    </span>
                  </div>
                  <div className="relative w-full h-[360px] bg-slate-100 dark:bg-slate-950">
                    <LeafletMap
                      mode="rekap"
                      coords={coords}
                      darkMode={darkMode}
                      mapProvider={mapProvider}
                      mapApiKey={mapApiKey}
                      customTileUrl={customTileUrl}
                      visible={currentTab === "detail-rekap"}
                    />
                  </div>
                  <div className="p-5 bg-white dark:bg-slate-900 grid grid-cols-3 divide-x divide-slate-100 dark:divide-slate-800 text-center border-t border-slate-100 dark:border-slate-800">
                    <div>
                      <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                        {detailRekap.jarak}
                      </p>
                      <p className="text-xs text-slate-400 font-medium mt-0.5">
                        Jarak ditempuh
                      </p>
                    </div>
                    <div>
                      <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                        {detailRekap.durasi}
                      </p>
                      <p className="text-xs text-slate-400 font-medium mt-0.5">
                        Durasi
                      </p>
                    </div>
                    <div>
                      <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                        {detailRekap.langkah}
                      </p>
                      <p className="text-xs text-slate-400 font-medium mt-0.5">
                        Langkah
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-5">
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                    Linimasa perjalanan
                  </h3>
                  <div className="relative pl-6 space-y-5 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800 text-xs">
                    <div className="relative">
                      <span className="absolute -left-6 top-1 w-2.5 h-2.5 rounded-full bg-brand-900 dark:bg-brand-500 border-2 border-white dark:border-slate-900" />
                      <span className="font-bold text-slate-400">07.30</span>
                      <h4 className="font-bold text-slate-900 dark:text-white mt-0.5">
                        Berangkat dari Taman Dago
                      </h4>
                      <p className="text-slate-500 dark:text-slate-400 text-[11px]">
                        Mulai berjalan menuju apotek
                      </p>
                    </div>
                    <div className="relative">
                      <span className="absolute -left-6 top-1 w-2.5 h-2.5 rounded-full bg-slate-400 border-2 border-white dark:border-slate-900" />
                      <span className="font-bold text-slate-400">07.34</span>
                      <h4 className="font-bold text-slate-900 dark:text-white mt-0.5">
                        Melewati Jl. Ir. H. Juanda
                      </h4>
                      <p className="text-slate-500 dark:text-slate-400 text-[11px]">
                        Melanjutkan ke Jl. Ganesa
                      </p>
                    </div>
                    <div className="relative">
                      <span className="absolute -left-6 top-1 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white dark:border-slate-900" />
                      <span className="font-bold text-slate-400">07.39</span>
                      <h4 className="font-bold text-slate-900 dark:text-white mt-0.5">
                        Tiba di Apotek Dago
                      </h4>
                      <p className="text-slate-500 dark:text-slate-400 text-[11px]">
                        Perjalanan selesai
                      </p>
                    </div>
                  </div>
                </div>

                <button
                  onClick={shareRekap}
                  className="w-full py-3.5 px-4 rounded-2xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 font-bold text-sm flex items-center justify-center gap-2 transition"
                >
                  <i className="fas fa-share-nodes text-xs" />
                  <span>Bagikan rekap perjalanan</span>
                </button>
              </div>
            </div>
          </section>

          {/* ══════════════════════════════════════════════════════════ */}
          {/* TAB 6: PUSAT SOS / PERINGATAN SOS                         */}
          {/* ══════════════════════════════════════════════════════════ */}
          <section
            className={`space-y-6 ${currentTab === "sos" ? "" : "hidden"}`}
          >
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Pusat Peringatan SOS
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 font-medium">
                Pemantauan tombol darurat dan respon cepat
              </p>
            </div>

            {!sosActive ? (
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-7 border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xl shrink-0">
                    <i className="fas fa-shield-check" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 rounded-full">
                      Kondisi Terkendali
                    </span>
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white mt-1">
                      Tidak ada panggilan darurat aktif
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                      Tombol SOS tongkat TJ-024 siap menerima panggilan kapan
                      pun pengguna membutuhkan bantuan.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-danger-700 text-white rounded-3xl p-6 sm:p-7 shadow-lg shadow-danger-700/20 relative overflow-hidden animate-pulse">
                <div className="flex items-start justify-between relative z-10">
                  <div>
                    <span className="text-[11px] font-black tracking-wider uppercase bg-white/20 px-3 py-1 rounded-full">
                      SOS Diterima dari ESP32
                    </span>
                    <h2 className="text-2xl sm:text-4xl font-black mt-3 tracking-tight">
                      Pak Budi meminta bantuan!
                    </h2>
                    <p className="text-xs sm:text-sm text-white/90 font-medium mt-1">
                      Tombol darurat tongkat TJ-024 • {sosTimeTag}
                    </p>
                  </div>
                  <i className="fas fa-triangle-exclamation text-4xl sm:text-5xl text-white/90" />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col">
                <div className="p-4 sm:p-5 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">
                    Lokasi GPS Terkini
                  </h3>
                  <span
                    className={
                      sosActive
                        ? "text-xs font-semibold text-red-600 bg-red-50 dark:bg-red-950/60 px-3 py-1 rounded-full animate-pulse"
                        : "text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-full"
                    }
                  >
                    {sosActive ? "Pin Darurat SOS" : "Kondisi Normal"}
                  </span>
                </div>
                <div className="relative w-full h-[340px] sm:h-[400px] bg-slate-100 dark:bg-slate-950">
                  <LeafletMap
                    mode="sos"
                    coords={coords}
                    sosActive={sosActive}
                    darkMode={darkMode}
                    mapProvider={mapProvider}
                    mapApiKey={mapApiKey}
                    customTileUrl={customTileUrl}
                    visible={currentTab === "sos"}
                  />
                </div>
                <div className="p-4 sm:p-5 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800">
                  <h4 className="font-extrabold text-base text-slate-900 dark:text-white">
                    {address}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                    {addressSub} • Diperbarui baru saja
                  </p>
                </div>
              </div>

              <div className="space-y-5">
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                    Tanggapan keluarga
                  </h3>
                  <div
                    className={
                      sosHandled
                        ? "bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-4 flex items-start gap-3"
                        : "bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 flex items-start gap-3"
                    }
                  >
                    <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 mt-0.5">
                      <i className="far fa-circle-check text-xs" />
                    </div>
                    <div>
                      <h4
                        className={
                          sosHandled
                            ? "font-bold text-xs text-emerald-800 dark:text-emerald-300"
                            : "font-bold text-xs text-slate-900 dark:text-white"
                        }
                      >
                        {sosHandled
                          ? "Keluarga telah merespons"
                          : "Sistem siap memantau"}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {sosHandled
                          ? `Anda menandai sedang menangani panggilan ini pada ${sosHandledTime}`
                          : "Jika ada tombol SOS ditekan di tongkat, alarm akan langsung berbunyi di sini."}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={tanganiSos}
                    disabled={sosHandled}
                    className={
                      sosHandled
                        ? "w-full py-3.5 px-4 rounded-2xl bg-emerald-600 text-white font-bold text-sm flex items-center justify-center gap-2 transition shadow"
                        : "w-full py-3.5 px-4 rounded-2xl bg-brand-900 hover:bg-brand-950 dark:bg-brand-700 dark:hover:bg-brand-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition shadow"
                    }
                  >
                    <i className="fas fa-check" />
                    <span>
                      {sosHandled
                        ? "Sedang ditangani oleh Anda"
                        : "Saya tangani"}
                    </span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  <span className="text-xs font-bold text-slate-400 px-1 uppercase tracking-wider">
                    Tindakan cepat
                  </span>
                  <a
                    href="tel:08123456789"
                    className="w-full py-3.5 px-4 rounded-2xl bg-brand-900 hover:bg-brand-950 dark:bg-brand-700 dark:hover:bg-brand-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition shadow"
                  >
                    <i className="fas fa-phone text-xs" />
                    <span>Hubungi Pak Budi</span>
                  </a>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      onClick={() => setCurrentTab("kamera")}
                      className="py-3 px-3 rounded-2xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 transition"
                    >
                      <i className="fas fa-video text-xs" />
                      <span>Lihat kamera</span>
                    </button>
                    <button
                      onClick={openExternalGmaps}
                      className="py-3 px-3 rounded-2xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 transition"
                    >
                      <i className="fas fa-location-arrow text-xs" />
                      <span>Arah ke lokasi</span>
                    </button>
                  </div>
                </div>

                <div className="text-center pt-2">
                  <a
                    href="tel:112"
                    className="text-xs font-bold text-red-600 hover:underline"
                  >
                    Hubungi layanan darurat setempat (112)
                  </a>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    Konfirmasi kondisi Pak Budi. Bantuan darurat tidak dipanggil
                    otomatis oleh aplikasi.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </main>
      </div>

      {/* ╔══════════════════════════════════════════════════════════════╗ */}
      {/* ║                     MOBILE BOTTOM NAV                        ║ */}
      {/* ╚══════════════════════════════════════════════════════════════╝ */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 px-2 py-1.5 z-40 flex items-center justify-around pb-safe transition-colors duration-300">
        <button
          onClick={() => setCurrentTab("pantau")}
          className={mobileNavClass("pantau")}
        >
          <i className="fas fa-location-dot text-base" />
          <span className="text-[10px] font-semibold">Pantau</span>
        </button>

        <button
          onClick={() => setCurrentTab("kamera")}
          className={mobileNavClass("kamera")}
        >
          <i className="fas fa-video text-base" />
          <span className="text-[10px] font-semibold">Kamera</span>
        </button>

        <button
          onClick={() => setCurrentTab("sekitar")}
          className={mobileNavClass("sekitar")}
        >
          <i className="far fa-compass text-base" />
          <span className="text-[10px] font-semibold">Sekitar</span>
        </button>

        <button
          onClick={() => setCurrentTab("rute")}
          className={mobileNavClass("rute")}
        >
          <i className="fas fa-route text-base" />
          <span className="text-[10px] font-semibold">Rute</span>
        </button>

        <button
          onClick={() => setCurrentTab("riwayat")}
          className={mobileNavClass(
            currentTab === "detail-rekap" ? "detail-rekap" : "riwayat"
          )}
        >
          <i className="fas fa-clock-rotate-left text-base" />
          <span className="text-[10px] font-semibold">Riwayat</span>
        </button>
      </nav>

      {/* Settings Modal */}
      <ConfigModal
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        firebaseUrl={firebaseUrl}
        mapProvider={mapProvider}
        mapApiKey={mapApiKey}
        customTileUrl={customTileUrl}
        onSave={handleSaveSettings}
        onReset={handleResetSettings}
      />

      {/* Toast Container */}
      <div className="fixed top-5 right-5 z-[9999] flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-2.5 rounded-2xl shadow-lg text-white text-xs font-bold transition-all duration-300 pointer-events-auto flex items-center gap-2 ${
              t.type === "success"
                ? "bg-brand-900"
                : t.type === "danger"
                  ? "bg-red-600"
                  : "bg-slate-800 dark:bg-slate-700"
            }`}
          >
            <i className="fas fa-circle-check" />
            <span>{t.msg}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
