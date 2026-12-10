"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import AuthScreen from "./AuthScreen";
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

type InnerPanel = "cane" | "smart-cane" | "account";
type AccountModal = "none" | "profile" | "password" | "cane-id" | "settings";
type AppScreen = "dashboard" | "reset-password";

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
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [addressFull, setAddressFull] = useState<string | null>(null);
  const [destinationText, setDestinationText] = useState<string | null>(null);
  const [sosActive, setSosActive] = useState(false);
  const [sosTime, setSosTime] = useState("");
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

  // Live Firebase Polling (every 2 seconds when logged in) with automatic 15s offline timeout
  useEffect(() => {
    if (!currentUser) return;
    let active = true;
    const OFFLINE_TIMEOUT_MS = 15000;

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

        const payloadHash = JSON.stringify(data);
        if (lastPayloadHashRef.current === null) {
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

        <div className="flex items-center gap-1">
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
            <i className="fas fa-gear text-lg" />
          </button>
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
        </div>
      </header>

      {/* ================= SCREEN: SPLIT-SCREEN DASHBOARD (LAYAR BELAH) ================= */}
      {screen === "dashboard" && (
        <main className="relative flex-1 min-h-0 w-full flex flex-col md:flex-row overflow-hidden">
          {/* ================= DESKTOP LEFT SPLIT PANE (Sembunyi saat Map Fullscreen) ================= */}
          {!isMapFullscreen && (
            <section className="hidden md:flex shrink-0 w-[410px] lg:w-[440px] h-full bg-white dark:bg-[#141416] border-r border-slate-200 dark:border-zinc-800 z-20 overflow-hidden animate-fade-in">
              {/* Left Vertical Icon Rail: Perjalanan & Akun */}
              <aside className="w-[72px] border-r border-slate-200 dark:border-zinc-800 py-6 px-1.5 flex flex-col items-center gap-4 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActivePanel("cane");
                    setAccountModal("none");
                  }}
                  aria-label="Perjalanan"
                  className={`w-full py-2.5 rounded-xl flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${activePanel === "cane"
                    ? "bg-slate-100 dark:bg-[#2b3340] text-[#1b2028] dark:text-white"
                    : "text-slate-400 hover:text-[#1b2028] dark:hover:text-white"
                    }`}
                >
                  <CaneIcon className="w-5 h-5" />
                  <span className="text-[10px] font-bold leading-none text-center">
                    Perjalanan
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
                  <i className="far fa-user text-base" />
                  <span className="text-[10px] font-bold leading-none">
                    Akun
                  </span>
                </button>
              </aside>

              {/* Scrollable Left Content Body */}
              <div className="flex-1 h-full overflow-y-auto p-5 flex flex-col justify-between min-w-0">
                {/* ---------- PANEL 1: PERJALANAN ---------- */}
                {activePanel === "cane" && (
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

                    {/* Lokasi Pengguna Saat Ini (Di atas MODE PENGGUNA · TWS) */}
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

                    {/* Jika Mode Pengguna aktif: Fitur Suara TWS langsung di Panel Kiri */}
                    {showTwsPrimaryInLeft ? (
                      <div className="space-y-4">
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
                          destinationText={destinationText}
                          edgeAi={edgeAi}
                          aksiTombol={aksiTombol}
                          aksiTs={aksiTs}
                          firebaseUrl={firebaseUrl}
                          onTriggerSos={handleTriggerSosFromTws}
                          onRouteAssigned={(place) => setDestinationText(place)}
                        />

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-3.5">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
                              Baterai
                            </p>
                            <p className="text-xl font-extrabold text-black dark:text-white mt-0.5">
                              {isOnline && battery !== null
                                ? `${battery}%`
                                : "--"}
                            </p>
                          </div>

                          <div className="rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-3.5">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
                              Tujuan Rute
                            </p>
                            <p className="text-xs font-extrabold text-black dark:text-white mt-1 line-clamp-2">
                              {isOnline && destinationText
                                ? destinationText
                                : "Belum ada rute"}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setForceMonitorView(true)}
                          className="w-full h-10 rounded-xl border border-slate-300 dark:border-zinc-700 text-xs font-bold text-[#1b2028] dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                        >
                          Lihat Kamera &amp; Detail Sensor
                        </button>
                      </div>
                    ) : (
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

                        {/* Kontrol Suara TWS */}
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
                          addressFull={addressFull}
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
                        className={`h-10 rounded-2xl text-xs font-bold transition-colors cursor-pointer ${accountMode === "keluarga"
                          ? "bg-[#1b2028] text-white dark:bg-[#e7dec8] dark:text-[#1b2028]"
                          : "bg-slate-100 dark:bg-[#252c37] text-[#5b616e] dark:text-slate-300"
                          }`}
                      >
                        Mode Keluarga
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSwitchAccountMode("pengguna")}
                        className={`h-10 rounded-2xl text-xs font-bold transition-colors cursor-pointer ${accountMode === "pengguna"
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
                            ID Tongkat
                          </p>
                          <p className="text-[11px] text-[#5b616e] dark:text-slate-400 truncate">
                            {stickCode}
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

                      {/* 4. Pengaturan (Mode Akun & Preferensi) */}
                      <button
                        type="button"
                        onClick={() => openAccountSubModal("settings")}
                        className="w-full rounded-2xl bg-white dark:bg-[#252c37] border border-slate-200 dark:border-[#343e4d] shadow-sm hover:shadow-md px-4 py-3 flex items-center justify-between gap-3 text-left transition-all cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <i className="fas fa-gear text-sm text-[#1b2028] dark:text-slate-200 w-5 text-center shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#1b2028] dark:text-white">
                              Pengaturan
                            </p>
                            <p className="text-[11px] text-[#5b616e] dark:text-slate-400 truncate">
                              {accountMode === "pengguna"
                                ? "Mode Pengguna (TWS)"
                                : "Mode Keluarga"}
                            </p>
                          </div>
                        </div>
                        <i className="fas fa-chevron-right text-xs text-slate-400" />
                      </button>

                      {accountModal === "settings" && (
                        <div className="rounded-2xl bg-slate-50 dark:bg-[#1d232c] border border-slate-200 dark:border-[#2a323e] p-4 space-y-3 animate-fade-in">
                          <p className="text-[11px] font-bold text-[#1b2028] dark:text-white">
                            Mode Akun
                          </p>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSwitchAccountMode("keluarga")}
                              className={`h-8 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${accountMode === "keluarga"
                                ? "bg-[#1b2028] text-white dark:bg-[#e7dec8] dark:text-[#1b2028]"
                                : "bg-white dark:bg-[#252c37] text-[#5b616e] dark:text-slate-300"
                                }`}
                            >
                              Keluarga
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSwitchAccountMode("pengguna")}
                              className={`h-8 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${accountMode === "pengguna"
                                ? "bg-black text-white dark:bg-white dark:text-black"
                                : "bg-white dark:bg-[#252c37] text-[#5b616e] dark:text-slate-300"
                                }`}
                            >
                              Pengguna TWS
                            </button>
                          </div>
                        </div>
                      )}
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
          {showTwsPrimaryInLeft && activePanel === "cane" && (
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
                  destinationText={destinationText}
                  edgeAi={edgeAi}
                  aksiTombol={aksiTombol}
                  aksiTs={aksiTs}
                  firebaseUrl={firebaseUrl}
                  onTriggerSos={handleTriggerSosFromTws}
                  onRouteAssigned={(place) => setDestinationText(place)}
                />
              </div>
            </div>
          )}

          {showTwsPrimaryInLeft && activePanel === "smart-cane" && (
            <div className="flex-1 h-full overflow-y-auto bg-white dark:bg-black px-4 py-5 md:px-8 md:py-6">
              <div className="mx-auto w-full max-w-[460px] space-y-4">
                <h1 className="text-center text-base font-extrabold text-black dark:text-white">
                  Tongkat Pandu
                </h1>

                <div className="rounded-2xl border border-black dark:border-white bg-white dark:bg-black p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
                      Status Perangkat
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full border border-black dark:border-white text-xs font-extrabold text-black dark:text-white">
                      {isOnline ? "Terhubung" : "Belum Tersambung"}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center pt-1">
                    <div className="rounded-xl border border-neutral-300 dark:border-neutral-700 p-2.5">
                      <p className="text-[10px] font-bold uppercase text-neutral-500 dark:text-neutral-400">
                        Kode
                      </p>
                      <p className="text-xs font-extrabold text-black dark:text-white mt-0.5">
                        {stickCode}
                      </p>
                    </div>
                    <div className="rounded-xl border border-neutral-300 dark:border-neutral-700 p-2.5">
                      <p className="text-[10px] font-bold uppercase text-neutral-500 dark:text-neutral-400">
                        Baterai
                      </p>
                      <p className="text-xs font-extrabold text-black dark:text-white mt-0.5">
                        {isOnline && battery !== null ? `${battery}%` : "--"}
                      </p>
                    </div>
                    <div className="rounded-xl border border-neutral-300 dark:border-neutral-700 p-2.5">
                      <p className="text-[10px] font-bold uppercase text-neutral-500 dark:text-neutral-400">
                        Sensor
                      </p>
                      <p className="text-xs font-extrabold text-black dark:text-white mt-0.5">
                        {isOnline && jarakCm !== null ? `${jarakCm} cm` : "--"}
                      </p>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setForceMonitorView(true)}
                  className="w-full min-h-[56px] rounded-2xl border border-black dark:border-white bg-white dark:bg-black px-5 text-sm font-extrabold text-black dark:text-white cursor-pointer"
                >
                  Kenali Tongkat &amp; Lihat Kamera
                </button>

                <div className="rounded-2xl border border-black dark:border-white bg-white dark:bg-black p-4 space-y-2">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
                    Daftar Perangkat
                  </p>
                  <div className="flex items-center justify-between text-sm font-bold text-black dark:text-white">
                    <span>{stickUserName} ({stickCode})</span>
                    <span className="text-xs">
                      {gpsActive ? "GPS Aktif" : "GPS Menunggu"}
                    </span>
                  </div>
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

                  <TwsVoiceCompanion
                    variant={showTwsPrimaryInLeft ? "accessible" : "compact"}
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
                    destinationText={destinationText}
                    edgeAi={edgeAi}
                    aksiTombol={aksiTombol}
                    aksiTs={aksiTs}
                    firebaseUrl={firebaseUrl}
                    onTriggerSos={handleTriggerSosFromTws}
                    onRouteAssigned={(place) => setDestinationText(place)}
                  />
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
                        ID Tongkat &amp; Nama Pengguna
                      </p>
                      <p className="text-xs text-[#5b616e] dark:text-slate-400">
                        {stickCode}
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
                        className={`h-10 rounded-2xl text-xs font-bold transition-colors cursor-pointer ${accountMode === "keluarga"
                          ? "bg-[#1b2028] text-white dark:bg-[#e7dec8] dark:text-[#1b2028]"
                          : "bg-slate-100 dark:bg-[#252c37] text-[#5b616e] dark:text-slate-300"
                          }`}
                      >
                        Mode Keluarga
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSwitchAccountMode("pengguna")}
                        className={`h-10 rounded-2xl text-xs font-bold transition-colors cursor-pointer ${accountMode === "pengguna"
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
          <i className="far fa-compass text-lg" />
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
          <i className="far fa-user text-lg" />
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