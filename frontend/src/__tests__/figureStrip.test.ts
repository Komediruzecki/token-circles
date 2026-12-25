/**
 * The strip of figures at the head of eleven pages. Upright hairlines stood between its figures, with
 * a page of rules to hide the ones that fell at the start of a row. Each figure now stands under a
 * short line of the theme's light (materials.css, .tc-figure), the same however the strip wraps.
 */
import { describe, expect, it } from 'vitest'
import { colour, over, ratio, rules, sheet, THEMED } from './themeCss'

const SHELL = 'features/redesignShell/RedesignShell.module.css'
const TRANSACTIONS = 'features/transactionsRedesign/TransactionsRedesign.module.css'
const STRIPS = [
  SHELL,
  TRANSACTIONS,
  'features/accountsRedesign/AccountsRedesign.module.css',
  'features/billsRedesign/BillsRedesign.module.css',
  'features/budgetsRedesign/BudgetsRedesign.module.css',
  'features/categoriesRedesign/CategoriesRedesign.module.css',
  'features/counterpartiesRedesign/CounterpartiesRedesign.module.css',
  'features/goalsRedesign/GoalsRedesign.module.css',
  'features/portfolioRedesign/PortfolioRedesign.module.css',
]
const CELL =
  /kpiCell|KpiCell|worthCell|worthFirst|worthStrip|kpiStrip|KpiStrip|kpiGrid|kpiFlow|\.cols\d/

describe('a figure in a strip', () => {
  it.each([SHELL, TRANSACTIONS])('stands under the shared line of light in %s', (file) => {
    const cell = rules(file).find((rule) => rule.selector === '.kpiCell')!
    expect(cell.decls.get('composes')).toBe('tc-figure from global')
  })

  it.each(STRIPS)('has no rule beside it or under it in %s', (file) => {
    const ruled = rules(file)
      .filter(({ selector }) => CELL.test(selector))
      .flatMap(({ selector, decls }) =>
        [...decls.keys()]
          .filter((name) => /^border(?!-radius)/.test(name))
          .concat(/::(?:before|after)/.test(selector) ? ['drawing'] : [])
          .map((name) => `${selector} ${name}`)
      )
    expect(ruled).toEqual([])
  })

  it.each(THEMED)('has a bead that is seen on the card, in $id', ({ tokens }) => {
    const card = colour(tokens, 'var(--card-bg)')
    expect(ratio(over(colour(tokens, 'var(--line-to)'), card), card)).toBeGreaterThanOrEqual(3)
  })
})

describe("the figures' lines", () => {
  const css = sheet('styles/materials.css')
  const moving = css.slice(css.indexOf('.tc-figure {'), css.indexOf('@keyframes figure-line-draws'))

  it('stand drawn where nothing may move, and never repeat', () => {
    const still = moving.slice(0, moving.indexOf('@media'))
    expect(still).not.toMatch(/animation|transition/)
    expect(moving).not.toMatch(/infinite|iteration-count/)
  })

  it('answer a figure that opens something, by keyboard too', () => {
    expect(moving).toContain('.tc-figure:has(button:focus-visible)::after')
    expect(moving.split('(hover: hover)')[1]).toContain('.tc-figure:has(button:hover)::after')
  })
})
