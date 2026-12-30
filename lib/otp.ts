import crypto from "crypto";
import { db } from "./db";
import { otpRecords } from "./db/schema";
import { and, eq, gt, lt, sql } from "drizzle-orm";

const OTP_TTL = 10 * 60;      // 10 min
const MAX_ATTEMPTS = 5;

export function generateOtp(): string {
  return crypto.randomInt(100_000, 1_000_000).toString();
}

export function hashOtp(email: string, otp: string, purpose = "GENERAL"): string {
  const secret = process.env.OTP_SECRET;
  if (!secret) {
    throw new Error("Missing required OTP secret environment variable: OTP_SECRET must be set.");
  }
  const normalizedEmail = email.toLowerCase();
  const payload = purpose === "GENERAL"
    ? `${normalizedEmail}:${otp}`
    : `${normalizedEmail}:${purpose}:${otp}`;
  return crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");
}

export async function storeOtp(email: string, otp: string, purpose = "GENERAL") {
  const normalizedEmail = email.trim().toLowerCase();
  const hash = hashOtp(normalizedEmail, otp, purpose);
  const expiresAt = Date.now() + OTP_TTL * 1000;

  await db
    .insert(otpRecords)
    .values({
      id: crypto.randomUUID(),
      email: normalizedEmail,
      purpose,
      hash,
      attempts: 0,
      expiresAt: new Date(expiresAt),
      createdAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [otpRecords.email, otpRecords.purpose],
      set: {
        hash,
        attempts: 0,
        expiresAt: new Date(expiresAt),
      },
    });
}

export async function deleteOtp(email: string, purpose = "GENERAL") {
  await db.delete(otpRecords).where(
    and(eq(otpRecords.email, email.trim().toLowerCase()), eq(otpRecords.purpose, purpose))
  );
}

export async function verifyOtp(
  email: string,
  otp: string,
  purpose = "GENERAL"
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const normalizedEmail = email.trim().toLowerCase();
  const [rec] = await db
    .select({
      hash: otpRecords.hash,
      attempts: otpRecords.attempts,
      expiresAt: otpRecords.expiresAt,
    })
    .from(otpRecords)
    .where(and(eq(otpRecords.email, normalizedEmail), eq(otpRecords.purpose, purpose)))
    .limit(1);

  if (!rec || Date.now() > new Date(rec.expiresAt).getTime()) {
    if (rec) {
      await db.delete(otpRecords).where(
        and(eq(otpRecords.email, normalizedEmail), eq(otpRecords.purpose, purpose), eq(otpRecords.hash, rec.hash))
      );
    }
    return { ok: false, reason: "Code expired or not found" };
  }

  if (rec.attempts >= MAX_ATTEMPTS) {
    await db.delete(otpRecords).where(
      and(eq(otpRecords.email, normalizedEmail), eq(otpRecords.purpose, purpose), eq(otpRecords.hash, rec.hash))
    );
    return { ok: false, reason: "Too many attempts — request a new code" };
  }

  const expected = hashOtp(normalizedEmail, otp, purpose);
  const valid =
    rec.hash.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(rec.hash), Buffer.from(expected));

  if (!valid) {
    await db
      .update(otpRecords)
      .set({ attempts: sql`${otpRecords.attempts} + 1` })
      .where(and(
        eq(otpRecords.email, normalizedEmail),
        eq(otpRecords.purpose, purpose),
        eq(otpRecords.hash, rec.hash),
        lt(otpRecords.attempts, MAX_ATTEMPTS),
        gt(otpRecords.expiresAt, new Date()),
      ));
    return { ok: false, reason: "Invalid code" };
  }

  const [deleted] = await db.delete(otpRecords).where(and(
    eq(otpRecords.email, normalizedEmail),
    eq(otpRecords.purpose, purpose),
    eq(otpRecords.hash, rec.hash),
    lt(otpRecords.attempts, MAX_ATTEMPTS),
    gt(otpRecords.expiresAt, new Date()),
  )).returning({ id: otpRecords.id });

  return deleted ? { ok: true } : { ok: false, reason: "Code expired or not found" };
}
