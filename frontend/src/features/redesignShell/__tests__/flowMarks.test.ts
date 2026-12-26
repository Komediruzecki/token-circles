import { createRoot } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFlowMarks } from '../flowMarks'

class Observer {
  static readonly made: Observer[] = []
  seen = new Set<Element>()
  constructor(
    readonly report: (entries: Partial<IntersectionObserverEntry>[]) => void,
    readonly options: IntersectionObserverInit
  ) {
    Observer.made.push(this)
  }
  observe(el: Element) {
    this.seen.add(el)
  }
  unobserve(el: Element) {
    this.seen.delete(el)
  }
  disconnect() {
    this.seen.clear()
  }
  /** Says where the row's top edge is, with the root's at `line`. */
  at(target: Element, top: number, line: number) {
    this.report([
      { target, boundingClientRect: { top } as DOMRect, rootBounds: { top: line } as DOMRect },
    ])
  }
}

let end: () => void
let row: HTMLElement

function mounted(reach?: number): Observer {
  end = createRoot((dispose) => {
    createFlowMarks(reach)(row)
    return dispose
  })
  return Observer.made[0]!
}

describe('a sticky row', () => {
  beforeEach(() => {
    Observer.made.length = 0
    vi.stubGlobal('IntersectionObserver', Observer)
    row = document.createElement('div')
    row.style.position = 'sticky'
    row.style.top = '44px'
    document.body.append(row)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    row.remove()
  })

  it('is marked while it stands in the page, and not while it is held at the top', () => {
    const observer = mounted()
    expect(observer.options.rootMargin).toBe('-45px 0px 1000000px 0px')
    observer.at(row, 300, 45)
    expect(row.hasAttribute('data-in-flow')).toBe(true)
    observer.at(row, 44, 45)
    expect(row.hasAttribute('data-in-flow')).toBe(false)
    observer.at(row, 60, 45)
    expect(row.hasAttribute('data-in-flow')).toBe(true)
    end()
  })

  it('counts as held from the first touch of the one held before it', () => {
    expect(mounted(36).options.rootMargin).toBe('-80px 0px 1000000px 0px')
    end()
  })

  it('is measured again on another width, and let go when it leaves', () => {
    mounted()
    row.style.top = '0px'
    window.dispatchEvent(new Event('resize'))
    const again = Observer.made[1]!
    expect(again.options.rootMargin).toBe('-1px 0px 1000000px 0px')
    expect(again.seen.has(row)).toBe(true)
    end()
    expect(again.seen.size).toBe(0)
    window.dispatchEvent(new Event('resize'))
    expect(Observer.made).toHaveLength(2)
  })

  it('is measured again when a setting has moved the place it is held at', () => {
    const before = mounted(36)
    // Keep the period bar in view, turned on in Settings while this page waited behind it.
    row.style.top = '192px'
    before.at(row, 300, 80)
    const after = Observer.made[1]!
    expect(after.options.rootMargin).toBe('-228px 0px 1000000px 0px')
    expect(after.seen.has(row)).toBe(true)
    after.at(row, 192, 228)
    expect(row.hasAttribute('data-in-flow')).toBe(false)
    expect(Observer.made).toHaveLength(2)
    end()
  })

  it('keeps its own ground where the browser cannot tell', () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    createRoot((dispose) => {
      createFlowMarks()(row)
      dispose()
    })
    expect(row.hasAttribute('data-in-flow')).toBe(false)
  })
})
