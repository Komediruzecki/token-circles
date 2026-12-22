/**
 * What the gross to net page asks, what it keeps on this device, and what follows from the year.
 * The sums are shared/pay/. Money is whole cents throughout.
 */
import { grossForNet, payMonth } from '../../../../shared/pay/engine'
import { HR_PAY_YEARS, hrPayRules, pensionCap } from '../../../../shared/pay/hr'
import { townByCode, townRates, ZAGREB } from '../../../../shared/pay/hrTowns'
import { formatCurrency } from '../../core/api'
import { activeProfileId } from '../../core/apiProfileScope'
import { getStorageMode } from '../../core/storage/storageFactory'
import { DEFAULT_ADVANCED, isCount, MAX_AMOUNT, personOf, readAdvanced } from './payAdvanced'
import type { PayTown } from '../../../../shared/pay/hrTowns'
import type { Cents, PayMonth, PayPerson, PayRules } from '../../../../shared/pay/types'
import type { AdvancedSettings } from './payAdvanced'

export interface PaySettings extends AdvancedSettings {
  /** What the amount typed is: the gross, or the net to find a gross for. */
  from: 'gross' | 'net'
  /** Null while the field is empty. */
  amount: Cents | null
  /** The year the person picked, or null to follow their calendar. */
  year: number | null
  /** The tax administration's code of the town. */
  town: number
  children: number
}

/** One entry per profile: a pay is nobody else's to read (PROFILE_LOCAL_KEY_PREFIXES has it too). */
export const SETTINGS_PREFIX = 'grossNetCalculatorSettings:'

/**
 * Whose pay it is: a profile on this device or one of an account. Both count their ids from one, so
 * without the word a person with no account would read the pay of the account signed out before.
 */
export const payOwner = (): string =>
  `${getStorageMode() === 'serverless' ? 'local' : 'account'}:${activeProfileId()}`
export const MAX_CHILDREN = 9

export const DEFAULT_SETTINGS: PaySettings = {
  from: 'gross',
  amount: 2_000_00,
  year: null,
  town: ZAGREB,
  children: 0,
  ...DEFAULT_ADVANCED,
}

/**
 * The amount in a text, in cents, or null when it holds none. People write it both ways: "3.500,50",
 * "3,500.50", "3500.5". A mark with one or two digits after it is the decimal one; three digits
 * after it make it a thousand's.
 */
export function parseAmount(text: string): Cents | null {
  const kept = text.replace(/[^\d.,]/g, '')
  if (!/\d/.test(kept)) return null
  const at = Math.max(kept.lastIndexOf('.'), kept.lastIndexOf(','))
  const after = at < 0 ? 0 : kept.length - at - 1
  const decimals = after === 1 || after === 2 ? kept.slice(at + 1) : ''
  const whole = (decimals ? kept.slice(0, at) : kept).replace(/[.,]/g, '')
  return Number(whole || '0') * 100 + Number(decimals.padEnd(2, '0'))
}

/** The amount as the field shows it once it is left: "3,500", "3,500.50". */
export function shownAmount(cents: Cents | null): string {
  if (!cents) return ''
  return (cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  })
}

/** Euro always, whatever currency the app is set to: this is Croatian pay. */
export const euro = (cents: Cents): string => formatCurrency(cents / 100, 'EUR')

/** An amount of the law's: "€1,050", its cents only when it has some. */
export const roundEuro = (cents: Cents): string => euro(cents).replace(/\.00$/, '')

/** The settings this device kept for a profile, each checked by itself: one spoiled value loses only itself. */
export function readSettings(owner: string): PaySettings {
  let saved: Partial<Record<keyof PaySettings, unknown>> = {}
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(`${SETTINGS_PREFIX}${owner}`) ?? '{}')
    if (parsed !== null && typeof parsed === 'object') saved = parsed
  } catch {
    /* unreadable, or storage is off: the page starts fresh */
  }
  const base = DEFAULT_SETTINGS
  return {
    from: saved.from === 'net' ? 'net' : base.from,
    amount: saved.amount === null || isCount(saved.amount, MAX_AMOUNT) ? saved.amount : base.amount,
    year: isCount(saved.year, 9999) && HR_PAY_YEARS.includes(saved.year) ? saved.year : null,
    town: isCount(saved.town, 99999) && townByCode(saved.town) ? saved.town : base.town,
    children: isCount(saved.children, MAX_CHILDREN) ? saved.children : base.children,
    ...readAdvanced(saved),
  }
}

export function saveSettings(owner: string, settings: PaySettings): void {
  try {
    localStorage.setItem(`${SETTINGS_PREFIX}${owner}`, JSON.stringify(settings))
  } catch {
    /* storage off or full: the page still works, it only forgets */
  }
}

/** The year an untouched page counts for: the person's own, or the first one there are rules for. */
export const payYear = (today: string): number =>
  Math.max(Number(today.slice(0, 4)), HR_PAY_YEARS[0] ?? 0)

/** The years on offer: every one with rules, and this year before its rules are in. */
export function yearChoices(thisYear: number): number[] {
  return [...new Set([...HR_PAY_YEARS, thisYear])].sort((a, b) => a - b)
}

export interface PayAnswer {
  /** The year asked for. `rules.year` and `townYear` say which years it was counted with. */
  year: number
  rules: PayRules
  town: PayTown
  townYear: number
  person: PayPerson
  /** Null with no amount, or one over the limit. */
  month: PayMonth | null
}

export function payAnswer(settings: PaySettings, year: number): PayAnswer {
  const rules = hrPayRules(year)
  const town = townByCode(settings.town) ?? townByCode(ZAGREB)!
  const rates = townRates(town, year)
  const person = personOf(settings)
  const { amount } = settings
  let month: PayMonth | null = null
  if (amount !== null && amount > 0 && amount <= MAX_AMOUNT) {
    const gross = settings.from === 'gross' ? amount : grossForNet(rules, rates, person, amount)
    if (gross !== null) month = payMonth(rules, rates, person, gross)
  }
  return { year, rules, town, townYear: rates.year, person, month }
}

/** Said on screen when a year is counted with older rules or older town rates; '' when it is not. */
export function olderYearNote(year: number, rulesYear: number, townYear: number): string {
  const rules = rulesYear !== year
  const towns = townYear !== year
  if (!rules && !towns) return ''
  if (rules && towns && rulesYear !== townYear) {
    return `No ${year} rules or town rates here yet. Counted with the ${rulesYear} rules and ${townYear} town rates.`
  }
  const what = rules && towns ? 'rules or town rates' : rules ? 'rules' : 'town rates'
  return `No ${year} ${what} here yet. Counted with ${rules ? rulesYear : townYear}'s.`
}

/** The line under the amount: too much, too little for full-time work, or a cap not yet out. */
export function amountNote(settings: PaySettings, answer: PayAnswer): string {
  if (settings.amount !== null && settings.amount > MAX_AMOUNT) {
    return `Up to ${roundEuro(MAX_AMOUNT)} a month.`
  }
  const { month, person, rules } = answer
  // The full-time minimum and the pension cap are a salary's.
  if (!month || person.kind === 'contract') return ''
  if (month.gross < rules.minimumWage) {
    return `Under the ${rules.year} full-time minimum, ${roundEuro(rules.minimumWage)} gross.`
  }
  if (rules.capIsDerived && month.gross > pensionCap(rules)) {
    return `The ${rules.year} pension cap isn't published yet. ${roundEuro(pensionCap(rules))} follows from the average pay.`
  }
  return ''
}
