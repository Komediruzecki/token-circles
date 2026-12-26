/**
 * Shared formatting, reactive currency, chart scaling, and pure calculation helpers
 * for the Wave-3c redesigned Calculators (Compound Interest, Rent vs. Buy, Emergency Fund).
 */
import { createEffect, createSignal, onCleanup, onMount } from 'solid-js'
import { currencySymbol, formatFixed, formatPercent } from '../../../../shared/i18n/format'
import { formatWholeCurrency, getLocalCurrency } from '../../core/api'
import { useAppState } from '../../core/appStore'
import { usePageActive } from '../../core/pageVisibility'
import { readNumber, writeAmount, writeQuantity } from '../../core/typedNumber'
import { CALCULATORS } from './calculators.messages'
import type { Accessor } from 'solid-js'
import type { NumberKind } from '../../core/typedNumber'
import type * as Models from '../../types/models'

/** A calculator's field as typed, or `fallback` while it is empty or no number. */
export function readField(raw: string, kind: NumberKind, fallback = 0): number {
  return readNumber(raw, kind) ?? fallback
}

/** A number as a calculator's field shows it: an amount to the cent, a rate with its decimals. */
export function writeField(value: number, kind: NumberKind): string {
  return kind === 'amount' ? writeAmount(value) : writeQuantity(value)
}

export function currencyPrefix(currency: string): string {
  const sym = currencySymbol(currency)
  return /^[A-Z]{2,}$/.test(sym) ? `${sym} ` : sym
}

export function wholeMoney(amount: number, currency: string): string {
  return formatWholeCurrency(Math.round(amount), currency)
}

/** Whole money with its sign always written: "+$1,200" or "-$300". "$0" carries no sign. */
export function signedMoney(amount: number, currency: string): string {
  const whole = Math.round(amount)
  if (whole === 0) return wholeMoney(0, currency)
  return whole < 0 ? wholeMoney(whole, currency) : `+${wholeMoney(whole, currency)}`
}

/** "7.0%": always with its decimals. */
export const percentFixed = (value: number, decimals: number): string =>
  formatPercent(Number(value.toFixed(decimals)), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: false,
  })

/** "2.5%", "7%": with the decimals it has. */
export const percentOf = (value: number): string =>
  // A share that rounds to nothing from below is -0, and is read as 0.
  formatPercent(value || 0, { maximumFractionDigits: 20, useGrouping: false })

/** Money in short, without its sign: "€950", "€12k", "€1.25M". */
function shortMoney(abs: number, symbol: string, decimals: number): string {
  if (abs >= 1_000_000)
    return CALCULATORS.millions({ symbol, n: formatFixed(abs / 1_000_000, decimals) })
  if (abs >= 1000) return CALCULATORS.thousands({ symbol, n: Math.round(abs / 1000) })
  return CALCULATORS.ones({ symbol, n: Math.round(abs) })
}

export function compactMoney(amount: number, currency: string): string {
  return `${amount < 0 ? '-' : ''}${shortMoney(Math.abs(amount), currencyPrefix(currency), 2)}`
}

export function tickMoney(amount: number, currency: string): string {
  const sym = currencyPrefix(currency)
  if (amount === 0) return CALCULATORS.ones({ symbol: sym, n: 0 })
  return `${amount < 0 ? '-' : ''}${shortMoney(Math.abs(amount), sym, 1)}`
}

/**
 * Tight nice Y-axis maximum with 4 intervals using an extended step ladder
 * [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10] so plotted series fill 75-90% of vertical space.
 */
export function niceMax(maxVal: number, floor = 1000): { step: number; yMax: number } {
  const target = Math.max(floor, maxVal)
  const rawStep = target / 4
  const exp = Math.pow(10, Math.floor(Math.log10(rawStep)))
  const frac = rawStep / exp
  let niceFrac = 10
  if (frac <= 1) niceFrac = 1
  else if (frac <= 1.25) niceFrac = 1.25
  else if (frac <= 1.5) niceFrac = 1.5
  else if (frac <= 2) niceFrac = 2
  else if (frac <= 2.5) niceFrac = 2.5
  else if (frac <= 3) niceFrac = 3
  else if (frac <= 4) niceFrac = 4
  else if (frac <= 5) niceFrac = 5
  else if (frac <= 6) niceFrac = 6
  else if (frac <= 7.5) niceFrac = 7.5
  const step = niceFrac * exp
  return { step, yMax: step * 4 }
}

export interface SignedAxis {
  yMin: number
  yMax: number
  step: number
  /** Every gridline from yMin to yMax, 0 included. */
  ticks: number[]
}

/**
 * A Y axis that reaches below zero when the data does. With no negative values it is exactly
 * niceMax: 0 to yMax in four steps. With negative values the same step ladder spans the whole
 * range and the axis gains gridlines below 0, so a negative series is drawn where it is instead
 * of resting on the zero line.
 */
export function signedAxis(minVal: number, maxVal: number, floor = 1000): SignedAxis {
  const lo = Number.isFinite(minVal) ? Math.min(0, minVal) : 0
  const hi = Number.isFinite(maxVal) ? Math.max(0, maxVal) : 0
  if (lo >= 0) {
    const { step, yMax } = niceMax(hi, floor)
    return { yMin: 0, yMax, step, ticks: [0, step, step * 2, step * 3, yMax] }
  }
  const { step } = niceMax(hi - lo, floor)
  const yMin = -Math.ceil(-lo / step) * step
  const yMax = Math.max(step, Math.ceil(hi / step) * step)
  const ticks: number[] = []
  for (let v = yMin; v <= yMax + step / 2; v += step) ticks.push(Math.round(v / step) * step)
  return { yMin, yMax, step, ticks }
}

/**
 * Reactive base currency accessor for keep-alive calculator pages.
 * Reads getLocalCurrency() on mount and refreshes whenever the page becomes active, the active
 * profile changes, or this tab shows another currency.
 */
export function useBaseCurrency(
  page: Models.PageName,
  override?: () => Models.Currency | undefined
): Accessor<string> {
  const state = useAppState()
  const isActive = usePageActive(page)
  const [baseCurrency, setBaseCurrency] = createSignal<string>(getLocalCurrency())

  const sync = () => {
    const latest = getLocalCurrency()
    if (latest !== baseCurrency()) setBaseCurrency(latest)
  }

  createEffect(() => {
    const pv = state.profileVersion
    if (pv >= 0 && isActive()) sync()
  })

  // No `storage` listener: a currency shown in another tab is that tab's (core/shownCurrency.ts).
  // The effect above reads getLocalCurrency, so a change in this tab reaches the page.
  onMount(() => {
    sync()
  })

  return () => override?.() || baseCurrency()
}

/**
 * Tracks whether a chart container is narrower than `threshold` px via ResizeObserver,
 * switching SVG charts to a dedicated phone viewBox so labels stay legible.
 */
export function useNarrowContainer(threshold = 460): {
  isNarrow: Accessor<boolean>
  bindRef: (el: HTMLDivElement) => void
} {
  const [isNarrow, setIsNarrow] = createSignal(
    typeof window !== 'undefined' && window.innerWidth < 520
  )
  let observer: ResizeObserver | null = null

  const bindRef = (el: HTMLDivElement) => {
    observer?.disconnect()
    const sync = () => {
      if (el.clientWidth > 0) {
        setIsNarrow(el.clientWidth < threshold)
      }
    }
    sync()
    if (typeof ResizeObserver === 'undefined') return
    observer = new ResizeObserver(sync)
    observer.observe(el)
  }

  onCleanup(() => {
    observer?.disconnect()
  })

  return { isNarrow, bindRef }
}

// ============================================================================
// Pure Math: Rent vs. Buy (wealth at the horizon)
// ============================================================================
//
// Both sides spend the same cash each year. The owner pays the down payment and the ownership
// costs (mortgage, tax, insurance, maintenance, HOA). The renter invests the down payment instead,
// pays rent, and invests the difference between the owner's costs and the rent each year at the
// invest-return rate. When rent costs more than owning, the difference is a withdrawal, and the
// renter's pot can go below zero: that is the renter's shortfall, carried at the same rate.
//
// The verdict compares wealth at the horizon: the renter's pot against the owner's equity (the
// home's value, grown at the appreciation rate, minus the loan still owed). Net cost is the cash
// paid minus that wealth, so the lower net cost is always the higher wealth. Rates may be negative
// (a falling home price, a losing year); results are never clamped at zero.

export interface RentBuyInput {
  rentMonthly: number
  rentIncrease: number
  investReturn: number
  /** Yearly home price change in percent. Optional so settings saved before it existed still load. */
  appreciation?: number
  horizon: number
  homePrice: number
  downPayment: number
  loanTerm: number
  interestRate: number
  propertyTax: number
  insurance: number
  maintenance: number
  hoa: number
}

export interface RentBuyYearRow {
  year: number
  /** Rent paid so far. */
  rentCumulative: number
  /** Ownership costs paid so far (mortgage, tax, insurance, maintenance, HOA), down payment excluded. */
  buyCumulative: number
  /** The renter's invested pot at the end of the year. Negative when renting has cost more. */
  rentInvestmentValue: number
  /** The home's value at the end of the year. */
  homeValue: number
  /** Loan still owed at the end of the year. */
  loanBalance: number
  /** Home value minus loan owed. Negative when the home is worth less than the loan. */
  buyEquity: number
  /** Cash paid minus the renter's pot. */
  rentNetCost: number
  /** Cash paid (down payment included) minus the owner's equity. */
  buyNetCost: number
}

export interface RentBuyResult {
  rows: RentBuyYearRow[]
  /** The year buying moves ahead of renting and stays ahead to the horizon; null when it never does. */
  breakEvenYear: number | null
  monthlyPayment: number
  winner: 'buy' | 'rent'
  /** How far ahead the winner is at the horizon. */
  savings: number
  last: RentBuyYearRow
}

export const DEFAULT_RENT_BUY_INPUT: Required<RentBuyInput> = {
  rentMonthly: 1200,
  rentIncrease: 3,
  investReturn: 7,
  appreciation: 3,
  horizon: 30,
  homePrice: 300000,
  downPayment: 60000,
  loanTerm: 30,
  interestRate: 4,
  propertyTax: 3000,
  insurance: 1200,
  maintenance: 1,
  hoa: 200,
}

const finiteOr = (value: number | undefined, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

/** A yearly rate in percent as a fraction, allowed below zero but never below -100%. */
const rateOf = (value: number | undefined): number =>
  Math.min(100, Math.max(-100, finiteOr(value, 0))) / 100

export function computeRentBuy(input: RentBuyInput): RentBuyResult {
  const rentMonthly = Math.max(0, finiteOr(input.rentMonthly, 0))
  const rentIncrease = rateOf(input.rentIncrease)
  const investReturn = rateOf(input.investReturn)
  const appreciation = rateOf(input.appreciation)
  const homePrice = Math.max(0, finiteOr(input.homePrice, 0))
  const downPayment = Math.max(0, finiteOr(input.downPayment, 0))
  const loanTerm = Math.max(0, Math.round(finiteOr(input.loanTerm, 0)))
  const interestRate = Math.max(0, finiteOr(input.interestRate, 0)) / 100
  const propertyTax = Math.max(0, finiteOr(input.propertyTax, 0))
  const insurance = Math.max(0, finiteOr(input.insurance, 0))
  const maintenancePct = Math.max(0, finiteOr(input.maintenance, 0)) / 100
  const hoa = Math.max(0, finiteOr(input.hoa, 0))
  const years = Math.max(1, Math.min(50, Math.round(finiteOr(input.horizon, 0) || 30)))

  const monthlyRate = interestRate / 12
  const totalMonths = loanTerm * 12
  const loanAmount = Math.max(0, homePrice - downPayment)

  let monthlyPayment = 0
  if (monthlyRate > 0 && totalMonths > 0) {
    monthlyPayment =
      (loanAmount * (monthlyRate * Math.pow(1 + monthlyRate, totalMonths))) /
      (Math.pow(1 + monthlyRate, totalMonths) - 1)
  } else if (totalMonths > 0) {
    monthlyPayment = loanAmount / totalMonths
  }

  let cumulativeRent = 0
  let cumulativeBuy = 0
  let invBalance = downPayment
  let principalBalance = loanAmount
  const rows: RentBuyYearRow[] = []

  for (let year = 1; year <= years; year++) {
    const yearRent = rentMonthly * 12 * Math.pow(1 + rentIncrease, year - 1)
    const yearMaint = homePrice * maintenancePct
    const yearHOA = hoa * 12

    let yearMortgage = 0
    for (let m = 1; m <= 12; m++) {
      if (principalBalance > 0) {
        const interestPmt = principalBalance * monthlyRate
        const principalPmt = Math.min(monthlyPayment - interestPmt, principalBalance)
        principalBalance -= principalPmt
        yearMortgage += monthlyPayment
      }
    }
    // Floating-point dust from the last payment is not a debt.
    if (principalBalance < 1e-6) principalBalance = 0

    const yearBuy = yearMortgage + propertyTax + insurance + yearMaint + yearHOA
    cumulativeRent += yearRent
    cumulativeBuy += yearBuy
    invBalance = invBalance * (1 + investReturn) + (yearBuy - yearRent)

    const homeValue = homePrice * Math.pow(1 + appreciation, year)
    const buyEquity = homeValue - principalBalance
    const cashPaid = downPayment + cumulativeBuy

    rows.push({
      year,
      rentCumulative: cumulativeRent,
      buyCumulative: cumulativeBuy,
      rentInvestmentValue: invBalance,
      homeValue,
      loanBalance: principalBalance,
      buyEquity,
      rentNetCost: cashPaid - invBalance,
      buyNetCost: cashPaid - buyEquity,
    })
  }

  const last = rows[rows.length - 1]!
  const winner: 'buy' | 'rent' = last.buyEquity > last.rentInvestmentValue ? 'buy' : 'rent'

  // Break-even is the year buying moves ahead and stays ahead to the horizon, so a brief early
  // lead that renting later overturns does not count.
  let breakEvenYear: number | null = null
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!
    if (row.buyEquity <= row.rentInvestmentValue) break
    breakEvenYear = row.year
  }
  const savings = Math.abs(last.buyEquity - last.rentInvestmentValue)

  return { rows, breakEvenYear, monthlyPayment, winner, savings, last }
}

// ============================================================================
// Pure Math: Emergency Fund Runway & Funding Trajectory
// ============================================================================

export interface EmergencyPlanInput {
  monthlyExpenses: number
  currentCash: number
  targetMonths: number
  monthlyTopUp: number
}

export interface EmergencyTrajectoryPoint {
  month: number
  balance: number
  runway: number
}

export interface EmergencyTierRow {
  id: 'starter' | 'standard' | 'conservative'
  months: number
  required: number
  current: number
  coveragePct: number
  complete: boolean
  isTarget: boolean
}

export interface EmergencyPlanResult {
  runwayMonths: number
  targetAmount: number
  gap: number
  monthsToTarget: number | null
  horizonMonths: number
  trajectory: EmergencyTrajectoryPoint[]
  tiers: EmergencyTierRow[]
}

export function computeEmergencyPlan(input: EmergencyPlanInput): EmergencyPlanResult {
  const spend = Math.max(0, input.monthlyExpenses || 0)
  // Savings can be overdrawn. A negative balance stays negative: it shortens the runway below
  // zero and widens the gap, instead of reading as an empty account.
  const cash = Number.isFinite(input.currentCash) ? input.currentCash : 0
  const targetMonths = Math.max(1, Math.round(input.targetMonths || 6))
  const topUp = Math.max(0, input.monthlyTopUp || 0)

  const runwayMonths = spend > 0 ? cash / spend : 0
  const targetAmount = spend * targetMonths
  const gap = Math.max(0, targetAmount - cash)
  const monthsToTarget =
    spend <= 0 ? null : gap === 0 ? 0 : topUp > 0 ? Math.ceil(gap / topUp) : null

  const horizonMonths = Math.min(
    36,
    Math.max(12, monthsToTarget !== null ? Math.ceil((monthsToTarget + 3) / 6) * 6 : 18)
  )

  const trajectory: EmergencyTrajectoryPoint[] = []
  for (let m = 0; m <= horizonMonths; m++) {
    const balance = cash + topUp * m
    trajectory.push({
      month: m,
      balance,
      runway: spend > 0 ? balance / spend : 0,
    })
  }

  const levels = [
    { id: 'starter', months: 3 },
    { id: 'standard', months: 6 },
    { id: 'conservative', months: 12 },
  ] as const
  const tiers: EmergencyTierRow[] = levels.map((tier) => {
    const required = spend * tier.months
    // A fill width: an overdrawn balance fills none of the bar; `current` keeps the real figure.
    const coveragePct =
      required > 0 ? Math.max(0, Math.min(100, Math.round((cash / required) * 100))) : 0
    const complete = required > 0 && cash >= required
    return {
      id: tier.id,
      months: tier.months,
      required,
      current: Math.min(cash, required),
      coveragePct,
      complete,
      isTarget: tier.months === targetMonths,
    }
  })

  return {
    runwayMonths,
    targetAmount,
    gap,
    monthsToTarget,
    horizonMonths,
    trajectory,
    tiers,
  }
}
