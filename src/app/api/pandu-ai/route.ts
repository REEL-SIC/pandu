import { NextResponse } from "next/server";

export const runtime = "nodejs";

interface Coords {
  lat: number;
  lng: number;
}

interface DirectionStep {
  instruction: string;
  turnAction?: string;
  distanceM: number;
  distLabel: string;
  location?: Coords;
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
  directions: DirectionStep[];
}

interface PanduAiRequest {
  action: "vision" | "route" | "chat" | "explore";
  foto?: string;
  query?: string;
  destination?: string;
  destCoords?: Coords;
  coords?: Coords;
  category?: string;
  radiusM?: number;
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

function cleanPlaceSearchQuery(raw: string): string {
  return raw
    .replace(
      /\b(yang\s+)?(paling\s+)?(terdekat|dekat|di\s+sekitar(\s+sini)?|sekitar\s+sini|dari\s+sini|di\s+dekat\s+sini|di\s+sini)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
}

async function searchOverpassNearby(
  query: string,
  origin: Coords
): Promise<Array<{ lat: string; lon: string; display_name: string }>> {
  const lower = query.toLowerCase();
  let tagFilter = "";
  if (/\b(masjid|mushola|musala|musholla|surau)\b/.test(lower)) {
    tagFilter = `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="place_of_worship"]["religion"="muslim"];`;
  } else if (/\b(gereja)\b/.test(lower)) {
    tagFilter = `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="place_of_worship"]["religion"="christian"];`;
  } else if (/\b(taman|park)\b/.test(lower)) {
    tagFilter = `nwr(around:5000,${origin.lat},${origin.lng})["leisure"="park"];`;
  } else if (/\b(apotek|farmasi)\b/.test(lower)) {
    tagFilter = `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="pharmacy"];`;
  } else if (/\b(rumah sakit|rs)\b/.test(lower)) {
    tagFilter = `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="hospital"];`;
  } else if (/\b(puskesmas|klinik)\b/.test(lower)) {
    tagFilter = `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="clinic"];`;
  } else if (/\b(minimarket|alfamart|indomaret|toko|warung)\b/.test(lower)) {
    tagFilter = `nwr(around:5000,${origin.lat},${origin.lng})["shop"~"convenience|supermarket"];`;
  } else if (/\b(spbu|pom bensin|pertamina)\b/.test(lower)) {
    tagFilter = `nwr(around:5000,${origin.lat},${origin.lng})["amenity"="fuel"];`;
  } else if (/\b(halte|bus)\b/.test(lower)) {
    tagFilter = `nwr(around:5000,${origin.lat},${origin.lng})["highway"="bus_stop"];`;
  } else if (/\b(stasiun)\b/.test(lower)) {
    tagFilter = `nwr(around:5000,${origin.lat},${origin.lng})["railway"="station"];`;
  } else {
    return [];
  }

  try {
    const overpassQuery = `[out:json][timeout:10];(${tagFilter});out center 12;`;
    const res = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "PanduSmartCane/1.0",
      },
      body: `data=${encodeURIComponent(overpassQuery)}`,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      elements?: Array<{
        lat?: number;
        lon?: number;
        center?: { lat: number; lon: number };
        tags?: { name?: string; "addr:street"?: string; amenity?: string };
      }>;
    };

    const results: Array<{ lat: string; lon: string; display_name: string }> =
      [];
    for (const el of data.elements || []) {
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (typeof lat !== "number" || typeof lon !== "number") continue;
      const fallbackLabel =
        query.charAt(0).toUpperCase() + query.slice(1);
      const name = el.tags?.name?.trim() || fallbackLabel;
      const street = el.tags?.["addr:street"]?.trim();
      results.push({
        lat: String(lat),
        lon: String(lon),
        display_name: street ? `${name}, ${street}` : name,
      });
    }
    return results;
  } catch {
    return [];
  }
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

// Satuan menit jika <= 60 menit; berganti ke jam jika > 60 menit
function formatDurationLabel(durationMin: number): string {
  if (durationMin > 60) {
    const hours = Math.floor(durationMin / 60);
    const remMin = durationMin % 60;
    return remMin > 0 ? `${hours} jam ${remMin} menit` : `${hours} jam`;
  }
  return `${Math.max(1, durationMin)} menit`;
}

// Estimasi rata-rata 1 langkah jalan kaki ≈ 0,72 meter
function estimateSteps(distanceM: number): number {
  return Math.max(1, Math.round(distanceM / 0.72));
}

function cleanPlaceParts(displayName: string): string[] {
  return displayName
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !/^\d+[a-zA-Z]?$/.test(p));
}

function describeOsrmTurn(step: {
  name?: string;
  maneuver?: {
    type?: string;
    modifier?: string;
  };
}): { phrase: string; isArrive: boolean } {
  const street = (step.name || "").trim();
  const streetSuffix = street ? ` ke ${street}` : "";
  const onStreetSuffix = street ? ` di ${street}` : "";
  const type = (step.maneuver?.type || "").toLowerCase();
  const mod = (step.maneuver?.modifier || "").toLowerCase();

  const modMap: Record<string, string> = {
    left: "belok kiri",
    "slight left": "serong kiri",
    "sharp left": "belok tajam ke kiri",
    right: "belok kanan",
    "slight right": "serong kanan",
    "sharp right": "belok tajam ke kanan",
    uturn: "putar balik",
    straight: "lurus terus",
  };

  if (type === "arrive") {
    return {
      phrase: `tiba di tujuan${street ? ` (${street})` : ""}`,
      isArrive: true,
    };
  }
  if (type === "roundabout" || type === "rotary") {
    return {
      phrase: `masuk bundaran lalu ${modMap[mod] || "lanjutkan"}${streetSuffix}`,
      isArrive: false,
    };
  }
  if (type === "new name" || type === "continue") {
    return {
      phrase:
        mod && mod !== "straight" && modMap[mod]
          ? `${modMap[mod]}${streetSuffix}`
          : `lanjutkan berjalan${onStreetSuffix}`,
      isArrive: false,
    };
  }
  if (modMap[mod]) {
    return { phrase: `${modMap[mod]}${streetSuffix}`, isArrive: false };
  }
  if (street) {
    return { phrase: `ikuti jalur${onStreetSuffix}`, isArrive: false };
  }
  return { phrase: "ikuti jalur pejalan kaki", isArrive: false };
}

function translateOsrmStep(
  step: {
    distance?: number;
    name?: string;
    maneuver?: {
      type?: string;
      modifier?: string;
      location?: [number, number];
    };
  },
  nextStep?: {
    name?: string;
    maneuver?: {
      type?: string;
      modifier?: string;
    };
  }
): DirectionStep {
  const distM = Math.max(1, Math.round(step.distance || 0));
  const distLabel = formatDistanceLabel(distM);
  const street = (step.name || "").trim();
  const onStreetSuffix = street ? ` di ${street}` : "";
  const type = (step.maneuver?.type || "").toLowerCase();
  const currentTurn = describeOsrmTurn(step);
  const nextTurn = nextStep ? describeOsrmTurn(nextStep) : null;

  let instruction = "";
  if (type === "arrive") {
    instruction = "Anda telah tiba di tujuan.";
  } else if (nextTurn && !nextTurn.isArrive) {
    instruction = `Terus berjalan${onStreetSuffix} hingga ${distLabel}, pada ${distLabel} ke depan ${nextTurn.phrase}.`;
  } else if (nextTurn?.isArrive) {
    instruction = `Terus berjalan${onStreetSuffix} sejauh ${distLabel} menuju tujuan Anda.`;
  } else {
    const cap =
      currentTurn.phrase.charAt(0).toUpperCase() + currentTurn.phrase.slice(1);
    instruction = `${cap} sejauh ${distLabel}.`;
  }

  const loc = step.maneuver?.location;
  const location =
    Array.isArray(loc) && loc.length >= 2
      ? { lat: loc[1], lng: loc[0] }
      : undefined;

  return {
    instruction,
    turnAction: currentTurn.phrase,
    distanceM: distM,
    distLabel,
    location,
  };
}

async function getWalkingMetrics(
  origin: Coords,
  dest: Coords
): Promise<{
  distanceM: number;
  durationMin: number;
  steps: number;
  distLabel: string;
  durationLabel: string;
  firstStepText: string;
  directions: DirectionStep[];
}> {
  let distanceM = Math.max(10, Math.round(haversineMeters(origin, dest) * 1.25));
  let durationSec = Math.round(distanceM / 1.25);
  let directions: DirectionStep[] = [];

  try {
    const osrmRes = await fetch(
      `https://router.project-osrm.org/route/v1/foot/${origin.lng},${origin.lat};${dest.lng},${dest.lat}?overview=false&steps=true`
    );
    if (osrmRes.ok) {
      const osrmData = (await osrmRes.json()) as {
        routes?: Array<{
          distance: number;
          duration: number;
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
      const best = osrmData.routes?.[0];
      if (best && typeof best.distance === "number" && best.distance > 0) {
        distanceM = Math.round(best.distance);
        if (typeof best.duration === "number" && best.duration > 0) {
          durationSec = Math.round(best.duration);
        }
        const rawSteps = best.legs?.[0]?.steps || [];
        if (rawSteps.length > 0) {
          directions = rawSteps.map((s, idx) =>
            translateOsrmStep(s, rawSteps[idx + 1])
          );
        }
      }
    }
  } catch {
    // Gunakan estimasi jarak fallback
  }

  if (directions.length === 0) {
    directions = [
      {
        instruction: `Ikuti jalur pejalan kaki menuju tujuan sejauh ${formatDistanceLabel(distanceM)}.`,
        distanceM,
        distLabel: formatDistanceLabel(distanceM),
        location: dest,
      },
    ];
  }

  const firstStepText = directions[0].instruction;
  const durationMin = Math.max(1, Math.round(Math.max(distanceM / 75, durationSec / 60)));
  const steps = estimateSteps(distanceM);

  return {
    distanceM,
    durationMin,
    steps,
    distLabel: formatDistanceLabel(distanceM),
    durationLabel: formatDurationLabel(durationMin),
    firstStepText,
    directions,
  };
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
  parts: Array<Record<string, unknown>>
): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          maxOutputTokens: 500,
          thinkingConfig: {
            thinkingLevel: "MINIMAL",
          },
        },
      }),
    }
  );

  if (!res.ok) return null;
  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  return text || null;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PanduAiRequest;

    if (body.action === "vision") {
      if (!body.foto || body.foto.length < 20) {
        return NextResponse.json(
          {
            ok: false,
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
        `Jelaskan secara singkat, jelas, dan aman dalam 2 kalimat bahasa Indonesia apa yang terlihat di depan kamera tongkat (hambatan, tangga, kendaraan, lubang, atau jalur aman). ` +
        jarakInfo;

      const aiText = await callGemini([
        { text: prompt },
        { inline_data: { mime_type: mimeType, data: base64 } },
      ]);

      const fallback =
        body.telemetry?.objekSekitar &&
          body.telemetry.objekSekitar !== "Menunggu data sensor..."
          ? `${body.telemetry.objekSekitar}. ${jarakInfo}`
          : `Kamera menangkap gambar di depan Anda. ${jarakInfo || "Tetap melangkah perlahan dan perhatikan suara sekitar."}`;

      return NextResponse.json({
        ok: true,
        text: aiText || fallback,
        usedGemini: Boolean(aiText),
      });
    }

    if (body.action === "explore") {
      if (
        body.telemetry?.isOnline === false ||
        body.telemetry?.gpsActive === false ||
        !body.coords ||
        typeof body.coords.lat !== "number" ||
        typeof body.coords.lng !== "number" ||
        (body.coords.lat === 0 && body.coords.lng === 0)
      ) {
        return NextResponse.json({
          ok: true,
          found: false,
          recommendations: [],
          text: "Sinyal GPS tongkat belum terhubung. Mode eksplorasi membutuhkan lokasi GPS aktif.",
        });
      }

      const origin = body.coords;
      const radiusM = Math.min(5000, Math.max(150, body.radiusM || 450));
      const cat = (body.category || "semua").toLowerCase();

      let filterBlock = "";
      if (cat === "masjid") {
        filterBlock = `nwr(around:${radiusM},${origin.lat},${origin.lng})["amenity"="place_of_worship"]["name"];`;
      } else if (cat === "taman") {
        filterBlock = `nwr(around:${radiusM},${origin.lat},${origin.lng})["leisure"="park"]["name"];`;
      } else if (cat === "toko") {
        filterBlock = `nwr(around:${radiusM},${origin.lat},${origin.lng})["shop"~"convenience|supermarket|mall"]["name"];`;
      } else if (cat === "kafe") {
        filterBlock = `nwr(around:${radiusM},${origin.lat},${origin.lng})["amenity"~"cafe|restaurant|fast_food"]["name"];`;
      } else if (cat === "kesehatan") {
        filterBlock = `nwr(around:${radiusM},${origin.lat},${origin.lng})["amenity"~"pharmacy|hospital|clinic"]["name"];`;
      } else if (cat === "transportasi") {
        filterBlock = `nwr(around:${radiusM},${origin.lat},${origin.lng})["highway"="bus_stop"]["name"];nwr(around:${radiusM},${origin.lat},${origin.lng})["railway"="station"]["name"];`;
      } else {
        filterBlock =
          `nwr(around:${radiusM},${origin.lat},${origin.lng})["amenity"~"place_of_worship|cafe|restaurant|pharmacy|hospital|clinic|bank|atm|fuel"]["name"];` +
          `nwr(around:${radiusM},${origin.lat},${origin.lng})["shop"~"convenience|supermarket|mall"]["name"];` +
          `nwr(around:${radiusM},${origin.lat},${origin.lng})["leisure"="park"]["name"];` +
          `nwr(around:${radiusM},${origin.lat},${origin.lng})["highway"="bus_stop"]["name"];`;
      }

      let rawElements: Array<{
        lat?: number;
        lon?: number;
        center?: { lat: number; lon: number };
        tags?: { name?: string; "addr:street"?: string };
      }> = [];

      try {
        const overpassQuery = `[out:json][timeout:10];(${filterBlock});out center 15;`;
        const ovRes = await fetch("https://overpass-api.de/api/interpreter", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": "PanduSmartCane/1.0",
          },
          body: `data=${encodeURIComponent(overpassQuery)}`,
        });
        if (ovRes.ok) {
          const ovData = (await ovRes.json()) as {
            elements?: typeof rawElements;
          };
          rawElements = ovData.elements || [];
        }
      } catch {
        rawElements = [];
      }

      const candidates: Array<{
        placeName: string;
        address: string;
        destCoords: Coords;
        straightM: number;
      }> = [];

      for (const el of rawElements) {
        const lat = el.lat ?? el.center?.lat;
        const lng = el.lon ?? el.center?.lon;
        const placeName = el.tags?.name?.trim();
        if (typeof lat !== "number" || typeof lng !== "number" || !placeName) {
          continue;
        }
        const destCoords = { lat, lng };
        const straightM = haversineMeters(origin, destCoords);
        if (straightM > 5000) continue;

        const isDup = candidates.some(
          (c) =>
            c.placeName.toLowerCase() === placeName.toLowerCase() ||
            haversineMeters(c.destCoords, destCoords) < 35
        );
        if (isDup) continue;

        candidates.push({
          placeName,
          address: el.tags?.["addr:street"]?.trim() || "Sekitar lokasi Anda",
          destCoords,
          straightM,
        });
      }

      candidates.sort((a, b) => a.straightM - b.straightM);
      const top = candidates.slice(0, 5);

      if (top.length === 0) {
        return NextResponse.json({
          ok: true,
          found: false,
          recommendations: [],
          text: `Belum ada tempat menarik kategori ${cat} yang terdeteksi dalam jarak ${radiusM} meter dari posisi Anda.`,
        });
      }

      const enriched = await Promise.all(
        top.map(async (c) => {
          const metrics = await getWalkingMetrics(origin, c.destCoords);
          return {
            placeName: c.placeName,
            address: c.address,
            destCoords: c.destCoords,
            ...metrics,
          };
        })
      );
      enriched.sort((a, b) => a.distanceM - b.distanceM);

      const recommendations: RouteRecommendation[] = enriched.map(
        (item, idx) => ({
          rank: idx + 1,
          ...item,
        })
      );

      const summary = recommendations
        .slice(0, 3)
        .map((r) => `Nomor ${r.rank}, ${r.placeName}, sekitar ${r.distLabel}`)
        .join(". ");

      return NextResponse.json({
        ok: true,
        found: true,
        recommendations,
        text: `Mode eksplorasi menemukan ${recommendations.length} tempat di sekitar Anda. ${summary}. Sebutkan nama tempat atau nomor untuk mulai navigasi.`,
      });
    }

    if (body.action === "route") {
      const destQuery = (body.destination || body.query || "").trim();
      if (!destQuery && !body.destCoords) {
        return NextResponse.json(
          { ok: false, error: "Tujuan rute belum disebutkan." },
          { status: 400 }
        );
      }

      // Wajib memiliki koordinat GPS aktif dari tongkat
      if (
        body.telemetry?.isOnline === false ||
        body.telemetry?.gpsActive === false ||
        !body.coords ||
        typeof body.coords.lat !== "number" ||
        typeof body.coords.lng !== "number" ||
        Number.isNaN(body.coords.lat) ||
        Number.isNaN(body.coords.lng) ||
        (body.coords.lat === 0 && body.coords.lng === 0)
      ) {
        return NextResponse.json({
          ok: true,
          found: false,
          recommendations: [],
          text: "Sinyal GPS tongkat belum terhubung. Rute perjalanan tidak dapat dibuat sebelum lokasi GPS terdeteksi.",
        });
      }

      const origin = body.coords;

      // Kasus 1: Rute langsung ke koordinat Favorite Place yang sudah tersimpan
      if (
        body.destCoords &&
        typeof body.destCoords.lat === "number" &&
        typeof body.destCoords.lng === "number"
      ) {
        const placeName = destQuery || "Lokasi Favorit";
        const metrics = await getWalkingMetrics(origin, body.destCoords);
        const rec: RouteRecommendation = {
          rank: 1,
          placeName,
          address: placeName,
          destCoords: body.destCoords,
          ...metrics,
        };

        return NextResponse.json({
          ok: true,
          found: true,
          directFavorite: true,
          placeName: rec.placeName,
          destCoords: rec.destCoords,
          distanceM: rec.distanceM,
          durationMin: rec.durationMin,
          steps: rec.steps,
          recommendations: [rec],
          text: `Rute ke tempat favorit ${rec.placeName} berjarak ${rec.distLabel}, waktu tempuh sekitar ${rec.durationLabel}, atau sekitar ${rec.steps} langkah. ${rec.firstStepText}`,
        });
      }

      // Kasus 2: Pencarian lokasi dengan batas maksimal 5 km (utara, selatan, timur, barat)
      const MAX_RADIUS_M = 5000;
      const cleanedQuery = cleanPlaceSearchQuery(destQuery) || destQuery;
      const latDelta = 5 / 111.32;
      const lngDelta =
        5 / (111.32 * Math.max(0.2, Math.cos((origin.lat * Math.PI) / 180)));
      const viewbox = `${origin.lng - lngDelta},${origin.lat + latDelta},${origin.lng + lngDelta},${origin.lat - latDelta}`;

      let geoData: Array<{ lat: string; lon: string; display_name: string }> =
        [];

      const boundedRes = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=10&countrycodes=id&bounded=1&viewbox=${encodeURIComponent(viewbox)}&q=${encodeURIComponent(cleanedQuery)}`,
        { headers: { "User-Agent": "PanduSmartCane/1.0" } }
      );
      if (boundedRes.ok) {
        geoData = (await boundedRes.json()) as Array<{
          lat: string;
          lon: string;
          display_name: string;
        }>;
      }

      // Jika di Nominatim bounded 5 km kosong, coba Overpass API radius 5 km
      if (!geoData || geoData.length === 0) {
        geoData = await searchOverpassNearby(cleanedQuery, origin);
      }

      if (!geoData || geoData.length === 0) {
        return NextResponse.json({
          ok: true,
          found: false,
          recommendations: [],
          text: `Maaf, lokasi ${cleanedQuery} tidak ditemukan dalam radius 5 kilometer dari posisi Anda.`,
        });
      }

      // Bersihkan duplikat dan pastikan jarak lurus <= 5 km dari koordinat pengguna
      const candidates: Array<{
        placeName: string;
        address: string;
        destCoords: Coords;
        straightM: number;
      }> = [];

      for (const item of geoData) {
        const lat = parseFloat(item.lat);
        const lng = parseFloat(item.lon);
        if (Number.isNaN(lat) || Number.isNaN(lng)) continue;

        const destCoords = { lat, lng };
        const straightM = haversineMeters(origin, destCoords);
        if (straightM > MAX_RADIUS_M) continue;

        const parts = cleanPlaceParts(item.display_name);
        const placeName = parts[0] || cleanedQuery;
        const address = parts.slice(0, 3).join(", ") || placeName;

        const isDuplicate = candidates.some(
          (c) =>
            c.placeName.toLowerCase() === placeName.toLowerCase() ||
            haversineMeters(c.destCoords, destCoords) < 40
        );
        if (isDuplicate) continue;

        candidates.push({
          placeName,
          address,
          destCoords,
          straightM,
        });
      }

      if (candidates.length === 0) {
        return NextResponse.json({
          ok: true,
          found: false,
          recommendations: [],
          text: `Maaf, tidak ada lokasi ${cleanedQuery} yang berada dalam batas 5 kilometer dari posisi Anda saat ini.`,
        });
      }

      // Urutkan terdekat ke terjauh, ambil maksimal 5 rekomendasi
      candidates.sort((a, b) => a.straightM - b.straightM);
      const topCandidates = candidates.slice(0, 5);

      // Hitung rute jalan kaki real untuk masing-masing kandidat
      const enriched = await Promise.all(
        topCandidates.map(async (c) => {
          const metrics = await getWalkingMetrics(origin, c.destCoords);
          return {
            placeName: c.placeName,
            address: c.address,
            destCoords: c.destCoords,
            ...metrics,
          };
        })
      );

      // Urutkan ulang berdasarkan jarak jalan kaki aktual (terdekat -> terjauh)
      enriched.sort((a, b) => a.distanceM - b.distanceM);

      const recommendations: RouteRecommendation[] = enriched.map(
        (item, idx) => ({
          rank: idx + 1,
          ...item,
        })
      );

      const nearest = recommendations[0];

      let spokenText = "";
      if (recommendations.length === 1) {
        spokenText = `Rute pejalan kaki ke ${nearest.placeName} berjarak ${nearest.distLabel}, waktu tempuh sekitar ${nearest.durationLabel}, membutuhkan sekitar ${nearest.steps} langkah. ${nearest.firstStepText}`;
      } else {
        const spokenList = recommendations
          .map(
            (r) =>
              `Nomor ${r.rank}, ${r.placeName}, jarak ${r.distLabel}, waktu tempuh ${r.durationLabel}, sekitar ${r.steps} langkah.`
          )
          .join(" ");
        spokenText = `Ditemukan ${recommendations.length} rekomendasi ${cleanedQuery} dari terdekat. ${spokenList} Anda bisa katakan, saya mau pergi ke nama tempatnya, atau pilih nomor 1 sampai ${recommendations.length}.`;
      }

      return NextResponse.json({
        ok: true,
        found: true,
        placeName: nearest.placeName,
        destCoords: nearest.destCoords,
        distanceM: nearest.distanceM,
        durationMin: nearest.durationMin,
        steps: nearest.steps,
        recommendations,
        text: spokenText,
      });
    }

    // Default: "chat" (tanya jawab umum + cek lokasi pengguna saat ini)
    const userQuestion = (body.query || "").trim();
    if (!userQuestion) {
      return NextResponse.json(
        { ok: false, error: "Pertanyaan suara kosong." },
        { status: 400 }
      );
    }

    const t = body.telemetry || {};
    const lowerQ = userQuestion.toLowerCase();
    const isGreeting =
      /\b(halo|hallo|hai|helo|hello|hi|assalamualaikum|selamat pagi|selamat siang|selamat sore|selamat malam|apa kabar|pagi|siang|sore|malam)\b/i.test(
        lowerQ
      );
    const isThanks = /\b(terima kasih|makasih|thanks)\b/i.test(lowerQ);
    const isIdentity =
      /\b(siapa kamu|kamu siapa|nama kamu|tentang kamu)\b/i.test(lowerQ);
    const isLocationQuestion =
      lowerQ.includes("di mana") ||
      lowerQ.includes("dimana") ||
      lowerQ.includes("lokasi") ||
      lowerQ.includes("posisi") ||
      lowerQ.includes("alamat") ||
      lowerQ.includes("jalan apa") ||
      lowerQ.includes("daerah mana");
    const isBatteryQuestion =
      lowerQ.includes("baterai") ||
      lowerQ.includes("batre") ||
      lowerQ.includes("batere") ||
      lowerQ.includes("daya tongkat");
    const isWalkedQuestion =
      lowerQ.includes("sudah jalan") ||
      lowerQ.includes("sudah berjalan") ||
      lowerQ.includes("berapa langkah") ||
      lowerQ.includes("berapa meter") ||
      lowerQ.includes("berapa km") ||
      lowerQ.includes("berapa kilometer");

    const walkedDistLabel =
      typeof t.walkedDistanceM === "number"
        ? formatDistanceLabel(t.walkedDistanceM)
        : "0 meter";
    const walkedStepsCount =
      typeof t.walkedSteps === "number" ? t.walkedSteps : 0;

    const stickConnected = t.isOnline === true;
    const hasValidCoords = Boolean(
      stickConnected &&
      t.gpsActive === true &&
      body.coords &&
      typeof body.coords.lat === "number" &&
      typeof body.coords.lng === "number" &&
      !Number.isNaN(body.coords.lat) &&
      !Number.isNaN(body.coords.lng) &&
      !(body.coords.lat === 0 && body.coords.lng === 0)
    );

    let resolvedLocation = (t.address || "").trim();
    if (hasValidCoords && !resolvedLocation && body.coords) {
      const serverAddr = await reverseGeocodeServer(
        body.coords.lat,
        body.coords.lng
      );
      resolvedLocation =
        serverAddr ||
        `koordinat ${body.coords.lat.toFixed(5)}, ${body.coords.lng.toFixed(5)}`;
    }

    const locationStatusText = !stickConnected
      ? "Tidak tersedia (tongkat belum terhubung)"
      : !hasValidCoords
        ? "Tongkat terhubung, tetapi sinyal GPS belum terdeteksi"
        : resolvedLocation;

    const sysPrompt =
      `Kamu adalah Pandu, asisten suara AI pendamping tunanetra yang ramah, hangat, dan interaktif. Jawab singkat (maksimal 2 kalimat), natural, dan jelas dalam bahasa Indonesia.\n` +
      `Data tongkat saat ini (${t.stickCode || "P-067"}):\n` +
      `- Pengguna: ${t.stickUserName || "Pengguna"}\n` +
      `- Status koneksi tongkat: ${stickConnected ? "TERHUBUNG" : "BELUM TERHUBUNG"}\n` +
      `- Lokasi saat ini: ${locationStatusText}\n` +
      `- Baterai: ${stickConnected && typeof t.battery === "number" ? `${t.battery}%` : "belum tersambung"}\n` +
      `- Jarak sensor depan: ${stickConnected && typeof t.jarakCm === "number" ? `${t.jarakCm} cm` : "belum ada data"}\n` +
      `- Status Edge AI: ${stickConnected ? t.edgeAiLabel || "Jalur Aman" : "belum tersambung"}\n` +
      `- Sudah berjalan sesi ini: ${walkedDistLabel} (${walkedStepsCount} langkah)\n` +
      `- Alamat rumah terdaftar: ${t.homeAddress || "belum diisi"}\n` +
      `- Navigasi aktif: ${t.activeNavPlace ? `${t.activeNavPlace} (sisa ${typeof t.activeNavRemainingM === "number" ? formatDistanceLabel(t.activeNavRemainingM) : "-"}, arah: ${t.activeNavNextStep || "-"})` : stickConnected && t.tujuan ? t.tujuan : "belum ada rute"}\n\n` +
      `ATURAN WAJIB:\n` +
      `1. Jika pengguna menyapa (misalnya "halo", "hai", "selamat pagi"), menanyakan kabar, berterima kasih, atau mengobrol santai, balas dengan ramah dan interaktif lalu tawarkan bantuan (cek lokasi, cari rute, atau kenali objek di depan).\n` +
      `2. Jika pengguna menanyakan lokasi/posisi mereka saat ini:\n` +
      `   - Jika Status koneksi tongkat adalah BELUM TERHUBUNG, wajib beri tahu pengguna bahwa tongkat belum terhubung sehingga lokasi saat ini belum dapat diketahui.\n` +
      `   - Jika tongkat TERHUBUNG tetapi GPS belum terdeteksi, beri tahu bahwa tongkat sudah terhubung namun sinyal GPS belum terbaca.\n` +
      `   - Jika tongkat TERHUBUNG dan lokasi tersedia, sebutkan lokasi saat ini secara jelas dan ramah berdasarkan data "Lokasi saat ini".\n` +
      `3. Jangan pernah mengarang alamat atau lokasi.\n\n` +
      `Ucapan pengguna: "${userQuestion}"`;

    const aiText = await callGemini([{ text: sysPrompt }]);

    let fallback: string;
    if (isLocationQuestion) {
      if (!stickConnected) {
        fallback =
          "Tongkat belum terhubung, jadi lokasi Anda saat ini belum dapat diketahui.";
      } else if (!hasValidCoords) {
        fallback =
          "Tongkat sudah terhubung, tetapi sinyal GPS belum terdeteksi. Coba tunggu sebentar di area terbuka.";
      } else {
        fallback = `Lokasi Anda saat ini berada di ${resolvedLocation}.`;
      }
    } else if (isBatteryQuestion) {
      fallback =
        stickConnected && typeof t.battery === "number"
          ? `Baterai tongkat Pandu Anda saat ini ${t.battery} persen.`
          : "Tongkat belum terhubung, jadi persentase baterai belum terbaca.";
    } else if (isWalkedQuestion) {
      fallback = `Anda sudah berjalan sekitar ${walkedDistLabel}, atau sekitar ${walkedStepsCount} langkah.${
        t.activeNavPlace && typeof t.activeNavRemainingM === "number"
          ? ` Sisa jarak menuju ${t.activeNavPlace} sekitar ${formatDistanceLabel(t.activeNavRemainingM)}.`
          : ""
      }`;
    } else if (isThanks) {
      fallback =
        "Sama-sama! Saya Pandu selalu siap menemani perjalanan Anda. Beri tahu saja jika butuh bantuan.";
    } else if (isIdentity) {
      fallback =
        "Saya Pandu, asisten suara AI pendamping perjalanan Anda. Anda bisa meminta saya mengecek lokasi, mencari rute jalan kaki, atau mengenali objek di depan.";
    } else if (isGreeting) {
      fallback = `Halo ${t.stickUserName || "sahabat Pandu"}! Saya Pandu, siap membantu Anda. Mau cek lokasi sekarang, cari rute tujuan, atau kenali objek di depan?`;
    } else {
      fallback =
        "Maaf, saya tidak mengerti maksud Anda. Anda bisa menanyakan lokasi, baterai tongkat, atau mencari rute terdekat.";
    }

    return NextResponse.json({
      ok: true,
      text: aiText || fallback,
      usedGemini: Boolean(aiText),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Terjadi kesalahan pada layanan Pandu AI." },
      { status: 500 }
    );
  }
}