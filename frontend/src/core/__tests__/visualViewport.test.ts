import { createComponent, createRoot, createSignal } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { takeHashParam } from '../hashRoute'
import { PageShown } from '../pageShown'
import { useSheetViewport } from '../visualViewport'
import type { Accessor } from 'solid-js'

afterEach(() => {
  document.documentElement.style.removeProperty('--vvh')
  document.documentElement.style.removeProperty('--vvt')
  document.documentElement.style.removeProperty('--vvb')
  document.documentElement.style.overflow = ''
  window.history.replaceState(null, '', '#dashboard')
})

describe('useSheetViewport', () => {
  it('sets --vvh, --vvt, --vvb and locks document scroll while active and cleans up on close', () => {
    const [open, setOpen] = createSignal(false)
    let disposeRoot!: () => void
    createRoot((dispose) => {
      disposeRoot = dispose
      useSheetViewport(open)
    })

    expect(document.documentElement.style.getPropertyValue('--vvh')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--vvt')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--vvb')).toBe('')
    expect(document.documentElement.style.overflow).toBe('')

    setOpen(true)
    expect(document.documentElement.style.getPropertyValue('--vvh')).toMatch(/^\d+px$/)
    expect(document.documentElement.style.getPropertyValue('--vvt')).toMatch(/^\d+px$/)
    expect(document.documentElement.style.getPropertyValue('--vvb')).toMatch(/^\d+px$/)
    expect(document.documentElement.style.overflow).toBe('hidden')

    setOpen(false)
    expect(document.documentElement.style.getPropertyValue('--vvh')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--vvt')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--vvb')).toBe('')
    expect(document.documentElement.style.overflow).toBe('')

    disposeRoot()
  })

  it('marks a view too low for a head and a foot, which a keyboard leaves and fingers zooming in do not', () => {
    const view = Object.assign(new EventTarget(), { height: 390, offsetTop: 0, scale: 1 })
    vi.stubGlobal('visualViewport', view)
    const low = () => document.documentElement.hasAttribute('data-low-view')
    const [open, setOpen] = createSignal(true)
    const disposeRoot = createRoot((dispose) => {
      useSheetViewport(open)
      return dispose
    })
    const turn = (to: Partial<typeof view>) => {
      Object.assign(view, to)
      view.dispatchEvent(new Event('resize'))
    }
    expect(low()).toBe(false)
    turn({ height: 150 })
    expect(low()).toBe(true)
    turn({ height: 390 })
    expect(low()).toBe(false)
    turn({ height: 150, scale: 2.6 })
    expect(low()).toBe(false)
    turn({ height: 150, scale: 1 })
    setOpen(false)
    expect(low()).toBe(false)
    disposeRoot()
    vi.unstubAllGlobals()
  })
})

describe('a window of a page', () => {
  const html = document.documentElement
  const held = () => [html.style.overflow, html.style.getPropertyValue('--vvh') !== '']

  /** A window open in a page: every page stays mounted and is hidden, with what is open in it. */
  const openIn = (shown: Accessor<boolean>, over?: { overPages: boolean }) =>
    createRoot((dispose) => {
      createComponent(PageShown.Provider, {
        value: shown,
        get children() {
          useSheetViewport(() => true, over)
          return undefined
        },
      })
      return dispose
    })

  it('holds the scroll only while its page is on screen', () => {
    const [shown, setShown] = createSignal(true)
    const shut = openIn(shown)
    expect(held()).toEqual(['hidden', true])
    setShown(false)
    expect(held()).toEqual(['', false])
    setShown(true)
    expect(held()).toEqual(['hidden', true])
    shut()
    expect(held()).toEqual(['', false])
  })

  it('leaves a window of the page one comes to alone', () => {
    const [shown, setShown] = createSignal(true)
    const shut = openIn(shown)
    const shutOther = openIn(() => !shown())
    setShown(false)
    expect(held()).toEqual(['hidden', true])
    shutOther()
    expect(held()).toEqual(['', false])
    shut()
  })

  it('holds it wherever one goes when it lies over all pages', () => {
    const [shown, setShown] = createSignal(true)
    const shut = openIn(shown, { overPages: true })
    setShown(false)
    expect(held()).toEqual(['hidden', true])
    shut()
    expect(held()).toEqual(['', false])
  })
})

describe('takeHashParam', () => {
  it('consumes a one-shot param while preserving sibling params such as period', () => {
    window.history.replaceState(null, '', '#budgets?period=2026-12&focusCategory=14')
    expect(takeHashParam('budgets', 'focusCategory')).toBe('14')
    expect(window.location.hash).toBe('#budgets?period=2026-12')
    expect(takeHashParam('budgets', 'focusCategory')).toBeNull()
  })

  it('ignores params belonging to a different page', () => {
    window.history.replaceState(null, '', '#analytics?focusCategory=14')
    expect(takeHashParam('budgets', 'focusCategory')).toBeNull()
    expect(window.location.hash).toBe('#analytics?focusCategory=14')
  })
})
