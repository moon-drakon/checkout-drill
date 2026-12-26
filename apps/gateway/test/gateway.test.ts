import 'reflect-metadata'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module.js'
import { Database } from '../src/database.js'
import { verify } from '../src/signature.js'
import { WebhooksService } from '../src/webhooks.service.js'

const SECRET = 'test-secret-0123456789'
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000'

let app: INestApplication
let gateway: string
let shop: Server
let shopUrl: string
let shopStatus: number
let received: { body: string; signature: string }[]
let nextKey = 0

beforeAll(async () => {
  // A small shop that writes down every webhook it gets.
  shop = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    received.push({ body, signature: String(req.headers['x-drill-signature']) })
    res.writeHead(shopStatus, shopStatus === 302 ? { location: `${shopUrl}/moved` } : {}).end()
  })
  await new Promise<void>((done) => shop.listen(0, '127.0.0.1', done))
  shopUrl = `http://127.0.0.1:${(shop.address() as AddressInfo).port}`

  const config = { webhookSecret: SECRET, port: 0, webhookHosts: ['localhost', '127.0.0.1'] }
  const testing = await Test.createTestingModule({ imports: [AppModule.register(config)] }).compile()
  app = testing.createNestApplication()
  await app.listen(0, '127.0.0.1')
  gateway = await app.getUrl()
}, 30_000)

afterAll(async () => {
  await app?.close()
  await new Promise((done) => shop.close(done))
})

beforeEach(() => {
  received = []
  shopStatus = 200
})

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(gateway + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, json: await response.json() }
}

const order = (changes: object = {}) => ({ orderId: 'ORDER-1', amountPaisa: 50_000, webhookUrl: `${shopUrl}/webhook`, ...changes })
const create = (body: unknown = order(), key = `key-${++nextKey}`) =>
  call('POST', '/payments', body, { 'idempotency-key': key })
const count = async (sql: string, id: string) =>
  (await app.get(Database).client.query<{ n: number }>(sql, [id])).rows[0]!.n

describe('create a payment', () => {
  it('starts as pending and can be read back', async () => {
    const { status, json } = await create()
    expect(status).toBe(201)
    expect(json).toMatchObject({ orderId: 'ORDER-1', amountPaisa: 50_000, status: 'pending', trxId: null, paidPaisa: null })
    expect((await call('GET', `/payments/${json.id}`)).json).toEqual(json)
  })

  it('returns the same payment for the same key', async () => {
    const first = await create(order(), 'same-key')
    const second = await create(order(), 'same-key')
    expect(second.json).toEqual(first.json)
  })

  it('creates one payment when ten requests with one key arrive together', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => create(order(), 'race-key')))
    expect(new Set(results.map((r) => r.json.id)).size).toBe(1)
    expect(await count(`SELECT count(*)::int AS n FROM payments WHERE idempotency_key = $1`, 'race-key')).toBe(1)
  })

  it('rejects the same key with another amount', async () => {
    await create(order(), 'changed-key')
    expect((await create(order({ amountPaisa: 100 }), 'changed-key')).status).toBe(409)
  })

  it('needs an Idempotency-Key', async () => {
    expect((await call('POST', '/payments', order())).status).toBe(400)
  })

  it.each([
    ['zero', { amountPaisa: 0 }],
    ['a negative amount', { amountPaisa: -5 }],
    ['part of a paisa', { amountPaisa: 10.5 }],
    ['text as the amount', { amountPaisa: '500' }],
    ['an amount over the limit', { amountPaisa: 100_000_001 }],
    ['an empty order', { orderId: '' }],
    ['an unknown field', { status: 'paid' }],
    ['another server', { webhookUrl: 'http://example.com/webhook' }],
    ['a host that only looks local', { webhookUrl: 'http://localhost.example.com/' }],
    ['a user name in the URL', { webhookUrl: 'http://user:pass@localhost/' }],
    ['a file URL', { webhookUrl: 'file:///etc/passwd' }],
    ['text that is not a URL', { webhookUrl: 'webhook' }],
  ])('rejects %s', async (_name, changes) => {
    expect((await create(order(changes))).status).toBe(400)
  })
})

describe('pay', () => {
  it('marks the payment paid and sends one signed webhook', async () => {
    const { json: payment } = await create()
    const { status, json } = await call('POST', `/payments/${payment.id}/pay`)
    expect(status).toBe(200)
    expect(json.payment.status).toBe('paid')
    expect(json.payment.trxId).toMatch(/^TRX[0-9A-F]{12}$/)
    expect(json.payment.paidPaisa).toBe(50_000)
    expect(json.webhooks).toEqual([{ statusCode: 200, error: null }])

    expect(received).toHaveLength(1)
    expect(verify(SECRET, received[0]!.body, received[0]!.signature)).toBe(true)
    expect(JSON.parse(received[0]!.body)).toMatchObject({
      type: 'payment.paid',
      paymentId: payment.id,
      orderId: 'ORDER-1',
      amountPaisa: 50_000,
      paidPaisa: 50_000,
      trxId: json.payment.trxId,
    })
  })

  it('charges once and sends one webhook when five pay requests arrive together', async () => {
    const { json: payment } = await create()
    const results = await Promise.all(Array.from({ length: 5 }, () => call('POST', `/payments/${payment.id}/pay`)))
    expect(new Set(results.map((r) => r.json.payment.trxId)).size).toBe(1)
    expect(received).toHaveLength(1)
  })

  it.each([500, 302])('stays paid when the shop answers %i, and records the attempt', async (code) => {
    shopStatus = code
    const { json: payment } = await create()
    const { json } = await call('POST', `/payments/${payment.id}/pay`)
    expect(json.webhooks).toEqual([{ statusCode: code, error: null }])
    expect(received).toHaveLength(1)
    expect((await call('GET', `/payments/${payment.id}`)).json.status).toBe('paid')
  })

  it('stays paid when the shop is offline', async () => {
    // Port 1 has no server, so the connection fails.
    const { json: payment } = await create(order({ webhookUrl: 'http://127.0.0.1:1/' }))
    const { json } = await call('POST', `/payments/${payment.id}/pay`)
    expect(json.payment.status).toBe('paid')
    expect(json.webhooks[0].statusCode).toBeNull()
    expect(json.webhooks[0].error).toBeTruthy()
  })

  it('can send the same event again with the same body', async () => {
    const { json: payment } = await create()
    await call('POST', `/payments/${payment.id}/pay`)
    await app.get(WebhooksService).deliver(JSON.parse(received[0]!.body).eventId)
    expect(received).toHaveLength(2)
    expect(received[1]!.body).toBe(received[0]!.body)
    expect(
      await count(
        `SELECT count(*)::int AS n FROM webhook_deliveries d JOIN webhook_events e ON e.id = d.event_id WHERE e.payment_id = $1`,
        payment.id,
      ),
    ).toBe(2)
  })
})

describe('failures on purpose', () => {
  it('duplicate-webhook sends the same event twice', async () => {
    const { json: payment } = await create()
    const { json } = await call('POST', `/payments/${payment.id}/pay`, { fault: 'duplicate-webhook' })
    expect(json.webhooks).toHaveLength(2)
    expect(received).toHaveLength(2)
    expect(received[1]!.body).toBe(received[0]!.body)
  })

  it('timeout takes the money, gives no answer, and sends no webhook', async () => {
    const { json: payment } = await create()
    await expect(call('POST', `/payments/${payment.id}/pay`, { fault: 'timeout' })).rejects.toThrow()
    expect((await call('GET', `/payments/${payment.id}`)).json.status).toBe('paid')
    expect(received).toHaveLength(0)
  })

  it('underpay reports half of the amount as paid', async () => {
    const { json: payment } = await create()
    const { json } = await call('POST', `/payments/${payment.id}/pay`, { fault: 'underpay' })
    expect(json.payment).toMatchObject({ status: 'paid', amountPaisa: 50_000, paidPaisa: 25_000 })
    expect(JSON.parse(received[0]!.body)).toMatchObject({ amountPaisa: 50_000, paidPaisa: 25_000 })
  })

  it('underpay rejects an amount of one paisa', async () => {
    const { json: payment } = await create(order({ amountPaisa: 1 }))
    expect((await call('POST', `/payments/${payment.id}/pay`, { fault: 'underpay' })).status).toBe(400)
    expect((await call('GET', `/payments/${payment.id}`)).json.status).toBe('pending')
  })

  it('rejects an unknown failure', async () => {
    const { json: payment } = await create()
    expect((await call('POST', `/payments/${payment.id}/pay`, { fault: 'other' })).status).toBe(400)
  })
})

it('lists the payments of one order', async () => {
  const { json: payment } = await create(order({ orderId: 'LIST-1' }))
  await create(order({ orderId: 'LIST-2' }))
  expect((await call('GET', '/payments?orderId=LIST-1')).json).toEqual([payment])
  expect((await call('GET', '/payments')).status).toBe(400)
})

describe('cancel', () => {
  it('cancels a pending payment, which then cannot be paid', async () => {
    const { json: payment } = await create()
    expect((await call('POST', `/payments/${payment.id}/cancel`)).json.status).toBe('cancelled')
    expect((await call('POST', `/payments/${payment.id}/pay`)).status).toBe(409)
    expect(received).toHaveLength(0)
  })

  it('does not cancel a paid payment', async () => {
    const { json: payment } = await create()
    await call('POST', `/payments/${payment.id}/pay`)
    expect((await call('POST', `/payments/${payment.id}/cancel`)).status).toBe(409)
  })
})

describe('unknown payments', () => {
  it('answers 404 for an unknown ID and 400 for a malformed ID', async () => {
    expect((await call('GET', `/payments/${UNKNOWN_ID}`)).status).toBe(404)
    expect((await call('POST', `/payments/${UNKNOWN_ID}/pay`)).status).toBe(404)
    expect((await call('POST', `/payments/${UNKNOWN_ID}/cancel`)).status).toBe(404)
    expect((await call('GET', '/payments/abc')).status).toBe(400)
  })
})
