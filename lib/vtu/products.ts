import 'server-only'
import { z } from 'zod'
import { directCouponRequest, getProviderData } from '@/lib/vtu/directcoupon'

export const BILL_SERVICES = ['AIRTIME', 'DATA', 'ELECTRICITY', 'CABLE', 'TALKMORE', 'EXAM_PIN'] as const
export type BillService = typeof BILL_SERVICES[number]

const commonPhone = {
  phone: z.string().trim().regex(/^\+?[0-9]{10,15}$/),
}

export const billPurchaseSchema = z.discriminatedUnion('service', [
  z.object({ service: z.literal('AIRTIME'), networkId: z.string().trim().min(1).max(64), amount: z.number().int().min(50).max(500_000), ...commonPhone }).strict(),
  z.object({ service: z.literal('DATA'), planId: z.string().trim().min(1).max(64), ...commonPhone }).strict(),
  z.object({
    service: z.literal('ELECTRICITY'),
    providerId: z.string().trim().min(1).max(64),
    meterNumber: z.string().trim().min(5).max(32).regex(/^[A-Za-z0-9-]+$/),
    meterType: z.enum(['PREPAID', 'POSTPAID']),
    amount: z.number().int().min(500).max(1_000_000),
  }).strict(),
  z.object({ service: z.literal('CABLE'), providerId: z.string().trim().min(1).max(64), packageId: z.string().trim().min(1).max(64), smartcardNumber: z.string().trim().min(5).max(32).regex(/^[A-Za-z0-9-]+$/) }).strict(),
  z.object({ service: z.literal('TALKMORE'), networkId: z.string().trim().min(1).max(64), amount: z.number().int().min(50).max(500_000), ...commonPhone }).strict(),
  z.object({ service: z.literal('EXAM_PIN'), boardId: z.string().trim().min(1).max(64), quantity: z.number().int().min(1).max(20) }).strict(),
])

export type BillPurchaseInput = z.infer<typeof billPurchaseSchema>
export type ResolvedBill = {
  amount: number
  description: string
  recipientMasked: string | null
  providerPath: string
  providerBody: Record<string, string | number>
}

export async function getBillCatalog(service: BillService, providerId?: string, boardId?: string) {
  const path = service === 'DATA' ? '/api/plans'
    : service === 'AIRTIME' ? '/api/airtime?networks'
    : service === 'ELECTRICITY' ? '/api/electricity?providers'
    : service === 'CABLE' ? providerId ? `/api/cable?provider_id=${encodeURIComponent(providerId)}` : '/api/cable?providers'
    : service === 'TALKMORE' ? '/api/talkmore?networks'
    : boardId ? `/api/exam_pin?board_id=${encodeURIComponent(boardId)}` : '/api/exam_pin?boards'
  return getProviderData(await directCouponRequest(path))
}

export async function verifyElectricityMeter(providerId: string, meterNumber: string, meterType: 'PREPAID' | 'POSTPAID') {
  const params = new URLSearchParams({
    verify: '',
    provider_id: providerId,
    meter_number: meterNumber,
    meter_type: meterType.toLowerCase(),
  })
  const result = await directCouponRequest(`/api/electricity?${params}`)
  if (!result.data) throw new Error('The meter could not be verified.')
  return result.data
}

export async function resolveBill(input: BillPurchaseInput, idempotencyKey: string): Promise<ResolvedBill> {
  let amount: number
  let description: string
  let recipientMasked: string | null = null
  let providerPath: string
  let providerBody: Record<string, string | number>

  if (input.service === 'AIRTIME' || input.service === 'TALKMORE') {
    const catalog = await getBillCatalog(input.service)
    if (!catalog.some((item) => matchesId(item, input.networkId))) throw new Error('Choose a valid network from the available options.')
    amount = input.amount
    description = `${input.service} top-up`
    recipientMasked = mask(input.phone)
    providerPath = input.service === 'AIRTIME' ? '/api/airtime' : '/api/talkmore'
    providerBody = { network_id: input.networkId, phone: input.phone, amount: input.amount }
  } else if (input.service === 'DATA') {
    const plans = await getBillCatalog('DATA')
    const plan = plans.find((item) => matchesId(item, input.planId))
    if (!plan) throw new Error('Choose a valid data plan from the available options.')
    amount = numericField(plan, ['amount', 'price', 'cost'])
    if (amount <= 0) throw new Error('The provider did not return a valid price for this data plan.')
    description = String(plan.name || plan.plan_name || plan.plan_size || 'Data plan').slice(0, 100)
    recipientMasked = mask(input.phone)
    const planId = Number(input.planId)
    if (!Number.isSafeInteger(planId) || planId < 1) throw new Error('The selected data plan has an invalid provider ID.')
    providerPath = '/api/loadCoupon'
    providerBody = { plan_id: planId, phone_number: input.phone, custom_ref: idempotencyKey }
  } else if (input.service === 'ELECTRICITY') {
    await verifyElectricityMeter(input.providerId, input.meterNumber, input.meterType)
    amount = input.amount
    description = `${input.meterType} electricity bill`
    recipientMasked = mask(input.meterNumber)
    providerPath = '/api/electricity'
    providerBody = {
      provider_id: input.providerId,
      meter_number: input.meterNumber,
      meter_type: input.meterType.toLowerCase(),
      amount: input.amount,
    }
  } else if (input.service === 'CABLE') {
    const packages = await getBillCatalog('CABLE', input.providerId)
    const selected = packages.find((item) => matchesId(item, input.packageId))
    if (!selected) throw new Error('Choose a valid cable package from the available options.')
    amount = numericField(selected, ['amount', 'price', 'cost'])
    if (amount <= 0) throw new Error('The provider did not return a valid price for this package.')
    description = String(selected.name || selected.package_name || 'Cable TV package').slice(0, 100)
    recipientMasked = mask(input.smartcardNumber)
    providerPath = '/api/cable'
    providerBody = {
      provider_id: input.providerId,
      smartcard_number: input.smartcardNumber,
      package_id: input.packageId,
    }
  } else {
    const boards = await getBillCatalog('EXAM_PIN')
    if (!boards.some((item) => matchesId(item, input.boardId))) throw new Error('Choose a valid exam board from the available options.')
    const details = await getBillCatalog('EXAM_PIN', undefined, input.boardId)
    const board = details[0]
    if (!board) throw new Error('The provider did not return pricing for this exam board.')
    const price = numericField(board, ['amount', 'price', 'cost'])
    if (price <= 0) throw new Error('The provider did not return a valid price for this exam PIN.')
    amount = price * input.quantity
    description = `${String(board.name || board.board_name || 'Exam PIN').slice(0, 80)} x ${input.quantity}`
    providerPath = '/api/exam_pin'
    providerBody = { board_id: input.boardId, quantity: input.quantity }
  }

  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
    throw new Error('The bill amount returned by the provider is invalid.')
  }
  return { amount: Math.round(amount * 100) / 100, description, recipientMasked, providerPath, providerBody }
}

function matchesId(item: Record<string, unknown>, id: string) {
  return ['id', 'plan_id', 'network_id', 'provider_id', 'package_id', 'board_id']
    .some((key) => String(item[key] ?? '') === id)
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
