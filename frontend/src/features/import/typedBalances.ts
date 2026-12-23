/**
 * The starting balances typed in the import's account rows. The runtimes read them with the import's
 * own number reader (shared/importNumber.ts), which takes a lone mark for the decimal one: "1.150"
 * is 1.15 there, where every amount field reads it as 1150. Where the two differ, the import sends
 * the amount as the field reads it, written plainly ("1150"), which both read alike; "250.00" and
 * "1.150,50" go as typed.
 *
 * The balances are also kept with the import's choices and offered again by the next import. Those
 * kept before this were read by the import's reader, so they open as the amount they were.
 */
import { parseImportNumber } from '../../core/importNumber'
import { readAmount, writeAmount } from '../../core/typedNumber'

/** Each balance whose two readings differ, written as `wanted` reads it; the rest as typed. */
const each = (
  balances: Record<string, string>,
  wanted: (text: string) => number | null,
  other: (text: string) => number | null
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(balances).map(([name, text]) => {
      if (typeof text !== 'string') return [name, text]
      const amount = wanted(text)
      return [name, amount === null || other(text) === amount ? text : writeAmount(amount)]
    })
  )

/** What an import sends: each balance read as an amount field reads it. A text that is none goes as it is. */
export const sentBalances = (balances: Record<string, string>): Record<string, string> =>
  each(balances, readAmount, parseImportNumber)

/** Balances kept with an import's choices, as the amounts they were read as when they were kept. */
export const keptBalances = (balances: Record<string, string>): Record<string, string> =>
  each(balances, parseImportNumber, readAmount)
