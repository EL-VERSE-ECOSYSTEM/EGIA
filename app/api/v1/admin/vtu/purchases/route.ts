import { randomUUID } from 'node:crypto'
import { desc, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { platformBillPurchase } from '@/lib/db/schema'
import { rateLimit } from '@/lib/rate-limit'
import { DirectCouponError, directCouponRequest, getProviderData } from '@/lib/vtu/directcoupon'
import { billPurchaseSchema, resolveBill } from '@/lib/vtu/products'
import { getWalletContext, hasSameOrigin } from '@/lib/wallet/server'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function GET() {
  try {
    const actor = await getWalletContext()
    if (actor.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Super Admin access is required.' }, { status: 403 })
    const purchases = await db.select({
      id: platformBillPurchase.id,
      service: platformBillPurchase.service,
      status: platformBillPurchase.status,
      amount: platformBillPurchase.amount,
      providerReference: platformBillPurchase.providerReference,
      recipientMasked: platformBillPurchase.recipientMasked,
      description: platformBillPurchase.description,
      createdAt: platformBillPurchase.createdAt,
    }).from(platformBillPurchase).orderBy(desc(platformBillPurchase.createdAt)).limit(50)
    return NextResponse.json({ purchases }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in as a Super Admin.' }, { status: 401 })
    }
    console.error('VTU purchase history could not be loaded.', error)
    return NextResponse.json({ error: 'Purchase history could not be loaded.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin requests are not allowed.' }, { status: 403 })
  const parsed = billPurchaseSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter valid details for the selected bill service.' }, { status: 400 })
  const idempotencyKey = request.headers.get('x-idempotency-key') || ''
  if (!UUID_PATTERN.test(idempotencyKey)) {
    return NextResponse.json({ error: 'A valid X-Idempotency-Key UUID is required.' }, { status: 400 })
  }

  let actor
  try {
    actor = await getWalletContext()
    if (actor.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Super Admin access is required.' }, { status: 403 })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in as a Super Admin.' }, { status: 401 })
    }
    console.error('VTU purchase authorization failed.', error)
    return NextResponse.json({ error: 'The purchase could not be authorized.' }, { status: 500 })
  }
  const limit = rateLimit(`super-admin-vtu:${actor.userId}`, 5, 10 * 60)
  if (!limit.allowed) return NextResponse.json({ error: 'Purchase limit reached. Try again later.' }, { status: 429, headers: { 'Retry-After': String(limit.retryAfter) } })

  let resolved
  try {
    resolved = await resolveBill(parsed.data, idempotencyKey)
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Choose a valid')) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    if (error instanceof DirectCouponError && error.outcome === 'REJECTED') {
      return NextResponse.json({ error: error.message }, { status: 502 })
    }
    if (error instanceof Error && (error.message.includes('price') || error.message.includes('amount'))) {
      return NextResponse.json({ error: error.message }, { status: 502 })
    }
    console.error('VTU product validation failed.', error)
    return NextResponse.json({ error: 'The selected bill details could not be validated.' }, { status: 502 })
  }

  const purchaseId = randomUUID()
  const [created] = await db.insert(platformBillPurchase).values({
    id: purchaseId,
    idempotencyKey,
    createdBy: actor.userId,
    service: parsed.data.service,
    status: 'PROCESSING',
    amount: resolved.amount.toFixed(2),
    recipientMasked: resolved.recipientMasked,
    description: resolved.description,
  }).onConflictDoNothing().returning({ id: platformBillPurchase.id })

  if (!created) {
    const [existing] = await db.select({ status: platformBillPurchase.status }).from(platformBillPurchase)
      .where(eq(platformBillPurchase.idempotencyKey, idempotencyKey)).limit(1)
    return NextResponse.json({
      error: existing?.status === 'PROCESSING' ? 'This purchase is still processing.' : 'This purchase reference has already been used. Check purchase history before retrying.',
      status: existing?.status || 'UNKNOWN',
    }, { status: 409 })
  }

  try {
    const result = await directCouponRequest(resolved.providerPath, { method: 'POST', body: resolved.providerBody })
    const providerReference = typeof result.ref === 'string' ? result.ref.slice(0, 128) : null
    const providerData = getProviderData(result)
    await db.update(platformBillPurchase).set({
      status: 'SUCCESS',
      providerReference,
      updatedAt: new Date(),
    }).where(eq(platformBillPurchase.id, purchaseId))
    return NextResponse.json({
      success: true,
      purchaseId,
      providerReference,
      data: providerData,
    }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    const rejected = error instanceof DirectCouponError && error.outcome === 'REJECTED'
    await db.update(platformBillPurchase).set({
      status: rejected ? 'FAILED' : 'UNKNOWN',
      updatedAt: new Date(),
    }).where(eq(platformBillPurchase.id, purchaseId))
    console.error('VTU provider purchase failed.', { purchaseId, outcome: rejected ? 'REJECTED' : 'UNKNOWN' })

    if (rejected) {
      return NextResponse.json({
        error: 'The provider declined this purchase. No bill was purchased.',
        purchaseId,
        status: 'FAILED',
      }, { status: 502 })
    }
    return NextResponse.json({
      error: 'The provider outcome could not be confirmed. Check purchase history and the provider account before retrying.',
      purchaseId,
      status: 'UNKNOWN',
    }, { status: 502 })
  }
}
