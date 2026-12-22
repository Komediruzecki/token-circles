import type { CardLayoutModel } from '../model'
import type { Metal } from '../tones'

/** Canonical Still Standing sculpture units (mapped into landscape 1200x900 card space). */
export const RING_R = 288
export const COIN_R = 32
export const COIN_T = 5.3
export const BALL_R = 11
export const GROUP_GAP_DEG = 7.0
export const OVERFLOW_R = 352
export const INNER_RING_SCALE = 0.58

export const STANDING_TILT_DEG = 90.0
export const SHINGLE_TARGET_DEG = 21.5
export const RUN_END_DEG = 9.5
export const LEAN_ON_KEPT_DEG = 44.5

export interface Vec3Tuple {
  x: number
  y: number
  z: number
}

export interface RingSlotGeometry {
  /** Slot index 0..99 inside the ring (or 100..109 on the outer cuprite overflow arc). */
  slotIndex: number
  /** Ring membership: 0 = main ring, 1 = inner month orbit (landscape dual-orbit only), 2 = outer overflow arc. */
  ringId: 0 | 1 | 2
  /** Group index in ring order (0..G-1), used for gap spacing and domino beat timing. */
  groupIndex: number
  /** Index inside `layout.rows`, or -1 for kept/blank. */
  rowIndex: number
  /** Order within its group (0 = first coin of run, carries struck icon). */
  indexInGroup: number
  /** Total coins in this group. */
  groupSize: number
  kind: 'blank' | 'spent' | 'kept' | 'short'
  metal: Metal
  /** Index into active icon atlas (0..15) or -1. */
  faceIndex: number
  /** Ring radius of this coin's groove track. */
  ringRadius: number
  /** Coin radius and thickness in world units. */
  coinRadius: number
  coinThickness: number
  /** Slot azimuth phi in radians (0 = front center +Z, increasing clockwise toward -X). */
  phiRad: number
  /** Target resting lean angle in degrees measured from the floor (90 = upright, ~21.5 = shingled). */
  restTiltDeg: number
  /** Deterministic per-coin variation seed in [0, 1]. */
  seed: number
}

export interface CoinWorldPose {
  cx: number
  cy: number
  cz: number
  /** Right-handed orthonormal basis columns: X (icon right), Y (face normal), Z (icon down). */
  xx: number
  xy: number
  xz: number
  yx: number
  yy: number
  yz: number
  zx: number
  zy: number
  zz: number
  scale: number
}

/**
 * Compute world center and orthonormal coin basis for a slot tilted to `tiltDeg` from the floor.
 * - Local +Y is the upward-facing coin face normal (so top face icons & bevels point toward sky/camera).
 * - In-plane (X, Z) is aligned so struck relief icons read upright from the viewer's perspective
 *   around the entire 360-degree circle.
 */
export function computeCoinWorldPose(
  ringRadius: number,
  coinRadius: number,
  coinThickness: number,
  phiRad: number,
  tiltDeg: number,
  liftY = 0,
  scale = 1
): CoinWorldPose {
  const sinP = Math.sin(phiRad)
  const cosP = Math.cos(phiRad)
  // Groove contact point on floor y = 0: (-R sin phi, 0, R cos phi)
  const px = -ringRadius * sinP
  const pz = ringRadius * cosP
  // Clockwise tangent direction T = (-cos phi, 0, -sin phi)
  const tx = -cosP
  const tz = -sinP

  const alpha = (tiltDeg * Math.PI) / 180
  const cosA = Math.cos(alpha)
  const sinA = Math.sin(alpha)

  // Coin diameter vector from floor contact edge upward along coin plane, leaning toward +T
  const ux = cosA * tx
  const uy = sinA
  const uz = cosA * tz

  // Upward-facing face normal N = (-sinA * T_x, cosA, -sinA * T_z)
  const ny = cosA
  const nx = -sinA * tx
  const nz = -sinA * tz

  // Bottom rim contact lifts gently by (t/2)*cos(alpha) so bottom edge never sinks below y = 0
  const rEff = coinRadius * scale
  const tEff = coinThickness * scale
  const cx = px + ux * rEff
  const cy = liftY + uy * rEff + tEff * 0.5 * Math.max(0, cosA)
  const cz = pz + uz * rEff

  // Align in-plane X/Z around face normal N so EVERY icon sits dead-level horizontally on screen
  // around the entire 360-degree circle: X_local = normalize(V_up x N) -> dot(X_local, V_up) === 0!
  const vUpX = 0
  const vUpY = 0.6428 // cos(50 deg)
  const vUpZ = -0.766 // -sin(50 deg)
  let xx = vUpY * nz - vUpZ * ny
  let xy = vUpZ * nx - vUpX * nz
  let xz = vUpX * ny - vUpY * nx
  let xLen = Math.hypot(xx, xy, xz)
  if (xLen < 1e-4) {
    // Fallback if face normal aligns nearly with camera screen-up
    xx = 1
    xy = 0
    xz = 0
    xLen = 1
  }
  xx /= xLen
  xy /= xLen
  xz /= xLen

  // Icon bottom (+Z_local) = X_local x Y_local (points screen-down along coin plane; right-handed Y x Z = X)
  let zx = xy * nz - xz * ny
  let zy = xz * nx - xx * nz
  let zz = xx * ny - xy * nx
  const zLen = Math.hypot(zx, zy, zz) || 1
  zx /= zLen
  zy /= zLen
  zz /= zLen

  return {
    cx,
    cy,
    cz,
    xx,
    xy,
    xz,
    yx: nx,
    yy: ny,
    yz: nz,
    zx,
    zy,
    zz,
    scale,
  }
}

/**
 * Signed minimum clearance between two rigid thin coins modeled as discs of radius `r` and
 * thickness `t` (positive = separated, negative = interpenetrating).
 * Samples the nearest contact along the front rim of coin A against the plane & disc of coin B,
 * and symmetrically coin B against coin A.
 */
export function coinPairClearance(
  a: CoinWorldPose,
  rA: number,
  tA: number,
  b: CoinWorldPose,
  rB: number,
  tB: number
): number {
  const dx = a.cx - b.cx
  const dy = a.cy - b.cy
  const dz = a.cz - b.cz
  const dist2 = dx * dx + dy * dy + dz * dz
  const maxReach = rA + rB + tA + tB
  if (dist2 >= maxReach * maxReach) return Math.sqrt(dist2) - (rA + rB)

  // Check separating axis along coin B's face normal and coin A's face normal
  const sepAlong = (nx: number, ny: number, nz: number): number => {
    const centerProj = Math.abs(dx * nx + dy * ny + dz * nz)
    // Projection half-extent of disc A onto N
    const dotA = Math.abs(a.yx * nx + a.yy * ny + a.yz * nz)
    const sinA = Math.sqrt(Math.max(0, 1 - dotA * dotA))
    const extA = rA * sinA + tA * 0.5 * dotA
    // Projection half-extent of disc B onto N
    const dotB = Math.abs(b.yx * nx + b.yy * ny + b.yz * nz)
    const sinB = Math.sqrt(Math.max(0, 1 - dotB * dotB))
    const extB = rB * sinB + tB * 0.5 * dotB
    return centerProj - (extA + extB)
  }

  let bestSep = Math.max(sepAlong(a.yx, a.yy, a.yz), sepAlong(b.yx, b.yy, b.yz))

  // Also test center-to-center axis and cross-product axis between normals
  const dLen = Math.sqrt(dist2)
  if (dLen > 1e-5) {
    bestSep = Math.max(bestSep, sepAlong(dx / dLen, dy / dLen, dz / dLen))
  }
  const cx = a.yy * b.yz - a.yz * b.yy
  const cy = a.yz * b.yx - a.yx * b.yz
  const cz = a.yx * b.yy - a.yy * b.yx
  const cLen = Math.hypot(cx, cy, cz)
  if (cLen > 1e-4) {
    // Also test axis perpendicular to both cross and each normal (catches edge-to-face tilts cleanly)
    const e1x = cy * a.yz - cz * a.yy
    const e1y = cz * a.yx - cx * a.yz
    const e1z = cx * a.yy - cy * a.yx
    const e1L = Math.hypot(e1x, e1y, e1z)
    if (e1L > 1e-4) bestSep = Math.max(bestSep, sepAlong(e1x / e1L, e1y / e1L, e1z / e1L))

    const e2x = cy * b.yz - cz * b.yy
    const e2y = cz * b.yx - cx * b.yz
    const e2z = cx * b.yy - cy * b.yx
    const e2L = Math.hypot(e2x, e2y, e2z)
    if (e2L > 1e-4) bestSep = Math.max(bestSep, sepAlong(e2x / e2L, e2y / e2L, e2z / e2L))
  }

  return bestSep
}

/**
 * Solve non-overlapping resting lean angles from the last coin in each spent run backward to the
 * first coin, guaranteeing disc clearance >= 0.25 units for every adjacent pair.
 */
function solveRunRestingTilts(slots: RingSlotGeometry[]): void {
  const n = slots.length
  if (n === 0) return

  // Compute poses from last slot back to 0 so every coin cleanly rests behind the next
  const poses: Array<CoinWorldPose | null> = new Array(n).fill(null)

  // First pass: assign standing kept/blank coins
  for (let i = 0; i < n; i++) {
    const s = slots[i]!
    if (s.kind === 'kept' || s.kind === 'blank') {
      s.restTiltDeg = STANDING_TILT_DEG
      poses[i] = computeCoinWorldPose(s.ringRadius, s.coinRadius, s.coinThickness, s.phiRad, 90)
    }
  }

  // Second pass: solve fallen spent coins from last to first
  for (let i = n - 1; i >= 0; i--) {
    const s = slots[i]!
    if (s.kind === 'kept' || s.kind === 'blank') continue

    const next = i + 1 < n ? slots[i + 1] : null
    const nextIsKept = next !== null && (next.kind === 'kept' || next.kind === 'blank')
    const isRunEnd = s.indexInGroup === s.groupSize - 1

    let targetDeg: number
    if (nextIsKept) {
      targetDeg = LEAN_ON_KEPT_DEG
    } else if (isRunEnd) {
      targetDeg = RUN_END_DEG
    } else {
      targetDeg = SHINGLE_TARGET_DEG
    }

    // Check clearance against next 6 coins ahead (including wrap-around across the front gap)
    let chosenDeg = targetDeg
    const minClear = 0.25
    const checkClear = (deg: number): boolean => {
      const p = computeCoinWorldPose(s.ringRadius, s.coinRadius, s.coinThickness, s.phiRad, deg)
      for (let ahead = 1; ahead <= 6; ahead++) {
        const j = i + ahead
        if (j >= n) {
          // Wrap-around check against coin 0..2 across front gap if ring is full (100 coins)
          const wrapIdx = j - n
          if (n >= 100 && wrapIdx < 3) {
            const nb = slots[wrapIdx]!
            const nbPose =
              poses[wrapIdx] ??
              computeCoinWorldPose(
                nb.ringRadius,
                nb.coinRadius,
                nb.coinThickness,
                nb.phiRad,
                nb.restTiltDeg
              )
            if (
              coinPairClearance(
                p,
                s.coinRadius,
                s.coinThickness,
                nbPose,
                nb.coinRadius,
                nb.coinThickness
              ) < minClear
            ) {
              return false
            }
          }
          continue
        }
        const nb = slots[j]!
        const nbPose = poses[j]
        if (!nbPose) continue
        if (
          coinPairClearance(
            p,
            s.coinRadius,
            s.coinThickness,
            nbPose,
            nb.coinRadius,
            nb.coinThickness
          ) < minClear
        ) {
          return false
        }
      }
      return true
    }

    if (!checkClear(chosenDeg)) {
      let lo = chosenDeg
      let hi = 88.5
      for (let iter = 0; iter < 16; iter++) {
        const mid = (lo + hi) * 0.5
        if (checkClear(mid)) hi = mid
        else lo = mid
      }
      chosenDeg = hi
    }

    s.restTiltDeg = Number(chosenDeg.toFixed(2))
    poses[i] = computeCoinWorldPose(
      s.ringRadius,
      s.coinRadius,
      s.coinThickness,
      s.phiRad,
      s.restTiltDeg
    )
  }

  // Final pass: if the last few coins are fallen (0 kept coins), verify wrap-around against final coin 0..2
  if (n >= 100) {
    for (let i = n - 1; i >= n - 6; i--) {
      const s = slots[i]!
      if (s.kind === 'kept' || s.kind === 'blank') continue
      const checkWrap = (deg: number): boolean => {
        const p = computeCoinWorldPose(s.ringRadius, s.coinRadius, s.coinThickness, s.phiRad, deg)
        for (let ahead = 1; ahead <= 6; ahead++) {
          const j = (i + ahead) % n
          const nb = slots[j]!
          const nbPose = poses[j]
          if (!nbPose) continue
          if (
            coinPairClearance(
              p,
              s.coinRadius,
              s.coinThickness,
              nbPose,
              nb.coinRadius,
              nb.coinThickness
            ) < 0.25
          ) {
            return false
          }
        }
        return true
      }
      if (!checkWrap(s.restTiltDeg)) {
        let lo = s.restTiltDeg
        let hi = 88.5
        for (let iter = 0; iter < 16; iter++) {
          const mid = (lo + hi) * 0.5
          if (checkWrap(mid)) hi = mid
          else lo = mid
        }
        s.restTiltDeg = Number(hi.toFixed(2))
        poses[i] = computeCoinWorldPose(
          s.ringRadius,
          s.coinRadius,
          s.coinThickness,
          s.phiRad,
          s.restTiltDeg
        )
      }
    }
  }
}

/**
 * Build the 100 circular ring coin slots for one `CardLayoutModel` at scale `ringScale`
 * (1.0 for primary/outer ring, 0.58 for inner month orbit in dual-orbit landscape mode).
 */
export function buildRingSlots(
  layout: CardLayoutModel,
  faceIndexOf: (id: string) => number,
  ringScale = 1.0,
  ringId: 0 | 1 = 0
): { slots: RingSlotGeometry[]; groupCount: number; spentCount: number; firstKeptIndex: number } {
  const ringRadius = RING_R * ringScale
  const coinRadius = COIN_R * ringScale
  const coinThickness = COIN_T * ringScale

  // Determine contiguous groups across the 100 slots
  const groupKeys: string[] = []
  const slotGroupIdx: number[] = new Array(100).fill(0)
  const groupCounts: number[] = []
  const slotIndexInGroup: number[] = new Array(100).fill(0)

  let curKey = ''
  let curGroup = -1
  let spentCount = 0
  let firstKeptIndex = -1

  for (let i = 0; i < 100; i++) {
    const cell = layout.cells[i]!
    const key =
      cell.kind === 'spent' ? `r:${cell.rowIndex}` : cell.kind === 'kept' ? 'kept' : 'blank'
    if (key !== curKey) {
      curKey = key
      curGroup += 1
      groupKeys.push(key)
      groupCounts.push(0)
    }
    slotGroupIdx[i] = curGroup
    slotIndexInGroup[i] = groupCounts[curGroup]!
    groupCounts[curGroup] = groupCounts[curGroup]! + 1
    if (cell.kind === 'spent') spentCount += 1
    if (cell.kind === 'kept' && firstKeptIndex === -1) firstKeptIndex = i
  }

  const G = Math.max(1, groupKeys.length)
  // Guard pitch if a user has > 12 groups so coins never crowd below 1.9 deg
  const gapDeg = Math.min(GROUP_GAP_DEG, (360 - 100 * 2.1) / G)
  const pitchDeg = (360 - gapDeg * G) / 100

  const slots: RingSlotGeometry[] = new Array(100)
  for (let i = 0; i < 100; i++) {
    const cell = layout.cells[i]!
    const gIdx = slotGroupIdx[i]!
    const phiDeg = gapDeg * 0.5 + gapDeg * gIdx + (i + 0.5) * pitchDeg
    const phiRad = (phiDeg * Math.PI) / 180

    let metal: Metal
    let faceIndex = -1
    if (cell.kind === 'spent') {
      const row = layout.rows[cell.rowIndex]
      metal = row ? row.tone : 0
      faceIndex = cell.start && row ? faceIndexOf(row.face.id) : -1
    } else if (cell.kind === 'kept') {
      metal = 9
    } else if (cell.kind === 'short') {
      metal = 10
    } else {
      metal = 11
    }

    const seed = (((i + 13 + ringId * 197) * 2654435761) >>> 0) / 4294967296

    slots[i] = {
      slotIndex: i,
      ringId,
      groupIndex: gIdx,
      rowIndex: cell.rowIndex,
      indexInGroup: slotIndexInGroup[i]!,
      groupSize: groupCounts[gIdx]!,
      kind: cell.kind,
      metal,
      faceIndex,
      ringRadius,
      coinRadius,
      coinThickness,
      phiRad,
      restTiltDeg: cell.kind === 'spent' ? SHINGLE_TARGET_DEG : STANDING_TILT_DEG,
      seed,
    }
  }

  solveRunRestingTilts(slots)
  return { slots, groupCount: G, spentCount, firstKeptIndex }
}

/**
 * Build up to 10 cuprite overflow coins in a concentric outer arc on the front-right outside
 * of the 100-coin circle when spending exceeds 100% of income.
 */
export function buildOverflowArcSlots(
  layout: CardLayoutModel,
  faceIndexOf: (id: string) => number
): { slots: RingSlotGeometry[]; moreAnchor: Vec3Tuple | null } {
  const count = layout.overflow.length
  if (count === 0 && layout.overflowMore <= 0) {
    return { slots: [], moreAnchor: null }
  }

  // Sweep clockwise along the outer front-right arc so shingled fall direction matches the main ring
  const totalSlots = count + (layout.overflowMore > 0 ? 1 : 0)
  const stepDeg = 6.2
  const endDeg = 353.0
  const startDeg = endDeg - (totalSlots - 1) * stepDeg
  const slots: RingSlotGeometry[] = []

  for (let k = 0; k < count; k++) {
    const over = layout.overflow[k]!
    const row = layout.rows[over.rowIndex]
    const phiDeg = startDeg + k * stepDeg
    const phiRad = (phiDeg * Math.PI) / 180
    const seed = (((k + 503) * 2654435761) >>> 0) / 4294967296
    slots.push({
      slotIndex: 100 + k,
      ringId: 2,
      groupIndex: 99,
      rowIndex: over.rowIndex,
      indexInGroup: k,
      groupSize: count,
      kind: 'short',
      metal: 10,
      faceIndex: over.start && row ? faceIndexOf(row.face.id) : -1,
      ringRadius: OVERFLOW_R,
      coinRadius: COIN_R * 0.88,
      coinThickness: COIN_T * 0.92,
      phiRad,
      restTiltDeg: k === count - 1 ? 11.0 : 21.5,
      seed,
    })
  }

  solveRunRestingTilts(slots)

  let moreAnchor: Vec3Tuple | null = null
  if (layout.overflowMore > 0) {
    const endPhi = ((startDeg + count * stepDeg) * Math.PI) / 180
    moreAnchor = {
      x: -OVERFLOW_R * Math.sin(endPhi),
      y: 12,
      z: OVERFLOW_R * Math.cos(endPhi),
    }
  }

  return { slots, moreAnchor }
}

/**
 * Enforce physical non-overlap contact constraints across an animated ring of coins (cyclic
 * multi-pass backward sweep from `n - 1` down to `0`): no coin leaning clockwise (or rocking past
 * 90 deg, or hopping during live edits / Month<->Year morph) can pass through neighbors ahead or
 * across the front gap. Mutates `tilts` (and optional `lifts`) in place and returns exact poses.
 */
export function resolveDynamicRingPoses(
  slots: readonly RingSlotGeometry[],
  tilts: number[],
  lifts?: number[],
  phis?: readonly number[],
  minClear = 0.08,
  scale = 1.0
): CoinWorldPose[] {
  const n = slots.length
  const poses: CoinWorldPose[] = new Array(n)
  const cyclic = n >= 100

  for (let i = 0; i < n; i++) {
    const s = slots[i]!
    const phi = phis ? phis[i]! : s.phiRad
    const lift = lifts ? lifts[i]! : 0
    poses[i] = computeCoinWorldPose(
      s.ringRadius,
      s.coinRadius,
      s.coinThickness,
      phi,
      tilts[i]!,
      lift,
      scale
    )
  }

  for (let pass = 0; pass < 4; pass++) {
    let changed = false

    for (let i = n - 1; i >= 0; i--) {
      const s = slots[i]!
      const phi = phis ? phis[i]! : s.phiRad
      let lift = lifts ? lifts[i]! : 0
      let deg = tilts[i]!
      const effR = s.coinRadius * scale
      const effT = s.coinThickness * scale

      const isClear = (testDeg: number, testLift: number): boolean => {
        const p = computeCoinWorldPose(
          s.ringRadius,
          s.coinRadius,
          s.coinThickness,
          phi,
          testDeg,
          testLift,
          scale
        )
        // Check 6 coins clockwise ahead (including cyclic front-gap wrap when n >= 100)
        for (let ahead = 1; ahead <= 6; ahead++) {
          const j = cyclic ? (i + ahead) % n : i + ahead
          if (j >= n || j === i) break
          const nb = slots[j]!
          const nbPose = poses[j]!
          if (
            coinPairClearance(
              p,
              effR,
              effT,
              nbPose,
              nb.coinRadius * scale,
              nb.coinThickness * scale
            ) < minClear
          ) {
            return false
          }
        }
        // When leaning backward past 90 deg or lifted mid-hop, also verify 2 coins behind
        if (testDeg > STANDING_TILT_DEG || testLift > 0.01) {
          for (let back = 1; back <= 2; back++) {
            const j = cyclic ? (i - back + n) % n : i - back
            if (j < 0 || j === i) break
            const nb = slots[j]!
            const nbPose = poses[j]!
            if (
              coinPairClearance(
                p,
                effR,
                effT,
                nbPose,
                nb.coinRadius * scale,
                nb.coinThickness * scale
              ) < minClear
            ) {
              return false
            }
          }
        }
        return true
      }

      if (!isClear(deg, lift)) {
        if (deg < STANDING_TILT_DEG) {
          let lo = deg
          let hi = STANDING_TILT_DEG
          for (let iter = 0; iter < 14; iter++) {
            const mid = (lo + hi) * 0.5
            if (isClear(mid, lift)) hi = mid
            else lo = mid
          }
          deg = hi
        } else if (deg > STANDING_TILT_DEG) {
          let lo = STANDING_TILT_DEG
          let hi = deg
          for (let iter = 0; iter < 14; iter++) {
            const mid = (lo + hi) * 0.5
            if (isClear(mid, lift)) lo = mid
            else hi = mid
          }
          deg = lo
        }

        // If a hopping coin still contacts a neighbor at 90 deg, smoothly clear vertically
        if (lifts && lift > 0.01 && !isClear(deg, lift)) {
          for (let step = 0; step < 12; step++) {
            lift += 3.5
            if (isClear(deg, lift)) break
          }
          lifts[i] = lift
        }

        if (Math.abs(deg - tilts[i]!) > 0.005 || (lifts && Math.abs(lift - lifts[i]!) > 0.005)) {
          changed = true
        }
        tilts[i] = deg
        poses[i] = computeCoinWorldPose(
          s.ringRadius,
          s.coinRadius,
          s.coinThickness,
          phi,
          deg,
          lift,
          scale
        )
      }
    }

    if (!changed) break
  }

  return poses
}

/**
 * Compute minimum pair clearance across all coins in a posed ring (for automated non-overlap tests).
 */
export function measureMinRingClearance(
  poses: ReadonlyArray<{ pose: CoinWorldPose; r: number; t: number; ringId: number }>
): number {
  let minC = Infinity
  for (let i = 0; i < poses.length; i++) {
    const a = poses[i]!
    for (let j = i + 1; j < poses.length; j++) {
      const b = poses[j]!
      if (a.ringId !== b.ringId) continue
      const c = coinPairClearance(a.pose, a.r, a.t, b.pose, b.r, b.t)
      if (c < minC) minC = c
    }
  }
  return minC
}
