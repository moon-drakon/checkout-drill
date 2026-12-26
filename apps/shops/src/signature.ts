import { createHmac, timingSafeEqual } from 'node:crypto'

/** Checks the gateway header: t=<unix seconds>,v1=<hex HMAC-SHA256 of "timestamp.body"> */
export function isFromGateway(secret: string, body: string, header: string): boolean {
  const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header)
  if (!match) return false
  if (Math.abs(Date.now() / 1000 - Number(match[1])) > 300) return false
  const expected = createHmac('sha256', secret).update(`${match[1]}.${body}`).digest()
  return timingSafeEqual(expected, Buffer.from(match[2]!, 'hex'))
}
