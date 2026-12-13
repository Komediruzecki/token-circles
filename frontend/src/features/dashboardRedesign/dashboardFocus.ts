/**
 * Focus presets for the redesigned Dashboard.
 *
 * Five presets: Overview, Spending, Subscriptions, Wealth and Progress.
 * The choice lives in both localStorage (`dashboard_focus`) and the URL hash
 * (`#dashboard?focus=spending`), preserving sibling params such as `tag`, `period`, `from`, `to`.
 */

export const DASHBOARD_FOCUSES = [
  'overview',
  'spending',
  'subscriptions',
  'wealth',
  'progress',
] as const

export type DashboardFocus = (typeof DASHBOARD_FOCUSES)[number]

export const FOCUS_STORAGE_KEY = 'dashboard_focus'

export interface FocusMeta {
  id: DashboardFocus
  label: string
  question: string
}

export const FOCUS_ITEMS: readonly FocusMeta[] = [
  { id: 'overview', label: 'Overview', question: 'How did this period go?' },
  { id: 'spending', label: 'Spending', question: 'Am I on pace?' },
  { id: 'subscriptions', label: 'Subscriptions', question: 'What leaves every month?' },
  { id: 'wealth', label: 'Wealth', question: 'Where is net worth going?' },
  { id: 'progress', label: 'Progress', question: 'What is next?' },
]

export function isDashboardFocus(value: string | null | undefined): value is DashboardFocus {
  return (
    value !== null &&
    value !== undefined &&
    (DASHBOARD_FOCUSES as readonly string[]).includes(value)
  )
}

/** Parse `?focus=` from a hash string when it targets the dashboard (or empty hash). */
export function parseFocusFromHash(rawHash: string): DashboardFocus | null {
  const clean = rawHash.replace(/^#/, '')
  const q = clean.indexOf('?')
  if (q < 0) return null
  const page = clean.slice(0, q)
  if (page && page !== 'dashboard') return null
  const value = new URLSearchParams(clean.slice(q + 1)).get('focus')
  return isDashboardFocus(value) ? value : null
}

/** Read stored focus choice from localStorage, returning null if unset or invalid. */
export function readStoredFocus(): DashboardFocus | null {
  try {
    const value = localStorage.getItem(FOCUS_STORAGE_KEY)
    return isDashboardFocus(value) ? value : null
  } catch {
    return null
  }
}

/** Resolve the initial focus: URL hash wins over localStorage, falling back to 'overview'. */
export function loadInitialFocus(rawHash: string = window.location.hash): DashboardFocus {
  return parseFocusFromHash(rawHash) ?? readStoredFocus() ?? 'overview'
}

/** Write focus into `#dashboard?...`, preserving sibling query params (`tag`, `period`, etc.). */
export function buildFocusHash(rawHash: string, focus: DashboardFocus): string {
  const clean = rawHash.replace(/^#/, '')
  const q = clean.indexOf('?')
  const page = q < 0 ? clean : clean.slice(0, q)
  if (page && page !== 'dashboard') return rawHash
  const params = new URLSearchParams(q < 0 ? '' : clean.slice(q + 1))
  if (focus === 'overview') params.delete('focus')
  else params.set('focus', focus)
  const query = params.toString()
  return query ? `#dashboard?${query}` : '#dashboard'
}

/** Write tag into `#dashboard?...`, preserving sibling query params (`focus`, `period`, etc.). */
export function buildTagHash(rawHash: string, tagId: number | null): string {
  const clean = rawHash.replace(/^#/, '')
  const q = clean.indexOf('?')
  const page = q < 0 ? clean : clean.slice(0, q)
  if (page && page !== 'dashboard') return rawHash
  const params = new URLSearchParams(q < 0 ? '' : clean.slice(q + 1))
  params.delete('tagId')
  if (tagId === null) params.delete('tag')
  else params.set('tag', String(tagId))
  const query = params.toString()
  return query ? `#dashboard?${query}` : '#dashboard'
}

/** Persist focus to localStorage and update the dashboard URL hash without adding a history entry. */
export function persistFocus(focus: DashboardFocus): void {
  try {
    localStorage.setItem(FOCUS_STORAGE_KEY, focus)
  } catch {
    /* ignore storage quota / privacy mode */
  }
  const next = buildFocusHash(window.location.hash, focus)
  if (next !== window.location.hash) {
    history.replaceState(history.state, '', next)
  }
}

/** Update the tag query param in the dashboard URL hash while keeping focus and period params. */
export function persistTagHash(tagId: number | null): void {
  const next = buildTagHash(window.location.hash, tagId)
  if (next !== window.location.hash) {
    history.replaceState(history.state, '', next)
  }
}
