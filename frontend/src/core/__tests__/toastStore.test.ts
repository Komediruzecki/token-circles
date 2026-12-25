/**
 * toastStore — the queue behind every toast.
 *
 * Covers what callers rely on: channels replace instead of stack (the app-update notice must
 * never pile up), an explicit duration outlives the default, and dismissal — manual or by
 * channel — cancels the pending auto-dismiss rather than leaving a timer to fire into nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

async function freshStore() {
  vi.resetModules()
  return await import('../toastStore')
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  // Orphaned auto-dismiss timers from this test's store must not fire into the next test's
  // clock, and the fake clock must not leak past this file.
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe('toastStore', () => {
  it('stacks unrelated toasts, newest last', async () => {
    const store = await freshStore()
    store.addToast('first', 'info')
    store.addToast('second', 'success')

    expect(store.toasts().map((t) => t.message)).toEqual(['first', 'second'])
  })

  it('replaces the previous toast on the same channel instead of stacking', async () => {
    const store = await freshStore()
    store.addToast('old notice', 'info', { channel: 'app-update' })
    store.addToast('new notice', 'info', { channel: 'app-update' })

    expect(store.toasts().map((t) => t.message)).toEqual(['new notice'])
  })

  it('auto-dismisses after the default for its type', async () => {
    const store = await freshStore()
    store.addToast('done', 'success')

    vi.advanceTimersByTime(4999)
    expect(store.toasts()).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(store.toasts()).toHaveLength(0)
  })

  it('honours an explicit durationMs over the default', async () => {
    const store = await freshStore()
    store.addToast('decide', 'info', { durationMs: 60_000 })

    vi.advanceTimersByTime(10_000)
    expect(store.toasts()).toHaveLength(1)
    vi.advanceTimersByTime(50_000)
    expect(store.toasts()).toHaveLength(0)
  })

  it('carries title and action through to the rendered item', async () => {
    const store = await freshStore()
    const onClick = vi.fn()
    store.addToast('a new version is ready', 'info', {
      title: 'Update',
      action: { label: 'Reload', onClick },
    })

    const [item] = store.toasts()
    expect(item.title).toBe('Update')
    expect(item.action?.label).toBe('Reload')
    item.action?.onClick()
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('carries a second action beside the first', async () => {
    const store = await freshStore()
    const action = { label: 'Undo', onClick: vi.fn() }
    const also = { label: 'Show', onClick: vi.fn() }
    store.addToast('Linked 3 payments.', 'success', { action, also })
    expect(store.toasts()[0]).toMatchObject({ action, also })
  })

  it('removes a toast on demand and cancels its pending timer', async () => {
    const store = await freshStore()
    store.addToast('closable', 'info')
    const [item] = store.toasts()

    store.removeToast(item.id)
    expect(store.toasts()).toHaveLength(0)
    // The timer was cancelled with it — advancing time must not throw or double-remove.
    vi.advanceTimersByTime(60_000)
    expect(store.toasts()).toHaveLength(0)
  })

  it('caps the stack, dropping the oldest toasts', async () => {
    const store = await freshStore()
    for (let i = 1; i <= 6; i++) store.addToast(`toast ${i}`, 'info')

    expect(store.toasts().map((t) => t.message)).toEqual([
      'toast 3',
      'toast 4',
      'toast 5',
      'toast 6',
    ])
  })

  it('falls back to the default duration for a non-finite override', async () => {
    const store = await freshStore()
    store.addToast('sticky attempt', 'info', { durationMs: Infinity })

    vi.advanceTimersByTime(5000)
    expect(store.toasts()).toHaveLength(0)
  })

  it('clears a whole channel, leaving other toasts alone', async () => {
    const store = await freshStore()
    store.addToast('update notice', 'info', { channel: 'app-update' })
    store.addToast('saved', 'success')

    store.removeToastsByChannel('app-update')
    expect(store.toasts().map((t) => t.message)).toEqual(['saved'])
  })
})

describe('a message that can wait', () => {
  /** A sheet over the page. */
  const openSheet = () => {
    const sheet = document.createElement('div')
    sheet.setAttribute('role', 'dialog')
    sheet.setAttribute('aria-modal', 'true')
    document.body.append(sheet)
    return sheet
  }
  const said = (store: Awaited<ReturnType<typeof freshStore>>) =>
    store.toasts().map((toast) => toast.message)
  /** What the page's changes set off has run. */
  const settled = () => vi.advanceTimersByTimeAsync(0)

  afterEach(() => {
    document.body.replaceChildren()
  })

  it('is held back while a sheet is open, and comes when it shuts, for its whole time', async () => {
    const store = await freshStore()
    const sheet = openSheet()
    store.addToast('A badge', 'success', { waits: true, durationMs: 9000 })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(said(store)).toEqual([])

    sheet.remove()
    await settled()
    expect(said(store)).toEqual(['A badge'])
    await vi.advanceTimersByTimeAsync(8999)
    expect(said(store)).toEqual(['A badge'])
    await vi.advanceTimersByTimeAsync(1)
    expect(said(store)).toEqual([])
  })

  it('comes at once with no sheet open', async () => {
    const store = await freshStore()
    store.addToast('A badge', 'success', { waits: true })
    expect(said(store)).toEqual(['A badge'])
  })

  it('on screen as a sheet opens, it goes, and comes back when the sheet shuts', async () => {
    const store = await freshStore()
    store.addToast('Entry added', 'success')
    store.addToast('A badge', 'success', { waits: true })
    const sheet = openSheet()
    await settled()
    expect(said(store)).toEqual(['Entry added'])
    sheet.remove()
    await settled()
    expect(said(store)).toEqual(['Entry added', 'A badge'])
  })

  it('waits for the second of two sheets that open one after the other', async () => {
    const store = await freshStore()
    const first = openSheet()
    store.addToast('A badge', 'success', { waits: true })
    first.remove()
    const second = openSheet()
    await settled()
    expect(said(store)).toEqual([])
    second.remove()
    await settled()
    expect(said(store)).toEqual(['A badge'])
  })

  it('comes for a sheet that stays in the page and is shut', async () => {
    const store = await freshStore()
    const sheet = openSheet()
    store.addToast('A badge', 'success', { waits: true })
    sheet.removeAttribute('aria-modal')
    await settled()
    expect(said(store)).toEqual(['A badge'])
  })

  it('waits for a panel under the header too, whose foot it would cover on a phone', async () => {
    const store = await freshStore()
    const panel = document.createElement('div')
    panel.dataset.holdsNews = ''
    document.body.append(panel)
    store.addToast('A badge', 'success', { waits: true })
    expect(said(store)).toEqual([])
    panel.remove()
    await settled()
    expect(said(store)).toEqual(['A badge'])
  })

  it('does not wait for a panel left open on a page that is not shown any more', async () => {
    const store = await freshStore()
    const panel = document.createElement('div')
    panel.dataset.holdsNews = ''
    // jsdom draws nothing: what the browser says of a panel in a page hidden by Back.
    let shown = true
    panel.checkVisibility = () => shown
    document.body.append(panel)
    store.addToast('A badge', 'success', { waits: true })
    await settled()
    expect(said(store)).toEqual([])
    shown = false
    // Nothing says that a page was hidden, so it is looked at now and then (watchSheets).
    await vi.advanceTimersByTimeAsync(500)
    expect(said(store)).toEqual(['A badge'])
    panel.remove()
  })

  it('leaves a message that answers what was just done alone', async () => {
    const store = await freshStore()
    openSheet()
    store.addToast('Category saved', 'success')
    await settled()
    expect(said(store)).toEqual(['Category saved'])
  })

  it('is dropped when its subject has gone, by its channel or by its own word', async () => {
    const store = await freshStore()
    const sheet = openSheet()
    store.addToast('Version 2 is ready', 'info', { waits: true, channel: 'app-update' })
    store.addToast("Another profile's badge", 'success', { waits: () => false })
    store.addToast('A badge', 'success', { waits: () => true })
    expect(store.waitsForSheet('app-update')).toBe(true)
    store.removeToastsByChannel('app-update')
    expect(store.waitsForSheet('app-update')).toBe(false)
    sheet.remove()
    await settled()
    expect(said(store)).toEqual(['A badge'])
  })

  it('gives way to a newer one on its channel', async () => {
    const store = await freshStore()
    const sheet = openSheet()
    store.addToast('Version 2 is ready', 'info', { waits: true, channel: 'app-update' })
    store.addToast('Version 3 is ready', 'info', { waits: true, channel: 'app-update' })
    sheet.remove()
    await settled()
    expect(said(store)).toEqual(['Version 3 is ready'])
  })

  it('looks at the page only while a message is up or waits', async () => {
    const store = await freshStore()
    expect(vi.getTimerCount()).toBe(0)
    store.addToast('A badge', 'success', { waits: true, durationMs: 1000 })
    expect(vi.getTimerCount()).toBeGreaterThan(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(said(store)).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })
})
