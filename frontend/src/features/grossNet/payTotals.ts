/** The year behind a month's pay, and what Simple has to say about the choices made in Advanced. */
import { payMonth, settleYear } from '../../../../shared/pay/engine'
import { townRates } from '../../../../shared/pay/hrTowns'
import { DEFAULT_ADVANCED, extrasCounted, monthsPaid } from './payAdvanced'
import { payAnswer } from './payForm'
import type { Cents, PayMonth } from '../../../../shared/pay/types'
import type { AdvancedSettings } from './payAdvanced'
import type { PayAnswer, PaySettings } from './payForm'

export interface YearTotals {
  months: number
  /** A month of the second job, or null without one. */
  second: PayMonth | null
  /** What the year ends with. A contract for work is not settled with a salary: null. */
  settled: {
    /** Tax the settlement gives back; owed when negative. */
    back: Cents
    extras: Cents
    /** Everything that reaches the person in the year. */
    reaches: Cents
  } | null
}

/** A month of the second job: the allowance is used at the first, the relief looks at both. */
function secondMonth(settings: PaySettings, answer: PayAnswer): PayMonth | null {
  const { month, person, rules } = answer
  if (!month || person.kind === 'contract' || settings.other <= 0) return null
  return payMonth(
    rules,
    townRates(answer.town, answer.year),
    { ...person, otherGross: month.gross, allowanceElsewhere: true },
    settings.other
  )
}

export function yearTotals(settings: PaySettings, answer: PayAnswer): YearTotals {
  const { month, person, rules } = answer
  const months = monthsPaid(settings)
  if (person.kind === 'contract') return { months, second: null, settled: null }
  if (!month) return { months, second: null, settled: { back: 0, extras: 0, reaches: 0 } }

  const rates = townRates(answer.town, answer.year)
  const second = secondMonth(settings, answer)
  const slips = second ? [month, second] : [month]
  const paid = slips.flatMap((slip) => Array<PayMonth>(months).fill(slip))
  const { back } = settleYear(rules, rates, person, paid)
  // Each payslip rounds its tax by itself, at most a cent from the year's: that is no money back.
  const real = Math.abs(back) > paid.length ? back : 0
  const extras = extrasCounted(settings)
  const net = slips.reduce((sum, slip) => sum + slip.net, 0) * months
  return { months, second, settled: { back: real, extras, reaches: net + real + extras } }
}

export type AdvancedGroup = 'kind' | 'allowance' | 'extras' | 'settlement'

interface Choice {
  group: AdvancedGroup
  key: keyof AdvancedSettings
  /** A contract for work has it too. */
  always?: true
  words: (settings: PaySettings) => string
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** The choices that can change a number on Simple, in the order Advanced asks them. */
const CHOICES: Choice[] = [
  { group: 'kind', key: 'kind', always: true, words: () => 'contract for work' },
  { group: 'kind', key: 'other', words: () => 'second job' },
  { group: 'kind', key: 'scheme', always: true, words: () => 'first pillar only' },
  { group: 'kind', key: 'firstJob', words: () => 'first permanent job' },
  {
    group: 'allowance',
    key: 'childShare',
    words: (s) =>
      s.childShare === 0
        ? 'children not counted'
        : `${count(s.children, 'child', 'children')} shared`,
  },
  {
    group: 'allowance',
    key: 'dependants',
    words: (s) => count(s.dependants, 'other dependant', 'other dependants'),
  },
  { group: 'allowance', key: 'disability', words: (s) => `${s.disability} disability` },
  {
    group: 'settlement',
    key: 'months',
    words: (s) => `${count(s.months, 'month', 'months')} paid`,
  },
]

/** Every number Simple shows, as one text to compare. */
function shownInSimple(settings: PaySettings, year: number): string {
  const answer = payAnswer(settings, year)
  const { month } = answer
  if (!month) return ''
  const { gross, withheld, tax, net, cost } = month
  return [
    gross,
    ...withheld.map((p) => `${p.id}:${p.amount}`),
    tax,
    net,
    cost,
    monthsPaid(settings),
    // Both nets stand beside the salary that arrived, and go into Retirement.
    secondMonth(settings, answer)?.net,
  ].join()
}

/**
 * What of Advanced makes Simple's numbers other than they would be without it, in a few words, and
 * the group it is chosen in; null when nothing does. A choice counts when it changes a number by
 * itself, or when taking it away does: two of them can hide each other.
 */
export function countedFromAdvanced(
  settings: PaySettings,
  year: number
): { text: string; group: AdvancedGroup } | null {
  const untouched: PaySettings = { ...settings, ...DEFAULT_ADVANCED }
  const now = shownInSimple(settings, year)
  const plain = shownInSimple(untouched, year)
  const counted = CHOICES.filter(
    ({ key, always }) =>
      (always ?? settings.kind === 'salary') &&
      (shownInSimple({ ...untouched, [key]: settings[key] }, year) !== plain ||
        shownInSimple({ ...settings, [key]: DEFAULT_ADVANCED[key] }, year) !== now)
  )
  const first = counted[0]
  if (!first || now === plain) return null
  const named = counted.slice(0, 2).map((choice) => choice.words(settings))
  const more = counted.length - named.length
  const text = named.join(', ') + (more > 0 ? ` and ${more} more` : '')
  return { text: text.charAt(0).toUpperCase() + text.slice(1), group: first.group }
}
