"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  getRouteDashboardFirebaseUrl,
  type ConversationMessage,
  type Coords,
  type DirectionStep,
  type EdgeAiPrediction,
  type PanduAiResponse,
  type RouteAlternativeSummary,
  type RouteDashboardSync,
  type RouteRecommendation,
} from "@/types/pandu";
import {
  createButtonDedupState,
  resolveStickActionTransition,
  shouldProcessStickButtonEvent,
  type ButtonDedupState,
} from "@/lib/stick-sync";
import {
  detectAvoidMajorRoads,
  isExplicitEmergencySosSpeech,
  MAX_HISTORY_TURNS,
} from "@/lib/pandu-conversation";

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
  homeAddress?: string | null;
  destinationText: string | null;
  edgeAi: EdgeAiPrediction;
  aksiTombol?: string;
  aksiTs?: number;
  aksiSeq?: number;
  firebaseUrl: string;
  onTriggerSos?: () => void;
  onCancelFallAlarm?: () => void;
  onRouteAssigned?: (placeName: string, destCoords?: Coords) => void;
  onRouteComparisonChange?: (comparison: RouteDashboardSync | null) => void;
}

type FavoriteCategory = "Rumah" | "Taman" | "Mall" | "Masjid" | "Lainnya";
type AccessibleScreen =
  | "home"
  | "favorites"
  | "navigation"
  | "explore"
  | "active-nav";

interface FavoritePlace {
  id: string;
  name: string;
  category: FavoriteCategory;
  address: string;
  coords: Coords;
}

interface ActiveNavigationState {
  placeName: string;
  address: string;
  destCoords: Coords;
  initialDistanceM: number;
  directions: DirectionStep[];
  currentStepIdx: number;
  completed: boolean;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onsoundstart?: (() => void) | null;
  onsoundend?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function VoiceWaveIcon({
  detected,
  level = 0,
  size = "md",
}: {
  detected: boolean;
  level?: number;
  size?: "sm" | "md";
}) {
  const heightPx = size === "sm" ? 16 : 20;
  const barWidth = size === "sm" ? "w-[2px]" : "w-[2.5px]";
  const multipliers = [0.65, 1, 0.82, 0.55];
  const minBarPx = size === "sm" ? 5 : 6;

  return (
    <span
      aria-hidden="true"
      style={{ height: `${heightPx}px` }}
      className="inline-flex items-center justify-center gap-[2.5px] shrink-0"
    >
      {multipliers.map((mult, idx) => {
        const activeHeight = detected
          ? Math.max(
              minBarPx,
              Math.round(minBarPx + (heightPx - minBarPx) * Math.max(0.35, level) * mult)
            )
          : minBarPx;

        return (
          <span
            key={idx}
            style={{ height: `${activeHeight}px` }}
            className={`${barWidth} rounded-full transition-all duration-100 ${
              detected
                ? "bg-emerald-400 dark:bg-emerald-600"
                : "bg-current opacity-65"
            }`}
          />
        );
      })}
    </span>
  );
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

function inferCategory(name: string): FavoriteCategory {
  const lower = name.toLowerCase();
  if (lower.includes("rumah")) return "Rumah";
  if (lower.includes("taman")) return "Taman";
  if (lower.includes("mall") || lower.includes("mal")) return "Mall";
  if (lower.includes("masjid") || lower.includes("mushola")) return "Masjid";
  return "Lainnya";
}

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

function formatDistanceLabel(distanceM: number): string {
  if (distanceM >= 1000) {
    return `${(distanceM / 1000).toFixed(1).replace(".", ",")} kilometer`;
  }
  return `${Math.max(1, Math.round(distanceM))} meter`;
}

function formatDurationLabel(durationMin: number): string {
  if (durationMin > 60) {
    const hours = Math.floor(durationMin / 60);
    const remMin = durationMin % 60;
    return remMin > 0 ? `${hours} jam ${remMin} menit` : `${hours} jam`;
  }
  return `${Math.max(1, durationMin)} menit`;
}

function pickSoftMaleVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return null;
  }
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const isFemaleName = (name: string) =>
    /\b(damayanti|gadis|siti|ayu|putri|rina|dewi|female|woman|girl|zira|hazel|susan|samantha|karen|victoria|tessa)\b/i.test(
      name
    );
  const isMaleName = (name: string) =>
    /\b(ardi|ardhi|andika|rizal|bagus|budi|male|pria|cowok|laki|david|mark|george|daniel|alex|thomas|rishi)\b/i.test(
      name
    );

  const idVoices = voices.filter((v) =>
    v.lang.toLowerCase().startsWith("id")
  );
  const idMale = idVoices.find(
    (v) => isMaleName(v.name) && !isFemaleName(v.name)
  );
  if (idMale) return idMale;

  const idNeutral = idVoices.find((v) => !isFemaleName(v.name));
  if (idNeutral) return idNeutral;

  const anyMale = voices.find(
    (v) => isMaleName(v.name) && !isFemaleName(v.name)
  );
  return anyMale || idVoices[0] || null;
}

function playTwsChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [523.25, 659.25];
    notes.forEach((freq, idx) => {
      const startOffset = idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.13, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + 0.075);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + 0.08);
    });
    setTimeout(() => {
      ctx.close().catch(() => { });
    }, 350);
  } catch {
    // ignore audio context errors
  }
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
  homeAddress = null,
  destinationText,
  edgeAi,
  aksiTombol,
  aksiTs,
  aksiSeq,
  firebaseUrl,
  onTriggerSos,
  onCancelFallAlarm,
  onRouteAssigned,
  onRouteComparisonChange,
}: TwsVoiceCompanionProps) {
  const isAccessible = variant === "accessible";
  const [touchMode, setTouchMode] = useState<"standard" | "pandu-2tap">(
    "standard"
  );
  const [voiceMode, setVoiceMode] = useState<"stick-ptt" | "continuous">(
    "stick-ptt"
  );

  // Status nyata TWS / Mic (tidak pernah dianggap aktif sebelum benar-benar berjalan)
  const [twsActive, setTwsActive] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [listening, setListening] = useState(false);
  const [soundDetected, setSoundDetected] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [audioInputCount, setAudioInputCount] = useState<number | null>(null);
  const [externalTwsName, setExternalTwsName] = useState<string | null>(null);
  const [focusedToolId, setFocusedToolId] = useState<string | null>(null);
  const [screen, setScreen] = useState<AccessibleScreen>("home");
  const [navSearchQuery, setNavSearchQuery] = useState("");
  const [showAllSteps, setShowAllSteps] = useState(false);
  const [speechBannerVisible, setSpeechBannerVisible] = useState(false);
  const [walkedDistanceM, setWalkedDistanceM] = useState(0);

  const [lastSpeechText, setLastSpeechText] = useState("");

  // Rekomendasi rute (terdekat -> terjauh)
  const [recommendations, setRecommendations] = useState<RouteRecommendation[]>(
    []
  );
  const [activeNav, setActiveNav] = useState<ActiveNavigationState | null>(
    null
  );

  // Favorite Places
  const [favorites, setFavorites] = useState<FavoritePlace[]>([]);
  const [favOpen, setFavOpen] = useState(false);
  const [favNameInput, setFavNameInput] = useState("");
  const [favCategoryInput, setFavCategoryInput] =
    useState<FavoriteCategory>("Rumah");

  // Refs untuk menjaga mikrofon continuous tetap stabil & bebas kedip
  const twsActiveRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const aiBusyRef = useRef(false);
  const isMicRunningRef = useRef(false);
  const intentionalStopRef = useRef(false);
  const micStartedAtRef = useRef(0);
  const quickFailCountRef = useRef(0);

  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const preferredVoiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const speechBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechSessionRef = useRef(0);
  const voiceModeRef = useRef<"stick-ptt" | "continuous">("stick-ptt");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const buttonDedupRef = useRef<ButtonDedupState>(createButtonDedupState());
  const startMicRef = useRef<() => void>(() => { });
  const openSingleTurnMicRef = useRef<() => void>(() => { });
  const processVoiceCommandRef = useRef<(transcript: string) => void>(() => { });
  const recommendationsRef = useRef<RouteRecommendation[]>([]);
  const favoritesRef = useRef<FavoritePlace[]>([]);
  const conversationHistoryRef = useRef<ConversationMessage[]>([]);
  const fotoUrlRef = useRef<string | null>(fotoUrl);
  const coordsRef = useRef<Coords>(coords);
  const activeNavRef = useRef<ActiveNavigationState | null>(activeNav);
  const lastWalkedCoordRef = useRef<Coords | null>(null);

  useEffect(() => {
    recommendationsRef.current = recommendations;
  }, [recommendations]);

  useEffect(() => {
    favoritesRef.current = favorites;
  }, [favorites]);

  useEffect(() => {
    fotoUrlRef.current = fotoUrl;
  }, [fotoUrl]);

  useEffect(() => {
    coordsRef.current = coords;
  }, [coords]);

  useEffect(() => {
    activeNavRef.current = activeNav;
  }, [activeNav]);

  useEffect(() => {
    voiceModeRef.current = voiceMode;
  }, [voiceMode]);

  useEffect(() => {
    buttonDedupRef.current = createButtonDedupState();
    conversationHistoryRef.current = [];
  }, [firebaseUrl]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem("pandu_touch_mode");
      if (saved === "pandu-2tap" || saved === "standard") {
        setTouchMode(saved);
      }
    } catch {
      // ignore
    }
  }, []);

  // Muat suara cowok soft-spoken untuk SpeechSynthesis
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const refreshVoice = () => {
      preferredVoiceRef.current = pickSoftMaleVoice();
    };
    refreshVoice();
    window.speechSynthesis.addEventListener?.("voiceschanged", refreshVoice);
    return () => {
      window.speechSynthesis.removeEventListener?.(
        "voiceschanged",
        refreshVoice
      );
    };
  }, []);

  // Deteksi perangkat audio/TWS nyata di browser (real-life device state)
  useEffect(() => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.enumerateDevices
    ) {
      return;
    }

    let mounted = true;
    const inspectDevices = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (!mounted) return;
        const inputs = devices.filter((d) => d.kind === "audioinput");
        setAudioInputCount(inputs.length);
        const btDevice = devices.find(
          (d) =>
            (d.kind === "audioinput" || d.kind === "audiooutput") &&
            /bluetooth|tws|headset|earphone|earbuds|buds|airpods|hands-free|wireless/i.test(
              d.label || ""
            )
        );
        setExternalTwsName(btDevice?.label?.trim() || null);
      } catch {
        // ignore jika browser membatasi enumerateDevices
      }
    };

    inspectDevices();
    navigator.mediaDevices.addEventListener?.("devicechange", inspectDevices);
    return () => {
      mounted = false;
      navigator.mediaDevices.removeEventListener?.(
        "devicechange",
        inspectDevices
      );
    };
  }, []);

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

  const stopMicSafely = useCallback(() => {
    clearRestartTimer();
    if (!recognitionRef.current && !isMicRunningRef.current) return;
    intentionalStopRef.current = true;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    isMicRunningRef.current = false;
    setListening(false);
    setSoundDetected(false);
  }, [clearRestartTimer]);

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

  const cancelSpeechNow = useCallback(() => {
    speechSessionRef.current += 1;
    if (speechTimeoutRef.current) {
      clearTimeout(speechTimeoutRef.current);
      speechTimeoutRef.current = null;
    }
    isSpeakingRef.current = false;
    setSpeaking(false);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  // Speak dengan jeda mic yang rapi & auto-hide info setelah 25 detik
  // Saat belum terhubung hardware (!isOnline), speech TalkBack tidak berbunyi kecuali forceVoice=true atau Pandu 2x aktif
  const speak = useCallback(
    (
      text: string,
      options?: {
        onDone?: () => void;
        stopAfter?: boolean;
        forceVoice?: boolean;
        keepMic?: boolean;
      }
    ) => {
      const sessionId = ++speechSessionRef.current;
      if (speechTimeoutRef.current) {
        clearTimeout(speechTimeoutRef.current);
        speechTimeoutRef.current = null;
      }

      setLastSpeechText(text);
      setSpeechBannerVisible(true);
      if (speechBannerTimerRef.current) {
        clearTimeout(speechBannerTimerRef.current);
      }
      speechBannerTimerRef.current = setTimeout(() => {
        setSpeechBannerVisible(false);
      }, 25000);

      if (!options?.keepMic) {
        stopMicSafely();
      }

      const finishSpeech = () => {
        if (speechSessionRef.current !== sessionId) return;
        if (speechTimeoutRef.current) {
          clearTimeout(speechTimeoutRef.current);
          speechTimeoutRef.current = null;
        }
        isSpeakingRef.current = false;
        setSpeaking(false);
        if (options?.onDone) {
          options.onDone();
          return;
        }
        if (
          !options?.stopAfter &&
          twsActiveRef.current &&
          voiceModeRef.current === "continuous" &&
          !aiBusyRef.current
        ) {
          clearRestartTimer();
          restartTimerRef.current = setTimeout(() => {
            if (
              speechSessionRef.current === sessionId &&
              twsActiveRef.current &&
              voiceModeRef.current === "continuous" &&
              !isSpeakingRef.current &&
              !aiBusyRef.current
            ) {
              startMicRef.current();
            }
          }, 420);
        }
      };

      const shouldSkipSpeech =
        isAccessible &&
        !isOnline &&
        touchMode !== "pandu-2tap" &&
        !options?.forceVoice &&
        !twsActiveRef.current;
      if (
        shouldSkipSpeech ||
        typeof window === "undefined" ||
        !("speechSynthesis" in window)
      ) {
        finishSpeech();
        return;
      }

      try {
        window.speechSynthesis.cancel();
        isSpeakingRef.current = true;
        setSpeaking(true);
        const utter = new SpeechSynthesisUtterance(text);
        const maleVoice = preferredVoiceRef.current || pickSoftMaleVoice();
        if (maleVoice) {
          utter.voice = maleVoice;
        }
        utter.lang = "id-ID";
        // Suara cowok soft-spoken: tenang, hangat, lembut
        utter.rate = 0.92;
        utter.pitch = 0.86;
        utter.volume = 0.9;

        let finished = false;
        const resumeHeartbeat = setInterval(() => {
          if (speechSessionRef.current !== sessionId) {
            clearInterval(resumeHeartbeat);
            return;
          }
          try {
            if (window.speechSynthesis.paused) {
              window.speechSynthesis.resume();
            }
          } catch {
            // ignore
          }
        }, 4000);
        const safeFinish = () => {
          if (finished) return;
          finished = true;
          clearInterval(resumeHeartbeat);
          finishSpeech();
        };

        speechTimeoutRef.current = setTimeout(safeFinish, 45000);
        utter.onend = safeFinish;
        utter.onerror = safeFinish;
        window.speechSynthesis.speak(utter);
      } catch {
        finishSpeech();
      }
    },
    [stopMicSafely, clearRestartTimer, isAccessible, isOnline, touchMode]
  );

  const stopAllVoiceAndWakeLock = useCallback(
    async (announce = true) => {
      twsActiveRef.current = false;
      setTwsActive(false);
      setVoiceMode("stick-ptt");
      voiceModeRef.current = "stick-ptt";
      stopMicSafely();
      cancelSpeechNow();
      await releaseWakeLock();
      if (announce) {
        speak(
          "Mikrofon Pandu dijeda. Tahan tombol tongkat atau ketuk Asisten Suara Pandu jika ingin berbicara lagi.",
          { stopAfter: true, forceVoice: true }
        );
      }
    },
    [stopMicSafely, cancelSpeechNow, releaseWakeLock, speak]
  );

  // Pandu 2-Ketuk hanya aktif jika pengguna menyalakannya; default 'standard' ramah TalkBack bawaan Android
  const talkbackActive = isAccessible && touchMode === "pandu-2tap";

  const handleTalkbackAction = useCallback(
    (toolId: string, announcement: string, onActivate: () => void) => {
      if (talkbackActive && twsActiveRef.current) {
        requestWakeLock();
      }

      if (!talkbackActive) {
        onActivate();
        return;
      }

      if (focusedToolId !== toolId) {
        setFocusedToolId(toolId);
        speak(announcement, { forceVoice: true });
        return;
      }

      onActivate();
    },
    [talkbackActive, focusedToolId, requestWakeLock, speak]
  );

  const ringClass = useCallback(
    (toolId: string) =>
      talkbackActive && focusedToolId === toolId
        ? "ring-4 ring-black dark:ring-white ring-offset-2 ring-offset-white dark:ring-offset-black"
        : "",
    [talkbackActive, focusedToolId]
  );

  // Fitur "Lokasi Saya Sekarang" ala WeWALK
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

  // Mulai navigasi turn-by-turn dari rekomendasi atau favorit (hanya rute pemenang MCDM)
  const startTurnByTurnNavigation = useCallback(
    (rec: RouteRecommendation, spokenOverride?: string) => {
      const dirs: DirectionStep[] =
        rec.directions && rec.directions.length > 0
          ? rec.directions
          : [
            {
              instruction:
                rec.firstStepText ||
                `Ikuti jalur pejalan kaki menuju ${rec.placeName}.`,
              distanceM: rec.distanceM,
              distLabel: rec.distLabel,
              location: rec.destCoords,
            },
          ];

      const winnerAlt: RouteAlternativeSummary | undefined =
        rec.alternatives?.find((a) => a.isWinner);
      const winnerGeometry =
        rec.geometry && rec.geometry.length > 0
          ? rec.geometry
          : winnerAlt?.geometry || [];
      const alternativeGeometries = (rec.alternatives || [])
        .filter((a) => !a.isWinner && Array.isArray(a.geometry) && a.geometry.length > 0)
        .map((a) => a.geometry);

      const routeSync: RouteDashboardSync = {
        placeName: rec.placeName,
        destCoords: rec.destCoords,
        winnerGeometry,
        alternativeGeometries,
        winnerScore: winnerAlt?.safetyScore ?? rec.safetyScore ?? 0,
        winnerReason:
          winnerAlt?.safetyReason ||
          rec.safetyReason ||
          "Rute pejalan kaki teraman terpilih oleh Pandu AI",
        alternatives: rec.alternatives || [],
        updatedAt: Date.now(),
      };

      onRouteAssigned?.(rec.placeName, rec.destCoords);
      onRouteComparisonChange?.(routeSync);

      // Ke Node Tongkat ESP32 (/tongkat/<stickCode>): HANYA scalar ringkas agar RAM/TLS stabil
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

      // Ke Dashboard Keluarga (/rute_dashboard/<stickCode>): polyline pemenang + alternatif + skor MCDM
      fetch(getRouteDashboardFirebaseUrl(stickCode), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(routeSync),
      }).catch(() => { });

      setActiveNav({
        placeName: rec.placeName,
        address: rec.address,
        destCoords: rec.destCoords,
        initialDistanceM: Math.max(1, rec.distanceM),
        directions: dirs,
        currentStepIdx: 0,
        completed: false,
      });
      setShowAllSteps(false);
      if (isAccessible) {
        setScreen("active-nav");
      }

      const defaultMsg = `Navigasi dimulai ke ${rec.placeName}. Jarak ${rec.distLabel}, perkiraan ${rec.durationLabel} atau sekitar ${rec.steps} langkah. ${dirs[0].instruction}`;
      speak(spokenOverride || defaultMsg, { forceVoice: true });
    },
    [
      firebaseUrl,
      stickCode,
      isAccessible,
      onRouteAssigned,
      onRouteComparisonChange,
      speak,
    ]
  );

  // Lacak total jarak & langkah berjalan pengguna saat GPS aktif
  useEffect(() => {
    if (!isOnline || !gpsActive) return;
    if (coords.lat === 0 && coords.lng === 0) return;

    const prev = lastWalkedCoordRef.current;
    if (!prev) {
      lastWalkedCoordRef.current = coords;
      return;
    }

    const deltaM = haversineMeters(prev, coords);
    if (deltaM >= 4 && deltaM <= 120) {
      lastWalkedCoordRef.current = coords;
      setWalkedDistanceM((total) => total + Math.round(deltaM));
    } else if (deltaM > 120) {
      lastWalkedCoordRef.current = coords;
    }
  }, [coords, isOnline, gpsActive]);

  const walkedSteps = useMemo(
    () => Math.round(walkedDistanceM / 0.72),
    [walkedDistanceM]
  );

  // Hitung progres navigasi aktif (otomatis selesai jika jarak <= 20 m)
  const activeNavMetrics = useMemo(() => {
    if (!activeNav) return null;
    const liveDistM =
      isOnline && gpsActive
        ? Math.round(haversineMeters(coords, activeNav.destCoords))
        : activeNav.initialDistanceM;
    const remainingM = Math.max(0, liveDistM);
    const remainingMin = Math.max(1, Math.round(remainingM / 75));
    const remainingSteps = Math.max(0, Math.round(remainingM / 0.72));
    const arrived = activeNav.completed || (isOnline && gpsActive && remainingM <= 20);
    const progressPct = arrived
      ? 100
      : Math.min(
        99,
        Math.max(
          0,
          Math.round(
            ((activeNav.initialDistanceM - remainingM) /
              Math.max(1, activeNav.initialDistanceM)) *
            100
          )
        )
      );
    return {
      remainingM,
      distLabel: formatDistanceLabel(remainingM),
      durationLabel: formatDurationLabel(remainingMin),
      steps: remainingSteps,
      progressPct,
      arrived,
    };
  }, [activeNav, isOnline, gpsActive, coords]);

  useEffect(() => {
    if (!activeNav || activeNav.completed) return;
    if (isOnline && gpsActive && activeNavMetrics?.arrived) {
      setActiveNav((prev) => (prev ? { ...prev, completed: true } : null));
      speak(
        `Anda telah tiba di tujuan ${activeNav.placeName}. Navigasi selesai.`,
        { forceVoice: true }
      );
      return;
    }

    // Otomatis maju ke instruksi langkah berikutnya saat pengguna mendekati titik belokan
    if (isOnline && gpsActive && activeNav.directions.length > 1) {
      const nextIdx = activeNav.currentStepIdx + 1;
      const nextStep = activeNav.directions[nextIdx];
      if (nextStep?.location) {
        const distToNext = haversineMeters(coords, nextStep.location);
        if (distToNext <= 22) {
          setActiveNav((prev) =>
            prev ? { ...prev, currentStepIdx: nextIdx } : null
          );
          speak(`Langkah berikutnya: ${nextStep.instruction}`, {
            forceVoice: true,
          });
        }
      }
    }
  }, [activeNav, activeNavMetrics, isOnline, gpsActive, coords, speak]);

  // Simpan tempat favorit
  const saveFavoritePlace = useCallback(
    (
      name: string,
      category: FavoriteCategory,
      targetCoords: Coords,
      address: string,
      silent = false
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
      if (!silent) {
        speak(`Lokasi ${cleanName} berhasil disimpan ke tempat favorit.`, {
          forceVoice: true,
        });
      }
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
    async (
      destQuery: string,
      directFav?: FavoritePlace,
      autoStartFirst = false
    ) => {
      if (!isOnline || !gpsActive) {
        speak(
          "Tongkat atau sinyal GPS belum terhubung. Rute perjalanan tidak dapat dibuat sebelum lokasi GPS terdeteksi.",
          { forceVoice: true }
        );
        return;
      }

      stopMicSafely();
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
            avoidMajorRoads: detectAvoidMajorRoads(destQuery),
            coords,
            telemetry: {
              isOnline,
              gpsActive,
            },
          }),
        });
        const data = (await res.json()) as PanduAiResponse;

        const recs = Array.isArray(data.recommendations)
          ? data.recommendations
          : [];
        setRecommendations(recs);

        if (data.found && recs.length > 0 && (directFav || autoStartFirst)) {
          startTurnByTurnNavigation(recs[0]);
          return;
        }

        if (isAccessible && recs.length > 0 && screen === "home") {
          setScreen("navigation");
        }

        speak(data.text || "Rute belum tersedia.", { forceVoice: true });
      } catch {
        speak("Gagal mencari rute pejalan kaki. Periksa koneksi internet.", {
          forceVoice: true,
        });
      } finally {
        aiBusyRef.current = false;
        setAiBusy(false);
      }
    },
    [
      isOnline,
      gpsActive,
      stopMicSafely,
      coords,
      isAccessible,
      screen,
      startTurnByTurnNavigation,
      speak,
    ]
  );

  const handleVisionCheck = useCallback(
    async (overrideFotoUrl?: string | null, reasonAction?: string) => {
      const targetFoto = overrideFotoUrl ?? fotoUrlRef.current;
      const shouldStopMic = voiceModeRef.current !== "continuous";
      const distanceNotice =
        typeof jarakCm === "number"
          ? `Sensor depan mendeteksi jarak ${jarakCm} sentimeter, status ${edgeAi.label}.`
          : `Status sensor depan ${edgeAi.label}.`;

      if (reasonAction?.toUpperCase() === "SCAN_KAMERA_NO_FOTO" || !targetFoto) {
        speak(
          reasonAction?.toUpperCase() === "SCAN_KAMERA_NO_FOTO"
            ? `Kamera gagal memotret objek depan. ${distanceNotice}`
            : `Foto kamera tongkat belum tersedia. ${distanceNotice}`,
          { forceVoice: true, stopAfter: shouldStopMic }
        );
        return;
      }

      stopMicSafely();
      aiBusyRef.current = true;
      setAiBusy(true);
      try {
        const res = await fetch("/api/pandu-ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "vision",
            foto: targetFoto,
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
        speak(data.text || data.error || "Gagal mengenali objek di depan.", {
          forceVoice: true,
          stopAfter: shouldStopMic,
        });
      } catch {
        speak(
          `Gagal menghubungi layanan kamera AI. ${distanceNotice}`,
          { forceVoice: true, stopAfter: shouldStopMic }
        );
      } finally {
        aiBusyRef.current = false;
        setAiBusy(false);
      }
    },
    [
      stopMicSafely,
      stickCode,
      stickUserName,
      jarakCm,
      objekSekitar,
      edgeAi.label,
      speak,
    ]
  );

  const processVoiceCommand = useCallback(
    async (transcript: string) => {
      const cleanTranscript = transcript.trim();
      const lower = cleanTranscript.toLowerCase();
      if (!lower) return;

      // 1. Perintah berhenti (mematikan mikrofon continuous)
      if (
        lower.includes("pandu berhenti") ||
        lower.includes("matikan suara") ||
        lower.includes("stop pandu") ||
        lower.includes("berhenti pandu")
      ) {
        await stopAllVoiceAndWakeLock(true);
        return;
      }

      // 1b. Sapaan langsung "halo pandu" / "hai pandu" agar langsung merespons tanpa menunggu jeda panjang
      if (
        /^(?:hai|hi|hey|hei|hay|halo|hallo|helo|hello)\s+(?:pandu|bandu|bantu)$/i.test(
          lower
        )
      ) {
        playTwsChime();
        speak(
          "Halo! Pandu siap membantu. Mau cari rute ke mana atau cek apa?",
          {
            forceVoice: true,
            stopAfter: voiceModeRef.current !== "continuous",
          }
        );
        return;
      }

      // 2. SOS Darurat eksplisit (TIDAK pernah membajak kalimat sopan "tolong carikan ...")
      if (isExplicitEmergencySosSpeech(cleanTranscript)) {
        onTriggerSos?.();
        speak("Sinyal darurat SOS telah dikirim ke keluarga.", {
          forceVoice: true,
          stopAfter: true,
        });
        return;
      }

      // 3. Percakapan interaktif multi-turn (WeWALK-style) ke Pandu AI
      stopMicSafely();
      aiBusyRef.current = true;
      setAiBusy(true);
      const shouldStopMicAfter = voiceModeRef.current !== "continuous";
      const currentCoords = coordsRef.current;

      try {
        const res = await fetch("/api/pandu-ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "converse",
            query: cleanTranscript,
            avoidMajorRoads: detectAvoidMajorRoads(cleanTranscript),
            history: conversationHistoryRef.current.slice(
              -MAX_HISTORY_TURNS * 2
            ),
            pendingRecommendations: recommendationsRef.current,
            favorites: favoritesRef.current.map((f) => ({
              id: f.id,
              name: f.name,
              category: f.category,
              address: f.address,
              coords: f.coords,
            })),
            coords: isOnline && gpsActive ? currentCoords : undefined,
            foto: fotoUrlRef.current || undefined,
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
              walkedDistanceM,
              walkedSteps,
              homeAddress: homeAddress || null,
              activeNavPlace: activeNav?.placeName || null,
              activeNavRemainingM: activeNavMetrics?.remainingM ?? null,
              activeNavNextStep:
                activeNav?.directions[activeNav.currentStepIdx]?.instruction ||
                null,
            },
          }),
        });
        const data = (await res.json()) as PanduAiResponse;
        const replyText = data.text || "Pandu siap membantu.";

        conversationHistoryRef.current = [
          ...conversationHistoryRef.current,
          { role: "user" as const, text: cleanTranscript },
          { role: "assistant" as const, text: replyText },
        ].slice(-MAX_HISTORY_TURNS * 2);

        if (data.actionType === "recommend") {
          const recs = Array.isArray(data.recommendations)
            ? data.recommendations
            : [];
          setRecommendations(recs);
          if (isAccessible && recs.length > 0 && screen === "home") {
            setScreen("navigation");
          }
          speak(replyText, {
            forceVoice: true,
            stopAfter: shouldStopMicAfter,
          });
          return;
        }

        if (data.actionType === "start_nav") {
          if (Array.isArray(data.recommendations)) {
            setRecommendations(data.recommendations);
          }
          const chosen =
            data.selectedRecommendation || data.recommendations?.[0];
          if (chosen) {
            startTurnByTurnNavigation(chosen, replyText);
            return;
          }
          speak(replyText, {
            forceVoice: true,
            stopAfter: shouldStopMicAfter,
          });
          return;
        }

        if (data.actionType === "cancel_nav") {
          setActiveNav(null);
          onRouteComparisonChange?.(null);
          if (isAccessible) {
            setScreen("home");
          }
          fetch(firebaseUrl, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tujuan: "",
              tujuan_lat: null,
              tujuan_lng: null,
              jarak_tujuan_m: null,
            }),
          }).catch(() => { });
          fetch(getRouteDashboardFirebaseUrl(stickCode), {
            method: "DELETE",
          }).catch(() => { });
          speak(replyText, {
            forceVoice: true,
            stopAfter: shouldStopMicAfter,
          });
          return;
        }

        if (data.actionType === "save_favorite") {
          if (isOnline && gpsActive && data.favoriteName) {
            saveFavoritePlace(
              data.favoriteName,
              inferCategory(data.favoriteName),
              currentCoords,
              addressFull ||
              `${currentCoords.lat.toFixed(5)}, ${currentCoords.lng.toFixed(5)}`,
              true
            );
          }
          speak(replyText, {
            forceVoice: true,
            stopAfter: shouldStopMicAfter,
          });
          return;
        }

        if (data.actionType === "sos") {
          onTriggerSos?.();
          speak(replyText, { forceVoice: true, stopAfter: true });
          return;
        }

        if (Array.isArray(data.recommendations)) {
          setRecommendations(data.recommendations);
        }

        speak(replyText, {
          forceVoice: true,
          stopAfter: shouldStopMicAfter,
        });
      } catch {
        speak("Gagal menghubungi Pandu AI. Periksa koneksi internet.", {
          forceVoice: true,
          stopAfter: shouldStopMicAfter,
        });
      } finally {
        aiBusyRef.current = false;
        setAiBusy(false);
      }
    },
    [
      stopAllVoiceAndWakeLock,
      startTurnByTurnNavigation,
      isAccessible,
      screen,
      isOnline,
      gpsActive,
      addressFull,
      saveFavoritePlace,
      onTriggerSos,
      onRouteComparisonChange,
      firebaseUrl,
      stopMicSafely,
      stickCode,
      stickUserName,
      battery,
      jarakCm,
      objekSekitar,
      edgeAi.label,
      destinationText,
      homeAddress,
      walkedDistanceM,
      walkedSteps,
      activeNav,
      activeNavMetrics,
      speak,
    ]
  );

  useEffect(() => {
    processVoiceCommandRef.current = processVoiceCommand;
  }, [processVoiceCommand]);

  const startMicListening = useCallback(() => {
    if (typeof window === "undefined") return;
    if (
      !twsActiveRef.current ||
      isSpeakingRef.current ||
      aiBusyRef.current ||
      isMicRunningRef.current
    ) {
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      twsActiveRef.current = false;
      setTwsActive(false);
      setLastSpeechText("Browser ini belum mendukung mikrofon suara.");
      return;
    }

    const rec = new Rec();
    rec.lang = "id-ID";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;

    let fatalError = false;

    rec.onstart = () => {
      micStartedAtRef.current = Date.now();
      isMicRunningRef.current = true;
      setListening(true);
      setSoundDetected(false);
    };

    rec.onsoundstart = () => {
      setSoundDetected(true);
    };

    rec.onspeechstart = () => {
      setSoundDetected(true);
    };

    rec.onsoundend = () => {
      setSoundDetected(false);
    };

    rec.onspeechend = () => {
      setSoundDetected(false);
    };

    rec.onresult = (ev) => {
      setSoundDetected(false);
      quickFailCountRef.current = 0;
      const startIdx = typeof ev.resultIndex === "number" ? ev.resultIndex : 0;
      for (let i = startIdx; i < ev.results.length; i++) {
        const result = ev.results[i];
        const spoken = result?.[0]?.transcript?.trim();
        if (!spoken) continue;
        if (result?.isFinal === false) {
          if (
            /^(?:hai|hi|hey|hei|hay|halo|hallo|helo|hello)\s+(?:pandu|bandu|bantu)$/i.test(
              spoken
            )
          ) {
            processVoiceCommandRef.current(spoken);
            break;
          }
          continue;
        }
        processVoiceCommandRef.current(spoken);
        break;
      }
    };

    rec.onerror = (ev) => {
      isMicRunningRef.current = false;
      setListening(false);
      setSoundDetected(false);
      const errCode = ev?.error || "";
      if (errCode === "not-allowed" || errCode === "service-not-allowed") {
        fatalError = true;
        twsActiveRef.current = false;
        setTwsActive(false);
        clearRestartTimer();
        setLastSpeechText(
          "Izin mikrofon ditolak oleh browser. Izinkan akses mikrofon untuk memakai Asisten Suara Pandu."
        );
      }
    };

    rec.onend = () => {
      isMicRunningRef.current = false;
      setListening(false);
      setSoundDetected(false);

      if (intentionalStopRef.current) {
        intentionalStopRef.current = false;
        return;
      }

      if (fatalError) return;

      const elapsed = Date.now() - micStartedAtRef.current;
      if (elapsed < 1500) {
        quickFailCountRef.current += 1;
      } else {
        quickFailCountRef.current = 0;
      }

      // Mode asisten suara tetap menyala selama belum dipencet tombol jeda/berhenti;
      // jika sempat putus cepat, gunakan jeda backoff agar tetap stabil tanpa mematikan mode.
      const restartDelayMs = quickFailCountRef.current >= 3 ? 1200 : 450;

      if (
        twsActiveRef.current &&
        voiceModeRef.current === "continuous" &&
        !isSpeakingRef.current &&
        !aiBusyRef.current
      ) {
        clearRestartTimer();
        restartTimerRef.current = setTimeout(() => {
          if (
            twsActiveRef.current &&
            voiceModeRef.current === "continuous" &&
            !isSpeakingRef.current &&
            !aiBusyRef.current &&
            !isMicRunningRef.current
          ) {
            startMicRef.current();
          }
        }, restartDelayMs);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      isMicRunningRef.current = false;
      setListening(false);
      setSoundDetected(false);
      if (
        twsActiveRef.current &&
        voiceModeRef.current === "continuous" &&
        !isSpeakingRef.current &&
        !aiBusyRef.current
      ) {
        clearRestartTimer();
        restartTimerRef.current = setTimeout(() => {
          if (
            twsActiveRef.current &&
            voiceModeRef.current === "continuous" &&
            !isSpeakingRef.current &&
            !aiBusyRef.current &&
            !isMicRunningRef.current
          ) {
            startMicRef.current();
          }
        }, 1000);
      }
    }
  }, [clearRestartTimer]);

  useEffect(() => {
    startMicRef.current = startMicListening;
  }, [startMicListening]);

  // Mikrofon 1x giliran khusus tahan tombol tongkat (Push-to-Talk -> tutup otomatis selesai bicara)
  const openSingleTurnMic = useCallback(() => {
    if (typeof window === "undefined") return;
    stopMicSafely();

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      twsActiveRef.current = false;
      setTwsActive(false);
      speak("Browser ini belum mendukung mikrofon suara.", {
        forceVoice: true,
        stopAfter: true,
      });
      return;
    }

    const rec = new Rec();
    rec.lang = "id-ID";
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    let finalTranscript = "";
    let interimTranscript = "";
    let submitted = false;
    let fatalError = false;

    rec.onstart = () => {
      micStartedAtRef.current = Date.now();
      isMicRunningRef.current = true;
      setListening(true);
      setSoundDetected(false);
    };

    rec.onsoundstart = () => setSoundDetected(true);
    rec.onspeechstart = () => setSoundDetected(true);
    rec.onsoundend = () => setSoundDetected(false);
    rec.onspeechend = () => setSoundDetected(false);

    rec.onresult = (ev) => {
      setSoundDetected(true);
      const startIdx = typeof ev.resultIndex === "number" ? ev.resultIndex : 0;
      for (let i = startIdx; i < ev.results.length; i++) {
        const res = ev.results[i];
        const txt = res?.[0]?.transcript?.trim() || "";
        if (!txt) continue;
        if (res?.isFinal) {
          finalTranscript = `${finalTranscript} ${txt}`.trim();
        } else {
          interimTranscript = txt;
        }
      }
      if (finalTranscript && !submitted) {
        submitted = true;
        intentionalStopRef.current = true;
        twsActiveRef.current = false;
        setTwsActive(false);
        isMicRunningRef.current = false;
        setListening(false);
        setSoundDetected(false);
        try {
          rec.stop();
        } catch {
          // ignore
        }
        processVoiceCommandRef.current(finalTranscript);
      }
    };

    rec.onerror = (ev) => {
      isMicRunningRef.current = false;
      setListening(false);
      setSoundDetected(false);
      const errCode = ev?.error || "";
      if (errCode === "not-allowed" || errCode === "service-not-allowed") {
        fatalError = true;
        twsActiveRef.current = false;
        setTwsActive(false);
        speak(
          "Izin mikrofon ditolak browser. Aktifkan izin mikrofon untuk berbicara ke Pandu.",
          { forceVoice: true, stopAfter: true }
        );
      }
    };

    rec.onend = () => {
      isMicRunningRef.current = false;
      setListening(false);
      setSoundDetected(false);
      if (intentionalStopRef.current) {
        intentionalStopRef.current = false;
        return;
      }
      if (fatalError || submitted) return;

      const fallbackSpoken = (finalTranscript || interimTranscript).trim();
      twsActiveRef.current = false;
      setTwsActive(false);
      if (fallbackSpoken) {
        submitted = true;
        processVoiceCommandRef.current(fallbackSpoken);
      } else {
        speak(
          "Suara belum terdengar. Tahan tombol tongkat lagi untuk berbicara.",
          { forceVoice: true, stopAfter: true }
        );
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      isMicRunningRef.current = false;
      setListening(false);
      twsActiveRef.current = false;
      setTwsActive(false);
      speak("Mikrofon belum siap. Tahan tombol tongkat kembali.", {
        forceVoice: true,
        stopAfter: true,
      });
    }
  }, [stopMicSafely, speak]);

  useEffect(() => {
    openSingleTurnMicRef.current = openSingleTurnMic;
  }, [openSingleTurnMic]);

  // Deteksi level suara mikrofon secara real-time saat listening aktif
  useEffect(() => {
    if (!listening) {
      setSoundDetected(false);
      setAudioLevel(0);
      return;
    }
    const isMobileDevice =
      typeof navigator !== "undefined" &&
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
        navigator.userAgent
      );
    if (
      isMobileDevice ||
      typeof window === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let lastUiUpdate = 0;
    let lastSoundAt = 0;

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;

        audioCtx = new AudioCtx();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.55;
        source.connect(analyser);

        const buffer = new Uint8Array(analyser.fftSize);

        const tick = (now: number) => {
          if (cancelled) return;
          if (now - lastUiUpdate >= 65) {
            lastUiUpdate = now;
            analyser.getByteTimeDomainData(buffer);
            let sumSq = 0;
            for (let i = 0; i < buffer.length; i++) {
              const norm = (buffer[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / buffer.length);

            if (rms > 0.015) {
              lastSoundAt = now;
              setSoundDetected(true);
              setAudioLevel(Math.min(1, (rms - 0.015) * 14));
            } else if (now - lastSoundAt > 250) {
              setSoundDetected(false);
              setAudioLevel(0);
            }
          }
          rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
      } catch {
        // Fallback ke event SpeechRecognition (onsoundstart/onspeechstart)
      }
    })();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      if (audioCtx) {
        audioCtx.close().catch(() => { });
      }
    };
  }, [listening]);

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

  // Listen tombol fisik ESP32 D32 dari Firebase dengan dedup & transisi deterministik
  useEffect(() => {
    const dedup = shouldProcessStickButtonEvent(
      buttonDedupRef.current,
      aksiTombol,
      aksiTs,
      aksiSeq
    );
    buttonDedupRef.current = dedup.nextState;
    if (!dedup.shouldTrigger) return;

    const transition = resolveStickActionTransition(aksiTombol || "", {
      isSpeaking: isSpeakingRef.current,
      isListening: isMicRunningRef.current,
    });

    if (transition.effect === "noop") return;

    if (transition.cancelCurrentSpeech) {
      cancelSpeechNow();
    }
    if (transition.stopContinuousMic) {
      stopMicSafely();
    }

    if (transition.effect === "start_ptt_listen") {
      quickFailCountRef.current = 0;
      voiceModeRef.current = "stick-ptt";
      setVoiceMode("stick-ptt");
      twsActiveRef.current = true;
      setTwsActive(true);
      requestWakeLock();
      playTwsChime();
      setLastSpeechText("Mendengarkan perintah suara Anda...");
      setSpeechBannerVisible(true);
      clearRestartTimer();
      restartTimerRef.current = setTimeout(() => {
        openSingleTurnMicRef.current();
      }, 150);
      return;
    }

    if (transition.effect === "capture_vision") {
      requestWakeLock();
      playTwsChime();
      setLastSpeechText("Mengambil foto kamera tongkat...");
      setSpeechBannerVisible(true);
      if (aksiTombol?.trim().toUpperCase() === "SCAN_KAMERA_NO_FOTO") {
        void handleVisionCheck(null, aksiTombol);
      } else {
        clearRestartTimer();
        restartTimerRef.current = setTimeout(() => {
          void handleVisionCheck(fotoUrlRef.current, aksiTombol);
        }, 220);
      }
      return;
    }

    if (transition.effect === "trigger_sos") {
      twsActiveRef.current = false;
      setTwsActive(false);
      onTriggerSos?.();
      speak(
        transition.spokenPrompt ||
        "Tombol darurat SOS aktif. Keluarga telah dihubungi.",
        { forceVoice: true, stopAfter: true }
      );
      return;
    }

    if (transition.effect === "cancel_fall_alarm") {
      onCancelFallAlarm?.();
      speak(
        transition.spokenPrompt || "Alarm darurat dibatalkan. Kondisi aman.",
        { forceVoice: true, stopAfter: true }
      );
      return;
    }

    if (transition.effect === "announce_status") {
      const batText =
        typeof battery === "number" ? `Baterai ${battery} persen.` : "";
      const distText =
        typeof jarakCm === "number" && jarakCm > 0
          ? `Jarak depan ${jarakCm} sentimeter.`
          : "";
      const navText = activeNavRef.current
        ? `Sedang menuju ${activeNavRef.current.placeName}.`
        : "Tidak ada navigasi aktif.";
      speak(
        `Status tongkat Pandu ${isOnline ? "terhubung" : "siaga"}, kondisi ${edgeAi.label}. ${distText} ${batText} ${navText}`.trim(),
        { forceVoice: true, stopAfter: voiceModeRef.current !== "continuous" }
      );
    }
  }, [
    aksiTombol,
    aksiTs,
    aksiSeq,
    battery,
    jarakCm,
    isOnline,
    edgeAi.label,
    requestWakeLock,
    cancelSpeechNow,
    stopMicSafely,
    clearRestartTimer,
    speak,
    handleVisionCheck,
    onTriggerSos,
    onCancelFallAlarm,
  ]);

  // Cleanup saat komponen ditutup
  useEffect(() => {
    return () => {
      twsActiveRef.current = false;
      intentionalStopRef.current = true;
      speechSessionRef.current += 1;
      clearRestartTimer();
      if (speechTimeoutRef.current) {
        clearTimeout(speechTimeoutRef.current);
      }
      if (speechBannerTimerRef.current) {
        clearTimeout(speechBannerTimerRef.current);
      }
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

  function handleSaveCurrentGpsAsFavorite(e: React.FormEvent) {
    e.preventDefault();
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

  function handleActivateTwsAssistant() {
    if (twsActive) {
      stopAllVoiceAndWakeLock(true);
      return;
    }
    quickFailCountRef.current = 0;
    voiceModeRef.current = "continuous";
    setVoiceMode("continuous");
    twsActiveRef.current = true;
    setTwsActive(true);
    requestWakeLock();
    playTwsChime();
    speak("Asisten suara Pandu aktif. Silakan bicara.", { forceVoice: true });
  }

  function handleToggleTouchMode() {
    const next = touchMode === "standard" ? "pandu-2tap" : "standard";
    setTouchMode(next);
    setFocusedToolId(null);
    try {
      localStorage.setItem("pandu_touch_mode", next);
    } catch {
      // ignore
    }
    speak(
      next === "pandu-2tap"
        ? "Mode Pandu Dua Ketuk aktif. Ketuk sekali untuk mendengar, ketuk dua kali untuk membuka."
        : "Mode Sentuh Satu Kali aktif, cocok untuk TalkBack bawaan ponsel.",
      { forceVoice: true, stopAfter: true }
    );
  }

  // ================= PANEL REKOMENDASI RUTE (SHARED) =================
  const renderRecommendationsList = (useTalkback: boolean) =>
    recommendations.length > 0 ? (
      <div className="rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-extrabold uppercase tracking-wider text-black dark:text-white">
            Rekomendasi Rute (Terdekat → Terjauh)
          </p>
          <button
            type="button"
            onClick={() =>
              useTalkback
                ? handleTalkbackAction(
                  "close-recs",
                  "Tutup daftar rekomendasi rute.",
                  () => setRecommendations([])
                )
                : setRecommendations([])
            }
            className={`text-[11px] font-bold underline text-neutral-600 dark:text-neutral-300 cursor-pointer ${useTalkback ? ringClass("close-recs") : ""}`}
          >
            Tutup
          </button>
        </div>

        <div className="space-y-2.5">
          {recommendations.map((rec) => {
            const startId = `start-rec-${rec.rank}`;
            const saveId = `save-rec-${rec.rank}`;
            return (
              <div
                key={`${rec.rank}-${rec.placeName}`}
                className="rounded-xl border-2 border-black dark:border-white p-3 space-y-2 bg-neutral-50 dark:bg-neutral-900"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-black dark:text-white">
                      {rec.rank}. {rec.placeName}
                    </p>
                    <p className="text-xs text-neutral-700 dark:text-neutral-300 truncate">
                      {rec.address}
                    </p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-black text-white dark:bg-white dark:text-black text-[11px] font-extrabold shrink-0">
                    {rec.distLabel}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-black dark:text-neutral-200">
                  <span>
                    <i aria-hidden="true" className="far fa-clock mr-1" />
                    {rec.durationLabel}
                  </span>
                  <span>·</span>
                  <span>
                    <i aria-hidden="true" className="fas fa-shoe-prints mr-1" />±{rec.steps} langkah
                  </span>
                  <span>·</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                      rec.safetyScore >= 75
                        ? "bg-emerald-600 text-white"
                        : rec.safetyScore >= 55
                          ? "bg-amber-500 text-black"
                          : "bg-red-600 text-white"
                    }`}
                  >
                    Skor Aman {rec.safetyScore}/100
                  </span>
                </div>
                {rec.safetyReason && (
                  <p className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">
                    {rec.safetyLabel}: {rec.safetyReason}
                  </p>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      useTalkback
                        ? handleTalkbackAction(
                          startId,
                          `Mulai navigasi ke ${rec.placeName}, jarak ${rec.distLabel}, perkiraan ${rec.durationLabel}, skor keamanan ${rec.safetyScore} persen. Ketuk dua kali untuk memulai.`,
                          () => startTurnByTurnNavigation(rec)
                        )
                        : startTurnByTurnNavigation(rec)
                    }
                    className={`flex-1 min-h-[42px] px-3 rounded-xl bg-black text-white dark:bg-white dark:text-black text-xs font-extrabold cursor-pointer ${useTalkback ? ringClass(startId) : ""}`}
                  >
                    Mulai Navigasi
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const doSave = () =>
                        saveFavoritePlace(
                          rec.placeName,
                          inferCategory(rec.placeName),
                          rec.destCoords,
                          rec.address
                        );
                      if (useTalkback) {
                        handleTalkbackAction(
                          saveId,
                          `Simpan ${rec.placeName} ke tempat favorit. Ketuk dua kali untuk menyimpan.`,
                          doSave
                        );
                      } else {
                        doSave();
                      }
                    }}
                    className={`min-h-[42px] px-3 rounded-xl border-2 border-black dark:border-white text-xs font-extrabold text-black dark:text-white cursor-pointer ${useTalkback ? ringClass(saveId) : ""}`}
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

  const twsRealStatusLabel = aiBusy
    ? "Memproses AI..."
    : listening
      ? externalTwsName
        ? "TWS Aktif · Mendengarkan"
        : "Mic Aktif · Mendengarkan"
      : speaking
        ? "Pandu Berbicara"
        : twsActive
          ? wakeLockActive
            ? "Menunggu Mic..."
            : "Menghubungkan Mic..."
          : audioInputCount === 0
            ? "Mic / TWS Tidak Terdeteksi"
            : externalTwsName
              ? "TWS Terhubung · Mic Nonaktif"
              : "TWS / Mic Tidak Aktif";

  // ================= MODE PENGGUNA: WEWALK-INSPIRED =================
  if (isAccessible) {
    const locationSummary = !isOnline
      ? "Tongkat belum terhubung"
      : !gpsActive
        ? "Tongkat terhubung · Menunggu sinyal GPS"
        : addressFull || `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`;

    return (
      <section
        aria-label="Beranda Pandu Mode Pengguna"
        className="w-full space-y-4"
      >
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-black/20 dark:border-white/25 bg-neutral-50 dark:bg-neutral-900 px-3.5 py-2">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold text-black dark:text-white truncate">
              {twsRealStatusLabel}
            </p>
            <p className="text-[10px] font-semibold text-neutral-600 dark:text-neutral-400">
              {touchMode === "pandu-2tap"
                ? "Mode Sentuh: Pandu 2x Ketuk"
                : "Mode Sentuh: Standar 1x (Ramah TalkBack)"}
            </p>
          </div>
          <button
            type="button"
            aria-pressed={touchMode === "pandu-2tap"}
            aria-label={
              touchMode === "pandu-2tap"
                ? "Ubah ke mode sentuh standar satu kali ketuk"
                : "Aktifkan mode sentuh Pandu dua kali ketuk"
            }
            onClick={handleToggleTouchMode}
            className="px-3 h-8 rounded-xl border border-black dark:border-white bg-white dark:bg-black text-[11px] font-extrabold text-black dark:text-white shrink-0 cursor-pointer"
          >
            {touchMode === "pandu-2tap" ? "Pandu 2x" : "Sentuh 1x"}
          </button>
        </div>

        {/* Info Suara Sementara (otomatis hilang setelah 25 detik) */}
        {(aiBusy || (speechBannerVisible && lastSpeechText)) && (
          <div className="rounded-2xl border border-black dark:border-white bg-black text-white dark:bg-white dark:text-black px-4 py-3 flex items-start justify-between gap-3 animate-fade-in">
            <p
              aria-live="polite"
              className="text-sm font-bold leading-snug"
            >
              {aiBusy ? "Pandu AI sedang memproses..." : lastSpeechText}
            </p>
            {!aiBusy && (
              <button
                type="button"
                onClick={() => setSpeechBannerVisible(false)}
                aria-label="Tutup informasi"
                className="text-xs font-extrabold opacity-75 hover:opacity-100 shrink-0 cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
        )}

        {/* LAYAR HOME */}
        {screen === "home" && (
          <div className="space-y-4">
            {/* Lokasi Saya Saat Ini */}
            <button
              type="button"
              onClick={() =>
                handleTalkbackAction(
                  "home-current-location",
                  "Lokasi Saya Saat Ini. Ketuk dua kali untuk mendengar alamat posisi Anda sekarang.",
                  handleCheckCurrentLocation
                )
              }
              className={`w-full text-left rounded-2xl border border-black dark:border-white bg-white dark:bg-black p-4 flex items-center justify-between gap-3 cursor-pointer ${ringClass("home-current-location")}`}
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
                  Lokasi Saya Saat Ini
                </p>
                <p className="text-sm font-extrabold text-black dark:text-white truncate">
                  {locationSummary}
                </p>
              </div>
              <i aria-hidden="true" className="fas fa-location-dot text-xl text-black dark:text-white shrink-0" />
            </button>

            {/* Menu Utama: Navigasi (kiri), Mode Explore (tengah), Tempat Favorit (kanan) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() =>
                  handleTalkbackAction(
                    "grid-navigation",
                    "Navigasi. Ketuk dua kali untuk mencari rute tujuan pejalan kaki.",
                    () => {
                      setScreen("navigation");
                      speak("Layar Navigasi. Ketik atau sebutkan tujuan Anda.");
                    }
                  )
                }
                className={`min-h-[120px] rounded-2xl border border-black dark:border-white bg-white dark:bg-black text-black dark:text-white p-5 flex flex-col items-center justify-center gap-3 text-center cursor-pointer ${ringClass("grid-navigation")}`}
              >
                <i aria-hidden="true" className="fas fa-route text-2xl" />
                <div>
                  <p className="text-sm font-extrabold leading-tight">
                    Navigasi
                  </p>
                  <p className="text-[11px] font-bold opacity-75 mt-0.5">
                    {activeNav ? "Rute aktif" : "Cari tujuan"}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  handleTalkbackAction(
                    "grid-explore",
                    "Mode Explore. Ketuk dua kali untuk menjelajahi tempat umum terdekat.",
                    () => {
                      setScreen("explore");
                      speak("Mode Explore. Pilih kategori tempat terdekat.");
                    }
                  )
                }
                className={`min-h-[120px] rounded-2xl border border-black dark:border-white bg-white dark:bg-black text-black dark:text-white p-5 flex flex-col items-center justify-center gap-3 text-center cursor-pointer ${ringClass("grid-explore")}`}
              >
                <i aria-hidden="true" className="fas fa-compass text-2xl" />
                <div>
                  <p className="text-sm font-extrabold leading-tight">
                    Mode Explore
                  </p>
                  <p className="text-[11px] font-bold opacity-75 mt-0.5">
                    Tempat sekitar
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  handleTalkbackAction(
                    "grid-favorites",
                    `Tempat Favorit, tersimpan ${favorites.length} lokasi. Ketuk dua kali untuk membuka.`,
                    () => {
                      setScreen("favorites");
                      speak(
                        `Layar Tempat Favorit. Terdapat ${favorites.length} lokasi tersimpan.`
                      );
                    }
                  )
                }
                className={`min-h-[120px] rounded-2xl border border-black dark:border-white bg-white dark:bg-black text-black dark:text-white p-5 flex flex-col items-center justify-center gap-3 text-center cursor-pointer ${ringClass("grid-favorites")}`}
              >
                <i aria-hidden="true" className="fas fa-bookmark text-2xl" />
                <div>
                  <p className="text-sm font-extrabold leading-tight">
                    Tempat Favorit
                  </p>
                  <p className="text-[11px] font-bold opacity-75 mt-0.5">
                    {favorites.length} lokasi
                  </p>
                </div>
              </button>
            </div>

            {activeNav && (
              <button
                type="button"
                onClick={() =>
                  handleTalkbackAction(
                    "resume-active-nav",
                    `Lanjutkan navigasi aktif ke ${activeNav.placeName}. Ketuk dua kali untuk membuka.`,
                    () => setScreen("active-nav")
                  )
                }
                className={`w-full min-h-[56px] px-4 rounded-2xl border border-black dark:border-white bg-neutral-100 dark:bg-neutral-900 text-black dark:text-white font-extrabold text-sm flex items-center justify-between cursor-pointer ${ringClass("resume-active-nav")}`}
              >
                <span>Navigasi Aktif: {activeNav.placeName}</span>
                <i className="fas fa-arrow-right" />
              </button>
            )}

            {/* Tombol Bicara ke Pandu AI */}
            <button
              type="button"
              disabled={aiBusy}
              aria-pressed={twsActive}
              onClick={() =>
                handleTalkbackAction(
                  "home-talk-ai",
                  "Bicara ke Pandu AI. Ketuk dua kali untuk mengaktifkan mikrofon dan berbicara dengan asisten suara Pandu.",
                  handleActivateTwsAssistant
                )
              }
              className={`w-full min-h-[60px] px-5 py-3.5 rounded-2xl border border-black dark:border-white bg-black text-white dark:bg-white dark:text-black font-extrabold text-sm flex items-center justify-between gap-3 cursor-pointer ${ringClass("home-talk-ai")}`}
            >
              <span className="flex items-center gap-3 text-left">
                {listening ? (
                  <VoiceWaveIcon
                    detected={soundDetected}
                    level={audioLevel}
                    size="md"
                  />
                ) : (
                  <i aria-hidden="true" className="fas fa-microphone text-lg shrink-0" />
                )}
                <span>
                  {listening
                    ? soundDetected
                      ? "Suara terdengar... (Ketuk untuk jeda)"
                      : "Mendengarkan... (Ketuk untuk jeda)"
                    : twsActive
                      ? "Asisten Suara Aktif (Ketuk untuk jeda)"
                      : "Bicara ke Pandu AI"}
                </span>
              </span>
              <span className="text-[11px] font-extrabold uppercase">
                {listening ? "ON" : "id-ID"}
              </span>
            </button>
          </div>
        )}

        {/* LAYAR TEMPAT FAVORIT */}
        {screen === "favorites" && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() =>
                handleTalkbackAction(
                  "fav-back-home",
                  "Kembali ke Beranda. Ketuk dua kali untuk kembali.",
                  () => setScreen("home")
                )
              }
              className={`w-full min-h-[48px] px-4 rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black text-black dark:text-white font-extrabold text-sm flex items-center gap-2 cursor-pointer ${ringClass("fav-back-home")}`}
            >
              <i aria-hidden="true" className="fas fa-arrow-left" />
              <span>Kembali ke Beranda</span>
            </button>

            <form
              onSubmit={handleSaveCurrentGpsAsFavorite}
              className="rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-4 space-y-2.5"
            >
              <p className="text-xs font-extrabold uppercase tracking-wider text-black dark:text-white">
                Simpan Lokasi GPS Saat Ini
              </p>
              <input
                type="text"
                value={favNameInput}
                onChange={(e) => setFavNameInput(e.target.value)}
                placeholder="Nama tempat (mis: Rumah, Masjid)"
                className="w-full h-11 px-3 rounded-xl border-2 border-black dark:border-white bg-white dark:bg-black text-sm font-bold text-black dark:text-white"
              />
              <select
                value={favCategoryInput}
                onChange={(e) =>
                  setFavCategoryInput(e.target.value as FavoriteCategory)
                }
                className="w-full h-11 px-3 rounded-xl border-2 border-black dark:border-white bg-white dark:bg-black text-sm font-bold text-black dark:text-white"
              >
                <option value="Rumah">Rumah</option>
                <option value="Taman">Taman</option>
                <option value="Mall">Mall</option>
                <option value="Masjid">Masjid</option>
                <option value="Lainnya">Lainnya</option>
              </select>
              <button
                type="submit"
                className="w-full min-h-[48px] rounded-xl bg-black text-white dark:bg-white dark:text-black text-sm font-extrabold cursor-pointer"
              >
                <i className="fas fa-location-dot mr-2" />
                Simpan Lokasi Ini
              </button>
            </form>

            {favorites.length === 0 ? (
              <div className="rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-4 text-sm font-bold text-black dark:text-white">
                Belum ada tempat favorit tersimpan.
              </div>
            ) : (
              <div className="space-y-2.5">
                {favorites.map((fav) => {
                  const goId = `fav-go-${fav.id}`;
                  const delId = `fav-del-${fav.id}`;
                  return (
                    <div
                      key={fav.id}
                      className="rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-4 space-y-2.5"
                    >
                      <div className="flex items-start gap-3">
                        <i
                          className={`fas ${getCategoryIcon(fav.category)} text-lg text-black dark:text-white mt-0.5`}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-black dark:text-white">
                            {fav.name} ({fav.category})
                          </p>
                          <p className="text-xs text-neutral-700 dark:text-neutral-300 truncate">
                            {fav.address}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={aiBusy}
                          onClick={() =>
                            handleTalkbackAction(
                              goId,
                              `Pergi ke ${fav.name}. Ketuk dua kali untuk memulai rute.`,
                              () => requestRoute(fav.name, fav)
                            )
                          }
                          className={`flex-1 min-h-[44px] rounded-xl bg-black text-white dark:bg-white dark:text-black text-sm font-extrabold cursor-pointer ${ringClass(goId)}`}
                        >
                          Pergi
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleTalkbackAction(
                              delId,
                              `Hapus tempat favorit ${fav.name}. Ketuk dua kali untuk menghapus.`,
                              () => deleteFavoritePlace(fav.id)
                            )
                          }
                          className={`min-h-[44px] px-4 rounded-xl border-2 border-black dark:border-white text-black dark:text-white text-sm font-extrabold cursor-pointer ${ringClass(delId)}`}
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* LAYAR NAVIGASI & JELAJAH */}
        {(screen === "navigation" || screen === "explore") && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() =>
                handleTalkbackAction(
                  "nav-back-home",
                  "Kembali ke Beranda. Ketuk dua kali untuk kembali.",
                  () => setScreen("home")
                )
              }
              className={`w-full min-h-[48px] px-4 rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black text-black dark:text-white font-extrabold text-sm flex items-center gap-2 cursor-pointer ${ringClass("nav-back-home")}`}
            >
              <i aria-hidden="true" className="fas fa-arrow-left" />
              <span>Kembali ke Beranda</span>
            </button>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (navSearchQuery.trim()) {
                  requestRoute(navSearchQuery.trim());
                }
              }}
              className="rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-4 space-y-2.5"
            >
              <p className="text-xs font-extrabold uppercase tracking-wider text-black dark:text-white">
                {screen === "explore"
                  ? "Jelajah Tempat Sekitar"
                  : "Cari Tujuan Pejalan Kaki"}
              </p>
              <input
                type="text"
                value={navSearchQuery}
                onChange={(e) => setNavSearchQuery(e.target.value)}
                placeholder="Cari masjid, taman, mall, atau alamat..."
                className="w-full h-11 px-3 rounded-xl border-2 border-black dark:border-white bg-white dark:bg-black text-sm font-bold text-black dark:text-white"
              />
              <button
                type="submit"
                disabled={aiBusy || !navSearchQuery.trim()}
                className="w-full min-h-[48px] rounded-xl bg-black text-white dark:bg-white dark:text-black text-sm font-extrabold cursor-pointer"
              >
                {aiBusy ? "Mencari Rute..." : "Cari Rute Terdekat"}
              </button>
            </form>

            {screen === "explore" && (
              <div className="grid grid-cols-2 gap-2.5">
                {["Masjid", "Taman", "Mall", "Rumah Sakit"].map((cat) => {
                  const catId = `explore-cat-${cat}`;
                  return (
                    <button
                      key={cat}
                      type="button"
                      disabled={aiBusy}
                      onClick={() =>
                        handleTalkbackAction(
                          catId,
                          `Cari ${cat} terdekat. Ketuk dua kali untuk mencari.`,
                          () => {
                            setNavSearchQuery(cat);
                            requestRoute(cat);
                          }
                        )
                      }
                      className={`min-h-[52px] rounded-xl border-2 border-black dark:border-white bg-white dark:bg-black text-black dark:text-white text-sm font-extrabold cursor-pointer ${ringClass(catId)}`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            )}

            {renderRecommendationsList(true)}
          </div>
        )}

        {/* LAYAR NAVIGASI AKTIF (TURN-BY-TURN) */}
        {screen === "active-nav" && activeNav && activeNavMetrics && (
          <div className="space-y-3">
            <div className="rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
                    Navigasi Turn-by-Turn
                  </p>
                  <p className="text-base font-extrabold text-black dark:text-white">
                    {activeNav.placeName}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-black text-white dark:bg-white dark:text-black text-xs font-extrabold">
                  {activeNavMetrics.progressPct}%
                </span>
              </div>

              <div className="w-full h-3 rounded-full border border-black dark:border-white overflow-hidden">
                <div
                  className="h-full bg-black dark:bg-white transition-all"
                  style={{ width: `${activeNavMetrics.progressPct}%` }}
                />
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl border border-black dark:border-white p-2">
                  <p className="text-[10px] font-bold uppercase opacity-75">
                    Sisa Jarak
                  </p>
                  <p className="text-xs font-extrabold text-black dark:text-white">
                    {activeNavMetrics.distLabel}
                  </p>
                </div>
                <div className="rounded-xl border border-black dark:border-white p-2">
                  <p className="text-[10px] font-bold uppercase opacity-75">
                    Waktu
                  </p>
                  <p className="text-xs font-extrabold text-black dark:text-white">
                    {activeNavMetrics.durationLabel}
                  </p>
                </div>
                <div className="rounded-xl border border-black dark:border-white p-2">
                  <p className="text-[10px] font-bold uppercase opacity-75">
                    Langkah
                  </p>
                  <p className="text-xs font-extrabold text-black dark:text-white">
                    ±{activeNavMetrics.steps}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-black text-white dark:bg-white dark:text-black p-3.5 space-y-1">
                <p className="text-[11px] font-bold uppercase opacity-80">
                  Langkah {activeNav.currentStepIdx + 1} dari{" "}
                  {activeNav.directions.length}
                </p>
                <p className="text-sm font-extrabold leading-snug">
                  {activeNavMetrics.arrived
                    ? `Anda telah tiba di ${activeNav.placeName}.`
                    : activeNav.directions[activeNav.currentStepIdx]
                      ?.instruction || "Ikuti jalur pejalan kaki."}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  handleTalkbackAction(
                    "nav-repeat-voice",
                    "Ulangi suara instruksi saat ini. Ketuk dua kali untuk memutar.",
                    () => {
                      const msg =
                        activeNav.directions[activeNav.currentStepIdx]
                          ?.instruction || "Ikuti jalur pejalan kaki.";
                      speak(msg);
                    }
                  )
                }
                className={`min-h-[52px] rounded-xl border-2 border-black dark:border-white bg-white dark:bg-black text-black dark:text-white text-xs font-extrabold cursor-pointer ${ringClass("nav-repeat-voice")}`}
              >
                Ulangi Suara
              </button>

              <button
                type="button"
                onClick={() =>
                  handleTalkbackAction(
                    "nav-next-step",
                    "Langkah berikutnya. Ketuk dua kali untuk lanjut ke instruksi belokan selanjutnya.",
                    () => {
                      const nextIdx = Math.min(
                        activeNav.directions.length - 1,
                        activeNav.currentStepIdx + 1
                      );
                      setActiveNav((prev) =>
                        prev ? { ...prev, currentStepIdx: nextIdx } : null
                      );
                      speak(
                        activeNav.directions[nextIdx]?.instruction ||
                        "Anda mendekati tujuan."
                      );
                    }
                  )
                }
                className={`min-h-[52px] rounded-xl bg-black text-white dark:bg-white dark:text-black text-xs font-extrabold cursor-pointer ${ringClass("nav-next-step")}`}
              >
                Langkah Berikutnya
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                handleTalkbackAction(
                  "nav-all-steps",
                  "Lihat semua langkah tersisa. Ketuk dua kali untuk membuka atau menutup daftar langkah.",
                  () => setShowAllSteps((v) => !v)
                )
              }
              className={`w-full min-h-[48px] rounded-xl border-2 border-black dark:border-white bg-white dark:bg-black text-black dark:text-white text-xs font-extrabold cursor-pointer ${ringClass("nav-all-steps")}`}
            >
              {showAllSteps
                ? "Sembunyikan Semua Langkah"
                : "Lihat Semua Langkah Tersisa"}
            </button>

            {showAllSteps && (
              <div className="rounded-2xl border-2 border-black dark:border-white bg-white dark:bg-black p-3.5 space-y-2">
                {activeNav.directions
                  .slice(activeNav.currentStepIdx)
                  .map((step, idx) => (
                    <p
                      key={`${idx}-${step.instruction}`}
                      className="text-xs font-bold text-black dark:text-white border-b border-neutral-200 dark:border-neutral-800 pb-1.5 last:border-b-0"
                    >
                      {activeNav.currentStepIdx + idx + 1}. {step.instruction}
                    </p>
                  ))}
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                handleTalkbackAction(
                  "nav-end",
                  "Akhiri navigasi. Ketuk dua kali untuk menghentikan navigasi dan kembali ke beranda.",
                  () => {
                    setActiveNav(null);
                    setScreen("home");
                    speak("Navigasi diakhiri. Kembali ke beranda.");
                  }
                )
              }
              className={`w-full min-h-[52px] rounded-xl border-2 border-black dark:border-white bg-black text-white dark:bg-white dark:text-black text-sm font-extrabold cursor-pointer ${ringClass("nav-end")}`}
            >
              Akhiri Navigasi
            </button>
          </div>
        )}
      </section>
    );
  }

  // ================= MODE KELUARGA (COMPACT) =================
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-full bg-black text-white dark:bg-white dark:text-black flex items-center justify-center text-xs">
              <i className="fas fa-headphones" />
            </span>
            <div>
              <p className="text-xs font-extrabold text-black dark:text-white">
                Asisten Suara Pandu (TWS)
              </p>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                {twsRealStatusLabel}
              </p>
            </div>
          </div>

          {twsActive && (
            <button
              type="button"
              onClick={() => stopAllVoiceAndWakeLock(true)}
              className="px-2.5 h-7 rounded-lg border border-neutral-300 dark:border-neutral-700 text-[11px] font-bold text-black dark:text-white cursor-pointer"
            >
              Jeda
            </button>
          )}
        </div>

        <p
          aria-live="polite"
          className="text-xs font-medium text-neutral-700 dark:text-neutral-300 leading-relaxed"
        >
          {aiBusy ? "Pandu AI sedang memproses..." : lastSpeechText}
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={aiBusy}
            onClick={handleActivateTwsAssistant}
            className="flex-1 h-9 rounded-xl bg-black text-white dark:bg-white dark:text-black text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            {listening ? (
              <VoiceWaveIcon
                detected={soundDetected}
                level={audioLevel}
                size="sm"
              />
            ) : (
              <i aria-hidden="true" className="fas fa-microphone" />
            )}
            <span>
              {listening
                ? soundDetected
                  ? "Suara terdengar..."
                  : "Mendengarkan..."
                : "Bicara ke Pandu AI"}
            </span>
          </button>

          <button
            type="button"
            disabled={aiBusy}
            onClick={() => {
              void handleVisionCheck();
            }}
            className="h-9 px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-bold text-black dark:text-white cursor-pointer"
            title="Kenali Objek Depan"
          >
            <i aria-hidden="true" className="fas fa-camera mr-1.5" />
            Kamera AI
          </button>
        </div>
      </div>

      {renderRecommendationsList(false)}

      {/* Favorite Place Compact */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-black p-4 space-y-3">
        <button
          type="button"
          onClick={() => setFavOpen((v) => !v)}
          className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
        >
          <span className="flex items-center gap-2 text-xs font-extrabold text-black dark:text-white">
            <i className="fas fa-star" />
            <span>Tempat Favorit ({favorites.length})</span>
          </span>
          <i
            className={`fas ${favOpen ? "fa-chevron-up" : "fa-chevron-down"} text-xs text-black dark:text-white`}
          />
        </button>

        {favOpen && (
          <div className="space-y-3 pt-1">
            <form onSubmit={handleSaveCurrentGpsAsFavorite} className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={favNameInput}
                  onChange={(e) => setFavNameInput(e.target.value)}
                  placeholder="Nama tempat (mis: Rumah, Taman, Mall)"
                  className="flex-1 h-9 px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs text-black dark:text-white focus:outline-none"
                />
                <select
                  value={favCategoryInput}
                  onChange={(e) =>
                    setFavCategoryInput(e.target.value as FavoriteCategory)
                  }
                  className="h-9 px-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-black dark:text-white"
                >
                  <option value="Rumah">Rumah</option>
                  <option value="Taman">Taman</option>
                  <option value="Mall">Mall</option>
                  <option value="Masjid">Masjid</option>
                  <option value="Lainnya">Lainnya</option>
                </select>
              </div>
              <button
                type="submit"
                className="w-full h-9 rounded-xl bg-black text-white dark:bg-white dark:text-black text-xs font-bold cursor-pointer"
              >
                <i className="fas fa-location-dot mr-1.5" />
                Simpan Lokasi GPS Saat Ini
              </button>
            </form>

            {favorites.length === 0 ? (
              <p className="text-[11px] text-neutral-600 dark:text-neutral-400 leading-snug">
                Belum ada tempat favorit tersimpan.
              </p>
            ) : (
              <div className="space-y-2">
                {favorites.map((fav) => (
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
                        onClick={() => requestRoute(fav.name, fav)}
                        disabled={aiBusy}
                        className="px-2.5 h-7 rounded-lg bg-black text-white dark:bg-white dark:text-black text-[10px] font-bold cursor-pointer"
                      >
                        Pergi
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteFavoritePlace(fav.id)}
                        aria-label={`Hapus ${fav.name}`}
                        className="w-7 h-7 rounded-lg border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 text-xs flex items-center justify-center cursor-pointer"
                      >
                        <i className="fas fa-xmark" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
