// Starts the gateway and both shops. Used by demo.mjs and web.mjs.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('..', import.meta.url))
const env = { ...process.env, WEBHOOK_SECRET: randomBytes(16).toString('hex'), DATA_DIR: '' }
const servers = []

export function start(name, file, port, extra = {}) {
  const child = spawn(process.execPath, [file], { cwd: root, env: { ...env, PORT: String(port), ...extra } })
  servers.push(child)
  return new Promise((ready, fail) => {
    let output = ''
    const timer = setTimeout(() => fail(new Error(`${name} did not start in 30 seconds\n${output}`)), 30_000)
    const read = (chunk) => {
      output += chunk
      if (output.includes(`http://127.0.0.1:${port}`)) {
        clearTimeout(timer)
        ready()
      }
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.on('exit', () => {
      clearTimeout(timer)
      fail(new Error(`${name} stopped\n${output}`))
    })
  })
}

export const startServers = () =>
  Promise.all([
    start('gateway', 'apps/gateway/dist/main.js', 4000),
    start('naive shop', 'apps/shops/dist/main.js', 5001, { SHOP: 'naive' }),
    start('safe shop', 'apps/shops/dist/main.js', 5002, { SHOP: 'safe' }),
  ])

export function stopServers() {
  for (const server of servers) server.kill()
}
