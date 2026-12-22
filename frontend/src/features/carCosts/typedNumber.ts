/**
 * Reading a number as people write one: "12,000", "12.000", "12 000", "9,50" and "€1,234.50" all
 * mean what they look like.
 *
 * A mark with exactly three digits after it is ambiguous. It groups thousands in an amount or a
 * distance, where nobody writes three decimals, and it is the decimal mark in a price that has them:
 * a litre at 1,559. `decimals` says which kind of number the field holds.
 */

/** null for an empty field, and the text itself when it is not a number, for the check to refuse. */
export function readTyped(text: string, decimals: number): number | null | string {
  const bare = text.replace(/[\s'’\u00a0\u202f]/g, '').replace(/^[^\d.,-]+|[^\d.,]+$/g, '')
  if (text.trim() === '') return null
  if (!/^-?[\d.,]*\d[\d.,]*$/.test(bare)) return text
  const marks: string[] = bare.match(/[.,]/g) ?? []
  const last = Math.max(bare.lastIndexOf('.'), bare.lastIndexOf(','))
  const both = marks.includes('.') && marks.includes(',')
  const whole = last < 0 ? bare : bare.slice(0, last)
  const after = last < 0 ? '' : bare.slice(last + 1)
  const groups =
    !both &&
    (marks.length > 1 ||
      (marks.length === 1 && after.length === 3 && decimals < 3 && /^-?[1-9]/.test(whole)))
  const plain =
    last < 0 || groups ? bare.replace(/[.,]/g, '') : `${whole.replace(/[.,]/g, '')}.${after}`
  const value = Number(plain)
  return Number.isFinite(value) ? value : text
}

/** A number with its thousands grouped, and no more decimals than it has. */
export const writeNumber = (value: number, decimals = 0): string =>
  value.toLocaleString('en-US', { maximumFractionDigits: decimals })
