import type { DrillResult, Report, Verdict } from '@checkout-drill/drills'

export type ColumnState =
  | { step: 'idle' }
  | { step: 'running' }
  | { step: 'failed'; message: string }
  | { step: 'done'; report: Report }

export type Badge = Verdict | 'idle' | 'running' | 'blocked'

const find = (report: Report, id: string): DrillResult | undefined =>
  [report.normalPayment, ...report.drills].find((result) => result.id === id)

/** `blocked` means that the normal payment did not pass, so this drill did not run. */
export function cell(column: ColumnState, id: string): { badge: Badge; result?: DrillResult } {
  if (column.step === 'idle' || column.step === 'running') return { badge: column.step }
  if (column.step === 'failed') return { badge: 'error' }
  const result = find(column.report, id)
  return result ? { badge: result.verdict, result } : { badge: 'blocked' }
}

export function score(column: ColumnState): string {
  if (column.step === 'idle') return 'Not run yet'
  if (column.step === 'running') return 'Running'
  if (column.step === 'failed') return 'Could not run'
  const { normalPayment, drills } = column.report
  if (normalPayment.verdict !== 'pass') return 'Drills did not run'
  return `${drills.filter((drill) => drill.verdict === 'pass').length} of ${drills.length} drills passed`
}

/** A full ID is 36 characters. The first eight are enough to compare two lines. */
export const shortIds = (text: string) =>
  text.replace(/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, '$1')
