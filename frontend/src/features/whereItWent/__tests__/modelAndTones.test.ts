import { describe, expect, it } from 'vitest'
import { gridTouches, largestRemainder, snakeCell } from '../allocate'
import { buildRedditComment, cardCopy, keptDayLabel } from '../copy'
import { groupMoney, incomeMoney, layoutCard } from '../model'
import { cardInputFromPreset } from '../presets'
import { pickTones } from '../tones'
import type { RealPeriod } from '../model'

function makeRealPeriod(overrides?: Partial<RealPeriod>): RealPeriod {
  return {
    month: '2026-07',
    year: 2026,
    months: 12,
    rangeLabel: '2026',
    monthCounts: { entries: 12, transfersLeftOut: 0, estimated: 0 },
    yearCounts: { entries: 100, transfersLeftOut: 0, estimated: 0 },
    bothCounts: { entries: 100, transfersLeftOut: 0, estimated: 0 },
    ...overrides,
  }
}

describe('allocate and snake layout', () => {
  it('allocates exact preset counts and preserves tie order', () => {
    const bal = layoutCard(cardInputFromPreset('balanced'), 'month')
    expect(bal.rows.map((r) => r.tokens)).toEqual([29, 14, 9, 7, 6])
    expect(bal.keptTokens).toBe(35)
    expect(bal.spentTokens).toBe(65)

    const tight = layoutCard(cardInputFromPreset('tight'), 'month')
    expect(tight.rows.map((r) => r.tokens)).toEqual([35, 16, 12, 9, 8, 7, 4])
    expect(tight.keptTokens).toBe(9)
    expect(tight.spentTokens).toBe(91)

    const over = layoutCard(cardInputFromPreset('overspent'), 'month')
    expect(over.rows.map((r) => r.tokens)).toEqual([40, 16, 14, 11, 11, 9, 4])
    expect(over.spentTokens).toBe(105)
    expect(over.overflow).toHaveLength(5)
    expect(over.overflowMore).toBe(0)

    // Ties go to the earlier group.
    expect(largestRemainder([1, 1, 1], 100)).toEqual([34, 33, 33])
  })

  it('places boustrophedon snake corners cleanly', () => {
    expect(snakeCell(0)).toEqual({ row: 0, col: 0 })
    expect(snakeCell(9)).toEqual({ row: 0, col: 9 })
    expect(snakeCell(10)).toEqual({ row: 1, col: 9 })
    expect(snakeCell(19)).toEqual({ row: 1, col: 0 })
    expect(snakeCell(99)).toEqual({ row: 9, col: 0 })
  })
})

describe('planar tone solver', () => {
  it('uses the fourth spare tone only when three cannot avoid a clash', () => {
    const input = cardInputFromPreset('blank')
    input.income.typed = { cents: 100_000, per: 'month' }
    const amounts: Record<string, number> = {
      housing: 33_000,
      food: 5_000,
      transport: 5_000,
      bills: 5_000,
    }
    for (const g of input.groups) {
      if (amounts[g.key]) g.typed = { cents: amounts[g.key]!, per: 'month' }
    }
    const layout = layoutCard(input, 'month')
    const touches = gridTouches(layout.cells, layout.rows.length)
    for (let i = 0; i < layout.rows.length; i++) {
      for (const j of touches[i]!) {
        expect(layout.rows[i]!.tone).not.toBe(layout.rows[j]!.tone)
      }
    }
  })

  it('assigns zero clashing neighbours across 20,000 seeded random splits', () => {
    let seed = 0x5f3759df
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 0x100000000
    }

    for (let trial = 0; trial < 20_000; trial++) {
      const n = 2 + Math.floor(nextRand() * 8) // 2..9 groups
      const raw: number[] = []
      for (let k = 0; k < n; k++) raw.push(1 + Math.floor(nextRand() * 100))
      const counts = largestRemainder(raw, 100)
      const cells: Array<{ col: number; row: number; rowIndex: number }> = []
      for (let rIdx = 0; rIdx < n; rIdx++) {
        for (let c = 0; c < counts[rIdx]!; c++) {
          const pos = snakeCell(cells.length)
          cells.push({ col: pos.col, row: pos.row, rowIndex: rIdx })
        }
      }
      const touches = gridTouches(cells, n)
      const tones = pickTones(touches)
      for (let i = 0; i < n; i++) {
        for (const j of touches[i]!) {
          expect(tones[i]).not.toBe(tones[j])
        }
      }
    }
  })
})

describe('layoutCard edge cases', () => {
  it('handles copper overflow at 101, 110, and 111 (+2 badge)', () => {
    const makeOver = (spentCents: number) => {
      const inp = cardInputFromPreset('blank')
      inp.income.typed = { cents: 100_000, per: 'month' }
      inp.groups[0]!.typed = { cents: spentCents, per: 'month' }
      return layoutCard(inp, 'month')
    }

    const at101 = makeOver(101_000)
    expect(at101.spentTokens).toBe(101)
    expect(at101.overflow).toHaveLength(1)
    expect(at101.overflow[0]).toMatchObject({ col: 10, row: 9, kind: 'short' })
    expect(at101.overflowMore).toBe(0)

    const at110 = makeOver(110_000)
    expect(at110.overflow).toHaveLength(10)
    expect(at110.overflowMore).toBe(0)

    const at111 = makeOver(111_000)
    expect(at111.overflow).toHaveLength(9)
    expect(at111.overflowMore).toBe(2)
  })

  it('handles small shortfall where T rounds to 100 with zero copper', () => {
    const inp = cardInputFromPreset('blank')
    inp.income.typed = { cents: 400_000, per: 'month' }
    inp.groups[0]!.typed = { cents: 401_200, per: 'month' } // 100.3% -> rounds to 100
    const l = layoutCard(inp, 'month')
    expect(l.spentTokens).toBe(100)
    expect(l.overflow).toHaveLength(0)
    expect(l.kept.month).toBe(-1200)
    const copy = cardCopy(inp, l)
    expect(copy.rightHeadline).toBe('100 of 100 spent')
    expect(copy.rightSub).toContain('short')
  })

  it('folds groups under 1% into Other and handles no-income spending scale', () => {
    const inp = cardInputFromPreset('blank')
    inp.income.typed = { cents: 1_000_000, per: 'month' }
    inp.groups[0]!.typed = { cents: 500_000, per: 'month' } // Housing 50%
    inp.groups[4]!.typed = { cents: 4_000, per: 'month' } // Health 0.4% -> folded into Other
    const l = layoutCard(inp, 'month')
    expect(l.rows.map((r) => r.key)).toEqual(['housing', 'other'])

    const noInc = cardInputFromPreset('blank')
    noInc.groups[0]!.typed = { cents: 150_000, per: 'month' }
    noInc.groups[1]!.typed = { cents: 50_000, per: 'month' }
    const lNoInc = layoutCard(noInc, 'month')
    expect(lNoInc.scale).toBe('spending')
    expect(lNoInc.keptTokens).toBe(0)
    expect(cardCopy(noInc, lNoInc).rightHeadline).toBe('75 of 100 on Housing')
  })
})

describe('copy, Shares only privacy, and Kept Day', () => {
  it('computes Kept Day accurately for Balanced and Tight presets using yearly totals', () => {
    const balInp = cardInputFromPreset('balanced')
    balInp.realPeriod = makeRealPeriod()
    const bal = layoutCard(balInp, 'month')
    expect(keptDayLabel(balInp, bal)).toBe('28 Aug')

    const tightInp = cardInputFromPreset('tight')
    tightInp.realPeriod = makeRealPeriod()
    const tight = layoutCard(tightInp, 'month')
    expect(keptDayLabel(tightInp, tight)).toBe('1 Dec')

    // Partial real year must return null instead of extrapolating a full year.
    const partialInp = cardInputFromPreset('balanced')
    partialInp.realPeriod = makeRealPeriod({ months: 11, rangeLabel: 'Jan to Nov 2026' })
    expect(keptDayLabel(partialInp, layoutCard(partialInp, 'month'))).toBeNull()

    // Full real year uses yearly income/spending even if the single lead month was overspent.
    const mixedInp = cardInputFromPreset('blank')
    mixedInp.realPeriod = makeRealPeriod({
      month: '2025-07',
      year: 2025,
      months: 12,
      rangeLabel: '2025',
    })
    mixedInp.income = { typed: null, real: { month: 300_000, year: 4_800_000 } }
    mixedInp.groups[0]!.real = { month: 350_000, year: 2_400_000 }
    const mixedLayout = layoutCard(mixedInp, 'month')
    expect(keptDayLabel(mixedInp, mixedLayout)).toBe('3 Jul')
  })

  it('preserves real amounts when adding small split lines or toggling cadence', () => {
    const inp = cardInputFromPreset('blank')
    inp.realPeriod = makeRealPeriod()
    inp.income = { typed: { cents: null, per: 'year' }, real: { month: 460_000, year: 5_520_000 } }
    expect(incomeMoney(inp)).toEqual({ month: 460_000, year: 5_520_000 })

    const housing = inp.groups[0]!
    housing.real = { month: 135_000, year: 1_620_000 }
    housing.typed = { cents: null, per: 'year' }
    // €50 split line must NOT drop €1,350 entry-filled Housing to €50.
    housing.items[0]!.typed = { cents: 5_000, per: 'month' }
    expect(groupMoney(housing, 12)).toEqual({ month: 135_000, year: 1_620_000 })

    // Split line exceeding real total lifts Housing cleanly.
    housing.items[0]!.typed = { cents: 200_000, per: 'month' }
    expect(groupMoney(housing, 12)).toEqual({ month: 200_000, year: 2_400_000 })
  })

  it('words mixed-sign combined periods accurately, adds "in" only for full years, and omits zero-month rows in Month mode', () => {
    const inp = cardInputFromPreset('blank')
    inp.period = 'both'
    inp.realPeriod = makeRealPeriod({
      month: '2026-07',
      year: 2026,
      months: 11,
      rangeLabel: 'Jan to Nov 2026',
    })
    inp.income = { typed: null, real: { month: 400_000, year: 5_000_000 } }
    inp.groups[0]!.real = { month: 424_000, year: 4_300_000 } // -240 in July, +5,000 total with group[1] in year
    inp.groups[1]!.real = { month: 0, year: 200_000 } // zero in July, positive in year

    const bothCopy = cardCopy(inp, layoutCard(inp, 'month'))
    expect(bothCopy.rightSub).toBe('€240 short in July, €5,000 kept Jan to Nov 2026')
    expect(bothCopy.leftSub).toBe('€4,000 in July, €50,000 Jan to Nov 2026')
    expect(bothCopy.leftSub).not.toContain('in Jan to Nov')

    // Full year adds "in" ("in 2025").
    const fullYrInp = {
      ...inp,
      period: 'year' as const,
      realPeriod: makeRealPeriod({ month: '2025-07', year: 2025, months: 12, rangeLabel: '2025' }),
    }
    const fullYrCopy = cardCopy(fullYrInp, layoutCard(fullYrInp, 'year'))
    expect(fullYrCopy.leftSub).toBe('€50,000 in 2025')
    expect(fullYrCopy.footerLeft).toContain('in 2025')

    // Month mode must NOT create an "Other €0" row from year-only groups.
    const monthOnly = layoutCard({ ...inp, period: 'month' }, 'month')
    expect(monthOnly.rows.some((r) => r.key === 'other')).toBe(false)
    expect(monthOnly.rows.every((r) => r.money.month > 0)).toBe(true)
  })

  it('credits example cards as example numbers rather than the visitor’s own numbers', () => {
    const inp = cardInputFromPreset('balanced')
    const l = layoutCard(inp, 'month')
    expect(buildRedditComment(inp, l, true)).toContain('Source: example numbers.')
    expect(buildRedditComment(inp, l, false)).toContain('Source: my own numbers.')
  })

  it('leaks zero currency amounts anywhere in Shares only mode, comment included', () => {
    const inp = cardInputFromPreset('balanced')
    inp.display = 'shares'
    const l = layoutCard(inp, 'month')
    const copy = cardCopy(inp, l)
    const comment = buildRedditComment(inp, l, false)
    const joined = `${copy.leftHeadline} ${copy.leftSub} ${copy.rightHeadline} ${copy.rightSub} ${copy.footerLeft} ${comment}`
    expect(joined).not.toContain('€')
    expect(joined).not.toContain('4,600')
    expect(joined).not.toContain('1,590')
    expect(copy.footerLeft).toBe('1 token = 1% of my income')
  })
})
