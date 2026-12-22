import breadDark from './plates/bread-dark.webp'
import breadLight from './plates/bread-light.webp'
import coffeeDark from './plates/coffee-dark.webp'
import coffeeLight from './plates/coffee-light.webp'
import cookiesDark from './plates/cookies-dark.webp'
import cookiesLight from './plates/cookies-light.webp'
import customDark from './plates/custom-dark.webp'
import customLight from './plates/custom-light.webp'
import groceriesDark from './plates/groceries-dark.webp'
import groceriesLight from './plates/groceries-light.webp'
import milkDark from './plates/milk-dark.webp'
import milkLight from './plates/milk-light.webp'
import rentDark from './plates/rent-dark.webp'
import rentLight from './plates/rent-light.webp'
import type { ThemePolarity } from '../../whereItWent/model'
import type { GoodId } from '../model'

export interface ScalePlateSpec {
  id: GoodId
  /** Natural rendered pixel dimensions of the baked WebP plate. */
  width: number
  height: number
  /** Visual scale relative to the object slot width (bread = 1.0, tall milk/bag scaled cleanly). */
  widthFactor: number
  /** Fractional offset from bottom of image to the object's ground contact line. */
  footTrim: number
  urls: Record<ThemePolarity, string>
}

export const SCALE_PLATES: Readonly<Record<GoodId, ScalePlateSpec>> = {
  bread: {
    id: 'bread',
    width: 640,
    height: 420,
    widthFactor: 1.08,
    footTrim: 0.16,
    urls: { dark: breadDark, light: breadLight },
  },
  cookies: {
    id: 'cookies',
    width: 640,
    height: 420,
    widthFactor: 0.94,
    footTrim: 0.16,
    urls: { dark: cookiesDark, light: cookiesLight },
  },
  milk: {
    id: 'milk',
    width: 640,
    height: 560,
    widthFactor: 0.82,
    footTrim: 0.08,
    urls: { dark: milkDark, light: milkLight },
  },
  coffee: {
    id: 'coffee',
    width: 640,
    height: 460,
    widthFactor: 0.9,
    footTrim: 0.16,
    urls: { dark: coffeeDark, light: coffeeLight },
  },
  groceries: {
    id: 'groceries',
    width: 640,
    height: 560,
    widthFactor: 0.86,
    footTrim: 0.08,
    urls: { dark: groceriesDark, light: groceriesLight },
  },
  rent: {
    id: 'rent',
    width: 640,
    height: 340,
    widthFactor: 0.96,
    footTrim: 0.24,
    urls: { dark: rentDark, light: rentLight },
  },
  custom: {
    id: 'custom',
    width: 640,
    height: 520,
    widthFactor: 0.72,
    footTrim: 0.11,
    urls: { dark: customDark, light: customLight },
  },
}

const imageCache = new Map<string, HTMLImageElement>()
const pendingCache = new Map<string, Promise<HTMLImageElement | null>>()

export function getLoadedScalePlate(id: GoodId, theme: ThemePolarity): HTMLImageElement | null {
  const url = SCALE_PLATES[id].urls[theme]
  const img = imageCache.get(url)
  return img && img.complete && img.naturalWidth > 0 ? img : null
}

/**
 * Load a baked WebP scale plate on demand with a bounded timeout (default 5 s) so exports never
 * hang if an image stalls or fails.
 */
export function loadScalePlate(
  id: GoodId,
  theme: ThemePolarity,
  timeoutMs = 5000
): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null)
  const url = SCALE_PLATES[id].urls[theme]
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
