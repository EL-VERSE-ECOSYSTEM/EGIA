import { randomUUID } from 'node:crypto'
import { desc, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { platformBillPurchase } from '@/lib/db/schema'
import { rateLimit } from '@/lib/rate-limit'
import { directCouponRequest, getProviderData } from '@/lib/vtu/directcoupon'
import { getWalletContext, hasSameOrigin } from '@/lib/wallet/server'

const common = {
  phone: z.string().trim().regex(/^\+?[0-9]{10,15}$/),
}
const purchaseSchema = z.discriminatedUnion('service', [
  z.object({ service: z.literal('AIRTIME'), networkId: z.string().trim().min(1).max(64), amount: z.number().int().min(50).max(500_000), ...common }).strict(),
  z.object({ service: z.literal('DATA'), planId: z.string().trim().min(1).max(64), ...common }).strict(),
  z.object({
    service: z.literal('ELECTRICITY'),
    providerId: z.string().trim().min(1).max(64),
    meterNumber: z.string().trim().min(5).max(32).regex(/^[A-Za-z0-9-]+$/),
    meterType: z.enum(['PREPAID', 'POSTPAID']),
    amount: z.number().int().min(500).max(1_000_000),
  }).strict(),
  z.object({ service: z.literal('CABLE'), providerId: z.string().trim().min(1).max(64), packageId: z.string().trim().min(1).max(64), smartcardNumber: z.string().trim().min(5).max(32).regex(/^[A-Za-z0-9-]+$/) }).strict(),
  z.object({ service: z.literal('TALKMORE'), networkId: z.string().trim().min(1).max(64), amount: z.number().int().min(50).max(500_000), ...common }).strict(),
  z.object({ service: z.literal('EXAM_PIN'), boardId: z.string().trim().min(1).max(64), quantity: z.number().int().min(1).max(20) }).strict(),
])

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
  const parsed = purchaseSchema.safeParse(await request.json().catch(() => null))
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

  let providerPath: string
  let providerBody: Record<string, string | number>
  let amount: number | null
  let recipient: string | null
  let description: string
  try {
    const product = parsed.data
    if (product.service === 'AIRTIME' || product.service === 'TALKMORE') {
      const networks = await directCouponRequest(product.service === 'AIRTIME' ? '/api/airtime?networks' : '/api/talkmore?networks')
      if (!getProviderData(networks).some((entry) => matchesId(entry, product.networkId))) {
        return NextResponse.json({ error: 'Choose a valid network from the available options.' }, { status: 400 })
      }
      amount = product.amount
      recipient = mask(product.phone)
      description = `${product.service} top-up`
      providerPath = product.service === 'AIRTIME' ? '/api/airtime' : '/api/talkmore'
      providerBody = { network_id: product.networkId, phone: product.phone, amount: product.amount }
    } else if (product.service === 'DATA') {
      const plans = await directCouponRequest('/api/plans')
      const plan = getProviderData(plans).find((entry) => matchesId(entry, product.planId))
      if (!plan) return NextResponse.json({ error: 'Choose a valid data plan from the available options.' }, { status: 400 })
      amount = numericField(plan, ['amount', 'price', 'cost'])
      if (amount <= 0) return NextResponse.json({ error: 'The provider did not return a valid price for this data plan.' }, { status: 400 })
      recipient = mask(product.phone)
      description = `${String(plan.name || plan.plan_name || plan.plan_size || 'Data plan').slice(0, 100)}`
      providerPath = '/api/loadCoupon'
      providerBody = { plan_id: Number(product.planId), phone_number: product.phone, custom_ref: idempotencyKey }
    } else if (product.service === 'ELECTRICITY') {
      await verifyMeter(product.providerId, product.meterNumber, product.meterType)
      amount = product.amount
      recipient = mask(product.meterNumber)
      description = `${product.meterType} electricity bill`
      providerPath = '/api/electricity'
      providerBody = { provider_id: product.providerId, meter_number: product.meterNumber, meter_type: product.meterType.toLowerCase(), amount: product.amount }
    } else if (product.service === 'CABLE') {
      const packages = await directCouponRequest(`/api/cable?provider_id=${encodeURIComponent(product.providerId)}`)
      const pack = getProviderData(packages).find((entry) => matchesId(entry, product.packageId))
      if (!pack) return NextResponse.json({ error: 'Choose a valid cable package from the available options.' }, { status: 400 })
      amount = numericField(pack, ['amount', 'price', 'cost'])
      if (amount <= 0) return NextResponse.json({ error: 'The provider did not return a valid price for this package.' }, { status: 400 })
      recipient = mask(product.smartcardNumber)
      description = `${String(pack.name || pack.package_name || 'Cable TV package').slice(0, 100)}`
      providerPath = '/api/cable'
      providerBody = { provider_id: product.providerId, smartcard_number: product.smartcardNumber, package_id: product.packageId }
    } else {
      const boards = await directCouponRequest('/api/exam_pin?boards')
      if (!getProviderData(boards).some((entry) => matchesId(entry, product.boardId))) {
        return NextResponse.json({ error: 'Choose a valid exam board from the available options.' }, { status: 400 })
      }
      const details = await directCouponRequest(`/api/exam_pin?board_id=${encodeURIComponent(product.boardId)}`)
      const board = getProviderData(details)[0] || {}
      amount = numericField(board, ['amount', 'price', 'cost']) * product.quantity
      if (amount <= 0) return NextResponse.json({ error: 'The provider did not return a valid price for this exam PIN.' }, { status: 400 })
      recipient = null
      description = `${String(board.name || board.board_name || 'Exam PIN').slice(0, 80)} x ${product.quantity}`
      providerPath = '/api/exam_pin'
      providerBody = { board_id: product.boardId, quantity: product.quantity }
    }
  } catch {
    console.error('VTU product validation failed.')
    return NextResponse.json({ error: 'The selected bill details could not be validated.' }, { status: 502 })
  }

  const purchaseId = randomUUID()
  const [created] = await db.insert(platformBillPurchase).values({
    id: purchaseId,
    idempotencyKey,
    createdBy: actor.userId,
    service: parsed.data.service,
    status: 'PROCESSING',
    amount: amount === null ? null : amount.toFixed(2),
    recipientMasked: recipient,
    description,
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
    const result = await directCouponRequest(providerPath, { method: 'POST', body: providerBody })
    const providerReference = typeof result.ref === 'string' ? result.ref.slice(0, 128) : null
    await db.update(platformBillPurchase).set({
      status: 'SUCCESS',
      providerReference,
      updatedAt: new Date(),
    }).where(eq(platformBillPurchase.id, purchaseId))
    return NextResponse.json({ success: true, purchaseId, providerReference, data: getProviderData(result) }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  } catch {
    await db.update(platformBillPurchase).set({
      status: 'UNKNOWN',
      updatedAt: new Date(),
    }).where(eq(platformBillPurchase.id, purchaseId))
    console.error('VTU provider purchase failed; outcome marked unknown.', { purchaseId })
    return NextResponse.json({
      error: 'The provider outcome could not be confirmed. Check purchase history and the provider account before retrying.',
      purchaseId,
      status: 'UNKNOWN',
    }, { status: 502 })
  }
}

function matchesId(item: Record<string, unknown>, id: string) {
  return ['id', 'plan_id', 'network_id', 'provider_id', 'package_id', 'board_id'].some((key) => String(item[key] ?? '') === id)
}

function numericField(item: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const amount = Number(item[key])
    if (Number.isFinite(amount) && amount > 0) return amount
  }
  return 0
}

function mask(value: string) {
  return `${'*'.repeat(Math.max(0, value.length - 4))}${value.slice(-4)}`
}

async function verifyMeter(providerId: string, meterNumber: string, meterType: 'PREPAID' | 'POSTPAID') {
  const params = new URLSearchParams({
    verify: '',
    provider_id: providerId,
    meter_number: meterNumber,
    meter_type: meterType.toLowerCase(),
  })
  await directCouponRequest(`/api/electricity?${params}`)
}
