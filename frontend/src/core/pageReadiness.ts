/**
 * Lightweight page-readiness registry shared by page transitions and the Spotlight guided tour
 * engine.
 */

const visitedPages = new Set<string>()
const readyPages = new Set<string>()
const readyListeners = new Map<string, Set<() => void>>()

/** Pages that invoke `signalPageReady(page)` / `markPageReady(page)` once their first load settles. */
const READINESS_PAGES: ReadonlySet<string> = new Set([
  'dashboard',
  'transactions',
  'accounts',
  'portfolio',
  'budgets',
  'goals',
  'bills',
  'categories',
  'counterparties',
  'analytics',
  'retirement',
  'compound',
  'emergency',
  'rentBuy',
  'grossNet',
  'carCosts',
  'loans',
])

/** Record that `page` has completed its initial load and notify any listeners waiting on it. */
export function markPageReady(page: string): void {
  readyPages.add(page)
  const listeners = readyListeners.get(page)
  if (!listeners) return
  readyListeners.delete(page)
  for (const cb of listeners) cb()
}

/** Record that `page` has been on screen: going back to it waits for nothing. */
export function markPageVisited(page: string): void {
  visitedPages.add(page)
}

/** Whether `page` has been on screen since it was opened. */
export function isPageVisited(page: string): boolean {
  return visitedPages.has(page)
}

/** `page` went, and opens as new when next visited (core/openPages.ts). */
export function forgetPage(page: string): void {
  visitedPages.delete(page)
  readyPages.delete(page)
}

/** Whether `page` has signalled that its initial load is ready. */
export function isPageReady(page: string): boolean {
  return readyPages.has(page)
}

/** Whether `page` is expected to call `markPageReady` / `signalPageReady` on its first load. */
export function expectsPageReadiness(page: string): boolean {
  return READINESS_PAGES.has(page)
}

/**
 * Subscribe to the first readiness signal for `page`. Fires synchronously if `page` is already
 * ready; returns an unsubscribe function.
 */
export function onPageReady(page: string, cb: () => void): () => void {
  if (readyPages.has(page)) {
    cb()
    return () => {}
  }
  const set = readyListeners.get(page) ?? new Set<() => void>()
  set.add(cb)
  readyListeners.set(page, set)
  return () => {
    const current = readyListeners.get(page)
    current?.delete(cb)
    if (current && current.size === 0) readyListeners.delete(page)
  }
}

/** Clear all tracked readiness state (for tests). */
export function resetPageReadiness(): void {
  visitedPages.clear()
  readyPages.clear()
  readyListeners.clear()
}
