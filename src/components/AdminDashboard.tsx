"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  FIREBASE_BASE_URL,
  getStickOwnerFirebaseUrl,
  type FirebaseStickData,
  type StickOwnerRecord,
} from "@/types/pandu";

type StickEntry = {
  id: string;
  data: FirebaseStickData;
};

export default function AdminDashboard() {
  const [checkingSession, setCheckingSession] = useState(true);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);

  // Login gate state
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deniedMsg, setDeniedMsg] = useState("");

  // Live Firebase devices state
  const [sticks, setSticks] = useState<StickEntry[]>([]);
  const [owners, setOwners] = useState<Record<string, StickOwnerRecord>>({});
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [lastSync, setLastSync] = useState<string>("--:--:--");
  const [dbError, setDbError] = useState("");

  // Check existing HttpOnly admin session on mount
  useEffect(() => {
    let active = true;
    fetch("/api/admin/auth", { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { authenticated?: boolean; email?: string }) => {
        if (!active) return;
        if (data.authenticated && data.email) {
          setAdminEmail(data.email);
        }
      })
      .catch(() => {
        // ignore
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Poll all sticks & stick owners from Firebase when authenticated
  const fetchAllSticks = useCallback(async () => {
    try {
      const base = FIREBASE_BASE_URL.replace(/\/+$/, "");
      const [sticksRes, ownersRes] = await Promise.all([
        fetch(`${base}/tongkat.json`, { cache: "no-store" }),
        fetch(`${base}/stick_owners.json`, { cache: "no-store" }),
      ]);
      if (!sticksRes.ok) throw new Error(`HTTP ${sticksRes.status}`);
      const raw = (await sticksRes.json()) as Record<
        string,
        FirebaseStickData
      > | null;
      if (!raw || typeof raw !== "object") {
        setSticks([]);
      } else {
        const list: StickEntry[] = Object.entries(raw)
          .filter(([, val]) => val && typeof val === "object")
          .map(([id, data]) => ({ id, data }));
        setSticks(list);
      }

      if (ownersRes.ok) {
        const rawOwners = (await ownersRes.json()) as Record<
          string,
          StickOwnerRecord
        > | null;
        setOwners(rawOwners && typeof rawOwners === "object" ? rawOwners : {});
      }

      setDbError("");
      setLastSync(new Date().toTimeString().split(" ")[0]);
    } catch {
      setDbError("Gagal memuat data perangkat dari Firebase.");
    } finally {
      setLoadingDevices(false);
    }
  }, []);

  useEffect(() => {
    if (!adminEmail) return;
    setLoadingDevices(true);
    fetchAllSticks();
    const id = setInterval(fetchAllSticks, 3000);
    return () => clearInterval(id);
  }, [adminEmail, fetchAllSticks]);

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    setDeniedMsg("");
    setSubmitting(true);

    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: emailInput.trim(),
          password: passwordInput,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        email?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.email) {
        setDeniedMsg(
          data.error ||
            "Anda bukan pemilik dari Pandu, silakan kembali ke halaman awal."
        );
        return;
      }
      setAdminEmail(data.email);
      setPasswordInput("");
    } catch {
      setDeniedMsg(
        "Anda bukan pemilik dari Pandu, silakan kembali ke halaman awal."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdminLogout() {
    try {
      await fetch("/api/admin/auth", { method: "DELETE" });
    } catch {
      // ignore
    }
    setAdminEmail(null);
    setSticks([]);
    setEmailInput("");
    setPasswordInput("");
    setDeniedMsg("");
  }

  async function handleResetSos(stickId: string) {
    try {
      const base = FIREBASE_BASE_URL.replace(/\/+$/, "");
      await fetch(`${base}/tongkat/${encodeURIComponent(stickId)}.json`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sos_aktif: false }),
      });
      fetchAllSticks();
    } catch {
      // ignore
    }
  }

  async function handleReleaseOwner(stickId: string) {
    try {
      await fetch(getStickOwnerFirebaseUrl(stickId), { method: "DELETE" });
      fetchAllSticks();
    } catch {
      // ignore
    }
  }

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-white dark:bg-[#050608] flex items-center justify-center text-sm text-[#5b616e] dark:text-slate-400">
        Memeriksa akses admin...
      </div>
    );
  }

  // ================= ADMIN ACCESS GATE =================
  if (!adminEmail) {
    return (
      <div className="min-h-screen flex flex-col bg-white dark:bg-[#050608] text-[#1b2028] dark:text-[#f4f4f5]">
        <header className="w-full px-5 sm:px-8 h-16 flex items-center justify-between bg-white dark:bg-[#12161d] border-b border-slate-100 dark:border-[#1f2630]">
          <Link href="/" className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/pandu-logo.png"
              alt="Logo Pandu"
              className="h-7 w-auto object-contain dark:invert"
            />
            <span className="font-extrabold text-xl tracking-tight text-[#1b2028] dark:text-white">
              pandu
            </span>
          </Link>

          <Link
            href="/"
            className="text-xs font-bold text-[#1b2028] dark:text-white hover:underline"
          >
            Kembali ke halaman awal
          </Link>
        </header>

        <main className="flex-1 flex items-center justify-center px-5 py-10 animate-fade-in">
          <div className="w-full max-w-[420px] rounded-3xl border border-slate-200 dark:border-[#2a323e] bg-white dark:bg-[#1d232c] shadow-xl p-6 sm:p-8 space-y-5">
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#f3efe4] dark:bg-[#2b3340] text-[11px] font-bold text-[#1b2028] dark:text-[#e7dec8] mb-3">
                <i className="fas fa-shield-halved text-[10px]" />
                <span>KHUSUS TIM PANDU</span>
              </span>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#1b2028] dark:text-white">
                Verifikasi Admin
              </h1>
              <p className="text-xs text-[#5b616e] dark:text-slate-400 mt-1">
                Halaman ini hanya dapat diakses oleh pemilik dan tim pengembang
                Pandu.
              </p>
            </div>

            {deniedMsg && (
              <div className="rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 p-4 space-y-3">
                <div className="flex items-start gap-2.5 text-red-700 dark:text-red-300">
                  <i className="fas fa-circle-exclamation mt-0.5 text-sm shrink-0" />
                  <p className="text-xs font-bold leading-relaxed">
                    {deniedMsg}
                  </p>
                </div>
                <Link
                  href="/"
                  className="w-full h-10 rounded-xl bg-[#1b2028] dark:bg-[#e7dec8] text-white dark:text-[#1b2028] font-bold text-xs flex items-center justify-center"
                >
                  Kembali ke halaman awal
                </Link>
              </div>
            )}

            <form onSubmit={handleAdminLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                  Alamat Gmail Tim
                </label>
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="nama@gmail.com"
                  autoComplete="email"
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                  Password Admin
                </label>
                <div className="relative">
                  <input
                    type={showPw ? "text" : "password"}
                    required
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Masukkan password admin"
                    autoComplete="current-password"
                    className="w-full h-11 px-4 pr-11 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    aria-label="Tampilkan password"
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <i
                      className={`far ${showPw ? "fa-eye-slash" : "fa-eye"} text-sm`}
                    />
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-xl bg-[#1b2028] hover:bg-[#11151b] disabled:opacity-60 dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm transition-colors cursor-pointer"
              >
                {submitting ? "Memverifikasi..." : "Masuk Dashboard Admin"}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  // ================= AUTHENTICATED ADMIN DASHBOARD =================
  const totalDevices = sticks.length;
  const activeGpsCount = sticks.filter(
    (s) =>
      typeof s.data.latitude === "number" &&
      typeof s.data.longitude === "number"
  ).length;
  const activeSosCount = sticks.filter((s) => s.data.sos_aktif === true).length;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#050608] text-[#1b2028] dark:text-[#f4f4f5] animate-fade-in">
      <header className="sticky top-0 z-30 h-16 bg-white dark:bg-[#12161d] border-b border-slate-200 dark:border-[#1f2630] px-5 sm:px-8 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/pandu-logo.png"
            alt="Logo Pandu"
            className="h-7 w-auto object-contain dark:invert"
          />
          <span className="font-extrabold text-xl tracking-tight text-[#1b2028] dark:text-white">
            pandu
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-[#1b2028] dark:bg-[#e7dec8] text-white dark:text-[#1b2028] text-[10px] font-bold uppercase tracking-wider">
            Admin
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden sm:inline text-xs text-[#5b616e] dark:text-slate-400">
            {adminEmail}
          </span>
          <Link
            href="/"
            className="px-3.5 h-9 rounded-xl border border-slate-200 dark:border-[#2a323e] bg-white dark:bg-[#1d232c] text-xs font-bold inline-flex items-center"
          >
            Halaman Awal
          </Link>
          <button
            type="button"
            onClick={handleAdminLogout}
            className="px-3.5 h-9 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
          >
            Keluar
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1100px] mx-auto px-5 sm:px-8 py-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-extrabold text-[#1b2028] dark:text-white">
              Dashboard Admin Pandu
            </h1>
            <p className="text-xs text-[#5b616e] dark:text-slate-400 mt-0.5">
              Pantau seluruh perangkat tongkat yang terhubung ke server Firebase
              secara real-time.
            </p>
          </div>
          <span className="text-xs font-mono text-[#5b616e] dark:text-slate-400">
            Sinkronisasi terakhir: {lastSync}
          </span>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-2xl bg-white dark:bg-[#1d232c] border border-slate-200 dark:border-[#2a323e] p-5">
            <p className="text-xs text-[#5b616e] dark:text-slate-400">
              Total Tongkat di Firebase
            </p>
            <p className="text-3xl font-extrabold mt-1">{totalDevices}</p>
          </div>
          <div className="rounded-2xl bg-white dark:bg-[#1d232c] border border-slate-200 dark:border-[#2a323e] p-5">
            <p className="text-xs text-[#5b616e] dark:text-slate-400">
              GPS Terdeteksi
            </p>
            <p className="text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
              {activeGpsCount}
            </p>
          </div>
          <div className="rounded-2xl bg-white dark:bg-[#1d232c] border border-slate-200 dark:border-[#2a323e] p-5">
            <p className="text-xs text-[#5b616e] dark:text-slate-400">
              SOS Aktif Saat Ini
            </p>
            <p
              className={`text-3xl font-extrabold mt-1 ${
                activeSosCount > 0
                  ? "text-red-600 dark:text-red-400"
                  : "text-[#1b2028] dark:text-white"
              }`}
            >
              {activeSosCount}
            </p>
          </div>
        </div>

        {dbError && (
          <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-700 dark:text-red-300">
            {dbError}
          </div>
        )}

        {/* Devices List */}
        {loadingDevices && sticks.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#1d232c] border border-slate-200 dark:border-[#2a323e] p-8 text-center text-sm text-[#5b616e] dark:text-slate-400">
            Memuat data perangkat...
          </div>
        ) : sticks.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#1d232c] border border-slate-200 dark:border-[#2a323e] p-8 text-center text-sm text-[#5b616e] dark:text-slate-400">
            Belum ada perangkat tongkat yang mengirim data ke Firebase.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sticks.map(({ id, data }) => {
              const hasGps =
                typeof data.latitude === "number" &&
                typeof data.longitude === "number";
              const isSos = data.sos_aktif === true;

              return (
                <div
                  key={id}
                  className={`rounded-2xl bg-white dark:bg-[#1d232c] border p-5 space-y-4 ${
                    isSos
                      ? "border-red-500 ring-1 ring-red-500/40"
                      : "border-slate-200 dark:border-[#2a323e]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs text-[#5b616e] dark:text-slate-400">
                        ID Tongkat
                      </p>
                      <h2 className="text-lg font-extrabold">{id}</h2>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-bold ${
                        isSos
                          ? "bg-red-600 text-white"
                          : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                      }`}
                    >
                      {isSos ? "SOS AKTIF" : "Normal"}
                    </span>
                  </div>

                  {typeof data.foto === "string" && data.foto.length > 20 && (
                    <div className="w-full aspect-[16/9] rounded-xl overflow-hidden bg-slate-900">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={data.foto}
                        alt={`Kamera ${id}`}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2.5 text-center">
                    <div className="rounded-xl bg-slate-50 dark:bg-[#252c37] p-2.5">
                      <p className="text-[10px] text-[#5b616e] dark:text-slate-400">
                        Baterai
                      </p>
                      <p className="text-sm font-extrabold mt-0.5">
                        {typeof data.battery === "number"
                          ? `${data.battery}%`
                          : "--"}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-[#252c37] p-2.5">
                      <p className="text-[10px] text-[#5b616e] dark:text-slate-400">
                        Jarak Depan
                      </p>
                      <p className="text-sm font-extrabold mt-0.5">
                        {typeof data.jarak_cm === "number"
                          ? `${data.jarak_cm} cm`
                          : "--"}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-[#252c37] p-2.5">
                      <p className="text-[10px] text-[#5b616e] dark:text-slate-400">
                        Bahaya
                      </p>
                      <p className="text-sm font-extrabold mt-0.5">
                        {data.status_bahaya ? "Ya" : "Aman"}
                      </p>
                    </div>
                  </div>

                  <div className="text-xs text-[#5b616e] dark:text-slate-400 space-y-1">
                    <p>
                      <span className="font-bold text-[#1b2028] dark:text-white">
                        Pemilik Akun:
                      </span>{" "}
                      {owners[id.toUpperCase()]?.email || "Belum diklaim"}
                    </p>
                    <p>
                      <span className="font-bold text-[#1b2028] dark:text-white">
                        Koordinat:
                      </span>{" "}
                      {hasGps
                        ? `${data.latitude}, ${data.longitude}`
                        : "Belum ada sinyal GPS"}
                    </p>
                    {data.objek_sekitar && (
                      <p>
                        <span className="font-bold text-[#1b2028] dark:text-white">
                          Status Sensor:
                        </span>{" "}
                        {data.objek_sekitar}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {hasGps && (
                      <a
                        href={`https://www.google.com/maps?q=${data.latitude},${data.longitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 h-9 rounded-xl bg-[#1b2028] dark:bg-[#e7dec8] text-white dark:text-[#1b2028] font-bold text-xs flex items-center justify-center px-3"
                      >
                        Buka di Google Maps
                      </a>
                    )}
                    {owners[id.toUpperCase()]?.email && (
                      <button
                        type="button"
                        onClick={() => handleReleaseOwner(id)}
                        className="px-3.5 h-9 rounded-xl border border-slate-300 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-[#1b2028] dark:text-white font-bold text-xs cursor-pointer"
                      >
                        Lepas Pemilik
                      </button>
                    )}
                    {isSos && (
                      <button
                        type="button"
                        onClick={() => handleResetSos(id)}
                        className="px-4 h-9 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs cursor-pointer"
                      >
                        Reset SOS
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
