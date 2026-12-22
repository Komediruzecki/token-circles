/**
 * Net worth's parts on the Dashboard (shared/netWorth.ts): the line under the figure's change, the
 * loans the Dashboard asks about, and the lists behind the figure.
 */
import { isHousingLoanName } from '../../../../shared/netWorth'
import { formatCurrency, formatWholeCurrency, getLocalCurrency } from '../../core/api'
import { ADD_HOME_HASH } from '../netWorthHome'
import type { CalcTrace, TraceBreakdownItem } from '../../components/TraceDrawer'
import type * as Models from '../../types/models'

/** The parts as /api/dashboard answers them. */
export type DashboardNetWorth = NonNullable<Models.DashboardMetrics['netWorth']>

/** A minus as the app writes one before an amount. */
const MINUS = '\u2212'

const whole = (amount: number) => formatWholeCurrency(Math.round(amount), getLocalCurrency())
const exact = (amount: number) => formatCurrency(amount, getLocalCurrency())

/** The line under net worth's change, and whether a press on it asks about the loans again. */
export interface NetWorthLine {
  text: string
  /** The pieces `text` joins: each is kept whole, and a long line breaks only between them. */
  pieces: string[]
  asks: boolean
}

/**
 * "Property €230,000 · Loans −€172,343", "Loans of €172,343 not counted", or null when there is
 * nothing to say: no property, no counted loan and nothing left out. What is left out is always
 * said, never dropped.
 */
export function netWorthLine(parts: DashboardNetWorth | null | undefined): NetWorthLine | null {
  if (!parts) return null
  const pieces: string[] = []
  if (parts.property > 0) pieces.push(`Property ${whole(parts.property)}`)
  if (parts.loans > 0) pieces.push(`Loans ${MINUS}${whole(parts.loans)}`)
  if (parts.leftOut > 0) {
    // "Loans of" unless a "Loans" piece already stands before it.
    pieces.push(
      parts.loans > 0
        ? `${whole(parts.leftOut)} not counted`
        : `Loans of ${whole(parts.leftOut)} not counted`
    )
  }
  if (pieces.length === 0) return null
  return { text: pieces.join(' \u00b7 '), pieces, asks: parts.unanswered.length > 0 }
}

/** An amount owed, as the card and the lists write it: "−€170,010". */
export function owedText(amount: number, cents = false): string {
  const text = cents ? exact(amount) : whole(amount)
  // Nothing owed is "€0.00", never "−€0.00".
  return /[1-9]/.test(text) ? `${MINUS}${text}` : text
}

/** Whether the figure holds more than money: a property, or a loan that counts. */
export function holdsMoreThanMoney(parts: DashboardNetWorth | null | undefined): boolean {
  return Boolean(parts && (parts.property > 0 || parts.loans > 0))
}

export const NET_WORTH_TITLE = 'Net worth'

export interface NetWorthTraceInput {
  total: number
  worth: Models.NetWorthResponse
  /** Each row's name, with its profile's when the rows span profiles. */
  nameOf: (row: { name: string; profile_id?: number }) => string
  /** The picked profiles shared Totals only: in the sums, never as rows. */
  totalsOnlyNames: readonly string[]
  /**
   * Whether the person may add a home for this loan: its profile is the active one and they may
   * change it. Only then does the Property part offer "Add your home's value".
   */
  mayAddHomeFor: (line: Models.NetWorthLoanLine) => boolean
}

const round = (amount: number) => Math.round(amount * 100) / 100

/**
 * The lists behind the figure: "Money + property - loans" and its total, then money, property and
 * loans, each with its sum. A property its counted loans name says how much of it is the person's.
 * A Totals only profile's part of each sum is one row of its own, so every list adds up.
 */
export function netWorthGroupsTrace(input: NetWorthTraceInput): CalcTrace {
  const { worth } = input
  const money = worth.money ?? 0
  const property = worth.property ?? 0
  const loans = worth.loans ?? 0
  const accounts = worth.accounts ?? []
  const propertyIds = new Set((worth.propertyLines ?? []).map((line) => line.id))
  const moneyRows = accounts
    .filter((account) => account.type !== 'property' && !propertyIds.has(account.id))
    .sort((a, b) => (b.balance || 0) - (a.balance || 0))
  const hidden =
    input.totalsOnlyNames.length > 0 ? `${input.totalsOnlyNames.join(', ')} · Totals only` : null

  const moneyItems: TraceBreakdownItem[] = moneyRows.map((account) => ({
    label: input.nameOf(account),
    value: exact(account.balance || 0),
    filter: { period: 'all', accountId: account.id },
  }))
  const listedMoney = moneyRows.reduce((sum, account) => sum + (account.balance || 0), 0)
  if (hidden && Math.abs(round(money - listedMoney)) >= 0.01) {
    moneyItems.push({ label: hidden, value: exact(round(money - listedMoney)) })
  }

  const propertyLines = (worth.propertyLines ?? []).filter((line) => line.counts)
  const propertyItems: TraceBreakdownItem[] = propertyLines.map((line) => ({
    label: line.name,
    value: exact(line.value),
    ...(line.yours !== null ? { detail: `${exact(line.yours)} of it yours` } : {}),
  }))
  const listedProperty = propertyLines.reduce((sum, line) => sum + line.value, 0)
  if (hidden && Math.abs(round(property - listedProperty)) >= 0.01) {
    propertyItems.push({ label: hidden, value: exact(round(property - listedProperty)) })
  }
  // A housing loan counts with no home tied to it: the part asks for the home's value.
  const homeless = (worth.loanLines ?? []).filter(
    (line) =>
      line.status === 'counted' &&
      line.owed > 0 &&
      line.property_account_id === null &&
      isHousingLoanName(line.name)
  )
  if (worth.asksForHome && homeless.some((line) => input.mayAddHomeFor(line))) {
    propertyItems.push({ label: "Add your home's value", value: '', href: ADD_HOME_HASH })
  }

  const loanLines = (worth.loanLines ?? []).filter(
    (line) => line.status === 'counted' && line.owed > 0
  )
  const loanItems: TraceBreakdownItem[] = loanLines.map((line) => ({
    label: line.name,
    value: owedText(line.owed, true),
  }))
  const listedLoans = loanLines.reduce((sum, line) => sum + line.owed, 0)
  if (hidden && Math.abs(round(loans - listedLoans)) >= 0.01) {
    loanItems.push({ label: hidden, value: owedText(round(loans - listedLoans), true) })
  }

  const leftOut = worth.leftOut ?? 0
  // A part with nothing in it and nothing to its sum is left out: no heading over an empty list,
  // and the formula names only the parts that are there, with the minus the amounts carry.
  const groups = [
    { title: 'Money', total: exact(money), items: moneyItems, testId: 'money' },
    { title: 'Property', total: exact(property), items: propertyItems, testId: 'property' },
    { title: 'Loans', total: owedText(loans, true), items: loanItems, testId: 'loans' },
  ].filter((group) => group.testId === 'money' || group.items.length > 0)
  const named = (id: string) => groups.some((group) => group.testId === id)
  const formula = [
    'Money',
    ...(named('property') ? ['+ property'] : []),
    ...(named('loans') ? [`${MINUS} loans`] : []),
  ].join(' ')
  return {
    title: NET_WORTH_TITLE,
    subtitle: 'What you have and what you owe, today',
    formula: `${formula}\n= ${exact(input.total)}`,
    inputs: [],
    groups,
    ...(leftOut > 0 ? { note: `Loans of ${exact(leftOut)} not counted.` } : {}),
  }
}
