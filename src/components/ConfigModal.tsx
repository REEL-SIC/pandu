"use client";

import { useState, useEffect } from "react";
import type { MapProvider } from "@/types/teman-jalan";

interface ConfigModalProps {
  open: boolean;
  onClose: () => void;
  firebaseUrl: string;
  mapProvider: MapProvider;
  mapApiKey: string;
  customTileUrl: string;
  onSave: (settings: {
    firebaseUrl: string;
    mapProvider: MapProvider;
    mapApiKey: string;
    customTileUrl: string;
  }) => Promise<{ ok: boolean; message: string; type: "success" | "error" | "info" }>;
  onReset: () => void;
}

export default function ConfigModal({
  open,
  onClose,
  firebaseUrl,
  mapProvider,
  mapApiKey,
  customTileUrl,
  onSave,
  onReset,
}: ConfigModalProps) {
  const [fbInput, setFbInput] = useState(firebaseUrl);
  const [provider, setProvider] = useState<MapProvider>(mapProvider);
  const [apiKey, setApiKey] = useState(mapApiKey);
  const [customUrl, setCustomUrl] = useState(customTileUrl);
  const [status, setStatus] = useState<{
    type: "success" | "error" | "info";
    msg: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setFbInput(firebaseUrl);
      setProvider(mapProvider);
      setApiKey(mapApiKey);
      setCustomUrl(customTileUrl);
      setStatus(null);
    }
  }, [open, firebaseUrl, mapProvider, mapApiKey, customTileUrl]);

  if (!open) return null;

  const needsKey =
    provider === "mapbox" || provider === "stadia" || provider === "custom";

  const handleSave = async () => {
    setSaving(true);
    setStatus({ type: "info", msg: "Menguji koneksi ke Firebase..." });
    const res = await onSave({
      firebaseUrl: fbInput,
      mapProvider: provider,
      mapApiKey: apiKey,
      customTileUrl: customUrl,
    });
    setSaving(false);
    setStatus({ type: res.type, msg: res.message });
    if (res.ok) {
      setTimeout(() => {
        onClose();
      }, 1300);
    }
  };

  const handleReset = () => {
    onReset();
    setFbInput("");
    setProvider("carto");
    setApiKey("");
    setCustomUrl("");
    setStatus({ type: "info", msg: "Pengaturan direset ke default" });
  };

  const statusClasses = {
    success:
      "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300",
    error: "bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300",
    info: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300",
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 sticky top-0 bg-white dark:bg-slate-900 z-10">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-900 dark:text-brand-400 flex items-center justify-center">
              <i className="fas fa-sliders text-sm" />
            </div>
            <h3 className="font-bold text-base text-slate-900 dark:text-white">
              Pengaturan Sistem
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-lg"
          >
            <i className="fas fa-xmark" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* 1. Firebase Realtime Database URL */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
              <i className="fas fa-database text-orange-500 mr-1" /> URL Firebase
              Realtime Database
            </label>
            <input
              type="url"
              value={fbInput}
              onChange={(e) => setFbInput(e.target.value)}
              placeholder="https://project-id-default-rtdb.asia-southeast1.firebasedatabase.app"
              className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-900 transition"
            />
            <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
              Cukup paste URL database Firebase Anda. Sistem otomatis melengkapi
              dengan{" "}
              <code className="bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded text-slate-600 dark:text-slate-400 font-bold">
                /tongkat.json
              </code>
              .
            </p>
          </div>

          {/* 2. Leaflet Map & API Key Settings */}
          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  <i className="fas fa-map-location-dot text-brand-500 mr-1" />{" "}
                  Peta: Leaflet.js + OpenStreetMap
                </label>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    needsKey
                      ? "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400"
                      : "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400"
                  }`}
                >
                  {needsKey ? "Perlu API Key" : "Aktif • Tanpa API Key"}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mb-2">
                Peta sudah terkonfigurasi otomatis menggunakan{" "}
                <b>Leaflet.js + OpenStreetMap</b> (gratis tanpa API key). API
                key hanya diperlukan jika memilih Mapbox atau Stadia.
              </p>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Penyedia Layer Peta
              </label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as MapProvider)}
                className="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                <option value="osm">
                  OpenStreetMap Standard (Gratis / Tanpa API Key)
                </option>
                <option value="carto">
                  Carto Voyager / Dark Matter (Gaya Lembut Sesuai UI)
                </option>
                <option value="mapbox">
                  Mapbox Streets (Memerlukan API Key / Token)
                </option>
                <option value="stadia">
                  Stadia Maps (Memerlukan API Key)
                </option>
                <option value="custom">URL Tile Template Kustom</option>
              </select>
            </div>

            {needsKey && (
              <div>
                <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Map API Key / Access Token
                </label>
                <input
                  type="text"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Masukkan API key peta Anda (opsional)"
                  className="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-900"
                />
              </div>
            )}

            {provider === "custom" && (
              <div>
                <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Custom Tile URL Template
                </label>
                <input
                  type="text"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="https://{s}.tile.example.com/{z}/{x}/{y}.png?api_key={key}"
                  className="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-200"
                />
              </div>
            )}
          </div>

          {/* Status Feedback */}
          {status && (
            <div
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${statusClasses[status.type]}`}
            >
              {status.msg}
            </div>
          )}

          <div className="flex gap-2.5 pt-2">
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex-1 py-3 rounded-2xl bg-brand-900 hover:bg-brand-950 dark:bg-brand-700 dark:hover:bg-brand-800 text-white font-bold text-sm transition shadow disabled:opacity-60"
            >
              {saving ? "Menghubungkan..." : "Simpan & Terapkan"}
            </button>
            <button
              onClick={handleReset}
              className="px-4 py-3 rounded-2xl bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 hover:bg-red-100 font-bold text-sm transition"
              title="Reset"
            >
              <i className="fas fa-trash" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
