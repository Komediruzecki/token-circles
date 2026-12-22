import { GLASS_INNER_RADIUS } from '../model'
import { POUR_COIN_HEIGHT, POUR_COIN_RADIUS, POUR_INNER_RADIUS, POUR_PILES } from './pourData'
import type { ThemePolarity } from '../../whereItWent/model'
import type { JarLayoutModel, LayerMix } from '../model'
import type { PackedNoteTuple } from './pourData'
import type { CoinPose, ColumnFrame, DiscPose, NotePose } from './types'

export interface DecodedCoin {
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  top: number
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
}

const MAX_RENDER_COINS = 1400
const LAYER_ROT_RAD = (67 * Math.PI) / 180

function decodeBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64')
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  }
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function decodeOctNormal(oxByte: number, oyByte: number): readonly [number, number, number] {
  const ox = oxByte / 127
  const oy = oyByte / 127
  let x = ox
  let y = oy
  const z = 1 - Math.abs(x) - Math.abs(y)
  if (z < 0) {
    const nx = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1)
    const ny = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1)
    x = nx
    y = ny
  }
  const len = Math.hypot(x, y, z) || 1
  return [x / len, y / len, z / len]
}

const decodedPileCache = new Map<LayerMix, { coins: DecodedCoin[]; notes: DecodedNote[] }>()

/** Decode and cache one of the three baked piles on first use. */
export function decodePile(mix: LayerMix): { coins: DecodedCoin[]; notes: DecodedNote[] } {
  const hit = decodedPileCache.get(mix)
  if (hit) return hit

  const raw = POUR_PILES[mix]
  const bytes = decodeBase64(raw.coinsB64)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const count = Math.floor(bytes.byteLength / 6)
  const coins: DecodedCoin[] = new Array(count)
  const hh = POUR_COIN_HEIGHT * 0.5

  for (let i = 0; i < count; i++) {
    const off = i * 6
    const x = (view.getInt8(off) / 127) * POUR_INNER_RADIUS
    const z = (view.getInt8(off + 1) / 127) * POUR_INNER_RADIUS
    const y = view.getUint16(off + 2, true) / 100
    const [nx, ny, nz] = decodeOctNormal(view.getInt8(off + 4), view.getInt8(off + 5))
    const sinY = Math.sqrt(Math.max(0, 1 - ny * ny))
    const halfY = POUR_COIN_RADIUS * sinY + hh * Math.abs(ny)
    coins[i] = {
      x,
      y,
      z,
      nx,
      ny,
      nz,
      top: y + halfY,
      seed: ((i * 2654435761) >>> 0) / 4294967296,
    }
  }

  coins.sort((a, b) => a.top - b.top)
  const notes: DecodedNote[] = (raw.notes as readonly PackedNoteTuple[]).map((t, i) => ({
    x: t[0],
    y: t[1],
    z: t[2],
    yaw: t[3],
    pitch: t[4],
    roll: t[5],
    bend: t[6],
    top: t[7],
    seed: (((i + 17) * 2654435761) >>> 0) / 4294967296,
  }))

  const result = { coins, notes }
  decodedPileCache.set(mix, result)
  return result
}

/**
 * Build the pure geometric scene for a `JarLayoutModel`, slicing each layer's coins and notes
 * from the baked piles, turning coin piles 67 degrees per layer so none repeats, and culling
 * deep rear interior coins behind z < -15 or radius < 45 (except within 26 units of layer top).
 */
export function buildColumnScene(layout: JarLayoutModel, theme: ThemePolarity): ColumnScene {
  const layers: LayerScene[] = layout.layers.map((layer, idx) => {
    const pile = decodePile(layer.mix)
    const maxTop = layer.height - 0.5
    const rot = layer.mix === 'notes' ? 0 : idx * LAYER_ROT_RAD
    const cs = Math.cos(rot)
    const sn = Math.sin(rot)

    const coins: DecodedCoin[] = []
    for (let i = 0; i < pile.coins.length; i++) {
      const c = pile.coins[i]!
      if (c.top > maxTop) break
      const rx = c.x * cs - c.z * sn
      const rz = c.x * sn + c.z * cs
      const rnx = c.nx * cs - c.nz * sn
      const rnz = c.nx * sn + c.nz * cs

      // Keep rear coins in short layers (e.g. 2021..2023) so no hollow interior gaps appear
      const nearTop = c.top >= layer.height - 26 || layer.height < 64
      const rad = Math.hypot(rx, rz)
      if (!nearTop && (rz < -15 || rad < 45)) continue

      // Clamp gracefully inside inner glass radius after rotation
      const clampR = GLASS_INNER_RADIUS - 0.5
      let fx = rx
      let fz = rz
      if (rad > clampR) {
        fx *= clampR / rad
        fz *= clampR / rad
      }

      coins.push({
        x: fx,
        y: c.y,
        z: fz,
        nx: rnx,
        ny: c.ny,
        nz: rnz,
        top: c.top,
        seed: (c.seed + idx * 0.137) % 1,
      })
    }

    const notes: DecodedNote[] = []
    for (let i = 0; i < pile.notes.length; i++) {
      const n = pile.notes[i]!
      if (n.top > maxTop) break
      notes.push({
        ...n,
        seed: (n.seed + idx * 0.173) % 1,
      })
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
      isYear: layer.isYear,
      alloyTone: layer.alloyTone,
      coins,
      notes,
    }
  })

  // Respect the 1,400 instance buffer cap gracefully across very tall 8-layer stacks
  const totalCoins = layers.reduce((acc, l) => acc + l.coins.length, 0)
  if (totalCoins > MAX_RENDER_COINS) {
    const ratio = MAX_RENDER_COINS / totalCoins
    for (const l of layers) {
      if (l.coins.length > 40) {
        const keep = Math.max(40, Math.floor(l.coins.length * ratio))
        const step = l.coins.length / keep
        const sampled: DecodedCoin[] = []
        for (let i = 0; i < keep; i++) {
          sampled.push(l.coins[Math.min(l.coins.length - 1, Math.floor(i * step))]!)
        }
        l.coins = sampled
      }
    }
  }

  return {
    theme,
    layout,
    layers,
    columnHeight: layout.columnHeight,
  }
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x))
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t)
  return 1 - u * u * u
}

/**
 * Closed-form coin fall with gravity 5,200 u/s^2 and one crisp 5-unit bounce.
 * Returns vertical offset >= 0 above resting height (`0` = landed).
 */
function coinDropOffset(elapsedSec: number, dropHeight: number): number {
  if (elapsedSec <= 0) return dropHeight
  const g = 5200
  const tLand = Math.sqrt((2 * dropHeight) / g)
  if (elapsedSec < tLand) {
    return Math.max(0, dropHeight - 0.5 * g * elapsedSec * elapsedSec)
  }
  // One 5-unit bounce (duration ~0.088s)
  const bSec = elapsedSec - tLand
  const bounceDur = 0.088
  if (bSec < bounceDur) {
    const u = bSec / bounceDur
    return 5 * 4 * u * (1 - u)
  }
  return 0
}

/**
 * Closed-form Circle note fall with gentler gravity 900 u/s^2 and damped horizontal flutter sway.
 */
function noteDropMotion(
  elapsedSec: number,
  dropHeight: number,
  seed: number
): { dy: number; dx: number; dRoll: number } {
  if (elapsedSec <= 0) return { dy: dropHeight, dx: 0, dRoll: 0 }
  const g = 900
  const tLand = Math.sqrt((2 * dropHeight) / g)
  if (elapsedSec >= tLand) return { dy: 0, dx: 0, dRoll: 0 }
  const u = elapsedSec / tLand
  const dy = Math.max(0, dropHeight * (1 - u * u))
  const sway = Math.sin(elapsedSec * 9.5 + seed * 6.28) * (1 - u)
  return { dy, dx: sway * 10, dRoll: sway * 0.28 }
}

export interface PourBurst {
  layerIndex: number
  startMs: number
  isLarge: boolean // true for +1,000 (12 coins + 2 notes), false for +100 (7 coins)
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
 * Pure frame pose generator for both live animation and deterministic GIF/video export.
 * - `ms === 0` or `ms >= 6800`: exact finished resting frame (so frame 0 === frame 8000).
 * - `1200..2000`: clear line sweeps down, emptying glass while glass silhouette remains.
 * - `2000..2300`: empty glass hold.
 * - `2300..5900`: oldest to newest layers pour in (35% equal share + 65% by height).
 * - `5900..6300`: scale object drops 28 units beside foot with one bounce.
 * - `6300..6800`: goods counts tick up + glass highlight sweep.
 * - `6800..8000`: resting hold identical to 0.
 */
export function poseScene(
  scene: ColumnScene,
  ms: number,
  dim: readonly number[] = [],
  opts?: PoseOptions
): ColumnFrame {
  const { layout, layers, columnHeight, theme } = scene
  const n = layers.length
  const t = ((ms % 8000) + 8000) % 8000
  const isRestingLoop = ms === 0 || t <= 1200 || t >= 6800

  // Handle opening settle animation (3.5-unit gaps closing bottom-up 70ms apart, 870ms total)
  const openingMs = opts?.openingMs ?? null
  const isOpening = openingMs !== null && openingMs >= 0 && openingMs < 870

  // Precompute layer gaps during opening settle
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

  // Resting or opening frame (all pieces present)
  if (isRestingLoop) {
    const coins: CoinPose[] = []
    const notes: NotePose[] = []
    const discs: DiscPose[] = []
    const cores: ColumnFrame['cores'] = []

    const nowMs = opts?.nowMs ?? 0
    const activeBursts = (opts?.bursts ?? []).filter((b) => nowMs - b.startMs < 1100)

    for (let i = 0; i < n; i++) {
      const l = layers[i]!
      const d = dim[i] ?? 0
      const gap = layerGapOffset[i]!

      // Check if an interactive pour burst targets a layer below this one (lifts disc slightly)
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
      cores.push({
        bottom: contentY,
        top: contentY + l.height,
        dim: d,
        oxidation: l.oxidation,
        isYear: l.isYear,
        alloyTone: l.alloyTone as CoinPose['alloyTone'],
        mix: l.mix,
      })

      // Check latest burst targeting THIS layer so rapid +100 taps animate every pour
      const myBurst = activeBursts.filter((b) => b.layerIndex === i).at(-1)
      const burstCoinCount = myBurst ? (myBurst.isLarge ? 12 : 7) : 0
      const burstNoteCount = myBurst && myBurst.isLarge ? 2 : 0

      for (let ci = 0; ci < l.coins.length; ci++) {
        const c = l.coins[ci]!
        let dy = 0
        if (myBurst && ci >= l.coins.length - burstCoinCount) {
          const k = ci - (l.coins.length - burstCoinCount)
          const elapsed = (nowMs - myBurst.startMs - k * 45) / 1000
          const dropH = Math.max(40, columnHeight + 36 - (contentY + c.y))
          if (elapsed < 0) continue
          dy = coinDropOffset(elapsed, dropH)
        }
        coins.push({
          layerIndex: i,
          x: c.x,
          y: contentY + c.y + dy,
          z: c.z,
          nx: c.nx,
          ny: c.ny,
          nz: c.nz,
          oxidation: l.oxidation,
          isYear: l.isYear,
          alloyTone: l.alloyTone as CoinPose['alloyTone'],
          seed: c.seed,
          scale: 1,
          dim: d,
        })
      }

      for (let ni = 0; ni < l.notes.length; ni++) {
        const nt = l.notes[ni]!
        let dy = 0
        let dx = 0
        let dRoll = 0
        if (myBurst && burstNoteCount > 0 && ni >= l.notes.length - burstNoteCount) {
          const k = ni - (l.notes.length - burstNoteCount)
          const elapsed = (nowMs - myBurst.startMs - (4 + k * 2) * 45) / 1000
          const dropH = Math.max(40, columnHeight + 36 - (contentY + nt.y))
          if (elapsed < 0) continue
          const m = noteDropMotion(elapsed, dropH, nt.seed)
          dy = m.dy
          dx = m.dx
          dRoll = m.dRoll
        }
        notes.push({
          layerIndex: i,
          x: nt.x + dx,
          y: contentY + nt.y + dy,
          z: nt.z,
          yaw: nt.yaw,
          pitch: nt.pitch,
          roll: nt.roll + dRoll,
          bend: nt.bend,
          seed: nt.seed,
          scale: 1,
          dim: d,
        })
      }
    }

    return {
      theme,
      columnHeight,
      coins,
      notes,
      discs,
      cores,
      goalRingY: layout.goalTargetY,
      goalRingAlpha: layout.goalTargetY !== null ? 1 : 0,
      clearLineY: null,
      sweep: openingSweep,
      objectDropY: 0,
      objectAlpha: 1,
      amountAlpha: layers.map(() => 1),
      displayTotalCents: layout.totalCents,
      countProgress: 1,
      layout,
    }
  }

  // Phase 1: 1200..2000ms clear sweep down
  if (t < 2000) {
    const p = clamp01((t - 1200) / 800)
    const clearY = columnHeight * (1 - p)
    const fade = 1 - p
    const base = poseScene(scene, 0, dim)
    return {
      ...base,
      clearLineY: clearY,
      objectAlpha: fade,
      amountAlpha: layers.map((l) => (l.midY <= clearY ? 1 : clamp01(1 - (l.midY - clearY) / 40))),
      displayTotalCents: Math.round(layout.totalCents * fade),
      countProgress: fade,
    }
  }

  // Phase 2: 2000..2300ms empty glass hold
  if (t < 2300) {
    return {
      theme,
      columnHeight,
      coins: [],
      notes: [],
      discs: [],
      cores: [],
      goalRingY: layout.goalTargetY,
      goalRingAlpha: layout.goalTargetY !== null ? 0.45 : 0,
      clearLineY: null,
      sweep: null,
      objectDropY: 28,
      objectAlpha: 0,
      amountAlpha: layers.map(() => 0),
      displayTotalCents: 0,
      countProgress: 0,
      layout,
    }
  }

  // Phase 3: 2300..5900ms pour layers oldest to newest (35% equal + 65% by height)
  const POUR_START = 2300
  const POUR_SPAN = 3600
  const totalH = Math.max(
    1,
    layers.reduce((acc, l) => acc + l.height, 0)
  )

  const layerWindows: Array<{ start: number; dur: number }> = []
  let cursorMs = POUR_START
  for (let i = 0; i < n; i++) {
    const frac = 0.35 / Math.max(1, n) + 0.65 * (layers[i]!.height / totalH)
    const dur = POUR_SPAN * frac
    layerWindows.push({ start: cursorMs, dur })
    cursorMs += dur
  }

  const coins: CoinPose[] = []
  const notes: NotePose[] = []
  const discs: DiscPose[] = []
  const cores: ColumnFrame['cores'] = []
  const amountAlpha = new Array<number>(n).fill(0)
  let displayTotalCents = 0

  for (let i = 0; i < n; i++) {
    const l = layers[i]!
    const win = layerWindows[i]!
    const d = dim[i] ?? 0
    if (t < win.start) continue

    const localMs = t - win.start
    // Disc drops in first 120 ms
    const discP = easeOutCubic(localMs / 120)
    const discDrop = (1 - discP) * 28
    discs.push({
      layerIndex: i,
      label: l.label,
      y: l.discBottom + discDrop,
      alpha: clamp01(localMs / 80),
      dim: d,
    })

    // Pieces spawn across [80ms .. dur * 0.72] and finish landing well before 6300ms
    const spawnStart = 60
    const spawnSpan = Math.max(140, win.dur * 0.62)
    const fillFrac = clamp01((localMs - spawnStart) / (win.dur * 0.85))
    displayTotalCents += Math.round(l.cents * fillFrac)
    amountAlpha[i] = clamp01((localMs - win.dur * 0.45) / (win.dur * 0.45))

    if (fillFrac > 0.05) {
      cores.push({
        bottom: l.contentBottom,
        top: l.contentBottom + l.height * fillFrac,
        dim: d,
        oxidation: l.oxidation,
        isYear: l.isYear,
        alloyTone: l.alloyTone as CoinPose['alloyTone'],
        mix: l.mix,
      })
    }

    const coinCount = l.coins.length
    for (let ci = 0; ci < coinCount; ci++) {
      const c = l.coins[ci]!
      const rank = coinCount > 1 ? ci / (coinCount - 1) : 0
      const spawnAt = spawnStart + rank * spawnSpan
      if (localMs < spawnAt) continue
      const elapsedSec = (localMs - spawnAt) / 1000
      const restY = l.contentBottom + c.y
      const dropH = Math.max(24, columnHeight + 36 - restY)
      const dy = coinDropOffset(elapsedSec, dropH)
      coins.push({
        layerIndex: i,
        x: c.x,
        y: restY + dy,
        z: c.z,
        nx: c.nx,
        ny: c.ny,
        nz: c.nz,
        oxidation: l.oxidation,
        isYear: l.isYear,
        alloyTone: l.alloyTone as CoinPose['alloyTone'],
        seed: c.seed,
        scale: 1,
        dim: d,
      })
    }

    const noteCount = l.notes.length
    for (let ni = 0; ni < noteCount; ni++) {
      const nt = l.notes[ni]!
      const rank = noteCount > 1 ? ni / (noteCount - 1) : 0
      const spawnAt = spawnStart + rank * spawnSpan * 0.82
      if (localMs < spawnAt) continue
      const elapsedSec = (localMs - spawnAt) / 1000
      const restY = l.contentBottom + nt.y
      const dropH = Math.max(20, columnHeight + 36 - restY)
      const m = noteDropMotion(elapsedSec, dropH, nt.seed)
      notes.push({
        layerIndex: i,
        x: nt.x + m.dx,
        y: restY + m.dy,
        z: nt.z,
        yaw: nt.yaw,
        pitch: nt.pitch,
        roll: nt.roll + m.dRoll,
        bend: nt.bend,
        seed: nt.seed,
        scale: 1,
        dim: d,
      })
    }
  }

  // Phase 4: 5900..6300ms scale object lands (28-unit drop + 1 small bounce)
  let objectDropY = 28
  let objectAlpha = 0
  if (t >= 5900) {
    const p = clamp01((t - 5900) / 400)
    objectAlpha = clamp01(p * 3)
    if (p < 0.72) {
      const u = p / 0.72
      objectDropY = 28 * (1 - u * u)
    } else {
      const u = (p - 0.72) / 0.28
      objectDropY = 3.5 * 4 * u * (1 - u)
    }
  }

  // Phase 5: 6300..6800ms goods counts tick up + specular highlight sweep
  const countProgress = t >= 6300 ? easeOutCubic((t - 6300) / 500) : 0
  const sweep = t >= 6300 && t < 6800 ? clamp01((t - 6300) / 500) : null

  return {
    theme,
    columnHeight,
    coins,
    notes,
    discs,
    cores,
    goalRingY: layout.goalTargetY,
    goalRingAlpha: layout.goalTargetY !== null ? 1 : 0,
    clearLineY: null,
    sweep,
    objectDropY,
    objectAlpha,
    amountAlpha,
    displayTotalCents: t >= 5900 ? layout.totalCents : displayTotalCents,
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
    if (Math.abs(frame.coins[i]!.y - rest.coins[i]!.y) > 0.05) return false
  }
  for (let i = 0; i < rest.notes.length; i++) {
    if (Math.abs(frame.notes[i]!.y - rest.notes[i]!.y) > 0.05) return false
  }
  return frame.objectDropY <= 0.05
}
