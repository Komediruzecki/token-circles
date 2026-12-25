/**
 * Reading a number as people type one, the one way every field in the app reads it: "1.150",
 * "1,150", "1 150", "1'150", "1.150,50" and "€1,150.50" all mean what they look like.
 *
 * 1. Spaces of every kind and apostrophes group thousands and are dropped. A currency sign, a unit
 *    or a percent sign at either end is dropped (FRONT and BACK below). A minus is "-" or "−"; a plus changes nothing.
 * 2. With both "." and ",", the last one is the decimal mark and the other groups. One kind several
 *    times groups.
 * 3. One mark once, with exactly three digits after it and one to three before that don't start
 *    with 0, groups in an amount ("230.000" is a home's worth) and is the decimal mark in a quantity
 *    (a rate of 3,875, a litre at 1,559). Every other single mark is the decimal mark.
 * 4. Groups are well formed: one to three digits, then threes. "12.34.56" is no number, and is
 *    refused, never guessed at.
 *
 * Amounts are money: balances, prices, budgets, payments. Quantities are everything else with
 * decimals of its own: a percentage, a number of shares, a price per share, an exchange rate.
 *
 * A currency with three decimals would read rule 3 as a quantity does. None is offered (the app's
 * lists stop at two), and the runtimes refuse an amount with more than two (shared/fieldReaders.ts),
 * so no field asks for one.
 */
import { decimalMark, formatInField, formatNumber } from '../../../shared/i18n/format'
import { toCents } from '../../../shared/money'

export type NumberKind = 'amount' | 'quantity'

/** A sign: a minus, either kind, or a plus. */
const SIGN = /^[-−+]/
/** A currency in front: its sign or its code ("€", "EUR"). */
const FRONT = /^(?:\p{Sc}|[A-Z]{3})/u
/**
 * What can follow the digits: a currency, a percent, or one of the units the app's fields write
 * ("km", "kWh", "l"). Other words are no part of a number: "about 900" is refused, not read as 900.
 */
const BACK = /(?:\p{Sc}|[A-Z]{3}|%|‰|km|kWh|kW|l|cc|g|kn)$/u

/** One to three digits that don't start with 0, then threes, grouped by "." or by ",". */
const GROUPED = { '.': /^[1-9]\d{0,2}(?:\.\d{3})+$/, ',': /^[1-9]\d{0,2}(?:,\d{3})+$/ }
const grouped = (text: string, mark: '.' | ','): boolean => GROUPED[mark].test(text)

const count = (text: string, mark: string): number => text.split(mark).length - 1

/** A sign, then a currency in front, a sign again, the digits and marks, and what follows them. */
function shapeOf(text: string): { minus: boolean; body: string } | null {
  let rest = text.replace(/[\s'’ʼ]/g, '')
  const signs: string[] = []
  const takeSign = () => {
    if (SIGN.test(rest)) {
      signs.push(rest[0]!)
      rest = rest.slice(1)
    }
  }
  takeSign()
  rest = rest.replace(FRONT, '')
  takeSign()
  rest = rest.replace(BACK, '')
  if (signs.length > 1 || !/^[\d.,]+$/.test(rest)) return null
  return { minus: signs[0] === '-' || signs[0] === '−', body: rest }
}

/** The number in `text`, or null when it is empty or no number. */
export function readNumber(text: string, kind: NumberKind): number | null {
  const shape = shapeOf(text)
  if (!shape) return null
  const { minus, body } = shape
  const dots = count(body, '.')
  const commas = count(body, ',')
  let whole: string
  let fraction = ''
  if (dots > 0 && commas > 0) {
    const mark = body.lastIndexOf('.') > body.lastIndexOf(',') ? '.' : ','
    const group = mark === '.' ? ',' : '.'
    if (count(body, mark) !== 1) return null
    const at = body.indexOf(mark)
    if (!grouped(body.slice(0, at), group)) return null
    whole = body.slice(0, at).split(group).join('')
    fraction = body.slice(at + 1)
  } else if (dots + commas > 1) {
    if (!grouped(body, dots > 0 ? '.' : ',')) return null
    whole = body.replace(/[.,]/g, '')
  } else if (dots + commas === 1) {
    const at = body.search(/[.,]/)
    whole = body.slice(0, at)
    fraction = body.slice(at + 1)
    if (kind === 'amount' && fraction.length === 3 && /^[1-9]\d{0,2}$/.test(whole)) {
      whole += fraction
      fraction = ''
    }
  } else {
    whole = body
  }
  if (!/^\d*$/.test(whole) || !/^\d*$/.test(fraction) || whole + fraction === '') return null
  const value = Number(`${whole || '0'}.${fraction || '0'}`)
  if (!Number.isFinite(value)) return null
  return minus ? -value || 0 : value
}

/** Money typed into a field: "1.150" is a thousand one hundred and fifty. */
export const readAmount = (text: string): number | null => readNumber(text, 'amount')

/** Whether an amount as typed is below zero, a minus with nothing after it included. */
export function belowZero(text: string): boolean {
  const amount = readAmount(text)
  return amount === null ? /^\s*[-−]/.test(text) : amount < 0
}

/**
 * An amount as typed, on the other side of zero, for the button that turns it (components/BelowZero.tsx).
 * Its digits stay as they were typed. With none yet the minus alone goes on or off.
 */
export function turnedAmount(text: string): string {
  const typed = text.trim()
  if (/^[-−]/.test(typed)) return typed.replace(/^[-−]\s*/, '')
  const amount = readAmount(typed)
  // A minus after the currency ("€-20"), and zero, which has no other side.
  if (amount !== null && amount <= 0) return writeAmount(Math.abs(amount))
  return `-${typed.replace(/^\+\s*/, '')}`
}

/** A rate, a share count, a price per unit: "1,150" is one and fifteen hundredths. */
export const readQuantity = (text: string): number | null => readNumber(text, 'quantity')

/**
 * What a form's check is handed for a field: null when it is blank, the number, or the text itself
 * when it is no number, for the check to refuse in the field's own words.
 */
function typed(text: string, kind: NumberKind): number | string | null {
  const trimmed = text.trim()
  if (trimmed === '') return null
  const value = readNumber(trimmed, kind)
  if (value !== null) return value
  // The runtimes' checks read a text with Number(), which takes "1e5" and "0x10": those go as a
  // text no check reads as a number.
  return Number.isFinite(Number(trimmed)) ? 'NaN' : trimmed
}

export const typedAmount = (text: string): number | string | null => typed(text, 'amount')
export const typedQuantity = (text: string): number | string | null => typed(text, 'quantity')

/** The Car Costs fields: null for an empty field, and the text itself when it is not a number. */
export function readTyped(text: string, kind: NumberKind): number | null | string {
  if (text.trim() === '') return null
  return readNumber(text, kind) ?? text
}

/** A number written out in full: no exponent, every decimal it has. */
function plain(value: number): string {
  const text = String(value)
  if (!text.includes('e')) return text
  const [mantissa = '', power = '0'] = text.split('e')
  const sign = mantissa.startsWith('-') ? '-' : ''
  const [lead = '', rest = ''] = mantissa.replace('-', '').split('.')
  const digits = lead + rest
  const point = lead.length + Number(power)
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`
}

/** The digits with the mark the language has before the decimals, which the reader takes as well. */
const marked = (digits: string): string => digits.replace('.', decimalMark())

/**
 * A stored amount as a form writes it into its field: to the cent, no grouping and no exponent.
 * Never three decimals, which the reader would take for a thousand's: 1234.567 opens as "1234.57",
 * not as a text that reads back as 1234567.
 */
export const writeAmount = (value: number): string => marked(plain(toCents(value) || 0))

/**
 * An amount field's text once nobody types in it: as it was read, the thousands grouped, and with both its
 * cents where it has any. "4500" is "4,500", "1.150" is "1,150" and "12,5" is "12.50". What is no amount to
 * the cent stays as it was typed, for the form's check to say what is wrong with it.
 */
export function amountAtRest(text: string): string {
  const amount = readAmount(text)
  if (amount === null || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-4) return text
  const cents = !Number.isInteger(amount) || /[.,]\d{1,2}$/.test(text.trim())
  return formatInField(amount, { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 })
}

/** The same for a rate or a count: "15,9" is "15.9", with every decimal typed. */
export function quantityAtRest(text: string): string {
  const quantity = readQuantity(text)
  return quantity === null ? text : writeQuantity(quantity)
}

/** The same for a price per share: "1250.5" is "1,250.50", and "101.2537" keeps every decimal typed. */
export function unitPriceAtRest(text: string): string {
  const price = readQuantity(text)
  if (price === null) return text
  const decimals = plain(price).split('.')[1]?.length ?? 0
  return formatInField(price, {
    minimumFractionDigits: decimals === 0 ? 0 : 2,
    maximumFractionDigits: Math.min(Math.max(decimals, 2), 20),
  })
}

/** A stored quantity as a form writes it into its field: every decimal it has, no exponent. */
export const writeQuantity = (value: number): string => marked(plain(value || 0))

/**
 * Shares or a price as a field shows it: to fifteen significant digits, which drops the error
 * floating point leaves on a sum and keeps every digit that was stored, so an edit that leaves the
 * field alone sends the stored value back. A row that holds a text or nothing still opens.
 */
export const writeHolding = (value: number | string | null): string =>
  marked(plain(Number(Number(value).toPrecision(15))))

/**
 * An amount field of a form opened on a stored amount, for its body: the stored amount itself while
 * the field still holds what it was opened with (writeAmount), so an edit of something else leaves
 * a stored 12.345 as it is; anything else is read as typed (typedAmount).
 */
export function sentAmount(
  text: string,
  stored: number | null | undefined
): number | string | null {
  if (
    typeof stored === 'number' &&
    Number.isFinite(stored) &&
    text.trim() === writeAmount(stored)
  ) {
    return stored
  }
  return typedAmount(text)
}

/** A number for the eye, with its thousands grouped and no more decimals than it has. */
export const writeNumber = (value: number, decimals = 0): string =>
  formatNumber(value, { maximumFractionDigits: decimals })
