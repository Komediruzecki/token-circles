import { describe, expect, it, vi } from 'vitest'
import { aggregateProfileEntries, availablePeriods } from '../data/aggregate'
import { exportCardPng } from '../export/png'
import { layoutCard } from '../model'
import { cardInputFromPreset } from '../presets'
import { createLoopTimeline, LOOP_DURATION_MS } from '../tray/timeline'
import type { Category, TransactionEssential } from '../../../types/models'
import type { TokenFaceSpec } from '../faces'
import type { ThemePolarity } from '../model'
import type { TrayRenderer } from '../tray/types'

function makeTx(
  partial: Partial<TransactionEssential> & {
    id: number
    date: string
    type: TransactionEssential['type']
    amount: number
  }
): TransactionEssential {
  return {
    profile_id: 1,
    amount_local: null,
    currency: 'EUR',
    category_id: null,
    account_id: 1,
    transfer_account_id: null,
    reconciled: false,
    description: null,
    beneficiary: null,
    payor: null,
    notes: null,
    ...partial,
  }
}

function makeCat(partial: Partial<Category> & { id: number; name: string }): Category {
  return {
    profile_id: 1,
    type: 'expense',
    color: '#6e9bff',
    icon: null,
    parent_id: null,
    exclude_from_totals: false,
    holds_loans: false,
    kind: null,
    essential: null,
    created_at: '2026-01-01',
    ...partial,
  } as Category
}

describe('aggregateProfileEntries', () => {
  it('routes uncategorised to Other, drops transfers on both sides, subtracts deductions, and ignores excluded categories', () => {
    const categories: Category[] = [
      makeCat({ id: 10, name: 'Housing', kind: 'housing', icon: 'home' }),
      makeCat({ id: 11, name: 'Groceries', kind: 'groceries', icon: 'shopping-cart' }),
      makeCat({ id: 12, name: 'Transfers', type: 'transfer' }),
      makeCat({ id: 13, name: 'Loan to friend', exclude_from_totals: true, holds_loans: true }),
      makeCat({ id: 14, name: 'Salary', type: 'income' }),
    ]

    const entries: TransactionEssential[] = [
      makeTx({ id: 1, date: '2026-07-01', type: 'income', amount: 5000, category_id: 14 }),
      makeTx({ id: 2, date: '2026-07-01', type: 'deduction', amount: 400, category_id: 14 }),
      // Transfer filed as income under Transfers category must be dropped on income side too!
      makeTx({ id: 3, date: '2026-07-02', type: 'income', amount: 1000, category_id: 12 }),
      makeTx({ id: 4, date: '2026-07-03', type: 'expense', amount: 1350, category_id: 10 }),
      makeTx({ id: 5, date: '2026-07-05', type: 'expense', amount: 640, category_id: 11 }),
      // Uncategorised spending -> must land in Other
      makeTx({ id: 6, date: '2026-07-06', type: 'expense', amount: 120, category_id: null }),
      // Excluded category -> must be dropped
      makeTx({ id: 7, date: '2026-07-07', type: 'expense', amount: 900, category_id: 13 }),
      // Transfer expense -> must be dropped and counted
      makeTx({ id: 8, date: '2026-07-08', type: 'transfer', amount: 300, category_id: 12 }),
      // Earlier month in the same year -> counted in yearCounts, NOT in monthCounts!
      makeTx({ id: 9, date: '2026-05-03', type: 'expense', amount: 800, category_id: 10 }),
    ]

    const periods = availablePeriods(entries, new Date('2026-08-15'))
    expect(periods.defaultMonth).toBe('2026-07')

    const agg = aggregateProfileEntries(entries, categories, 'EUR', {
      month: '2026-07',
      year: 2026,
      now: new Date('2026-08-15'),
    })

    // 5000 - 400 deduction = 4600 EUR (460000 cents), transfer income excluded
    expect(agg.income.month).toBe(460_000)
    expect(agg.realPeriod.monthCounts.entries).toBe(5)
    expect(agg.realPeriod.yearCounts.entries).toBe(6)
    expect(agg.realPeriod.monthCounts.transfersLeftOut).toBe(2)
    expect(agg.realPeriod.yearCounts.transfersLeftOut).toBe(2)

    const byKey = new Map(agg.groups.map((g) => [g.key, g.real?.month ?? 0]))
    expect(byKey.get('housing')).toBe(135_000)
    expect(byKey.get('food')).toBe(64_000)
    expect(byKey.get('other')).toBe(12_000)
  })
})

describe('loop timeline, Month/Year text crossfade, and mid-export isolation', () => {
  it('fades text smoothly on both sides of the 2900ms and 6300ms Month <-> Year switches', () => {
    const inp = cardInputFromPreset('blank')
    inp.period = 'both'
    inp.realPeriod = {
      month: '2026-07',
      year: 2026,
      months: 12,
      rangeLabel: '2026',
      monthCounts: { entries: 10, transfersLeftOut: 0, estimated: 0 },
      yearCounts: { entries: 100, transfersLeftOut: 0, estimated: 0 },
      bothCounts: { entries: 100, transfersLeftOut: 0, estimated: 0 },
    }
    inp.income = { typed: null, real: { month: 400_000, year: 4_800_000 } }
    inp.groups[0]!.real = { month: 200_000, year: 1_200_000 }
    inp.groups[1]!.real = { month: 40_000, year: 1_800_000 }

    const primary = layoutCard(inp, 'month')
    const secondary = layoutCard(inp, 'year')
    const faces = new Map(primary.rows.map((r, i) => [r.face.id, i]))
    const tl = createLoopTimeline(primary, secondary, (id) => faces.get(id) ?? -1)

    expect(tl.mode).toBe('month-year')
    expect(tl.at(0).textAlpha).toBe(1)
    expect(tl.at(2750).textAlpha!).toBeLessThan(0.5)
    expect(tl.at(2900).textAlpha).toBe(0)
    expect(tl.at(3050).textAlpha!).toBeGreaterThan(0.5)
    expect(tl.at(3200).textAlpha).toBe(1)
    expect(tl.at(6300).textAlpha).toBe(0)
    expect(tl.at(6800).textAlpha).toBe(1)
  })

  it('re-applies captured theme and faces before painting during export even if preview mutated the tray', async () => {
    const inp = cardInputFromPreset('balanced') // dark
    const layout = layoutCard(inp, 'month')
    const faces: TokenFaceSpec[] = layout.rows.map((r) => r.face)
    const idxMap = new Map(faces.map((f, i) => [f.id, i]))

    let activeTheme: ThemePolarity = 'light' // simulates mid-export preview theme switch
    let activeFaces: readonly TokenFaceSpec[] = []
    let observedThemeAtDraw: ThemePolarity | null = null
    let observedFacesAtDraw: readonly TokenFaceSpec[] | null = null

    const stubCanvas = document.createElement('canvas')
    const mockTray: TrayRenderer = {
      kind: 'flat',
      setTheme(t) {
        activeTheme = t
      },
      setFaces(f) {
        activeFaces = f
      },
      draw() {
        observedThemeAtDraw = activeTheme
        observedFacesAtDraw = activeFaces
        return stubCanvas
      },
      dispose() {
        // noop
      },
    }

    const fakeCtx = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === 'measureText') return () => ({ width: 50 })
          if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
            return () => ({ addColorStop: () => undefined })
          }
          return () => undefined
        },
      }
    ) as unknown as CanvasRenderingContext2D

    vi.stubGlobal(
      'Path2D',
      class MockPath2D {
        d: string
        constructor(d = '') {
          this.d = d
        }
      }
    )
    const ctxSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(fakeCtx as never)
    const blobSpy = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
      cb(new Blob(['png'], { type: 'image/png' }))
    })

    try {
      const blob = await exportCardPng(inp, layout, mockTray, faces, (id) => idxMap.get(id) ?? -1)
      expect(blob.type).toBe('image/png')
      expect(observedThemeAtDraw).toBe('dark')
      expect(observedFacesAtDraw).toEqual(faces)
    } finally {
      ctxSpy.mockRestore()
      blobSpy.mockRestore()
      vi.unstubAllGlobals()
    }
  })
  it('matches frame 0 and 8000, sums GIF delays to exact 8000ms, and keeps kept tokens still in deal loop', () => {
    const inp = cardInputFromPreset('balanced')
    const layout = layoutCard(inp, 'month')
    const idxMap = new Map(layout.rows.map((r, i) => [r.face.id, i]))
    const timeline = createLoopTimeline(layout, null, (id) => idxMap.get(id) ?? -1)

    expect(timeline.mode).toBe('deal')
    const f0 = timeline.at(0)
    const fEnd = timeline.at(LOOP_DURATION_MS)
    expect(fEnd.tokens.map((t) => [t.turn, t.front.kind])).toEqual(
      f0.tokens.map((t) => [t.turn, t.front.kind])
    )

    // Kept tokens never turn at any time during deal loop
    for (const ms of [0, 1800, 2200, 2700, 4000, 5500, 7000]) {
      const f = timeline.at(ms)
      for (let i = 65; i < 100; i++) {
        expect(f.tokens[i]!.front.kind).toBe('kept')
        expect(f.tokens[i]!.turn).toBe(0)
      }
    }

    const sched = timeline.gifSchedule()
    const totalDelay = sched.reduce((sum, s) => sum + s.delayMs, 0)
    expect(totalDelay).toBe(LOOP_DURATION_MS)
    expect(sched.length).toBe(93)

    // First-coin icon rule: exactly 5 face icons on Balanced, 7 on Overspent (including Health past 100)
    expect(f0.tokens.filter((t) => t.visible && t.front.faceIndex >= 0)).toHaveLength(5)
    expect(f0.rail).toBe(false)

    const overLayout = layoutCard(cardInputFromPreset('overspent'), 'month')
    const overIdx = new Map(overLayout.rows.map((r, i) => [r.face.id, i]))
    const overTl = createLoopTimeline(overLayout, null, (id) => overIdx.get(id) ?? -1)
    const overFrame0 = overTl.at(0)
    expect(overFrame0.tokens.filter((t) => t.visible && t.front.faceIndex >= 0)).toHaveLength(7)
    expect(overFrame0.rail).toBe(true)
  })

  it('keeps user category metals stable across months and locks portrait keyRows and rail in Month <-> Year loops', () => {
    const categories: Category[] = Array.from({ length: 10 }, (_, i) =>
      makeCat({ id: 100 + i, name: `Cat ${i}`, icon: 'tag' })
    )
    const entries: TransactionEssential[] = []
    let id = 1
    // Yearly amounts strictly descending for Cat 0..9 across Jan..Mar
    for (let i = 0; i < 10; i++) {
      entries.push(
        makeTx({
          id: id++,
          date: '2026-01-10',
          type: 'expense',
          amount: (10 - i) * 100,
          category_id: 100 + i,
        })
      )
    }
    // In April Cat 5 spikes; in May Cat 2 spikes
    entries.push(
      makeTx({ id: id++, date: '2026-04-10', type: 'expense', amount: 400, category_id: 105 }),
      makeTx({ id: id++, date: '2026-04-12', type: 'expense', amount: 150, category_id: 102 }),
      makeTx({ id: id++, date: '2026-05-10', type: 'expense', amount: 400, category_id: 102 }),
      makeTx({ id, date: '2026-05-12', type: 'expense', amount: 150, category_id: 105 })
    )

    const april = aggregateProfileEntries(entries, categories, 'EUR', {
      month: '2026-04',
      year: 2026,
      now: new Date('2026-08-15'),
    })
    const may = aggregateProfileEntries(entries, categories, 'EUR', {
      month: '2026-05',
      year: 2026,
      now: new Date('2026-08-15'),
    })
    const aprilLayout = layoutCard(
      {
        ...cardInputFromPreset('blank', { period: 'month' }),
        grouping: 'categories',
        groups: april.categories,
        realPeriod: april.realPeriod,
      },
      'month'
    )
    const mayLayout = layoutCard(
      {
        ...cardInputFromPreset('blank', { period: 'month' }),
        grouping: 'categories',
        groups: may.categories,
        realPeriod: may.realPeriod,
      },
      'month'
    )
    const aprCat2 = aprilLayout.rows.find((r) => r.key === 'cat:102')!
    const mayCat2 = mayLayout.rows.find((r) => r.key === 'cat:102')!
    const aprCat5 = aprilLayout.rows.find((r) => r.key === 'cat:105')!
    const mayCat5 = mayLayout.rows.find((r) => r.key === 'cat:105')!
    expect(aprCat2.tone).toBe(mayCat2.tone)
    expect(aprCat5.tone).toBe(mayCat5.tone)

    // Both mode where month is balanced (2 rows) and year overspends (6 rows) locks rail & keyRows
    const inp = cardInputFromPreset('blank', { period: 'both' })
    inp.realPeriod = {
      month: '2026-07',
      year: 2026,
      months: 12,
      rangeLabel: '2026',
      monthCounts: { entries: 4, transfersLeftOut: 0, estimated: 0 },
      yearCounts: { entries: 40, transfersLeftOut: 0, estimated: 0 },
      bothCounts: { entries: 40, transfersLeftOut: 0, estimated: 0 },
    }
    inp.income = { typed: null, real: { month: 400_000, year: 4_000_000 } }
    inp.groups[0]!.real = { month: 100_000, year: 2_000_000 }
    inp.groups[1]!.real = { month: 50_000, year: 1_000_000 }
    inp.groups[2]!.real = { month: 0, year: 500_000 }
    inp.groups[3]!.real = { month: 0, year: 400_000 }
    inp.groups[4]!.real = { month: 0, year: 300_000 }
    inp.groups[5]!.real = { month: 0, year: 200_000 }

    const pLayout = layoutCard(inp, 'month')
    const sLayout = layoutCard(inp, 'year')
    const tl = createLoopTimeline(pLayout, sLayout, () => 0)
    expect(tl.at(0).rail).toBe(true)
    expect(tl.at(4000).rail).toBe(true)
    expect(tl.at(0).keyRows).toBe(tl.at(4000).keyRows)
    expect(tl.at(0).keyRows).toBe(4)
  })
})
