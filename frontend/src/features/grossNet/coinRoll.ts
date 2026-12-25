/**
 * The picture of a roll: coins on their side, each edge one euro of every hundred. Drawn into a
 * canvas once per width and theme: copper for what goes, a metal of the theme's --kept for what
 * stays. A drawing, not an image file, so it is sharp at every width.
 */

type Rgb = readonly [number, number, number]
/** Shadow, body and lit edge. */
export type Metal = readonly [Rgb, Rgb, Rgb]

export const COPPER: Record<'dark' | 'light', Metal> = {
  dark: [
    [122, 66, 36],
    [194, 122, 76],
    [246, 190, 146],
  ],
  light: [
    [104, 54, 27],
    [178, 103, 58],
    [244, 184, 138],
  ],
}

/** A metal with a colour of the theme's (`#rrggbb`) for its body: a cool shadow and a lit edge. */
export function metalOf(colour: string): Metal | null {
  const parts = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(colour.trim())
  if (!parts) return null
  const [r, g, b] = parts.slice(1).map((part) => parseInt(part, 16)) as [number, number, number]
  const lit = (channel: number) => channel + (255 - channel) * 0.65
  return [
    [r * 0.4, g * 0.46, b * 0.62],
    [r, g, b],
    [lit(r), lit(g), lit(b)],
  ]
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

interface Coin {
  tone: number
  size: number
  sit: number
  turn: number
  wear: number
}

function coinsOf(count: number): Coin[] {
  const next = seeded(71)
  return Array.from({ length: count }, () => ({
    tone: next() * 0.3 - 0.15,
    size: 1 - next() * 0.045,
    sit: (next() - 0.5) * 0.02,
    turn: next() * 6.28,
    wear: next(),
  }))
}

/** `count` coin edges side by side, `width` by `height` CSS pixels; null where nothing can draw. */
export function drawRoll(
  width: number,
  height: number,
  metal: Metal,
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
  const [low, body, high] = metal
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
        gloss * 0.5 * seam * (0.7 + coin.wear * 0.5) +
        Math.pow(Math.max(0, c * 0.92 + nz * 0.2 - 0.6), 2) * 0.35 * seam
      const shaded = light < 0.5
      const t = shaded ? light * 2 : (light - 0.5) * 0.9
      const dim = shaded ? 0.35 + 0.65 * Math.min(1, light * 2.2) : 1
      const p = (y * W + x) * 4
      for (const k of [0, 1, 2] as const) {
        const own = shaded ? mix(low[k], body[k], t) : mix(body[k], high[k], t)
        out[p + k] = clamp(own * dim + shine * 190, 0, 255)
      }
      out[p + 3] = over > 0 ? 255 * (1 - over) : 255
    }
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}
