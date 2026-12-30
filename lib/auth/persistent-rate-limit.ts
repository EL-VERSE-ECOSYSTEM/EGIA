import 'server-only'

import { createHmac } from 'node:crypto'
import { sqlClient } from '@/lib/db'

let lastCleanupAt = 0

export type AuthRateLimitResult = {
  allowed: boolean
  retryAfter: number
}

function getBucketKey(scope: string, identifier: string) {
  const secret = process.env.OTP_SECRET
  if (!secret) {
    throw new Error('Missing required OTP secret environment variable: OTP_SECRET must be set.')
  }

  return createHmac('sha256', secret)
    .update(`${scope}:${identifier.trim().toLowerCase()}`)
    .digest('hex')
}

export async function consumeAuthRateLimit(
  scope: string,
  identifier: string,
  max: number,
  windowSeconds: number,
): Promise<AuthRateLimitResult> {
  if (!Number.isInteger(max) || max < 1 || !Number.isInteger(windowSeconds) || windowSeconds < 1) {
    throw new Error('Rate limit max and windowSeconds must be positive integers.')
  }

  const key = getBucketKey(scope, identifier)
  const now = new Date()
  const resetAt = new Date(now.getTime() + windowSeconds * 1000)

  if (Date.now() - lastCleanupAt >= 60 * 60 * 1000) {
    await sqlClient`
      DELETE FROM public.auth_rate_limits
      WHERE reset_at < now() - interval '1 day'
    `
    lastCleanupAt = Date.now()
  }

  return sqlClient.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
    const rows = await tx<{ count: number; reset_at: Date }[]>`
      SELECT count, reset_at
      FROM public.auth_rate_limits
      WHERE bucket_key = ${key}
      FOR UPDATE
    `
    const row = rows[0]

    if (!row || new Date(row.reset_at).getTime() <= now.getTime()) {
      await tx`
        INSERT INTO public.auth_rate_limits (bucket_key, count, reset_at, updated_at)
        VALUES (${key}, 1, ${resetAt}, now())
        ON CONFLICT (bucket_key) DO UPDATE SET
          count = 1, reset_at = EXCLUDED.reset_at, updated_at = now()
      `
      return { allowed: true, retryAfter: windowSeconds }
    }

    const currentResetAt = new Date(row.reset_at)
    const retryAfter = Math.max(1, Math.ceil((currentResetAt.getTime() - now.getTime()) / 1000))
    if (row.count >= max) return { allowed: false, retryAfter }

    await tx`
      UPDATE public.auth_rate_limits
      SET count = count + 1, updated_at = now()
      WHERE bucket_key = ${key}
    `

    return { allowed: true, retryAfter }
  })
}
