/**
 * A share of net pay on a ruler, with the rules of thumb marked on it. Works out where each thing
 * lies: the scale grows with the largest share, and a name goes where it covers no other mark.
 */

import { formatPercent } from '../../../../shared/i18n/format'
import { textWidth } from '../../components/charts/labelLayout'
import { WHAT_IF } from './whatIf.messages'

/** The rules' marks, in percent of net pay. */
export const RULE_AT = 10
export const RULE_FROM = 15
export const RULE_TO = 20

const EDGE = 6
const GAP = 8

export interface Share {
  key: string
  percent: number
  /** What it can be called, the longest first. */
  names: readonly string[]
  /** "7.5%" */
  amount: string
}

export interface Ruler {
  /** The share at its right end. */
  max: number
  ticks: { x: number; label: string; anchor: 'start' | 'middle' | 'end' }[]
  rule: { x: number; from: number; to: number }
  /** The two rules' names, left ends. */
  ruleNames: [number, number]
  marks: { key: string; x: number; name: string; amount: string; textX: number; tall: boolean }[]
}

const widthOf = (words: string): number => textWidth(words, 13)

/** 25, 50, 100, 200, 500, 1,000 and so on. */
function maxFor(percent: number): number {
  if (percent <= 25) return 25
  if (percent <= 50) return 50
  let step = 100
  for (;;) {
    for (const max of [step, step * 2, step * 5]) if (percent <= max) return max
    step *= 10
  }
}

export const ruleNames = () => ['20/4/10', WHAT_IF.rangeRule] as const

export function drawRuler(shares: readonly [Share, Share], width: number): Ruler {
  const max = maxFor(Math.max(0, ...shares.map((share) => share.percent)))
  const at = (percent: number) =>
    EDGE + (Math.min(max, Math.max(0, percent)) / max) * (width - 2 * EDGE)

  const names = ruleNames()
  const first = Math.max(0, at(RULE_AT) - widthOf(names[0]) / 2)
  const second = Math.max(
    first + widthOf(names[0]) + GAP,
    at((RULE_FROM + RULE_TO) / 2) - widthOf(names[1]) / 2
  )

  /** A mark's name, the longest that fits, right of its line or left; null where none does. */
  const nameAt = (share: Share, past: number | null, short: boolean) => {
    const x = at(share.percent)
    for (const name of short ? share.names : share.names.slice(0, 1)) {
      const size = widthOf(`${name} ${share.amount}`)
      for (const textX of [x + GAP, x - GAP - size]) {
        const fits = textX >= 0 && textX + size <= width
        const clear = past === null || past < textX - 3 || past > textX + size + 3
        if (fits && clear) return { key: share.key, x, name, amount: share.amount, textX }
      }
    }
    return null
  }
  /** The taller mark's line passes the lower one's name; the lower line ends under the taller's. */
  const place = (tall: number, short: boolean) => {
    const marks = shares.map((share, index) =>
      nameAt(share, index === tall ? null : at(shares[tall].percent), short)
    )
    return marks.every((mark) => mark !== null)
      ? marks.map((mark, index) => ({ ...mark, tall: index === tall }))
      : null
  }
  // The first is the taller one, unless its line has no way past the other's name. A name is cut
  // short only where neither way has room for both in full.
  const marks = place(0, false) ?? place(1, false) ?? place(0, true) ?? place(1, true) ?? []

  // A scale of thousands of percent keeps the numbers at its two ends. The last one ends on its
  // tick and the one before stands on the middle of its own, so they need one and a half widths.
  const crowded = widthOf(formatPercent(max)) * 1.5 + GAP > at(max / 5) - at(0)
  return {
    max,
    ticks: [0, 1, 2, 3, 4, 5].map((step) => ({
      x: at((max / 5) * step),
      label: crowded && step > 0 && step < 5 ? '' : formatPercent((max / 5) * step),
      anchor: step === 0 ? 'start' : step === 5 ? 'end' : 'middle',
    })),
    rule: { x: at(RULE_AT), from: at(RULE_FROM), to: at(RULE_TO) },
    ruleNames: [first, second],
    marks,
  }
}
