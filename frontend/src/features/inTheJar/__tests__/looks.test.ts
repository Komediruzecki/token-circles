import { describe, expect, it } from 'vitest'
import { THEMES } from '../../../core/themes'
import { CARD_LOOKS } from '../../publicCards/cardLooks'
import { GLASS_LOOKS, hexToLinearRgb, jarLayerColorHex, oklabMixLinear } from '../column/looks'

describe('In the Jar glass looks', () => {
  it('defines distinct per-look glass parameters aligned with CARD_LOOKS card and lamp', () => {
    for (const { id } of THEMES) {
      const g = GLASS_LOOKS[id]
      const c = CARD_LOOKS[id]
      expect(g.card.toLowerCase()).toBe(c.card.toLowerCase())
      expect(g.lamp.toLowerCase()).toBe(c.lamp.toLowerCase())
      expect(g.light).toBe(c.light)
      expect(g.toward[0]).toBeGreaterThan(0) // light comes from the right in every look
    }
    // Patina light uses dark side cards so glass keeps an edge on paper
    expect(GLASS_LOOKS.light.cards).toBeCloseTo(0.9, 5)
    expect(GLASS_LOOKS.dark.cards).toBe(0)
    expect(GLASS_LOOKS.dusk.cards).toBe(0)
    expect(GLASS_LOOKS.patina.cards).toBe(0)
  })

  it('mixes year colours smoothly from young (age 0) to old (age 1) in OKLab', () => {
    for (const { id } of THEMES) {
      const youngHex = jarLayerColorHex(id, 0)
      const oldHex = jarLayerColorHex(id, 1)
      expect(youngHex).toMatch(/^#[0-9a-f]{6}$/)
      expect(oldHex).toMatch(/^#[0-9a-f]{6}$/)
      expect(youngHex).not.toBe(oldHex)
      const mid = oklabMixLinear(
        hexToLinearRgb(GLASS_LOOKS[id].young),
        hexToLinearRgb(GLASS_LOOKS[id].old),
        0.5
      )
      for (const ch of mid) {
        expect(ch).toBeGreaterThanOrEqual(0.004)
        expect(ch).toBeLessThanOrEqual(1)
      }
    }
  })
})
