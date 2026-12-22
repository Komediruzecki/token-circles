/** A page's own palette: worn while the page is on screen, and by what the page opens. */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../appStore'
import { pagePalette, paletteOf, usePagePalette } from '../palette'

let host: HTMLElement
let dispose: () => void = () => {}
const root = document.documentElement

/** Two pages that wear it, both mounted, as visited pages stay. */
function mount(): void {
  const Page = (props: { name: string }) => {
    const palette = usePagePalette(props.name)
    return (
      <div data-palette={palette}>
        <button>{props.name}</button>
      </div>
    )
  }
  dispose = render(
    () => (
      <>
        <Page name="progress" />
        <Page name="goals" />
        <button>elsewhere</button>
      </>
    ),
    host
  )
}

describe("a page's palette", () => {
  beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'))
    setPage('dashboard')
  })
  afterEach(() => {
    dispose()
    host.remove()
    document.querySelector('meta[name="theme-color"]')?.remove()
    root.removeAttribute('style')
  })

  it('is on the document only while a page that wears it is on screen', () => {
    mount()
    expect(root.dataset.pagePalette).toBeUndefined()
    expect(pagePalette()).toBeUndefined()
    setPage('progress')
    expect(root.dataset.pagePalette).toBe('patina')
    expect(pagePalette()).toBe('patina')
    setPage('dashboard')
    expect(root.dataset.pagePalette).toBeUndefined()
    expect(pagePalette()).toBeUndefined()
  })

  it('stays through a move between two pages that wear it, both ways', () => {
    mount()
    setPage('progress')
    setPage('goals')
    expect(root.dataset.pagePalette).toBe('patina')
    setPage('progress')
    expect(root.dataset.pagePalette).toBe('patina')
  })

  it('goes with its page', () => {
    mount()
    setPage('progress')
    dispose()
    expect(root.dataset.pagePalette).toBeUndefined()
  })

  it("tints the status bar with the page's ground, and gives the theme's back", async () => {
    const meta = document.head.appendChild(document.createElement('meta'))
    meta.name = 'theme-color'
    root.style.setProperty('--bg', '#0a0e1c')
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = "[data-page-palette='patina'] { --page-ground: #100f0d; }"
    mount()
    setPage('progress')
    await vi.waitFor(() => {
      expect(meta.content).toBe('#100f0d')
    })
    setPage('dashboard')
    await vi.waitFor(() => {
      expect(meta.content).toBe('#0a0e1c')
    })
    style.remove()
  })

  it('is read off a button for what the button opens', () => {
    mount()
    const [progress, , elsewhere] = host.querySelectorAll('button')
    expect(paletteOf(progress)).toBe('patina')
    expect(paletteOf(elsewhere)).toBeUndefined()
    expect(paletteOf(undefined)).toBeUndefined()
  })
})
