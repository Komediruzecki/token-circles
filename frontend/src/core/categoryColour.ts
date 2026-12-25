/**
 * A category's colour as the app draws it (a circle on the wheel of bills, a dot, an icon), and a tag's: the
 * hue of the colour its owner picked, and little of it. How light it is, the theme says (--disc-l), so
 * whatever was picked, none shouts over the next and each stands off its card. A category nobody gave a
 * colour takes the one plain ink, and so does one that still wears what the app gave it
 * (shared/categoryColors.ts).
 */
import { GIVEN_CATEGORY_COLORS } from '../../../shared/categoryColors'

/** The most colour it carries, as Oklch counts it: a clear red has 0.21. */
const MOST = 0.095

/** One with no colour of its own. */
export const PLAIN_COLOUR = 'color-mix(in oklab, var(--text) 78%, var(--card-bg))'

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

/** A stored colour as it is drawn, or null for one that is none. */
function drawn(stored: string | null | undefined): string | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(stored ?? '')?.[1]
  if (!hex) return null
  const full = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex
  const channel = (at: number) => toLinear(parseInt(full.slice(at, at + 2), 16) / 255)
  const [r, g, b] = [channel(0), channel(2), channel(4)]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const chroma = Math.min(MOST, Math.hypot(x, y))
  const hue = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
  return `oklch(var(--disc-l) ${chroma.toFixed(3)} ${hue.toFixed(1)})`
}

/** The colour a person gave a category, as it is drawn, or null while it has none of its own. */
export const ownColour = (stored: string | null | undefined): string | null =>
  GIVEN_CATEGORY_COLORS.has(stored?.toLowerCase() ?? '') ? null : drawn(stored)

export const categoryColour = (stored: string | null | undefined): string =>
  ownColour(stored) ?? PLAIN_COLOUR

/** A tag's: it takes one as it is made, so what is stored is what is shown. */
export const tagColour = (stored: string | null | undefined): string =>
  drawn(stored) ?? PLAIN_COLOUR
