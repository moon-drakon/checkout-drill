export interface GatewayConfig {
  webhookSecret: string
  port: number
  /** Folder for the database. Undefined keeps the data in memory. */
  dataDir?: string
  /** The gateway sends webhooks to these hosts only. */
  webhookHosts: string[]
}

export const CONFIG = Symbol('CONFIG')

export function loadConfig(env: NodeJS.ProcessEnv): GatewayConfig {
  const webhookSecret = env.WEBHOOK_SECRET ?? ''
  if (webhookSecret.length < 16) throw new Error('Set WEBHOOK_SECRET to 16 characters or more.')
  const port = Number(env.PORT || 4000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a number from 1 to 65535.')
  return {
    webhookSecret,
    port,
    dataDir: env.DATA_DIR || undefined,
    webhookHosts: ['localhost', '127.0.0.1'],
  }
}
