// Runs the drills on both shops in the terminal, then stops everything.
// Fails if the naive shop passes every drill or the safe shop fails one.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { root, startServers, stopServers } from './servers.mjs'

try {
  await startServers()
  for (const [name, port, expected] of [['Naive', 5001, 1], ['Safe', 5002, 0]]) {
    console.log(`\n${name} shop\n`)
    const args = ['apps/drills/dist/cli.js', '--shop', `http://127.0.0.1:${port}`]
    const [code] = await once(spawn(process.execPath, args, { cwd: root, stdio: 'inherit' }), 'exit')
    if (code !== expected) process.exitCode = 1
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  stopServers()
}
