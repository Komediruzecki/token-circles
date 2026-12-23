/**
 * Transfers to check and linked transfers (L4b, shared/transferReviews.ts): API client helpers
 * shared by the Transfers to check page, Import notices, and Transactions Unlink UI.
 *
 * Dry-run preview POSTs append `?dry_run=1` so `readsSentAsPost.ts` treats them as reads and
 * neither `dataVersions` nor `dataChangedEvent` invalidates active pages before the user confirms.
 */
import { apiGet, apiPost } from './api'
import type { SeparateResult } from '../../../shared/joinedLines'
import type {
  TransferDecisionResult,
  TransferReviewItem,
  TransferScanResult,
  UnlinkResult,
} from '../../../shared/transferReviews'

export const TRANSFER_REVIEWS_PATH = '/api/transfer-reviews'

export interface TransferReviewListResponse {
  items: TransferReviewItem[]
  counts: {
    pair: number
    card_wallet: number
    waiting: number
  }
}

export interface DecideReviewBody {
  action: 'link' | 'keep_apart' | 'dismiss'
  to?: number | null
  sameRoute?: boolean
  dryRun?: boolean
}

export interface DecideSectionBody {
  kind: 'pair' | 'card_wallet'
  action: 'link' | 'keep_apart' | 'dismiss'
  dryRun?: boolean
}

export interface ScanReviewsBody {
  dryRun?: boolean
  link?: boolean
}

const drySuffix = (dryRun?: boolean): string => (dryRun ? '?dry_run=1' : '')

/** Open transfer review items for the active profile, grouped by kind counts. */
export function listTransferReviews(): Promise<TransferReviewListResponse> {
  return apiGet<TransferReviewListResponse>(TRANSFER_REVIEWS_PATH)
}

/** Decide a single transfer review item (or its same-route peers when `sameRoute` is true). */
export function decideTransferReview(
  id: number,
  body: DecideReviewBody
): Promise<TransferDecisionResult> {
  return apiPost<TransferDecisionResult>(
    `${TRANSFER_REVIEWS_PATH}/${id}/decide${drySuffix(body.dryRun)}`,
    body
  )
}

/** Decide every open item in one section (`pair` or `card_wallet`) as suggested. */
export function decideTransferSection(body: DecideSectionBody): Promise<TransferDecisionResult> {
  return apiPost<TransferDecisionResult>(
    `${TRANSFER_REVIEWS_PATH}/decide-all${drySuffix(body.dryRun)}`,
    body
  )
}

/** Run the stored-row cleanup pass to link clear duplicate pairs and open ambiguous ones. */
export function scanTransferReviews(body: ScanReviewsBody = {}): Promise<TransferScanResult> {
  return apiPost<TransferScanResult>(`${TRANSFER_REVIEWS_PATH}/scan${drySuffix(body.dryRun)}`, body)
}

/** Split a linked transfer (2+ sources) back into its two transactions. */
export function unlinkTransfer(txId: number, dryRun = false): Promise<UnlinkResult> {
  return apiPost<UnlinkResult>(`/api/transactions/${txId}/unlink${drySuffix(dryRun)}`, {
    dryRun,
  })
}

/** Give a line joined to a payment the person added its own row again (shared/joinedLines.ts). */
export function separateLine(
  txId: number,
  sourceId: number,
  dryRun = false
): Promise<SeparateResult> {
  return apiPost<SeparateResult>(`/api/transactions/${txId}/separate${drySuffix(dryRun)}`, {
    source_id: sourceId,
    dry_run: dryRun,
  })
}

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`)

/** Summary sentence for a completed cleanup scan. */
export function scanOutcomeLine(result: TransferScanResult): string {
  const parts: string[] = []
  if (result.linked > 0) parts.push(`${plural(result.linked, 'pair', 'pairs')} linked`)
  if (result.opened > 0) parts.push(`${plural(result.opened, 'pair', 'pairs')} opened for review`)
  if (parts.length === 0) return 'No unlinked transfer pairs found.'
  const joined = parts.join(', ')
  return `${joined.charAt(0).toUpperCase()}${joined.slice(1)}.`
}

/** Summary sentence for a completed decision (single item, same-route batch, or section bulk). */
export function decisionOutcomeLine(result: TransferDecisionResult): string {
  if (result.linked.length > 0) {
    return result.linked.length === 1
      ? 'Linked into one transfer.'
      : `Linked ${result.linked.length} pairs into transfers.`
  }
  if (result.kept_apart.length > 0) {
    return result.kept_apart.length === 1
      ? 'Kept apart. Future imports will not propose this pair again.'
      : `Kept ${result.kept_apart.length} pairs apart.`
  }
  if (result.dismissed.length > 0) {
    return result.dismissed.length === 1
      ? 'Dismissed.'
      : `Dismissed ${result.dismissed.length} items.`
  }
  return 'Nothing changed.'
}
