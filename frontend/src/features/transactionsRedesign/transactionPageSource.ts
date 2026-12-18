/**
 * Where the Transactions list's pages come from.
 *
 * The server cuts them (`GET /api/transactions?keyset=1`, shared/transactionPage.ts), in both
 * runtimes. A Worker from before keyset paging ignores `keyset=1` and answers its old list, which
 * happens for a minute while a release reaches the frontend before the Worker, on a pull request's
 * preview against the deployed API, and on a self-hosted server that is behind. Then the list
 * reads every row once, the way the page always did, and cuts the same pages in the browser with
 * the shared selector, so it works the same, only without the server doing the paging.
 */
import { internalTransferGroupIds } from '../../../../shared/crossProfileTransfer'
import { selectTransactionPage } from '../../../../shared/transactionPage'
import type {
  PageLookups,
  TransactionPageAnswer,
  TransactionPageQuery,
} from '../../../../shared/transactionPage'
import type { Transaction } from '../../types/models'
import type { FetchPage } from './transactionPager'

export interface PageSourceDeps {
  /** The page as the API answers it: a keyset answer, or a server's old list. */
  request(query: TransactionPageQuery, signal: AbortSignal): Promise<unknown>
  /** Every row of the list, from a server that predates keyset paging. */
  everyRow(): Promise<Transaction[]>
  /** What the filters need beyond a row's own fields, for those rows. */
  lookups(rows: readonly Transaction[]): Omit<PageLookups<Transaction>, 'nettedGroups'>
  /** The profiles read, for the transfer netting. */
  profileIds(): readonly number[]
}

export interface PageSource {
  fetchPage: FetchPage<Transaction>
  /** Data changed: the next page a fallback cuts reads the rows again. */
  invalidate(): void
  /** True once the server answered with its old list. */
  readonly legacy: boolean
}

export function isKeysetAnswer(answer: unknown): answer is TransactionPageAnswer<Transaction> {
  return (
    typeof answer === 'object' &&
    answer !== null &&
    (answer as { keyset?: unknown }).keyset === true &&
    Array.isArray((answer as { rows?: unknown }).rows)
  )
}

function aborted(): Error {
  const err = new Error('The request was cancelled')
  err.name = 'AbortError'
  return err
}

export function createPageSource(deps: PageSourceDeps): PageSource {
  let legacy = false
  let rows: Promise<Transaction[]> | null = null

  const fromEveryRow = async (query: TransactionPageQuery, signal: AbortSignal) => {
    rows ??= deps.everyRow()
    const held = rows
    let list: Transaction[]
    try {
      list = await held
    } catch (err) {
      if (rows === held) rows = null
      throw err
    }
    if (signal.aborted) throw aborted()
    const here = deps.lookups(list)
    const lookups: PageLookups<Transaction> = {
      ...here,
      // A row's category by the name the server put on the row: the pager cuts its cursors from
      // that name (cursorOf), so the order must follow it too. The categories here can disagree:
      // a household row's category belongs to another profile and is not among them, and a
      // rename after the read leaves the rows on the old name. Ordering by one name and cutting
      // cursors by the other skips or repeats rows.
      categoryOf: (row) => {
        const cat = here.categoryOf(row)
        return typeof row.category_name === 'string' ? { ...cat, name: row.category_name } : cat
      },
      nettedGroups: query.netTransfers
        ? internalTransferGroupIds(list, [...deps.profileIds()])
        : new Set<string>(),
    }
    return selectTransactionPage(list, query, lookups, query.base ?? 'EUR')
  }

  return {
    async fetchPage(query, signal) {
      if (!legacy) {
        const answer = await deps.request(query, signal)
        if (isKeysetAnswer(answer)) return answer
        legacy = true
      }
      return fromEveryRow(query, signal)
    },
    invalidate() {
      rows = null
    },
    get legacy() {
      return legacy
    },
  }
}
