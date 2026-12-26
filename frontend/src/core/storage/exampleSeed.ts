/**
 * What the three example profiles hold, worked out without IndexedDB: seedDemoProfiles (idb.ts)
 * writes the plan this answers. Every date counts from the day the seed runs, so the data reads
 * as current on any day: salary reaches the named income this year, budgets cover this month and
 * the two before it, bills fall due at their next occurrence, and nothing is dated after today.
 *
 * Each account opens with a balance on the day before the first of the month twelve months back
 * (an opening anchor, as the v17 upgrade writes one), and its balance is that plus every row after
 * it. The opening is worked back from the balance the account should show today, so Mid reads
 * like a 5,500 a month household and not like 25 years of salary nobody spent.
 *
 * Rows name their account by key and their category by name; the writer turns both into ids.
 */

import { CATEGORY_COLORS } from '../../../../shared/categoryColors'
import { amortize, roundToCent } from '../../../../shared/loanSchedule'
import { forgiveDescription } from '../../../../shared/peopleForgive'
import { isoDate } from '../../utils/period'

export type ExampleTier = 'low' | 'mid' | 'high'

export type AccountKey = 'checking' | 'savings' | 'investment' | 'pension' | 'home' | 'rental'

export interface PlannedAccount {
  key: AccountKey
  name: string
  type: 'giro' | 'savings' | 'ib' | 'property'
  /** The balance today: the opening plus every row after it. */
  balance: number
  /** The opening anchor's balance, kept as the account's starting balance. */
  starting_balance: number
  starting_date: string
  notes: string
  drift_check: 0 | 1
  drift_tolerance: null
}

export interface PlannedAnchor {
  account: AccountKey
  as_of_date: string
  balance: number
  source: 'migrated' | 'you'
  note: string
  drift_at_save: number | null
  rows_at_save: number | null
  rows_from: string | null
  accepted_at: string | null
}

export interface PlannedTransaction {
  description: string
  amount: number
  type: 'income' | 'expense' | 'transfer'
  /** The category's name, or null: a transfer between the profile's own accounts, or UNFILED. */
  category: string | null
  date: string
  /** Null for a forgive row, which moves no account. */
  account: AccountKey | null
  transferAccount?: AccountKey
  beneficiary: string
  payor: string
  notes: string
  /** A loan row with a person: the person's key (PlannedPerson.key). */
  person?: string
  loanRole?: 'lent' | 'borrowed' | 'repaid'
  /** A forgive row: the key of the person whose loan it closes. */
  forgivesPerson?: string
  /** One half of a transfer between two example profiles, as the local router writes one. */
  household?: { group: string; role: 'borrowed' | 'reimbursement' }
  /** The installment it paid. The seed links it to its loan, unless it is the loan's bill's. */
  installment?: PlannedInstallment
}

/** An installment a planned row paid: the loan's name and the due date on its plan. */
export interface PlannedInstallment {
  loan: string
  due: string
}

/** A person on the People page. */
export interface PlannedPerson {
  key: string
  name: string
  note: string
  /** The example profile the person is, for a household member. */
  linkedTier: ExampleTier | null
}

/** The loan categories People rows and household transfers are filed in, one per direction. */
export const LOAN_CATEGORIES = {
  expense: 'Loans',
  income: 'Borrowed',
} as const

/**
 * The colours somebody has picked in an example, by category, as a profile in use has some; its other
 * categories are in the app's one ink (shared/categoryColors.ts).
 */
export const EXAMPLE_CATEGORY_COLORS: Readonly<Record<string, string | undefined>> = {
  Transportation: CATEGORY_COLORS.find(({ name }) => name === 'Blue')!.color,
  Subscriptions: CATEGORY_COLORS.find(({ name }) => name === 'Violet')!.color,
}

export interface PlannedBill {
  name: string
  /** Who its payment row is paid to. */
  payee: string
  amount: number
  category: string
  frequency: 'monthly' | 'yearly'
  notes: string
  type: 'bill' | 'subscription'
  due_date: string
  last_paid_date: string
  /** The name of the loan it pays. */
  loan?: string
}

export interface PlannedBudget {
  category: string
  amount: number
  start_date: string
}

export interface PlannedGoal {
  name: string
  target_amount: number
  current_amount: number
  deadline: string | null
  notes: string
  monthly_contribution: number
  tracking_start_date: string
}

/** A goal as a tier lists it: its pace, and how many months ago it started being tracked. */
interface GoalSpec {
  name: string
  target_amount: number
  current_amount: number
  notes: string
  monthly_contribution: number
  trackedMonths: number
  /** A dated goal: the month and day it is due, next year. */
  dueNextYear?: string
}

export interface PlannedLoan {
  name: string
  principal: number
  interest_rate: number
  start_date: string
  term_months: number
  /** The property it paid for (migration 0075): it counts with it in net worth. */
  property?: AccountKey
}

/**
 * A home or a rental flat (account type `property`): its worth on the loan's first payment and one
 * later value, a balance check on its day. Round invented figures a little above what was borrowed.
 */
export interface PropertySpec {
  key: AccountKey
  name: string
  worth: number
  on: string
  later: { date: string; worth: number }
}

export interface PlannedHolding {
  ticker: string
  name: string
  shares: number
  purchase_price: number
  purchase_date: string
}

export interface ExamplePlan {
  tier: ExampleTier
  name: string
  accounts: PlannedAccount[]
  anchors: PlannedAnchor[]
  transactions: PlannedTransaction[]
  bills: PlannedBill[]
  budgets: PlannedBudget[]
  goals: PlannedGoal[]
  loans: PlannedLoan[]
  holdings: PlannedHolding[]
  people: PlannedPerson[]
  /** The Retirement page's plan, stored under `retirement_settings:<profileId>`. */
  retirement: RetirementPlan
  /** The emergency fund plan: the monthly spending it covers. */
  monthlyExpenses: number
  /** The texts it has filed before, as Auto-categorize remembers them. */
  learned: Array<{ pattern: string; category: string }>
}

/**
 * What the Retirement page saves for a profile: the person's birth month, what they put away each
 * month, and the lifestyles it projects. Everything else it derives from the profile's rows.
 */
export interface RetirementPlan {
  birthMonth: string
  monthlyContribution: number
  lifestyles: Array<{ id: string; label: string; monthlySpendToday: number }>
}

/** A pseudo-random but deterministic whole number from `min` to `max`, from a seed. */
export function pseudoRand(seed: number, min: number, max: number): number {
  const x = Math.sin(seed) * 10000
  const r = x - Math.floor(x)
  return Math.round(min + r * (max - min))
}

/**
 * How one of the example years spends through its months, as shares of the usual: two or three
 * quiet months, in places of that year's own, at 55 to 70% of the usual, and the rest at 100 to
 * 103%, scaled so the year averages 1 and spends what it did. Every year had been the same twelve
 * months give or take 15% per category, so its print was too, and Every print showed 26 seals
 * that looked alike (3 Nov test run): petals 85 to 100% long, 4.4 share points apart from one
 * year to the next. Shaped, the short petals move from year to year, 14.4 points apart, and no
 * month of Mid or High spends more than it earned. `rand` is the seed's own.
 */
export function demoYearShape(
  year: number,
  rand: (seed: number, min: number, max: number) => number
): number[] {
  const quiet = new Set<number>()
  const count = 2 + rand(year * 31 + 5, 0, 1)
  for (let i = 0; quiet.size < count && i < 40; i++) quiet.add(rand(year * 97 + i * 13 + 1, 0, 11))
  const raw = Array.from({ length: 12 }, (_, m) =>
    quiet.has(m)
      ? 0.55 + rand(year * 53 + m * 7 + 3, 0, 15) / 100
      : 1 + rand(year * 53 + m * 7 + 3, 0, 3) / 100
  )
  const mean = raw.reduce((sum, r) => sum + r, 0) / raw.length
  return raw.map((r) => r / mean)
}

// Extra subscriptions per income tier, on top of each tier's base bills (low already has a
// phone plan; mid Netflix/Spotify/internet; high Netflix/Spotify/Google One/internet).
// Names deliberately match subscriptionBrands keywords so the Bills → Subscriptions view
// shows real brand icons. Low = lean, Mid = typical household, High = subscription-heavy.
export const DEMO_SUBSCRIPTIONS: Record<
  ExampleTier,
  { name: string; amount: number; dueDay: number; notes: string; frequency?: string }[]
> = {
  low: [
    { name: 'Netflix', amount: 7.99, dueDay: 14, notes: 'Basic with ads' },
    { name: 'Spotify', amount: 5.99, dueDay: 21, notes: 'Student plan' },
  ],
  mid: [
    { name: 'YouTube Premium', amount: 12.99, dueDay: 8, notes: 'Ad-free and background play' },
    { name: 'Disney+', amount: 9.99, dueDay: 16, notes: 'Standard plan' },
    { name: 'iCloud+', amount: 2.99, dueDay: 22, notes: '200GB storage' },
    { name: 'Amazon Prime', amount: 8.99, dueDay: 27, notes: 'Monthly membership' },
  ],
  high: [
    { name: 'YouTube Premium', amount: 12.99, dueDay: 8, notes: 'Ad-free and background play' },
    { name: 'Disney+', amount: 13.99, dueDay: 16, notes: 'Premium, no ads' },
    { name: 'HBO Max', amount: 16.99, dueDay: 3, notes: '4K plan' },
    // Monthly (not the annual plan): the Subscriptions summary shows every amount as
    // "/mo" and does not normalize yearly plans — an annual price would read misleading.
    { name: 'Amazon Prime', amount: 8.99, dueDay: 11, notes: 'Prime membership' },
    { name: 'iCloud+', amount: 9.99, dueDay: 22, notes: '2TB family storage' },
    { name: 'Xbox Game Pass', amount: 14.99, dueDay: 6, notes: 'Ultimate tier' },
    { name: 'GitHub Copilot', amount: 10, dueDay: 9, notes: 'Pro plan' },
    { name: 'Dropbox', amount: 11.99, dueDay: 24, notes: 'Plus 2TB' },
    { name: 'Discord Nitro', amount: 9.99, dueDay: 19, notes: 'Monthly plan' },
  ],
}

/**
 * Who each bill is paid to, all invented. A subscription is paid to its brand, and the rent or
 * mortgage bill is named for its landlord or bank, so each keeps its name. The subscription scan
 * knows a payment is tracked by its bill's name: a rent bill named "Rent Payment" beside rows paid
 * to the landlord would be offered as a new regular payment.
 */
const BILL_PAYEES: Record<string, string> = {
  'Electricity Bill': 'Voltara Energy',
  'Natural Gas': 'Gasmora Supply',
  'Internet Service': 'Fibrenta Internet',
  'Mobile plan': 'Tellora Mobile',
  'Car Insurance': 'Ardena Motor Insurance',
  'Health Insurance': 'Medisfera Health',
  'Contents insurance': 'Kuterra Home Insurance',
  'Home insurance': 'Kuterra Home Insurance',
  'Car registration': 'Vehicle Registration Office',
  'Car Loan': 'Fernway Car Finance',
}

function payeeOf(bill: { name: string }): string {
  return BILL_PAYEES[bill.name] ?? bill.name
}

/**
 * How a card statement writes each subscription's charge, as the import reads it. A brand bill gets
 * one charge a month for the last 24 months, on its due day.
 */
const BANK_TEXT: Record<string, string> = {
  Netflix: 'NETFLIX.COM AMSTERDAM',
  Spotify: 'Spotify P2C4E8B1A',
  'iCloud+': 'APPLE.COM/BILL ICLOUD',
  'Disney+': 'DISNEYPLUS',
  'Amazon Prime': 'AMAZON PRIME*2K8',
  'YouTube Premium': 'YOUTUBEPREMIUM GOOGLE',
  'Google One': 'GOOGLE *Google One',
  'HBO Max': 'HBOMAX.COM',
  'Xbox Game Pass': 'XBOX GAME PASS ULTIMATE',
  'GitHub Copilot': 'GITHUB COPILOT PRO',
  Dropbox: 'DROPBOX*PLUS 2TB',
  'Discord Nitro': 'DISCORD* NITRO',
}
const CHARGE_MONTHS = 24

/** A plan a profile pays for with no bill yet: what the subscription scan finds. */
interface ScanFind {
  payee: string
  text: string
  amount: number
  category: string
  day: number
  /** Monthly charges, this month's (if its day has come) counted. */
  months?: number
  /** A yearly plan: how many months ago it was last charged, charged a year before that too. */
  yearlyMonthsAgo?: number
}

/**
 * Each tier's untracked plans, all names invented apart from the brands. The gym, the swim school
 * and the tennis club carry no brand name, so the scan finds them as regular payments.
 */
const SCAN_FINDS: Record<ExampleTier, ScanFind[]> = {
  low: [
    {
      payee: 'Nintendo',
      text: 'NINTENDO *ONLINE',
      amount: 3.99,
      category: 'Subscriptions',
      day: 12,
      months: 10,
    },
    {
      payee: 'IRONLEAF GYM ZAGREB',
      text: 'IRONLEAF GYM ZAGREB',
      amount: 24.9,
      category: 'Entertainment',
      day: 3,
      months: 18,
    },
  ],
  mid: [
    {
      payee: 'Audible',
      text: 'AUDIBLE*M3K9',
      amount: 9.95,
      category: 'Subscriptions',
      day: 18,
      months: 9,
    },
    {
      payee: 'Microsoft',
      text: 'MICROSOFT*365 FAMILY',
      amount: 99.99,
      category: 'Subscriptions',
      day: 7,
      yearlyMonthsAgo: 5,
    },
    {
      payee: 'Little Otters Swim School',
      text: 'LITTLE OTTERS SWIM SCHOOL',
      amount: 38,
      category: 'Education',
      day: 4,
      months: 14,
    },
  ],
  high: [
    {
      payee: 'Adobe',
      text: 'ADOBE *CREATIVE CLOUD',
      amount: 59.99,
      category: 'Subscriptions',
      day: 13,
      months: 20,
    },
    {
      payee: 'OpenAI',
      text: 'OPENAI *CHATGPT SUBSCR',
      amount: 22,
      category: 'Subscriptions',
      day: 25,
      months: 11,
    },
    {
      payee: 'Pinewood Tennis Club',
      text: 'PINEWOOD TENNIS CLUB',
      amount: 45,
      category: 'Entertainment',
      day: 2,
      months: 16,
    },
  ],
}

/** Mid's Netflix went up from 13.99 six months ago: the scan reads the price it is now. */
const PRICE_BEFORE: Partial<
  Record<ExampleTier, Record<string, { amount: number; months: number }>>
> = {
  mid: { Netflix: { amount: 13.99, months: 6 } },
}

/** The card charges of `monthsBack` months before this one: tracked brands, then the finds. */
function subscriptionCharges(
  tier: ExampleTier,
  bills: PlannedBill[],
  monthsBack: number,
  lastDay: number
): Array<{ category: string; description: string; amount: number; day: number; payee: string }> {
  const out: Array<{
    category: string
    description: string
    amount: number
    day: number
    payee: string
  }> = []
  if (monthsBack >= CHARGE_MONTHS) return out
  for (const bill of bills) {
    const text = BANK_TEXT[bill.name]
    if (!text || bill.frequency !== 'monthly') continue
    const day = Number(bill.due_date.slice(8, 10))
    if (day > lastDay) continue
    const before = PRICE_BEFORE[tier]?.[bill.name]
    const amount = before && monthsBack >= before.months ? before.amount : bill.amount
    out.push({ category: bill.category, description: text, amount, day, payee: bill.payee })
  }
  for (const find of SCAN_FINDS[tier]) {
    if (find.day > lastDay) continue
    const charged =
      find.months !== undefined
        ? monthsBack < find.months
        : monthsBack === find.yearlyMonthsAgo || monthsBack === find.yearlyMonthsAgo! + 12
    if (!charged) continue
    out.push({
      category: find.category,
      description: find.text,
      amount: find.amount,
      day: find.day,
      payee: find.payee,
    })
  }
  return out
}

/** Mid's monthly pass: the same price every month. */
const PASS = 40

/** The share of a month's getting around that is fuel. */
const FUEL_SHARE = 0.26

/** A month whose getting around costs this much, beside the car's loan, had the car at the garage. */
const GARAGE_FROM = 530

/**
 * Mid has a car, so for as far back as the charges go a month's Transportation is told apart: the
 * pass, the fuel, and train tickets or, in a dear month, the garage. They fall on the day of the row
 * they stand in for and add up to it to the cent, so no total, budget or balance moves. Car Costs
 * reads them (shared/carCosts/entries.ts).
 */
function gettingAround<T extends { category: string; description: string; amount: number }>(
  row: T
): Array<T & { payee?: string }> {
  if (row.category !== 'Transportation' || 'payee' in row || row.amount <= PASS) return [row]
  const fuel = cents((row.amount - PASS) * FUEL_SHARE)
  const rest = cents(row.amount - PASS - fuel)
  const garage = row.amount >= GARAGE_FROM
  return [
    { ...row, description: 'Monthly pass', payee: 'Lanternway Transit', amount: PASS },
    { ...row, description: 'Fuel', payee: 'Tidemark Petrol', amount: fuel },
    {
      ...row,
      description: garage ? 'Service and repairs' : 'Train tickets',
      payee: garage ? 'Alderbrook Auto Service' : 'Windrose Rail',
      amount: rest,
    },
  ]
}

/**
 * Card payments of Mid's this month that nobody has filed yet, every name invented, so that
 * Auto-categorize has something to show. Two of them Mid has filed before (`category`), so it
 * suggests that; the third is picked by hand.
 */
const UNFILED: Array<{ text: string; amount: number; daysBefore: number; category?: string }> = [
  { text: 'LINDENHOF PHARMACY 12', amount: 8.4, daysBefore: 0, category: 'Healthcare' },
  { text: 'ARGENTA CINEMA', amount: 11.5, daysBefore: 2, category: 'Entertainment' },
  { text: 'KIOSK 0381', amount: 4.2, daysBefore: 5 },
]

interface Spent {
  category: string | null
  description: string
  amount: number
  day: number
  payee?: string
  installment?: PlannedInstallment
}

/**
 * They fall on Shopping's day and the days before, and come out of what the month spends there and, in
 * a month whose subscriptions leave next to nothing of that, on the other flexible categories: no
 * total moves.
 */
function notFiledYet(
  spending: Array<{ category: string; description: string; amount: number; day: number }>,
  lastDay: number
): Spent[] {
  const last = spending.find((row) => row.category === 'Shopping')?.day ?? lastDay
  takeFrom(spending, 'Shopping', cents(UNFILED.reduce((sum, { amount }) => sum + amount, 0)))
  return UNFILED.map(({ text, amount, daysBefore }) => ({
    category: null,
    description: text,
    payee: text,
    amount,
    day: Math.max(1, last - daysBefore),
  }))
}

/** A loan as a tier lists it: its terms, and how the ledger writes its installments. */
interface LoanSpec extends PlannedLoan {
  payee: string
  description: string
  category: string
}

/** A recurring bill as a tier lists it: its day of the month, or its date for a yearly one. */
interface BillSpec {
  name: string
  amount: number
  category: string
  notes: string
  type?: 'subscription'
  dueDay: number
  /** A yearly bill: how many days from the seed's day it next falls due. */
  yearlyInDays?: number
  /** The loan it pays, by name: its amount and day are the loan's installment. */
  loan?: string
}

interface AccountSpec {
  key: AccountKey
  name: string
  type: 'giro' | 'savings' | 'ib'
  /** The balance the account shows today, before rounding the opening to whole euros. */
  today: number
  notes: string
}

interface TierSpec {
  tier: ExampleTier
  name: string
  /** The monthly salary this year. */
  income: number
  /** The share of the salary the profile spends in a usual month. */
  spendFraction: number
  /**
   * Whether the profile's years spend to a shape of their own (demoYearShape). Low spends 95% of
   * what it earns, so a month heavier than usual would spend more than came in; its months
   * already differ in what they keep, which its prints' bands show.
   */
  shaped: boolean
  /** What the rent's row says. */
  housingDescription: string
  /** Who was paid the rent before a loan paid for the home, for a tier whose housing bill is one. */
  landlord?: string
  insuranceDescription: string
  accounts: AccountSpec[]
  bills: BillSpec[]
  goals: GoalSpec[]
  loans: LoanSpec[]
  holdings: PlannedHolding[]
  /** Homes and flats the profile owns; none for the tiers that rent. */
  properties?: PropertySpec[]
  retirement: RetirementPlan
}

const TIERS: TierSpec[] = [
  {
    tier: 'low',
    name: 'Example Low Income',
    income: 2500,
    spendFraction: 0.95,
    shaped: false,
    housingDescription: 'Monthly rent',
    // Low has no car: its insurance is health cover, and its flat's contents insurance is a
    // yearly bill.
    insuranceDescription: 'Health insurance',
    accounts: [
      { key: 'checking', name: 'Checking Account', type: 'giro', today: 640, notes: '' },
      { key: 'savings', name: 'Savings Account', type: 'savings', today: 2850, notes: '' },
    ],
    bills: [
      {
        name: 'Lindgrove Lettings',
        amount: 875,
        dueDay: 1,
        notes: 'Monthly rent',
        category: 'Housing',
      },
      {
        name: 'Electricity Bill',
        amount: 90,
        dueDay: 15,
        notes: 'Monthly electricity',
        category: 'Utilities',
      },
      {
        name: 'Mobile plan',
        amount: 35,
        dueDay: 5,
        notes: 'Mobile phone',
        category: 'Subscriptions',
        type: 'subscription',
      },
      {
        name: 'Contents insurance',
        amount: 85,
        dueDay: 0,
        yearlyInDays: 9,
        notes: 'Flat contents, yearly',
        category: 'Insurance',
      },
    ],
    goals: [
      {
        name: 'Emergency Fund',
        target_amount: 3000,
        current_amount: 500,
        notes: 'Get started',
        monthly_contribution: 50,
        trackedMonths: 10,
      },
    ],
    loans: [],
    retirement: {
      birthMonth: '1998-04',
      monthlyContribution: 100,
      lifestyles: [{ id: 'city', label: 'Stay in the city', monthlySpendToday: 2200 }],
    },
    holdings: [],
  },
  {
    tier: 'mid',
    name: 'Example Mid Income',
    income: 5500,
    spendFraction: 0.82,
    shaped: true,
    housingDescription: 'Monthly rent',
    insuranceDescription: 'Car insurance',
    accounts: [
      { key: 'checking', name: 'Checking Account', type: 'giro', today: 2380, notes: '' },
      { key: 'savings', name: 'Savings Account', type: 'savings', today: 19400, notes: '' },
      { key: 'investment', name: 'Investment Account', type: 'ib', today: 24000, notes: '' },
    ],
    bills: [
      {
        name: 'Kestrel Lane Rentals',
        amount: 1650,
        dueDay: 1,
        notes: 'Monthly rent',
        category: 'Housing',
      },
      {
        name: 'Electricity Bill',
        amount: 130,
        dueDay: 15,
        notes: 'Monthly electricity',
        category: 'Utilities',
      },
      {
        name: 'Internet Service',
        amount: 60,
        dueDay: 5,
        notes: 'Home internet',
        category: 'Subscriptions',
        type: 'subscription',
      },
      {
        name: 'Car Insurance',
        amount: 120,
        dueDay: 10,
        notes: 'Auto coverage',
        category: 'Insurance',
      },
      {
        name: 'Netflix',
        amount: 15.99,
        dueDay: 14,
        notes: 'Standard plan',
        category: 'Subscriptions',
        type: 'subscription',
      },
      {
        name: 'Spotify',
        amount: 11.99,
        dueDay: 20,
        notes: 'Individual plan',
        category: 'Subscriptions',
        type: 'subscription',
      },
      {
        name: 'Car registration',
        amount: 310,
        dueDay: 0,
        yearlyInDays: 11,
        notes: 'Registration and road tax, yearly',
        category: 'Transportation',
      },
      {
        name: 'Car Loan',
        amount: 338.86,
        dueDay: 1,
        notes: 'Until July 2027',
        category: 'Transportation',
        loan: 'Car Loan',
      },
    ],
    goals: [
      {
        name: 'Emergency Fund',
        target_amount: 10000,
        current_amount: 4000,
        notes: 'Safety net',
        monthly_contribution: 400,
        trackedMonths: 10,
      },
    ],
    loans: [
      {
        name: 'Car Loan',
        principal: 18000,
        interest_rate: 4.9,
        start_date: '2022-08-01',
        term_months: 60,
        payee: 'Fernway Car Finance',
        description: 'Car loan',
        category: 'Transportation',
      },
    ],
    retirement: {
      birthMonth: '1989-09',
      monthlyContribution: 600,
      lifestyles: [{ id: 'city', label: 'Stay in the city', monthlySpendToday: 3800 }],
    },
    holdings: [
      {
        ticker: 'VWCE.DE',
        shares: 25,
        purchase_price: 95,
        name: 'Vanguard FTSE All-World',
        purchase_date: '2022-06-15',
      },
      {
        ticker: 'AAPL',
        shares: 15,
        purchase_price: 175,
        name: 'Apple Inc.',
        purchase_date: '2022-06-15',
      },
    ],
  },
  {
    tier: 'high',
    name: 'Example High Income',
    income: 12000,
    spendFraction: 0.72,
    shaped: true,
    // It rented until it bought its home in March 2021.
    housingDescription: 'Monthly rent',
    landlord: 'Fairhollow Lettings',
    insuranceDescription: 'Health and car insurance',
    accounts: [
      { key: 'checking', name: 'Checking Account', type: 'giro', today: 5200, notes: '' },
      { key: 'savings', name: 'Savings Account', type: 'savings', today: 58000, notes: '' },
      { key: 'investment', name: 'Investment Account', type: 'ib', today: 150000, notes: '' },
      {
        key: 'pension',
        name: 'Pension fund',
        type: 'ib',
        today: 180000,
        notes: 'Voluntary pension savings',
      },
    ],
    bills: [
      {
        name: 'Harbourline Bank',
        amount: 1449.9,
        dueDay: 1,
        notes: 'Monthly mortgage',
        category: 'Housing',
        loan: 'Home Mortgage',
      },
      {
        name: 'Electricity Bill',
        amount: 180,
        dueDay: 15,
        notes: 'Monthly electricity',
        category: 'Utilities',
      },
      {
        name: 'Natural Gas',
        amount: 95,
        dueDay: 20,
        notes: 'Monthly gas',
        category: 'Utilities',
      },
      {
        name: 'Internet Service',
        amount: 80,
        dueDay: 5,
        notes: 'Fiber internet',
        category: 'Subscriptions',
        type: 'subscription',
      },
      {
        name: 'Health Insurance',
        amount: 420,
        dueDay: 1,
        notes: 'Health coverage',
        category: 'Insurance',
      },
      {
        name: 'Car Insurance',
        amount: 180,
        dueDay: 10,
        notes: 'Auto coverage',
        category: 'Insurance',
      },
      {
        name: 'Netflix',
        amount: 15.99,
        dueDay: 12,
        notes: 'Premium plan',
        category: 'Subscriptions',
        type: 'subscription',
      },
      {
        name: 'Spotify',
        amount: 11.99,
        dueDay: 18,
        notes: 'Family plan',
        category: 'Subscriptions',
        type: 'subscription',
      },
      {
        name: 'Google One',
        amount: 9.99,
        dueDay: 25,
        notes: '2TB cloud storage',
        category: 'Subscriptions',
        type: 'subscription',
      },
      {
        name: 'Home insurance',
        amount: 640,
        dueDay: 0,
        yearlyInDays: 6,
        notes: 'Building and contents, yearly',
        category: 'Insurance',
      },
    ],
    goals: [
      {
        name: 'Emergency Fund',
        target_amount: 30000,
        current_amount: 18000,
        notes: '6 months expenses',
        monthly_contribution: 1000,
        trackedMonths: 18,
      },
      {
        name: 'Vacation',
        target_amount: 5000,
        current_amount: 2500,
        notes: 'Summer trip',
        monthly_contribution: 400,
        trackedMonths: 6,
        dueNextYear: '06-30',
      },
    ],
    loans: [
      {
        name: 'Home Mortgage',
        principal: 250000,
        interest_rate: 3.5,
        start_date: '2021-03-01',
        term_months: 240,
        property: 'home',
        payee: 'Harbourline Bank',
        description: 'Mortgage payment',
        category: 'Housing',
      },
      {
        name: 'Investment Property Loan',
        principal: 200000,
        interest_rate: 4.2,
        start_date: '2023-06-01',
        term_months: 240,
        property: 'rental',
        payee: 'Westmarsh Savings Bank',
        description: 'Loan for the rental flat',
        category: 'Housing',
      },
      {
        name: 'Luxury Car Lease',
        principal: 55000,
        interest_rate: 3.9,
        start_date: '2024-01-15',
        term_months: 48,
        payee: 'Orvanta Leasing',
        description: 'Car lease',
        category: 'Transportation',
      },
    ],
    // The home and the flat the High profile's loans paid for.
    properties: [
      {
        key: 'home',
        name: 'Home',
        worth: 270000,
        on: '2021-03-01',
        later: { date: '2025-06-30', worth: 290000 },
      },
      {
        key: 'rental',
        name: 'Rental flat',
        worth: 210000,
        on: '2023-06-01',
        later: { date: '2025-06-30', worth: 220000 },
      },
    ],
    retirement: {
      birthMonth: '1981-02',
      monthlyContribution: 2000,
      lifestyles: [
        { id: 'city', label: 'Stay in the city', monthlySpendToday: 6500 },
        { id: 'sea', label: 'Retire by the sea', monthlySpendToday: 4800 },
      ],
    },
    holdings: [
      {
        ticker: 'AAPL',
        shares: 50,
        purchase_price: 175,
        name: 'Apple Inc.',
        purchase_date: '2022-06-15',
      },
      {
        ticker: 'MSFT',
        shares: 30,
        purchase_price: 380,
        name: 'Microsoft Corp.',
        purchase_date: '2022-06-15',
      },
      {
        ticker: 'VWCE.DE',
        shares: 80,
        purchase_price: 95,
        name: 'Vanguard FTSE All-World',
        purchase_date: '2022-06-15',
      },
      {
        ticker: 'AMZN',
        shares: 20,
        purchase_price: 185,
        name: 'Amazon.com Inc.',
        purchase_date: '2022-06-15',
      },
    ],
  },
]

/** The example profiles' names, in the order the seed adds them. */
/**
 * The seed's version. Raise it whenever a change here changes what the example profiles hold: a
 * browser seeded by an earlier version, or by one from before the version was recorded, is offered
 * "Refresh example data" in the example data strip.
 */
export const EXAMPLE_SEED_VERSION = 6

export const EXAMPLE_TIER_NAMES: readonly string[] = TIERS.map((t) => t.name)

// Monthly expense templates — fractions of total monthly spending. The order is part of each
// row's seed: changing it changes every amount.
const MONTHLY_EXPENSES = [
  { name: 'Housing', description: 'Monthly rent', pct: 0.37 },
  { name: 'Groceries', description: 'Grocery shopping', pct: 0.21 },
  { name: 'Transportation', description: 'Transport pass', pct: 0.11 },
  { name: 'Utilities', description: 'Electric and water bill', pct: 0.08 },
  { name: 'Eating out', description: 'Dining out', pct: 0.07 },
  { name: 'Shopping', description: 'Clothes and supplies', pct: 0.06 },
  { name: 'Insurance', description: 'Insurance', pct: 0.05 },
  { name: 'Subscriptions', description: 'Streaming services', pct: 0.05 },
]

/**
 * What a category's row is called once a bill paid this month has been taken out of it: the
 * electricity bill is its own row, so the rest of Utilities is not "Electric and water" again.
 */
const REMAINDER: Record<string, string> = {
  Utilities: 'Water and heating',
  Insurance: 'Other insurance',
}

/** Where a bill's payment is taken from when its own category's row is too small for it. */
const FLEXIBLE = ['Shopping', 'Eating out', 'Groceries', 'Transportation']

/** The budgeted categories. */
const BUDGETED = [
  'Housing',
  'Groceries',
  'Transportation',
  'Eating out',
  'Shopping',
  'Subscriptions',
]

/** The first year of example history. */
export const EXAMPLE_START_YEAR = 2000

/** The salary grows 3% a year, reaching the named income this year. */
const SALARY_GROWTH = 1.03

/** The share of what a month keeps that the monthly savings transfer moves to Savings. */
const SAVINGS_SHARE = 0.9

const pad = (n: number) => String(n).padStart(2, '0')

/** A local calendar date as YYYY-MM-DD (utils/period.ts isoDate). */
export const localDay = isoDate

function daysIn(year: number, month0: number): number {
  return new Date(year, month0 + 1, 0).getDate()
}

/** `day` in the month `offset` months from (year, month0), on its last day when it is shorter. */
function dayInMonth(year: number, month0: number, offset: number, day: number): string {
  const first = new Date(year, month0 + offset, 1)
  const y = first.getFullYear()
  const m = first.getMonth()
  return `${y}-${pad(m + 1)}-${pad(Math.min(day, daysIn(y, m)))}`
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

const cents = (n: number) => Math.round(n * 100) / 100

/** A tier's loan as the Loans page stores it. */
function loanTerms(loan: LoanSpec): PlannedLoan {
  const { name, principal, interest_rate, start_date, term_months, property } = loan
  return {
    name,
    principal,
    interest_rate,
    start_date,
    term_months,
    ...(property ? { property } : {}),
  }
}

/** One installment of a loan: what the ledger writes on its due date. */
interface DueInstallment extends PlannedInstallment {
  amount: number
  description: string
  payee: string
  category: string
}

/** The installments of a tier's loans due by `today`, by month, as the app's schedule has them. */
function installmentsByMonth(spec: TierSpec, today: string): Map<string, DueInstallment[]> {
  const months = new Map<string, DueInstallment[]>()
  for (const loan of spec.loans) {
    const { name, payee, description, category } = loan
    for (const { date, payment } of amortize(loan)) {
      if (date > today) break
      const month = date.slice(0, 7)
      const amount = roundToCent(payment)
      const row = { loan: name, due: date, amount, description, payee, category }
      months.set(month, [...(months.get(month) ?? []), row])
    }
  }
  return months
}

/**
 * The month's rows before bills are taken out of them, as the seed has always drawn them.
 * `installments` is what the month pays on loans beside its housing.
 */
function monthSpending(
  spec: TierSpec,
  year: number,
  month0: number,
  monthlyIncome: number,
  housingAmount: number,
  installments: number,
  shape: number[] | null,
  lastDay: number,
  isThisMonth: boolean
): Array<{ category: string; description: string; amount: number; day: number }> {
  const total = Math.round(monthlyIncome * spec.spendFraction * (shape ? shape[month0] : 1))
  const rows = MONTHLY_EXPENSES.map((ex, index) => {
    const seed = year * 100 + month0 + index * 1000
    const drawn = pseudoRand(seed, 2, 28)
    // This month goes no further than today: a day still ahead moves to one already past, spread
    // over them rather than all on today.
    const day = isThisMonth
      ? drawn <= lastDay
        ? drawn
        : lastDay <= 2
          ? lastDay
          : 2 + ((drawn - 2) % (lastDay - 1))
      : Math.min(drawn, lastDay)
    const amount = Math.round(total * ex.pct * (0.85 + pseudoRand(seed + 1, 0, 30) / 100))
    return { category: ex.name, description: ex.description, amount, day }
  })
  // Housing is the rent or mortgage bill: the same amount every month, on its due day, and a loan
  // is paid as its plan says. The other categories take up the difference, so the month spends
  // what it always did and its print keeps its shape.
  const before = rows.reduce((sum, r) => sum + r.amount, 0)
  const housing = rows[0]
  const others = before - housing.amount
  const othersAfter = before - housingAmount - installments
  housing.amount = housingAmount
  housing.day = 1
  housing.description = spec.housingDescription
  // A shaped profile never spends more in a month than came in: a heavy month that would is
  // held to 98% of the salary. Up to 2025 no month needed it (demoPrintsDiffer); November 2026
  // did, by 25 for Mid.
  const cap = spec.shaped ? Math.floor(monthlyIncome * 0.98) : Infinity
  const othersTarget = Math.max(0, Math.min(othersAfter, cap - housingAmount - installments))
  if (others > 0) {
    for (const row of rows.slice(1)) row.amount = Math.round((row.amount * othersTarget) / others)
  }
  const insurance = rows.find((r) => r.category === 'Insurance')
  if (insurance) insurance.description = spec.insuranceDescription
  return rows.filter((r) => r.amount > 0)
}

/** Bills first due on their date this month, paid up for the one just passed. */
function planBills(spec: TierSpec, today: Date): PlannedBill[] {
  const year = today.getFullYear()
  const month0 = today.getMonth()
  const todayDay = today.getDate()
  const tierSubscriptions: BillSpec[] = DEMO_SUBSCRIPTIONS[spec.tier].map((s) => ({
    name: s.name,
    amount: s.amount,
    dueDay: s.dueDay,
    notes: s.notes,
    category: 'Subscriptions',
    type: 'subscription',
  }))
  // A repaid loan's bill is over.
  const repaid = (loan: string | undefined) =>
    spec.loans.some(
      (l) => l.name === loan && amortize(l).at(-1)!.date < dayInMonth(year, month0, 0, 1)
    )
  const open = [...spec.bills, ...tierSubscriptions].filter((bill) => !repaid(bill.loan))
  return open.map((bill) => {
    if (bill.yearlyInDays !== undefined) {
      const due = addDays(today, bill.yearlyInDays)
      const lastPaid = new Date(due.getFullYear() - 1, due.getMonth(), due.getDate())
      return {
        name: bill.name,
        payee: payeeOf(bill),
        amount: bill.amount,
        category: bill.category,
        frequency: 'yearly',
        notes: bill.notes,
        type: bill.type ?? 'bill',
        due_date: localDay(due),
        last_paid_date: localDay(lastPaid),
      }
    }
    const paidThisMonth = bill.dueDay <= todayDay
    return {
      name: bill.name,
      payee: payeeOf(bill),
      amount: bill.amount,
      category: bill.category,
      frequency: 'monthly',
      notes: bill.notes,
      type: bill.type ?? 'bill',
      ...(bill.loan ? { loan: bill.loan } : {}),
      // Its first due date is its date this month, passed or not, as a bill set up a while ago
      // reads. A paid bill's next date was saved here, which made this month's date one from
      // before the bill began: the calendar drew none of them, the charge that paid it was never
      // linked, and Bills read "2 scheduled · 0 paid" beside eight bills paid.
      due_date: dayInMonth(year, month0, 0, bill.dueDay),
      last_paid_date: dayInMonth(year, month0, paidThisMonth ? 0 : -1, bill.dueDay),
    }
  })
}

/**
 * Take `amount` out of the month's rows: from its own category's row first, then the flexible
 * categories in turn, so the month spends what it did. A row taken down to nothing goes.
 */
function takeFrom(
  rows: Array<{ category: string; description: string; amount: number }>,
  category: string,
  amount: number
): void {
  let left = amount
  for (const name of [category, ...FLEXIBLE]) {
    const row = rows.find((r) => r.category === name && !('payee' in r))
    if (!row || left <= 0) continue
    const taken = Math.min(row.amount, left)
    row.amount = cents(row.amount - taken)
    left = cents(left - taken)
    if (name === category && REMAINDER[name]) row.description = REMAINDER[name]
  }
}

function roundUpTo(n: number, step: number): number {
  return Math.ceil(n / step) * step
}

function roundDownTo(n: number, step: number): number {
  return Math.floor(n / step) * step
}

/**
 * One budget per budgeted category for this month and the two before it, the same amount each
 * month. Each covers the most its category spent in those months, with room to spare, except
 * Eating out, which this month has gone a little over, and Groceries, which is close to its
 * limit, so the over-budget advice and the alerts have something to say.
 */
function planBudgets(rows: PlannedTransaction[], today: Date): PlannedBudget[] {
  const year = today.getFullYear()
  const month0 = today.getMonth()
  const months = [-2, -1, 0].map((offset) => dayInMonth(year, month0, offset, 1).slice(0, 7))
  const spent = (category: string, month: string) =>
    rows
      .filter((r) => r.type === 'expense' && r.category === category && r.date.startsWith(month))
      .reduce((sum, r) => sum + r.amount, 0)
  const thisMonth = months[2]
  const budgets: PlannedBudget[] = []
  for (const category of BUDGETED) {
    let amount: number
    if (category === 'Housing') amount = cents(spent(category, thisMonth))
    else if (category === 'Eating out') amount = roundDownTo(spent(category, thisMonth) * 0.94, 10)
    else if (category === 'Groceries') amount = roundUpTo(spent(category, thisMonth) / 0.93, 10)
    else amount = roundUpTo(Math.max(...months.map((m) => spent(category, m))) * 1.12, 10)
    if (amount <= 0) continue
    for (const month of months) budgets.push({ category, amount, start_date: `${month}-01` })
  }
  return budgets
}

/** The day each account's opening anchor sits on: the day before the month twelve months back. */
export function openingDay(today: Date): string {
  return localDay(new Date(today.getFullYear(), today.getMonth() - 12, 0))
}

/** How a planned row moves each account it touches. */
function effectsOf(row: PlannedTransaction): Array<{ account: AccountKey; delta: number }> {
  if (row.account === null) return []
  if (row.type === 'transfer' && row.transferAccount) {
    return [
      { account: row.account, delta: -row.amount },
      { account: row.transferAccount, delta: row.amount },
    ]
  }
  if (row.type === 'income') return [{ account: row.account, delta: row.amount }]
  if (row.type === 'expense') return [{ account: row.account, delta: -row.amount }]
  return []
}

/**
 * Each account opens with the balance that brings it to what it should show today, worked back
 * from every row after the opening, in whole euros. Checking never dips below a small cushion on
 * the way.
 */
function planAccounts(
  spec: TierSpec,
  rows: PlannedTransaction[],
  opening: string
): { accounts: PlannedAccount[]; anchors: PlannedAnchor[] } {
  const accounts: PlannedAccount[] = []
  const anchors: PlannedAnchor[] = []
  const after = [...rows].filter((r) => r.date > opening).sort((a, b) => (a.date < b.date ? -1 : 1))
  for (const acct of spec.accounts) {
    let running = 0
    let lowest = 0
    for (const row of after) {
      for (const effect of effectsOf(row)) {
        if (effect.account !== acct.key) continue
        running += effect.delta
        lowest = Math.min(lowest, running)
      }
    }
    const cushion = acct.type === 'giro' ? 150 : 0
    const start = Math.round(Math.max(acct.today - running, cushion - lowest))
    accounts.push({
      key: acct.key,
      name: acct.name,
      type: acct.type,
      balance: cents(start + running),
      starting_balance: start,
      starting_date: opening,
      notes: acct.notes,
      drift_check: acct.type === 'ib' ? 0 : 1,
      drift_tolerance: null,
    })
    anchors.push({
      account: acct.key,
      as_of_date: opening,
      balance: start,
      source: 'migrated',
      note: '',
      drift_at_save: null,
      rows_at_save: null,
      rows_from: null,
      accepted_at: null,
    })
  }
  return { accounts, anchors }
}

/**
 * Each property: an account worth its later value today, opened at its first worth on its day
 * (the migrated opening), and the later value as a check of the person's own (source `you`). No
 * row moves it, and its drift check is off: a value is not a bank balance to add up to.
 */
function planProperties(
  properties: readonly PropertySpec[],
  accounts: PlannedAccount[],
  anchors: PlannedAnchor[]
): void {
  for (const home of properties) {
    accounts.push({
      key: home.key,
      name: home.name,
      type: 'property',
      balance: home.later.worth,
      starting_balance: home.worth,
      starting_date: home.on,
      notes: '',
      drift_check: 0,
      drift_tolerance: null,
    })
    const anchor = (as_of_date: string, balance: number, source: 'migrated' | 'you') => ({
      account: home.key,
      as_of_date,
      balance,
      source,
      note: '',
      drift_at_save: null,
      rows_at_save: null,
      rows_from: null,
      accepted_at: null,
    })
    anchors.push(
      anchor(home.on, home.worth, 'migrated'),
      anchor(home.later.date, home.later.worth, 'you')
    )
  }
}

/** A balance check on Checking: its day, and how far the bank's balance was from the rows. */
interface CheckSpec {
  date: string
  drift: number
  note: string
  accepted: boolean
}

/**
 * The balance checks each tier has made on Checking, after the opening twelve months back:
 * - Low checked at the end of last month and it matched, so that period counts as checked.
 * - Mid did the same, then checked three days ago and the bank had 23.60 less than the rows
 *   (cash at the market, not entered yet): that check waits under Balance checks.
 * - High's check at the end of last month was 6.10 short, a card fee nobody entered, and High
 *   accepted the difference.
 * In the first three days of a month the end-of-month checks move a month back, so Mid's waiting
 * check still comes after its counted one.
 */
function checksOf(tier: ExampleTier, today: Date): CheckSpec[] {
  const back = today.getDate() <= 3 ? 1 : 0
  const monthEnd = localDay(new Date(today.getFullYear(), today.getMonth() - back, 0))
  if (tier === 'low') return [{ date: monthEnd, drift: 0, note: '', accepted: false }]
  if (tier === 'mid') {
    return [
      { date: monthEnd, drift: 0, note: '', accepted: false },
      { date: localDay(addDays(today, -3)), drift: -23.6, note: '', accepted: false },
    ]
  }
  return [{ date: monthEnd, drift: -6.1, note: 'Card fee nobody entered', accepted: true }]
}

/**
 * Writes each check as the Balance checks page saves one: the balance the bank showed, the drift
 * from the rows since the anchor before it, and how many rows that period counted. Checking's
 * balance is then the last check plus the rows after it.
 */
function planChecks(
  tier: ExampleTier,
  accounts: PlannedAccount[],
  anchors: PlannedAnchor[],
  rows: PlannedTransaction[],
  today: Date
): void {
  const account = accounts.find((a) => a.key === 'checking')!
  const opening = anchors.find((a) => a.account === 'checking')!
  const effects = rows
    .flatMap((row) => effectsOf(row).map((e) => ({ ...e, date: row.date })))
    .filter((e) => e.account === 'checking')
  const sumBetween = (from: string, to: string) => {
    const inside = effects.filter((e) => e.date > from && e.date <= to)
    return { delta: inside.reduce((sum, e) => sum + e.delta, 0), count: inside.length }
  }
  let previous = opening
  for (const check of checksOf(tier, today)) {
    const period = sumBetween(previous.as_of_date, check.date)
    const computed = cents(previous.balance + period.delta)
    const anchor: PlannedAnchor = {
      account: 'checking',
      as_of_date: check.date,
      balance: cents(computed + check.drift),
      source: 'you',
      note: check.note,
      drift_at_save: check.drift,
      rows_at_save: period.count,
      rows_from: previous.as_of_date,
      accepted_at: check.accepted
        ? `${localDay(addDays(new Date(`${check.date}T12:00:00`), 1))}T18:00:00.000Z`
        : null,
    }
    anchors.push(anchor)
    previous = anchor
  }
  const last = anchors.filter((a) => a.account === 'checking').at(-1)!
  account.balance = cents(last.balance + sumBetween(last.as_of_date, '9999-12-31').delta)
}

/**
 * What one profile's own plan does not draw month by month: the People page's rows and the
 * household's transfers. `spending` counts as spending and is taken out of its month's rows, so
 * the month spends what it did (a forgive row); `ledger` is money lent, borrowed and paid back,
 * which moves Checking and stays out of income and spending.
 */
interface ProfileExtras {
  people: PlannedPerson[]
  spending: PlannedTransaction[]
  ledger: PlannedTransaction[]
}

const NO_EXTRAS: ProfileExtras = { people: [], spending: [], ledger: [] }

/** One example profile's plan, on `today` (the person's local date). */
export function planExampleProfile(
  spec: TierSpec,
  today: Date,
  extras: ProfileExtras = NO_EXTRAS
): ExamplePlan {
  const endYear = today.getFullYear()
  const endMonth = today.getMonth()
  const todayDay = today.getDate()
  const opening = openingDay(today)
  const housingBill = spec.bills.find((b) => b.category === 'Housing')!
  const bills = planBills(spec, today)
  const installments = installmentsByMonth(spec, localDay(today))
  const transactions: PlannedTransaction[] = []

  for (let year = EXAMPLE_START_YEAR; year <= endYear; year++) {
    const lastMonth = year === endYear ? endMonth : 11
    const shape = spec.shaped ? demoYearShape(year, pseudoRand) : null
    const growth = Math.pow(SALARY_GROWTH, year - endYear)
    const monthlyIncome = Math.round(spec.income * growth)
    const rent = Math.round(housingBill.amount * growth)
    for (let month0 = 0; month0 <= lastMonth; month0++) {
      const monthStr = `${year}-${pad(month0 + 1)}`
      const due = installments.get(monthStr) ?? []
      // The home's loan is the month's housing from its first installment on, and rent before it.
      const mortgage = due.find((row) => row.loan === housingBill.loan)
      const loans = due.filter((row) => row !== mortgage)
      const isThisMonth = year === endYear && month0 === endMonth
      // This month's rows go no further than today.
      const lastDay = isThisMonth ? todayDay : daysIn(year, month0) - 1

      transactions.push({
        description: 'Monthly Salary',
        amount: monthlyIncome,
        type: 'income',
        category: 'Salary',
        date: `${monthStr}-01`,
        account: 'checking',
        beneficiary: '',
        payor: 'Employer',
        notes: '',
      })

      const spending: Array<{
        category: string
        description: string
        amount: number
        day: number
        /** A bill's or an installment's payment: who it is paid to. */
        payee?: string
        installment?: PlannedInstallment
      }> = monthSpending(
        spec,
        year,
        month0,
        monthlyIncome,
        mortgage?.amount ?? rent,
        loans.reduce((sum, row) => sum + row.amount, 0),
        shape,
        lastDay,
        isThisMonth
      )
      // The rent or mortgage is the housing bill's payment, every month.
      const housingRow = spending.find((r) => r.category === 'Housing')
      if (housingRow) {
        housingRow.payee = mortgage?.payee ?? spec.landlord ?? payeeOf(housingBill)
        if (mortgage) {
          housingRow.description = mortgage.description
          housingRow.installment = { loan: mortgage.loan, due: mortgage.due }
        }
      }
      for (const { loan, due: dueDate, ...paid } of loans) {
        const day = Number(dueDate.slice(8, 10))
        spending.push({ ...paid, day, installment: { loan, due: dueDate } })
      }

      // This month's bills that fell due by today were paid on their day, out of what their
      // category spends this month.
      if (isThisMonth) {
        for (const bill of bills) {
          // Housing's bill and a loan's are paid above, every month.
          if (bill.category === 'Housing' || bill.loan || bill.frequency !== 'monthly') continue
          if (BANK_TEXT[bill.name]) continue
          if (!bill.last_paid_date.startsWith(monthStr)) {
            // The bill is still to come, so its category's row is what the category spends on the
            // rest: named "Car insurance", it asked to be the Car Insurance bill's payment.
            const rest = spending.find((r) => r.category === bill.category && !('payee' in r))
            if (rest && REMAINDER[bill.category]) rest.description = REMAINDER[bill.category]
            continue
          }
          takeFrom(spending, bill.category, bill.amount)
          spending.push({
            category: bill.category,
            description: bill.name,
            amount: bill.amount,
            day: Number(bill.last_paid_date.slice(8, 10)),
            payee: bill.payee,
          })
        }
      }

      // The last 24 months pay each subscription by card, out of the month's Subscriptions share;
      // what that share has left goes to Shopping, so the month spends what it did. On the first
      // days of a month no subscription is due yet, and all of its share goes there.
      const monthsBack = (endYear - year) * 12 + (endMonth - month0)
      const charges = subscriptionCharges(spec.tier, bills, monthsBack, lastDay)
      if (monthsBack < CHARGE_MONTHS) {
        for (const charge of charges) takeFrom(spending, 'Subscriptions', charge.amount)
        spending.push(...charges)
        const share = spending.find((r) => r.category === 'Subscriptions' && !('payee' in r))
        const shopping = spending.find((r) => r.category === 'Shopping' && !('payee' in r))
        if (share && shopping) {
          shopping.amount = cents(shopping.amount + share.amount)
          share.amount = 0
        }
      }

      // Spending planned elsewhere this month (a forgive row) is taken out of the month's rows.
      const planned = extras.spending.filter((r) => r.date.startsWith(monthStr))
      for (const row of planned) takeFrom(spending, row.category ?? '', row.amount)

      let spent = planned.reduce((sum, r) => sum + r.amount, 0)
      transactions.push(...planned)
      const drives = spec.tier === 'mid' && monthsBack < CHARGE_MONTHS
      const unfiled = drives && isThisMonth ? notFiledYet(spending, lastDay) : []
      const toldApart: Spent[] = drives ? spending.flatMap(gettingAround) : spending
      for (const row of [...toldApart, ...unfiled]) {
        if (row.amount <= 0) continue
        spent += row.amount
        transactions.push({
          description: row.description,
          amount: cents(row.amount),
          type: 'expense',
          category: row.category,
          date: `${monthStr}-${pad(row.day)}`,
          account: 'checking',
          beneficiary: row.payee ?? row.category ?? '',
          payor: '',
          notes: '',
          ...(row.installment ? { installment: row.installment } : {}),
        })
      }

      // From the opening on, most of what each month keeps moves to Savings on the 2nd.
      const savingsDate = `${monthStr}-02`
      const saved = roundDownTo((monthlyIncome - spent) * SAVINGS_SHARE, 10)
      if (savingsDate > opening && saved > 0 && (!isThisMonth || todayDay >= 2)) {
        transactions.push({
          description: 'Monthly savings',
          amount: saved,
          type: 'transfer',
          category: null,
          date: savingsDate,
          account: 'checking',
          transferAccount: 'savings',
          beneficiary: '',
          payor: '',
          notes: '',
        })
      }
    }
  }

  transactions.push(...extras.ledger)
  const { accounts, anchors } = planAccounts(spec, transactions, opening)
  planChecks(spec.tier, accounts, anchors, transactions, today)
  planProperties(spec.properties ?? [], accounts, anchors)
  return {
    tier: spec.tier,
    name: spec.name,
    accounts,
    anchors,
    transactions,
    bills,
    budgets: planBudgets(transactions, today),
    goals: spec.goals.map((goal) => ({
      name: goal.name,
      target_amount: goal.target_amount,
      current_amount: goal.current_amount,
      deadline: goal.dueNextYear ? `${endYear + 1}-${goal.dueNextYear}` : null,
      notes: goal.notes,
      monthly_contribution: goal.monthly_contribution,
      tracking_start_date: localDay(new Date(endYear, endMonth - goal.trackedMonths, 1)),
    })),
    retirement: spec.retirement,
    loans: spec.loans.map(loanTerms),
    holdings: spec.holdings,
    people: extras.people,
    monthlyExpenses: Math.round(spec.income * spec.spendFraction),
    learned: UNFILED.flatMap(({ text, category }) =>
      category && transactions.some((row) => row.description === text)
        ? [{ pattern: text, category }]
        : []
    ),
  }
}

/** A loan row on Checking: money out is an expense, money in income, each in its loan category. */
function loanRow(
  date: string,
  type: 'expense' | 'income',
  amount: number,
  description: string,
  person: PlannedPerson,
  loanRole: 'lent' | 'borrowed' | 'repaid'
): PlannedTransaction {
  return {
    description,
    amount,
    type,
    category: LOAN_CATEGORIES[type],
    date,
    account: 'checking',
    beneficiary: type === 'expense' ? person.name : '',
    payor: type === 'income' ? person.name : '',
    notes: '',
    person: person.key,
    loanRole,
  }
}

/**
 * Who owes whom on each profile, all invented: each person's rows months back from `today`.
 * Low owes Marta 50 and is square with Dino; Ivo owes Mid 400, and Mid forgave Petra the last
 * 30; Nika owes High 1,000 and Tomas 800.
 */
function planPeople(today: Date): Record<ExampleTier, ProfileExtras> {
  const y = today.getFullYear()
  const m0 = today.getMonth()
  const ago = (months: number, day: number) => dayInMonth(y, m0, -months, day)
  const person = (key: string, name: string, note: string): PlannedPerson => ({
    key,
    name,
    note,
    linkedTier: null,
  })
  const range = (from: number, to: number) =>
    Array.from({ length: from - to + 1 }, (_, i) => from - i)

  const marta = person('marta', 'Marta', 'My cousin. Covered the deposit on the flat.')
  const dino = person('dino', 'Dino', 'Concert tickets for both of us.')
  const ivo = person('ivo', 'Ivo', 'Car repair before his new job.')
  const petra = person('petra', 'Petra', 'Split the cabin booking for the lake weekend.')
  const sibling: PlannedPerson = {
    key: 'sibling',
    name: 'Example Low Income',
    note: 'My younger sibling, on a profile of their own.',
    linkedTier: 'low',
  }
  const nika = person('nika', 'Nika', 'Stock for her pottery studio. Paying back monthly.')
  const tomas = person('tomas', 'Tomas', 'His half of the villa in Hvar.')

  return {
    low: {
      people: [marta, dino],
      spending: [],
      ledger: [
        loanRow(ago(7, 3), 'income', 300, 'Deposit help from Marta', marta, 'borrowed'),
        ...range(6, 2).map((n) =>
          loanRow(ago(n, 3), 'expense', 50, 'Paid Marta back', marta, 'repaid')
        ),
        loanRow(ago(2, 6), 'expense', 45, "Concert tickets, Dino's half", dino, 'lent'),
        loanRow(ago(2, 27), 'income', 45, 'Dino paid back', dino, 'repaid'),
      ],
    },
    mid: {
      people: [ivo, petra, sibling],
      spending: [
        {
          description: forgiveDescription(petra.name),
          amount: 30,
          type: 'expense',
          category: 'Entertainment',
          date: ago(2, 10),
          account: null,
          beneficiary: '',
          payor: '',
          notes: '',
          forgivesPerson: petra.key,
        },
      ],
      ledger: [
        loanRow(ago(8, 9), 'expense', 1200, 'Car repair loan to Ivo', ivo, 'lent'),
        ...range(7, 4).map((n) =>
          loanRow(ago(n, 9), 'income', 200, 'Ivo paid back', ivo, 'repaid')
        ),
        loanRow(ago(4, 20), 'expense', 90, "Cabin booking, Petra's share", petra, 'lent'),
        loanRow(ago(3, 3), 'income', 60, 'Petra paid back', petra, 'repaid'),
      ],
    },
    high: {
      people: [nika, tomas],
      spending: [],
      ledger: [
        loanRow(ago(10, 15), 'expense', 5000, 'Pottery studio loan to Nika', nika, 'lent'),
        ...range(9, 2).map((n) =>
          loanRow(ago(n, 15), 'income', 500, 'Nika paid back', nika, 'repaid')
        ),
        loanRow(ago(3, 22), 'expense', 1200, "Villa in Hvar, Tomas's half", tomas, 'lent'),
        loanRow(ago(1, 22), 'income', 400, 'Tomas paid back', tomas, 'repaid'),
      ],
    },
  }
}

/**
 * One transfer between two example profiles, as the local router writes one
 * (POST /transfers/cross-profile): an expense half on the sender's Checking and an income half on
 * the receiver's, each in its loan category, sharing a group.
 */
function householdTransfer(
  group: string,
  role: 'borrowed' | 'reimbursement',
  date: string,
  amount: number,
  description: string,
  from: { tier: ExampleTier; name: string },
  to: { tier: ExampleTier; name: string }
): Array<{ tier: ExampleTier; row: PlannedTransaction }> {
  const half = (type: 'expense' | 'income'): PlannedTransaction => ({
    description,
    amount,
    type,
    category: LOAN_CATEGORIES[type],
    date,
    account: 'checking',
    beneficiary: to.name,
    payor: from.name,
    notes: '',
    household: { group, role },
  })
  return [
    { tier: from.tier, row: half('expense') },
    { tier: to.tier, row: half('income') },
  ]
}

/**
 * Low and Mid are one household: Mid lent Low 600 toward a new laptop four months ago, and Low
 * has paid back 150 a month for three months, so 150 is still open. In the joined view the two
 * halves of each transfer cancel.
 */
function planHousehold(today: Date): Array<{ tier: ExampleTier; row: PlannedTransaction }> {
  const y = today.getFullYear()
  const m0 = today.getMonth()
  const low = { tier: 'low' as const, name: 'Example Low Income' }
  const mid = { tier: 'mid' as const, name: 'Example Mid Income' }
  return [
    ...householdTransfer(
      'laptop',
      'borrowed',
      dayInMonth(y, m0, -4, 12),
      600,
      'Toward a new laptop',
      mid,
      low
    ),
    ...[3, 2, 1].flatMap((n) =>
      householdTransfer(
        `laptop-back-${n}`,
        'reimbursement',
        dayInMonth(y, m0, -n, 12),
        150,
        'Laptop, paying back',
        low,
        mid
      )
    ),
  ]
}

/** The three example profiles' plans, Low, Mid and High, on `today`. */
export function planExampleProfiles(today: Date = new Date()): ExamplePlan[] {
  const extras = planPeople(today)
  for (const { tier, row } of planHousehold(today)) extras[tier].ledger.push(row)
  return TIERS.map((spec) => planExampleProfile(spec, today, extras[spec.tier]))
}
