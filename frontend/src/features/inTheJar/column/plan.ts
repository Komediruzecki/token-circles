/**
 * Pure jar token allocation, geometry constants, goal sizing, and release schedule.
 * Ported directly from `REF/pour.js` and `REF/glass.js`.
 */
export const JAR_PITCH_DEG = 14
export const JAR_PITCH_RAD = (JAR_PITCH_DEG * Math.PI) / 180
export const JAR_COS = Math.cos(JAR_PITCH_RAD)
export const JAR_SIN = Math.sin(JAR_PITCH_RAD)

export const JAR = {
  r: 100,
  h: 480,
  foot: 13,
  head: 40,
  gap: 12,
  tokenR: 87,
  footR: 96,
  orbitR: 92.5,
} as const

/** Renderer window in column units: x in [-124, 124], y from 46 below foot to 92 above rim. */
export const JAR_WIN = {
  w: 248,
  below: 46,
  h: (h: number) => 46 + h * JAR_COS + 92,
} as const

/** Maximum instanced glass tokens rendered in one draw call. */
export const MAX_JAR_TOKENS = 72

export const LOOP = 8000
export const AT = {
  rest: 1200,
  leave: 1800,
  pour: 1950,
  lastOut: 5610,
  lastDown: 6250,
  settled: 6900,
} as const
export const FALL = 460
export const LAST_FALL = AT.lastDown - AT.lastOut
export const YEAR_REST = 150
export const COOL = 520

export interface PlanLayerInput {
  readonly id: string
  readonly label: string
  readonly cents: number
}

export interface HeldJarScale {
  /** Major currency units per token (e.g. 1000 for €1,000). */
  readonly unit: number
  /** Token thickness in column units. */
  readonly thick: number
}

export interface PlanJarOptions {
  readonly shares?: boolean
  readonly unit?: number | null
  readonly goalCents?: number | null
  readonly held?: HeldJarScale | null
}

export interface PlannedLayer {
  readonly i: number
  readonly id: string
  readonly label: string
  readonly amountCents: number
  readonly n: number
  readonly y: number
  readonly h: number
  readonly age: number
}

export interface PlannedToken {
  readonly year: number
  readonly k: number
  readonly age: number
  readonly y: number
  readonly x: number
  readonly z: number
  readonly turn: number
  readonly lean: number
  readonly last: boolean
}

export interface TokenTiming {
  readonly out: number
  readonly down: number
}

export interface JarSchedule {
  readonly tokens: readonly TokenTiming[]
  readonly years: readonly number[]
}

export interface JarGoalPlan {
  readonly y: number
  readonly cents: number
  readonly slots: number
}

export interface JarPlan {
  readonly layers: readonly PlannedLayer[]
  readonly tokens: readonly PlannedToken[]
  readonly thick: number
  readonly h: number
  readonly top: number
  /** Major currency units represented by one token, or null in shares / empty mode. */
  readonly unit: number | null
  /** Cents represented by one token, or null in shares / empty mode. */
  readonly unitCents: number | null
  readonly totalCents: number
  readonly goal: JarGoalPlan | null
  readonly when: JarSchedule
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return x - Math.floor(x)
}

/**
 * Round amount per token: 1, 2, 2.5 or 5 times a power of ten whose token count is
 * closest to 40 in log space. Input is major currency units (e.g. 48200 for €48,200).
 */
export function unitFor(total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 1
  let best = 1
  let off = Infinity
  for (let e = -2; e < 13; e++) {
    for (const m of [1, 2, 2.5, 5]) {
      const u = m * 10 ** e
      const d = Math.abs(Math.log(total / u / 40))
      if (d < off - 1e-9) {
        off = d
        best = u
      }
    }
  }
  return best
}

/** Largest remainder token allocation, guaranteeing at least one token per positive part. */
export function share(parts: readonly number[], n: number): number[] {
  if (parts.length === 0) return []
  const total = parts.reduce((a, b) => a + b, 0)
  if (total <= 0) return parts.map(() => 1)
  const raw = parts.map((p) => (p / total) * n)
  const out = raw.map((r) => Math.max(1, Math.floor(r)))
  let left = n - out.reduce((a, b) => a + b, 0)
  const order = raw
    .map((r, i) => [r - Math.floor(r), i] as const)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (let k = 0; left > 0; k++, left--) {
    const idx = order[k % order.length]![1]
    out[idx] = out[idx]! + 1
  }
  while (left < 0) {
    let maxIdx = 0
    for (let i = 1; i < out.length; i++) {
      if (out[i]! > out[maxIdx]!) maxIdx = i
    }
    if (out[maxIdx]! <= 1) break
    out[maxIdx] = out[maxIdx]! - 1
    left++
  }
  return out
}

function buildSchedule(
  layers: readonly PlannedLayer[],
  tokens: readonly PlannedToken[]
): JarSchedule {
  if (tokens.length === 0) {
    return { tokens: [], years: [] }
  }
  const lastIdx = tokens.length - 1
  const weights = tokens.slice(0, lastIdx).map((t) => 0.7 + 0.9 * Math.exp(-t.k / 2.2))
  const room = Math.max(1, AT.lastOut - 240 - AT.pour - YEAR_REST * (layers.length - 1))
  const sum = weights.reduce((a, b) => a + b, 0) || 1
  let at = AT.pour
  const out: TokenTiming[] = tokens.map((t, i) => {
    if (i === lastIdx) return { out: AT.lastOut, down: AT.lastDown }
    if (i > 0 && t.k === 0) at += YEAR_REST
    const o = at
    at += (weights[i]! / sum) * room
    return { out: o, down: o + FALL }
  })
  const years = layers.map((l) => {
    let maxDown: number = AT.pour
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i]!.year === l.i && out[i]!.down > maxDown) {
        maxDown = out[i]!.down
      }
    }
    return maxDown
  })
  return { tokens: out, years }
}

function buildGoalPlan(
  layer: PlanLayerInput,
  totalCents: number,
  goalCents: number,
  shares: boolean
): JarPlan {
  const totalUnits = totalCents / 100
  const goalUnits = goalCents / 100
  let unit = shares ? goalUnits / 50 : unitFor(goalUnits)
  let slots = Math.max(1, Math.round(goalUnits / unit))
  let n =
    totalUnits >= goalUnits
      ? Math.max(slots, Math.round(totalUnits / unit))
      : Math.min(Math.max(1, slots - 1), Math.max(1, Math.round(totalUnits / unit)))

  // Guard against extreme over-goal (> ~180%) exceeding InstancedMesh capacity
  if (Math.max(n, slots) > MAX_JAR_TOKENS) {
    unit = unitFor(Math.max(totalUnits, goalUnits))
    slots = Math.max(1, Math.round(goalUnits / unit))
    n =
      totalUnits >= goalUnits
        ? Math.min(MAX_JAR_TOKENS, Math.max(slots, Math.round(totalUnits / unit)))
        : Math.min(Math.max(1, slots - 1), Math.max(1, Math.round(totalUnits / unit)))
  }

  const over = n > slots
  const thick = Math.min(16, (JAR.h - JAR.foot - JAR.head - JAR.gap) / Math.max(n, slots))
  const line = JAR.foot + slots * thick + JAR.gap / 2
  const tokens: PlannedToken[] = Array.from({ length: n }, (_, k) => {
    const isLast = k === n - 1
    return {
      year: 0,
      k,
      age: 0.35,
      y: JAR.foot + thick * (k + 0.5) + (k >= slots ? JAR.gap : 0),
      x: isLast ? 0 : (hash(k) - 0.5) * 1.2,
      z: isLast ? 0 : (hash(k + 0.5) - 0.5) * 1.2,
      turn: isLast ? 0 : hash(k + 0.25) * 6.283,
      lean: hash(k + 0.6) * 6.283,
      last: isLast,
    }
  })
  const top = JAR.foot + n * thick + (over ? JAR.gap : 0)
  const layers: PlannedLayer[] = [
    {
      i: 0,
      id: layer.id,
      label: layer.label,
      amountCents: totalCents,
      n,
      y: JAR.foot,
      h: top - JAR.foot,
      age: 0.35,
    },
  ]
  return {
    layers,
    tokens,
    thick,
    h: JAR.h,
    top,
    unit: shares ? null : unit,
    unitCents: shares ? null : Math.round(unit * 100),
    totalCents,
    goal: { y: line, cents: goalCents, slots },
    when: buildSchedule(layers, tokens),
  }
}

/**
 * Compute the complete token plan and pour schedule for `rawLayers`.
 * - Empty input returns zero tokens with an empty glass column.
 * - `shares: true` allocates 50 tokens (2% each) regardless of currency total.
 * - `goalCents > 0` sizes the glass to the goal and places the goal orbit line cleanly.
 * - `held` locks `{ unit, thick }` during live edits so the stack rises into headspace without rescaling.
 */
export function planJar(rawLayers: readonly PlanLayerInput[], opts: PlanJarOptions = {}): JarPlan {
  const shares = Boolean(opts.shares)
  const visible = rawLayers.filter((l) => l.cents > 0)
  const totalCents = visible.reduce((sum, l) => sum + l.cents, 0)

  if (visible.length === 0 || totalCents <= 0) {
    const goalLine =
      opts.goalCents && opts.goalCents > 0
        ? { y: JAR.h - JAR.head - JAR.gap / 2, cents: opts.goalCents, slots: 50 }
        : null
    return {
      layers: [],
      tokens: [],
      thick: 16,
      h: JAR.h,
      top: JAR.foot,
      unit: null,
      unitCents: null,
      totalCents: 0,
      goal: goalLine,
      when: { tokens: [], years: [] },
    }
  }

  if (opts.goalCents && opts.goalCents > 0) {
    return buildGoalPlan(visible[0]!, totalCents, opts.goalCents, shares)
  }

  const totalUnits = totalCents / 100
  const held = !shares && opts.held && opts.held.unit > 0 && opts.held.thick > 0 ? opts.held : null
  const requestedUnit = opts.unit && opts.unit > 0 ? opts.unit : null
  let unit = shares ? null : (held?.unit ?? requestedUnit ?? unitFor(totalUnits))
  let n = shares ? 50 : Math.max(visible.length, Math.round(totalUnits / unit!))

  const gapsTotal = JAR.gap * (visible.length - 1)
  let thick: number
  if (held && n <= MAX_JAR_TOKENS && JAR.foot + n * held.thick + gapsTotal <= JAR.h - 4) {
    thick = held.thick
  } else {
    if (held && !shares) {
      unit = requestedUnit ?? unitFor(totalUnits)
      n = Math.max(visible.length, Math.round(totalUnits / unit))
    }
    n = Math.min(MAX_JAR_TOKENS, n)
    thick = Math.min(16, (JAR.h - JAR.foot - JAR.head - gapsTotal) / n)
  }

  const counts = share(
    visible.map((l) => l.cents),
    n
  )
  const totalTokens = counts.reduce((a, b) => a + b, 0)
  if (!held) {
    thick = Math.min(16, (JAR.h - JAR.foot - JAR.head - gapsTotal) / totalTokens)
  }

  let y = JAR.foot
  const layers: PlannedLayer[] = []
  const tokens: PlannedToken[] = []

  visible.forEach((layer, i) => {
    const count = counts[i]!
    const age = visible.length > 1 ? 1 - i / (visible.length - 1) : 0.35
    layers.push({
      i,
      id: layer.id,
      label: layer.label,
      amountCents: layer.cents,
      n: count,
      y,
      h: count * thick,
      age,
    })
    for (let k = 0; k < count; k++) {
      const id = i * 100 + k
      tokens.push({
        year: i,
        k,
        age,
        y: y + thick * (k + 0.5),
        x: (hash(id) - 0.5) * 1.2,
        z: (hash(id + 0.5) - 0.5) * 1.2,
        turn: hash(id + 0.25) * 6.283,
        lean: hash(id + 0.6) * 6.283,
        last: false,
      })
    }
    y += count * thick + JAR.gap
  })

  if (tokens.length > 0) {
    const lastIdx = tokens.length - 1
    const lastTok = tokens[lastIdx]!
    tokens[lastIdx] = { ...lastTok, last: true, turn: 0, x: 0, z: 0 }
  }

  return {
    layers,
    tokens,
    thick,
    h: JAR.h,
    top: y - JAR.gap,
    unit,
    unitCents: unit === null ? null : Math.round(unit * 100),
    totalCents,
    goal: null,
    when: buildSchedule(layers, tokens),
  }
}
