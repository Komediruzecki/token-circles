import {
  buildOverflowArcSlots,
  buildRingSlots,
  COIN_R,
  computeCoinWorldPose,
  OVERFLOW_R,
  RING_R,
} from './ringLayout'
import type { Axis } from '../card/geometry'
import type { CardLayoutModel, TrayCell } from '../model'
import type { Vec3Tuple } from './ringLayout'

export interface RingCameraParams {
  fovDeg: number
  elevDeg: number
  dist: number
  targetY: number
  targetZ: number
}

/**
 * Pure-math perspective camera projection matching Three.js `PerspectiveCamera.lookAt` bit-for-bit,
 * keeping `three` completely out of the initial `/where-it-went` bundle.
 */
export interface RingProjection {
  readonly camPos: Vec3Tuple
  readonly fx: number
  readonly fy: number
  readonly targetY: number
  readonly targetZ: number
  /** Orthonormal camera basis vectors in world space (right = +X, up = +Y, back = +Z). */
  readonly rx: number
  readonly ry: number
  readonly rz: number
  readonly ux: number
  readonly uy: number
  readonly uz: number
  readonly bx: number
  readonly by: number
  readonly bz: number
}

/**
 * Shared 24-degree lens camera framing for Still Standing:
 * - Landscape (`axis === 'column'`): 50 deg elevation (wide expressive ellipse)
 * - Phone & Portrait (`axis !== 'column'`): 58 deg elevation (fills phone width cleanly)
 * Computes distance analytically from `aspect` so the full outer rim (+ optional cuprite
 * overflow arc) fits comfortably with zero edge clipping.
 * `overflowBlend` in [0..1] allows smooth camera distance transitions when edits cross 100 coins.
 */
export function ringCameraParams(
  aspect: number,
  axis: Axis,
  hasOverflowArc: boolean | number
): RingCameraParams {
  const isLandscape = axis === 'column'
  const fovDeg = 24
  const elevDeg = isLandscape ? 50 : 58
  const elev = (elevDeg * Math.PI) / 180
  const tanHalf = Math.tan((fovDeg * 0.5 * Math.PI) / 180)
  const safeAspect = Math.max(0.4, aspect)

  const overFactor =
    typeof hasOverflowArc === 'number'
      ? Math.max(0, Math.min(1, hasOverflowArc))
      : hasOverflowArc
        ? 1
        : 0
  const baseRad = RING_R + COIN_R
  const overRad = OVERFLOW_R + COIN_R * 0.95
  const maxRad = baseRad + (overRad - baseRad) * overFactor
  const needHalfW = maxRad * (isLandscape ? 1.09 : 1.035)
  const needHalfH =
    maxRad * Math.sin(elev) * (isLandscape ? 1.1 : 1.05) + COIN_R * Math.cos(elev) + 14

  const distW = needHalfW / (tanHalf * safeAspect)
  const distH = needHalfH / tanHalf
  const dist = Math.max(distW, distH)

  return {
    fovDeg,
    elevDeg,
    dist,
    targetY: 10,
    targetZ: isLandscape ? 8 : 6,
  }
}

export function buildRingProjection(
  aspect: number,
  axis: Axis,
  hasOverflowArc: boolean | number
): RingProjection {
  const p = ringCameraParams(aspect, axis, hasOverflowArc)
  const safeAspect = Math.max(0.2, aspect)
  const elev = (p.elevDeg * Math.PI) / 180
  const camX = 0
  const camY = p.targetY + p.dist * Math.sin(elev)
  const camZ = p.targetZ + p.dist * Math.cos(elev)

  // Camera back vector (+Z in camera space = camPos - target)
  let bx = camX
  let by = camY - p.targetY
  let bz = camZ - p.targetZ
  const bLen = Math.hypot(bx, by, bz) || 1
  bx /= bLen
  by /= bLen
  bz /= bLen

  // Camera right vector = normalize(worldUp(0,1,0) x back)
  let rx = bz
  let ry = 0
  let rz = -bx
  const rLen = Math.hypot(rx, ry, rz) || 1
  rx /= rLen
  ry /= rLen
  rz /= rLen

  // Camera up vector = back x right
  const ux = by * rz - bz * ry
  const uy = bz * rx - bx * rz
  const uz = bx * ry - by * rx

  const fy = 1 / Math.tan((p.fovDeg * 0.5 * Math.PI) / 180)
  const fx = fy / safeAspect

  return {
    camPos: { x: camX, y: camY, z: camZ },
    fx,
    fy,
    targetY: p.targetY,
    targetZ: p.targetZ,
    rx,
    ry,
    rz,
    ux,
    uy,
    uz,
    bx,
    by,
    bz,
  }
}

/** Project a 3D world point into 2D normalized canvas coordinates [0..1, 0..1] (y down). */
export function projectWorldPoint(proj: RingProjection, pt: Vec3Tuple): { u: number; v: number } {
  const dx = pt.x - proj.camPos.x
  const dy = pt.y - proj.camPos.y
  const dz = pt.z - proj.camPos.z

  const cx = dx * proj.rx + dy * proj.ry + dz * proj.rz
  const cy = dx * proj.ux + dy * proj.uy + dz * proj.uz
  const cz = dx * proj.bx + dy * proj.by + dz * proj.bz
  // Camera looks along -Z in camera space, so forward depth = -cz
  const depth = Math.max(1e-3, -cz)
  const ndcX = (cx * proj.fx) / depth
  const ndcY = (cy * proj.fy) / depth

  return {
    u: (ndcX + 1) * 0.5,
    v: (1 - ndcY) * 0.5,
  }
}

/**
 * Measure the exact lowest normalized canvas `v` in [0..1] reached by any coin belonging to
 * `rowIndex` (including its full coin radius margin and any outer overflow coins), so phone
 * editing slides the sculpture cleanly above the bottom sheet without ever hiding the edited group.
 */
export function measureGroupBottomV(
  layout: CardLayoutModel,
  rowIndex: number,
  aspect: number,
  axis: Axis
): number | null {
  const hasOver = layout.overflow.length > 0 || layout.overflowMore > 0
  const proj = buildRingProjection(aspect, axis, hasOver)
  const ring = buildRingSlots(layout, () => -1, 1.0, 0)
  const over = buildOverflowArcSlots(layout, () => -1)

  let maxV = -1
  const includeSlot = (
    ringR: number,
    coinR: number,
    coinT: number,
    phiRad: number,
    tiltDeg: number
  ) => {
    const pose = computeCoinWorldPose(ringR, coinR, coinT, phiRad, tiltDeg)
    // Sample center plus bottom/front perimeter offsets of the coin disc
    const pts: Vec3Tuple[] = [
      { x: pose.cx, y: pose.cy, z: pose.cz },
      { x: pose.cx + pose.zx * coinR, y: pose.cy + pose.zy * coinR, z: pose.cz + pose.zz * coinR },
      { x: pose.cx - pose.zx * coinR, y: pose.cy - pose.zy * coinR, z: pose.cz - pose.zz * coinR },
      { x: -ringR * Math.sin(phiRad), y: 0, z: ringR * Math.cos(phiRad) },
    ]
    for (const pt of pts) {
      const p = projectWorldPoint(proj, pt)
      if (p.v > maxV) maxV = p.v
    }
  }

  for (let i = 0; i < ring.slots.length; i++) {
    const cell = layout.cells[i]
    if (!cell || cell.kind !== 'spent' || cell.rowIndex !== rowIndex) continue
    const s = ring.slots[i]!
    includeSlot(s.ringRadius, s.coinRadius, s.coinThickness, s.phiRad, s.restTiltDeg)
  }
  for (let k = 0; k < over.slots.length; k++) {
    const o = layout.overflow[k]
    if (!o || o.rowIndex !== rowIndex) continue
    const s = over.slots[k]!
    includeSlot(OVERFLOW_R, s.coinRadius, s.coinThickness, s.phiRad, s.restTiltDeg)
  }

  return maxV >= 0 ? Math.min(1, maxV) : null
}

/**
 * Hit-test a normalized pointer position `(u, v)` in [0..1]x[0..1] against all 100 ring coins
 * and any outer cuprite overflow coins using the exact shared 3D camera projection.
 */
export function pickRingCell(
  layout: CardLayoutModel,
  u: number,
  v: number,
  aspect: number,
  axis: Axis
): TrayCell | null {
  const hasOver = layout.overflow.length > 0 || layout.overflowMore > 0
  const proj = buildRingProjection(aspect, axis, hasOver)
  const ring = buildRingSlots(layout, () => -1, 1.0, 0)
  const over = buildOverflowArcSlots(layout, () => -1)

  const maxD2 = 0.08 * 0.08
  let bestCell: TrayCell | null = null
  let bestD2 = maxD2

  for (let i = 0; i < ring.slots.length; i++) {
    const slot = ring.slots[i]!
    const pose = computeCoinWorldPose(
      slot.ringRadius,
      slot.coinRadius,
      slot.coinThickness,
      slot.phiRad,
      slot.restTiltDeg
    )
    const pt = projectWorldPoint(proj, { x: pose.cx, y: pose.cy, z: pose.cz })
    const dx = u - pt.u
    const dy = (v - pt.v) / Math.max(0.2, aspect)
    const d2 = dx * dx + dy * dy
    if (d2 < bestD2) {
      bestD2 = d2
      bestCell = layout.cells[i] ?? null
    }
  }

  for (let k = 0; k < over.slots.length; k++) {
    const slot = over.slots[k]!
    const pose = computeCoinWorldPose(
      OVERFLOW_R,
      slot.coinRadius,
      slot.coinThickness,
      slot.phiRad,
      slot.restTiltDeg
    )
    const pt = projectWorldPoint(proj, { x: pose.cx, y: pose.cy, z: pose.cz })
    const dx = u - pt.u
    const dy = (v - pt.v) / Math.max(0.2, aspect)
    const d2 = dx * dx + dy * dy
    if (d2 < bestD2) {
      bestD2 = d2
      bestCell = layout.overflow[k] ?? null
    }
  }

  return bestCell
}
