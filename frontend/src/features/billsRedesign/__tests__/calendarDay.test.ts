/**
 * A day of the bill calendar. Its icons stood on a tile 1.1:1 off the day, each in its brand's own
 * colour, and the paid ones at half strength: at arm's length the month looked empty.
 */
import { describe, expect, it } from 'vitest'
import { colour, ratio, rules, sheet, THEMED } from '../../../__tests__/themeCss'

const TILE = 'features/billsRedesign/RecurringIconTile.module.css'
const CALENDAR = 'features/billsRedesign/BillsRedesign.module.css'
const drawn = (file: string, selector: string) =>
  rules(file).find((rule) => rule.selector === selector)!.decls

describe("a day's icons", () => {
  it.each(THEMED)('stand off the day, with a mark in full ink, in $id', ({ tokens }) => {
    const day = colour(tokens, drawn(CALENDAR, '.calCell').get('background')!)
    const tile = colour(tokens, drawn(TILE, '.mini').get('background')!)
    expect(ratio(tile, day)).toBeGreaterThanOrEqual(1.4)
    expect(ratio(colour(tokens, drawn(TILE, '.mini.mini').get('color')!), tile)).toBeGreaterThan(7)
  })

  it.each(THEMED)('are an outline once paid, as easy to read, in $id', ({ tokens }) => {
    const paid = drawn(TILE, '.mini.paid')
    const day = colour(tokens, drawn(CALENDAR, '.calCell').get('background')!)
    expect(paid.get('background')).toBe('transparent')
    expect(paid.get('opacity')).toBe('1')
    expect(ratio(colour(tokens, paid.get('color')!), day)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(colour(tokens, paid.get('border-color')!), day)).toBeGreaterThanOrEqual(2.5)
  })
})

describe('a day that answers', () => {
  const css = sheet(CALENDAR)
  const moving = css.slice(css.indexOf('.calLight {'), css.indexOf('@keyframes light-shows'))

  it('moves for a tap and for the keyboard, and for a pointer only where there is one', () => {
    for (const state of ['.calCellSelected', '.calCellInteractive:focus-visible'])
      expect(moving).toContain(`${state} .calLight::before`)
    const [withoutPointer, withPointer] = moving.split('(hover: hover)')
    expect(withoutPointer).not.toContain(':hover')
    expect(withPointer).toContain('.calCellInteractive:hover .calLight::before')
  })

  it('goes round once, and not at all with reduced motion', () => {
    expect(moving).not.toMatch(/infinite|animation-iteration-count/)
    const still = moving.slice(0, moving.indexOf('@media'))
    expect(still).not.toMatch(/animation:|scale\(/)
  })
})
