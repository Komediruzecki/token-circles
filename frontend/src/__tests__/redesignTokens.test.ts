/**
 * The redesign's tokens (brand redesign, phase one): the Orbit rail's sidebar tokens in both
 * themes, and the motion tokens declared once on :root.
 *
 * The rail is navy in both themes, so its labels, captions, focus ring and token rings are
 * measured on --sidebar-bg and on --sidebar-raise (the pill, flyout and popover surface) of each
 * theme. A ring is a --sidebar-line-strong hairline on a --sidebar-token disc, measured against the
 * rail around it (the design review asked for 2:1 or more in both themes), and the same
 * hairline drawn bare on the rail meets that number too. --sidebar-accent strokes the arc of a
 * group's flyout, its nodes and the active token's ring, so it reads at 3:1 on the rail and on the
 * flyout's surface.
 */
import { describe, expect, it } from 'vitest'
import { colour as read, over, ratio, THEMED, tokensIn } from './themeCss'

const SIDEBAR_TOKENS = [
  '--sidebar-raise',
  '--sidebar-edge',
  '--sidebar-line',
  '--sidebar-line-strong',
  '--sidebar-token',
  '--sidebar-hover',
  '--sidebar-mute',
  '--sidebar-focus',
  '--sidebar-accent',
]

const MOTION = {
  '--motion-fast': '120ms',
  '--motion-base': '200ms',
  '--motion-slow': '320ms',
  '--ease-standard': 'cubic-bezier(0.2, 0, 0, 1)',
  '--ease-exit': 'cubic-bezier(0.3, 0, 1, 1)',
  '--ease-travel': 'cubic-bezier(0.55, 0, 0.25, 1)',
  '--move-slide': '420ms cubic-bezier(0.3, 0.9, 0.3, 1)',
  '--move-after': '40ms',
}

describe.each(THEMED)('the Orbit rail in $id', ({ tokens }) => {
  const colour = (name: string) => read(tokens, name)
  const grounds = ['--sidebar-bg', '--sidebar-raise']

  it('sets every rail token, each one colour, on solid grounds', () => {
    for (const name of SIDEBAR_TOKENS) expect(() => colour(name), name).not.toThrow()
    for (const name of grounds) expect(colour(name)[3], name).toBe(1)
  })

  it('raises its surfaces above the rail', () => {
    const night = colour('#000000')
    expect(ratio(colour('--sidebar-raise'), night)).toBeGreaterThan(
      ratio(colour('--sidebar-bg'), night)
    )
  })

  it.each(grounds)('reads labels and captions at 4.5:1 on %s', (ground) => {
    for (const ink of ['--sidebar-text', '--sidebar-active-text', '--sidebar-mute']) {
      expect(ratio(colour(ink), colour(ground)), ink).toBeGreaterThanOrEqual(4.5)
    }
  })

  it.each(grounds)('shows the focus ring and the accent at 3:1 on %s', (ground) => {
    for (const mark of ['--sidebar-focus', '--sidebar-accent']) {
      expect(ratio(colour(mark), colour(ground)), mark).toBeGreaterThanOrEqual(3)
    }
  })

  it('rings a token at 2:1 against the rail', () => {
    const rail = colour('--sidebar-bg')
    const disc = over(colour('--sidebar-token'), rail)
    const ring = over(colour('--sidebar-line-strong'), disc)
    expect(ratio(ring, rail)).toBeGreaterThanOrEqual(2)
  })

  it('draws the bare hairline at 2:1 against the rail', () => {
    expect(ratio(colour('--sidebar-line-strong'), colour('--sidebar-bg'))).toBeGreaterThanOrEqual(2)
  })

  it('keeps the warm accent off the rail tokens', () => {
    const warm = tokens.get('--accent-warm')
    for (const name of SIDEBAR_TOKENS) expect(tokens.get(name), name).not.toBe(warm)
  })
})

describe('motion tokens', () => {
  it('are declared once, in shared.css, with the settled values', () => {
    const shared = tokensIn('shared.css')
    for (const [name, value] of Object.entries(MOTION)) expect(shared.get(name), name).toBe(value)
  })

  it.each(THEMED)('are not overridden by $id', ({ id }) => {
    const own = tokensIn(`${id}.css`)
    for (const name of Object.keys(MOTION)) expect(own.has(name), name).toBe(false)
  })
})
