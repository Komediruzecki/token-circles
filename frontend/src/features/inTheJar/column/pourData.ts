import pilesBinUrl from './piles.bin?url'
import type { LayerMix } from '../model'

export const POUR_COIN_RADIUS = 16.5
export const POUR_COIN_HEIGHT = 3.6
export const POUR_INNER_RADIUS = 94
export const POUR_NOTE_WIDTH = 168
export const POUR_NOTE_DEPTH = 78
export const POUR_HEIGHT_CLASSES: readonly number[] = [
  30, 34, 38, 43, 48, 54, 60, 68, 76, 85, 96, 108, 121, 136, 152, 171, 192, 215, 241, 270, 303, 340,
  381, 427, 480,
]

export interface BakedCoin {
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  top: number
  vis: number
  seed: number
}

export interface BakedNote {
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

export interface BakedPileClass {
  height: number
  coins: BakedCoin[]
  notes: BakedNote[]
}

export interface DecodedPileAtlas {
  heights: number[]
  mixes: Record<LayerMix, BakedPileClass[]>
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

export function parsePilesBinary(buffer: ArrayBuffer | Uint8Array): DecodedPileAtlas {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const magic = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0)
  if (magic !== 'TCP3') {
    throw new Error(`Invalid piles.bin header: ${magic}`)
  }
  const numClasses = view.getUint16(4, true)
  const heights: number[] = []
  let off = 8
  for (let i = 0; i < numClasses; i++) {
    heights.push(view.getUint16(off, true))
    off += 2
  }

  const hh = POUR_COIN_HEIGHT * 0.5
  const mixes: Record<LayerMix, BakedPileClass[]> = { coins: [], some: [], notes: [] }
  const order: readonly LayerMix[] = ['coins', 'some', 'notes']

  for (const mixName of order) {
    for (let ci = 0; ci < numClasses; ci++) {
      const h = view.getUint16(off, true) / 10
      const coinCount = view.getUint16(off + 2, true)
      const noteCount = view.getUint16(off + 4, true)
      off += 6

      const coins: BakedCoin[] = new Array(coinCount)
      for (let i = 0; i < coinCount; i++) {
        const x = (view.getInt8(off) / 127) * POUR_INNER_RADIUS
        const z = (view.getInt8(off + 1) / 127) * POUR_INNER_RADIUS
        const y = view.getUint16(off + 2, true) / 100
        const [nx, ny, nz] = decodeOctNormal(view.getInt8(off + 4), view.getInt8(off + 5))
        const vis = view.getUint8(off + 6) / 255
        const seed = (((i + ci * 131) * 2654435761) >>> 0) / 4294967296
        off += 7
        const sinY = Math.sqrt(Math.max(0, 1 - ny * ny))
        const halfY = POUR_COIN_RADIUS * sinY + hh * Math.abs(ny)
        coins[i] = { x, y, z, nx, ny, nz, top: y + halfY, vis, seed }
      }
      coins.sort((a, b) => a.top - b.top)

      const notes: BakedNote[] = new Array(noteCount)
      for (let i = 0; i < noteCount; i++) {
        const x = (view.getInt8(off) / 127) * POUR_INNER_RADIUS
        const z = (view.getInt8(off + 1) / 127) * POUR_INNER_RADIUS
        const y = view.getUint16(off + 2, true) / 100
        const yaw = view.getInt16(off + 4, true) / 1000
        const pitch = view.getInt8(off + 6) / 100
        const roll = view.getInt8(off + 7) / 100
        const bend = view.getUint8(off + 8) / 200
        const vis = view.getUint8(off + 9) / 255
        const topDelta = view.getUint8(off + 10) / 10
        const seed = (((i + 17 + ci * 97) * 2654435761) >>> 0) / 4294967296
        off += 11
        notes[i] = { x, y, z, yaw, pitch, roll, bend, top: y + topDelta, vis, seed }
      }

      mixes[mixName].push({ height: h, coins, notes })
    }
  }

  return { heights, mixes }
}

let cachedAtlas: DecodedPileAtlas | null = null
let pendingLoad: Promise<DecodedPileAtlas | null> | null = null
const readyListeners = new Set<() => void>()

export function getLoadedPileAtlas(): DecodedPileAtlas | null {
  return cachedAtlas
}

export function onPileAtlasReady(cb: () => void): () => void {
  readyListeners.add(cb)
  return () => {
    readyListeners.delete(cb)
  }
}

/** Lazy-fetch and decode `piles.bin` once per session (keeps main entry chunk tiny). */
export function loadPileAtlas(): Promise<DecodedPileAtlas | null> {
  if (cachedAtlas) return Promise.resolve(cachedAtlas)
  if (pendingLoad) return pendingLoad
  if (typeof fetch !== 'function') return Promise.resolve(null)

  pendingLoad = fetch(pilesBinUrl)
    .then(async (res) => {
      if (!res.ok) return null
      const buf = await res.arrayBuffer()
      cachedAtlas = parsePilesBinary(buf)
      for (const cb of readyListeners) cb()
      return cachedAtlas
    })
    .catch(() => null)
    .finally(() => {
      pendingLoad = null
    })

  return pendingLoad
}

/** Seed atlas synchronously (used in Node/Vitest unit tests without HTTP fetch). */
export function setPileAtlasForTests(atlas: DecodedPileAtlas): void {
  cachedAtlas = atlas
}

/**
 * Pick the highest baked height class at or below `targetHeight` so vertical stretch stays
 * strictly in [1.0, 1.12] (zero slicing, zero cropped holes).
 */
export function selectHeightClass(
  atlas: DecodedPileAtlas,
  mix: LayerMix,
  targetHeight: number
): { cls: BakedPileClass; stretch: number } {
  // Two baked mixes ('coins' and 'notes'): 'some' maps directly onto the 25-class 'coins' atlas
  const resolvedMix: LayerMix = mix === 'notes' ? 'notes' : 'coins'
  const list = atlas.mixes[resolvedMix]
  let idx = 0
  for (let i = 0; i < list.length; i++) {
    const entry = list[i]!
    const hasData = resolvedMix === 'notes' ? entry.notes.length > 0 : entry.coins.length > 0
    if (hasData && entry.height <= targetHeight + 0.05) idx = i
    else if (entry.height > targetHeight + 0.05) break
  }
  const cls = list[idx]!
  const stretch = Math.max(0.98, Math.min(1.16, targetHeight / Math.max(1, cls.height)))
  return { cls, stretch }
}
