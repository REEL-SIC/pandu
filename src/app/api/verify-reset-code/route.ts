import { NextResponse } from "next/server";
import crypto from "crypto";

export const runtime = "nodejs";

function getSigningSecret(): string {
  return (
    process.env.OTP_SECRET ||
    process.env.GMAIL_APP_PASSWORD ||
    "temanjalan-reset-secret-key"
  );
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      email?: string;
      code?: string;
      token?: string;
    };
    const email = (body.email || "").trim().toLowerCase();
    const code = (body.code || "").trim();
    const token = (body.token || "").trim();

    if (!email || !code || !token) {
      return NextResponse.json(
        { ok: false, error: "Data verifikasi tidak lengkap." },
        { status: 400 }
      );
    }

    const decoded = Buffer.from(token, "base64url").toString("utf8");
    const [expStr, sig] = decoded.split(".");
    const exp = Number(expStr);

    if (!exp || !sig || Date.now() > exp) {
      return NextResponse.json(
        {
          ok: false,
          error: "Kode verifikasi sudah kedaluwarsa. Silakan kirim ulang kode.",
        },
        { status: 400 }
      );
    }

    const payload = `${email}|${code}|${exp}`;
    const expectedSig = crypto
      .createHmac("sha256", getSigningSecret())
      .update(payload)
      .digest("hex");

    const sigBuf = Buffer.from(sig, "utf8");
    const expBuf = Buffer.from(expectedSig, "utf8");
    if (
      sigBuf.length !== expBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expBuf)
    ) {
      return NextResponse.json(
        { ok: false, error: "Kode verifikasi 6 digit tidak sesuai." },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Kode verifikasi tidak valid." },
      { status: 400 }
    );
  }
}
