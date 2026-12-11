/**
 * pageAdds — what each page lets a person add from the add button at the bottom right (brand
 * redesign, behind core/redesignGate.ts; drawn by components/OrbitAdd).
 *
 * Plain data and functions, no markup, so another client (a phone app) can read the same list.
 *
 * - PAGE_ADDS says which pages have adds of their own and which, in order: an id, the label the
 *   chip shows (a verb and the thing), the name of its glyph, and its test id. The page's main add
 *   comes first.
 * - A page says what each of its adds runs when it mounts (`usePageAdds`, or `registerPageAdds`)
 *   and takes that back when it goes. Pages stay mounted once visited and are hidden, not removed,
 *   so the list is kept per page and read for the page on screen (`pageAdds`).
 * - "Add transaction" is not a page's add. The button puts it last on every page with adds of its
 *   own, always in the same place, and a page without any opens the quick entry straight away.
 *
 * At most two adds a page (MAX_PAGE_ADDS): three chips with "Add transaction" is what fits the
 * quarter orbit at the size a finger needs on a phone.
 */
import { createSignal, onCleanup } from 'solid-js'
import type { PageName } from '../types/models'

/** A chip's glyph, by name: a page's own glyph, or `subscription` for a recurring charge. */
export type PageAddIcon =
  | 'transactions'
  | 'accounts'
  | 'bills'
  | 'subscription'
  | 'categories'
  | 'goals'
  | 'loans'
  | 'housing'
  | 'portfolio'
  | 'retirement'
  | 'tags'
  | 'budgets'

/** One add, as a client shows it. */
export interface PageAddSpec {
  /** Unique on its page. */
  readonly id: string
  /** What the chip says: a verb and the thing, in sentence case. */
  readonly label: string
  readonly icon: PageAddIcon
  /** The chip's `data-test-id`: the one the page's header button had, where it had one. */
  readonly testId: string
}

/** One add with what it runs, as the page on screen registered it. */
export interface PageAdd extends PageAddSpec {
  readonly run: () => void
}

/** A page's own adds, at most. "Add transaction" comes on top of these. */
export const MAX_PAGE_ADDS = 2

/** Every page with adds of its own, and its adds in order: the main one first. */
export const PAGE_ADDS: { readonly [P in PageName]?: readonly PageAddSpec[] } = {
  bills: [
    { id: 'bill', label: 'Add bill', icon: 'bills', testId: 'add-bill-btn' },
    {
      id: 'subscription',
      label: 'Add subscription',
      icon: 'subscription',
      testId: 'add-subscription-btn',
    },
  ],
  accounts: [{ id: 'account', label: 'Add account', icon: 'accounts', testId: 'add-account-btn' }],
  categories: [
    { id: 'category', label: 'Add category', icon: 'categories', testId: 'add-category-btn' },
  ],
  goals: [{ id: 'goal', label: 'Add goal', icon: 'goals', testId: 'add-goal-btn' }],
  loans: [{ id: 'loan', label: 'Add loan', icon: 'loans', testId: 'add-loan-btn' }],
  housing: [
    { id: 'housing-cost', label: 'Add housing cost', icon: 'housing', testId: 'add-housing-btn' },
  ],
  portfolio: [
    { id: 'holding', label: 'Add holding', icon: 'portfolio', testId: 'add-holding-btn' },
  ],
  retirement: [
    {
      id: 'retirement-goal',
      label: 'Add retirement goal',
      icon: 'retirement',
      testId: 'add-retirement-goal-btn',
    },
  ],
  tags: [{ id: 'tag', label: 'Add tag', icon: 'tags', testId: 'add-tag-btn' }],
  budgets: [
    { id: 'allocation', label: 'Add allocation', icon: 'budgets', testId: 'add-allocation-btn' },
  ],
}

/** The add on every page: last in every fan, and the button itself where a page has no adds. */
export const ADD_TRANSACTION: PageAddSpec & { readonly key: 'T' } = {
  id: 'transaction',
  label: 'Add transaction',
  icon: 'transactions',
  testId: 'orbit-add-transaction',
  key: 'T',
}

/** What a page runs for each of its adds, by id. */
export type PageAddRuns = { readonly [id: string]: (() => void) | undefined }

const [registered, setRegistered] = createSignal<ReadonlyMap<PageName, PageAddRuns>>(new Map())

/**
 * Register what `page`'s adds run. Every id must be one of the page's in PAGE_ADDS: an add that is
 * not in the list would be offered nowhere, and a typo would leave a chip that does nothing.
 * Returns what takes the registration back; a newer registration of the page stays.
 */
export function registerPageAdds(page: PageName, runs: PageAddRuns): () => void {
  const listed = PAGE_ADDS[page] ?? []
  for (const id of Object.keys(runs)) {
    if (!listed.some((add) => add.id === id)) {
      throw new Error(`pageAdds: ${page} has no add "${id}" in PAGE_ADDS`)
    }
  }
  setRegistered((now) => new Map(now).set(page, runs))
  return () => {
    setRegistered((now) => {
      if (now.get(page) !== runs) return now
      const next = new Map(now)
      next.delete(page)
      return next
    })
  }
}

/** `registerPageAdds` for a component: registered as it mounts, taken back when it goes. */
export function usePageAdds(page: PageName, runs: PageAddRuns): void {
  onCleanup(registerPageAdds(page, runs))
}

/**
 * `page`'s adds as registered, in PAGE_ADDS order, with what each runs. Empty for a page without
 * adds of its own, and for one that has not mounted yet. Reactive.
 */
export function pageAdds(page: PageName): readonly PageAdd[] {
  const runs = registered().get(page)
  if (!runs) return []
  const adds: PageAdd[] = []
  for (const add of PAGE_ADDS[page] ?? []) {
    const run = runs[add.id]
    if (run) adds.push({ ...add, run })
  }
  return adds
}

/**
 * What is wrong with a list of page adds, as sentences: more than MAX_PAGE_ADDS on a page, an id
 * or test id used twice, "Add transaction" listed as a page's own, a label that is not a verb and
 * a thing in sentence case. Empty for PAGE_ADDS (tested).
 */
export function pageAddsProblems(table: { readonly [page: string]: readonly PageAddSpec[] }) {
  const problems: string[] = []
  const testIds = new Map<string, string>([[ADD_TRANSACTION.testId, 'Add transaction']])
  for (const [page, adds] of Object.entries(table)) {
    if (adds.length > MAX_PAGE_ADDS) {
      problems.push(
        `${page} lists ${adds.length} adds; at most ${MAX_PAGE_ADDS} fit beside Add transaction`
      )
    }
    const ids = new Set<string>()
    for (const add of adds) {
      if (ids.has(add.id)) problems.push(`${page} lists the id "${add.id}" twice`)
      ids.add(add.id)
      const owner = testIds.get(add.testId)
      if (owner !== undefined)
        problems.push(`${page} reuses the test id "${add.testId}" of ${owner}`)
      testIds.set(add.testId, `${page} ${add.id}`)
      if (add.id === ADD_TRANSACTION.id || add.label === ADD_TRANSACTION.label) {
        problems.push(`${page} lists Add transaction, which the button adds itself`)
      }
      if (!/^Add [a-z][a-z ]*$/.test(add.label)) {
        problems.push(`${page}: "${add.label}" is not "Add" and a thing in sentence case`)
      }
    }
  }
  return problems
}
