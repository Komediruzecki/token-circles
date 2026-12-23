/**
 * Hash-route resolution — which page a `#…` fragment selects.
 *
 * Extracted from App.tsx, where the same three lines appeared twice (initial parse and the
 * hashchange listener) and had already drifted: the initial parse sent an empty hash to the
 * dashboard while the listener silently ignored it, so clearing the hash left you wherever you
 * were.
 *
 * The part that needs care is the 404 fallback. Not every hash this app writes names a page:
 * Settings drives its diagnostics panel from `#logs`, and the password-reset screen owns
 * `#reset-password`. Treating "not in the router map" as "not found" turns both into a 404 —
 * the Settings "View Logs" button lands on the error page, and finishing a password reset
 * (which clears the hash) leaves the user staring at one. Those routes are declared here so the
 * catch-all only catches genuinely unknown fragments.
 */
import type { PageName } from '../types/models.js'

/**
 * Fragments that are sub-views of a page rather than pages of their own. They select the page
 * that renders them; the page reads the fragment itself to decide what to show.
 */
const HASH_ALIASES: Record<string, PageName> = {
  logs: 'settings',
  'transfers-to-check': 'transferReviews',
  'transfer-reviews': 'transferReviews',
}

/**
 * Pages whose fragment can name a view below the page, as a path: `#loans/12/compare` is the
 * Loans page showing loan 12, `#progress/4` is Progress showing the fourth circle, and
 * `#import/bank` is Import at its Bank Imports tab (shared/importRoute.ts), and `#carCosts/afford`
 * is Car Costs at Afford. The page reads the rest of the path itself.
 */
const PAGES_WITH_PATHS = new Set<string>(['loans', 'progress', 'import', 'people', 'carCosts'])

/** The route a fragment names, with or without its '#' and query: `#reset-password?token=…`. */
export function hashRouteName(rawHash: string): string {
  return rawHash.replace(/^#/, '').split('?')[0]
}

/**
 * Opens the sign-in screen on the form that sends a reset link (LoginScreen). The "already has an
 * account" mail's Reset password button links here.
 */
export const FORGOT_PASSWORD = 'forgot-password'

/** Public shareable card maker routes, reachable as `/where-it-went` or `/in-the-jar` (or `#...`). */
export const WHERE_IT_WENT = 'where-it-went'
export const IN_THE_JAR = 'in-the-jar'
export type CardRoute = typeof WHERE_IT_WENT | typeof IN_THE_JAR

/**
 * Fragments handled outside the page router entirely, so the active page must be left alone and
 * the period stays off them (periodStore). `reset-password` is rendered by App as a full-screen
 * route before the shell mounts; `forgot-password` is read by the sign-in screen, and a signed-in
 * app just stays where it is.
 */
const NON_PAGE_ROUTES = new Set(['reset-password', FORGOT_PASSWORD, WHERE_IT_WENT, IN_THE_JAR])

/** Whether a route is one of the fragments above, which name no page. */
export function isNonPageRoute(name: string): boolean {
  return NON_PAGE_ROUTES.has(name)
}

/** Which public card route the address names (hash wins over path), or `null` for the main app. */
export function cardRouteOf(
  at: Pick<Location, 'pathname' | 'hash'> = window.location
): CardRoute | null {
  const hash = hashRouteName(at.hash)
  if (hash === WHERE_IT_WENT || hash === IN_THE_JAR) return hash
  const last = at.pathname.split('/').filter(Boolean).at(-1)
  if (last === WHERE_IT_WENT || last === IN_THE_JAR) return last
  return null
}

/** The public card maker: its own path, or the same name as a fragment. */
export function isCardRoute(at: Pick<Location, 'pathname' | 'hash'> = window.location): boolean {
  return cardRouteOf(at) !== null
}

/** The page name a hash fragment selects, or `null` to leave the active page unchanged. */
export function resolvePageFromHash(
  rawHash: string,
  isPage: (name: string) => boolean
): PageName | null {
  // Accepts the fragment with or without '#', and ignores a query suffix (`#transactions?tag=3`).
  const name = hashRouteName(rawHash)
  if (!name) return 'dashboard'
  if (isPage(name)) return name as PageName
  const page = name.split('/')[0]
  if (page !== name && PAGES_WITH_PATHS.has(page) && isPage(page)) return page as PageName
  const alias = HASH_ALIASES[name]
  if (alias) return alias
  if (isNonPageRoute(name)) return null
  return 'notFound'
}

/**
 * Whether the address is `page` with `flag=1` in its query: a link that asks the page to open
 * something, such as Getting started's `#bills?scan=1`. A flag is answered once: it is taken off
 * the address with history.replaceState, which fires no hashchange, so a reload or a later visit
 * does not open the same thing again. The rest of the query (the period) stays.
 */
export function takeHashFlag(page: string, flag: string): boolean {
  const raw = window.location.hash.replace(/^#/, '')
  const q = raw.indexOf('?')
  if (q < 0 || raw.slice(0, q) !== page) return false
  const params = new URLSearchParams(raw.slice(q + 1))
  if (params.get(flag) !== '1') return false
  params.delete(flag)
  const rest = params.toString()
  history.replaceState(history.state, '', rest ? `#${page}?${rest}` : `#${page}`)
  return true
}

/**
 * Reads and consumes a one-shot query parameter `name` from `#page?...` (such as
 * `#budgets?focusCategory=12`), preserving any sibling query params (like `period`) and replacing
 * history without firing hashchange so reloads do not re-trigger the jump.
 */
export function takeHashParam(page: string, name: string): string | null {
  const raw = window.location.hash.replace(/^#/, '')
  const q = raw.indexOf('?')
  if (q < 0 || raw.slice(0, q) !== page) return null
  const params = new URLSearchParams(raw.slice(q + 1))
  const value = params.get(name)
  if (value === null || value === '') return null
  params.delete(name)
  const rest = params.toString()
  history.replaceState(history.state, '', rest ? `#${page}?${rest}` : `#${page}`)
  return value
}

/** Pages whose path names a row: `#loans/12/compare` a loan, the old `#people/12` a person. */
const PATH_NAMES_A_ROW = new Set(['loans', 'people'])

/** What an address may say to another profile: the period, and the Dashboard's view. */
const NAMES_NO_ROW = new Set(['period', 'from', 'to', 'focus'])

/**
 * Takes what names the last profile's rows off the address, as another profile opens: a loan's own
 * page, a tag, an account, the figure a link to Transactions was traced from. The pages are made
 * anew for the profile that opens and read their address again (core/openPages.ts): they would ask
 * it for a row it does not have, or call its entries the last one's figure. The page itself, the
 * period and the Dashboard's view stay. Settings stays open, its tab in the address with it.
 */
export function dropRowsFromAddress(): void {
  const raw = window.location.hash.replace(/^#/, '')
  const q = raw.indexOf('?')
  const path = q < 0 ? raw : raw.slice(0, q)
  const page = path.split('/')[0]
  if (page === 'settings') return
  const params = new URLSearchParams(q < 0 ? '' : raw.slice(q + 1))
  for (const name of [...params.keys()]) if (!NAMES_NO_ROW.has(name)) params.delete(name)
  const query = params.toString()
  const next = `${PATH_NAMES_A_ROW.has(page) ? page : path}${query ? `?${query}` : ''}`
  if (next !== raw) history.replaceState(history.state, '', `#${next}`)
}

/**
 * Sets `name` to `value` in the query of the address while it shows `page`, or takes it off for
 * null: how a page keeps what it shows in the address, such as the tag filter in
 * `#analytics?period=2026-07&tag=3`. The rest of the query (the period) stays. Written with
 * history.replaceState, which fires no hashchange, and only when the address changes. An address
 * that names no route is the Dashboard's, the page the app opens on (resolvePageFromHash); any
 * other page's address is left alone.
 */
export function setHashParam(page: string, name: string, value: string | null): void {
  const raw = window.location.hash.replace(/^#/, '')
  const q = raw.indexOf('?')
  const route = q < 0 ? raw : raw.slice(0, q)
  if (route !== page && !(route === '' && page === 'dashboard')) return
  const params = new URLSearchParams(q < 0 ? '' : raw.slice(q + 1))
  if (value === null) params.delete(name)
  else params.set(name, value)
  const query = params.toString()
  const next = query ? `#${page}?${query}` : `#${page}`
  if (window.location.hash !== next) history.replaceState(history.state, '', next)
}
