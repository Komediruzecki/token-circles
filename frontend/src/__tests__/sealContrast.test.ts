/**
 * The seal's marks must be seen in every theme (WCAG 1.4.11 asks 3:1 of a graphical object that
 * carries meaning). The seal on Progress is drawn in the theme's `--seal-*` tokens on the page and
 * on a sheet over it; a print in a mail or shared as an image in PAPER, on its own cream sheet. Ink draws the petals and the hour marks, the
 * band each month's woven stretch, and copper a month that spent more than came in. `--seal-rule`
 * draws hairlines only (the border rules and the fine rings), so it has no floor here.
 *
 * In the light theme `--accent-warm` (#d97f2e) is 2.99:1 on white, which is why the light copper is
 * a darker tone of its own.
 */
import { describe, expect, it } from 'vitest'
import { PAPER, THEME } from '../../../shared/prints/seal'
import { colour, contrast, THEMED } from './themeCss'

const MARKS = ['ink', 'band', 'copper'] as const

describe.each(THEMED)('the seal on the page and on a sheet, in $id', ({ tokens }) => {
  it('names every colour the THEME palette reads', () => {
    for (const value of Object.values(THEME)) {
      if (value === null) continue
      expect(() => colour(tokens, value), value).not.toThrow()
    }
  })

  it.each(MARKS)('%s holds 3:1 on the page and on a card', (mark) => {
    for (const ground of ['--bg', '--card-bg'])
      expect(contrast(tokens, THEME[mark], ground), ground).toBeGreaterThanOrEqual(3)
  })
})

describe('a finished print, on its paper', () => {
  for (const mark of MARKS) {
    it(`${mark} holds 3:1 on the sheet`, () => {
      const ratio = contrast(new Map(), PAPER[mark], PAPER.ground!)
      expect(
        ratio,
        `${PAPER[mark]} on ${PAPER.ground} is ${ratio.toFixed(2)}:1`
      ).toBeGreaterThanOrEqual(3)
    })
  }
})
