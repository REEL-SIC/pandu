import { NextResponse } from "next/server";
import crypto from "crypto";
import nodemailer from "nodemailer";

export const runtime = "nodejs";

function getSigningSecret(): string {
  return (
    process.env.OTP_SECRET ||
    process.env.GMAIL_APP_PASSWORD ||
    "pandu-reset-secret-key"
  );
}

export function signResetToken(email: string, code: string, exp: number): string {
  const payload = `${email.toLowerCase()}|${code}|${exp}`;
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("hex");
  return Buffer.from(`${exp}.${sig}`).toString("base64url");
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { email?: string };
    const email = (body.email || "").trim().toLowerCase();

    if (!email || !email.includes("@")) {
      return NextResponse.json(
        { ok: false, error: "Alamat Gmail tidak valid." },
        { status: 400 }
      );
    }

    const gmailUser = process.env.GMAIL_USER?.trim();
    const gmailPass = process.env.GMAIL_APP_PASSWORD?.trim();
    const resendKey = process.env.RESEND_API_KEY?.trim();

    if (!((gmailUser && gmailPass) || resendKey)) {
      return NextResponse.json(
        {
          ok: false,
          configured: false,
          error:
            "Layanan email belum dikonfigurasi. Tambahkan GMAIL_USER dan GMAIL_APP_PASSWORD di Environment Variables (.env.local / Vercel).",
        },
        { status: 503 }
      );
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const exp = Date.now() + 10 * 60 * 1000; // berlaku 10 menit
    const token = signResetToken(email, code, exp);

    const subject = "Kode Verifikasi Reset Password — Pandu";
    const html = `
      <div style="font-family: 'Plus Jakarta Sans', Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 16px; color: #000000;">
        <h2 style="margin: 0 0 8px; font-size: 20px; font-weight: 800; color: #000000;">pandu</h2>
        <p style="margin: 0 0 16px; font-size: 14px; color: #374151;">
          Gunakan kode verifikasi berikut untuk mereset password akun Pandu Anda:
        </p>
        <div style="background: #000000; color: #ffffff; font-size: 28px; font-weight: 800; letter-spacing: 6px; text-align: center; padding: 16px; border-radius: 12px; margin: 16px 0;">
          ${code}
        </div>
        <p style="margin: 0; font-size: 12px; color: #6b7280;">
          Kode ini berlaku selama 10 menit. Abaikan email ini jika Anda tidak meminta reset password.
        </p>
      </div>
    `;

    if (gmailUser && gmailPass) {
      const transporter = nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        auth: {
          user: gmailUser,
          pass: gmailPass,
        },
      });

      await transporter.sendMail({
        from: `"Pandu" <${gmailUser}>`,
        to: email,
        subject,
        text: `Kode verifikasi reset password Pandu Anda adalah: ${code} (berlaku 10 menit).`,
        html,
      });
    } else if (resendKey) {
      const resendRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM || "Pandu <onboarding@resend.dev>",
          to: [email],
          subject,
          html,
        }),
      });
      if (!resendRes.ok) {
        throw new Error("Gagal mengirim email via Resend.");
      }
    }

    return NextResponse.json({
      ok: true,
      token,
      expiresInMinutes: 10,
    });
  } catch (err) {
    console.error("send-reset-code error:", err);
    return NextResponse.json(
      {
        ok: false,
        error:
          "Gagal mengirim kode verifikasi ke Gmail. Periksa kredensial Gmail App Password Anda.",
      },
      { status: 500 }
    );
  }
}
