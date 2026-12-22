/**
 * Subscription frequency normalization (Bills → Subscriptions summary).
 *
 * Regression: the "Monthly Total" card summed raw bill amounts, so a yearly plan's
 * full annual price was counted as a monthly cost, and every card suffix was
 * effectively "/mo" regardless of frequency.
 */
import { describe, expect, it } from 'vitest'
import { yearlyCost } from '../../../../shared/subscriptionMath'
import { frequencySuffix, monthlyEquivalent } from '../subscriptionMath'

describe('monthlyEquivalent', () => {
  it('keeps monthly amounts as-is', () => {
    expect(monthlyEquivalent(15.99, 'monthly')).toBeCloseTo(15.99, 10)
  })

  it('divides yearly amounts by 12', () => {
    expect(monthlyEquivalent(120, 'yearly')).toBeCloseTo(10, 10)
    expect(monthlyEquivalent(89.9, 'yearly')).toBeCloseTo(89.9 / 12, 10)
  })

  it('treats "annual" like yearly', () => {
    expect(monthlyEquivalent(120, 'annual')).toBeCloseTo(10, 10)
  })

  it('multiplies weekly amounts by 52/12', () => {
    expect(monthlyEquivalent(12, 'weekly')).toBeCloseTo((12 * 52) / 12, 10)
  })

  it('multiplies biweekly amounts by 26/12', () => {
    expect(monthlyEquivalent(12, 'biweekly')).toBeCloseTo((12 * 26) / 12, 10)
  })

  it('multiplies daily amounts by 365/12', () => {
    expect(monthlyEquivalent(1, 'daily')).toBeCloseTo(365 / 12, 10)
  })

  it('is case-insensitive', () => {
    expect(monthlyEquivalent(120, 'Yearly')).toBeCloseTo(10, 10)
  })

  it('falls back to monthly for unknown or missing frequencies (never under-counts)', () => {
    expect(monthlyEquivalent(9.99, 'fortnightly-ish')).toBeCloseTo(9.99, 10)
    expect(monthlyEquivalent(9.99, undefined)).toBeCloseTo(9.99, 10)
    expect(monthlyEquivalent(9.99, null)).toBeCloseTo(9.99, 10)
    expect(monthlyEquivalent(9.99, '')).toBeCloseTo(9.99, 10)
  })

  it('normalizes a mixed basket the way the summary card does', () => {
    const subs = [
      { amount: 15.99, frequency: 'monthly' },
      { amount: 120, frequency: 'yearly' }, // 10/mo
      { amount: 3, frequency: 'weekly' }, // 13/mo
    ]
    const total = subs.reduce((s, b) => s + monthlyEquivalent(b.amount, b.frequency), 0)
    expect(total).toBeCloseTo(15.99 + 10 + 13, 10)
  })
})

describe('frequencySuffix', () => {
  it.each([
    ['monthly', 'mo'],
    ['yearly', 'yr'],
    ['annual', 'yr'],
    ['weekly', 'wk'],
    ['biweekly', 'biwk'],
    ['daily', 'day'],
  ])('%s -> /%s', (frequency, suffix) => {
    expect(frequencySuffix(frequency)).toBe(suffix)
  })

  it('falls back to /mo for unknown or missing frequencies', () => {
    expect(frequencySuffix('whatever')).toBe('mo')
    expect(frequencySuffix(undefined)).toBe('mo')
    expect(frequencySuffix(null)).toBe('mo')
  })
})

// Read as text: the figure is exact to the cent, with no 143.88000000000002 to be rounded later.
describe('yearlyCost', () => {
  const written = (amount: number, frequency?: string) => String(yearlyCost(amount, frequency))

  it('is the amount itself for a yearly bill, to the cent', () => {
    for (const amount of [0.07, 89.9, 119.88, 143.88, 1234.56])
      expect(written(amount, 'yearly')).toBe(String(amount))
  })

  it('is twelve monthly bills, 52 weekly ones or 26 biweekly ones', () => {
    expect(written(11.99, 'monthly')).toBe('143.88')
    expect(written(4.99, 'weekly')).toBe('259.48')
    expect(written(4.99, 'biweekly')).toBe('129.74')
    expect(written(11.99)).toBe('143.88')
  })
})
