import type {
  Coords,
  DirectionStep,
  FavoritePlaceSummary,
  PanduIntentType,
  RouteAlternativeSummary,
  RouteRecommendation,
} from "../types/pandu.ts";

export const MAX_RECOMMENDATIONS = 3;
export const MAX_HISTORY_TURNS = 6;

export interface PlaceCandidateInput {
  lat: number;
  lng: number;
  placeName: string;
  address: string;
}

export interface RouteStepMeta {
  type: string;
  modifier: string;
  streetName: string;
  distanceM: number;
  isMajorWaytype?: boolean;
  isQuietWaytype?: boolean;
}

export interface CandidateWalkingRoute {
  label: string;
  distanceM: number;
  durationSec: number;
  geometry: [number, number][];
  directions: DirectionStep[];
  stepsMeta: RouteStepMeta[];
}

export interface EvaluateSafestRouteResult {
  winnerIndex: number;
  winner: RouteAlternativeSummary;
  summaries: RouteAlternativeSummary[];
  allTouchMajorRoad: boolean;
}

export interface FallbackIntentResult {
  intent: PanduIntentType;
  searchQuery?: string;
  selectedRank?: number;
  favoriteName?: string;
  avoidMajorRoads?: boolean;
}

const MAJOR_ROAD_REGEX =
  /\b(raya|arteri|by\s*pass|bypass|utama|protokol|tol|flyover|underpass|nasional|provinsi|lingkar)\b/i;
const QUIET_ROAD_REGEX =
  /\b(gang|gg\.?|komplek|kompleks|perum|perumahan|taman|trotoar|lorong|kampung|pedestrian)\b/i;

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

function formatDistLabel(distanceM: number): string {
  if (distanceM >= 1000) {
    return `${(distanceM / 1000).toFixed(1).replace(".", ",")} kilometer`;
  }
  return `${Math.max(1, Math.round(distanceM))} meter`;
}

export function isExplicitEmergencySosSpeech(transcript: string): boolean {
  const lower = transcript.trim().toLowerCase();
  if (!lower) return false;

  // Polite requests containing "tolong ..." MUST never hijack into SOS
  if (
    /\btolong\s+(?:dong\s+|nih\s+|bantu\s+)?(?:cari|carikan|cariin|antar|antarkan|arahkan|tunjukkan|tunjukin|lihat|cek|jelaskan|baca|carilah)\b/i.test(
      lower
    )
  ) {
    return false;
  }

  return (
    /^(?:tolong|minta tolong|darurat|sos)\b[!.\s]*$/i.test(lower) ||
    /\b(?:tolong\s+(?:saya|kami|aku)|minta\s+tolong|keadaan\s+darurat|kirim\s+sos|darurat|kecelakaan|terjatuh|pingsan|bahaya\s+darurat)\b/i.test(
      lower
    ) ||
    /\bsos\b/i.test(lower)
  );
}

export function detectAvoidMajorRoads(transcript: string): boolean {
  return /(?:tidak|nggak|gak|ga|jangan|tanpa|hindari|selain|bukan)\s+(?:yang\s+)?(?:lewat|melewati|melalui|masuk)?\s*(?:jalan\s+raya|jl\.?\s*raya|jalan\s+besar|arteri|protokol|jalan\s+utama|bypass)/i.test(
    transcript
  );
}

export function normalizePlaceSearchQuery(raw: string): string {
  let cleaned = raw
    .replace(/[?.!,]+/g, " ")
    // Strip road-preference tail first
    .replace(
      /\b(?:yang\s+)?(?:tidak|nggak|gak|ga|jangan|tanpa|hindari)\s+(?:lewat|melewati|melalui)?\s*(?:jalan\s+raya|jl\.?\s*raya|jalan\s+besar|arteri|protokol|jalan\s+utama|bypass)\b/gi,
      " "
    )
    // Strip conversational Indonesian opening fillers
    .replace(
      /\b(?:hei|hai|halo|pandu|tolong|mohon|dong|nih|ya|sih|aku|saya|gw|gue|lagi|pengen|ingin|mau|butuh|kebelet|perlu)\b/gi,
      " "
    )
    // Strip routing verbs / prepositions
    .replace(
      /\b(?:cariin|carikan|cari|antar|antarkan|arahkan|tuntun|tunjukkan|tunjukin|pergi|jalan\s+kaki|jalan|menuju|rute(?:\s+teraman|\s+aman)?|ke|di\s+mana|dimana)\b/gi,
      " "
    )
    // Strip proximity qualifiers
    .replace(
      /\b(?:yang\s+)?(?:paling\s+)?(?:terdekat|dekat|sekitar(?:\s+sini)?|di\s+dekat(?:\s+sini)?|dari\s+sini|di\s+sini|umumnya)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();

  // Map common activity cues when explicit noun isn't present or alongside cue
  if (/^\s*(?:sholat|salat|solat|jumatan)\s*$/i.test(cleaned)) {
    return "masjid";
  }
  cleaned = cleaned.replace(/\b(?:buat|untuk)\s+(?:sholat|salat|solat)\b/gi, " ").trim();
  cleaned = cleaned.replace(/\b(?:sholat|salat|solat)\b/gi, " ").replace(/\s+/g, " ").trim();

  if (/^\s*(?:buang\s+air(?:\s+kecil|\s+besar)?|pipis|kencing|wc|toilet)\s*$/i.test(cleaned)) {
    return "toilet umum";
  }

  return cleaned || raw.trim();
}

export function resolveOverpassFilter(query: string, origin: Coords): string | null {
  const lower = query.toLowerCase();
  if (/\b(masjid|mushola|musala|musholla|surau)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="place_of_worship"]["religion"="muslim"];`;
  }
  if (/\b(gereja)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="place_of_worship"]["religion"="christian"];`;
  }
  if (/\b(toilet|wc|kamar\s+mandi|mck)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="toilets"];`;
  }
  if (/\b(taman|park|alun)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["leisure"="park"];`;
  }
  if (/\b(apotek|farmasi)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="pharmacy"];`;
  }
  if (/\b(rumah sakit|rs)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="hospital"];`;
  }
  if (/\b(puskesmas|klinik)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="clinic"];`;
  }
  if (/\b(atm|bank)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["amenity"~"atm|bank"];`;
  }
  if (/\b(makan|restoran|rumah\s+makan|kafe|cafe|kuliner)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["amenity"~"restaurant|cafe|fast_food"];`;
  }
  if (/\b(minimarket|alfamart|indomaret|toko|warung)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["shop"~"convenience|supermarket"];`;
  }
  if (/\b(spbu|pom bensin|pertamina)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="fuel"];`;
  }
  if (/\b(halte|bus)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["highway"="bus_stop"];`;
  }
  if (/\b(stasiun)\b/.test(lower)) {
    return `nwr(around:5000,${origin.lat},${origin.lng})["railway"="station"];`;
  }
  return null;
}

export function deduplicatePlaceCandidates<T extends PlaceCandidateInput>(
  items: T[],
  origin: Coords,
  maxRadiusM = 5000
): Array<T & { straightM: number }> {
  const accepted: Array<T & { straightM: number }> = [];
  const nameCounts = new Map<string, number>();

  for (const item of items) {
    if (
      typeof item.lat !== "number" ||
      typeof item.lng !== "number" ||
      Number.isNaN(item.lat) ||
      Number.isNaN(item.lng)
    ) {
      continue;
    }

    const straightM = haversineMeters(origin, { lat: item.lat, lng: item.lng });
    if (straightM > maxRadiusM) continue;

    const tooClose = accepted.some(
      (existing) =>
        haversineMeters(
          { lat: existing.lat, lng: existing.lng },
          { lat: item.lat, lng: item.lng }
        ) < 35
    );
    if (tooClose) continue;

    let displayName = item.placeName.trim();
    const key = displayName.toLowerCase();
    const sameNameExists = accepted.some(
      (e) => e.placeName.trim().toLowerCase() === key
    );

    if (sameNameExists) {
      const addrStreet = item.address
        .split(",")
        .map((s) => s.trim())
        .find(
          (s) =>
            s.length > 2 &&
            s.toLowerCase() !== key &&
            !accepted.some((e) => e.placeName.toLowerCase().includes(s.toLowerCase()))
        );
      if (addrStreet) {
        displayName = `${displayName} (${addrStreet})`;
      } else {
        const nextNum = (nameCounts.get(key) || 1) + 1;
        nameCounts.set(key, nextNum);
        displayName = `${displayName} #${nextNum}`;
      }
    } else {
      nameCounts.set(key, 1);
    }

    accepted.push({
      ...item,
      placeName: displayName,
      straightM,
    });
  }

  return accepted;
}

function isActualTurn(step: RouteStepMeta): boolean {
  const t = (step.type || "").toLowerCase();
  const m = (step.modifier || "").toLowerCase();
  if (t === "depart" || t === "arrive" || t === "finish") return false;
  if (t === "roundabout" || t === "rotary" || t === "exit roundabout") return true;
  if ((t === "new name" || t === "continue") && (m === "" || m === "straight")) {
    return false;
  }
  return m !== "" && m !== "straight";
}

function inspectRouteMetrics(
  route: CandidateWalkingRoute,
  avoidMajorRoads: boolean
): {
  turnCount: number;
  roundaboutCount: number;
  majorRoadCount: number;
  quietRoadCount: number;
  roadQualityRatio: number;
  distanceM: number;
} {
  let turnCount = 0;
  let roundaboutCount = 0;
  let majorRoadCount = 0;
  let quietRoadCount = 0;
  let majorDistM = 0;
  let quietDistM = 0;

  const totalDistM = Math.max(1, route.distanceM);

  for (const st of route.stepsMeta) {
    const t = (st.type || "").toLowerCase();
    if (isActualTurn(st)) {
      turnCount++;
    }
    if (t === "roundabout" || t === "rotary") {
      roundaboutCount++;
    }

    const stepDist = Math.max(1, st.distanceM || 0);
    const isMajor =
      Boolean(st.isMajorWaytype) || MAJOR_ROAD_REGEX.test(st.streetName || "");
    const isQuiet =
      !isMajor &&
      (Boolean(st.isQuietWaytype) || QUIET_ROAD_REGEX.test(st.streetName || ""));

    if (isMajor) {
      majorRoadCount++;
      majorDistM += stepDist;
    } else if (isQuiet) {
      quietRoadCount++;
      quietDistM += stepDist;
    }
  }

  const majorShare = Math.min(1, majorDistM / totalDistM);
  const quietShare = Math.min(1, quietDistM / totalDistM);
  const majorUnitPenalty = avoidMajorRoads ? 0.34 : 0.22;
  const roadQualityRatio = Math.max(
    0.05,
    Math.min(
      1.0,
      0.82 -
        majorRoadCount * majorUnitPenalty -
        majorShare * (avoidMajorRoads ? 0.38 : 0.24) -
        roundaboutCount * 0.1 +
        Math.min(0.18, quietRoadCount * 0.045 + quietShare * 0.14)
    )
  );

  return {
    turnCount,
    roundaboutCount,
    majorRoadCount,
    quietRoadCount,
    roadQualityRatio,
    distanceM: totalDistM,
  };
}

export function evaluateSafestRoute(
  routes: CandidateWalkingRoute[],
  opts?: { avoidMajorRoads?: boolean }
): EvaluateSafestRouteResult {
  const avoidMajorRoads = Boolean(opts?.avoidMajorRoads);
  if (routes.length === 0) {
    const emptySummary: RouteAlternativeSummary = {
      rank: 1,
      label: "Rute 1",
      distanceM: 0,
      distLabel: "0 meter",
      durationMin: 1,
      turnCount: 0,
      majorRoadCount: 0,
      safetyScore: 85,
      safetyLabel: "Sangat Aman",
      safetyReason: "Lokasi tujuan berada di titik terdekat Anda",
      geometry: [],
      isWinner: true,
    };
    return {
      winnerIndex: 0,
      winner: emptySummary,
      summaries: [emptySummary],
      allTouchMajorRoad: false,
    };
  }

  const inspected = routes.map((r, idx) => ({
    idx,
    route: r,
    ...inspectRouteMetrics(r, avoidMajorRoads),
  }));

  const minTurns = Math.min(...inspected.map((x) => x.turnCount));
  const maxTurns = Math.max(...inspected.map((x) => x.turnCount));
  const minDist = Math.min(...inspected.map((x) => x.distanceM));
  const maxDist = Math.max(...inspected.map((x) => x.distanceM));

  const allTouchMajorRoad = inspected.every((x) => x.majorRoadCount > 0);

  const scored = inspected.map((item) => {
    const turnComfortAbs = Math.max(0, 1 - item.turnCount / 14);
    const turnRelative =
      maxTurns === minTurns
        ? 1.0
        : (maxTurns - item.turnCount) / (maxTurns - minTurns);
    const turnScore =
      routes.length === 1
        ? turnComfortAbs
        : 0.65 * turnRelative + 0.35 * turnComfortAbs;

    const roadScore = item.roadQualityRatio;

    const distRelative =
      maxDist === minDist
        ? 1.0
        : (maxDist - item.distanceM) / (maxDist - minDist);
    const distScore = routes.length === 1 ? 0.92 : distRelative;

    // 40% Minim Belokan + 40% Keamanan Jenis Jalan + 20% Efisiensi Jarak
    const totalScore = Math.max(
      10,
      Math.min(
        99,
        Math.round(turnScore * 40 + roadScore * 40 + distScore * 20)
      )
    );

    const safetyLabel =
      totalScore >= 82
        ? "Sangat Aman"
        : totalScore >= 65
          ? "Cukup Aman"
          : "Perlu Waspada";

    const reasons: string[] = [];
    reasons.push(
      item.turnCount <= 2
        ? `Minim belokan (${item.turnCount} belokan)`
        : `${item.turnCount} belokan`
    );
    if (item.majorRoadCount === 0) {
      reasons.push(
        item.quietRoadCount > 0
          ? "lewat jalan kecil/komplek & hindari Jl. Raya"
          : "menghindari Jl. Raya"
      );
    } else if (avoidMajorRoads && allTouchMajorRoad) {
      reasons.push(
        "semua rute melewati Jl. Raya, dipilih segmen jalan raya paling singkat"
      );
    } else {
      reasons.push(`${item.majorRoadCount} segmen jalan raya/besar`);
    }

    const durationMin = Math.max(
      1,
      Math.round(Math.max(item.distanceM / 75, item.route.durationSec / 60))
    );

    return {
      idx: item.idx,
      turnCount: item.turnCount,
      majorRoadCount: item.majorRoadCount,
      distanceM: Math.round(item.distanceM),
      durationSec: item.route.durationSec,
      summaryBase: {
        label: item.route.label || `Rute ${item.idx + 1}`,
        distanceM: Math.round(item.distanceM),
        distLabel: formatDistLabel(item.distanceM),
        durationMin,
        turnCount: item.turnCount,
        majorRoadCount: item.majorRoadCount,
        safetyScore: totalScore,
        safetyLabel,
        safetyReason:
          reasons.join(", ").charAt(0).toUpperCase() +
          reasons.join(", ").slice(1),
        geometry: item.route.geometry,
      },
    };
  });

  // Sort winner first using MCDM score + deterministic tie-breakers
  scored.sort((a, b) => {
    if (b.summaryBase.safetyScore !== a.summaryBase.safetyScore) {
      return b.summaryBase.safetyScore - a.summaryBase.safetyScore;
    }
    if (a.majorRoadCount !== b.majorRoadCount) {
      return a.majorRoadCount - b.majorRoadCount;
    }
    if (a.turnCount !== b.turnCount) {
      return a.turnCount - b.turnCount;
    }
    if (a.distanceM !== b.distanceM) {
      return a.distanceM - b.distanceM;
    }
    return a.durationSec - b.durationSec;
  });

  const winnerIndex = scored[0].idx;
  const summaries: RouteAlternativeSummary[] = scored.map((s, orderIdx) => ({
    rank: orderIdx + 1,
    ...s.summaryBase,
    isWinner: orderIdx === 0,
  }));

  return {
    winnerIndex,
    winner: summaries[0],
    summaries,
    allTouchMajorRoad,
  };
}

export function scoreWalkingSafety(input: {
  distanceM: number;
  durationSec: number;
  turnCount: number;
  majorRoadCount: number;
  roundaboutCount: number;
  avoidMajorRoads?: boolean;
}): { penalty: number; safetyScore: number; safetyLabel: string } {
  const penalty =
    input.distanceM +
    input.turnCount * 45 +
    input.majorRoadCount * (input.avoidMajorRoads ? 360 : 190) +
    input.roundaboutCount * 240;

  const safetyScore = Math.max(
    45,
    Math.min(
      99,
      Math.round(
        100 -
          (input.turnCount * 2 +
            input.majorRoadCount * (input.avoidMajorRoads ? 14 : 8) +
            input.roundaboutCount * 12)
      )
    )
  );
  const safetyLabel =
    safetyScore >= 82
      ? "Sangat Aman"
      : safetyScore >= 65
        ? "Cukup Aman"
        : "Perlu Waspada";

  return { penalty, safetyScore, safetyLabel };
}

function matchRankNumber(lower: string, maxRank: number): number | null {
  const numMap: Array<[RegExp, number]> = [
    [/\b(1|satu|pertama|kesatu)\b/i, 1],
    [/\b(2|dua|kedua)\b/i, 2],
    [/\b(3|tiga|ketiga)\b/i, 3],
  ];
  for (const [re, rank] of numMap) {
    if (rank <= maxRank && re.test(lower)) return rank;
  }
  return null;
}

export function parseFallbackIntent(
  query: string,
  pendingRecommendations: RouteRecommendation[],
  favorites: FavoritePlaceSummary[],
  homeAddress?: string | null
): FallbackIntentResult {
  const trimmed = query.trim();
  const lower = trimmed.toLowerCase();
  const avoidMajorRoads = detectAvoidMajorRoads(trimmed);

  if (isExplicitEmergencySosSpeech(trimmed)) {
    return { intent: "sos" };
  }

  // Vision requests
  if (
    /\b(ada apa di depan|objek apa|lihat depan|cek depan|depan saya|kamera|baca kamera|jepret|deteksi objek)\b/i.test(
      lower
    )
  ) {
    return { intent: "vision" };
  }

  // Cancel navigation
  if (
    /\b(batalkan rute|batal navigasi|hentikan rute|stop navigasi|keluar navigasi)\b/i.test(
      lower
    )
  ) {
    return { intent: "cancel_nav" };
  }

  // Nav status
  if (/\b(sisa jarak|arah berikutnya|belokan selanjutnya|arah sekarang|masih jauh)\b/i.test(lower)) {
    return { intent: "nav_status" };
  }

  // Go home
  if (/\b(pulang|ke rumah|balik ke rumah|antar pulang)\b/i.test(lower)) {
    return {
      intent: "go_home",
      ...(homeAddress ? { searchQuery: homeAddress } : {}),
      avoidMajorRoads,
    };
  }

  // Save favorite
  const saveFavMatch = trimmed.match(
    /(?:simpan|tandai|jadikan)(?:\s+lokasi\s+ini|\s+tempat\s+ini|\s+ini)?\s+(?:jadi\s+|sebagai\s+)?favorit(?:\s+(?:bernama|namanya))?\s+(.+)/i
  );
  if (saveFavMatch?.[1]) {
    return { intent: "save_favorite", favoriteName: saveFavMatch[1].trim() };
  }

  // Follow-up when recommendations are pending
  if (pendingRecommendations.length > 0) {
    const isAskingDetail =
      /\b(mana|berapa|apakah|kenapa|mengapa|bagaimana|lewat jalan apa|yang paling)\b/i.test(
        lower
      ) || /\?$/.test(trimmed);

    if (isAskingDetail) {
      if (/\b(paling aman|teraman)\b/i.test(lower)) {
        const safest = [...pendingRecommendations].sort(
          (a, b) => b.safetyScore - a.safetyScore
        )[0];
        return {
          intent: "ask_recommendation_detail",
          selectedRank: safest.rank,
          avoidMajorRoads,
        };
      }
      if (/\b(paling dekat|terdekat)\b/i.test(lower) && !/\bcari|mau ke|antar\b/i.test(lower)) {
        const nearest = [...pendingRecommendations].sort(
          (a, b) => a.distanceM - b.distanceM
        )[0];
        return {
          intent: "ask_recommendation_detail",
          selectedRank: nearest.rank,
          avoidMajorRoads,
        };
      }
      const rankHint = matchRankNumber(lower, pendingRecommendations.length);
      if (rankHint) {
        return {
          intent: "ask_recommendation_detail",
          selectedRank: rankHint,
          avoidMajorRoads,
        };
      }
    }

    const explicitRank = matchRankNumber(lower, pendingRecommendations.length);
    if (
      explicitRank &&
      /\b(pilih|ambil|nomor|nomer|ke|yang|aja|saja|mulai|gas|pakai)\b/i.test(lower)
    ) {
      return {
        intent: "select_recommendation",
        selectedRank: explicitRank,
        avoidMajorRoads,
      };
    }

    const byName = pendingRecommendations.find((r) => {
      const tokens = r.placeName
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length >= 4);
      return (
        lower.includes(r.placeName.toLowerCase()) ||
        (tokens.length > 0 && tokens.every((tk) => lower.includes(tk)))
      );
    });
    if (byName) {
      return {
        intent: "select_recommendation",
        selectedRank: byName.rank,
        avoidMajorRoads,
      };
    }
  }

  // Favorite lookup
  const matchedFav = favorites.find(
    (f) =>
      lower.includes(f.name.toLowerCase()) ||
      (f.category && lower.includes(f.category.toLowerCase()) && /\bfavorit\b/i.test(lower))
  );
  if (matchedFav) {
    return {
      intent: "start_favorite",
      favoriteName: matchedFav.name,
      avoidMajorRoads,
    };
  }

  // Explicit route / place search triggers
  const hasPlaceTrigger =
    /\b(carikan|cariin|cari|rute|antar|antarkan|arahkan|tuntun|tunjukkan|mau ke|pergi ke|jalan ke|menuju|terdekat|sholat|salat|toilet|wc|kamar mandi|masjid|mushola|taman|apotek|rumah sakit|puskesmas|minimarket|alfamart|indomaret|spbu|halte|stasiun|alun)\b/i.test(
      lower
    );

  if (hasPlaceTrigger) {
    const cleaned = normalizePlaceSearchQuery(trimmed);
    return {
      intent: "find_place",
      searchQuery: cleaned,
      avoidMajorRoads,
    };
  }

  // Device / location / steps inquiry
  if (
    /\b(baterai|batre|batere|daya|jarak sensor|depan ada|status|aman|di mana|dimana|lokasi|posisi|alamat|jalan apa|sudah jalan|berapa langkah|berapa meter|berapa km)\b/i.test(
      lower
    )
  ) {
    return { intent: "device_status" };
  }

  return { intent: "chitchat" };
}
