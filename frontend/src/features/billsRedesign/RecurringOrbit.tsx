/**
 * 2-Tier Clustered Orbital Constellation ("Recurring Orbit") for Bills & Subscriptions.
 *
 * Geometry: viewBox="0 0 680 460", CX=340, CY=230, CORE_R=58, CLUSTER_R=104, SAT_R=148.
 * - Resting: up to 5 category clusters orbit the monthly-pace center ring.
 * - Hover / Click / Keyboard Enter on a cluster fans individual brand/bill satellites
 *   out along a concentric outer arc on 1.25px radial hairline spokes, updates the center
 *   ring readout to that cluster's monthly pace and share, and syncs the unified list below.
 * - Hovering or keyboard-focusing any expanded satellite highlights its spoke and live-updates
 *   the center core ring with that item's cost, name, and due status.
 * - Satellite labels are placed dynamically via `layoutSatelliteLabels` with outward centerline
 *   splitting, 2-pass vertical collision relaxation, subtle leader lines when shifted, and an
 *   occlusion guard so labels never overlap each other, satellite discs, or SVG bounds.
 * - Strictly ONE warm amber dot (--accent-warm) marks the soonest unpaid cluster and transfers
 *   onto the soonest satellite disc when expanded.
 * - On <= 768px phones, tapping a cluster also displays a 44px-target breakdown tray below the SVG.
 */
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { localToday } from '../../utils/period'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './BillsRedesign.module.css'
import { compactDueWords, itemMonthlyEquiv } from './clusterRecurringItems'
import RecurringIconTile, { RecurringBrandSvgGlyph } from './RecurringIconTile'
import type {
  RecurringCluster,
  RecurringOrbitModel,
  RecurringRecord,
} from './clusterRecurringItems'

export interface RecurringOrbitProps {
  model: RecurringOrbitModel
  lockedClusterId: string | null
  onLockCluster: (clusterId: string | null) => void
  onOpenItem: (id: number) => void
  onShowAllInList?: (clusterId: string) => void
  today?: string
}

export const ORBIT_VIEW_W = 680
export const ORBIT_VIEW_H = 460
export const ORBIT_CX = 340
export const ORBIT_CY = 230
export const ORBIT_CORE_R = 58
export const ORBIT_CLUSTER_R = 104
export const ORBIT_SAT_R = 148
export const ORBIT_SAT_DISC_R = 14
const MAX_VISIBLE_SATELLITES = 6

/**
 * Below this drawn width the orbit is a phone's: the 680-unit drawing scaled to a 336 px card drew
 * its 12-unit labels at 5.9 px. A phone's is cropped to the satellites' reach, so a unit is about a
 * pixel. Each cluster keeps its name, under its disc (`narrowNameAt`); an open cluster's items are
 * named in the tray under the orbit, which is HTML.
 */
export const ORBIT_NARROW_BELOW = 460
export const NARROW_HALF = ORBIT_SAT_R + ORBIT_SAT_DISC_R + 6
const NARROW_VIEW_BOX = `${ORBIT_CX - NARROW_HALF} ${ORBIT_CY - NARROW_HALF} ${NARROW_HALF * 2} ${NARROW_HALF * 2}`
/** The longest name that fits between the core ring and the crop beside it, and a letter's width. */
const NARROW_NAME_CHARS = 14
const NARROW_NAME_CHAR_W = 6.4

const LABEL_MARGIN_X = 10
const LABEL_MIN_Y = 20
const LABEL_MAX_Y = ORBIT_VIEW_H - 24
const LABEL_MIN_GAP = 33
const NAME_CHAR_W = 7.5
const META_CHAR_W = 6.5
const NAME_ASCENT = 11
const NAME_DESCENT = 3
const META_OFFSET_Y = 13
const META_DESCENT = 3
const LABEL_PAD_X = 3
const LABEL_PAD_Y = 2

function isKeyboardFocus(el: Element): boolean {
  try {
    return el.matches(':focus-visible')
  } catch {
    return true
  }
}

export interface SatelliteLayoutInput {
  key: string
  angleDeg: number
  sx: number
  sy: number
  name: string
  meta: string
}

export interface ObstacleCircle {
  cx: number
  cy: number
  r: number
}

export interface LabelRect {
  left: number
  right: number
  top: number
  bottom: number
}

export interface SatelliteLabelPlacement {
  key: string
  tx: number
  ty: number
  anchor: 'start' | 'middle' | 'end'
  displayName: string
  displayMeta: string
  showMeta: boolean
  showLabel: boolean
  leader: { x1: number; y1: number; x2: number; y2: number } | null
  bounds: LabelRect | null
}

export function wholeMoney(amount: number): string {
  const rounded = Math.round(amount)
  const normalized = Object.is(rounded, -0) ? 0 : rounded
  return formatCurrency(normalized, getLocalCurrency()).replace(/[.,]00(?=\D*$)/, '')
}

function coreFontSize(label: string): number {
  if (label.length <= 8) return 19
  if (label.length <= 10) return 16.5
  return 14
}

export function clusterRadius(monthly: number, maxClusterMonthly: number): number {
  return Math.round(19 + Math.sqrt(Math.max(0, monthly) / Math.max(1, maxClusterMonthly)) * 10)
}

export function clusterPos(angleDeg: number): { x: number; y: number; rad: number } {
  const rad = (angleDeg * Math.PI) / 180
  return {
    x: ORBIT_CX + Math.cos(rad) * ORBIT_CLUSTER_R,
    y: ORBIT_CY + Math.sin(rad) * ORBIT_CLUSTER_R,
    rad,
  }
}

/**
 * Where a phone writes a cluster's name: under its disc, or over it for the one at the top. A disc
 * beside the core ring has 102 units there, so a long name moves outward, off the ring.
 */
export function narrowNameAt(
  angleDeg: number,
  r: number,
  name: string
): { x: number; y: number; half: number } {
  const pos = clusterPos(angleDeg)
  const y = Math.sin(pos.rad) < -0.9 ? pos.y - r - 12 : pos.y + r + 17
  const half = (name.length * NARROW_NAME_CHAR_W) / 2
  const side = Math.abs(Math.cos(pos.rad)) < 0.08 ? 0 : Math.sign(Math.cos(pos.rad))
  if (side === 0) return { x: pos.x, y, half }
  // How far the core ring reaches sideways at the height of the name (its letters are 10 tall).
  const off = Math.max(0, Math.abs(y - 4 - ORBIT_CY) - 7)
  const room = ORBIT_CORE_R + 5
  const reach = off < room ? Math.sqrt(room * room - off * off) : 0
  const from = Math.abs(pos.x - ORBIT_CX)
  const clear = reach > 0 ? Math.max(from, reach + half) : from
  return { x: ORBIT_CX + side * Math.min(clear, NARROW_HALF - 4 - half), y, half }
}

export function satelliteStepDeg(slotCount: number): number {
  if (slotCount <= 1) return 0
  if (slotCount === 2) return 32
  if (slotCount === 3) return 28
  if (slotCount === 4) return 26
  return 24
}

function truncateText(value: string, max: number): string {
  const trimmed = value.trim()
  if (max <= 2) return trimmed.slice(0, Math.max(0, max))
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1).trimEnd()}.`
}

export function estimateLabelBounds(
  tx: number,
  ty: number,
  anchor: 'start' | 'middle' | 'end',
  displayName: string,
  displayMeta: string,
  showMeta: boolean
): LabelRect {
  const nameW = displayName.length * NAME_CHAR_W
  const metaW = showMeta ? displayMeta.length * META_CHAR_W : 0
  const w = Math.max(nameW, metaW)
  const left =
    anchor === 'start'
      ? tx - LABEL_PAD_X
      : anchor === 'end'
        ? tx - w - LABEL_PAD_X
        : tx - w / 2 - LABEL_PAD_X
  const right =
    anchor === 'start'
      ? tx + w + LABEL_PAD_X
      : anchor === 'end'
        ? tx + LABEL_PAD_X
        : tx + w / 2 + LABEL_PAD_X
  const top = ty - NAME_ASCENT - LABEL_PAD_Y
  const bottom = (showMeta ? ty + META_OFFSET_Y + META_DESCENT : ty + NAME_DESCENT) + LABEL_PAD_Y
  return { left, right, top, bottom }
}

export function rectsOverlap(a: LabelRect, b: LabelRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

export function rectOverlapsCircle(rect: LabelRect, circle: ObstacleCircle): boolean {
  const closestX = Math.max(rect.left, Math.min(circle.cx, rect.right))
  const closestY = Math.max(rect.top, Math.min(circle.cy, rect.bottom))
  const dx = circle.cx - closestX
  const dy = circle.cy - closestY
  return dx * dx + dy * dy < circle.r * circle.r
}

function fitsInViewBox(rect: LabelRect): boolean {
  return (
    rect.left >= 6 &&
    rect.right <= ORBIT_VIEW_W - 6 &&
    rect.top >= 4 &&
    rect.bottom <= ORBIT_VIEW_H - 4
  )
}

function fitCopyToWidth(text: string, maxChars: number, availWidth: number, charW: number): string {
  const maxByWidth = Math.max(4, Math.floor(availWidth / charW))
  return truncateText(text, Math.min(maxChars, maxByWidth))
}

function buildLeaderLine(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  anchor: 'start' | 'middle' | 'end',
  showMeta: boolean
): { x1: number; y1: number; x2: number; y2: number } | null {
  const shiftedY = Math.abs(ty - sy) > 10
  const shiftedX = anchor !== 'middle' && Math.abs(sx - tx) > ORBIT_SAT_DISC_R + 14
  if (!shiftedY && !shiftedX) return null
  const lx = anchor === 'start' ? tx - 4 : anchor === 'end' ? tx + 4 : tx
  const ly = showMeta ? ty + 3 : ty - 3
  const dx = lx - sx
  const dy = ly - sy
  const dist = Math.hypot(dx, dy)
  if (dist <= ORBIT_SAT_DISC_R + 6) return null
  const x1 = sx + (dx / dist) * (ORBIT_SAT_DISC_R + 2)
  const y1 = sy + (dy / dist) * (ORBIT_SAT_DISC_R + 2)
  return { x1, y1, x2: lx, y2: ly }
}

interface CandidateState {
  input: SatelliteLayoutInput
  side: 'center' | 'left' | 'right'
  anchor: 'start' | 'middle' | 'end'
  tx: number
  ty: number
  displayName: string
  displayMeta: string
  showMeta: boolean
  showLabel: boolean
}

function relaxVerticalStack(stack: CandidateState[]): void {
  if (stack.length === 0) return
  stack.sort(
    (a, b) => a.ty - b.ty || a.input.sy - b.input.sy || a.input.key.localeCompare(b.input.key)
  )

  // Pass 1: top -> bottom separation
  stack[0]!.ty = Math.max(LABEL_MIN_Y, stack[0]!.ty)
  for (let i = 1; i < stack.length; i++) {
    const prev = stack[i - 1]!
    const cur = stack[i]!
    if (cur.ty < prev.ty + LABEL_MIN_GAP) {
      cur.ty = prev.ty + LABEL_MIN_GAP
    }
  }

  // Pass 2: bottom -> top clamp inside viewport
  const lastIdx = stack.length - 1
  stack[lastIdx]!.ty = Math.min(LABEL_MAX_Y, stack[lastIdx]!.ty)
  for (let i = lastIdx - 1; i >= 0; i--) {
    const next = stack[i + 1]!
    const cur = stack[i]!
    if (cur.ty > next.ty - LABEL_MIN_GAP) {
      cur.ty = next.ty - LABEL_MIN_GAP
    }
  }

  // Pass 3: keep top edge inside viewBox if tightly stacked
  if (stack[0]!.ty < LABEL_MIN_Y) {
    stack[0]!.ty = LABEL_MIN_Y
    for (let i = 1; i < stack.length; i++) {
      const prev = stack[i - 1]!
      const cur = stack[i]!
      if (cur.ty < prev.ty + LABEL_MIN_GAP) {
        cur.ty = Math.min(LABEL_MAX_Y, prev.ty + LABEL_MIN_GAP)
      }
    }
  }
}

/**
 * Pure, deterministic satellite label placement engine:
 * 1. Strictly centered top/bottom spokes (`|cos| < 0.08`) use `middle` anchor above/below the disc.
 * 2. Every other spoke splits cleanly outward away from the vertical centerline (`end` left, `start` right).
 * 3. Runs a 2-pass vertical collision-relaxation solver independently on the left and right stacks.
 * 4. Runs a dynamic occlusion guard against every already-placed label, every satellite/cluster disc,
 *    and the SVG viewBox bounds: tries small nudges first, then drops the 2nd-line meta or shortens
 *    the name, and hides the inline label only if overlap cannot be avoided (keeping the icon disc
 *    visible so hover/focus/tap still reveals full details in the core ring).
 */
export function layoutSatelliteLabels(
  inputs: readonly SatelliteLayoutInput[],
  obstacles: readonly ObstacleCircle[]
): SatelliteLabelPlacement[] {
  const candidates: CandidateState[] = inputs.map((input) => {
    const rad = (input.angleDeg * Math.PI) / 180
    const cosA = Math.cos(rad)
    const sinA = Math.sin(rad)

    let side: CandidateState['side']
    let anchor: CandidateState['anchor']
    let tx: number
    let ty: number

    if (Math.abs(cosA) < 0.08) {
      side = 'center'
      anchor = 'middle'
      tx = input.sx
      ty =
        sinA < 0
          ? Math.max(LABEL_MIN_Y, input.sy - ORBIT_SAT_DISC_R - 22)
          : Math.min(LABEL_MAX_Y, input.sy + ORBIT_SAT_DISC_R + 18)
    } else if (input.sx < ORBIT_CX) {
      side = 'left'
      anchor = 'end'
      tx = Math.max(124, input.sx - ORBIT_SAT_DISC_R - 10)
      ty = sinA < -0.85 ? input.sy - 16 : sinA > 0.85 ? input.sy + 12 : input.sy - 4
    } else {
      side = 'right'
      anchor = 'start'
      tx = Math.min(ORBIT_VIEW_W - 124, input.sx + ORBIT_SAT_DISC_R + 10)
      ty = sinA < -0.85 ? input.sy - 16 : sinA > 0.85 ? input.sy + 12 : input.sy - 4
    }

    const availW =
      anchor === 'end'
        ? tx - LABEL_MARGIN_X - LABEL_PAD_X
        : anchor === 'start'
          ? ORBIT_VIEW_W - LABEL_MARGIN_X - LABEL_PAD_X - tx
          : Math.min(tx - LABEL_MARGIN_X, ORBIT_VIEW_W - LABEL_MARGIN_X - tx) * 2 - LABEL_PAD_X * 2

    const displayName = fitCopyToWidth(input.name, 15, availW, NAME_CHAR_W)
    const displayMeta = input.meta ? fitCopyToWidth(input.meta, 24, availW, META_CHAR_W) : ''

    return {
      input,
      side,
      anchor,
      tx,
      ty,
      displayName,
      displayMeta,
      showMeta: displayMeta.length > 0,
      showLabel: true,
    }
  })

  relaxVerticalStack(candidates.filter((c) => c.side === 'left'))
  relaxVerticalStack(candidates.filter((c) => c.side === 'right'))

  // Resolve in deterministic order: centered crown/nadir first, then left/right stacks top-to-bottom.
  const order = [...candidates].sort((a, b) => {
    const rank = (s: CandidateState['side']) => (s === 'center' ? 0 : 1)
    return rank(a.side) - rank(b.side) || a.ty - b.ty || a.input.key.localeCompare(b.input.key)
  })

  const acceptedRects: LabelRect[] = []
  const resolvedByKey = new Map<string, SatelliteLabelPlacement>()

  const conflicts = (rect: LabelRect): boolean => {
    if (!fitsInViewBox(rect)) return true
    for (const circle of obstacles) {
      if (rectOverlapsCircle(rect, circle)) return true
    }
    for (const existing of acceptedRects) {
      if (rectsOverlap(rect, existing)) return true
    }
    return false
  }

  for (const cand of order) {
    const dirX = cand.side === 'left' ? -1 : cand.side === 'right' ? 1 : 0
    const tryPlacement = (
      tx: number,
      ty: number,
      displayName: string,
      displayMeta: string,
      showMeta: boolean
    ): LabelRect | null => {
      const clampedY = Math.max(LABEL_MIN_Y, Math.min(LABEL_MAX_Y, ty))
      const bounds = estimateLabelBounds(
        tx,
        clampedY,
        cand.anchor,
        displayName,
        displayMeta,
        showMeta
      )
      if (!conflicts(bounds)) {
        cand.tx = tx
        cand.ty = clampedY
        cand.displayName = displayName
        cand.displayMeta = displayMeta
        cand.showMeta = showMeta
        cand.showLabel = true
        return bounds
      }
      return null
    }

    const nudgeOffsets: ReadonlyArray<readonly [number, number]> = [
      [0, 0],
      [0, -10],
      [0, 10],
      [dirX * 10, 0],
      [0, -18],
      [0, 18],
      [dirX * 12, -12],
      [dirX * 12, 12],
      [0, -26],
      [0, 26],
    ]

    let placed: LabelRect | null = null

    // Stage 1: full 2-line label (name + meta)
    for (const [dx, dy] of nudgeOffsets) {
      placed = tryPlacement(
        cand.tx + dx,
        cand.ty + dy,
        cand.displayName,
        cand.displayMeta,
        cand.showMeta
      )
      if (placed) break
    }

    // Stage 2: drop 2nd-line meta if 2-line box still collides
    if (!placed && cand.showMeta) {
      for (const [dx, dy] of nudgeOffsets) {
        placed = tryPlacement(cand.tx + dx, cand.ty + dy, cand.displayName, '', false)
        if (placed) break
      }
    }

    // Stage 3: compact single-line name
    if (!placed) {
      const compactName = truncateText(cand.input.name, 10)
      for (const [dx, dy] of nudgeOffsets) {
        placed = tryPlacement(cand.tx + dx, cand.ty + dy, compactName, '', false)
        if (placed) break
      }
    }

    if (placed) {
      acceptedRects.push(placed)
      resolvedByKey.set(cand.input.key, {
        key: cand.input.key,
        tx: cand.tx,
        ty: cand.ty,
        anchor: cand.anchor,
        displayName: cand.displayName,
        displayMeta: cand.displayMeta,
        showMeta: cand.showMeta,
        showLabel: true,
        leader: buildLeaderLine(
          cand.input.sx,
          cand.input.sy,
          cand.tx,
          cand.ty,
          cand.anchor,
          cand.showMeta
        ),
        bounds: placed,
      })
    } else {
      resolvedByKey.set(cand.input.key, {
        key: cand.input.key,
        tx: cand.tx,
        ty: cand.ty,
        anchor: cand.anchor,
        displayName: cand.displayName,
        displayMeta: '',
        showMeta: false,
        showLabel: false,
        leader: null,
        bounds: null,
      })
    }
  }

  return inputs.map((input) => resolvedByKey.get(input.key)!)
}

interface SatelliteSlot {
  kind: 'item' | 'more'
  key: string
  item?: RecurringRecord
  extraCount?: number
  sx: number
  sy: number
  x1: number
  y1: number
  x2: number
  y2: number
  tx: number
  ty: number
  anchor: 'start' | 'middle' | 'end'
  displayName: string
  displayMeta: string
  showMeta: boolean
  showLabel: boolean
  leader: { x1: number; y1: number; x2: number; y2: number } | null
  isSoonest: boolean
}

export default function RecurringOrbit(props: RecurringOrbitProps) {
  // The width the orbit is drawn at: a phone's crops to the ring (ORBIT_NARROW_BELOW). Read once
  // it is in the page and before it is painted. Read as it was made, it had no width yet: a phone
  // painted the wide one first, and the chips under the ring jumped down when the observer answered.
  const [narrow, setNarrow] = createSignal(false)
  let canvasEl: HTMLDivElement | undefined
  onMount(() => {
    const el = canvasEl
    if (!el) return
    const read = () => {
      const w = el.getBoundingClientRect().width
      if (w > 0) setNarrow(w < ORBIT_NARROW_BELOW)
    }
    read()
    if (typeof ResizeObserver === 'undefined') return
    const widthObserver = new ResizeObserver(read)
    widthObserver.observe(el)
    onCleanup(() => {
      widthObserver.disconnect()
    })
  })
  const [hoveredClusterId, setHoveredClusterId] = createSignal<string | null>(null)
  const [hoveredSatelliteKey, setHoveredSatelliteKey] = createSignal<string | null>(null)
  let leaveTimer: ReturnType<typeof setTimeout> | undefined
  let stageEl: HTMLDivElement | undefined
  let coreRingEl: SVGGElement | undefined

  onCleanup(() => {
    if (leaveTimer !== undefined) clearTimeout(leaveTimer)
  })

  const today = () => props.today ?? localToday()

  const activeClusterId = () => hoveredClusterId() ?? props.lockedClusterId

  const expandedCluster = createMemo<RecurringCluster | null>(() => {
    const id = activeClusterId()
    if (!id) return null
    return props.model.clusters.find((c) => c.id === id) ?? null
  })

  const lockedCluster = createMemo<RecurringCluster | null>(() => {
    if (!props.lockedClusterId) return null
    return props.model.clusters.find((c) => c.id === props.lockedClusterId) ?? null
  })

  const satelliteGeometry = createMemo(() => {
    const c = expandedCluster()
    if (!c) return null
    const pos = clusterPos(c.angleDeg)
    const r = clusterRadius(c.monthlyTotal, props.model.maxClusterMonthly)
    const overflow = c.items.length > MAX_VISIBLE_SATELLITES
    const visibleItems = overflow ? c.items.slice(0, MAX_VISIBLE_SATELLITES - 1) : c.items
    const extraCount = overflow ? c.items.length - visibleItems.length : 0
    const slotCount = visibleItems.length + (overflow ? 1 : 0)

    const stepDeg = satelliteStepDeg(slotCount)
    const startDeg = c.angleDeg - ((slotCount - 1) * stepDeg) / 2

    const aStart = ((startDeg - 8) * Math.PI) / 180
    const aEnd = ((startDeg + (slotCount - 1) * stepDeg + 8) * Math.PI) / 180
    const arcPath =
      slotCount > 1
        ? `M ${(ORBIT_CX + Math.cos(aStart) * ORBIT_SAT_R).toFixed(1)} ${(ORBIT_CY + Math.sin(aStart) * ORBIT_SAT_R).toFixed(1)} A ${ORBIT_SAT_R} ${ORBIT_SAT_R} 0 0 1 ${(ORBIT_CX + Math.cos(aEnd) * ORBIT_SAT_R).toFixed(1)} ${(ORBIT_CY + Math.sin(aEnd) * ORBIT_SAT_R).toFixed(1)}`
        : null

    const soonestId = props.model.soonestItem?.id ?? null
    const now = today()

    interface RawSlot {
      kind: 'item' | 'more'
      key: string
      item?: RecurringRecord
      extraCount?: number
      angleDeg: number
      sx: number
      sy: number
      x1: number
      y1: number
      x2: number
      y2: number
      name: string
      meta: string
      isSoonest: boolean
    }

    const rawSlots: RawSlot[] = []
    const pushSlot = (idx: number, kind: 'item' | 'more', item?: RecurringRecord) => {
      const sDeg = startDeg + idx * stepDeg
      const sRad = (sDeg * Math.PI) / 180
      const sx = ORBIT_CX + Math.cos(sRad) * ORBIT_SAT_R
      const sy = ORBIT_CY + Math.sin(sRad) * ORBIT_SAT_R

      const dx = sx - pos.x
      const dy = sy - pos.y
      const dist = Math.hypot(dx, dy) || 1
      const x1 = pos.x + (dx / dist) * (r + 3)
      const y1 = pos.y + (dy / dist) * (r + 3)
      const x2 = sx - (dx / dist) * (ORBIT_SAT_DISC_R + 2)
      const y2 = sy - (dy / dist) * (ORBIT_SAT_DISC_R + 2)

      const key = kind === 'item' && item ? `item-${item.id}` : `more-${c.id}`
      const name = kind === 'item' && item ? item.name : `+${extraCount} more`
      const meta =
        kind === 'item' && item
          ? `${wholeMoney(itemMonthlyEquiv(item))}/mo · ${compactDueWords(item, now)}`
          : 'View in list'

      rawSlots.push({
        kind,
        key,
        item,
        extraCount: kind === 'more' ? extraCount : undefined,
        angleDeg: sDeg,
        sx,
        sy,
        x1,
        y1,
        x2,
        y2,
        name,
        meta,
        isSoonest: kind === 'item' && item !== undefined && soonestId === item.id,
      })
    }

    visibleItems.forEach((item, idx) => {
      pushSlot(idx, 'item', item)
    })
    if (overflow) pushSlot(visibleItems.length, 'more')

    const obstacles: ObstacleCircle[] = [
      { cx: ORBIT_CX, cy: ORBIT_CY, r: ORBIT_CORE_R + 4 },
      ...props.model.clusters.map((cluster) => {
        const cPos = clusterPos(cluster.angleDeg)
        return {
          cx: cPos.x,
          cy: cPos.y,
          r: clusterRadius(cluster.monthlyTotal, props.model.maxClusterMonthly) + 3,
        }
      }),
      ...rawSlots.map((slot) => ({ cx: slot.sx, cy: slot.sy, r: ORBIT_SAT_DISC_R + 3 })),
    ]

    const placements = layoutSatelliteLabels(
      rawSlots.map((slot) => ({
        key: slot.key,
        angleDeg: slot.angleDeg,
        sx: slot.sx,
        sy: slot.sy,
        name: slot.name,
        meta: slot.meta,
      })),
      obstacles
    )

    const slots: SatelliteSlot[] = rawSlots.map((raw, idx) => {
      const placed = placements[idx]!
      return {
        kind: raw.kind,
        key: raw.key,
        item: raw.item,
        extraCount: raw.extraCount,
        sx: raw.sx,
        sy: raw.sy,
        x1: raw.x1,
        y1: raw.y1,
        x2: raw.x2,
        y2: raw.y2,
        tx: placed.tx,
        ty: placed.ty,
        anchor: placed.anchor,
        displayName: placed.displayName,
        displayMeta: placed.displayMeta,
        showMeta: placed.showMeta,
        showLabel: placed.showLabel,
        leader: placed.leader,
        isSoonest: raw.isSoonest,
      }
    })

    return { cluster: c, arcPath, slots }
  })

  const hoveredSatellite = createMemo<SatelliteSlot | null>(() => {
    const key = hoveredSatelliteKey()
    const geom = satelliteGeometry()
    if (!key || !geom) return null
    return geom.slots.find((slot) => slot.key === key) ?? null
  })

  const coreReadout = createMemo(() => {
    const sat = hoveredSatellite()
    const expanded = expandedCluster()
    if (sat && expanded) {
      if (sat.kind === 'item' && sat.item) {
        const top = `${wholeMoney(itemMonthlyEquiv(sat.item))}/mo`
        return {
          top,
          mid: truncateText(sat.item.name, 14).toUpperCase(),
          bot: compactDueWords(sat.item, today()),
          fontSize: coreFontSize(top),
        }
      }
      const top = `+${sat.extraCount ?? 0} more`
      return {
        top,
        mid: truncateText(expanded.shortName, 14).toUpperCase(),
        bot: 'Open full list',
        fontSize: coreFontSize(top),
      }
    }
    if (expanded) {
      const top = `${wholeMoney(expanded.monthlyTotal)}/mo`
      return {
        top,
        mid: truncateText(expanded.shortName, 14).toUpperCase(),
        bot: `${expanded.sharePct}% share`,
        fontSize: coreFontSize(top),
      }
    }
    const top = `${wholeMoney(props.model.totalMonthly)}/mo`
    return {
      top,
      mid: 'MONTHLY PACE',
      // The yearly figure alone: with the count in front of it the line ran over the ring.
      bot: `${wholeMoney(props.model.totalYearly)}/yr`,
      fontSize: coreFontSize(top),
    }
  })

  const cancelLeave = () => {
    if (leaveTimer !== undefined) {
      clearTimeout(leaveTimer)
      leaveTimer = undefined
    }
  }

  const scheduleLeave = () => {
    cancelLeave()
    setHoveredSatelliteKey(null)
    leaveTimer = setTimeout(() => {
      setHoveredClusterId(null)
    }, 160)
  }

  const toggleClusterLock = (clusterId: string) => {
    cancelLeave()
    setHoveredSatelliteKey(null)
    if (props.lockedClusterId === clusterId) {
      props.onLockCluster(null)
      setHoveredClusterId(null)
    } else {
      props.onLockCluster(clusterId)
      setHoveredClusterId(null)
    }
  }

  const clearSelection = () => {
    cancelLeave()
    setHoveredSatelliteKey(null)
    setHoveredClusterId(null)
    props.onLockCluster(null)
  }

  // Prototype: under a look the orbit fills its card. The view box is cut to what the orbit
  // draws at rest (its clusters and labels) with a margin for the satellites, so the ring reads
  // larger and its labels at about 1.5 times their size.
  let orbitSvg: SVGSVGElement | undefined
  const [fitBox, setFitBox] = createSignal<string | null>(null)
  createEffect(
    on(
      () => [props.model.clusters.length, narrow()] as const,
      () => {
        requestAnimationFrame(() => {
          if (!orbitSvg || !document.documentElement.hasAttribute('data-look') || narrow()) {
            setFitBox(null)
            return
          }
          const b = orbitSvg.getBBox()
          if (!b.width || !b.height) return
          const m = 22
          setFitBox(
            `${(b.x - m).toFixed(1)} ${(b.y - m).toFixed(1)} ${(b.width + 2 * m).toFixed(1)} ${(b.height + 2 * m).toFixed(1)}`
          )
        })
      }
    )
  )

  return (
    <div
      ref={stageEl}
      class={styles.orbitStage}
      data-test-id="recurring-orbit"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          if (
            hoveredSatelliteKey() !== null ||
            hoveredClusterId() !== null ||
            props.lockedClusterId !== null
          ) {
            e.preventDefault()
            const activeCluster = props.lockedClusterId ?? hoveredClusterId()
            const focusWasInSat =
              typeof document !== 'undefined' &&
              document.activeElement instanceof Element &&
              Boolean(document.activeElement.closest('[data-test-id="orbit-satellites"]'))
            clearSelection()
            if (focusWasInSat) {
              const target =
                (activeCluster
                  ? stageEl?.querySelector<SVGGElement>(
                      `[data-test-id="orbit-cluster-${activeCluster}"]`
                    )
                  : null) ?? coreRingEl
              target?.focus()
            }
          }
        }
      }}
    >
      <div class={styles.orbitCanvas} ref={canvasEl}>
        <svg
          ref={orbitSvg}
          class={styles.orbitSvg}
          viewBox={fitBox() ?? (narrow() ? NARROW_VIEW_BOX : `0 0 ${ORBIT_VIEW_W} ${ORBIT_VIEW_H}`)}
          data-narrow={narrow() ? 'true' : undefined}
          role="img"
          aria-label={`Recurring orbit showing ${coreReadout().top} monthly pace across ${props.model.clusters.length} spending clusters`}
          data-test-id="recurring-orbit-svg"
          onMouseLeave={scheduleLeave}
        >
          <circle cx={ORBIT_CX} cy={ORBIT_CY} r={ORBIT_CLUSTER_R} class={styles.orbitTrack} />

          {/* Hairline radial connectors from core to clusters */}
          <For each={props.model.clusters}>
            {(c) => {
              const pos = () => clusterPos(c.angleDeg)
              const isExpanded = () => activeClusterId() === c.id
              const isDimmed = () => activeClusterId() !== null && !isExpanded()
              return (
                <line
                  x1={ORBIT_CX}
                  y1={ORBIT_CY}
                  x2={pos().x.toFixed(1)}
                  y2={pos().y.toFixed(1)}
                  stroke={c.colorVar}
                  stroke-width={isExpanded() ? 1.5 : 1}
                  opacity={isDimmed() ? 0.08 : isExpanded() ? 0.55 : 0.25}
                />
              )
            }}
          </For>

          {/* Center core ring */}
          <g
            ref={coreRingEl}
            class={styles.orbitCoreGroup}
            tabIndex={0}
            role="button"
            data-read-only-ok="true"
            data-test-id="orbit-core-ring"
            aria-label="Show all recurring clusters"
            onClick={clearSelection}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                clearSelection()
              }
            }}
          >
            <circle
              cx={ORBIT_CX}
              cy={ORBIT_CY}
              r={ORBIT_CORE_R}
              class={`${styles.orbitCoreRing} tc-core`}
            />
            <text
              x={ORBIT_CX}
              y={ORBIT_CY - 5}
              text-anchor="middle"
              class={styles.orbitCoreValue}
              data-test-id="orbit-core-value"
              style={{ 'font-size': `${coreReadout().fontSize}px` }}
            >
              {coreReadout().top}
            </text>
            <text
              x={ORBIT_CX}
              y={ORBIT_CY + 12}
              text-anchor="middle"
              class={styles.orbitCoreLabel}
              classList={{ [styles.orbitCoreLabelLong]: coreReadout().mid.length > 11 }}
              data-test-id="orbit-core-label"
            >
              {coreReadout().mid}
            </text>
            <text
              x={ORBIT_CX}
              y={ORBIT_CY + (narrow() ? 28 : 25)}
              text-anchor="middle"
              class={styles.orbitCoreSub}
              data-test-id="orbit-core-sub"
            >
              {coreReadout().bot}
            </text>
          </g>

          {/* A phone's cluster names, under their discs. They step aside for an open cluster's
              satellites, which the tray names. */}
          <For each={narrow() ? props.model.clusters : []}>
            {(c) => {
              const name = () => truncateText(c.name, NARROW_NAME_CHARS)
              const at = createMemo(() =>
                narrowNameAt(
                  c.angleDeg,
                  clusterRadius(c.monthlyTotal, props.model.maxClusterMonthly),
                  name()
                )
              )
              return (
                <g class={styles.clusterRestLabel} opacity={activeClusterId() === null ? 1 : 0}>
                  <text
                    x={at().x.toFixed(1)}
                    y={at().y.toFixed(1)}
                    text-anchor="middle"
                    class={styles.clusterRestTitle}
                  >
                    {name()}
                  </text>
                </g>
              )
            }}
          </For>

          {/* Resting outer cluster labels (sibling layer so cluster hit boxes stay circle-only). */}
          <For each={narrow() ? [] : props.model.clusters}>
            {(c) => {
              const layout = createMemo(() => {
                const pos = clusterPos(c.angleDeg)
                const r = clusterRadius(c.monthlyTotal, props.model.maxClusterMonthly)
                const norm = ((((c.angleDeg + 180) % 360) + 360) % 360) - 180
                if (norm <= -75 && norm >= -105) {
                  return { x: pos.x, y: pos.y - r - 22, anchor: 'middle' as const }
                }
                if (norm >= 75 && norm <= 105) {
                  return { x: pos.x, y: pos.y + r + 18, anchor: 'middle' as const }
                }
                if (Math.cos(pos.rad) >= 0) {
                  return { x: pos.x + r + 11, y: pos.y - 2, anchor: 'start' as const }
                }
                return { x: pos.x - r - 11, y: pos.y - 2, anchor: 'end' as const }
              })
              const isExpanded = () => activeClusterId() === c.id
              const isDimmed = () => activeClusterId() !== null && !isExpanded()
              const itemWord = () => (c.items.length === 1 ? 'item' : 'items')

              return (
                <g
                  class={styles.clusterRestLabel}
                  opacity={isExpanded() ? 0 : isDimmed() ? 0.22 : 1}
                >
                  <text
                    x={layout().x.toFixed(1)}
                    y={layout().y.toFixed(1)}
                    text-anchor={layout().anchor}
                    class={styles.clusterRestTitle}
                  >
                    {truncateText(c.name, 19)}
                  </text>
                  <text
                    x={layout().x.toFixed(1)}
                    y={(layout().y + 14).toFixed(1)}
                    text-anchor={layout().anchor}
                    class={styles.clusterRestMeta}
                  >
                    {c.items.length} {itemWord()}
                  </text>
                </g>
              )
            }}
          </For>

          {/* Interactive cluster discs */}
          <For each={props.model.clusters}>
            {(c) => {
              const geom = createMemo(() => {
                const pos = clusterPos(c.angleDeg)
                const r = clusterRadius(c.monthlyTotal, props.model.maxClusterMonthly)
                const warmAngle = pos.rad - 0.65
                return {
                  ...pos,
                  r,
                  wx: pos.x + Math.cos(warmAngle) * (r + 1),
                  wy: pos.y + Math.sin(warmAngle) * (r + 1),
                }
              })
              const isExpanded = () => activeClusterId() === c.id
              const isDimmed = () => activeClusterId() !== null && !isExpanded()

              return (
                <g
                  class={styles.clusterGroup}
                  classList={{ [styles.clusterGroupDimmed]: isDimmed() }}
                  data-test-id={`orbit-cluster-${c.id}`}
                  data-cluster-id={c.id}
                  data-read-only-ok="true"
                  tabIndex={0}
                  role="button"
                  aria-expanded={isExpanded()}
                  aria-label={`${c.name}, ${wholeMoney(c.monthlyTotal)} per month across ${c.items.length} ${c.items.length === 1 ? 'item' : 'items'}`}
                  onMouseEnter={() => {
                    cancelLeave()
                    setHoveredSatelliteKey(null)
                    setHoveredClusterId(c.id)
                  }}
                  onClick={(e) => {
                    e.stopPropagation()
                    toggleClusterLock(c.id)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      toggleClusterLock(c.id)
                    }
                  }}
                >
                  <circle
                    cx={geom().x.toFixed(1)}
                    cy={geom().y.toFixed(1)}
                    r={geom().r + 8}
                    fill="transparent"
                  />
                  <circle
                    cx={geom().x.toFixed(1)}
                    cy={geom().y.toFixed(1)}
                    r={geom().r + 6}
                    class={styles.clusterFocusRing}
                    style={isExpanded() ? { stroke: c.colorVar } : undefined}
                  />
                  <circle
                    cx={geom().x.toFixed(1)}
                    cy={geom().y.toFixed(1)}
                    r={geom().r + 4}
                    fill={c.colorVar}
                    opacity={isExpanded() ? 0.22 : 0.12}
                    class="tc-rim"
                  />
                  <circle
                    cx={geom().x.toFixed(1)}
                    cy={geom().y.toFixed(1)}
                    r={geom().r}
                    fill={c.colorVar}
                    stroke="var(--card-bg)"
                    stroke-width="2"
                    class="tc-enamel"
                  />
                  <circle
                    cx={geom().x.toFixed(1)}
                    cy={geom().y.toFixed(1)}
                    r={geom().r}
                    class="tc-gloss"
                  />
                  <text
                    x={geom().x.toFixed(1)}
                    y={(geom().y + 4).toFixed(1)}
                    text-anchor="middle"
                    class={styles.clusterAmount}
                  >
                    {wholeMoney(c.monthlyTotal)}
                  </text>
                  <Show when={c.hasWarm}>
                    <circle
                      cx={geom().wx.toFixed(1)}
                      cy={geom().wy.toFixed(1)}
                      r="5"
                      fill="var(--accent-warm)"
                      stroke="var(--card-bg)"
                      stroke-width="2"
                      opacity={isExpanded() ? 0 : 1}
                      data-warm-touch={isExpanded() ? undefined : 'true'}
                    />
                  </Show>
                </g>
              )
            }}
          </For>

          {/* 2nd-tier radial satellite spoke expansion */}
          <Show when={satelliteGeometry()}>
            {(geom) => (
              <g class={styles.satLayer} data-test-id="orbit-satellites">
                <Show when={geom().arcPath}>
                  {(d) => (
                    <path
                      d={d()}
                      fill="none"
                      stroke={geom().cluster.colorVar}
                      stroke-width="1"
                      stroke-dasharray="2 5"
                      opacity="0.35"
                    />
                  )}
                </Show>

                <For each={geom().slots}>
                  {(slot) => {
                    const isActive = () => hoveredSatelliteKey() === slot.key
                    const isDimmed = () =>
                      hoveredSatelliteKey() !== null && hoveredSatelliteKey() !== slot.key
                    const activate = () => {
                      cancelLeave()
                      setHoveredSatelliteKey(slot.key)
                    }
                    const activateOnFocus = (e: FocusEvent & { currentTarget: SVGGElement }) => {
                      if (isKeyboardFocus(e.currentTarget)) activate()
                    }
                    const deactivate = () => {
                      if (hoveredSatelliteKey() === slot.key) setHoveredSatelliteKey(null)
                    }

                    return (
                      <Show
                        when={slot.kind === 'item' ? slot.item : undefined}
                        fallback={
                          <g
                            class={styles.satNode}
                            classList={{
                              [styles.satNodeActive]: isActive(),
                              [styles.satNodeDimmed]: isDimmed(),
                            }}
                            data-read-only-ok="true"
                            data-test-id="orbit-satellite-more"
                            tabIndex={0}
                            role="button"
                            aria-label={`View ${slot.extraCount} more items in ${geom().cluster.name}`}
                            onMouseEnter={activate}
                            onMouseLeave={deactivate}
                            onFocus={activateOnFocus}
                            onBlur={deactivate}
                            onClick={(e) => {
                              e.stopPropagation()
                              setHoveredSatelliteKey(null)
                              props.onLockCluster(geom().cluster.id)
                              props.onShowAllInList?.(geom().cluster.id)
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                setHoveredSatelliteKey(null)
                                props.onLockCluster(geom().cluster.id)
                                props.onShowAllInList?.(geom().cluster.id)
                              }
                            }}
                          >
                            <line
                              x1={slot.x1.toFixed(1)}
                              y1={slot.y1.toFixed(1)}
                              x2={slot.x2.toFixed(1)}
                              y2={slot.y2.toFixed(1)}
                              stroke={geom().cluster.colorVar}
                              stroke-width={isActive() ? 1.9 : 1.25}
                              opacity={isActive() ? 0.9 : 0.6}
                            />
                            <Show when={!narrow() && slot.leader}>
                              {(l) => (
                                <line
                                  x1={l().x1.toFixed(1)}
                                  y1={l().y1.toFixed(1)}
                                  x2={l().x2.toFixed(1)}
                                  y2={l().y2.toFixed(1)}
                                  stroke={geom().cluster.colorVar}
                                  class={styles.satLeader}
                                />
                              )}
                            </Show>
                            <circle
                              cx={slot.sx.toFixed(1)}
                              cy={slot.sy.toFixed(1)}
                              r={ORBIT_SAT_DISC_R}
                              class={styles.satDisc}
                              stroke={geom().cluster.colorVar}
                            />
                            <text
                              x={slot.sx.toFixed(1)}
                              y={(slot.sy + 4).toFixed(1)}
                              text-anchor="middle"
                              class={styles.satMoreCount}
                            >
                              +{slot.extraCount}
                            </text>
                            <Show when={!narrow() && slot.showLabel}>
                              <text
                                x={slot.tx.toFixed(1)}
                                y={slot.ty.toFixed(1)}
                                text-anchor={slot.anchor}
                                class={styles.satLabelName}
                              >
                                {slot.displayName}
                              </text>
                              <Show when={slot.showMeta}>
                                <text
                                  x={slot.tx.toFixed(1)}
                                  y={(slot.ty + META_OFFSET_Y).toFixed(1)}
                                  text-anchor={slot.anchor}
                                  class={styles.satLabelMeta}
                                >
                                  {slot.displayMeta}
                                </text>
                              </Show>
                            </Show>
                          </g>
                        }
                      >
                        {(itemAccessor) => {
                          const item = itemAccessor()
                          return (
                            <g
                              class={styles.satNode}
                              classList={{
                                [styles.satNodeActive]: isActive(),
                                [styles.satNodeDimmed]: isDimmed(),
                              }}
                              data-read-only-ok="true"
                              data-test-id={`orbit-satellite-${item.id}`}
                              tabIndex={0}
                              role="button"
                              aria-label={`Open ${item.name}, ${formatCurrency(item.amount, getLocalCurrency())}`}
                              onMouseEnter={activate}
                              onMouseLeave={deactivate}
                              onFocus={activateOnFocus}
                              onBlur={deactivate}
                              onClick={(e) => {
                                e.stopPropagation()
                                setHoveredSatelliteKey(null)
                                props.onOpenItem(item.id)
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault()
                                  setHoveredSatelliteKey(null)
                                  props.onOpenItem(item.id)
                                }
                              }}
                            >
                              <line
                                x1={slot.x1.toFixed(1)}
                                y1={slot.y1.toFixed(1)}
                                x2={slot.x2.toFixed(1)}
                                y2={slot.y2.toFixed(1)}
                                stroke={geom().cluster.colorVar}
                                stroke-width={isActive() ? 1.9 : 1.25}
                                opacity={isActive() ? 0.9 : 0.6}
                              />
                              <Show when={!narrow() && slot.leader}>
                                {(l) => (
                                  <line
                                    x1={l().x1.toFixed(1)}
                                    y1={l().y1.toFixed(1)}
                                    x2={l().x2.toFixed(1)}
                                    y2={l().y2.toFixed(1)}
                                    stroke={geom().cluster.colorVar}
                                    class={styles.satLeader}
                                  />
                                )}
                              </Show>
                              <circle
                                cx={slot.sx.toFixed(1)}
                                cy={slot.sy.toFixed(1)}
                                r={ORBIT_SAT_DISC_R}
                                class={styles.satDisc}
                                stroke={
                                  slot.isSoonest ? 'var(--accent-warm)' : geom().cluster.colorVar
                                }
                              />
                              <g
                                transform={`translate(${(slot.sx - 8).toFixed(1)}, ${(slot.sy - 8).toFixed(1)})`}
                              >
                                <RecurringBrandSvgGlyph item={item} size={16} />
                              </g>
                              <Show when={slot.isSoonest}>
                                <circle
                                  cx={(slot.sx + 10.5).toFixed(1)}
                                  cy={(slot.sy - 10.5).toFixed(1)}
                                  r="4.5"
                                  fill="var(--accent-warm)"
                                  stroke="var(--card-bg)"
                                  stroke-width="1.8"
                                  data-warm-touch="true"
                                />
                              </Show>
                              <Show when={!narrow() && slot.showLabel}>
                                <text
                                  x={slot.tx.toFixed(1)}
                                  y={slot.ty.toFixed(1)}
                                  text-anchor={slot.anchor}
                                  class={styles.satLabelName}
                                >
                                  {slot.displayName}
                                </text>
                                <Show when={slot.showMeta}>
                                  <text
                                    x={slot.tx.toFixed(1)}
                                    y={(slot.ty + META_OFFSET_Y).toFixed(1)}
                                    text-anchor={slot.anchor}
                                    class={styles.satLabelMeta}
                                    classList={{ [styles.satLabelWarm]: slot.isSoonest }}
                                  >
                                    {slot.displayMeta}
                                  </text>
                                </Show>
                              </Show>
                            </g>
                          )
                        }}
                      </Show>
                    )
                  }}
                </For>
              </g>
            )}
          </Show>
        </svg>
      </div>

      {/* Mobile-only 44px-target expanded cluster breakdown tray (hidden on desktop so cards stay height-aligned) */}
      <Show when={lockedCluster()}>
        {(cluster) => (
          <div class={styles.expandedTray} data-test-id="expanded-cluster-tray">
            <div class={styles.expandedTrayHead}>
              <span class={styles.expandedTrayTitle}>
                <span class={styles.chipDot} style={{ background: cluster().colorVar }} />
                <span>
                  {cluster().name} · {formatCurrency(cluster().monthlyTotal, getLocalCurrency())}/mo
                </span>
              </span>
              <button
                type="button"
                class={`${shell.btnSecondary} ${styles.trayClearBtn}`}
                data-read-only-ok="true"
                onClick={clearSelection}
              >
                Clear
              </button>
            </div>
            <div class={styles.expandedTrayList}>
              <For each={cluster().items}>
                {(item) => (
                  <div
                    class={styles.expandedTrayItem}
                    data-test-id={`orbit-tray-item-${item.id}`}
                    onClick={() => {
                      props.onOpenItem(item.id)
                    }}
                  >
                    <span class={styles.trayItemLeft}>
                      <RecurringIconTile item={item} size="mini" paid={item.paid} />
                      <span class={styles.trayItemCopy}>
                        <button
                          type="button"
                          class={styles.trayItemOpenBtn}
                          data-read-only-ok="true"
                          onClick={(e) => {
                            e.stopPropagation()
                            props.onOpenItem(item.id)
                          }}
                        >
                          {item.name}
                        </button>
                        <span class={styles.trayItemMeta}>
                          {compactDueWords(item, today())} ·{' '}
                          {item.frequency === 'yearly' ? 'Yearly' : 'Monthly'}
                        </span>
                      </span>
                    </span>
                    <span class={styles.trayItemAmount}>
                      {formatCurrency(itemMonthlyEquiv(item), getLocalCurrency())}/mo
                    </span>
                  </div>
                )}
              </For>
            </div>
          </div>
        )}
      </Show>

      {/* Cluster quick-select chips */}
      <div
        class={styles.orbitClusterChips}
        role="group"
        aria-label="Cluster quick select"
        data-test-id="orbit-cluster-chips"
      >
        <button
          type="button"
          class={styles.clusterChip}
          classList={{ [styles.clusterChipActive]: props.lockedClusterId === null }}
          data-read-only-ok="true"
          data-test-id="orbit-chip-all"
          aria-pressed={props.lockedClusterId === null}
          onClick={clearSelection}
        >
          All ({props.model.activeItems.length})
        </button>
        <For each={props.model.clusters}>
          {(c) => {
            const active = () => props.lockedClusterId === c.id
            return (
              <button
                type="button"
                class={styles.clusterChip}
                classList={{ [styles.clusterChipActive]: active() }}
                data-read-only-ok="true"
                data-test-id={`orbit-chip-${c.id}`}
                aria-pressed={active()}
                onClick={() => {
                  toggleClusterLock(c.id)
                }}
              >
                <span class={styles.chipDot} style={{ background: c.colorVar }} />
                <span>{c.shortName}</span>
                <span class={styles.chipAmount}>{wholeMoney(c.monthlyTotal)}</span>
              </button>
            )
          }}
        </For>
      </div>
    </div>
  )
}
