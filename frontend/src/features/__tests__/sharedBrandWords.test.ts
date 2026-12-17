/**
 * A word that many plans share does not name a brand on its own. HBO Max listed "max" as a
 * keyword, so "Claude Max" came out as HBO Max: on the Dashboard's line and in Bills (matchBrand
 * reads the bill's name), and in the subscription scan when a statement wrote "ANTHROPIC MAX"
 * (matchMerchant tries the brand registry in order, and HBO Max comes before Claude).
 *
 * A shared word (SHARED_WORDS) names its brand only when no other brand's keyword is in the name,
 * and in matchBrand only as a whole word. Every name and amount here is invented.
 */
import { describe, expect, it } from 'vitest'
import { matchBrand } from '../subscriptionBrands'
import { detectSubscriptions, matchMerchant } from '../subscriptionDetection'

describe('a bill named after a plan', () => {
  const cases: [string, string][] = [
    ['Claude Max', 'Claude'],
    ['Claude Max 20x', 'Claude'],
    ['Anthropic Max', 'Claude'],
    ['HBO Max', 'HBO Max'],
    ['Max', 'HBO Max'],
    ['max.com', 'HBO Max'],
  ]
  for (const [name, brand] of cases) {
    it(`"${name}" is ${brand}`, () => {
      expect(matchBrand(name).displayName).toBe(brand)
    })
  }

  it('takes no brand from a shared word inside another word', () => {
    expect(matchBrand('Maximilian Sample Gym').displayName).toBe('')
    expect(matchBrand('Mediumweight Sample Co').displayName).toBe('')
  })
})

describe('a statement line', () => {
  const cases: [string, string][] = [
    ['ANTHROPIC MAX 5X', 'Claude'],
    ['ANTHROPIC PBC CLAUDE MAX', 'Claude'],
    ['CLAUDE MAX', 'Claude'],
    ['HBO MAX MONTH', 'HBO Max'],
    ['MAX.COM', 'HBO Max'],
  ]
  for (const [text, name] of cases) {
    it(`"${text}" is ${name}`, () => {
      expect(matchMerchant(text)?.name).toBe(name)
    })
  }

  it('makes one Claude find, at the Max 5x price, from a monthly "ANTHROPIC MAX" charge', () => {
    const charge = (date: string) => ({
      description: 'ANTHROPIC MAX',
      amount: 100,
      date,
      type: 'expense',
      currency: 'EUR',
    })
    const found = detectSubscriptions(
      [charge('2026-04-03'), charge('2026-05-03'), charge('2026-06-03')],
      [],
      { today: '2026-07-16' }
    )
    expect(found.map((f) => f.name)).toEqual(['Claude'])
    expect(found[0]?.matchedPlan?.label).toBe('Max 5×')
  })
})
