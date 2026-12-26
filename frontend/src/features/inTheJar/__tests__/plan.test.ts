import { describe, expect, it } from 'vitest'
import { JAR, MAX_JAR_TOKENS, planJar, share, unitFor } from '../column/plan'
import type { PlanLayerInput } from '../column/plan'

const SIX: readonly PlanLayerInput[] = [
  { id: 'y21', label: '2021', cents: 310_000 },
  { id: 'y22', label: '2022', cents: 540_000 },
  { id: 'y23', label: '2023', cents: 430_000 },
  { id: 'y24', label: '2024', cents: 1_650_000 },
  { id: 'y25', label: '2025', cents: 770_000 },
  { id: 'y26', label: '2026', cents: 1_120_000 },
]

describe('In the Jar token planning (unitFor, share, planJar)', () => {
  it('picks round 1/2/2.5/5 x 10^e units closest to 40 tokens in log space', () => {
    expect(unitFor(48_200)).toBe(1000)
    expect(unitFor(12_000)).toBe(250)
    expect(unitFor(10_000)).toBe(250)
    expect(unitFor(5_000)).toBe(100)
    expect(unitFor(61_570)).toBe(2000)
    expect(unitFor(3)).toBeCloseTo(0.1, 5)
  })

  it('allocates exact reference counts for the 6-year example and keeps >= 1 per positive year', () => {
    const p = planJar(SIX)
    expect(p.unit).toBe(1000)
    expect(p.unitCents).toBe(100_000)
    expect(p.tokens).toHaveLength(48)
    expect(p.layers.map((l) => l.n)).toEqual([3, 5, 4, 17, 8, 11])
    expect(p.layers.reduce((s, l) => s + l.n, 0)).toBe(Math.round(48_200 / 1000))
    expect(p.tokens[p.tokens.length - 1]).toMatchObject({ last: true, turn: 0, x: 0, z: 0 })

    // Extreme skew: tiny year still gets 1 token while sum equals round(total / unit)
    const skew: PlanLayerInput[] = [
      { id: 'a', label: '2022', cents: 12_000 },
      { id: 'b', label: '2023', cents: 6_000_000 },
      { id: 'c', label: '2024', cents: 30_000 },
      { id: 'd', label: '2025', cents: 25_000 },
      { id: 'e', label: '2026', cents: 90_000 },
    ]
    const ps = planJar(skew)
    expect(ps.layers.every((l) => l.n >= 1)).toBe(true)
    expect(ps.tokens.length).toBe(Math.round(ps.totalCents / 100 / ps.unit!))
  })

  it('always uses 50 tokens (2% each) in shares mode regardless of total', () => {
    for (const scale of [1, 17, 4800]) {
      const scaled = SIX.map((l) => ({ ...l, cents: l.cents * scale }))
      const p = planJar(scaled, { shares: true })
      expect(p.tokens).toHaveLength(50)
      expect(p.unit).toBeNull()
      expect(p.unitCents).toBeNull()
      expect(p.layers.every((l) => l.n >= 1)).toBe(true)
    }
  })

  it('sizes goals to the goal target, never fills a day early, and climbs over the line when passed', () => {
    const below = planJar([{ id: 'g', label: 'Summer trip', cents: 865_000 }], {
      goalCents: 1_200_000,
    })
    expect(below.unit).toBe(250)
    expect(below.goal?.slots).toBe(48)
    expect(below.tokens.length).toBe(35)
    expect(below.tokens.length).toBeLessThan(below.goal!.slots)
    expect(below.tokens.every((t) => Math.abs(t.age - 0.35) < 1e-6)).toBe(true)

    // 99.5% of goal must NOT round up to full slots
    const almost = planJar([{ id: 'g', label: 'Summer trip', cents: 1_195_000 }], {
      goalCents: 1_200_000,
    })
    expect(almost.tokens.length).toBe(almost.goal!.slots - 1)

    // 118% of goal climbs past the goal line with one gap
    const over = planJar([{ id: 'g', label: 'Summer trip', cents: 1_420_000 }], {
      goalCents: 1_200_000,
    })
    expect(over.goal?.slots).toBe(48)
    expect(over.tokens.length).toBe(57)
    expect(over.top).toBeGreaterThan(over.goal!.y)

    // Extreme over-goal stays within MAX_JAR_TOKENS
    const huge = planJar([{ id: 'g', label: 'Summer trip', cents: 5_000_000 }], {
      goalCents: 1_200_000,
    })
    expect(huge.tokens.length).toBeLessThanOrEqual(MAX_JAR_TOKENS)
  })

  it('holds unit and thickness during live edits until headroom fills, then refits', () => {
    const base = planJar(SIX)
    const held = { unit: base.unit!, thick: base.thick }
    const plusOne = SIX.map((l, i) => (i === 5 ? { ...l, cents: l.cents + 100_000 } : l))
    const grown = planJar(plusOne, { held })
    expect(grown.unit).toBe(held.unit)
    expect(grown.thick).toBe(held.thick)
    expect(grown.tokens.length).toBe(base.tokens.length + 1)
    expect(grown.top).toBeLessThan(JAR.h)

    // Way past headroom triggers clean refit
    const wayMore = SIX.map((l, i) => (i === 5 ? { ...l, cents: l.cents + 5_000_000 } : l))
    const refit = planJar(wayMore, { held })
    expect(refit.unit).not.toBe(held.unit)
    expect(refit.tokens.length).toBeLessThanOrEqual(MAX_JAR_TOKENS)
  })

  it('handles empty input and share() ties deterministically', () => {
    const empty = planJar([{ id: 'e', label: '2026', cents: 0 }])
    expect(empty.tokens).toHaveLength(0)
    expect(empty.layers).toHaveLength(0)
    expect(empty.totalCents).toBe(0)
    expect(share([100, 100, 100], 10)).toEqual([4, 3, 3])
  })
})
