/**
 * What a badge wears: its glyph (components/badgeGlyphs.ts), on a seal or, in the classic view, on
 * its band's glass, one picture for all the band's badges. Drawn in a square of 300 with its middle
 * at 150.
 */
import type { Band } from './definitions'

/** A generated glass face per band, about 20 KB each, opaque: cut to the circle where it is drawn. */
export const FACE_SRC: Record<Band, string> = {
  beginnings: '/badges/face-beginnings.webp',
  building: '/badges/face-building.webp',
  mastery: '/badges/face-mastery.webp',
  legacy: '/badges/face-legacy.webp',
}

interface MarkSize {
  /** How much larger than its 48 by 48 box the glyph is drawn. */
  glyph: number
  /** Its line, in the units of that box. */
  line: number
}

/**
 * How large a badge is drawn: open in its sheet, in the album (76 px), on a strip (44 and 48 px), or
 * beside a line of text (26 and 32 px).
 */
export type MarkRoom = 'large' | 'small' | 'tiny' | 'inline'

/**
 * The smaller a badge, the more of its seal the glyph fills and the heavier its line, or a phone
 * could not read it. badgeGlyphs.test.ts holds every glyph inside its seal at these sizes.
 */
export const MARK_SIZE: Record<MarkRoom, MarkSize> = {
  inline: { glyph: 3.6, line: 3.6 },
  tiny: { glyph: 3.3, line: 3 },
  small: { glyph: 2.7, line: 2.6 },
  large: { glyph: 2, line: 2 },
}

/** An empty ring leaves its mark more room than a seal does (features/progress/BadgeCoin.tsx). */
export const IN_A_RING = 1.16
