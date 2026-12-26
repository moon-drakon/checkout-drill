import type { DrillResult, Report } from '@checkout-drill/drills'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const runDrills = vi.hoisted(() => vi.fn())
vi.mock('@checkout-drill/drills', () => ({ runDrills }))

import { POST } from '../app/api/drills/route'
import { Board } from '../app/board'
import { readRecorded } from '../lib/recorded'
import { cell, type ColumnState, score, shortIds } from '../lib/view'

const result = (id: string, verdict: DrillResult['verdict']): DrillResult => ({ id, title: id, verdict, problems: [], timeline: [] })
const report: Report = { normalPayment: result('normal-payment', 'pass'), drills: [result('a', 'pass'), result('b', 'fail')] }
const post = (body: string) => POST(new Request('http://localhost/api/drills', { method: 'POST', body }))

let clock = Date.now()
beforeEach(() => {
  // Each test starts an hour later, so it has its own limit.
  clock += 3_600_000
  vi.useFakeTimers({ now: clock, toFake: ['Date'] })
  runDrills.mockReset().mockResolvedValue(report)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('POST /api/drills', () => {
  it('runs the drills on the shop with that name', async () => {
    const response = await post('{"shop":"safe"}')
    expect(await response.json()).toEqual(report)
    expect(runDrills).toHaveBeenCalledWith({ shopUrl: 'http://127.0.0.1:5002', gatewayUrl: 'http://127.0.0.1:4000' })
  })

  it.each(['', 'text', 'null', '{}', '{"shop":"other"}', '{"shop":"toString"}', '{"shop":["safe"]}', '{"shop":"http://example.com"}'])(
    'rejects the body %s',
    async (body) => {
      expect((await post(body)).status).toBe(400)
      expect(runDrills).not.toHaveBeenCalled()
    },
  )

  it('shares one run between requests that arrive together, then runs again', async () => {
    await Promise.all([post('{"shop":"naive"}'), post('{"shop":"naive"}'), post('{"shop":"safe"}')])
    expect(runDrills).toHaveBeenCalledTimes(2)
    await post('{"shop":"naive"}')
    expect(runDrills).toHaveBeenCalledTimes(3)
  })

  it('can run again after a crash', async () => {
    runDrills.mockRejectedValueOnce(new Error('crash'))
    await expect(post('{"shop":"safe"}')).rejects.toThrow('crash')
    expect((await post('{"shop":"safe"}')).status).toBe(200)
  })
})

describe('the limit', () => {
  it('allows 20 runs a minute, then answers 429 until the minute is over', async () => {
    for (let i = 0; i < 20; i++) expect((await post('{"shop":"safe"}')).status).toBe(200)
    const refused = await post('{"shop":"naive"}')
    expect(refused.status).toBe(429)
    expect(refused.headers.get('retry-after')).toBe('60')
    expect(runDrills).toHaveBeenCalledTimes(20)
    vi.setSystemTime(clock + 60_000)
    expect((await post('{"shop":"naive"}')).status).toBe(200)
  })
})

describe('the report', () => {
  it('shows the verdict and the score', () => {
    const column: ColumnState = { step: 'done', report }
    expect(cell(column, 'b').badge).toBe('fail')
    expect(score(column)).toBe('1 of 2 drills passed')
  })

  it('does not show a score when the normal payment fails', () => {
    const column: ColumnState = { step: 'done', report: { normalPayment: result('normal-payment', 'fail'), drills: [] } }
    expect(cell(column, 'normal-payment').badge).toBe('fail')
    expect(cell(column, 'a').badge).toBe('blocked')
    expect(score(column)).toBe('Drills did not run')
  })

  it('shortens IDs and keeps other text', () => {
    expect(shortIds('Paid 5f0dca5b-700d-4abd-968b-f4b26f30bd93 now')).toBe('Paid 5f0dca5b now')
  })
})

describe('the recorded page', () => {
  const rows = [{ id: 'b', title: 'Drill B', summary: 'Summary', rules: ['Rule'] }]

  it('shows the saved report, its date, and its CI run, without a button', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'drill-')), 'report.json')
    const saved = { date: '2026-12-26T23:30:00Z', commit: 'abcdef1234567', runId: '42', reports: { naive: report, safe: report } }
    writeFileSync(file, JSON.stringify(saved))
    const html = renderToStaticMarkup(createElement(Board, { rows, recorded: readRecorded(file) }))
    expect(html).toContain('recorded run from 26 December 2026')
    expect(html).toContain('https://github.com/moon-drakon/checkout-drill/actions/runs/42')
    expect(html).toContain('commit abcdef1')
    expect(html).toContain('Naive shop: 1 of 2 drills passed.')
    expect(html).not.toContain('<button')
  })

  it('has a button and no recorded text on the live page', () => {
    const html = renderToStaticMarkup(createElement(Board, { rows }))
    expect(html).toContain('<button')
    expect(html).not.toContain('recorded run')
  })
})
