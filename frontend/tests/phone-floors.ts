/**
 * The phone floors the circles' parts keep (circles part 2, measured at 390 px): every target 48 px
 * both ways, and every piece of text 12 px or more as drawn, SVG text by the size its drawing
 * scales it to. A native input is measured by the label it sits in.
 */
import { atRest } from './test-helpers'
import type { Page } from '@playwright/test'

export interface Floors {
  /** Targets under the target floor (48 px unless given), as "<text> <width>x<height>". */
  targets: string[]
  /** Text under 12 px, as "<text> <size>px". */
  text: string[]
}

/**
 * What under `roots` falls below the floors; both lists empty when nothing does. `minTarget` is the
 * target floor: 48 for the circles, 44 (compact-ui's coarse-pointer floor) for the other pages.
 * `exempt` lists target selectors a spec waives, each with its reason written beside the call.
 */
export async function phoneFloors(
  page: Page,
  roots: string[],
  minTarget = 48,
  exempt: string[] = []
): Promise<Floors> {
  await atRest(page)
  return page.evaluate(
    ([selectors, floor, waived]) => {
      const shown = (el: Element): boolean => {
        const box = el.getBoundingClientRect()
        return (
          box.width > 0 &&
          box.height > 0 &&
          el.checkVisibility({
            contentVisibilityAuto: true,
            opacityProperty: true,
            visibilityProperty: true,
          })
        )
      }
      // The box a tap lands on. A small glyph may draw a transparent ring around itself with an
      // absolutely placed ::before or ::after (InfoTip does: 28 px drawn, 48 px to the finger).
      // That ring counts only where a tap on it really reaches the element, so each side's
      // midpoint, just inside the ring, is hit-tested: a neighbour painted over it shrinks it.
      const hitBox = (el: Element): { width: number; height: number } => {
        const own = (el.closest('label') ?? el).getBoundingClientRect()
        let best = { width: own.width, height: own.height }
        const css = window.getComputedStyle(el)
        if (css.position === 'static') return best
        const lands = (x: number, y: number) => {
          const hit = document.elementFromPoint(x, y)
          return hit !== null && (hit === el || el.contains(hit))
        }
        for (const pseudo of ['::before', '::after']) {
          const ring = window.getComputedStyle(el, pseudo)
          if (ring.content === 'none' || ring.position !== 'absolute') continue
          if (ring.pointerEvents === 'none') continue
          const px = (v: string) => (v.endsWith('px') ? parseFloat(v) : NaN)
          const [top, right, bottom, left] = [ring.top, ring.right, ring.bottom, ring.left].map(px)
          if ([top, right, bottom, left].some(Number.isNaN)) continue
          // Insets are measured from the padding box, inside the border.
          const r = el.getBoundingClientRect()
          const x0 = r.left + parseFloat(css.borderLeftWidth) + left
          const x1 = r.right - parseFloat(css.borderRightWidth) - right
          const y0 = r.top + parseFloat(css.borderTopWidth) + top
          const y1 = r.bottom - parseFloat(css.borderBottomWidth) - bottom
          const mx = (x0 + x1) / 2
          const my = (y0 + y1) / 2
          if (!lands(x0 + 1, my) || !lands(x1 - 1, my) || !lands(mx, y0 + 1) || !lands(mx, y1 - 1))
            continue
          best = { width: Math.max(best.width, x1 - x0), height: Math.max(best.height, y1 - y0) }
        }
        return best
      }
      // A passing message lies over what it covers for a few seconds; the control under it is whole.
      const messages = document.querySelector<HTMLElement>('[data-toast-container]')
      if (messages) messages.style.display = 'none'
      const targets: string[] = []
      const text: string[] = []
      for (const selector of selectors) {
        for (const root of document.querySelectorAll(selector)) {
          if (!shown(root)) continue
          for (const el of root.querySelectorAll(
            'a[href], button, input, select, textarea, summary'
          )) {
            if (!shown(el) || waived.some((w) => el.matches(w))) continue
            const box = hitBox(el)
            if (box.width < floor || box.height < floor) {
              const words = (el.textContent?.trim() || el.getAttribute('aria-label') || '')
                .trim()
                .slice(0, 40)
              targets.push(`${words} ${Math.round(box.width)}x${Math.round(box.height)}`)
            }
          }
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const words = (node.textContent ?? '').trim()
            const el = node.parentElement
            if (!words || !el || !shown(el)) continue
            let px = parseFloat(window.getComputedStyle(el).fontSize)
            const svg = el.closest('svg')
            const drawn = svg?.viewBox.baseVal?.width
            if (svg && drawn) px *= svg.getBoundingClientRect().width / drawn
            if (px < 11.995) text.push(`${words.slice(0, 40)} ${px.toFixed(2)}px`)
          }
        }
      }
      return { targets, text }
    },
    [roots, minTarget, exempt] as const
  )
}

/** How far the page scrolls sideways, in px: 0 when it does not. */
export function sideways(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
}
