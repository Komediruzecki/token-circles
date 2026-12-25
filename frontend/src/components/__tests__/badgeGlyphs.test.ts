/**
 * The drawing on every badge (components/badgeGlyphs.ts): one of its own, never a number, and small
 * enough at every size to stay on its seal, and inside the ring of one not earned yet.
 */
import { describe, expect, it } from 'vitest'
import * as marks from '../../core/achievements/badgeMarks'
import { ACHIEVEMENTS } from '../../core/achievements/definitions'
import { BADGE_GLYPHS, GLYPH_INK, GLYPH_OFFSET } from '../badgeGlyphs'
import type { MarkRoom } from '../../core/achievements/badgeMarks'

const { IN_A_RING, MARK_SIZE } = marks

/** The stroke the ink was measured at (scripts/measure-badge-glyphs.mjs). */
const MEASURED_LINE = 2.2

/** The seal's face, in the 300 units a badge is drawn in: 5 % in from its edge. */
const SEAL = 135

/** The fewest pixels a badge is drawn at in each room, where the seal's edge is widest in units. */
const SMALLEST_PX: Record<MarkRoom, number> = { inline: 26, tiny: 44, small: 70, large: 248 }
const SEAL_EDGE_PX = 1.5

/** The empty ring of a badge not earned yet: BadgeMedallion's and BadgeCoin's, and their lines. */
const MEDAL_RING = { r: 128, line: 5 }
const COIN_RING = { r: 118, line: { small: 3.6, large: 1.2 } }

/** How far from the middle the farthest corner of a glyph's ink reaches, in the 300 units. */
function reach(id: (typeof ACHIEVEMENTS)[number]['id'], room: MarkRoom, scale = 1): number {
  const [w, h] = GLYPH_INK[id]
  const { glyph, line } = MARK_SIZE[room]
  // Centred by its offset, to the 0.05 the measurement leaves out, and drawn at its own stroke.
  const half = (side: number) => side / 2 - MEASURED_LINE / 2 + line / 2 + 0.05
  return glyph * scale * Math.hypot(half(w), half(h))
}

describe('the drawing on a badge', () => {
  it('is never a number', () => {
    expect('MARK' in marks).toBe(false)
    for (const a of ACHIEVEMENTS) {
      expect(BADGE_GLYPHS[a.id], a.id).toMatch(/<(path|circle|rect)/)
      expect(BADGE_GLYPHS[a.id], a.id).not.toMatch(/<text|<tspan|<foreignObject/)
    }
  })

  it('is its own on every badge', () => {
    const drawings = ACHIEVEMENTS.map((a) => BADGE_GLYPHS[a.id])
    expect(new Set(drawings).size).toBe(ACHIEVEMENTS.length)
    expect(Object.keys(BADGE_GLYPHS).sort()).toEqual(ACHIEVEMENTS.map((a) => a.id).sort())
  })

  it('has its ink measured, and an offset only for a badge that exists', () => {
    const ids = new Set<string>(ACHIEVEMENTS.map((a) => a.id))
    expect(Object.keys(GLYPH_INK).sort()).toEqual([...ids].sort())
    for (const id of Object.keys(GLYPH_OFFSET)) expect(ids.has(id), id).toBe(true)
  })

  it.each(['inline', 'tiny', 'small', 'large'] as const)('stays on its seal, %s', (room) => {
    const edge = (SEAL_EDGE_PX * 300) / SMALLEST_PX[room]
    const over = ACHIEVEMENTS.filter((a) => reach(a.id, room) > SEAL - edge).map(
      (a) => `${a.id} ${reach(a.id, room).toFixed(1)}`
    )
    expect(over).toEqual([])
  })

  it.each(['inline', 'tiny'] as const)('stays inside the empty ring of a strip, %s', (room) => {
    const inside = MEDAL_RING.r - MEDAL_RING.line / 2
    const over = ACHIEVEMENTS.filter((a) => reach(a.id, room) > inside).map((a) => a.id)
    expect(over).toEqual([])
  })

  it.each(['small', 'large'] as const)('stays inside the empty ring on Progress, %s', (room) => {
    const inside = COIN_RING.r - COIN_RING.line[room] / 2
    const over = ACHIEVEMENTS.filter((a) => reach(a.id, room, IN_A_RING) > inside).map((a) => a.id)
    expect(over).toEqual([])
  })

  it('is larger on a seal than it was beside a number', () => {
    expect(MARK_SIZE).toEqual({
      inline: { glyph: 3.6, line: 3.6 },
      tiny: { glyph: 3.3, line: 3 },
      small: { glyph: 2.7, line: 2.6 },
      large: { glyph: 2, line: 2 },
    })
  })
})
