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
import { PAGE_ADD } from './pageAdds.messages'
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

/** An add by its id, with its two names read when they are asked for. */
function named<const Id extends Parameters<typeof PAGE_ADD.label>[0]>(
  id: Id,
  icon: PageAddIcon,
  testId: string
) {
  return {
    id,
    get label() {
      return PAGE_ADD.label(id)
    },
    get thing() {
      return PAGE_ADD.thing(id)
    },
    icon,
    testId,
  } as const
}

/** Every page with adds of its own, and its adds in order: the main one first. */
export const PAGE_ADDS = {
  bills: [
    named('bill', 'bills', 'add-bill-btn'),
    named('subscription', 'subscription', 'add-subscription-btn'),
  ],
  accounts: [named('account', 'accounts', 'add-account-btn')],
  categories: [named('category', 'categories', 'add-category-btn')],
  goals: [named('goal', 'goals', 'add-goal-btn')],
  loans: [named('loan', 'loans', 'add-loan-btn')],
  housing: [named('housing-cost', 'housing', 'add-housing-btn')],
  portfolio: [named('holding', 'portfolio', 'add-holding-btn')],
  retirement: [named('retirement-goal', 'retirement', 'add-retirement-goal-btn')],
  tags: [named('tag', 'tags', 'add-tag-btn')],
  budgets: [named('allocation', 'budgets', 'add-allocation-btn')],
  // Who owes whom has no add in its header: a person is added here, or from the empty page.
  people: [named('person', 'people', 'add-person-btn')],
} as const satisfies { readonly [P in PageName]?: readonly PageAddSpec[] }

const TRANSACTION = named('transaction', 'transactions', 'orbit-add-transaction')

/** The add on every page: last in every fan, and the button itself where a page has no adds. */
export const ADD_TRANSACTION: PageAddSpec & { readonly key: 'T' } = Object.assign(TRANSACTION, {
  key: 'T',
} as const)

/** `add` with what it runs. Its names stay the add's own, read when they are drawn. */
export function runs(add: PageAddSpec, run: () => void): PageAdd {
  return {
    id: add.id,
    get label() {
      return add.label
    },
    get thing() {
      return add.thing
    },
    icon: add.icon,
    testId: add.testId,
    run,
  }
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
 * `page`'s adds with what each runs, in the list's order: the ones `byId` gives a run for. A run
 * for an id the page does not list is left out, as it would be offered nowhere.
 */
export function withRuns(
  page: PageName,
  byId: { readonly [id: string]: (() => void) | undefined }
): readonly PageAdd[] {
  const adds: PageAdd[] = []
  for (const add of pageAddSpecs(page)) {
    const run = byId[add.id]
    if (run) adds.push(runs(add, run))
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
