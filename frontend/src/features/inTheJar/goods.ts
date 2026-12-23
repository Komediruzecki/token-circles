import { currencySymbol } from '../../core/currencies'
import type { BuiltinGoodId, CustomGood, GoodId, JarInput } from './model'

export interface GoodSpec {
  id: BuiltinGoodId
  name: string
  /** Phrase after price, e.g. "a loaf", "each", "a litre". */
  perLabel: string
  singular: string
  plural: string
  /** Days one unit represents for the pace line ("One a day for ..."), null when not daily. */
  daysPerUnit: number | null
  /** Default price in cents per currency/locale bucket. */
  prices: {
    EUR: number
    EUR_DE: number
    EUR_HR: number
    GBP: number
    USD: number
  }
}

export const BUILTIN_GOODS: readonly GoodSpec[] = [
  {
    id: 'bread',
    name: 'Bread',
    perLabel: 'a loaf',
    singular: 'loaf',
    plural: 'loaves',
    daysPerUnit: 1,
    prices: { EUR: 250, EUR_DE: 290, EUR_HR: 190, GBP: 150, USD: 350 },
  },
  {
    id: 'cookies',
    name: 'Cookies',
    perLabel: 'each',
    singular: 'cookie',
    plural: 'cookies',
    daysPerUnit: 1,
    prices: { EUR: 200, EUR_DE: 220, EUR_HR: 160, GBP: 180, USD: 300 },
  },
  {
    id: 'milk',
    name: 'Milk',
    perLabel: 'a litre',
    singular: 'litre',
    plural: 'litres',
    daysPerUnit: 1,
    prices: { EUR: 125, EUR_DE: 115, EUR_HR: 130, GBP: 110, USD: 120 },
  },
  {
    id: 'coffee',
    name: 'Coffee',
    perLabel: 'a cup',
    singular: 'cup',
    plural: 'cups',
    daysPerUnit: 1,
    prices: { EUR: 320, EUR_DE: 360, EUR_HR: 220, GBP: 380, USD: 500 },
  },
  {
    id: 'groceries',
    name: 'Groceries',
    perLabel: 'a week',
    singular: 'week',
    plural: 'weeks',
    daysPerUnit: 7,
    prices: { EUR: 6000, EUR_DE: 6500, EUR_HR: 5000, GBP: 5000, USD: 9000 },
  },
  {
    id: 'rent',
    name: 'Rent',
    perLabel: 'a month',
    singular: 'month',
    plural: 'months',
    daysPerUnit: 30.4375,
    prices: { EUR: 85000, EUR_DE: 90000, EUR_HR: 60000, GBP: 110000, USD: 160000 },
  },
]

const GOOD_BY_ID = new Map<BuiltinGoodId, GoodSpec>(BUILTIN_GOODS.map((g) => [g.id, g]))

export function goodSpecOf(id: BuiltinGoodId): GoodSpec {
  return GOOD_BY_ID.get(id) ?? BUILTIN_GOODS[0]!
}

export function detectEurRegion(): 'EUR' | 'EUR_DE' | 'EUR_HR' {
  if (typeof window === 'undefined' || !window.navigator) return 'EUR'
  const langs = [...(window.navigator.languages ?? []), window.navigator.language].filter(Boolean)
  for (const raw of langs) {
    const tag = raw.toLowerCase()
    if (tag === 'hr' || tag.startsWith('hr-') || tag.endsWith('-hr')) return 'EUR_HR'
    if (tag === 'de' || tag.startsWith('de-') || tag.endsWith('-de')) return 'EUR_DE'
  }
  return 'EUR'
}

/**
 * Default unit price in cents for `currency` (editable rough everyday estimates). Returns `null`
 * for currencies without a preset estimate so the UI asks the user to set a price directly.
 */
export function defaultGoodPriceCents(
  id: BuiltinGoodId,
  currency: string,
  eurRegion: 'EUR' | 'EUR_DE' | 'EUR_HR' = 'EUR'
): number | null {
  const spec = goodSpecOf(id)
  const code = currency.toUpperCase()
  if (code === 'EUR') return spec.prices[eurRegion]
  if (code === 'GBP') return spec.prices.GBP
  if (code === 'USD') return spec.prices.USD
  return null
}

/** Effective unit price in cents for a good, respecting user overrides and currency defaults. */
export function resolveGoodPriceCents(
  id: GoodId,
  input: Pick<JarInput, 'currency' | 'priceOverrides' | 'customGood'>,
  eurRegion: 'EUR' | 'EUR_DE' | 'EUR_HR' = 'EUR'
): number | null {
  if (id === 'custom') {
    const p = input.customGood.priceCents
    return p !== null && p > 0 ? p : null
  }
  const override = input.priceOverrides[id]
  if (override !== undefined) {
    return override !== null && override > 0 ? override : null
  }
  return defaultGoodPriceCents(id, input.currency, eurRegion)
}

/** Format a unit price cleanly: €2.50, €60, €850. */
export function formatUnitPrice(cents: number, currency: string): string {
  const sym = currencySymbol(currency)
  const whole = cents % 100 === 0
  const num = whole
    ? Math.round(cents / 100).toLocaleString('en-US')
    : (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return sym.length > 2 ? `${sym} ${num}` : `${sym}${num}`
}

/**
 * Format a purchasing-power count, rounding down:
 * - >= 100: whole integer (`19,280 loaves`, `15,062 cups`, `803 weeks`)
 * - 1..99.99: nearest lower half (`24½ cookies`, `56½ months`, `1 loaf`)
 * - 0.5..0.99: `half a <singular>`
 * - < 0.5: `less than half a <singular>`
 */
export function formatGoodCount(
  totalCents: number,
  priceCents: number,
  singular: string,
  plural: string
): string {
  if (priceCents <= 0 || totalCents <= 0) return `0 ${plural}`
  const raw = totalCents / priceCents
  if (raw >= 100) {
    const whole = Math.floor(raw)
    return `${whole.toLocaleString('en-US')} ${whole === 1 ? singular : plural}`
  }
  const halves = Math.floor(raw * 2)
  if (halves <= 0) return `less than half a ${singular}`
  if (halves === 1) return `half a ${singular}`
  const whole = Math.floor(halves / 2)
  const half = halves % 2 === 1
  if (half) {
    return `${whole.toLocaleString('en-US')}\u00BD ${plural}`
  }
  return `${whole.toLocaleString('en-US')} ${whole === 1 ? singular : plural}`
}

/** Short numeric-only value for desktop landscape stacked layout (e.g. "19,280" or "24½"). */
export function formatGoodCountFigure(totalCents: number, priceCents: number): string {
  if (priceCents <= 0 || totalCents <= 0) return '0'
  const raw = totalCents / priceCents
  if (raw >= 100) return Math.floor(raw).toLocaleString('en-US')
  const halves = Math.floor(raw * 2)
  if (halves <= 0) return '<\u00BD'
  if (halves === 1) return '\u00BD'
  const whole = Math.floor(halves / 2)
  return halves % 2 === 1 ? `${whole}\u00BD` : String(whole)
}

/** Pace phrase for the goods edit sheet (e.g., "One a day for 52 years"). */
export function formatGoodPace(
  totalCents: number,
  priceCents: number,
  daysPerUnit: number | null
): string | null {
  if (priceCents <= 0 || totalCents <= 0 || daysPerUnit === null) return null
  const units = totalCents / priceCents
  const days = units * daysPerUnit
  if (days < 2) return null
  if (daysPerUnit === 1) {
    if (days >= 365) {
      const years = Math.floor(days / 365.25)
      if (years >= 1) return `One a day for ${years} ${years === 1 ? 'year' : 'years'}`
    }
    if (days >= 60) {
      const months = Math.floor(days / 30.4375)
      return `One a day for ${months} months`
    }
    return `One a day for ${Math.floor(days)} days`
  }
  if (daysPerUnit === 7) {
    const years = Math.floor(units / 52)
    return years >= 1 ? `${years} ${years === 1 ? 'year' : 'years'} of weekly shops` : null
  }
  const years = Math.floor(units / 12)
  return years >= 1 ? `${years} ${years === 1 ? 'year' : 'years'} of rent` : null
}

export function customGoodDisplay(custom: CustomGood): {
  name: string
  singular: string
  plural: string
  perLabel: string
} {
  const name = custom.name.trim() || 'Your item'
  const singular = custom.unit.trim() || name.toLowerCase()
  const plural = custom.unitPlural.trim() || `${singular}s`
  return { name, singular, plural, perLabel: 'each' }
}

/** Step sizes for quick pour buttons (+100 / +1,000, scaled for low-unit currencies). */
export function pourStepsForCurrency(currency: string): readonly [number, number] {
  const code = currency.toUpperCase()
  if (code === 'JPY' || code === 'KRW') return [10000, 100000]
  if (code === 'CZK' || code === 'INR' || code === 'MXN' || code === 'ZAR') return [1000, 10000]
  return [100, 1000]
}
