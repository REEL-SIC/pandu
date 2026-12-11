import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_RECOMMENDATIONS,
  deduplicatePlaceCandidates,
  detectAvoidMajorRoads,
  evaluateSafestRoute,
  isExplicitEmergencySosSpeech,
  normalizePlaceSearchQuery,
  parseFallbackIntent,
  resolveOverpassFilter,
  type CandidateWalkingRoute,
} from "../src/lib/pandu-conversation.ts";
import type { RouteRecommendation } from "../src/types/pandu.ts";

test("isExplicitEmergencySosSpeech never hijacks polite route requests containing tolong", () => {
  assert.equal(isExplicitEmergencySosSpeech("tolong carikan masjid terdekat"), false);
  assert.equal(
    isExplicitEmergencySosSpeech("tolong carikan rute ke masjid terdekat yang tidak lewat jalan raya"),
    false
  );
  assert.equal(isExplicitEmergencySosSpeech("tolong antar ke Alun-Alun Kota Nganjuk"), false);
  assert.equal(isExplicitEmergencySosSpeech("tolong saya jatuh darurat"), true);
  assert.equal(isExplicitEmergencySosSpeech("SOS kirim bantuan"), true);
});

test("detectAvoidMajorRoads, normalizePlaceSearchQuery & resolveOverpassFilter handle natural Indonesian phrasing", () => {
  assert.equal(
    detectAvoidMajorRoads("Tolong carikan rute ke masjid terdekat yang tidak lewat jalan raya"),
    true
  );
  assert.equal(detectAvoidMajorRoads("cari masjid terdekat"), false);

  assert.equal(
    normalizePlaceSearchQuery("aku mau sholat nih cariin masjid terdekat yang tidak lewat jalan raya"),
    "masjid"
  );
  assert.equal(
    normalizePlaceSearchQuery("aku kebelet toilet umum terdekat di mana ya?"),
    "toilet umum"
  );
  assert.equal(
    normalizePlaceSearchQuery("pengen jalan ke Alun-Alun Kota Nganjuk"),
    "Alun-Alun Kota Nganjuk"
  );

  const filter = resolveOverpassFilter("toilet umum", { lat: -6.89, lng: 107.61 });
  assert.ok(filter?.includes('"amenity"="toilets"'));
});

test("deduplicatePlaceCandidates keeps distinct unnamed Overpass POIs >35m apart and drops true duplicates <35m", () => {
  const origin = { lat: -6.89, lng: 107.61 };
  const deduped = deduplicatePlaceCandidates(
    [
      { lat: -6.891, lng: 107.61, placeName: "Toilet Umum", address: "Jl. A" },
      { lat: -6.89105, lng: 107.61005, placeName: "Toilet Umum", address: "Jl. A" },
      { lat: -6.895, lng: 107.612, placeName: "Toilet Umum", address: "Jl. B" },
    ],
    origin,
    5000
  );
  assert.equal(deduped.length, 2);
  assert.notEqual(deduped[0].placeName, deduped[1].placeName);
  assert.equal(MAX_RECOMMENDATIONS, 3);
});

test("evaluateSafestRoute scores 40/40/20 MCDM, ignores straight continue steps as turns, avoids NaN on 1 route, and honors soft avoidMajorRoads", () => {
  const candidates: CandidateWalkingRoute[] = [
    {
      label: "Rute 1",
      distanceM: 320,
      durationSec: 260,
      geometry: [[-6.89, 107.61], [-6.892, 107.612]],
      directions: [{ instruction: "Lurus terus", distanceM: 320, distLabel: "320 meter" }],
      stepsMeta: [
        { type: "depart", modifier: "straight", streetName: "Jl. Raya Dago", distanceM: 120 },
        { type: "turn", modifier: "left", streetName: "Jl. Raya Utara", distanceM: 100 },
        { type: "turn", modifier: "right", streetName: "Jl. Protokol", distanceM: 60 },
        { type: "turn", modifier: "left", streetName: "Jl. Melati", distanceM: 40 },
        { type: "arrive", modifier: "straight", streetName: "Jl. Melati", distanceM: 0 },
      ],
    },
    {
      label: "Rute 2",
      distanceM: 360,
      durationSec: 290,
      geometry: [[-6.89, 107.61], [-6.891, 107.613], [-6.892, 107.612]],
      directions: [{ instruction: "Masuk komplek", distanceM: 360, distLabel: "360 meter" }],
      stepsMeta: [
        { type: "depart", modifier: "straight", streetName: "Gang Mawar", distanceM: 150 },
        { type: "new name", modifier: "straight", streetName: "Jl. Komplek Asri", distanceM: 150 },
        { type: "turn", modifier: "right", streetName: "Taman Kota", distanceM: 60 },
        { type: "arrive", modifier: "straight", streetName: "Taman Kota", distanceM: 0 },
      ],
    },
  ];

  const evaluated = evaluateSafestRoute(candidates, { avoidMajorRoads: true });
  assert.equal(evaluated.winner.label, "Rute 2");
  assert.equal(evaluated.winner.isWinner, true);
  assert.equal(evaluated.winner.turnCount, 1);
  assert.equal(evaluated.winner.majorRoadCount, 0);
  assert.ok(evaluated.winner.safetyScore > evaluated.summaries[1].safetyScore);
  assert.ok(evaluated.winner.safetyReason.toLowerCase().includes("belokan"));

  // Single route anti-NaN & 0m safety
  const single = evaluateSafestRoute([candidates[1]], { avoidMajorRoads: true });
  assert.equal(Number.isNaN(single.winner.safetyScore), false);
  assert.ok(single.winner.safetyScore >= 50 && single.winner.safetyScore <= 100);

  // All routes on Jl. Raya with avoidMajorRoads -> soft fallback (still returns winner, explains honestly)
  const allMajor = evaluateSafestRoute([candidates[0]], { avoidMajorRoads: true });
  assert.equal(allMajor.allTouchMajorRoad, true);
  assert.ok(allMajor.winner.safetyReason.toLowerCase().includes("jalan raya"));
});

test("parseFallbackIntent resolves follow-up choice, superlative selection, and avoidMajorRoads", () => {
  const pending: RouteRecommendation[] = [
    {
      rank: 1,
      placeName: "Masjid Al-Ikhlas",
      address: "Jl. Melati",
      destCoords: { lat: -6.891, lng: 107.611 },
      distanceM: 220,
      distLabel: "220 meter",
      durationMin: 3,
      durationLabel: "3 menit",
      steps: 305,
      safetyScore: 86,
      safetyLabel: "Cukup Aman",
      firstStepText: "Belok kiri ke Jl. Melati.",
      directions: [],
    },
    {
      rank: 2,
      placeName: "Masjid Agung",
      address: "Gang Kenanga",
      destCoords: { lat: -6.893, lng: 107.612 },
      distanceM: 310,
      distLabel: "310 meter",
      durationMin: 4,
      durationLabel: "4 menit",
      steps: 430,
      safetyScore: 95,
      safetyLabel: "Sangat Aman",
      firstStepText: "Lurus terus di Gang Kenanga.",
      directions: [],
    },
  ];
  assert.deepEqual(parseFallbackIntent("yang kedua aja", pending, []), {
    intent: "select_recommendation",
    selectedRank: 2,
    avoidMajorRoads: false,
  });
  assert.deepEqual(parseFallbackIntent("yang paling aman yang mana?", pending, []), {
    intent: "ask_recommendation_detail",
    selectedRank: 2,
    avoidMajorRoads: false,
  });
  assert.deepEqual(
    parseFallbackIntent(
      "aku mau sholat cariin masjid terdekat yang tidak lewat jalan raya",
      pending,
      []
    ),
    {
      intent: "find_place",
      searchQuery: "masjid",
      avoidMajorRoads: true,
    }
  );
});
