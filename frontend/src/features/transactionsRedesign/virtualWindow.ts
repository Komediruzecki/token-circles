/**
 * A window-scrolled list that renders only what is near the screen (virtualList.ts does the
 * arithmetic). The page scrolls as a whole, so the list reads the window's scroll position and
 * its own place on the page, and renders the items within `overscan` pixels of the screen. The
 * items above and below become two spacers of their measured height.
 *
 * Heights are measured from the DOM after each render (any element carrying `data-vkey`) and kept
 * by item key, so a row that scrolls out and back, or a page that is dropped and fetched again,
 * takes the same room. When heights or items change above the screen, the window scrolls by the
 * difference so the rows in view stay where they are. The list's own element carries
 * `overflow-anchor: none`, so the browser's scroll anchoring does not correct the same change a
 * second time; content above the list that changes height (a banner, the bulk bar) is corrected
 * here too, by how far the list moved down the page.
 *
 * While the page is hidden (the keep-alive host shows another page), scroll events belong to that
 * page: the list ignores them, remembers where it was, and returns there when shown again.
 */
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, untrack } from 'solid-js'
import { anchorsAt, anchorShift, offsetsOf, rangeFor } from './virtualList'
import type { Accessor } from 'solid-js'
import type { Anchor, Range } from './virtualList'

export interface VirtualItemLike {
  key: string
  estimate: number
}

export interface ListView {
  /** The screen's top and bottom in list coordinates. */
  top: number
  bottom: number
  height: number
}

export interface VirtualWindowOptions<T extends VirtualItemLike> {
  items: Accessor<readonly T[]>
  /** The element whose top is the list's 0. */
  list: Accessor<HTMLElement | undefined>
  /** Whether the page is the one on screen. */
  active: Accessor<boolean>
  /** Heights differ between layouts: a change of layout starts the measurements over. */
  layout: Accessor<string>
  /** Pixels rendered beyond each edge of the screen. */
  overscan?: number
}

export interface VirtualWindow<T> {
  range: Accessor<Range>
  rendered: Accessor<readonly T[]>
  offsets: Accessor<Float64Array>
  view: Accessor<ListView>
  total: Accessor<number>
  indexOf(key: string): number
  /** The height these items take now, measured or estimated. */
  sizeOf(items: readonly VirtualItemLike[]): number
  /** Start over: the rows in view belong to a list that is going away, so nothing is kept still. */
  forget(): void
  /** The list's top on the page, in document coordinates, as last read. */
  listTop(): number
}

const raf = (fn: () => void): number =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : 0
const cancelRaf = (id: number) => {
  if (id && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id)
}

export function createVirtualWindow<T extends VirtualItemLike>(
  options: VirtualWindowOptions<T>
): VirtualWindow<T> {
  const overscan = options.overscan ?? 800
  const sizes = new Map<string, number>()
  const [version, setVersion] = createSignal(0)
  const startHeight = typeof window === 'undefined' ? 800 : window.innerHeight || 800
  const [view, setView] = createSignal<ListView>(
    { top: 0, bottom: startHeight, height: startHeight },
    { equals: (a, b) => a.top === b.top && a.bottom === b.bottom && a.height === b.height }
  )
  // The list's top on the page, -1 until read.
  let top = -1
  let width = -1
  let anchors: Anchor[] = []
  let hiddenAnchors: Anchor[] | null = null
  // A history step (Back, Forward) puts back the scroll position of the entry it goes to before
  // the page changes, so for a frame or two this list is still on screen at a position that is not
  // the person's, and a scroll read then would take it for theirs. What was at the top of the
  // screen when the step began is what to come back to.
  let stepAnchors: Anchor[] | null = null
  let stepAt = 0

  const keyIndexMemo = createMemo(() => {
    const map = new Map<string, number>()
    const list = options.items()
    for (let i = 0; i < list.length; i++) map.set(list[i]!.key, i)
    return map
  })

  const offsetsMemo = createMemo(() => {
    version()
    const list = options.items()
    const heights = new Float64Array(list.length)
    for (let i = 0; i < list.length; i++) {
      const item = list[i]!
      heights[i] = sizes.get(item.key) ?? item.estimate
    }
    return offsetsOf(heights)
  })

  let current: Range | null = null
  const rangeMemo = createMemo<Range>(
    () => {
      current = rangeFor(offsetsMemo(), view().top, view().bottom, overscan, current)
      return current
    },
    { start: 0, end: 0 },
    { equals: (a, b) => a.start === b.start && a.end === b.end }
  )

  // Solid 1.x refreshes a memo it reaches through another memo at most once per update: its
  // lookUpstream skips a source already refreshed in the same run. When the list changes twice in
  // one update (a page lands and another is let go, both from effects), the range read straight
  // away can be the range of the list before, past its end. A memo read directly is always
  // refreshed, so each accessor reads what it is made of first, in order, without tracking it.
  const keyIndex = () => {
    untrack(options.items)
    return keyIndexMemo()
  }
  const indexOf = (key: string) => keyIndex().get(key) ?? -1
  const offsets = () => {
    untrack(options.items)
    return offsetsMemo()
  }
  const range = () => {
    untrack(() => {
      options.items()
      offsetsMemo()
    })
    return rangeMemo()
  }

  const rendered = createMemo(() => {
    const r = range()
    return options.items().slice(r.start, r.end)
  })

  const total = () => {
    const o = offsets()
    return o[o.length - 1] ?? 0
  }

  const keyAt = (i: number) => untrack(options.items)[i]?.key ?? ''
  const saveAnchors = () => {
    anchors = anchorsAt(untrack(offsets), keyAt, untrack(view).top)
  }

  /** How far the page is scrolled, on the same scale as every box (see `readView`). */
  const pageScroll = () => -document.documentElement.getBoundingClientRect().top

  /**
   * Read where the list sits and what part of it is on screen. When the list moved on the page
   * while the person reads inside it (something above it grew or went), scroll along. Every reading
   * does: whichever comes first after the change is the only one that sees the move. A change that
   * came in one update with a row was read by the row's own correction, which didn't, and the rows
   * then stood 46 px lower on the screen.
   *
   * The list's place is measured from the page's root, never as its box plus `scrollY`: WebKit gives
   * `scrollY` in whole pixels and the boxes in fractions, and under pinch zoom the two can belong to
   * different viewports. Their sum moves while nothing on the page does, and to scroll along with
   * that would stop a fling.
   */
  const readView = () => {
    const el = options.list()
    if (!el || typeof window === 'undefined' || !untrack(options.active)) return
    const box = el.getBoundingClientRect()
    // A hidden page lays nothing out: keep the last reading.
    if (box.width === 0 && box.height === 0) return
    let scrolled = pageScroll()
    const nextTop = box.top + scrolled
    const moved = nextTop - top
    if (top >= 0 && Math.abs(moved) >= 0.5 && scrolled > top) {
      window.scrollTo(0, (window.scrollY || 0) + moved)
      scrolled = pageScroll()
    }
    top = nextTop
    const height = window.innerHeight || 800
    const next = { top: scrolled - top, bottom: scrolled - top + height, height }
    // What is at the screen's top now is what the next change of heights keeps still. Noted before
    // the new view renders: rows rendered for it that measure taller or shorter than their estimate
    // are such a change, and anchors left over from before the scroll would undo the scroll.
    anchors = anchorsAt(untrack(offsets), keyAt, next.top)
    setView(next)
  }

  const runMeasure = () => {
    const el = options.list()
    if (!el || !untrack(options.active)) return
    let changed = false
    for (const node of el.querySelectorAll<HTMLElement>('[data-vkey]')) {
      const height = node.getBoundingClientRect().height
      if (Number.isNaN(height) || height <= 0) continue
      const key = node.dataset.vkey!
      const known = sizes.get(key)
      if (known === undefined || Math.abs(known - height) > 0.5) {
        sizes.set(key, height)
        changed = true
      }
    }
    if (changed) setVersion((v) => v + 1)
  }

  let measureFrame = 0
  const measureSoon = () => {
    if (measureFrame) return
    measureFrame = raf(() => {
      measureFrame = 0
      runMeasure()
    })
  }

  let scrollFrame = 0
  const onScroll = () => {
    if (scrollFrame || !untrack(options.active)) return
    scrollFrame = raf(() => {
      scrollFrame = 0
      readView()
      saveAnchors()
    })
  }

  // Every render: measure what was rendered, at once, so the spacers are right before the next frame.
  createEffect(
    on(rendered, () => {
      runMeasure()
      measureSoon()
    })
  )

  // A height or an item changed: keep the rows in view where they were.
  createEffect(
    on(
      offsets,
      (o) => {
        if (!untrack(options.active) || typeof window === 'undefined') return
        const scrollY = window.scrollY || 0
        if (anchors.length > 0 && scrollY > 1) {
          const shift = anchorShift(o, indexOf, anchors, untrack(view).top)
          if (Math.abs(shift) >= 0.5) window.scrollTo(0, scrollY + shift)
        }
        readView()
        saveAnchors()
      },
      { defer: true }
    )
  )

  createEffect(
    on(
      options.layout,
      () => {
        sizes.clear()
        anchors = []
        setVersion((v) => v + 1)
      },
      { defer: true }
    )
  )

  // Hidden: remember the rows in view. Shown again: go back to them once the page is laid out.
  createEffect(
    on(options.active, (isActive, wasActive) => {
      if (wasActive === undefined) return
      if (!isActive) {
        const stepped = stepAnchors !== null && Date.now() - stepAt < 1000
        hiddenAnchors = stepped ? stepAnchors : anchors
        stepAnchors = null
        return
      }
      stepAnchors = null
      const saved = hiddenAnchors
      hiddenAnchors = null
      raf(() => {
        top = -1
        readView()
        if (saved && saved.length > 0) {
          const shift = anchorShift(untrack(offsets), indexOf, saved, untrack(view).top)
          if (Math.abs(shift) >= 0.5) {
            window.scrollTo(0, (window.scrollY || 0) + shift)
            readView()
          }
        }
        saveAnchors()
      })
    })
  )

  onMount(() => {
    if (typeof window === 'undefined') return
    readView()
    const onHistoryStep = () => {
      if (!untrack(options.active)) return
      stepAnchors = anchors
      stepAt = Date.now()
    }
    window.addEventListener('popstate', onHistoryStep)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    let listObserver: ResizeObserver | undefined
    let pageObserver: ResizeObserver | undefined
    if (typeof ResizeObserver === 'function') {
      listObserver = new ResizeObserver(() => {
        const el = options.list()
        if (!el || !untrack(options.active)) return
        const w = el.getBoundingClientRect().width
        if (w > 0 && width >= 0 && Math.abs(w - width) > 1) {
          // Rows wrap differently at another width: heights measured at the old one are stale.
          sizes.clear()
          setVersion((v) => v + 1)
        }
        if (w > 0) width = w
        measureSoon()
      })
      // The page grew or shrank: something above the list may have moved it.
      pageObserver = new ResizeObserver(() => {
        if (untrack(options.active)) readView()
      })
      pageObserver.observe(document.body)
    }
    createEffect(
      on(options.list, (el) => {
        listObserver?.disconnect()
        top = -1
        width = -1
        if (el) {
          listObserver?.observe(el)
          readView()
        }
      })
    )
    onCleanup(() => {
      window.removeEventListener('popstate', onHistoryStep)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      listObserver?.disconnect()
      pageObserver?.disconnect()
      cancelRaf(scrollFrame)
      cancelRaf(measureFrame)
    })
  })

  return {
    range,
    rendered,
    offsets,
    view,
    total,
    indexOf,
    sizeOf: (items) => {
      let sum = 0
      for (const item of items) sum += sizes.get(item.key) ?? item.estimate
      return sum
    },
    forget: () => {
      anchors = []
      current = null
    },
    listTop: () => top,
  }
}
