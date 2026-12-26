// Starts the gateway, both shops, and the report page. Press Ctrl+C to stop everything.
// On a public server, set HOST=0.0.0.0. Only the report page listens there. The other servers stay on 127.0.0.1.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { startServers, stopServers } from './servers.mjs'

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0))
process.on('exit', stopServers)

const host = process.env.HOST || '127.0.0.1'
const port = process.env.PORT || '3000'

try {
  if (['4000', '5001', '5002'].includes(port)) throw new Error('Ports 4000, 5001 and 5002 are for the gateway and the shops.')
  await startServers()
  const web = fileURLToPath(new URL('../apps/web', import.meta.url))
  const next = fileURLToPath(new URL('../node_modules/next/dist/bin/next', import.meta.url))
  const page = spawn(process.execPath, [next, 'start', '-H', host, '-p', port], { cwd: web, stdio: 'inherit' })
  process.on('exit', () => page.kill())
  page.on('exit', (code) => process.exit(code ?? 1))
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
