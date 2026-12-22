import breadDark from './plates/bread-dark.webp'
import breadLight from './plates/bread-light.webp'
import coffeeDark from './plates/coffee-dark.webp'
import coffeeLight from './plates/coffee-light.webp'
import cookiesDark from './plates/cookies-dark.webp'
import cookiesLight from './plates/cookies-light.webp'
import groceriesDark from './plates/groceries-dark.webp'
import groceriesLight from './plates/groceries-light.webp'
import milkDark from './plates/milk-dark.webp'
import milkLight from './plates/milk-light.webp'
import plateMeta from './plates/plates.json'
import rentDark from './plates/rent-dark.webp'
import rentLight from './plates/rent-light.webp'
import type { ThemePolarity } from '../../whereItWent/model'
import type { BuiltinGoodId, GoodId } from '../model'

export interface ScalePlateSpec {
  id: GoodId
  /** Natural rendered pixel dimensions of the photographic WebP plate (or 3D custom bitmap). */
  width: number
  height: number
  /** Exact Y pixel row in the plate image that rests on the tabletop (`stage.footY`). */
  footRow: number
  /** Visual scale relative to the object slot width (bread = 1.06, tall milk = 0.78). */
  widthFactor: number
  /** Fractional offset from bottom of image to the object's ground contact line. */
  footTrim: number
  /** Photographic plate URLs (null for `custom`, which renders live 3D geometry in `customCoin.ts`). */
  urls: Record<ThemePolarity, string> | null
}

const URLS: Record<BuiltinGoodId, Record<ThemePolarity, string>> = {
  bread: { dark: breadDark, light: breadLight },
  cookies: { dark: cookiesDark, light: cookiesLight },
  milk: { dark: milkDark, light: milkLight },
  coffee: { dark: coffeeDark, light: coffeeLight },
  groceries: { dark: groceriesDark, light: groceriesLight },
  rent: { dark: rentDark, light: rentLight },
}

function buildBuiltinSpec(id: BuiltinGoodId): ScalePlateSpec {
  const m = plateMeta[id]
  return {
    id,
    width: m.width,
    height: m.height,
    footRow: m.footRow,
    widthFactor: m.widthFactor,
    footTrim: m.footTrim,
    urls: URLS[id],
  }
}

export const SCALE_PLATES: Readonly<Record<GoodId, ScalePlateSpec>> = {
  bread: buildBuiltinSpec('bread'),
  cookies: buildBuiltinSpec('cookies'),
  milk: buildBuiltinSpec('milk'),
  coffee: buildBuiltinSpec('coffee'),
  groceries: buildBuiltinSpec('groceries'),
  rent: buildBuiltinSpec('rent'),
  custom: {
    id: 'custom',
    width: 640,
    height: 512,
    footRow: 458,
    widthFactor: 1.37,
    footTrim: 0.1055,
    urls: null,
  },
}

const imageCache = new Map<string, HTMLImageElement>()
const pendingCache = new Map<string, Promise<HTMLImageElement | null>>()

export function getLoadedScalePlate(id: GoodId, theme: ThemePolarity): HTMLImageElement | null {
  const urls = SCALE_PLATES[id].urls
  if (!urls) return null
  const url = urls[theme]
  const img = imageCache.get(url)
  return img && img.complete && img.naturalWidth > 0 ? img : null
}

/**
 * Load a photographic WebP scale plate on demand with a bounded timeout (default 5 s) so exports
 * never hang if an image stalls or fails. Returns `null` immediately for `custom` (rendered live).
 */
export function loadScalePlate(
  id: GoodId,
  theme: ThemePolarity,
  timeoutMs = 5000
): Promise<HTMLImageElement | null> {
  const urls = SCALE_PLATES[id].urls
  if (!urls || typeof Image === 'undefined') return Promise.resolve(null)
  const url = urls[theme]
  const cached = getLoadedScalePlate(id, theme)
  if (cached) return Promise.resolve(cached)

  const existing = pendingCache.get(url)
  if (existing) return existing

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image()
    let done = false
    const finish = (result: HTMLImageElement | null) => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      pendingCache.delete(url)
      if (result) imageCache.set(url, result)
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
    img.src = url
  })

  pendingCache.set(url, promise)
  return promise
}
