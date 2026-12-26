import { expect, it } from 'vitest'
import { loadConfig } from '../src/config.js'

const WEBHOOK_SECRET = 'test-secret-0123456789'

it('needs a webhook secret of 16 characters or more', () => {
  expect(() => loadConfig({})).toThrow('WEBHOOK_SECRET')
  expect(() => loadConfig({ WEBHOOK_SECRET: 'short' })).toThrow('WEBHOOK_SECRET')
})

it('uses port 4000 and memory storage by default', () => {
  expect(loadConfig({ WEBHOOK_SECRET })).toMatchObject({ port: 4000, dataDir: undefined })
})

it('rejects a wrong port', () => {
  expect(() => loadConfig({ WEBHOOK_SECRET, PORT: 'abc' })).toThrow('PORT')
})
