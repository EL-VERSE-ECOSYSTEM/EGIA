import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { consumeAuthRateLimit } from "@/lib/auth/persistent-rate-limit";
import { deleteOtp, generateOtp, storeOtp } from "@/lib/otp";
import { sendOtpEmail } from "@/lib/mailer";
import { getTrustedClientIp } from "@/lib/auth/trusted-client-ip";
import { safeErrorMessage } from '@/lib/user-facing-error'

const Schema = z.object({ email: z.string().email().max(254) });

export async function POST(req: NextRequest) {
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid email" }, { status: 400 });
  }

  const email = parsed.data.email.trim().toLowerCase();
  const ip = getTrustedClientIp(req.headers);

  const limits = await Promise.all([
    consumeAuthRateLimit("otp-send:email", email, 3, 15 * 60),
    consumeAuthRateLimit("otp-send:cooldown", email, 1, 60),
    ...(ip ? [consumeAuthRateLimit("otp-send:ip", ip, 10, 60 * 60)] : []),
  ]);
  const blockedLimits = limits.filter((limit) => !limit.allowed);
  if (blockedLimits.length > 0) {
    const retryAfter = Math.max(...blockedLimits.map((limit) => limit.retryAfter));
    return NextResponse.json(
      { error: "Too many verification code requests. Please try again later." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }

  try {
    const otp = generateOtp();
    await storeOtp(email, otp);
    let sentSuccess = false;
    let deliveryChannel = "email";

    // 1. Primary Delivery Channel: Nodemailer SMTP Email
    try {
      await sendOtpEmail(email, otp);
      sentSuccess = true;
    } catch (emailErr: unknown) {
      console.warn(
        "[otp/send] Primary SMTP email delivery failed:",
        emailErr instanceof Error ? emailErr.message : emailErr
      );

      // 2. Secondary Fallback Delivery Channel: FCM Push Notification
      try {
        const { sendFCMOtp } = await import("@/lib/services/notifications");
        const { db } = await import("@/lib/db");
        const { user } = await import("@/lib/db/schema");
        const { eq } = await import("drizzle-orm");

        const userRows = await db
          .select({ id: user.id })
          .from(user)
          .where(eq(user.email, email))
          .limit(1);

        if (userRows.length > 0 && userRows[0].id) {
          const fcmOutcome = await sendFCMOtp({
            userId: userRows[0].id,
            otpCode: otp,
            type: "CHANGE_PASSWORD",
            title: "Your EL Learners Verification Code",
          });
          if (fcmOutcome.sent) {
            sentSuccess = true;
            deliveryChannel = "push";
          }
        }
      } catch (fcmErr: unknown) {
        console.warn(
          "[otp/send] Fallback FCM push delivery failed:",
          fcmErr instanceof Error ? fcmErr.message : fcmErr
        );
      }
    }

    if (!sentSuccess) {
      await deleteOtp(email);
      return NextResponse.json(
        { error: "Unable to deliver verification code. Delivery services are temporarily unavailable." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      message: deliveryChannel === "email" ? "Verification code sent to your email" : "Verification code sent to your active device",
      channel: deliveryChannel
    });
  } catch (err: unknown) {
    console.error("[otp/send]", err);
    return NextResponse.json(
      { error: safeErrorMessage(err, "Could not send the verification code. Please try again.") },
      { status: 500 }
    );
  }
}
