"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import QrScannerModal from "./QrScannerModal";
import type { AuthView, Coords, UserAccount } from "@/types/teman-jalan";

const LeafletMap = dynamic(() => import("./LeafletMap"), { ssr: false });

interface AuthScreenProps {
  darkMode: boolean;
  coords: Coords;
  onLoginSuccess: (account: UserAccount, rememberMe: boolean) => void;
}

const ACCOUNTS_KEY = "tj_accounts_v1";

function loadAccounts(): UserAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAccounts(accounts: UserAccount[]) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // ignore storage errors
  }
}

export default function AuthScreen({
  darkMode,
  coords,
  onLoginSuccess,
}: AuthScreenProps) {
  const [view, setView] = useState<AuthView>("login");

  // Login state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginStickUserName, setLoginStickUserName] = useState("");
  const [loginStickId, setLoginStickId] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showLoginPw, setShowLoginPw] = useState(false);

  // Register state
  const [fullName, setFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [stickCode, setStickCode] = useState("");
  const [showRegPw, setShowRegPw] = useState(false);

  // Password recovery 3-step state
  const [forgotStep, setForgotStep] = useState<1 | 2 | 3>(1);
  const [forgotEmail, setForgotEmail] = useState("");
  const [generatedCode, setGeneratedCode] = useState("");
  const [verifyCodeInput, setVerifyCodeInput] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  // QR Scanner modal state
  const [qrOpen, setQrOpen] = useState(false);
  const [qrTarget, setQrTarget] = useState<"login" | "register">("login");

  // Feedback
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  function switchView(next: AuthView) {
    setView(next);
    setErrorMsg("");
    setInfoMsg("");
    if (next === "forgot") {
      setForgotStep(1);
      setVerifyCodeInput("");
      setNewPassword("");
      setConfirmNewPassword("");
    }
  }

  function openQrScanner(target: "login" | "register") {
    setQrTarget(target);
    setQrOpen(true);
  }

  function handleQrDetected(code: string) {
    if (qrTarget === "login") {
      setLoginStickId(code);
    } else {
      setStickCode(code);
    }
    setInfoMsg(`Kode QR berhasil dipindai: ${code}`);
    setErrorMsg("");
  }

  function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");

    const email = loginEmail.trim().toLowerCase();
    const password = loginPassword;
    const stickUser = loginStickUserName.trim();
    const stickId = loginStickId.trim().toUpperCase();

    if (!email || !password) {
      setErrorMsg("Masukkan alamat Gmail dan password Anda.");
      return;
    }

    const accounts = loadAccounts();
    const matchedIdx = accounts.findIndex(
      (acc) => acc.email.toLowerCase() === email && acc.password === password
    );

    if (matchedIdx === -1) {
      const emailExists = accounts.some(
        (acc) => acc.email.toLowerCase() === email
      );
      if (emailExists) {
        setErrorMsg("Password yang dimasukkan tidak sesuai.");
      } else {
        setErrorMsg(
          "Akun belum terdaftar. Silakan klik 'Daftar sekarang' untuk membuat akun baru."
        );
      }
      return;
    }

    const matched = accounts[matchedIdx];
    const resolvedStickUser = stickUser || matched.stickUserName || "Pak Budi";
    const resolvedStickCode = stickId || matched.stickCode || "TJ-024";
    const resolvedDeviceName = stickUser
      ? `Tongkat ${stickUser}`
      : matched.deviceName || `Tongkat ${resolvedStickUser}`;

    const updatedAccount: UserAccount = {
      ...matched,
      stickUserName: resolvedStickUser,
      stickCode: resolvedStickCode,
      deviceName: resolvedDeviceName,
    };

    const nextAccounts = [...accounts];
    nextAccounts[matchedIdx] = updatedAccount;
    saveAccounts(nextAccounts);

    onLoginSuccess(updatedAccount, rememberMe);
  }

  function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");

    const name = fullName.trim();
    const email = regEmail.trim().toLowerCase();
    const password = regPassword;
    const code = stickCode.trim().toUpperCase();

    if (!name) {
      setErrorMsg("Masukkan nama lengkap Anda.");
      return;
    }
    if (!email || !email.includes("@")) {
      setErrorMsg("Masukkan alamat Gmail yang valid.");
      return;
    }
    if (password.length < 8) {
      setErrorMsg("Password minimal 8 karakter.");
      return;
    }
    if (!code) {
      setErrorMsg("Masukkan kode tongkat (contoh: TJ-024).");
      return;
    }

    const accounts = loadAccounts();
    const exists = accounts.some((acc) => acc.email.toLowerCase() === email);
    if (exists) {
      setErrorMsg("Alamat Gmail ini sudah terdaftar. Silakan masuk akun.");
      return;
    }

    const newAccount: UserAccount = {
      fullName: name,
      email,
      password,
      stickUserName: "Pak Budi",
      deviceName: "Tongkat Pak Budi",
      stickCode: code,
    };

    saveAccounts([...accounts, newAccount]);
    onLoginSuccess(newAccount, true);
  }

  function handleSendResetCode(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");

    const email = forgotEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      setErrorMsg("Masukkan alamat Gmail yang terdaftar.");
      return;
    }
    const accounts = loadAccounts();
    const exists = accounts.some((acc) => acc.email.toLowerCase() === email);
    if (!exists) {
      setErrorMsg("Alamat Gmail ini belum terdaftar.");
      return;
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    setGeneratedCode(code);
    setForgotStep(2);
    setInfoMsg(`Kode verifikasi Anda: ${code}`);
  }

  function handleVerifyResetCode(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");

    if (verifyCodeInput.trim() !== generatedCode) {
      setErrorMsg("Kode verifikasi 6 digit tidak sesuai.");
      return;
    }
    setInfoMsg("");
    setForgotStep(3);
  }

  function handleSaveNewPassword(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");

    if (newPassword.length < 8) {
      setErrorMsg("Password baru minimal 8 karakter.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMsg("Konfirmasi password baru tidak cocok.");
      return;
    }

    const email = forgotEmail.trim().toLowerCase();
    const accounts = loadAccounts();
    const updated = accounts.map((acc) =>
      acc.email.toLowerCase() === email
        ? { ...acc, password: newPassword }
        : acc
    );
    saveAccounts(updated);
    setLoginEmail(email);
    setLoginPassword("");
    switchView("login");
    setInfoMsg("Password berhasil diperbarui. Silakan masuk kembali.");
  }

  const previewName = loginStickUserName.trim() || "Pak Budi";

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#050608] text-[#1b2028] dark:text-[#f4f4f5] transition-colors">
      {/* Top Bar */}
      <header className="w-full px-5 sm:px-8 lg:px-10 h-16 flex items-center justify-between bg-white dark:bg-[#12161d] border-b border-transparent dark:border-[#1f2630]">
        <div className="flex items-center gap-2.5 text-sm">
          <span className="font-extrabold text-xl tracking-tight text-[#1b2028] dark:text-white">
            temanjalan
          </span>
          <span className="text-slate-300 dark:text-slate-600">/</span>
          <span className="text-[#5b616e] dark:text-slate-400 text-xs sm:text-sm">
            {view === "register" ? "Ruang keluarga" : "Pendamping perjalanan"}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs sm:text-sm">
          <span className="text-[#5b616e] dark:text-slate-400 hidden sm:inline">
            {view === "register" ? "Sudah punya akun?" : "Belum punya akun?"}
          </span>
          <button
            type="button"
            onClick={() =>
              switchView(view === "register" ? "login" : "register")
            }
            className="font-bold text-[#1b2028] dark:text-white hover:underline cursor-pointer"
          >
            {view === "register" ? "Masuk akun" : "Daftar sekarang"}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-5 sm:px-8 lg:px-10 py-6 lg:py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Left Feature Card */}
        <section className="lg:col-span-5 bg-[#e7dec8] dark:bg-[#1d232c] dark:border dark:border-[#2a323e] text-[#1b2028] dark:text-white rounded-3xl p-7 sm:p-9 flex flex-col justify-between min-h-[460px] lg:min-h-[600px]">
          <div>
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#dcd1b6] dark:bg-[#2b3340] text-[11px] font-semibold tracking-wider uppercase text-[#1b2028] dark:text-slate-200 mb-7">
              {view !== "register" && (
                <i className="fas fa-location-dot text-[10px]" />
              )}
              <span>HADIR DI SETIAP LANGKAH</span>
            </div>

            {view !== "register" ? (
              <>
                <h1 className="text-3xl sm:text-[38px] font-extrabold leading-[1.15] tracking-tight mb-5">
                  Jarak boleh jauh.
                  <br />
                  Rasa tenang
                  <br />
                  tetap dekat.
                </h1>
                <p className="text-sm text-[#4e535e] dark:text-slate-300 leading-relaxed mb-7">
                  Temani perjalanan orang tersayang dengan lokasi, kamera, dan
                  kabar tongkat dalam satu ruang.
                </p>

                {/* Embedded Map Preview Card */}
                <div className="bg-white dark:bg-[#252c37] rounded-2xl p-4 text-[#1b2028] dark:text-white shadow-sm border border-[#e8e2d2] dark:border-[#343e4d]">
                  <div className="flex items-center justify-between mb-3">
                    <span className="font-bold text-xs sm:text-sm">
                      Tongkat {previewName}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1b2028] dark:text-[#e7dec8]">
                      <span className="w-2 h-2 rounded-full bg-[#1b2028] dark:bg-[#e7dec8]" />
                      Online
                    </span>
                  </div>

                  <div className="rounded-xl overflow-hidden border border-[#e8e2d2] dark:border-[#343e4d] mb-3">
                    <LeafletMap
                      mode="preview"
                      coords={coords}
                      darkMode={darkMode}
                      visible={true}
                      label={previewName}
                    />
                  </div>

                  <div className="flex items-center gap-2 text-xs text-[#4e535e] dark:text-slate-300 font-medium">
                    <i className="fas fa-location-dot text-[#1b2028] dark:text-[#e7dec8]" />
                    <span>Dago, Kota Bandung</span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <h1 className="text-3xl sm:text-[38px] font-extrabold leading-[1.15] tracking-tight mb-5">
                  Satu koneksi.
                  <br />
                  Seribu langkah
                  <br />
                  lebih tenang.
                </h1>
                <p className="text-sm text-[#4e535e] dark:text-slate-300 leading-relaxed mb-8">
                  Untuk keluarga yang ingin tetap dekat. Untuk pengguna tongkat
                  yang ingin melangkah lebih mandiri.
                </p>

                <div className="space-y-5">
                  <div className="flex items-start gap-3.5">
                    <span className="text-xs font-bold text-[#1b2028] dark:text-[#e7dec8] mt-0.5">
                      01
                    </span>
                    <div>
                      <p className="font-bold text-sm text-[#1b2028] dark:text-white">
                        Tetap terhubung
                      </p>
                      <p className="text-xs text-[#4e535e] dark:text-slate-300 mt-0.5">
                        Satu akun untuk menghubungkan keluarga dan tongkat.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3.5">
                    <span className="text-xs font-bold text-[#1b2028] dark:text-[#e7dec8] mt-0.5">
                      02
                    </span>
                    <div>
                      <p className="font-bold text-sm text-[#1b2028] dark:text-white">
                        Tentukan langkah sendiri
                      </p>
                      <p className="text-xs text-[#4e535e] dark:text-slate-300 mt-0.5">
                        Pilih destinasi dan siapkan perjalanan dengan panduan
                        suara.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3.5">
                    <span className="text-xs font-bold text-[#1b2028] dark:text-[#e7dec8] mt-0.5">
                      03
                    </span>
                    <div>
                      <p className="font-bold text-sm text-[#1b2028] dark:text-white">
                        Fleksibel mengikuti Anda
                      </p>
                      <p className="text-xs text-[#4e535e] dark:text-slate-300 mt-0.5">
                        Ubah kode tongkat kapan pun perangkat berganti.
                      </p>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {view !== "register" && (
            <div className="mt-7 pt-4 flex items-center gap-3 text-[11px] text-[#5b616e] dark:text-slate-400 font-medium">
              <span>01 Lokasi</span>
              <span>/</span>
              <span>02 Destinasi</span>
              <span>/</span>
              <span>03 Perjalanan</span>
            </div>
          )}
        </section>

        {/* Right Form Panel */}
        <section className="lg:col-span-7 w-full max-w-[460px] mx-auto">
          {/* ================= LOGIN VIEW ================= */}
          {view === "login" && (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              {/* Stepper */}
              <div className="flex items-center gap-3 text-[11px] font-semibold mb-4">
                <span className="text-[#1b2028] dark:text-white">01 Akun</span>
                <span className="h-px w-8 bg-slate-200 dark:bg-[#2a323e]" />
                <span className="text-[#5b616e] dark:text-slate-400">
                  02 Data &amp; tongkat
                </span>
                <span className="h-px w-8 bg-slate-200 dark:bg-[#2a323e]" />
                <span className="text-[#5b616e] dark:text-slate-400">
                  03 Beranda
                </span>
              </div>

              <div>
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#1b2028] dark:text-white leading-tight">
                  Selamat datang
                  <br />
                  kembali.
                </h2>
                <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-2">
                  Masuk untuk melihat kabar terbaru orang tersayang.
                </p>
              </div>

              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-[#f3efe4] dark:bg-[#252c37] border border-[#dcd1b6] dark:border-[#343e4d] text-xs font-medium text-[#991b1b] dark:text-red-300">
                  {errorMsg}
                </div>
              )}

              {infoMsg && (
                <div className="p-3.5 rounded-xl bg-[#f3efe4] dark:bg-[#252c37] border border-[#e8e2d2] dark:border-[#343e4d] text-xs text-[#1b2028] dark:text-[#e7dec8]">
                  {infoMsg}
                </div>
              )}

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Alamat Gmail
                  </label>
                  <div className="relative">
                    <i className="far fa-envelope absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                    <input
                      type="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="nama@gmail.com"
                      autoComplete="email"
                      className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <i className="fas fa-lock absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                    <input
                      type={showLoginPw ? "text" : "password"}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Masukkan password"
                      autoComplete="current-password"
                      className="w-full h-11 pl-11 pr-11 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPw((v) => !v)}
                      aria-label="Tampilkan password"
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <i
                        className={`far ${showLoginPw ? "fa-eye-slash" : "fa-eye"} text-sm`}
                      />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Nama pengguna tongkat
                  </label>
                  <div className="relative">
                    <i className="far fa-user absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                    <input
                      type="text"
                      value={loginStickUserName}
                      onChange={(e) => setLoginStickUserName(e.target.value)}
                      placeholder="Contoh: Pak Budi"
                      className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                    ID Tongkat
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <i className="fas fa-qrcode absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                      <input
                        type="text"
                        value={loginStickId}
                        onChange={(e) => setLoginStickId(e.target.value)}
                        placeholder="Contoh: TJ-024"
                        className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => openQrScanner("login")}
                      className="px-3.5 h-11 rounded-xl bg-[#f3efe4] hover:bg-[#e7dec8] dark:bg-[#252c37] dark:hover:bg-[#2b3340] border border-[#e8e2d2] dark:border-[#343e4d] text-[#1b2028] dark:text-[#e7dec8] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                    >
                      <i className="fas fa-qrcode text-sm" />
                      <span>Pindai QR</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-0.5">
                <label className="inline-flex items-center gap-2 text-[#4e535e] dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded accent-[#1b2028] dark:accent-[#e7dec8]"
                  />
                  <span>Ingat saya</span>
                </label>
                <button
                  type="button"
                  onClick={() => switchView("forgot")}
                  className="font-bold text-[#1b2028] dark:text-white hover:underline cursor-pointer"
                >
                  Lupa password?
                </button>
              </div>

              <button
                type="submit"
                className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm transition-colors cursor-pointer"
              >
                Masuk ke beranda
              </button>

              <p className="text-center text-xs text-[#5b616e] dark:text-slate-400 flex items-center justify-center gap-1.5">
                <i className="fas fa-lock text-[11px]" />
                <span>Akses pemantauan hanya untuk keluarga Anda.</span>
              </p>
            </form>
          )}

          {/* ================= REGISTER VIEW ================= */}
          {view === "register" && (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              {/* Stepper */}
              <div className="flex items-center gap-3 text-[11px] font-semibold mb-4">
                <span className="text-[#1b2028] dark:text-white">01 Akun</span>
                <span className="h-px w-8 bg-slate-200 dark:bg-[#2a323e]" />
                <span className="text-[#1b2028] dark:text-white">
                  02 Data &amp; tongkat
                </span>
                <span className="h-px w-8 bg-slate-200 dark:bg-[#2a323e]" />
                <span className="text-[#5b616e] dark:text-slate-400">
                  03 Beranda
                </span>
              </div>

              <div>
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#1b2028] dark:text-white leading-tight">
                  Mulai temani
                  <br />
                  langkah mereka.
                </h2>
                <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-2">
                  Lengkapi data diri dan hubungkan tongkat Anda.
                </p>
              </div>

              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-[#f3efe4] dark:bg-[#252c37] border border-[#dcd1b6] dark:border-[#343e4d] text-xs font-medium text-[#991b1b] dark:text-red-300">
                  {errorMsg}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                  Nama lengkap
                </label>
                <div className="relative">
                  <i className="far fa-user absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Masukkan nama lengkap"
                    autoComplete="name"
                    className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                  Alamat Gmail
                </label>
                <div className="relative">
                  <i className="far fa-envelope absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                  <input
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="nama@gmail.com"
                    autoComplete="email"
                    className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <i className="fas fa-lock absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                  <input
                    type={showRegPw ? "text" : "password"}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Buat password minimal 8 karakter"
                    autoComplete="new-password"
                    className="w-full h-11 pl-11 pr-11 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPw((v) => !v)}
                    aria-label="Tampilkan password"
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <i
                      className={`far ${showRegPw ? "fa-eye-slash" : "fa-eye"} text-sm`}
                    />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                  Kode tongkat
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <i className="fas fa-qrcode absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                    <input
                      type="text"
                      value={stickCode}
                      onChange={(e) => setStickCode(e.target.value)}
                      placeholder="Contoh: TJ-024"
                      className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => openQrScanner("register")}
                    className="px-3.5 h-11 rounded-xl bg-[#f3efe4] hover:bg-[#e7dec8] dark:bg-[#252c37] dark:hover:bg-[#2b3340] border border-[#e8e2d2] dark:border-[#343e4d] text-[#1b2028] dark:text-[#e7dec8] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                  >
                    <i className="fas fa-qrcode text-sm" />
                    <span>Pindai QR</span>
                  </button>
                </div>
                <p className="text-[11px] text-[#5b616e] dark:text-slate-400 mt-1.5">
                  Kode ada pada tongkat dan dapat diubah di Pengaturan.
                </p>
              </div>

              <p className="text-[11px] text-[#5b616e] dark:text-slate-400 leading-relaxed pt-1">
                Dengan mendaftar, Anda menyetujui Syarat layanan dan Kebijakan
                privasi TemanJalan.
              </p>

              <button
                type="submit"
                className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm transition-colors cursor-pointer"
              >
                Buat akun &amp; hubungkan tongkat
              </button>
            </form>
          )}

          {/* ================= FORGOT PASSWORD (3-STEP) ================= */}
          {view === "forgot" && (
            <div className="space-y-5">
              {/* Pill Stepper */}
              <div className="flex items-center gap-2 text-[11px] font-semibold">
                <span
                  className={`px-2.5 py-1 rounded-md ${
                    forgotStep === 1
                      ? "bg-[#e7dec8] text-[#1b2028]"
                      : "text-[#5b616e] dark:text-slate-400"
                  }`}
                >
                  01 Gmail
                </span>
                <span
                  className={`px-2.5 py-1 rounded-md ${
                    forgotStep === 2
                      ? "bg-[#e7dec8] text-[#1b2028]"
                      : "text-[#5b616e] dark:text-slate-400"
                  }`}
                >
                  02 Verifikasi
                </span>
                <span
                  className={`px-2.5 py-1 rounded-md ${
                    forgotStep === 3
                      ? "bg-[#e7dec8] text-[#1b2028]"
                      : "text-[#5b616e] dark:text-slate-400"
                  }`}
                >
                  03 Password baru
                </span>
              </div>

              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-[#f3efe4] dark:bg-[#252c37] border border-[#dcd1b6] dark:border-[#343e4d] text-xs font-medium text-[#991b1b] dark:text-red-300">
                  {errorMsg}
                </div>
              )}

              {infoMsg && (
                <div className="p-3.5 rounded-xl bg-[#f3efe4] dark:bg-[#252c37] border border-[#e8e2d2] dark:border-[#343e4d] text-xs font-semibold text-[#1b2028] dark:text-[#e7dec8]">
                  {infoMsg}
                </div>
              )}

              {forgotStep === 1 && (
                <form onSubmit={handleSendResetCode} className="space-y-4">
                  <div>
                    <h2 className="text-3xl font-extrabold text-[#1b2028] dark:text-white">
                      Lupa password?
                    </h2>
                    <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-2">
                      Masukkan alamat Gmail yang terdaftar. Kami akan mengirim
                      kode untuk memverifikasi akun Anda.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                      Alamat Gmail
                    </label>
                    <div className="relative">
                      <i className="far fa-envelope absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                      <input
                        type="email"
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        placeholder="nama@gmail.com"
                        className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm transition-colors cursor-pointer"
                  >
                    Kirim kode
                  </button>

                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => switchView("login")}
                      className="text-xs font-bold text-[#1b2028] dark:text-white underline cursor-pointer"
                    >
                      Kembali ke Masuk
                    </button>
                  </div>
                </form>
              )}

              {forgotStep === 2 && (
                <form onSubmit={handleVerifyResetCode} className="space-y-4">
                  <div>
                    <h2 className="text-3xl font-extrabold text-[#1b2028] dark:text-white leading-tight">
                      Masukkan kode
                      <br />
                      verifikasi
                    </h2>
                    <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-2">
                      Cek kotak masuk Gmail Anda, lalu masukkan 6 digit kode
                      verifikasi yang dikirim.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                      Kode verifikasi
                    </label>
                    <div className="relative">
                      <i className="fas fa-lock absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                      <input
                        type="text"
                        value={verifyCodeInput}
                        onChange={(e) => setVerifyCodeInput(e.target.value)}
                        placeholder="Masukkan 6 digit kode"
                        maxLength={6}
                        className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                      />
                    </div>
                    <p className="text-[11px] text-[#5b616e] dark:text-slate-400 mt-1.5">
                      Belum menerima kode? Periksa folder Spam atau kembali
                      untuk mengirim ulang.
                    </p>
                  </div>

                  <button
                    type="submit"
                    className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm transition-colors cursor-pointer"
                  >
                    Verifikasi kode
                  </button>

                  <div className="flex items-center justify-between text-xs font-bold text-[#1b2028] dark:text-white">
                    <button
                      type="button"
                      onClick={() => switchView("login")}
                      className="underline cursor-pointer"
                    >
                      Kembali ke Masuk
                    </button>
                    <button
                      type="button"
                      onClick={() => setForgotStep(1)}
                      className="underline cursor-pointer"
                    >
                      Ubah Gmail atau kirim ulang
                    </button>
                  </div>
                </form>
              )}

              {forgotStep === 3 && (
                <form onSubmit={handleSaveNewPassword} className="space-y-4">
                  <div>
                    <h2 className="text-3xl font-extrabold text-[#1b2028] dark:text-white">
                      Buat password baru
                    </h2>
                    <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-2">
                      Kode Gmail sudah terverifikasi. Buat password baru untuk
                      masuk kembali ke akun Anda.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                      Password baru
                    </label>
                    <div className="relative">
                      <i className="fas fa-lock absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Minimal 8 karakter"
                        className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                      Konfirmasi password baru
                    </label>
                    <div className="relative">
                      <i className="fas fa-lock absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                      <input
                        type="password"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        placeholder="Ulangi password baru"
                        className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm transition-colors cursor-pointer"
                  >
                    Simpan password baru
                  </button>

                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => switchView("login")}
                      className="text-xs font-bold text-[#1b2028] dark:text-white underline cursor-pointer"
                    >
                      Kembali ke Masuk
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </section>
      </main>

      {/* Footer */}
      <footer className="w-full px-5 sm:px-8 lg:px-10 py-5 flex items-center justify-between text-xs text-[#5b616e] dark:text-slate-500">
        <span>© 2026 TemanJalan</span>
        <div className="flex items-center gap-3">
          <span>Privasi</span>
          <span>·</span>
          <span>Bantuan</span>
        </div>
      </footer>

      {/* QR Code Scanner Modal */}
      <QrScannerModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onDetected={handleQrDetected}
      />
    </div>
  );
}
