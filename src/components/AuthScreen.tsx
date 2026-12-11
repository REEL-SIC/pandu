"use client";

import { useState, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import QrScannerModal from "./QrScannerModal";
import {
  getStickOwnerFirebaseUrl,
  getUserFirebaseUrl,
  isValidStickCode,
  type AccountMode,
  type AuthView,
  type Coords,
  type StickOwnerRecord,
  type UserAccount,
} from "@/types/pandu";

const LeafletMap = dynamic(() => import("./LeafletMap"), { ssr: false });

interface AuthScreenProps {
  darkMode: boolean;
  coords: Coords;
  onLoginSuccess: (account: UserAccount, rememberMe: boolean) => void;
}

const SESSION_KEY = "tj_session_v1";

export default function AuthScreen({
  darkMode,
  coords,
  onLoginSuccess,
}: AuthScreenProps) {
  const [view, setView] = useState<AuthView>("register");

  // Login state (ONLY registered Gmail + Password)
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [loginMode, setLoginMode] = useState<"saved" | AccountMode>("saved");

  // Register state (Gmail, Nama pengguna tongkat, Password, ID Tongkat / scan barcode)
  const [fullName, setFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [stickUserName, setStickUserName] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [stickCode, setStickCode] = useState("");
  const [homeAddress, setHomeAddress] = useState("");
  const [accountMode, setAccountMode] = useState<AccountMode>("keluarga");
  const [showRegPw, setShowRegPw] = useState(false);

  // Password recovery 3-step state (real Gmail OTP API)
  const [forgotStep, setForgotStep] = useState<1 | 2 | 3>(1);
  const [forgotEmail, setForgotEmail] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [verifyCodeInput, setVerifyCodeInput] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [sendingCode, setSendingCode] = useState(false);
  const [verifyingCode, setVerifyingCode] = useState(false);

  // QR / Barcode Scanner modal state
  const [qrOpen, setQrOpen] = useState(false);

  // Rotating feature card slide (0 = Pandu intro, 1 = Jarak boleh jauh + Map, 2 = Satu koneksi + 3 poin, 3 = Daftar sekarang)
  const [featureSlide, setFeatureSlide] = useState<0 | 1 | 2 | 3>(0);
  const [isFormInView, setIsFormInView] = useState(false);
  const formSectionRef = useRef<HTMLElement | null>(null);

  // Feedback
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  useEffect(() => {
    // Clean up any legacy local-only accounts cache so Firebase RTDB is the single source of truth
    try {
      localStorage.removeItem("tj_accounts_v1");
    } catch {
      // ignore
    }
    const id = setInterval(() => {
      setFeatureSlide((prev) => ((prev + 1) % 4) as 0 | 1 | 2 | 3);
    }, 5000);
    return () => clearInterval(id);
  }, []);

  // Track whether the form section is visible in viewport (for smart mobile header CTA)
  useEffect(() => {
    const el = formSectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setIsFormInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsFormInView(entry.isIntersecting);
      },
      { threshold: 0.15 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function switchView(next: AuthView, scrollToForm = false) {
    setView(next);
    setErrorMsg("");
    setInfoMsg("");
    if (next === "forgot") {
      setForgotStep(1);
      setResetToken("");
      setVerifyCodeInput("");
      setNewPassword("");
      setConfirmNewPassword("");
    }
    if (scrollToForm) {
      requestAnimationFrame(() => {
        formSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    }
  }

  function handleQrDetected(code: string) {
    setStickCode(code);
    setInfoMsg(`ID tongkat berhasil dipindai: ${code}`);
    setErrorMsg("");
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");

    const email = loginEmail.trim().toLowerCase();
    const password = loginPassword;

    if (!email || !password) {
      setErrorMsg("Masukkan alamat Gmail dan password Anda.");
      return;
    }

    setAuthLoading(true);
    try {
      const res = await fetch(getUserFirebaseUrl(email), {
        cache: "no-store",
      });
      if (!res.ok) {
        setErrorMsg("Gagal terhubung ke server. Coba lagi beberapa saat.");
        return;
      }

      const foundAccount = (await res.json()) as UserAccount | null;

      if (!foundAccount || !foundAccount.email) {
        setErrorMsg(
          "Akun belum terdaftar. Silakan klik 'Buat akun' untuk mendaftar."
        );
        return;
      }

      if (foundAccount.password !== password) {
        setErrorMsg("Password yang dimasukkan tidak sesuai.");
        return;
      }

      const accountToLogin: UserAccount =
        loginMode !== "saved" && foundAccount.accountMode !== loginMode
          ? { ...foundAccount, accountMode: loginMode }
          : foundAccount;

      if (loginMode !== "saved" && foundAccount.accountMode !== loginMode) {
        fetch(getUserFirebaseUrl(email), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountMode: loginMode }),
        }).catch(() => { });
      }

      onLoginSuccess(accountToLogin, rememberMe);
    } catch {
      setErrorMsg("Gagal terhubung ke server. Periksa koneksi internet Anda.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");

    const name = fullName.trim();
    const email = regEmail.trim().toLowerCase();
    const stickUser =
      accountMode === "pengguna" ? name : stickUserName.trim();
    const password = regPassword;
    const code = stickCode.trim().toUpperCase();
    const homeAddr = homeAddress.trim();

    if (!name) {
      setErrorMsg("Masukkan nama lengkap Anda.");
      return;
    }
    if (!email || !email.includes("@")) {
      setErrorMsg("Masukkan alamat Gmail yang valid.");
      return;
    }
    if (accountMode === "keluarga" && !stickUser) {
      setErrorMsg("Masukkan nama pengguna tongkat.");
      return;
    }
    if (password.length < 8) {
      setErrorMsg("Password minimal 8 karakter.");
      return;
    }
    if (!code) {
      setErrorMsg("Masukkan ID tongkat atau pindai QR/barcode pada tongkat.");
      return;
    }
    if (!isValidStickCode(code)) {
      setErrorMsg("Format ID Tongkat wajib P- diikuti 3 angka (contoh: P-001).");
      return;
    }
    if (accountMode === "pengguna" && !homeAddr) {
      setErrorMsg(
        "Masukkan alamat rumah Anda untuk membantu navigasi pulang."
      );
      return;
    }

    setAuthLoading(true);
    try {
      const checkRes = await fetch(getUserFirebaseUrl(email), {
        cache: "no-store",
      });
      if (!checkRes.ok) {
        setErrorMsg("Gagal terhubung ke server. Coba lagi beberapa saat.");
        return;
      }
      const existing = (await checkRes.json()) as UserAccount | null;
      if (existing && existing.email) {
        setErrorMsg("Alamat Gmail ini sudah terdaftar. Silakan klik 'Masuk'.");
        return;
      }

      // Check 1 ID Tongkat = 1 Akun Pemilik lock
      const ownerRes = await fetch(getStickOwnerFirebaseUrl(code), {
        cache: "no-store",
      });
      if (!ownerRes.ok) {
        setErrorMsg("Gagal memeriksa ketersediaan ID Tongkat. Coba lagi.");
        return;
      }
      const existingOwner = (await ownerRes.json()) as StickOwnerRecord | null;
      if (
        existingOwner &&
        existingOwner.email &&
        existingOwner.email.toLowerCase() !== email
      ) {
        setErrorMsg("ID Tongkat ini sudah terhubung dengan akun lain.");
        return;
      }

      const newAccount: UserAccount = {
        fullName: name,
        email,
        password,
        stickUserName: stickUser,
        deviceName: stickUser,
        stickCode: code,
        ...(accountMode === "pengguna" && homeAddr
          ? { homeAddress: homeAddr }
          : {}),
        accountMode,
      };

      const saveRes = await fetch(getUserFirebaseUrl(email), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newAccount),
      });
      if (!saveRes.ok) {
        setErrorMsg("Gagal menyimpan akun ke server. Coba lagi.");
        return;
      }

      // Claim ownership of this stick ID
      await fetch(getStickOwnerFirebaseUrl(code), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          fullName: name,
          claimedAt: new Date().toISOString(),
        } satisfies StickOwnerRecord),
      });

      onLoginSuccess(newAccount, true);
    } catch {
      setErrorMsg("Gagal terhubung ke server. Periksa koneksi internet Anda.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSendResetCode(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");

    const email = forgotEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      setErrorMsg("Masukkan alamat Gmail yang terdaftar.");
      return;
    }

    let exists = false;
    try {
      const res = await fetch(getUserFirebaseUrl(email), {
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as UserAccount | null;
        if (data && data.email) exists = true;
      }
    } catch {
      // ignore
    }
    if (!exists) {
      setErrorMsg("Alamat Gmail ini belum terdaftar.");
      return;
    }

    setSendingCode(true);
    try {
      const res = await fetch("/api/send-reset-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.token) {
        setErrorMsg(
          data.error || "Gagal mengirim kode verifikasi ke Gmail Anda."
        );
        return;
      }
      setResetToken(data.token);
      setForgotStep(2);
      setInfoMsg(`Kode verifikasi 6 digit telah dikirim ke ${email}.`);
    } catch {
      setErrorMsg("Terjadi kesalahan jaringan saat mengirim kode verifikasi.");
    } finally {
      setSendingCode(false);
    }
  }

  async function handleVerifyResetCode(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");

    const email = forgotEmail.trim().toLowerCase();
    const code = verifyCodeInput.trim();
    if (code.length !== 6) {
      setErrorMsg("Masukkan 6 digit kode verifikasi dari Gmail Anda.");
      return;
    }

    setVerifyingCode(true);
    try {
      const res = await fetch("/api/verify-reset-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code, token: resetToken }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || "Kode verifikasi 6 digit tidak sesuai.");
        return;
      }
      setInfoMsg("");
      setForgotStep(3);
    } catch {
      setErrorMsg("Terjadi kesalahan saat memverifikasi kode.");
    } finally {
      setVerifyingCode(false);
    }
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
    // Sync new password directly to Firebase cloud
    fetch(getUserFirebaseUrl(email), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: newPassword }),
    }).catch(() => {});
    setLoginEmail(email);
    setLoginPassword("");
    switchView("login");
    setInfoMsg("Password berhasil diperbarui. Silakan masuk kembali.");
  }

  // Header CTA: on mobile when user hasn't scrolled to the form yet, show current form's CTA ("Buat akun") & scroll to it;
  // once the form is visible (or on desktop), show the opposite CTA ("Masuk" / "Buat akun") to switch views.
  const headerShowsCreate =
    view === "register" ? !isFormInView : isFormInView;

  function handleHeaderCtaClick() {
    if (!isFormInView) {
      formSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
      return;
    }
    switchView(view === "register" ? "login" : "register", true);
  }

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#050608] text-[#1b2028] dark:text-[#f4f4f5] transition-colors">
      {/* Top Bar (sticky so smart CTA updates smoothly while scrolling on mobile) */}
      <header className="sticky top-0 z-30 w-full px-5 sm:px-8 lg:px-10 h-16 flex items-center justify-between bg-white/95 dark:bg-[#12161d]/95 backdrop-blur-xs border-b border-transparent dark:border-[#1f2630]">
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

        <div className="flex items-center gap-2 text-xs sm:text-sm">
          <span className="text-[#5b616e] dark:text-slate-400 hidden sm:inline">
            {headerShowsCreate ? "Belum punya akun?" : "Sudah punya akun?"}
          </span>
          <button
            type="button"
            onClick={handleHeaderCtaClick}
            className="font-bold text-[#1b2028] dark:text-white hover:underline cursor-pointer"
          >
            {headerShowsCreate ? "Buat akun" : "Masuk"}
          </button>
        </div>
      </header>

      {/* Main Content (Pop-up animation on entry; aligned near top on desktop) */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-5 sm:px-8 lg:px-10 py-4 lg:py-5 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start animate-pop-up">
        {/* Rotating Feature Card (clean borderless & transparent) */}
        <section className="order-1 lg:col-span-5 bg-transparent text-[#1b2028] dark:text-white rounded-3xl p-2 sm:p-4 flex flex-col justify-between h-[610px] sm:h-[630px] lg:h-[640px] overflow-hidden">
          <div className="relative flex-1 overflow-hidden">
            {/* Slide 1: Brand Intro (Logo Pandu + pandu) */}
            <div
              className={`absolute inset-0 transition-all duration-700 ease-in-out flex flex-col items-center justify-center text-center px-3 ${
                featureSlide === 0
                  ? "opacity-100 translate-y-0 z-10"
                  : "opacity-0 translate-y-2 pointer-events-none z-0"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/pandu-logo.png"
                alt="Logo Pandu"
                className="h-32 sm:h-36 w-auto object-contain dark:invert mb-5"
              />
              <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[#1b2028] dark:text-white mb-4">
                pandu
              </h1>
              <p className="text-sm text-[#4e535e] dark:text-slate-300 leading-relaxed max-w-[300px]">
                Pendamping langkah orang tersayang dengan lokasi real-time,
                kamera langsung, dan tombol bantuan darurat dalam satu ruang.
              </p>
            </div>

            {/* Slide 2: Jarak boleh jauh + Map preview */}
            <div
              className={`absolute inset-0 transition-all duration-700 ease-in-out ${
                featureSlide === 1
                  ? "opacity-100 translate-y-0 z-10"
                  : "opacity-0 translate-y-2 pointer-events-none z-0"
              }`}
            >
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#dcd1b6] dark:bg-[#2b3340] text-[11px] font-semibold tracking-wider uppercase text-[#1b2028] dark:text-slate-200 mb-5">
                <i className="fas fa-location-dot text-[10px]" />
                <span>HADIR DI SETIAP LANGKAH</span>
              </div>

              <h1 className="text-3xl sm:text-[36px] font-extrabold leading-[1.15] tracking-tight mb-3">
                Jarak boleh jauh.
                <br />
                Rasa tenang
                <br />
                tetap dekat.
              </h1>
              <p className="text-sm text-[#4e535e] dark:text-slate-300 leading-relaxed mb-5">
                Temani perjalanan orang tersayang dengan lokasi, kamera, dan
                kabar tongkat dalam satu ruang.
              </p>

              <div className="bg-white dark:bg-[#252c37] rounded-2xl p-3.5 text-[#1b2028] dark:text-white shadow-sm border border-[#e8e2d2] dark:border-[#343e4d]">
                <div className="flex items-center justify-between mb-2.5">
                  <span className="font-bold text-xs sm:text-sm">
                    Pak Budi
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1b2028] dark:text-[#e7dec8]">
                    <span className="w-2 h-2 rounded-full bg-[#1b2028] dark:bg-[#e7dec8]" />
                    Online
                  </span>
                </div>

                <div className="rounded-xl overflow-hidden border border-[#e8e2d2] dark:border-[#343e4d] mb-2.5">
                  <LeafletMap
                    mode="preview"
                    coords={coords}
                    darkMode={darkMode}
                    visible={featureSlide === 1}
                    label="Pak Budi"
                  />
                </div>

                <div className="flex items-center gap-2 text-xs text-[#4e535e] dark:text-slate-300 font-medium">
                  <i className="fas fa-location-dot text-[#1b2028] dark:text-[#e7dec8]" />
                  <span>Dago, Kota Bandung</span>
                </div>
              </div>
            </div>

            {/* Slide 3: Satu koneksi + 3 poin */}
            <div
              className={`absolute inset-0 transition-all duration-700 ease-in-out ${
                featureSlide === 2
                  ? "opacity-100 translate-y-0 z-10"
                  : "opacity-0 translate-y-2 pointer-events-none z-0"
              }`}
            >
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#dcd1b6] dark:bg-[#2b3340] text-[11px] font-semibold tracking-wider uppercase text-[#1b2028] dark:text-slate-200 mb-5">
                <span>HADIR DI SETIAP LANGKAH</span>
              </div>

              <h1 className="text-3xl sm:text-[36px] font-extrabold leading-[1.15] tracking-tight mb-3">
                Satu koneksi.
                <br />
                Seribu langkah
                <br />
                lebih tenang.
              </h1>
              <p className="text-sm text-[#4e535e] dark:text-slate-300 leading-relaxed mb-6">
                Untuk keluarga yang ingin tetap dekat. Untuk pengguna tongkat
                yang ingin melangkah lebih mandiri.
              </p>

              <div className="space-y-4">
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
            </div>

            {/* Slide 4: Daftar sekarang (presentation style) */}
            <div
              className={`absolute inset-0 transition-all duration-700 ease-in-out ${
                featureSlide === 3
                  ? "opacity-100 translate-y-0 z-10"
                  : "opacity-0 translate-y-2 pointer-events-none z-0"
              }`}
            >
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#dcd1b6] dark:bg-[#2b3340] text-[11px] font-semibold tracking-wider uppercase text-[#1b2028] dark:text-slate-200 mb-5">
                <span>MULAI SEKARANG</span>
              </div>

              <h1 className="text-3xl sm:text-[36px] font-extrabold leading-[1.15] tracking-tight mb-3">
                Daftar sekarang.
                <br />
                Mulai jaga setiap
                <br />
                langkah mereka.
              </h1>
              <p className="text-sm text-[#4e535e] dark:text-slate-300 leading-relaxed mb-5">
                Buat akun keluarga dalam hitungan menit untuk menghubungkan
                tongkat pintar Pandu ke dashboard pemantauan Anda.
              </p>

              <div className="space-y-2.5">
                <div className="rounded-2xl bg-white/75 dark:bg-[#252c37] border border-[#e0d9c8] dark:border-[#343e4d] px-4 py-2.5 flex items-start gap-3">
                  <span className="text-xs font-extrabold text-[#1b2028] dark:text-[#e7dec8] mt-0.5">
                    01
                  </span>
                  <div>
                    <p className="text-xs font-bold text-[#1b2028] dark:text-white">
                      Pantau lokasi &amp; perjalanan real-time
                    </p>
                    <p className="text-[11px] text-[#4e535e] dark:text-slate-300 mt-0.5">
                      Lihat posisi GPS dan jejak langkah langsung di peta.
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-white/75 dark:bg-[#252c37] border border-[#e0d9c8] dark:border-[#343e4d] px-4 py-2.5 flex items-start gap-3">
                  <span className="text-xs font-extrabold text-[#1b2028] dark:text-[#e7dec8] mt-0.5">
                    02
                  </span>
                  <div>
                    <p className="text-xs font-bold text-[#1b2028] dark:text-white">
                      Kamera &amp; notifikasi bantuan SOS
                    </p>
                    <p className="text-[11px] text-[#4e535e] dark:text-slate-300 mt-0.5">
                      Terima peringatan segera saat tombol darurat ditekan.
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-white/75 dark:bg-[#252c37] border border-[#e0d9c8] dark:border-[#343e4d] px-4 py-2.5 flex items-start gap-3">
                  <span className="text-xs font-extrabold text-[#1b2028] dark:text-[#e7dec8] mt-0.5">
                    03
                  </span>
                  <div>
                    <p className="text-xs font-bold text-[#1b2028] dark:text-white">
                      Cukup sambungkan ID tongkat
                    </p>
                    <p className="text-[11px] text-[#4e535e] dark:text-slate-300 mt-0.5">
                      Ketik kode, pindai QR kamera, atau upload foto dari galeri.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 flex items-center justify-end">
            <div className="flex items-center gap-1.5">
              {([0, 1, 2, 3] as const).map((idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Slide ${idx + 1}`}
                  onClick={() => setFeatureSlide(idx)}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    featureSlide === idx
                      ? "w-5 bg-[#1b2028] dark:bg-[#e7dec8]"
                      : "w-1.5 bg-[#1b2028]/25 dark:bg-slate-600"
                  }`}
                />
              ))}
            </div>
          </div>
        </section>

        {/* Right Form Panel (below feature card on mobile, right on desktop) */}
        <section
          ref={formSectionRef}
          className="order-2 lg:col-span-7 w-full max-w-[460px] mx-auto scroll-mt-20"
        >
          {/* ================= LOGIN VIEW (HANYA GMAIL & PASSWORD) ================= */}
          {view === "login" && (
            <form onSubmit={handleLoginSubmit} className="space-y-5 lg:pt-4">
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
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-[#f3efe4] dark:bg-[#252c37] border border-[#dcd1b6] dark:border-[#343e4d] text-xs font-medium text-[#991b1b] dark:text-red-300"
                >
                  {errorMsg}
                </div>
              )}

              {infoMsg && (
                <div className="p-3.5 rounded-xl bg-[#f3efe4] dark:bg-[#252c37] border border-[#e8e2d2] dark:border-[#343e4d] text-xs text-[#1b2028] dark:text-[#e7dec8]">
                  {infoMsg}
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5"
                  >
                    Alamat Gmail
                  </label>
                  <div className="relative">
                    <i
                      aria-hidden="true"
                      className="far fa-envelope absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm"
                    />
                    <input
                      id="login-email"
                      type="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="nama@gmail.com"
                      autoComplete="email"
                      className="w-full h-12 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <i
                      aria-hidden="true"
                      className="fas fa-lock absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm"
                    />
                    <input
                      id="login-password"
                      type={showLoginPw ? "text" : "password"}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Masukkan password"
                      autoComplete="current-password"
                      className="w-full h-12 pl-11 pr-11 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPw((v) => !v)}
                      aria-label={
                        showLoginPw
                          ? "Sembunyikan password"
                          : "Tampilkan password"
                      }
                      aria-pressed={showLoginPw}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <i
                        aria-hidden="true"
                        className={`far ${showLoginPw ? "fa-eye-slash" : "fa-eye"} text-sm`}
                      />
                    </button>
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Masuk Sebagai
                  </span>
                  <div
                    role="group"
                    aria-label="Pilih mode tampilan saat masuk"
                    className="grid grid-cols-3 gap-2"
                  >
                    <button
                      type="button"
                      aria-pressed={loginMode === "saved"}
                      onClick={() => setLoginMode("saved")}
                      className={`h-10 px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                        loginMode === "saved"
                          ? "bg-[#1b2028] text-white border-[#1b2028] dark:bg-[#e7dec8] dark:text-[#1b2028] dark:border-[#e7dec8]"
                          : "bg-white dark:bg-[#1d232c] border-slate-200 dark:border-[#343e4d] text-[#1b2028] dark:text-white"
                      }`}
                    >
                      <i aria-hidden="true" className="fas fa-user-check text-[10px]" />
                      <span>Sesuai Akun</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={loginMode === "keluarga"}
                      onClick={() => setLoginMode("keluarga")}
                      className={`h-10 px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                        loginMode === "keluarga"
                          ? "bg-[#1b2028] text-white border-[#1b2028] dark:bg-[#e7dec8] dark:text-[#1b2028] dark:border-[#e7dec8]"
                          : "bg-white dark:bg-[#1d232c] border-slate-200 dark:border-[#343e4d] text-[#1b2028] dark:text-white"
                      }`}
                    >
                      <i aria-hidden="true" className="fas fa-users text-[10px]" />
                      <span>Mode Keluarga</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={loginMode === "pengguna"}
                      onClick={() => setLoginMode("pengguna")}
                      className={`h-10 px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                        loginMode === "pengguna"
                          ? "bg-black text-white border-black dark:bg-white dark:text-black dark:border-white"
                          : "bg-white dark:bg-[#1d232c] border-slate-200 dark:border-[#343e4d] text-[#1b2028] dark:text-white"
                      }`}
                    >
                      <i aria-hidden="true" className="fas fa-headphones text-[10px]" />
                      <span>Mode Pengguna</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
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
                disabled={authLoading}
                className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] disabled:opacity-60 dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm transition-colors cursor-pointer"
              >
                {authLoading ? "Memeriksa akun..." : "Masuk ke beranda"}
              </button>

              <p className="text-center text-xs text-[#5b616e] dark:text-slate-400 flex items-center justify-center gap-1.5">
                <i className="fas fa-lock text-[11px]" />
                <span>Akses pemantauan hanya untuk keluarga Anda.</span>
              </p>
            </form>
          )}

          {/* ================= REGISTER VIEW (BELUM PUNYA AKUN) ================= */}
          {view === "register" && (
            <form onSubmit={handleRegisterSubmit} className="space-y-3.5 lg:pt-4">
              <div>
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#1b2028] dark:text-white leading-tight">
                  Mulai temani
                  <br />
                  langkah mereka.
                </h2>
                <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-1.5">
                  Lengkapi data diri dan hubungkan tongkat Anda.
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

              {accountMode === "keluarga" && (
                <div>
                  <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Nama pengguna tongkat
                  </label>
                  <div className="relative">
                    <i className="far fa-id-badge absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                    <input
                      type="text"
                      value={stickUserName}
                      onChange={(e) => setStickUserName(e.target.value)}
                      placeholder="Contoh: Budi"
                      className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                    />
                  </div>
                </div>
              )}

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
                  ID Tongkat
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <i className="fas fa-qrcode absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                    <input
                      type="text"
                      value={stickCode}
                      onChange={(e) => setStickCode(e.target.value.toUpperCase())}
                      placeholder="Contoh: P-001"
                      maxLength={5}
                      pattern="P-[0-9]{3}"
                      className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm uppercase text-[#1b2028] dark:text-white placeholder:normal-case placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setQrOpen(true)}
                    className="px-3.5 h-11 rounded-xl bg-[#f3efe4] hover:bg-[#e7dec8] dark:bg-[#252c37] dark:hover:bg-[#2b3340] border border-[#e8e2d2] dark:border-[#343e4d] text-[#1b2028] dark:text-[#e7dec8] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                  >
                    <i className="fas fa-qrcode text-sm" />
                    <span>Pindai QR</span>
                  </button>
                </div>
                <p className="text-[11px] text-[#5b616e] dark:text-slate-400 mt-1">
                  Wajib format P- diikuti 3 angka (contoh: P-001). Dapat diubah di
                  Pengaturan.
                </p>
              </div>

              {accountMode === "pengguna" && (
                <div>
                  <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                    Alamat Rumah <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <i className="fas fa-house absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                    <input
                      type="text"
                      required
                      value={homeAddress}
                      onChange={(e) => setHomeAddress(e.target.value)}
                      placeholder="Contoh: Jl. Merdeka No. 10, Bandung"
                      className="w-full h-11 pl-11 pr-4 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                    />
                  </div>
                  <p className="text-[11px] text-[#5b616e] dark:text-slate-400 mt-1">
                    Wajib diisi agar Pandu AI dapat mengarahkan pengguna kembali
                    ke rumah lewat suara.
                  </p>
                </div>
              )}

              {/* Pemilih 2 Mode Akun */}
              <div>
                <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-2">
                  Pilih Mode Akun
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    aria-pressed={accountMode === "keluarga"}
                    onClick={() => setAccountMode("keluarga")}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      accountMode === "keluarga"
                        ? "bg-[#f3efe4] dark:bg-[#252c37] border-[#1b2028] dark:border-[#e7dec8] ring-1 ring-[#1b2028] dark:ring-[#e7dec8]"
                        : "bg-white dark:bg-[#1d232c] border-slate-200 dark:border-[#343e4d]"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <i aria-hidden="true" className="fas fa-users text-xs text-[#1b2028] dark:text-[#e7dec8]" />
                      <span className="text-xs font-extrabold text-[#1b2028] dark:text-white">
                        Mode Keluarga
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5b616e] dark:text-slate-400 mt-1 leading-snug">
                      Pantau lokasi GPS, kamera langsung, grafik Edge AI, dan
                      terima alarm SOS.
                    </p>
                  </button>

                  <button
                    type="button"
                    aria-pressed={accountMode === "pengguna"}
                    onClick={() => setAccountMode("pengguna")}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      accountMode === "pengguna"
                        ? "bg-black text-white border-black dark:bg-white dark:text-black dark:border-white"
                        : "bg-white dark:bg-[#1d232c] border-slate-200 dark:border-[#343e4d] text-[#1b2028] dark:text-white"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <i aria-hidden="true" className="fas fa-headphones text-xs" />
                      <span className="text-xs font-extrabold">
                        Mode Pengguna
                      </span>
                    </div>
                    <p
                      className={`text-[11px] mt-1 leading-snug ${
                        accountMode === "pengguna"
                          ? "text-neutral-300 dark:text-neutral-700"
                          : "text-[#5b616e] dark:text-slate-400"
                      }`}
                    >
                      Tampilan suara aksesibel untuk HP di saku bersama
                      earphone Bluetooth TWS.
                    </p>
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-[#5b616e] dark:text-slate-400 leading-relaxed pt-0.5">
                Dengan mendaftar, Anda menyetujui Syarat layanan dan Kebijakan
                privasi Pandu.
              </p>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] disabled:opacity-60 dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm transition-colors cursor-pointer"
              >
                {authLoading
                  ? "Menyimpan akun..."
                  : "Buat akun & hubungkan tongkat"}
              </button>
            </form>
          )}

          {/* ================= FORGOT PASSWORD (3-STEP REAL GMAIL OTP) ================= */}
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
                    disabled={sendingCode}
                    className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] disabled:opacity-60 dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm transition-colors cursor-pointer"
                  >
                    {sendingCode ? "Mengirim kode..." : "Kirim kode"}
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
                    disabled={verifyingCode}
                    className="w-full h-12 rounded-xl bg-[#1b2028] hover:bg-[#11151b] disabled:opacity-60 dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] font-bold text-sm transition-colors cursor-pointer"
                  >
                    {verifyingCode ? "Memverifikasi..." : "Verifikasi kode"}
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
        <span>© 2026 Pandu</span>
        <div className="flex items-center gap-3">
          <span>Privasi</span>
          <span>·</span>
          <span>Bantuan</span>
        </div>
      </footer>

      {/* QR / Barcode Scanner Modal */}
      <QrScannerModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onDetected={handleQrDetected}
      />
    </div>
  );
}
