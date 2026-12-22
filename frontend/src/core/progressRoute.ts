/**
 * Progress's addresses, which reload, back and forward all keep: `#progress` for the page,
 * `#progress/prints` for the page at its prints (first week, phase 4), and one for each thing that
 * opens over it (`SheetView`): a circle, a print, a year in review, all badges, one badge. A query
 * after the path (the period) is not part of the route.
 */
import { hashRouteName } from './hashRoute'
import type { CircleNumber } from '../../../shared/guidance/circles'

/** Whether the address is Progress's, with or without a circle. */
export function isProgressHash(hash: string): boolean {
  return hashRouteName(hash).split('/')[0] === 'progress'
}

/** The circle `#progress/<n>` opens; null for the page itself, or for a circle that is not 1 to 7. */
export function circleFromHash(hash: string): CircleNumber | null {
  const [page, circle, ...rest] = hashRouteName(hash).split('/')
  if (page !== 'progress' || circle === undefined || rest.length > 0) return null
  return /^[1-7]$/.test(circle) ? (Number(circle) as CircleNumber) : null
}

/** The address of a circle's view, or of the page. */
export const circleHash = (circle: CircleNumber | null): string =>
  circle === null ? '#progress' : `#progress/${circle}`

/** What can be open over the page. */
export type SheetView =
  | { kind: 'circle'; circle: CircleNumber }
  /** A print by its first month, 'YYYY-MM', or the next one, still filling in. */
  | { kind: 'print'; from: string }
  /** A calendar year in review. */
  | { kind: 'year'; year: string }
  | { kind: 'badges' }
  | { kind: 'badge'; id: string }

/** The next print's place in `#progress/prints/<month>`. */
export const NEXT_PRINT = 'next'

/** The sheet an address opens; null for the page itself, its prints, or an address of no sheet. */
export function sheetFromHash(hash: string): SheetView | null {
  const circle = circleFromHash(hash)
  if (circle !== null) return { kind: 'circle', circle }
  const [page, part, one, ...rest] = hashRouteName(hash).split('/')
  if (page !== 'progress' || rest.length > 0) return null
  if (part === 'badges') {
    if (one === undefined) return { kind: 'badges' }
    return /^[a-z][a-z0-9-]*$/.test(one) ? { kind: 'badge', id: one } : null
  }
  if (part === 'prints' && one !== undefined) {
    return one === NEXT_PRINT || /^\d{4}-(?:0[1-9]|1[0-2])$/.test(one)
      ? { kind: 'print', from: one }
      : null
  }
  if (part === 'year' && one !== undefined && /^\d{4}$/.test(one))
    return { kind: 'year', year: one }
  return null
}

/** The address of a sheet, or of the page. */
export function sheetHash(view: SheetView | null): string {
  if (view === null) return '#progress'
  switch (view.kind) {
    case 'circle':
      return circleHash(view.circle)
    case 'print':
      return `#progress/prints/${view.from}`
    case 'year':
      return `#progress/year/${view.year}`
    case 'badges':
      return '#progress/badges'
    case 'badge':
      return `#progress/badges/${view.id}`
  }
}

/** The Prints section's address. */
export const PRINTS_HASH = '#progress/prints'

/** The section of the page the address names: 'prints' for `#progress/prints`, else null. */
export function sectionFromHash(hash: string): 'prints' | null {
  const [page, section, ...rest] = hashRouteName(hash).split('/')
  return page === 'progress' && section === 'prints' && rest.length === 0 ? 'prints' : null
}

/**
 * Takes the person to their prints, from a toast or a link. Asked again while the address
 * already names them (scrolled away since), the page is told again, as an address set to itself
 * fires no hashchange.
 */
export function openPrints(): void {
  asked = true
  if (sectionFromHash(window.location.hash) === 'prints') {
    const here = window.location.href
    window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL: here, newURL: here }))
    return
  }
  window.location.hash = PRINTS_HASH
}

/** Set by openPrints until Progress reads it. */
let asked = false

/**
 * Whether openPrints asked for the prints since this was last read; reading clears it. A
 * hashchange from a circle's view to `#progress/prints` is either Back to the list the person
 * left there, or See my print from inside the view, and only this tells them apart.
 */
export function printsAsked(): boolean {
  const was = asked
  asked = false
  return was
}
