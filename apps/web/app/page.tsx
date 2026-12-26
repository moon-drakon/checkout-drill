import { DRILLS, NORMAL_PAYMENT } from '@checkout-drill/drills'
import { readRecorded } from '../lib/recorded'
import { Board } from './board'

export default function Page() {
  // The titles and rules come from the engine, so the page always matches the code that runs.
  const rows = [NORMAL_PAYMENT, ...DRILLS].map(({ id, title, summary, rules }) => ({
    id,
    title,
    summary,
    rules: rules.map((rule) => rule.text),
  }))
  const recorded = process.env.RECORDED === '1' ? readRecorded('report.json') : undefined
  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Checkout Drill</h1>
      <p className="mt-4 max-w-2xl text-lg text-soft">
        A fake payment gateway that fails on purpose. Two demo shops take the same orders. The report shows which shop
        loses money or stock.
      </p>
      <Board rows={rows} recorded={recorded} />
      <p className="mt-8 max-w-2xl text-sm text-soft">
        No real money, card, or payment company is involved. Every order is a test order.
      </p>
    </main>
  )
}
