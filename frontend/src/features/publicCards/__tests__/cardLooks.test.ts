/**
 * Verifies every colour in `CARD_LOOKS` matches the four app theme stylesheets
 * (`styles/themes/{dark,dusk,patina,light}.css`) and meets 4.5:1 text contrast on card ground.
 */
import { describe, expect, it } from 'vitest'
import { contrast, paint, ratio, THEMED } from '../../../__tests__/themeCss'
import { CARD_LOOKS } from '../cardLooks'
import type { ThemeId } from '../../../core/themes'

/** Named exceptions that are not bare `--line-to` tokens. */
const LAMP_SOURCE: Record<ThemeId, { token?: string; literal?: string }> = {
  dark: { token: '--line-to' },
  dusk: { token: '--line-to' },
  patina: { literal: '#f6d9bf' },
  light: { token: '--card-edge-lit' },
}

const SHADE_EXCEPTIONS: Record<ThemeId, string> = {
  dark: '#01030b',
  dusk: '#05061a',
  patina: '#050403',
  light: '#5b4a35',
}

describe('CARD_LOOKS stays in lockstep with the four app themes', () => {
  it.each(THEMED)('$id: every value matches its theme stylesheet token', ({ id, tokens }) => {
    const look = CARD_LOOKS[id]
    expect(look.card.toLowerCase()).toBe(tokens.get('--card-bg')?.toLowerCase())
    expect(look.ground.toLowerCase()).toBe(tokens.get('--ground-base')?.toLowerCase())
    expect(look.text.toLowerCase()).toBe(tokens.get('--text')?.toLowerCase())
    expect(look.secondary.toLowerCase()).toBe(tokens.get('--text-secondary')?.toLowerCase())
    expect(look.rule.toLowerCase()).toBe(tokens.get('--border')?.toLowerCase())
    expect(look.keptText.toLowerCase()).toBe(tokens.get('--kept-text')?.toLowerCase())
    expect(look.short.toLowerCase()).toBe(tokens.get('--danger-text')?.toLowerCase())
    expect(look.warm.toLowerCase()).toBe(tokens.get('--accent-warm')?.toLowerCase())

    const lampSpec = LAMP_SOURCE[id]
    if (lampSpec.token) {
      expect(look.lamp.toLowerCase()).toBe(tokens.get(lampSpec.token)?.toLowerCase())
    } else {
      expect(look.lamp.toLowerCase()).toBe(lampSpec.literal)
    }

    // Named non-token exception: contact shadow ink
    expect(look.shade.toLowerCase()).toBe(SHADE_EXCEPTIONS[id])
  })

  it.each(THEMED)(
    '$id: card text tokens read at least 4.5:1 on card and ground',
    ({ id, tokens }) => {
      const look = CARD_LOOKS[id]
      const cardBg = paint(look.card, tokens)!
      const pageBg = paint(look.ground, tokens)!
      for (const [label, hex] of [
        ['text', look.text],
        ['secondary', look.secondary],
        ['keptText', look.keptText],
        ['short', look.short],
      ] as const) {
        const ink = paint(hex, tokens)!
        expect(ratio(ink, cardBg), `${id} ${label} on card`).toBeGreaterThanOrEqual(4.5)
        expect(ratio(ink, pageBg), `${id} ${label} on ground`).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrast(tokens, '--text', '--card-bg')).toBeGreaterThanOrEqual(4.5)
    }
  )
})
