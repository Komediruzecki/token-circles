/**
 * What a restore that failed means, and the words for it: for Restore backup and for a move
 * (moveData.ts).
 */
import { ApiError, plainMessage, WriteUnconfirmedError } from '../apiError'

/**
 * Whether the account may hold the restored data although it did not say so: its answer never came,
 * or it broke off. A refusal (4xx) comes before the Worker changes anything.
 */
export function mayHaveLanded(error: unknown): boolean {
  return (
    error instanceof WriteUnconfirmedError || (error instanceof ApiError && error.status >= 500)
  )
}

/** This browser ran out of room, which only the person can do something about. */
export const NO_ROOM =
  'This browser has no room left for your data. Free up some space on this device, then try again.'

/** The runtime's own words, that this browser is full, or `fallback`. */
export function restoreFailure(error: unknown, fallback: string): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return NO_ROOM
  return plainMessage(error, fallback)
}
