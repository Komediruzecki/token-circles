/**
 * A phone's top strip (components/OrbitRail/RailDrawer.tsx, RailStrip) in jsdom: when it names the
 * page. jsdom lays nothing out, so each test says where things are: which elements are drawn
 * (getClientRects) and where their edges fall (getBoundingClientRect). The strip itself, its
 * look and the scroll in a real page are measured in tests/redesign/rail-strip.spec.ts.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setSidebarCollapsed } from '../../../core/appStore'
import { provideOrbitAddClose } from '../../../core/orbitAdd'
import layoutStyles from '../../Layout.module.css'
import PageFailure from '../../PageFailure'
import { RailDrawer, RailStrip } from '../RailDrawer'
import { resetRailStateForTests } from '../railState'

const disposers: (() => void)[] = []

beforeEach(() => {
  // A window 390 px wide: the phone's and the tablet's queries match, the wide one does not.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: /max-width/.test(query),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  resetRailStateForTests()
})

afterEach(() => {
  while (disposers.length) disposers.pop()?.()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  resetRailStateForTests()
})

/** Draws `el` with its bottom edge at `bottom`, or not at all. */
function place(el: Element, bottom: number | null) {
  Object.defineProperty(el, 'getClientRects', {
    configurable: true,
    value: () => (bottom === null ? [] : [{}]),
  })
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ top: (bottom ?? 0) - 30, bottom: bottom ?? 0 }),
  })
}

const frame = () => new Promise((done) => requestAnimationFrame(done))

/** The strip beside a main holding `page`, its bottom edge 91 px down, as under a 47 px notch. */
function mount(page: string) {
  const [name, setName] = createSignal('Transactions')
  const [active, setActive] = createSignal('transactions')
  const host = document.createElement('div')
  document.body.append(host)
  disposers.push(
    render(() => [<RailStrip name={name} page={active} />, <main innerHTML={page} />], host)
  )
  const strip = host.firstElementChild as HTMLElement
  place(strip, 91)
  const label = strip.firstElementChild as HTMLElement
  return { strip, label, main: host.querySelector('main')!, setName, setActive }
}

/**
 * Puts what App shows for a page that did not load (PageFailure, in the page's ErrorBoundary) in
 * `main`, its heading drawn in sight under the strip, where a title of the page's own would keep the
 * strip from naming the page.
 */
function showFailure(main: HTMLElement) {
  main.innerHTML = ''
  const error = new TypeError('Failed to fetch dynamically imported module')
  disposers.push(render(() => <PageFailure error={error} onRetry={() => {}} />, main))
  const failure = main.querySelector('[data-test-id="page-failure"]')!
  place(failure.querySelector('h1, h2, h3, h4, h5, h6')!, 200)
}

const scrolled = async () => {
  window.dispatchEvent(new Event('scroll'))
  await frame()
}

describe("a phone's top strip", () => {
  it('names the page once its title is out of sight under the strip, and not before', async () => {
    const { label, main } = mount('<div><h1>Transactions</h1></div>')
    const title = main.querySelector('h1')!
    place(title, 140)
    await scrolled()
    expect(label.textContent).toBe('Transactions')
    expect(label.hasAttribute('data-shown')).toBe(false)
    // Half under the strip: still in sight.
    place(title, 110)
    await scrolled()
    expect(label.hasAttribute('data-shown')).toBe(false)
    place(title, 91)
    await scrolled()
    expect(label.hasAttribute('data-shown')).toBe(true)
    place(title, 160)
    await scrolled()
    expect(label.hasAttribute('data-shown')).toBe(false)
  })

  it("reads the title of the page on screen, not a hidden page's", async () => {
    const { label, main, setActive } = mount(
      '<div><h1>Dashboard</h1></div><div><h1>Transactions</h1></div>'
    )
    const [hidden, shown] = main.querySelectorAll('h1')
    place(hidden, null)
    place(shown, 40)
    setActive('dashboard')
    await frame()
    expect(label.hasAttribute('data-shown')).toBe(true)
    place(shown, null)
    place(hidden, 300)
    setActive('transactions')
    await frame()
    expect(label.hasAttribute('data-shown')).toBe(false)
  })

  it('names a page with no title of its own all the time: one that failed to load', async () => {
    const { label, main } = mount('')
    showFailure(main)
    await scrolled()
    expect(label.hasAttribute('data-shown')).toBe(true)
  })

  it('names no page while its code loads, and names it once it turns out to have no title', async () => {
    const { label, main } = mount(`<div><p class="${layoutStyles.pageLoader}">Loading...</p></div>`)
    place(main.querySelector('p')!, 120)
    await scrolled()
    expect(label.hasAttribute('data-shown')).toBe(false)
    showFailure(main)
    await frame()
    expect(label.hasAttribute('data-shown')).toBe(true)
  })

  it('starts a new page unnamed: no flash of its name while its code loads', async () => {
    const { label, main, setActive } = mount('<div><h1>Transactions</h1></div>')
    place(main.querySelector('h1')!, 40)
    await scrolled()
    expect(label.hasAttribute('data-shown')).toBe(true)
    main.innerHTML = `<div><p class="${layoutStyles.pageLoader}">Loading...</p></div>`
    place(main.querySelector('p')!, 120)
    setActive('categories')
    expect(label.hasAttribute('data-shown')).toBe(false)
    await frame()
    expect(label.hasAttribute('data-shown')).toBe(false)
  })

  it('shows no name for a page that has none, and hides itself from assistive technology', async () => {
    const { strip, label, main, setName } = mount('')
    showFailure(main)
    setName(undefined as unknown as string)
    await scrolled()
    expect(label.hasAttribute('data-shown')).toBe(false)
    expect(strip.getAttribute('aria-hidden')).toBe('true')
  })

  it('exposes the strip to assistive technology while an interactive trailing slot is active', () => {
    const [name] = createSignal('Dashboard')
    const [active] = createSignal('dashboard')
    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(
      render(
        () => (
          <RailStrip
            name={name}
            page={active}
            trailingActive={() => true}
            trailing={() => <button type="button">Create account</button>}
          />
        ),
        host
      )
    )
    const strip = host.firstElementChild as HTMLElement
    const label = strip.firstElementChild as HTMLElement
    expect(strip.getAttribute('aria-hidden')).toBeNull()
    expect(label.getAttribute('aria-hidden')).toBe('true')
  })

  it('does not subscribe to scroll events on desktop widths', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    resetRailStateForTests()
    const addSpy = vi.spyOn(window, 'addEventListener')
    mount('<div><h1>Transactions</h1></div>')
    expect(addSpy.mock.calls.map(([type]) => type)).not.toContain('scroll')
    addSpy.mockRestore()
  })

  it('shuts an open add fan when the phone drawer opens', () => {
    setSidebarCollapsed(true)
    const shut = vi.fn()
    disposers.push(provideOrbitAddClose(shut))
    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(
      render(
        () => (
          <div data-rail="drawer">
            <button type="button" data-rail-toggle="" aria-label="Toggle sidebar" />
            <RailDrawer />
            <div data-drawer="open">
              <a href="#dashboard">Dashboard</a>
            </div>
          </div>
        ),
        host
      )
    )
    expect(shut).not.toHaveBeenCalled()
    setSidebarCollapsed(false)
    expect(shut).toHaveBeenCalledTimes(1)
    setSidebarCollapsed(true)
  })
})
