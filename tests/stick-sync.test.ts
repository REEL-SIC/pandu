import test from "node:test";
import assert from "node:assert/strict";
import {
  createButtonDedupState,
  hydrateSessionAccount,
  isStickSosAction,
  isStickTelemetryFresh,
  mergeFirebaseSseEvent,
  parsePrediksiAiString,
  resolveStickActionTransition,
  shouldProcessStickButtonEvent,
} from "../src/lib/stick-sync.ts";

test("parsePrediksiAiString parses ESP32-CAM Edge AI label and confidence", () => {
  assert.deepEqual(parsePrediksiAiString("AI_WASPADA_JAUH_89"), {
    kelas: "WASPADA_JAUH",
    conf: 89,
  });
  assert.deepEqual(parsePrediksiAiString("AI_REBAH_96"), {
    kelas: "TERJATUH",
    conf: 96,
  });
  assert.equal(parsePrediksiAiString("AMAN"), null);
});

test("isStickSosAction matches all physical and fall SOS codes", () => {
  assert.equal(isStickSosAction("SOS"), true);
  assert.equal(isStickSosAction("SOS_PAKSA_3X_KLIK"), true);
  assert.equal(isStickSosAction("TERJATUH_30_DETIK"), true);
  assert.equal(isStickSosAction("HOLD_VOICE_AI"), false);
});

test("shouldProcessStickButtonEvent skips stale initial load, primes on empty TEL snapshot, and handles CAM reboot millis reset", () => {
  const s0 = createButtonDedupState();
  const init = shouldProcessStickButtonEvent(s0, "HOLD_VOICE_AI", 600000, 12);
  assert.equal(init.shouldTrigger, false);

  const dup = shouldProcessStickButtonEvent(init.nextState, "HOLD_VOICE_AI", 600000, 12);
  assert.equal(dup.shouldTrigger, false);

  const rebooted = shouldProcessStickButtonEvent(dup.nextState, "SCAN_2X_FOTO", 1500, 1);
  assert.equal(rebooted.shouldTrigger, true);

  const telOnlyInit = shouldProcessStickButtonEvent(
    createButtonDedupState(),
    undefined,
    undefined,
    undefined
  );
  assert.equal(telOnlyInit.shouldTrigger, false);
  assert.equal(telOnlyInit.nextState.initialized, true);
  const firstPress = shouldProcessStickButtonEvent(
    telOnlyInit.nextState,
    "HOLD_VOICE_AI",
    4500,
    1
  );
  assert.equal(firstPress.shouldTrigger, true);
});

test("isStickTelemetryFresh keeps stale initial snapshot offline until live update arrives, then stays online across uptime_ms heartbeats", () => {
  const s0 = { lastSignature: null, lastChangedAtMs: 0 };
  const initialStale = isStickTelemetryFresh(
    { latitude: -6.89, longitude: 107.61, jarak_cm: 120, uptime_ms: 4000 },
    s0,
    10_000,
    15_000
  );
  assert.equal(initialStale.online, false);

  const unchanged = isStickTelemetryFresh(
    { latitude: -6.89, longitude: 107.61, jarak_cm: 120, uptime_ms: 4000 },
    initialStale.nextState,
    12_000,
    15_000
  );
  assert.equal(unchanged.online, false);

  const p1 = isStickTelemetryFresh(
    { latitude: -6.89, longitude: 107.61, jarak_cm: 120, uptime_ms: 8000 },
    unchanged.nextState,
    14_000,
    15_000
  );
  assert.equal(p1.online, true);

  const p2 = isStickTelemetryFresh(
    { latitude: -6.89, longitude: 107.61, jarak_cm: 120, uptime_ms: 12000 },
    p1.nextState,
    26_000,
    15_000
  );
  assert.equal(p2.online, true);

  const stale = isStickTelemetryFresh(
    { latitude: -6.89, longitude: 107.61, jarak_cm: 120, uptime_ms: 12000 },
    p2.nextState,
    42_000,
    15_000
  );
  assert.equal(stale.online, false);
});

test("isStickTelemetryFresh immediately honors fresh Firebase server last_seen epoch", () => {
  const s0 = { lastSignature: null, lastChangedAtMs: 0 };
  const freshEpoch = isStickTelemetryFresh(
    { latitude: -6.89, longitude: 107.61, last_seen: 1_796_975_395_000 },
    s0,
    1_796_975_400_000,
    15_000
  );
  assert.equal(freshEpoch.online, true);

  const oldEpoch = isStickTelemetryFresh(
    { latitude: -6.89, longitude: 107.61, last_seen: 1_796_975_360_000 },
    s0,
    1_796_975_400_000,
    15_000
  );
  assert.equal(oldEpoch.online, false);
});

test("resolveStickActionTransition cancels TTS immediately on HOLD_VOICE_AI and handles STATUS_1X/BATALKAN_ALARM", () => {
  assert.deepEqual(
    resolveStickActionTransition("HOLD_VOICE_AI", { isSpeaking: true, isListening: false }),
    { effect: "start_ptt_listen", cancelCurrentSpeech: true, stopContinuousMic: true }
  );
  assert.deepEqual(
    resolveStickActionTransition("BATALKAN_ALARM", { isSpeaking: false, isListening: false }),
    {
      effect: "cancel_fall_alarm",
      cancelCurrentSpeech: true,
      stopContinuousMic: false,
      spokenPrompt: "Alarm darurat dibatalkan. Kondisi aman.",
    }
  );
});

test("resolveStickActionTransition stops continuous mic and cancels TTS for SCAN_2X_FOTO and SOS_PAKSA_3X_KLIK", () => {
  assert.deepEqual(
    resolveStickActionTransition("SCAN_2X_FOTO", { isSpeaking: true, isListening: true }),
    { effect: "capture_vision", cancelCurrentSpeech: true, stopContinuousMic: true }
  );
  assert.deepEqual(
    resolveStickActionTransition("SCAN_KAMERA_NO_FOTO", { isSpeaking: false, isListening: true }),
    { effect: "capture_vision", cancelCurrentSpeech: true, stopContinuousMic: true }
  );
  assert.deepEqual(
    resolveStickActionTransition("SOS_PAKSA_3X_KLIK", { isSpeaking: false, isListening: true }),
    {
      effect: "trigger_sos",
      cancelCurrentSpeech: true,
      stopContinuousMic: true,
      spokenPrompt: "Tombol darurat SOS aktif. Keluarga telah dihubungi.",
    }
  );
});

test("hydrateSessionAccount preserves homeAddress and strips Tongkat prefix", () => {
  const account = hydrateSessionAccount(
    JSON.stringify({
      email: "budi@gmail.com",
      fullName: "Budi",
      stickUserName: "Tongkat Pak Budi",
      stickCode: "p-067",
      homeAddress: "Jl. Merdeka No. 10, Bandung",
      accountMode: "pengguna",
    })
  );
  assert.equal(account?.homeAddress, "Jl. Merdeka No. 10, Bandung");
  assert.equal(account?.stickUserName, "Pak Budi");
  assert.equal(account?.stickCode, "P-067");
  assert.equal(account?.accountMode, "pengguna");
});

test("mergeFirebaseSseEvent merges root and nested patch payloads without dropping existing foto", () => {
  const base = { latitude: -6.89, foto: "data:image/jpeg;base64,ABC", jarak_cm: 120 };
  const patched = mergeFirebaseSseEvent(
    base,
    "patch",
    JSON.stringify({
      path: "/",
      data: { aksi_tombol: "HOLD_VOICE_AI", aksi_ts: 900, uptime_ms: 4000 },
    })
  );
  assert.equal(patched?.foto, "data:image/jpeg;base64,ABC");
  assert.equal(patched?.aksi_tombol, "HOLD_VOICE_AI");

  const nested = mergeFirebaseSseEvent(
    patched,
    "put",
    JSON.stringify({ path: "/jarak_cm", data: 55 })
  );
  assert.equal(nested?.jarak_cm, 55);
  assert.equal(nested?.foto, "data:image/jpeg;base64,ABC");
});
