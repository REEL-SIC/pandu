import { NextResponse } from "next/server";

export const runtime = "nodejs";

interface PanduAiRequest {
  action: "vision" | "route" | "chat";
  foto?: string;
  query?: string;
  destination?: string;
  coords?: { lat: number; lng: number };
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
  };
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
    const parts = data.display_name
      .split(",")
      .map((p) => p.trim())
      .filter((p) => p.length > 0 && !/^\d+[a-zA-Z]?$/.test(p));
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
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 500,
          thinkingConfig: {
            thinkingBudget: 0,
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

    if (body.action === "route") {
      const destQuery = (body.destination || body.query || "").trim();
      if (!destQuery) {
        return NextResponse.json(
          { ok: false, error: "Tujuan rute belum disebutkan." },
          { status: 400 }
        );
      }

      if (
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
          text: "Sinyal GPS tongkat belum terhubung. Rute perjalanan tidak dapat dibuat sebelum lokasi GPS terdeteksi.",
        });
      }

      const origin = body.coords;

      const delta = 0.15;
      const viewbox = `${origin.lng - delta},${origin.lat + delta},${origin.lng + delta},${origin.lat - delta}`;
      const geoRes = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=id&viewbox=${encodeURIComponent(viewbox)}&q=${encodeURIComponent(destQuery)}`,
        {
          headers: { "User-Agent": "PanduSmartCane/1.0" },
        }
      );

      if (!geoRes.ok) {
        return NextResponse.json(
          { ok: false, error: "Gagal mencari lokasi tujuan." },
          { status: 502 }
        );
      }

      const geoData = (await geoRes.json()) as Array<{
        lat: string;
        lon: string;
        display_name: string;
      }>;

      if (!geoData || geoData.length === 0) {
        return NextResponse.json({
          ok: true,
          text: `Maaf, tujuan ${destQuery} tidak ditemukan. Coba sebutkan nama tempat yang lebih spesifik.`,
          found: false,
        });
      }

      const destLat = parseFloat(geoData[0].lat);
      const destLng = parseFloat(geoData[0].lon);

      const nameParts = geoData[0].display_name
        .split(",")
        .map((p) => p.trim())
        .filter((p) => p.length > 0 && !/^\d+[a-zA-Z]?$/.test(p));
      const placeName = nameParts.slice(0, 2).join(", ") || destQuery;

      let distanceM = 0;
      let durationMin = 0;
      let firstStepText = "Ikuti jalur jalan kaki di depan Anda.";

      try {
        const osrmRes = await fetch(
          `https://router.project-osrm.org/route/v1/foot/${origin.lng},${origin.lat};${destLng},${destLat}?overview=false&steps=true`
        );
        if (osrmRes.ok) {
          const osrmData = (await osrmRes.json()) as {
            routes?: Array<{
              distance: number;
              duration: number;
              legs?: Array<{
                steps?: Array<{
                  name?: string;
                  distance?: number;
                  maneuver?: { type?: string; modifier?: string };
                }>;
              }>;
            }>;
          };
          const best = osrmData.routes?.[0];
          if (best) {
            distanceM = Math.round(best.distance);
            durationMin = Math.max(1, Math.round(best.distance / 75));
            const firstStep = best.legs?.[0]?.steps?.[0];
            if (firstStep?.name) {
              firstStepText = `Mulai berjalan di ${firstStep.name}.`;
            }
          }
        }
      } catch {
        // fallback below
      }

      const distLabel =
        distanceM >= 1000
          ? `${(distanceM / 1000).toFixed(1).replace(".", ",")} kilometer`
          : `${distanceM} meter`;

      const durationLabel =
        durationMin >= 60
          ? `${Math.floor(durationMin / 60)} jam${durationMin % 60 > 0 ? ` ${durationMin % 60} menit` : ""}`
          : `${durationMin} menit`;

      const farWarning =
        distanceM > 10000
          ? " Jarak ini terlalu jauh untuk ditempuh dengan berjalan kaki."
          : "";

      return NextResponse.json({
        ok: true,
        found: true,
        placeName,
        destCoords: { lat: destLat, lng: destLng },
        distanceM,
        durationMin,
        text: `Rute pejalan kaki ke ${placeName} berjarak sekitar ${distLabel}, perkiraan ${durationLabel} berjalan kaki.${farWarning} ${firstStepText}`,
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
    const isLocationQuestion =
      lowerQ.includes("di mana") ||
      lowerQ.includes("dimana") ||
      lowerQ.includes("lokasi") ||
      lowerQ.includes("posisi") ||
      lowerQ.includes("alamat") ||
      lowerQ.includes("jalan apa") ||
      lowerQ.includes("daerah mana");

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
      `Kamu adalah Pandu, asisten suara pendamping tunanetra. Jawab singkat (maksimal 2 kalimat), hangat, dan jelas dalam bahasa Indonesia.\n` +
      `Data tongkat saat ini (${t.stickCode || "P-067"}):\n` +
      `- Pengguna: ${t.stickUserName || "Pengguna"}\n` +
      `- Status koneksi tongkat: ${stickConnected ? "TERHUBUNG" : "BELUM TERHUBUNG"}\n` +
      `- Lokasi saat ini: ${locationStatusText}\n` +
      `- Baterai: ${stickConnected && typeof t.battery === "number" ? `${t.battery}%` : "belum tersambung"}\n` +
      `- Jarak sensor depan: ${stickConnected && typeof t.jarakCm === "number" ? `${t.jarakCm} cm` : "belum ada data"}\n` +
      `- Status Edge AI: ${stickConnected ? t.edgeAiLabel || "Jalur Aman" : "belum tersambung"}\n` +
      `- Tujuan aktif: ${stickConnected && t.tujuan ? t.tujuan : "belum ada rute"}\n\n` +
      `ATURAN WAJIB:\n` +
      `1. Jika pengguna menanyakan lokasi/posisi mereka saat ini:\n` +
      `   - Jika Status koneksi tongkat adalah BELUM TERHUBUNG, wajib beri tahu pengguna bahwa tongkat belum terhubung sehingga lokasi saat ini belum dapat diketahui.\n` +
      `   - Jika tongkat TERHUBUNG tetapi GPS belum terdeteksi, beri tahu bahwa tongkat sudah terhubung namun sinyal GPS belum terbaca.\n` +
      `   - Jika tongkat TERHUBUNG dan lokasi tersedia, sebutkan lokasi saat ini secara jelas dan ramah berdasarkan data "Lokasi saat ini".\n` +
      `2. Jangan pernah mengarang alamat atau lokasi.\n\n` +
      `Pertanyaan pengguna: "${userQuestion}"`;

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
    } else {
      fallback = `Status tongkat ${t.edgeAiLabel || "siap"}. ${stickConnected && typeof t.battery === "number"
        ? `Baterai ${t.battery} persen.`
        : "Tongkat belum terhubung."
        } ${stickConnected && typeof t.jarakCm === "number"
          ? `Jarak hambatan depan ${t.jarakCm} sentimeter.`
          : ""
        }`.trim();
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