/**
 * The mark of a question on the line, in its circle: what is asked, at a glance. One set for every form,
 * so an amount or a date looks the same wherever it is asked for. Drawn on 24, in the lines' own weight.
 */
import { shortSymbol } from '../../../../shared/i18n/format'
import { accountTypeIcon } from '../../core/accountTypes'
import { categoryIconDef } from '../CategoryIcon'
import type { JSX } from 'solid-js'

const PATHS = {
  account: 'M21 4H3a2 2 0 00-2 2v12a2 2 0 002 2h18a2 2 0 002-2V6a2 2 0 00-2-2zM1 10h22',
  amount: 'M2 6h20v12H2zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM6 12h.01M18 12h.01',
  carry: 'M4 12h11M11 8l4 4-4 4M20 6v12',
  category: 'M12 2.5l4.2 7H7.8zM3.5 14h7v7h-7zM17.5 14a3.5 3.5 0 110 7 3.5 3.5 0 010-7z',
  check: 'M5 12.5l4.6 4.6L19 7.5',
  color:
    'M12 3a9 9 0 100 18c1.3 0 2-.8 2-1.8 0-1.2-1-1.5-1-2.6 0-.9.7-1.6 1.7-1.6H17a4 4 0 004-4c0-4.4-4-8-9-8zM7.5 11.5h.01M10 7.7h.01M14.6 7.7h.01',
  date: 'M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2zM16 2v4M8 2v4M3 10h18',
  exchange: 'M7 3L3 7l4 4M3 7h14M17 21l4-4-4-4M21 17H7',
  goal: 'M6 20.5V4M6 4.75h11.5l-2.75 3.5 2.75 3.5H6',
  limit: 'M4 5h16M12 21V9M7.5 13.5L12 9l4.5 4.5',
  link: 'M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7',
  loan: 'M3 21h18M4 10h16M12 3l8 4.5H4zM6 10v7.5M10 10v7.5M14 10v7.5M18 10v7.5',
  merge: 'M5 4l7 8 7-8M12 12v8M8.5 16.5L12 20l3.5-3.5',
  minus: 'M5 12h14',
  name: 'M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82zM7 7h.01',
  next: 'M9 6l6 6-6 6',
  none: 'M12 3a9 9 0 100 18 9 9 0 000-18zM5.6 5.6l12.8 12.8',
  note: 'M12 20h9M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4z',
  payee: 'M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8z',
  percent:
    'M19 5L5 19M7 4.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM17 14.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z',
  plus: 'M12 5v14M5 12h14',
  previous: 'M15 6l-6 6 6 6',
  receipt: 'M5 3v18l2.4-1.5L9.7 21l2.3-1.5 2.3 1.5 2.3-1.5L19 21V3zM9 8h6M9 12h6',
  repeat: 'M17 1l4 4-4 4M3 11V9a4 4 0 014-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 01-4 4H3',
  shares: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  tags: 'M4 9h16M4 15h16M10 3L8 21M16 3l-2 18',
  time: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3.5 2',
  automatic: 'M13 2L3 14h9l-1 8 10-12h-9l1-8z',
} as const

export type LineIconName = keyof typeof PATHS

const drawn = (path: string, size: number): JSX.Element => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
    <path d={path} />
  </svg>
)

export default function LineIcon(props: { name: LineIconName; size?: number }) {
  return <>{drawn(PATHS[props.name], props.size ?? 20)}</>
}

const SIGNS: readonly (readonly [string, string])[] = [
  ['€', 'M18 6.3a7.5 7.5 0 100 11.4M3.5 10.4h10M3.5 13.6h9'],
  ['$', 'M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6'],
  ['£', 'M18 7c0-5.3-8-5.3-8 0v14M6 21h12M6 13h10'],
  ['¥', 'M12 9.5V21M12 9.5L6 3M12 9.5L18 3M6 15h12M6 11h12'],
]

/** An amount's mark: the sign of its currency, or a banknote for one without a sign drawn here. */
export function AmountMark(props: { currency: string }) {
  const sign = () => shortSymbol(props.currency)
  const path = () => SIGNS.find(([letter]) => sign().includes(letter))?.[1] ?? PATHS.amount
  return <>{drawn(path(), 20)}</>
}

/** The icon of an account's type, as the accounts have it. */
export function AccountMark(props: { type: string; size?: number }) {
  return <>{drawn(accountTypeIcon(props.type), props.size ?? 20)}</>
}

/** A category's own icon, as the lists draw it, in the line's weight. */
export function CategoryMark(props: { name: string; icon?: string | null; size?: number }) {
  return <>{drawn(categoryIconDef(props.name, props.icon).path, props.size ?? 20)}</>
}
