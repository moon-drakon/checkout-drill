import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common'
import { GatewayClient } from './gateway.client.js'
import { type Order, type PaidEvent, PRICE_PAISA, readOrder, Shop } from './shop.js'

/** WRONG ON PURPOSE. This shop works for a normal payment and has five common mistakes. Do not copy it. */
@Injectable()
export class NaiveShop extends Shop implements OnModuleInit, OnApplicationShutdown {
  private readonly db = new PGlite()

  constructor(private readonly gateway: GatewayClient) {
    super()
  }

  async onModuleInit() {
    await this.db.exec(`
      CREATE TABLE orders (
        id           uuid PRIMARY KEY,
        amount_paisa integer NOT NULL,
        status       text NOT NULL DEFAULT 'pending'
      );
      CREATE TABLE stock_movements (order_id uuid NOT NULL REFERENCES orders (id));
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

  async checkout(orderId: string) {
    const order = await this.getOrder(orderId)
    // Mistake 1: every click makes a new payment, even when the first one took the money.
    const payment = await this.gateway.createPayment(randomUUID(), orderId, order.amountPaisa)
    return { paymentId: payment.id }
  }

  async webhook(body: string) {
    // Mistake 2: nobody checks the signature, so anyone can send this request.
    const event = JSON.parse(body) as PaidEvent
    // Mistake 3: nobody compares paidPaisa with the price.
    await this.markPaid(event.orderId)
  }

  async returnPage(orderId: string, status: string): Promise<Order> {
    // Mistake 4: the customer can type status=success in the address bar.
    if (status === 'success') await this.markPaid(orderId)
    return this.getOrder(orderId)
  }

  private async markPaid(orderId: string) {
    await this.getOrder(orderId)
    // Mistake 5: a second call takes stock again.
    await this.db.query(`UPDATE orders SET status = 'paid' WHERE id = $1`, [orderId])
    await this.db.query(`INSERT INTO stock_movements (order_id) VALUES ($1)`, [orderId])
  }
}
