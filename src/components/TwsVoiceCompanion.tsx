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

interface RouteRecommendation {
  rank: number;
  placeName: string;
  address: string;
  destCoords: Coords;
  distanceM: number;
  distLabel: string;
  durationMin: number;
  durationLabel: string;
  steps: number;
  firstStepText: string;
}

type FavoriteCategory = "Rumah" | "Taman" | "Mall" | "Masjid" | "Lainnya";

interface FavoritePlace {
  id: string;
  name: string;
  category: FavoriteCategory;
  address: string;
  coords: Coords;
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

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getCategoryIcon(cat: FavoriteCategory): string {
  switch (cat) {
    case "Rumah":
      return "fa-house";
    case "Taman":
      return "fa-tree";
    case "Mall":
      return "fa-bag-shopping";
    case "Masjid":
      return "fa-mosque";
    default:
      return "fa-star";
  }
}

function parseChoiceIndex(lower: string): number | null {
  const map: Array<[RegExp, number]> = [
    [/\b(pilih(?:an)?\s+)?(nomor\s+)?(1|satu|pertama)\b/i, 0],
    [/\b(pilih(?:an)?\s+)?(nomor\s+)?(2|dua|kedua)\b/i, 1],
    [/\b(pilih(?:an)?\s+)?(nomor\s+)?(3|tiga|ketiga)\b/i, 2],
    [/\b(pilih(?:an)?\s+)?(nomor\s+)?(4|empat|keempat)\b/i, 3],
  ];
  for (const [regex, idx] of map) {
    if (regex.test(lower)) return idx;
  }
  return null;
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
  const isAccessible = variant === "accessible";

  // Di Mode Pengguna (WeWALK/TalkBack), sistem langsung aktif otomatis sejak dibuka
  const [twsActive, setTwsActive] = useState(isAccessible);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [listening, setListening] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [focusedToolId, setFocusedToolId] = useState<string | null>(null);
  const [lastSpeechText, setLastSpeechText] = useState(
    isAccessible
      ? "Pandu TalkBack aktif. Sentuh tombol sekali untuk mendengar namanya, ketuk lagi untuk membuka, atau langsung bicara lewat TWS."
      : "Asisten suara Pandu siap."
  );

  // Rekomendasi rute (terdekat -> terjauh)
  const [recommendations, setRecommendations] = useState<RouteRecommendation[]>(
    []
  );

  // Favorite Places
  const [favorites, setFavorites] = useState<FavoritePlace[]>([]);
  const [favOpen, setFavOpen] = useState(false);
  const [favNameInput, setFavNameInput] = useState("");
  const [favCategoryInput, setFavCategoryInput] =
    useState<FavoriteCategory>("Rumah");

  // Refs untuk menjaga loop always-on TalkBack tetap stabil
  const twsActiveRef = useRef(isAccessible);
  const isSpeakingRef = useRef(false);
  const aiBusyRef = useRef(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastHandledAksiTsRef = useRef<number>(0);
  const startMicRef = useRef<() => void>(() => { });
  const recommendationsRef = useRef<RouteRecommendation[]>([]);
  const favoritesRef = useRef<FavoritePlace[]>([]);

  useEffect(() => {
    recommendationsRef.current = recommendations;
  }, [recommendations]);

  useEffect(() => {
    favoritesRef.current = favorites;
  }, [favorites]);

  // URL Firebase & key localStorage untuk Favorite Places
  const favStorageKey = `pandu_favorite_places_${stickCode.toUpperCase()}`;
  const favFirebaseUrl = firebaseUrl.replace(
    /\/tongkat\/[^/]+\.json.*$/,
    `/favorite_places/${encodeURIComponent(stickCode.toUpperCase())}.json`
  );

  // Muat Favorite Places dari localStorage & sinkronkan dengan Firebase
  useEffect(() => {
    let active = true;
    try {
      const localRaw = localStorage.getItem(favStorageKey);
      if (localRaw) {
        const parsed = JSON.parse(localRaw) as FavoritePlace[];
        if (Array.isArray(parsed)) setFavorites(parsed);
      }
    } catch {
      // ignore
    }

    fetch(favFirebaseUrl, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: FavoritePlace[] | Record<string, FavoritePlace> | null) => {
        if (!active || !data) return;
        const list = Array.isArray(data)
          ? data.filter(Boolean)
          : Object.values(data).filter(Boolean);
        if (list.length > 0) {
          setFavorites(list);
          try {
            localStorage.setItem(favStorageKey, JSON.stringify(list));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {
        // ignore jika offline
      });

    return () => {
      active = false;
    };
  }, [favStorageKey, favFirebaseUrl]);

  const persistFavorites = useCallback(
    (nextList: FavoritePlace[]) => {
      setFavorites(nextList);
      try {
        localStorage.setItem(favStorageKey, JSON.stringify(nextList));
      } catch {
        // ignore
      }
      fetch(favFirebaseUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextList),
      }).catch(() => {
        // ignore
      });
    },
    [favStorageKey, favFirebaseUrl]
  );

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const requestWakeLock = useCallback(async () => {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    if (wakeLockRef.current) return;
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
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
    } catch {
      setWakeLockActive(false);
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

  // Speak dengan auto-resume mic agar TalkBack + Mic TWS terus menyala
  const speak = useCallback(
    (
      text: string,
      options?: { onDone?: () => void; stopAfter?: boolean }
    ) => {
      setLastSpeechText(text);
      clearRestartTimer();

      // Jeda mic saat Pandu bicara agar suara sendiri tidak masuk ke mikrofon
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);

      const finishSpeech = () => {
        isSpeakingRef.current = false;
        if (options?.onDone) {
          options.onDone();
          return;
        }
        if (
          !options?.stopAfter &&
          twsActiveRef.current &&
          !aiBusyRef.current
        ) {
          clearRestartTimer();
          restartTimerRef.current = setTimeout(() => {
            if (
              twsActiveRef.current &&
              !isSpeakingRef.current &&
              !aiBusyRef.current
            ) {
              startMicRef.current();
            }
          }, 350);
        }
      };

      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        finishSpeech();
        return;
      }

      try {
        window.speechSynthesis.cancel();
        isSpeakingRef.current = true;
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = "id-ID";
        utter.rate = 1.02;
        utter.pitch = 1.0;

        let finished = false;
        const safeFinish = () => {
          if (finished) return;
          finished = true;
          finishSpeech();
        };

        utter.onend = safeFinish;
        utter.onerror = safeFinish;
        window.speechSynthesis.speak(utter);
      } catch {
        finishSpeech();
      }
    },
    [clearRestartTimer]
  );

  const stopAllVoiceAndWakeLock = useCallback(
    async (announce = true) => {
      twsActiveRef.current = false;
      setTwsActive(false);
      clearRestartTimer();
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      await releaseWakeLock();
      if (announce) {
        speak(
          "Suara Pandu dihentikan. Ketuk tombol Bicara ke Pandu AI jika ingin mengaktifkan kembali.",
          { stopAfter: true }
        );
      }
    },
    [clearRestartTimer, releaseWakeLock, speak]
  );

  // Interaksi TalkBack ala WeWALK:
  // Ketuk 1x -> Fokus & bacakan nama + fungsi tools
  // Ketuk 2x (pada tools yang sama) -> Jalankan aksinya
  const handleTalkbackAction = useCallback(
    (toolId: string, announcement: string, onActivate: () => void) => {
      // Pastikan Wake Lock otomatis aktif saat user menyentuh layar pertama kali
      if (isAccessible && twsActiveRef.current) {
        requestWakeLock();
      }

      if (!isAccessible) {
        onActivate();
        return;
      }

      if (focusedToolId !== toolId) {
        setFocusedToolId(toolId);
        speak(announcement);
        return;
      }

      onActivate();
    },
    [isAccessible, focusedToolId, requestWakeLock, speak]
  );

  // Fitur "Lokasi Saya Sekarang" ala WeWALK ("Where Am I?")
  const handleCheckCurrentLocation = useCallback(() => {
    if (!isOnline) {
      speak(
        "Tongkat belum terhubung, jadi lokasi Anda saat ini belum dapat diketahui."
      );
      return;
    }
    if (!gpsActive) {
      speak(
        "Tongkat sudah terhubung, tetapi sinyal GPS belum terdeteksi. Tunggu sebentar di area terbuka."
      );
      return;
    }
    const loc =
      addressFull ||
      `koordinat ${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`;
    speak(`Lokasi Anda saat ini berada di ${loc}.`);
  }, [isOnline, gpsActive, addressFull, coords, speak]);

  // Pilih salah satu rekomendasi rute dan kirim ke Firebase
  const selectRecommendation = useCallback(
    (rec: RouteRecommendation) => {
      onRouteAssigned?.(rec.placeName);
      fetch(firebaseUrl, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tujuan: rec.placeName,
          tujuan_lat: rec.destCoords.lat,
          tujuan_lng: rec.destCoords.lng,
          jarak_tujuan_m: rec.distanceM,
        }),
      }).catch(() => { });

      speak(
        `Tujuan dipilih: ${rec.placeName}. Jarak ${rec.distLabel}, perkiraan ${rec.durationLabel} atau sekitar ${rec.steps} langkah. ${rec.firstStepText}`
      );
    },
    [firebaseUrl, onRouteAssigned, speak]
  );

  // Simpan tempat favorit
  const saveFavoritePlace = useCallback(
    (
      name: string,
      category: FavoriteCategory,
      targetCoords: Coords,
      address: string
    ) => {
      const cleanName = name.trim();
      if (!cleanName) return;

      const existingIdx = favoritesRef.current.findIndex(
        (f) => f.name.toLowerCase() === cleanName.toLowerCase()
      );
      const item: FavoritePlace = {
        id:
          existingIdx >= 0
            ? favoritesRef.current[existingIdx].id
            : `fav-${Date.now()}`,
        name: cleanName,
        category,
        address:
          address ||
          `${targetCoords.lat.toFixed(5)}, ${targetCoords.lng.toFixed(5)}`,
        coords: targetCoords,
      };

      const nextList =
        existingIdx >= 0
          ? favoritesRef.current.map((f, i) => (i === existingIdx ? item : f))
          : [item, ...favoritesRef.current];

      persistFavorites(nextList);
      speak(`Lokasi ${cleanName} berhasil disimpan ke tempat favorit.`);
    },
    [persistFavorites, speak]
  );

  const deleteFavoritePlace = useCallback(
    (id: string) => {
      const target = favoritesRef.current.find((f) => f.id === id);
      const nextList = favoritesRef.current.filter((f) => f.id !== id);
      persistFavorites(nextList);
      if (target) {
        speak(`Tempat favorit ${target.name} dihapus.`);
      }
    },
    [persistFavorites, speak]
  );

  // Minta rute ke Favorite Place atau pencarian lokasi baru
  const requestRoute = useCallback(
    async (destQuery: string, directFav?: FavoritePlace) => {
      if (!isOnline || !gpsActive) {
        speak(
          "Tongkat atau sinyal GPS belum terhubung. Rute perjalanan tidak dapat dibuat sebelum lokasi GPS terdeteksi."
        );
        return;
      }

      aiBusyRef.current = true;
      setAiBusy(true);
      try {
        const res = await fetch("/api/pandu-ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "route",
            destination: directFav ? directFav.name : destQuery,
            destCoords: directFav ? directFav.coords : undefined,
            coords,
          }),
        });
        const data = (await res.json()) as {
          found?: boolean;
          recommendations?: RouteRecommendation[];
          placeName?: string;
          destCoords?: Coords;
          distanceM?: number;
          text?: string;
        };

        const recs = Array.isArray(data.recommendations)
          ? data.recommendations
          : [];
        setRecommendations(recs);

        if (data.found && recs.length === 1) {
          const only = recs[0];
          onRouteAssigned?.(only.placeName);
          fetch(firebaseUrl, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tujuan: only.placeName,
              tujuan_lat: only.destCoords.lat,
              tujuan_lng: only.destCoords.lng,
              jarak_tujuan_m: only.distanceM,
            }),
          }).catch(() => { });
        }

        speak(data.text || "Rute belum tersedia.");
      } catch {
        speak("Gagal mencari rute pejalan kaki. Periksa koneksi internet.");
      } finally {
        aiBusyRef.current = false;
        setAiBusy(false);
      }
    },
    [isOnline, gpsActive, coords, firebaseUrl, onRouteAssigned, speak]
  );

  const handleVisionCheck = useCallback(async () => {
    if (!fotoUrl) {
      speak(
        "Foto kamera tongkat belum tersedia. Pastikan ESP32-CAM sudah terhubung."
      );
      return;
    }

    aiBusyRef.current = true;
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
      aiBusyRef.current = false;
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

      // 1. Perintah berhenti (mematikan loop Always-On)
      if (
        lower.includes("pandu berhenti") ||
        lower.includes("matikan suara") ||
        lower.includes("stop pandu") ||
        lower.includes("berhenti pandu")
      ) {
        await stopAllVoiceAndWakeLock(true);
        return;
      }

      // 2. Pilih nomor rekomendasi rute jika daftar rekomendasi sedang tampil
      if (recommendationsRef.current.length > 1) {
        const choiceIdx = parseChoiceIndex(lower);
        if (
          choiceIdx !== null &&
          (lower.includes("pilih") ||
            lower.includes("nomor") ||
            lower.includes("pertama") ||
            lower.includes("kedua") ||
            lower.includes("ketiga") ||
            lower.includes("keempat"))
        ) {
          const chosen = recommendationsRef.current[choiceIdx];
          if (chosen) {
            selectRecommendation(chosen);
            return;
          }
        }
      }

      // 3. Simpan lokasi saat ini ke Favorite Places via suara
      const saveFavMatch = lower.match(
        /(?:simpan lokasi(?: ini)?|simpan tempat(?: ini)?|tandai lokasi(?: ini)?)\s+(?:sebagai|jadi|dengan nama)?\s*(.+)/i
      );
      if (saveFavMatch && saveFavMatch[1]) {
        if (!isOnline || !gpsActive) {
          speak(
            "Tongkat belum terhubung atau GPS belum aktif, jadi lokasi saat ini belum bisa disimpan."
          );
          return;
        }
        const rawName = saveFavMatch[1].trim();
        const cat: FavoriteCategory = rawName.includes("rumah")
          ? "Rumah"
          : rawName.includes("taman")
            ? "Taman"
            : rawName.includes("mall") || rawName.includes("mal")
              ? "Mall"
              : rawName.includes("masjid")
                ? "Masjid"
                : "Lainnya";
        const formattedName =
          rawName.charAt(0).toUpperCase() + rawName.slice(1);
        saveFavoritePlace(
          formattedName,
          cat,
          coords,
          addressFull || `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`
        );
        return;
      }

      // 4. Sebutkan daftar Favorite Places
      if (
        lower.includes("tempat favorit") ||
        lower.includes("lokasi favorit") ||
        lower.includes("daftar favorit") ||
        lower.includes("buka favorit")
      ) {
        setFavOpen(true);
        if (favoritesRef.current.length === 0) {
          speak(
            "Belum ada tempat favorit yang tersimpan. Anda bisa menyimpan lokasi dengan mengucapkan simpan lokasi ini sebagai rumah."
          );
        } else {
          const names = favoritesRef.current.map((f) => f.name).join(", ");
          speak(
            `Tempat favorit tersimpan: ${names}. Sebutkan pergi ke nama tempat tersebut untuk memulai rute.`
          );
        }
        return;
      }

      // 5. Pengenalan objek kamera
      if (
        lower.includes("lihat depan") ||
        lower.includes("ada apa") ||
        lower.includes("kamera") ||
        lower.includes("objek")
      ) {
        await handleVisionCheck();
        return;
      }

      // 6. Darurat SOS
      if (
        lower.includes("tolong") ||
        lower.includes("darurat") ||
        lower.includes("sos")
      ) {
        onTriggerSos?.();
        speak("Sinyal darurat SOS telah dikirim ke keluarga.");
        return;
      }

      // 7. Pastikan pertanyaan lokasi saat ini tidak nyasar ke rute
      const isAskingCurrentLocation =
        lower.includes("di mana") ||
        lower.includes("dimana") ||
        lower.includes("lokasi saya") ||
        lower.includes("lokasi sekarang") ||
        lower.includes("posisi saya") ||
        lower.includes("posisi sekarang") ||
        lower.includes("alamat sekarang");

      // 8. Perintah rute / rekomendasi tempat (umum seperti "masjid" maupun spesifik / favorit)
      const routeMatch = lower.match(
        /(?:rute ke|arah ke|pergi ke|tujuan ke|antar ke|mau ke|ingin ke|carikan|cari|ke)\s+(.+)/i
      );
      if (!isAskingCurrentLocation && routeMatch && routeMatch[1]) {
        const destName = routeMatch[1].trim();
        const matchedFav = favoritesRef.current.find(
          (f) =>
            destName.includes(f.name.toLowerCase()) ||
            f.name.toLowerCase().includes(destName)
        );
        await requestRoute(destName, matchedFav);
        return;
      }

      // 9. Tanya jawab umum & cek lokasi saat ini lewat Pandu AI
      aiBusyRef.current = true;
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
        aiBusyRef.current = false;
        setAiBusy(false);
      }
    },
    [
      stopAllVoiceAndWakeLock,
      selectRecommendation,
      isOnline,
      gpsActive,
      coords,
      addressFull,
      saveFavoritePlace,
      handleVisionCheck,
      onTriggerSos,
      requestRoute,
      speak,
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
    if (isSpeakingRef.current || aiBusyRef.current) return;

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setLastSpeechText("Browser ini belum mendukung mikrofon suara.");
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

    let permissionDenied = false;

    rec.onresult = (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript || "";
      setListening(false);
      if (spoken) {
        processVoiceCommand(spoken);
      }
    };

    rec.onerror = (ev) => {
      setListening(false);
      if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") {
        permissionDenied = true;
        setLastSpeechText(
          "Izinkan akses mikrofon di browser agar Pandu bisa terus mendengarkan lewat TWS."
        );
      }
    };

    rec.onend = () => {
      setListening(false);
      // Always-on loop: selama belum bilang "Pandu berhenti", otomatis dengarkan lagi
      if (
        !permissionDenied &&
        twsActiveRef.current &&
        !isSpeakingRef.current &&
        !aiBusyRef.current
      ) {
        clearRestartTimer();
        restartTimerRef.current = setTimeout(() => {
          if (
            twsActiveRef.current &&
            !isSpeakingRef.current &&
            !aiBusyRef.current
          ) {
            startMicRef.current();
          }
        }, 500);
      }
    };

    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }, [processVoiceCommand, clearRestartTimer]);

  useEffect(() => {
    startMicRef.current = startMicListening;
  }, [startMicListening]);

  // Otomatis aktifkan Wake Lock & Always-On Mic saat Mode Pengguna dibuka (tanpa tombol aktivasi)
  useEffect(() => {
    if (!isAccessible) return;

    twsActiveRef.current = true;
    setTwsActive(true);
    requestWakeLock();

    const t = setTimeout(() => {
      if (twsActiveRef.current && !isSpeakingRef.current && !aiBusyRef.current) {
        startMicRef.current();
      }
    }, 600);

    // Jika browser menunda audio/mic sebelum sentuhan pertama, sentuhan di mana saja langsung membukanya
    const unlockOnFirstGesture = () => {
      if (!twsActiveRef.current) return;
      requestWakeLock();
      if (!isSpeakingRef.current && !aiBusyRef.current) {
        startMicRef.current();
      }
    };

    window.addEventListener("pointerdown", unlockOnFirstGesture, {
      once: true,
    });

    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", unlockOnFirstGesture);
    };
  }, [isAccessible, requestWakeLock]);

  // Jaga Wake Lock tetap menyala saat kembali ke tab browser
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && twsActiveRef.current) {
        requestWakeLock();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, [requestWakeLock]);

  // Listen tombol fisik ESP32 D32 dari Firebase
  useEffect(() => {
    if (!aksiTombol || !aksiTs) return;
    if (aksiTs <= lastHandledAksiTsRef.current) return;
    lastHandledAksiTsRef.current = aksiTs;

    if (aksiTombol === "HOLD_VOICE_AI") {
      twsActiveRef.current = true;
      setTwsActive(true);
      requestWakeLock();
      speak("Silakan bicara");
    } else if (aksiTombol === "SCAN_2X_FOTO") {
      handleVisionCheck();
    } else if (aksiTombol === "SOS") {
      onTriggerSos?.();
      speak("Tombol darurat SOS aktif. Keluarga telah dihubungi.");
    }
  }, [
    aksiTombol,
    aksiTs,
    requestWakeLock,
    speak,
    handleVisionCheck,
    onTriggerSos,
  ]);

  // Cleanup saat komponen ditutup
  useEffect(() => {
    return () => {
      twsActiveRef.current = false;
      clearRestartTimer();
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
  }, [clearRestartTimer]);

  function handleSaveCurrentGpsAsFavorite(e?: React.FormEvent) {
    e?.preventDefault();
    const label = favNameInput.trim() || favCategoryInput;
    if (!isOnline || !gpsActive) {
      speak(
        "Tongkat belum terhubung atau sinyal GPS belum aktif. Tidak dapat menyimpan lokasi GPS saat ini."
      );
      return;
    }
    saveFavoritePlace(
      label,
      favCategoryInput,
      coords,
      addressFull || `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`
    );
    setFavNameInput("");
  }

  function handleTalkActivate() {
    twsActiveRef.current = true;
    setTwsActive(true);
    requestWakeLock();
    speak("Silakan bicara");
  }

  // Helper ring fokus visual untuk TalkBack
  function focusRingClass(toolId: string) {
    return isAccessible && focusedToolId === toolId
      ? "ring-4 ring-offset-2 ring-black dark:ring-white dark:ring-offset-black"
      : "";
  }

  // ================= PANEL REKOMENDASI RUTE =================
  const recommendationBlock =
    recommendations.length > 0 ? (
      <div className="rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-extrabold uppercase tracking-wider text-black dark:text-white">
            Rekomendasi Rute (Terdekat → Terjauh)
          </p>
          <button
            type="button"
            onClick={() =>
              handleTalkbackAction(
                "rec-close",
                "Tombol tutup daftar rekomendasi. Ketuk lagi untuk menutup.",
                () => setRecommendations([])
              )
            }
            className={`text-[11px] font-bold underline text-neutral-600 dark:text-neutral-300 cursor-pointer rounded px-1 ${focusRingClass("rec-close")}`}
          >
            Tutup
          </button>
        </div>

        <div className="space-y-2">
          {recommendations.map((rec) => {
            const pickId = `rec-pick-${rec.rank}`;
            const favId = `rec-fav-${rec.rank}`;
            return (
              <div
                key={`${rec.rank}-${rec.placeName}`}
                className="rounded-xl border border-neutral-300 dark:border-neutral-700 p-3 space-y-2 bg-neutral-50 dark:bg-neutral-900"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-black dark:text-white">
                      {rec.rank}. {rec.placeName}
                    </p>
                    <p className="text-[11px] text-neutral-600 dark:text-neutral-400 truncate">
                      {rec.address}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-black text-white dark:bg-white dark:text-black text-[10px] font-extrabold shrink-0">
                    {rec.distLabel}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-black dark:text-neutral-200">
                  <span>
                    <i className="far fa-clock mr-1" />
                    {rec.durationLabel}
                  </span>
                  <span>·</span>
                  <span>
                    <i className="fas fa-shoe-prints mr-1" />±{rec.steps} langkah
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleTalkbackAction(
                        pickId,
                        `Rekomendasi nomor ${rec.rank}, ${rec.placeName}. Jarak ${rec.distLabel}, waktu tempuh ${rec.durationLabel}, sekitar ${rec.steps} langkah. Ketuk lagi untuk memilih rute ini.`,
                        () => selectRecommendation(rec)
                      )
                    }
                    className={`flex-1 h-9 rounded-lg bg-black text-white dark:bg-white dark:text-black text-[11px] font-bold cursor-pointer ${focusRingClass(pickId)}`}
                  >
                    Pilih Rute Ini
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleTalkbackAction(
                        favId,
                        `Tombol simpan ${rec.placeName} ke Favorite Place. Ketuk lagi untuk menyimpan.`,
                        () =>
                          saveFavoritePlace(
                            rec.placeName,
                            rec.placeName.toLowerCase().includes("masjid")
                              ? "Masjid"
                              : rec.placeName.toLowerCase().includes("taman")
                                ? "Taman"
                                : rec.placeName.toLowerCase().includes("mall")
                                  ? "Mall"
                                  : "Lainnya",
                            rec.destCoords,
                            rec.address
                          )
                      )
                    }
                    className={`px-3 h-9 rounded-lg border border-black dark:border-white text-[11px] font-bold text-black dark:text-white cursor-pointer ${focusRingClass(favId)}`}
                  >
                    <i className="far fa-star mr-1" />
                    Favorit
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    ) : null;

  // ================= TOOLS FAVORITE PLACE =================
  const favoritePlacesBlock = (
    <div
      className={`rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-4 space-y-3 ${focusRingClass("tool-favorite-toggle")}`}
    >
      <button
        type="button"
        onClick={() =>
          handleTalkbackAction(
            "tool-favorite-toggle",
            `Menu Favorite Place. Terdapat ${favorites.length} lokasi favorit tersimpan. Ketuk lagi untuk ${favOpen ? "menutup" : "membuka"} daftar tempat favorit.`,
            () => {
              const nextOpen = !favOpen;
              setFavOpen(nextOpen);
              if (nextOpen) {
                speak(
                  favorites.length > 0
                    ? `Favorite Place dibuka. Ada ${favorites.length} lokasi tersimpan: ${favorites.map((f) => f.name).join(", ")}.`
                    : "Favorite Place dibuka. Belum ada lokasi favorit yang tersimpan."
                );
              } else {
                speak("Favorite Place ditutup.");
              }
            }
          )
        }
        className="w-full min-h-[44px] flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <span className="flex items-center gap-3 text-base font-extrabold text-black dark:text-white">
          <i className="fas fa-star text-lg shrink-0" />
          <span>Favorite Place ({favorites.length})</span>
        </span>
        <i
          className={`fas ${favOpen ? "fa-chevron-up" : "fa-chevron-down"} text-sm text-black dark:text-white`}
        />
      </button>

      {favOpen && (
        <div className="space-y-3 pt-1">
          <form onSubmit={handleSaveCurrentGpsAsFavorite} className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                value={favNameInput}
                onFocus={() => {
                  if (isAccessible) {
                    speak(
                      "Kolom nama tempat favorit. Ketik nama lokasi seperti rumah, taman, atau mall."
                    );
                  }
                }}
                onChange={(e) => setFavNameInput(e.target.value)}
                placeholder="Nama tempat (mis: Rumah, Taman, Mall)"
                className="flex-1 h-10 px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs text-black dark:text-white focus:outline-none"
              />
              <select
                value={favCategoryInput}
                onFocus={() => {
                  if (isAccessible) {
                    speak(
                      `Pilihan kategori tempat favorit. Saat ini terpilih ${favCategoryInput}.`
                    );
                  }
                }}
                onChange={(e) =>
                  setFavCategoryInput(e.target.value as FavoriteCategory)
                }
                className="h-10 px-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-black dark:text-white"
              >
                <option value="Rumah">Rumah</option>
                <option value="Taman">Taman</option>
                <option value="Mall">Mall</option>
                <option value="Masjid">Masjid</option>
                <option value="Lainnya">Lainnya</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() =>
                handleTalkbackAction(
                  "fav-save-gps",
                  "Tombol Simpan Lokasi GPS Saat Ini ke Favorite Place. Ketuk lagi untuk menyimpan posisi Anda sekarang.",
                  () => handleSaveCurrentGpsAsFavorite()
                )
              }
              className={`w-full h-10 rounded-xl bg-black text-white dark:bg-white dark:text-black text-xs font-bold cursor-pointer ${focusRingClass("fav-save-gps")}`}
            >
              <i className="fas fa-location-dot mr-1.5" />
              Simpan Lokasi GPS Saat Ini
            </button>
          </form>

          {favorites.length === 0 ? (
            <p className="text-[11px] text-neutral-600 dark:text-neutral-400 leading-snug">
              Belum ada tempat favorit. Simpan lokasi GPS saat ini, simpan dari
              rekomendasi rute, atau ucapkan &quot;simpan lokasi ini sebagai
              rumah&quot;.
            </p>
          ) : (
            <div className="space-y-2">
              {favorites.map((fav) => {
                const routeBtnId = `fav-route-${fav.id}`;
                const delBtnId = `fav-del-${fav.id}`;
                return (
                  <div
                    key={fav.id}
                    className="rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <i
                        className={`fas ${getCategoryIcon(fav.category)} text-xs text-black dark:text-white mt-1 shrink-0`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-black dark:text-white truncate">
                          {fav.name}
                        </p>
                        <p className="text-[10px] text-neutral-600 dark:text-neutral-400 truncate">
                          {fav.address}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleTalkbackAction(
                            routeBtnId,
                            `Lokasi favorit ${fav.name}, kategori ${fav.category}. Ketuk lagi untuk mulai rute ke ${fav.name}.`,
                            () => requestRoute(fav.name, fav)
                          )
                        }
                        disabled={aiBusy}
                        className={`px-3 h-8 rounded-lg bg-black text-white dark:bg-white dark:text-black text-[11px] font-bold cursor-pointer ${focusRingClass(routeBtnId)}`}
                      >
                        Rute
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleTalkbackAction(
                            delBtnId,
                            `Tombol hapus tempat favorit ${fav.name}. Ketuk lagi untuk menghapus.`,
                            () => deleteFavoritePlace(fav.id)
                          )
                        }
                        aria-label={`Hapus ${fav.name}`}
                        className={`w-8 h-8 rounded-lg border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 text-xs flex items-center justify-center cursor-pointer ${focusRingClass(delBtnId)}`}
                      >
                        <i className="fas fa-xmark" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );

  // ================= MODE PENGGUNA: TAMPILAN TALKBACK ALA WEWALK =================
  if (isAccessible) {
    return (
      <section
        aria-label="Asisten TalkBack Pandu"
        className="w-full space-y-3.5"
      >
        {/* Status Banner TalkBack */}
        <div
          role="button"
          tabIndex={0}
          onClick={() =>
            handleTalkbackAction(
              "status-banner",
              `Status Pandu: ${lastSpeechText}`,
              () => speak(lastSpeechText)
            )
          }
          className={`rounded-3xl border-2 border-black dark:border-white bg-white dark:bg-black p-5 space-y-2 cursor-pointer ${focusRingClass("status-banner")}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider text-black dark:text-white">
              Pandu TalkBack · TWS
            </span>
            <span className="px-3 py-1 rounded-full text-xs font-bold border border-black dark:border-white text-black dark:text-white">
              {twsActive
                ? listening
                  ? "Mendengarkan..."
                  : wakeLockActive
                    ? "TalkBack Aktif"
                    : "TWS Siap"
                : "Suara Dijeda"}
            </span>
          </div>
          <p
            aria-live="polite"
            className="text-base font-bold leading-snug text-black dark:text-white"
          >
            {aiBusy ? "Pandu AI sedang memproses..." : lastSpeechText}
          </p>
          <p className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
            Ketuk 1× dengar tools · Ketuk 2× buka · Bilang &quot;Pandu
            berhenti&quot; untuk jeda
          </p>
        </div>

        {/* Daftar Rekomendasi Rute jika tersedia */}
        {recommendationBlock}

        {/* Menu Tools Besar Kontras Tinggi Ala WeWALK (Tanpa Tombol Aktifkan TWS) */}
        <div className="grid grid-cols-1 gap-3">
          {/* 1. Bicara ke Pandu AI */}
          <button
            type="button"
            onClick={() =>
              handleTalkbackAction(
                "tool-mic",
                "Tombol Bicara ke Pandu AI. Sebutkan tujuan seperti masjid, lokasi favorit, atau tanyakan sekitar Anda. Ketuk lagi untuk langsung berbicara.",
                handleTalkActivate
              )
            }
            disabled={aiBusy}
            className={`w-full min-h-[72px] px-5 py-4 rounded-2xl border-2 border-black dark:border-white bg-black text-white dark:bg-white dark:text-black font-extrabold text-base flex items-center justify-between gap-3 transition-all cursor-pointer ${focusRingClass("tool-mic")}`}
          >
            <span className="flex items-center gap-3 text-left">
              <i
                className={`fas ${listening ? "fa-waveform-lines fa-pulse" : "fa-microphone"} text-xl shrink-0`}
              />
              <span>
                {listening
                  ? "Mendengarkan Suara Anda..."
                  : "Bicara ke Pandu AI"}
              </span>
            </span>
            <span className="text-xs font-bold uppercase tracking-wider shrink-0">
              {twsActive ? "AKTIF" : "MULAI"}
            </span>
          </button>

          {/* 2. Lokasi Saya Sekarang (Where Am I? ala WeWALK) */}
          <button
            type="button"
            onClick={() =>
              handleTalkbackAction(
                "tool-where-am-i",
                "Tombol Lokasi Saya Sekarang. Ketuk lagi untuk mendengar posisi Anda saat ini dari GPS tongkat.",
                handleCheckCurrentLocation
              )
            }
            disabled={aiBusy}
            className={`w-full min-h-[72px] px-5 py-4 rounded-2xl border-2 border-black dark:border-white bg-white text-black dark:bg-black dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900 font-extrabold text-base flex items-center justify-between gap-3 transition-all cursor-pointer ${focusRingClass("tool-where-am-i")}`}
          >
            <span className="flex items-center gap-3 text-left">
              <i className="fas fa-location-crosshairs text-xl shrink-0" />
              <span>Lokasi Saya Sekarang</span>
            </span>
            <i className="fas fa-volume-high text-lg shrink-0" />
          </button>

          {/* 3. Kenali Objek Depan (Kamera) */}
          <button
            type="button"
            onClick={() =>
              handleTalkbackAction(
                "tool-vision",
                "Tombol Kenali Objek Depan. Memindai lingkungan di depan Anda menggunakan kamera tongkat. Ketuk lagi untuk memindai sekarang.",
                handleVisionCheck
              )
            }
            disabled={aiBusy}
            className={`w-full min-h-[72px] px-5 py-4 rounded-2xl border-2 border-black dark:border-white bg-white text-black dark:bg-black dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900 font-extrabold text-base flex items-center justify-between gap-3 transition-all cursor-pointer ${focusRingClass("tool-vision")}`}
          >
            <span className="flex items-center gap-3 text-left">
              <i className="fas fa-camera text-xl shrink-0" />
              <span>Kenali Objek Depan (Kamera)</span>
            </span>
            <i className="fas fa-eye text-lg shrink-0" />
          </button>

          {/* 4. Tools Favorite Place */}
          {favoritePlacesBlock}

          {/* 5. Kirim SOS Darurat */}
          <button
            type="button"
            onClick={() =>
              handleTalkbackAction(
                "tool-sos",
                "Tombol Darurat S O S. Ketuk lagi untuk langsung mengirim sinyal bantuan darurat ke keluarga Anda.",
                () => {
                  onTriggerSos?.();
                  speak("Sinyal darurat SOS telah dikirim ke keluarga.");
                }
              )
            }
            className={`w-full min-h-[72px] px-5 py-4 rounded-2xl border-2 border-black dark:border-white bg-black text-white dark:bg-white dark:text-black font-extrabold text-base flex items-center justify-between gap-3 transition-all cursor-pointer ${focusRingClass("tool-sos")}`}
          >
            <span className="flex items-center gap-3 text-left">
              <i className="fas fa-triangle-exclamation text-xl shrink-0" />
              <span>Kirim SOS Darurat</span>
            </span>
            <span className="text-xs font-extrabold uppercase tracking-wider shrink-0">
              DARURAT
            </span>
          </button>
        </div>
      </section>
    );
  }

  // ================= MODE KELUARGA (COMPACT) =================
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-[#f3efe4] dark:bg-zinc-800/80 border border-[#e8e2d2] dark:border-zinc-700/60 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <i className="fas fa-headphones text-xs text-[#1b2028] dark:text-[#e7dec8]" />
            <span className="text-xs font-extrabold text-[#1b2028] dark:text-white">
              Asisten Suara &amp; Pandu AI
            </span>
          </div>
          <span className="text-[10px] font-bold text-[#5b616e] dark:text-zinc-400">
            {twsActive
              ? listening
                ? "Mendengar..."
                : "Aktif"
              : "Standby"}
          </span>
        </div>

        <p className="text-[11px] text-[#4e535e] dark:text-zinc-300 leading-snug line-clamp-2">
          {aiBusy ? "Memproses..." : lastSpeechText}
        </p>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={handleTalkActivate}
            className="h-8 rounded-xl bg-[#1b2028] dark:bg-[#e7dec8] text-white dark:text-[#1b2028] text-[10px] font-bold cursor-pointer"
          >
            {listening ? "Dengar..." : "Mic AI"}
          </button>
          <button
            type="button"
            onClick={handleCheckCurrentLocation}
            className="h-8 rounded-xl bg-white dark:bg-zinc-900 border border-[#e0d9c8] dark:border-zinc-700 text-[#1b2028] dark:text-white text-[10px] font-bold cursor-pointer"
          >
            Cek Lokasi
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

      {recommendationBlock}
      {favoritePlacesBlock}
    </div>
  );
}