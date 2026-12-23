/**
 * What text loses when a phone draws it twice as large (Safari's aA menu scales the text, not the
 * layout): figures cut by an ellipsis or a box, words past the screen's edge outside a box that
 * scrolls, a tab's words out of their pill. Used by larger-text-phone.spec.ts.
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
 * `exempt` holds selectors whose elements are let off, each with its reason beside the call.
 */
export async function textLost(
  page: Page,
  roots: string,
  exempt: string[] = []
): Promise<string[]> {
  return page.evaluate(
    ([rootSelector, waived]) => {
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
          if (!scrolls && right > left && (right > vw + 1 || left < -1)) {
            problems.push(
              `off the screen: ${name(el)} at ${Math.round(left)}..${Math.round(right)} of ${vw}`
            )
          }
        }
        for (const tab of root.querySelectorAll('[role="tab"]')) {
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
    [roots, exempt] as const
  )
}
