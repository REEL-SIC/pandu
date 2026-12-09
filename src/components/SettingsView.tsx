"use client";

import { useState, useEffect } from "react";
import type { AccountMode, UserAccount } from "@/types/pandu";

interface SettingsViewProps {
  user: UserAccount;
  onSave: (updated: UserAccount) => void;
  onCancel: () => void;
  onOpenResetPassword: () => void;
}

export default function SettingsView({
  user,
  onSave,
  onCancel,
  onOpenResetPassword,
}: SettingsViewProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [stickUserName, setStickUserName] = useState(user.stickUserName);
  const [stickCode, setStickCode] = useState(user.stickCode);
  const [accountMode, setAccountMode] = useState<AccountMode>(
    user.accountMode || "keluarga"
  );
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    setFullName(user.fullName);
    setEmail(user.email);
    setStickUserName(user.stickUserName);
    setStickCode(user.stickCode);
    setAccountMode(user.accountMode || "keluarga");
    setErrorMsg("");
  }, [user]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedStickUser = stickUserName.trim() || user.stickUserName;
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

    onSave({
      ...user,
      fullName: trimmedName,
      email: trimmedEmail,
      stickUserName: trimmedStickUser,
      deviceName: trimmedStickUser,
      stickCode: trimmedCode,
      accountMode,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#1b2028] dark:text-white">
          Profil akun
        </h1>
        <p className="text-sm text-[#5b616e] dark:text-slate-400 mt-1">
          Kelola nama pengguna, keamanan password, dan ID tongkat Anda.
        </p>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-[#f3efe4] dark:bg-[#252c37] border border-[#dcd1b6] dark:border-[#343e4d] text-xs font-medium text-[#991b1b] dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Card: Profil & akses akun + Keamanan password */}
        <div className="lg:col-span-7 bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-5 sm:p-7 space-y-6">
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#1b2028] dark:text-white">
                Profil &amp; akses akun
              </h2>
              <p className="text-xs text-[#5b616e] dark:text-slate-400 mt-0.5">
                Perbarui identitas sesuai kebutuhan Anda.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                  Nama pengguna
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#e0d9c8] dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#e0d9c8] dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
                />
              </div>
            </div>
          </div>

          <hr className="border-[#e2dbc9] dark:border-[#2a323e]" />

          <div className="space-y-2">
            <h2 className="text-base font-bold text-[#1b2028] dark:text-white">
              Keamanan password
            </h2>
            <button
              type="button"
              onClick={onOpenResetPassword}
              className="text-xs font-semibold text-[#5b616e] dark:text-slate-300 underline hover:text-[#1b2028] dark:hover:text-white cursor-pointer"
            >
              Reset password Anda
            </button>
          </div>
        </div>

        {/* Right Card: Tongkat terhubung */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#1b2028] dark:text-white">
                Tongkat terhubung
              </h2>
              <p className="text-xs text-[#5b616e] dark:text-slate-400 mt-0.5">
                Nomor tongkat dapat diganti tanpa membuat akun baru.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                Nama pengguna tongkat
              </label>
              <input
                type="text"
                value={stickUserName}
                onChange={(e) => setStickUserName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#e0d9c8] dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#1b2028] dark:text-slate-200 mb-1.5">
                Nomor / kode tongkat
              </label>
              <input
                type="text"
                value={stickCode}
                onChange={(e) => setStickCode(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#e0d9c8] dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-sm text-[#1b2028] dark:text-white focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-[#e7dec8] dark:bg-[#252c37] text-xs text-[#4e535e] dark:text-slate-300 leading-relaxed">
              Pastikan kode sesuai label pada tongkat. Perubahan kode akan
              mengalihkan perangkat yang dipantau.
            </div>
          </div>

          <div className="bg-[#f3efe4] dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-5 sm:p-6 space-y-3">
            <div>
              <h2 className="text-base font-bold text-[#1b2028] dark:text-white">
                Mode Akun
              </h2>
              <p className="text-xs text-[#5b616e] dark:text-slate-400 mt-0.5">
                Ganti antara Mode Keluarga (Pemantau) dan Mode Pengguna (TWS).
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setAccountMode("keluarga")}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  accountMode === "keluarga"
                    ? "bg-[#e7dec8] dark:bg-[#252c37] border-[#1b2028] dark:border-[#e7dec8]"
                    : "bg-white dark:bg-[#252c37] border-[#e0d9c8] dark:border-[#343e4d]"
                }`}
              >
                <p className="text-xs font-extrabold text-[#1b2028] dark:text-white">
                  Mode Keluarga
                </p>
                <p className="text-[11px] text-[#5b616e] dark:text-slate-400 mt-0.5">
                  Pemantau peta &amp; SOS
                </p>
              </button>
              <button
                type="button"
                onClick={() => setAccountMode("pengguna")}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  accountMode === "pengguna"
                    ? "bg-black text-white border-black dark:bg-white dark:text-black dark:border-white"
                    : "bg-white dark:bg-[#252c37] border-[#e0d9c8] dark:border-[#343e4d] text-[#1b2028] dark:text-white"
                }`}
              >
                <p className="text-xs font-extrabold">Mode Pengguna</p>
                <p
                  className={`text-[11px] mt-0.5 ${
                    accountMode === "pengguna"
                      ? "text-neutral-300 dark:text-neutral-700"
                      : "text-[#5b616e] dark:text-slate-400"
                  }`}
                >
                  Suara TWS &amp; saku
                </p>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="px-5 h-11 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#1d232c] text-xs font-bold text-[#1b2028] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#252c37] transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 h-11 rounded-xl bg-[#1b2028] hover:bg-[#11151b] dark:bg-[#e7dec8] dark:hover:bg-[#dcd1b6] text-white dark:text-[#1b2028] text-xs font-bold transition-colors cursor-pointer"
            >
              Simpan perubahan
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
