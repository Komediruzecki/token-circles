/**
 * The badge rules load beside the evaluation's reads (achievementsStore.ts). Offline on a first
 * visit, with no service worker to hand the chunk over, both fail, the reads first, so the
 * evaluation stops before it waits for the rules. The rules' failure must still be handled: the app
 * takes an unhandled rejection of a dynamic import for a page that could not load, and covers itself
 * with that screen (CI, offline-entry-queue.spec.ts, PR #894).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../achievements/badgeRules', () => {
  throw new TypeError(
    'Failed to fetch dynamically imported module: /src/core/achievements/badgeRules.ts'
  )
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('a badge evaluation offline, before its rules have loaded', () => {
  it('fails as one evaluation, and leaves no rejection unhandled', async () => {
    localStorage.setItem('finance_storage_mode', 'serverless')
    localStorage.setItem('currentProfileId', '1')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const unhandled: unknown[] = []
    const note = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', note)
    try {
      const fetching = await import('../apiFetch')
      vi.spyOn(fetching, 'apiFetch').mockRejectedValue(new TypeError('Failed to fetch'))
      const { refreshAchievements } = await import('../achievementsStore')

      await expect(refreshAchievements()).rejects.toBeDefined()
      // A dangling rejection is reported once the microtasks have run: give it the time.
      await new Promise((done) => setTimeout(done, 50))
    } finally {
      process.off('unhandledRejection', note)
    }
    expect(unhandled.map(String)).toEqual([])
  })
})
