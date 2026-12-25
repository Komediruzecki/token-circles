import { describe, expect, it, vi } from 'vitest'
import { rowRightStrings } from '../copy'
import { aggregateProfileEntries, availablePeriods } from '../data/aggregate'
import { exportCardPng } from '../export/png'
import { layoutCard } from '../model'
import { cardInputFromPreset } from '../presets'
import { measureMinRingClearance } from '../run/ringLayout'
import {
  buildRestingRunPose,
  createLiveRunTransition,
  createLoopTimeline,
  LOOP_DURATION_MS,
} from '../run/timeline'
import type { ThemeId } from '../../../core/themes'
import type { Category, TransactionEssential } from '../../../types/models'
import type { TokenFaceSpec } from '../faces'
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
    expect(tl.at(6500).textAlpha).toBe(0)
    expect(tl.at(7000).textAlpha).toBe(1)
  })

  it('re-applies captured theme and faces before painting during export even if preview mutated the tray', async () => {
    const inp = cardInputFromPreset('balanced') // dark
    const layout = layoutCard(inp, 'month')
    const faces: TokenFaceSpec[] = layout.rows.map((r) => r.face)
    const idxMap = new Map(faces.map((f, i) => [f.id, i]))

    let activeTheme: ThemeId = 'light' // simulates mid-export preview theme switch
    let activeFaces: readonly TokenFaceSpec[] = []
    let observedThemeAtDraw: ThemeId | null = null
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
  it('matches frame 0 and 8000, sums GIF delays to exact 8000ms, and keeps kept coins standing in domino loop', () => {
    const inp = cardInputFromPreset('balanced')
    const layout = layoutCard(inp, 'month')
    const idxMap = new Map(layout.rows.map((r, i) => [r.face.id, i]))
    const timeline = createLoopTimeline(layout, null, (id) => idxMap.get(id) ?? -1)

    expect(timeline.mode).toBe('deal')
    const f0 = timeline.at(0)
    const fEnd = timeline.at(LOOP_DURATION_MS)
    expect(f0.run).toBeTruthy()
    expect(fEnd.run).toBeTruthy()
    expect(fEnd.run!.coins.map((c) => [c.tiltDeg, c.metal, c.patina])).toEqual(
      f0.run!.coins.map((c) => [c.tiltDeg, c.metal, c.patina])
    )
    expect(f0.run!.standingCount).toBe(35)
    // While spent coins lift (1400..2499 ms), the centre stays at 35 and switches to 100 at 2500 ms
    expect(timeline.at(1450).run!.standingCount).toBe(35)
    expect(timeline.at(2480).run!.standingCount).toBe(35)
    expect(timeline.at(2500).run!.standingCount).toBe(100)
    expect(timeline.at(2700).run!.standingCount).toBe(100)

    // Stepped figures: standing count only visits exact remaining group milestones (100, 71, 57, 48, 41, 35)
    // and never rolls intermediate counts; rows stay hidden until their group finishes falling
    const visitedStanding = new Set<number>()
    const visitedRemainingMonth = new Set<number>()
    for (let ms = 0; ms <= LOOP_DURATION_MS; ms += 25) {
      const f = timeline.at(ms)
      visitedStanding.add(f.run!.stepped.standingCount)
      visitedRemainingMonth.add(Math.round(f.run!.stepped.remainingMoney.month))
    }
    expect([...visitedStanding].sort((a, b) => b - a)).toEqual([100, 71, 57, 48, 41, 35])
    expect([...visitedRemainingMonth].sort((a, b) => b - a)).toEqual([
      460_000, 325_000, 261_000, 220_000, 188_000, 159_000,
    ])
    expect(timeline.at(2700).rowAlpha).toEqual([0, 0, 0, 0, 0])

    // Standing kept coins (65..99) remain upright (90 deg) before last impact and after settle;
    // only first kept coin (slot 65) rocks briefly around 5900..6500ms.
    for (const ms of [0, 1800, 2700, 4000, 5200, 7000]) {
      const f = timeline.at(ms)
      for (let i = 65; i < 100; i++) {
        expect(f.run!.coins[i]!.metal).toBe(9)
        expect(f.run!.coins[i]!.tiltDeg).toBeCloseTo(90, 2)
      }
    }

    const sched = timeline.gifSchedule()
    const totalDelay = sched.reduce((sum, s) => sum + s.delayMs, 0)
    expect(totalDelay).toBe(LOOP_DURATION_MS)
    expect(sched.length).toBeGreaterThan(80)

    // First-coin icon rule: exactly 5 face icons on Balanced, 7 on Overspent (including Health past 100)
    expect(f0.run!.coins.filter((c) => c.faceIndex >= 0)).toHaveLength(5)
    expect(f0.rail).toBe(false)

    const overLayout = layoutCard(cardInputFromPreset('overspent'), 'month')
    const overIdx = new Map(overLayout.rows.map((r, i) => [r.face.id, i]))
    const overTl = createLoopTimeline(overLayout, null, (id) => overIdx.get(id) ?? -1)
    const overFrame0 = overTl.at(0)
    expect(overFrame0.run!.coins.filter((c) => c.faceIndex >= 0)).toHaveLength(7)
    expect(overFrame0.rail).toBe(true)
  })

  it('passes Still Standing ring counts and zero overlap across 500 random inputs, every 16ms frame, live +3 edit, and Shares-only frames', () => {
    let seed = 0x13579bdf
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 0x100000000
    }

    // 1. 500 random inputs: exact 100 ring coins + zero interpenetration at rest
    for (let trial = 0; trial < 500; trial++) {
      const inp = cardInputFromPreset('blank')
      const inc = 200_000 + Math.floor(nextRand() * 400_000)
      inp.income.typed = { cents: inc, per: 'month' }
      const nGroups = 1 + Math.floor(nextRand() * 7)
      for (let g = 0; g < nGroups; g++) {
        inp.groups[g]!.typed = { cents: Math.round(inc * (0.02 + nextRand() * 0.22)), per: 'month' }
      }
      const l = layoutCard(inp, 'month')
      const rest = buildRestingRunPose(l, () => -1)
      const mainCoins = rest.coins.filter((c) => c.ringId === 0)
      expect(mainCoins).toHaveLength(100)
      expect(rest.standingCount).toBe(l.isEmpty ? 100 : l.keptTokens)
      const minClear = measureMinRingClearance(
        mainCoins.map((c) => ({
          pose: c.pose,
          r: c.coinRadius,
          t: c.coinThickness,
          ringId: c.ringId,
        }))
      )
      expect(minClear).toBeGreaterThanOrEqual(-0.01)
    }

    // 2. Raising Housing by 3 tokens topples exactly 3 newly spent coins
    const baseInp = cardInputFromPreset('balanced')
    baseInp.income.typed = { cents: 100_000, per: 'month' }
    baseInp.groups.forEach((g) => {
      g.typed = null
      g.real = null
    })
    baseInp.groups[0]!.typed = { cents: 30_000, per: 'month' }
    baseInp.groups[1]!.typed = { cents: 20_000, per: 'month' }
    const lBefore = layoutCard(baseInp, 'month')

    const raisedInp = structuredClone(baseInp)
    raisedInp.groups[0]!.typed = { cents: 33_000, per: 'month' }
    const lAfter = layoutCard(raisedInp, 'month')
    const tr = createLiveRunTransition(lBefore, lAfter, () => -1, false)
    expect(tr.toppledCount).toBe(3)
    expect(tr.stoodUpCount).toBe(0)

    // 3. Zero overlap AND smooth motion (<= 16u per 16ms frame, zero snapping/hovering) across ALL modes!
    type SampleCoin = {
      slotIndex: number
      ringId: number
      coinRadius: number
      coinThickness: number
      pose: {
        scale: number
        cx: number
        cy: number
        cz: number
        xx: number
        xy: number
        xz: number
        yx: number
        yy: number
        yz: number
        zx: number
        zy: number
        zz: number
      }
    }
    const assertRunClear = (coins: ReadonlyArray<SampleCoin>) => {
      const minClear = measureMinRingClearance(
        coins.map((c) => ({
          pose: c.pose,
          r: c.coinRadius * c.pose.scale,
          t: c.coinThickness * c.pose.scale,
          ringId: c.ringId,
        }))
      )
      expect(minClear).toBeGreaterThanOrEqual(-0.01)
    }
    const assertSmoothTimeline = (
      frameAt: (ms: number) => ReadonlyArray<SampleCoin>,
      endMs: number
    ) => {
      let prev: Map<string, { cx: number; cy: number; cz: number }> | null = null
      for (let ms = 0; ms <= endMs; ms += 16) {
        const coins = frameAt(ms)
        assertRunClear(coins)
        const curr = new Map<string, { cx: number; cy: number; cz: number }>()
        for (const c of coins) {
          if (c.ringId !== 0) continue
          const key = `${c.ringId}:${c.slotIndex}`
          const prevPos = prev?.get(key)
          if (prevPos) {
            const step = Math.hypot(
              c.pose.cx - prevPos.cx,
              c.pose.cy - prevPos.cy,
              c.pose.cz - prevPos.cz
            )
            expect(step).toBeLessThanOrEqual(16)
          }
          // Grounded coins must never hover above their standing radius (32u)
          expect(c.pose.cy).toBeLessThanOrEqual(c.coinRadius + 1.5)
          curr.set(key, { cx: c.pose.cx, cy: c.pose.cy, cz: c.pose.cz })
        }
        prev = curr
      }
    }

    const balShares = cardInputFromPreset('balanced', { display: 'shares' })
    const balLayout = layoutCard(balShares, 'month')
    const tl = createLoopTimeline(balLayout, null, () => -1)
    assertSmoothTimeline((ms) => {
      const f = tl.at(ms)
      const run = f.run!
      for (let i = 0; i < balLayout.rows.length; i++) {
        const s = rowRightStrings(balLayout.rows[i]!, balShares, balLayout, run.rowProgress[i] ?? 1)
        expect(s.primary).not.toContain('€')
        expect(s.secondary).toBeNull()
      }
      return run.coins
    }, LOOP_DURATION_MS)

    // Tight, Blank, and Overspent loops (including cyclic wrap-around & overflow cuprite arc)
    for (const preset of ['tight', 'blank', 'overspent'] as const) {
      const pLayout = layoutCard(cardInputFromPreset(preset), 'month')
      const pTl = createLoopTimeline(pLayout, null, () => -1)
      assertSmoothTimeline((ms) => pTl.at(ms).run!.coins, LOOP_DURATION_MS)
    }

    // Single-ring Month <-> Year morph loop (phone/portrait with differing splits)
    const monthModel = layoutCard(cardInputFromPreset('balanced'), 'month')
    const yearModel = layoutCard(cardInputFromPreset('tight'), 'year')
    const morphTl = createLoopTimeline(monthModel, yearModel, () => -1, false)
    expect(morphTl.mode).toBe('month-year')
    assertSmoothTimeline((ms) => morphTl.at(ms).run!.coins, LOOP_DURATION_MS)

    // Live edit transitions (raising Housing 1350->1400, lowering kept 86->91, 91->86, overspent crossing)
    const balPlus50 = cardInputFromPreset('balanced')
    balPlus50.groups[0]!.typed = { cents: 140_000, per: 'month' }
    const lBalPlus50 = layoutCard(balPlus50, 'month')

    const editLow = structuredClone(baseInp)
    editLow.groups[0]!.typed = { cents: 9_000, per: 'month' }
    editLow.groups[1]!.typed = { cents: 5_000, per: 'month' }
    const lKept86 = layoutCard(editLow, 'month')
    const editKept91 = structuredClone(editLow)
    editKept91.groups[0]!.typed = { cents: 4_000, per: 'month' }
    const lKept91 = layoutCard(editKept91, 'month')
    for (const [fromL, toL] of [
      [monthModel, lBalPlus50],
      [lBefore, lAfter],
      [lKept86, lKept91],
      [lKept91, lKept86],
      [monthModel, layoutCard(cardInputFromPreset('overspent'), 'month')],
    ] as const) {
      const liveTr = createLiveRunTransition(fromL, toL, () => -1, false)
      assertSmoothTimeline((ms) => liveTr.at(ms).run!.coins, liveTr.durationMs)
    }
  }, 20_000)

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
