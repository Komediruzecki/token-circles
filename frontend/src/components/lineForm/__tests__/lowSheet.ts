/**
 * For tests of what a form on a line brings into sight. jsdom lays nothing out, so where things stand is said
 * here. `vi.restoreAllMocks()` and `vi.unstubAllGlobals()` undo both.
 */
import { vi } from 'vitest'

/**
 * Puts the form in `host` in a sheet 200 px high, where everything is 300 px high and stands at `top` of the
 * sheet. Gives back where the sheet scrolls to, as it does.
 */
export function lowSheet(host: HTMLElement, top: (el: HTMLElement) => number): unknown[] {
  const sheet = host.parentElement!
  sheet.style.overflowY = 'auto'
  const size = (name: string, of: (el: HTMLElement) => unknown) =>
    vi.spyOn(HTMLElement.prototype, name as 'offsetTop', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return of(this) as number
    })
  size('offsetParent', (el) => (el === sheet ? null : sheet))
  size('offsetTop', top)
  size('offsetHeight', () => 300)
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(200)
  const went: unknown[] = []
  sheet.scrollTo = ((to: unknown) => went.push(to)) as typeof sheet.scrollTo
  return went
}

/** The part of the window that is seen, 800 px high until a keyboard makes it lower. */
export function windowWithKeys(): (height: number) => void {
  const view = Object.assign(new EventTarget(), { height: 800 })
  vi.stubGlobal('visualViewport', view)
  return (height) => {
    view.height = height
    view.dispatchEvent(new Event('resize'))
  }
}
