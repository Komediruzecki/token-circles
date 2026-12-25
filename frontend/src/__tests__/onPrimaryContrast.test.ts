/**
 * Text on a filled control must be readable in every theme: on the main action's fill, at rest and
 * under the pointer, on what is chosen, and on the red of a delete that is asked once more
 * (styles/materials.css).
 *
 * Active pills, badges and links' fills paint `--primary` and set their label in `--on-primary`.
 * Before that token existed they all set white, and white on a dark theme's azure (#6e9bff) was
 * 2.69:1, on its hover 2.06:1, well under the 4.5:1 WCAG AA asks of text.
 *
 * `primaryFillText.test.ts` is the other half: it fails when a rule sets a primary fill with a
 * hardcoded text colour instead of reading this token.
 */
import { describe, expect, it } from 'vitest'
import { contrast, ruleIn, THEMED } from './themeCss'
import type { Tokens } from './themeCss'

/** What a rule declares where its selector is first written: a forced palette's own comes later. */
const declared = (file: string, selector: string, name: string) =>
  new RegExp(`(?:^|;)\\s*${name}:\\s*([^;]+);`).exec(ruleIn(file, selector))?.[1]
const fill = (selector: string) => declared('styles/materials.css', selector, 'background')!

const CHOSEN =
  ":is(.tc-choice, #tc-none):is([aria-pressed='true'], [aria-checked='true'], [aria-selected='true'], :has(:checked))"

describe.each(THEMED)('text on a filled control in $id', ({ id, tokens }) => {
  const reads = (ink: string, on: string, where: Tokens = tokens) => {
    const measured = new Map([...where, ['--on', on]])
    return contrast(measured, ink, '--on')
  }

  it('--on-primary on --primary reaches 4.5:1', () => {
    expect(contrast(tokens, '--on-primary', '--primary')).toBeGreaterThanOrEqual(4.5)
  })

  // The two Patinas are drawn in ink. Copper is their light, and on a button it looked like a coin.
  it.runIf(['patina', 'light'].includes(id))('its controls are ink, not copper', () => {
    for (const control of ['--primary', '--primary-text'])
      expect(tokens.get(control), control).toBe(tokens.get('--action'))
  })

  // The strongest thing in a view: it stands off a card and a dialog, and its words read at a glance.
  it('--on-action on --action reaches 7:1, at rest and under the pointer', () => {
    expect(fill(':is(.tc-primary, #tc-none)')).toBe('var(--action)')
    expect(contrast(tokens, '--on-action', '--action')).toBeGreaterThanOrEqual(7)
    const hovered = fill(':is(.tc-primary, #tc-none):hover:not(:disabled)')
    expect(reads('--on-action', hovered)).toBeGreaterThanOrEqual(7)
    for (const ground of ['--card-bg', '--dialog-bg'])
      expect(contrast(tokens, '--action', ground), ground).toBeGreaterThanOrEqual(7)
  })

  it.each([
    ['a card', '--card-bg'],
    ['a dialog', '--dialog-bg'],
  ])('what is chosen on %s reads at 4.5:1, and stands off it', (_, ground) => {
    const here = new Map([...tokens, ['--card-bg', tokens.get(ground)!]])
    const chosen = fill(CHOSEN)
    expect(reads('--text', chosen, here)).toBeGreaterThanOrEqual(4.5)
    expect(reads('--card-bg', chosen, here)).toBeGreaterThanOrEqual(1.3)
  })

  // Half-clear, its words read at 2.1:1 in Patina light and kept a tint of the colour it has when ready.
  it('the main action reads at 4.5:1 while it cannot be pressed, on no colour of its own', () => {
    const waiting = fill(':is(.tc-primary, #tc-none):disabled')
    expect(waiting).not.toContain('--primary')
    expect(reads('--text-secondary', waiting)).toBeGreaterThanOrEqual(4.5)
  })

  it.each([
    ':is(.tc-danger-solid, #tc-none)',
    ':is(.tc-danger-solid, #tc-none):hover:not(:disabled)',
  ])('delete reads at 4.5:1 on %s', (selector) => {
    expect(reads('--on-danger', fill(selector))).toBeGreaterThanOrEqual(4.5)
  })
})

/** A day of the month's heat map prints its number on its fill. In Patina the fill turns to paper. */
describe.each(THEMED)('a day in the heat map in $id', ({ tokens }) => {
  const day = (selector: string, name: string) =>
    declared('components/charts/charts.module.css', selector, name)

  it.each([0, 1, 2, 3, 4])('reads at 4.5:1 on level %s', (level) => {
    const measured = new Map([...tokens, ['--on', day(`.heatLevel${level}`, 'background')!]])
    const ink = day(`.heatLevel${level}`, 'color') ?? day('.heatCell', 'color')!
    expect(contrast(measured, ink, '--on')).toBeGreaterThanOrEqual(4.5)
  })
})

/** In Patina light the days gone by were a white line on paper, at 1.2:1, and read weaker than those to come. */
describe.each(THEMED)('the month line in $id', ({ tokens }) => {
  it('shows the part of the month that has passed, and more of it than the rest', () => {
    const passed = contrast(tokens, '--line-to', '--bg')
    expect(passed).toBeGreaterThanOrEqual(3)
    expect(passed).toBeGreaterThan(contrast(tokens, '--line-via', '--bg'))
  })
})

/**
 * Which way a switch stands is told by its side, by what is in the ring and by the night behind it. The
 * drawing is the logo's (switchFromLogo.test.tsx).
 */
describe.each(THEMED)('a switch in $id', ({ scheme, tokens }) => {
  const FACE = 'components/SwitchFace.module.css'
  const light = scheme === 'light'
  const night = tokens.get('--night')!
  /** What the switch paints with while on; a light theme changes some of it. */
  const on = (name: string) =>
    (light ? declared(FACE, ":global([data-scheme='light']) .on", name) : undefined) ??
    declared(FACE, '.on', name) ??
    declared(FACE, '.track', name)!
  const against = (value: string, ground: string) =>
    contrast(new Map([...tokens, ['--it', value], ['--under', ground]]), '--it', '--under')

  // Something filled on the left looked switched on, only to the other side.
  it('is an empty ring at its left while off, and the logo at its right while on', () => {
    expect(declared(FACE, '.core', 'transform')).toBe('scale(0)')
    expect(declared(FACE, '.on .core', 'transform')).toBe('none')
    expect(declared(FACE, '.satellite', 'opacity')).toBe('0')
    expect(declared(FACE, '.on .satellite', 'opacity')).toBe('1')
    expect(declared(FACE, '.mark', 'transform')).toBe('translate(16px, 16px)')
    expect(declared(FACE, '.on .mark', 'transform')).toBe('translate(46px, 16px)')
  })

  it('shows its ring on the card, and the mark and its spark on one flat night', () => {
    expect(against(declared(FACE, '.track', '--mark')!, 'var(--card-bg)')).toBeGreaterThanOrEqual(3)
    expect(night).toMatch(/^#[0-9a-f]{6}$/i)
    expect(against(on('--mark'), night), 'mark').toBeGreaterThanOrEqual(3)
    expect(against(on('--spark'), night), 'spark').toBeGreaterThanOrEqual(3)
  })

  it('shows at a glance that it is on: by its bright edge, or by a dark night on a light card', () => {
    expect(declared(FACE, '.track', 'background'), 'off is not filled').toBeUndefined()
    const shows = light ? night : on('--edge')
    expect(against(shows, 'var(--card-bg)')).toBeGreaterThanOrEqual(4.5)
  })
})
