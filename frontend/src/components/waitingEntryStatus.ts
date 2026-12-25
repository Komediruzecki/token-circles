/**
 * What the line under a waiting entry says (core/entryQueue.ts): in the review list
 * (WaitingEntriesDialog.tsx) and on the entry's row in Transactions
 * (features/transactionsRedesign/QueuedRows.tsx). A module of its own, so the list's chunk does
 * not take the dialog in with it: the worker's install keeps the dialog as its own chunk for an
 * offline start (src/shellChunks.ts).
 */
import { WAITING } from './waitingEntries.messages'
import type { WaitingEntry } from '../core/entryQueue'

export function entryStatus(entry: WaitingEntry, online: boolean): string {
  if (entry.refused !== undefined) {
    return entry.profileBlocked
      ? WAITING.notThere({ why: entry.refused })
      : WAITING.notSaved({ why: entry.refused })
  }
  return online ? WAITING.toBeSent : WAITING.forConnection
}
