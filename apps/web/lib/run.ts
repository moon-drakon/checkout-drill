import { type Report, runDrills } from '@checkout-drill/drills'

/** The browser sends a name, never an address. So a visitor cannot aim the drills at another server. */
const SHOPS = {
  naive: () => process.env.NAIVE_SHOP_URL || 'http://127.0.0.1:5001',
  safe: () => process.env.SAFE_SHOP_URL || 'http://127.0.0.1:5002',
}
export type ShopName = keyof typeof SHOPS

export const isShopName = (value: unknown): value is ShopName => typeof value === 'string' && Object.hasOwn(SHOPS, value)

const running = new Map<ShopName, Promise<Report>>()

/** One click makes two runs, one for each shop. So this allows ten clicks a minute, for all visitors together. */
const LIMIT = 20
const WINDOW_MS = 60_000
let started: number[] = []

/** Two visitors who press the button together share one run. Null means that the limit is reached. */
export function run(shop: ShopName): Promise<Report> | null {
  const current = running.get(shop)
  if (current) return current

  const now = Date.now()
  started = started.filter((time) => now - time < WINDOW_MS)
  if (started.length >= LIMIT) return null
  started.push(now)

  const next = runDrills({
    shopUrl: SHOPS[shop](),
    gatewayUrl: process.env.GATEWAY_URL || 'http://127.0.0.1:4000',
  }).finally(() => running.delete(shop))
  running.set(shop, next)
  return next
}
