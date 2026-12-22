import { batch, createEffect, createMemo, createRoot, createSignal, on } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createVirtualWindow } from '../virtualWindow'

interface Item {
  key: string
  estimate: number
}

const list = (count: number): Item[] =>
  Array.from({ length: count }, (_, i) => ({ key: `r:${String(i)}`, estimate: 50 }))

describe('createVirtualWindow', () => {
  it('gives a range that fits the list when heights and the list change in one update', () => {
    // On the page, one update can measure new heights (an effect), read the window (another
    // effect) and then let far pages go, which shortens the list. Solid 1.x refreshes a memo that
    // it reaches through another memo at most once per update, so a range memo read as it is
    // still covered the list before it shrank: 32 items where 10 remained. The phone's pinned day
    // header read past the end of the list and took the page down.
    const seen: Array<{ end: number; count: number }> = []
    const { run, dispose } = createRoot((dispose) => {
      const [count, setCount] = createSignal(100)
      // The list is a memo over a signal, as the page builds its items from the pager's version.
      const items = createMemo(() => list(count()))
      const [layout, setLayout] = createSignal('desktop')
      const [step, setStep] = createSignal(0)
      const virtual = createVirtualWindow<Item>({
        items,
        list: () => undefined,
        active: () => true,
        layout,
      })
      // Reads the list and then the range, as the pinned day header does.
      createMemo(() => {
        const length = items().length
        seen.push({ end: virtual.range().end, count: length })
      })
      createEffect(
        on(
          step,
          () => {
            // Something reads the window after the heights changed, then pages are let go.
            virtual.offsets()
            virtual.range()
            setCount(10)
          },
          { defer: true }
        )
      )
      return {
        // A change of layout starts the heights over from an effect, as a measurement does.
        run: () => {
          batch(() => {
            setLayout('mobile')
            setStep(1)
          })
        },
        dispose,
      }
    })
    seen.length = 0
    run()
    dispose()

    expect(seen.length).toBeGreaterThan(0)
    for (const reading of seen) expect(reading.end).toBeLessThanOrEqual(reading.count)
    expect(seen.at(-1)).toEqual({ end: 10, count: 10 })
  })
})

/**
 * The page above the list can change height in the same update as the list: a write in another tab
 * brings a row and, with it, a banner or a second line in the toolbar.
 */
describe('createVirtualWindow, when the page above the list grows', () => {
  const ROW = 50
  let scrollY = 0
  let pageTop = 200
  /** Every scroll the list asked for itself. */
  let ownScrolls: number[] = []

  beforeEach(() => {
    ownScrolls = []
    scrollY = 0
    pageTop = 200
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
      run(0)
      return 0
    })
    // WebKit's way: `scrollY` in whole pixels, the boxes where they are.
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => Math.round(scrollY))
    vi.spyOn(document.documentElement, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, -scrollY, 800, 5000 + pageTop)
    )
    vi.spyOn(window, 'scrollTo').mockImplementation(((_x: number, y: number) => {
      ownScrolls.push(y)
      scrollY = y
    }) as typeof window.scrollTo)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function mountList() {
    const el = document.createElement('div')
    el.getBoundingClientRect = () => new DOMRect(0, pageTop - scrollY, 800, 100 * ROW)
    return createRoot((dispose) => {
      const [items, setItems] = createSignal(list(100))
      const virtual = createVirtualWindow<Item>({
        items,
        list: () => el,
        active: () => true,
        layout: () => 'desktop',
      })
      return { virtual, items, setItems, dispose }
    })
  }

  /** Where row `key` stands on the screen. */
  const onScreen = (list: ReturnType<typeof mountList>, key: string) =>
    pageTop + list.virtual.offsets()[list.virtual.indexOf(key)]! - scrollY

  const scrollTo = (y: number) => {
    scrollY = y
    window.dispatchEvent(new Event('scroll'))
  }

  it('keeps the rows on screen where they are when a row lands above them in the same update', () => {
    const page = mountList()
    scrollTo(2000)
    const before = onScreen(page, 'r:45')
    batch(() => {
      pageTop += 46
      const rows = page.items()
      page.setItems([...rows.slice(0, 5), { key: 'r:new', estimate: ROW }, ...rows.slice(5)])
    })
    expect(onScreen(page, 'r:45')).toBe(before)
    page.dispose()
  })

  it('keeps them there when the person is scrolling at that moment', () => {
    const page = mountList()
    scrollTo(2000)
    const before = onScreen(page, 'r:45')
    pageTop += 46
    scrollTo(2010)
    expect(onScreen(page, 'r:45')).toBe(before - 10)
    page.dispose()
  })

  it('never scrolls by itself while the page scrolls by parts of a pixel', () => {
    const page = mountList()
    scrollTo(2000)
    for (let y = 2000; y < 2040; y += 0.3) scrollTo(y)
    expect(ownScrolls).toEqual([])
    page.dispose()
  })

  it('leaves the page alone when the list itself starts below the top of the screen', () => {
    const page = mountList()
    scrollTo(40)
    pageTop += 46
    scrollTo(60)
    expect(scrollY).toBe(60)
    page.dispose()
  })
})
