import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { consumeAuthRateLimit } from "@/lib/auth/persistent-rate-limit";
import { verifyOtp } from "@/lib/otp";
import { getTrustedClientIp } from "@/lib/auth/trusted-client-ip";

const Schema = z.object({
  email: z.string().email().max(254),
  otp: z.string().regex(/^\d{6}$/, "6-digit code required"),
});

export async function POST(req: NextRequest) {
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0].message },
      { status: 400 }
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  const ip = getTrustedClientIp(req.headers);

  const limits = await Promise.all([
    consumeAuthRateLimit("otp-verify:email", email, 10, 15 * 60),
    ...(ip ? [consumeAuthRateLimit("otp-verify:ip", ip, 20, 15 * 60)] : []),
  ]);
  const blockedLimits = limits.filter((limit) => !limit.allowed);
  if (blockedLimits.length > 0) {
    const retryAfter = Math.max(...blockedLimits.map((limit) => limit.retryAfter));
    return NextResponse.json(
      { error: "Too many attempts." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }

  const result = await verifyOtp(email, parsed.data.otp);
  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: 400 });
  }

  // ✅ OTP verified — issue session / create user / mark verified
  return NextResponse.json({ success: true, verified: true });
}
