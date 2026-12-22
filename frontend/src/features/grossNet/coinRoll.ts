/**
 * The picture of a roll: coins on their side, each edge one euro of every hundred. Drawn into a
 * canvas once per width and theme, in one of two metals: raw copper for what goes, copper turned
 * green for what stays. A drawing, not an image file, so it is sharp at every width.
 */

export type Metal = 'copper' | 'verdigris'
type Rgb = readonly [number, number, number]

/** Shadow, body and lit edge. The body is the palette's --pt-spent and --pt-kept, a little lifted. */
const METALS: Record<'dark' | 'light', Record<Metal, readonly [Rgb, Rgb, Rgb]>> = {
  dark: {
    copper: [
      [122, 66, 36],
      [194, 122, 76],
      [246, 190, 146],
    ],
    verdigris: [
      [42, 92, 78],
      [104, 174, 150],
      [190, 230, 212],
    ],
  },
  light: {
    copper: [
      [104, 54, 27],
      [178, 103, 58],
      [244, 184, 138],
    ],
    verdigris: [
      [22, 78, 64],
      [58, 138, 114],
      [168, 216, 196],
    ],
  },
}

/** The same numbers on every run, so the same coins are drawn on every device. */
function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const ease = (t: number) => t * t * (3 - 2 * t)

const grain = Float32Array.from({ length: 4096 }, seeded(1903))
const cell = (x: number, y: number) => grain[(x & 63) | ((y & 63) << 6)] ?? 0

/** Smooth noise from 0 to 1. */
function cloud(x: number, y: number): number {
  const i = Math.floor(x)
  const j = Math.floor(y)
  const a = ease(x - i)
  return mix(
    mix(cell(i, j), cell(i + 1, j), a),
    mix(cell(i, j + 1), cell(i + 1, j + 1), a),
    ease(y - j)
  )
}

interface Coin {
  tone: number
  size: number
  sit: number
  turn: number
  patch: number
}

function coinsOf(count: number): Coin[] {
  const next = seeded(71)
  return Array.from({ length: count }, () => ({
    tone: next() * 0.3 - 0.15,
    size: 1 - next() * 0.045,
    sit: (next() - 0.5) * 0.02,
    turn: next() * 6.28,
    patch: next(),
  }))
}

/** `count` coin edges side by side, `width` by `height` CSS pixels; null where nothing can draw. */
export function drawRoll(
  width: number,
  height: number,
  metal: Metal,
  dark: boolean,
  count = 100
): HTMLCanvasElement | null {
  const dpr = clamp(window.devicePixelRatio || 1, 1, 3)
  const W = Math.round(width * dpr)
  const H = Math.round(height * dpr)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = W > 0 && H > 0 ? canvas.getContext('2d') : null
  if (!ctx) return null
  const image = ctx.createImageData(W, H)
  const out = image.data
  const metals = METALS[dark ? 'dark' : 'light']
  const [low, body, high] = metals[metal]
  const [rawLow, rawBody] = metals.copper
  const green = metal === 'verdigris'
  const coins = coinsOf(count)
  const step = W / count
  for (let x = 0; x < W; x++) {
    const i = Math.min(count - 1, Math.floor(x / step))
    const coin = coins[i]!
    const u = (x + 0.5 - i * step) / step
    // The rim rolls over at both faces, so a seam sits between two coins.
    const seam = Math.min(1, (Math.min(u, 1 - u) * 2) / 0.42)
    const side = u < 0.5 ? 1 - seam : (seam - 1) * 0.6
    for (let y = 0; y < H; y++) {
      const v = (((y + 0.5) / H) * 2 - 1 - coin.sit) / coin.size
      const over = (Math.abs(v) - 1) * H * 0.5
      if (over > 1) continue
      const c = clamp(v, -1, 1)
      const nz = Math.sqrt(1 - c * c)
      const lit = Math.max(0, -c * 0.52 + nz * 0.82 + side * 0.22)
      const gloss = Math.pow(Math.max(0, -c * 0.62 + nz * 0.785), 26)
      const reed = Math.sin(Math.asin(c) * 30 + coin.turn) * 0.05 * nz
      const light = clamp((0.1 + lit * 0.66 + coin.tone * 0.55 + reed) * (0.42 + 0.58 * seam), 0, 1)
      // The gloss, and a dim return from the table under the roll.
      const shine =
        gloss * (green ? 0.07 : 0.5) * seam * (0.7 + coin.patch * 0.5) +
        Math.pow(Math.max(0, c * 0.92 + nz * 0.2 - 0.6), 2) * 0.35 * seam
      const shaded = light < 0.5
      const t = shaded ? light * 2 : (light - 0.5) * 0.9
      const dim = shaded ? 0.35 + 0.65 * Math.min(1, light * 2.2) : 1
      // The green grows in the seams first; worn spots along the top still show copper.
      let bare = 0
      let chalk = 0
      if (green) {
        const patches = cloud((x / dpr) * 0.16 + coin.patch * 1.4, (y / dpr) * 0.2)
        const fine = cloud((x / dpr) * 0.9, (y / dpr) * 0.7)
        bare = clamp((patches * 0.72 + fine * 0.28 + coin.tone * 0.5 - 0.62) * 5, 0, 1)
        bare *= seam * 0.62
        chalk = (fine - 0.5) * 26 * nz
      }
      const p = (y * W + x) * 4
      for (const k of [0, 1, 2] as const) {
        const own = shaded ? mix(low[k], body[k], t) : mix(body[k], high[k], t)
        const worn = mix(rawLow[k], rawBody[k], Math.min(1, light * 1.5))
        out[p + k] = clamp(mix(own, worn, bare) * dim + chalk * (1 - bare) + shine * 190, 0, 255)
      }
      out[p + 3] = over > 0 ? 255 * (1 - over) : 255
    }
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}
