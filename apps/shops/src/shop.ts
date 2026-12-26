import type { PGlite } from '@electric-sql/pglite'
import { NotFoundException } from '@nestjs/common'

/** Both shops sell one product. The server sets the price, never the browser. */
export const PRICE_PAISA = 125_000

export interface Order {
  orderId: string
  amountPaisa: number
  status: string
  stockTaken: number
}

/** The body of a gateway webhook. */
export interface PaidEvent {
  type: string
  orderId: string
  paidPaisa: number
}

/** Both shops answer the same requests. Only the code behind these methods is different. */
export abstract class Shop {
  abstract createOrder(): Promise<Order>
  abstract getOrder(orderId: string): Promise<Order>
  abstract checkout(orderId: string): Promise<{ paymentId: string | null }>
  abstract webhook(body: string, signature: string): Promise<void>
  abstract returnPage(orderId: string, status: string): Promise<Order>
}

/** Each row in stock_movements is one unit that left the stock. */
export async function readOrder(db: PGlite, orderId: string): Promise<Order> {
  const { rows } = await db.query<Order>(
    `SELECT id AS "orderId", amount_paisa AS "amountPaisa", status,
            (SELECT count(*)::integer FROM stock_movements WHERE order_id = orders.id) AS "stockTaken"
     FROM orders WHERE id = $1`,
    [orderId],
  )
  if (!rows[0]) throw new NotFoundException('Order not found')
  return rows[0]
}
