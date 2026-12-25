/**
 * The colour a brand's mark is drawn in, on the dark themes and on the light one.
 *
 * The rule:
 * - a near-neutral brand colour (black, white or grey marks: Apple, GitHub, Notion, Vercel) is
 *   drawn in the scheme's ink, near the colour of body text. It has no hue to keep, and pure black
 *   on a dark theme or white on a light one would vanish;
 * - any other brand colour is drawn as it is when it reads 4.5:1 against every surface the theme
 *   puts a mark on (the icon tile, the card, a hovered row);
 * - when it does not, it keeps its hue and saturation and moves in lightness, lighter on the dark
 *   theme and darker on the light one, in small steps until it reads 4.5:1.
 *
 * 4.5:1 is the bar subscriptionBrands has held its marks to since the contrast contract in
 * BillsRedesign.test.tsx: a mark is often a letter (the monogram fallback), so it is held to the
 * text bar rather than the 3:1 a graphic needs. brandInk.test.ts tests the rule itself.
 */

export type BrandTheme = 'dark' | 'light'

/** The contrast a mark must reach against each surface of its theme. */
export const MARK_CONTRAST = 4.5

/**
 * Every surface a brand mark sits on in the themes of a scheme (styles/themes): --bg-secondary (the
 * icon tile), --card-bg, --surface-hover, and a dialog's --dialog-bg and --dialog-well. One theme a
 * line: Dark, Dusk, Patina; Patina light. brandMarks.test.tsx reads them against the themes.
 */
export const MARK_SURFACES: Record<BrandTheme, readonly string[]> = {
  dark: [
    ...['#0d1c42', '#132658', '#1c3269', '#1c3166', '#13244c'],
    ...['#212348', '#2c2b54', '#373664', '#363661', '#262a52'],
    ...['#221c16', '#2a2119', '#392f26', '#352b23', '#241e19'],
  ],
  light: ['#f1e8da', '#faf6ee', '#f3eadc', '#fcf7ee', '#f1e9db'],
}

/** For a near-neutral mark that cannot keep a hue: close to the text of every theme of the scheme. */
export const MARK_INK: Record<BrandTheme, string> = {
  dark: '#f2f1f4',
  light: '#231a13',
}

/** A colour with less spread between its channels than this (of 255) has no hue worth keeping. */
const NEUTRAL_CHROMA = 0.1

type Rgb = [number, number, number]

function parseHex(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim())
  if (!m) throw new Error(`not a hex colour: ${hex}`)
  const full = m[1]!.length === 3 ? m[1]!.replace(/./g, '$&$&') : m[1]!
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
}

function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((c) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two hex colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** The lowest contrast `hex` reaches against the theme's surfaces. */
export function worstContrast(hex: string, theme: BrandTheme): number {
  return Math.min(...MARK_SURFACES[theme].map((s) => contrastRatio(hex, s)))
}

/** Whether a colour is black, white or a grey: too little hue to keep when it has to change. */
export function isNeutral(hex: string): boolean {
  const rgb = parseHex(hex)
  return (Math.max(...rgb) - Math.min(...rgb)) / 255 < NEUTRAL_CHROMA
}

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255]
  const max = Math.max(rr, gg, bb)
  const min = Math.min(rr, gg, bb)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h =
    max === rr
      ? (gg - bb) / d + (gg < bb ? 6 : 0)
      : max === gg
        ? (bb - rr) / d + 2
        : (rr - gg) / d + 4
  return [h / 6, s, l]
}

function fromHsl(h: number, s: number, l: number): Rgb {
  if (s === 0) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const channel = (t: number) => {
    let x = t
    if (x < 0) x += 1
    if (x > 1) x -= 1
    if (x < 1 / 6) return p + (q - p) * 6 * x
    if (x < 1 / 2) return q
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6
    return p
  }
  return [channel(h + 1 / 3) * 255, channel(h) * 255, channel(h - 1 / 3) * 255]
}

/**
 * The colour `brandHex`'s mark is drawn in on `theme`: the theme's ink for a neutral mark, the
 * brand colour itself when it reads, and otherwise the same hue moved in lightness until it reads. See the module comment for the rule.
 */
export function brandInk(brandHex: string, theme: BrandTheme): string {
  const own = toHex(parseHex(brandHex))
  if (isNeutral(own)) return MARK_INK[theme]
  if (worstContrast(own, theme) >= MARK_CONTRAST) return own
  const [h, s, l] = toHsl(parseHex(own))
  const step = theme === 'dark' ? 0.01 : -0.01
  for (let next = l + step; next >= 0 && next <= 1; next += step) {
    const candidate = toHex(fromHsl(h, s, next))
    if (worstContrast(candidate, theme) >= MARK_CONTRAST) return candidate
  }
  return MARK_INK[theme]
}
