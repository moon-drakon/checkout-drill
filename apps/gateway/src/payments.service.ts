import { randomBytes, randomUUID } from 'node:crypto'
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import type { CreatePaymentDto } from './create-payment.dto.js'
import { Database } from './database.js'
import type { Fault } from './pay.dto.js'
import { type Delivery, WebhooksService } from './webhooks.service.js'

export interface Payment {
  id: string
  orderId: string
  amountPaisa: number
  /** What the customer paid. Null until the payment is paid. */
  paidPaisa: number | null
  webhookUrl: string
  status: 'pending' | 'paid' | 'cancelled'
  trxId: string | null
}

const COLUMNS = `id, order_id AS "orderId", amount_paisa AS "amountPaisa", paid_paisa AS "paidPaisa", webhook_url AS "webhookUrl", status, trx_id AS "trxId"`

@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: Database,
    private readonly webhooks: WebhooksService,
  ) {}

  /** The same key with the same data returns the first payment. The same key with other data is an error. */
  async create(key: string, input: CreatePaymentDto): Promise<Payment> {
    if (!this.webhooks.isAllowed(input.webhookUrl)) {
      throw new BadRequestException('webhookUrl must be an http URL on localhost')
    }
    // The UNIQUE constraint decides the winner, so two requests at once still create one payment.
    const created = await this.db.client.query<Payment>(
      `INSERT INTO payments (id, idempotency_key, order_id, amount_paisa, webhook_url)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING ${COLUMNS}`,
      [randomUUID(), key, input.orderId, input.amountPaisa, input.webhookUrl],
    )
    if (created.rows[0]) return created.rows[0]

    const { rows } = await this.db.client.query<Payment>(
      `SELECT ${COLUMNS} FROM payments WHERE idempotency_key = $1`,
      [key],
    )
    const existing = rows[0]!
    if (
      existing.orderId !== input.orderId ||
      existing.amountPaisa !== input.amountPaisa ||
      existing.webhookUrl !== input.webhookUrl
    ) {
      throw new ConflictException('This Idempotency-Key was used with different data')
    }
    return existing
  }

  async get(id: string): Promise<Payment> {
    const { rows } = await this.db.client.query<Payment>(`SELECT ${COLUMNS} FROM payments WHERE id = $1`, [id])
    if (!rows[0]) throw new NotFoundException('Payment not found')
    return rows[0]
  }

  async listByOrder(orderId: string): Promise<Payment[]> {
    const { rows } = await this.db.client.query<Payment>(
      `SELECT ${COLUMNS} FROM payments WHERE order_id = $1 ORDER BY created_at, id`,
      [orderId],
    )
    return rows
  }

  /** Plays the customer who confirms the payment. A second call changes nothing and sends nothing. */
  async pay(id: string, fault?: Fault): Promise<{ payment: Payment; webhooks: Delivery[] }> {
    if (fault === 'underpay' && (await this.get(id)).amountPaisa < 2) {
      throw new BadRequestException('The amount is too small to underpay')
    }
    const eventId = randomUUID()
    // The payment and its event are saved together, or not at all.
    const paid = await this.db.client.transaction(async (tx) => {
      const { rows } = await tx.query<Payment>(
        `UPDATE payments SET status = 'paid', trx_id = $2, paid_paisa = amount_paisa / $3::integer
         WHERE id = $1 AND status = 'pending' RETURNING ${COLUMNS}`,
        [id, `TRX${randomBytes(6).toString('hex').toUpperCase()}`, fault === 'underpay' ? 2 : 1],
      )
      const payment = rows[0]
      if (!payment) return null
      const body = JSON.stringify({
        eventId,
        type: 'payment.paid',
        paymentId: payment.id,
        orderId: payment.orderId,
        amountPaisa: payment.amountPaisa,
        paidPaisa: payment.paidPaisa,
        trxId: payment.trxId,
      })
      await tx.query(`INSERT INTO webhook_events (id, payment_id, body) VALUES ($1, $2, $3)`, [eventId, id, body])
      return payment
    })
    // Send after the commit. A slow shop must not hold the transaction open.
    if (paid) {
      const times = fault === 'timeout' ? 0 : fault === 'duplicate-webhook' ? 2 : 1
      const webhooks: Delivery[] = []
      for (let i = 0; i < times; i++) webhooks.push(await this.webhooks.deliver(eventId))
      return { payment: paid, webhooks }
    }

    const current = await this.get(id)
    if (current.status === 'cancelled') throw new ConflictException('A cancelled payment cannot be paid')
    return { payment: current, webhooks: [] }
  }

  async cancel(id: string): Promise<Payment> {
    const { rows } = await this.db.client.query<Payment>(
      `UPDATE payments SET status = 'cancelled' WHERE id = $1 AND status = 'pending' RETURNING ${COLUMNS}`,
      [id],
    )
    if (rows[0]) return rows[0]
    const current = await this.get(id)
    if (current.status === 'paid') throw new ConflictException('A paid payment cannot be cancelled')
    return current
  }
}
