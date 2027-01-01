/**
 * The example month of the first visit, made up, and every sum the screens show of it. Amounts are in
 * cents. Nothing here reads or writes a profile: the month is the same for everyone, in euros.
 *
 * The month is January 2026 on the example's own calendar, so its days never come from a clock.
 */

export const DAYS = 31
const YEAR_MONTH = '2026-01'
export const CURRENCY = 'EUR'

/** The salary, which is also what the month has to spend. */
export const PAY = 2400_00

/** The `YYYY-MM-DD` of a day of the month, for the date formatter. */
export const dateOf = (day: number): string => `${YEAR_MONTH}-${String(day).padStart(2, '0')}`

/** What was paid, by the name its text has in the messages. */
export type PaidFor =
  | 'bakery'
  | 'carInsurance'
  | 'dinnerOut'
  | 'films'
  | 'fuel'
  | 'gift'
  | 'groceries'
  | 'gym'
  | 'haircut'
  | 'internet'
  | 'lunchOut'
  | 'music'
  | 'pharmacy'
  | 'phone'
  | 'power'
  | 'rent'
  | 'tramPass'
  | 'winterBoots'

/** The budgets the month is measured against, in the order they are shown. */
export type BudgetKey = 'bills' | 'groceries' | 'transport' | 'eatingOut'

export interface Payment {
  day: number
  name: PaidFor
  cents: number
  budget?: BudgetKey
}

export const PAYMENTS: readonly Payment[] = [
  { day: 1, name: 'rent', cents: 720_00, budget: 'bills' },
  { day: 2, name: 'groceries', cents: 54_20, budget: 'groceries' },
  { day: 3, name: 'bakery', cents: 6_40, budget: 'eatingOut' },
  { day: 4, name: 'fuel', cents: 48_00, budget: 'transport' },
  { day: 5, name: 'groceries', cents: 61_35, budget: 'groceries' },
  { day: 6, name: 'dinnerOut', cents: 34_50, budget: 'eatingOut' },
  { day: 8, name: 'power', cents: 64_00, budget: 'bills' },
  { day: 9, name: 'groceries', cents: 47_80, budget: 'groceries' },
  { day: 10, name: 'internet', cents: 32_00, budget: 'bills' },
  { day: 11, name: 'pharmacy', cents: 12_90 },
  { day: 12, name: 'phone', cents: 18_00, budget: 'bills' },
  { day: 13, name: 'groceries', cents: 58_10, budget: 'groceries' },
  { day: 14, name: 'winterBoots', cents: 89_00 },
  { day: 15, name: 'carInsurance', cents: 46_00, budget: 'bills' },
  { day: 16, name: 'lunchOut', cents: 13_50, budget: 'eatingOut' },
  { day: 17, name: 'groceries', cents: 52_40, budget: 'groceries' },
  { day: 18, name: 'tramPass', cents: 18_00, budget: 'transport' },
  { day: 20, name: 'gym', cents: 29_00, budget: 'bills' },
  { day: 21, name: 'groceries', cents: 63_25, budget: 'groceries' },
  { day: 22, name: 'music', cents: 11_00, budget: 'bills' },
  { day: 23, name: 'fuel', cents: 52_00, budget: 'transport' },
  { day: 24, name: 'films', cents: 14_00, budget: 'bills' },
  { day: 25, name: 'groceries', cents: 49_90, budget: 'groceries' },
  { day: 26, name: 'dinnerOut', cents: 41_00, budget: 'eatingOut' },
  { day: 27, name: 'haircut', cents: 22_00 },
  { day: 28, name: 'groceries', cents: 57_60, budget: 'groceries' },
  { day: 29, name: 'gift', cents: 35_00 },
  { day: 31, name: 'groceries', cents: 42_90, budget: 'groceries' },
]

/** The app's own icon of each (components/CategoryIcon.tsx). */
export const ICON_OF: Readonly<Record<PaidFor, string>> = {
  bakery: 'utensils',
  carInsurance: 'shield',
  dinnerOut: 'utensils',
  films: 'film',
  fuel: 'car',
  gift: 'gift',
  groceries: 'shopping-cart',
  gym: 'dumbbell',
  haircut: 'scissors',
  internet: 'wifi',
  lunchOut: 'utensils',
  music: 'music',
  pharmacy: 'pill',
  phone: 'smartphone',
  power: 'zap',
  rent: 'home',
  tramPass: 'bus',
  winterBoots: 'shoppingbag',
}

const sum = (payments: readonly Payment[]): number =>
  payments.reduce((total, { cents }) => total + cents, 0)

/** What comes back every month, by the day it falls due. */
export const BILLS: readonly Payment[] = PAYMENTS.filter(({ budget }) => budget === 'bills')
export const BILLS_A_MONTH = sum(BILLS)
/** The bill that the example mail is about. */
export const REMINDED = BILLS.find(({ name }) => name === 'internet')!
export const BILLS_A_YEAR = BILLS_A_MONTH * 12

/** Spent from the 1st to the end of `day`. A day half turned counts as the one before it. */
export const spentBy = (day: number): number => sum(PAYMENTS.filter((paid) => paid.day <= day))
export const leftOn = (day: number): number => PAY - spentBy(day)

/** What each of the days still to come has, in whole euros and never rounded up. */
export const leftADay = (day: number): number => Math.floor(leftOn(day) / 100 / (DAYS - day)) * 100

/** The last thing paid on `day`. */
export const paidOn = (day: number): Payment | undefined =>
  PAYMENTS.find((paid) => paid.day === day)
/** The next bill after `day`, which is the one to keep in mind. */
export const nextBill = (day: number): Payment | undefined => BILLS.find((bill) => bill.day > day)

const LIMITS: readonly { key: BudgetKey; cents: number }[] = [
  { key: 'bills', cents: BILLS_A_MONTH },
  { key: 'groceries', cents: 420_00 },
  { key: 'transport', cents: 130_00 },
  { key: 'eatingOut', cents: 120_00 },
]

/** Each budget with what has gone out of it by the end of `day`. */
export const budgetsOn = (day: number) =>
  LIMITS.map(({ key, cents }) => ({
    key,
    limit: cents,
    spent: sum(PAYMENTS.filter((paid) => paid.budget === key && paid.day <= day)),
  }))

/** What was left over, month by month: August to this one. */
export const KEPT: readonly { month: number; cents: number }[] = [
  { month: 8, cents: 310_00 },
  { month: 9, cents: 455_00 },
  { month: 10, cents: 120_00 },
  { month: 11, cents: 540_00 },
  { month: 12, cents: 265_00 },
  { month: 1, cents: leftOn(DAYS) },
]

// ── The car ──────────────────────────────────────────────────────────

export const CAR_PRICE = { least: 5_000, most: 25_000, step: 500, start: 9_000 } as const

/**
 * What a five-year-old petrol car costs a month, by its price, both in euros: with fuel, insurance,
 * service and the value it loses. Car costs works these out from its typical figures
 * (shared/carCosts); the whole model would be a second download for one question, so the answers
 * stand here and month.test.ts holds them to it.
 */
const CAR_A_MONTH: readonly (readonly [price: number, month: number])[] = [
  [5_000, 250],
  [7_000, 277],
  [9_000, 304],
  [12_000, 344],
  [15_000, 385],
  [18_000, 425],
  [21_000, 466],
  [25_000, 519],
]

/** What a car of `price` euros costs a month, in cents, to the whole euro. */
export function carCost(price: number): number {
  const [least] = CAR_A_MONTH
  let below = least!
  for (const above of CAR_A_MONTH) {
    if (price <= above[0]) {
      const along = above[0] === below[0] ? 0 : (price - below[0]) / (above[0] - below[0])
      return Math.round(below[1] + (above[1] - below[1]) * along) * 100
    }
    below = above
  }
  return below[1] * 100
}

export type CarAnswer = 'yes' | 'just' | 'no'

/** The share of the pay, in percent, and what the rule of thumb (15 to 20 %) says to it. */
export function carShare(monthly: number): { percent: number; answer: CarAnswer } {
  const percent = (monthly / PAY) * 100
  return { percent, answer: percent < 15 ? 'yes' : percent <= 20 ? 'just' : 'no' }
}
