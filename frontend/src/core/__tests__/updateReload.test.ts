/**
 * updateReload — the overlay state machine between "Reload" and the new version.
 *
 * The pure transition table first, then the timers that drive it: the slow wording, the plain
 * reload when the graceful path stalls, and the failure notice when even that does not unload
 * the page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  dismissUpdateFailure,
  FALLBACK_RELOAD_AFTER_MS,
  GIVE_UP_AFTER_MS,
  nextUpdatePhase,
  resetUpdateReloadForTests,
  SLOW_AFTER_MS,
  startUpdateReload,
  updatePhase,
} from '../updateReload'
import type { UpdatePhase } from '../updateReload'

const idle: UpdatePhase = { kind: 'idle' }
const updating: UpdatePhase = { kind: 'updating', slow: false }

describe('nextUpdatePhase', () => {
  it('starts updating on a tap while online', () => {
    expect(nextUpdatePhase(idle, { type: 'start', online: true })).toEqual(updating)
  })

  it('fails as offline on a tap without a connection, instead of reloading the cached build', () => {
    expect(nextUpdatePhase(idle, { type: 'start', online: false })).toEqual({
      kind: 'failed',
      reason: 'offline',
    })
  })

  it('ignores a second tap while an update is running', () => {
    const slow: UpdatePhase = { kind: 'updating', slow: true }
    expect(nextUpdatePhase(slow, { type: 'start', online: true })).toBe(slow)
    expect(nextUpdatePhase(slow, { type: 'start', online: false })).toBe(slow)
  })

  it('retries from either failure', () => {
    for (const reason of ['offline', 'stuck'] as const) {
      expect(nextUpdatePhase({ kind: 'failed', reason }, { type: 'start', online: true })).toEqual(
        updating
      )
    }
  })

  it('marks a running update slow, and nothing else', () => {
    expect(nextUpdatePhase(updating, { type: 'slow' })).toEqual({ kind: 'updating', slow: true })
    expect(nextUpdatePhase(idle, { type: 'slow' })).toBe(idle)
  })

  it('gives up only on a running update', () => {
    expect(nextUpdatePhase(updating, { type: 'give-up' })).toEqual({
      kind: 'failed',
      reason: 'stuck',
    })
    expect(nextUpdatePhase(idle, { type: 'give-up' })).toBe(idle)
  })

  it('dismisses a failure but never a running update', () => {
    expect(nextUpdatePhase({ kind: 'failed', reason: 'stuck' }, { type: 'dismiss' })).toEqual(idle)
    expect(nextUpdatePhase(updating, { type: 'dismiss' })).toBe(updating)
  })
})

describe('startUpdateReload', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetUpdateReloadForTests()
  })
  afterEach(() => {
    resetUpdateReloadForTests()
    vi.useRealTimers()
  })

  /** A graceful path that never reloads: the case the timers exist for. */
  const stalled = () => {
    const deps = {
      reloadToLatest: vi.fn(() => new Promise<void>(() => undefined)),
      plainReload: vi.fn(),
      online: () => true,
    }
    return deps
  }

  it('shows the overlay synchronously on the tap and starts the graceful reload', () => {
    const deps = stalled()
    startUpdateReload(deps)
    expect(updatePhase()).toEqual(updating)
    expect(deps.reloadToLatest).toHaveBeenCalledTimes(1)
    expect(deps.plainReload).not.toHaveBeenCalled()
  })

  it('a second tap does not start a second reload', () => {
    const deps = stalled()
    startUpdateReload(deps)
    startUpdateReload(deps)
    expect(deps.reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('says it is slow, then reloads plainly, then says what to do', () => {
    const deps = stalled()
    startUpdateReload(deps)

    vi.advanceTimersByTime(SLOW_AFTER_MS)
    expect(updatePhase()).toEqual({ kind: 'updating', slow: true })
    expect(deps.plainReload).not.toHaveBeenCalled()

    vi.advanceTimersByTime(FALLBACK_RELOAD_AFTER_MS - SLOW_AFTER_MS)
    expect(deps.plainReload).toHaveBeenCalledTimes(1)
    expect(updatePhase().kind).toBe('updating')

    vi.advanceTimersByTime(GIVE_UP_AFTER_MS - FALLBACK_RELOAD_AFTER_MS)
    expect(updatePhase()).toEqual({ kind: 'failed', reason: 'stuck' })
    expect(deps.plainReload).toHaveBeenCalledTimes(1)
  })

  it('falls back to a plain reload at once if the graceful path throws', async () => {
    const deps = { ...stalled(), reloadToLatest: vi.fn(() => Promise.reject(new Error('boom'))) }
    startUpdateReload(deps)
    await vi.advanceTimersByTimeAsync(0)
    expect(deps.plainReload).toHaveBeenCalledTimes(1)
  })

  it('offline: shows the offline notice and does not reload at all', () => {
    const deps = { ...stalled(), online: () => false }
    startUpdateReload(deps)
    expect(updatePhase()).toEqual({ kind: 'failed', reason: 'offline' })
    vi.advanceTimersByTime(GIVE_UP_AFTER_MS * 2)
    expect(deps.reloadToLatest).not.toHaveBeenCalled()
    expect(deps.plainReload).not.toHaveBeenCalled()
  })

  it('retry after offline runs the graceful path; retry after stuck reloads plainly', () => {
    const offline = { ...stalled(), online: () => false }
    startUpdateReload(offline)
    const back = stalled()
    startUpdateReload(back)
    expect(back.reloadToLatest).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(GIVE_UP_AFTER_MS)
    expect(updatePhase()).toEqual({ kind: 'failed', reason: 'stuck' })
    const retry = stalled()
    startUpdateReload(retry)
    expect(updatePhase()).toEqual(updating)
    // The kit's once-only guard would swallow a second graceful attempt.
    expect(retry.reloadToLatest).not.toHaveBeenCalled()
    expect(retry.plainReload).toHaveBeenCalledTimes(1)
  })

  it('dismissing a failure clears the overlay', () => {
    startUpdateReload({ ...stalled(), online: () => false })
    dismissUpdateFailure()
    expect(updatePhase()).toEqual(idle)
  })
})
