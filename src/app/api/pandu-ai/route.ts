import { NextResponse } from "next/server";
import type {
  ConversationMessage,
  Coords,
  DirectionStep,
  FavoritePlaceSummary,
  PanduAction,
  PanduAiResponse,
  RouteAlternativeSummary,
  RouteRecommendation,
} from "@/types/pandu";
import {
  MAX_HISTORY_TURNS,
  MAX_RECOMMENDATIONS,
  deduplicatePlaceCandidates,
  detectAvoidMajorRoads,
  evaluateSafestRoute,
  normalizePlaceSearchQuery,
  parseFallbackIntent,
  resolveOverpassFilter,
  type CandidateWalkingRoute,
  type RouteStepMeta,
} from "@/lib/pandu-conversation";

export const runtime = "nodejs";

interface PanduAiRequest {
  action: PanduAction;
  foto?: string;
  query?: string;
  destination?: string;
  destCoords?: Coords;
  coords?: Coords;
  avoidMajorRoads?: boolean;
  history?: ConversationMessage[];
  pendingRecommendations?: RouteRecommendation[];
  favorites?: FavoritePlaceSummary[];
  telemetry?: {
    stickCode?: string;
    stickUserName?: string;
    isOnline?: boolean;
    gpsActive?: boolean;
    address?: string | null;
    battery?: number | null;
    jarakCm?: number | null;
    objekSekitar?: string;
    edgeAiLabel?: string;
    tujuan?: string | null;
    walkedDistanceM?: number;
    walkedSteps?: number;
    homeAddress?: string | null;
    activeNavPlace?: string | null;
    activeNavRemainingM?: number | null;
    activeNavNextStep?: string | null;
  };
}

function cleanSpeechText(raw: string): string {
  return raw
    .replace(/[*#_`~>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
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

function estimateSteps(distanceM: number): number {
  return Math.max(1, Math.round(distanceM / 0.72));
}

function cleanPlaceParts(displayName: string): string[] {
  return displayName
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !/^\d+[a-zA-Z]?$/.test(p));
}

function stripDataUrlPrefix(dataUrl: string): {
  mimeType: string;
  base64: string;
} {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], base64: match[2] };
  }
  return { mimeType: "image/jpeg", base64: dataUrl };
}

function translateOsrmStep(step: {
  distance?: number;
  name?: string;
  maneuver?: {
    type?: string;
    modifier?: string;
    location?: [number, number];
  };
}): DirectionStep {
  const distM = Math.max(1, Math.round(step.distance || 0));
  const distLabel = formatDistanceLabel(distM);
  const street = (step.name || "").trim();
  const streetSuffix = street ? ` ke ${street}` : "";
  const onStreetSuffix = street ? ` di ${street}` : "";
  const type = (step.maneuver?.type || "").toLowerCase();
  const mod = (step.maneuver?.modifier || "").toLowerCase();

  const modMap: Record<string, string> = {
    left: "Belok kiri",
    "slight left": "Serong kiri",
    "sharp left": "Belok tajam ke kiri",
    right: "Belok kanan",
    "slight right": "Serong kanan",
    "sharp right": "Belok tajam ke kanan",
    uturn: "Putar balik",
    straight: "Lurus terus",
  };

  let actionText = "Ikuti jalur pejalan kaki";
  if (type === "depart") {
    actionText = `Mulai berjalan${onStreetSuffix}`;
  } else if (type === "arrive") {
    actionText = `Anda telah tiba di tujuan${street ? ` (${street})` : ""}`;
  } else if (type === "roundabout" || type === "rotary") {
    actionText = `Masuk bundaran lalu ${modMap[mod]?.toLowerCase() || "lanjutkan"}${streetSuffix}`;
  } else if (type === "new name" || type === "continue") {
    actionText =
      mod && mod !== "straight" && modMap[mod]
        ? `${modMap[mod]}${streetSuffix}`
        : `Lanjutkan berjalan${onStreetSuffix}`;
  } else if (modMap[mod]) {
    actionText = `${modMap[mod]}${streetSuffix}`;
  } else if (street) {
    actionText = `Ikuti jalur${onStreetSuffix}`;
  }

  const instruction =
    type === "arrive" ? actionText : `${actionText} sejauh ${distLabel}.`;

  const loc = step.maneuver?.location;
  const location =
    Array.isArray(loc) && loc.length >= 2
      ? { lat: loc[1], lng: loc[0] }
      : undefined;

  return {
    instruction,
    distanceM: distM,
    distLabel,
    location,
  };
}

function mapOrsTypeToModifier(orsType?: number): {
  type: string;
  modifier: string;
} {
  switch (orsType) {
    case 0:
      return { type: "turn", modifier: "left" };
    case 1:
      return { type: "turn", modifier: "right" };
    case 2:
      return { type: "turn", modifier: "sharp left" };
    case 3:
      return { type: "turn", modifier: "sharp right" };
    case 4:
      return { type: "turn", modifier: "slight left" };
    case 5:
      return { type: "turn", modifier: "slight right" };
    case 6:
      return { type: "continue", modifier: "straight" };
    case 7:
    case 8:
      return { type: "roundabout", modifier: "straight" };
    case 9:
      return { type: "turn", modifier: "uturn" };
    case 10:
      return { type: "arrive", modifier: "straight" };
    case 11:
      return { type: "depart", modifier: "straight" };
    case 12:
      return { type: "turn", modifier: "slight left" };
    case 13:
      return { type: "turn", modifier: "slight right" };
    default:
      return { type: "continue", modifier: "straight" };
  }
}

async function fetchOrsCandidateRoutes(
  origin: Coords,
  dest: Coords
): Promise<CandidateWalkingRoute[] | null> {
  const orsKey = process.env.ORS_API_KEY?.trim();
  const straightM = haversineMeters(origin, dest);
  if (!orsKey || straightM >= 90_000) return null;

  try {
    const res = await fetch(
      "https://api.openrouteservice.org/v2/directions/foot-walking/geojson",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: orsKey,
        },
        body: JSON.stringify({
          coordinates: [
            [origin.lng, origin.lat],
            [dest.lng, dest.lat],
          ],
          alternative_routes: {
            target_count: 3,
            weight_factor: 1.4,
            share_factor: 0.6,
          },
          extra_info: ["waytype"],
          language: "id",
        }),
        signal: AbortSignal.timeout(7000),
      }
    );
    if (!res.ok) return null;

    const data = (await res.json()) as {
      features?: Array<{
        geometry?: { coordinates?: [number, number][] };
        properties?: {
          summary?: { distance?: number; duration?: number };
          extras?: {
            waytype?: { values?: Array<[number, number, number]> };
          };
          segments?: Array<{
            steps?: Array<{
              distance?: number;
              duration?: number;
              type?: number;
              name?: string;
              instruction?: string;
              way_points?: [number, number];
            }>;
          }>;
        };
      }>;
    };

    const features = data.features || [];
    if (features.length === 0) return null;

    const candidates: CandidateWalkingRoute[] = [];
    features.forEach((feat, idx) => {
      const rawCoords = feat.geometry?.coordinates || [];
      const geometry: [number, number][] = rawCoords.map(([lng, lat]) => [
        lat,
        lng,
      ]);
      const seg = feat.properties?.segments?.[0];
      const rawSteps = seg?.steps || [];
      const waytypeRanges = feat.properties?.extras?.waytype?.values || [];

      const findWaytypeForStep = (wp?: [number, number]) => {
        if (!wp || waytypeRanges.length === 0) return undefined;
        const hit = waytypeRanges.find(
          ([fromIdx, toIdx]) => wp[0] >= fromIdx && wp[0] <= toIdx
        );
        return hit?.[2];
      };

      const directions: DirectionStep[] = rawSteps.map((st) => {
        const distM = Math.max(1, Math.round(st.distance || 0));
        const wpIdx = st.way_points?.[0];
        const pt =
          typeof wpIdx === "number" && rawCoords[wpIdx]
            ? { lat: rawCoords[wpIdx][1], lng: rawCoords[wpIdx][0] }
            : undefined;
        return {
          instruction: cleanSpeechText(
            st.instruction ||
              `Lanjutkan jalan kaki sejauh ${formatDistanceLabel(distM)}.`
          ),
          distanceM: distM,
          distLabel: formatDistanceLabel(distM),
          ...(pt ? { location: pt } : {}),
        };
      });

      const stepsMeta: RouteStepMeta[] = rawSteps.map((st) => {
        const mapped = mapOrsTypeToModifier(st.type);
        const wt = findWaytypeForStep(st.way_points);
        // ORS waytype: 1=State Road, 2=Road (arterial/secondary), 3=Street, 7=Footway, 8=Steps
        return {
          type: mapped.type,
          modifier: mapped.modifier,
          streetName: (st.name || "").trim(),
          distanceM: Math.max(1, Math.round(st.distance || 0)),
          isMajorWaytype: wt === 1,
          isQuietWaytype: wt === 3 || wt === 7 || wt === 8,
        };
      });

      const distM = Math.max(
        1,
        Math.round(feat.properties?.summary?.distance || haversineMeters(origin, dest))
      );
      const durSec = Math.max(
        30,
        Math.round(feat.properties?.summary?.duration || distM / 1.2)
      );

      candidates.push({
        label: `Rute ${idx + 1}`,
        distanceM: distM,
        durationSec: durSec,
        geometry,
        directions,
        stepsMeta,
      });
    });

    return candidates.length > 0 ? candidates : null;
  } catch {
    return null;
  }
}

async function fetchOsrmCandidateRoutes(
  origin: Coords,
  dest: Coords,
  withAlternatives: boolean
): Promise<CandidateWalkingRoute[] | null> {
  try {
    const url =
      `https://router.project-osrm.org/route/v1/foot/${origin.lng},${origin.lat};${dest.lng},${dest.lat}` +
      `?overview=full&geometries=geojson&alternatives=${withAlternatives ? "true" : "false"}&steps=true`;

    const osrmRes = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!osrmRes.ok) return null;

    const osrmData = (await osrmRes.json()) as {
      routes?: Array<{
        distance: number;
        duration: number;
        geometry?: { coordinates?: [number, number][] };
        legs?: Array<{
          steps?: Array<{
            distance?: number;
            name?: string;
            maneuver?: {
              type?: string;
              modifier?: string;
              location?: [number, number];
            };
          }>;
        }>;
      }>;
    };

    const rawRoutes = osrmData.routes || [];
    if (rawRoutes.length === 0) return null;

    return rawRoutes.slice(0, 3).map((r, idx) => {
      const rawSteps = r.legs?.[0]?.steps || [];
      const directions = rawSteps.map(translateOsrmStep);
      const stepsMeta: RouteStepMeta[] = rawSteps.map((s) => ({
        type: (s.maneuver?.type || "continue").toLowerCase(),
        modifier: (s.maneuver?.modifier || "straight").toLowerCase(),
        streetName: (s.name || "").trim(),
        distanceM: Math.max(1, Math.round(s.distance || 0)),
      }));
      const geometry: [number, number][] = (
        r.geometry?.coordinates || []
      ).map(([lng, lat]) => [lat, lng]);

      return {
        label: `Rute ${idx + 1}`,
        distanceM: Math.max(1, Math.round(r.distance || 0)),
        durationSec: Math.max(30, Math.round(r.duration || 0)),
        geometry,
        directions,
        stepsMeta,
      };
    });
  } catch {
    return null;
  }
}

async function getWalkingMetrics(
  origin: Coords,
  dest: Coords,
  opts?: { withAlternatives?: boolean; avoidMajorRoads?: boolean }
): Promise<{
  distanceM: number;
  durationMin: number;
  steps: number;
  distLabel: string;
  durationLabel: string;
  safetyScore: number;
  safetyLabel: string;
  safetyReason: string;
  turnCount: number;
  majorRoadCount: number;
  geometry: [number, number][];
  alternatives?: RouteAlternativeSummary[];
  firstStepText: string;
  directions: DirectionStep[];
}> {
  const straightM = haversineMeters(origin, dest);
  const withAlts = Boolean(opts?.withAlternatives);
  const avoidMajor = Boolean(opts?.avoidMajorRoads);

  if (straightM < 15) {
    const arrivalStep: DirectionStep = {
      instruction: "Anda sudah berada tepat di titik tujuan.",
      distanceM: 0,
      distLabel: "0 meter",
      location: dest,
    };
    return {
      distanceM: 0,
      durationMin: 1,
      steps: 1,
      distLabel: "0 meter",
      durationLabel: "1 menit",
      safetyScore: 98,
      safetyLabel: "Sangat Aman",
      safetyReason: "Sudah berada di lokasi tujuan",
      turnCount: 0,
      majorRoadCount: 0,
      geometry: [
        [origin.lat, origin.lng],
        [dest.lat, dest.lng],
      ],
      ...(withAlts
        ? {
            alternatives: [
              {
                rank: 1,
                label: "Rute 1",
                distanceM: 0,
                distLabel: "0 meter",
                durationMin: 1,
                turnCount: 0,
                majorRoadCount: 0,
                safetyScore: 98,
                safetyLabel: "Sangat Aman",
                safetyReason: "Sudah berada di lokasi tujuan",
                geometry: [
                  [origin.lat, origin.lng],
                  [dest.lat, dest.lng],
                ],
                isWinner: true,
              },
            ],
          }
        : {}),
      firstStepText: arrivalStep.instruction,
      directions: [arrivalStep],
    };
  }

  let candidates: CandidateWalkingRoute[] | null = null;
  if (withAlts) {
    candidates = await fetchOrsCandidateRoutes(origin, dest);
  }
  if (!candidates) {
    candidates = await fetchOsrmCandidateRoutes(origin, dest, withAlts);
  }

  if (!candidates || candidates.length === 0) {
    const estDist = Math.max(15, Math.round(straightM * 1.25));
    const estDurSec = Math.round(estDist / 1.25);
    const fallbackGeom: [number, number][] = [
      [origin.lat, origin.lng],
      [dest.lat, dest.lng],
    ];
    const fallbackStep: DirectionStep = {
      instruction: `Ikuti jalur pejalan kaki menuju tujuan sejauh ${formatDistanceLabel(estDist)}.`,
      distanceM: estDist,
      distLabel: formatDistanceLabel(estDist),
      location: dest,
    };
    candidates = [
      {
        label: "Rute 1",
        distanceM: estDist,
        durationSec: estDurSec,
        geometry: fallbackGeom,
        directions: [fallbackStep],
        stepsMeta: [
          {
            type: "depart",
            modifier: "straight",
            streetName: "Jalur Pejalan Kaki",
            distanceM: estDist,
          },
        ],
      },
    ];
  }

  const mcdm = evaluateSafestRoute(candidates, { avoidMajorRoads: avoidMajor });
  const winnerRoute = candidates[mcdm.winnerIndex] || candidates[0];
  const distanceM = winnerRoute.distanceM;
  const durationMin = mcdm.winner.durationMin;
  const directions =
    winnerRoute.directions.length > 0
      ? winnerRoute.directions
      : [
          {
            instruction: `Ikuti jalur pejalan kaki menuju tujuan sejauh ${formatDistanceLabel(distanceM)}.`,
            distanceM,
            distLabel: formatDistanceLabel(distanceM),
            location: dest,
          },
        ];

  return {
    distanceM,
    durationMin,
    steps: estimateSteps(distanceM),
    distLabel: formatDistanceLabel(distanceM),
    durationLabel: formatDurationLabel(durationMin),
    safetyScore: mcdm.winner.safetyScore,
    safetyLabel: mcdm.winner.safetyLabel,
    safetyReason: mcdm.winner.safetyReason,
    turnCount: mcdm.winner.turnCount,
    majorRoadCount: mcdm.winner.majorRoadCount,
    geometry: winnerRoute.geometry,
    ...(withAlts ? { alternatives: mcdm.summaries } : {}),
    firstStepText: directions[0].instruction,
    directions,
  };
}

interface CategoryOverpassMatch {
  categoryLabel: string;
  filters: string[];
  excludeNonMuslim?: boolean;
}

function detectCategoryOverpassFilters(
  query: string
): CategoryOverpassMatch | null {
  const lower = normalizePlaceSearchQuery(query).toLowerCase().trim();
  if (!lower) return null;

  if (/^(masjid|mushola|musala|musholla|langgar|surau)$/.test(lower)) {
    return {
      categoryLabel: "Masjid",
      filters: [
        '["amenity"="place_of_worship"]["religion"="muslim"]',
        '["amenity"="place_of_worship"]',
      ],
      excludeNonMuslim: true,
    };
  }
  if (/^(apotek|apotik)$/.test(lower)) {
    return {
      categoryLabel: "Apotek",
      filters: ['["amenity"="pharmacy"]'],
    };
  }
  if (/^(minimarket|toko|warung|swalayan|alfamart|indomaret)$/.test(lower)) {
    return {
      categoryLabel: "Minimarket",
      filters: ['["shop"~"convenience|supermarket"]'],
    };
  }
  if (/^(taman|park)$/.test(lower)) {
    return {
      categoryLabel: "Taman",
      filters: ['["leisure"="park"]'],
    };
  }
  if (/^(mall|mal|plaza)$/.test(lower)) {
    return {
      categoryLabel: "Mall",
      filters: ['["shop"="mall"]'],
    };
  }
  if (/^(halte|stasiun|terminal)$/.test(lower)) {
    return {
      categoryLabel: "Halte / Stasiun",
      filters: [
        '["highway"="bus_stop"]',
        '["public_transport"="platform"]',
        '["amenity"="bus_station"]',
        '["railway"="station"]',
      ],
    };
  }
  if (/^(rumah sakit|rs|klinik|puskesmas)$/.test(lower)) {
    return {
      categoryLabel: "Rumah Sakit / Klinik",
      filters: ['["amenity"~"hospital|clinic|doctors"]'],
    };
  }
  if (/^(sekolah|kampus|universitas)$/.test(lower)) {
    return {
      categoryLabel: "Sekolah / Kampus",
      filters: ['["amenity"~"school|college|university"]'],
    };
  }
  if (/^(bank|atm)$/.test(lower)) {
    return {
      categoryLabel: "Bank / ATM",
      filters: ['["amenity"~"bank|atm"]'],
    };
  }
  if (/^(kafe|cafe|restoran|rumah makan)$/.test(lower)) {
    return {
      categoryLabel: "Kafe / Restoran",
      filters: ['["amenity"~"restaurant|cafe|fast_food"]'],
    };
  }
  if (/^(spbu|pom bensin|pertamina)$/.test(lower)) {
    return {
      categoryLabel: "SPBU",
      filters: ['["amenity"="fuel"]'],
    };
  }

  return null;
}

async function searchOverpass(
  origin: Coords,
  filters: string[],
  radiusM: number,
  categoryLabel = "Tempat",
  excludeNonMuslim = false
): Promise<Array<{ lat: string; lon: string; display_name: string }>> {
  if (filters.length === 0) return [];

  const nwrClauses = filters
    .map((f) => `nwr(around:${radiusM},${origin.lat},${origin.lng})${f};`)
    .join("");
  const overpassQuery = `[out:json][timeout:6];(${nwrClauses});out center tags 30;`;

  const endpoints = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
  ];

  let elements: Array<{
    lat?: number;
    lon?: number;
    center?: { lat: number; lon: number };
    tags?: { name?: string; "addr:street"?: string; religion?: string };
  }> = [];

  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "PanduSmartCane/1.0",
        },
        body: `data=${encodeURIComponent(overpassQuery)}`,
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { elements?: typeof elements };
      if (Array.isArray(data.elements)) {
        elements = data.elements;
        break;
      }
    } catch {
      // Coba mirror Overpass berikutnya jika timeout/error
    }
  }

  if (elements.length === 0) return [];

  // Prioritaskan tempat yang memiliki tags.name
  const sorted = [...elements].sort((a, b) => {
    const aHas = a.tags?.name?.trim() ? 1 : 0;
    const bHas = b.tags?.name?.trim() ? 1 : 0;
    return bHas - aHas;
  });

  const results: Array<{ lat: string; lon: string; display_name: string }> = [];
  for (const el of sorted) {
    if (
      excludeNonMuslim &&
      el.tags?.religion &&
      el.tags.religion.toLowerCase() !== "muslim"
    ) {
      continue;
    }

    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (typeof lat !== "number" || typeof lon !== "number") continue;

    const rawName = el.tags?.name?.trim();
    const street = el.tags?.["addr:street"]?.trim();
    const name = rawName
      ? rawName
      : street
        ? `${categoryLabel} di ${street}`
        : categoryLabel;

    results.push({
      lat: String(lat),
      lon: String(lon),
      display_name: street && rawName ? `${name}, ${street}` : name,
    });
  }

  return results;
}

async function searchOverpassNearby(
  query: string,
  origin: Coords
): Promise<Array<{ lat: string; lon: string; display_name: string }>> {
  const categoryMatch = detectCategoryOverpassFilters(query);
  if (categoryMatch) {
    const near = await searchOverpass(
      origin,
      categoryMatch.filters,
      2500,
      categoryMatch.categoryLabel,
      Boolean(categoryMatch.excludeNonMuslim)
    );
    if (near.length > 0) return near;
    return searchOverpass(
      origin,
      categoryMatch.filters,
      5000,
      categoryMatch.categoryLabel,
      Boolean(categoryMatch.excludeNonMuslim)
    );
  }

  const tagFilter = resolveOverpassFilter(query, origin);
  if (!tagFilter) return [];

  try {
    const overpassQuery = `[out:json][timeout:6];(${tagFilter});out center tags 30;`;
    const res = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "PanduSmartCane/1.0",
      },
      body: `data=${encodeURIComponent(overpassQuery)}`,
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      elements?: Array<{
        lat?: number;
        lon?: number;
        center?: { lat: number; lon: number };
        tags?: { name?: string; "addr:street"?: string };
      }>;
    };

    const results: Array<{ lat: string; lon: string; display_name: string }> =
      [];
    for (const el of data.elements || []) {
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (typeof lat !== "number" || typeof lon !== "number") continue;
      const fallbackLabel = query.charAt(0).toUpperCase() + query.slice(1);
      const rawName = el.tags?.name?.trim();
      const street = el.tags?.["addr:street"]?.trim();
      const name = rawName
        ? rawName
        : street
          ? `${fallbackLabel} di ${street}`
          : fallbackLabel;
      results.push({
        lat: String(lat),
        lon: String(lon),
        display_name: street && rawName ? `${name}, ${street}` : name,
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function reverseGeocodeServer(
  lat: number,
  lng: number
): Promise<string | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
      {
        headers: { "User-Agent": "PanduSmartCane/1.0" },
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { display_name?: string };
    if (!data?.display_name) return null;
    const parts = cleanPlaceParts(data.display_name);
    return parts.slice(0, 4).join(", ") || null;
  } catch {
    return null;
  }
}

async function callGemini(
  parts: Array<Record<string, unknown>>,
  opts?: { jsonMode?: boolean; maxTokens?: number }
): Promise<{ text: string; modelUsed: string } | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const candidateModels = Array.from(
    new Set(
      [
        process.env.GEMINI_MODEL?.trim(),
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash",
        "gemini-flash-lite-latest",
        "gemini-2.5-flash",
      ].filter((m): m is string => Boolean(m))
    )
  );

  for (const model of candidateModels) {
    try {
      const generationConfig: Record<string, unknown> = {
        maxOutputTokens: opts?.maxTokens || 500,
        temperature: opts?.jsonMode ? 0.2 : 0.35,
      };
      if (opts?.jsonMode) {
        generationConfig.responseMimeType = "application/json";
      }

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig,
          }),
          signal: AbortSignal.timeout(8000),
        }
      );

      if (!res.ok) continue;
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const rawText =
        data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || "")
          .join(" ")
          .trim() || "";
      if (rawText) {
        return {
          text: opts?.jsonMode ? rawText : cleanSpeechText(rawText),
          modelUsed: model,
        };
      }
    } catch {
      // Try next fallback model
    }
  }

  return null;
}

function hasValidGpsCoords(
  telemetry: PanduAiRequest["telemetry"],
  coords?: Coords
): coords is Coords {
  return Boolean(
    telemetry?.isOnline !== false &&
      telemetry?.gpsActive !== false &&
      coords &&
      typeof coords.lat === "number" &&
      typeof coords.lng === "number" &&
      !Number.isNaN(coords.lat) &&
      !Number.isNaN(coords.lng) &&
      !(coords.lat === 0 && coords.lng === 0)
  );
}

async function handleFindPlacesFlow(
  destQuery: string,
  origin: Coords,
  avoidMajorRoads: boolean
): Promise<{
  found: boolean;
  recommendations: RouteRecommendation[];
  text: string;
}> {
  const MAX_RADIUS_M = 5000;
  const cleanedQuery = normalizePlaceSearchQuery(destQuery) || destQuery;
  const categoryMatch = detectCategoryOverpassFilters(cleanedQuery);
  const latDelta = 5 / 111.32;
  const lngDelta =
    5 / (111.32 * Math.max(0.2, Math.cos((origin.lat * Math.PI) / 180)));
  const viewbox = `${origin.lng - lngDelta},${origin.lat + latDelta},${origin.lng + lngDelta},${origin.lat - latDelta}`;

  let geoData: Array<{ lat: string; lon: string; display_name: string }> = [];

  // Alur Hybrid:
  // 1) Kategori umum -> Overpass 2500m -> Overpass 5000m -> Fallback Nominatim
  if (categoryMatch) {
    geoData = await searchOverpass(
      origin,
      categoryMatch.filters,
      2500,
      categoryMatch.categoryLabel,
      Boolean(categoryMatch.excludeNonMuslim)
    );
    if (geoData.length === 0) {
      geoData = await searchOverpass(
        origin,
        categoryMatch.filters,
        5000,
        categoryMatch.categoryLabel,
        Boolean(categoryMatch.excludeNonMuslim)
      );
    }
  }

  // 2) Nama tempat spesifik (atau fallback jika Overpass kosong/timeout) -> Nominatim
  if (geoData.length === 0) {
    try {
      const boundedRes = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=10&countrycodes=id&bounded=1&viewbox=${encodeURIComponent(viewbox)}&q=${encodeURIComponent(cleanedQuery)}`,
        {
          headers: { "User-Agent": "PanduSmartCane/1.0" },
          signal: AbortSignal.timeout(7000),
        }
      );
      if (boundedRes.ok) {
        geoData = (await boundedRes.json()) as Array<{
          lat: string;
          lon: string;
          display_name: string;
        }>;
      }
    } catch {
      // Fallback ke pencarian Nominatim lebih luas di bawah
    }
  }

  if (geoData.length === 0) {
    try {
      const wideRes = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=8&countrycodes=id&viewbox=${encodeURIComponent(viewbox)}&q=${encodeURIComponent(cleanedQuery)}`,
        {
          headers: { "User-Agent": "PanduSmartCane/1.0" },
          signal: AbortSignal.timeout(7000),
        }
      );
      if (wideRes.ok) {
        geoData = (await wideRes.json()) as Array<{
          lat: string;
          lon: string;
          display_name: string;
        }>;
      }
    } catch {
      // ignore
    }
  }

  if (geoData.length === 0 && !categoryMatch) {
    geoData = await searchOverpassNearby(cleanedQuery, origin);
  }

  if (!geoData || geoData.length === 0) {
    return {
      found: false,
      recommendations: [],
      text: `Maaf, lokasi ${cleanedQuery} belum ditemukan dalam radius 5 kilometer dari posisi Anda.`,
    };
  }

  const rawCandidates = geoData
    .map((item) => {
      const lat = parseFloat(item.lat);
      const lng = parseFloat(item.lon);
      const parts = cleanPlaceParts(item.display_name);
      const placeName = parts[0] || cleanedQuery;
      const address = parts.slice(0, 3).join(", ") || placeName;
      return { lat, lng, placeName, address };
    })
    .filter((c) => !Number.isNaN(c.lat) && !Number.isNaN(c.lng));

  const deduped = deduplicatePlaceCandidates(rawCandidates, origin, MAX_RADIUS_M);
  if (deduped.length === 0) {
    return {
      found: false,
      recommendations: [],
      text: `Maaf, tidak ada lokasi ${cleanedQuery} dalam radius 5 kilometer dari posisi Anda saat ini.`,
    };
  }

  deduped.sort((a, b) => a.straightM - b.straightM);
  const topCandidates = deduped.slice(0, MAX_RECOMMENDATIONS + 1);

  // If strictly 1 exact place found (e.g. "Alun-Alun Kota Nganjuk"), run full 3-alternative MCDM routing directly
  if (topCandidates.length === 1) {
    const only = topCandidates[0];
    const destCoords = { lat: only.lat, lng: only.lng };
    const metrics = await getWalkingMetrics(origin, destCoords, {
      withAlternatives: true,
      avoidMajorRoads,
    });
    const rec: RouteRecommendation = {
      rank: 1,
      placeName: only.placeName,
      address: only.address,
      destCoords,
      distanceM: metrics.distanceM,
      distLabel: metrics.distLabel,
      durationMin: metrics.durationMin,
      durationLabel: metrics.durationLabel,
      steps: metrics.steps,
      safetyScore: metrics.safetyScore,
      safetyLabel: metrics.safetyLabel,
      safetyReason: metrics.safetyReason,
      turnCount: metrics.turnCount,
      majorRoadCount: metrics.majorRoadCount,
      geometry: metrics.geometry,
      alternatives: metrics.alternatives,
      firstStepText: metrics.firstStepText,
      directions: metrics.directions,
    };

    return {
      found: true,
      recommendations: [rec],
      text: `Rute teraman ke ${rec.placeName} dipilih dengan skor ${rec.safetyScore} persen, berjarak ${rec.distLabel} sekitar ${rec.durationLabel}. ${rec.safetyReason}. ${rec.firstStepText}`,
    };
  }

  // Flow A: Multiple POIs found -> evaluate quickly and present concise Top-3 safest/nearest options
  const enriched = await Promise.all(
    topCandidates.map(async (c) => {
      const destCoords = { lat: c.lat, lng: c.lng };
      const metrics = await getWalkingMetrics(origin, destCoords, {
        withAlternatives: false,
        avoidMajorRoads,
      });
      return {
        placeName: c.placeName,
        address: c.address,
        destCoords,
        distanceM: metrics.distanceM,
        distLabel: metrics.distLabel,
        durationMin: metrics.durationMin,
        durationLabel: metrics.durationLabel,
        steps: metrics.steps,
        safetyScore: metrics.safetyScore,
        safetyLabel: metrics.safetyLabel,
        safetyReason: metrics.safetyReason,
        turnCount: metrics.turnCount,
        majorRoadCount: metrics.majorRoadCount,
        geometry: metrics.geometry,
        firstStepText: metrics.firstStepText,
        directions: metrics.directions,
      };
    })
  );

  // Rank combining proximity & MCDM safety
  enriched.sort((a, b) => {
    const scoreA = a.distanceM - a.safetyScore * 2.5;
    const scoreB = b.distanceM - b.safetyScore * 2.5;
    return scoreA - scoreB;
  });

  const top3: RouteRecommendation[] = enriched
    .slice(0, MAX_RECOMMENDATIONS)
    .map((item, idx) => ({
      rank: idx + 1,
      ...item,
    }));

  const spokenList = top3
    .map(
      (r) =>
        `Nomor ${r.rank}, ${r.placeName}, jarak ${r.distLabel} sekitar ${r.durationLabel}, tingkat keamanan ${r.safetyLabel}.`
    )
    .join(" ");

  return {
    found: true,
    recommendations: top3,
    text: `Ada ${top3.length} pilihan ${cleanedQuery} terdekat. ${spokenList} Tahan tombol tongkat lalu sebutkan nomor atau nama tempatnya jika ingin berangkat.`,
  };
}

async function resolveLocationText(
  t: PanduAiRequest["telemetry"],
  coords?: Coords
): Promise<{
  stickConnected: boolean;
  gpsValid: boolean;
  locationStatusText: string;
}> {
  const stickConnected = t?.isOnline === true;
  const gpsValid = hasValidGpsCoords(t, coords);

  let resolvedLocation = (t?.address || "").trim();
  if (gpsValid && !resolvedLocation && coords) {
    const serverAddr = await reverseGeocodeServer(coords.lat, coords.lng);
    resolvedLocation =
      serverAddr ||
      `koordinat ${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`;
  }

  const locationStatusText = !stickConnected
    ? "Tidak tersedia (tongkat belum terhubung)"
    : !gpsValid
      ? "Tongkat terhubung, tetapi sinyal GPS belum terdeteksi"
      : resolvedLocation;

  return { stickConnected, gpsValid, locationStatusText };
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PanduAiRequest;

    // ================= 1. VISION =================
    if (body.action === "vision") {
      if (!body.foto || body.foto.length < 20) {
        return NextResponse.json<PanduAiResponse>(
          {
            ok: false,
            text: "Foto dari kamera ESP32-CAM belum tersedia.",
            error: "Foto dari ESP32-CAM belum tersedia.",
          },
          { status: 400 }
        );
      }

      const { mimeType, base64 } = stripDataUrlPrefix(body.foto);
      const jarakInfo =
        typeof body.telemetry?.jarakCm === "number"
          ? `Jarak sensor depan saat ini ${body.telemetry.jarakCm} sentimeter.`
          : "";

      const prompt =
        `Kamu adalah asisten suara Pandu untuk pengguna tunanetra di Indonesia. ` +
        `Jelaskan secara singkat, natural, dan aman dalam maksimal 2 kalimat bahasa Indonesia lisan tanpa markdown apa yang terlihat di depan kamera tongkat (objek, posisi kiri/tengah/kanan, tangga, kendaraan, atau jalur aman). ` +
        jarakInfo;

      const aiRes = await callGemini([
        { text: prompt },
        { inline_data: { mime_type: mimeType, data: base64 } },
      ]);

      const fallback =
        body.telemetry?.objekSekitar &&
        body.telemetry.objekSekitar !== "Menunggu data sensor..."
          ? `${body.telemetry.objekSekitar}. ${jarakInfo}`
          : `Kamera menangkap gambar di depan Anda. ${jarakInfo || "Tetap melangkah perlahan dan dengarkan suara sekitar."}`;

      return NextResponse.json<PanduAiResponse>({
        ok: true,
        actionType: "vision",
        intent: "vision",
        text: aiRes?.text || fallback,
        usedGemini: Boolean(aiRes),
        modelUsed: aiRes?.modelUsed,
      });
    }

    // ================= 2. ROUTE (Direct or Search) =================
    if (body.action === "route") {
      const destQuery = (body.destination || body.query || "").trim();
      const avoidMajorRoads =
        Boolean(body.avoidMajorRoads) || detectAvoidMajorRoads(destQuery);
      if (!destQuery && !body.destCoords) {
        return NextResponse.json<PanduAiResponse>(
          {
            ok: false,
            text: "Tujuan rute belum disebutkan.",
            error: "Tujuan rute belum disebutkan.",
          },
          { status: 400 }
        );
      }

      if (!hasValidGpsCoords(body.telemetry, body.coords)) {
        return NextResponse.json<PanduAiResponse>({
          ok: true,
          actionType: "speak",
          found: false,
          recommendations: [],
          text: "Sinyal GPS tongkat belum terhubung. Rute perjalanan tidak dapat dibuat sebelum lokasi GPS terdeteksi.",
        });
      }

      const origin = body.coords as Coords;
      if (
        body.destCoords &&
        typeof body.destCoords.lat === "number" &&
        typeof body.destCoords.lng === "number"
      ) {
        const placeName = destQuery || "Tujuan Pilihan";
        const metrics = await getWalkingMetrics(origin, body.destCoords, {
          withAlternatives: true,
          avoidMajorRoads,
        });
        const rec: RouteRecommendation = {
          rank: 1,
          placeName,
          address: placeName,
          destCoords: body.destCoords,
          distanceM: metrics.distanceM,
          distLabel: metrics.distLabel,
          durationMin: metrics.durationMin,
          durationLabel: metrics.durationLabel,
          steps: metrics.steps,
          safetyScore: metrics.safetyScore,
          safetyLabel: metrics.safetyLabel,
          safetyReason: metrics.safetyReason,
          turnCount: metrics.turnCount,
          majorRoadCount: metrics.majorRoadCount,
          geometry: metrics.geometry,
          alternatives: metrics.alternatives,
          firstStepText: metrics.firstStepText,
          directions: metrics.directions,
        };

        return NextResponse.json<PanduAiResponse>({
          ok: true,
          actionType: "start_nav",
          found: true,
          selectedRecommendation: rec,
          recommendations: [rec],
          text: `Rute teraman ke ${rec.placeName} dipilih dengan skor ${rec.safetyScore} persen, jarak ${rec.distLabel}, waktu tempuh ${rec.durationLabel}. ${rec.safetyReason}. ${rec.firstStepText}`,
        });
      }

      const placeRes = await handleFindPlacesFlow(
        destQuery,
        origin,
        avoidMajorRoads
      );
      return NextResponse.json<PanduAiResponse>({
        ok: true,
        actionType:
          placeRes.recommendations.length === 1 ? "start_nav" : "recommend",
        found: placeRes.found,
        recommendations: placeRes.recommendations,
        ...(placeRes.recommendations.length === 1
          ? { selectedRecommendation: placeRes.recommendations[0] }
          : {}),
        text: placeRes.text,
      });
    }

    // ================= 3. CONVERSE & CHAT =================
    const userQuestion = (body.query || "").trim();
    if (!userQuestion) {
      return NextResponse.json<PanduAiResponse>(
        {
          ok: false,
          text: "Pertanyaan suara kosong.",
          error: "Pertanyaan suara kosong.",
        },
        { status: 400 }
      );
    }

    const t = body.telemetry || {};
    const pendingRecs = Array.isArray(body.pendingRecommendations)
      ? body.pendingRecommendations
      : [];
    const favorites = Array.isArray(body.favorites) ? body.favorites : [];
    const history = Array.isArray(body.history)
      ? body.history.slice(-MAX_HISTORY_TURNS)
      : [];
    const { stickConnected, gpsValid, locationStatusText } =
      await resolveLocationText(t, body.coords);

    const walkedDistLabel =
      typeof t.walkedDistanceM === "number"
        ? formatDistanceLabel(t.walkedDistanceM)
        : "0 meter";
    const walkedStepsCount =
      typeof t.walkedSteps === "number" ? t.walkedSteps : 0;

    // Orchestrate intent with Gemini JSON (if key available) + deterministic fallback
    let resolvedIntent = parseFallbackIntent(
      userQuestion,
      pendingRecs,
      favorites,
      t.homeAddress
    );
    let geminiReplyText: string | undefined;
    let geminiModelUsed: string | undefined;

    if (process.env.GEMINI_API_KEY?.trim()) {
      const historyText =
        history.length > 0
          ? history
              .map((h) => `${h.role === "user" ? "Pengguna" : "Pandu"}: ${h.text}`)
              .join("\n")
          : "(belum ada riwayat obrolan)";
      const recsText =
        pendingRecs.length > 0
          ? pendingRecs
              .map(
                (r) =>
                  `#${r.rank} ${r.placeName} (${r.distLabel}, ${r.durationLabel}, skor aman ${r.safetyScore}/100 - ${r.safetyLabel})`
              )
              .join("; ")
          : "(tidak ada daftar rekomendasi aktif)";
      const favText =
        favorites.length > 0
          ? favorites.map((f) => `${f.name} [${f.category}]`).join(", ")
          : "(belum ada tempat favorit)";

      const orchestratorPrompt = [
        "Kamu adalah Pandu, asisten suara AI pendamping penyandang tunanetra (bergaya hangat, ramah, natural, seperti SmartCane WeWalk).",
        "Analisis maksud ucapan pengguna lalu kembalikan JSON SAJA tanpa markdown dengan skema:",
        '{"intent":"find_place|select_recommendation|ask_recommendation_detail|start_favorite|go_home|save_favorite|vision|nav_status|cancel_nav|device_status|sos|chitchat","searchQuery":"string","selectedRank":number|null,"favoriteName":"string","avoidMajorRoads":boolean,"replyText":"kalimat lisan natural maks 2 kalimat"}',
        "Aturan Penting:",
        "- JANGAN mengklasifikasikan kalimat sopan seperti 'tolong carikan masjid terdekat' sebagai 'sos'. Gunakan 'sos' HANYA untuk kondisi darurat/jatuh/minta pertolongan nyata.",
        "- Jika pengguna menyebut kebutuhan umum ('mau sholat', 'kebelet toilet umum', 'cari taman'), gunakan intent 'find_place' dengan searchQuery singkat ('masjid', 'toilet umum', 'taman') & avoidMajorRoads=true jika menyebut tidak/hindari jalan raya.",
        "- Jika ada rekomendasi aktif dan pengguna memilih nomor/nama tempat -> 'select_recommendation'. Jika bertanya klarifikasi ('mana paling aman?', 'berapa menit yang kedua?') -> 'ask_recommendation_detail'.",
        "- Jangan pernah mengarang alamat/nilai sensor/hasil prediksi di luar data.",
        "",
        `Telemetri Tongkat (${t.stickCode || "P-067"}):`,
        `- Koneksi: ${stickConnected ? "TERHUBUNG" : "BELUM TERHUBUNG"}`,
        `- Lokasi: ${locationStatusText}`,
        `- Baterai: ${stickConnected && typeof t.battery === "number" ? `${t.battery}%` : "belum tersambung"}`,
        `- Jarak depan: ${stickConnected && typeof t.jarakCm === "number" ? `${t.jarakCm} cm` : "aman/tidak terbaca"}`,
        `- Edge AI: ${stickConnected ? t.edgeAiLabel || "Jalur Aman" : "belum tersambung"}`,
        `- Berjalan sesi ini: ${walkedDistLabel} (${walkedStepsCount} langkah)`,
        `- Alamat rumah: ${t.homeAddress || "belum diisi"}`,
        `- Navigasi aktif: ${t.activeNavPlace || "belum ada"}`,
        `- Rekomendasi aktif: ${recsText}`,
        `- Favorit: ${favText}`,
        `- Riwayat singkat:\n${historyText}`,
        `- Ucapan pengguna sekarang: "${userQuestion}"`,
      ].join("\n");

      const gem = await callGemini([{ text: orchestratorPrompt }], {
        jsonMode: true,
        maxTokens: 320,
      });

      if (gem) {
        geminiModelUsed = gem.modelUsed;
        try {
          const parsed = JSON.parse(gem.text) as {
            intent?: PanduAiResponse["intent"];
            searchQuery?: string;
            selectedRank?: number | null;
            favoriteName?: string;
            avoidMajorRoads?: boolean;
            replyText?: string;
          };
          if (parsed.intent) {
            // Safety override: never allow Gemini to falsely mark polite "tolong carikan..." as sos
            const safeFallback = parseFallbackIntent(
              userQuestion,
              pendingRecs,
              favorites,
              t.homeAddress
            );
            const finalIntent =
              parsed.intent === "sos" && safeFallback.intent !== "sos"
                ? safeFallback.intent
                : parsed.intent;

            resolvedIntent = {
              intent: finalIntent,
              searchQuery: parsed.searchQuery?.trim() || safeFallback.searchQuery,
              selectedRank:
                typeof parsed.selectedRank === "number"
                  ? parsed.selectedRank
                  : safeFallback.selectedRank,
              favoriteName:
                parsed.favoriteName?.trim() || safeFallback.favoriteName,
              avoidMajorRoads:
                Boolean(parsed.avoidMajorRoads) ||
                Boolean(safeFallback.avoidMajorRoads),
            };
            if (parsed.replyText?.trim()) {
              geminiReplyText = cleanSpeechText(parsed.replyText);
            }
          }
        } catch {
          // Keep deterministic fallback intent
        }
      }
    }

    const avoidMajor = Boolean(resolvedIntent.avoidMajorRoads);

    // Execute action by intent
    if (resolvedIntent.intent === "sos") {
      return NextResponse.json<PanduAiResponse>({
        ok: true,
        actionType: "sos",
        intent: "sos",
        text: "Sinyal darurat SOS dikirim sekarang. Keluarga Anda akan segera mendapat peringatan dan lokasi GPS.",
        usedGemini: Boolean(geminiModelUsed),
        modelUsed: geminiModelUsed,
      });
    }

    if (resolvedIntent.intent === "cancel_nav") {
      return NextResponse.json<PanduAiResponse>({
        ok: true,
        actionType: "cancel_nav",
        intent: "cancel_nav",
        text: "Baik, panduan navigasi dihentikan.",
        usedGemini: Boolean(geminiModelUsed),
        modelUsed: geminiModelUsed,
      });
    }

    if (resolvedIntent.intent === "save_favorite") {
      return NextResponse.json<PanduAiResponse>({
        ok: true,
        actionType: "save_favorite",
        intent: "save_favorite",
        favoriteName: resolvedIntent.favoriteName || "Lokasi Tersimpan",
        text: `Siap, lokasi sekarang saya simpan sebagai tempat favorit ${resolvedIntent.favoriteName || "Lokasi Tersimpan"}.`,
        usedGemini: Boolean(geminiModelUsed),
        modelUsed: geminiModelUsed,
      });
    }

    if (resolvedIntent.intent === "select_recommendation" && pendingRecs.length > 0) {
      const picked =
        pendingRecs.find((r) => r.rank === resolvedIntent.selectedRank) ||
        pendingRecs[0];
      if (gpsValid && body.coords) {
        const fullMetrics = await getWalkingMetrics(body.coords, picked.destCoords, {
          withAlternatives: true,
          avoidMajorRoads: avoidMajor,
        });
        const fullRec: RouteRecommendation = {
          ...picked,
          distanceM: fullMetrics.distanceM,
          distLabel: fullMetrics.distLabel,
          durationMin: fullMetrics.durationMin,
          durationLabel: fullMetrics.durationLabel,
          steps: fullMetrics.steps,
          safetyScore: fullMetrics.safetyScore,
          safetyLabel: fullMetrics.safetyLabel,
          safetyReason: fullMetrics.safetyReason,
          turnCount: fullMetrics.turnCount,
          majorRoadCount: fullMetrics.majorRoadCount,
          geometry: fullMetrics.geometry,
          alternatives: fullMetrics.alternatives,
          firstStepText: fullMetrics.firstStepText,
          directions: fullMetrics.directions,
        };
        return NextResponse.json<PanduAiResponse>({
          ok: true,
          actionType: "start_nav",
          intent: "select_recommendation",
          found: true,
          selectedRecommendation: fullRec,
          text: `Baik, kita menuju ${fullRec.placeName}. Skor keamanan rute ${fullRec.safetyScore} persen karena ${fullRec.safetyReason?.toLowerCase()}. ${fullRec.firstStepText}`,
          usedGemini: Boolean(geminiModelUsed),
          modelUsed: geminiModelUsed,
        });
      }
    }

    if (resolvedIntent.intent === "ask_recommendation_detail" && pendingRecs.length > 0) {
      const target =
        pendingRecs.find((r) => r.rank === resolvedIntent.selectedRank) ||
        [...pendingRecs].sort((a, b) => b.safetyScore - a.safetyScore)[0];
      return NextResponse.json<PanduAiResponse>({
        ok: true,
        actionType: "speak",
        intent: "ask_recommendation_detail",
        recommendations: pendingRecs,
        text: `Pilihan nomor ${target.rank}, ${target.placeName}, berjarak ${target.distLabel} atau sekitar ${target.durationLabel}, dengan tingkat keamanan ${target.safetyLabel} (${target.safetyScore} persen). Tahan tombol tongkat lagi jika ingin memilihnya.`,
        usedGemini: Boolean(geminiModelUsed),
        modelUsed: geminiModelUsed,
      });
    }

    if (resolvedIntent.intent === "start_favorite" && resolvedIntent.favoriteName) {
      const fav = favorites.find(
        (f) => f.name.toLowerCase() === resolvedIntent.favoriteName?.toLowerCase()
      );
      if (fav && gpsValid && body.coords) {
        const metrics = await getWalkingMetrics(body.coords, fav.coords, {
          withAlternatives: true,
          avoidMajorRoads: avoidMajor,
        });
        const favRec: RouteRecommendation = {
          rank: 1,
          placeName: fav.name,
          address: fav.address || fav.name,
          destCoords: fav.coords,
          distanceM: metrics.distanceM,
          distLabel: metrics.distLabel,
          durationMin: metrics.durationMin,
          durationLabel: metrics.durationLabel,
          steps: metrics.steps,
          safetyScore: metrics.safetyScore,
          safetyLabel: metrics.safetyLabel,
          safetyReason: metrics.safetyReason,
          turnCount: metrics.turnCount,
          majorRoadCount: metrics.majorRoadCount,
          geometry: metrics.geometry,
          alternatives: metrics.alternatives,
          firstStepText: metrics.firstStepText,
          directions: metrics.directions,
        };
        return NextResponse.json<PanduAiResponse>({
          ok: true,
          actionType: "start_nav",
          intent: "start_favorite",
          found: true,
          selectedRecommendation: favRec,
          text: `Baik, memandu ke tempat favorit ${fav.name}, jarak ${favRec.distLabel} dengan skor aman ${favRec.safetyScore} persen. ${favRec.firstStepText}`,
          usedGemini: Boolean(geminiModelUsed),
          modelUsed: geminiModelUsed,
        });
      }
    }

    if (resolvedIntent.intent === "go_home") {
      const homeAddr = (t.homeAddress || resolvedIntent.searchQuery || "").trim();
      if (!homeAddr) {
        return NextResponse.json<PanduAiResponse>({
          ok: true,
          actionType: "speak",
          intent: "go_home",
          text: "Alamat rumah belum diisi di akun Anda. Tambahkan dulu alamat rumah di menu Pengaturan.",
        });
      }
      if (!gpsValid || !body.coords) {
        return NextResponse.json<PanduAiResponse>({
          ok: true,
          actionType: "speak",
          intent: "go_home",
          text: "Sinyal GPS tongkat belum terdeteksi, jadi rute pulang ke rumah belum dapat dibuat.",
        });
      }
      try {
        // Unbounded Indonesia geocoding so user >5 km from home can still route home
        const geoRes = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=3&countrycodes=id&q=${encodeURIComponent(homeAddr)}`,
          {
            headers: { "User-Agent": "PanduSmartCane/1.0" },
            signal: AbortSignal.timeout(7000),
          }
        );
        const geoList = geoRes.ok
          ? ((await geoRes.json()) as Array<{
              lat: string;
              lon: string;
              display_name: string;
            }>)
          : [];
        const homeGeo = geoList[0];
        if (!homeGeo) {
          return NextResponse.json<PanduAiResponse>({
            ok: true,
            actionType: "speak",
            intent: "go_home",
            text: `Maaf, alamat rumah "${homeAddr}" belum ditemukan di peta.`,
          });
        }
        const homeCoords = {
          lat: parseFloat(homeGeo.lat),
          lng: parseFloat(homeGeo.lon),
        };
        const metrics = await getWalkingMetrics(body.coords, homeCoords, {
          withAlternatives: true,
          avoidMajorRoads: avoidMajor,
        });
        const homeRec: RouteRecommendation = {
          rank: 1,
          placeName: "Rumah",
          address: homeAddr,
          destCoords: homeCoords,
          distanceM: metrics.distanceM,
          distLabel: metrics.distLabel,
          durationMin: metrics.durationMin,
          durationLabel: metrics.durationLabel,
          steps: metrics.steps,
          safetyScore: metrics.safetyScore,
          safetyLabel: metrics.safetyLabel,
          safetyReason: metrics.safetyReason,
          turnCount: metrics.turnCount,
          majorRoadCount: metrics.majorRoadCount,
          geometry: metrics.geometry,
          alternatives: metrics.alternatives,
          firstStepText: metrics.firstStepText,
          directions: metrics.directions,
        };
        return NextResponse.json<PanduAiResponse>({
          ok: true,
          actionType: "start_nav",
          intent: "go_home",
          found: true,
          selectedRecommendation: homeRec,
          text: `Baik, Pandu carikan rute pulang ke rumah, jarak ${homeRec.distLabel} sekitar ${homeRec.durationLabel}. ${homeRec.safetyReason}. ${homeRec.firstStepText}`,
        });
      } catch {
        return NextResponse.json<PanduAiResponse>({
          ok: true,
          actionType: "speak",
          intent: "go_home",
          text: "Koneksi peta terganggu saat mencari arah pulang ke rumah.",
        });
      }
    }

    if (resolvedIntent.intent === "find_place") {
      if (!gpsValid || !body.coords) {
        return NextResponse.json<PanduAiResponse>({
          ok: true,
          actionType: "speak",
          intent: "find_place",
          found: false,
          recommendations: [],
          text: "Sinyal GPS tongkat belum aktif atau tongkat belum terhubung, jadi lokasi sekitar belum dapat dicari.",
        });
      }
      const q = resolvedIntent.searchQuery || userQuestion;
      const placeRes = await handleFindPlacesFlow(q, body.coords, avoidMajor);
      return NextResponse.json<PanduAiResponse>({
        ok: true,
        actionType:
          placeRes.recommendations.length === 1 ? "start_nav" : "recommend",
        intent: "find_place",
        found: placeRes.found,
        recommendations: placeRes.recommendations,
        ...(placeRes.recommendations.length === 1
          ? { selectedRecommendation: placeRes.recommendations[0] }
          : {}),
        text: placeRes.text,
        usedGemini: Boolean(geminiModelUsed),
        modelUsed: geminiModelUsed,
      });
    }

    if (resolvedIntent.intent === "vision") {
      if (body.foto && body.foto.length > 20) {
        const { mimeType, base64 } = stripDataUrlPrefix(body.foto);
        const jarakInfo =
          typeof t.jarakCm === "number"
            ? `Jarak sensor depan saat ini ${t.jarakCm} sentimeter.`
            : "";
        const visRes = await callGemini([
          {
            text: `Kamu Pandu asisten suara tunanetra. Pengguna bertanya "${userQuestion}". Jelaskan secara singkat maksimal 2 kalimat Bahasa Indonesia lisan apa yang tampak di foto kamera ini dan saran aman. ${jarakInfo}`,
          },
          { inline_data: { mime_type: mimeType, data: base64 } },
        ]);
        return NextResponse.json<PanduAiResponse>({
          ok: true,
          actionType: "vision",
          intent: "vision",
          text:
            visRes?.text ||
            `Sensor depan ${typeof t.jarakCm === "number" ? `berjarak ${t.jarakCm} sentimeter` : "terpantau aktif"}. Tekan tombol tongkat dua kali untuk jepretan foto terbaru.`,
          usedGemini: Boolean(visRes),
          modelUsed: visRes?.modelUsed,
        });
      }
      return NextResponse.json<PanduAiResponse>({
        ok: true,
        actionType: "speak",
        intent: "vision",
        text: "Foto kamera terbaru belum masuk. Tekan tombol tongkat dua kali untuk memotret objek di depan.",
      });
    }

    // Conversational reply (device_status, nav_status, chitchat)
    const lowerQ = userQuestion.toLowerCase();
    const isLocationQuestion =
      /\b(di mana|dimana|lokasi|posisi|alamat|jalan apa|daerah mana)\b/i.test(
        lowerQ
      );
    const isBatteryQuestion =
      /\b(baterai|batre|batere|daya tongkat)\b/i.test(lowerQ);
    const isWalkedQuestion =
      /\b(sudah jalan|sudah berjalan|berapa langkah|berapa meter|berapa km)\b/i.test(
        lowerQ
      );

    let fallbackText = geminiReplyText || "";
    if (!fallbackText) {
      if (isLocationQuestion) {
        fallbackText = !stickConnected
          ? "Tongkat belum terhubung, jadi lokasi Anda belum terbaca."
          : !gpsValid
            ? "Tongkat terhubung, tetapi sinyal GPS belum terdeteksi."
            : `Lokasi Anda saat ini berada di ${locationStatusText}.`;
      } else if (isBatteryQuestion) {
        fallbackText =
          stickConnected && typeof t.battery === "number"
            ? `Baterai tongkat Pandu saat ini ${t.battery} persen.`
            : "Tongkat belum terhubung, jadi persentase baterai belum terbaca.";
      } else if (isWalkedQuestion) {
        fallbackText = `Anda sudah berjalan sekitar ${walkedDistLabel}, atau sekitar ${walkedStepsCount} langkah.`;
      } else if (t.activeNavPlace) {
        fallbackText = `Anda sedang menuju ${t.activeNavPlace}${typeof t.activeNavRemainingM === "number" ? `, sisa ${formatDistanceLabel(t.activeNavRemainingM)}` : ""}. ${t.activeNavNextStep || ""}`.trim();
      } else {
        fallbackText = `Halo ${t.stickUserName || "sahabat Pandu"}, saya siap menemani. Tahan tombol tongkat lalu sebutkan tempat tujuan atau tanyakan kondisi sekitar.`;
      }
    }

    return NextResponse.json<PanduAiResponse>({
      ok: true,
      actionType: "speak",
      intent: resolvedIntent.intent,
      text: fallbackText,
      usedGemini: Boolean(geminiModelUsed),
      modelUsed: geminiModelUsed,
    });
  } catch {
    return NextResponse.json<PanduAiResponse>(
      {
        ok: false,
        text: "Terjadi kesalahan pada layanan Pandu AI.",
        error: "Terjadi kesalahan pada layanan Pandu AI.",
      },
      { status: 500 }
    );
  }
}
