import { CARD_LOOKS } from '../publicCards/cardLooks'
import type { ThemeId } from '../../core/themes'
import type { GroupEntry, GroupKey, Tone } from './model'

export const METAL_KEPT = 9 as const
export const METAL_SHORT = 10 as const
export const METAL_BLANK = 11 as const

export type Metal = Tone | typeof METAL_KEPT | typeof METAL_SHORT | typeof METAL_BLANK

/** Permanent alloy index for each built-in spending group. */
export const TONE_OF_GROUP: Readonly<Record<GroupKey, Tone>> = {
  housing: 0, // Copper
  food: 1, // Brass
  lifestyle: 2, // Cupronickel
  transport: 3, // Bronze
  bills: 4, // Gunmetal
  loans: 5, // Pewter
  health: 6, // Rose gold
  family: 7, // Electrum
  other: 8, // Iron
}

export const ALLOY_NAMES: readonly string[] = [
  'Copper',
  'Brass',
  'Cupronickel',
  'Bronze',
  'Gunmetal',
  'Pewter',
  'Rose gold',
  'Electrum',
  'Iron',
  'Kept',
  'Cuprite',
  'Unstruck',
]

export type MetalTuple = readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
]

export interface CardPalette {
  ground: string
  ink: string
  secondary: string
  keptHeadline: string
  shortHeadline: string
  metals: MetalTuple
  inks: MetalTuple
  wellFloor: string
  wellShade: string
  wellLit: string
  shadow: string
  shadowAlpha: number
  shadowOffset: readonly [number, number]
  keyLight: readonly [number, number, number]
  ambient: number
  markAccent: string
}

export const CARD_PALETTES: Readonly<Record<ThemeId, CardPalette>> = {
  dark: {
    ground: CARD_LOOKS.dark.card,
    ink: CARD_LOOKS.dark.text,
    secondary: CARD_LOOKS.dark.secondary,
    keptHeadline: CARD_LOOKS.dark.keptText,
    shortHeadline: CARD_LOOKS.dark.short,
    metals: [
      '#C27C4E', // 0 Copper (Housing)
      '#CDA85F', // 1 Brass (Food)
      '#C9C9C3', // 2 Cupronickel (Lifestyle)
      '#9B6B3F', // 3 Bronze (Transport)
      '#87898A', // 4 Gunmetal (Bills & Subs)
      '#ABA393', // 5 Pewter (Loans & Taxes)
      '#DB9F8E', // 6 Rose gold (Health)
      '#E6D7A8', // 7 Electrum (Family & Giving)
      '#706962', // 8 Iron (Other)
      '#68A4F5', // 9 Kept (luminous blue)
      '#CC5844', // 10 Cuprite (Past 100)
      '#243359', // 11 Unstruck (Blank)
    ],
    inks: [
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#050816',
      '#100F0D',
      '#100F0D',
      '#100F0D',
    ],
    wellFloor: '#0A132E',
    wellShade: '#050816',
    wellLit: '#263B6E',
    shadow: '#01030b',
    shadowAlpha: 0.55,
    shadowOffset: [1.6, 2.4],
    keyLight: [0.3, 0.62, 0.72],
    ambient: 0.45,
    markAccent: CARD_LOOKS.dark.warm,
  },
  dusk: {
    ground: CARD_LOOKS.dusk.card,
    ink: CARD_LOOKS.dusk.text,
    secondary: CARD_LOOKS.dusk.secondary,
    keptHeadline: CARD_LOOKS.dusk.keptText,
    shortHeadline: CARD_LOOKS.dusk.short,
    metals: [
      '#C98355', // 0 Copper (Housing)
      '#D3AE65', // 1 Brass (Food)
      '#CECEC8', // 2 Cupronickel (Lifestyle)
      '#A67547', // 3 Bronze (Transport)
      '#868A90', // 4 Gunmetal (Bills & Subs)
      '#ABA393', // 5 Pewter (Loans & Taxes)
      '#E29E8D', // 6 Rose gold (Health)
      '#EBDCAE', // 7 Electrum (Family & Giving)
      '#787169', // 8 Iron (Other)
      '#BBA7F2', // 9 Kept (luminous lilac)
      '#D4614E', // 10 Cuprite (Past 100)
      '#343963', // 11 Unstruck (Blank)
    ],
    inks: [
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#0B0D2C', // Deep ink on brighter Dusk Iron
      '#100F0D',
      '#100F0D',
      '#100F0D',
    ],
    wellFloor: '#181B3A',
    wellShade: '#0B0D2C',
    wellLit: '#42426C',
    shadow: '#05061a',
    shadowAlpha: 0.52,
    shadowOffset: [1.6, 2.4],
    keyLight: [0.3, 0.62, 0.72],
    ambient: 0.48,
    markAccent: CARD_LOOKS.dusk.warm,
  },
  patina: {
    ground: CARD_LOOKS.patina.card,
    ink: CARD_LOOKS.patina.text,
    secondary: CARD_LOOKS.patina.secondary,
    keptHeadline: CARD_LOOKS.patina.keptText,
    shortHeadline: CARD_LOOKS.patina.short,
    metals: [
      '#C27C4E', // 0 Copper (Housing)
      '#CDA85F', // 1 Brass (Food)
      '#C9C9C3', // 2 Cupronickel (Lifestyle)
      '#9B6B3F', // 3 Bronze (Transport)
      '#87898A', // 4 Gunmetal (Bills & Subs)
      '#ABA393', // 5 Pewter (Loans & Taxes)
      '#DB9F8E', // 6 Rose gold (Health)
      '#E6D7A8', // 7 Electrum (Family & Giving)
      '#706962', // 8 Iron (Other)
      '#6FB39A', // 9 Verdigris (Kept)
      '#CC5844', // 10 Cuprite (Past 100)
      '#312A23', // 11 Unstruck (Blank)
    ],
    inks: [
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#100F0D',
      '#0E0B09',
      '#100F0D',
      '#100F0D',
      '#100F0D',
    ],
    wellFloor: '#171310',
    wellShade: '#0E0B09',
    wellLit: '#41382E',
    shadow: '#050403',
    shadowAlpha: 0.55,
    shadowOffset: [1.6, 2.4],
    keyLight: [0.3, 0.62, 0.72],
    ambient: 0.45,
    markAccent: CARD_LOOKS.patina.warm,
  },
  light: {
    ground: CARD_LOOKS.light.card,
    ink: CARD_LOOKS.light.text,
    secondary: CARD_LOOKS.light.secondary,
    keptHeadline: CARD_LOOKS.light.keptText,
    shortHeadline: CARD_LOOKS.light.short,
    metals: [
      '#B0683A', // 0 Copper (Housing)
      '#B3801F', // 1 Brass (Food)
      '#7F827E', // 2 Cupronickel (Lifestyle)
      '#6E4526', // 3 Bronze (Transport)
      '#55585A', // 4 Gunmetal (Bills & Subs)
      '#736B5E', // 5 Pewter (Loans & Taxes)
      '#BA7971', // 6 Rose gold (Health)
      '#B8A878', // 7 Electrum (Family & Giving)
      '#2E2C29', // 8 Iron (Other)
      '#2F8068', // 9 Verdigris (Kept)
      '#A23A28', // 10 Cuprite (Past 100)
      '#E5DDD0', // 11 Unstruck (Blank)
    ],
    inks: [
      '#FAF9F6',
      '#FAF9F6',
      '#FAF9F6',
      '#FAF9F6',
      '#FAF9F6',
      '#FAF9F6',
      '#FAF9F6',
      '#1B1A17', // Electrum takes charcoal ink on light
      '#FAF9F6',
      '#FAF9F6',
      '#FAF9F6',
      '#1B1A17',
    ],
    wellFloor: '#EBE3D5',
    wellShade: '#CFC3B0',
    wellLit: '#FFFFFF',
    shadow: '#5b4a35',
    shadowAlpha: 0.28,
    shadowOffset: [2.2, 3.0],
    keyLight: [0.3, 0.62, 0.72],
    ambient: 0.62,
    markAccent: CARD_LOOKS.light.warm,
  },
}

/**
 * Deterministic alloy assignment for every group in `groups`:
 * - Built-in groups always use `TONE_OF_GROUP` (Housing stays Copper in every month and export).
 * - User categories (`cat:*`) take tones 0..7 ordered by their yearly real amount (falling back to
 *   typed yearly amount) with key tie-break, so typing or switching month never recolours a row.
 * - Iron (8) is reserved for `other`.
 */
export function assignGroupTones(
  groups: readonly GroupEntry[],
  months = 12
): ReadonlyMap<string, Tone> {
  const tones = new Map<string, Tone>()
  const used = new Set<Tone>()
  const overflowCats: Array<{ key: string; yearCents: number }> = []

  for (const g of groups) {
    if (Object.hasOwn(TONE_OF_GROUP, g.key)) {
      const fixed = TONE_OF_GROUP[g.key as GroupKey]
      tones.set(g.key, fixed)
      used.add(fixed)
    } else if (
      g.toneRank !== undefined &&
      g.toneRank >= 0 &&
      g.toneRank < 8 &&
      !used.has(g.toneRank as Tone)
    ) {
      const pinned = g.toneRank as Tone
      tones.set(g.key, pinned)
      used.add(pinned)
    } else {
      let yearCents = g.real?.year ?? 0
      if (yearCents <= 0 && g.typed && g.typed.cents !== null) {
        yearCents = g.typed.per === 'year' ? g.typed.cents : g.typed.cents * months
      }
      overflowCats.push({ key: g.key, yearCents })
    }
  }

  overflowCats.sort((a, b) => b.yearCents - a.yearCents || a.key.localeCompare(b.key))
  const freeTones: Tone[] = ([0, 1, 2, 3, 4, 5, 6, 7] as const).filter((t) => !used.has(t))
  overflowCats.forEach((cat, idx) => {
    tones.set(cat.key, freeTones[idx] ?? (Math.min(7, idx) as Tone))
  })

  return tones
}

export function toneForKey(key: string, toneMap?: ReadonlyMap<string, Tone>): Tone {
  if (Object.hasOwn(TONE_OF_GROUP, key)) {
    return TONE_OF_GROUP[key as GroupKey]
  }
  return toneMap?.get(key) ?? 8
}

export function metalOfKind(kind: 'blank' | 'spent' | 'kept' | 'short', tone: Tone): Metal {
  if (kind === 'kept') return METAL_KEPT
  if (kind === 'short') return METAL_SHORT
  if (kind === 'blank') return METAL_BLANK
  return tone
}

/** Parse a 6-digit hex string into 0..255 sRGB channels. */
export function hexToRgbTuple(hex: string): readonly [number, number, number] {
  const clean = hex.replace('#', '')
  return [
    Number.parseInt(clean.slice(0, 2), 16) || 0,
    Number.parseInt(clean.slice(2, 4), 16) || 0,
    Number.parseInt(clean.slice(4, 6), 16) || 0,
  ]
}

/** Format 0..255 channels back to a hex colour. */
export function rgbTupleToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g).toString(16).padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`
}

/** Linearly mix two hex colours in sRGB space (`t = 0` gives `a`, `t = 1` gives `b`). */
export function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgbTuple(a)
  const [br, bg, bb] = hexToRgbTuple(b)
  const u = Math.max(0, Math.min(1, t))
  return rgbTupleToHex(ar + (br - ar) * u, ag + (bg - ag) * u, ab + (bb - ab) * u)
}

/** Scale an sRGB hex colour by a scalar factor (for shaded coin rims). */
export function scaleHex(hex: string, factor: number): string {
  const [r, g, b] = hexToRgbTuple(hex)
  return rgbTupleToHex(r * factor, g * factor, b * factor)
}
