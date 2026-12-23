import { JAR_PATINA_STOPS } from '../../publicCards/mint/alloys'
import { GLASS_INNER_RADIUS, SOLID_BASE_UNITS } from '../model'
import {
  getLoadedPileAtlas,
  POUR_COIN_HEIGHT,
  POUR_COIN_RADIUS,
  selectHeightClass,
} from './pourData'
import type { ThemePolarity } from '../../whereItWent/model'
import type { JarLayoutModel, LayerMix } from '../model'
import type { BakedCoin, BakedNote, DecodedPileAtlas } from './pourData'
import type { CoinPose, ColumnFrame, DiscPose, NotePose } from './types'

export interface DecodedCoin {
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  qx: number
  qy: number
  qz: number
  qw: number
  top: number
  vis: number
  seed: number
}

export interface DecodedNote {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  roll: number
  bend: number
  top: number
  vis: number
  seed: number
}

export interface LayerScene {
  layerIndex: number
  id: string
  label: string
  cents: number
  height: number
  discBottom: number
  discTop: number
  contentBottom: number
  contentTop: number
  midY: number
  mix: LayerMix
  oxidation: number
  patina: number
  isYear: boolean
  alloyTone: number
  coins: DecodedCoin[]
  notes: DecodedNote[]
}

export interface ColumnScene {
  theme: ThemePolarity
  layout: JarLayoutModel
  layers: LayerScene[]
  columnHeight: number
  goodPricesCents: ReadonlyArray<number | null>
  /** Index of the single hero coin that lands and spins down during 6200..6800 ms. */
  lastCoinRef: { layerIndex: number; coinIndex: number } | null
}

const MAX_RENDER_COINS = 1580
const COIN_HH = POUR_COIN_HEIGHT * 0.5
const GRAVITY = 5300
const NOTE_GRAVITY = 1350
const GLASS_GLANCE_R = 88.0

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x))
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t)
  return 1 - u * u * u
}

interface Quat {
  x: number
  y: number
  z: number
  w: number
}

function quatMul(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  }
}

function quatFromAxisAngle(ax: number, ay: number, az: number, angle: number): Quat {
  const len = Math.hypot(ax, ay, az) || 1
  const half = angle * 0.5
  const s = Math.sin(half) / len
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(half) }
}

function quatNormalize(q: Quat): Quat {
  const len = Math.hypot(q.x, q.y, q.z, q.w) || 1
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len }
}

/** Build a quaternion rotating local +Y to unit normal `(nx, ny, nz)` with a deterministic Y spin. */
function normalAndSpinToQuat(nx: number, ny: number, nz: number, spinRad: number): Quat {
  const len = Math.hypot(nx, ny, nz) || 1
  const ux = nx / len
  const uy = ny / len
  const uz = nz / len
  let align: Quat
  if (uy > 0.9999) {
    align = { x: 0, y: 0, z: 0, w: 1 }
  } else if (uy < -0.9999) {
    align = { x: 1, y: 0, z: 0, w: 0 }
  } else {
    const w = 1 + uy
    const ql = Math.hypot(uz, -ux, w) || 1
    align = { x: uz / ql, y: 0, z: -ux / ql, w: w / ql }
  }
  const spin = quatFromAxisAngle(0, 1, 0, spinRad)
  return quatNormalize(quatMul(align, spin))
}

function quatUp(q: Quat): readonly [number, number, number] {
  const { x, y, z, w } = q
  return [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)]
}

/** Patina growth curve across jar years (2026 0.03 -> 2023 0.60 -> 2021 0.85 via JAR_PATINA_STOPS). */
function yearPatinaGrowth(layout: JarLayoutModel, label: string, oxidation: number): number {
  if (!layout.isYearStack || layout.toYear === null || layout.sinceYear === null) {
    return 0
  }
  const yr = Number.parseInt(label.trim(), 10)
  if (!Number.isFinite(yr)) return 0.03 + clamp01(oxidation) * 0.82
  const span = Math.max(1, layout.toYear - layout.sinceYear)
  const ageFrac = clamp01((layout.toYear - yr) / span)
  const scaled = ageFrac * (JAR_PATINA_STOPS.length - 1)
  const lo = Math.floor(scaled)
  const hi = Math.min(JAR_PATINA_STOPS.length - 1, lo + 1)
  const f = scaled - lo
  return JAR_PATINA_STOPS[lo]! * (1 - f) + JAR_PATINA_STOPS[hi]! * f
}

/** Top-anchored vertical stretch matching `bake-pour.mjs` exactly so top coins stay flush at `targetH`. */
function stretchCoinY(y: number, clsHeight: number, targetHeight: number): number {
  if (Math.abs(targetHeight - clsHeight) < 0.05) return y
  const denom = Math.max(1, clsHeight - COIN_HH)
  return Math.max(COIN_HH, (y * (targetHeight - COIN_HH)) / denom)
}

/**
 * Build the pure geometric scene for a `JarLayoutModel` from the lazy-loaded 25-height-class
 * Rapier3D atlas (`piles.bin`). Zero pile slicing, zero dark core cylinders, zero coins inside
 * `notes` layers, and horizontal X-mirroring (never 67-deg rotation) when adjacent layers share a
 * height class so front-wall coverage remains intact.
 */
export function buildColumnScene(
  layout: JarLayoutModel,
  theme: ThemePolarity,
  opts?: {
    atlas?: DecodedPileAtlas | null
    goodPricesCents?: ReadonlyArray<number | null>
  }
): ColumnScene {
  const atlas = opts?.atlas ?? getLoadedPileAtlas()
  const goodPricesCents = opts?.goodPricesCents ?? []

  // Track every occurrence of each baked height class across the entire jar (not just neighbors!)
  // so no two layers (e.g. 2019, 2021, 2023) ever repeat the same coin or note pile.
  const classOccurrences = new Map<string, number>()

  const layers: LayerScene[] = layout.layers.map((layer, idx) => {
    const patina = yearPatinaGrowth(layout, layer.label, layer.oxidation)
    const coins: DecodedCoin[] = []
    const notes: DecodedNote[] = []

    if (atlas) {
      const { cls, stretch } = selectHeightClass(atlas, layer.mix, layer.height)
      const classKey = `${layer.mix === 'notes' ? 'notes' : 'coins'}:${cls.height}`
      const occ = classOccurrences.get(classKey) ?? 0
      classOccurrences.set(classKey, occ + 1)

      // Distinct rigid-isometry transform per occurrence (preserves exact pairwise & glass-wall clearance):
      // occ 0 & 1 keep the unrotated/X-mirrored front face; further repeats step azimuthally around Y.
      const mirrorX = occ % 2 === 1
      const sx = mirrorX ? -1 : 1
      const rotY =
        layer.mix === 'notes'
          ? Math.floor(occ / 2) % 2 === 1
            ? Math.PI
            : 0
          : occ <= 1
            ? 0
            : occ === 2
              ? -0.46
              : occ === 3
                ? 0.52
                : ((occ - 1) * 2.399963229728653) % (Math.PI * 2)
      const cosR = Math.cos(rotY)
      const sinR = Math.sin(rotY)

      if (layer.mix !== 'notes') {
        const srcCoins: readonly BakedCoin[] = cls.coins
        for (let i = 0; i < srcCoins.length; i++) {
          const c = srcCoins[i]!
          const mx = c.x * sx
          const mz = c.z
          const mnx = c.nx * sx
          const mnz = c.nz
          const fx = mx * cosR - mz * sinR
          const fz = mx * sinR + mz * cosR
          const fnx = mnx * cosR - mnz * sinR
          const fnz = mnx * sinR + mnz * cosR
          const fy = stretchCoinY(c.y, cls.height, layer.height)
          const rad = Math.hypot(fx, fz)
          const clampR = GLASS_INNER_RADIUS - 0.1
          let cx = fx
          let cz = fz
          if (rad > clampR) {
            cx *= clampR / rad
            cz *= clampR / rad
          }
          const seed = (c.seed + idx * 0.137 + occ * 0.293) % 1
          const q = normalAndSpinToQuat(fnx, c.ny, fnz, seed * Math.PI * 2)
          const sinY = Math.sqrt(Math.max(0, 1 - c.ny * c.ny))
          const halfY = POUR_COIN_RADIUS * sinY + COIN_HH * Math.abs(c.ny)
          coins.push({
            x: cx,
            y: fy,
            z: cz,
            nx: fnx,
            ny: c.ny,
            nz: fnz,
            qx: q.x,
            qy: q.y,
            qz: q.z,
            qw: q.w,
            top: Math.min(layer.height, fy + halfY),
            vis: c.vis,
            seed,
          })
        }
        coins.sort((a, b) => a.top - b.top)
      } else {
        // Pure crinkled 5-plate cotton notes (ZERO coins inside a notes layer!)
        const srcNotes: readonly BakedNote[] = cls.notes
        for (let i = 0; i < srcNotes.length; i++) {
          const nt = srcNotes[i]!
          const fy = nt.y * stretch
          const mx = nt.x * sx
          const mz = nt.z
          const rx = mx * cosR - mz * sinR
          const rz = mx * sinR + mz * cosR
          notes.push({
            x: rx,
            y: Math.max(1.2, Math.min(layer.height - 1.2, fy)),
            z: rz,
            yaw: (mirrorX ? -nt.yaw : nt.yaw) + rotY,
            pitch: nt.pitch,
            roll: mirrorX ? -nt.roll : nt.roll,
            bend: nt.bend,
            top: Math.min(layer.height, fy + Math.max(1.6, nt.top - nt.y)),
            vis: nt.vis,
            seed: (nt.seed + idx * 0.173 + occ * 0.311) % 1,
          })
        }
        notes.sort((a, b) => a.top - b.top)
      }
    }

    return {
      layerIndex: idx,
      id: layer.id,
      label: layer.label,
      cents: layer.cents,
      height: layer.height,
      discBottom: layer.discBottom,
      discTop: layer.discTop,
      contentBottom: layer.contentBottom,
      contentTop: layer.contentTop,
      midY: layer.midY,
      mix: layer.mix,
      oxidation: layer.oxidation,
      patina,
      isYear: layer.isYear,
      alloyTone: layer.alloyTone,
      coins,
      notes,
    }
  })

  // Respect GPU instance capacity across extreme 8-layer tall stacks without opening front gaps
  const totalCoins = layers.reduce((acc, l) => acc + l.coins.length, 0)
  if (totalCoins > MAX_RENDER_COINS) {
    const ratio = MAX_RENDER_COINS / totalCoins
    for (const l of layers) {
      if (l.coins.length > 60) {
        const keep = Math.max(60, Math.floor(l.coins.length * ratio))
        const step = l.coins.length / keep
        const sampled: DecodedCoin[] = []
        for (let i = 0; i < keep; i++) {
          sampled.push(l.coins[Math.min(l.coins.length - 1, Math.floor(i * step))]!)
        }
        l.coins = sampled
      }
    }
  }

  // Pick the highest front-visible coin in the newest coin layer for the 6200..6800 spin-down
  let lastCoinRef: { layerIndex: number; coinIndex: number } | null = null
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i]!
    if (l.coins.length === 0) continue
    let bestIdx = l.coins.length - 1
    let bestScore = -Infinity
    const startSearch = Math.max(0, l.coins.length - 16)
    for (let ci = startSearch; ci < l.coins.length; ci++) {
      const c = l.coins[ci]!
      // Prefer a coin right at the top surface and visible toward the front center
      const score = c.top * 2.0 + c.z * 0.25 - Math.abs(c.x) * 0.12
      if (score > bestScore) {
        bestScore = score
        bestIdx = ci
      }
    }
    lastCoinRef = { layerIndex: i, coinIndex: bestIdx }
    break
  }

  return {
    theme,
    layout,
    layers,
    columnHeight: layout.columnHeight,
    goodPricesCents,
    lastCoinRef,
  }
}

/** Compute parabolic fall duration T (seconds) under g = 5300 u/s^2 with mild initial push v0 = -120. */
function coinFlightDurationSec(dropH: number): number {
  const h = Math.max(4, dropH)
  const v0Down = 120
  return (-v0Down + Math.sqrt(v0Down * v0Down + 2 * GRAVITY * h)) / GRAVITY
}

/** Deterministic tumble axis and angular speed w in [12, 30] rad/s from coin seed. */
function coinTumbleParams(seed: number): { ax: number; ay: number; az: number; w: number } {
  const a1 = seed * 6.2831853 * 3.7
  const a2 = seed * 6.2831853 * 7.3 + 1.1
  const ax = Math.cos(a1) * Math.cos(a2)
  const ay = Math.sin(a2) * 0.45
  const az = Math.sin(a1) * Math.cos(a2)
  const w = 12 + ((seed * 19.37) % 1) * 18 // [12, 30] rad/s
  return { ax, ay, az, w }
}

/**
 * Evaluate one falling coin's exact (x, y, z, quat) at elapsed time `elapsedSec` since release
 * from the jar mouth (`mouthY`).
 * - Linear (x, z) from mouth to rest; 20% of coins (`seed < 0.20`) glance once off inner glass at r = 88.
 * - Parabolic y = mouthY - 120*s - 0.5*5300*s^2 reaching restY at exact s = T.
 * - Tumble q = q_rest * exp(axis * w * (T - s) / 2) reaching exact q_rest on impact.
 * - Landing rattle: 1.8 units & 5 deg damped completely to zero within 160 ms.
 */
function evalCoinDrop(
  c: DecodedCoin,
  restY: number,
  mouthY: number,
  elapsedSec: number
): { x: number; y: number; z: number; q: Quat; landed: boolean } {
  const restQ: Quat = { x: c.qx, y: c.qy, z: c.qz, w: c.qw }
  const dropH = Math.max(12, mouthY - restY)
  const T = coinFlightDurationSec(dropH)

  if (elapsedSec <= 0) {
    const tp = coinTumbleParams(c.seed)
    const spin = quatFromAxisAngle(tp.ax, tp.ay, tp.az, tp.w * T)
    return {
      x: c.x * 0.36,
      y: mouthY,
      z: c.z * 0.36,
      q: quatNormalize(quatMul(restQ, spin)),
      landed: false,
    }
  }

  if (elapsedSec < T) {
    const tau = elapsedSec / T
    const x0 = c.x * 0.36
    const z0 = c.z * 0.36
    let x: number
    let z: number

    // 20% of coins glance cleanly off the inner glass wall at r = 88 mid-flight
    if (c.seed < 0.2) {
      const rRest = Math.hypot(c.x, c.z)
      const ux = rRest > 0.5 ? c.x / rRest : Math.cos(c.seed * 31.4)
      const uz = rRest > 0.5 ? c.z / rRest : Math.sin(c.seed * 31.4)
      const gx = ux * GLASS_GLANCE_R
      const gz = uz * GLASS_GLANCE_R
      const tauG = 0.48
      if (tau < tauG) {
        const u = tau / tauG
        x = x0 + (gx - x0) * u
        z = z0 + (gz - z0) * u
      } else {
        const u = (tau - tauG) / (1 - tauG)
        x = gx + (c.x - gx) * u
        z = gz + (c.z - gz) * u
      }
    } else {
      x = x0 + (c.x - x0) * tau
      z = z0 + (c.z - z0) * tau
    }

    const y = Math.max(restY, mouthY - 120 * elapsedSec - 0.5 * GRAVITY * elapsedSec * elapsedSec)
    const tp = coinTumbleParams(c.seed)
    // Reaches exact q_rest when T - s == 0
    const spin = quatFromAxisAngle(tp.ax, tp.ay, tp.az, tp.w * (T - elapsedSec))
    return { x, y, z, q: quatNormalize(quatMul(restQ, spin)), landed: false }
  }

  // Landing rattle: 1.8 units & 5 deg, gone cleanly within 160 ms
  const rattleSec = elapsedSec - T
  const RATTLE_DUR = 0.16
  if (rattleSec < RATTLE_DUR) {
    const u = rattleSec / RATTLE_DUR
    const env = Math.pow(1 - u, 1.8)
    const dy = 1.8 * env * Math.abs(Math.sin(u * Math.PI * 2.2))
    const rockAng = ((5 * Math.PI) / 180) * env * Math.sin(u * Math.PI * 3.0)
    const rockA = c.seed * Math.PI * 2
    const rockQ = quatFromAxisAngle(Math.cos(rockA), 0, Math.sin(rockA), rockAng)
    return {
      x: c.x,
      y: restY + dy,
      z: c.z,
      q: quatNormalize(quatMul(rockQ, restQ)),
      landed: true,
    }
  }

  return { x: c.x, y: restY, z: c.z, q: restQ, landed: true }
}

/**
 * Evaluate one falling cotton note's flight with Opus's exact sway (`22 e sin`) and roll
 * (`35 deg e cos`) where `e = (1 - tau)^0.6`, both strictly zero at rest (`tau = 1`).
 */
function evalNoteDrop(
  nt: DecodedNote,
  restY: number,
  mouthY: number,
  elapsedSec: number,
  maxDurSec: number
): { x: number; y: number; z: number; roll: number; landed: boolean } {
  const dropH = Math.max(12, mouthY - restY)
  const v0Down = 40
  const naturalT = (-v0Down + Math.sqrt(v0Down * v0Down + 2 * NOTE_GRAVITY * dropH)) / NOTE_GRAVITY
  const T = Math.min(maxDurSec, naturalT)
  if (elapsedSec <= 0) {
    const e = 1
    const phase = nt.seed * 6.2831853
    return {
      x: nt.x * 0.4 + 22 * e * Math.sin(phase),
      y: mouthY,
      z: nt.z * 0.4,
      roll: nt.roll + ((35 * Math.PI) / 180) * e * Math.cos(phase),
      landed: false,
    }
  }
  if (elapsedSec >= T) {
    return { x: nt.x, y: restY, z: nt.z, roll: nt.roll, landed: true }
  }
  const tau = elapsedSec / T
  const e = Math.pow(1 - tau, 0.6)
  const phase = tau * 10.5 + nt.seed * 6.2831853
  const swayX = 22 * e * Math.sin(phase)
  const dRoll = ((35 * Math.PI) / 180) * e * Math.cos(phase)
  let x = nt.x * (0.4 + 0.6 * tau) + swayX
  const z = nt.z * (0.4 + 0.6 * tau)
  // Keep note centre inside inner radius so corners never clip outside glass wall while swaying
  const r = Math.hypot(x, z)
  if (r > 26) {
    x *= 26 / r
  }
  const y = restY + dropH * (1 - tau * tau)
  return { x, y, z, roll: nt.roll + dRoll, landed: false }
}

/**
 * Evaluate the hero final coin (6200..6800 ms): short 140 ms drop onto the top of the pile
 * followed by a 460 ms Euler's-disk spin-down with tilt ~ (1 - u)^(1/3) and spin phase ~ 1 - (1 - u)^(5/6).
 */
function evalLastCoinSpinDown(
  c: DecodedCoin,
  restY: number,
  mouthY: number,
  tMs: number
): { x: number; y: number; z: number; q: Quat; landed: boolean } {
  const restQ: Quat = { x: c.qx, y: c.qy, z: c.qz, w: c.qw }
  const DROP_START = 6200
  const SPIN_START = 6340
  const SPIN_END = 6800
  const INIT_TILT = 0.56 // ~32 deg initial Euler's-disk wobble angle

  if (tMs < SPIN_START) {
    const tau = clamp01((tMs - DROP_START) / (SPIN_START - DROP_START))
    const x = c.x * (0.45 + 0.55 * tau)
    const z = c.z * (0.45 + 0.55 * tau)
    const y =
      restY + POUR_COIN_RADIUS * Math.sin(INIT_TILT) * 0.48 + (mouthY - restY) * (1 - tau * tau)
    const tiltQ = quatFromAxisAngle(1, 0, 0, INIT_TILT)
    const preSpin = quatFromAxisAngle(0, 1, 0, (1 - tau) * Math.PI * 2.5)
    return { x, y, z, q: quatNormalize(quatMul(quatMul(preSpin, tiltQ), restQ)), landed: false }
  }

  if (tMs < SPIN_END) {
    const u = clamp01((tMs - SPIN_START) / (SPIN_END - SPIN_START))
    const rem = 1 - u
    const tilt = INIT_TILT * Math.pow(rem, 1 / 3)
    const spinPhase = 9.0 * Math.PI * 2 * (1 - Math.pow(rem, 5 / 6))
    // Precessing rim-contact wobble: coin rolls cleanly on top of the pile, settling into exact restQ
    const ax = Math.cos(spinPhase)
    const az = Math.sin(spinPhase)
    const wobbleQ = quatFromAxisAngle(ax, 0, az, tilt)
    const liftY = POUR_COIN_RADIUS * Math.sin(tilt) * 0.48
    return {
      x: c.x,
      y: restY + liftY,
      z: c.z,
      q: quatNormalize(quatMul(wobbleQ, restQ)),
      landed: true,
    }
  }

  return { x: c.x, y: restY, z: c.z, q: restQ, landed: true }
}

/** Allocate `totalSpan` ms across layers proportional to `height^0.6`, clamped to `>= minDur` ms. */
function computePourLayerWindows(
  layers: readonly LayerScene[],
  startMs: number,
  totalSpanMs: number,
  minDurMs = 380
): Array<{ start: number; dur: number }> {
  const n = layers.length
  if (n === 0) return []
  const effMin = Math.min(minDurMs, totalSpanMs / n)
  const weights = layers.map((l) => Math.pow(Math.max(30, l.height), 0.6))
  const fixed = new Array<boolean>(n).fill(false)
  const durs = new Array<number>(n).fill(0)
  let remMs = totalSpanMs

  for (let pass = 0; pass < n; pass++) {
    let remW = 0
    for (let i = 0; i < n; i++) {
      if (!fixed[i]) remW += weights[i]!
    }
    let clamped = false
    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue
      const d = remW > 0 ? remMs * (weights[i]! / remW) : remMs / n
      if (d < effMin) {
        durs[i] = effMin
        fixed[i] = true
        remMs -= effMin
        clamped = true
      }
    }
    if (!clamped) break
  }

  let freeW = 0
  for (let i = 0; i < n; i++) {
    if (!fixed[i]) freeW += weights[i]!
  }
  for (let i = 0; i < n; i++) {
    if (fixed[i]) continue
    durs[i] = freeW > 0 ? remMs * (weights[i]! / freeW) : remMs
  }

  const windows: Array<{ start: number; dur: number }> = []
  let cursor = startMs
  for (let i = 0; i < n; i++) {
    const dur = durs[i]!
    windows.push({ start: cursor, dur })
    cursor += dur
  }
  return windows
}

function computeGoodsCounts(totalCents: number, prices: ReadonlyArray<number | null>): number[] {
  return prices.map((p) => (p !== null && p > 0 ? totalCents / p : 0))
}

export interface PourBurst {
  layerIndex: number
  startMs: number
  isLarge: boolean
}

export interface PoseOptions {
  /** Opening settle animation elapsed ms (0..870), or null when resting/looping. */
  openingMs?: number | null
  /** Active interactive pour bursts (e.g., user tapped +100 or +1,000). */
  bursts?: readonly PourBurst[]
  /** Current clock ms used when evaluating `bursts`. */
  nowMs?: number
}

/**
 * Pure frame pose generator for both live animation and deterministic PNG/GIF/MP4 export:
 * - `0..1200 ms`: Hold (exact finished resting frame; frame 0 === frame 8000).
 * - `1200..2100 ms`: Physics rewind (pieces accelerate UP out of the mouth, newest year first,
 *   figures and goods counts run down in lockstep).
 * - `2100..2400 ms`: Empty glass (clear base, zero opaque pixels inside, figures at zero).
 * - `2400..6200 ms`: Physics pour oldest to newest (duration ~ height^0.6, >= 380 ms/layer;
 *   brass rings bounce 3 u & press pile 1.2% for 90 ms; parabolic drop g = 5300, tumble w 12..30,
 *   20% glass glance at r = 88, 1.8 u / 5 deg landing rattle; notes sway 22 e sin & roll 35 deg e cos).
 * - `6200..6800 ms`: Final hero coin lands on top and spins down like a dropped coin (Euler's disk).
 * - `6800..8000 ms`: Hold (identical to frame 0).
 * The scale item stays stationary on the table throughout the entire 8.00 s loop (`objectDropY = 0, objectAlpha = 1`).
 */
export function poseScene(
  scene: ColumnScene,
  ms: number,
  dim: readonly number[] = [],
  opts?: PoseOptions
): ColumnFrame {
  const { layout, layers, columnHeight, theme, goodPricesCents, lastCoinRef } = scene
  const n = layers.length
  const t = ((ms % 8000) + 8000) % 8000
  const isRestingLoop = ms === 0 || t <= 1200 || t >= 6800
  const mouthY = columnHeight + 38

  // Opening settle animation on initial page load (3.5u gaps closing bottom-up over 870ms)
  const openingMs = opts?.openingMs ?? null
  const isOpening = openingMs !== null && openingMs >= 0 && openingMs < 870
  const layerGapOffset = new Array<number>(n).fill(0)
  let openingSweep: number | null = null
  if (isOpening && n > 0) {
    let accGap = 0
    for (let i = 0; i < n; i++) {
      const start = i * 70
      const p = easeOutCubic((openingMs - start) / 360)
      accGap += 3.5 * (1 - p)
      layerGapOffset[i] = accGap
    }
    if (openingMs >= 180) {
      openingSweep = clamp01((openingMs - 180) / 620)
    }
  }

  // 1. Resting / opening hold (0..1200 ms and 6800..8000 ms)
  if (isRestingLoop) {
    const coins: CoinPose[] = []
    const notes: NotePose[] = []
    const discs: DiscPose[] = []
    const layerCents = layers.map((l) => l.cents)

    const nowMs = opts?.nowMs ?? 0
    const activeBursts = (opts?.bursts ?? []).filter((b) => nowMs - b.startMs < 1100)

    for (let i = 0; i < n; i++) {
      const l = layers[i]!
      const d = dim[i] ?? 0
      const gap = layerGapOffset[i]!

      let liftAbove = 0
      for (const b of activeBursts) {
        if (b.layerIndex < i) {
          const e = clamp01((nowMs - b.startMs) / 420)
          liftAbove += 6 * Math.sin(e * Math.PI)
        }
      }

      const discY = l.discBottom + gap + liftAbove
      const contentY = l.contentBottom + gap + liftAbove
      discs.push({ layerIndex: i, label: l.label, y: discY, alpha: 1, dim: d })

      const myBurst = activeBursts.filter((b) => b.layerIndex === i).at(-1)
      const burstCoinCount = myBurst ? (myBurst.isLarge ? 12 : 7) : 0
      const burstNoteCount = myBurst && myBurst.isLarge ? 2 : 0

      for (let ci = 0; ci < l.coins.length; ci++) {
        const c = l.coins[ci]!
        if (myBurst && ci >= l.coins.length - burstCoinCount) {
          const k = ci - (l.coins.length - burstCoinCount)
          const elapsedSec = (nowMs - myBurst.startMs - k * 42) / 1000
          if (elapsedSec < 0) continue
          const pose = evalCoinDrop(c, contentY + c.y, mouthY, elapsedSec)
          const [unx, uny, unz] = quatUp(pose.q)
          coins.push({
            layerIndex: i,
            x: pose.x,
            y: pose.y,
            z: pose.z,
            nx: unx,
            ny: uny,
            nz: unz,
            qx: pose.q.x,
            qy: pose.q.y,
            qz: pose.q.z,
            qw: pose.q.w,
            oxidation: l.oxidation,
            patina: l.patina,
            vis: c.vis,
            isYear: l.isYear,
            alloyTone: l.alloyTone as CoinPose['alloyTone'],
            seed: c.seed,
            scale: 1,
            dim: d,
          })
          continue
        }
        coins.push({
          layerIndex: i,
          x: c.x,
          y: contentY + c.y,
          z: c.z,
          nx: c.nx,
          ny: c.ny,
          nz: c.nz,
          qx: c.qx,
          qy: c.qy,
          qz: c.qz,
          qw: c.qw,
          oxidation: l.oxidation,
          patina: l.patina,
          vis: c.vis,
          isYear: l.isYear,
          alloyTone: l.alloyTone as CoinPose['alloyTone'],
          seed: c.seed,
          scale: 1,
          dim: d,
        })
      }

      for (let ni = 0; ni < l.notes.length; ni++) {
        const nt = l.notes[ni]!
        if (myBurst && burstNoteCount > 0 && ni >= l.notes.length - burstNoteCount) {
          const k = ni - (l.notes.length - burstNoteCount)
          const elapsedSec = (nowMs - myBurst.startMs - (4 + k * 2) * 45) / 1000
          if (elapsedSec < 0) continue
          const pose = evalNoteDrop(nt, contentY + nt.y, mouthY, elapsedSec, 0.55)
          notes.push({
            layerIndex: i,
            x: pose.x,
            y: pose.y,
            z: pose.z,
            yaw: nt.yaw,
            pitch: nt.pitch,
            roll: pose.roll,
            bend: nt.bend,
            vis: nt.vis,
            seed: nt.seed,
            scale: 1,
            dim: d,
          })
          continue
        }
        notes.push({
          layerIndex: i,
          x: nt.x,
          y: contentY + nt.y,
          z: nt.z,
          yaw: nt.yaw,
          pitch: nt.pitch,
          roll: nt.roll,
          bend: nt.bend,
          vis: nt.vis,
          seed: nt.seed,
          scale: 1,
          dim: d,
        })
      }
    }

    const totalCents = layerCents.reduce((acc, c) => acc + c, 0)
    return {
      theme,
      columnHeight,
      coins,
      notes,
      discs,
      goalRingY: layout.goalTargetY,
      goalRingAlpha: layout.goalTargetY !== null ? 1 : 0,
      sweep: openingSweep,
      objectDropY: 0,
      objectAlpha: 1,
      amountAlpha: layers.map(() => 1),
      layerCents,
      displayTotalCents: totalCents,
      goodsCounts: computeGoodsCounts(totalCents, goodPricesCents),
      countProgress: 1,
      layout,
    }
  }

  // 2. Rewind (1200..2100 ms): pieces accelerate UP out of the mouth, newest year first
  if (t < 2100) {
    const REWIND_START = 1200
    const REWIND_SPAN = 900
    const exitY = columnHeight + 48
    const coins: CoinPose[] = []
    const notes: NotePose[] = []
    const discs: DiscPose[] = []
    const layerCents = new Array<number>(n).fill(0)
    const amountAlpha = new Array<number>(n).fill(1)

    // Partition rewind newest-first (i = n - 1 -> 0) with gentle overlap so pieces stream up briskly
    const perLayerStep = REWIND_SPAN / Math.max(1, n + 0.6)
    const perLayerDur = perLayerStep * 1.55

    for (let i = 0; i < n; i++) {
      const l = layers[i]!
      const d = dim[i] ?? 0
      const revIdx = n - 1 - i
      const winStart = REWIND_START + revIdx * perLayerStep
      const winEnd = Math.min(2095, winStart + perLayerDur)
      const winSpan = Math.max(80, winEnd - winStart)

      const pieceCount = l.coins.length + l.notes.length
      if (t <= winStart) {
        // Not rewinding yet: exact rest pose
        layerCents[i] = l.cents
        discs.push({ layerIndex: i, label: l.label, y: l.discBottom, alpha: 1, dim: d })
        for (const c of l.coins) {
          coins.push({
            layerIndex: i,
            x: c.x,
            y: l.contentBottom + c.y,
            z: c.z,
            nx: c.nx,
            ny: c.ny,
            nz: c.nz,
            qx: c.qx,
            qy: c.qy,
            qz: c.qz,
            qw: c.qw,
            oxidation: l.oxidation,
            patina: l.patina,
            vis: c.vis,
            isYear: l.isYear,
            alloyTone: l.alloyTone as CoinPose['alloyTone'],
            seed: c.seed,
            scale: 1,
            dim: d,
          })
        }
        for (const nt of l.notes) {
          notes.push({
            layerIndex: i,
            x: nt.x,
            y: l.contentBottom + nt.y,
            z: nt.z,
            yaw: nt.yaw,
            pitch: nt.pitch,
            roll: nt.roll,
            bend: nt.bend,
            vis: nt.vis,
            seed: nt.seed,
            scale: 1,
            dim: d,
          })
        }
        continue
      }

      if (t >= winEnd) {
        layerCents[i] = 0
        amountAlpha[i] = 0.25
        continue
      }

      const localMs = t - winStart
      let remainingPieces = 0

      // Top coins exit first (descending index)
      const cLen = l.coins.length
      const flightMs = Math.min(180, winSpan * 0.45)
      const launchSpan = Math.max(20, winSpan - flightMs)

      for (let ci = 0; ci < cLen; ci++) {
        const c = l.coins[ci]!
        const topRank = cLen > 1 ? (cLen - 1 - ci) / (cLen - 1) : 0
        const launchAt = topRank * launchSpan
        const restY = l.contentBottom + c.y
        if (localMs <= launchAt) {
          remainingPieces++
          coins.push({
            layerIndex: i,
            x: c.x,
            y: restY,
            z: c.z,
            nx: c.nx,
            ny: c.ny,
            nz: c.nz,
            qx: c.qx,
            qy: c.qy,
            qz: c.qz,
            qw: c.qw,
            oxidation: l.oxidation,
            patina: l.patina,
            vis: c.vis,
            isYear: l.isYear,
            alloyTone: l.alloyTone as CoinPose['alloyTone'],
            seed: c.seed,
            scale: 1,
            dim: d,
          })
        } else {
          const u = (localMs - launchAt) / flightMs
          if (u >= 1) continue
          const accel = u * u
          const x = c.x * (1 - 0.58 * accel)
          const z = c.z * (1 - 0.58 * accel)
          const y = restY + (exitY - restY) * accel
          const restQ: Quat = { x: c.qx, y: c.qy, z: c.qz, w: c.qw }
          const tp = coinTumbleParams(c.seed)
          const q = quatNormalize(
            quatMul(restQ, quatFromAxisAngle(tp.ax, tp.ay, tp.az, tp.w * u * 0.24))
          )
          const [unx, uny, unz] = quatUp(q)
          coins.push({
            layerIndex: i,
            x,
            y,
            z,
            nx: unx,
            ny: uny,
            nz: unz,
            qx: q.x,
            qy: q.y,
            qz: q.z,
            qw: q.w,
            oxidation: l.oxidation,
            patina: l.patina,
            vis: c.vis,
            isYear: l.isYear,
            alloyTone: l.alloyTone as CoinPose['alloyTone'],
            seed: c.seed,
            scale: 1 - 0.15 * accel,
            dim: d,
          })
        }
      }

      const nLen = l.notes.length
      for (let ni = 0; ni < nLen; ni++) {
        const nt = l.notes[ni]!
        const topRank = nLen > 1 ? (nLen - 1 - ni) / (nLen - 1) : 0
        const launchAt = topRank * launchSpan
        const restY = l.contentBottom + nt.y
        if (localMs <= launchAt) {
          remainingPieces++
          notes.push({
            layerIndex: i,
            x: nt.x,
            y: restY,
            z: nt.z,
            yaw: nt.yaw,
            pitch: nt.pitch,
            roll: nt.roll,
            bend: nt.bend,
            vis: nt.vis,
            seed: nt.seed,
            scale: 1,
            dim: d,
          })
        } else {
          const u = (localMs - launchAt) / flightMs
          if (u >= 1) continue
          const accel = u * u
          notes.push({
            layerIndex: i,
            x: nt.x * (1 - 0.5 * accel) + Math.sin(u * 8 + nt.seed * 6.28) * 14 * u,
            y: restY + (exitY - restY) * accel,
            z: nt.z * (1 - 0.5 * accel),
            yaw: nt.yaw,
            pitch: nt.pitch,
            roll: nt.roll + Math.cos(u * 8 + nt.seed * 6.28) * 0.45 * u,
            bend: nt.bend,
            vis: nt.vis,
            seed: nt.seed,
            scale: 1 - 0.12 * accel,
            dim: d,
          })
        }
      }

      // Brass ring lifts cleanly out right after its layer's pieces clear
      const discStart = winSpan * 0.65
      if (localMs < discStart) {
        discs.push({ layerIndex: i, label: l.label, y: l.discBottom, alpha: 1, dim: d })
      } else {
        const du = clamp01((localMs - discStart) / (winSpan - discStart))
        if (du < 0.98) {
          const accel = du * du
          discs.push({
            layerIndex: i,
            label: l.label,
            y: l.discBottom + (exitY - l.discBottom) * accel,
            alpha: clamp01(1 - du * 1.15),
            dim: d,
          })
        }
      }

      const frac = pieceCount > 0 ? remainingPieces / pieceCount : clamp01(1 - localMs / winSpan)
      layerCents[i] = remainingPieces === pieceCount ? l.cents : Math.round(l.cents * frac)
      amountAlpha[i] = 0.25 + 0.75 * frac
    }

    const totalCents = layerCents.reduce((acc, c) => acc + c, 0)
    const countProgress = layout.totalCents > 0 ? clamp01(totalCents / layout.totalCents) : 0
    return {
      theme,
      columnHeight,
      coins,
      notes,
      discs,
      goalRingY: layout.goalTargetY,
      goalRingAlpha: layout.goalTargetY !== null ? 0.75 : 0,
      sweep: null,
      objectDropY: 0,
      objectAlpha: 1,
      amountAlpha,
      layerCents,
      displayTotalCents: totalCents,
      goodsCounts: computeGoodsCounts(totalCents, goodPricesCents),
      countProgress,
      layout,
    }
  }

  // 3. Empty glass hold (2100..2400 ms): clear base, zero opaque pixels inside, stationary scale item
  if (t < 2400) {
    return {
      theme,
      columnHeight,
      coins: [],
      notes: [],
      discs: [],
      goalRingY: layout.goalTargetY,
      goalRingAlpha: layout.goalTargetY !== null ? 0.55 : 0,
      sweep: null,
      objectDropY: 0,
      objectAlpha: 1,
      amountAlpha: layers.map(() => 0.25),
      layerCents: layers.map(() => 0),
      displayTotalCents: 0,
      goodsCounts: computeGoodsCounts(0, goodPricesCents),
      countProgress: 0,
      layout,
    }
  }

  // 4. Pour oldest -> newest (2400..6200 ms) + hero last coin Euler's-disk spin-down (6200..6800 ms)
  const POUR_START = 2400
  const POUR_END = 6200
  const windows = computePourLayerWindows(layers, POUR_START, POUR_END - POUR_START, 380)

  // Precompute 1.2% vertical compression pulse (90 ms) applied to layers below each newly landed brass ring
  const RING_DROP_MS = 140
  const RING_BOUNCE_MS = 110
  const PRESS_DUR_MS = 90
  const layerPress = new Array<number>(n).fill(0)
  for (let upper = 1; upper < n; upper++) {
    const impactMs = windows[upper]!.start + RING_DROP_MS
    const el = t - impactMs
    if (el > 0 && el < PRESS_DUR_MS) {
      const pulse = 0.012 * Math.sin((el / PRESS_DUR_MS) * Math.PI)
      for (let lower = 0; lower < upper; lower++) {
        layerPress[lower] = Math.min(0.018, layerPress[lower]! + pulse)
      }
    }
  }

  const pressY = (y: number, press: number): number =>
    press > 0 ? SOLID_BASE_UNITS + (y - SOLID_BASE_UNITS) * (1 - press) : y

  const coins: CoinPose[] = []
  const notes: NotePose[] = []
  const discs: DiscPose[] = []
  const layerCents = new Array<number>(n).fill(0)
  const amountAlpha = new Array<number>(n).fill(0.25)

  for (let i = 0; i < n; i++) {
    const l = layers[i]!
    const win = windows[i]!
    const d = dim[i] ?? 0
    const press = layerPress[i]!

    if (t < win.start) continue

    const localMs = t - win.start

    // Brass ring drops in over 140 ms with a crisp 3-unit bounce over 110 ms
    let discY = l.discBottom
    let discAlpha = 1
    if (localMs < RING_DROP_MS) {
      const u = localMs / RING_DROP_MS
      discY = l.discBottom + 62 * (1 - u * u)
      discAlpha = clamp01(u * 2.5)
    } else if (localMs < RING_DROP_MS + RING_BOUNCE_MS) {
      const u = (localMs - RING_DROP_MS) / RING_BOUNCE_MS
      discY = l.discBottom + 3.0 * Math.exp(-u * 2.4) * Math.abs(Math.sin(u * Math.PI))
    }
    discs.push({
      layerIndex: i,
      label: l.label,
      y: pressY(discY, press),
      alpha: discAlpha,
      dim: d,
    })

    const spawnStart = 70
    // Ensure every piece in layer `i` finishes flight + 160 ms rattle strictly before 6200 ms
    const maxFlightMs = coinFlightDurationSec(Math.max(20, mouthY - l.contentBottom)) * 1000
    const latestSpawnAbs = Math.min(POUR_END - maxFlightMs - 170, win.start + win.dur * 0.78)
    const spawnSpan = Math.max(90, latestSpawnAbs - (win.start + spawnStart))

    let landedPieces = 0
    const totalPieces = l.coins.length + l.notes.length

    const cLen = l.coins.length
    for (let ci = 0; ci < cLen; ci++) {
      const c = l.coins[ci]!
      const isHeroLast =
        lastCoinRef !== null && lastCoinRef.layerIndex === i && lastCoinRef.coinIndex === ci

      if (isHeroLast) {
        if (t < 6200) continue
        const pose = evalLastCoinSpinDown(c, pressY(l.contentBottom + c.y, press), mouthY, t)
        if (pose.landed) landedPieces++
        const [unx, uny, unz] = quatUp(pose.q)
        coins.push({
          layerIndex: i,
          x: pose.x,
          y: pose.y,
          z: pose.z,
          nx: unx,
          ny: uny,
          nz: unz,
          qx: pose.q.x,
          qy: pose.q.y,
          qz: pose.q.z,
          qw: pose.q.w,
          oxidation: l.oxidation,
          patina: l.patina,
          vis: c.vis,
          isYear: l.isYear,
          alloyTone: l.alloyTone as CoinPose['alloyTone'],
          seed: c.seed,
          scale: 1,
          dim: d,
        })
        continue
      }

      const rank = cLen > 1 ? ci / (cLen - 1) : 0
      const spawnAt = spawnStart + rank * spawnSpan
      if (localMs < spawnAt) continue
      const elapsedSec = (localMs - spawnAt) / 1000
      const restY = pressY(l.contentBottom + c.y, press)
      const pose = evalCoinDrop(c, restY, mouthY, elapsedSec)
      if (pose.landed) landedPieces++
      const [unx, uny, unz] = quatUp(pose.q)
      coins.push({
        layerIndex: i,
        x: pose.x,
        y: pose.y,
        z: pose.z,
        nx: unx,
        ny: uny,
        nz: unz,
        qx: pose.q.x,
        qy: pose.q.y,
        qz: pose.q.z,
        qw: pose.q.w,
        oxidation: l.oxidation,
        patina: l.patina,
        vis: c.vis,
        isYear: l.isYear,
        alloyTone: l.alloyTone as CoinPose['alloyTone'],
        seed: c.seed,
        scale: 1,
        dim: d,
      })
    }

    const nLen = l.notes.length
    const noteSpawnSpan = Math.max(
      80,
      Math.min(spawnSpan, POUR_END - 420 - (win.start + spawnStart))
    )
    for (let ni = 0; ni < nLen; ni++) {
      const nt = l.notes[ni]!
      const rank = nLen > 1 ? ni / (nLen - 1) : 0
      const spawnAt = spawnStart + rank * noteSpawnSpan
      if (localMs < spawnAt) continue
      const elapsedSec = (localMs - spawnAt) / 1000
      const restY = pressY(l.contentBottom + nt.y, press)
      const maxDurSec = Math.max(0.24, (POUR_END - 40 - (win.start + spawnAt)) / 1000)
      const pose = evalNoteDrop(nt, restY, mouthY, elapsedSec, maxDurSec)
      if (pose.landed) landedPieces++
      notes.push({
        layerIndex: i,
        x: pose.x,
        y: pose.y,
        z: pose.z,
        yaw: nt.yaw,
        pitch: nt.pitch,
        roll: pose.roll,
        bend: nt.bend,
        vis: nt.vis,
        seed: nt.seed,
        scale: 1,
        dim: d,
      })
    }

    if (totalPieces === 0) {
      const frac = clamp01((localMs - spawnStart) / Math.max(100, win.dur * 0.75))
      layerCents[i] = frac >= 0.999 ? l.cents : Math.round(l.cents * frac)
      amountAlpha[i] = 0.25 + 0.75 * frac
    } else {
      const frac = landedPieces / totalPieces
      layerCents[i] = landedPieces >= totalPieces ? l.cents : Math.round(l.cents * frac)
      amountAlpha[i] = landedPieces > 0 ? 0.35 + 0.65 * frac : 0.25
    }
  }

  const displayTotalCents = layerCents.reduce((acc, c) => acc + c, 0)
  const countProgress = layout.totalCents > 0 ? clamp01(displayTotalCents / layout.totalCents) : 1
  const sweep = t >= 6340 && t < 6800 ? clamp01((t - 6340) / 460) : null

  return {
    theme,
    columnHeight,
    coins,
    notes,
    discs,
    goalRingY: layout.goalTargetY,
    goalRingAlpha: layout.goalTargetY !== null ? 1 : 0,
    sweep,
    objectDropY: 0,
    objectAlpha: 1,
    amountAlpha,
    layerCents,
    displayTotalCents,
    goodsCounts: computeGoodsCounts(displayTotalCents, goodPricesCents),
    countProgress,
    layout,
  }
}

/** Check if every piece in `frame` has settled at its exact resting position (used by tests). */
export function isFrameSettled(scene: ColumnScene, frame: ColumnFrame): boolean {
  const rest = poseScene(scene, 0)
  if (frame.coins.length !== rest.coins.length || frame.notes.length !== rest.notes.length) {
    return false
  }
  for (let i = 0; i < rest.coins.length; i++) {
    if (Math.abs(frame.coins[i]!.y - rest.coins[i]!.y) > 0.08) return false
  }
  for (let i = 0; i < rest.notes.length; i++) {
    if (Math.abs(frame.notes[i]!.y - rest.notes[i]!.y) > 0.08) return false
  }
  return frame.displayTotalCents === rest.displayTotalCents && frame.objectDropY <= 0.05
}
