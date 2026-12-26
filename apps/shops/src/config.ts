export interface ShopConfig {
  shop: 'naive' | 'safe'
  port: number
  /** The address of this shop. The gateway sends webhooks to it. */
  url: string
  gatewayUrl: string
  webhookSecret: string
}

export const CONFIG = Symbol('CONFIG')

export function loadConfig(env: NodeJS.ProcessEnv): ShopConfig {
  const shop = env.SHOP
  if (shop !== 'naive' && shop !== 'safe') throw new Error('Set SHOP to naive or safe.')
  const port = Number(env.PORT || (shop === 'naive' ? 5001 : 5002))
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a number from 1 to 65535.')
  const webhookSecret = env.WEBHOOK_SECRET ?? ''
  if (shop === 'safe' && webhookSecret.length < 16) throw new Error('Set WEBHOOK_SECRET to 16 characters or more.')
  return {
    shop,
    port,
    url: `http://127.0.0.1:${port}`,
    gatewayUrl: env.GATEWAY_URL || 'http://127.0.0.1:4000',
    webhookSecret,
  }
}
