/** What the tick list and the parts say about entries, bills and loans. */
import { pickOf, rowYear } from '../../../../shared/carCosts/entries'
import { energyOf } from '../../../../shared/carCosts/typical'
import { formatDate } from '../../../../shared/dateFormat'
import { writeNumber } from '../../core/typedNumber'
import { hasRate, partName, typicalPrice, wholeCents } from './carWords'
import type {
  CarEntries,
  CarPick,
  FoundCosts,
  FoundRow,
  PickPart,
} from '../../../../shared/carCosts/entries'
import type { CarPart, RunningPart } from '../../../../shared/carCosts/model'
import type { CarPlan } from '../../../../shared/carCosts/plan'
import type { CarPower } from '../../../../shared/carCosts/typical'

/** What the page read from the person's entries, bills and loans, and what they ticked of it. */
export interface Found {
  entries: CarEntries
  /** The rows of the tick list. */
  rows: readonly FoundRow[]
  costs: FoundCosts
  /** Whose a row is, where more than one profile is in view; '' otherwise. */
  whose: (profile: number | null) => string
  openList: () => void
}

/** Several payees whose names say the same. */
const SEVERAL: Record<string, string> = {
  energy: 'Petrol stations',
  insurance: 'Car insurers',
  registration: 'Registration',
  service: 'Car services',
  tyres: 'Tyre shops',
  parking: 'Parking',
  tolls: 'Tolls',
  transit: 'Other transport',
  gas: 'Gas',
  garage: 'Garages',
  station: 'Ina',
  installment: 'Installments',
  price: 'Large payments',
}

const QUESTIONS: Partial<Record<NonNullable<FoundRow['doubt']>, string>> = {
  gas: 'For the car or the home?',
  garage: 'Parking or repairs?',
  station: 'A petrol station, or a person?',
  installment: 'Already in the loan?',
  lease: 'Loan or leasing?',
  price: 'The car itself, or a repair?',
}

const count = (n: number, one: string, many: string) => `${writeNumber(n)} ${n === 1 ? one : many}`

/** What a name leaves open, while the row is not ticked. */
export const rowQuestion = (row: FoundRow, ticked: boolean): string | null =>
  (!ticked && row.doubt && QUESTIONS[row.doubt]) || null

export const rowName = (row: FoundRow): string => row.name || SEVERAL[row.id] || 'Entries'

/** A row's small line. `whose` names its profile where more than one is in view. */
export function rowLine(row: FoundRow, ticked: boolean, whose = ''): string {
  const question = rowQuestion(row, ticked)
  if (question) return question
  const entries = count(row.entries, 'entry', 'entries')
  const words = (): string => {
    switch (row.from) {
      case 'category':
        return `Category, ${entries}`
      case 'rest':
        return `Rest of the category, ${entries}`
      case 'bill':
        return `Bill, ${row.frequency}`
      case 'loan':
        return `Loan, ${count(row.loan?.debt.length ?? 0, 'payment', 'payments')} left`
      default:
        return row.payees > 1
          ? `${count(row.payees, 'payee', 'payees')}, ${entries}`
          : `Payee, ${entries}`
    }
  }
  return whose ? `${words()}, ${whose}` : words()
}

/** A row's month in whole units, which is what the list shows and adds up. */
export const rowMonth = (row: FoundRow, part: PickPart): number =>
  Math.round((row.loan ? row.loan.payment : rowYear(row, part) / 12) / 100)

/** Whether the person's own figure stands in place of what this row holds. */
export const overtyped = (plan: Pick<CarPlan, 'costs' | 'owed'>, part: PickPart): boolean =>
  part === 'loan' ? plan.owed !== null : part !== null && plan.costs[part] !== undefined

export interface Ticked {
  /** Rows ticked, the loan among them. */
  rows: number
  /** Their running costs a month, in whole units, without those a typed figure replaces. */
  month: number
  loan: FoundRow | null
}

/** What the ticked rows of a list come to. `partOf` is a row's part, null when it is not ticked. */
export function tickedOf(
  rows: readonly FoundRow[],
  plan: Pick<CarPlan, 'costs' | 'owed'>,
  partOf: (row: FoundRow) => PickPart
): Ticked {
  const sum: Ticked = { rows: 0, month: 0, loan: null }
  for (const row of rows) {
    const part = partOf(row)
    if (part === null) continue
    sum.rows += 1
    if (overtyped(plan, part)) continue
    if (part === 'loan') sum.loan = row
    else sum.month += rowMonth(row, part)
  }
  return sum
}

/** "Dec 2025 to Nov 2026", the months the sums run over. */
export function windowWords(months: readonly string[]): string {
  if (months.length === 0) return ''
  const [first, last] = [months[0], months[months.length - 1]]
  return `${formatDate(`${first}-01`, 'month')} to ${formatDate(`${last}-01`, 'month')}`
}

/** A part's small line when its figure is read from entries and bills. */
export function foundLine(
  part: RunningPart,
  rows: readonly FoundRow[],
  picks: readonly CarPick[],
  months: number
): string {
  const own = rows.filter((row) => pickOf(picks, row)?.part === part)
  const bills = own.filter((row) => row.from === 'bill')
  const entries = `Your entries, ${count(months, 'month', 'months')}`
  if (bills.length === 0) return entries
  const billed =
    bills.length === 1 ? `Your bill, ${bills[0].frequency}` : `${bills.length} of your bills`
  return bills.length === own.length
    ? billed
    : `${entries}, and ${bills.length === 1 ? 'a bill' : 'bills'}`
}

/** The small line of a part's row when its figure is the person's own; null when it is not. */
export function foundPartLine(
  part: CarPart,
  plan: CarPlan,
  found: Found | null,
  currency: string
): string | null {
  if (!found) return null
  if (part.key === 'interest') {
    const { loan } = found.costs
    return loan && !plan.owed ? `${loan.name}, ${wholeCents(loan.owed, currency)} left` : null
  }
  return part.source === 'entries' || part.source === 'bill'
    ? foundLine(part.key as RunningPart, found.rows, plan.picks, found.entries.months.length)
    : null
}

/** A distance this close to what the fuel buys agrees with it. */
const CLOSE = 0.05

/**
 * The kilometres a year the ticked fuel buys at the car's use and price, to the hundred. Null when
 * it says what the distance on the page already does, or when nothing here is the person's own.
 */
export function boughtKm(
  plan: CarPlan,
  found: Found | null,
  kmPerYear: number,
  currency: string
): number | null {
  const fuel = found?.costs.running.energy
  if (!fuel || plan.costs.energy) return null
  if (plan.energyPrice === null && !hasRate(currency)) return null
  const power = plan.power ?? 'petrol'
  const price = plan.energyPrice ?? typicalPrice(power, currency)
  const use = plan.use ?? energyOf(power).use.value
  const km = Math.round(fuel.cents / 100 / price / use) * 100
  if (km < 1000 || km > 200_000) return null
  return Math.abs(km - kmPerYear) >= kmPerYear * CLOSE ? km : null
}

/** "Fuel", or "Not the car's". */
export const pickName = (part: PickPart, power: CarPower): string => {
  if (part === null) return 'Not the car’s'
  return part === 'loan' ? 'Loan' : partName(part, power)
}

/** "Car Loan, €2,334": a loan in the list of what is still owed. */
export const loanWords = (
  loan: { name: string; owed: number },
  currency: string,
  whose = ''
): string => [loan.name, wholeCents(loan.owed, currency), whose].filter(Boolean).join(', ')
