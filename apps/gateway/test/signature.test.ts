import { describe, expect, it } from 'vitest'
import { sign, verify } from '../src/signature.js'

const SECRET = 'test-secret-0123456789'
const BODY = '{"amountPaisa":50000}'
const NOW = 1_800_000_000

describe('webhook signature', () => {
  it('accepts a correct signature', () => {
    expect(verify(SECRET, BODY, sign(SECRET, BODY, NOW), NOW)).toBe(true)
  })

  it('rejects a changed body', () => {
    expect(verify(SECRET, '{"amountPaisa":1}', sign(SECRET, BODY, NOW), NOW)).toBe(false)
  })

  it('rejects another secret', () => {
    expect(verify(SECRET, BODY, sign('another-secret-01234', BODY, NOW), NOW)).toBe(false)
  })

  it('rejects a changed timestamp', () => {
    const header = sign(SECRET, BODY, NOW).replace(`t=${NOW}`, `t=${NOW + 1}`)
    expect(verify(SECRET, BODY, header, NOW)).toBe(false)
  })

  it('accepts five minutes of difference and rejects more', () => {
    const header = sign(SECRET, BODY, NOW)
    expect(verify(SECRET, BODY, header, NOW + 300)).toBe(true)
    expect(verify(SECRET, BODY, header, NOW + 301)).toBe(false)
    expect(verify(SECRET, BODY, header, NOW - 301)).toBe(false)
  })

  it.each(['', 't=1', 'v1=abc', `t=${NOW},v1=zz`])('rejects the malformed header "%s"', (header) => {
    expect(verify(SECRET, BODY, header, NOW)).toBe(false)
  })
})
