import { compareText } from '../../../../shared/i18n/format'
import { largestRemainder, snakeCell } from './allocate'
import { resolveFaceSpec } from './faces'
import { assignGroupTones, toneForKey } from './tones'
import type { TokenFaceSpec } from './faces'

export type PeriodMode = 'month' | 'year' | 'both'
export type Per = 'month' | 'year'
export type ThemePolarity = 'dark' | 'light'
export type DisplayMode = 'amounts' | 'shares'
export type GroupingMode = 'groups' | 'categories'
export type GroupKey =
  'housing' | 'food' | 'transport' | 'bills' | 'health' | 'family' | 'lifestyle' | 'loans' | 'other'

/** Cents. A month taken from a year can be a fraction: round only when printing. */
export interface Money {
  month: number
  year: number
}

export interface Typed {
  cents: number | null
  per: Per
}

export interface SubItem {
  key: string
  label: string
  icon: string
  typed: Typed
  custom?: true
}

export interface GroupEntry {
  /** GroupKey, or `cat:<id>` under "My categories". */
  key: string
  label: string
  /** CategoryIcon key, for the builder. */
  icon: string
  /** Yearly-sorted rank for user categories so metals never shift across months. */
  toneRank?: number
  /** null means use `real`; undo sets it back to null. */
  typed: Typed | null
  items: SubItem[]
  real: Money | null
}

export interface PeriodCounts {
  entries: number
  transfersLeftOut: number
  /** Entries converted at a rough rate. */
  estimated: number
}

export interface RealPeriod {
  /** 'YYYY-MM' */
  month: string
  year: number
  /** Finished months in the year range, 1 to 12. */
  months: number
  /** '2026', or 'Jan to Nov 2026'. */
  rangeLabel: string
  monthCounts: PeriodCounts
  yearCounts: PeriodCounts
  bothCounts: PeriodCounts
}

export interface CardInput {
  period: PeriodMode
  currency: string
  theme: ThemePolarity
  display: DisplayMode
  grouping: GroupingMode
  income: { typed: Typed | null; real: Money | null }
  groups: GroupEntry[]
  realPeriod: RealPeriod | null
}

/** Fixed alloy slot for spending rows (0..7 groups/categories, 8 Iron for Other). */
export type Tone = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

export interface CardRow {
  key: string
  label: string
  face: TokenFaceSpec
  tone: Tone
  tokens: number
  /** Number of coins this row owns inside the 100-coin tray (0 if all spilled past 100). */
  inTray: number
  money: Money
}

export interface TrayCell {
  /** 0..9 inside the tray, 10 for the cuprite overflow slots. */
  col: number
  row: number
  kind: 'blank' | 'spent' | 'kept' | 'short'
  /** Index into `rows`, or -1 for blank and kept. */
  rowIndex: number
  /** True only on the first coin of each spending row. */
  start: boolean
}

export interface CardLayoutModel {
  lead: Per
  scale: 'income' | 'spending'
  income: Money
  spent: Money
  rows: CardRow[]
  /** Below zero means short. */
  kept: Money
  keptTokens: number
  /** Total tokens allocated to spending (105 when overspent by 5%). */
  spentTokens: number
  /** Exactly 100 cells inside the tray, in snake order. */
  cells: TrayCell[]
  /** 0 to 10 cells in overflow slot column 10 (cuprite overflow). */
  overflow: TrayCell[]
  /** Positive N for "+N" in the tenth overflow slot when spentTokens > 110. */
  overflowMore: number
  tokenCents: Money
  isEmpty: boolean
}

export const ZERO_MONEY: Money = { month: 0, year: 0 }

export function moneyFromTyped(typed: Typed | null, months = 12): Money {
  if (!typed || typed.cents === null || !Number.isFinite(typed.cents) || typed.cents <= 0) {
    return ZERO_MONEY
  }
  if (typed.per === 'month') {
    return { month: typed.cents, year: typed.cents * months }
  }
  return { month: typed.cents / months, year: typed.cents }
}

export function addMoney(a: Money, b: Money): Money {
  return { month: a.month + b.month, year: a.year + b.year }
}

/**
 * Effective money for a group:
 * - Base is `typed` when a numeric amount was explicitly entered (`typed.cents !== null`),
 *   otherwise falls back to `real` (so tapping /mo or /yr without typing keeps `real`).
 * - Returns the larger of base and the sum of typed sub-items (so adding a small split line never
 *   lowers a typed or entry-filled group total).
 */
export function groupMoney(group: GroupEntry, months = 12): Money {
  const hasTypedTotal = group.typed !== null && group.typed.cents !== null
  const base = hasTypedTotal ? moneyFromTyped(group.typed, months) : (group.real ?? ZERO_MONEY)
  const itemSum = group.items.reduce(
    (acc, item) => addMoney(acc, moneyFromTyped(item.typed, months)),
    ZERO_MONEY
  )
  return {
    month: Math.max(base.month, itemSum.month),
    year: Math.max(base.year, itemSum.year),
  }
}

export function incomeMoney(input: CardInput): Money {
  const months = input.realPeriod?.months ?? 12
  if (input.income.typed !== null && input.income.typed.cents !== null) {
    return moneyFromTyped(input.income.typed, months)
  }
  return input.income.real ?? ZERO_MONEY
}

export function leadOf(period: PeriodMode): Per {
  return period === 'year' ? 'year' : 'month'
}

function emptyCells(): TrayCell[] {
  return Array.from({ length: 100 }, (_, i) => {
    const { col, row } = snakeCell(i)
    return { col, row, kind: 'blank' as const, rowIndex: -1, start: false }
  })
}

/** Compute the complete 100-token tray layout and row breakdown for `lead` ('month' | 'year'). */
export function layoutCard(input: CardInput, lead: Per = leadOf(input.period)): CardLayoutModel {
  const months = input.realPeriod?.months ?? 12
  const inc = incomeMoney(input)

  interface Candidate {
    key: string
    label: string
    icon: string
    money: Money
  }

  const raw: Candidate[] = []
  let spent: Money = ZERO_MONEY
  for (const g of input.groups) {
    const m = groupMoney(g, months)
    if (m.month <= 0 && m.year <= 0) continue
    spent = addMoney(spent, m)
    if (m[lead] <= 0 && input.period !== 'both') continue
    raw.push({ key: g.key, label: g.label, icon: g.icon, money: m })
  }

  const leadIncome = inc[lead]
  const leadSpent = spent[lead]
  const kept: Money = { month: inc.month - spent.month, year: inc.year - spent.year }

  // Nothing typed and no income -> 100 blank tokens.
  if (leadIncome <= 0 && leadSpent <= 0) {
    return {
      lead,
      scale: 'income',
      income: ZERO_MONEY,
      spent: ZERO_MONEY,
      rows: [],
      kept: ZERO_MONEY,
      keptTokens: 0,
      spentTokens: 0,
      cells: emptyCells(),
      overflow: [],
      overflowMore: 0,
      tokenCents: ZERO_MONEY,
      isEmpty: true,
    }
  }

  // Scale is income unless no income or spending >= 10x income (prevents unreadable 1,000+ overflow).
  const scale: 'income' | 'spending' =
    leadIncome > 0 && leadSpent < leadIncome * 10 ? 'income' : 'spending'
  const denom = scale === 'income' ? leadIncome : leadSpent

  // Fold groups under 1% into Other before allocation (when there is more than one non-Other group).
  const keptCandidates: Candidate[] = []
  let otherMoney: Money = ZERO_MONEY
  let hasOther = false
  let otherLabel = 'Other'
  let otherIcon = 'more-horizontal'

  for (const c of raw) {
    if (c.key === 'other') {
      hasOther = true
      otherLabel = c.label
      otherIcon = c.icon
      otherMoney = addMoney(otherMoney, c.money)
      continue
    }
    const share = denom > 0 ? c.money[lead] / denom : 0
    if (share < 0.01 && raw.length > 1) {
      hasOther = true
      otherMoney = addMoney(otherMoney, c.money)
    } else {
      keptCandidates.push(c)
    }
  }

  keptCandidates.sort((a, b) => b.money[lead] - a.money[lead] || compareText(a.label, b.label))
  if (
    hasOther &&
    (otherMoney[lead] > 0 ||
      (input.period === 'both' && (otherMoney.month > 0 || otherMoney.year > 0)))
  ) {
    keptCandidates.push({ key: 'other', label: otherLabel, icon: otherIcon, money: otherMoney })
  }

  // Allocate tokens.
  let rowCounts: number[] = []
  let keptTokens: number
  let spentTokens: number

  if (keptCandidates.length === 0) {
    // Income entered, zero spending yet -> 100 kept tokens.
    keptTokens = 100
    spentTokens = 0
  } else if (scale === 'spending') {
    rowCounts = largestRemainder(
      keptCandidates.map((c) => c.money[lead]),
      100
    )
    spentTokens = 100
    keptTokens = 0
  } else if (leadSpent <= leadIncome) {
    const alloc = largestRemainder(
      [...keptCandidates.map((c) => c.money[lead]), Math.max(0, leadIncome - leadSpent)],
      100
    )
    rowCounts = alloc.slice(0, keptCandidates.length)
    keptTokens = alloc[keptCandidates.length] ?? 0
    spentTokens = 100 - keptTokens
  } else {
    const totalTokens = Math.max(100, Math.round((100 * leadSpent) / leadIncome))
    rowCounts = largestRemainder(
      keptCandidates.map((c) => c.money[lead]),
      totalTokens
    )
    spentTokens = totalTokens
    keptTokens = 0
  }

  // Fill 100 tray cells in snake order, plus cuprite overflow slots (101..110+) from slot 0 up.
  const cells: TrayCell[] = []
  const overflowRaw: Array<{ rowIndex: number; start: boolean }> = []
  const rowInTray: number[] = keptCandidates.map(() => 0)

  for (let rowIdx = 0; rowIdx < keptCandidates.length; rowIdx++) {
    const count = rowCounts[rowIdx] ?? 0
    for (let k = 0; k < count; k++) {
      const start = k === 0
      if (cells.length < 100) {
        const { col, row } = snakeCell(cells.length)
        cells.push({ col, row, kind: 'spent', rowIndex: rowIdx, start })
        rowInTray[rowIdx] = (rowInTray[rowIdx] ?? 0) + 1
      } else {
        overflowRaw.push({ rowIndex: rowIdx, start })
      }
    }
  }

  while (cells.length < 100) {
    const { col, row } = snakeCell(cells.length)
    cells.push({
      col,
      row,
      kind: keptTokens > 0 ? 'kept' : 'blank',
      rowIndex: -1,
      start: false,
    })
  }

  const overflowMore = overflowRaw.length > 10 ? overflowRaw.length - 9 : 0
  const drawnOverflow = overflowMore > 0 ? overflowRaw.slice(0, 9) : overflowRaw
  const overflow: TrayCell[] = drawnOverflow.map((item, idx) => ({
    col: 10,
    row: 9 - idx,
    kind: 'short',
    rowIndex: item.rowIndex,
    start: item.start,
  }))

  // Fixed metal alloys: deterministic by group key (or yearly amount rank for user categories).
  const toneMap = assignGroupTones(input.groups, months)

  const rows: CardRow[] = keptCandidates.map((c, i) => ({
    key: c.key,
    label: c.label,
    face: resolveFaceSpec(c.key, c.label, c.icon),
    tone: toneForKey(c.key, toneMap),
    tokens: rowCounts[i] ?? 0,
    inTray: rowInTray[i] ?? 0,
    money: c.money,
  }))

  const tokenCents: Money =
    scale === 'income'
      ? { month: inc.month / 100, year: inc.year / 100 }
      : { month: spent.month / 100, year: spent.year / 100 }

  return {
    lead,
    scale,
    income: inc,
    spent,
    rows,
    kept,
    keptTokens,
    spentTokens,
    cells,
    overflow,
    overflowMore,
    tokenCents,
    isEmpty: false,
  }
}
