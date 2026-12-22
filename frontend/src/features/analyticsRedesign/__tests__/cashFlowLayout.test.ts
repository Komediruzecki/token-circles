/**
 * The cash flow drawing's geometry (cashFlowLayout.ts). Its height follows what it holds, so no
 * label or amount is cut: the old drawing was 264 high whatever it held, and with three sources,
 * one of them large, the last bar ended at 273.
 */
import { describe, expect, it } from 'vitest'
import { cashFlowReply, cashFlowSides } from '../../../../../shared/cashFlow'
import { textWidth } from '../../../components/charts'
import { cashFlowLayout, fitLabel, FLOW_LABEL_FONT, FLOW_MIN_WIDTH } from '../cashFlowLayout'
import type { CashFlowGroup } from '../../../../../shared/cashFlow'
import type { CashFlowLayout } from '../cashFlowLayout'

const money = (cents: number) => `€${(cents / 100).toFixed(2)}`

function layoutOf(groups: CashFlowGroup[], width = 1000, open = false): CashFlowLayout {
  const sides = cashFlowSides(cashFlowReply(groups), { openLeft: open, openRight: open })
  return cashFlowLayout(sides, { width, money, middleLabel: 'Income €0.00' })
}

const income = (name: string, euros: number): CashFlowGroup => ({
  type: 'income',
  name,
  cents: Math.round(euros * 100),
})
const spend = (name: string | null, euros: number): CashFlowGroup => ({
  type: 'expense',
  name,
  cents: Math.round(euros * 100),
})

/** Every label's box: its two lines, from the top of the name to the bottom of the amount. */
function labelBoxes(l: CashFlowLayout) {
  return l.nodes.map((n) => {
    const w = Math.max(
      textWidth(n.label, FLOW_LABEL_FONT, 500),
      textWidth(n.amountText, FLOW_LABEL_FONT, 600)
    )
    const x0 = n.anchor === 'end' ? n.labelX - w : n.labelX
    return {
      side: n.side,
      name: n.label,
      x0,
      x1: x0 + w,
      y0: n.nameY - FLOW_LABEL_FONT,
      y1: n.amountY + 4,
    }
  })
}

/** Nothing outside the drawing, and no two labels of one side on top of each other. */
function expectReadable(l: CashFlowLayout) {
  const boxes = labelBoxes(l)
  for (const b of boxes) {
    expect(b.y0, `${b.name} top`).toBeGreaterThanOrEqual(0)
    expect(b.y1, `${b.name} bottom`).toBeLessThanOrEqual(l.H)
    expect(b.x0, `${b.name} left`).toBeGreaterThanOrEqual(0)
    expect(b.x1, `${b.name} right`).toBeLessThanOrEqual(l.W)
  }
  for (const side of ['left', 'right'] as const) {
    const s = boxes.filter((b) => b.side === side).sort((a, b) => a.y0 - b.y0)
    for (let i = 1; i < s.length; i++) {
      expect(s[i]!.y0, `${s[i]!.name} below ${s[i - 1]!.name}`).toBeGreaterThanOrEqual(s[i - 1]!.y1)
    }
  }
  for (const n of l.nodes) {
    expect(n.y + n.h, `${n.label} bar`).toBeLessThanOrEqual(l.H)
    expect(n.y).toBeGreaterThanOrEqual(0)
  }
  expect(l.midY + l.midH).toBeLessThanOrEqual(l.H)
  expect(l.midLabelY - FLOW_LABEL_FONT).toBeGreaterThanOrEqual(0)
}

describe('cashFlowLayout', () => {
  it('three sources, one of them large: every bar and label inside the drawing', () => {
    const l = layoutOf([
      income('Salary', 9000),
      income('Side job', 400),
      income('Interest', 350),
      spend('Rent', 3000),
      spend('Food', 900),
    ])
    expectReadable(l)
  })

  it('one source, and twenty folded, and twenty open', () => {
    expectReadable(layoutOf([income('Salary', 2000), spend('Rent', 1500)]))
    const twenty = Array.from({ length: 20 }, (_, i) => income(`Source ${i + 1}`, 100 + i))
    const folded = layoutOf([...twenty, spend('Rent', 1500)])
    expectReadable(folded)
    const open = layoutOf([...twenty, spend('Rent', 1500)], 1000, true)
    expectReadable(open)
    // Open, it is taller: the height follows what it holds.
    expect(open.H).toBeGreaterThan(folded.H)
    expect(open.nodes.filter((n) => n.side === 'left')).toHaveLength(20)
  })

  it('overspent, with no income: From savings alone on the left, its bar the full height', () => {
    const l = layoutOf([spend('Rent', 900), spend('Food', 100)])
    expectReadable(l)
    const left = l.nodes.filter((n) => n.side === 'left')
    expect(left.map((n) => n.item.kind)).toEqual(['savings'])
    expect(left[0]!.h).toBeCloseTo(l.midH, 5)
  })

  it('bars are in proportion to their amounts, and the ribbons fill the middle bar', () => {
    const l = layoutOf([income('Salary', 3000), income('Side job', 1000), spend('Rent', 2000)])
    const [salary, side] = l.nodes.filter((n) => n.side === 'left')
    expect(salary!.h / side!.h).toBeCloseTo(3, 5)
    for (const side of ['left', 'right'] as const) {
      const sum = l.nodes.filter((n) => n.side === side).reduce((t, n) => t + n.midH, 0)
      expect(sum).toBeCloseTo(l.midH, 5)
    }
  })

  it('cuts a long name to fit its column, and keeps the whole name for its title', () => {
    const long = 'A category with a very long name that someone typed in full'
    const l = layoutOf([income('Salary', 2000), spend(long, 1000)], FLOW_MIN_WIDTH)
    expectReadable(l)
    const node = l.nodes.find((n) => n.item.name === long)!
    expect(node.label.endsWith('…')).toBe(true)
    expect(node.label.length).toBeLessThan(long.length)
  })

  it('lays out nothing without NaN', () => {
    const l = layoutOf([])
    expect(l.nodes).toEqual([])
    expect(Number.isFinite(l.H) && Number.isFinite(l.midY)).toBe(true)
  })

  it('draws 12 px text, the floor at 390 px and up', () => {
    expect(FLOW_LABEL_FONT).toBeGreaterThanOrEqual(12)
  })
})

describe('fitLabel', () => {
  it('keeps a name that fits, and cuts one that does not', () => {
    expect(fitLabel('Rent', 100)).toBe('Rent')
    const cut = fitLabel('Groceries and household things', 60)
    expect(cut.endsWith('…')).toBe(true)
    expect(textWidth(cut, FLOW_LABEL_FONT, 500)).toBeLessThanOrEqual(60)
  })
})
