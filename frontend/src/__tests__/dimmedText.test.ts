/**
 * Words are not dimmed by opacity.
 *
 * A text colour is picked so that it reads at 4.5:1 on every ground of its theme. At 0.85 of itself
 * the second one reads 4.2:1 in Patina light: that is what the counts on Bills' tabs, the amounts on
 * its groups, the weekdays in the period picker and the legal links measured on 24 December 2026. A
 * quieter word takes `--text-secondary` at full strength.
 *
 * A whole row that is dealt with may go back a little, and `--settled-opacity` is how far.
 */
import { relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { colour, cssFiles, ratio, rules, SRC, THEMED } from './themeCss'

/** Rules that dim and set type or colour, each with why it may. */
const MAY: Record<string, string> = {
  'components/Layout.module.css .sidebarGroupHeader':
    "the menu's own ground is dark in every theme, and its words read there at three quarters",
  'components/charts/charts.module.css .heatFuture':
    'a day that has not come has no figure to read',
  'features/whereItWent/WhereItWent.module.css .headerSep': 'a dot between two links',
}

/** The rows that go back, all by the one measure. */
const SETTLED: [file: string, selector: string][] = [
  ['components/SubscriptionScan.module.css', '.row-tracked'],
  ['features/ApiAccess.module.css', '.rowRevoked'],
  ['features/billsRedesign/BillsRedesign.module.css', '.recurringRowPaused'],
  ['features/dashboardRedesign/ProgressView.module.css', '.badgeTileDim'],
  ['features/transactionsRedesign/TransactionsRedesign.module.css', '.txTrReconciled td'],
]

const dimmed = cssFiles().flatMap((file) =>
  rules(file).flatMap(({ selector, decls }) => {
    const opacity = Number(decls.get('opacity') ?? 1)
    const text = decls.has('font-size') || decls.has('color')
    // Under 0.3 a thing is on its way in or out, or switched off.
    return text && opacity >= 0.3 && opacity < 1 && !/:disabled|\[disabled\]/.test(selector)
      ? [`${relative(SRC, file)} ${selector}`]
      : []
  })
)

describe('words', () => {
  it('keep the colour their theme gives them', () => {
    expect(dimmed.filter((rule) => !(rule in MAY))).toEqual([])
  })

  it('are only excused where a rule still needs it', () => {
    expect(Object.keys(MAY).filter((rule) => !dimmed.includes(rule))).toEqual([])
  })
})

describe('a row that is dealt with', () => {
  it.each(SETTLED)('%s %s goes back by the one measure', (file, selector) => {
    const rule = rules(file).find((r) => r.selector === selector)
    expect(rule?.decls.get('opacity')).toBe('var(--settled-opacity)')
  })

  it.each(THEMED)('still reads in $id', ({ tokens }) => {
    const share = Number(tokens.get('--settled-opacity'))
    expect(share).toBeLessThan(1)
    for (const ground of ['--card-bg', '--bg']) {
      const under = colour(tokens, ground)
      for (const word of ['--text', '--text-secondary', '--text-muted']) {
        const [r, g, b] = colour(tokens, word)
        expect(ratio([r, g, b, share], under), `${word} on ${ground}`).toBeGreaterThan(4.5)
      }
    }
  })
})
