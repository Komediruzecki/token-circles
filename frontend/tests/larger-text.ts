/**
 * What text loses when a phone draws it twice as large (Safari's aA menu scales the text, not the
 * layout): figures cut by an ellipsis or a box, words past the screen's edge outside a box that
 * scrolls, a tab's words out of their pill (textLost), words with something else drawn over them
 * (wordsCovered). Used by larger-text-phone.spec.ts.
 */
import type { Page } from '@playwright/test'

/** The text at `percent` of its size, the way Safari's aA menu sets it, on every page this context opens. */
export async function setTextSize(page: Page, percent: number): Promise<void> {
  await page.addInitScript((size) => {
    const put = () => {
      const style = document.createElement('style')
      style.textContent = `html,body{-webkit-text-size-adjust:${size}% !important;text-size-adjust:${size}% !important}`
      document.documentElement.append(style)
    }
    if (document.documentElement) put()
    else document.addEventListener('DOMContentLoaded', put)
  }, percent)
}

/**
 * Everything lost under the elements `roots` matches, one line each, or an empty list.
 * `exempt` holds selectors whose elements are let off, each with its reason beside the call. With
 * `figuresOnly` only a figure counts: names and sentences may end in an ellipsis or at their box.
 */
export async function textLost(
  page: Page,
  roots: string,
  exempt: string[] = [],
  figuresOnly = false
): Promise<string[]> {
  return page.evaluate(
    ([rootSelector, waived, onlyFigures]) => {
      const vw = document.documentElement.clientWidth
      const problems: string[] = []
      const shown = (el: Element) => {
        const box = el.getBoundingClientRect()
        return (
          box.width > 1 &&
          box.height > 1 &&
          el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        )
      }
      const name = (el: Element) =>
        `<${el.tagName.toLowerCase()}> "${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 32)}"`
      // A figure: an amount, a share, a count. Names and sentences may end in an ellipsis; these may not.
      const FIGURES = [
        /[€$£]\s?\d/,
        /\d\s?[€$£%]/,
        /\d[\d,.]*\s?(x|mo|yrs?)\b/,
        /^\s*[+\-−]?\d[\d,.]*\s*$/,
      ]
      const hides = (o: string) => o === 'hidden' || o === 'clip'
      const textRects = (el: Element) => {
        const rects: DOMRect[] = []
        for (const node of el.childNodes) {
          if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          rects.push(...[...range.getClientRects()].filter((r) => r.width > 0.5))
        }
        return rects
      }
      for (const root of document.querySelectorAll(rootSelector)) {
        for (const el of root.querySelectorAll('*')) {
          if (el.closest('svg') || !shown(el)) continue
          if (waived.some((selector) => el.closest(selector))) continue
          const rects = textRects(el)
          if (!rects.length) continue
          const style = window.getComputedStyle(el)
          const figure = FIGURES.some((shape) => shape.test(el.textContent ?? ''))
          if (figure && hides(style.overflowX) && el.scrollWidth > el.clientWidth + 1) {
            problems.push(
              `figure cut: ${name(el)} needs ${el.scrollWidth} px, has ${el.clientWidth}`
            )
          }
          // The words as drawn, after every box that clips them. A box that scrolls sideways
          // keeps them; the page's own frame is the screen's edge.
          let left = Math.min(...rects.map((r) => r.left))
          let right = Math.max(...rects.map((r) => r.right))
          let scrolls = false
          for (
            let box: Element | null = el;
            box && box !== document.documentElement;
            box = box.parentElement
          ) {
            const overflow = window.getComputedStyle(box).overflowX
            if (overflow === 'auto' || overflow === 'scroll') {
              scrolls = true
              break
            }
            if (!hides(overflow)) continue
            const edge = box.getBoundingClientRect()
            if (edge.left <= 1 && edge.right >= vw - 1) continue
            if (
              box !== el &&
              (figure || !onlyFigures) &&
              style.textOverflow !== 'ellipsis' &&
              (right > edge.right + 1 || left < edge.left - 1)
            ) {
              problems.push(
                `cut by its box: ${name(el)} runs ${Math.round(left)}..${Math.round(right)}, box ${Math.round(edge.left)}..${Math.round(edge.right)}`
              )
            }
            left = Math.max(left, edge.left)
            right = Math.min(right, edge.right)
          }
          if (
            (figure || !onlyFigures) &&
            !scrolls &&
            right > left &&
            (right > vw + 1 || left < -1)
          ) {
            problems.push(
              `off the screen: ${name(el)} at ${Math.round(left)}..${Math.round(right)} of ${vw}`
            )
          }
        }
        for (const tab of onlyFigures ? [] : root.querySelectorAll('[role="tab"]')) {
          if (!shown(tab)) continue
          const pill = tab.getBoundingClientRect()
          const words = [tab, ...tab.querySelectorAll('*')].flatMap(textRects)
          const out = words.find(
            (r) =>
              r.top < pill.top - 1 ||
              r.bottom > pill.bottom + 1 ||
              r.left < pill.left - 1 ||
              r.right > pill.right + 1
          )
          if (out) {
            problems.push(
              `tab words out of the pill: ${name(tab)} words ${Math.round(out.top)}..${Math.round(out.bottom)}, pill ${Math.round(pill.top)}..${Math.round(pill.bottom)}`
            )
          }
        }
      }
      return [...new Set(problems)]
    },
    [roots, exempt, figuresOnly] as const
  )
}

/**
 * Words under `root` that something else is drawn over: a button, a bar, another line of words. One
 * line each, or an empty list. What floats over the page on purpose (fixed or sticky) is taken away
 * while it looks, and the same words drawn twice are let off (the Dashboard's lit tab).
 */
export async function wordsCovered(page: Page, root: string): Promise<string[]> {
  return page.evaluate((rootSelector) => {
    const covered = new Set<string>()
    const main = document.querySelector(rootSelector)
    if (!main) return [`no ${rootSelector}`]
    // Every element answers elementsFromPoint, the ones a press goes through too.
    const all = document.createElement('style')
    all.textContent =
      '*,*::before,*::after{pointer-events:auto !important}[data-over-the-page]{visibility:hidden !important}'
    document.documentElement.append(all)
    for (const el of document.querySelectorAll('body *')) {
      if (['fixed', 'sticky'].includes(window.getComputedStyle(el).position)) {
        el.setAttribute('data-over-the-page', '')
      }
    }
    const words = (el: Element) => (el.textContent ?? '').trim().replace(/\s+/g, ' ')
    const holds = (box: DOMRect, x: number, y: number) =>
      x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
    const seen = (alpha: string | undefined) => alpha === undefined || Number(alpha) > 0.15
    /** Whether `el` draws something of its own at this point. */
    const draws = (el: Element, x: number, y: number) => {
      const style = window.getComputedStyle(el)
      if (Number(style.opacity) < 0.05) return false
      if (/^(img|canvas|video)$/i.test(el.tagName)) return true
      if (el.closest('svg')) {
        return el.tagName !== 'svg' && (style.fill !== 'none' || style.stroke !== 'none')
      }
      const color = style.backgroundColor
      if (color !== 'transparent' && seen(/rgba\(([^)]+)\)/.exec(color)?.[1].split(',')[3])) {
        return true
      }
      if (style.backgroundImage !== 'none') return true
      return [...el.childNodes].some((node) => {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) return false
        const range = document.createRange()
        range.selectNodeContents(node)
        return [...range.getClientRects()].some((rect) => holds(rect, x, y))
      })
    }
    /** Out of view in a box that clips or scrolls: not covered, only elsewhere. */
    const clipped = (el: Element, x: number, y: number) => {
      for (let box: Element | null = el; box; box = box.parentElement) {
        const { overflowX, overflowY } = window.getComputedStyle(box)
        if (overflowX === 'visible' && overflowY === 'visible') continue
        if (!holds(box.getBoundingClientRect(), x, y)) return true
      }
      return false
    }
    const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
    while (texts.nextNode()) {
      const el = texts.currentNode.parentElement
      if (!el || !words(el) || el.closest('svg')) continue
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      const range = document.createRange()
      range.selectNodeContents(texts.currentNode)
      const lines = range.getClientRects().length
      for (let i = 0; i < lines; i++) {
        window.scrollBy(0, range.getClientRects()[i].top - window.innerHeight / 2)
        const line = range.getClientRects()[i]
        if (line.width < 3 || line.height < 3) continue
        for (const part of [0.08, 0.35, 0.65, 0.92]) {
          const x = line.left + line.width * part
          const y = line.top + line.height / 2
          const above = document.elementsFromPoint(x, y)
          const own = above.findIndex((t) => t === el || el.contains(t) || t.contains(el))
          const over = above.slice(0, Math.max(own, 0)).find((t) => draws(t, x, y))
          if (!over || words(over) === words(el) || clipped(el, x, y)) continue
          covered.add(`"${words(el).slice(0, 32)}" under "${words(over).slice(0, 32)}"`)
          break
        }
      }
    }
    for (const el of document.querySelectorAll('[data-over-the-page]')) {
      el.removeAttribute('data-over-the-page')
    }
    all.remove()
    window.scrollTo(0, 0)
    return [...covered]
  }, root)
}
