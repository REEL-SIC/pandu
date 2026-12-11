"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import AuthScreen from "./AuthScreen";
import TwsVoiceCompanion from "./TwsVoiceCompanion";
import {
  DEFAULT_COORDS,
  DEFAULT_STICK_CODE,
  deriveEdgeAiPrediction,
  getRouteDashboardFirebaseUrl,
  getStickFirebaseUrl,
  getStickOwnerFirebaseUrl,
  getUserFirebaseUrl,
  isValidStickCode,
  type AccountMode,
  type ConnectionState,
  type Coords,
  type EdgeAiPrediction,
  type FirebaseStickData,
  type RouteDashboardSync,
  type StickOwnerRecord,
  type ToastItem,
  type UserAccount,
} from "@/types/pandu";
import {
  hydrateSessionAccount,
  isStickSosAction,
  isStickTelemetryFresh,
  mergeFirebaseSseEvent,
  type StickLivenessState,
} from "@/lib/stick-sync";

const LeafletMap = dynamic(() => import("./LeafletMap"), { ssr: false });

const ACCOUNTS_KEY = "tj_accounts_v1";
const SESSION_KEY = "tj_session_v1";

type InnerPanel = "cane" | "smart-cane" | "account";
type AccountModal = "none" | "profile" | "password" | "cane-id" | "settings";
type AppScreen = "dashboard" | "reset-password";

interface SosLogEntry {
  id: string;
  timestamp: string;
  stickUserName: string;
  stickCode: string;
  coords: Coords;
  address: string | null;
  status: "aktif" | "ditangani";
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
  return `${(meters / 1000).toFixed(1).replace(".", ",")} Km`;
}

function CaneIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M18.5 5.5a2.1 2.1 0 0 0-3 0L5 16" />
      <path d="M5 16l-1.5 1.5" />
      <path d="M14.5 6.5l3 3" />
    </svg>
  );
}

export default function PanduApp() {
  // Auth & Theme state
  const [hydrated, setHydrated] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [darkMode, setDarkMode] = useState(false);

  // Inner Dashboard Navigation
  const [screen, setScreen] = useState<AppScreen>("dashboard");
  const [activePanel, setActivePanel] = useState<InnerPanel>("cane");
  const [accountModal, setAccountModal] = useState<AccountModal>("none");
  const [isMapFullscreen, setIsMapFullscreen] = useState(false);
  const [mobileCameraOpen, setMobileCameraOpen] = useState(false);
  const [mobileSheetExpanded, setMobileSheetExpanded] = useState(false);
  const [sheetOffsetY, setSheetOffsetY] = useState<number | null>(null);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);

  // Account sub-card form states
  const [editFullName, setEditFullName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editAvatarUrl, setEditAvatarUrl] = useState<string | undefined>(
    undefined
  );
  const [editPassword, setEditPassword] = useState("");
  const [editStickUserName, setEditStickUserName] = useState("");
  const [editStickCode, setEditStickCode] = useState("");

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const sheetTouchStartYRef = useRef<number | null>(null);
  const sheetStartOffsetRef = useRef<number>(0);
  const sheetMaxOffsetRef = useRef<number>(180);
  const sheetRef = useRef<HTMLDivElement | null>(null);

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
  const firebaseUrl = getStickFirebaseUrl(
    currentUser?.stickCode || DEFAULT_STICK_CODE
  );
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("idle");
  const [gpsActive, setGpsActive] = useState(false);
  const [coords, setCoords] = useState<Coords>(DEFAULT_COORDS);
  const [startCoords, setStartCoords] = useState<Coords | null>(null);
  const [trail, setTrail] = useState<[number, number][]>([]);
  const [battery, setBattery] = useState<number | null>(null);
  const [jarakCm, setJarakCm] = useState<number | null>(null);
  const [distanceHistory, setDistanceHistory] = useState<number[]>([]);
  const [objekSekitar, setObjekSekitar] = useState("Menunggu data sensor...");
  const [edgeAi, setEdgeAi] = useState<EdgeAiPrediction>(() =>
    deriveEdgeAiPrediction(null)
  );
  const [aksiTombol, setAksiTombol] = useState<string | undefined>(undefined);
  const [aksiTs, setAksiTs] = useState<number | undefined>(undefined);
  const [aksiSeq, setAksiSeq] = useState<number | undefined>(undefined);
  const [routeComparison, setRouteComparison] =
    useState<RouteDashboardSync | null>(null);
  const [isDesktopViewport, setIsDesktopViewport] = useState(true);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [addressFull, setAddressFull] = useState<string | null>(null);
  const [destinationText, setDestinationText] = useState<string | null>(null);
  const [sosActive, setSosActive] = useState(false);
  const [sosTime, setSosTime] = useState("");
  const [sosHistory, setSosHistory] = useState<SosLogEntry[]>([]);
  const [sosNotifOpen, setSosNotifOpen] = useState(false);
  const [unreadSosCount, setUnreadSosCount] = useState(0);
  const [forceMonitorView, setForceMonitorView] = useState(false);

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const lastGeocodeRef = useRef<{ lat: number; lng: number }>({
    lat: 0,
    lng: 0,
  });
  const prevSosRef = useRef(false);
  const prevSosHistoryRef = useRef(false);
  const toastIdRef = useRef(0);
  const liveStickDataRef = useRef<FirebaseStickData | null>(null);
  const livenessStateRef = useRef<StickLivenessState>({
    lastSignature: null,
    lastChangedAtMs: 0,
  });

  // Muat & simpan riwayat SOS per ID tongkat (khusus Mode Keluarga)
  const activeStickCodeForSos = (
    currentUser?.stickCode || DEFAULT_STICK_CODE
  )
    .trim()
    .toUpperCase();
  const activeStickUserForSos =
    currentUser?.stickUserName || currentUser?.deviceName || "Pengguna";

  useEffect(() => {
    try {
      const raw = localStorage.getItem(
        `tj_sos_history_${activeStickCodeForSos}`
      );
      if (raw) {
        const parsed = JSON.parse(raw) as SosLogEntry[];
        if (Array.isArray(parsed)) setSosHistory(parsed);
      } else {
        setSosHistory([]);
      }
    } catch {
      setSosHistory([]);
    }
  }, [activeStickCodeForSos]);

  useEffect(() => {
    const wasActive = prevSosHistoryRef.current;
    prevSosHistoryRef.current = sosActive;
    if (sosActive && !wasActive) {
      const entry: SosLogEntry = {
        id: `sos-${Date.now()}`,
        timestamp: new Date().toLocaleString("id-ID", {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        }),
        stickUserName: activeStickUserForSos,
        stickCode: activeStickCodeForSos,
        coords,
        address: addressFull,
        status: "aktif",
      };
      setSosHistory((prev) => {
        const next = [entry, ...prev].slice(0, 20);
        try {
          localStorage.setItem(
            `tj_sos_history_${activeStickCodeForSos}`,
            JSON.stringify(next)
          );
        } catch {
          // ignore
        }
        return next;
      });
      setUnreadSosCount((c) => c + 1);
    } else if (!sosActive && wasActive) {
      setSosHistory((prev) => {
        const next = prev.map((item) =>
          item.status === "aktif"
            ? { ...item, status: "ditangani" as const }
            : item
        );
        try {
          localStorage.setItem(
            `tj_sos_history_${activeStickCodeForSos}`,
            JSON.stringify(next)
          );
        } catch {
          // ignore
        }
        return next;
      });
    }
  }, [
    sosActive,
    activeStickUserForSos,
    activeStickCodeForSos,
    coords,
    addressFull,
  ]);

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
      const restored = hydrateSessionAccount(rawSession);
      if (restored) {
        setCurrentUser(restored);
      }
    } catch {
      // ignore
    }
    setHydrated(true);
  }, []);

  // Track responsive breakpoint once so TwsVoiceCompanion never mounts twice simultaneously
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(min-width: 768px)");
    const syncViewport = () => setIsDesktopViewport(mq.matches);
    syncViewport();
    mq.addEventListener?.("change", syncViewport);
    return () => mq.removeEventListener?.("change", syncViewport);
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
      if (data?.display_name) {
        const compact = String(data.display_name)
          .split(",")
          .slice(0, 5)
          .join(",")
          .trim();
        setAddressFull(compact);
      }
    } catch {
      // ignore network error
    }
  }, []);

  // Apply Firebase data from real ESP32
  const applyFirebaseData = useCallback(
    (data: FirebaseStickData) => {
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
        setStartCoords((prev) => prev || { lat: newLat, lng: newLng });
        setTrail((prev) => {
          const last = prev[prev.length - 1];
          if (
            !last ||
            Math.abs(last[0] - newLat) > 0.00001 ||
            Math.abs(last[1] - newLng) > 0.00001
          ) {
            return [...prev, [newLat, newLng] as [number, number]].slice(-200);
          }
          return prev;
        });
        reverseGeocode(newLat, newLng);
      }

      if (typeof data.battery === "number") {
        setBattery(data.battery);
      }
      if (typeof data.jarak_cm === "number") {
        setJarakCm(data.jarak_cm);
        setDistanceHistory((prev) => [...prev, data.jarak_cm!].slice(-20));
      }
      if (typeof data.objek_sekitar === "string" && data.objek_sekitar) {
        setObjekSekitar(data.objek_sekitar);
      }
      setEdgeAi(deriveEdgeAiPrediction(data));
      if (typeof data.aksi_tombol === "string") {
        setAksiTombol(data.aksi_tombol);
      }
      if (typeof data.aksi_ts === "number") {
        setAksiTs(data.aksi_ts);
      }
      if (typeof data.aksi_seq === "number") {
        setAksiSeq(data.aksi_seq);
      }
      if (typeof data.foto === "string" && data.foto.length > 20) {
        setFotoUrl(data.foto);
      }
      if (typeof data.tujuan === "string" && data.tujuan.trim().length > 0) {
        setDestinationText(data.tujuan.trim());
      } else if (data.tujuan === "" || data.tujuan === null) {
        setDestinationText(null);
        setRouteComparison(null);
      }

      const isSos =
        data.sos_aktif === true || isStickSosAction(data.aksi_tombol);
      setSosActive(isSos);
      if (isSos && !prevSosRef.current) {
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, "0");
        const min = String(now.getMinutes()).padStart(2, "0");
        setSosTime(`${hh}.${min} WIB`);
        const userName = (currentUser?.stickUserName || "Pengguna").replace(
          /^Tongkat\s+/i,
          ""
        );
        if ((currentUser?.accountMode || "keluarga") === "keluarga") {
          showToast(`DARURAT! ${userName} meminta bantuan!`, "danger");
        }
      }
      prevSosRef.current = isSos;
    },
    [
      reverseGeocode,
      showToast,
      currentUser?.stickUserName,
      currentUser?.accountMode,
    ]
  );

  // Real-time Firebase RTDB SSE (EventSource) + 15s liveness watchdog + graceful poll fallback
  const applyFirebaseDataRef = useRef(applyFirebaseData);
  applyFirebaseDataRef.current = applyFirebaseData;
  const isLoggedIn = Boolean(currentUser);
  const activeStickCode = currentUser?.stickCode || DEFAULT_STICK_CODE;

  useEffect(() => {
    if (!isLoggedIn) return;
    let active = true;
    const OFFLINE_TIMEOUT_MS = 15000;

    liveStickDataRef.current = null;
    livenessStateRef.current = { lastSignature: null, lastChangedAtMs: 0 };

    const markOffline = () => {
      setConnectionState("waiting");
      setGpsActive(false);
      setBattery(null);
      setJarakCm(null);
      setEdgeAi(deriveEdgeAiPrediction(null));
      setFotoUrl(null);
      setDestinationText(null);
      setRouteComparison(null);
      setStartCoords(null);
      setTrail([]);
    };

    const processStickSnapshot = (data: FirebaseStickData | null) => {
      if (!active) return;
      liveStickDataRef.current = data;
      const fresh = isStickTelemetryFresh(
        data,
        livenessStateRef.current,
        Date.now(),
        OFFLINE_TIMEOUT_MS
      );
      livenessStateRef.current = fresh.nextState;

      if (!data || !fresh.online) {
        markOffline();
        return;
      }

      setConnectionState("online");
      applyFirebaseDataRef.current(data);
    };

    const pollOnce = async () => {
      try {
        const res = await fetch(firebaseUrl, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as FirebaseStickData | null;
        processStickSnapshot(data);
      } catch {
        if (!active) return;
        setConnectionState("error");
        setGpsActive(false);
        setBattery(null);
        setFotoUrl(null);
        setDestinationText(null);
      }
    };

    pollOnce();

    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    const startFallbackPoll = () => {
      if (fallbackTimer) return;
      fallbackTimer = setInterval(pollOnce, 2500);
    };

    let es: EventSource | null = null;
    if (typeof EventSource !== "undefined") {
      try {
        es = new EventSource(firebaseUrl);
        es.addEventListener("put", (ev) => {
          const msg = ev as MessageEvent<string>;
          const merged = mergeFirebaseSseEvent(
            liveStickDataRef.current,
            "put",
            msg.data
          );
          processStickSnapshot(merged);
        });
        es.addEventListener("patch", (ev) => {
          const msg = ev as MessageEvent<string>;
          const merged = mergeFirebaseSseEvent(
            liveStickDataRef.current,
            "patch",
            msg.data
          );
          processStickSnapshot(merged);
        });
        es.onerror = () => {
          es?.close();
          es = null;
          startFallbackPoll();
        };
      } catch {
        startFallbackPoll();
      }
    } else {
      startFallbackPoll();
    }

    const watchdogId = setInterval(() => {
      if (!active || !liveStickDataRef.current) return;
      const check = isStickTelemetryFresh(
        liveStickDataRef.current,
        livenessStateRef.current,
        Date.now(),
        OFFLINE_TIMEOUT_MS
      );
      livenessStateRef.current = check.nextState;
      if (!check.online) {
        markOffline();
      }
    }, 3000);

    return () => {
      active = false;
      es?.close();
      if (fallbackTimer) clearInterval(fallbackTimer);
      clearInterval(watchdogId);
    };
  }, [isLoggedIn, firebaseUrl]);

  // Sinkronisasi /rute_dashboard/<stickCode> (peta rute hijau/abu-abu + tabel skor MCDM di Mode Keluarga)
  useEffect(() => {
    if (!isLoggedIn) return;
    const routeUrl = getRouteDashboardFirebaseUrl(activeStickCode);
    let active = true;

    const applyRoutePayload = (payload: RouteDashboardSync | null) => {
      if (!active) return;
      if (
        payload &&
        typeof payload === "object" &&
        Array.isArray(payload.winnerGeometry) &&
        Array.isArray(payload.alternatives) &&
        payload.destCoords
      ) {
        setRouteComparison(payload);
      } else {
        setRouteComparison(null);
      }
    };

    fetch(routeUrl, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: RouteDashboardSync | null) => applyRoutePayload(data))
      .catch(() => { });

    let es: EventSource | null = null;
    if (typeof EventSource !== "undefined") {
      try {
        es = new EventSource(routeUrl);
        es.addEventListener("put", (ev) => {
          try {
            const parsed = JSON.parse((ev as MessageEvent<string>).data) as {
              path?: string;
              data?: RouteDashboardSync | null;
            };
            if (parsed.path === "/" || parsed.path === "") {
              applyRoutePayload(parsed.data ?? null);
            }
          } catch {
            // ignore
          }
        });
        es.onerror = () => {
          es?.close();
          es = null;
        };
      } catch {
        // ignore
      }
    }

    return () => {
      active = false;
      es?.close();
    };
  }, [isLoggedIn, activeStickCode]);

  function persistAccount(updated: UserAccount) {
    fetch(getUserFirebaseUrl(updated.email), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updated),
    }).catch(() => { });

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
    setScreen("dashboard");
    setActivePanel("cane");
    setAccountModal("none");
    setIsMapFullscreen(false);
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
    setAccountModal("none");
    setCurrentUser(null);
    setScreen("dashboard");
    setActivePanel("cane");
    setIsMapFullscreen(false);
    setGpsActive(false);
    setConnectionState("idle");
    setTrail([]);
    setStartCoords(null);
    setBattery(null);
    setFotoUrl(null);
    setAddressFull(null);
    setDestinationText(null);
    setSosActive(false);
    try {
      localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
  }

  function openAccountSubModal(modal: AccountModal) {
    if (!currentUser) return;
    if (accountModal === modal) {
      setAccountModal("none");
      return;
    }
    if (modal === "profile") {
      setEditFullName(currentUser.fullName);
      setEditEmail(currentUser.email);
      setEditAvatarUrl(currentUser.avatarUrl);
    } else if (modal === "password") {
      setEditPassword("");
    } else if (modal === "cane-id") {
      setEditStickUserName(
        (currentUser.stickUserName || "").replace(/^Tongkat\s+/i, "")
      );
      setEditStickCode(currentUser.stickCode);
    }
    setAccountModal(modal);
  }

  function handleAvatarFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("Pilih file gambar (JPG/PNG/WebP).", "danger");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

        const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        setEditAvatarUrl(dataUrl);
        showToast("Foto profil dipilih. Klik Simpan untuk menerapkan.", "info");
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) return;
    const name = editFullName.trim();
    const email = editEmail.trim().toLowerCase();
    if (!name || !email.includes("@")) {
      showToast("Nama dan email harus valid.", "danger");
      return;
    }
    const updated: UserAccount = {
      ...currentUser,
      fullName: name,
      email,
      avatarUrl: editAvatarUrl,
    };
    setCurrentUser(updated);
    persistAccount(updated);
    setAccountModal("none");
    showToast("Profil berhasil diperbarui.", "success");
  }

  function handleSavePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) return;
    if (editPassword.length < 8) {
      showToast("Password minimal 8 karakter.", "danger");
      return;
    }
    const updated: UserAccount = { ...currentUser, password: editPassword };
    setCurrentUser(updated);
    persistAccount(updated);
    setEditPassword("");
    setAccountModal("none");
    showToast("Password berhasil diperbarui.", "success");
  }

  async function handleSaveCaneId(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) return;
    const stickUser = editStickUserName.trim();
    const code = editStickCode.trim().toUpperCase();
    const oldCode = (currentUser.stickCode || "").trim().toUpperCase();
    if (!stickUser || !code) {
      showToast("Nama pengguna dan ID tongkat wajib diisi.", "danger");
      return;
    }
    if (!isValidStickCode(code)) {
      showToast(
        "Format ID Tongkat wajib P- diikuti 3 angka (contoh: P-001).",
        "danger"
      );
      return;
    }

    if (code !== oldCode) {
      try {
        const ownerRes = await fetch(getStickOwnerFirebaseUrl(code), {
          cache: "no-store",
        });
        if (ownerRes.ok) {
          const existingOwner =
            (await ownerRes.json()) as StickOwnerRecord | null;
          if (
            existingOwner &&
            existingOwner.email &&
            existingOwner.email.toLowerCase() !==
            currentUser.email.toLowerCase()
          ) {
            showToast(
              "ID Tongkat ini sudah terhubung dengan akun lain.",
              "danger"
            );
            return;
          }
        }

        if (oldCode) {
          fetch(getStickOwnerFirebaseUrl(oldCode), {
            method: "DELETE",
          }).catch(() => { });
        }

        await fetch(getStickOwnerFirebaseUrl(code), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: currentUser.email.toLowerCase(),
            fullName: currentUser.fullName,
            claimedAt: new Date().toISOString(),
          } satisfies StickOwnerRecord),
        });
      } catch {
        showToast("Gagal memverifikasi kepemilikan ID Tongkat.", "danger");
        return;
      }
    }

    const updated: UserAccount = {
      ...currentUser,
      stickUserName: stickUser,
      deviceName: stickUser,
      stickCode: code,
    };
    setCurrentUser(updated);
    persistAccount(updated);
    setAccountModal("none");
    showToast("Data tongkat berhasil diperbarui.", "success");
  }

  function handleSwitchAccountMode(nextMode: AccountMode) {
    if (!currentUser) return;
    const updated: UserAccount = { ...currentUser, accountMode: nextMode };
    setCurrentUser(updated);
    persistAccount(updated);
    setForceMonitorView(false);
    showToast(
      `Berpindah ke ${nextMode === "pengguna" ? "Mode Pengguna (TWS)" : "Mode Keluarga"}`,
      "success"
    );
  }

  async function handleTriggerSosFromTws() {
    try {
      await fetch(firebaseUrl, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sos_aktif: true }),
      });
    } catch {
      // ignore
    }
    setSosActive(true);
    showToast("Sinyal darurat SOS dikirim ke keluarga!", "danger");
  }

  async function handleHandleSos() {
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
    showToast("Permintaan bantuan telah ditandai ditangani.", "success");
  }

  // In-app Reset Password handlers
  function openInAppResetPassword() {
    setAccountModal("none");
    setResetStep(1);
    setResetToken("");
    setResetCodeInput("");
    setResetNewPw("");
    setResetConfirmPw("");
    setResetError("");
    setResetInfo("");
    setScreen("reset-password");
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
    setScreen("dashboard");
    setActivePanel("account");
  }

  if (!hydrated) {
    return <div className="min-h-screen bg-white dark:bg-[#050608]" />;
  }

  if (!currentUser) {
    return (
      <AuthScreen
        darkMode={darkMode}
        coords={coords}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  const stickUserName = (currentUser.stickUserName || "Alian").replace(
    /^Tongkat\s+/i,
    ""
  );
  const stickCode = currentUser.stickCode || DEFAULT_STICK_CODE;
  const accountMode: AccountMode = currentUser.accountMode || "keluarga";
  const showTwsPrimaryInLeft =
    accountMode === "pengguna" && !forceMonitorView;
  const isOnline = connectionState === "online";
  const distanceFromStartM =
    gpsActive && startCoords ? haversineMeters(startCoords, coords) : null;

  const renderMcdmComparisonCard = () => {
    if (
      !isOnline ||
      !routeComparison ||
      routeComparison.alternatives.length === 0
    ) {
      return null;
    }
    const winnerAlt =
      routeComparison.alternatives.find((a) => a.isWinner) ||
      routeComparison.alternatives[0];

    return (
      <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-zinc-900 px-3.5 py-3 space-y-2.5 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold text-[#1b2028] dark:text-white flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full bg-[#10b981] shrink-0"
              />
              <span>Keputusan Rute AI (MCDM)</span>
            </p>
            <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 leading-snug">
              {winnerAlt.label} Terpilih - Skor {routeComparison.winnerScore}/100:{" "}
              {routeComparison.winnerReason}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-[10px] font-bold text-[#5b616e] dark:text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="w-4 h-1 rounded-full bg-[#10b981] inline-block"
            />
            Rute Terpilih
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="w-4 border-t-2 border-dashed border-[#9ca3af] inline-block"
            />
            Rute Alternatif
          </span>
        </div>

        <div className="space-y-1.5">
          {routeComparison.alternatives.map((alt) => (
            <div
              key={`${alt.rank}-${alt.label}`}
              className={`rounded-xl px-2.5 py-2 border text-[10px] flex items-center justify-between gap-2 ${
                alt.isWinner
                  ? "border-emerald-400/70 bg-emerald-50/70 dark:bg-emerald-950/30 dark:border-emerald-800"
                  : "border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60"
              }`}
            >
              <div className="min-w-0">
                <p className="font-extrabold text-[#1b2028] dark:text-zinc-100 truncate">
                  {alt.label} · {alt.distLabel}
                </p>
                <p className="text-[#5b616e] dark:text-zinc-400 truncate">
                  {alt.turnCount} belokan ·{" "}
                  {alt.majorRoadCount > 0
                    ? `${alt.majorRoadCount} ruas jalan besar`
                    : "bebas jalan raya"}
                </p>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full font-extrabold shrink-0 ${
                  alt.isWinner
                    ? "bg-[#10b981] text-white"
                    : "bg-slate-200 dark:bg-zinc-800 text-[#1b2028] dark:text-zinc-300"
                }`}
              >
                {alt.safetyScore}/100
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  // Dedicated 3-Step Reset Password Page
  if (screen === "reset-password") {
    return (
      <div className="min-h-screen flex flex-col bg-white dark:bg-[#050608] text-[#1b2028] dark:text-[#f4f4f5] animate-fade-in">
        <header className="w-full px-5 sm:px-8 lg:px-10 h-16 flex items-center bg-white dark:bg-[#12161d] border-b border-transparent dark:border-[#1f2630]">
          <div className="flex items-center gap-2.5 text-sm">
            <div className="flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/pandu-logo.png"
                alt="Logo Pandu"
                className="h-7 w-auto object-contain dark:invert"
              />
              <span className="font-extrabold text-xl tracking-tight text-[#1b2028] dark:text-white">
                pandu
              </span>
            </div>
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
                className={`px-2.5 py-1 rounded-md ${resetStep === 1
                  ? "bg-[#e7dec8] text-[#1b2028]"
                  : "text-[#5b616e] dark:text-slate-400"
                  }`}
              >
                01 Gmail
              </span>
              <span
                className={`px-2.5 py-1 rounded-md ${resetStep === 2
                  ? "bg-[#e7dec8] text-[#1b2028]"
                  : "text-[#5b616e] dark:text-slate-400"
                  }`}
              >
                02 Verifikasi
              </span>
              <span
                className={`px-2.5 py-1 rounded-md ${resetStep === 3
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
                    onClick={() => setScreen("dashboard")}
                    className="text-xs font-bold text-[#1b2028] dark:text-white underline cursor-pointer"
                  >
                    Kembali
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
                    onClick={() => setScreen("dashboard")}
                    className="underline cursor-pointer"
                  >
                    Kembali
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
                    onClick={() => setScreen("dashboard")}
                    className="text-xs font-bold underline cursor-pointer"
                  >
                    Kembali
                  </button>
                </div>
              </form>
            )}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 overflow-hidden overscroll-none flex flex-col bg-white dark:bg-[#09090b] text-[#1b2028] dark:text-zinc-100 transition-colors animate-fade-in">
      {/* Hidden shared file input for gallery avatar upload */}
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        onChange={handleAvatarFileChange}
        className="hidden"
      />

      {/* Top Bar: Logo Pandu + Theme Toggle */}
      <header className="shrink-0 z-30 h-14 md:h-16 bg-white dark:bg-[#111113] border-b border-slate-100 dark:border-zinc-800 px-5 sm:px-8 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setScreen("dashboard");
            setActivePanel("cane");
            setAccountModal("none");
          }}
          className="flex items-center gap-2 cursor-pointer"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/pandu-logo.png"
            alt="Logo Pandu"
            className="h-7 w-auto object-contain dark:invert"
          />
          <span className="font-extrabold text-xl tracking-tight text-black dark:text-white">
            pandu
          </span>
        </button>

        <div className="flex items-center gap-1.5 relative">
          {accountMode === "keluarga" && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setSosNotifOpen((v) => !v);
                  setUnreadSosCount(0);
                }}
                aria-label="Notifikasi dan Riwayat SOS"
                className="relative w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-[#1d232c] flex items-center justify-center text-[#1b2028] dark:text-white transition-colors cursor-pointer"
              >
                <i aria-hidden="true" className="far fa-bell text-lg" />
                {(sosActive || unreadSosCount > 0) && (
                  <span
                    className={`absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-extrabold flex items-center justify-center ${
                      sosActive ? "animate-pulse" : ""
                    }`}
                  >
                    {unreadSosCount > 0 ? unreadSosCount : "!"}
                  </span>
                )}
              </button>

              {sosNotifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#141416] shadow-2xl p-3.5 z-50 space-y-3 animate-fade-in">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-[#1b2028] dark:text-white">
                      Notifikasi &amp; Riwayat SOS
                    </p>
                    <button
                      type="button"
                      onClick={() => setSosNotifOpen(false)}
                      aria-label="Tutup notifikasi"
                      className="text-xs font-bold text-slate-500 hover:text-black dark:hover:text-white cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>

                  {sosActive && (
                    <div className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-red-700 dark:text-red-300">
                          SOS DARURAT AKTIF
                        </span>
                        <span className="text-[10px] font-bold text-red-600 dark:text-red-400">
                          {sosTime || "Baru saja"}
                        </span>
                      </div>
                      <p className="text-[11px] text-red-800 dark:text-red-200">
                        {stickUserName} ({stickCode}) membutuhkan bantuan segera.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          handleHandleSos();
                          setSosNotifOpen(false);
                        }}
                        className="w-full h-8 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold cursor-pointer"
                      >
                        Tangani Sekarang
                      </button>
                    </div>
                  )}

                  {sosHistory.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">
                      Belum ada riwayat sinyal SOS.
                    </p>
                  ) : (
                    <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                      {sosHistory.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/70 p-2.5 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-[#1b2028] dark:text-white">
                              {item.stickUserName} ({item.stickCode})
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase ${
                                item.status === "aktif"
                                  ? "bg-red-600 text-white"
                                  : "bg-emerald-600/15 text-emerald-700 dark:text-emerald-300"
                              }`}
                            >
                              {item.status === "aktif" ? "Aktif" : "Ditangani"}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-600 dark:text-slate-300 truncate">
                            {item.address ||
                              `${item.coords.lat.toFixed(5)}, ${item.coords.lng.toFixed(5)}`}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {item.timestamp}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {sosHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSosHistory([]);
                        try {
                          localStorage.removeItem(
                            `tj_sos_history_${stickCode}`
                          );
                        } catch {
                          // ignore
                        }
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 dark:border-zinc-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      Hapus Riwayat SOS
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setScreen("dashboard");
              setActivePanel("account");
              setAccountModal("settings");
            }}
            aria-label="Pengaturan"
            className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-[#1d232c] flex items-center justify-center text-[#1b2028] dark:text-white transition-colors cursor-pointer"
          >
            <i aria-hidden="true" className="fas fa-gear text-lg" />
          </button>
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? "Mode terang" : "Mode gelap"}
            className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-[#1d232c] flex items-center justify-center text-[#1b2028] dark:text-white transition-colors cursor-pointer"
          >
            <i
              aria-hidden="true"
              className={`far ${darkMode ? "fa-sun" : "fa-moon"} text-lg`}
            />
          </button>
        </div>
      </header>

      {/* ================= SCREEN: SPLIT-SCREEN DASHBOARD (LAYAR BELAH) ================= */}
      {screen === "dashboard" && (
        <main className="relative flex-1 min-h-0 w-full flex flex-col md:flex-row overflow-hidden">
          {/* ================= DESKTOP LEFT SPLIT PANE / FULL-SCREEN MODE PENGGUNA ================= */}
          {!isMapFullscreen && (
            <section
              className={`hidden md:flex h-full bg-white dark:bg-[#141416] z-20 overflow-hidden animate-fade-in ${showTwsPrimaryInLeft
                  ? "flex-1"
                  : "shrink-0 w-[410px] lg:w-[440px] border-r border-slate-200 dark:border-zinc-800"
                }`}
            >
              {/* Left Vertical Icon Rail: Beranda/Perjalanan, Tongkat & Akun */}
              <aside className="w-[72px] border-r border-slate-200 dark:border-zinc-800 py-6 px-1.5 flex flex-col items-center gap-4 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActivePanel("cane");
                    setAccountModal("none");
                  }}
                  aria-label={showTwsPrimaryInLeft ? "Beranda" : "Perjalanan"}
                  className={`w-full py-2.5 rounded-xl flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${activePanel === "cane"
                    ? "bg-slate-100 dark:bg-[#2b3340] text-[#1b2028] dark:text-white"
                    : "text-slate-400 hover:text-[#1b2028] dark:hover:text-white"
                    }`}
                >
                  {showTwsPrimaryInLeft ? (
                    <i aria-hidden="true" className="far fa-compass text-base" />
                  ) : (
                    <CaneIcon className="w-5 h-5" />
                  )}
                  <span className="text-[10px] font-bold leading-none text-center">
                    {showTwsPrimaryInLeft ? "Beranda" : "Perjalanan"}
                  </span>
                </button>

                {showTwsPrimaryInLeft && (
                  <button
                    type="button"
                    onClick={() => {
                      setActivePanel("smart-cane");
                      setAccountModal("none");
                    }}
                    aria-label="Tongkat"
                    className={`w-full py-2.5 rounded-xl flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${activePanel === "smart-cane"
                      ? "bg-slate-100 dark:bg-[#2b3340] text-[#1b2028] dark:text-white"
                      : "text-slate-400 hover:text-[#1b2028] dark:hover:text-white"
                      }`}
                  >
                    <CaneIcon className="w-5 h-5" />
                    <span className="text-[10px] font-bold leading-none text-center">
                      Tongkat
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActivePanel("account")}
                  aria-label="Akun"
                  className={`w-full py-2.5 rounded-xl flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${activePanel === "account"
                    ? "bg-slate-100 dark:bg-[#2b3340] text-[#1b2028] dark:text-white"
                    : "text-slate-400 hover:text-[#1b2028] dark:hover:text-white"
                    }`}
                >
                  <i aria-hidden="true" className="far fa-user text-base" />
                  <span className="text-[10px] font-bold leading-none">
                    Akun
                  </span>
                </button>
              </aside>

              {/* Scrollable Left Content Body */}
              <div className="flex-1 h-full overflow-y-auto p-5 flex flex-col justify-between min-w-0">
                {/* ---------- PANEL 1: BERANDA (MODE PENGGUNA) / PERJALANAN (MODE KELUARGA) ---------- */}
                {activePanel === "cane" &&
                  showTwsPrimaryInLeft &&
                  isDesktopViewport && (
                    <div className="mx-auto w-full max-w-2xl py-2 animate-fade-in">
                      <TwsVoiceCompanion
                        variant="accessible"
                        stickCode={stickCode}
                        stickUserName={stickUserName}
                        isOnline={isOnline}
                        coords={coords}
                        gpsActive={gpsActive}
                        battery={battery}
                        jarakCm={jarakCm}
                        fotoUrl={fotoUrl}
                        objekSekitar={objekSekitar}
                        addressFull={addressFull}
                        homeAddress={currentUser.homeAddress}
                        destinationText={destinationText}
                        edgeAi={edgeAi}
                        aksiTombol={aksiTombol}
                        aksiTs={aksiTs}
                        aksiSeq={aksiSeq}
                        firebaseUrl={firebaseUrl}
                        onTriggerSos={handleTriggerSosFromTws}
                        onCancelFallAlarm={handleHandleSos}
                        onRouteAssigned={(place) => setDestinationText(place)}
                        onRouteComparisonChange={setRouteComparison}
                      />
                    </div>
                  )}

                {activePanel === "smart-cane" && showTwsPrimaryInLeft && (
                  <div className="mx-auto w-full max-w-2xl py-2 space-y-4 animate-fade-in">
                    <h1 className="text-lg font-extrabold text-black dark:text-white">
                      Kenali Tongkat Pandu
                    </h1>
                    <div className="rounded-2xl border border-black dark:border-white bg-white dark:bg-black p-4 space-y-2">
                      <p className="text-sm font-extrabold text-black dark:text-white">
                        1. Cara Kerja Aplikasi Pandu
                      </p>
                      <p className="text-xs leading-relaxed text-neutral-700 dark:text-neutral-300">
                        Aplikasi Pandu terhubung dengan tongkat pintar untuk membacakan posisi Anda saat ini, mencari rute pejalan kaki dengan panduan belokan demi belokan, menjelajahi tempat umum terdekat, serta menyimpan lokasi favorit. Saat tongkat terhubung, mode TalkBack aktif otomatis: ketuk 1 kali untuk mendengar nama tombol, dan ketuk 2 kali untuk menjalankannya.
                      </p>
                    </div>
                    <div className="rounded-2xl border border-black dark:border-white bg-white dark:bg-black p-4 space-y-2">
                      <p className="text-sm font-extrabold text-black dark:text-white">
                        2. Fitur Tongkat Pintar
                      </p>
                      <ul className="text-xs leading-relaxed text-neutral-700 dark:text-neutral-300 space-y-1.5 list-disc pl-4">
                        <li>Sensor ultrasonik depan dan bawah mendeteksi rintangan, lubang, atau tangga secara real-time dengan peringatan getar/suara.</li>
                        <li>GPS perangkat mengirimkan lokasi akurat ke aplikasi untuk navigasi pejalan kaki.</li>
                        <li>Tombol fisik suara untuk mengaktifkan asisten suara Pandu melalui TWS, tombol scan kamera, dan tombol darurat SOS ke keluarga.</li>
                      </ul>
                    </div>
                  </div>
                )}

                {activePanel === "cane" && !showTwsPrimaryInLeft && (
                  <div className="space-y-4 animate-fade-in">
                    {/* Header Nama & Status Koneksi */}
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#5b616e] dark:text-zinc-400">
                          Perjalanan · {stickCode}
                        </p>
                        <h1 className="text-xl font-extrabold text-[#1b2028] dark:text-white truncate">
                          {stickUserName}
                        </h1>
                      </div>
                      <span
                        className={`text-xs font-bold shrink-0 ${isOnline
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-red-600 dark:text-red-400"
                          }`}
                      >
                        {isOnline ? "Terhubung" : "Belum tersambung"}
                      </span>
                    </div>

                    {/* Lokasi Pengguna Saat Ini */}
                    <div className="rounded-2xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 px-3.5 py-2.5 flex items-start gap-2.5">
                      <i className="fas fa-location-dot text-xs text-[#1b2028] dark:text-[#e7dec8] mt-1 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#5b616e] dark:text-zinc-400">
                          Lokasi {stickUserName} Saat Ini
                        </p>
                        <p className="text-xs font-bold text-[#1b2028] dark:text-zinc-100 leading-snug mt-0.5">
                          {gpsActive
                            ? addressFull ||
                            `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`
                            : "Menunggu sinyal GPS perangkat..."}
                        </p>
                      </div>
                    </div>

                    {true && (
                      /* Tampilan Kamera, Rute, Baterai, Akurasi & Uji TWS */
                      <div className="space-y-4">
                        {accountMode === "pengguna" && forceMonitorView && (
                          <button
                            type="button"
                            onClick={() => setForceMonitorView(false)}
                            className="w-full h-9 rounded-xl bg-black text-white dark:bg-white dark:text-black text-xs font-bold cursor-pointer"
                          >
                            Kembali ke Kontrol Suara TWS
                          </button>
                        )}

                        {/* Camera Box */}
                        <div>
                          <p className="text-[11px] font-semibold text-[#5b616e] dark:text-slate-400 mb-1.5">
                            Kamera
                          </p>
                          <div className="w-full aspect-[16/10] rounded-2xl overflow-hidden bg-slate-900 dark:bg-[#12161d] border border-slate-200 dark:border-[#2a323e] flex items-center justify-center">
                            {fotoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={fotoUrl}
                                alt={`Kamera ${stickUserName}`}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="p-4 text-center">
                                <i className="fas fa-video-slash text-slate-500 text-lg mb-1.5 block" />
                                <p className="text-[11px] font-medium text-slate-400 leading-snug">
                                  Menunggu konfigurasi dari ESP32-CAM
                                </p>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Destination / Route Pill Card */}
                        <div className="rounded-2xl bg-[#dcfce7] dark:bg-zinc-800/80 dark:border dark:border-zinc-700/60 px-4 py-3.5 text-[#1b2028] dark:text-zinc-100">
                          <p className="text-xs font-extrabold">
                            {stickUserName} Sedang Menuju :
                          </p>
                          <p className="text-[11px] leading-relaxed mt-1 text-[#1b2028]/80 dark:text-zinc-300">
                            {isOnline && destinationText
                              ? destinationText
                              : "Belum ada rute"}
                          </p>
                        </div>

                        {renderMcdmComparisonCard()}

                        {/* Baterai & Akurasi Lokasi */}
                        <div className="grid grid-cols-2 gap-3">
                          <div className="rounded-2xl bg-[#fef5e7] dark:bg-zinc-800/80 dark:border dark:border-zinc-700/60 px-3 py-4 text-center flex flex-col items-center justify-center">
                            <p className="text-[11px] font-medium text-[#1b2028] dark:text-zinc-300">
                              Baterai
                            </p>
                            <p className="text-xl font-extrabold text-[#1b2028] dark:text-white mt-1">
                              {isOnline && battery !== null
                                ? `${battery}%`
                                : "--"}
                            </p>
                            <p className="text-[10px] leading-snug text-[#5b616e] dark:text-zinc-400 mt-1.5">
                              {isOnline && battery !== null
                                ? battery >= 25
                                  ? "cukup untuk perjalanan"
                                  : "baterai lemah"
                                : "belum tersambung"}
                            </p>
                          </div>

                          <div className="rounded-2xl bg-[#e0e7ff] dark:bg-zinc-800/80 dark:border dark:border-zinc-700/60 px-3 py-4 text-center flex flex-col items-center justify-center">
                            <p className="text-[11px] font-medium text-[#1b2028] dark:text-zinc-300">
                              Akurasi Lokasi
                            </p>
                            <p className="text-xl font-extrabold text-[#1b2028] dark:text-white mt-1">
                              {distanceFromStartM !== null
                                ? formatDistance(distanceFromStartM)
                                : "--"}
                            </p>
                            <p className="text-[10px] leading-snug text-[#5b616e] dark:text-zinc-400 mt-1.5">
                              {gpsActive ? "dari titik awal" : "belum ada data"}
                            </p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ---------- PANEL 2: AKUN ---------- */}
                {activePanel === "account" && (
                  <div className="flex flex-col justify-between h-full space-y-4 animate-fade-in">
                    <div className="space-y-3.5">
                      <h1 className="text-xl font-extrabold text-[#1b2028] dark:text-white mb-2">
                        Akun
                      </h1>

                      {/* 1. Profil Pill */}
                      <button
                        type="button"
                        onClick={() => openAccountSubModal("profile")}
                        className="w-full rounded-2xl bg-white dark:bg-[#252c37] border border-slate-200 dark:border-[#343e4d] shadow-sm hover:shadow-md px-4 py-3 flex items-center gap-3 text-left transition-all cursor-pointer"
                      >
                        <div className="w-9 h-9 rounded-full bg-slate-200 dark:bg-[#2b3340] overflow-hidden flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0">
                          {currentUser.avatarUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={currentUser.avatarUrl}
                              alt={currentUser.fullName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <i className="fas fa-user text-sm" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#1b2028] dark:text-white truncate">
                            {currentUser.fullName}
                          </p>
                          <p className="text-[11px] text-[#5b616e] dark:text-slate-400 truncate">
                            {currentUser.email}
                          </p>
                        </div>
                      </button>

                      {/* Inline Form Profil */}
                        { accountModal === "profile" && (
                          <form
                            onSubmit={handleSaveProfile}
                            className="rounded-2xl bg-slate-50 dark:bg-[#1d232c] border border-slate-200 dark:border-[#2a323e] p-4 space-y-3 animate-fade-in"
                          >
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => avatarInputRef.current?.click()}
                                aria-label="Ganti foto profil"
                                className="relative w-11 h-11 rounded-full bg-slate-200 dark:bg-[#2b3340] overflow-hidden flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0 cursor-pointer"
                              >
                                {editAvatarUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={editAvatarUrl}
                                    alt={currentUser.fullName}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <i className="fas fa-user text-sm" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => avatarInputRef.current?.click()}
                                className="text-xs font-bold text-[#1d4ed8] dark:text-[#e7dec8] hover:underline cursor-pointer"
                              >
                                Upload foto dari galeri
                              </button>
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-[#1b2028] dark:text-slate-200 mb-1">
                                Nama lengkap
                              </label>
                              <input
                                type="text"
                                value={editFullName}
                                onChange={(e) => setEditFullName(e.target.value)}
                                className="w-full h-10 px-3.5 rounded-xl bg-white dark:bg-[#252c37] border border-slate-200 dark:border-[#343e4d] text-xs font-medium text-[#1b2028] dark:text-white focus:outline-none"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-[#1b2028] dark:text-slate-200 mb-1">
                                Alamat Gmail
                              </label>
                              <input
                                type="email"
                                value={editEmail}
                                onChange={(e) => setEditEmail(e.target.value)}
                                className="w-full h-10 px-3.5 rounded-xl bg-white dark:bg-[#252c37] border border-slate-200 dark:border-[#343e4d] text-xs font-medium text-[#1b2028] dark:text-white focus:outline-none"
                              />
                            </div>

                            <div className="flex justify-end">
                              <button
                                type="submit"
                                className="px-4 h-8 rounded-full bg-[#1b2028] dark:bg-[#e7dec8] text-white dark:text-[#1b2028] text-xs font-bold cursor-pointer"
                              >
                                Simpan
                              </button>
                            </div>
                          </form>
                        )}

                      {/* 2. Password Pill */}
                      <button
                        type="button"
                        onClick={() => openAccountSubModal("password")}
                        className="w-full rounded-2xl bg-white dark:bg-[#252c37] border border-slate-200 dark:border-[#343e4d] shadow-sm hover:shadow-md px-4 py-3 flex items-center gap-3 text-left transition-all cursor-pointer"
                      >
                        <i className="fas fa-key text-sm text-[#1b2028] dark:text-slate-200 w-5 text-center" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#1b2028] dark:text-white">
                            Password
                          </p>
                          <p className="text-[11px] text-[#5b616e] dark:text-slate-400 truncate">
                            Kelola Password Anda
                          </p>
                        </div>
                      </button>

                      {/* Inline Form Password */}
                      {accountModal === "password" && (
                        <form
                          onSubmit={handleSavePassword}
                          className="rounded-2xl bg-slate-50 dark:bg-[#1d232c] border border-slate-200 dark:border-[#2a323e] p-4 space-y-3 animate-fade-in"
                        >
                          <div>
                            <label className="block text-[11px] font-semibold text-[#1b2028] dark:text-slate-200 mb-1">
                              Password baru (min. 8 karakter)
                            </label>
                            <input
                              type="password"
                              value={editPassword}
                              onChange={(e) => setEditPassword(e.target.value)}
                              placeholder="Masukkan password baru"
                              className="w-full h-10 px-3.5 rounded-xl bg-white dark:bg-[#252c37] border border-slate-200 dark:border-[#343e4d] text-xs text-[#1b2028] dark:text-white focus:outline-none"
                            />
                          </div>

                          <div className="flex items-center justify-between">
                            <button
                              type="button"
                              onClick={openInAppResetPassword}
                              className="text-[11px] font-semibold text-[#1b2028] dark:text-slate-300 hover:underline cursor-pointer"
                            >
                              Lupa password?
                            </button>
                            <button
                              type="submit"
                              className="px-4 h-8 rounded-full bg-[#1b2028] dark:bg-[#e7dec8] text-white dark:text-[#1b2028] text-xs font-bold cursor-pointer"
                            >
                              Simpan
                            </button>
                          </div>
                        </form>
                      )}

                      {/* 3. ID Tongkat Pill */}
                      <button
                        type="button"
                        onClick={() => openAccountSubModal("cane-id")}
                        className="w-full rounded-2xl bg-white dark:bg-[#252c37] border border-slate-200 dark:border-[#343e4d] shadow-sm hover:shadow-md px-4 py-3 flex items-center gap-3 text-left transition-all cursor-pointer"
                      >
                        <CaneIcon className="w-5 h-5 text-[#1b2028] dark:text-slate-200 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#1b2028] dark:text-white">
                            Nama Pengguna &amp; ID Tongkat
                          </p>
                          <p className="text-[11px] text-[#5b616e] dark:text-slate-400 truncate">
                            {stickUserName} · {stickCode}
                          </p>
                        </div>
                      </button>

                      {/* Inline Form ID Tongkat */}
                      {accountModal === "cane-id" && (
                        <form
                          onSubmit={handleSaveCaneId}
                          className="rounded-2xl bg-slate-50 dark:bg-[#1d232c] border border-slate-200 dark:border-[#2a323e] p-4 space-y-3 animate-fade-in"
                        >
                          <div>
                            <label className="block text-[11px] font-semibold text-[#1b2028] dark:text-slate-200 mb-1">
                              Nama pengguna tongkat
                            </label>
                            <input
                              type="text"
                              value={editStickUserName}
                              onChange={(e) =>
                                setEditStickUserName(e.target.value)
                              }
                              className="w-full h-10 px-3.5 rounded-xl bg-white dark:bg-[#252c37] border border-slate-200 dark:border-[#343e4d] text-xs font-medium text-[#1b2028] dark:text-white focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-[#1b2028] dark:text-slate-200 mb-1">
                              ID Tongkat
                            </label>
                            <input
                              type="text"
                              value={editStickCode}
                              onChange={(e) => setEditStickCode(e.target.value)}
                              className="w-full h-10 px-3.5 rounded-xl bg-white dark:bg-[#252c37] border border-slate-200 dark:border-[#343e4d] text-xs font-medium text-[#1b2028] dark:text-white focus:outline-none"
                            />
                          </div>

                          <div className="flex justify-end">
                            <button
                              type="submit"
                              className="px-4 h-8 rounded-full bg-[#1b2028] dark:bg-[#e7dec8] text-white dark:text-[#1b2028] text-xs font-bold cursor-pointer"
                            >
                              Simpan
                            </button>
                          </div>
                        </form>
                      )}

                      {/* 4. Mode Akun (Keluarga / Pengguna) */}
                      <div className="rounded-2xl bg-slate-50 dark:bg-[#1d232c] border border-slate-200 dark:border-[#2a323e] p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#1b2028] dark:text-white">
                            Mode Akun
                          </span>
                          <span className="text-[11px] font-semibold text-[#5b616e] dark:text-slate-400">
                            {accountMode === "pengguna" ? "Pengguna (TWS)" : "Keluarga"}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleSwitchAccountMode("keluarga")}
                            className={`h-9 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                              accountMode === "keluarga"
                                ? "bg-[#1b2028] text-white dark:bg-[#e7dec8] dark:text-[#1b2028]"
                                : "bg-white dark:bg-[#252c37] text-[#5b616e] dark:text-slate-300 border border-slate-200 dark:border-[#343e4d]"
                            }`}
                          >
                            Mode Keluarga
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSwitchAccountMode("pengguna")}
                            className={`h-9 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                              accountMode === "pengguna"
                                ? "bg-black text-white dark:bg-white dark:text-black"
                                : "bg-white dark:bg-[#252c37] text-[#5b616e] dark:text-slate-300 border border-slate-200 dark:border-[#343e4d]"
                            }`}
                          >
                            Mode Pengguna
                          </button>
                        </div>
                      </div>

                    </div>

                    {/* Keluar */}
                    <div className="pt-4 flex justify-end">
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="text-xs font-bold text-[#991b1b] dark:text-red-400 hover:underline cursor-pointer"
                      >
                        Keluar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* ================= RIGHT SPLIT PANE: INTERACTIVE MAP (KHUSUS MODE KELUARGA) ================= */}
          {!showTwsPrimaryInLeft && (
            <div
              className={`relative flex-1 h-full min-w-0 ${activePanel === "account" ? "hidden md:block" : "block"
                }`}
            >
              <LeafletMap
                mode="beranda"
                coords={coords}
                showMarker={gpsActive}
                trail={trail}
                routePoints={
                  isOnline && routeComparison
                    ? routeComparison.winnerGeometry
                    : []
                }
                alternativeRoutes={
                  isOnline && routeComparison
                    ? routeComparison.alternativeGeometries
                    : []
                }
                destination={
                  isOnline && routeComparison
                    ? {
                        lat: routeComparison.destCoords.lat,
                        lng: routeComparison.destCoords.lng,
                        name: routeComparison.placeName,
                      }
                    : null
                }
                sosActive={sosActive}
                darkMode={darkMode}
                visible={screen === "dashboard"}
                label={stickUserName}
                className="tj-map-fullscreen"
              />

              {/* Tombol Fullscreen Map (Desktop) */}
              <div className="hidden md:flex absolute top-4 left-4 z-20 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsMapFullscreen((v) => !v)}
                  className="px-4 h-10 rounded-full bg-white/95 dark:bg-[#141416]/95 backdrop-blur-md border border-slate-200 dark:border-zinc-800 shadow-lg text-xs font-extrabold text-[#1b2028] dark:text-white inline-flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
                >
                  <i
                    className={`fas ${isMapFullscreen ? "fa-columns" : "fa-expand"} text-xs`}
                  />
                  <span>
                    {isMapFullscreen ? "Buka Panel Kiri" : "Layar Penuh Peta"}
                  </span>
                </button>
              </div>

              {/* Sisi Kanan Peta: Kartu SOS (Khusus Mode Keluarga) */}
              {sosActive && accountMode === "keluarga" && (
                <div className="hidden md:flex flex-col gap-3 absolute top-4 right-4 z-20 w-[320px]">
                  <div className="rounded-2xl bg-[#b91c1c] text-white p-4 shadow-xl space-y-2.5 animate-fade-in">
                    <div className="flex items-center gap-2 font-extrabold text-sm">
                      <i className="fas fa-triangle-exclamation text-xs" />
                      <span>{stickUserName} Meminta Bantuan</span>
                    </div>
                    <p className="text-xs text-white/95 leading-relaxed">
                      {addressFull || "Lokasi GPS perangkat"}
                    </p>
                    <p className="text-[11px] text-white/85">Pukul : {sosTime}</p>
                    <button
                      type="button"
                      onClick={() => handleHandleSos()}
                      className="w-full h-9 rounded-full bg-white hover:bg-slate-100 text-[#1b2028] font-bold text-xs shadow-sm transition-colors cursor-pointer"
                    >
                      Saya Akan Tangani
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= MODE PENGGUNA: FULL-SCREEN WEWALK-INSPIRED VIEW (MOBILE) ================= */}
          {showTwsPrimaryInLeft &&
            activePanel === "cane" &&
            !isDesktopViewport && (
              <div className="md:hidden flex-1 h-full overflow-y-auto bg-white dark:bg-black px-4 py-4">
                <div className="mx-auto w-full max-w-[460px]">
                  <TwsVoiceCompanion
                    variant="accessible"
                    stickCode={stickCode}
                    stickUserName={stickUserName}
                    isOnline={isOnline}
                    coords={coords}
                    gpsActive={gpsActive}
                    battery={battery}
                    jarakCm={jarakCm}
                    fotoUrl={fotoUrl}
                    objekSekitar={objekSekitar}
                    addressFull={addressFull}
                    homeAddress={currentUser.homeAddress}
                    destinationText={destinationText}
                    edgeAi={edgeAi}
                    aksiTombol={aksiTombol}
                    aksiTs={aksiTs}
                    aksiSeq={aksiSeq}
                    firebaseUrl={firebaseUrl}
                    onTriggerSos={handleTriggerSosFromTws}
                    onCancelFallAlarm={handleHandleSos}
                    onRouteAssigned={(place) => setDestinationText(place)}
                    onRouteComparisonChange={setRouteComparison}
                  />
                </div>
              </div>
            )}

          {showTwsPrimaryInLeft && activePanel === "smart-cane" && (
            <div className="md:hidden flex-1 h-full overflow-y-auto bg-white dark:bg-black px-4 py-5">
              <div className="mx-auto w-full max-w-[460px] space-y-4">
                <h1 className="text-center text-base font-extrabold text-black dark:text-white">
                  Kenali Tongkat Pandu
                </h1>

                <div className="rounded-2xl border border-black dark:border-white bg-white dark:bg-black p-4 space-y-2">
                  <p className="text-sm font-extrabold text-black dark:text-white">
                    1. Cara Kerja Aplikasi Pandu
                  </p>
                  <p className="text-xs leading-relaxed text-neutral-700 dark:text-neutral-300">
                    Aplikasi Pandu terhubung dengan tongkat pintar untuk membacakan posisi Anda saat ini, mencari rute pejalan kaki dengan panduan belokan demi belokan, menjelajahi tempat umum terdekat, serta menyimpan lokasi favorit. Saat tongkat terhubung, mode TalkBack aktif otomatis: ketuk 1 kali untuk mendengar nama tombol, dan ketuk 2 kali untuk menjalankannya.
                  </p>
                </div>

                <div className="rounded-2xl border border-black dark:border-white bg-white dark:bg-black p-4 space-y-2">
                  <p className="text-sm font-extrabold text-black dark:text-white">
                    2. Fitur Tongkat Pintar
                  </p>
                  <ul className="text-xs leading-relaxed text-neutral-700 dark:text-neutral-300 space-y-1.5 list-disc pl-4">
                    <li>Sensor ultrasonik depan dan bawah mendeteksi rintangan, lubang, atau tangga secara real-time dengan peringatan getar/suara.</li>
                    <li>GPS perangkat mengirimkan lokasi akurat ke aplikasi untuk navigasi pejalan kaki.</li>
                    <li>Tombol fisik suara untuk mengaktifkan asisten suara Pandu melalui TWS, tombol scan kamera, dan tombol darurat SOS ke keluarga.</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* ================= MOBILE CANE BOTTOM SHEET + CAMERA OVERLAY (MODE KELUARGA < md) ================= */}
          {!showTwsPrimaryInLeft && activePanel === "cane" && (
            <div className="md:hidden absolute left-0 right-0 bottom-0 z-20 pointer-events-none flex flex-col">
              {/* Floating SOS Card on Mobile (Khusus Mode Keluarga) */}
              {sosActive && accountMode === "keluarga" && (
                <div className="px-4 pb-2.5 pointer-events-auto animate-fade-in">
                  <div className="rounded-2xl bg-[#b91c1c] text-white p-4 shadow-xl space-y-2">
                    <div className="flex items-center gap-2 font-extrabold text-sm">
                      <i className="fas fa-triangle-exclamation text-xs" />
                      <span>{stickUserName} Meminta Bantuan</span>
                    </div>
                    <p className="text-xs text-white/95">
                      {addressFull || "Lokasi GPS perangkat"} · {sosTime}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleHandleSos()}
                      className="w-full h-9 rounded-full bg-white text-[#1b2028] font-bold text-xs cursor-pointer"
                    >
                      Saya Akan Tangani
                    </button>
                  </div>
                </div>
              )}

              {/* Floating Camera Preview Card above bottom sheet */}
              {mobileCameraOpen && (
                <div className="px-4 pb-2.5 pointer-events-auto animate-fade-in">
                  <div className="w-full max-w-[320px] aspect-[16/10] rounded-3xl overflow-hidden bg-slate-900 dark:bg-[#12161d] border border-slate-200 dark:border-[#2a323e] shadow-2xl flex items-center justify-center relative">
                    {fotoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={fotoUrl}
                        alt={`Kamera ${stickUserName}`}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="p-5 text-center">
                        <i className="fas fa-video-slash text-slate-400 text-xl mb-2 block" />
                        <p className="text-xs font-medium text-slate-300 leading-snug">
                          Menunggu konfigurasi dari ESP32-CAM
                        </p>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setMobileCameraOpen(false)}
                      aria-label="Tutup kamera"
                      className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center text-xs cursor-pointer"
                    >
                      <i className="fas fa-xmark" />
                    </button>
                  </div>
                </div>
              )}

              {/* Swipeable Bottom Sheet (Tarik ke bawah untuk fullscreen peta) */}
              <div
                ref={sheetRef}
                onTouchStart={(e) => {
                  const totalH = sheetRef.current?.offsetHeight || 280;
                  const maxOff = Math.max(0, totalH - 72);
                  sheetMaxOffsetRef.current = maxOff;
                  sheetTouchStartYRef.current = e.touches[0].clientY;
                  const startOff = mobileSheetExpanded ? 0 : maxOff;
                  sheetStartOffsetRef.current = startOff;
                  setIsDraggingSheet(true);
                  setSheetOffsetY(startOff);
                }}
                onTouchMove={(e) => {
                  if (sheetTouchStartYRef.current === null) return;
                  const maxOff = sheetMaxOffsetRef.current;
                  const deltaY =
                    e.touches[0].clientY - sheetTouchStartYRef.current;
                  const nextY = Math.max(
                    0,
                    Math.min(maxOff, sheetStartOffsetRef.current + deltaY)
                  );
                  setSheetOffsetY(nextY);
                }}
                onTouchEnd={(e) => {
                  if (sheetTouchStartYRef.current === null) return;
                  const maxOff = sheetMaxOffsetRef.current;
                  const deltaY =
                    e.changedTouches[0].clientY - sheetTouchStartYRef.current;
                  const finalY = Math.max(
                    0,
                    Math.min(maxOff, sheetStartOffsetRef.current + deltaY)
                  );
                  sheetTouchStartYRef.current = null;
                  setIsDraggingSheet(false);
                  setSheetOffsetY(null);

                  const shouldExpand =
                    Math.abs(deltaY) > 25 ? deltaY < 0 : finalY < maxOff / 2;
                  setMobileSheetExpanded(shouldExpand);
                  if (!shouldExpand) setMobileCameraOpen(false);
                }}
                style={{
                  transform:
                    sheetOffsetY !== null
                      ? `translateY(${sheetOffsetY}px)`
                      : mobileSheetExpanded
                        ? "translateY(0px)"
                        : "translateY(calc(100% - 72px))",
                }}
                className={`pointer-events-auto touch-none bg-white dark:bg-[#141416] border-t border-slate-100 dark:border-zinc-800 rounded-t-3xl shadow-[0_-8px_30px_rgba(0,0,0,0.12)] px-4 pt-2.5 pb-4 max-h-[75vh] overflow-y-auto will-change-transform ${isDraggingSheet
                  ? "transition-none"
                  : "transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  }`}
              >
                <div className="h-[58px] flex flex-col justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileSheetExpanded((v) => {
                        if (v) setMobileCameraOpen(false);
                        return !v;
                      });
                    }}
                    aria-label="Tarik atas atau bawah panel perjalanan"
                    className="w-full flex justify-center py-1 cursor-pointer"
                  >
                    <span className="w-16 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600 block" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMobileSheetExpanded((v) => {
                        if (v) setMobileCameraOpen(false);
                        return !v;
                      });
                    }}
                    className="w-full flex items-center justify-between gap-2 text-left cursor-pointer pb-1"
                  >
                    <h1 className="text-lg font-extrabold text-[#1b2028] dark:text-white truncate">
                      {stickUserName}
                    </h1>
                    <span
                      className={`text-xs font-bold shrink-0 ${isOnline
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-red-600 dark:text-red-400"
                        }`}
                    >
                      {isOnline ? "Terhubung" : "Belum tersambung"}
                    </span>
                  </button>
                </div>

                <div className="pt-3 space-y-3">
                  {/* Lokasi Pengguna Saat Ini (Mobile) */}
                  <div className="rounded-2xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 px-3.5 py-2.5 flex items-start gap-2.5">
                    <i className="fas fa-location-dot text-xs text-[#1b2028] dark:text-[#e7dec8] mt-1 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#5b616e] dark:text-zinc-400">
                        Lokasi {stickUserName} Saat Ini
                      </p>
                      <p className="text-xs font-bold text-[#1b2028] dark:text-zinc-100 leading-snug mt-0.5">
                        {gpsActive
                          ? addressFull ||
                          `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`
                          : "Menunggu sinyal GPS perangkat..."}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#dcfce7] dark:bg-zinc-800/80 dark:border dark:border-zinc-700/60 px-4 py-3 text-[#1b2028] dark:text-zinc-100">
                    <p className="text-xs font-extrabold">
                      {stickUserName} Sedang Menuju :
                    </p>
                    <p className="text-[11px] leading-relaxed mt-0.5 text-[#1b2028]/80 dark:text-zinc-300">
                      {isOnline && destinationText
                        ? destinationText
                        : "Belum ada rute"}
                    </p>
                  </div>

                  {renderMcdmComparisonCard()}

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-2xl bg-[#fef5e7] dark:bg-zinc-800/80 dark:border dark:border-zinc-700/60 px-2.5 py-3.5 text-center flex flex-col items-center justify-center">
                      <p className="text-[10px] font-medium text-[#1b2028] dark:text-zinc-300">
                        Baterai
                      </p>
                      <p className="text-lg font-extrabold text-[#1b2028] dark:text-white mt-0.5">
                        {isOnline && battery !== null ? `${battery} %` : "--"}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setMobileCameraOpen((v) => !v)}
                      aria-label="Kamera"
                      className={`rounded-2xl flex flex-col items-center justify-center gap-1 py-2.5 transition-colors cursor-pointer ${mobileCameraOpen
                        ? "bg-black text-white dark:bg-white dark:text-black"
                        : "bg-slate-200 dark:bg-zinc-800/80 dark:border dark:border-zinc-700/60 text-[#1b2028] dark:text-white"
                        }`}
                    >
                      <i className="fas fa-camera text-lg" />
                      <span className="text-[10px] font-semibold leading-none">
                        Kamera
                      </span>
                    </button>

                    <div className="rounded-2xl bg-[#e0e7ff] dark:bg-zinc-800/80 dark:border dark:border-zinc-700/60 px-2.5 py-3.5 text-center flex flex-col items-center justify-center">
                      <p className="text-[10px] font-medium text-[#1b2028] dark:text-zinc-300">
                        Akurasi
                      </p>
                      <p className="text-lg font-extrabold text-[#1b2028] dark:text-white mt-0.5">
                        {distanceFromStartM !== null
                          ? formatDistance(distanceFromStartM)
                          : "--"}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================= MOBILE FULL-PAGE AKUN (< md) ================= */}
          {activePanel === "account" && (
            <div className="md:hidden relative z-20 h-full overflow-y-auto bg-white dark:bg-[#050608] px-5 pt-5 pb-6 animate-fade-in">
              {accountModal === "none" && (
                <div className="space-y-4">
                  <h1 className="text-2xl font-extrabold text-[#1b2028] dark:text-white mb-2">
                    Akun
                  </h1>

                  <button
                    type="button"
                    onClick={() => openAccountSubModal("profile")}
                    className="w-full rounded-3xl bg-white dark:bg-[#1d232c] border border-slate-100 dark:border-[#2a323e] shadow-md px-5 py-4 flex items-center gap-4 text-left cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-full bg-slate-200 dark:bg-[#2b3340] overflow-hidden flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0">
                      {currentUser.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={currentUser.avatarUrl}
                          alt={currentUser.fullName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <i className="fas fa-user text-base" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1b2028] dark:text-white truncate">
                        {currentUser.fullName}
                      </p>
                      <p className="text-xs text-[#5b616e] dark:text-slate-400 truncate">
                        {currentUser.email}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => openAccountSubModal("password")}
                    className="w-full rounded-3xl bg-white dark:bg-[#1d232c] border border-slate-100 dark:border-[#2a323e] shadow-md px-5 py-4 flex items-center gap-4 text-left cursor-pointer"
                  >
                    <i className="fas fa-key text-lg text-[#1b2028] dark:text-slate-200 w-7 text-center" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1b2028] dark:text-white">
                        Password
                      </p>
                      <p className="text-xs text-[#5b616e] dark:text-slate-400">
                        Kelola Password Anda
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => openAccountSubModal("cane-id")}
                    className="w-full rounded-3xl bg-white dark:bg-[#1d232c] border border-slate-100 dark:border-[#2a323e] shadow-md px-5 py-4 flex items-center gap-4 text-left cursor-pointer"
                  >
                    <CaneIcon className="w-6 h-6 text-[#1b2028] dark:text-slate-200 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1b2028] dark:text-white">
                        Nama Pengguna &amp; ID Tongkat
                      </p>
                      <p className="text-xs text-[#5b616e] dark:text-slate-400">
                        {stickUserName} · {stickCode}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => openAccountSubModal("settings")}
                    className="w-full rounded-3xl bg-white dark:bg-[#1d232c] border border-slate-100 dark:border-[#2a323e] shadow-md px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <i className="fas fa-gear text-lg text-[#1b2028] dark:text-slate-200 w-7 text-center" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#1b2028] dark:text-white">
                          Pengaturan
                        </p>
                        <p className="text-xs text-[#5b616e] dark:text-slate-400">
                          {accountMode === "pengguna"
                            ? "Mode Pengguna (TWS)"
                            : "Mode Keluarga"}
                        </p>
                      </div>
                    </div>
                    <i className="fas fa-chevron-right text-xs text-slate-400" />
                  </button>

                  <div className="pt-4 flex justify-end">
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="text-sm font-bold text-[#991b1b] dark:text-red-400 cursor-pointer"
                    >
                      Keluar
                    </button>
                  </div>
                </div>
              )}

              {accountModal === "settings" && (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 mb-2">
                    <button
                      type="button"
                      onClick={() => setAccountModal("none")}
                      aria-label="Kembali"
                      className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-[#1d232c] flex items-center justify-center text-[#1b2028] dark:text-white cursor-pointer"
                    >
                      <i className="fas fa-chevron-left text-sm" />
                    </button>
                    <h2 className="text-xl font-extrabold text-[#1b2028] dark:text-white">
                      Pengaturan
                    </h2>
                  </div>

                  <div className="rounded-3xl bg-white dark:bg-[#1d232c] border border-slate-100 dark:border-[#2a323e] shadow-md px-5 py-4 space-y-3">
                    <p className="text-sm font-bold text-[#1b2028] dark:text-white">
                      Mode Akun
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleSwitchAccountMode("keluarga")}
                        className={`h-10 rounded-2xl text-xs font-bold transition-colors cursor-pointer ${
                          accountMode === "keluarga"
                            ? "bg-[#1b2028] text-white dark:bg-[#e7dec8] dark:text-[#1b2028]"
                            : "bg-slate-100 dark:bg-[#252c37] text-[#5b616e] dark:text-slate-300"
                        }`}
                      >
                        Mode Keluarga
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSwitchAccountMode("pengguna")}
                        className={`h-10 rounded-2xl text-xs font-bold transition-colors cursor-pointer ${
                          accountMode === "pengguna"
                            ? "bg-black text-white dark:bg-white dark:text-black"
                            : "bg-slate-100 dark:bg-[#252c37] text-[#5b616e] dark:text-slate-300"
                        }`}
                      >
                        Mode Pengguna
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {accountModal === "profile" && (
                <form
                  onSubmit={handleSaveProfile}
                  className="space-y-5 pt-2 animate-fade-in"
                >
                  <div className="flex flex-col items-center gap-2.5 py-3">
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      aria-label="Upload foto profil dari galeri"
                      className="relative w-32 h-32 rounded-full bg-slate-200 dark:bg-[#2b3340] overflow-hidden flex items-center justify-center text-slate-400 dark:text-slate-300 cursor-pointer"
                    >
                      {editAvatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={editAvatarUrl}
                          alt={currentUser.fullName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <i className="fas fa-user text-5xl" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      className="text-xs font-bold text-[#1d4ed8] dark:text-[#e7dec8] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <i className="fas fa-image text-xs" />
                      <span>Upload foto dari galeri</span>
                    </button>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-[#1b2028] dark:text-slate-200 mb-2">
                      Nama lengkap
                    </label>
                    <input
                      type="text"
                      value={editFullName}
                      onChange={(e) => setEditFullName(e.target.value)}
                      className="w-full h-12 px-5 rounded-full bg-slate-100 dark:bg-[#252c37] text-base font-medium text-[#1b2028] dark:text-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-[#1b2028] dark:text-slate-200 mb-2">
                      Alamat Gmail
                    </label>
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      className="w-full h-12 px-5 rounded-full bg-slate-100 dark:bg-[#252c37] text-base font-medium text-[#1b2028] dark:text-white focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      className="text-sm font-bold text-[#1d4ed8] dark:text-[#e7dec8] px-3 py-1.5 cursor-pointer"
                    >
                      Simpan
                    </button>
                  </div>
                </form>
              )}

              {accountModal === "password" && (
                <form
                  onSubmit={handleSavePassword}
                  className="space-y-5 pt-4 animate-fade-in"
                >
                  <h2 className="text-2xl font-extrabold text-[#1b2028] dark:text-white">
                    Kelola Password Anda
                  </h2>

                  <div>
                    <label className="block text-sm font-medium text-[#1b2028] dark:text-slate-200 mb-2">
                      Masukkan Password Anda
                    </label>
                    <input
                      type="password"
                      value={editPassword}
                      onChange={(e) => setEditPassword(e.target.value)}
                      placeholder="Minimal 8 karakter"
                      className="w-full h-12 px-5 rounded-full bg-slate-100 dark:bg-[#252c37] text-base text-[#1b2028] dark:text-white focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-col items-end gap-3">
                    <button
                      type="button"
                      onClick={openInAppResetPassword}
                      className="text-xs font-semibold text-[#1b2028] dark:text-slate-300 cursor-pointer"
                    >
                      Lupa password?
                    </button>
                    <button
                      type="submit"
                      className="text-sm font-bold text-[#1d4ed8] dark:text-[#e7dec8] px-3 py-1.5 cursor-pointer"
                    >
                      Simpan
                    </button>
                  </div>
                </form>
              )}

              {accountModal === "cane-id" && (
                <form
                  onSubmit={handleSaveCaneId}
                  className="space-y-5 pt-4 animate-fade-in"
                >
                  <div className="flex items-center gap-3 text-2xl font-extrabold text-[#1b2028] dark:text-white">
                    <CaneIcon className="w-6 h-6" />
                    <span>ID Tongkat</span>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-[#1b2028] dark:text-slate-200 mb-2">
                      Nama pengguna tongkat
                    </label>
                    <input
                      type="text"
                      value={editStickUserName}
                      onChange={(e) => setEditStickUserName(e.target.value)}
                      className="w-full h-12 px-5 rounded-full bg-slate-100 dark:bg-[#252c37] text-base font-medium text-[#1b2028] dark:text-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-[#1b2028] dark:text-slate-200 mb-2">
                      ID Tongkat
                    </label>
                    <input
                      type="text"
                      value={editStickCode}
                      onChange={(e) => setEditStickCode(e.target.value)}
                      className="w-full h-12 px-5 rounded-full bg-slate-100 dark:bg-[#252c37] text-base font-medium text-[#1b2028] dark:text-white focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      className="text-sm font-bold text-[#1d4ed8] dark:text-[#e7dec8] px-3 py-1.5 cursor-pointer"
                    >
                      Simpan
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </main>
      )}

      {/* ================= MOBILE BOTTOM NAVIGATION BAR ================= */}
      <nav
        className={`md:hidden shrink-0 z-30 h-16 bg-white dark:bg-black border-t border-slate-200 dark:border-zinc-800 grid ${showTwsPrimaryInLeft ? "grid-cols-3" : "grid-cols-2"} items-center pb-safe`}
      >
        <button
          type="button"
          onClick={() => {
            setScreen("dashboard");
            setActivePanel("cane");
            setAccountModal("none");
          }}
          aria-label="Beranda"
          className={`h-full flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${screen === "dashboard" && activePanel === "cane"
            ? "text-black dark:text-white"
            : "text-slate-400 dark:text-slate-500"
            }`}
        >
          <i aria-hidden="true" className="far fa-compass text-lg" />
          <span className="text-[10px] font-bold leading-none">
            {showTwsPrimaryInLeft ? "Beranda" : "Perjalanan"}
          </span>
        </button>

        {showTwsPrimaryInLeft && (
          <button
            type="button"
            onClick={() => {
              setScreen("dashboard");
              setActivePanel("smart-cane");
              setAccountModal("none");
            }}
            aria-label="Tongkat"
            className={`h-full flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${screen === "dashboard" && activePanel === "smart-cane"
              ? "text-black dark:text-white"
              : "text-slate-400 dark:text-slate-500"
              }`}
          >
            <CaneIcon className="w-5 h-5" />
            <span className="text-[10px] font-bold leading-none">Tongkat</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setScreen("dashboard");
            setActivePanel("account");
            setAccountModal("none");
          }}
          aria-label="Akun"
          className={`h-full flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${screen === "dashboard" && activePanel === "account"
            ? "text-black dark:text-white"
            : "text-slate-400 dark:text-slate-500"
            }`}
        >
          <i aria-hidden="true" className="far fa-user text-lg" />
          <span className="text-[10px] font-bold leading-none">Akun</span>
        </button>
      </nav>

      {/* Toast Notifications */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-3 rounded-xl shadow-lg text-xs font-bold pointer-events-auto animate-fade-in ${t.type === "danger"
              ? "bg-[#b91c1c] text-white"
              : "bg-[#1b2028] dark:bg-[#e7dec8] text-white dark:text-[#1b2028]"
              }`}
          >
            {t.msg}
          </div>
        ))}
      </div>
    </div>
  );
}