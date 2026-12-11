import {
  DEFAULT_STICK_CODE,
  type EdgeAiClass,
  type FirebaseStickData,
  type UserAccount,
} from "../types/pandu.ts";

export interface StickLivenessState {
  lastSignature: string | null;
  lastChangedAtMs: number;
}

export interface ButtonDedupState {
  initialized: boolean;
  lastSeq: number | null;
  lastTs: number;
}

export type StickCueEffect =
  | "start_ptt_listen"
  | "capture_vision"
  | "trigger_sos"
  | "cancel_fall_alarm"
  | "announce_status"
  | "noop";

export interface StickActionTransition {
  effect: StickCueEffect;
  cancelCurrentSpeech: boolean;
  stopContinuousMic: boolean;
  spokenPrompt?: string;
}

export function parsePrediksiAiString(
  raw?: string | null
): { kelas: EdgeAiClass; conf: number } | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim().toUpperCase();
  const match = trimmed.match(
    /^AI_(AMAN|WASPADA_JAUH|BAHAYA_DEKAT|TERJATUH|REBAH)_(\d{1,3})$/
  );
  if (!match) return null;

  const token = match[1];
  const kelas: EdgeAiClass =
    token === "REBAH" ? "TERJATUH" : (token as EdgeAiClass);
  const conf = Math.min(100, Math.max(0, Number(match[2])));
  return { kelas, conf };
}

export function isStickSosAction(aksiTombol?: string): boolean {
  if (!aksiTombol) return false;
  const upper = aksiTombol.trim().toUpperCase();
  return (
    upper === "SOS" ||
    upper.startsWith("SOS_") ||
    upper.includes("TERJATUH_") ||
    upper === "MANUAL_SOS"
  );
}

function buildTelemetrySignature(data: FirebaseStickData): {
  signature: string;
  hasValidSensorOrHeartbeat: boolean;
} {
  const hasValidSensorOrHeartbeat =
    typeof data.uptime_ms === "number" ||
    typeof data.jarak_cm === "number" ||
    typeof data.latitude === "number" ||
    typeof data.battery === "number" ||
    typeof data.aksi_ts === "number";

  const signature = JSON.stringify([
    data.uptime_ms ?? null,
    data.aksi_ts ?? null,
    data.aksi_seq ?? null,
    data.foto_ts ?? null,
    data.jarak_cm ?? null,
    data.latitude ?? null,
    data.longitude ?? null,
    data.battery ?? null,
    data.sos_aktif ?? null,
    data.prediksi_ai ?? null,
  ]);

  return { signature, hasValidSensorOrHeartbeat };
}

export function isStickTelemetryFresh(
  data: FirebaseStickData | null | undefined,
  prevState: StickLivenessState,
  nowMs: number,
  timeoutMs = 15_000
): { online: boolean; nextState: StickLivenessState } {
  if (!data || typeof data !== "object") {
    return {
      online: false,
      nextState: {
        lastSignature: prevState.lastSignature,
        lastChangedAtMs: prevState.lastChangedAtMs,
      },
    };
  }

  const rawEpoch =
    typeof data.last_seen === "number" && data.last_seen > 1_000_000_000
      ? data.last_seen
      : typeof data.updated_at === "number" && data.updated_at > 1_000_000_000
        ? data.updated_at
        : null;

  if (rawEpoch !== null) {
    const epochMs = rawEpoch < 1_000_000_000_000 ? rawEpoch * 1000 : rawEpoch;
    const online = nowMs - epochMs <= timeoutMs;
    const { signature } = buildTelemetrySignature(data);
    return {
      online,
      nextState: {
        lastSignature: signature,
        lastChangedAtMs: online ? nowMs : prevState.lastChangedAtMs,
      },
    };
  }

  const { signature, hasValidSensorOrHeartbeat } =
    buildTelemetrySignature(data);

  if (prevState.lastSignature === null) {
    if (!hasValidSensorOrHeartbeat) {
      return {
        online: false,
        nextState: { lastSignature: null, lastChangedAtMs: 0 },
      };
    }
    // Tanpa timestamp server (last_seen/updated_at), snapshot awal harus menunggu 1 perubahan nyata
    return {
      online: false,
      nextState: { lastSignature: signature, lastChangedAtMs: 0 },
    };
  }

  if (signature !== prevState.lastSignature) {
    return {
      online: true,
      nextState: { lastSignature: signature, lastChangedAtMs: nowMs },
    };
  }

  if (prevState.lastChangedAtMs <= 0) {
    return {
      online: false,
      nextState: prevState,
    };
  }

  const online = nowMs - prevState.lastChangedAtMs <= timeoutMs;
  return {
    online,
    nextState: {
      lastSignature: prevState.lastSignature,
      lastChangedAtMs: prevState.lastChangedAtMs,
    },
  };
}

export function mergeFirebaseSseEvent(
  current: FirebaseStickData | null,
  eventType: "put" | "patch",
  rawDataJson: string
): FirebaseStickData | null {
  try {
    const parsed = JSON.parse(rawDataJson) as {
      path?: string;
      data?: unknown;
    } | null;
    if (!parsed || typeof parsed !== "object") return current;

    const path = typeof parsed.path === "string" ? parsed.path : "/";
    const payload = parsed.data;

    if (path === "/" || path === "") {
      if (payload === null || payload === undefined) {
        return eventType === "put" ? null : current;
      }
      if (typeof payload !== "object") return current;
      if (eventType === "put") {
        return { ...(payload as FirebaseStickData) };
      }
      return {
        ...(current || {}),
        ...(payload as FirebaseStickData),
      };
    }

    const cleanKey = path.replace(/^\/+/, "").split("/")[0];
    if (!cleanKey) return current;

    const next: Record<string, unknown> = { ...(current || {}) };
    if (payload === null && eventType === "put") {
      delete next[cleanKey];
    } else {
      next[cleanKey] = payload;
    }
    return next as FirebaseStickData;
  } catch {
    return current;
  }
}

export function createButtonDedupState(): ButtonDedupState {
  return {
    initialized: false,
    lastSeq: null,
    lastTs: 0,
  };
}

export function shouldProcessStickButtonEvent(
  state: ButtonDedupState,
  aksiTombol?: string,
  aksiTs?: number,
  aksiSeq?: number
): { shouldTrigger: boolean; nextState: ButtonDedupState } {
  const nextSeq = typeof aksiSeq === "number" ? aksiSeq : state.lastSeq;
  const nextTs = typeof aksiTs === "number" ? aksiTs : state.lastTs;

  if (!state.initialized) {
    return {
      shouldTrigger: false,
      nextState: {
        initialized: true,
        lastSeq: typeof aksiSeq === "number" ? aksiSeq : null,
        lastTs: typeof aksiTs === "number" ? aksiTs : 0,
      },
    };
  }

  const cleanAction = (aksiTombol || "").trim();
  if (!cleanAction) {
    return {
      shouldTrigger: false,
      nextState: {
        initialized: true,
        lastSeq: nextSeq,
        lastTs: nextTs,
      },
    };
  }

  const seqChanged =
    typeof aksiSeq === "number" && aksiSeq !== state.lastSeq;
  const tsChanged =
    typeof aksiTs === "number" && aksiTs > 0 && aksiTs !== state.lastTs;

  if (!seqChanged && !tsChanged) {
    return {
      shouldTrigger: false,
      nextState: state,
    };
  }

  return {
    shouldTrigger: true,
    nextState: {
      initialized: true,
      lastSeq: typeof aksiSeq === "number" ? aksiSeq : state.lastSeq,
      lastTs: typeof aksiTs === "number" ? aksiTs : state.lastTs,
    },
  };
}

export function resolveStickActionTransition(
  aksiTombol: string,
  opts: { isSpeaking: boolean; isListening: boolean }
): StickActionTransition {
  const upper = (aksiTombol || "").trim().toUpperCase();
  if (!upper) {
    return {
      effect: "noop",
      cancelCurrentSpeech: false,
      stopContinuousMic: false,
    };
  }

  if (upper === "HOLD_VOICE_AI" || upper === "VOICE_HOLD") {
    return {
      effect: "start_ptt_listen",
      cancelCurrentSpeech: true,
      stopContinuousMic: true,
    };
  }

  if (
    upper === "SCAN_2X_FOTO" ||
    upper === "SCAN_KAMERA" ||
    upper === "SCAN_KAMERA_NO_FOTO"
  ) {
    return {
      effect: "capture_vision",
      cancelCurrentSpeech: true,
      stopContinuousMic: true,
    };
  }

  if (isStickSosAction(upper)) {
    return {
      effect: "trigger_sos",
      cancelCurrentSpeech: true,
      stopContinuousMic: true,
      spokenPrompt: "Tombol darurat SOS aktif. Keluarga telah dihubungi.",
    };
  }

  if (upper === "BATALKAN_ALARM" || upper === "CLEAR_ALARM") {
    return {
      effect: "cancel_fall_alarm",
      cancelCurrentSpeech: opts.isSpeaking || true,
      stopContinuousMic: false,
      spokenPrompt: "Alarm darurat dibatalkan. Kondisi aman.",
    };
  }

  if (upper === "STATUS_1X" || upper === "AMAN") {
    return {
      effect: "announce_status",
      cancelCurrentSpeech: opts.isSpeaking,
      stopContinuousMic: false,
    };
  }

  return {
    effect: "noop",
    cancelCurrentSpeech: false,
    stopContinuousMic: opts.isListening && false,
  };
}

export function hydrateSessionAccount(rawJson: string | null): UserAccount | null {
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as Partial<UserAccount> | null;
    if (!parsed || typeof parsed !== "object" || !parsed.email) {
      return null;
    }
    const cleanStickName = (parsed.stickUserName || "Budi").replace(
      /^Tongkat\s+/i,
      ""
    );
    const homeAddress =
      typeof parsed.homeAddress === "string" && parsed.homeAddress.trim()
        ? parsed.homeAddress.trim()
        : undefined;

    return {
      fullName: parsed.fullName || "Keluarga",
      email: parsed.email,
      password: parsed.password || "",
      stickUserName: cleanStickName,
      deviceName: cleanStickName,
      stickCode: (parsed.stickCode || DEFAULT_STICK_CODE)
        .trim()
        .toUpperCase(),
      accountMode: parsed.accountMode === "pengguna" ? "pengguna" : "keluarga",
      ...(homeAddress ? { homeAddress } : {}),
      ...(parsed.avatarUrl ? { avatarUrl: parsed.avatarUrl } : {}),
    };
  } catch {
    return null;
  }
}
