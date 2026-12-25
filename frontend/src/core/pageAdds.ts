/**
 * pageAdds — what each page lets a person add from the add button at the bottom right (brand
 * redesign; drawn by components/OrbitAdd).
 *
 * Plain data and pure functions, no framework and no markup, so another client (a phone app) can
 * read the same list.
 *
 * - PAGE_ADDS says which pages have adds of their own and which, in order: an id, its name (a verb
 *   and the thing), the thing alone for the menu, the name of its glyph, and its test id. The page's main add
 *   comes first. The ids are typed per page (PageAddId).
 * - What each add runs is the page's to say as it mounts: core/pageAddsRegistry.ts keeps that,
 *   and `withRuns` puts a page's list and its runs together.
 * - "Add transaction" is not a page's add. The button puts it last on every page with adds of its
 *   own, always in the same place, and a page without any opens the quick entry straight away.
 *
 * At most two adds a page (MAX_PAGE_ADDS): three chips with "Add transaction" is what fits the
 * quarter orbit at the size a finger needs on a phone.
 */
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
  | 'people'

/** One add, as a client shows it. */
export interface PageAddSpec {
  /** Unique on its page. */
  readonly id: string
  /** What it is called: a verb and the thing, in sentence case. */
  readonly label: string
  /** What the menu shows under its icon: the thing alone, since the button already says "Add". */
  readonly thing: string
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
export const PAGE_ADDS = {
  bills: [
    { id: 'bill', label: 'Add bill', thing: 'Bill', icon: 'bills', testId: 'add-bill-btn' },
    {
      id: 'subscription',
      label: 'Add subscription',
      thing: 'Subscription',
      icon: 'subscription',
      testId: 'add-subscription-btn',
    },
  ],
  accounts: [
    {
      id: 'account',
      label: 'Add account',
      thing: 'Account',
      icon: 'accounts',
      testId: 'add-account-btn',
    },
  ],
  categories: [
    {
      id: 'category',
      label: 'Add category',
      thing: 'Category',
      icon: 'categories',
      testId: 'add-category-btn',
    },
  ],
  goals: [{ id: 'goal', label: 'Add goal', thing: 'Goal', icon: 'goals', testId: 'add-goal-btn' }],
  loans: [{ id: 'loan', label: 'Add loan', thing: 'Loan', icon: 'loans', testId: 'add-loan-btn' }],
  housing: [
    {
      id: 'housing-cost',
      label: 'Add housing cost',
      thing: 'Housing cost',
      icon: 'housing',
      testId: 'add-housing-btn',
    },
  ],
  portfolio: [
    {
      id: 'holding',
      label: 'Add holding',
      thing: 'Holding',
      icon: 'portfolio',
      testId: 'add-holding-btn',
    },
  ],
  retirement: [
    {
      id: 'retirement-goal',
      label: 'Add retirement goal',
      thing: 'Retirement goal',
      icon: 'retirement',
      testId: 'add-retirement-goal-btn',
    },
  ],
  tags: [{ id: 'tag', label: 'Add tag', thing: 'Tag', icon: 'tags', testId: 'add-tag-btn' }],
  budgets: [
    {
      id: 'allocation',
      label: 'Add allocation',
      thing: 'Allocation',
      icon: 'budgets',
      testId: 'add-allocation-btn',
    },
  ],
  // Who owes whom has no add in its header: a person is added here, or from the empty page.
  people: [
    {
      id: 'person',
      label: 'Add person',
      thing: 'Person',
      icon: 'people',
      testId: 'add-person-btn',
    },
  ],
} as const satisfies { readonly [P in PageName]?: readonly PageAddSpec[] }

/** The add on every page: last in every fan, and the button itself where a page has no adds. */
export const ADD_TRANSACTION: PageAddSpec & { readonly key: 'T' } = {
  id: 'transaction',
  label: 'Add transaction',
  thing: 'Transaction',
  icon: 'transactions',
  testId: 'orbit-add-transaction',
  key: 'T',
}

/** The pages with adds of their own. */
export type PageWithAdds = keyof typeof PAGE_ADDS

/** The ids of `P`'s adds, so a page that names an add it does not list fails to compile. */
export type PageAddId<P extends PageWithAdds> = (typeof PAGE_ADDS)[P][number]['id']

/** What `P` runs for each of its adds, by id. */
export type PageAddRuns<P extends PageWithAdds> = { readonly [Id in PageAddId<P>]?: () => void }

/** `page`'s adds as listed, in order: none for a page without adds of its own. */
export function pageAddSpecs(page: PageName): readonly PageAddSpec[] {
  return (PAGE_ADDS as { readonly [P in PageName]?: readonly PageAddSpec[] })[page] ?? []
}

/**
 * `page`'s adds with what each runs, in the list's order: the ones `runs` gives a run for. A run
 * for an id the page does not list is left out, as it would be offered nowhere.
 */
export function withRuns(
  page: PageName,
  runs: { readonly [id: string]: (() => void) | undefined }
): readonly PageAdd[] {
  const adds: PageAdd[] = []
  for (const add of pageAddSpecs(page)) {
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
