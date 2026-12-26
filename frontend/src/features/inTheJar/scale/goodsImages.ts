/**
 * On-demand loader and per-look pixel-tinting cache for In the Jar studio goods cut-outs.
 * Tints once via `getImageData` (never `ctx.filter`, for Safari parity) and caches the canvas.
 */
import breadUrl from './goods/bread.webp'
import coffeeUrl from './goods/coffee.webp'
import cookiesUrl from './goods/cookies.webp'
import goodsMeta from './goods/goods.json'
import groceriesUrl from './goods/groceries.webp'
import milkUrl from './goods/milk.webp'
import rentUrl from './goods/rent.webp'
import type { ThemeId } from '../../../core/themes'
import type { BuiltinGoodId } from '../model'

export interface GoodPhotoSpec {
  readonly id: BuiltinGoodId
  readonly w: number
  readonly h: number
  /** Pixel row inside the cut-out where the object rests on the tabletop. */
  readonly foot: number
  readonly url: string
}

const URLS: Readonly<Record<BuiltinGoodId, string>> = {
  bread: breadUrl,
  cookies: cookiesUrl,
  milk: milkUrl,
  coffee: coffeeUrl,
  groceries: groceriesUrl,
  rent: rentUrl,
}

function specFor(id: BuiltinGoodId): GoodPhotoSpec {
  const m = goodsMeta[id]
  return { id, w: m.w, h: m.h, foot: m.foot, url: URLS[id] }
}

export const GOOD_PHOTOS: Readonly<Record<BuiltinGoodId, GoodPhotoSpec>> = {
  bread: specFor('bread'),
  cookies: specFor('cookies'),
  milk: specFor('milk'),
  coffee: specFor('coffee'),
  groceries: specFor('groceries'),
  rent: specFor('rent'),
}

const rawCache = new Map<BuiltinGoodId, HTMLImageElement>()
const pendingRaw = new Map<BuiltinGoodId, Promise<HTMLImageElement | null>>()
const tintedCache = new Map<string, HTMLCanvasElement>()

function tintKey(id: BuiltinGoodId, lookId: ThemeId): string {
  // All three dark looks share brightness 1.05; light uses brightness 1.14 + saturation 1.02.
  return `${id}:${lookId === 'light' ? 'light' : 'dark'}`
}

function buildTintedCanvas(img: HTMLImageElement, isLight: boolean): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return null
  }
  const w = img.naturalWidth
  const h = img.naturalHeight
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null

  ctx.drawImage(img, 0, 0, w, h)
  try {
    const imgData = ctx.getImageData(0, 0, w, h)
    const d = imgData.data
    const bright = isLight ? 1.14 : 1.05
    const sat = isLight ? 1.02 : 1.0

    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue
      let r = d[i]! * bright
      let g = d[i + 1]! * bright
      let b = d[i + 2]! * bright
      if (sat !== 1.0) {
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
        r = luma + (r - luma) * sat
        g = luma + (g - luma) * sat
        b = luma + (b - luma) * sat
      }
      d[i] = r > 255 ? 255 : r < 0 ? 0 : Math.round(r)
      d[i + 1] = g > 255 ? 255 : g < 0 ? 0 : Math.round(g)
      d[i + 2] = b > 255 ? 255 : b < 0 ? 0 : Math.round(b)
    }
    ctx.putImageData(imgData, 0, 0)
  } catch {
    // Fallback cleanly to untinted canvas if getImageData is unavailable in a test shim
  }
  return canvas
}

function loadRawGood(id: BuiltinGoodId, timeoutMs = 5000): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null)
  const cached = rawCache.get(id)
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached)
  }
  const existing = pendingRaw.get(id)
  if (existing) return existing

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image()
    let done = false
    const finish = (result: HTMLImageElement | null) => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      pendingRaw.delete(id)
      if (result) rawCache.set(id, result)
      resolve(result)
    }
    const timer = window.setTimeout(() => {
      finish(null)
    }, timeoutMs)
    img.decoding = 'async'
    img.onload = () => {
      finish(img.naturalWidth > 0 ? img : null)
    }
    img.onerror = () => {
      finish(null)
    }
    img.src = URLS[id]
  })
  pendingRaw.set(id, promise)
  return promise
}

/** Synchronously return the tinted canvas for `(id, lookId)` if already decoded, else null. */
export function getLoadedGoodImage(id: BuiltinGoodId, lookId: ThemeId): HTMLCanvasElement | null {
  const key = tintKey(id, lookId)
  const hit = tintedCache.get(key)
  if (hit) return hit
  const raw = rawCache.get(id)
  if (!raw || !raw.complete || raw.naturalWidth <= 0) return null
  const tinted = buildTintedCanvas(raw, lookId === 'light')
  if (tinted) tintedCache.set(key, tinted)
  return tinted
}

/** Load and pixel-tint a studio good cut-out for `lookId` on demand (bounded by `timeoutMs`). */
export async function loadGoodImage(
  id: BuiltinGoodId,
  lookId: ThemeId,
  timeoutMs = 5000
): Promise<HTMLCanvasElement | null> {
  const cached = getLoadedGoodImage(id, lookId)
  if (cached) return cached
  const raw = await loadRawGood(id, timeoutMs)
  if (!raw) return null
  const key = tintKey(id, lookId)
  const existing = tintedCache.get(key)
  if (existing) return existing
  const tinted = buildTintedCanvas(raw, lookId === 'light')
  if (tinted) tintedCache.set(key, tinted)
  return tinted
}
