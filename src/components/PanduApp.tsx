"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import AuthScreen from "./AuthScreen";
import EdgeAiAnalyticsPanel from "./EdgeAiAnalyticsPanel";
import TwsVoiceCompanion from "./TwsVoiceCompanion";
import {
  DEFAULT_COORDS,
  DEFAULT_STICK_CODE,
  deriveEdgeAiPrediction,
  getStickFirebaseUrl,
  getStickOwnerFirebaseUrl,
  getUserFirebaseUrl,
  type AccountMode,
  type ConnectionState,
  type Coords,
  type EdgeAiPrediction,
  type FirebaseStickData,
  type StickOwnerRecord,
  type ToastItem,
  type UserAccount,
} from "@/types/pandu";

const LeafletMap = dynamic(() => import("./LeafletMap"), { ssr: false });

const ACCOUNTS_KEY = "tj_accounts_v1";
const SESSION_KEY = "tj_session_v1";

type InnerPanel = "cane" | "account";
type AccountModal = "none" | "profile" | "password" | "cane-id";
type AppScreen = "dashboard" | "notifications" | "reset-password";

interface SosAlertItem {
  id: string;
  userName: string;
  address: string;
  dateTime: string;
  handled: boolean;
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

  // In-app Reset Password (3 steps — real Gmail OTP API, untouched)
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
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [addressFull, setAddressFull] = useState<string | null>(null);
  const [destinationText, setDestinationText] = useState<string | null>(null);
  const [sosActive, setSosActive] = useState(false);
  const [sosTime, setSosTime] = useState("");
  const [sosAlerts, setSosAlerts] = useState<SosAlertItem[]>([]);
  const [forceMonitorView, setForceMonitorView] = useState(false);

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const lastGeocodeRef = useRef<{ lat: number; lng: number }>({
    lat: 0,
    lng: 0,
  });
  const prevSosRef = useRef(false);
  const toastIdRef = useRef(0);
  const lastPayloadHashRef = useRef<string | null>(null);
  const lastPayloadChangeAtRef = useRef<number>(0);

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
          const cleanStickName = (parsed.stickUserName || "Alian").replace(
            /^Tongkat\s+/i,
            ""
          );
          setCurrentUser({
            fullName: parsed.fullName || "Pengguna",
            email: parsed.email,
            password: parsed.password || "",
            stickUserName: cleanStickName,
            deviceName: cleanStickName,
            stickCode: parsed.stickCode || DEFAULT_STICK_CODE,
            accountMode: parsed.accountMode || "keluarga",
            avatarUrl: parsed.avatarUrl,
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
      if (typeof data.foto === "string" && data.foto.length > 20) {
        setFotoUrl(data.foto);
      }
      if (typeof data.tujuan === "string" && data.tujuan.trim().length > 0) {
        setDestinationText(data.tujuan.trim());
      } else {
        setDestinationText(null);
      }

      const isSos = data.sos_aktif === true;
      setSosActive(isSos);
      if (isSos && !prevSosRef.current) {
        const now = new Date();
        const dd = String(now.getDate()).padStart(2, "0");
        const mm = String(now.getMonth() + 1).padStart(2, "0");
        const yyyy = now.getFullYear();
        const hh = String(now.getHours()).padStart(2, "0");
        const min = String(now.getMinutes()).padStart(2, "0");
        setSosTime(`${hh}.${min} WIB`);
        const userName = (currentUser?.stickUserName || "Pengguna").replace(
          /^Tongkat\s+/i,
          ""
        );
        const newAlert: SosAlertItem = {
          id: `sos-${Date.now()}`,
          userName,
          address: addressFull || "Lokasi GPS perangkat",
          dateTime: `${dd}/${mm}/${yyyy} - ${hh}.${min}`,
          handled: false,
        };
        setSosAlerts((prev) => [newAlert, ...prev]);
        showToast(`DARURAT! ${userName} meminta bantuan!`, "danger");
      }
      prevSosRef.current = isSos;
    },
    [reverseGeocode, showToast, currentUser?.stickUserName, addressFull]
  );

  // Live Firebase Polling (every 2 seconds when logged in) with automatic 15s offline timeout
  useEffect(() => {
    if (!currentUser) return;
    let active = true;
    const OFFLINE_TIMEOUT_MS = 15000;

    // Reset stale tracker whenever user/stickCode changes
    lastPayloadHashRef.current = null;
    lastPayloadChangeAtRef.current = 0;

    const markOffline = () => {
      setConnectionState("waiting");
      setGpsActive(false);
      setBattery(null);
      setJarakCm(null);
      setEdgeAi(deriveEdgeAiPrediction(null));
      setFotoUrl(null);
      setDestinationText(null);
      setStartCoords(null);
      setTrail([]);
    };

    const poll = async () => {
      try {
        const res = await fetch(firebaseUrl, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as FirebaseStickData | null;
        if (!active) return;

        if (!data || typeof data !== "object") {
          markOffline();
          return;
        }

        const now = Date.now();

        // 1. If ESP32 sends an epoch timestamp (last_seen / updated_at), check freshness directly
        const rawTs = data.last_seen ?? data.updated_at;
        if (typeof rawTs === "number" && rawTs > 1_000_000_000) {
          const tsMs = rawTs < 10_000_000_000 ? rawTs * 1000 : rawTs;
          if (now - tsMs > OFFLINE_TIMEOUT_MS) {
            markOffline();
            return;
          }
          setConnectionState("online");
          applyFirebaseData(data);
          return;
        }

        // 2. Fallback change-detection: if ESP32 is unplugged, Firebase keeps the exact same frozen JSON.
        // Detect fresh activity whenever payload changes; if frozen > 15s, mark device offline automatically.
        const payloadHash = JSON.stringify(data);
        if (lastPayloadHashRef.current === null) {
          // First poll on page load: wait for an actual live change from ESP32 before confirming online,
          // so stale data left in Firebase while ESP32 is off does NOT falsely show "Terhubung".
          lastPayloadHashRef.current = payloadHash;
          lastPayloadChangeAtRef.current = 0;
          markOffline();
          return;
        }

        if (payloadHash !== lastPayloadHashRef.current) {
          lastPayloadHashRef.current = payloadHash;
          lastPayloadChangeAtRef.current = now;
          setConnectionState("online");
          applyFirebaseData(data);
          return;
        }

        // Payload unchanged — check if it has been frozen longer than OFFLINE_TIMEOUT_MS
        if (
          lastPayloadChangeAtRef.current === 0 ||
          now - lastPayloadChangeAtRef.current > OFFLINE_TIMEOUT_MS
        ) {
          markOffline();
        }
      } catch {
        if (!active) return;
        setConnectionState("error");
        setGpsActive(false);
        setBattery(null);
        setFotoUrl(null);
        setDestinationText(null);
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
    // Sync account edits (profile, avatar, password, stick ID) to Firebase cloud so HP & Laptop stay in sync
    fetch(getUserFirebaseUrl(updated.email), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updated),
    }).catch(() => {});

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
    setGpsActive(false);
    setConnectionState("idle");
    setTrail([]);
    setStartCoords(null);
    setBattery(null);
    setFotoUrl(null);
    setAddressFull(null);
    setDestinationText(null);
    setSosActive(false);
    setSosAlerts([]);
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

        // Center-crop square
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

        // Release old stick ID ownership if owned by this user
        if (oldCode) {
          fetch(getStickOwnerFirebaseUrl(oldCode), {
            method: "DELETE",
          }).catch(() => {});
        }

        // Claim new stick ID ownership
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
    showToast("Sinyal darurat SOS dikirim!", "danger");
  }

  async function handleHandleSos(alertId?: string) {
    setSosActive(false);
    prevSosRef.current = false;
    setSosAlerts((prev) =>
      prev.map((a) =>
        !alertId || a.id === alertId ? { ...a, handled: true } : a
      )
    );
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

  // In-app Reset Password handlers (untouched Gmail OTP flow)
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

  // Startup Authentication Gate (untouched)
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
  const isUserVoiceLayout =
    accountMode === "pengguna" && !forceMonitorView && activePanel === "cane";
  const isOnline = connectionState === "online";
  const hasUnreadSos = sosActive || sosAlerts.some((a) => !a.handled);
  const distanceFromStartM =
    gpsActive && startCoords ? haversineMeters(startCoords, coords) : null;

  // Dedicated 3-Step Reset Password Page (untouched)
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
      {/* Hidden shared file input for gallery avatar upload (Desktop & Mobile) */}
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        onChange={handleAvatarFileChange}
        className="hidden"
      />

      {/* Top Bar: Logo Pandu + pandu (left) + Theme & Bell icons */}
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

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? "Mode terang" : "Mode gelap"}
            className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-[#1d232c] flex items-center justify-center text-[#1b2028] dark:text-white transition-colors cursor-pointer"
          >
            <i
              className={`far ${darkMode ? "fa-sun" : "fa-moon"} text-lg`}
            />
          </button>

          <button
            type="button"
            onClick={() =>
              setScreen((s) =>
                s === "notifications" ? "dashboard" : "notifications"
              )
            }
            aria-label="Notifikasi permintaan bantuan"
            className="hidden md:flex relative w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-[#1d232c] items-center justify-center text-[#1b2028] dark:text-white transition-colors cursor-pointer"
          >
            <i className="far fa-bell text-lg" />
            {hasUnreadSos && (
              <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-red-600 ring-2 ring-white dark:ring-[#12161d]" />
            )}
          </button>
        </div>
      </header>

      {/* ================= SCREEN: NOTIFIKASI BANTUAN ================= */}
      {screen === "notifications" && (
        <main className="flex-1 min-h-0 overflow-y-auto w-full max-w-[1000px] mx-auto px-5 sm:px-8 py-6 space-y-5 animate-fade-in">
          {sosAlerts.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-[#2a323e] bg-slate-50 dark:bg-[#1d232c] p-10 text-center">
              <i className="far fa-bell text-2xl text-slate-400 mb-3 block" />
              <p className="text-sm font-bold text-[#1b2028] dark:text-white">
                Belum ada notifikasi permintaan bantuan
              </p>
              <p className="text-xs text-[#5b616e] dark:text-slate-400 mt-1">
                Notifikasi darurat akan muncul di sini saat tombol bantuan pada
                tongkat ditekan.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {sosAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className={`rounded-2xl p-6 text-white shadow-md transition-colors ${
                    alert.handled ? "bg-[#d65c5c]" : "bg-[#b91c1c]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 text-lg font-extrabold">
                    <i className="fas fa-triangle-exclamation text-base" />
                    <span>{alert.userName} Meminta Bantuan</span>
                  </div>
                  <p className="text-sm font-semibold mt-2 text-white/95">
                    {alert.address}
                  </p>
                  <div className="mt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span className="text-xs text-white/90">
                      {alert.dateTime}
                    </span>
                    <button
                      type="button"
                      disabled={alert.handled}
                      onClick={() => handleHandleSos(alert.id)}
                      className={`px-7 h-9 rounded-full text-xs font-bold transition-colors ${
                        alert.handled
                          ? "bg-slate-200/80 text-slate-700 cursor-default"
                          : "bg-white text-[#1b2028] hover:bg-slate-100 cursor-pointer shadow-sm"
                      }`}
                    >
                      Saya Akan Tangani
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </main>
      )}

      {/* ================= SCREEN: MAIN MAP DASHBOARD ================= */}
      {screen === "dashboard" && (
        <main className="relative flex-1 min-h-0 w-full overflow-hidden">
          {/* ================= MODE PENGGUNA: ACCESSIBLE BLACK & WHITE POCKET/TWS VIEW ================= */}
          {isUserVoiceLayout ? (
            <div className="h-full overflow-y-auto bg-white dark:bg-black text-black dark:text-white px-5 py-6 pb-20 md:pb-8 animate-fade-in">
              <div className="w-full max-w-[540px] mx-auto space-y-5">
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
                  destinationText={destinationText}
                  edgeAi={edgeAi}
                  aksiTombol={aksiTombol}
                  aksiTs={aksiTs}
                  firebaseUrl={firebaseUrl}
                  onTriggerSos={handleTriggerSosFromTws}
                  onRouteAssigned={(place) => setDestinationText(place)}
                />

                {/* Screen-reader friendly compact status (Black & White only) */}
                <section
                  aria-label="Ringkasan Status Tongkat"
                  className="grid grid-cols-2 gap-3"
                >
                  <div className="rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
                      Baterai
                    </p>
                    <p className="text-2xl font-extrabold text-black dark:text-white mt-1">
                      {isOnline && battery !== null ? `${battery}%` : "--"}
                    </p>
                  </div>

                  <div className="rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
                      Tujuan Rute Aktif
                    </p>
                    <p className="text-sm font-extrabold text-black dark:text-white mt-1 line-clamp-2">
                      {isOnline && destinationText
                        ? destinationText
                        : "Belum ada rute"}
                    </p>
                  </div>
                </section>

                {/* Optional button to open Map / Monitor view for companion */}
                <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setForceMonitorView(true)}
                    className="px-4 h-10 rounded-full border border-black dark:border-white text-xs font-bold text-black dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer"
                  >
                    Buka Peta / Mode Pemantau
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePanel("account")}
                    className="px-4 h-10 rounded-full border border-neutral-300 dark:border-neutral-700 text-xs font-bold text-neutral-700 dark:text-neutral-300 cursor-pointer"
                  >
                    Pengaturan Akun
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Full-screen Interactive Leaflet Map (always mounted on desktop; mounted on mobile when on Cane tab) */}
              <div
                className={`absolute inset-0 ${
                  activePanel === "account" ? "hidden md:block" : "block"
                }`}
              >
                <LeafletMap
                  mode="beranda"
                  coords={coords}
                  showMarker={gpsActive}
                  trail={trail}
                  sosActive={sosActive}
                  darkMode={darkMode}
                  visible={screen === "dashboard"}
                  label={stickUserName}
                  className="tj-map-fullscreen"
                />
              </div>

              {accountMode === "pengguna" && forceMonitorView && (
                <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30">
                  <button
                    type="button"
                    onClick={() => setForceMonitorView(false)}
                    className="px-4 h-9 rounded-full bg-black text-white dark:bg-white dark:text-black text-xs font-bold shadow-lg cursor-pointer"
                  >
                    Kembali ke Mode Suara TWS
                  </button>
                </div>
              )}

          {/* ================= DESKTOP FLOATING LEFT PANEL + SUB-CARDS (md:flex) ================= */}
          <div className="hidden md:flex relative z-20 pointer-events-none p-6 flex-row items-start gap-5">
            {/* Main Left Card (Icon Rail + Active Panel) */}
            <section className="pointer-events-auto w-full max-w-[360px] bg-white dark:bg-[#141416] border border-slate-100 dark:border-zinc-800 rounded-3xl shadow-xl flex min-h-[460px] overflow-hidden animate-fade-in">
              {/* Left Vertical Icon Rail */}
              <aside className="w-16 border-r border-slate-200 dark:border-zinc-800 py-7 px-1.5 flex flex-col items-center gap-4 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActivePanel("cane");
                    setAccountModal("none");
                  }}
                  aria-label="Tongkat"
                  className={`w-full py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                    activePanel === "cane"
                      ? "bg-slate-100 dark:bg-[#2b3340] text-[#1b2028] dark:text-white"
                      : "text-slate-400 hover:text-[#1b2028] dark:hover:text-white"
                  }`}
                >
                  <CaneIcon className="w-5 h-5" />
                  <span className="text-[10px] font-semibold leading-tight text-center line-clamp-2 w-full">
                    Pantau {stickUserName}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActivePanel("account")}
                  aria-label="Akun"
                  className={`w-full py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                    activePanel === "account"
                      ? "bg-slate-100 dark:bg-[#2b3340] text-[#1b2028] dark:text-white"
                      : "text-slate-400 hover:text-[#1b2028] dark:hover:text-white"
                  }`}
                >
                  <i className="far fa-user text-base" />
                  <span className="text-[10px] font-semibold leading-none">
                    Akun
                  </span>
                </button>
              </aside>

              {/* Panel Body */}
              <div className="flex-1 p-5 flex flex-col justify-between min-w-0">
                {/* ---------- PANEL 1: CANE VIEW (PDF 2 & 3) ---------- */}
                {activePanel === "cane" && (
                  <div className="space-y-4 animate-fade-in">
                    {/* Name & Connection Status */}
                    <div className="flex items-center justify-between gap-2">
                      <h1 className="text-xl font-extrabold text-[#1b2028] dark:text-white truncate">
                        {stickUserName}
                      </h1>
                      <span
                        className={`text-xs font-bold shrink-0 ${
                          isOnline
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-red-600 dark:text-red-400"
                        }`}
                      >
                        {isOnline ? "Terhubung" : "Belum tersambung"}
                      </span>
                    </div>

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

                    {/* Destination / Route Pill Card (only shows destination when Firebase has `tujuan`) */}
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

                    {/* Bottom 2 Cards: Baterai & Akurasi Lokasi */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-2xl bg-[#fef5e7] dark:bg-zinc-800/80 dark:border dark:border-zinc-700/60 px-3 py-4 text-center flex flex-col items-center justify-center">
                        <p className="text-[11px] font-medium text-[#1b2028] dark:text-zinc-300">
                          Baterai
                        </p>
                        <p className="text-xl font-extrabold text-[#1b2028] dark:text-white mt-1">
                          {isOnline && battery !== null ? `${battery}%` : "--"}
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

                    {/* Edge AI Analytics Panel & TWS Testing Companion */}
                    <EdgeAiAnalyticsPanel
                      prediction={edgeAi}
                      distanceHistory={distanceHistory}
                      isOnline={isOnline}
                    />
                    <TwsVoiceCompanion
                      variant="compact"
                      stickCode={stickCode}
                      stickUserName={stickUserName}
                      isOnline={isOnline}
                      coords={coords}
                      gpsActive={gpsActive}
                      battery={battery}
                      jarakCm={jarakCm}
                      fotoUrl={fotoUrl}
                      objekSekitar={objekSekitar}
                      destinationText={destinationText}
                      edgeAi={edgeAi}
                      aksiTombol={aksiTombol}
                      aksiTs={aksiTs}
                      firebaseUrl={firebaseUrl}
                      onTriggerSos={handleTriggerSosFromTws}
                      onRouteAssigned={(place) => setDestinationText(place)}
                    />
                  </div>
                )}

                {/* ---------- PANEL 2: AKUN VIEW ---------- */}
                {activePanel === "account" && (
                  <div className="flex flex-col justify-between h-full animate-fade-in">
                    <div className="space-y-3.5">
                      <h1 className="text-xl font-extrabold text-[#1b2028] dark:text-white mb-2">
                        Akun
                      </h1>

                      {/* 1. Profil Pill */}
                      <button
                        type="button"
                        onClick={() => openAccountSubModal("profile")}
                        className="w-full rounded-2xl bg-white dark:bg-[#252c37] border border-slate-100 dark:border-[#343e4d] shadow-md hover:shadow-lg px-4 py-3 flex items-center gap-3 text-left transition-all cursor-pointer"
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

                      {/* 2. Password Pill */}
                      <button
                        type="button"
                        onClick={() => openAccountSubModal("password")}
                        className="w-full rounded-2xl bg-white dark:bg-[#252c37] border border-slate-100 dark:border-[#343e4d] shadow-md hover:shadow-lg px-4 py-3 flex items-center gap-3 text-left transition-all cursor-pointer"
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

                      {/* 3. ID Tongkat Pill */}
                      <button
                        type="button"
                        onClick={() => openAccountSubModal("cane-id")}
                        className="w-full rounded-2xl bg-white dark:bg-[#252c37] border border-slate-100 dark:border-[#343e4d] shadow-md hover:shadow-lg px-4 py-3 flex items-center gap-3 text-left transition-all cursor-pointer"
                      >
                        <CaneIcon className="w-5 h-5 text-[#1b2028] dark:text-slate-200 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#1b2028] dark:text-white">
                            ID Tongkat
                          </p>
                          <p className="text-[11px] text-[#5b616e] dark:text-slate-400 truncate">
                            {stickCode}
                          </p>
                        </div>
                      </button>

                      {/* 4. Mode Akun Switcher (Keluarga vs Pengguna TWS) */}
                      <div className="rounded-2xl bg-white dark:bg-[#252c37] border border-slate-100 dark:border-[#343e4d] shadow-md px-3.5 py-3 space-y-2">
                        <p className="text-[11px] font-bold text-[#1b2028] dark:text-white">
                          Mode Akun
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSwitchAccountMode("keluarga")}
                            className={`h-8 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                              accountMode === "keluarga"
                                ? "bg-[#1b2028] text-white dark:bg-[#e7dec8] dark:text-[#1b2028]"
                                : "bg-slate-100 dark:bg-[#1d232c] text-[#5b616e] dark:text-slate-300"
                            }`}
                          >
                            Keluarga
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSwitchAccountMode("pengguna")}
                            className={`h-8 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                              accountMode === "pengguna"
                                ? "bg-black text-white dark:bg-white dark:text-black"
                                : "bg-slate-100 dark:bg-[#1d232c] text-[#5b616e] dark:text-slate-300"
                            }`}
                          >
                            Pengguna TWS
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Keluar */}
                    <div className="pt-6 flex justify-end">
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

            {/* ---------- FLOATING AKUN SUB-CARDS ---------- */}
            {activePanel === "account" && accountModal === "profile" && (
              <form
                onSubmit={handleSaveProfile}
                className="pointer-events-auto w-full max-w-[360px] md:mt-8 bg-white dark:bg-[#1d232c] border border-slate-100 dark:border-[#2a323e] rounded-3xl shadow-xl p-6 space-y-4 animate-fade-in"
              >
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    aria-label="Ganti foto profil"
                    className="relative w-12 h-12 rounded-full bg-slate-200 dark:bg-[#2b3340] overflow-hidden flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0 group cursor-pointer"
                  >
                    {editAvatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={editAvatarUrl}
                        alt={currentUser.fullName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <i className="fas fa-user text-base" />
                    )}
                    <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-xs transition-opacity">
                      <i className="fas fa-camera" />
                    </span>
                  </button>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1b2028] dark:text-white truncate">
                      {currentUser.fullName}
                    </p>
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      className="text-[11px] font-semibold text-[#1d4ed8] dark:text-[#e7dec8] hover:underline cursor-pointer"
                    >
                      Upload foto dari galeri
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Nama lengkap
                  </label>
                  <input
                    type="text"
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    className="w-full h-11 px-4 rounded-2xl bg-slate-100 dark:bg-[#252c37] text-sm font-medium text-[#1b2028] dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-300 dark:focus:ring-[#343e4d]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Alamat Gmail
                  </label>
                  <input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    className="w-full h-11 px-4 rounded-2xl bg-slate-100 dark:bg-[#252c37] text-sm font-medium text-[#1b2028] dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-300 dark:focus:ring-[#343e4d]"
                  />
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    className="px-5 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-[#2b3340] dark:hover:bg-[#343e4d] text-[#1d4ed8] dark:text-[#e7dec8] text-xs font-bold transition-colors cursor-pointer"
                  >
                    Simpan
                  </button>
                </div>
              </form>
            )}

            {activePanel === "account" && accountModal === "password" && (
              <form
                onSubmit={handleSavePassword}
                className="pointer-events-auto w-full max-w-[360px] md:mt-8 bg-white dark:bg-[#1d232c] border border-slate-100 dark:border-[#2a323e] rounded-3xl shadow-xl p-6 space-y-4 animate-fade-in"
              >
                <h2 className="text-lg font-extrabold text-[#1b2028] dark:text-white">
                  Kelola Password Anda
                </h2>

                <div>
                  <label className="block text-xs font-medium text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Masukkan Password Anda
                  </label>
                  <input
                    type="password"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="w-full h-11 px-4 rounded-2xl bg-slate-100 dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-300 dark:focus:ring-[#343e4d]"
                  />
                </div>

                <div className="flex flex-col items-end gap-2">
                  <button
                    type="button"
                    onClick={openInAppResetPassword}
                    className="text-xs font-semibold text-[#1b2028] dark:text-slate-300 hover:underline cursor-pointer"
                  >
                    Lupa password?
                  </button>
                  <button
                    type="submit"
                    className="px-5 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-[#2b3340] dark:hover:bg-[#343e4d] text-[#1d4ed8] dark:text-[#e7dec8] text-xs font-bold transition-colors cursor-pointer"
                  >
                    Simpan
                  </button>
                </div>
              </form>
            )}

            {activePanel === "account" && accountModal === "cane-id" && (
              <form
                onSubmit={handleSaveCaneId}
                className="pointer-events-auto w-full max-w-[360px] md:mt-8 bg-white dark:bg-[#1d232c] border border-slate-100 dark:border-[#2a323e] rounded-3xl shadow-xl p-6 space-y-4 animate-fade-in"
              >
                <div className="flex items-center gap-2.5 text-lg font-extrabold text-[#1b2028] dark:text-white">
                  <CaneIcon className="w-5 h-5" />
                  <span>ID Tongkat</span>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Nama pengguna tongkat
                  </label>
                  <input
                    type="text"
                    value={editStickUserName}
                    onChange={(e) => setEditStickUserName(e.target.value)}
                    className="w-full h-11 px-4 rounded-2xl bg-slate-100 dark:bg-[#252c37] text-sm font-medium text-[#1b2028] dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-300 dark:focus:ring-[#343e4d]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#1b2028] dark:text-slate-200 mb-1.5">
                    ID Tongkat
                  </label>
                  <input
                    type="text"
                    value={editStickCode}
                    onChange={(e) => setEditStickCode(e.target.value)}
                    className="w-full h-11 px-4 rounded-2xl bg-slate-100 dark:bg-[#252c37] text-sm font-medium text-[#1b2028] dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-300 dark:focus:ring-[#343e4d]"
                  />
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    className="px-5 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-[#2b3340] dark:hover:bg-[#343e4d] text-[#1d4ed8] dark:text-[#e7dec8] text-xs font-bold transition-colors cursor-pointer"
                  >
                    Simpan
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* ================= MOBILE CANE BOTTOM SHEET + CAMERA OVERLAY (< md) ================= */}
          {activePanel === "cane" && (
            <div className="md:hidden absolute left-0 right-0 bottom-0 z-20 pointer-events-none flex flex-col">
              {/* Floating Camera Preview Card above bottom sheet (toggled by center camera button) */}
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

              {/* Native-style Swipeable Bottom Sheet (exact 72px visible header when collapsed via CSS calc — zero cut-off on refresh!) */}
              <div
                ref={sheetRef}
                onTouchStart={(e) => {
                  const totalH = sheetRef.current?.offsetHeight || 256;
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
                className={`pointer-events-auto touch-none bg-white dark:bg-[#141416] border-t border-slate-100 dark:border-zinc-800 rounded-t-3xl shadow-[0_-8px_30px_rgba(0,0,0,0.12)] px-4 pt-2.5 pb-4 will-change-transform ${
                  isDraggingSheet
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
                    aria-label="Tarik atas atau bawah panel tongkat"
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
                      className={`text-xs font-bold shrink-0 ${
                        isOnline
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-red-600 dark:text-red-400"
                      }`}
                    >
                      {isOnline ? "Terhubung" : "Belum tersambung"}
                    </span>
                  </button>
                </div>

                {/* Expandable content — always rendered inside sheet so sliding up reveals it smoothly with zero gap */}
                <div className="pt-3 space-y-3">
                  {/* Route Card (soft monochrome in dark mode; only shows destination when Firebase has `tujuan`) */}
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

                  {/* 3-Column Row: Baterai | Camera Toggle | Akurasi Lokasi */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-2xl bg-[#fef5e7] dark:bg-zinc-800/80 dark:border dark:border-zinc-700/60 px-2.5 py-3.5 text-center flex flex-col items-center justify-center">
                      <p className="text-[10px] font-medium text-[#1b2028] dark:text-zinc-300">
                        Baterai
                      </p>
                      <p className="text-lg font-extrabold text-[#1b2028] dark:text-white mt-0.5">
                        {isOnline && battery !== null ? `${battery} %` : "--"}
                      </p>
                      <p className="text-[9px] text-[#5b616e] dark:text-zinc-400 mt-1 leading-snug">
                        {isOnline && battery !== null
                          ? battery >= 25
                            ? "cukup untuk perjalanan"
                            : "baterai lemah"
                          : "belum tersambung"}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setMobileCameraOpen((v) => !v)}
                      aria-label="Kamera"
                      className={`rounded-2xl flex flex-col items-center justify-center gap-1 py-2.5 transition-colors cursor-pointer ${
                        mobileCameraOpen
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
                        Akurasi Lokasi
                      </p>
                      <p className="text-lg font-extrabold text-[#1b2028] dark:text-white mt-0.5">
                        {distanceFromStartM !== null
                          ? formatDistance(distanceFromStartM)
                          : "--"}
                      </p>
                      <p className="text-[9px] text-[#5b616e] dark:text-zinc-400 mt-1 leading-snug">
                        {gpsActive ? "dari titik awal" : "belum ada data"}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================= MOBILE FULL-PAGE AKUN & SUB-PAGES (< md) ================= */}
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
                        ID Tongkat &amp; Nama Pengguna
                      </p>
                      <p className="text-xs text-[#5b616e] dark:text-slate-400">
                        {stickCode}
                      </p>
                    </div>
                  </button>

                  {/* Mode Akun Switcher (Mobile) */}
                  <div className="rounded-3xl bg-white dark:bg-[#1d232c] border border-slate-100 dark:border-[#2a323e] shadow-md px-5 py-4 space-y-2.5">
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

          {/* Floating Top-Right SOS Card — ONLY shown when sos_aktif === true from ESP32 */}
          {sosActive && (
            <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20 w-[calc(100%-2rem)] max-w-[300px] rounded-2xl bg-[#b91c1c] text-white p-4 shadow-xl space-y-2.5 animate-fade-in">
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
          )}
            </>
          )}
        </main>
      )}

      {/* ================= MOBILE BOTTOM NAVIGATION BAR (3 ICONS WITH LABELS — ALWAYS LOCKED AT BOTTOM) ================= */}
      <nav className="md:hidden shrink-0 z-30 h-16 bg-white dark:bg-[#111113] border-t border-slate-200 dark:border-zinc-800 grid grid-cols-3 items-center pb-safe">
        <button
          type="button"
          onClick={() => {
            setScreen("dashboard");
            setActivePanel("cane");
            setAccountModal("none");
          }}
          aria-label="Tongkat"
          className={`h-full flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
            screen === "dashboard" && activePanel === "cane"
              ? "text-[#1b2028] dark:text-white"
              : "text-slate-400 dark:text-slate-500"
          }`}
        >
          <CaneIcon className="w-5 h-5" />
          <span className="text-[10px] font-semibold leading-none truncate max-w-[92px]">
            Pantau {stickUserName}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setScreen("notifications");
            setAccountModal("none");
          }}
          aria-label="Notifikasi"
          className={`h-full flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
            screen === "notifications"
              ? "text-[#1b2028] dark:text-white"
              : "text-slate-400 dark:text-slate-500"
          }`}
        >
          <span className="relative inline-flex">
            <i className="far fa-bell text-lg" />
            {hasUnreadSos && (
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-red-600 ring-2 ring-white dark:ring-[#12161d]" />
            )}
          </span>
          <span className="text-[10px] font-semibold leading-none">
            Notifikasi
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setScreen("dashboard");
            setActivePanel("account");
            setAccountModal("none");
          }}
          aria-label="Akun"
          className={`h-full flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
            screen === "dashboard" && activePanel === "account"
              ? "text-[#1b2028] dark:text-white"
              : "text-slate-400 dark:text-slate-500"
          }`}
        >
          <i className="far fa-user text-lg" />
          <span className="text-[10px] font-semibold leading-none">Akun</span>
        </button>
      </nav>

      {/* Toast Notifications */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-3 rounded-xl shadow-lg text-xs font-bold pointer-events-auto animate-fade-in ${
              t.type === "danger"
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
