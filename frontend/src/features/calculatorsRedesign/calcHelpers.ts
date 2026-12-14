/**
 * Shared formatting, reactive currency, chart scaling, and pure calculation helpers
 * for the Wave-3c redesigned Calculators (Compound Interest, Rent vs. Buy, Emergency Fund).
 */
import { createEffect, createSignal, onCleanup, onMount } from 'solid-js'
import { formatWholeCurrency, getLocalCurrency } from '../../core/api'
import { useAppState } from '../../core/appStore'
import { currencySymbol } from '../../core/currencies'
import { usePageActive } from '../../core/pageVisibility'
import type { Accessor } from 'solid-js'
import type * as Models from '../../types/models'

export function parseLocaleNumber(raw: string, fallback = 0): number {
  const cleaned = raw.trim().replace(',', '.')
  if (!cleaned) return fallback
  const parsed = Number.parseFloat(cleaned)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function currencyPrefix(currency: string): string {
  const sym = currencySymbol(currency, 'en-US')
  return /^[A-Z]{2,}$/.test(sym) ? `${sym} ` : sym
}

export function wholeMoney(amount: number, currency: string): string {
  return formatWholeCurrency(Math.round(amount), currency)
}

export function compactMoney(amount: number, currency: string): string {
  const sym = currencyPrefix(currency)
  const sign = amount < 0 ? '-' : ''
  const abs = Math.abs(amount)
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 1000) return `${sign}${sym}${Math.round(abs / 1000)}k`
  return `${sign}${sym}${Math.round(abs)}`
}

export function tickMoney(amount: number, currency: string): string {
  const sym = currencyPrefix(currency)
  if (amount === 0) return `${sym}0`
  const sign = amount < 0 ? '-' : ''
  const abs = Math.abs(amount)
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(1)}M`
  if (abs >= 1000) return `${sign}${sym}${Math.round(abs / 1000)}k`
  return `${sign}${sym}${Math.round(abs)}`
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

/**
 * Reactive base currency accessor for keep-alive calculator pages.
 * Reads getLocalCurrency() on mount and refreshes whenever the page becomes active,
 * the active profile changes, or localStorage emits a storage event.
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

  onMount(() => {
    sync()
    if (typeof window === 'undefined') return
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === 'localCurrency') sync()
    }
    window.addEventListener('storage', onStorage)
    onCleanup(() => {
      window.removeEventListener('storage', onStorage)
    })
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
// Pure Math: Rent vs. Buy (preserves exact legacy net-cost & break-even formula)
// ============================================================================

export interface RentBuyInput {
  rentMonthly: number
  rentIncrease: number
  investReturn: number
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
  rentCumulative: number
  buyCumulative: number
  rentInvestmentValue: number
  buyEquity: number
  rentNetCost: number
  buyNetCost: number
}

export interface RentBuyResult {
  rows: RentBuyYearRow[]
  breakEvenYear: number | null
  monthlyPayment: number
  winner: 'buy' | 'rent'
  savings: number
  last: RentBuyYearRow
}

export const DEFAULT_RENT_BUY_INPUT: RentBuyInput = {
  rentMonthly: 1200,
  rentIncrease: 3,
  investReturn: 7,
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

export function computeRentBuy(input: RentBuyInput): RentBuyResult {
  const rentMonthly = Math.max(0, input.rentMonthly || 0)
  const rentIncrease = Math.max(0, input.rentIncrease || 0) / 100
  const investReturn = Math.max(0, input.investReturn || 0) / 100
  const homePrice = Math.max(0, input.homePrice || 0)
  const downPayment = Math.max(0, input.downPayment || 0)
  const loanTerm = Math.max(0, Math.round(input.loanTerm || 0))
  const interestRate = Math.max(0, input.interestRate || 0) / 100
  const propertyTax = Math.max(0, input.propertyTax || 0)
  const insurance = Math.max(0, input.insurance || 0)
  const maintenancePct = Math.max(0, input.maintenance || 0) / 100
  const hoa = Math.max(0, input.hoa || 0)
  const years = Math.max(1, Math.min(50, Math.round(input.horizon || 30)))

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
  let cumulativePrincipal = 0
  let principalBalance = loanAmount
  const rows: RentBuyYearRow[] = []

  for (let year = 1; year <= years; year++) {
    const yearRent = rentMonthly * 12 * Math.pow(1 + rentIncrease, year - 1)
    const yearMaint = homePrice * maintenancePct
    const yearHOA = hoa * 12

    let yearPrincipal = 0
    let yearMortgage = 0
    for (let m = 1; m <= 12; m++) {
      if (principalBalance > 0) {
        const interestPmt = principalBalance * monthlyRate
        const principalPmt = Math.min(monthlyPayment - interestPmt, principalBalance)
        yearPrincipal += principalPmt
        principalBalance -= principalPmt
        yearMortgage += monthlyPayment
      }
    }

    cumulativeRent += yearRent
    cumulativeBuy += yearMortgage + propertyTax + insurance + yearMaint + yearHOA
    cumulativePrincipal += yearPrincipal
    invBalance *= 1 + investReturn

    rows.push({
      year,
      rentCumulative: cumulativeRent,
      buyCumulative: cumulativeBuy,
      rentInvestmentValue: invBalance,
      buyEquity: cumulativePrincipal,
      rentNetCost: cumulativeRent,
      buyNetCost: cumulativeBuy - cumulativePrincipal,
    })
  }

  let breakEvenYear: number | null = null
  for (const row of rows) {
    if (row.buyNetCost <= row.rentNetCost) {
      breakEvenYear = row.year
      break
    }
  }

  const last = rows[rows.length - 1]!
  const winner: 'buy' | 'rent' = last.buyNetCost < last.rentNetCost ? 'buy' : 'rent'
  const savings = Math.abs(last.buyNetCost - last.rentNetCost)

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
  label: string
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
  const cash = Math.max(0, input.currentCash || 0)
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

  const tiers: EmergencyTierRow[] = [
    { label: 'Starter', months: 3 },
    { label: 'Standard', months: 6 },
    { label: 'Conservative', months: 12 },
  ].map((tier) => {
    const required = spend * tier.months
    const coveragePct = required > 0 ? Math.min(100, Math.round((cash / required) * 100)) : 0
    const complete = required > 0 && cash >= required
    return {
      label: tier.label,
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
