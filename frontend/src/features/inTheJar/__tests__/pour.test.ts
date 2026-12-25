import { describe, expect, it } from 'vitest'
import { planJar } from '../column/plan'
import { AT, fall, LOOP, poseAt } from '../column/pour'
import { JAR_LOOP_DURATION_MS, jarGifSchedule } from '../column/timeline'
import type { PlanLayerInput } from '../column/plan'

const CASES: Record<string, readonly PlanLayerInput[]> = {
  six: [
    { id: 'y21', label: '2021', cents: 310_000 },
    { id: 'y22', label: '2022', cents: 540_000 },
    { id: 'y23', label: '2023', cents: 430_000 },
    { id: 'y24', label: '2024', cents: 1_650_000 },
    { id: 'y25', label: '2025', cents: 770_000 },
    { id: 'y26', label: '2026', cents: 1_120_000 },
  ],
  one: [{ id: 'y26', label: '2026', cents: 4_820_000 }],
  eight: [
    { id: 'y19', label: '2019', cents: 90_000 },
    { id: 'y20', label: '2020', cents: 120_000 },
    { id: 'y21', label: '2021', cents: 310_000 },
    { id: 'y22', label: '2022', cents: 540_000 },
    { id: 'y23', label: '2023', cents: 430_000 },
    { id: 'y24', label: '2024', cents: 1_650_000 },
    { id: 'y25', label: '2025', cents: 770_000 },
    { id: 'y26', label: '2026', cents: 1_120_000 },
  ],
  skew: [
    { id: 'y22', label: '2022', cents: 12_000 },
    { id: 'y23', label: '2023', cents: 6_000_000 },
    { id: 'y24', label: '2024', cents: 30_000 },
    { id: 'y25', label: '2025', cents: 25_000 },
    { id: 'y26', label: '2026', cents: 90_000 },
  ],
  tiny: [{ id: 'y26', label: '2026', cents: 300 }],
}

describe('In the Jar pour physics, clearance, loop closure, and stepped sums', () => {
  it('has a monotonic fall curve with zero bounce', () => {
    let prev = -1
    for (let i = 0; i <= 200; i++) {
      const y = fall(i / 200)
      expect(y).toBeGreaterThanOrEqual(prev)
      expect(y).toBeLessThanOrEqual(1)
      prev = y
    }
    expect(fall(0)).toBe(0)
    expect(fall(1)).toBe(1)
  })

  it.each(Object.entries(CASES))(
    '%s: maintains >= 0.9 token clearance in the air, <= 10% stack press, and exact loop closure',
    (_name, layers) => {
      const p = planJar(layers)
      const f0 = JSON.stringify(poseAt(p, 0))
      const fEnd = JSON.stringify(poseAt(p, LOOP))
      const fSettled = JSON.stringify(poseAt(p, AT.settled))
      expect(fEnd).toBe(f0)
      expect(fSettled).toBe(f0)

      let minGap = Infinity
      let maxPress = 0
      for (let ms = 2050; ms < 7000; ms += 4) {
        const pose = poseAt(p, ms)
        const visible = pose.tokens.filter((t) => t.alpha > 0)
        for (let i = 1; i < visible.length; i++) {
          minGap = Math.min(minGap, (visible[i]!.y - visible[i - 1]!.y) / p.thick)
        }
        for (let i = 0; i < pose.tokens.length; i++) {
          const tok = pose.tokens[i]!
          if (tok.alpha > 0 && ms >= p.when.tokens[i]!.down) {
            maxPress = Math.max(maxPress, p.tokens[i]!.y - tok.y)
          }
        }
      }

      expect(minGap).toBeGreaterThanOrEqual(0.9)
      expect(maxPress).toBeLessThanOrEqual(p.thick * 0.1 + 1e-6)
    }
  )

  it('emits strictly real running sums across every millisecond of the pour (never rolls fake amounts)', () => {
    const p = planJar(CASES.six!)
    const validSums = new Set<number>([
      310_000, 850_000, 1_280_000, 2_930_000, 3_700_000, 4_820_000,
    ])
    const seen = new Set<number>()
    for (let ms = 0; ms <= LOOP; ms += 25) {
      const pose = poseAt(p, ms)
      if (pose.head > 0.01) {
        expect(validSums.has(pose.runningCents)).toBe(true)
        if (pose.kept >= 0) seen.add(pose.runningCents)
      }
      if (pose.prevRunningCents !== null) {
        expect(validSums.has(pose.prevRunningCents)).toBe(true)
      }
    }
    expect(seen).toEqual(validSums)
  })

  it('keeps exactly one amber token at rest', () => {
    const p = planJar(CASES.six!)
    const rest = poseAt(p, 0)
    const warmCount = rest.tokens.filter((t) => t.warm > 0.01).length
    expect(warmCount).toBe(1)
    expect(rest.tokens[rest.tokens.length - 1]!.warm).toBe(1)
  })

  it('produces the 93-frame GIF schedule summing to exactly 8,000 ms', () => {
    const sched = jarGifSchedule()
    expect(sched).toHaveLength(93)
    expect(sched.reduce((sum, f) => sum + f.delayMs, 0)).toBe(JAR_LOOP_DURATION_MS)
  })
})
