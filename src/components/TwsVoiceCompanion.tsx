"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import type { Coords, EdgeAiPrediction } from "@/types/pandu";

interface TwsVoiceCompanionProps {
  variant?: "compact" | "accessible";
  stickCode: string;
  stickUserName: string;
  isOnline: boolean;
  coords: Coords;
  gpsActive: boolean;
  battery: number | null;
  jarakCm: number | null;
  fotoUrl: string | null;
  objekSekitar: string;
  addressFull?: string | null;
  destinationText: string | null;
  edgeAi: EdgeAiPrediction;
  aksiTombol?: string;
  aksiTs?: number;
  firebaseUrl: string;
  onTriggerSos?: () => void;
  onRouteAssigned?: (placeName: string) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: {
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export default function TwsVoiceCompanion({
  variant = "compact",
  stickCode,
  stickUserName,
  isOnline,
  coords,
  gpsActive,
  battery,
  jarakCm,
  fotoUrl,
  objekSekitar,
  addressFull = null,
  destinationText,
  edgeAi,
  aksiTombol,
  aksiTs,
  firebaseUrl,
  onTriggerSos,
  onRouteAssigned,
}: TwsVoiceCompanionProps) {
  const [twsActive, setTwsActive] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [listening, setListening] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [lastSpeechText, setLastSpeechText] = useState(
    "Mode Suara TWS siap. Tekan tombol di bawah atau tahan tombol tongkat."
  );

  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const lastHandledAksiTsRef = useRef<number>(0);

  const speak = useCallback((text: string, onDone?: () => void) => {
    setLastSpeechText(text);
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      onDone?.();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "id-ID";
      utter.rate = 1.0;
      utter.pitch = 1.0;
      if (onDone) {
        utter.onend = () => onDone();
      }
      window.speechSynthesis.speak(utter);
    } catch {
      onDone?.();
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    setWakeLockActive(false);
    if (sentinel) {
      try {
        await sentinel.release();
      } catch {
        // ignore
      }
    }
  }, []);

  const stopAllVoiceAndWakeLock = useCallback(
    async (announce = true) => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      setTwsActive(false);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      await releaseWakeLock();
      if (announce) {
        speak("Suara Pandu dimatikan. Layar boleh dikunci.");
      }
    },
    [releaseWakeLock, speak]
  );

  const activateTwsMode = useCallback(async () => {
    setTwsActive(true);
    if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
      try {
        const nav = navigator as unknown as {
          wakeLock: {
            request: (type: "screen") => Promise<{
              release: () => Promise<void>;
              addEventListener?: (ev: string, fn: () => void) => void;
            }>;
          };
        };
        const sentinel = await nav.wakeLock.request("screen");
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener?.("release", () => {
          setWakeLockActive(false);
        });
      } catch {
        setWakeLockActive(false);
      }
    }
    speak(
      `Mode suara TWS aktif untuk ${stickUserName}. Layar saku dijaga tetap aktif. Ucapkan Pandu berhenti untuk mematikan.`
    );
  }, [speak, stickUserName]);

  const handleVisionCheck = useCallback(async () => {
    if (!fotoUrl) {
      speak(
        "Foto kamera tongkat belum tersedia. Pastikan ESP32-CAM sudah terhubung."
      );
      return;
    }

    setAiBusy(true);
    try {
      const res = await fetch("/api/pandu-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "vision",
          foto: fotoUrl,
          telemetry: {
            stickCode,
            stickUserName,
            jarakCm,
            objekSekitar,
            edgeAiLabel: edgeAi.label,
          },
        }),
      });
      const data = (await res.json()) as { text?: string; error?: string };
      speak(data.text || data.error || "Gagal mengenali objek di depan.");
    } catch {
      speak("Gagal menghubungi Pandu AI. Periksa koneksi internet.");
    } finally {
      setAiBusy(false);
    }
  }, [
    fotoUrl,
    stickCode,
    stickUserName,
    jarakCm,
    objekSekitar,
    edgeAi.label,
    speak,
  ]);

  const processVoiceCommand = useCallback(
    async (transcript: string) => {
      const lower = transcript.trim().toLowerCase();
      if (!lower) return;

      if (
        lower.includes("pandu berhenti") ||
        lower.includes("matikan suara") ||
        lower.includes("stop pandu")
      ) {
        await stopAllVoiceAndWakeLock(true);
        return;
      }

      if (
        lower.includes("lihat depan") ||
        lower.includes("ada apa") ||
        lower.includes("kamera") ||
        lower.includes("objek")
      ) {
        await handleVisionCheck();
        return;
      }

      if (
        lower.includes("tolong") ||
        lower.includes("darurat") ||
        lower.includes("sos")
      ) {
        onTriggerSos?.();
        speak("Sinyal darurat SOS telah dikirim ke keluarga.");
        return;
      }

      // Pastikan pertanyaan lokasi saat ini tidak nyasar ke perintah rute
      const isAskingCurrentLocation =
        lower.includes("di mana") ||
        lower.includes("dimana") ||
        lower.includes("lokasi saya") ||
        lower.includes("lokasi sekarang") ||
        lower.includes("posisi saya") ||
        lower.includes("posisi sekarang") ||
        lower.includes("alamat sekarang");

      // Cek perintah rute pejalan kaki — wajib GPS tongkat terhubung terlebih dahulu
      const routeMatch = lower.match(
        /(?:rute ke|arah ke|pergi ke|tujuan ke|antar ke|ke)\s+(.+)/i
      );
      if (
        !isAskingCurrentLocation &&
        routeMatch &&
        routeMatch[1] &&
        lower.includes("ke ")
      ) {
        if (!isOnline || !gpsActive) {
          speak(
            "Sinyal GPS tongkat belum terhubung. Rute perjalanan tidak dapat dibuat sebelum lokasi GPS terdeteksi."
          );
          return;
        }

        const destName = routeMatch[1].trim();
        setAiBusy(true);
        try {
          const res = await fetch("/api/pandu-ai", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "route",
              destination: destName,
              coords,
            }),
          });
          const data = (await res.json()) as {
            found?: boolean;
            placeName?: string;
            destCoords?: Coords;
            distanceM?: number;
            text?: string;
          };
          if (data.found && data.placeName && data.destCoords) {
            onRouteAssigned?.(data.placeName);
            fetch(firebaseUrl, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                tujuan: data.placeName,
                tujuan_lat: data.destCoords.lat,
                tujuan_lng: data.destCoords.lng,
                jarak_tujuan_m: data.distanceM || 0,
              }),
            }).catch(() => { });
          }
          speak(data.text || "Rute belum tersedia.");
        } catch {
          speak("Gagal mencari rute pejalan kaki.");
        } finally {
          setAiBusy(false);
        }
        return;
      }

      // Tanya jawab umum & cek lokasi saat ini lewat Pandu AI
      setAiBusy(true);
      try {
        const res = await fetch("/api/pandu-ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "chat",
            query: transcript,
            coords: isOnline && gpsActive ? coords : undefined,
            telemetry: {
              stickCode,
              stickUserName,
              isOnline,
              gpsActive,
              address: isOnline && gpsActive ? addressFull : null,
              battery,
              jarakCm,
              objekSekitar,
              edgeAiLabel: edgeAi.label,
              tujuan: destinationText,
            },
          }),
        });
        const data = (await res.json()) as { text?: string };
        speak(data.text || "Pandu siap membantu.");
      } catch {
        speak("Gagal menghubungi Pandu AI.");
      } finally {
        setAiBusy(false);
      }
    },
    [
      stopAllVoiceAndWakeLock,
      handleVisionCheck,
      onTriggerSos,
      speak,
      isOnline,
      gpsActive,
      coords,
      addressFull,
      onRouteAssigned,
      firebaseUrl,
      stickCode,
      stickUserName,
      battery,
      jarakCm,
      objekSekitar,
      edgeAi.label,
      destinationText,
    ]
  );

  const startMicListening = useCallback(() => {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      speak("Browser ini belum mendukung mikrofon suara.");
      return;
    }

    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }

    const rec = new Rec();
    rec.lang = "id-ID";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript || "";
      setListening(false);
      if (spoken) {
        processVoiceCommand(spoken);
      }
    };
    rec.onerror = () => {
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
    };
    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }, [processVoiceCommand, speak]);

  // Listen for physical stick button D32 triggers from Firebase (`aksi_tombol` + `aksi_ts`)
  useEffect(() => {
    if (!aksiTombol || !aksiTs) return;
    if (aksiTs <= lastHandledAksiTsRef.current) return;
    lastHandledAksiTsRef.current = aksiTs;

    if (aksiTombol === "HOLD_VOICE_AI") {
      speak("Silakan bicara", () => {
        startMicListening();
      });
    } else if (aksiTombol === "SCAN_2X_FOTO") {
      handleVisionCheck();
    } else if (aksiTombol === "SOS") {
      onTriggerSos?.();
      speak("Tombol darurat SOS aktif. Keluarga telah dihubungi.");
    }
  }, [
    aksiTombol,
    aksiTs,
    speak,
    startMicListening,
    handleVisionCheck,
    onTriggerSos,
  ]);

  // Cleanup wake lock & speech on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      wakeLockRef.current?.release().catch(() => { });
    };
  }, []);

  if (variant === "accessible") {
    return (
      <section
        aria-label="Kontrol Suara Pandu TWS"
        className="w-full space-y-4"
      >
        {/* Status Banner */}
        <div className="rounded-3xl border-2 border-black dark:border-white bg-white dark:bg-black p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider text-black dark:text-white">
              Mode Pengguna · TWS
            </span>
            <span className="px-3 py-1 rounded-full text-xs font-bold border border-black dark:border-white text-black dark:text-white">
              {wakeLockActive
                ? "Layar Saku Aktif"
                : isOnline
                  ? "Tongkat Terhubung"
                  : "Menunggu Tongkat"}
            </span>
          </div>
          <p
            aria-live="polite"
            className="text-base font-bold leading-snug text-black dark:text-white"
          >
            {aiBusy ? "Pandu AI sedang memproses..." : lastSpeechText}
          </p>
        </div>

        {/* Extra-Large High-Contrast Action Buttons */}
        <div className="grid grid-cols-1 gap-3">
          <button
            type="button"
            onClick={() =>
              twsActive ? stopAllVoiceAndWakeLock(true) : activateTwsMode()
            }
            className={`w-full min-h-[72px] px-5 py-4 rounded-2xl border-2 border-black dark:border-white font-extrabold text-base flex items-center justify-between gap-3 transition-colors cursor-pointer ${twsActive
                ? "bg-black text-white dark:bg-white dark:text-black"
                : "bg-white text-black dark:bg-black dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900"
              }`}
          >
            <span className="flex items-center gap-3 text-left">
              <i className="fas fa-headphones text-xl shrink-0" />
              <span>
                {twsActive
                  ? "Matikan Mode Suara TWS (Buka Kunci Layar)"
                  : "Aktifkan Mode Suara TWS (Kunci Layar Saku)"}
              </span>
            </span>
            <i
              className={`fas ${twsActive ? "fa-stop-circle" : "fa-play-circle"} text-xl shrink-0`}
            />
          </button>

          <button
            type="button"
            onClick={() => {
              speak("Silakan bicara", () => {
                startMicListening();
              });
            }}
            disabled={aiBusy}
            className={`w-full min-h-[72px] px-5 py-4 rounded-2xl border-2 border-black dark:border-white font-extrabold text-base flex items-center justify-between gap-3 transition-colors cursor-pointer ${listening
                ? "bg-black text-white dark:bg-white dark:text-black"
                : "bg-black text-white dark:bg-white dark:text-black hover:opacity-90"
              }`}
          >
            <span className="flex items-center gap-3 text-left">
              <i
                className={`fas ${listening ? "fa-waveform-lines fa-pulse" : "fa-microphone"} text-xl shrink-0`}
              />
              <span>
                {listening
                  ? "Mendengarkan Suara Anda..."
                  : "Bicara ke Pandu AI (Mic TWS)"}
              </span>
            </span>
            <span className="text-xs font-bold uppercase tracking-wider shrink-0">
              {listening ? "Aktif" : "id-ID"}
            </span>
          </button>

          <button
            type="button"
            onClick={handleVisionCheck}
            disabled={aiBusy}
            className="w-full min-h-[72px] px-5 py-4 rounded-2xl border-2 border-black dark:border-white bg-white text-black dark:bg-black dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900 font-extrabold text-base flex items-center justify-between gap-3 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 text-left">
              <i className="fas fa-camera text-xl shrink-0" />
              <span>Kenali Objek Depan (Kamera)</span>
            </span>
            <i className="fas fa-eye text-lg shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => {
              onTriggerSos?.();
              speak("Sinyal darurat SOS telah dikirim ke keluarga.");
            }}
            className="w-full min-h-[72px] px-5 py-4 rounded-2xl border-2 border-black dark:border-white bg-black text-white dark:bg-white dark:text-black font-extrabold text-base flex items-center justify-between gap-3 cursor-pointer"
          >
            <span className="flex items-center gap-3 text-left">
              <i className="fas fa-triangle-exclamation text-xl shrink-0" />
              <span>Kirim SOS</span>
            </span>
            <span className="text-xs font-extrabold uppercase tracking-wider shrink-0">
              DARURAT
            </span>
          </button>
        </div>
      </section>
    );
  }

  // Compact variant for Mode Keluarga testing
  return (
    <div className="rounded-2xl bg-[#f3efe4] dark:bg-zinc-800/80 border border-[#e8e2d2] dark:border-zinc-700/60 p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <i className="fas fa-headphones text-xs text-[#1b2028] dark:text-[#e7dec8]" />
          <span className="text-xs font-extrabold text-[#1b2028] dark:text-white">
            Uji Suara TWS &amp; Pandu AI
          </span>
        </div>
        <span className="text-[10px] font-bold text-[#5b616e] dark:text-zinc-400">
          {wakeLockActive ? "Wake Lock ON" : twsActive ? "TWS ON" : "Standby"}
        </span>
      </div>

      <p className="text-[11px] text-[#4e535e] dark:text-zinc-300 leading-snug line-clamp-2">
        {aiBusy ? "Memproses..." : lastSpeechText}
      </p>

      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() =>
            twsActive ? stopAllVoiceAndWakeLock(true) : activateTwsMode()
          }
          className="h-8 rounded-xl bg-[#1b2028] dark:bg-[#e7dec8] text-white dark:text-[#1b2028] text-[10px] font-bold cursor-pointer"
        >
          {twsActive ? "Stop TWS" : "Aktifkan TWS"}
        </button>
        <button
          type="button"
          onClick={startMicListening}
          className="h-8 rounded-xl bg-white dark:bg-zinc-900 border border-[#e0d9c8] dark:border-zinc-700 text-[#1b2028] dark:text-white text-[10px] font-bold cursor-pointer"
        >
          {listening ? "Dengar..." : "Mic AI"}
        </button>
        <button
          type="button"
          onClick={handleVisionCheck}
          className="h-8 rounded-xl bg-white dark:bg-zinc-900 border border-[#e0d9c8] dark:border-zinc-700 text-[#1b2028] dark:text-white text-[10px] font-bold cursor-pointer"
        >
          Scan Vision
        </button>
      </div>
    </div>
  );
}