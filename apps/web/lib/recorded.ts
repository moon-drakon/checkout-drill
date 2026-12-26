import { readFileSync } from 'node:fs'
import type { Report } from '@checkout-drill/drills'

const REPO = 'https://github.com/moon-drakon/checkout-drill'

export interface Recorded {
  date: string
  /** The CI run that made the report. Null for a report from a local computer. */
  run: { url: string; commit: string } | null
  reports: { naive: Report; safe: Report }
}

/** Reads the file that scripts/report.mjs writes. This runs during the build only. */
export function readRecorded(file: string): Recorded {
  const { date, commit, runId, reports } = JSON.parse(readFileSync(file, 'utf8'))
  return {
    date: new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date)),
    run: commit && runId ? { url: `${REPO}/actions/runs/${runId}`, commit: commit.slice(0, 7) } : null,
    reports,
  }
}
