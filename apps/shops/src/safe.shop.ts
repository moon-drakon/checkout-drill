import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { Inject, Injectable, type OnApplicationShutdown, type OnModuleInit, UnauthorizedException } from '@nestjs/common'
import { CONFIG, type ShopConfig } from './config.js'
import { GatewayClient } from './gateway.client.js'
import { type Order, type PaidEvent, PRICE_PAISA, readOrder, Shop } from './shop.js'
import { isFromGateway } from './signature.js'

@Injectable()
export class SafeShop extends Shop implements OnModuleInit, OnApplicationShutdown {
  private readonly db = new PGlite()

  constructor(
    @Inject(CONFIG) private readonly config: ShopConfig,
    private readonly gateway: GatewayClient,
  ) {
    super()
  }

  async onModuleInit() {
    await this.db.exec(`
      CREATE TABLE orders (
        id           uuid PRIMARY KEY,
        amount_paisa integer NOT NULL CHECK (amount_paisa > 0),
        status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'needs_review')),
        attempt      integer NOT NULL DEFAULT 1
      );
      -- The primary key allows one movement for each order, even if the code has a mistake.
      CREATE TABLE stock_movements (order_id uuid PRIMARY KEY REFERENCES orders (id));
    `)
  }

  onApplicationShutdown() {
    return this.db.close()
  }

  async createOrder(): Promise<Order> {
    const id = randomUUID()
    await this.db.query(`INSERT INTO orders (id, amount_paisa) VALUES ($1, $2)`, [id, PRICE_PAISA])
    return this.getOrder(id)
  }

  getOrder(orderId: string): Promise<Order> {
    return readOrder(this.db, orderId)
  }

  async checkout(orderId: string): Promise<{ paymentId: string | null }> {
    const order = await this.getOrder(orderId)
    if (order.status !== 'pending') return { paymentId: null }

    const { rows } = await this.db.query<{ attempt: number }>(`SELECT attempt FROM orders WHERE id = $1`, [orderId])
    const attempt = rows[0]!.attempt
    // The same key returns the same payment with its current status. A second click cannot make a second payment.
    const payment = await this.gateway.createPayment(`${orderId}:${attempt}`, orderId, order.amountPaisa)

    if (payment.status === 'paid') {
      await this.settle(orderId, payment.paidPaisa)
      return { paymentId: null }
    }
    if (payment.status === 'cancelled') {
      // A cancelled payment can never take money, so a new attempt is safe.
      await this.db.query(`UPDATE orders SET attempt = attempt + 1 WHERE id = $1 AND attempt = $2`, [orderId, attempt])
      return this.checkout(orderId)
    }
    return { paymentId: payment.id }
  }

  async webhook(body: string, signature: string) {
    // Check the exact bytes that arrived, before anything reads them.
    if (!isFromGateway(this.config.webhookSecret, body, signature)) throw new UnauthorizedException('Wrong signature')
    const event = JSON.parse(body) as PaidEvent
    if (event.type === 'payment.paid') await this.settle(event.orderId, event.paidPaisa)
  }

  async returnPage(orderId: string): Promise<Order> {
    // The status in the address proves nothing. Ask the gateway.
    const order = await this.getOrder(orderId)
    if (order.status === 'pending') {
      const paid = (await this.gateway.listPayments(orderId)).find((payment) => payment.status === 'paid')
      if (paid) await this.settle(orderId, paid.paidPaisa)
    }
    return this.getOrder(orderId)
  }

  /** The only place that changes an order after payment. It is safe to call many times. */
  private async settle(orderId: string, paidPaisa: number | null) {
    const { amountPaisa } = await this.getOrder(orderId)
    const status = paidPaisa === amountPaisa ? 'paid' : 'needs_review'
    // The order and the stock change together, or not at all.
    await this.db.transaction(async (tx) => {
      const { rows } = await tx.query(
        `UPDATE orders SET status = $2 WHERE id = $1 AND status = 'pending' RETURNING id`,
        [orderId, status],
      )
      // No row means that an earlier call already settled this order.
      if (rows.length && status === 'paid') await tx.query(`INSERT INTO stock_movements (order_id) VALUES ($1)`, [orderId])
    })
  }
}
