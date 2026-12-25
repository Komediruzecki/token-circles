import { sampleDominoFall, sampleKeptRockDeg } from './fall'
import {
  BALL_R,
  buildOverflowArcSlots,
  buildRingSlots,
  computeCoinWorldPose,
  INNER_RING_SCALE,
  resolveDynamicRingPoses,
  RING_R,
  STANDING_TILT_DEG,
} from './ringLayout'
import type { CardLayoutModel, Money } from '../model'
import type { Metal } from '../tones'
import type { TrayFrame } from '../tray/types'
import type { CoinWorldPose, RingSlotGeometry, Vec3Tuple } from './ringLayout'

export const LOOP_DURATION_MS = 8000
export const GIF_STEP_MS = 50

export interface TimelineFrameSpec {
  timeMs: number
  delayMs: number
}

export interface StillStandingCoinState {
  slotIndex: number
  ringId: 0 | 1 | 2
  pose: CoinWorldPose
  /** Linear alloy index (0..11) at this instant. */
  metal: Metal
  /** Secondary alloy index to blend from (e.g. copper under patina -> target alloy). */
  fromMetal: Metal
  /** Blend factor 0..1 from `fromMetal` to `metal`. */
  metalBlend: number
  /** Patina growth [0..1] (sheds from 0.74 -> 0 on domino impact). */
  patina: number
  /** Baked ambient visibility [0..1] for specular occlusion between shingled coins. */
  visibility: number
  /** Icon atlas index 0..15 or -1. */
  faceIndex: number
  /** Seed [0..1] for deterministic per-coin patina & alloy jitter. */
  seed: number
  /** Dimming factor [0..1] when another group is isolated. */
  dim: number
  /** Coin radius and thickness (1.0x main ring, 0.58x inner ring, 0.88x overflow arc). */
  coinRadius: number
  coinThickness: number
  /** Current tilt angle in degrees (useful for tests & flat fallback). */
  tiltDeg: number
}

export interface SteppedReadout {
  /** Real remaining standing coin count after finished groups (e.g. 100, 71, 57, 48, 41, 35). */
  standingCount: number
  /** Real remaining money after finished groups (exact income - sum(fallenGroups)). */
  remainingMoney: Money
  /** True once overspent overflow has settled into the card's resting short state. */
  isShort: boolean
  /** 50 ms out / 70 ms in opacity for the stepped exchange. */
  alpha: number
}

export interface StillStandingPose {
  coins: StillStandingCoinState[]
  /** Polished copper satellite ball position in world space. */
  ballPos: Vec3Tuple
  ballVisible: boolean
  /** Inlaid center floor figure (0..100), or null when empty/overspent without kept count. */
  floorFigure: number | null
  /** Whether floor figure uses alert tint (overspent) vs kept tint. */
  floorTone: 'kept' | 'short' | 'neutral'
  /** Scale of the inlaid figure (1.0 = 150u single ring, 0.54 = 80u dual-orbit). */
  floorFigureScale: number
  /** True when rendering landscape dual-orbit (outer year + inner month). */
  dualOrbit: boolean
  /** True when overspent outer cuprite arc is present (zooms camera slightly wider). */
  hasOverflowArc: boolean
  /** Smooth camera zoom blend [0..1] when edits cross 100 coins so camera never jumps. */
  overflowCameraBlend?: number
  /** World-space anchor for "+N" overflow badge when overflowMore > 0. */
  moreAnchor: Vec3Tuple | null
  /** Per-row completion state (1 once row is visible at its true amount, 0 while hidden). */
  rowProgress: number[]
  /** Stepped standing kept coin count (never rolls fake intermediate digits). */
  standingCount: number
  /** Stepped real remaining figures & 50/70ms exchange alpha for headlines and money lines. */
  stepped: SteppedReadout
}

export interface LoopTimeline {
  readonly durationMs: number
  readonly mode: 'deal' | 'month-year'
  at(timeMs: number): TrayFrame
  gifSchedule(): TimelineFrameSpec[]
}

/** Cubic bezier ease matching `--ease-standard`: cubic-bezier(0.2, 0, 0, 1). */
export function easeStandard(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  let u = x
  for (let i = 0; i < 5; i++) {
    const inv = 1 - u
    const bx = 3 * inv * inv * u * 0.2 + u * u * u
    const dbx = 3 * inv * inv * 0.2 - 6 * inv * u * 0.2 + 3 * u * u
    if (Math.abs(dbx) < 1e-6) break
    u = Math.max(0, Math.min(1, u - (bx - x) / dbx))
  }
  const inv = 1 - u
  return 3 * inv * u * u + u * u * u
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x))
}

function layoutHasOverflow(layout: CardLayoutModel): boolean {
  return layout.overflow.length > 0 || layout.overflowMore > 0
}

function layoutKeyRows(layout: CardLayoutModel): number {
  if (layout.isEmpty) return 0
  const visibleRows = layout.rows.filter((r) => r.money[layout.lead] > 0 || r.tokens > 0).length
  const total = visibleRows + (layout.scale === 'income' ? 1 : 0)
  return Math.ceil(total / 2)
}

/** Check if primary and secondary layouts actually differ in ring splits. */
export function layoutsHaveDifferentSplits(
  primary: CardLayoutModel,
  secondary: CardLayoutModel | null
): boolean {
  if (!secondary) return false
  if (primary.keptTokens !== secondary.keptTokens) return true
  if (primary.overflow.length !== secondary.overflow.length) return true
  for (let i = 0; i < 100; i++) {
    const a = primary.cells[i]!
    const b = secondary.cells[i]!
    if (a.kind !== b.kind) return true
    const aTone = a.kind === 'spent' ? (primary.rows[a.rowIndex]?.tone ?? -1) : -1
    const bTone = b.kind === 'spent' ? (secondary.rows[b.rowIndex]?.tone ?? -1) : -1
    if (aTone !== bTone) return true
  }
  return false
}

/** Compute baked visibility [0.42..1.0] for each ring slot based on shingle crowding & face visibility. */
function slotVisibility(slot: RingSlotGeometry, tiltDeg: number): number {
  if (slot.kind === 'kept' || slot.kind === 'blank') {
    // Upright coins shield each other slightly on the interior side, bright exposed rim
    return slot.indexInGroup === 0 || slot.indexInGroup === slot.groupSize - 1 ? 0.96 : 0.84
  }
  // Uncovered lead coin of each run gets full studio reflections; shingled coins get subtle depth AO
  if (slot.indexInGroup === 0) return 1.0
  const open = clamp01((tiltDeg - 15) / 55)
  return 0.72 + 0.22 * open
}

function ballPosAtPhi(phiRad: number, radius = RING_R): Vec3Tuple {
  return {
    x: -radius * Math.sin(phiRad),
    y: BALL_R,
    z: radius * Math.cos(phiRad),
  }
}

/** Build the resting `StillStandingPose` for a layout (and optional dual-orbit secondary layout). */
export function buildRestingRunPose(
  layout: CardLayoutModel,
  faceIndexOf: (id: string) => number,
  dim?: readonly number[],
  secondaryForDualOrbit?: CardLayoutModel | null
): StillStandingPose {
  const dualOrbit = Boolean(
    secondaryForDualOrbit && layoutsHaveDifferentSplits(layout, secondaryForDualOrbit)
  )
  // In dual-orbit landscape mode, Opus specifies: year outside (1.0x), month inside (0.58x)
  const outerLayout =
    dualOrbit && secondaryForDualOrbit
      ? layout.lead === 'year'
        ? layout
        : secondaryForDualOrbit
      : layout
  const innerLayout =
    dualOrbit && secondaryForDualOrbit
      ? layout.lead === 'year'
        ? secondaryForDualOrbit
        : layout
      : null

  const outerRing = buildRingSlots(outerLayout, faceIndexOf, 1.0, 0)
  const overflowArc = buildOverflowArcSlots(layout, faceIndexOf)
  const coins: StillStandingCoinState[] = []

  const pushSlot = (slot: RingSlotGeometry, dimIdx: number) => {
    const pose = computeCoinWorldPose(
      slot.ringRadius,
      slot.coinRadius,
      slot.coinThickness,
      slot.phiRad,
      slot.restTiltDeg
    )
    const isKept = slot.kind === 'kept'
    coins.push({
      slotIndex: slot.slotIndex,
      ringId: slot.ringId,
      pose,
      metal: slot.metal,
      fromMetal: slot.metal,
      metalBlend: 1,
      patina: isKept ? 0.85 : slot.kind === 'short' ? 0.04 : 0.0,
      visibility: slotVisibility(slot, slot.restTiltDeg),
      faceIndex: slot.faceIndex,
      seed: slot.seed,
      dim: dim?.[dimIdx] ?? 0,
      coinRadius: slot.coinRadius,
      coinThickness: slot.coinThickness,
      tiltDeg: slot.restTiltDeg,
    })
  }

  for (let i = 0; i < outerRing.slots.length; i++) {
    pushSlot(outerRing.slots[i]!, i)
  }

  if (innerLayout) {
    const innerRing = buildRingSlots(innerLayout, faceIndexOf, INNER_RING_SCALE, 1)
    for (let i = 0; i < innerRing.slots.length; i++) {
      pushSlot(innerRing.slots[i]!, i)
    }
  }

  for (let k = 0; k < overflowArc.slots.length; k++) {
    pushSlot(overflowArc.slots[k]!, 100 + k)
  }

  const floorFigure = layout.isEmpty
    ? null
    : layout.scale === 'income'
      ? layout.kept[layout.lead] < 0
        ? layout.spentTokens
        : layout.keptTokens
      : (layout.rows[0]?.tokens ?? null)

  const floorTone: 'kept' | 'short' | 'neutral' = layout.isEmpty
    ? 'neutral'
    : layout.scale === 'income'
      ? layout.kept[layout.lead] < 0
        ? 'short'
        : 'kept'
      : 'neutral'

  const standingCount = layout.isEmpty ? 100 : layout.keptTokens

  return {
    coins,
    ballPos: ballPosAtPhi(0, RING_R),
    ballVisible: true,
    floorFigure,
    floorTone,
    floorFigureScale: dualOrbit ? 0.54 : 1.0,
    dualOrbit,
    hasOverflowArc: overflowArc.slots.length > 0 || layout.overflowMore > 0,
    moreAnchor: overflowArc.moreAnchor,
    rowProgress: layout.rows.map(() => 1),
    standingCount,
    stepped: {
      standingCount,
      remainingMoney: layout.kept,
      isShort: layout.scale === 'income' && layout.kept[layout.lead] < 0,
      alpha: 1,
    },
  }
}

export function restingFrame(
  layout: CardLayoutModel,
  faceIndexOf: (id: string) => number,
  dim?: readonly number[],
  rail?: boolean,
  secondaryForDualOrbit?: CardLayoutModel | null
): TrayFrame {
  const run = buildRestingRunPose(layout, faceIndexOf, dim, secondaryForDualOrbit)
  return {
    tokens: [],
    rowAlpha: layout.rows.map(() => 1),
    claimAlpha: 1,
    textAlpha: 1,
    dim,
    rail: rail ?? layoutHasOverflow(layout),
    keyRows: layoutKeyRows(layout),
    activeModel: layout,
    modelBlend: 0,
    secondaryModel: secondaryForDualOrbit ?? null,
    run,
  }
}

/**
 * Compute domino cascade start time (ms) for each spent coin in a ring, following Opus's formula:
 * - Beat per group `b = min(130, 900 / groups)` ms
 * - Stagger per coin `dt = min(60, (2650 - b * groups) / n)` ms (leaves >= 250 ms for last coin)
 */
function buildCascadeTiming(slots: readonly RingSlotGeometry[]): {
  startTimes: number[]
  fallDurMs: number
  lastImpactMs: number
} {
  const spentSlots = slots.filter((s) => s.kind === 'spent')
  const nSpent = spentSlots.length
  const fallDurMs = 250
  if (nSpent === 0) {
    return { startTimes: slots.map(() => 3000), fallDurMs, lastImpactMs: 5900 }
  }

  const spentGroups = new Set<number>()
  for (const s of spentSlots) spentGroups.add(s.groupIndex)
  const gCount = Math.max(1, spentGroups.size)

  const beatMs = Math.min(130, 900 / gCount)
  const staggerMs = Math.min(60, Math.max(8, (2650 - beatMs * gCount) / Math.max(1, nSpent)))

  const startTimes = new Array<number>(slots.length).fill(3000)
  let spentIdx = 0
  let maxEnd = 3000
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]!
    if (s.kind !== 'spent') continue
    const t0 = 3000 + s.groupIndex * beatMs + spentIdx * staggerMs
    startTimes[i] = t0
    if (t0 + fallDurMs > maxEnd) maxEnd = t0 + fallDurMs
    spentIdx += 1
  }

  // Scale gently if maxEnd slightly exceeds 5900ms so cascade always hits the first kept coin at 5900
  if (maxEnd > 5900) {
    const k = (5900 - 3000 - fallDurMs) / Math.max(1, maxEnd - 3000 - fallDurMs)
    for (let i = 0; i < slots.length; i++) {
      if (slots[i]!.kind === 'spent') {
        startTimes[i] = 3000 + (startTimes[i]! - 3000) * k
      }
    }
    maxEnd = 5900
  }

  return { startTimes, fallDurMs, lastImpactMs: Math.min(5900, maxEnd) }
}

function evaluateCascadeRing(
  slots: readonly RingSlotGeometry[],
  timing: { startTimes: number[]; fallDurMs: number; lastImpactMs: number },
  firstKeptIndex: number,
  t: number,
  rowCount: number
): {
  coins: StillStandingCoinState[]
  rowProgress: number[]
  fallenSpent: number
} {
  const spentSlots = slots.filter((s) => s.kind === 'spent')
  const nSpent = spentSlots.length
  const riseDur = 280
  const riseSpan = 1100 - riseDur
  const riseStep = nSpent > 1 ? riseSpan / (nSpent - 1) : 0

  const rowTotal = new Array<number>(rowCount).fill(0)
  const rowFallen = new Array<number>(rowCount).fill(0)
  for (const s of spentSlots) {
    if (s.rowIndex >= 0 && s.rowIndex < rowCount) {
      rowTotal[s.rowIndex] = rowTotal[s.rowIndex]! + 1
    }
  }

  const rawTilts = new Array<number>(slots.length)
  const patinas = new Array<number>(slots.length)
  const fromMetals = new Array<Metal>(slots.length)
  const metalBlends = new Array<number>(slots.length)
  let spentRank = 0
  let fallenSpent = 0

  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!
    let tiltDeg = slot.restTiltDeg
    let patina = slot.kind === 'kept' ? 0.85 : 0.0
    let fromMetal: Metal = slot.metal
    let metalBlend = 1.0

    if (slot.kind === 'spent') {
      const rank = spentRank++
      // Rewind lifts top-most coin (rank 0) FIRST so no coin lifts through a coin resting on top of it
      const riseStart = 1400 + rank * riseStep
      const fallStart = timing.startTimes[i]!

      let fallFrac = 1.0 // 1 = resting fallen, 0 = upright standing
      if (t < 1400 || t >= 6500) {
        fallFrac = 1.0
      } else if (t < 2500) {
        const uRise = clamp01((t - riseStart) / riseDur)
        fallFrac = 1.0 - easeStandard(uRise)
      } else if (t < 3000) {
        fallFrac = 0.0
      } else if (t < 6500) {
        const uFall = clamp01((t - fallStart) / timing.fallDurMs)
        fallFrac = sampleDominoFall(uFall)
      }

      // Interpolate tilt from 90 deg upright to restTiltDeg
      tiltDeg = STANDING_TILT_DEG - (STANDING_TILT_DEG - slot.restTiltDeg) * fallFrac

      // Patina returns as coins rise (1400..2500) and knocks cleanly off on domino impact (3000..5900)
      const patinaKeep = clamp01(1.0 - fallFrac / 0.52)
      patina = 0.85 * patinaKeep
      fromMetal = 9 // copper under verdigris
      metalBlend = clamp01(fallFrac / 0.45)

      const countContrib = clamp01(fallFrac)
      fallenSpent += countContrib
      if (slot.rowIndex >= 0 && slot.rowIndex < rowCount) {
        rowFallen[slot.rowIndex] = rowFallen[slot.rowIndex]! + countContrib
      }
    } else if (slot.kind === 'kept') {
      // First kept coin rocks gently within physical clearance against standing neighbors
      if (i === firstKeptIndex && t >= timing.lastImpactMs && t < 6500) {
        const rockU = clamp01((t - timing.lastImpactMs) / Math.max(200, 6500 - timing.lastImpactMs))
        tiltDeg = Math.max(85.5, Math.min(93.5, STANDING_TILT_DEG + sampleKeptRockDeg(rockU, 4.5)))
      } else {
        tiltDeg = STANDING_TILT_DEG
      }
      patina = 0.85
    }

    rawTilts[i] = tiltDeg
    patinas[i] = patina
    fromMetals[i] = fromMetal
    metalBlends[i] = metalBlend
  }

  // Enforce physical domino contact clearance across EVERY moving frame (zero interpenetration!)
  const solvedPoses = resolveDynamicRingPoses(slots, rawTilts, undefined, undefined, 0.08)

  const coins: StillStandingCoinState[] = new Array(slots.length)
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!
    const tiltDeg = rawTilts[i]!
    coins[i] = {
      slotIndex: slot.slotIndex,
      ringId: slot.ringId,
      pose: solvedPoses[i]!,
      metal: slot.metal,
      fromMetal: fromMetals[i]!,
      metalBlend: metalBlends[i]!,
      patina: patinas[i]!,
      visibility: slotVisibility(slot, tiltDeg),
      faceIndex: slot.faceIndex,
      seed: slot.seed,
      dim: 0,
      coinRadius: slot.coinRadius,
      coinThickness: slot.coinThickness,
      tiltDeg,
    }
  }

  const rowProgress = rowTotal.map((tot, idx) =>
    tot > 0 ? clamp01(rowFallen[idx]! / tot) : t < 1400 || t >= 6500 ? 1 : 0
  )

  return { coins, rowProgress, fallenSpent }
}

/**
 * Create the 8.00s signature Still Standing domino loop (or Month <-> Year morph loop on
 * single-ring portrait/phone when splits differ).
 *
 * Frame 0 === Frame 8000 (exact resting PNG).
 */
export function createLoopTimeline(
  primary: CardLayoutModel,
  secondary: CardLayoutModel | null,
  faceIndexOf: (id: string) => number,
  dualOrbitLandscape = false
): LoopTimeline {
  const rail = layoutHasOverflow(primary) || (secondary !== null && layoutHasOverflow(secondary))
  const keyRows = Math.max(layoutKeyRows(primary), secondary ? layoutKeyRows(secondary) : 0)
  const hasDiff = layoutsHaveDifferentSplits(primary, secondary)

  // Single-ring Month <-> Year morph loop (phone & portrait when real splits differ)
  if (hasDiff && secondary && !dualOrbitLandscape) {
    const pRing = buildRingSlots(primary, faceIndexOf, 1.0, 0)
    const sRing = buildRingSlots(secondary, faceIndexOf, 1.0, 0)
    const pOver = buildOverflowArcSlots(primary, faceIndexOf)
    const sOver = buildOverflowArcSlots(secondary, faceIndexOf)

    const at = (rawMs: number): TrayFrame => {
      const t = ((rawMs % LOOP_DURATION_MS) + LOOP_DURATION_MS) % LOOP_DURATION_MS
      let blend = 0
      if (t >= 3400 && t < 5800) {
        blend = 1
      } else if (t >= 2200 && t < 3400) {
        blend = easeStandard((t - 2200) / 1200)
      } else if (t >= 5800 && t < 7000) {
        blend = 1 - easeStandard((t - 5800) / 1200)
      }

      const useSec = blend >= 0.5
      const activeLayout = useSec ? secondary : primary
      const coins: StillStandingCoinState[] = []
      const rawPhis = new Array<number>(100)
      const rawTilts = new Array<number>(100)
      const localUs = new Array<number>(100)

      for (let i = 0; i < 100; i++) {
        const a = pRing.slots[i]!
        const b = sRing.slots[i]!
        // Stagger tilt & patina clockwise across transition window; interpolate phi synchronously
        // with global `blend` so angular spacing stays strictly monotonic with zero pinching or jumps.
        const localRaw =
          t >= 2200 && t < 3400
            ? clamp01((t - 2200 - i * 4.5) / 680)
            : t >= 5800 && t < 7000
              ? 1 - clamp01((t - 5800 - (99 - i) * 4.5) / 680)
              : blend
        const u = easeStandard(localRaw)
        localUs[i] = u
        rawPhis[i] = a.phiRad + (b.phiRad - a.phiRad) * blend
        rawTilts[i] = a.restTiltDeg + (b.restTiltDeg - a.restTiltDeg) * u
      }

      const solvedPoses = resolveDynamicRingPoses(pRing.slots, rawTilts, undefined, rawPhis, 0.1)

      for (let i = 0; i < 100; i++) {
        const a = pRing.slots[i]!
        const b = sRing.slots[i]!
        const u = localUs[i]!
        const tilt = rawTilts[i]!
        const pA = a.kind === 'kept' ? 0.85 : 0
        const pB = b.kind === 'kept' ? 0.85 : 0

        coins.push({
          slotIndex: i,
          ringId: 0,
          pose: solvedPoses[i]!,
          metal: b.metal,
          fromMetal: a.metal,
          metalBlend: u,
          patina: pA + (pB - pA) * u,
          visibility: slotVisibility(useSec ? b : a, tilt),
          faceIndex: useSec ? b.faceIndex : a.faceIndex,
          seed: a.seed,
          dim: 0,
          coinRadius: a.coinRadius,
          coinThickness: a.coinThickness,
          tiltDeg: tilt,
        })
      }

      const activeOver = useSec ? sOver : pOver
      for (let k = 0; k < activeOver.slots.length; k++) {
        const s = activeOver.slots[k]!
        const pose = computeCoinWorldPose(
          s.ringRadius,
          s.coinRadius,
          s.coinThickness,
          s.phiRad,
          s.restTiltDeg
        )
        coins.push({
          slotIndex: s.slotIndex,
          ringId: 2,
          pose,
          metal: 10,
          fromMetal: 10,
          metalBlend: 1,
          patina: 0.04,
          visibility: 0.9,
          faceIndex: s.faceIndex,
          seed: s.seed,
          dim: 0,
          coinRadius: s.coinRadius,
          coinThickness: s.coinThickness,
          tiltDeg: s.restTiltDeg,
        })
      }

      const standingCount = activeLayout.isEmpty ? 100 : activeLayout.keptTokens
      const floorFigure = activeLayout.isEmpty
        ? null
        : activeLayout.scale === 'income'
          ? activeLayout.kept[activeLayout.lead] < 0
            ? activeLayout.spentTokens
            : standingCount
          : (activeLayout.rows[0]?.tokens ?? null)

      let textAlpha = 1
      if (t >= 2600 && t < 2900) textAlpha = 1 - easeStandard((t - 2600) / 300)
      else if (t >= 2900 && t < 3200) textAlpha = easeStandard((t - 2900) / 300)
      else if (t >= 6200 && t < 6500) textAlpha = 1 - easeStandard((t - 6200) / 300)
      else if (t >= 6500 && t < 6800) textAlpha = easeStandard((t - 6500) / 300)

      return {
        tokens: [],
        rowAlpha: activeLayout.rows.map(() => textAlpha),
        claimAlpha: textAlpha,
        textAlpha,
        rail,
        keyRows,
        activeModel: activeLayout,
        modelBlend: blend,
        secondaryModel: secondary,
        run: {
          coins,
          ballPos: ballPosAtPhi(0, RING_R),
          ballVisible: true,
          floorFigure,
          floorTone:
            activeLayout.scale === 'income'
              ? activeLayout.kept[activeLayout.lead] < 0
                ? 'short'
                : 'kept'
              : 'neutral',
          floorFigureScale: 1.0,
          dualOrbit: false,
          hasOverflowArc: rail,
          moreAnchor: activeOver.moreAnchor,
          rowProgress: activeLayout.rows.map(() => 1),
          standingCount,
          stepped: {
            standingCount,
            remainingMoney: activeLayout.kept,
            isShort: activeLayout.scale === 'income' && activeLayout.kept[activeLayout.lead] < 0,
            alpha: textAlpha,
          },
        },
      }
    }

    const gifSchedule = (): TimelineFrameSpec[] => {
      const frames: TimelineFrameSpec[] = []
      frames.push({ timeMs: 0, delayMs: 2200 })
      for (let t = 2200; t < 3400; t += GIF_STEP_MS)
        frames.push({ timeMs: t, delayMs: GIF_STEP_MS })
      frames.push({ timeMs: 3400, delayMs: 2400 })
      for (let t = 5800; t < 7000; t += GIF_STEP_MS)
        frames.push({ timeMs: t, delayMs: GIF_STEP_MS })
      frames.push({ timeMs: 7000, delayMs: 1000 })
      return frames
    }

    return { durationMs: LOOP_DURATION_MS, mode: 'month-year', at, gifSchedule }
  }

  // Signature 8.00s Domino Cascade loop (single ring, or dual-orbit on landscape when splits differ)
  const dualOrbit = Boolean(dualOrbitLandscape && hasDiff && secondary)
  const outerLayout =
    dualOrbit && secondary ? (primary.lead === 'year' ? primary : secondary) : primary
  const innerLayout =
    dualOrbit && secondary ? (primary.lead === 'year' ? secondary : primary) : null

  const outerRing = buildRingSlots(outerLayout, faceIndexOf, 1.0, 0)
  const outerTiming = buildCascadeTiming(outerRing.slots)
  const innerRing = innerLayout
    ? buildRingSlots(innerLayout, faceIndexOf, INNER_RING_SCALE, 1)
    : null
  const innerTiming = innerRing ? buildCascadeTiming(innerRing.slots) : null
  const overflowArc = buildOverflowArcSlots(primary, faceIndexOf)

  // Compute exact group completion timestamps and real cumulative remaining steps for the primary ring
  const primarySlots =
    dualOrbit && primary.lead === 'month' && innerRing ? innerRing.slots : outerRing.slots
  const primaryTiming =
    dualOrbit && primary.lead === 'month' && innerTiming ? innerTiming : outerTiming

  const groupDoneMs = primary.rows.map(() => -1)
  for (let i = 0; i < primarySlots.length; i++) {
    const slot = primarySlots[i]!
    if (slot.kind !== 'spent' || slot.rowIndex < 0 || slot.rowIndex >= groupDoneMs.length) continue
    const endMs = primaryTiming.startTimes[i]! + primaryTiming.fallDurMs
    if (endMs > groupDoneMs[slot.rowIndex]!) {
      groupDoneMs[slot.rowIndex] = endMs
    }
  }
  for (let r = 0; r < groupDoneMs.length; r++) {
    if (groupDoneMs[r]! < 0) groupDoneMs[r] = 6150
  }

  interface StepMilestone {
    atMs: number
    standingCount: number
    remainingMoney: Money
    isShort: boolean
  }

  const restStep: StepMilestone = {
    atMs: 0,
    standingCount: primary.isEmpty ? 100 : primary.keptTokens,
    remainingMoney: primary.kept,
    isShort: primary.scale === 'income' && primary.kept[primary.lead] < 0,
  }

  // Fade out the resting figure right before the last spent coin stands upright (2450..2500 ms),
  // switching to 100 at 2500 ms when every coin is standing.
  const milestones: StepMilestone[] = [
    {
      atMs: 2450,
      standingCount: 100,
      remainingMoney: primary.income,
      isShort: false,
    },
  ]

  const orderedRows = primary.rows
    .map((row, idx) => ({ row, idx, doneMs: groupDoneMs[idx]! }))
    .sort((a, b) => a.doneMs - b.doneMs || a.idx - b.idx)

  let cumInTray = 0
  let cumMonth = 0
  let cumYear = 0
  for (let k = 0; k < orderedRows.length; k++) {
    const { row, doneMs } = orderedRows[k]!
    cumInTray += row.inTray
    cumMonth += row.money.month
    cumYear += row.money.year
    const isLast = k === orderedRows.length - 1
    const remMoney: Money =
      isLast && primary.kept[primary.lead] >= 0
        ? primary.kept
        : {
            month: primary.income.month - cumMonth,
            year: primary.income.year - cumYear,
          }
    const stepStanding =
      isLast && primary.kept[primary.lead] >= 0 ? primary.keptTokens : Math.max(0, 100 - cumInTray)
    milestones.push({
      atMs: doneMs,
      standingCount: stepStanding,
      remainingMoney: remMoney,
      isShort: primary.scale === 'income' && remMoney[primary.lead] < 0,
    })
  }

  if (
    primary.scale === 'income' &&
    primary.kept[primary.lead] < 0 &&
    (overflowArc.slots.length > 0 || primary.overflowMore > 0)
  ) {
    const lastM = milestones[milestones.length - 1]!
    if (!lastM.isShort || lastM.remainingMoney[primary.lead] !== primary.kept[primary.lead]) {
      milestones.push({
        atMs: Math.max(6150, lastM.atMs),
        standingCount: 0,
        remainingMoney: primary.kept,
        isShort: true,
      })
    }
  }

  const sameMilestone = (a: StepMilestone, b: StepMilestone): boolean =>
    a.standingCount === b.standingCount &&
    a.isShort === b.isShort &&
    Math.round(a.remainingMoney.month) === Math.round(b.remainingMoney.month) &&
    Math.round(a.remainingMoney.year) === Math.round(b.remainingMoney.year)

  const at = (rawMs: number): TrayFrame => {
    const t = ((rawMs % LOOP_DURATION_MS) + LOOP_DURATION_MS) % LOOP_DURATION_MS

    // Exact resting frame at 0..1400 and 6500..8000 (guarantees frame 0 === frame 8000!)
    if (t < 1400 || t >= 6500) {
      return restingFrame(primary, faceIndexOf, undefined, rail, dualOrbit ? secondary : null)
    }

    const outerEval = evaluateCascadeRing(
      outerRing.slots,
      outerTiming,
      outerRing.firstKeptIndex,
      t,
      outerLayout.rows.length
    )

    const coins: StillStandingCoinState[] = [...outerEval.coins]

    if (innerRing && innerTiming && innerLayout) {
      const innerEval = evaluateCascadeRing(
        innerRing.slots,
        innerTiming,
        innerRing.firstKeptIndex,
        t,
        innerLayout.rows.length
      )
      coins.push(...innerEval.coins)
    }

    // Overflow cuprite arc drops in as the last spent coins settle (5600..6150) and retracts on rise
    let overPop = 1
    if (t >= 1400 && t < 1850) {
      overPop = 1 - easeStandard((t - 1400) / 450)
    } else if (t >= 1850 && t < 5600) {
      overPop = 0
    } else if (t >= 5600 && t < 6150) {
      overPop = easeStandard((t - 5600) / 550)
    }

    if (overPop > 0.01 && overflowArc.slots.length > 0) {
      const overTilts = overflowArc.slots.map(
        (s) => STANDING_TILT_DEG - (STANDING_TILT_DEG - s.restTiltDeg) * overPop
      )
      const overLifts = overflowArc.slots.map(() => (1 - overPop) * 34)
      const overPoses = resolveDynamicRingPoses(
        overflowArc.slots,
        overTilts,
        overLifts,
        undefined,
        0.08,
        overPop
      )
      for (let k = 0; k < overflowArc.slots.length; k++) {
        const s = overflowArc.slots[k]!
        coins.push({
          slotIndex: s.slotIndex,
          ringId: 2,
          pose: overPoses[k]!,
          metal: 10,
          fromMetal: 10,
          metalBlend: 1,
          patina: 0.04,
          visibility: 0.9,
          faceIndex: s.faceIndex,
          seed: s.seed,
          dim: 0,
          coinRadius: s.coinRadius,
          coinThickness: s.coinThickness,
          tiltDeg: overTilts[k]!,
        })
      }
    }

    // Copper satellite ball motion:
    // 2500..3000: winds back slightly to -3.8 deg then rolls clockwise into coin 0 (+4.5 deg) at t=3000
    // 3000..3420: gentle recoil back to center gap 0 deg
    let ballPhiDeg = 0
    if (t >= 2500 && t < 3000) {
      const u = (t - 2500) / 500
      if (u < 0.35) {
        ballPhiDeg = -3.8 * easeStandard(u / 0.35)
      } else {
        const rush = (u - 0.35) / 0.65
        ballPhiDeg = -3.8 + 8.3 * (rush * rush)
      }
    } else if (t >= 3000 && t < 3420) {
      const u = easeStandard((t - 3000) / 420)
      ballPhiDeg = 4.5 * (1 - u)
    }

    // Stepped headline, numeral, and money line: stay at the resting figure while spent coins lift
    // (1400..2450 ms), fade out over 50 ms, then switch to 100 at 2500 ms when the last coin stands.
    let mIdx = -1
    for (let m = 0; m < milestones.length; m++) {
      if (milestones[m]!.atMs <= t) mIdx = m
    }
    let shownM: StepMilestone = mIdx < 0 ? restStep : milestones[mIdx]!
    let stepAlpha = 1
    if (mIdx >= 0) {
      const curM = milestones[mIdx]!
      const prevM = mIdx === 0 ? restStep : milestones[mIdx - 1]!
      const dtStep = t - curM.atMs
      if (!sameMilestone(prevM, curM)) {
        if (dtStep < 50) {
          shownM = prevM
          stepAlpha = 1 - dtStep / 50
        } else if (dtStep < 120) {
          shownM = curM
          stepAlpha = (dtStep - 50) / 70
        }
      }
    }

    const standingCount = primary.isEmpty ? 100 : shownM.standingCount
    const firstRowDone = groupDoneMs[0] ?? 3000
    const floorFigure = primary.isEmpty
      ? null
      : primary.scale === 'income'
        ? shownM.isShort
          ? primary.spentTokens
          : standingCount
        : t >= firstRowDone
          ? (primary.rows[0]?.tokens ?? null)
          : null

    const floorTone: 'kept' | 'short' | 'neutral' = primary.isEmpty
      ? 'neutral'
      : primary.scale === 'income'
        ? shownM.isShort
          ? 'short'
          : 'kept'
        : 'neutral'

    // Rows fade out cleanly at rewind start (120 ms), stay hidden, then fade in at their true amount
    // over 120 ms once their group has finished falling.
    const rowAlpha = groupDoneMs.map((doneMs) => {
      if (t < 1520) return clamp01(1 - (t - 1400) / 120)
      if (t < doneMs) return 0
      return clamp01((t - doneMs) / 120)
    })

    const claimAlpha =
      primary.scale === 'spending'
        ? t < 1520
          ? clamp01(1 - (t - 1400) / 120)
          : t < firstRowDone
            ? 0
            : clamp01((t - firstRowDone) / 120)
        : stepAlpha

    return {
      tokens: [],
      rowAlpha,
      claimAlpha,
      textAlpha: 1,
      rail,
      keyRows,
      activeModel: primary,
      modelBlend: 0,
      secondaryModel: dualOrbit ? secondary : null,
      run: {
        coins,
        ballPos: ballPosAtPhi((ballPhiDeg * Math.PI) / 180, RING_R),
        ballVisible: true,
        floorFigure,
        floorTone,
        floorFigureScale: dualOrbit ? 0.54 : 1.0,
        dualOrbit,
        hasOverflowArc: overflowArc.slots.length > 0 || primary.overflowMore > 0,
        moreAnchor: overPop > 0.5 ? overflowArc.moreAnchor : null,
        rowProgress: primary.rows.map(() => 1),
        standingCount,
        stepped: {
          standingCount,
          remainingMoney: shownM.remainingMoney,
          isShort: shownM.isShort,
          alpha: claimAlpha,
        },
      },
    }
  }

  const gifSchedule = (): TimelineFrameSpec[] => {
    const frames: TimelineFrameSpec[] = []
    frames.push({ timeMs: 0, delayMs: 1400 })
    for (let t = 1400; t < 2500; t += GIF_STEP_MS) frames.push({ timeMs: t, delayMs: GIF_STEP_MS })
    for (let t = 2500; t < 6500; t += GIF_STEP_MS) frames.push({ timeMs: t, delayMs: GIF_STEP_MS })
    frames.push({ timeMs: 6500, delayMs: 1500 })
    return frames
  }

  return { durationMs: LOOP_DURATION_MS, mode: 'deal', at, gifSchedule }
}

export interface LiveRunTransition {
  readonly durationMs: number
  readonly changedSlots: readonly number[]
  readonly toppledCount: number
  readonly stoodUpCount: number
  at(elapsedMs: number, dim?: readonly number[]): TrayFrame
}

/**
 * Create a live-edit transition when the user edits an amount or income:
 * - Compares old and new 100-coin ring slots, starting from the first changed slot.
 * - Raising a spending group topples ONLY the newly spent coins in domino order.
 * - Lowering spending stands ONLY the freed coins back up and returns their patina.
 * - Coins changing spending group glide smoothly along the ring and recolor.
 * - The first standing kept coin rocks 7 degrees on arrival.
 */
export function createLiveRunTransition(
  prevLayout: CardLayoutModel,
  nextLayout: CardLayoutModel,
  faceIndexOf: (id: string) => number,
  rail: boolean,
  secondaryForDualOrbit?: CardLayoutModel | null
): LiveRunTransition {
  const dualOrbit = Boolean(
    secondaryForDualOrbit && layoutsHaveDifferentSplits(nextLayout, secondaryForDualOrbit)
  )
  // Keep inner month orbit rendered smoothly during live edits in landscape "Both" mode
  const primaryIsInner = dualOrbit && nextLayout.lead === 'month'
  const primaryScale = primaryIsInner ? INNER_RING_SCALE : 1.0
  const primaryRingId: 0 | 1 = primaryIsInner ? 1 : 0
  const prevRing = buildRingSlots(prevLayout, faceIndexOf, primaryScale, primaryRingId)
  const nextRing = buildRingSlots(nextLayout, faceIndexOf, primaryScale, primaryRingId)
  const siblingRing =
    dualOrbit && secondaryForDualOrbit
      ? buildRingSlots(
          secondaryForDualOrbit,
          faceIndexOf,
          primaryIsInner ? 1.0 : INNER_RING_SCALE,
          primaryIsInner ? 0 : 1
        )
      : null
  const prevHasOver = layoutHasOverflow(prevLayout)
  const nextHasOver = layoutHasOverflow(nextLayout)
  const nextOver = buildOverflowArcSlots(nextLayout, faceIndexOf)

  const changedSlots: number[] = []
  let toppledCount = 0
  let stoodUpCount = 0

  for (let i = 0; i < 100; i++) {
    const a = prevRing.slots[i]!
    const b = nextRing.slots[i]!
    const changed =
      a.kind !== b.kind ||
      a.metal !== b.metal ||
      a.faceIndex !== b.faceIndex ||
      Math.abs(a.restTiltDeg - b.restTiltDeg) > 0.5 ||
      Math.abs(a.phiRad - b.phiRad) > 0.002
    if (changed) {
      changedSlots.push(i)
      if (a.kind !== 'spent' && b.kind === 'spent') toppledCount += 1
      if (a.kind === 'spent' && b.kind !== 'spent') stoodUpCount += 1
    }
  }

  const slotStep = changedSlots.length > 1 ? Math.min(34, 340 / (changedSlots.length - 1)) : 0
  const slotDur = 280
  const rockStart = Math.max(200, changedSlots.length * slotStep + slotDur * 0.7)
  const durationMs =
    changedSlots.length === 0 && prevHasOver === nextHasOver
      ? 0
      : Math.min(920, Math.round(rockStart + 360))
  const rankMap = new Map<number, number>(changedSlots.map((idx, r) => [idx, r]))

  const at = (elapsedMs: number, dim?: readonly number[]): TrayFrame => {
    if (durationMs === 0 || elapsedMs >= durationMs) {
      return restingFrame(
        nextLayout,
        faceIndexOf,
        dim,
        rail,
        dualOrbit ? secondaryForDualOrbit : null
      )
    }

    const coins: StillStandingCoinState[] = []
    const rawTilts = new Array<number>(100)
    const rawPhis = new Array<number>(100)
    const patinas = new Array<number>(100)
    const fromMetals = new Array<Metal>(100)
    const metalBlends = new Array<number>(100)

    // Interpolate all 100 angular positions synchronously (convex combination of two valid rings
    // guarantees monotonic spacing >= min(spacingA, spacingB) with zero angular pinching or jumps).
    const phiEase = easeStandard(clamp01(elapsedMs / Math.max(1, Math.min(durationMs, 420))))

    for (let i = 0; i < 100; i++) {
      const a = prevRing.slots[i]!
      const b = nextRing.slots[i]!
      const rank = rankMap.get(i)

      const phi = a.phiRad + (b.phiRad - a.phiRad) * phiEase
      let tilt = b.restTiltDeg
      let patina = b.kind === 'kept' ? 0.85 : 0
      let fromMetal = b.metal
      let metalBlend = 1

      if (rank !== undefined) {
        const startMs = rank * slotStep
        const raw = clamp01((elapsedMs - startMs) / slotDur)
        const isTopple = a.kind !== 'spent' && b.kind === 'spent'
        const isStandUp = a.kind === 'spent' && b.kind !== 'spent'

        const u = isTopple ? sampleDominoFall(raw) : easeStandard(raw)
        tilt = a.restTiltDeg + (b.restTiltDeg - a.restTiltDeg) * u

        const pA = a.kind === 'kept' ? 0.85 : 0
        const pB = b.kind === 'kept' ? 0.85 : 0
        patina = isTopple
          ? pA * clamp01(1 - u / 0.55)
          : isStandUp
            ? pB * clamp01(u)
            : pA + (pB - pA) * u

        fromMetal = a.metal
        metalBlend = clamp01(u)
      }

      // First kept coin rocks slightly whenever spending changes
      if (i === nextRing.firstKeptIndex && nextRing.firstKeptIndex >= 0 && elapsedMs >= rockStart) {
        const rockU = clamp01((elapsedMs - rockStart) / Math.max(180, durationMs - rockStart))
        tilt = Math.max(85.5, Math.min(93.5, tilt + sampleKeptRockDeg(rockU, 4.5)))
      }

      rawPhis[i] = phi
      rawTilts[i] = tilt
      patinas[i] = patina
      fromMetals[i] = fromMetal
      metalBlends[i] = metalBlend
    }

    const solvedPoses = resolveDynamicRingPoses(nextRing.slots, rawTilts, undefined, rawPhis, 0.08)

    for (let i = 0; i < 100; i++) {
      const b = nextRing.slots[i]!
      const tilt = rawTilts[i]!
      coins.push({
        slotIndex: i,
        ringId: primaryRingId,
        pose: solvedPoses[i]!,
        metal: b.metal,
        fromMetal: fromMetals[i]!,
        metalBlend: metalBlends[i]!,
        patina: patinas[i]!,
        visibility: slotVisibility(b, tilt),
        faceIndex: b.faceIndex,
        seed: b.seed,
        dim: dim?.[i] ?? 0,
        coinRadius: b.coinRadius,
        coinThickness: b.coinThickness,
        tiltDeg: tilt,
      })
    }

    if (siblingRing) {
      for (let i = 0; i < siblingRing.slots.length; i++) {
        const s = siblingRing.slots[i]!
        const pose = computeCoinWorldPose(
          s.ringRadius,
          s.coinRadius,
          s.coinThickness,
          s.phiRad,
          s.restTiltDeg
        )
        coins.push({
          slotIndex: s.slotIndex,
          ringId: s.ringId,
          pose,
          metal: s.metal,
          fromMetal: s.metal,
          metalBlend: 1,
          patina: s.kind === 'kept' ? 0.85 : s.kind === 'short' ? 0.04 : 0,
          visibility: slotVisibility(s, s.restTiltDeg),
          faceIndex: s.faceIndex,
          seed: s.seed,
          dim: dim?.[i] ?? 0,
          coinRadius: s.coinRadius,
          coinThickness: s.coinThickness,
          tiltDeg: s.restTiltDeg,
        })
      }
    }

    const camEase = easeStandard(clamp01(elapsedMs / Math.max(1, durationMs)))
    const overflowCameraBlend =
      (prevHasOver ? 1 : 0) + ((nextHasOver ? 1 : 0) - (prevHasOver ? 1 : 0)) * camEase

    for (let k = 0; k < nextOver.slots.length; k++) {
      const s = nextOver.slots[k]!
      const pose = computeCoinWorldPose(
        s.ringRadius,
        s.coinRadius,
        s.coinThickness,
        s.phiRad,
        s.restTiltDeg
      )
      coins.push({
        slotIndex: s.slotIndex,
        ringId: 2,
        pose,
        metal: 10,
        fromMetal: 10,
        metalBlend: 1,
        patina: 0.04,
        visibility: 0.9,
        faceIndex: s.faceIndex,
        seed: s.seed,
        dim: dim?.[100 + k] ?? 0,
        coinRadius: s.coinRadius,
        coinThickness: s.coinThickness,
        tiltDeg: s.restTiltDeg,
      })
    }

    const finalStanding = nextLayout.isEmpty ? 100 : nextLayout.keptTokens

    return {
      tokens: [],
      rowAlpha: nextLayout.rows.map(() => 1),
      claimAlpha: 1,
      textAlpha: 1,
      dim,
      rail,
      keyRows: layoutKeyRows(nextLayout),
      activeModel: nextLayout,
      modelBlend: 0,
      secondaryModel: dualOrbit ? (secondaryForDualOrbit ?? null) : null,
      run: {
        coins,
        ballPos: ballPosAtPhi(0, RING_R),
        ballVisible: true,
        floorFigure: nextLayout.isEmpty
          ? null
          : nextLayout.scale === 'income'
            ? nextLayout.kept[nextLayout.lead] < 0
              ? nextLayout.spentTokens
              : finalStanding
            : (nextLayout.rows[0]?.tokens ?? null),
        floorTone: nextLayout.isEmpty
          ? 'neutral'
          : nextLayout.scale === 'income'
            ? nextLayout.kept[nextLayout.lead] < 0
              ? 'short'
              : 'kept'
            : 'neutral',
        floorFigureScale: dualOrbit ? 0.54 : 1.0,
        dualOrbit,
        hasOverflowArc: nextOver.slots.length > 0 || nextLayout.overflowMore > 0,
        overflowCameraBlend,
        moreAnchor: nextOver.moreAnchor,
        rowProgress: nextLayout.rows.map(() => 1),
        standingCount: finalStanding,
        stepped: {
          standingCount: finalStanding,
          remainingMoney: nextLayout.kept,
          isShort: nextLayout.scale === 'income' && nextLayout.kept[nextLayout.lead] < 0,
          alpha: 1,
        },
      },
    }
  }

  return { durationMs, changedSlots, toppledCount, stoodUpCount, at }
}
