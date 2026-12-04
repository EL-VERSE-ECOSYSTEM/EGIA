import { createCipheriv, randomBytes } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { nigerianBanks, walletBankAccount } from '@/lib/db/schema'
import { getPaystackSecret, getWalletContext } from '@/lib/wallet/server'
import { rateLimit } from '@/lib/rate-limit'

const schema = z.object({
  bankCode: z.string().trim().min(1).max(20),
  accountNumber: z.string().trim().regex(/^\d{10}$/, 'Enter a valid 10-digit account number.'),
})

type PaystackResponse<T> = {
  status?: boolean
  message?: string
  data?: T
}

function encryptAccountNumber(accountNumber: string) {
  const encodedKey = process.env.WALLET_ENCRYPTION_KEY
  if (!encodedKey) throw new Error('Wallet account encryption is not configured.')
  const key = Buffer.from(encodedKey, 'base64')
  if (key.length !== 32) throw new Error('WALLET_ENCRYPTION_KEY must be a base64-encoded 32-byte key.')

  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(accountNumber, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64url')).join('.')
}

async function paystackRequest<T>(url: string, secret: string, body?: Record<string, string>) {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${secret}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store',
  })
  const result = await response.json() as PaystackResponse<T>
  if (!response.ok || !result.status) {
    throw new Error(result.message || 'The bank account could not be verified.')
  }
  return result.data
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Enter valid bank details.' }, { status: 400 })
  }

  try {
    const context = await getWalletContext()
    if (!['TEACHER', 'SCHOOL_ADMIN', 'STUDENT'].includes(context.role)) {
      return NextResponse.json({ error: 'This account cannot add a withdrawal destination.' }, { status: 403 })
    }

    const limit = rateLimit(`wallet-bank:${context.userId}`, 5, 60 * 60)
    if (!limit.allowed) return NextResponse.json({ error: 'Too many bank verification attempts. Try again later.' }, { status: 429 })

    const bank = await db.query.nigerianBanks.findFirst({
      where: and(eq(nigerianBanks.code, parsed.data.bankCode), eq(nigerianBanks.isActive, true)),
      columns: { name: true, code: true },
    })
    if (!bank) return NextResponse.json({ error: 'Select a supported bank.' }, { status: 400 })

    const secret = getPaystackSecret()
    const query = new URLSearchParams({
      account_number: parsed.data.accountNumber,
      bank_code: bank.code,
    })
    const resolution = await paystackRequest<{ account_name?: string }>(
      `https://api.paystack.co/bank/resolve?${query.toString()}`,
      secret,
    )
    const accountName = resolution?.account_name?.trim()
    if (!accountName) throw new Error('The bank could not confirm the account name.')

    const recipient = await paystackRequest<{ recipient_code?: string }>(
      'https://api.paystack.co/transferrecipient',
      secret,
      {
        type: 'nuban',
        name: accountName,
        account_number: parsed.data.accountNumber,
        bank_code: bank.code,
        currency: 'NGN',
      },
    )
    if (!recipient?.recipient_code) throw new Error('The payout provider did not return a bank recipient.')

    const encryptedAccountNumber = encryptAccountNumber(parsed.data.accountNumber)
    await db.insert(walletBankAccount).values({
      userId: context.userId,
      bankCode: bank.code,
      bankName: bank.name,
      encryptedAccountNumber,
      accountNumberLast4: parsed.data.accountNumber.slice(-4),
      accountName,
      recipientCode: recipient.recipient_code,
      isActive: true,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: walletBankAccount.userId,
      set: {
        bankCode: bank.code,
        bankName: bank.name,
        encryptedAccountNumber,
        accountNumberLast4: parsed.data.accountNumber.slice(-4),
        accountName,
        recipientCode: recipient.recipient_code,
        isActive: true,
        updatedAt: new Date(),
      },
    })

    return NextResponse.json({
      success: true,
      bankName: bank.name,
      accountName,
      accountNumberLast4: parsed.data.accountNumber.slice(-4),
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in to manage your withdrawal account.' }, { status: 401 })
    }
    console.error('Wallet bank account setup failed.', error)
    const message = error instanceof Error ? error.message : 'Bank details could not be saved.'
    const status = message.includes('not configured') ? 503 : 400
    return NextResponse.json({ error: message }, { status })
  }
}
