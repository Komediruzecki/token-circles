/**
 * Measures what a chart draws, as the browser lays it out, for the label-overlap checks.
 *
 * Every SVG `text` in the chart is a box (a two-line label is one box), a milestone tag is the box
 * of its rounded rectangle, and every dot of 3 px radius or more is a marker. `labelClashes`
 * returns each pair of boxes that intersect and each box that covers a marker, so a spec can
 * assert the list is empty. Sizes are CSS pixels from getBoundingClientRect.
 */
import type { Locator } from '@playwright/test'

export interface ChartMeasure {
  clashes: string[]
  /** The smallest text drawn, in CSS px, after the SVG's own scaling. */
  minFontPx: number
  boxes: number
  /** The drawing's height and the height of the box it sits in. */
  svgHeight: number
  boxHeight: number
}

export async function measureChart(chart: Locator): Promise<ChartMeasure> {
  return chart.evaluate((root) => {
    const svg = root.querySelector('svg[role="img"]') as SVGSVGElement | null
    if (!svg) throw new Error('no chart svg')
    const vb = svg.viewBox.baseVal
    const r = svg.getBoundingClientRect()
    const scale = vb && vb.width ? r.width / vb.width : 1
    const TOL = 0.5
    type Box = { id: string; x: number; y: number; w: number; h: number }
    const boxOf = (el: Element, id: string): Box => {
      const b = el.getBoundingClientRect()
      return { id, x: b.x, y: b.y, w: b.width, h: b.height }
    }
    const boxes: Box[] = []
    let minFont = Infinity
    svg.querySelectorAll('text').forEach((t, i) => {
      const fs = parseFloat(window.getComputedStyle(t).fontSize) * scale
      minFont = Math.min(minFont, fs)
      if (t.closest('[data-chart-label="crossing"]')) return
      boxes.push(boxOf(t, `text${i}:${(t.textContent ?? '').trim()}`))
    })
    svg.querySelectorAll('[data-chart-label="crossing"] rect').forEach((el, i) => {
      boxes.push(boxOf(el, `tag${i}:${(el.parentElement?.textContent ?? '').trim()}`))
    })
    const markers: Box[] = []
    svg.querySelectorAll('circle').forEach((c, i) => {
      // Markers are dots, r 3 to 10. A larger circle is a disc or a ring that text sits inside on
      // purpose (the Accounts core, the Budgets orbit), not a point a label could hide.
      const radius = Number(c.getAttribute('r'))
      if (radius < 3 || radius > 10) return
      const b = c.getBoundingClientRect()
      // The dot itself, without its stroke halo.
      const inset = b.width * 0.15
      markers.push({
        id: `dot${i}`,
        x: b.x + inset,
        y: b.y + inset,
        w: b.width - 2 * inset,
        h: b.height - 2 * inset,
      })
    })
    const hit = (a: Box, b: Box) =>
      a.x < b.x + b.w - TOL &&
      b.x < a.x + a.w - TOL &&
      a.y < b.y + b.h - TOL &&
      b.y < a.y + a.h - TOL
    const clashes: string[] = []
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        if (hit(boxes[i], boxes[j])) clashes.push(`${boxes[i].id} x ${boxes[j].id}`)
      }
      for (const m of markers) if (hit(boxes[i], m)) clashes.push(`${boxes[i].id} covers ${m.id}`)
    }
    const host = svg.closest('[data-test-id]')?.parentElement ?? svg
    return {
      clashes,
      minFontPx: minFont,
      boxes: boxes.length,
      svgHeight: r.height,
      boxHeight: (svg.parentElement?.parentElement ?? host).getBoundingClientRect().height,
    }
  })
}
