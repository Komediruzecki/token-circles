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

  it('retry after offline, and after stuck, both run the graceful path again', () => {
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
    // The kit forgets a reload that went nowhere (pwa-kit requestReload), so the retry is the
    // whole ladder again, not a plain reload of the cached build.
    expect(retry.reloadToLatest).toHaveBeenCalledTimes(1)
    expect(retry.plainReload).not.toHaveBeenCalled()
  })

  /** A connection that comes back when the test says so. */
  const connectionBack = () => {
    let restore!: () => void
    const back = new Promise<void>((resolve) => {
      restore = resolve
    })
    return { whenOnline: vi.fn(() => back), restore }
  }

  it('offline at the tap: carries on by itself once the connection is back', async () => {
    const link = connectionBack()
    let online = false
    const deps = { ...stalled(), online: () => online, whenOnline: link.whenOnline }
    startUpdateReload(deps)
    expect(updatePhase()).toEqual({ kind: 'failed', reason: 'offline' })
    expect(deps.reloadToLatest).not.toHaveBeenCalled()

    online = true
    link.restore()
    await vi.advanceTimersByTimeAsync(0)

    expect(updatePhase()).toEqual(updating)
    expect(deps.reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('a dismissed offline notice stays dismissed when the connection comes back', async () => {
    const link = connectionBack()
    const deps = { ...stalled(), online: () => false, whenOnline: link.whenOnline }
    startUpdateReload(deps)
    dismissUpdateFailure()

    link.restore()
    await vi.advanceTimersByTimeAsync(0)

    expect(updatePhase()).toEqual(idle)
    expect(deps.reloadToLatest).not.toHaveBeenCalled()
  })

  it('turns into the offline notice when the kit finds nothing to load from, and retries', async () => {
    // The browser says online, but the update check got no answer: the dropout mid-update.
    const link = connectionBack()
    const deps = {
      ...stalled(),
      reloadToLatest: vi.fn(async () => Promise.resolve('offline' as const)),
      whenOnline: link.whenOnline,
    }
    startUpdateReload(deps)
    await vi.advanceTimersByTimeAsync(0)
    expect(updatePhase()).toEqual({ kind: 'failed', reason: 'offline' })

    // No plain reload of the old build into the dropout, and no "close every tab" later.
    vi.advanceTimersByTime(GIVE_UP_AFTER_MS)
    expect(deps.plainReload).not.toHaveBeenCalled()
    expect(updatePhase()).toEqual({ kind: 'failed', reason: 'offline' })

    deps.reloadToLatest.mockImplementation(() => new Promise(() => undefined))
    link.restore()
    await vi.advanceTimersByTimeAsync(0)
    expect(updatePhase()).toEqual(updating)
    expect(deps.reloadToLatest).toHaveBeenCalledTimes(2)
  })

  it('says offline, not "close every tab", when the connection went while it waited', () => {
    let online = true
    const deps = { ...stalled(), online: () => online, whenOnline: connectionBack().whenOnline }
    startUpdateReload(deps)
    online = false

    vi.advanceTimersByTime(GIVE_UP_AFTER_MS)

    expect(updatePhase()).toEqual({ kind: 'failed', reason: 'offline' })
  })

  it('dismissing a failure clears the overlay', () => {
    startUpdateReload({ ...stalled(), online: () => false })
    dismissUpdateFailure()
    expect(updatePhase()).toEqual(idle)
  })
})
