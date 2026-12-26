import { createHmac, timingSafeEqual } from 'node:crypto'

export const SIGNATURE_HEADER = 'x-drill-signature'

const hmac = (secret: string, timestamp: number, body: string) =>
  createHmac('sha256', secret).update(`${timestamp}.${body}`).digest()

/** Header format: t=<unix seconds>,v1=<hex HMAC-SHA256 of "timestamp.body"> */
export function sign(secret: string, body: string, timestamp = Math.floor(Date.now() / 1000)): string {
  return `t=${timestamp},v1=${hmac(secret, timestamp, body).toString('hex')}`
}

/** False for a wrong secret, a changed body, a malformed header, or a timestamp more than five minutes off. */
export function verify(secret: string, body: string, header: string, now = Math.floor(Date.now() / 1000)): boolean {
  const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header)
  if (!match) return false
  const timestamp = Number(match[1])
  if (Math.abs(now - timestamp) > 300) return false
  return timingSafeEqual(hmac(secret, timestamp, body), Buffer.from(match[2]!, 'hex'))
}
