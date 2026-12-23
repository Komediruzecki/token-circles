import type { ThemePolarity } from '../../whereItWent/model'

const cache = new Map<string, HTMLCanvasElement>()
const pending = new Map<string, Promise<HTMLCanvasElement>>()

function normalizeKey(initial: string, theme: ThemePolarity): { ch: string; key: string } {
  const ch = (initial.trim().slice(0, 1) || 'I').toUpperCase()
  return { ch, key: `${theme}:${ch}` }
}

/**
 * Synchronous lookup for a pre-rendered 3D custom copper coin bitmap (`null` while lazy-loading).
 * Zero Three.js imports so `/in-the-jar` keeps Three.js completely out of the initial entry bundle.
 */
export function getLoadedCustomScaleCoin(
  initial: string,
  theme: ThemePolarity
): HTMLCanvasElement | null {
  const { key } = normalizeKey(initial, theme)
  return cache.get(key) ?? null
}

/**
 * Lazy-load the Three.js custom 96-segment copper coin renderer on demand, await fonts + mint PBR
 * maps so no half-loaded coin is ever cached, and cache the resulting 640x512 bitmap.
 */
export function loadCustomScaleCoin(
  initial: string,
  theme: ThemePolarity
): Promise<HTMLCanvasElement> {
  const { ch, key } = normalizeKey(initial, theme)
  const hit = cache.get(key)
  if (hit) return Promise.resolve(hit)

  const inFlight = pending.get(key)
  if (inFlight) return inFlight

  const promise = import('./customCoin')
    .then(async ({ renderCustomScaleCoinAsync }) => {
      const bmp = await renderCustomScaleCoinAsync(ch, theme)
      if (cache.size > 24) cache.clear()
      cache.set(key, bmp)
      return bmp
    })
    .finally(() => {
      pending.delete(key)
    })

  pending.set(key, promise)
  return promise
}
