/**
 * What a badge wears, on Progress and in a shared image: a band's glass, one picture for all its
 * badges, and on it the number the badge stands for, or its glyph where it has none
 * (components/badgeGlyphs.ts). Drawn in a square of 300 with its middle at 150.
 */
import type { AchievementId, Band } from './definitions'

/** A generated glass face per band, about 20 KB each, opaque: cut to the circle where it is drawn. */
export const FACE_SRC: Record<Band, string> = {
  beginnings: '/badges/face-beginnings.webp',
  building: '/badges/face-building.webp',
  mastery: '/badges/face-mastery.webp',
  legacy: '/badges/face-legacy.webp',
}

/** The number a badge stands for, where it has one; the others keep their glyph. */
export const MARK: Partial<Record<AchievementId, string>> = {
  'first-entry': '1',
  'hundred-entries': '100',
  'thousand-entries': '1k',
  'five-thousand-entries': '5k',
  'ten-thousand-entries': '10k',
  'twenty-thousand-entries': '20k',
  'a-quarter': '3',
  'half-a-year': '6',
  'a-year': '12',
  'two-years': '24',
  'three-years': '36',
  'five-years': '60',
  'ten-years': '120',
  'twenty-years': '240',
  'saver-x3': '×3',
  'saver-x6': '×6',
}

interface MarkSize {
  /** The number's size by how many characters it has, from none to three. */
  number: readonly [number, number, number, number]
  /** How much larger than its 48 by 48 box the glyph is drawn. */
  glyph: number
}

/**
 * How large a badge is drawn: open in its sheet, in the album (76 px), on a strip (44 and 48 px), or
 * beside a line of text (26 and 32 px), where a number would be under 12 px and the glyph stands in.
 */
export type MarkRoom = 'large' | 'small' | 'tiny' | 'inline'

/** The smaller a badge, the more of its seal the mark fills, or a phone could not read it. */
export const MARK_SIZE: Record<MarkRoom, MarkSize> = {
  inline: { number: [0, 0, 0, 0], glyph: 3.6 },
  tiny: { number: [0, 122, 116, 94], glyph: 3.3 },
  small: { number: [0, 79, 76, 64], glyph: 2.15 },
  large: { number: [0, 60, 57, 48], glyph: 1.5 },
}
