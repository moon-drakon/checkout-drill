import 'reflect-metadata'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { INestApplication } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { AppModule } from '../../gateway/src/app.module.js'
import { runDrills } from '../src/runner.js'

type Bug =
  | 'counts every webhook'
  | 'never asks the gateway'
  | 'charges again'
  | 'trusts the return page'
  | 'ignores the paid amount'
  | 'never marks paid'
  | 'takes stock late, twice'
  | 'reuses order IDs'
  | 'wrong payment amount'
  | 'answers with HTML'

let gateway: INestApplication
let gatewayUrl: string
let shop: Server | undefined

beforeAll(async () => {
  const config = { webhookSecret: 'test-secret-0123456789', port: 0, webhookHosts: ['localhost', '127.0.0.1'] }
  gateway = await NestFactory.create(AppModule.register(config), { logger: false })
  await gateway.listen(0, '127.0.0.1')
  gatewayUrl = await gateway.getUrl()
}, 30_000)
afterAll(() => gateway?.close())
afterEach(() => new Promise<void>((done) => (shop ? shop.close(() => done()) : done())))

let nextOrder = 0

/** A small shop in memory. It is correct, except for the bugs that a test asks for. */
async function startShop(...bugs: Bug[]): Promise<string> {
  const has = (bug: Bug) => bugs.includes(bug)
  const orders = new Map<string, { orderId: string; amountPaisa: number; status: string; stockTaken: number; paymentId?: string }>()
  let url = ''

  const markPaid = (orderId: string, paidPaisa: number) => {
    const order = orders.get(orderId)!
    if (has('never marks paid')) return
    if (paidPaisa !== order.amountPaisa && !has('ignores the paid amount')) return
    if (order.status === 'paid' && !has('counts every webhook')) return
    order.status = 'paid'
    order.stockTaken++
    if (has('takes stock late, twice')) setTimeout(() => order.stockTaken++, 100)
  }

  const createPayment = async (orderId: string, amountPaisa: number, key: string) => {
    const response = await fetch(`${gatewayUrl}/payments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': key },
      body: JSON.stringify({ orderId, amountPaisa, webhookUrl: `${url}/webhook` }),
    })
    return ((await response.json()) as { id: string }).id
  }

  shop = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const { pathname, searchParams } = new URL(req.url!, url)
    const send = (value: unknown) => res.end(JSON.stringify(value))
    const id = pathname.split('/')[2] ?? ''

    if (has('answers with HTML')) return res.end('<h1>Shop</h1>')
    if (pathname === '/orders') {
      const orderId = has('reuses order IDs') ? 'ORDER' : `TEST-${++nextOrder}`
      orders.set(orderId, { orderId, amountPaisa: 50_000, status: 'pending', stockTaken: 0 })
      return send(orders.get(orderId))
    }
    if (pathname.endsWith('/checkout')) {
      const order = orders.get(id)!
      if (order.paymentId && has('charges again')) return send({ paymentId: await createPayment(id, order.amountPaisa, `${id}-again`) })
      if (order.paymentId && !has('never asks the gateway')) {
        const payment = (await (await fetch(`${gatewayUrl}/payments/${order.paymentId}`)).json()) as { status: string; paidPaisa: number }
        if (payment.status === 'paid') markPaid(id, payment.paidPaisa)
      }
      if (order.status === 'paid') return send({ paymentId: null })
      order.paymentId ??= await createPayment(id, has('wrong payment amount') ? 1000 : order.amountPaisa, id)
      return send({ paymentId: order.paymentId })
    }
    if (pathname === '/webhook') {
      const event = JSON.parse(text) as { orderId: string; paidPaisa: number }
      markPaid(event.orderId, event.paidPaisa)
      return res.end()
    }
    if (pathname === '/return') {
      const order = orders.get(searchParams.get('orderId')!)!
      if (has('trusts the return page') && searchParams.get('status') === 'success') markPaid(order.orderId, order.amountPaisa)
      return res.end()
    }
    return send(orders.get(id))
  })
  await new Promise<void>((done) => shop!.listen(0, '127.0.0.1', done))
  url = `http://127.0.0.1:${(shop.address() as AddressInfo).port}`
  return url
}

const run = async (...bugs: Bug[]) => runDrills({ shopUrl: await startShop(...bugs), gatewayUrl, waitMs: 500 })
const failed = (drills: { id: string; verdict: string }[]) => drills.filter((d) => d.verdict !== 'pass').map((d) => [d.id, d.verdict])

describe('a correct shop', () => {
  it('passes the normal payment and all four drills', async () => {
    const { normalPayment, drills } = await run()
    expect(normalPayment).toMatchObject({ verdict: 'pass', problems: [] })
    expect(drills.map((d) => [d.id, d.verdict, d.problems])).toEqual([
      ['duplicate-webhook', 'pass', []],
      ['timeout', 'pass', []],
      ['false-success', 'pass', []],
      ['wrong-amount', 'pass', []],
    ])
  })
})

describe('a shop with one bug fails only the matching drill', () => {
  it.each([
    ['counts every webhook', 'duplicate-webhook', 'Stock went down by 2, not 1'],
    ['never asks the gateway', 'timeout', 'The customer paid, but the order is "pending"'],
    ['charges again', 'timeout', 'The customer was charged 2 times'],
    ['trusts the return page', 'false-success', 'The shop marked the order paid without the full payment'],
    ['ignores the paid amount', 'wrong-amount', 'The shop marked the order paid without the full payment'],
  ] as const)('%s: %s', async (bug, drill, problem) => {
    const { drills } = await run(bug)
    expect(failed(drills)).toEqual([[drill, 'fail']])
    expect(drills.find((d) => d.id === drill)!.problems).toContain(problem)
  })
})

describe('when a result would prove nothing', () => {
  it('stops after the normal payment if the shop never marks an order paid', async () => {
    const { normalPayment, drills } = await run('never marks paid')
    expect(normalPayment.verdict).toBe('fail')
    expect(drills).toEqual([])
  })

  it('catches stock that changes again after the right result', async () => {
    expect((await run('takes stock late, twice')).normalPayment.problems).toEqual(['Stock went down by 2, not 1'])
  })

  it.each([
    ['wrong payment amount', 'the payment is for 1000'],
    ['answers with HTML', 'did not answer with JSON'],
  ] as const)('reports an error, not a fail, when the shop %s', async (bug, problem) => {
    const { normalPayment } = await run(bug)
    expect(normalPayment.verdict).toBe('error')
    expect(normalPayment.problems[0]).toContain(problem)
  })

  it('reports an error for a used order ID', async () => {
    const { normalPayment, drills } = await run('reuses order IDs')
    expect(normalPayment.verdict).toBe('pass')
    expect(new Set(drills.map((d) => d.verdict))).toEqual(new Set(['error']))
  })

  it('reports an error when the shop is offline', async () => {
    const { normalPayment } = await runDrills({ shopUrl: 'http://127.0.0.1:1', gatewayUrl })
    expect(normalPayment).toMatchObject({ verdict: 'error' })
    expect(normalPayment.problems[0]).toContain('gave no answer')
  })

  it.each(['https://example.com', 'http://localhost.example.com', 'http://user@localhost', 'shop'])('refuses the shop address %s', async (shopUrl) => {
    const { normalPayment } = await runDrills({ shopUrl, gatewayUrl })
    expect(normalPayment.problems).toEqual(['The shop address must be an http URL on localhost'])
  })
})
