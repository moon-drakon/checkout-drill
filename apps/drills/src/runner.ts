import { setTimeout as sleep } from 'node:timers/promises'
import { DrillError, GatewayClient, localUrl, ShopClient } from './clients.js'
import { type Drill, DRILLS, NORMAL_PAYMENT, type Outcome } from './drills.js'

/** `error` means that the drill could not run. It is not a pass and not a fail. */
export type Verdict = 'pass' | 'fail' | 'error'

export interface DrillResult {
  id: string
  title: string
  verdict: Verdict
  /** Broken rules, or the reason for an error. */
  problems: string[]
  timeline: { ms: number; actor: 'customer' | 'gateway' | 'shop' | 'drill'; text: string }[]
}

export interface Options {
  shopUrl: string
  gatewayUrl: string
  /** How long the shop has to reach the right result. */
  waitMs?: number
  /** The right result must still be true after this time. This catches late mistakes. */
  settleMs?: number
}

async function runDrill(drill: Drill, options: Options): Promise<DrillResult> {
  const { waitMs = 3000, settleMs = 300 } = options
  const start = Date.now()
  const result: DrillResult = { id: drill.id, title: drill.title, verdict: 'error', problems: [], timeline: [] }
  const log = (actor: DrillResult['timeline'][number]['actor'], text: string) =>
    result.timeline.push({ ms: Date.now() - start, actor, text })

  try {
    const shop = new ShopClient(localUrl(options.shopUrl, 'The shop address'))
    const gateway = new GatewayClient(localUrl(options.gatewayUrl, 'The gateway address'))

    const { orderId, amountPaisa } = await shop.createOrder()
    log('shop', `Created order ${orderId} for ${(amountPaisa / 100).toLocaleString('en')} taka`)
    if ((await gateway.payments(orderId)).length) throw new DrillError(`The shop used the order ID ${orderId} before`)

    const checkout = async () => {
      const paymentId = await shop.checkout(orderId)
      log('shop', paymentId ? `Asked for payment ${paymentId}` : 'Asked for no payment')
      return paymentId
    }
    const paymentId = await checkout()
    const payment = (await gateway.payments(orderId)).find((p) => p.id === paymentId)
    if (!paymentId || !payment) throw new DrillError('The shop did not create a gateway payment with its order ID')
    if (payment.amountPaisa !== amountPaisa) {
      throw new DrillError(`The order costs ${amountPaisa} paisa, but the payment is for ${payment.amountPaisa}`)
    }

    await drill.run(
      {
        checkout,
        async pay(id, fault) {
          await gateway.pay(id, fault)
          log('customer', `Paid ${id}`)
          if (fault === 'duplicate-webhook') log('gateway', 'Sent the same webhook twice')
          if (fault === 'underpay') log('gateway', 'Took half of the amount and reported it as paid')
        },
        async payWithTimeout(id) {
          await gateway.payWithTimeout(id)
          log('customer', `Paid ${id}`)
          log('gateway', 'Took the money, then dropped the connection and sent no webhook')
        },
        async openReturnPage(id, status) {
          await shop.openReturnPage(orderId, id, status)
          log('customer', `Opened the return page with status=${status}, without paying`)
        },
      },
      paymentId,
    )

    const observe = async (): Promise<Outcome> => ({
      order: await shop.getOrder(orderId),
      charges: (await gateway.payments(orderId)).filter((p) => p.status === 'paid').length,
    })
    const allHold = (outcome: Outcome) => drill.rules.every((rule) => rule.holds(outcome))

    const deadline = Date.now() + waitMs
    while (!allHold(await observe()) && Date.now() < deadline) await sleep(50)
    await sleep(settleMs)
    const outcome = await observe()
    log('drill', `Order is "${outcome.order.status}", stock taken ${outcome.order.stockTaken}, charges ${outcome.charges}`)

    result.problems = drill.rules.filter((rule) => !rule.holds(outcome)).map((rule) => rule.problem(outcome))
    result.verdict = result.problems.length ? 'fail' : 'pass'
  } catch (error) {
    if (!(error instanceof DrillError)) throw error
    result.problems = [error.message]
    log('drill', error.message)
  }
  return result
}

export interface Report {
  normalPayment: DrillResult
  /** Empty when the normal payment does not pass, because the drills would then prove nothing. */
  drills: DrillResult[]
}

export async function runDrills(options: Options): Promise<Report> {
  const normalPayment = await runDrill(NORMAL_PAYMENT, options)
  if (normalPayment.verdict !== 'pass') return { normalPayment, drills: [] }
  // Each drill has its own order, so the drills can run at the same time.
  return { normalPayment, drills: await Promise.all(DRILLS.map((drill) => runDrill(drill, options))) }
}
