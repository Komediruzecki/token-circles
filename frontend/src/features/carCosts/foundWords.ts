/** What the tick list and the parts say about entries, bills and loans. */
import { pickOf, rowYear } from '../../../../shared/carCosts/entries'
import { energyOf } from '../../../../shared/carCosts/typical'
import { formatDate } from '../../../../shared/dateFormat'
import { writeNumber } from '../../core/typedNumber'
import { CAR_FOUND } from './carFound.messages'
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

type Several = Parameters<typeof CAR_FOUND.several>[0]
const SEVERAL: ReadonlySet<string> = new Set<Several>([
  ...(['energy', 'insurance', 'registration', 'service', 'tyres', 'parking', 'tolls'] as const),
  ...(['transit', 'gas', 'garage', 'station', 'installment', 'price'] as const),
])

type Often = Parameters<typeof CAR_FOUND.often>[0]
const OFTEN: ReadonlySet<string> = new Set<Often>([
  ...(['daily', 'weekly', 'biweekly', 'monthly', 'yearly', 'annual'] as const),
])
/** How often a bill comes, or what it has there as it was written. */
const oftenWords = (often: string | null): string =>
  often !== null && OFTEN.has(often) ? CAR_FOUND.often(often as Often) : (often ?? '')

/** A count as the page writes one: "1,204". */
const counted = (say: (n: number, values: { n: string }) => string, n: number): string =>
  say(n, { n: writeNumber(n) })

/** What a name leaves open, while the row is not ticked. */
export const rowQuestion = (row: FoundRow, ticked: boolean): string | null =>
  ticked || row.doubt === null || row.doubt === 'transit' ? null : CAR_FOUND.question(row.doubt)

export const rowName = (row: FoundRow): string =>
  row.name ||
  (SEVERAL.has(String(row.id)) ? CAR_FOUND.several(row.id as Several) : CAR_FOUND.unnamed)

/** A row's small line. `whose` names its profile where more than one is in view. */
export function rowLine(row: FoundRow, ticked: boolean, whose = ''): string {
  const question = rowQuestion(row, ticked)
  if (question) return question
  const entries = counted(CAR_FOUND.entries, row.entries)
  const words = (): string[] => {
    switch (row.from) {
      case 'category':
        return [CAR_FOUND.category, entries]
      case 'rest':
        return [CAR_FOUND.restOfCategory, entries]
      case 'bill':
        return [CAR_FOUND.bill, oftenWords(row.frequency)]
      case 'loan':
        return [CAR_FOUND.loan, counted(CAR_FOUND.paymentsLeft, row.loan?.debt.length ?? 0)]
      default:
        return [row.payees > 1 ? counted(CAR_FOUND.payees, row.payees) : CAR_FOUND.payee, entries]
    }
  }
  return [...words(), whose].filter(Boolean).join(', ')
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

/** "Dec 2025 to Nov 2026, a month": the months the sums run over, and what of them the list shows. */
export function windowWords(months: readonly string[]): string {
  if (months.length === 0) return CAR_FOUND.noWindow
  const [first, last] = [months[0], months[months.length - 1]]
  return CAR_FOUND.window({
    from: formatDate(`${first}-01`, 'month'),
    to: formatDate(`${last}-01`, 'month'),
  })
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
  if (bills.length === 0) return counted(CAR_FOUND.yourEntries, months)
  if (bills.length < own.length) {
    return counted(
      bills.length === 1 ? CAR_FOUND.entriesAndBill : CAR_FOUND.entriesAndBills,
      months
    )
  }
  return bills.length === 1
    ? CAR_FOUND.yourBill({ often: oftenWords(bills[0].frequency) })
    : CAR_FOUND.yourBills(bills.length)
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
    return loan && !plan.owed
      ? CAR_FOUND.loanLeft({ loan: loan.name, amount: wholeCents(loan.owed, currency) })
      : null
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

/** "Fuel", or "Not the car’s". */
export const pickName = (part: PickPart, power: CarPower): string => {
  if (part === null) return CAR_FOUND.notTheCar
  return part === 'loan' ? CAR_FOUND.loan : partName(part, power)
}

/** "Car Loan, €2,334": a loan in the list of what is still owed. */
export const loanWords = (
  loan: { name: string; owed: number },
  currency: string,
  whose = ''
): string => [loan.name, wholeCents(loan.owed, currency), whose].filter(Boolean).join(', ')
