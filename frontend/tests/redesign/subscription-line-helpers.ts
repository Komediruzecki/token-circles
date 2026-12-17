/**
 * Shared by the Dashboard's bills and subscriptions line specs: the day a charge falls due, and
 * the measure that finds two boxes on the line drawn over each other.
 */
import type { Locator } from '@playwright/test'

/** The day `days` from today on this machine's calendar, YYYY-MM-DD. */
export function dayAhead(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`
}

/**
 * Pairs of visible callout texts, nodes and dates on the line whose boxes intersect. Boxes are
 * read in page coordinates, so a line scrolled sideways is measured as it is laid out: everything
 * on it moves together.
 */
export async function lineClashes(line: Locator): Promise<{ count: number; clashes: string[] }> {
  return line.evaluate((root) => {
    // Each callout line, each node and each date under the line.
    const parts = [
      ...root.querySelectorAll('[data-line-label] span, [data-line-tick], button'),
    ].filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
    const boxes = parts.map((el) => {
      const r = el.getBoundingClientRect()
      return { text: (el.textContent ?? '').trim(), x: r.x, y: r.y, w: r.width, h: r.height }
    })
    const clashes: string[] = []
    const tol = 0.5
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!
        const b = boxes[j]!
        if (
          a.x < b.x + b.w - tol &&
          b.x < a.x + a.w - tol &&
          a.y < b.y + b.h - tol &&
          b.y < a.y + a.h - tol
        ) {
          clashes.push(`"${a.text}" x "${b.text}"`)
        }
      }
    }
    return { count: boxes.length, clashes }
  })
}
