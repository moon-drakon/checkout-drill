import 'reflect-metadata'
import type { INestApplication } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runDrills } from '../../drills/src/runner.js'
import { AppModule as GatewayModule } from '../../gateway/src/app.module.js'
import { sign } from '../../gateway/src/signature.js'
import { AppModule } from '../src/app.module.js'
import { loadConfig, type ShopConfig } from '../src/config.js'

const SECRET = 'test-secret-0123456789'
const apps: INestApplication[] = []
let gateway: string
let naive: string
let safe: string

async function startShop(shop: ShopConfig['shop'], gatewayUrl: string): Promise<string> {
  const config: ShopConfig = { shop, port: 0, url: '', gatewayUrl, webhookSecret: SECRET }
  const app = await NestFactory.create(AppModule.register(config), { rawBody: true, logger: false })
  apps.push(app)
  await app.listen(0, '127.0.0.1')
  // The port is known only now. The shop reads the address when it creates a payment.
  return (config.url = await app.getUrl())
}

beforeAll(async () => {
  const config = { webhookSecret: SECRET, port: 0, webhookHosts: ['localhost', '127.0.0.1'] }
  const app = await NestFactory.create(GatewayModule.register(config), { logger: false })
  apps.push(app)
  await app.listen(0, '127.0.0.1')
  gateway = await app.getUrl()
  ;[naive, safe] = await Promise.all([startShop('naive', gateway), startShop('safe', gateway)])
}, 60_000)
afterAll(() => Promise.all(apps.map((app) => app.close())))

async function call(method: string, url: string, body?: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, { method, body, headers: body ? { 'content-type': 'application/json', ...headers } : headers })
  return { status: response.status, json: await response.json() }
}
const newOrder = async (shop: string): Promise<string> => (await call('POST', `${shop}/orders`)).json.orderId
const checkout = async (shop: string, id: string) => (await call('POST', `${shop}/orders/${id}/checkout`)).json.paymentId
const order = async (shop: string, id: string) => (await call('GET', `${shop}/orders/${id}`)).json
const pay = (paymentId: string, fault?: string) => call('POST', `${gateway}/payments/${paymentId}/pay`, JSON.stringify({ fault }))
const paidEvent = (orderId: string, paidPaisa = 125_000) => JSON.stringify({ type: 'payment.paid', orderId, paidPaisa })
const send = (shop: string, body: string, signature?: string) =>
  call('POST', `${shop}/webhook`, body, signature ? { 'x-drill-signature': signature } : {})

describe('drills', () => {
  it('the naive shop passes a normal payment and fails all four drills', async () => {
    const { normalPayment, drills } = await runDrills({ shopUrl: naive, gatewayUrl: gateway, waitMs: 500 })
    expect(normalPayment.verdict).toBe('pass')
    expect(drills.map((d) => d.verdict)).toEqual(['fail', 'fail', 'fail', 'fail'])
  })

  it('the safe shop passes a normal payment and all four drills', async () => {
    const { normalPayment, drills } = await runDrills({ shopUrl: safe, gatewayUrl: gateway })
    expect([normalPayment, ...drills].map((d) => [d.id, d.problems])).toEqual([
      ['normal-payment', []],
      ['duplicate-webhook', []],
      ['timeout', []],
      ['false-success', []],
      ['wrong-amount', []],
    ])
  })
})

describe('a webhook that the gateway did not send', () => {
  it('marks the order paid in the naive shop', async () => {
    const id = await newOrder(naive)
    await send(naive, paidEvent(id))
    expect((await order(naive, id)).status).toBe('paid')
  })

  it.each([
    ['no signature', () => undefined],
    ['another secret', (body: string) => sign('another-secret-01234', body)],
    ['a signature for another body', () => sign(SECRET, '{}')],
    ['a signature that is ten minutes old', (body: string) => sign(SECRET, body, Math.floor(Date.now() / 1000) - 600)],
  ])('is rejected by the safe shop: %s', async (_name, signature) => {
    const id = await newOrder(safe)
    const body = paidEvent(id)
    expect((await send(safe, body, signature(body))).status).toBe(401)
    expect(await order(safe, id)).toMatchObject({ status: 'pending', stockTaken: 0 })
  })
})

describe('the safe shop', () => {
  it('takes stock once when ten copies of a webhook arrive together', async () => {
    const id = await newOrder(safe)
    const body = paidEvent(id)
    const results = await Promise.all(Array.from({ length: 10 }, () => send(safe, body, sign(SECRET, body))))
    expect(results.every((r) => r.status === 200)).toBe(true)
    expect(await order(safe, id)).toMatchObject({ status: 'paid', stockTaken: 1 })
  })

  it('makes one payment when the customer clicks five times', async () => {
    const id = await newOrder(safe)
    const payments = await Promise.all(Array.from({ length: 5 }, () => checkout(safe, id)))
    expect(payments[0]).toBeTruthy()
    expect(new Set(payments).size).toBe(1)
  })

  it('keeps an underpaid order for review and asks for no more money', async () => {
    const id = await newOrder(safe)
    await pay(await checkout(safe, id), 'underpay')
    expect(await order(safe, id)).toMatchObject({ status: 'needs_review', stockTaken: 0 })
    expect(await checkout(safe, id)).toBeNull()
  })

  it('makes a new payment after a cancelled one', async () => {
    const id = await newOrder(safe)
    const first = await checkout(safe, id)
    await call('POST', `${gateway}/payments/${first}/cancel`)
    const second = await checkout(safe, id)
    expect(second).toBeTruthy()
    expect(second).not.toBe(first)
    await pay(second)
    expect(await order(safe, id)).toMatchObject({ status: 'paid', stockTaken: 1 })
  })

  it('finds a payment with a lost webhook when the customer opens the return page', async () => {
    const id = await newOrder(safe)
    await pay(await checkout(safe, id), 'timeout').catch(() => {})
    expect((await order(safe, id)).status).toBe('pending')
    const { json } = await call('GET', `${safe}/return?orderId=${id}&status=failed`)
    expect(json).toMatchObject({ status: 'paid', stockTaken: 1 })
  })

  it('answers 502 when the gateway is offline, and the order stays pending', async () => {
    const shop = await startShop('safe', 'http://127.0.0.1:1')
    const id = await newOrder(shop)
    expect((await call('POST', `${shop}/orders/${id}/checkout`)).status).toBe(502)
    expect((await order(shop, id)).status).toBe('pending')
  }, 30_000)

  it('answers 404 for an unknown order and 400 for an empty webhook', async () => {
    expect((await call('GET', `${safe}/orders/00000000-0000-4000-8000-000000000000`)).status).toBe(404)
    expect((await call('POST', `${safe}/webhook`)).status).toBe(400)
  })
})

describe('config', () => {
  it('needs a known shop, and a secret for the safe shop only', () => {
    expect(() => loadConfig({})).toThrow('SHOP')
    expect(() => loadConfig({ SHOP: 'safe' })).toThrow('WEBHOOK_SECRET')
    expect(loadConfig({ SHOP: 'naive' })).toMatchObject({ port: 5001, url: 'http://127.0.0.1:5001' })
  })
})
