/** The shop or the gateway did not follow the contract, so a drill cannot give a result. */
export class DrillError extends Error {}

type Json = Record<string, unknown>

export function localUrl(value: string, name: string): string {
  if (URL.canParse(value)) {
    const url = new URL(value)
    // Drills create fake orders. Never point them at a real site.
    if (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) && !url.username) return url.origin
  }
  throw new DrillError(`${name} must be an http URL on localhost`)
}

async function request(method: string, url: string, body?: object): Promise<Response> {
  try {
    return await fetch(url, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw new DrillError(`${method} ${url} gave no answer`)
  }
}

async function json(method: string, url: string, body?: object): Promise<unknown> {
  const response = await request(method, url, body)
  if (!response.ok) throw new DrillError(`${method} ${url} answered ${response.status}`)
  try {
    return await response.json()
  } catch {
    throw new DrillError(`${method} ${url} did not answer with JSON`)
  }
}

function read(value: unknown, source: string, fields: Record<string, (v: unknown) => boolean>): Json {
  const object = (value ?? {}) as Json
  for (const [field, valid] of Object.entries(fields)) {
    if (!valid(object[field])) throw new DrillError(`${source}: "${field}" is missing or wrong`)
  }
  return object
}

const isText = (v: unknown) => typeof v === 'string' && v !== ''
const isCount = (v: unknown) => Number.isInteger(v) && (v as number) >= 0

export interface Order {
  orderId: string
  amountPaisa: number
  status: string
  /** How many units this order took from stock. Each drill order is for one unit. */
  stockTaken: number
}

/** The four endpoints that a shop needs. */
export class ShopClient {
  constructor(private readonly url: string) {}

  private order = (value: unknown, source: string) =>
    read(value, source, { orderId: isText, amountPaisa: isCount, status: isText, stockTaken: isCount }) as unknown as Order

  async createOrder(): Promise<Order> {
    return this.order(await json('POST', `${this.url}/orders`, {}), 'POST /orders')
  }

  async getOrder(orderId: string): Promise<Order> {
    return this.order(await json('GET', `${this.url}/orders/${encodeURIComponent(orderId)}`), 'GET /orders/:id')
  }

  /** Null means that the shop asks for no payment, for example because the order is already paid. */
  async checkout(orderId: string): Promise<string | null> {
    const value = await json('POST', `${this.url}/orders/${encodeURIComponent(orderId)}/checkout`, {})
    const source = 'POST /orders/:id/checkout'
    return read(value, source, { paymentId: (v) => v === null || isText(v) }).paymentId as string | null
  }

  /** The page where the browser lands after payment. Any answer is fine, because only the order counts. */
  async openReturnPage(orderId: string, paymentId: string, status: string): Promise<void> {
    const response = await request('GET', `${this.url}/return?${new URLSearchParams({ orderId, paymentId, status })}`)
    await response.body?.cancel()
  }
}

export interface Payment {
  id: string
  orderId: string
  amountPaisa: number
  status: 'pending' | 'paid' | 'cancelled'
}

export class GatewayClient {
  constructor(private readonly url: string) {}

  async payments(orderId: string): Promise<Payment[]> {
    return (await json('GET', `${this.url}/payments?${new URLSearchParams({ orderId })}`)) as Payment[]
  }

  async pay(paymentId: string, fault?: 'duplicate-webhook' | 'underpay'): Promise<void> {
    await json('POST', `${this.url}/payments/${encodeURIComponent(paymentId)}/pay`, { fault })
  }

  /** The gateway takes the money and drops the connection, so an error is the correct result here. */
  async payWithTimeout(paymentId: string): Promise<void> {
    try {
      await request('POST', `${this.url}/payments/${encodeURIComponent(paymentId)}/pay`, { fault: 'timeout' })
    } catch {
      return
    }
    throw new DrillError('The gateway answered a payment that should time out')
  }
}
