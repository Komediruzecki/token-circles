/**
 * Pure portfolio enrichment, asset-class classification, and dynamic filter helpers
 * for PortfolioRedesign.
 */
import { formatNumber, formatPercent } from '../../../../shared/i18n/format'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { convertToBase } from '../../core/currency'
import { HOLDING } from './holding.messages'
import type { PortfolioHolding } from '../../types/models'

export type HoldingAssetClass = 'ETFs' | 'Equities' | 'Bonds & gold' | 'Crypto'

export interface LiveQuote {
  price: number
  previousClose?: number
  change?: number
  changePercent?: number
  currency?: string | null
  name?: string
}

export interface EnrichedHolding extends PortfolioHolding {
  displayName: string
  assetClass: HoldingAssetClass
  unitPrice: number
  marketValue: number
  costBasis: number
  gain: number
  gainPercent: number
  weightPct: number
  dayDelta: number | null
  dayPct: number | null
  hasLiveQuote: boolean
}

const KNOWN_ETFS = new Set([
  'VWCE',
  'VWRL',
  'IWDA',
  'SWDA',
  'EUNL',
  'CSPX',
  'VUAA',
  'VUSA',
  'VOO',
  'VTI',
  'VT',
  'VXUS',
  'SPY',
  'QQQ',
  'EQQQ',
  'SCHD',
  'IVV',
  'IEMG',
  'VEA',
  'VWO',
  'IUSQ',
  'FWRA',
  'WEBN',
  'SPYI',
  'SXRV',
  'QDVE',
  'XDEM',
])

const KNOWN_BONDS_GOLD = new Set([
  'EUNA',
  'AGGH',
  'AGGG',
  'BND',
  'BNDX',
  'AGG',
  'TLT',
  'IEF',
  'SHY',
  'VGOV',
  'IBTS',
  'SGLD',
  'GLD',
  'IAU',
  'IGLN',
  '4GLD',
  'SLV',
  'EGLN',
  'XEON',
  'CSH2',
])

const KNOWN_CRYPTO = new Set(['BTC', 'ETH', 'SOL', 'IBIT', 'FBTC', 'ETHA', 'BITO', 'BTCE'])

const CLASS_ORDER: readonly HoldingAssetClass[] = ['ETFs', 'Equities', 'Bonds & gold', 'Crypto']

export function classifyHolding(
  ticker: string,
  quoteName?: string | null,
  notes?: string | null
): HoldingAssetClass {
  const sym = ticker.trim().toUpperCase().split('.')[0] ?? ''
  const combined = `${quoteName ?? ''} ${notes ?? ''}`.toLowerCase()

  if (KNOWN_CRYPTO.has(sym) || /\b(crypto|bitcoin|ethereum|solana)\b/.test(combined)) {
    return 'Crypto'
  }
  if (
    KNOWN_BONDS_GOLD.has(sym) ||
    /\b(bond|treasury|aggregate|fixed income|gold|silver|bullion|commodity|etc|money market)\b/.test(
      combined
    )
  ) {
    return 'Bonds & gold'
  }
  if (
    KNOWN_ETFS.has(sym) ||
    /\b(etf|ucits|index|all-world|msci|s&p\s*500|nasdaq-100|vanguard|ishares|invesco|ftse)\b/.test(
      combined
    )
  ) {
    return 'ETFs'
  }
  return 'Equities'
}

export function wholePortfolioMoney(amount: number): string {
  const rounded = Math.round(amount)
  const normalized = Object.is(rounded, -0) ? 0 : rounded
  return formatCurrency(normalized, getLocalCurrency()).replace(/[.,]00(?=\D*$)/, '')
}

export function signedWholeMoney(amount: number): string {
  const rounded = Math.round(amount)
  const normalized = Object.is(rounded, -0) ? 0 : rounded
  const prefix = normalized > 0 ? '+' : normalized < 0 ? '-' : ''
  return `${prefix}${wholePortfolioMoney(Math.abs(normalized))}`
}

export function signedExactMoney(amount: number): string {
  const prefix = amount > 0 ? '+' : amount < 0 ? '-' : ''
  return `${prefix}${formatCurrency(Math.abs(amount), getLocalCurrency())}`
}

/** A part of the whole: "23.4%". */
export const formatWeight = (percent: number): string =>
  formatPercent(percent, { minimumFractionDigits: 1, maximumFractionDigits: 1 })

export function formatSignedPct(pct: number, decimals = 2): string {
  const normalized = Object.is(pct, -0) ? 0 : pct
  const percent = formatPercent(Number(normalized.toFixed(decimals)), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: false,
  })
  return `${normalized >= 0 ? '+' : ''}${percent}`
}

export function enrichHoldings(
  holdings: readonly PortfolioHolding[],
  prices: Readonly<Record<string, LiveQuote>>,
  baseCurrency: string = getLocalCurrency()
): EnrichedHolding[] {
  const preliminary = holdings.map((h) => {
    const key = h.ticker.trim().toUpperCase()
    const q = prices[key]
    const hasLiveQuote = q !== undefined && typeof q.price === 'number' && q.price > 0
    const liveUnitPrice = hasLiveQuote
      ? q!.currency
        ? (convertToBase(q!.price, q!.currency, baseCurrency) ?? q!.price)
        : q!.price
      : (h.currentPrice ?? h.purchase_price)

    const costBasis = h.purchase_price * h.shares
    const marketValue = hasLiveQuote
      ? liveUnitPrice * h.shares
      : (h.marketValue ?? liveUnitPrice * h.shares)
    const gain = marketValue - costBasis
    const gainPercent = costBasis > 0 ? (gain / costBasis) * 100 : 0

    let dayDelta: number | null = null
    let dayPct: number | null = null
    if (hasLiveQuote && q) {
      if (typeof q.change === 'number' && Number.isFinite(q.change)) {
        const convertedChange = q.currency
          ? (convertToBase(q.change, q.currency, baseCurrency) ?? q.change)
          : q.change
        dayDelta = convertedChange * h.shares
      } else if (typeof q.changePercent === 'number' && Number.isFinite(q.changePercent)) {
        dayDelta = marketValue * (q.changePercent / 100)
      }
      if (typeof q.changePercent === 'number' && Number.isFinite(q.changePercent)) {
        dayPct = q.changePercent
      } else if (dayDelta !== null && marketValue - dayDelta > 0) {
        dayPct = (dayDelta / (marketValue - dayDelta)) * 100
      }
    }

    const displayName = q?.name?.trim() || h.notes?.trim() || h.ticker.toUpperCase()
    const assetClass = classifyHolding(h.ticker, q?.name, h.notes)

    return {
      ...h,
      displayName,
      assetClass,
      unitPrice: liveUnitPrice,
      marketValue,
      costBasis,
      gain,
      gainPercent,
      weightPct: 0,
      dayDelta,
      dayPct,
      hasLiveQuote,
    }
  })

  const totalValue = preliminary.reduce((sum, h) => sum + h.marketValue, 0)
  return preliminary.map((h) => ({
    ...h,
    weightPct: totalValue > 0 ? (h.marketValue / totalValue) * 100 : 0,
  }))
}

export interface PortfolioClassFilterOption {
  id: 'all' | HoldingAssetClass
  label: string
  count: number
}

export function dynamicClassFilters(
  enriched: readonly EnrichedHolding[]
): PortfolioClassFilterOption[] {
  const counts = new Map<HoldingAssetClass, number>()
  for (const h of enriched) {
    counts.set(h.assetClass, (counts.get(h.assetClass) ?? 0) + 1)
  }
  const present = CLASS_ORDER.filter((cls) => (counts.get(cls) ?? 0) > 0).map((cls) => ({
    id: cls as 'all' | HoldingAssetClass,
    label: HOLDING.kind(cls),
    count: counts.get(cls)!,
  }))
  return [{ id: 'all', label: HOLDING.allKinds, count: enriched.length }, ...present]
}

export function formatShares(shares: number): string {
  return formatNumber(shares, { maximumFractionDigits: 6 })
}
