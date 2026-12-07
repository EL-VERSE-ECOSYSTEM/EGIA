import test from 'node:test'
import assert from 'node:assert/strict'
import { DirectCouponError, directCouponRequest } from '../lib/vtu/directcoupon'

async function withProviderConfig(run: () => Promise<void>) {
  const previousToken = process.env.DATA_API
  const previousBaseUrl = process.env.DATA_BASE_URL
  process.env.DATA_API = 'test-token'
  process.env.DATA_BASE_URL = 'https://directcoupon.com.ng'
  try {
    await run()
  } finally {
    if (previousToken === undefined) delete process.env.DATA_API
    else process.env.DATA_API = previousToken
    if (previousBaseUrl === undefined) delete process.env.DATA_BASE_URL
    else process.env.DATA_BASE_URL = previousBaseUrl
  }
}

test('provider server errors remain uncertain and are not refunded as definite failures', async () => {
  await withProviderConfig(async () => {
    const previousFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response('{"error":true}', { status: 503 })) as typeof fetch
    try {
      await assert.rejects(directCouponRequest('/api/airtime', { method: 'POST', body: { amount: 100 } }), (error: unknown) => {
        assert.ok(error instanceof DirectCouponError)
        assert.equal(error.outcome, 'UNKNOWN')
        return true
      })
    } finally {
      globalThis.fetch = previousFetch
    }
  })
})

test('provider client errors are definite rejections', async () => {
  await withProviderConfig(async () => {
    const previousFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response('{"error":true,"desc":"invalid"}', { status: 400 })) as typeof fetch
    try {
      await assert.rejects(directCouponRequest('/api/airtime', { method: 'POST', body: { amount: 100 } }), (error: unknown) => {
        assert.ok(error instanceof DirectCouponError)
        assert.equal(error.outcome, 'REJECTED')
        return true
      })
    } finally {
      globalThis.fetch = previousFetch
    }
  })
})
