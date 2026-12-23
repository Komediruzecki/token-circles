import type { Page } from '@playwright/test'

/**
 * The scroll sweep for the add button at the bottom right (DESIGN.md, "The add button never sits
 * on the page's data"): scroll the window from the top to the end a few pixels at a time and, at
 * every position, list each control and each line of text under the resting button. "Under" is
 * the button's disc and the 6 px halo its satellites sit in, a circle.
 *
 * At 768 px and below, a control that keeps a fingertip's 44 px free beside the button, or above or
 * below it, is not under it: a circle of the Bills orbit, 62 px wide, reaches 14 px into the
 * button's column and scrolls past it whenever something stands above the orbit.
 *
 * A box counts only where it is painted: its rect is cut to every ancestor that clips, so a row of
 * a table that scrolls sideways counts where the table shows it, not where it would be unclipped.
 */

export interface SweepResult {
  /** Scroll positions measured, the last one the end of the page. */
  positions: number
  /** Positions with a control under the button, and with a line of text. */
  controlPositions: number
  textPositions: number
  /** What was under it, each with the number of positions it was there. */
  controlHits: [string, number][]
  textHits: [string, number][]
  /** What is under it at the end of the scroll, graphics included. */
  end: { controls: string[]; texts: string[]; graphics: string[] }
}

export async function sweepUnderAddButton(page: Page, step = 2): Promise<SweepResult> {
  return page.evaluate((step) => {
    const button = document.querySelector('[data-test-id="orbit-add-btn"]')
    if (!button?.parentElement) throw new Error('no add button on the page')
    const own = button.parentElement
    const halo = 6
    const CONTROL = [
      'a[href]',
      'button',
      'input:not([type="hidden"])',
      'select',
      'textarea',
      'summary',
      '[role="button"]',
      '[role="link"]',
      '[role="switch"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="tab"]',
      '[role="menuitem"]',
      '[role="combobox"]',
      '[tabindex]:not([tabindex="-1"])',
      '[contenteditable="true"]',
    ].join(', ')
    const shown = (el: Element) =>
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    const label = (el: Element) => {
      const id = el.closest('[data-test-id]')?.getAttribute('data-test-id') ?? ''
      const text = (el.getAttribute('aria-label') || el.textContent || '')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 40)
      return `${el.tagName.toLowerCase()}${id ? `#${id}` : ''} "${text}"`
    }
    const controls = [...document.querySelectorAll(CONTROL)].filter((el) => !own.contains(el))
    const texts: Text[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n as Text
      const parent = text.parentElement
      if (!/\S/.test(text.data) || !parent || own.contains(parent)) continue
      if (parent.closest('script, style, noscript, template')) continue
      texts.push(text)
    }
    const graphics = [...document.querySelectorAll('svg, img, canvas')].filter(
      (el) => !own.contains(el) && !el.parentElement?.closest('svg')
    )

    type Box = { left: number; right: number; top: number; bottom: number }
    const clipChains = new Map<Element, { box: Element; x: boolean; y: boolean }[]>()
    const clipChain = (el: Element) => {
      let chain = clipChains.get(el)
      if (chain) return chain
      chain = []
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const style = window.getComputedStyle(a)
        const x = style.overflowX !== 'visible'
        const y = style.overflowY !== 'visible'
        if (x || y) chain.push({ box: a, x, y })
      }
      clipChains.set(el, chain)
      return chain
    }
    const painted = (rect: Box, el: Element): Box | null => {
      let { left, right, top, bottom } = rect
      for (const { box, x, y } of clipChain(el)) {
        const b = box.getBoundingClientRect()
        if (x) {
          left = Math.max(left, b.left)
          right = Math.min(right, b.right)
        }
        if (y) {
          top = Math.max(top, b.top)
          bottom = Math.min(bottom, b.bottom)
        }
        if (left >= right || top >= bottom) return null
      }
      return { left, right, top, bottom }
    }
    const range = document.createRange()
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
    const controlHits = new Map<string, number>()
    const textHits = new Map<string, number>()
    let positions = 0
    let controlPositions = 0
    let textPositions = 0
    let end: { controls: string[]; texts: string[]; graphics: string[] } | null = null

    let at = 0
    while (end === null) {
      window.scrollTo(0, at)
      const b = button.getBoundingClientRect()
      const cx = b.left + b.width / 2
      const cy = b.top + b.height / 2
      const r = b.width / 2 + halo
      const near = (box: Box) =>
        box.right > cx - r && box.left < cx + r && box.bottom > cy - r && box.top < cy + r
      const under = (box: Box | null) => {
        if (!box) return false
        const x = Math.max(box.left, Math.min(cx, box.right))
        const y = Math.max(box.top, Math.min(cy, box.bottom))
        return (x - cx) ** 2 + (y - cy) ** 2 < r * r
      }
      const fingertipFree = (box: Box | null) =>
        box !== null &&
        window.innerWidth <= 768 &&
        Math.max(cx - r - box.left, box.right - cx - r, cy - r - box.top, box.bottom - cy - r) >= 44
      const hitControls: string[] = []
      for (const el of controls) {
        const rect = el.getBoundingClientRect()
        if (rect.width === 0 && rect.height === 0) continue
        if (!near(rect) || !shown(el)) continue
        const box = painted(rect, el)
        if (under(box) && !(at < max && fingertipFree(box))) hitControls.push(label(el))
      }
      const hitTexts: string[] = []
      for (const text of texts) {
        const parent = text.parentElement as Element
        if (!near(parent.getBoundingClientRect()) || !shown(parent)) continue
        range.selectNodeContents(text)
        for (const rect of range.getClientRects()) {
          if (under(painted(rect, parent))) {
            hitTexts.push(`"${text.data.trim().slice(0, 30)}" in ${label(parent)}`)
            break
          }
        }
      }
      positions++
      if (hitControls.length) controlPositions++
      if (hitTexts.length) textPositions++
      for (const hit of hitControls) controlHits.set(hit, (controlHits.get(hit) ?? 0) + 1)
      for (const hit of hitTexts) textHits.set(hit, (textHits.get(hit) ?? 0) + 1)
      if (at === max) {
        const hitGraphics = graphics
          .filter((el) => {
            const rect = el.getBoundingClientRect()
            return near(rect) && shown(el) && under(painted(rect, el))
          })
          .map(label)
        end = { controls: hitControls, texts: hitTexts, graphics: hitGraphics }
      }
      at = Math.min(at + step, max)
    }
    return {
      positions,
      controlPositions,
      textPositions,
      controlHits: [...controlHits.entries()],
      textHits: [...textHits.entries()],
      end: end ?? { controls: [], texts: [], graphics: [] },
    }
  }, step)
}

/** Scroll every box in the page that scrolls sideways to its far end. */
export async function scrollSidewaysToEnd(page: Page): Promise<number> {
  return page.evaluate(() => {
    let boxes = 0
    for (const el of document.querySelectorAll('main *')) {
      const style = window.getComputedStyle(el)
      const scrolls = style.overflowX === 'auto' || style.overflowX === 'scroll'
      if (scrolls && el.scrollWidth > el.clientWidth) {
        el.scrollLeft = el.scrollWidth
        boxes++
      }
    }
    return boxes
  })
}
