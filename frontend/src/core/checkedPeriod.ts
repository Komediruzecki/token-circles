/**
 * Rows waiting at a balance check (L4a, shared/checkedPeriod.ts), as the screens read and decide
 * them: an import leaves out a row dated inside a checked period, and it waits until the person
 * chooses Import anyway or Skip. The same routes serve both runtimes and the MCP tools.
 */
import { waitingAtCheckLine } from '../../../shared/checkedPeriod'
import { apiGet, apiPost, formatCurrency } from './api'
import { withCheckChange } from './checkChange'
import type {
  CheckedPeriodItemView,
  CheckedPeriodList,
  CheckedPeriodResult,
} from '../../../shared/checkedPeriod'
import type { WaitingAccountView } from '../../../shared/waitingQuestion'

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

/**
 * Import with the answer to "What does your bank show now?": the checks move with the rows, or
 * they stay as they are. The answer was the person's yes, so keeping them asks nothing again.
 */
export function importAnswered(
  ids: number[],
  check: 'keep' | 'move'
): Promise<CheckedPeriodResult> {
  return apiPost<CheckedPeriodResult>(`${WAITING_PATH}/import`, {
    ids,
    check,
    ...(check === 'keep' ? { confirmCheckChange: true } : {}),
  })
}

/** "Example everyday is €161.00 now.", from an Import anyway's answer, or null when it has none. */
export function balanceNowLine(result: CheckedPeriodResult, accountId: number): string | null {
  const found = result.balances?.find((b) => b.account_id === accountId)
  if (!found) return null
  return `${found.account ?? 'The account'} is ${formatCurrency(found.balance)} now.`
}

/** `list` with the rows `ids` alone, such as those one import left waiting. */
export function onlyRows(list: CheckedPeriodList, ids: ReadonlySet<number>): CheckedPeriodList {
  const items = list.items.filter((item) => ids.has(item.id))
  const checks = list.checks.flatMap((group) => {
    const here = group.item_ids.filter((id) => ids.has(id))
    if (here.length === 0) return []
    const message = waitingAtCheckLine(here.length, group.as_of_date, group.account)
    return [{ ...group, rows: here.length, message, item_ids: here }]
  })
  return { ...list, total: items.length, items, checks }
}

/** The rows waiting at one account's checks, with that account's question and lines. */
export interface WaitingBlock {
  account_id: number
  account: WaitingAccountView | null
  /** One line per check of the account the rows still wait at. */
  lines: string[]
  items: CheckedPeriodItemView[]
}

/**
 * One block per account the rows wait at, the rows `decided` left out: a row that waits at the
 * checks of two accounts is in both.
 */
export function waitingBlocks(
  list: CheckedPeriodList,
  decided: ReadonlySet<number> = new Set()
): WaitingBlock[] {
  const blocks = new Map<number, WaitingBlock>()
  for (const group of list.checks) {
    const ids = group.item_ids.filter((id) => !decided.has(id))
    if (ids.length === 0) continue
    const block = blocks.get(group.account_id) ?? {
      account_id: group.account_id,
      account: list.accounts.find((a) => a.account_id === group.account_id) ?? null,
      lines: [],
      items: [],
    }
    block.lines.push(waitingAtCheckLine(ids.length, group.as_of_date, group.account))
    for (const item of list.items) {
      if (ids.includes(item.id) && !block.items.includes(item)) block.items.push(item)
    }
    blocks.set(group.account_id, block)
  }
  for (const block of blocks.values()) {
    const order = new Map(list.items.map((item, at) => [item.id, at]))
    block.items.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
  }
  return [...blocks.values()]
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
