"use client";

import { useState, useEffect } from "react";
import type { UserAccount } from "@/types/teman-jalan";

interface SettingsViewProps {
  user: UserAccount;
  darkMode: boolean;
  onSave: (updated: UserAccount, nextDarkMode: boolean) => void;
  onCancel: () => void;
}

export default function SettingsView({
  user,
  darkMode,
  onSave,
  onCancel,
}: SettingsViewProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [deviceName, setDeviceName] = useState(user.deviceName);
  const [stickCode, setStickCode] = useState(user.stickCode);
  const [selectedDark, setSelectedDark] = useState(darkMode);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    setFullName(user.fullName);
    setEmail(user.email);
    setDeviceName(user.deviceName);
    setStickCode(user.stickCode);
    setSelectedDark(darkMode);
    setCurrentPw("");
    setNewPw("");
    setConfirmPw("");
    setErrorMsg("");
  }, [user, darkMode]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedDevice = deviceName.trim() || "Tongkat Pak Budi";
    const trimmedCode = stickCode.trim().toUpperCase();

    if (!trimmedName) {
      setErrorMsg("Nama pengguna tidak boleh kosong.");
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setErrorMsg("Masukkan alamat email yang valid.");
      return;
    }
    if (!trimmedCode) {
      setErrorMsg("Nomor / kode tongkat tidak boleh kosong.");
      return;
    }

    let nextPassword = user.password;
    if (currentPw || newPw || confirmPw) {
      if (currentPw !== user.password) {
        setErrorMsg("Password saat ini tidak sesuai.");
        return;
      }
      if (newPw.length < 8) {
        setErrorMsg("Password baru minimal 8 karakter.");
        return;
      }
      if (newPw !== confirmPw) {
        setErrorMsg("Konfirmasi password baru tidak cocok.");
        return;
      }
      nextPassword = newPw;
    }

    onSave(
      {
        fullName: trimmedName,
        email: trimmedEmail,
        password: nextPassword,
        deviceName: trimmedDevice,
        stickCode: trimmedCode,
      },
      selectedDark
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#112238] dark:text-white">
          Pengaturan akun
        </h1>
        <p className="text-sm text-slate-500 dark:text-zinc-400 mt-1">
          Kelola profil, keamanan, tongkat, dan tampilan web Anda dalam satu
          tempat.
        </p>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-[#f8ebef] dark:bg-[#2b1520] border border-[#ebd0d8] dark:border-[#5a263b] text-xs font-medium text-[#78223a] dark:text-[#f0a3bc]">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Card: Profil & Keamanan */}
        <div className="lg:col-span-7 bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-5 sm:p-7 space-y-6">
          {/* Profil & akses akun */}
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#112238] dark:text-white">
                Profil &amp; akses akun
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                Perbarui identitas sesuai kebutuhan Anda.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                  Nama pengguna
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
                />
              </div>
            </div>
          </div>

          <hr className="border-[#eceef2] dark:border-[#26262a]" />

          {/* Keamanan password */}
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#112238] dark:text-white">
                Keamanan password
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                Isi bagian ini hanya jika Anda ingin mengganti password.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                Password saat ini
              </label>
              <input
                type="password"
                value={currentPw}
                onChange={(e) => setCurrentPw(e.target.value)}
                placeholder="Masukkan password saat ini"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                  Password baru
                </label>
                <input
                  type="password"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  placeholder="Minimal 8 karakter"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                  Konfirmasi password baru
                </label>
                <input
                  type="password"
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  placeholder="Ulangi password baru"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
                />
              </div>
            </div>

            <p className="text-[11px] text-slate-400 dark:text-zinc-500">
              Gunakan kombinasi huruf, angka, dan simbol untuk password yang
              lebih kuat.
            </p>
          </div>
        </div>

        {/* Right Column: Tongkat terhubung & Tampilan web */}
        <div className="lg:col-span-5 space-y-5">
          {/* Tongkat terhubung */}
          <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#112238] dark:text-white">
                Tongkat terhubung
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                Nomor tongkat dapat diganti tanpa membuat akun baru.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                Nama perangkat
              </label>
              <input
                type="text"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#112238] dark:text-zinc-200 mb-1.5">
                Nomor / kode tongkat
              </label>
              <input
                type="text"
                value={stickCode}
                onChange={(e) => setStickCode(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#1f1f23] text-sm text-[#112238] dark:text-white focus:outline-none focus:border-[#78223a] dark:focus:border-[#c84b76]"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-[#f8ebef] dark:bg-[#2b1520] border border-[#ebd0d8] dark:border-[#5a263b] text-xs text-[#78223a] dark:text-[#f0a3bc] leading-relaxed">
              Pastikan kode sesuai label pada tongkat. Perubahan kode akan
              mengalihkan perangkat yang dipantau.
            </div>
          </div>

          {/* Tampilan web */}
          <div className="bg-white dark:bg-[#18181b] border border-[#eceef2] dark:border-[#26262a] rounded-2xl p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#112238] dark:text-white">
                Tampilan web
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                Pilih tema yang paling nyaman untuk Anda.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setSelectedDark(false)}
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                  !selectedDark
                    ? "bg-[#f8ebef] dark:bg-[#2b1520] border-[#78223a] dark:border-[#c84b76]"
                    : "bg-white dark:bg-[#1f1f23] border-slate-200 dark:border-[#303036]"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center ${
                      !selectedDark
                        ? "border-[#78223a] dark:border-[#c84b76]"
                        : "border-slate-400 dark:border-zinc-500"
                    }`}
                  >
                    {!selectedDark && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#78223a] dark:bg-[#c84b76]" />
                    )}
                  </span>
                  <span
                    className={`text-sm font-bold ${
                      !selectedDark
                        ? "text-[#78223a] dark:text-[#f0a3bc]"
                        : "text-[#112238] dark:text-white"
                    }`}
                  >
                    Terang
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1.5">
                  Latar putih
                </p>
              </button>

              <button
                type="button"
                onClick={() => setSelectedDark(true)}
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                  selectedDark
                    ? "bg-[#f8ebef] dark:bg-[#2b1520] border-[#78223a] dark:border-[#c84b76]"
                    : "bg-white dark:bg-[#1f1f23] border-slate-200 dark:border-[#303036]"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center ${
                      selectedDark
                        ? "border-[#78223a] dark:border-[#c84b76]"
                        : "border-slate-400 dark:border-zinc-500"
                    }`}
                  >
                    {selectedDark && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#78223a] dark:bg-[#c84b76]" />
                    )}
                  </span>
                  <span
                    className={`text-sm font-bold ${
                      selectedDark
                        ? "text-[#78223a] dark:text-[#f0a3bc]"
                        : "text-[#112238] dark:text-white"
                    }`}
                  >
                    Gelap
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1.5">
                  Latar hitam
                </p>
              </button>
            </div>

            <p className="text-[11px] text-slate-400 dark:text-zinc-500">
              Pengaturan tema berlaku untuk tampilan web ini.
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
        <p className="text-xs text-slate-400 dark:text-zinc-500">
          Nama pengguna tetap ditampilkan di kanan atas.
        </p>

        <div className="flex items-center gap-3 self-end sm:self-auto">
          <button
            type="button"
            onClick={onCancel}
            className="px-5 h-11 rounded-xl border border-slate-200 dark:border-[#303036] bg-white dark:bg-[#18181b] text-xs font-bold text-[#112238] dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-[#27272a] transition-colors cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            className="px-5 h-11 rounded-xl bg-[#78223a] hover:bg-[#631b2f] dark:bg-[#c84b76] dark:hover:bg-[#b53f68] text-white text-xs font-bold transition-colors inline-flex items-center gap-2 cursor-pointer"
          >
            <span>Simpan perubahan</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </form>
  );
}
