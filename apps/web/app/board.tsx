'use client'

import type { DrillResult, Report } from '@checkout-drill/drills'
import { useState } from 'react'
import type { Recorded } from '../lib/recorded'
import { type Badge, cell, type ColumnState, score, shortIds } from '../lib/view'

interface Row {
  id: string
  title: string
  summary: string
  rules: string[]
}

const SHOPS = [
  { key: 'naive', name: 'Naive shop', note: 'Has common mistakes' },
  { key: 'safe', name: 'Safe shop', note: 'Checks every payment' },
] as const
type ShopKey = (typeof SHOPS)[number]['key']

const BADGES: Record<Badge, { text: string; style: string }> = {
  pass: { text: 'Pass', style: 'bg-pass-bg px-2.5 text-pass' },
  fail: { text: 'Fail', style: 'bg-fail-bg px-2.5 text-fail' },
  error: { text: 'Error', style: 'bg-warn-bg px-2.5 text-warn' },
  blocked: { text: 'Did not run', style: 'text-soft' },
  running: { text: 'Running', style: 'animate-pulse text-action' },
  idle: { text: 'Not run', style: 'text-soft' },
}

const GRID = 'grid grid-cols-2 gap-x-4 md:grid-cols-[minmax(0,1fr)_10rem_10rem]'

async function requestRun(shop: ShopKey): Promise<ColumnState> {
  try {
    const response = await fetch('/api/drills', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ shop }),
    })
    if (response.status === 429) return { step: 'failed', message: 'Too many people ran the drills. Wait one minute, then try again.' }
    if (response.ok) return { step: 'done', report: (await response.json()) as Report }
  } catch {
    // The page server is offline. The message below covers this case too.
  }
  return { step: 'failed', message: 'The report server did not answer. Run the drills again.' }
}

/** With `recorded`, the page shows that report and has no button. */
export function Board({ rows, recorded }: { rows: Row[]; recorded?: Recorded }) {
  const [columns, setColumns] = useState<Record<ShopKey, ColumnState>>(
    recorded
      ? { naive: { step: 'done', report: recorded.reports.naive }, safe: { step: 'done', report: recorded.reports.safe } }
      : { naive: { step: 'idle' }, safe: { step: 'idle' } },
  )
  const states = SHOPS.map((shop) => columns[shop.key])
  const busy = states.some((state) => state.step === 'running')
  const finished = states.every((state) => state.step === 'done' || state.step === 'failed')

  async function runAll() {
    setColumns({ naive: { step: 'running' }, safe: { step: 'running' } })
    await Promise.all(
      SHOPS.map(async ({ key }) => {
        const state = await requestRun(key)
        setColumns((current) => ({ ...current, [key]: state }))
      }),
    )
  }

  return (
    <>
      <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
        {!recorded && (
          <button
            type="button"
            onClick={runAll}
            disabled={busy}
            className="min-h-12 cursor-pointer rounded-md bg-action px-6 font-semibold text-white transition-colors hover:bg-action-dark disabled:cursor-wait disabled:bg-soft"
          >
            {busy ? 'Running the drills' : finished ? 'Run the drills again' : 'Run the drills'}
          </button>
        )}
        <p role="status" aria-atomic="true" className="text-soft">
          {busy && 'This takes about five seconds.'}
          {finished && SHOPS.map((shop) => `${shop.name}: ${score(columns[shop.key])}.`).join(' ')}
        </p>
      </div>

      {recorded && (
        <p className="mt-2 text-soft">
          This is a recorded run from {recorded.date}
          {recorded.run && (
            <>
              , made by{' '}
              <a href={recorded.run.url} className="font-medium text-action underline underline-offset-2">
                CI for commit {recorded.run.commit}
              </a>
            </>
          )}
          . To run the drills yourself, follow the{' '}
          <a
            href="https://github.com/moon-drakon/checkout-drill#run-it"
            className="font-medium text-action underline underline-offset-2"
          >
            steps on GitHub
          </a>
          .
        </p>
      )}

      <section aria-label="Results" className="mt-8 overflow-hidden rounded-lg border border-rule bg-sheet">
        <div className={`${GRID} border-b-2 border-ink px-4 py-4 sm:px-6`}>
          <h2 className="hidden self-end text-lg font-semibold md:block">What goes wrong</h2>
          {SHOPS.map((shop) => (
            <div key={shop.key}>
              <h2 className="font-semibold">{shop.name}</h2>
              <p className="text-sm text-soft">{shop.note}</p>
            </div>
          ))}
        </div>
        {rows.map((row) => (
          <details key={row.id} className="group border-b border-rule last:border-b-0">
            <summary className={`${GRID} cursor-pointer list-none items-center gap-y-3 px-4 py-4 hover:bg-page/60 sm:px-6`}>
              <span className="col-span-2 flex gap-3 md:col-span-1">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  className="mt-1 size-4 shrink-0 fill-none stroke-soft stroke-2 transition-transform group-open:rotate-90"
                >
                  <path d="m6 3 5 5-5 5" />
                </svg>
                <span>
                  <span className="block font-semibold">{row.title}</span>
                  <span className="block text-soft">{row.summary}</span>
                </span>
              </span>
              {SHOPS.map((shop) => {
                const { text, style } = BADGES[cell(columns[shop.key], row.id).badge]
                return (
                  <span key={shop.key}>
                    <span className="mb-1 block text-sm text-soft md:sr-only">{shop.name}: </span>
                    <span className={`inline-block rounded py-1 text-sm font-semibold ${style}`}>{text}</span>
                  </span>
                )
              })}
            </summary>
            <div className="border-t border-rule bg-page/50 px-4 py-5 sm:px-6">
              <p className="text-sm">
                <span className="font-semibold">To pass: </span>
                {row.rules.join('. ')}.
              </p>
              <div className="mt-5 grid gap-6 md:grid-cols-2">
                {SHOPS.map((shop) => (
                  <Detail key={shop.key} name={shop.name} column={columns[shop.key]} id={row.id} />
                ))}
              </div>
            </div>
          </details>
        ))}
      </section>
    </>
  )
}

function Detail({ name, column, id }: { name: string; column: ColumnState; id: string }) {
  const { badge, result } = cell(column, id)
  return (
    <div className="min-w-0">
      <h3 className="font-semibold">{name}</h3>
      {result ? (
        <Timeline result={result} />
      ) : (
        <p className="mt-2 text-sm text-soft">
          {column.step === 'failed' && column.message}
          {badge === 'idle' && 'Run the drills to see each step.'}
          {badge === 'running' && 'Waiting for the result.'}
          {badge === 'blocked' && 'The normal payment must pass first.'}
        </p>
      )}
    </div>
  )
}

function Timeline({ result }: { result: DrillResult }) {
  return (
    <>
      {result.problems.length > 0 && (
        <ul className={`mt-2 space-y-1 font-medium ${result.verdict === 'fail' ? 'text-fail' : 'text-warn'}`}>
          {result.problems.map((problem) => (
            <li key={problem} className="wrap-anywhere">
              {shortIds(problem)}
            </li>
          ))}
        </ul>
      )}
      <ol className="mt-3 space-y-2 text-sm">
        {result.timeline.map((line, index) => (
          <li key={index} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3">
            <span className="text-right font-mono text-soft tabular-nums">{line.ms} ms</span>
            <span className="wrap-anywhere">
              <span className="font-semibold capitalize">{line.actor}</span> {shortIds(line.text)}
            </span>
          </li>
        ))}
      </ol>
    </>
  )
}
