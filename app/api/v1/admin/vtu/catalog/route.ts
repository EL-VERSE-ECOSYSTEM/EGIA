import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getProviderData, directCouponRequest } from '@/lib/vtu/directcoupon'
import { getWalletContext } from '@/lib/wallet/server'

const querySchema = z.object({
  service: z.enum(['DATA', 'AIRTIME', 'ELECTRICITY', 'CABLE', 'TALKMORE', 'EXAM_PIN']),
  providerId: z.string().trim().max(64).optional(),
  boardId: z.string().trim().max(64).optional(),
  networkId: z.string().trim().max(64).optional(),
})

export async function GET(request: Request) {
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) return NextResponse.json({ error: 'Choose a supported bill service.' }, { status: 400 })

  try {
    const actor = await getWalletContext()
    if (actor.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Super Admin access is required.' }, { status: 403 })

    const { service, providerId, boardId, networkId } = parsed.data
    const path = service === 'DATA' ? '/api/plans'
      : service === 'AIRTIME' ? '/api/airtime?networks'
      : service === 'ELECTRICITY' ? '/api/electricity?providers'
      : service === 'CABLE' ? providerId ? `/api/cable?packages&provider_id=${encodeURIComponent(providerId)}` : '/api/cable?providers'
      : service === 'TALKMORE' ? networkId ? `/api/talkmore?plans&network_id=${encodeURIComponent(networkId)}` : '/api/talkmore?networks'
      : boardId ? `/api/exam_pin?board_id=${encodeURIComponent(boardId)}` : '/api/exam_pin?boards'

    const result = await directCouponRequest(path)
    return NextResponse.json({ data: getProviderData(result) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in as a Super Admin.' }, { status: 401 })
    }
    if (error instanceof Error && error.message === 'DirectCoupon VTU services are not configured.') {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    console.error('VTU catalog request failed.', error)
    return NextResponse.json({ error: 'Bill service options could not be loaded.' }, { status: 502 })
  }
}
