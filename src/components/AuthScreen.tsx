"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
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
  const [rememberMe, setRememberMe] = useState(true);
  const [showLoginPw, setShowLoginPw] = useState(false);

  // Register state
  const [fullName, setFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [stickCode, setStickCode] = useState("");
  const [showRegPw, setShowRegPw] = useState(false);

  // Feedback
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  function switchView(next: AuthView) {
    setView(next);
    setErrorMsg("");
    setInfoMsg("");
  }

  function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");

    const email = loginEmail.trim().toLowerCase();
    const password = loginPassword;

    if (!email || !password) {
      setErrorMsg("Masukkan alamat Gmail dan password Anda.");
      return;
    }

    const accounts = loadAccounts();
    const matched = accounts.find(
      (acc) => acc.email.toLowerCase() === email && acc.password === password
    );

    if (!matched) {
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

    onLoginSuccess(matched, rememberMe);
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
      deviceName: "Tongkat Pak Budi",
      stickCode: code,
    };

    saveAccounts([...accounts, newAccount]);
    onLoginSuccess(newAccount, true);
  }

  function handleForgotPassword() {
    setErrorMsg("");
    setInfoMsg(
      "Untuk mengganti password, silakan masuk atau daftar ulang menggunakan email keluarga Anda."
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#09090b] text-[#112238] dark:text-[#f4f4f5] transition-colors">
      {/* Top Bar */}
      <header className="w-full px-5 sm:px-8 lg:px-10 h-16 flex items-center justify-between border-b border-transparent dark:border-[#18181b]">
        <div className="flex items-center gap-2.5 text-sm">
          <span className="font-extrabold text-xl tracking-tight text-[#112238] dark:text-white">
            temanjalan
          </span>
          <span className="text-slate-300 dark:text-zinc-700">/</span>
          <span className="text-slate-500 dark:text-zinc-400 text-xs sm:text-sm">
            {view === "login" ? "Pendamping perjalanan" : "Ruang keluarga"}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs sm:text-sm">
          <span className="text-slate-400 dark:text-zinc-500 hidden sm:inline">
            {view === "login" ? "Belum punya akun?" : "Sudah punya akun?"}
          </span>
          <button
            type="button"
            onClick={() => switchView(view === "login" ? "register" : "login")}
            className="font-bold text-[#78223a] dark:text-[#c84b76] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            {view === "login" ? "Daftar sekarang" : "Masuk akun"}
            <span aria-hidden="true">↗</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-5 sm:px-8 lg:px-10 py-6 lg:py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Left Feature Card */}
        <section className="lg:col-span-5 bg-[#112238] dark:bg-[#18181b] dark:border dark:border-[#26262a] text-white rounded-3xl p-7 sm:p-9 flex flex-col justify-between min-h-[460px] lg:min-h-[600px]">
          <div>
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 dark:bg-[#27272a] text-[11px] font-semibold tracking-wider uppercase text-slate-200 dark:text-zinc-300 mb-7">
              {view === "login" && (
                <i className="fas fa-location-dot text-[10px]" />
              )}
              <span>HADIR DI SETIAP LANGKAH</span>
            </div>

            {view === "login" ? (
              <>
                <h1 className="text-3xl sm:text-[38px] font-extrabold leading-[1.15] tracking-tight mb-5">
                  Jarak boleh jauh.
                  <br />
                  Rasa tenang
                  <br />
                  tetap dekat.
                </h1>
                <p className="text-sm text-slate-300 dark:text-zinc-400 leading-relaxed mb-7">
                  Temani perjalanan orang tersayang dengan lokasi, kamera, dan
                  kabar tongkat dalam satu ruang.
                </p>

                {/* Embedded Map Preview Card */}
                <div className="bg-white dark:bg-[#111113] rounded-2xl p-4 text-[#112238] dark:text-white shadow-lg border border-transparent dark:border-[#26262a]">
                  <div className="flex items-center justify-between mb-3">
                    <span className="font-bold text-xs sm:text-sm">
                      Tongkat Pak Budi
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#78223a] dark:text-[#c84b76]">
                      <span className="w-2 h-2 rounded-full bg-[#78223a] dark:bg-[#c84b76]" />
                      Online
                    </span>
                  </div>

                  <div className="rounded-xl overflow-hidden border border-slate-100 dark:border-[#26262a] mb-3">
                    <LeafletMap
                      mode="preview"
                      coords={coords}
                      darkMode={darkMode}
                      visible={true}
                    />
                  </div>

                  <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-300 font-medium">
                    <i className="fas fa-location-dot text-[#78223a] dark:text-[#c84b76]" />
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
                <p className="text-sm text-slate-300 dark:text-zinc-400 leading-relaxed mb-8">
                  Untuk keluarga yang ingin tetap dekat. Untuk pengguna tongkat
                  yang ingin melangkah lebih mandiri.
                </p>

                <div className="space-y-5">
                  <div className="flex items-start gap-3.5">
                    <span className="text-xs font-bold text-rose-300 dark:text-[#c84b76] mt-0.5">
                      01
                    </span>
                    <div>
                      <p className="font-bold text-sm text-white">
                        Tetap terhubung
                      </p>
                      <p className="text-xs text-slate-300 dark:text-zinc-400 mt-0.5">
                        Satu akun untuk menghubungkan keluarga dan tongkat.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3.5">
                    <span className="text-xs font-bold text-rose-300 dark:text-[#c84b76] mt-0.5">
                      02
                    </span>
                    <div>
                      <p className="font-bold text-sm text-white">
                        Tentukan langkah sendiri
                      </p>
                      <p className="text-xs text-slate-300 dark:text-zinc-400 mt-0.5">
                        Pilih destinasi dan siapkan perjalanan dengan panduan
                        suara.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3.5">
                    <span className="text-xs font-bold text-rose-300 dark:text-[#c84b76] mt-0.5">
                      03
                    </span>
                    <div>
                      <p className="font-bold text-sm text-white">
                        Fleksibel mengikuti Anda
                      </p>
                      <p className="text-xs text-slate-300 dark:text-zinc-400 mt-0.5">
                        Ubah kode tongkat kapan pun perangkat berganti.
                      </p>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {view === "login" && (
            <div className="mt-7 pt-4 flex items-center gap-3 text-[11px] text-slate-400 dark:text-zinc-500 font-medium">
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
          {/* Stepper */}
          <div className="flex items-center gap-3 text-[11px] font-semibold mb-6">
            <span
              className={
                view === "login"
                  ? "text-[#78223a] dark:text-[#c84b76]"
                  : "text-[#78223a] dark:text-[#c84b76]"
              }
            >
              01 Akun
            </span>
            <span className="h-px w-8 bg-slate-200 dark:bg-zinc-800" />
            <span
              className={
                view === "register"
                  ? "text-[#78223a] dark:text-[#c84b76]"
                  : "text-slate-400 dark:text-zinc-500"
              }
            >
              02 Data &amp; tongkat
            </span>
            <span className="h-px w-8 bg-slate-200 dark:bg-zinc-800" />
            <span className="text-slate-400 dark:text-zinc-500">
              03 Beranda
            </span>
          </div>

          {view === "login" ? (
            <form onSubmit={handleLoginSubmit} className="space-y-5">
              <div>
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#112238] dark:text-white leading-tight">
                  Selamat datang
                  <br />
                  kembali.
                </h2>
                <p className="text-sm text-slate-500 dark:text-zinc-400 mt-2">
                  Masuk untuk melihat kabar terbaru orang tersayang.
                </p>
              </div>

              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-[#f8ebef] dark:bg-[#2b1520] border border-[#ebd0d8] dark:border-[#5a263b] text-xs font-medium text-[#78223a] dark:text-[#f0a3bc]">
                  {errorMsg}
                </div>
              )}

              {infoMsg && (
                <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-[#1f1f23] border border-slate-200 dark:border-[#303036] text-xs text-slate-600 dark:text-zinc-300">
                  {infoMsg}
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                    Alamat Gmail
                  </label>
                  <div className="relative">
                    <i className="far fa-envelope absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-zinc-500 text-sm" />
                    <input
                      type="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="nama@gmail.com"
                      autoComplete="email"
                      className="w-full h-12 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <i className="fas fa-lock absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-zinc-500 text-sm" />
                    <input
                      type={showLoginPw ? "text" : "password"}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Masukkan password"
                      autoComplete="current-password"
                      className="w-full h-12 pl-11 pr-11 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPw((v) => !v)}
                      aria-label="Tampilkan password"
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-zinc-500 hover:text-slate-600 dark:hover:text-zinc-300 cursor-pointer"
                    >
                      <i
                        className={`far ${showLoginPw ? "fa-eye-slash" : "fa-eye"} text-sm`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <label className="inline-flex items-center gap-2 text-slate-600 dark:text-zinc-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded accent-[#78223a] dark:accent-[#c84b76]"
                  />
                  <span>Ingat saya</span>
                </label>
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  className="font-bold text-[#78223a] dark:text-[#c84b76] hover:underline cursor-pointer"
                >
                  Lupa password?
                </button>
              </div>

              <button
                type="submit"
                className="w-full h-12 rounded-xl bg-[#78223a] hover:bg-[#631b2f] dark:bg-[#c84b76] dark:hover:bg-[#b53f68] text-white font-bold text-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Masuk ke beranda</span>
                <span aria-hidden="true">→</span>
              </button>

              <p className="text-center text-xs text-slate-400 dark:text-zinc-500 flex items-center justify-center gap-1.5">
                <i className="fas fa-lock text-[11px]" />
                <span>Akses pemantauan hanya untuk keluarga Anda.</span>
              </p>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <div>
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#112238] dark:text-white leading-tight">
                  Mulai temani
                  <br />
                  langkah mereka.
                </h2>
                <p className="text-sm text-slate-500 dark:text-zinc-400 mt-2">
                  Lengkapi data diri dan hubungkan tongkat Anda.
                </p>
              </div>

              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-[#f8ebef] dark:bg-[#2b1520] border border-[#ebd0d8] dark:border-[#5a263b] text-xs font-medium text-[#78223a] dark:text-[#f0a3bc]">
                  {errorMsg}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                  Nama lengkap
                </label>
                <div className="relative">
                  <i className="far fa-user absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-zinc-500 text-sm" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Masukkan nama lengkap"
                    autoComplete="name"
                    className="w-full h-12 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                  Alamat Gmail
                </label>
                <div className="relative">
                  <i className="far fa-envelope absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-zinc-500 text-sm" />
                  <input
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="nama@gmail.com"
                    autoComplete="email"
                    className="w-full h-12 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <i className="fas fa-lock absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-zinc-500 text-sm" />
                  <input
                    type={showRegPw ? "text" : "password"}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Buat password minimal 8 karakter"
                    autoComplete="new-password"
                    className="w-full h-12 pl-11 pr-11 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPw((v) => !v)}
                    aria-label="Tampilkan password"
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-zinc-500 hover:text-slate-600 dark:hover:text-zinc-300 cursor-pointer"
                  >
                    <i
                      className={`far ${showRegPw ? "fa-eye-slash" : "fa-eye"} text-sm`}
                    />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                  Kode tongkat
                </label>
                <div className="relative">
                  <i className="fas fa-qrcode absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-zinc-500 text-sm" />
                  <input
                    type="text"
                    value={stickCode}
                    onChange={(e) => setStickCode(e.target.value)}
                    placeholder="Contoh: TJ-024"
                    className="w-full h-12 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
                  />
                </div>
                <p className="text-[11px] text-slate-400 dark:text-zinc-500 mt-1.5">
                  Kode ada pada tongkat dan dapat diubah di Pengaturan.
                </p>
              </div>

              <p className="text-[11px] text-slate-400 dark:text-zinc-500 leading-relaxed pt-1">
                Dengan mendaftar, Anda menyetujui Syarat layanan dan Kebijakan
                privasi TemanJalan.
              </p>

              <button
                type="submit"
                className="w-full h-12 rounded-xl bg-[#78223a] hover:bg-[#631b2f] dark:bg-[#c84b76] dark:hover:bg-[#b53f68] text-white font-bold text-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Buat akun &amp; hubungkan tongkat</span>
                <span aria-hidden="true">→</span>
              </button>
            </form>
          )}
        </section>
      </main>

      {/* Footer */}
      <footer className="w-full px-5 sm:px-8 lg:px-10 py-5 flex items-center justify-between text-xs text-slate-400 dark:text-zinc-500">
        <span>© 2026 TemanJalan</span>
        <div className="flex items-center gap-3">
          <span>Privasi</span>
          <span>·</span>
          <span>Bantuan</span>
        </div>
      </footer>
    </div>
  );
}
