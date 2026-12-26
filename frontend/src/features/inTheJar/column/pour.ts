/**
 * Pure 8,000 ms pour animation pose evaluator for In the Jar.
 * Ported directly from `REF/pour.js`, extended with opening light rise and layer hover highlight.
 */
import { AT, COOL, FALL, JAR, LAST_FALL, LOOP, YEAR_REST } from './plan'
import type { JarPlan } from './plan'

export { AT, COOL, FALL, LAST_FALL, LOOP, YEAR_REST }

export interface TokenPose {
  readonly year: number
  readonly x: number
  readonly y: number
  readonly z: number
  readonly turn: number
  readonly tilt: number
  readonly age: number
  readonly warm: number
  readonly hold: number
  readonly spill: number
  readonly alpha: number
  readonly etched: number
  readonly last: boolean
}

export interface OrbitPose {
  readonly y: number
  readonly go: number
  readonly alpha: number
  readonly isGoal?: boolean
}

export interface JarPose {
  readonly h: number
  readonly thick: number
  readonly tokens: readonly TokenPose[]
  readonly orbits: readonly OrbitPose[]
  /** Per-layer leader and label opacity (0..1). */
  readonly years: readonly number[]
  /** Index of the latest closed year (-1 before year 0 closes, layers.length - 1 at rest). */
  readonly kept: number
  /** [outgoingSumAlpha, incomingSumAlpha] across the 50/70 ms step cross-fade. */
  readonly step: readonly [number, number]
  /** Headline opacity when empty/leaving (0..1). */
  readonly head: number
  /** Goods text opacity (0..1); photographs stay at 1 throughout. */
  readonly goods: number
  /** Exact running sum in cents for the currently closed year (always a true running sum). */
  readonly runningCents: number
  /** Previous year's true running sum in cents for cross-fade outgoing text (null if none). */
  readonly prevRunningCents: number | null
}

export interface PoseOptions {
  readonly phone?: boolean
  readonly above?: number
  /** Milliseconds since page opening (0..590 ms lifts internal glass light from bottom to top). */
  readonly openingMs?: number | null
  /** Hovered / focused layer index (tokens hold +0.6 light, others dim to 0.55). */
  readonly highlightLayer?: number | null
  /** 0..1 smooth blend toward `highlightLayer`. */
  readonly highlightBlend?: number
  /** Live pour burst overlay (extra newly-added tokens falling into the newest layer). */
  readonly liveBurst?: {
    readonly layerIndex: number
    readonly elapsedMs: number
    readonly count: number
  } | null
}

function clamp(x: number): number {
  return Math.min(1, Math.max(0, x))
}

function smooth(x: number): number {
  const c = clamp(x)
  return c * c * (3 - 2 * c)
}

/** Gravity for the first 62%, then the air in the glass takes it and lays it down. Zero bounce. */
export function fall(x: number): number {
  const c = clamp(x)
  if (c >= 1) return 1
  const s = 0.84
  const a = 0.62
  return c < a ? s * (c / a) ** 2 : 1 - (1 - s) * Math.exp(-((c - a) * 2 * s) / (a * (1 - s)))
}

/** Running sum in cents through layer `idx` inclusive (0 when `idx < 0`). */
export function runningSumAt(plan: JarPlan, idx: number): number {
  if (idx < 0 || plan.layers.length === 0) return 0
  const cap = Math.min(idx, plan.layers.length - 1)
  let sum = 0
  for (let i = 0; i <= cap; i++) {
    sum += plan.layers[i]!.amountCents
  }
  return sum
}

/** Evaluate every token, orbit line, label opacity, and stepped sum at millisecond `ms`. */
export function poseAt(plan: JarPlan, rawMs: number, opts: PoseOptions = {}): JarPose {
  const N = plan.tokens.length
  if (N === 0) {
    const orbits: OrbitPose[] = plan.goal ? [{ y: plan.goal.y, go: 1, alpha: 1, isGoal: true }] : []
    return {
      h: plan.h,
      thick: plan.thick,
      tokens: [],
      orbits,
      years: [],
      kept: -1,
      step: [0, 0],
      head: 1,
      goods: 1,
      runningCents: 0,
      prevRunningCents: null,
    }
  }

  const ms = ((rawMs % LOOP) + LOOP) % LOOP
  const still = ms < AT.rest || ms >= AT.settled
  const above = opts.above ?? (opts.phone ? 14 : 44)
  const from = plan.h + 120

  const tokens: {
    year: number
    x: number
    y: number
    z: number
    turn: number
    tilt: number
    age: number
    warm: number
    hold: number
    spill: number
    alpha: number
    etched: number
    last: boolean
  }[] = plan.tokens.map((t, i) => {
    const layer = plan.layers[t.year]!
    const o = {
      year: t.year,
      x: t.x,
      y: t.y,
      z: t.z,
      turn: t.turn,
      tilt: 0,
      age: t.age,
      warm: t.last ? 1 : 0,
      hold: 1,
      spill: 0,
      alpha: 1,
      etched: t.last || t.k === layer.n - 1 ? 1 : 0,
      last: t.last,
    }
    if (still) return o
    if (ms < AT.pour) {
      o.alpha = 1 - smooth((ms - AT.rest - ((N - 1 - i) / N) * 440) / 160)
      return o
    }
    const at = plan.when.tokens[i]!
    const x = (ms - at.out) / (at.down - at.out)
    if (x <= 0) {
      o.alpha = 0
      return o
    }
    const s = fall(x)
    o.y = from + (t.y - from) * s
    if (x < 1) {
      o.alpha = smooth((plan.h + above - o.y) / 24)
      o.tilt = 0.1 * (1 - s) * Math.sin(x * 9 + t.lean)
      if (t.last) o.turn = t.turn - 2.6 * (1 - smooth(x))
      o.warm = 1
    } else if (!t.last) {
      o.warm = 1 - smooth((ms - at.down - 60) / COOL)
    }
    return o
  })

  // Each landing presses the stack once and sends its light pulse down through it.
  if (!still && ms >= AT.pour) {
    const dip = new Float32Array(N)
    const glow = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      const t = ms - plan.when.tokens[i]!.down
      if (t < 0 || t > 700) continue
      const press = (t / 45) * Math.exp(1 - t / 45)
      const w = plan.tokens[i]!.last ? 1 : 0.6
      for (let j = i; j >= 0 && i - j < 24; j--) {
        const m = i - j
        dip[j] = dip[j]! + 0.8 * w * press * Math.exp(-m / 3)
        glow[j] = glow[j]! + 0.55 * w * Math.exp(-(((m - t / 16) / 2.2) ** 2)) * Math.exp(-t / 260)
      }
    }
    for (let i = 0; i < N; i++) {
      const o = tokens[i]!
      if (o.alpha > 0 && ms >= plan.when.tokens[i]!.down) {
        o.y -= Math.min(dip[i]!, plan.thick * 0.1)
        o.hold += Math.min(glow[i]!, 0.9)
      }
    }
  }

  // Live tactile pour burst when clicking +100 / +1,000 at rest (Section 5.4)
  if (still && opts.liveBurst && opts.liveBurst.elapsedMs >= 0) {
    const { layerIndex, elapsedMs, count } = opts.liveBurst
    const dropCount = Math.max(1, Math.min(count, 12))
    let dropped = 0
    for (let i = N - 1; i >= 0 && dropped < dropCount; i--) {
      const tok = tokens[i]!
      if (tok.year !== layerIndex) continue
      const rank = dropCount - 1 - dropped
      const localMs = elapsedMs - rank * 60
      dropped++
      if (localMs < 0) {
        tok.alpha = 0
        continue
      }
      const x = localMs / FALL
      const base = plan.tokens[i]!
      if (x < 1) {
        const s = fall(x)
        tok.y = from + (base.y - from) * s
        tok.alpha = smooth((plan.h + above - tok.y) / 24)
        tok.tilt = 0.1 * (1 - s) * Math.sin(x * 9 + base.lean)
        tok.warm = 1
      } else {
        const sinceLand = localMs - FALL
        if (!tok.last) tok.warm = 1 - smooth((sinceLand - 60) / COOL)
        if (sinceLand < 700) {
          const press = (sinceLand / 45) * Math.exp(1 - sinceLand / 45)
          for (let j = i; j >= 0 && i - j < 18; j--) {
            const m = i - j
            const sub = tokens[j]!
            sub.y -= Math.min(0.6 * 0.8 * press * Math.exp(-m / 3), plan.thick * 0.1)
            sub.hold += Math.min(
              0.55 * Math.exp(-(((m - sinceLand / 16) / 2.2) ** 2)) * Math.exp(-sinceLand / 260),
              0.9
            )
          }
        }
      }
    }
  }

  // Opening light rise through the stack on first load (Section 5.3, ~590 ms)
  if (still && opts.openingMs !== undefined && opts.openingMs !== null && opts.openingMs < 590) {
    const t = opts.openingMs
    for (let i = 0; i < N; i++) {
      const u = smooth((t - (i / N) * 330) / 260)
      tokens[i]!.hold *= 0.15 + 0.85 * u
    }
  }

  // Hover / focus layer highlight (Section 5.3: +0.6 light on chosen layer, others down to 0.55)
  const hiLayer = opts.highlightLayer
  const hiBlend = clamp(opts.highlightBlend ?? (hiLayer !== null && hiLayer !== undefined ? 1 : 0))
  if (hiLayer !== null && hiLayer !== undefined && hiBlend > 0.001) {
    for (let i = 0; i < N; i++) {
      const o = tokens[i]!
      const mult = o.year === hiLayer ? 1 + 0.6 * hiBlend : 1 - 0.45 * hiBlend
      o.hold *= mult
    }
  }

  // The warm top token lights the tokens directly underneath it.
  const li = N - 1
  const lit = still || ms < AT.pour ? tokens[li]!.alpha : smooth((ms - AT.lastDown + 120) / 420)
  for (let i = 0; i < li; i++) {
    tokens[i]!.spill = Math.exp(-(plan.top - plan.tokens[i]!.y) / 14) * lit
  }

  const years = plan.layers.map((_, i) =>
    still
      ? 1
      : ms < AT.pour
        ? 1 -
          smooth((ms - AT.rest - ((plan.layers.length - 1 - i) / plan.layers.length) * 440) / 160)
        : smooth((ms - plan.when.years[i]! - 40) / 200)
  )

  const orbits: OrbitPose[] = plan.layers.slice(1).map((l, i) => ({
    y: l.y - JAR.gap / 2,
    go: still || ms < AT.pour ? 1 : 1 - (1 - clamp((ms - plan.when.years[i]! - 40) / 420)) ** 3,
    alpha: still || ms < AT.pour ? years[i + 1]! : 1,
  }))
  if (plan.goal) {
    orbits.push({ y: plan.goal.y, go: 1, alpha: 1, isGoal: true })
  }

  // Stepped headline total: strictly one of the real running sums when a year closes.
  let kept = still ? plan.layers.length - 1 : -1
  if (!still && ms >= AT.pour) {
    for (let i = 0; i < plan.when.years.length; i++) {
      if (ms >= plan.when.years[i]!) kept = i
    }
  }
  const since = kept >= 0 && !still && ms >= AT.pour ? ms - plan.when.years[kept]! : 999
  const step: readonly [number, number] = [1 - clamp(since / 50), clamp((since - 50) / 70)]

  const head = still ? 1 : ms < AT.pour ? 1 - smooth((ms - AT.rest) / 200) : kept < 0 ? 0 : 1
  const goods = still
    ? 1
    : ms < AT.pour
      ? 1 - smooth((ms - AT.rest) / 200)
      : smooth((ms - AT.lastDown - 160) / 320)

  const runningCents = kept < 0 ? plan.totalCents : runningSumAt(plan, kept)
  const prevRunningCents = kept > 0 ? runningSumAt(plan, kept - 1) : null

  return {
    h: plan.h,
    thick: plan.thick,
    tokens,
    orbits,
    years,
    kept,
    step,
    head,
    goods,
    runningCents,
    prevRunningCents,
  }
}
