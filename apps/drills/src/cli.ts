import { parseArgs } from 'node:util'
import { type DrillResult, runDrills } from './runner.js'

const { values } = parseArgs({
  options: {
    shop: { type: 'string' },
    gateway: { type: 'string', default: 'http://127.0.0.1:4000' },
  },
})
if (!values.shop) {
  console.error('Usage: npm run drill -- --shop http://localhost:5000 [--gateway http://127.0.0.1:4000]')
  process.exit(2)
}

const print = ({ verdict, title, problems }: DrillResult) => {
  console.log(`${verdict.toUpperCase().padEnd(5)}  ${title}`)
  for (const problem of problems) console.log(`       ${problem}`)
}

const { normalPayment, drills } = await runDrills({ shopUrl: values.shop, gatewayUrl: values.gateway })
print(normalPayment)
drills.forEach(print)

if (normalPayment.verdict !== 'pass') {
  console.log('\nThe drills did not run. Fix the normal payment first.')
  process.exitCode = 2
} else {
  console.log(`\n${drills.filter((d) => d.verdict === 'pass').length} of ${drills.length} drills passed`)
  // 1 means a failed drill, 2 means a drill that could not run.
  process.exitCode = drills.some((d) => d.verdict === 'error') ? 2 : drills.some((d) => d.verdict === 'fail') ? 1 : 0
}
