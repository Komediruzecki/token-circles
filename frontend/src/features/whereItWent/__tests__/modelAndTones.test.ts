import { describe, expect, it } from 'vitest'
import { largestRemainder, snakeCell } from '../allocate'
import { buildRedditComment, cardCopy, keptDayLabel, phoneCopy, shortGroupLabel } from '../copy'
import { createCardStore } from '../createCard'
import { groupMoney, incomeMoney, layoutCard } from '../model'
import { cardInputFromPreset } from '../presets'
import { TONE_OF_GROUP } from '../tones'
import type { GroupKey, RealPeriod } from '../model'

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

describe('fixed Patina metal alloys and first-coin icons', () => {
  it('assigns distinct metals and exactly one start coin per row across 20,000 random splits', () => {
    let seed = 0x5f3759df
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 0x100000000
    }

    const keys: GroupKey[] = [
      'housing',
      'food',
      'lifestyle',
      'transport',
      'bills',
      'loans',
      'health',
      'family',
      'other',
    ]

    for (let trial = 0; trial < 20_000; trial++) {
      const n = 2 + Math.floor(nextRand() * 8) // 2..9 groups
      const inp = cardInputFromPreset('blank')
      const inc = 200_000 + Math.floor(nextRand() * 300_000)
      inp.income.typed = { cents: inc, per: 'month' }
      for (let k = 0; k < n; k++) {
        const key = keys[k]!
        const g = inp.groups.find((entry) => entry.key === key)!
        // Give each group at least 2% of income so none get folded unless randomised
        g.typed = { cents: Math.round(inc * (0.02 + nextRand() * 0.25)), per: 'month' }
      }
      const layout = layoutCard(inp, 'month')

      // All row metals must be distinct
      const tones = layout.rows.map((r) => r.tone)
      expect(new Set(tones).size).toBe(tones.length)

      // Every row with visible coins has exactly one start cell across tray + overflow
      const allCells = [...layout.cells, ...layout.overflow]
      const startCounts = new Array<number>(layout.rows.length).fill(0)
      for (const cell of allCells) {
        if (cell.start) {
          expect(cell.rowIndex).toBeGreaterThanOrEqual(0)
          startCounts[cell.rowIndex] = (startCounts[cell.rowIndex] ?? 0) + 1
        }
      }
      for (let i = 0; i < layout.rows.length; i++) {
        const row = layout.rows[i]!
        if (row.tokens > 0 && layout.overflowMore === 0) {
          expect(startCounts[i]).toBe(1)
        } else {
          expect(startCounts[i]).toBeLessThanOrEqual(1)
        }
      }
    }
  })

  it('keeps the exact same metal per group across every preset and period, and starts Health past 100 in Overspent', () => {
    for (const preset of ['balanced', 'tight', 'overspent'] as const) {
      for (const period of ['month', 'year', 'both'] as const) {
        const inp = cardInputFromPreset(preset, { period })
        const layout = layoutCard(inp, period === 'year' ? 'year' : 'month')
        for (const row of layout.rows) {
          expect(row.tone).toBe(TONE_OF_GROUP[row.key as GroupKey])
        }
      }
    }

    const bal = layoutCard(cardInputFromPreset('balanced'), 'month')
    expect(bal.cells.filter((c) => c.start)).toHaveLength(5)
    expect(bal.overflow.filter((c) => c.start)).toHaveLength(0)

    const over = layoutCard(cardInputFromPreset('overspent'), 'month')
    const health = over.rows.find((r) => r.key === 'health')!
    expect(health.tokens).toBe(4)
    expect(health.inTray).toBe(0)
    expect(over.cells.filter((c) => c.start)).toHaveLength(6)
    expect(over.overflow.filter((c) => c.start)).toHaveLength(1)
    expect(over.overflow[1]?.start).toBe(true)
    expect(over.rows[over.overflow[1]!.rowIndex]?.key).toBe('health')
  })

  it('keeps current theme, period, and display when switching presets', () => {
    sessionStorage.clear()
    const store = createCardStore({ period: 'month' })
    store.setTheme('light')
    store.setDisplay('shares')
    store.setPeriod('year')

    store.applyPreset('tight')
    expect(store.input().theme).toBe('light')
    expect(store.input().period).toBe('year')
    expect(store.input().display).toBe('shares')

    store.applyPreset('overspent')
    expect(store.input().theme).toBe('light')
    expect(store.input().period).toBe('year')
    expect(store.input().display).toBe('shares')

    store.setTheme('dark')
    store.applyPreset('tight')
    expect(store.input().theme).toBe('dark')
  })
})

describe('layoutCard edge cases', () => {
  it('handles cuprite overflow at 101, 110, and 111 (+2 text)', () => {
    const makeOver = (spentCents: number) => {
      const inp = cardInputFromPreset('blank')
      inp.income.typed = { cents: 100_000, per: 'month' }
      inp.groups[0]!.typed = { cents: spentCents, per: 'month' }
      return layoutCard(inp, 'month')
    }

    const at101 = makeOver(101_000)
    expect(at101.spentTokens).toBe(101)
    expect(at101.overflow).toHaveLength(1)
    expect(at101.overflow[0]).toMatchObject({ col: 10, row: 9, kind: 'short', start: false })
    expect(at101.overflowMore).toBe(0)

    const at110 = makeOver(110_000)
    expect(at110.overflow).toHaveLength(10)
    expect(at110.overflowMore).toBe(0)

    const at111 = makeOver(111_000)
    expect(at111.overflow).toHaveLength(9)
    expect(at111.overflowMore).toBe(2)
  })

  it('handles small shortfall where T rounds to 100 with zero overflow', () => {
    const inp = cardInputFromPreset('blank')
    inp.income.typed = { cents: 400_000, per: 'month' }
    inp.groups[0]!.typed = { cents: 401_200, per: 'month' }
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
    inp.groups[0]!.typed = { cents: 500_000, per: 'month' }
    inp.groups[4]!.typed = { cents: 4_000, per: 'month' }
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

describe('copy, phoneCopy, Shares only privacy, and Kept Day', () => {
  it('generates exact phoneCopy lines across all states and shortens "&" labels', () => {
    expect(shortGroupLabel('Bills & Subs')).toBe('Bills')
    expect(shortGroupLabel('Family & Giving')).toBe('Family')
    expect(shortGroupLabel('Loans & Taxes')).toBe('Loans')
    expect(shortGroupLabel('Housing')).toBe('Housing')

    const balMonth = cardInputFromPreset('balanced', { period: 'month' })
    const balLayout = layoutCard(balMonth, 'month')
    expect(phoneCopy(balMonth, balLayout, false)).toEqual({
      claim: '35 still standing',
      sub: '€1,590 of €4,600 a month',
      tone: 'kept',
    })
    expect(phoneCopy(balMonth, balLayout, true).sub).toBe('Example: €1,590 of €4,600 a month')

    const balBoth = cardInputFromPreset('balanced', { period: 'both' })
    expect(phoneCopy(balBoth, layoutCard(balBoth, 'month'), false).sub).toBe(
      '€1,590 of €4,600 a month, €19,080 of €55,200 a year'
    )

    const balShares = cardInputFromPreset('balanced', { period: 'month', display: 'shares' })
    expect(phoneCopy(balShares, layoutCard(balShares, 'month'), false)).toEqual({
      claim: '35 still standing',
      sub: 'One month in 100 tokens',
      tone: 'kept',
    })

    const overMonth = cardInputFromPreset('overspent', { period: 'month' })
    expect(phoneCopy(overMonth, layoutCard(overMonth, 'month'), false)).toEqual({
      claim: '105 of 100 spent',
      sub: '€240 short of €4,800 a month',
      tone: 'short',
    })

    const blankInp = cardInputFromPreset('blank', { period: 'month' })
    expect(phoneCopy(blankInp, layoutCard(blankInp, 'month'), false)).toEqual({
      claim: '100 blank coins',
      sub: 'Each one is 1% of your income',
      tone: 'neutral',
    })
  })

  it('computes Kept Day accurately for Balanced and Tight presets using yearly totals', () => {
    const balInp = cardInputFromPreset('balanced')
    balInp.realPeriod = makeRealPeriod()
    const bal = layoutCard(balInp, 'month')
    expect(keptDayLabel(balInp, bal)).toBe('28 Aug')

    const tightInp = cardInputFromPreset('tight')
    tightInp.realPeriod = makeRealPeriod()
    const tight = layoutCard(tightInp, 'month')
    expect(keptDayLabel(tightInp, tight)).toBe('1 Dec')

    const partialInp = cardInputFromPreset('balanced')
    partialInp.realPeriod = makeRealPeriod({ months: 11, rangeLabel: 'Jan to Nov 2026' })
    expect(keptDayLabel(partialInp, layoutCard(partialInp, 'month'))).toBeNull()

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
    housing.items[0]!.typed = { cents: 5_000, per: 'month' }
    expect(groupMoney(housing, 12)).toEqual({ month: 135_000, year: 1_620_000 })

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
    inp.groups[0]!.real = { month: 424_000, year: 4_300_000 }
    inp.groups[1]!.real = { month: 0, year: 200_000 }

    const bothCopy = cardCopy(inp, layoutCard(inp, 'month'))
    expect(bothCopy.rightSub).toBe('€240 short in July, €5,000 kept Jan to Nov 2026')
    expect(bothCopy.leftSub).toBe('€4,000 in July, €50,000 Jan to Nov 2026')
    expect(bothCopy.leftSub).not.toContain('in Jan to Nov')

    const fullYrInp = {
      ...inp,
      period: 'year' as const,
      realPeriod: makeRealPeriod({ month: '2025-07', year: 2025, months: 12, rangeLabel: '2025' }),
    }
    const fullYrCopy = cardCopy(fullYrInp, layoutCard(fullYrInp, 'year'))
    expect(fullYrCopy.leftSub).toBe('€50,000 in 2025')
    expect(fullYrCopy.footerLeft).toContain('in 2025')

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
