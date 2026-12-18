/**
 * crashCause: telling a part that failed offline from one a deploy removed, by asking for its file.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { __setCrashCauseSeamsForTest, crashCause, failedAssetUrl } from '../crashCause'

afterEach(() => {
  __setCrashCauseSeamsForTest({})
})

describe('failedAssetUrl', () => {
  it.each([
    [
      'Unable to preload CSS for https://dev.example.test/assets/WidgetBoundary-C-L85IF3.css',
      '/assets/WidgetBoundary-C-L85IF3.css',
    ],
    [
      'Failed to fetch dynamically imported module: https://dev.example.test/assets/Page-abc.js',
      '/assets/Page-abc.js',
    ],
    ['error loading dynamically imported module: ./assets/Page-abc.js', '/assets/Page-abc.js'],
    ["Failed to load module script: '/assets/index-OLD.js' is text/html", '/assets/index-OLD.js'],
    ['Importing a module script failed.', null],
  ])('finds the file in "%s"', (message, path) => {
    expect(failedAssetUrl(new TypeError(message))).toBe(path)
  })
})

describe('crashCause', () => {
  const chunk = new TypeError('Unable to preload CSS for https://x.test/assets/Card-a1.css')
  const answer = (status: number, type = 'text/css') => {
    __setCrashCauseSeamsForTest({
      online: () => true,
      head: async () =>
        Promise.resolve(new Response(null, { status, headers: { 'content-type': type } })),
    })
  }

  it('needs no request to say offline', async () => {
    __setCrashCauseSeamsForTest({
      online: () => false,
      head: async () => Promise.reject(new Error('asked')),
    })
    expect(await crashCause(chunk)).toBe('offline')
  })

  it('reads no answer at all as a connection that does not reach Token Circles', async () => {
    __setCrashCauseSeamsForTest({
      online: () => true,
      head: async () => Promise.reject(new TypeError('Failed to fetch')),
    })
    expect(await crashCause(chunk)).toBe('unreachable')
  })

  it('reads a 404, or the HTML page a host sends for a missing file, as an update', async () => {
    answer(404)
    expect(await crashCause(chunk)).toBe('update')
    answer(200, 'text/html; charset=utf-8')
    expect(await crashCause(chunk)).toBe('update')
  })

  it('reads the file itself as a hiccup a reload clears', async () => {
    answer(200)
    expect(await crashCause(chunk)).toBe('hiccup')
  })

  it('calls anything else a bug, without asking', async () => {
    __setCrashCauseSeamsForTest({
      online: () => true,
      head: async () => Promise.reject(new Error('asked')),
    })
    expect(await crashCause(new Error('Cannot read properties of undefined'))).toBe('broken')
  })
})
