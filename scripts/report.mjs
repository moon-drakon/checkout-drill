// Runs the drills on both shops and saves the result for the static report page.
// Fails if the naive shop passes a drill or the safe shop fails one, so a wrong report is never published.
import { writeFileSync } from 'node:fs'
import { DRILLS, runDrills } from '../apps/drills/dist/index.js'
import { startServers, stopServers } from './servers.mjs'

const file = new URL('../apps/web/report.json', import.meta.url)

try {
  await startServers()
  const run = (port) => runDrills({ shopUrl: `http://127.0.0.1:${port}`, gatewayUrl: 'http://127.0.0.1:4000' })
  const [naive, safe] = await Promise.all([run(5001), run(5002)])

  const all = (report, verdict) =>
    report.normalPayment.verdict === 'pass' &&
    report.drills.length === DRILLS.length &&
    report.drills.every((drill) => drill.verdict === verdict)
  if (!all(naive, 'fail') || !all(safe, 'pass')) {
    throw new Error(`Unexpected result\n${JSON.stringify({ naive, safe }, null, 2)}`)
  }

  const { GITHUB_SHA: commit = null, GITHUB_RUN_ID: runId = null } = process.env
  writeFileSync(file, JSON.stringify({ date: new Date().toISOString(), commit, runId, reports: { naive, safe } }))
  console.log('Saved apps/web/report.json')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  stopServers()
}
