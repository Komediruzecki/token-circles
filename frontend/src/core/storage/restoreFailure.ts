/**
 * What a restore that failed means, and the words for it: for Restore backup and for a move
 * (moveData.ts).
 */
import { ApiError, plainMessage, WriteUnconfirmedError } from '../apiError'
import { BACKUP } from '../backup.messages'

/**
 * Whether the account may hold the restored data although it did not say so: its answer never came,
 * or it broke off. A refusal (4xx) comes before the Worker changes anything.
 */
export function mayHaveLanded(error: unknown): boolean {
  return (
    error instanceof WriteUnconfirmedError || (error instanceof ApiError && error.status >= 500)
  )
}

/**
 * The runtime's own words, that this browser ran out of room, which only the person can do something
 * about, or `fallback`.
 */
export function restoreFailure(error: unknown, fallback: string): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return BACKUP.noRoom
  return plainMessage(error, fallback)
}
