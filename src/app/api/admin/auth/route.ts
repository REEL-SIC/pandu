import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import crypto from "crypto";

export const runtime = "nodejs";

const COOKIE_NAME = "pandu_admin_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 jam

function getAllowedAdminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS || "jiroel07@gmail.com";
  return raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function getAdminPassword(): string {
  return process.env.ADMIN_SECRET_KEY || "panduidreel";
}

function getSigningSecret(): string {
  return (
    process.env.ADMIN_SESSION_SECRET ||
    process.env.ADMIN_SECRET_KEY ||
    "pandu-admin-session-signing-key"
  );
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function createSessionToken(email: string): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const payload = `${email.toLowerCase()}|${exp}`;
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("hex");
  return Buffer.from(`${payload}|${sig}`).toString("base64url");
}

function verifySessionToken(token: string): string | null {
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf8");
    const [email, expStr, sig] = decoded.split("|");
    const exp = Number(expStr);
    if (!email || !exp || !sig || Date.now() > exp) return null;

    const expectedSig = crypto
      .createHmac("sha256", getSigningSecret())
      .update(`${email}|${exp}`)
      .digest("hex");

    if (!safeEqual(sig, expectedSig)) return null;
    if (!getAllowedAdminEmails().includes(email.toLowerCase())) return null;
    return email.toLowerCase();
  } catch {
    return null;
  }
}

export async function GET() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ authenticated: false });
  }
  const email = verifySessionToken(token);
  if (!email) {
    return NextResponse.json({ authenticated: false });
  }
  return NextResponse.json({ authenticated: true, email });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { email?: string; password?: string };
    const email = (body.email || "").trim().toLowerCase();
    const password = body.password || "";

    const allowedEmails = getAllowedAdminEmails();
    const expectedPassword = getAdminPassword();

    const isEmailAllowed = allowedEmails.includes(email);
    const isPasswordValid = safeEqual(password, expectedPassword);

    if (!isEmailAllowed || !isPasswordValid) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Anda bukan pemilik dari Pandu, silakan kembali ke halaman awal.",
        },
        { status: 403 }
      );
    }

    const token = createSessionToken(email);
    const res = NextResponse.json({ ok: true, email });
    res.cookies.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    });
    return res;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Anda bukan pemilik dari Pandu, silakan kembali ke halaman awal.",
      },
      { status: 400 }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
