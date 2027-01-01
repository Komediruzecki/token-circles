/**
 * Three lines as a bank writes them, for the statement the month opens: made up, in the European way
 * (the day first, a decimal comma). They are a file's own text, so no language changes them. Each is
 * a payment of the month, which month.test.ts holds them to.
 */
/** What a line is sorted into, by the name its text has in the messages. */
export type SortedAs = 'groceries' | 'eatingOut' | 'fuel'

export const STATEMENT: readonly { raw: string; day: number; as: SortedAs }[] = [
  { raw: '02.01 GREEN MARKET 0231    -54,20', day: 2, as: 'groceries' },
  { raw: '03.01 CORNER BAKERY 12      -6,40', day: 3, as: 'eatingOut' },
  { raw: '04.01 STATION 88 PUMP 3    -48,00', day: 4, as: 'fuel' },
]

/** The shop on the example receipt. */
export const SHOP = 'NORTH SHOES'
