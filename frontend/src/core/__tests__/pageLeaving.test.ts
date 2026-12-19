/**
 * A request the browser cancels because the page is going (a reload, a link to another address)
 * is not a failure: it is not logged, and the connection notice does not hear of it.
 *
 * Chromium fires `pagehide` and then rejects every request still on its way with "Failed to fetch".
 * Each one reached the log as "API Request Failed: Couldn't reach Token Circles", so a reload in the
 * middle of the Dashboard's reads left a dozen errors for Settings, Logs to show next time, and the
 * connection check started on a page that was going anyway. A request that fails while the page
 * stays is a failure as before.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const API = 'https://api.example.com'
const noteNoAnswer = vi.fn()

async function load() {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', API)
  vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => 'self-hosted' }))
  vi.doMock('../connectivity', () => ({ noteAnswer: vi.fn(), noteNoAnswer }))
  // What the browser does to a request on its way when the page unloads.
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))
  )
  // By a name the bundler does not resolve ahead, so the file loads where the module is missing.
  const module = '../pageLeaving'
  const leaving = await import(/* @vite-ignore */ module).catch(() => null)
  const teardown = (leaving as { watchPageLeaving?: () => () => void } | null)?.watchPageLeaving?.()
  const { apiFetch } = await import('../apiFetch')
  const { api } = await import('../api')
  const { logger } = await import('../logger')
  logger.clear()
  return { apiFetch, api, logger, teardown }
}

let teardown: (() => void) | undefined

beforeEach(() => {
  noteNoAnswer.mockClear()
})

afterEach(() => {
  teardown?.()
  teardown = undefined
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.doUnmock('../storage/storageFactory')
  vi.doUnmock('../connectivity')
  vi.resetModules()
})

const failures = (logger: { getLogs: () => Array<{ level: string; message: string }> }) =>
  logger.getLogs().filter((entry) => entry.level === 'error')

describe('a request cancelled by a reload', () => {
  it('is neither logged nor reported to the connection notice', async () => {
    const loaded = await load()
    teardown = loaded.teardown
    window.dispatchEvent(new Event('pagehide'))

    const error = await loaded.apiFetch('/api/dashboard').catch((e: unknown) => e)
    expect((error as { cancelled?: boolean }).cancelled).toBe(true)
    expect(noteNoAnswer).not.toHaveBeenCalled()

    await loaded.api.getTags().catch(() => undefined)
    expect(failures(loaded.logger)).toEqual([])
  })

  it('is not logged after beforeunload either, which Firefox cancels on', async () => {
    const loaded = await load()
    teardown = loaded.teardown
    window.dispatchEvent(new Event('beforeunload'))

    await loaded.api.getTags().catch(() => undefined)
    expect(failures(loaded.logger)).toEqual([])
    expect(noteNoAnswer).not.toHaveBeenCalled()
  })
})

describe('a request that fails while the page stays', () => {
  it('is logged and reported, as before', async () => {
    const loaded = await load()
    teardown = loaded.teardown

    await loaded.api.getTags().catch(() => undefined)
    expect(failures(loaded.logger).map((entry) => entry.message)).toEqual(['API Request Failed'])
    expect(noteNoAnswer).toHaveBeenCalledTimes(1)
  })

  it('is a failure again once the page is shown from the back-forward cache', async () => {
    const loaded = await load()
    teardown = loaded.teardown
    window.dispatchEvent(new Event('pagehide'))
    window.dispatchEvent(new Event('pageshow'))

    await loaded.api.getTags().catch(() => undefined)
    expect(failures(loaded.logger)).toHaveLength(1)
  })

  it('is a failure again once the person uses the page, which a cancelled navigation leaves', async () => {
    const loaded = await load()
    teardown = loaded.teardown
    window.dispatchEvent(new Event('beforeunload'))
    window.dispatchEvent(new Event('pointerdown'))

    await loaded.api.getTags().catch(() => undefined)
    expect(failures(loaded.logger)).toHaveLength(1)
  })
})
