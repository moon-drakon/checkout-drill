import { BadGatewayException, Inject, Injectable } from '@nestjs/common'
import { CONFIG, type ShopConfig } from './config.js'

export interface Payment {
  id: string
  status: 'pending' | 'paid' | 'cancelled'
  paidPaisa: number | null
}

@Injectable()
export class GatewayClient {
  constructor(@Inject(CONFIG) private readonly config: ShopConfig) {}

  /** The gateway returns the existing payment when it already knows the key. */
  createPayment(key: string, orderId: string, amountPaisa: number): Promise<Payment> {
    return this.request<Payment>('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': key },
      body: JSON.stringify({ orderId, amountPaisa, webhookUrl: `${this.config.url}/webhook` }),
    })
  }

  listPayments(orderId: string): Promise<Payment[]> {
    return this.request<Payment[]>(`/payments?${new URLSearchParams({ orderId })}`)
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    try {
      const response = await fetch(this.config.gatewayUrl + path, { ...init, signal: AbortSignal.timeout(5000) })
      if (response.ok) return (await response.json()) as T
    } catch {
      // The gateway is offline or slow. The answer below covers this case too.
    }
    throw new BadGatewayException('The payment gateway did not answer correctly')
  }
}
