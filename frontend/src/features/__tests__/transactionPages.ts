/**
 * The Transactions list reads one page at a time (`api.getTransactionPage`). A test written
 * against the whole list (`api.getTransactions`) keeps it through `asOldServer`: the page request
 * answers as a server from before keyset paging does, with the old list, so the page reads every
 * row through getTransactions and cuts its pages itself (transactionPageSource.ts), filters
 * included, with the same selector both runtimes use.
 */
import { vi } from 'vitest'
import { api } from '../../core/api'

export function asOldServer() {
  return vi.spyOn(api, 'getTransactionPage').mockResolvedValue([])
}
