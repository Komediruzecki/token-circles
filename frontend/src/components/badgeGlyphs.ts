/** Glyphs in a 48x48 box (centre 24,24), stroke 2.2 round, dots filled. One per badge. */
import type { AchievementId } from '../core/achievements/definitions'

const dots = (r: number, angles: number[], size = 2.2): string =>
  angles
    .map((a) => {
      const t = (a * Math.PI) / 180
      return `<circle cx="${(24 + r * Math.cos(t)).toFixed(2)}" cy="${(24 + r * Math.sin(t)).toFixed(2)}" r="${size}" fill="currentColor" stroke="none"/>`
    })
    .join('')

/** A number as the glyphs write it, to two places. */
const n = (v: number): string => String(Math.round(v * 100) / 100)

/** A filled dot. */
const dot = (x: number, y: number, r = 2.2): string =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`

/** A leaf from a stem at (x,y), to the left (-1) or the right (1), `s` times its size. */
const leaf = (x: number, y: number, side: -1 | 1, s: number): string => {
  const [a, b] = [side * s, s]
  return `<path d="M${x} ${y}c${n(6 * a)} 0 ${n(10 * a)} ${n(-3 * b)} ${n(11 * a)} ${n(-9 * b)} ${n(-6.5 * a)} 0 ${n(-10.5 * a)} ${n(3 * b)} ${n(-11 * a)} ${n(9 * b)}z"/>`
}

/** A jar, open at the top. */
const JAR =
  '<path d="M17 8h14"/><path d="M18.5 8v4.2c-4 1.8-6.5 4.6-6.5 9V35a5 5 0 0 0 5 5h14a5 5 0 0 0 5-5V21.2c0-4.4-2.5-7.2-6.5-9V8"/>'

/** Coins stacked three high in the jar, a column from each `x`, `w` wide. */
const coins = (xs: number[], w: number): string =>
  xs
    .flatMap((x) =>
      [34.2, 28.7, 23.2].map(
        (y) =>
          `<rect x="${x}" y="${y}" width="${w}" height="3.8" rx="1.9" fill="currentColor" stroke="none"/>`
      )
    )
    .join('')

export const BADGE_GLYPHS: Record<AchievementId, string> = {
  // Months and years grow like a tree: a sprout, a plant, one tree, two, three, a tree with five
  // fruits, an oak, and the rings of twenty years.
  'a-quarter': `<path d="M24 41V20"/><path d="M15 41h18"/>${leaf(24, 33, -1, 1.15)}${leaf(24, 28, 1, 1.15)}<path d="M24 20c-4-3.5-4-8.5 0-12.5 4 4 4 9 0 12.5z"/>`,
  'half-a-year': `<path d="M24 42V13"/><path d="M15 42h18"/>${leaf(24, 36, -1, 1.1)}${leaf(24, 36, 1, 1.1)}${leaf(24, 26.5, -1, 0.95)}${leaf(24, 26.5, 1, 0.95)}${leaf(24, 17, -1, 0.8)}${leaf(24, 17, 1, 0.8)}`,
  'a-year':
    '<circle cx="24" cy="18" r="11"/><path d="M24 41V18M24 29l5.5-5M24 25l-4.5-4"/><path d="M15 41h18"/>',
  'two-years':
    '<circle cx="15.5" cy="21" r="7.8"/><circle cx="33" cy="17" r="8.8"/><path d="M15.5 41V21M33 41V17"/><path d="M8 41h32"/>',
  'three-years':
    '<circle cx="24" cy="14" r="7.8"/><circle cx="11.5" cy="23.5" r="6"/><circle cx="36.5" cy="23.5" r="6"/><path d="M24 41V14M11.5 41V23.5M36.5 41V23.5"/><path d="M6 41h36"/>',
  'five-years': `<path d="M15 30a8 8 0 0 1-3.5-14.5A8.5 8.5 0 0 1 24 8a8.5 8.5 0 0 1 12.5 7.5A8 8 0 0 1 33 30z"/>${dot(24, 14)}${dot(17, 19)}${dot(31, 19)}${dot(20, 25)}${dot(28, 25)}<path d="M24 41V30"/><path d="M15 41h18"/>`,
  'ten-years':
    '<path d="M13.5 27.5a7 7 0 0 1-3-12.8 7.5 7.5 0 0 1 7-7.7 9 9 0 0 1 13 0 7.5 7.5 0 0 1 7 7.7 7 7 0 0 1-3 12.8z"/><path d="M20.5 27.5v6.5c0 3-3 5.5-7 7.5M27.5 27.5v6.5c0 3 3 5.5 7 7.5"/><path d="M24 27.5v-8M24 23.5l4.5-4M24 21l-4-3.5"/>',
  'twenty-years': `<path d="M22 6.5c6-1.3 11 .8 14.5 4.7 3.7 4 5.7 9.3 4.8 14.6-.7 4.4-1.7 9-5.6 12-4.2 3.3-9.8 4.5-15 3.5-5-.9-9.6-3-12-7.5-2.3-4.4-3-9.5-1.7-14.3C8.5 13.7 15.5 8 22 6.5z"/><path d="M22.5 13c5.2-.8 9.5 1.9 11.3 6 1.9 4.3 1.2 9.7-1.9 13-3 3.1-8 4.1-12 2.5-4.1-1.7-6.6-5.7-6.3-10 .4-5.7 3.7-10.7 8.9-11.5z"/><path d="M22 20c3.3-.4 6 1.7 6.2 4.8.2 3.2-2.2 5.7-5.2 5.7-3.2 0-5.3-2.4-5-5.4.2-2.7 1.6-4.8 4-5.1z"/>${dot(22.5, 25.3, 1.7)}<path d="M41 27.5l-7-1.2"/>`,
  // Entries go from a pencil to a receipt, an open book, a ledger, a shelf and a bookcase.
  'first-entry':
    '<path d="M32.5 8.5l7 7-20 20-9 2 2-9z"/><path d="M28 13l7 7"/><path d="M24 41h15"/>',
  'hundred-entries':
    '<path d="M13 7h22v34l-3.7-3-3.6 3-3.7-3-3.7 3-3.6-3-3.7 3z"/><path d="M19 15h10M19 21.5h10M19 28h5"/>',
  'thousand-entries':
    '<path d="M24 14c-4-3.5-9.5-5-16-5v26c6.5 0 12 1.5 16 5 4-3.5 9.5-5 16-5V9c-6.5 0-12 1.5-16 5z"/><path d="M24 14v26"/><path d="M13.5 17c2 .2 3.8.7 5.5 1.5M13.5 24c2 .2 3.8.7 5.5 1.5M34.5 17c-2 .2-3.8.7-5.5 1.5"/>',
  'five-thousand-entries':
    '<path d="M11 35.5V12a5 5 0 0 1 5-5h21v34H16.5a5.5 5.5 0 0 1 0-11H37"/><path d="M24 7v13l4-3.5 4 3.5V7"/>',
  'ten-thousand-entries':
    '<path d="M7 40h34"/><path d="M10 40V13h7v27M17 40V8h7v32M24 40V17h6.5v23"/><path d="M31.5 19.5l5.5-1.7 5 20.7-3 1"/><path d="M10 20h7M17 15h7"/>',
  'twenty-thousand-entries':
    '<path d="M8 41V7h32v34"/><path d="M8 24h32M8 41h32"/><path d="M14 24V12.5M19.5 24V14M25 24V11.5M30 24l4.5-10.5"/><path d="M14 41V30M19 41V31.5M29 41V29.5M34.5 41V31"/>',
  // The two savers: a jar with three coins, and with six.
  'saver-x3': `${JAR}${coins([19.5], 9)}`,
  'saver-x6': `${JAR}${coins([14.8, 25], 8.2)}`,
  'first-import':
    '<path d="M10 28v8a2 2 0 0 0 2 2h24a2 2 0 0 0 2-2v-8"/><path d="M24 8v20M16 20l8 8 8-8"/>',
  'first-budget':
    '<path d="M10.84 19.21A14 14 0 0 1 34.72 15"/><path d="M37.16 19.21A14 14 0 0 1 26.43 37.79"/><path d="M21.57 37.79A14 14 0 0 1 10 24"/><circle cx="24" cy="24" r="2.2" fill="currentColor" stroke="none"/>',
  'named-everything':
    '<path d="M12 10h12l14 14-12 12L12 22z"/><circle cx="18" cy="16" r="2.2" fill="currentColor" stroke="none"/>',
  'goal-in-sight': '<path d="M14 40V8"/><path d="M14 10h20l-5 6 5 6H14"/>',
  'one-month':
    '<rect x="10" y="12" width="28" height="26" rx="3"/><path d="M10 20h28M17 8v8M31 8v8"/>',
  'held-the-line':
    '<path d="M8 32h32"/><rect x="17" y="17" width="14" height="8" rx="4"/><circle cx="24" cy="21" r="1.7" fill="currentColor" stroke="none"/>',
  'goal-reached':
    '<path d="M8 38l10-16 6 9 5-7 11 14z"/><path d="M29 24V11"/><path d="M29 11h7l-2.5 3.5 2.5 3.5h-7"/>',
  // Arc and arrowhead are generated, not eyeballed: both endpoints sit on r=13 about (24,24) and
  // the head's vertex is the arc's own end point, so the chevron cannot drift off the ring.
  'the-comeback':
    '<path d="M30.5 12.74A13 13 0 1 1 17.5 12.74"/><path d="M14.52 18.39 17.5 12.74 11.12 12.5"/><circle cx="24" cy="24" r="3" fill="currentColor" stroke="none"/>',
  'clean-sweep': '<path d="M12 25l8 8 16-18"/><path d="M8 33l5 5"/>',
  reconciled:
    '<path d="M10 17h20l-4-4M38 31H18l4 4"/><path d="M33 13l5 4-5 4"/><path d="M15 27l-5 4 5 4"/>',
  'ahead-of-plan':
    '<circle cx="24" cy="26" r="12"/><path d="M24 26V18M24 26l6 4"/><path d="M18 8h12"/>',
  'the-full-picture': `<circle cx="24" cy="24" r="13"/><path d="M24 11v13l9 9"/>${dots(13, [200], 2.4)}`,
  'perfect-year': `<circle cx="24" cy="24" r="14" opacity=".3"/>${dots(14, [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330], 1.9)}<path d="M17 24l5 5 9-10"/>`,
  'under-budget-six': '<path d="M9 34h30"/><path d="M13 28l7-6 6 4 9-11"/><path d="M28 15h7v7"/>',
  'rainy-day':
    '<path d="M16 20a8 8 0 0 1 15.6-2.4A6 6 0 1 1 32 30H17a5 5 0 0 1-1-9.9z"/><path d="M19 35l-1.5 4M25 35l-1.5 4M31 35l-1.5 4"/>',
  'debt-free':
    '<path d="M14 30a10 10 0 1 1 20 0"/><path d="M24 12v-4M11 20l-3-2M37 20l3-2"/><path d="M17 36h14"/><path d="M20 30l3 3 6-7"/>',
  'every-month':
    '<rect x="9" y="12" width="30" height="27" rx="3"/><path d="M9 21h30M17 8v8M31 8v8"/><path d="M15 27h4M22 27h4M29 27h4M15 33h4M22 33h4M29 33h4"/>',
  'own-the-stack': `<rect x="10" y="9" width="28" height="9" rx="2"/><rect x="10" y="19.5" width="28" height="9" rx="2"/><rect x="10" y="30" width="28" height="9" rx="2"/>${['13.5', '24', '34.5'].map((y) => `<circle cx="15" cy="${y}" r="1.5" fill="currentColor" stroke="none"/>`).join('')}`,
}
/**
 * How far each glyph has to move to sit dead centre on (24,24).
 *
 * The glyphs are drawn by hand and their ink lands where the paths fall, not where the box
 * says: a shallow arc with dots under it lives in the upper half, and the medallion then renders
 * it visibly high. `BadgeMedallion` has no DOM to measure against — it builds the share card as
 * a string — so the numbers are measured once and kept here.
 *
 * Generated by `node scripts/measure-badge-glyphs.mjs`, which rasterises each glyph at one stroke
 * and scans the alpha channel, so caps and joins count. Re-run it and paste both tables whenever
 * a glyph changes or a badge is added.
 */
export const GLYPH_OFFSET: Partial<Record<AchievementId, readonly [number, number]>> = {
  'a-quarter': [0, -0.25],
  'half-a-year': [0, -1.9],
  'two-years': [-0.75, -0.6],
  'three-years': [0, 0.4],
  'ten-years': [0, 1.15],
  'twenty-years': [0.05, 0.1],
  'first-entry': [-1, -0.75],
  'thousand-entries': [0, -0.5],
  'ten-thousand-entries': [-0.5, 0],
  'first-import': [0, 1],
  'first-budget': [0, 0.1],
  'named-everything': [-1, 1],
  'one-month': [0, 1],
  'held-the-line': [0, -0.5],
  'goal-reached': [0, -0.5],
  'the-comeback': [0, -0.75],
  'clean-sweep': [2, -2.5],
  'ahead-of-plan': [0, 1],
  'the-full-picture': [0.3, 0],
  'under-budget-six': [0, -0.5],
  'rainy-day': [-1, -1.55],
  'debt-free': [0, 2],
  'every-month': [0, 0.5],
}

/**
 * How wide and tall each glyph's ink is, stroke included, in its 48-unit box at the stroke it is
 * measured at (2.2). Printed by the same script; badgeGlyphs.test.ts holds every glyph inside its
 * seal and its empty ring with it.
 */
export const GLYPH_INK: Record<AchievementId, readonly [number, number]> = {
  'a-quarter': [27.6, 35.7],
  'half-a-year': [26.4, 34.4],
  'a-year': [24.2, 36.2],
  'two-years': [36.3, 35],
  'three-years': [39.2, 37],
  'five-years': [34.2, 36.2],
  'ten-years': [35.6, 39.5],
  'twenty-years': [37.5, 37.8],
  'first-entry': [31.2, 34.7],
  'hundred-entries': [24.2, 36.2],
  'thousand-entries': [34.2, 33.2],
  'five-thousand-entries': [28.2, 36.2],
  'ten-thousand-entries': [37.2, 34.2],
  'twenty-thousand-entries': [34.2, 36.2],
  'saver-x3': [26.2, 34.2],
  'saver-x6': [26.2, 34.2],
  'first-import': [30.2, 32.2],
  'first-budget': [30.2, 30],
  'named-everything': [28.2, 28.2],
  'goal-in-sight': [22.2, 34.2],
  'one-month': [30.2, 32.2],
  'held-the-line': [34.2, 17.2],
  'goal-reached': [34.2, 29.2],
  'the-comeback': [28.2, 26.7],
  'clean-sweep': [30.2, 25.2],
  reconciled: [30.2, 24.2],
  'ahead-of-plan': [26.2, 32.2],
  'the-full-picture': [28.8, 28.2],
  'perfect-year': [31.8, 31.8],
  'under-budget-six': [32.2, 21.2],
  'rainy-day': [28.2, 29.1],
  'debt-free': [34.2, 30.2],
  'every-month': [32.2, 33.2],
  'own-the-stack': [30.2, 32.2],
}
