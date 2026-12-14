/**
 * A change inside a checked period (L3 soft lock, decision 4). Editing or deleting a row dated on
 * or before an accepted balance check changes that check, so both runtimes refuse it with 409 and
 * `anchor_check_changes`, naming the check and by how much ("This changes your 30 Nov 2026 check by
 * 12.40. Change it anyway?"). The screen asks that question, and only on a yes sends the write
 * again with `confirmCheckChange`.
 */
import { ANCHOR_CHECK_CHANGES } from '../../../shared/balanceAnchors'
import { ApiError } from './apiError'
import { showConfirm } from './confirmStore'

/** What the person kept, when they answered no: nothing was written. */
export const CHECK_KEPT = 'Not saved. Your balance check stays as it was.'

/** Whether `error` is the refusal of a change inside a checked period. */
export function isCheckChange(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 409 && error.code === ANCHOR_CHECK_CHANGES
}

/**
 * Runs `write` once; when it is refused for a checked period, asks, and on a yes runs it again
 * with the confirmation. Answers `kept: true` when the person said no.
 */
export async function withCheckChange<T>(
  write: (confirmCheckChange: boolean) => Promise<T>
): Promise<{ kept: false; value: T } | { kept: true }> {
  try {
    return { kept: false, value: await write(false) }
  } catch (error) {
    if (!isCheckChange(error)) throw error
    const go = await showConfirm(error.message, {
      title: 'Change a checked period?',
      confirmText: 'Change it anyway',
      cancelText: 'Keep my check',
    })
    if (!go) return { kept: true }
    return { kept: false, value: await write(true) }
  }
}
