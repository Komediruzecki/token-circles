/**
 * What Advanced asks on top of Simple. Every one starts at the value Simple counts with, so an
 * Advanced nobody touched gives Simple's answer to the cent (payAdvanced.test.ts).
 */
import { DEFAULT_PERSON } from '../../../../shared/pay/engine'
import { HR_UNTAXED_EXTRAS } from '../../../../shared/pay/hr'
import type { UntaxedExtra } from '../../../../shared/pay/hr'
import type {
  AgeGroup,
  BasisPoints,
  Cents,
  Disability,
  PayKind,
  PayPerson,
  PensionScheme,
} from '../../../../shared/pay/types'
import type { PaySettings } from './payForm'

export interface AdvancedSettings {
  mode: 'simple' | 'advanced'
  /** What the answer in Advanced is for. Simple always shows a month. */
  per: 'month' | 'year'
  kind: PayKind
  /** Gross a month from another employer; 0 is no second job. */
  other: Cents
  scheme: PensionScheme
  firstJob: boolean
  childShare: BasisPoints
  dependants: number
  disability: Disability
  /** Untaxed extras in the year, by their id. */
  extras: Record<string, Cents>
  age: AgeGroup
  /** Months with a pay in the year. */
  months: number
  returned: boolean
}

export const DEFAULT_ADVANCED: AdvancedSettings = {
  mode: 'simple',
  per: 'month',
  kind: DEFAULT_PERSON.kind,
  other: DEFAULT_PERSON.otherGross,
  scheme: DEFAULT_PERSON.scheme,
  firstJob: DEFAULT_PERSON.firstJob,
  childShare: DEFAULT_PERSON.childShare,
  dependants: DEFAULT_PERSON.dependants,
  disability: DEFAULT_PERSON.disability,
  extras: {},
  age: DEFAULT_PERSON.age,
  months: 12,
  returned: DEFAULT_PERSON.returned,
}

export const MAX_AMOUNT: Cents = 1_000_000_00
export const MAX_DEPENDANTS = 6

export const isCount = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max

/** Each value kept on the device, or its default when it is none of the choices. */
export function readAdvanced(
  saved: Partial<Record<keyof AdvancedSettings, unknown>>
): AdvancedSettings {
  const base = DEFAULT_ADVANCED
  const oneOf = <K extends keyof AdvancedSettings>(
    key: K,
    choices: readonly AdvancedSettings[K][]
  ): AdvancedSettings[K] => choices.find((choice) => choice === saved[key]) ?? base[key]
  const kept = (saved.extras ?? {}) as Record<string, unknown>
  const extras: Record<string, Cents> = {}
  for (const { id } of HR_UNTAXED_EXTRAS) {
    const amount = kept[id]
    if (isCount(amount, MAX_AMOUNT) && amount > 0) extras[id] = amount
  }
  return {
    mode: oneOf('mode', ['simple', 'advanced']),
    per: oneOf('per', ['month', 'year']),
    kind: oneOf('kind', ['salary', 'contract']),
    other: isCount(saved.other, MAX_AMOUNT) ? saved.other : base.other,
    scheme: oneOf('scheme', ['both', 'first']),
    firstJob: oneOf('firstJob', [true, false]),
    childShare: oneOf('childShare', [10000, 5000, 0]),
    dependants: isCount(saved.dependants, MAX_DEPENDANTS) ? saved.dependants : base.dependants,
    disability: oneOf('disability', ['none', 'partial', 'full']),
    extras,
    age: oneOf('age', ['to25', 'to30', 'over30']),
    months: isCount(saved.months, 12) && saved.months > 0 ? saved.months : base.months,
    returned: oneOf('returned', [true, false]),
  }
}

/** The person the engine counts for. A contract for work has none of what belongs to a salary. */
export function personOf(settings: PaySettings): PayPerson {
  const { kind, scheme } = settings
  if (kind === 'contract') return { ...DEFAULT_PERSON, kind, scheme }
  return {
    ...DEFAULT_PERSON,
    kind,
    scheme,
    children: settings.children,
    childShare: settings.childShare,
    dependants: settings.dependants,
    disability: settings.disability,
    otherGross: settings.other,
    firstJob: settings.firstJob,
    age: settings.age,
    returned: settings.returned,
  }
}

/** Months paid in the year. A contract for work has no such row, so it is counted for all twelve. */
export const monthsPaid = (settings: PaySettings): number =>
  settings.kind === 'contract' ? 12 : settings.months

/** The most of an extra that stays untaxed in this person's year. */
export function extraLimit(extra: UntaxedExtra, settings: PaySettings): Cents {
  if (extra.per === 'month') return extra.limit * settings.months
  return extra.per === 'child' ? extra.limit * settings.children : extra.limit
}

/** The extras of the year, each up to its limit. What is over it is pay, and is not counted. */
export const extrasCounted = (settings: PaySettings): Cents =>
  HR_UNTAXED_EXTRAS.reduce(
    (sum, extra) => sum + Math.min(settings.extras[extra.id] ?? 0, extraLimit(extra, settings)),
    0
  )
