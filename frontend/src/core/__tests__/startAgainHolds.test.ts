/**
 * Start-up's reload, once the Worker answers again, never fires over a change on its way or a form
 * holding unsaved input (review of #894, C2).
 *
 * A sign-in check slower than its deadline opens the app on trust, and startAgainOnceAnswered
 * reloads once a check answers. A reload then would cut a write the person made meanwhile (the
 * Worker may be halfway through it) or throw away what a form holds: the toast offers the reload
 * instead, as it already did over a field with focus.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const toast = vi.fn()

async function load() {
  vi.resetModules()
  vi.doMock('../api.js', () => ({
    api: { sessionCheck: vi.fn(async () => ({ kind: 'signed-in', account: { id: 1 } })) },
    toast,
  }))
  vi.doMock('../connectivity', () => ({
    whenReachable: async () => {},
    noteServerTrouble: vi.fn(),
  }))
  const writes = await import('../writesInFlight')
  const unsaved = await import('../unsavedInput')
  const { startAgainOnceAnswered } = await import('../startAgain')
  return { writes, unsaved, startAgainOnceAnswered }
}

beforeEach(() => {
  toast.mockClear()
  sessionStorage.clear()
})

afterEach(() => {
  vi.doUnmock('../api.js')
  vi.doUnmock('../connectivity')
  vi.resetModules()
})

const offeredReload = () =>
  toast.mock.calls.some(([words]) => String(words).startsWith('Token Circles is answering again.'))

describe('start-up answered at last', () => {
  it('offers the reload instead of firing it while a change is on its way', async () => {
    const { writes, startAgainOnceAnswered } = await load()
    const write = writes.trackWrite()
    await startAgainOnceAnswered(true, () => false)
    expect(offeredReload()).toBe(true)
    write.done()
  })

  it('offers the reload instead of firing it while a form holds unsaved input', async () => {
    const { unsaved, startAgainOnceAnswered } = await load()
    const form = {}
    unsaved.holdInput(form)
    await startAgainOnceAnswered(true, () => false)
    expect(offeredReload()).toBe(true)
    // Behind an open sheet it waits: there its Reload would empty what is typed.
    expect(toast.mock.calls[0]?.[2]).toMatchObject({ waits: true })
    unsaved.releaseInput(form)
  })

  it('reloads by itself when nothing would be lost', async () => {
    const { startAgainOnceAnswered } = await load()
    await startAgainOnceAnswered(true, () => false)
    expect(offeredReload()).toBe(false)
  })
})
