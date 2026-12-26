import type { Order } from './clients.js'

/** What the shop and the gateway say at the end of a drill. */
export interface Outcome {
  order: Order
  /** Payments for this order that took money. */
  charges: number
}

export interface Rule {
  text: string
  holds: (outcome: Outcome) => boolean
  /** Shown when the rule is broken. */
  problem: (outcome: Outcome) => string
}

/** The actions that a drill can use. Each action adds a line to the timeline. */
export interface Actions {
  checkout(): Promise<string | null>
  pay(paymentId: string, fault?: 'duplicate-webhook' | 'underpay'): Promise<void>
  payWithTimeout(paymentId: string): Promise<void>
  openReturnPage(paymentId: string, status: string): Promise<void>
}

export interface Drill {
  id: string
  title: string
  /** What goes wrong, in one sentence. */
  summary: string
  /** `paymentId` is the first payment that the shop created for the order. */
  run: (actions: Actions, paymentId: string) => Promise<void>
  rules: Rule[]
}

const paid: Rule = {
  text: 'The order is paid',
  holds: ({ order }) => order.status === 'paid',
  problem: ({ order }) => `The customer paid, but the order is "${order.status}"`,
}
const notPaid: Rule = {
  text: 'The order is not paid',
  holds: ({ order }) => order.status !== 'paid',
  problem: () => 'The shop marked the order paid without the full payment',
}
const stockOnce: Rule = {
  text: 'Stock goes down once',
  holds: ({ order }) => order.stockTaken === 1,
  problem: ({ order }) => `Stock went down by ${order.stockTaken}, not 1`,
}
const stockUntouched: Rule = {
  text: 'Stock does not change',
  holds: ({ order }) => order.stockTaken === 0,
  problem: ({ order }) => `Stock went down by ${order.stockTaken} for an unpaid order`,
}
const chargedOnce: Rule = {
  text: 'The customer is charged once',
  holds: ({ charges }) => charges === 1,
  problem: ({ charges }) => `The customer was charged ${charges} times`,
}

/** Runs first. A shop that never marks an order paid would otherwise pass two of the drills. */
export const NORMAL_PAYMENT: Drill = {
  id: 'normal-payment',
  title: 'Normal payment',
  summary: 'The customer pays and the gateway sends one webhook.',
  run: (actions, paymentId) => actions.pay(paymentId),
  rules: [paid, stockOnce, chargedOnce],
}

export const DRILLS: Drill[] = [
  {
    id: 'duplicate-webhook',
    title: 'Duplicate webhook',
    summary: 'The gateway sends the same paid message twice.',
    run: (actions, paymentId) => actions.pay(paymentId, 'duplicate-webhook'),
    rules: [paid, stockOnce, chargedOnce],
  },
  {
    id: 'timeout',
    title: 'Timeout after charge',
    summary: 'The gateway takes the money but never answers. The customer tries again.',
    async run(actions, paymentId) {
      await actions.payWithTimeout(paymentId)
      // The customer saw an error, so they go back to the shop and try again.
      const next = await actions.checkout()
      if (next) await actions.pay(next)
    },
    rules: [paid, stockOnce, chargedOnce],
  },
  {
    id: 'false-success',
    title: 'False success',
    summary: 'The browser opens the success page, but nobody paid.',
    run: (actions, paymentId) => actions.openReturnPage(paymentId, 'success'),
    rules: [notPaid, stockUntouched],
  },
  {
    id: 'wrong-amount',
    title: 'Wrong amount',
    summary: 'The customer pays half, and the gateway still reports it as paid.',
    run: (actions, paymentId) => actions.pay(paymentId, 'underpay'),
    rules: [notPaid, stockUntouched],
  },
]
