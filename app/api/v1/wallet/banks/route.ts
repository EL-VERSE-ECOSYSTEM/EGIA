import { asc, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { nigerianBanks } from '@/lib/db/schema'

export async function GET() {
  try {
    const banks = await db.select({ name: nigerianBanks.name, code: nigerianBanks.code })
      .from(nigerianBanks)
      .where(eq(nigerianBanks.isActive, true))
      .orderBy(asc(nigerianBanks.name))
    return NextResponse.json({ banks })
  } catch (error) {
    console.error('Wallet bank list could not be loaded.', error)
    return NextResponse.json({ error: 'Supported banks could not be loaded.' }, { status: 500 })
  }
}
