import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { CONFIG, type GatewayConfig } from './config.js'
import { Database } from './database.js'
import { sign, SIGNATURE_HEADER } from './signature.js'

export interface Delivery {
  statusCode: number | null
  error: string | null
}

@Injectable()
export class WebhooksService {
  constructor(
    @Inject(CONFIG) private readonly config: GatewayConfig,
    private readonly db: Database,
  ) {}

  /** Without this check, anyone could make the gateway send requests to other servers. */
  isAllowed(url: string): boolean {
    if (!URL.canParse(url)) return false
    const { protocol, hostname, username, password } = new URL(url)
    return protocol === 'http:' && !username && !password && this.config.webhookHosts.includes(hostname)
  }

  /** Sends one stored event and records the attempt. A failed delivery never throws. */
  async deliver(eventId: string): Promise<Delivery> {
    const { rows } = await this.db.client.query<{ body: string; webhook_url: string }>(
      `SELECT e.body, p.webhook_url FROM webhook_events e JOIN payments p ON p.id = e.payment_id WHERE e.id = $1`,
      [eventId],
    )
    const event = rows[0]
    if (!event) throw new NotFoundException('Event not found')

    const result: Delivery = { statusCode: null, error: null }
    try {
      const response = await fetch(event.webhook_url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [SIGNATURE_HEADER]: sign(this.config.webhookSecret, event.body),
        },
        body: event.body,
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
      })
      await response.body?.cancel()
      result.statusCode = response.status
    } catch (error) {
      result.error = error instanceof Error ? error.name : 'Error'
    }
    await this.db.client.query(
      `INSERT INTO webhook_deliveries (event_id, status_code, error) VALUES ($1, $2, $3)`,
      [eventId, result.statusCode, result.error],
    )
    return result
  }
}
