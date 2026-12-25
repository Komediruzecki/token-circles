import { addDays } from '../../../../shared/calendarMonths'
import { formatDate, monthName } from '../../../../shared/dateFormat'
import { formatCurrency, formatWholeCurrency } from '../../core/api'
import type { CardInput, CardLayoutModel, CardRow, Money, RealPeriod } from './model'

export interface CardText {
  leftHeadline: string
  leftSub: string
  rightHeadline: string
  rightSub: string
  rightTone: 'kept' | 'short' | 'neutral'
  footerLeft: string
  footerRight: string
}

export interface PhoneText {
  claim: string
  sub: string
  tone: 'kept' | 'short' | 'neutral'
}

/** Short label before "&" for narrow columns ("Bills & Subs" -> "Bills"). */
export function shortGroupLabel(label: string): string {
  const amp = label.indexOf('&')
  if (amp === -1) return label
  const before = label.slice(0, amp).trim()
  return before.length > 0 ? before : label
}

export function formatMoneyWhole(cents: number, currency: string): string {
  return formatWholeCurrency(Math.round(cents / 100), currency)
}

export function formatTokenMoney(cents: number, currency: string): string {
  const units = cents / 100
  const isWhole = Math.abs(units - Math.round(units)) < 0.005
  return isWhole
    ? formatWholeCurrency(Math.round(units), currency)
    : formatCurrency(units, currency)
}

export const formatMonthLabel = (ym: string): string => formatDate(ym, 'monthLong')

export const formatMonthShort = (ym: string): string => monthName(ym, 'long')

export function formatYearRange(year: number, months: number): string {
  if (months >= 12) return String(year)
  const last = formatDate(`${year}-${String(Math.max(1, months)).padStart(2, '0')}`, 'month')
  return months <= 1 ? last : `${monthName(1)} to ${last}`
}

/** Adds "in" only for full years ("in 2025"), leaving partial ranges natural ("Jan to Nov 2026"). */
export function formatYearPhrase(rp: Pick<RealPeriod, 'months' | 'rangeLabel'>): string {
  return rp.months >= 12 ? `in ${rp.rangeLabel}` : rp.rangeLabel
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

/**
 * First calendar day of the year whose income is kept rather than spent.
 * Always uses yearly totals and returns null for partial real years (`months !== 12`), overspent
 * years, or cards without income.
 */
export function keptDayLabel(input: CardInput, layout: CardLayoutModel): string | null {
  if (layout.scale !== 'income' || layout.isEmpty) return null
  if (input.realPeriod !== null && input.realPeriod.months !== 12) return null
  const inc = layout.income.year
  const sp = layout.spent.year
  if (inc <= 0 || sp >= inc) return null
  const year = input.realPeriod?.year ?? new Date().getFullYear()
  const daysInYear = isLeapYear(year) ? 366 : 365
  const first = Math.ceil((daysInYear * sp) / inc)
  if (first >= daysInYear) return null
  return formatDate(addDays(`${year}-01-01`, first), 'dayMonth')
}

export function rowRightStrings(
  row: CardRow,
  input: CardInput,
  layout: CardLayoutModel,
  progress = 1
): { primary: string; secondary: string | null } {
  const p = Math.max(0, Math.min(1, progress))
  if (input.display === 'shares') {
    const liveTokens = p >= 0.999 ? row.tokens : Math.round(row.tokens * p)
    const shareText =
      liveTokens === 0 && row.money[layout.lead] > 0 && p >= 0.999
        ? '<1 of 100'
        : `${liveTokens} of 100`
    return { primary: shareText, secondary: null }
  }
  const c = input.currency
  const moCents = p >= 0.999 ? row.money.month : Math.round(row.money.month * p)
  const yrCents = p >= 0.999 ? row.money.year : Math.round(row.money.year * p)
  if (input.period === 'month') {
    return { primary: formatMoneyWhole(moCents, c), secondary: null }
  }
  if (input.period === 'year') {
    return { primary: formatMoneyWhole(yrCents, c), secondary: null }
  }
  // Combined Month + Year
  if (layout.lead === 'year') {
    const yrLabel = input.realPeriod
      ? `${formatMoneyWhole(moCents, c)} in ${formatMonthShort(input.realPeriod.month)}`
      : `${formatMoneyWhole(moCents, c)} a month`
    return {
      primary: formatMoneyWhole(yrCents, c),
      secondary: yrLabel,
    }
  }
  const yearSuffix = input.realPeriod
    ? `${formatMoneyWhole(yrCents, c)} ${formatYearPhrase(input.realPeriod)}`
    : `${formatMoneyWhole(yrCents, c)} a year`
  return {
    primary: formatMoneyWhole(moCents, c),
    secondary: yearSuffix,
  }
}

export function formatKeptMoneyLine(
  money: Money,
  input: CardInput,
  lead: 'month' | 'year'
): string {
  if (input.period === 'both') {
    return moneyPairLine(money, input, true)
  }
  const val = money[lead]
  if (val < 0) return `${formatMoneyWhole(Math.abs(val), input.currency)} short`
  return formatMoneyWhole(val, input.currency)
}

export function formatPhoneKeptSub(
  money: Money,
  income: Money,
  input: CardInput,
  lead: 'month' | 'year',
  isExample = false
): string {
  const c = input.currency
  const rp = input.realPeriod
  const periodTag = (per: 'month' | 'year'): string => {
    if (per === 'month') return rp ? `in ${formatMonthShort(rp.month)}` : 'a month'
    return rp ? formatYearPhrase(rp) : 'a year'
  }
  const monthNeg = money.month < 0
  const yearNeg = money.year < 0
  const mixed = input.period === 'both' && monthNeg !== yearNeg
  const part = (per: 'month' | 'year') => {
    const val = money[per]
    const incStr = formatMoneyWhole(income[per], c)
    if (val < 0) {
      return `${formatMoneyWhole(Math.abs(val), c)} short of ${incStr} ${periodTag(per)}`
    }
    const tag = mixed ? ' kept' : ''
    return `${formatMoneyWhole(val, c)}${tag} of ${incStr} ${periodTag(per)}`
  }
  const sub = input.period === 'both' ? `${part('month')}, ${part('year')}` : part(lead)
  return isExample ? `Example: ${sub}` : sub
}

function moneyPairLine(money: Money, input: CardInput, signedKept = false): string {
  const c = input.currency
  const mo = formatMoneyWhole(Math.abs(money.month), c)
  const yr = formatMoneyWhole(Math.abs(money.year), c)
  const monthNeg = signedKept && money.month < 0
  const yearNeg = signedKept && money.year < 0
  const mixed = signedKept && monthNeg !== yearNeg
  const moTag = monthNeg ? ' short' : mixed ? ' kept' : ''
  const yrTag = yearNeg ? ' short' : mixed ? ' kept' : ''
  if (input.realPeriod) {
    const mName = formatMonthShort(input.realPeriod.month)
    return `${mo}${moTag} in ${mName}, ${yr}${yrTag} ${formatYearPhrase(input.realPeriod)}`
  }
  return `${mo}${moTag} a month, ${yr}${yrTag} a year`
}

export function cardCopy(input: CardInput, layout: CardLayoutModel): CardText {
  const c = input.currency
  const footerRight = 'tokencircles.com'

  if (layout.isEmpty) {
    return {
      leftHeadline: 'Where my money went',
      leftSub: 'Add income and spending to fill the tray',
      rightHeadline: '',
      rightSub: '',
      rightTone: 'neutral',
      footerLeft: '100 tokens, 1% each',
      footerRight,
    }
  }

  const lead = layout.lead
  const isShares = input.display === 'shares'
  const isReal = input.realPeriod !== null

  // Left headline & subline
  let leftHeadline: string
  let leftSub: string

  if (isShares) {
    leftHeadline =
      isReal && input.period !== 'year'
        ? `Where my ${formatMonthLabel(input.realPeriod!.month)} went`
        : isReal && input.period === 'year'
          ? `Where my ${input.realPeriod!.rangeLabel} went`
          : layout.scale === 'income'
            ? 'Where my income went'
            : 'Where my spending went'
    leftSub =
      input.period === 'both'
        ? 'Monthly and yearly shares'
        : input.period === 'year'
          ? 'One year in 100 tokens'
          : 'One month in 100 tokens'
  } else if (isReal) {
    leftHeadline =
      input.period === 'year' || lead === 'year'
        ? `Where my ${input.realPeriod!.rangeLabel} went`
        : `Where my ${formatMonthLabel(input.realPeriod!.month)} went`
    const basis = layout.scale === 'income' ? layout.income : layout.spent
    if (input.period === 'both') {
      leftSub = moneyPairLine(basis, input)
    } else if (input.period === 'year') {
      leftSub = `${formatMoneyWhole(basis.year, c)} ${formatYearPhrase(input.realPeriod!)}`
    } else {
      leftSub = `${formatMoneyWhole(basis.month, c)} in ${formatMonthShort(input.realPeriod!.month)}`
    }
  } else {
    const basis = layout.scale === 'income' ? layout.income : layout.spent
    const leadAmount = formatMoneyWhole(basis[lead], c)
    leftHeadline = `Where my ${leadAmount} went`
    if (input.period === 'both') {
      leftSub = moneyPairLine(basis, input)
    } else if (input.period === 'year') {
      leftSub = layout.scale === 'income' ? 'Income for one year' : 'Spending for one year'
    } else {
      leftSub = layout.scale === 'income' ? 'Income for one month' : 'Spending for one month'
    }
  }

  // Right headline & subline
  let rightHeadline: string
  let rightSub = ''
  let rightTone: 'kept' | 'short' | 'neutral'

  if (layout.scale === 'spending') {
    const top = layout.rows[0]
    rightHeadline = top ? `${top.tokens} of 100 on ${top.label}` : ''
    rightTone = 'neutral'
    if (!isShares && top) {
      rightSub =
        input.period === 'both'
          ? moneyPairLine(top.money, input)
          : formatMoneyWhole(top.money[lead], c)
    }
  } else if (layout.kept[lead] < 0) {
    rightHeadline = `${layout.spentTokens} of 100 spent`
    rightTone = 'short'
    if (!isShares) {
      if (input.period === 'both') {
        rightSub = moneyPairLine(layout.kept, input, true)
      } else {
        rightSub = `${formatMoneyWhole(Math.abs(layout.kept[lead]), c)} short`
      }
    }
  } else {
    rightHeadline = `${layout.keptTokens} still standing`
    rightTone = 'kept'
    if (!isShares) {
      if (input.period === 'both') {
        rightSub = moneyPairLine(layout.kept, input, true)
      } else {
        rightSub = formatMoneyWhole(layout.kept[lead], c)
      }
    }
  }

  // Footer left
  let footerLeft: string
  if (isShares) {
    footerLeft =
      layout.scale === 'income' ? '1 token = 1% of my income' : '1 token = 1% of my spending'
  } else if (isReal) {
    const mName = formatMonthShort(input.realPeriod!.month)
    footerLeft =
      lead === 'year'
        ? `1 token = ${formatTokenMoney(layout.tokenCents.year, c)} ${formatYearPhrase(input.realPeriod!)}`
        : `1 token = ${formatTokenMoney(layout.tokenCents.month, c)} in ${mName}`
  } else if (input.period === 'both') {
    footerLeft = `1 token = ${formatTokenMoney(layout.tokenCents.month, c)} a month, ${formatTokenMoney(layout.tokenCents.year, c)} a year`
  } else {
    footerLeft = `1 token = ${formatTokenMoney(layout.tokenCents[lead], c)}`
  }

  return {
    leftHeadline,
    leftSub,
    rightHeadline,
    rightSub,
    rightTone,
    footerLeft,
    footerRight,
  }
}

/** Compact claim + subline copy for the phone view and 4:5 portrait card export. */
export function phoneCopy(input: CardInput, layout: CardLayoutModel, isExample = false): PhoneText {
  if (layout.isEmpty) {
    return {
      claim: '100 blank coins',
      sub: 'Each one is 1% of your income',
      tone: 'neutral',
    }
  }

  const lead = layout.lead
  const c = input.currency
  const rp = input.realPeriod
  const isShares = input.display === 'shares'

  let claim: string
  let tone: 'kept' | 'short' | 'neutral'

  if (layout.scale === 'spending') {
    const top = layout.rows[0]
    claim = top ? `${top.tokens} of 100 on ${top.label}` : '100 blank coins'
    tone = 'neutral'
  } else if (layout.kept[lead] < 0) {
    claim = `${layout.spentTokens} of 100 spent`
    tone = 'short'
  } else {
    claim = `${layout.keptTokens} still standing`
    tone = 'kept'
  }

  if (isShares) {
    let sub: string
    if (input.period === 'both') {
      sub = 'Monthly and yearly shares'
    } else if (input.period === 'year') {
      sub = rp ? `${rp.rangeLabel} in 100 tokens` : 'One year in 100 tokens'
    } else {
      sub = rp ? `${formatMonthLabel(rp.month)} in 100 tokens` : 'One month in 100 tokens'
    }
    return { claim, sub: isExample ? `Example: ${sub}` : sub, tone }
  }

  const periodTag = (per: 'month' | 'year'): string => {
    if (per === 'month') return rp ? `in ${formatMonthShort(rp.month)}` : 'a month'
    return rp ? formatYearPhrase(rp) : 'a year'
  }

  let sub: string
  if (layout.scale === 'spending') {
    const top = layout.rows[0]
    const part = (per: 'month' | 'year') =>
      `${formatMoneyWhole(top ? top.money[per] : 0, c)} of ${formatMoneyWhole(layout.spent[per], c)} ${periodTag(per)}`
    sub = input.period === 'both' ? `${part('month')}, ${part('year')}` : part(lead)
  } else {
    const monthNeg = layout.kept.month < 0
    const yearNeg = layout.kept.year < 0
    const mixed = input.period === 'both' && monthNeg !== yearNeg
    const part = (per: 'month' | 'year') => {
      const val = layout.kept[per]
      const incStr = formatMoneyWhole(layout.income[per], c)
      if (val < 0) {
        return `${formatMoneyWhole(Math.abs(val), c)} short of ${incStr} ${periodTag(per)}`
      }
      const tag = mixed ? ' kept' : ''
      return `${formatMoneyWhole(val, c)}${tag} of ${incStr} ${periodTag(per)}`
    }
    sub = input.period === 'both' ? `${part('month')}, ${part('year')}` : part(lead)
  }

  return {
    claim,
    sub: isExample ? `Example: ${sub}` : sub,
    tone,
  }
}

/** Accessible full-card text description for canvas `aria-label`. */
export function describeCard(input: CardInput, layout: CardLayoutModel): string {
  const copy = cardCopy(input, layout)
  if (layout.isEmpty) return `${copy.leftHeadline}. Empty 100-token tray.`
  const parts = [copy.leftHeadline]
  if (copy.rightHeadline) parts.push(copy.rightHeadline)
  const list = layout.rows
    .map((r) => {
      const right = rowRightStrings(r, input, layout)
      return `${r.label} ${right.primary} (${r.tokens} tokens)`
    })
    .join(', ')
  if (list) parts.push(list)
  return parts.join('. ')
}

/** Clean Reddit / social attribution comment matching r/dataisbeautiful conventions. */
export function buildRedditComment(
  input: CardInput,
  layout: CardLayoutModel,
  isExample = false
): string {
  const isShares = input.display === 'shares'
  const basisLabel = layout.scale === 'income' ? 'my income' : 'my spending'
  let tokenLine = `1 token = 1% of ${basisLabel}`
  if (!isShares && !layout.isEmpty) {
    const c = input.currency
    if (input.period === 'year') {
      tokenLine += ` (${formatTokenMoney(layout.tokenCents.year, c)} a year)`
    } else {
      tokenLine += ` (${formatTokenMoney(layout.tokenCents.month, c)} a month)`
    }
  }
  tokenLine += '.'

  const source = input.realPeriod
    ? input.period === 'year'
      ? `my Token Circles entries, ${input.realPeriod.rangeLabel}`
      : `my Token Circles entries, ${formatMonthLabel(input.realPeriod.month)}`
    : isExample
      ? 'example numbers'
      : 'my own numbers'

  const lines = [
    tokenLine,
    `Source: ${source}. Tool: Where It Went, tokencircles.com/where-it-went`,
  ]

  const keptDay = keptDayLabel(input, layout)
  if (keptDay) {
    lines.push(`Mine from ${keptDay}: what I earned before that day paid for the year.`)
  }
  return lines.join('\n')
}
