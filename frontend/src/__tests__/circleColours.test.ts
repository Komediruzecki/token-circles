/**
 * The circles on Accounts and on the wheel of bills are drawn alike: one thin line in the ink of the
 * page round an icon, and filled with that ink while it is the one in hand. A filled disc with a rim
 * round it looked like a coin, and a colour for each kind of account was five more on the screen. A
 * category wears a colour once a person gives it one (core/__tests__/categoryColour.test.ts).
 */
import { describe, expect, it } from 'vitest'
import { contrast, rules, sheet, THEMED } from './themeCss'

const WHEEL = 'features/billsRedesign/RecurringOrbit.module.css'
const ACCOUNTS = 'features/accountsRedesign/AccountsRedesign.module.css'
const drawn = (file: string, selector: string) =>
  rules(file).find((rule) => rule.selector === selector)!.decls

describe('a circle on Accounts', () => {
  it('is an outline, filled while it is the one in hand', () => {
    const disc = drawn(ACCOUNTS, '.circleNodeDisc')
    expect(disc.get('fill')).toBe('var(--card-bg)')
    expect(disc.get('stroke')).toBe('var(--action)')
    expect(disc.get('stroke-width')).toBe('var(--line-circle)')
    expect(drawn(ACCOUNTS, '.circleNodeOn .circleNodeDisc').get('fill')).toBe('var(--action)')
    expect(drawn(ACCOUNTS, '.circleNodeOn .circleIcon').get('stroke')).toBe('var(--on-action)')
  })

  it('takes no colour in the drawing itself', () => {
    expect(sheet('features/accountsRedesign/AccountCircles.tsx')).not.toMatch(
      /(?:fill|stroke|background)[=:] ?[{'"]/
    )
  })
})

describe('a circle on the wheel of bills', () => {
  it('is an outline too, and filled while it is open', () => {
    // A shadow, not a border: 1.5 px of border are drawn as 1.
    expect(drawn(WHEEL, '.group').get('box-shadow')).toBe(
      'inset 0 0 0 var(--line-circle) var(--rim, var(--action))'
    )
    expect(drawn(WHEEL, '.group').get('background')).toBe('var(--card-bg)')
    expect(drawn(WHEEL, '.group[data-open]').get('background')).toBe('var(--action)')
    expect(drawn(WHEEL, '.group[data-open]').get('color')).toBe('var(--on-action)')
  })

  it('is one disc of one colour, edge and all, once it has its own', () => {
    expect(drawn(WHEEL, '.group[data-own]').get('background')).toBe('var(--own)')
    expect(drawn(WHEEL, '.group[data-own]').get('--rim')).toBe('var(--own)')
  })

  it('has no shadow under it and no second tone', () => {
    const paints = rules(WHEEL).flatMap(({ decls }) => [...decls.values()])
    expect(paints.filter((value) => /gradient|blur|drop-shadow/.test(value))).toEqual([])
  })
})

it.each(THEMED)('the ink stands off a card at 7:1 or more in $id', ({ tokens }) => {
  expect(contrast(tokens, '--action', '--card-bg')).toBeGreaterThanOrEqual(7)
})

// At 1.25:1 the circles hung in the air in the light theme: nothing showed what they stand on.
it.each(THEMED)('the orbit they stand on is seen, and stays behind them, in $id', ({ tokens }) => {
  const line = contrast(tokens, '--orbit', '--card-bg')
  expect(line).toBeGreaterThanOrEqual(2.5)
  expect(line).toBeLessThan(contrast(tokens, '--text-secondary', '--card-bg'))
  for (const [file, selector] of [
    [WHEEL, '.orbits'],
    [ACCOUNTS, '.orbitTrack'],
  ] as const)
    expect(drawn(file, selector).get('stroke')).toBe('var(--orbit)')
})

describe('while colours are given out', () => {
  it('only the category that takes one stays filled, and the others step back to their outlines', () => {
    const painting = (of: string) => drawn(WHEEL, `.wheel[data-painting] ${of}`)
    expect(painting('.group[data-open]').get('background')).toBeUndefined()
    expect(painting('.group[data-open]').get('box-shadow')).toBe('none')
    expect(painting('.group:not([data-open])').get('background')).toBe('var(--card-bg)')
    expect(painting('.words').get('opacity')).toBe('0')
  })
})
