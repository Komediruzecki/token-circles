/**
 * Rows waiting at a balance check (L4a, shared/checkedPeriod.ts), as the screens read and decide
 * them: an import leaves out a row dated inside a checked period, and it waits until the person
 * chooses Import anyway or Skip. The same routes serve both runtimes and the MCP tools.
 */
import { apiGet, apiPost } from './api'
import { withCheckChange } from './checkChange'
import type { CheckedPeriodList, CheckedPeriodResult } from '../../../shared/checkedPeriod'

export const WAITING_PATH = '/api/transfer-reviews/checked-period'

/** Which rows an action takes: some by id, or every row waiting at an account's checks. */
export type WaitingChoice = { ids: number[] } | { account_id: number; as_of_date?: string }

/** The rows waiting at a check, the account's alone when one is given. */
export function listWaiting(accountId?: number): Promise<CheckedPeriodList> {
  return apiGet<CheckedPeriodList>(
    accountId === undefined ? WAITING_PATH : `${WAITING_PATH}?account_id=${accountId}`
  )
}

/**
 * Import anyway. Importing changes the check the rows are dated in, so the first answer asks, in
 * the soft lock's words; on a yes the rows go in. `kept` when the person kept their check.
 */
export function importWaiting(
  choice: WaitingChoice
): Promise<{ kept: false; value: CheckedPeriodResult } | { kept: true }> {
  return withCheckChange((confirmCheckChange) =>
    apiPost<CheckedPeriodResult>(`${WAITING_PATH}/import`, {
      ...choice,
      ...(confirmCheckChange ? { confirmCheckChange: true } : {}),
    })
  )
}

/** Skip: the rows stay out, and later imports skip them too. */
export function skipWaiting(choice: WaitingChoice): Promise<CheckedPeriodResult> {
  return apiPost<CheckedPeriodResult>(`${WAITING_PATH}/skip`, choice)
}

const rows = (n: number) => (n === 1 ? '1 row' : `${n} rows`)

/** What Import anyway did, in one line: "2 rows imported, 1 linked with its transfer." */
export function importedLine(result: CheckedPeriodResult): string {
  const parts: string[] = []
  if (result.imported > 0) parts.push(`${rows(result.imported)} imported`)
  if (result.linked > 0) {
    parts.push(
      `${rows(result.linked)} linked with ${result.linked === 1 ? 'its transfer' : 'their transfers'}`
    )
  }
  if (result.already_in > 0) parts.push(`${rows(result.already_in)} already in`)
  if (parts.length === 0) return 'Nothing imported.'
  const line = parts.join(', ')
  return `${line.charAt(0).toUpperCase()}${line.slice(1)}.`
}

/** What Skip did: "2 rows skipped. Later imports skip them too." */
export function skippedLine(result: CheckedPeriodResult): string {
  if (result.skipped === 0) return 'Nothing skipped.'
  return `${rows(result.skipped)} skipped. Later imports skip ${result.skipped === 1 ? 'it' : 'them'} too.`
}

/** Rows an action left waiting, and why: the first reason, for the person to act on. */
export function stillWaitingLine(result: CheckedPeriodResult): string | null {
  const [first] = result.refused
  if (!first) return null
  return `${rows(result.refused.length)} still ${result.refused.length === 1 ? 'waits' : 'wait'}: ${first.error}`
}

/** What the screens say when the person keeps their check. */
export const IMPORT_KEPT = 'Not imported. Your balance check stays as it was.'
