/**
 * Headless import flow controller — every piece of state and every action of the
 * import pipeline (method tabs, file/sheet/paste/bank ingestion, column mapping,
 * category review, preview selection, execute) with no rendering attached.
 *
 * The Import page and the onboarding wizard both create one of these and hand it
 * to the shared step components (ImportDataEntry / ImportMappingStep /
 * ImportPreviewStep), so the two surfaces stay behaviorally identical. Must be
 * called inside a component (it creates memos owned by the caller).
 */

import { createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import { plannerRulesOf } from '../../../../shared/bankImport/rulesSpec'
import { classifyCategory } from '../../../../shared/categoryClassifier'
import { compareText } from '../../../../shared/i18n/format'
import {
  accountValues,
  categoryValues,
  freshImportTypes,
  syncTypes,
} from '../../../../shared/importCategoryTypes'
import { mappingByHeader, rememberedImport } from '../../../../shared/importChoices'
import { issueMessagesForLog, skippedRowsForLog } from '../../../../shared/importLogDetails'
import { readImportHandling } from '../../../../shared/importPlan'
import { readSheetUrl } from '../../../../shared/importSourceSchema'
import { IMPORT_SOURCE_MESSAGES } from '../../../../shared/importSourceSchema.messages'
import { IMPORT_UPLOAD_MESSAGES } from '../../../../shared/importUpload.messages'
import { rawOccurrencesOf } from '../../../../shared/transactionSources'
import { apiPut, getLocalCurrency, toast } from '../../core/api'
import { ApiError, apiErrorFrom, plainMessage } from '../../core/apiError'
import { apiFetch } from '../../core/apiFetch'
import {
  activeProfileId,
  profileRequestHeaders,
  rowProfileHeaders,
} from '../../core/apiProfileScope'
import { getProfiles } from '../../core/appStore'
import {
  buildPersonalRulesSpec,
  checkBankImportRulesSpec,
  detectBank,
  hasCustomLocalRules,
  loadCategoryRules,
  loadRuleGroup,
  loadTransferRules,
  processFiles,
  resetBankImportRules,
  resolveTargetAccount,
  rulesForGroup,
  rulesScope,
  rulesUntouchedSinceSync,
  saveCategoryRules,
  saveRuleGroup,
  saveSyncedRules,
  saveTransferRules,
  toDetectInput,
} from '../../core/bankImport'
import { loadBankImportMemory, rememberBankImportChoice } from '../../core/bankImport/memory'
import { savedFormerNames } from '../../core/bankImport/rulesCheck'
import { autoDetectMapping, FIELD_NAMES, resolveHeaderMapping } from '../../core/importMapping'
import { moneyAccounts } from '../../core/moneyAccounts'
import { dayText } from '../../utils/dayText'
import { sameJson } from '../../utils/sameJson'
import { saveFile } from '../../utils/saveFile'
import { createCategoryReview, pickName } from '../categoryReview/review'
import { changeText } from './changeText'
import { factsOf, filingByRow, NO_CATEGORY, NO_FACTS } from './filingRows'
import { importAction as importActionOf } from './importAction'
import {
  filterCounts as filterCountsPure,
  visibleRowIndices as visibleRowIndicesPure,
} from './previewFilter'
import { keptBalances, sentBalances } from './typedBalances'
import type { ImportPlannerRules } from '../../../../shared/bankImport/rulesSpec'
import type { CheckedPeriodList } from '../../../../shared/checkedPeriod'
import type { EditedPart } from '../../../../shared/editedRows'
import type { FilingReason } from '../../../../shared/filing/decide'
import type { RowFiling } from '../../../../shared/filing/planFiling'
import type { ImportTypeHints, ImportValueType } from '../../../../shared/importCategoryTypes'
import type { ImportChoicesRecord } from '../../../../shared/importChoices'
import type { ImportHandling, ImportIssue, ImportIssueAction } from '../../../../shared/importPlan'
import type { Taught, TeachBody } from '../../../../shared/rememberedSchema'
import type {
  BankId,
  BankImportRulesDiff,
  BankImportRulesMode,
  BankImportRulesStrategy,
  CategoryRuleSet,
  StatementMeta,
  TransferRuleSet,
} from '../../core/bankImport'
import type { CategoryRuleDraft } from '../../core/bankImport/rulesCheck'
import type { PickableCategory } from '../categoryReview/review'
import type { FilingFacts } from './filingRows'
import type { PreviewFilter, PreviewRowSets } from './previewFilter'

/** An import stored whose answer broke on the way: its summary and History row are not known. */
const IMPORT_SUMMARY_LOST =
  "Imported, but Token Circles didn't send the summary back, so this import isn't in History to undo. Your transactions list shows what came in."

/** Said when the sheet could not be read for a reason the answer did not name. */
export const SHEET_UNREAD =
  "Couldn't read that sheet. Check it is shared so anyone with the link can view it, and try again."
/** Said when a bank statement can't be filed because the profile's categories could not be read. */
export const BANK_CATEGORIES_UNREAD =
  "Couldn't read your categories, which the rules need to file each row. Try again."

/** A within-batch potential duplicate: `index` is identical to the earlier row `matchIndex`. */
export interface RowDuplicate {
  index: number
  matchIndex: number
}

/**
 * Within-batch potential duplicates: rows whose full (trimmed) content is identical to an
 * EARLIER row in the same import. That covers both the same transaction appearing in two
 * overlapping statement periods AND a genuine same-day repeat the source records identically
 * (multiple same-day bank fees, repeated top-ups — bank data has a date but no time). The
 * first occurrence is kept; every later identical copy is paired with the earlier row it
 * matches so the UI can show the counterpart. These are advisory: the import keeps them by
 * default and the execute-side dedup only skips rows that already exist in the data, so the
 * user just deselects a genuinely accidental copy on review.
 */
export function computeRowDuplicates(rows: string[][]): RowDuplicate[] {
  const seen = new Map<string, number>()
  const dups: RowDuplicate[] = []
  for (let i = 0; i < rows.length; i++) {
    const key = rows[i].map((c) => (c ?? '').trim()).join('\x01')
    const first = seen.get(key)
    if (first !== undefined) dups.push({ index: i, matchIndex: first })
    else seen.set(key, i)
  }
  return dups
}

export interface UploadResult {
  fileId: string
  filename: string
  sheetName: string
  sheetNames: string[]
  headers: string[]
  rows: string[][]
  totalRows: number
  duplicateCount?: number
  duplicateIndices?: number[]
  /** A bank upload's statement line for each row, and its occurrence in its file (processFiles). */
  sourceRows?: string[][]
  occurrences?: (number | null)[]
  /** A bank upload's account each row's statement is of, '' for none (processFiles). */
  statementAccounts?: string[]
  /** A bank upload's bank whose adapter read each row's statement (processFiles). */
  statementBanks?: string[]
  /** Which of a bank upload's files each row is from (processFiles). */
  statementFiles?: number[]
  /** What the keyword rules made of each bank row's category (processFiles). */
  categoryGuesses?: (string | null)[]
}

export interface SheetResult {
  headers: string[]
  rows: string[][]
  sheetNames: string[]
  selectedSheet: string
  duplicateCount?: number
  duplicateIndices?: number[]
}

/**
 * The fields an import request carries for rowIdentities: the lines, and the account and bank each
 * line's statement is of, only for a bank upload.
 */
function withIdentities(identities: RowIdentities): {
  sourceRows?: string[][]
  occurrences: (number | null)[]
  statementAccounts?: string[]
  statementBanks?: string[]
  statementFiles?: (number | null)[]
  categoryGuesses?: (string | null)[]
} {
  return {
    ...(identities.sourceRows ? { sourceRows: identities.sourceRows } : {}),
    occurrences: identities.occurrences,
    ...(identities.statementAccounts ? { statementAccounts: identities.statementAccounts } : {}),
    ...(identities.statementBanks ? { statementBanks: identities.statementBanks } : {}),
    ...(identities.statementFiles ? { statementFiles: identities.statementFiles } : {}),
    ...(identities.categoryGuesses ? { categoryGuesses: identities.categoryGuesses } : {}),
  }
}

/** What each row's source record is matched by, and the statement it is a line of (rowIdentities). */
interface RowIdentities {
  sourceRows: string[][] | null
  occurrences: (number | null)[]
  statementAccounts: string[] | null
  statementBanks: string[] | null
  statementFiles: (number | null)[] | null
  categoryGuesses: (string | null)[] | null
}

export type ImportStep = 'upload' | 'mapping' | 'preview' | 'importing' | 'done'

// Preview-table row filter (view-only): show everything, only within-batch
// duplicates, or only transfers routing into a non-account. Defined with its pure
// helpers and re-exported here so store consumers keep a single import site.
export type { PreviewFilter } from './previewFilter'

export type ImportTab = 'google-sheets' | 'file-upload' | 'paste-csv' | 'bank-imports'

export interface ImportLogEntry {
  id: number
  /** The id the import's transactions carry (Recent Imports' delete undoes them by it). */
  import_id?: string | null
  source: string
  imported: number
  duplicates_skipped: number
  accounts_created: number
  categories_created: number
  details: string | null
  /** The bank formats the session read, joined by commas (shared/bankFormats.ts), or null. */
  bank_formats?: string | null
  created_at: string
}

export interface SyncedBankRulesMeta {
  mode: BankImportRulesMode
  baseGroup: string
  hasStoredRules: boolean
  customCategoryRuleCount: number
  customKeywordCount: number
  effectiveCategoryRuleCount: number
  effectiveKeywordCount: number
  updatedAt: string | null
}

export interface BankRulesImportPreview {
  dryRun: boolean
  strategy: BankImportRulesStrategy
  diff: BankImportRulesDiff
  rules: SyncedBankRulesMeta
}

interface ApiBankImportRulesResponse extends SyncedBankRulesMeta, ImportPlannerRules {
  categoryRules: CategoryRuleSet
  transferRules: TransferRuleSet
  effectiveCategoryRules: CategoryRuleSet
  effectiveTransferRules: TransferRuleSet
}

export interface BankFileRow {
  file: File
  bytes: Uint8Array
  bankId: BankId | null
  confidence: number
  meta: StatementMeta
  targetAccount: string
}

/** The rows one statement gave a processed batch: from `start`, `count` of them. */
export interface BankFileRange {
  file: File
  start: number
  count: number
}

export interface ImportSummary {
  imported: number
  /** Rows that joined a payment the person added, with no row of their own (shared/joinedLines.ts). */
  joined?: number
  /** Rows rejected as invalid (bad date/amount). */
  skipped: number
  /**
   * Rows NOT imported because they already exist (in stored data or earlier in
   * the same import) — the batch dups the user deselected plus the ones the
   * dedup pass caught at execute time.
   */
  duplicatesSkipped: number
  createdAccounts: string[]
  createdCategories: string[]
  source: string
  /**
   * The result in a line, as the Import page heads its after-import card with it: "Imported 12
   * transactions", or "No new transactions. ..." when every row was here before.
   */
  text: string
  /**
   * The bank statements in it (Bank Imports, and setup's statement step): each one's bank, its
   * currency (the base currency when it names none) and the account it went into. Setup places
   * its next statements by them (components/onboarding/statementTargets.ts).
   */
  statements: Array<{ bankId: BankId; currency: string; account: string; accountId: number | null }>
  /** The id the import's transactions and its Recent Imports entry carry. */
  importId: string
  /**
   * For a Google Sheet, the rows its first Sync would bring in once this import is in: rows this
   * import did not send (unticked, or outside the date range) that the import's dedupe would not
   * skip. Counted by a dry run over every row (round 4).
   */
  leftOut: number
  /**
   * What the import said about moves between the person's accounts recorded twice, once from each
   * account: the ones it linked into one transfer, how to fix them when both rows came in, and the
   * pairs left in the transfers to check; '' when there were none. A Sync has no preview, so its
   * card is where this is said.
   */
  mirrored?: string
  /** Transactions it changed, their rows changed in the sheet (shared/editedRows.ts). */
  edited?: number
  /** What it said of the ones that keep what they say though their rows changed. */
  keptEdits?: string[]
  /**
   * After a Sync, what the import said about rows that look like a transaction already here
   * (shared/lookAlikes.ts); '' when there were none, and after an import whose preview said it.
   */
  lookAlike?: string
  /**
   * Rows it brought in without a category: nothing the person's rows say files them, and no pick.
   */
  withoutCategory?: number
  /** What the review taught, written after the rows (shared/rememberedSchema.ts `Taught`). */
  taught?: Taught | null
  /** What the review taught when writing it failed: what Try again sends. */
  teachFailed?: TeachBody | null
  /**
   * Moves between accounts left in Transfers to check for this import (pairs + card/wallet).
   */
  toCheck?: number
  /**
   * Categories the rows filed under as Excluded from totals or Money lent or borrowed whose
   * stored category switch is still off (excluded_counted / loan_not_marked).
   */
  excluded?: ImportIssue[]
  /**
   * Loan rows imported without a person name ("N loan rows have no name yet. Name them in Who owes whom.").
   */
  unnamedLoanRows?: number
  unnamedLoanMessage?: string
  /**
   * Rows it left out because each is dated inside a checked period, by the check they wait at,
   * each with Import anyway and Skip (L4a, shared/checkedPeriod.ts).
   */
  waiting?: CheckedPeriodList | null
}

/**
 * The findings of an import's answer that offer Turn it on: a category set to Excluded from totals
 * or Money lent or borrowed in the import whose stored switch is off (excluded_counted, loan_not_marked).
 */
export function excludedToTurnOn(issues: unknown): ImportIssue[] {
  if (!Array.isArray(issues)) return []
  return (issues as ImportIssue[]).filter(
    (issue) =>
      (issue?.kind === 'excluded_counted' || issue?.kind === 'loan_not_marked') &&
      issue.action?.method === 'PUT'
  )
}

/** A row and the payment the person added that it looks like, as a dry run names them. */
export interface JoinPairView {
  /** The row, by index into the rows the dry run was sent. */
  row: number
  transaction_id: number
  /** Nothing speaks against joining them: they start as Same payment. */
  sure: boolean
  line: { date: string; description: string; amount: number; currency: string }
  transaction: {
    date: string
    description: string
    category_id: number | null
    category: string | null
    /** The category the payment takes from the line, its own saying nothing (shared/joinedLines.ts). */
    filled: { category_id: number; category: string; filed_by: string | null } | null
  }
  /** Why the import files the line where it does, as a filed row says it in the review. */
  reason?: FilingReason
}

/** What a line of the sheet says about its payment, before a change or after it. */
export interface EditedLineView {
  date: string
  description: string
  amount: number
  currency: string
  account: string
}

/** A row changed in the sheet since an import brought it in (shared/editedRows.ts). */
export interface RowEditView {
  /** The row, by index into the rows the dry run was sent. */
  row: number
  source_id: number
  changed: EditedPart
  was: EditedLineView
  line: EditedLineView
  /** Its transaction takes the change; not when it keeps what it says, or says the same already. */
  applies: boolean
}

/** The changed rows of a dry run's answer (shared/editedRows.ts editOutcome), read leniently. */
export function rowEditsOf(data: unknown): RowEditView[] {
  const edits = (data as { edits?: unknown } | null)?.edits
  if (!Array.isArray(edits)) return []
  return edits.filter(
    (edit): edit is RowEditView =>
      typeof edit?.row === 'number' &&
      typeof edit?.source_id === 'number' &&
      typeof edit?.changed === 'string' &&
      typeof edit?.was?.date === 'string' &&
      typeof edit?.line?.date === 'string' &&
      typeof edit?.applies === 'boolean'
  )
}

/** What an import said of transactions that kept what they say though their rows changed. */
export function keptEditsAfterImport(issues: unknown): string[] {
  const kept = new Set(['edit_checked', 'edit_kept', 'edit_transfer'])
  return (Array.isArray(issues) ? (issues as ImportIssue[]) : [])
    .filter((issue) => kept.has(issue?.kind))
    .map((issue) => issue.message)
}

/** The pairs of a dry run's answer (shared/joinedLines.ts joinOutcome), read leniently. */
export function joinPairsOf(data: unknown): JoinPairView[] {
  const read = data as { join_pairs?: unknown; filing?: { rows?: unknown } } | null
  const pairs = read?.join_pairs
  if (!Array.isArray(pairs)) return []
  const filed = new Map<number, FilingReason>()
  for (const row of Array.isArray(read?.filing?.rows) ? (read.filing.rows as RowFiling[]) : []) {
    if (typeof row?.index === 'number' && row.filed?.reason) filed.set(row.index, row.filed.reason)
  }
  return pairs
    .filter(
      (pair): pair is JoinPairView =>
        typeof pair?.row === 'number' &&
        typeof pair?.transaction_id === 'number' &&
        typeof pair?.line?.description === 'string' &&
        typeof pair?.transaction?.description === 'string'
    )
    .map((pair) => ({
      ...pair,
      transaction: { ...pair.transaction, filled: pair.transaction.filled ?? null },
      ...(filed.has(pair.row) ? { reason: filed.get(pair.row) } : {}),
    }))
}

/** What a joining row says in place of a category: "Joins Kino s Anom, 12 Dec". */
export function joinsText(pair: JoinPairView): string {
  return `Joins ${pair.transaction.description}, ${dayText(pair.transaction.date)}`
}

/** What an import's answer says about rows that look like a transaction already here, or ''. */
export function lookAlikesAfterImport(issues: unknown): string {
  const issue = Array.isArray(issues)
    ? (issues as ImportIssue[]).find((found) => found?.kind === 'look_alike')
    : undefined
  return issue?.message ?? ''
}

/** Unnamed loan rows summary from the import response, if any. */
export function unnamedLoansOf(
  issues: unknown,
  count: unknown
): { count: number; message: string } | null {
  const n = typeof count === 'number' && Number.isFinite(count) && count > 0 ? count : 0
  const issue = Array.isArray(issues)
    ? (issues as ImportIssue[]).find((found) => found?.kind === 'unnamed_loan_rows')
    : undefined
  const total = n || (issue?.rows?.length ?? 0)
  if (total <= 0) return null
  const message =
    issue?.message ||
    (total === 1
      ? '1 loan row has no name yet. Name it in Who owes whom.'
      : `${total} loan rows have no name yet. Name them in Who owes whom.`)
  return { count: total, message }
}

/** The rows of an import that wait at a balance check, as its dry run counts them. */
export interface RowsThatWait {
  /** The checks its new rows will wait at. */
  checks: ReadonlyArray<{ rows: number; as_of_date: string; account: string | null }>
  /** How many wait already, from an earlier import. */
  already: number
}

/**
 * The rows an import's answer left waiting at a balance check (L4a): the list it sent, or null
 * when it sent none, or none wait.
 */
export function waitingOf(value: unknown): CheckedPeriodList | null {
  if (!value || typeof value !== 'object') return null
  const list = value as Partial<CheckedPeriodList>
  if (!Array.isArray(list.items) || !Array.isArray(list.checks)) return null
  const total = typeof list.total === 'number' ? list.total : list.items.length
  const accounts = Array.isArray(list.accounts) ? list.accounts : []
  return total > 0 ? { total, items: list.items, checks: list.checks, accounts } : null
}

/** What the page says when a finding asks for a change it does not make. */
export const FINDING_ACTION_REFUSED =
  'Nothing was changed: the Import page only turns on Exclude from totals & charts for a category.'

/**
 * Whether `action` is the one change a finding may ask the page to make: PUT /api/categories/:id
 * with exactly `{ exclude_from_totals: true }`, the switch Turn it on saves.
 */
export function isTurnOnAction(action: unknown): action is ImportIssueAction {
  if (!action || typeof action !== 'object') return false
  const { method, path, body } = action as Record<string, unknown>
  if (method !== 'PUT' || typeof path !== 'string' || !/^\/api\/categories\/\d+$/.test(path)) {
    return false
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const record = body as Record<string, unknown>
  const keys = Object.keys(record)
  if (
    keys.length === 1 &&
    keys[0] === 'exclude_from_totals' &&
    record.exclude_from_totals === true
  ) {
    return true
  }
  if (
    keys.length === 2 &&
    record.holds_loans === true &&
    record.exclude_from_totals === true &&
    keys.every((k) => k === 'holds_loans' || k === 'exclude_from_totals')
  ) {
    return true
  }
  return false
}

/**
 * Runs the action a finding offers, through the route it names: Turn it on saves the category's
 * "Exclude from totals & charts" (and "Holds money lent or borrowed" for loan findings) switch.
 * Any other action is refused before a request goes out.
 * Throws the route's refusal, or the page's own.
 */
export async function runFindingAction(action: ImportIssueAction): Promise<void> {
  if (!isTurnOnAction(action)) throw new ApiError(400, FINDING_ACTION_REFUSED)
  const record = action.body as Record<string, unknown>
  if (record.holds_loans === true) {
    await apiPut(action.path, { holds_loans: true, exclude_from_totals: true })
    return
  }
  await apiPut(action.path, { exclude_from_totals: true })
}

/**
 * The row number to SHOW for a parsed data row.
 *
 * `rows` holds data only — every parser consumes the first record as the header row — so index 0
 * is the SECOND line of the source. Printing `index + 1` therefore named a line one above the one
 * the user had to open: a rejection reported as row 2599 was row 2600 in the sheet. Add the header
 * back so the number matches what the spreadsheet shows down its left edge.
 *
 * Exact for a source with one header row and no blank rows. Wholly empty records are dropped while
 * parsing, and each one dropped above a row shifts that row by one more.
 */
/**
 * Which recognized rows still have no target account, by index.
 *
 * Pure and exported so the rule can be asserted directly: what the import UI colours red has to
 * be exactly what `runBankTransform` refuses on, and the two drifting apart would mean marking
 * the wrong field — or none.
 *
 * Unrecognized rows are excluded on purpose. They are skipped by the transform anyway, so an
 * account on them is not required and demanding one would be a red field the user cannot clear.
 */
export function rowsMissingAccount(
  rows: readonly (Pick<BankFileRow, 'bankId' | 'targetAccount'> & {
    meta?: Pick<StatementMeta, 'accounts'>
  })[]
): number[] {
  return rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => row.bankId !== null && !row.targetAccount && !namesItsAccounts(row))
    .map(({ index }) => index)
}

/**
 * A file that names the account of every row (YNAB's register) imports each row into its own
 * account, so it has no target account to choose.
 */
export function namesItsAccounts(row: { meta?: Pick<StatementMeta, 'accounts'> }): boolean {
  return (row.meta?.accounts?.length ?? 0) > 0
}

export function sourceRowNumber(index: number): number {
  return index + 2
}

/** Up to three names, then how many more: "A, B and C", "A, B, C and 2 more". */
function namesList(names: readonly string[]): string {
  const shown = names.slice(0, 3)
  const more = names.length - shown.length
  if (more > 0) return `${shown.join(', ')} and ${more} more`
  if (shown.length <= 1) return shown[0] ?? ''
  return `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`
}

/**
 * What an import's card says about moves between the person's accounts that came in twice, once
 * from each account (shared/importPlan.ts, mirrored_move): that each pair was linked into one
 * transfer, or how to fix it when both rows came in; the pairs left in the transfers to check
 * (transfer_review); and rows that moved money to or from a sub-account the person has no account
 * for (sub_account_held). '' when the import found none of these.
 */
export function mirroredAfterImport(issues: unknown, linked: number, toCheck: number): string {
  const issue = Array.isArray(issues)
    ? (issues as ImportIssue[]).find((found) => found?.kind === 'mirrored_move')
    : undefined
  const pairs = issue?.pairs?.length ?? 0
  const said: string[] = []
  if (issue && pairs > 0) {
    const accounts = namesList(issue.names ?? [])
    if (linked > 0) {
      said.push(
        pairs === 1
          ? `1 move between your accounts came in twice, once from each account (${accounts}). The two rows were linked into one transfer, so it counts once.`
          : `${pairs} moves between your accounts came in twice, once from each account (${accounts}). Each pair was linked into one transfer, so each move counts once.`
      )
    } else {
      said.push(
        pairs === 1
          ? `1 move between your accounts looks like it came in twice, once from each account (${accounts}). If so, it counts twice in your balances. To fix it, delete this import under Recent imports, import again and choose Link each pair into one transfer in the preview, or list the move once in the sheet.`
          : `${pairs} moves between your accounts look like they came in twice, once from each account (${accounts}). If so, they count twice in your balances. To fix it, delete this import under Recent imports, import again and choose Link each pair into one transfer in the preview, or list each move once in the sheet.`
      )
    }
  }
  if (toCheck > 0) {
    const more = said.length > 0 ? ' more' : ''
    said.push(
      toCheck === 1
        ? `1${more} pair of rows may be one move recorded twice, but not surely enough to link on its own. Both rows came in as they are, and the pair waits in the transfers to check.`
        : `${toCheck}${more} pairs of rows may each be one move recorded twice, but not surely enough to link on their own. The rows came in as they are, and the pairs wait in the transfers to check.`
    )
  }
  const held = Array.isArray(issues)
    ? (issues as ImportIssue[]).find((found) => found?.kind === 'sub_account_held')
    : undefined
  if (held?.message) said.push(held.message)
  return said.join(' ')
}

/**
 * The bank formats an import session read, for its log: the formats of the statements the Bank
 * Imports tab recognised, each once. None for every other tab, which reads a plain table. The
 * runtimes keep the ones they read (shared/bankFormats.ts).
 */
export function importedBankFormats(
  tab: string,
  rows: readonly Pick<BankFileRow, 'bankId'>[]
): BankId[] {
  if (tab !== 'bank-imports') return []
  return [...new Set(rows.flatMap((row) => (row.bankId ? [row.bankId] : [])))]
}

export interface ImportValidationIssue {
  index?: number
  field?: string
  reason: string
  /** `date · description` for the offending row, so the user can search for it in their sheet. */
  label?: string
}

export interface ImportFlowOptions {
  /** Tab preselected on the data-entry step (page default: google-sheets). */
  initialTab?: ImportTab
  /**
   * The page resets to a fresh upload step 3s after a successful import; an
   * embedding wizard advances its own step instead, so it turns this off.
   */
  autoResetAfterImport?: boolean
  /** Fired once per successful (non-dry-run) execute with the result summary. */
  onImported?: (summary: ImportSummary) => void
  /**
   * Awaited as an import starts, before anything is sent: the Import page reads what the accounts
   * hold, to tell afterwards which ones the import touched (ImportBalances.tsx). A failure here
   * stops nothing.
   */
  beforeImport?: () => Promise<void>
}

/**
 * Resolve after the browser has committed a frame, so a spinner/overlay is
 * actually painted before a long synchronous parse (XLSX.read) blocks the main
 * thread. Raced against a short timeout: hidden/backgrounded documents pause
 * rAF entirely, and a paint yield must never turn into a hang — worst case the
 * spinner misses a frame. Falls back to a macrotask in environments without
 * rAF. (Under fake timers, advance 120ms to release it.)
 */
const nextPaint = () =>
  new Promise<void>((resolve) => {
    let settled = false
    const done = () => {
      if (!settled) {
        settled = true
        resolve()
      }
    }
    if (typeof requestAnimationFrame === 'undefined') {
      setTimeout(done, 0)
      return
    }
    requestAnimationFrame(() => requestAnimationFrame(done))
    setTimeout(done, 120)
  })

/** How long the New count waits after a tick or a date change before it asks the dry run. */
export const NEW_ROWS_DEBOUNCE_MS = 250

const RULES_KEPT_HERE = 'Rules were saved locally, but syncing failed. Try again.'

export function createImportFlow(opts: ImportFlowOptions = {}) {
  const [activeImportTab, setActiveImportTab] = createSignal<ImportTab>(
    opts.initialTab ?? 'google-sheets'
  )

  // The profile work in progress is for: an import, a saved sheet's Sync, a sheet being added.
  let workingFor: number | null = null
  const profileHeaders = () =>
    workingFor === null ? profileRequestHeaders('active') : rowProfileHeaders(workingFor)
  /**
   * Runs `work` for the profile it was started on, from its first request to its last, also when
   * another profile opens before it is done. An import sends its line in History, the choices kept
   * for its sheet and the budgets made from it after its rows, and a Sync reads its sheet before
   * them: each named the profile open at that moment, so a switch filed them under the other one.
   */
  const forThisProfile = async <T>(work: (profileId: number) => Promise<T>): Promise<T> => {
    const outer = workingFor
    workingFor ??= activeProfileId()
    try {
      return await work(workingFor)
    } finally {
      workingFor = outer
    }
  }
  /**
   * The profile the running work is for, by name, once another one is open. The page it was started
   * on went with it (core/openPages.ts), so a message says how it ended.
   */
  const leftBehind = (): string | null => {
    if (workingFor === null || workingFor === activeProfileId()) return null
    const id = workingFor
    return getProfiles().find((profile) => profile.id === id)?.name ?? 'Another profile'
  }
  /** A message about the running work, headed with its profile once another one is open. */
  const headed = (message: string): string => {
    const name = leftBehind()
    return name === null ? message : `${name}: ${message}`
  }

  // Step state
  const [activeStep, setActiveStep] = createSignal<ImportStep>('upload')
  // Opt-in: after import, set each historical month's budgets to its spending
  const [setBudgetsFromSpending, setSetBudgetsFromSpending] = createSignal(false)

  // Import session log (what past imports created; written after each successful import)
  const [importLogs, setImportLogs] = createSignal<ImportLogEntry[]>([])
  const loadImportLogs = async () => {
    try {
      const res = await apiFetch('/api/import-logs', { headers: profileHeaders() })
      if (res.ok) {
        const rows = await res.json()
        if (Array.isArray(rows)) setImportLogs(rows as ImportLogEntry[])
      }
    } catch {
      // Log section simply stays empty
    }
  }

  // Undo an import: delete its transactions (server recomputes balances) and the log row.
  // Returns the number of transactions deleted, -1 when it ran but its answer broke on the way (the
  // count is not known), or null on failure.
  const deleteImportLog = async (id: number): Promise<number | null> => {
    let res: Response
    try {
      res = await apiFetch(`/api/import-logs/${id}`, {
        method: 'DELETE',
        headers: profileHeaders(),
      })
    } catch {
      return null
    }
    if (!res.ok) return null
    // Deleted: an answer that broke on the way is no failure (a second try finds nothing).
    const data = (await res.json().catch(() => null)) as { deleted?: number } | null
    if (data === null) return -1
    // No reload here: the delete bumps the history's counter, which the page showing it follows.
    return typeof data.deleted === 'number' ? data.deleted : 0
  }

  // File upload state
  const [uploadResult, setUploadResult] = createSignal<UploadResult | null>(null)
  const [selectedSheet, setSelectedSheet] = createSignal<string>('')
  // The file last uploaded. Neither runtime keeps it, so choosing another of its sheets uploads it
  // again with that sheet's name (shared/importUpload.ts).
  const [uploadedFile, setUploadedFile] = createSignal<File | null>(null)

  // Google Sheets state
  const [sheetUrl, setSheetUrl] = createSignal<string>('')
  const [sheetResult, setSheetResult] = createSignal<SheetResult | null>(null)
  const [sheetNames, setSheetNames] = createSignal<string[]>([])
  // The choices the last import of this sheet's tab made (shared/importChoices.ts), read with the
  // sheet: Map columns, Sync and Fetch & preview start from them. Null for a sheet no import has
  // remembered yet.
  const [rememberedChoices, setRememberedChoices] = createSignal<ImportChoicesRecord | null>(null)

  /**
   * Whether the choices kept for the sheet leave out every column. An import or a Sync keeps them so
   * when the sheet's columns had no names to remember, or when it found none of them.
   */
  const remembersNoColumn = () => {
    const kept = rememberedChoices()?.mapping
    return kept !== undefined && FIELD_NAMES.every(({ key }) => kept[key] === '')
  }

  // Paste CSV state
  const [pastedText, setPastedText] = createSignal('')
  const [pasteDelimiter, setPasteDelimiter] = createSignal<'auto' | 'comma' | 'tab'>('auto')

  // The saved connection the rows come from, when Connected sources drives the flow: its id names
  // the source of every row, as the Worker's daily sync names it (shared/transactionSources.ts).
  const [connectionRef, setConnectionRef] = createSignal<string | null>(null)

  // Bank Imports state
  const [bankFiles, setBankFiles] = createSignal<BankFileRow[]>([])
  /**
   * Whether the per-field errors on the bank rows are showing yet. False until the user actually
   * tries to process, so an untouched form is not covered in red; true from the first failed
   * attempt onward, which is the point at which they have asked and been refused.
   */
  const [showBankFieldErrors, setShowBankFieldErrors] = createSignal(false)

  /**
   * Which rows are missing their target account, by index. Derived rather than stored, so filling
   * one in clears its own error immediately and removing a row cannot leave a stale index behind.
   */
  const bankFilesMissingAccount = (): number[] =>
    showBankFieldErrors() ? rowsMissingAccount(bankFiles()) : []
  const [bankAccounts, setBankAccounts] = createSignal<
    { id: number; name: string; bank_name?: string | null; currency?: string | null }[]
  >([])
  const [bankWarnings, setBankWarnings] = createSignal<string[]>([])
  /**
   * The rows each statement gave the batch last processed, in its order: the statement's file,
   * its first row in `currentRows()` and how many. Setup's statement step counts and dates each
   * file of several from it (FirstImport.tsx).
   */
  const [bankFileRows, setBankFileRows] = createSignal<BankFileRange[]>([])

  // Editable categorization + transfer rules (persisted per profile). Keywords are
  // edited as comma-separated strings for a friendlier input, split on save.
  const [showBankRules, setShowBankRules] = createSignal(false)
  // Stores (not signals) so editing one row's field updates it in place — a signal
  // + .map() would replace the row object and make <For> recreate the DOM node,
  // dropping input focus on every keystroke.
  const [ruleGroup, setRuleGroup] = createSignal(loadRuleGroup())
  const [categoryRuleDraft, setCategoryRuleDraft] = createStore<CategoryRuleDraft[]>([])
  const [transferKeywordDraft, setTransferKeywordDraft] = createSignal('')
  const [counterpartDraft, setCounterpartDraft] = createStore<
    { signature: string; account: string }[]
  >([])
  // The profile the drafts were loaded for. Every surface embedding the flow outlives a profile
  // switch, and drafts loaded under the previous profile are that profile's rules: shown, they are
  // the wrong ones, and saved, they land under the new profile's key.
  let rulesLoadedFor: string | null = null
  /** The profile whose stored rules this flow has read (syncedRulesMeta says which version). */
  let storedRulesSeenFor: string | null = null
  let localRulesDirty = false
  const [syncedRulesMeta, setSyncedRulesMeta] = createSignal<SyncedBankRulesMeta | null>(null)
  const [hasLegacyLocalRules, setHasLegacyLocalRules] = createSignal(false)
  const [rulesSyncError, setRulesSyncError] = createSignal<string | null>(null)
  const [rulesConflict, setRulesConflict] = createSignal<{
    serverData: ApiBankImportRulesResponse
    localCategoryRuleCount: number
    localKeywordCount: number
  } | null>(null)

  const legacyDismissKey = (scope: string) => `bankImportLegacyDismissed:${scope}`
  const isLegacyDismissed = (scope: string): boolean => {
    try {
      return localStorage.getItem(legacyDismissKey(scope)) === '1'
    } catch {
      return false
    }
  }
  const setLegacyDismissed = (scope: string, dismissed: boolean) => {
    try {
      if (dismissed) localStorage.setItem(legacyDismissKey(scope), '1')
      else localStorage.removeItem(legacyDismissKey(scope))
    } catch {
      /* ignore storage errors */
    }
  }
  // Existing category names — powers the category-rule combobox (datalist).
  const [bankCategories, setBankCategories] = createSignal<string[]>([])
  // The profile's categories with their types: a hint for the types Map columns gives a sheet.
  const [knownCategories, setKnownCategories] = createSignal<
    Array<{
      id: number | null
      name: string
      type: string | null
      icon: string | null
      holds_loans?: boolean
    }>
  >([])

  // Column mapping
  const [columnMapping, setColumnMapping] = createSignal<Record<string, number>>({})
  const [categoryTypes, setCategoryTypes] = createSignal<Record<string, ImportValueType>>({})
  // The names whose Category type pill the person picked by hand. The import reads each one's type
  // as their choice, as it reads a role the rule set gives (shared/importPlan.ts); every other type
  // is the default Map columns set. Typed afresh, a file starts with none picked.
  const [pickedTypes, setPickedTypes] = createSignal<ReadonlySet<string>>(new Set<string>())
  const typesAfresh = (types: Record<string, ImportValueType>) => {
    setPickedTypes(new Set<string>())
    setCategoryTypes(types)
  }
  const [accountTypes, setAccountTypes] = createSignal<Record<string, string>>({})
  const [accountBalances, setAccountBalances] = createSignal<Record<string, string>>({})
  const [accountBalanceDates, setAccountBalanceDates] = createSignal<Record<string, string>>({})
  const [universalStartDate, setUniversalStartDate] = createSignal('')

  // Date-range filter for the import: rows whose date falls outside [start, end] are
  // skipped at import time. Empty string = unbounded on that side.
  const [importStartDate, setImportStartDate] = createSignal('')
  const [importEndDate, setImportEndDate] = createSignal('')

  // Preview state
  const [_rows, setRows] = createSignal<string[][]>([])
  const [_headers, setHeaders] = createSignal<string[]>([])
  const [selectedRows, setSelectedRows] = createSignal<Set<number>>(new Set())
  const [currentPage, setCurrentPage] = createSignal(1)
  const [rowsPerPage, setRowsPerPage] = createSignal(50)
  const [duplicateIndices, setDuplicateIndices] = createSignal<number[]>([])
  // Flagged row index -> the earlier row it duplicates (for the "duplicate of row N"
  // counterpart shown in the preview). -1 when the source doesn't expose a counterpart
  // (bank uploads, whose duplicates are precomputed server-side).
  const [duplicateMatches, setDuplicateMatches] = createSignal<Map<number, number>>(new Map())
  // Category-column values with no matching existing category (from the preview's
  // dry-run). The user confirms which to create; unchecked names import uncategorized (B5).
  const [newCategories, setNewCategories] = createSignal<string[]>([])
  // Account-typed values the import would create as new accounts (shown in the preview
  // next to new categories, so it's visible whether e.g. a transfer destination is a new
  // account or matched an existing one).
  const [newAccounts, setNewAccounts] = createSignal<string[]>([])
  const [approvedCategories, setApprovedCategories] = createSignal<Set<string>>(new Set())
  // From the same dry-run: how many rows the dedup pass would skip because they
  // already exist (stored earlier, or repeated within this import). null = the
  // dry-run didn't run / failed, so the preview makes no claim.
  const [existingDuplicates, setExistingDuplicates] = createSignal<number | null>(null)
  // Which rows those are, so a count of what an import adds can leave them out once: a bank
  // statement's repeats of its own rows are already unticked, and also in this list.
  const [existingDuplicateIndices, setExistingDuplicateIndices] = createSignal<number[]>([])
  const [previewValidationIssues, setPreviewValidationIssues] = createSignal<
    ImportValidationIssue[]
  >([])
  // Rows that WILL import but carry something the user should see — a rounded amount, a date the
  // sheet did not supply. Kept apart from the issues above precisely because these do not
  // deselect the row: the transaction lands either way, and the note is how the user knows to
  // look at it.
  const [previewWarnings, setPreviewWarnings] = createSignal<ImportValidationIssue[]>([])
  // What the dry run read differently from the Type column, the moves it found recorded from both
  // accounts, and its notes (shared/importPlan.ts). Row indices are into currentRows().
  const [previewIssues, setPreviewIssues] = createSignal<ImportIssue[]>([])
  // Rows the dry run links into another row's transfer as the second record of the move: their
  // source joins that transfer, and no transaction of their own comes in.
  const [linkedRows, setLinkedRows] = createSignal<number[]>([])
  // The rows that came without a category of their own, by index into currentRows(): what the
  // import files each under, or offers (shared/filing/planFiling.ts). Of the last dry run, so it
  // is what the import of the ticked rows does.
  const [filing, setFiling] = createSignal<ReadonlyMap<number, RowFiling>>(new Map())
  const [filingFacts, setFilingFacts] = createSignal<FilingFacts>(NO_FACTS)
  // The rows that look like a payment the person added, each with that payment, as the dry run of
  // every row names them (shared/joinedLines.ts). Each starts as Same payment when nothing speaks
  // against it, and the person's choice is kept by row and payment while the preview is read again.
  const [joinPairs, setJoinPairs] = createSignal<JoinPairView[]>([])
  // The rows changed in the sheet since an import brought them in, each with the line it replaced
  // (shared/editedRows.ts). An import names them for the rows it sends; unticked, one stays out.
  const [rowEdits, setRowEdits] = createSignal<RowEditView[]>([])
  const changedRows = createMemo(
    () => new Map(rowEdits().flatMap((edit) => (edit.applies ? [[edit.row, edit]] : [])))
  )
  const [joinChoices, setJoinChoices] = createSignal<ReadonlyMap<string, boolean>>(new Map())
  const pairKey = (pair: JoinPairView) => `${pair.row}:${pair.transaction_id}`
  const joinsAsOne = (pair: JoinPairView): boolean => joinChoices().get(pairKey(pair)) ?? pair.sure
  const joinAsOne = (pair: JoinPairView, same: boolean) => {
    setJoinChoices(new Map(joinChoices()).set(pairKey(pair), same))
  }
  const joinAllAsOne = (same: boolean) => {
    setJoinChoices(new Map(joinPairs().map((pair) => [pairKey(pair), same])))
  }
  // The ticked rows that join, by row. An unticked row stays out, as before: nothing of it is kept.
  const joiningRows = createMemo(
    () =>
      new Map(
        joinPairs()
          .filter((pair) => joinsAsOne(pair) && selectedRows().has(pair.row))
          .map((pair) => [pair.row, pair])
      )
  )
  // What the person picks for them on the preview (features/categoryReview), sent with the import.
  // A row that joins a payment asks for no category: it keeps the payment's.
  const review = createCategoryReview(
    () => [...filing().values()].filter((row) => !joiningRows().has(row.index)),
    () => filingFacts().teach
  )
  // Whether the two records of such a move link into one transfer or both import, as the person
  // picked it on this preview. Null until they pick: then the profile's rule set decides, as the
  // dry run reports it. Only this import: the preview and the import send the same choice, so the
  // import does what the preview showed.
  const [mirroredChoice, setMirroredChoice] = createSignal<ImportHandling['mirroredMoves'] | null>(
    null
  )
  // The handling the last dry run read the rows with: the request's, the rule set's, the defaults.
  const [previewHandling, setPreviewHandling] = createSignal<Partial<ImportHandling>>({})
  const mirroredMoves = (): ImportHandling['mirroredMoves'] =>
    mirroredChoice() ?? previewHandling().mirroredMoves ?? 'link'
  // The sheet parts of the profile's rule set (shared/bankImport/rulesSpec.ts): the roles it gives
  // names, which the typing takes, and the types of the accounts an import creates.
  const [ruleParts, setRuleParts] = createSignal<ImportPlannerRules>({})
  const invalidRowSet = createMemo(
    () =>
      new Set(
        previewValidationIssues()
          .map((issue) => issue.index)
          .filter((index): index is number => typeof index === 'number')
      )
  )
  // Which subset of rows the preview table shows. A view-only filter — it never
  // changes which rows import or which are selected, only what's paginated/displayed.
  const [previewFilter, setPreviewFilter] = createSignal<PreviewFilter>('all')
  // The rows the import adds, for the New filter and the import's button: what a dry run of
  // exactly the rows it sends inserts (countNewRows, below). The dry run of every row cannot say
  // it: unticking a row the app already holds, or one side of a linked move, changes what the
  // other rows do, one for one. Null until the first answer for this preview.
  const [newRowIndices, setNewRowIndices] = createSignal<number[]>([])
  const [newRowCount, setNewRowCount] = createSignal<number | null>(null)
  // The last count could not be had (its dry run failed or did not say which rows it inserts):
  // the button still imports the ticked rows, and says so without a number it does not have.
  const [newRowsUnknown, setNewRowsUnknown] = createSignal(false)
  // The rows sent would still be linked into transfers, book pending ones or wait at a balance
  // check, so an import with no new rows still changes something.
  const [sendOtherChanges, setSendOtherChanges] = createSignal(false)
  // How many transactions they change, their rows changed in the sheet.
  const [changedCount, setChangedCount] = createSignal(0)
  // Of those, the ones at a balance check: said before the import, as its count leaves them out.
  const [rowsThatWait, setRowsThatWait] = createSignal<RowsThatWait | null>(null)
  // A recount is on its way (debounced, or asked and not answered yet).
  const [countingNewRows, setCountingNewRows] = createSignal(false)
  // The dry run of every row has answered (invalid rows are unticked by then), and how many times:
  // a new answer is a new preview, which is counted again.
  const [previewSettled, setPreviewSettled] = createSignal(false)
  const [previewVersion, setPreviewVersion] = createSignal(0)
  // Each send set counted, so an answer for an older one is dropped; and the send set the last
  // answer was for, so a send set that comes back to it is not asked again.
  let newRowsAsked = 0
  let countedKey: string | null = null

  // Loading/error
  const [loading, setLoading] = createSignal(false)
  // True only while a dropzone is ingesting files (drop/select → read + sniff,
  // or the upload POST) — drives the inline spinner inside the dropzone itself,
  // as opposed to `loading`, which also covers processing/import execution.
  const [dropProcessing, setDropProcessing] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)
  // Stable id for the current import so a retry after a failed/partial /execute is idempotent
  // server-side (the worker removes rows already inserted for this id). Cleared on reset.
  const [importId, setImportId] = createSignal('')
  const [resultMessage, setResultMessage] = createSignal<{
    type: 'success' | 'error'
    text: string
  } | null>(null)
  /*
   * Success banners announce and then leave. The banner renders at the top of the step, and one
   * that never clears is still sitting there on the NEXT step — "Preview recalculated" hanging
   * over the preview minutes later reads as a stuck page, not a confirmation. Errors are not
   * routed through this: they stay until acted on.
   */
  let resultMessageTimer: ReturnType<typeof setTimeout> | undefined
  const announceResult = (text: string) => {
    setResultMessage({ type: 'success', text })
    clearTimeout(resultMessageTimer)
    resultMessageTimer = setTimeout(() => setResultMessage(null), 6000)
  }

  /**
   * Another import method, from its tab. An error is drawn under the form of the tab that raised
   * it (StepMessage.tsx), so it goes with that tab: kept, a bank file's "Choose a target account"
   * would sit under the Google Sheets link.
   */
  const chooseImportTab = (tab: ImportTab) => {
    if (tab === activeImportTab()) return
    setError(null)
    setActiveImportTab(tab)
  }

  const currentHeaders = () => {
    if (uploadResult()) return uploadResult()!.headers
    if (sheetResult()) return sheetResult()!.headers
    return []
  }

  const currentRows = () => {
    if (uploadResult()) return uploadResult()!.rows
    if (sheetResult()) return sheetResult()!.rows
    return []
  }

  /**
   * What each row's source record is matched by (shared/transactionSources.ts): the line it was
   * read from, a bank statement's own line where the upload kept one (the row itself otherwise),
   * and its occurrence among the identical lines of its file. Counted here over every row, so a
   * row the import leaves out (not picked, a copy, out of the date range) never shifts another's.
   * A bank upload also says which account's statement each row is a line of: a transfer row names
   * both accounts, and only that says which side of the move it records.
   */
  const rowIdentities = (): RowIdentities => {
    const rows = currentRows()
    const upload = uploadResult()
    if (upload?.sourceRows && upload.rows === rows && upload.sourceRows.length === rows.length) {
      return {
        sourceRows: upload.sourceRows,
        occurrences:
          upload.occurrences?.length === rows.length
            ? upload.occurrences
            : rawOccurrencesOf(upload.sourceRows),
        statementAccounts:
          upload.statementAccounts?.length === rows.length ? upload.statementAccounts : null,
        statementBanks:
          upload.statementBanks?.length === rows.length ? upload.statementBanks : null,
        statementFiles:
          upload.statementFiles?.length === rows.length ? upload.statementFiles : null,
        categoryGuesses:
          upload.categoryGuesses?.length === rows.length ? upload.categoryGuesses : null,
      }
    }
    return {
      sourceRows: null,
      occurrences: rawOccurrencesOf(rows),
      statementAccounts: null,
      statementBanks: null,
      statementFiles: null,
      categoryGuesses: null,
    }
  }

  // Rows flagged as within-batch duplicates (identical to an earlier row in this
  // import), memoized as a Set for O(1) lookup in the preview table.
  const duplicateSet = createMemo(() => new Set(duplicateIndices()))

  // Detect unique categories
  const detectCategories = () => categoryValues(currentRows(), columnMapping())

  /**
   * Every distinct Means-of-Payment value, and the Category value of every row the sheet calls a
   * transfer: the values the rows use where an account goes. Most name accounts; freshImportTypes
   * decides which (a refund row often carries its category in Means of Payment).
   *
   * `detectCategories` reads the category column alone, and `categoryTypes` is built from what it
   * returns — so a Means-of-Payment value was never enumerated, never classified, never shown in
   * the mapping step and never created. A transfer's SOURCE comes from that column, so on a
   * profile with no accounts yet every transfer row was rejected for a missing source account,
   * which is precisely what a first import on a new account looks like.
   *
   * A transfer's destination is included for the same reason it needs no marking: there is no
   * reading of "transfer to Groceries" that makes Groceries a category, and a first-time import
   * has no way to have marked it yet.
   */
  const detectAccountValues = () => accountValues(currentRows(), columnMapping())

  /**
   * Every value the mapping step should show a row for: the category column's values, then the
   * account-by-construction ones that appear nowhere else. Without the union the Means-of-Payment
   * accounts were created invisibly — real accounts, but never listed in the table, so no
   * starting balance, no date, and no way to opt out. Order: categories first, extras after, so
   * the table the user already knows does not reshuffle.
   */
  const mappingValues = () => {
    const cats = detectCategories()
    const seen = new Set(cats.map((c) => c.toLowerCase()))
    const extras = detectAccountValues().filter((n) => !seen.has(n.toLowerCase()))
    return [...cats, ...extras]
  }

  /**
   * The Tracking start date goes to every account in the table, the Means of Payment ones too. It
   * read the category column alone, so an account that appears only as a Means of Payment kept no
   * date, and its starting balance was dated on the import day, after the rows it comes before.
   */
  const applyUniversalStartDate = (date: string) => {
    setUniversalStartDate(date)
    if (!date) return
    const types = categoryTypes()
    const dates = { ...accountBalanceDates() }
    for (const name of mappingValues()) {
      if (types[name] === 'account') {
        dates[name] = date
      }
    }
    setAccountBalanceDates(dates)
  }

  const parsePastedData = (text: string) => {
    if (!text.trim()) return
    setLoading(true)
    setError(null)
    try {
      const delim = pasteDelimiter() === 'tab' ? '\t' : pasteDelimiter() === 'comma' ? ',' : ''
      const rows: string[][] = []
      const lines = text.trim().split('\n')
      for (const line of lines) {
        const cols: string[] = []
        let cur = ''
        let inQuotes = false
        for (const ch of line) {
          if (ch === '"') {
            inQuotes = !inQuotes
          } else if (
            (delim && ch === delim) ||
            (!delim && (ch === ',' || ch === '\t') && !inQuotes)
          ) {
            cols.push(cur.trim().replace(/^"|"$/g, ''))
            cur = ''
          } else cur += ch
        }
        cols.push(cur.trim().replace(/^"|"$/g, ''))
        rows.push(cols)
      }
      if (rows.length < 2) {
        setError('Need at least a header row and one data row')
        setLoading(false)
        return
      }
      const headers = rows[0]
      const dataRows = rows.slice(1).filter((r) => r.some((c) => c))
      setUploadResult({
        headers,
        rows: dataRows,
        filename: 'pasted-data.csv',
        fileId: `paste-${Date.now()}`,
        sheetName: 'Pasted',
        sheetNames: ['Pasted'],
        totalRows: dataRows.length,
        duplicateCount: 0,
        duplicateIndices: [],
      })
      setActiveStep('upload')
    } catch {
      setError('Failed to parse pasted data')
    } finally {
      // Missing on the success path before — the "Processing..." overlay stayed up
      // forever and kept "Continue to Preview" disabled after a successful parse.
      setLoading(false)
    }
  }

  /**
   * What the import knows before it reads a row: the profile's accounts and categories, and the
   * roles its rule set gives names.
   */
  const typeHints = (): ImportTypeHints => ({
    accounts: bankAccounts().map((a) => a.name),
    categories: knownCategories(),
    roles: ruleParts().nameRoles,
  })

  /**
   * The type an account this import creates gets: the one chosen in Map columns, else the rule
   * set's for that name, else giro. The import fills a type left out from the rule set the same
   * way (shared/bankImport/rulesSpec.ts importOptionsWithRules), so Map columns shows what it gets.
   */
  const accountTypeOf = (name: string): string => {
    const chosen = accountTypes()[name]
    if (chosen) return chosen
    const key = name.trim().toLowerCase()
    for (const [ruleName, type] of Object.entries(ruleParts().accountTypes ?? {})) {
      if (ruleName.trim().toLowerCase() === key) return type
    }
    return 'giro'
  }

  /** The types a fresh import gives the rows' values (shared/importCategoryTypes.ts). */
  const classifyAfresh = (): Record<string, ImportValueType> =>
    freshImportTypes(currentRows(), columnMapping(), typeHints())

  // Step navigation
  const goToMapping = () => {
    const headers = currentHeaders()
    if (headers.length === 0) return
    // A banner about the previous step must not follow the user onto this one.
    setResultMessage(null)
    setActiveStep('mapping')
    // A sheet an import has brought in before starts from every choice that import made.
    const remembered = rememberedChoices()
    if (remembered && activeImportTab() === 'google-sheets' && sheetResult()) {
      applyRememberedChoices(remembered)
      return
    }
    const mapping = autoDetectMapping(headers)
    setColumnMapping(mapping)

    // Type the rows' values when the category column is auto-detected. New rows start from their
    // own types: without the column found, the last file's stayed, and picking the column keeps the
    // types it finds (handleColumnMappingChange).
    typesAfresh(mapping['category'] !== undefined ? classifyAfresh() : {})
  }

  // Apply a saved source's column mapping (persisted BY HEADER NAME) to the freshly fetched
  // headers, resolving names → indices; fall back to auto-detect when there's no saved mapping or
  // a header vanished. Then restore the saved income/expense/account decisions, or classify
  // afresh. No step navigation — the caller (auto-sync / fetch-&-preview) decides what's next.
  const applySavedMapping = (
    headerMapping?: Record<string, string> | null,
    savedCategoryTypes?: Record<string, ImportValueType> | null
  ) => {
    const headers = currentHeaders()
    if (headers.length === 0) return
    const resolved =
      headerMapping && Object.keys(headerMapping).length > 0
        ? resolveHeaderMapping(headerMapping, headers)
        : autoDetectMapping(headers)
    setColumnMapping(resolved)
    /*
     * A saved decision wins for every value it names; every other value is typed exactly as a
     * fresh import types it. The same rule as the daily cron's (shared/importCategoryTypes.ts),
     * so a row comes in the same whichever syncs it.
     */
    const types = syncTypes(currentRows(), resolved, savedCategoryTypes, typeHints())
    if (types) typesAfresh(types)
  }

  /**
   * Start from the choices the last import of this sheet made (shared/importChoices.ts): its
   * columns, its types with the ones picked by hand, each account's type, starting balance and
   * date, the tracking start date and the handling picked on the preview. A value the sheet gained
   * since is typed as a fresh import types it. The person can change any of them, and this import
   * keeps the change (rememberChoices).
   */
  const applyRememberedChoices = (choices: ImportChoicesRecord) => {
    const headers = currentHeaders()
    if (headers.length === 0) return
    const start = rememberedImport(choices, headers, currentRows(), typeHints())
    setColumnMapping(start.mapping)
    setCategoryTypes(start.categoryTypes ?? {})
    setPickedTypes(new Set(start.pickedCategoryTypes))
    setAccountTypes(start.accountTypes)
    setAccountBalances(keptBalances(start.accountBalances))
    setAccountBalanceDates(start.accountBalanceDates)
    setUniversalStartDate(start.startDate)
    setMirroredChoice(start.handling.mirroredMoves ?? null)
  }

  /**
   * A saved sheet's Sync and Fetch & preview: the choices the last import of the sheet made, else
   * the sheet's own saved mapping and types, as before any import remembered them.
   */
  const applySheetChoices = (
    headerMapping?: Record<string, string> | null,
    savedCategoryTypes?: Record<string, ImportValueType> | null
  ) => {
    const remembered = rememberedChoices()
    if (remembered) applyRememberedChoices(remembered)
    else applySavedMapping(headerMapping, savedCategoryTypes)
  }

  /** The choices kept for the sheet a link names, or null: none kept, or they could not be read. */
  const loadRememberedChoices = async (url: string): Promise<ImportChoicesRecord | null> => {
    try {
      const response = await apiFetch(`/api/import-choices?url=${encodeURIComponent(url)}`, {
        headers: profileHeaders(),
      })
      if (!response.ok) return null
      const data = (await response.json()) as { choices?: ImportChoicesRecord | null } | null
      return data?.choices ?? null
    } catch (err) {
      console.error('Reading the choices of the last import of this sheet:', err)
      return null
    }
  }

  /**
   * Keeps what this import of a sheet chose, for the next import of it, from any screen. Only the
   * memory is lost when it fails: the rows are in either way.
   */
  const rememberChoices = async () => {
    const link = readSheetUrl(sheetUrl())
    if ('error' in link) return
    try {
      const response = await apiFetch('/api/import-choices', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...profileHeaders() },
        body: JSON.stringify({
          url: link.value.url,
          mapping: mappingByHeader(columnMapping(), currentHeaders()),
          category_types: categoryTypes(),
          picked_types: [...pickedTypes()],
          account_types: accountTypes(),
          account_balances: sentBalances(accountBalances()),
          account_balance_dates: accountBalanceDates(),
          start_date: universalStartDate(),
          handling: importHandling(),
          // This import is the check a delete asked for: the next one runs from the choices again.
          check_reason: null,
        }),
      })
      if (!response.ok) {
        console.error('Keeping the choices of this import:', response.status)
        return
      }
      const data = (await response.json().catch(() => null)) as {
        choices?: ImportChoicesRecord | null
      } | null
      if (data?.choices) setRememberedChoices(data.choices)
    } catch (err) {
      console.error('Keeping the choices of this import:', err)
    }
  }

  // The rows the last preview read, by reference: a file read again gives new ones.
  let previewedRows: string[][] | null = null
  const goToPreview = async () => {
    const rows = currentRows()
    if (rows.length === 0) return
    // The summary's Check the columns leads back here, and the ticks start over below. The rows
    // left out as ones already here stay out, as long as it is the same reading of the file.
    const leftOut =
      rows === previewedRows
        ? (lookAlike()?.rows ?? []).filter((index) => !selectedRows().has(index))
        : []
    if (rows !== previewedRows) setJoinChoices(new Map())
    previewedRows = rows
    setResultMessage(null)
    forgetNewRows()
    setActiveStep('preview')
    // Bank imports precompute the copies from the RAW statement rows (shared/bankImport/
    // process.ts copiesIn): a line an earlier file of the batch gave already, or one booking
    // listed twice in its own file. Two equal payments of one day are not flagged. Other sources
    // fall back to a full canonical-row hash.
    const isBank = bankFiles().length > 0
    const dupPairs: RowDuplicate[] = isBank
      ? (uploadResult()?.duplicateIndices ?? []).map((i) => ({ index: i, matchIndex: -1 }))
      : computeRowDuplicates(rows)
    setDuplicateIndices(dupPairs.map((d) => d.index))
    setDuplicateMatches(new Map(dupPairs.map((d) => [d.index, d.matchIndex])))
    const dupSet = new Set(dupPairs.map((d) => d.index))
    // So a flagged bank row is the same charge again, from an overlapping statement: leave it
    // DESELECTED. Other sources have a date and no more, so an identical-looking row may be a genuine
    // repeat (e.g. two same-day bank fees, repeated top-ups); flag it as a POTENTIAL duplicate
    // but keep it SELECTED so it isn't silently dropped — the execute-side dedup only skips
    // rows that already exist in the data, and the user can deselect a true copy on review.
    setSelectedRows(
      new Set<number>(
        isBank ? rows.map((_, i) => i).filter((i) => !dupSet.has(i)) : rows.map((_, i) => i)
      )
    )
    setCurrentPage(1)
    await fetchDryRunPreview()
    const still = new Set(leftOut.filter((index) => lookAlike()?.rows.includes(index)))
    if (still.size > 0) {
      setSelectedRows(new Set([...selectedRows()].filter((index) => !still.has(index))))
    }
  }

  /**
   * Where the rows came from, sent with every execute so each imported row keeps its source: a
   * Google Sheet is `sheet`, anything else a file, named when one file was read. A bank statement
   * read by an adapter is one account's rows, so each records one side of a move.
   */
  const importSource = () => {
    const tab = activeImportTab()
    if (tab === 'google-sheets') return { kind: 'sheet', ref: connectionRef() }
    const statements = bankFiles().filter((r) => r.bankId)
    const ref =
      tab === 'file-upload'
        ? (uploadedFile()?.name ?? null)
        : tab === 'bank-imports' && statements.length === 1
          ? statements[0].file.name
          : null
    return { kind: 'csv', ref, statement: tab === 'bank-imports' }
  }

  // Dry-run the import so the preview can warn honestly: which category-column
  // values would be newly created (B5, user confirms), and how many rows the
  // dedup pass will skip because they already exist — so a re-import of the
  // same statement reads "nothing new here", not a silent 0.
  const fetchDryRunPreview = async () => {
    setPreviewSettled(false)
    setExistingDuplicates(null)
    setExistingDuplicateIndices([])
    setPreviewIssues([])
    setLinkedRows([])
    setJoinPairs([])
    setRowEdits([])
    setFiling(new Map())
    try {
      // `dry_run` in the body is what the server reads. The same flag in the URL is for the
      // client: apiFetch never sees a body, and without it every preview counted as an import and
      // invalidated everything a transaction write does (core/dataVersions.ts).
      const res = await apiFetch('/api/import/execute?dry_run=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...profileHeaders() },
        body: JSON.stringify({
          rows: currentRows(),
          ...withIdentities(rowIdentities()),
          mapping: columnMapping(),
          categoryTypes: categoryTypes(),
          pickedCategoryTypes: [...pickedTypes()],
          accountTypes: accountTypes(),
          accountBalances: sentBalances(accountBalances()),
          accountBalanceDates: accountBalanceDates(),
          defaultCurrency: getLocalCurrency(),
          handling: importHandling(),
          source: importSource(),
          // The preview sends every row, so a line it has none of is gone from the sheet.
          edits: 'sure',
          dry_run: true,
        }),
      })
      const data = await res.json()
      const issues: ImportValidationIssue[] = [
        ...(Array.isArray(data?.skipped_items) ? data.skipped_items : []),
        ...(Array.isArray(data?.validation_errors) ? data.validation_errors : []),
      ]
      setPreviewValidationIssues(issues)
      // What the bank adapters skipped or changed while reading the files was said on the upload
      // step, which is gone by now: the preview is where the rows are checked, so it says it too.
      const bankNotes: ImportValidationIssue[] =
        bankFiles().length > 0 ? bankWarnings().map((reason) => ({ reason })) : []
      setPreviewWarnings([...bankNotes, ...(Array.isArray(data?.warnings) ? data.warnings : [])])
      const invalidIndices = new Set(
        issues
          .map((issue) => issue.index)
          .filter((index): index is number => typeof index === 'number')
      )
      if (invalidIndices.size > 0) {
        setSelectedRows(
          new Set([...selectedRows()].filter((rowIndex) => !invalidIndices.has(rowIndex)))
        )
      }
      if (!res.ok) {
        setNewCategories([])
        setApprovedCategories(new Set<string>())
        setNewAccounts([])
        setExistingDuplicates(null)
        return
      }
      // Offered as both importers offer them. A value marked as an account is left out there
      // when it is one on the rows that use it (a transfer's destination, or the account of a
      // row with no Means of Payment) and kept when it is the category of a row paid from
      // another account. Dropping every marked value here left that row uncategorised whenever
      // another new category gated the run.
      const list: string[] = Array.isArray(data?.new_categories) ? data.new_categories : []
      setNewCategories(list)
      setApprovedCategories(new Set(list))
      setNewAccounts(Array.isArray(data?.new_accounts) ? data.new_accounts : [])
      setExistingDuplicates(typeof data?.duplicates === 'number' ? data.duplicates : null)
      setExistingDuplicateIndices(
        Array.isArray(data?.duplicate_indices)
          ? data.duplicate_indices.filter(
              (index: unknown): index is number => typeof index === 'number'
            )
          : []
      )
      setPreviewIssues(Array.isArray(data?.issues) ? (data.issues as ImportIssue[]) : [])
      setJoinPairs(joinPairsOf(data))
      setRowEdits(rowEditsOf(data))
      setPreviewHandling(readImportHandling(data?.handling))
      setFiling(filingByRow(data, (index) => index))
      setFilingFacts(factsOf(data))
      setLinkedRows(
        Array.isArray(data?.linked_indices)
          ? data.linked_indices.filter(
              (index: unknown): index is number => typeof index === 'number'
            )
          : []
      )
    } catch {
      // Non-fatal: fall back to auto-create-all (no approvedCategories sent on
      // import) and no duplicate claim.
      setNewCategories([])
      setApprovedCategories(new Set<string>())
      setNewAccounts([])
      setExistingDuplicates(null)
      setPreviewValidationIssues([])
    } finally {
      setPreviewVersion((version) => version + 1)
      setPreviewSettled(true)
    }
  }

  /** What the preview's Category cell of a row says when the import works its category out. */
  const categoryCell = (index: number): string | null => {
    const joins = joiningRows().get(index)
    if (joins) return joinsText(joins)
    const row = filing().get(index)
    if (!row) return null
    const pick = review.byRow().get(index)
    if (pick) return pickName(pick, pickable()) || NO_CATEGORY
    return row.filed?.category.name ?? row.given ?? NO_CATEGORY
  }

  /** The column of the sheet each thing that can change stands in. */
  const editedColumn: Record<EditedPart, string> = {
    date: 'date',
    amount: 'amount',
    description: 'description',
    account: 'means_of_payment',
  }
  /** What the app has where the row's cell in that column changed in the sheet; else null. */
  const cellWas = (index: number, column: number): string | null => {
    const edit = changedRows().get(index)
    if (!edit || columnMapping()[editedColumn[edit.changed]] !== column) return null
    return changeText(edit).was
  }

  const categoryKey = (type: string | null, name: string) => `${type}|${name.trim().toLowerCase()}`
  /** The profile's categories a review can pick, and the ones the rows' own cells make. */
  const heldCategories = createMemo((): PickableCategory[] => {
    const known: PickableCategory[] = knownCategories().filter(
      (category) => category.type === 'expense' || category.type === 'income'
    )
    const names = new Set(known.map(({ type, name }) => categoryKey(type, name)))
    const made = [...approvedCategories()].flatMap((name): PickableCategory[] => {
      const type = categoryTypes()[name] ?? 'expense'
      if (type !== 'expense' && type !== 'income') return []
      return names.has(categoryKey(type, name)) ? [] : [{ id: null, name, type }]
    })
    return [...known, ...made]
  })
  /** The categories only the person's picks make: named in the review, or offered and not here yet. */
  const pickedCategories = createMemo(
    (): PickableCategory[] => {
      const names = new Set(heldCategories().map(({ type, name }) => categoryKey(type, name)))
      const made: PickableCategory[] = []
      for (const payee of [...review.open(), ...review.filed()]) {
        const pick = review.pickOf(payee)
        if (!pick || !('name' in pick)) continue
        const key = categoryKey(payee.type, pick.name)
        if (names.has(key)) continue
        names.add(key)
        made.push({ id: null, name: pick.name, type: payee.type })
      }
      return made
    },
    [],
    { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) }
  )
  /** What a review can pick from: one named for one payee is there for the next. */
  const pickable = createMemo(() => [...heldCategories(), ...pickedCategories()])

  // The handling this import sends: only what the person picked on the preview, so the profile's
  // rule set, then the importer's defaults, decide the rest.
  const importHandling = (): Partial<ImportHandling> => {
    const choice = mirroredChoice()
    return choice ? { mirroredMoves: choice } : {}
  }

  // "Import both rows of each pair" and back to linking. Changes this preview, which is asked
  // again, and the import that follows it. An import of a sheet remembers it for the next import
  // of that sheet (rememberChoices).
  const setMirroredMovesAndPreview = async (choice: ImportHandling['mirroredMoves']) => {
    if (choice === mirroredMoves()) return
    setMirroredChoice(choice)
    await fetchDryRunPreview()
  }

  /**
   * A finding's action on the preview (Turn it on): run, then the dry run again, so the preview
   * shows the import as it now goes. False when the route refused; a toast says why.
   */
  const runPreviewAction = async (issue: ImportIssue): Promise<boolean> => {
    if (!issue.action) return false
    try {
      await runFindingAction(issue.action)
    } catch (err) {
      toast(plainMessage(err, 'The category was not changed. Try again.'), 'error')
      return false
    }
    await fetchDryRunPreview()
    return true
  }

  const toggleApprovedCategory = (name: string, checked: boolean) => {
    const next = new Set(approvedCategories())
    if (checked) next.add(name)
    else next.delete(name)
    setApprovedCategories(next)
  }

  const resetForm = () => {
    setActiveStep('upload')
    forgetNewRows()
    setUploadResult(null)
    setUploadedFile(null)
    setSheetResult(null)
    setSelectedSheet('')
    setSheetUrl('')
    // The tabs of the sheet just read go with its link: kept, they offered "Sheet1" under an empty
    // link after an import, and choosing it said the link was missing (maff, 19 Nov).
    setSheetNames([])
    setRememberedChoices(null)
    setColumnMapping({})
    typesAfresh({})
    setNewCategories([])
    setNewAccounts([])
    setApprovedCategories(new Set<string>())
    setExistingDuplicates(null)
    setExistingDuplicateIndices([])
    setPreviewValidationIssues([])
    setPreviewIssues([])
    setLinkedRows([])
    setJoinPairs([])
    setJoinChoices(new Map())
    setFiling(new Map())
    setFilingFacts(NO_FACTS)
    review.reset()
    setMirroredChoice(null)
    setPreviewHandling({})
    setRows([])
    setHeaders([])
    setSelectedRows(new Set<number>())
    setCurrentPage(1)
    setError(null)
    setResultMessage(null)
    setImportId('')
    setConnectionRef(null)
    // The starting balances and dates belong to the file they were offered or typed for. Kept,
    // they went to the next file's accounts of the same name, and blocked that file's own offer
    // (offerStartingBalances fills only empty fields), where setup shows no field to check.
    setAccountBalances({})
    setAccountBalanceDates({})
    // So do the rest of the preview's options. The bank summary goes straight from a file to its
    // import and never shows the preview, so a date range, a budget backfill, an account type or
    // a tracking start date kept from one file was applied to the next where nobody could see it.
    setAccountTypes({})
    setUniversalStartDate('')
    setImportStartDate('')
    setImportEndDate('')
    setSetBudgetsFromSpending(false)
    // Clear Bank Imports state so a fresh import doesn't inherit stale files/warnings
    // and the preview's rules editor is gated correctly by bankFiles().length.
    setBankFiles([])
    setBankFileRows([])
    setBankWarnings([])
    setShowBankRules(false)
  }

  // File upload. Both runtimes answer the file's header row, the rows under it as text, and its
  // sheets (shared/importUpload.ts); local-first used to answer an upload session instead, and the
  // upload stopped here with "Cannot read properties of undefined (reading '0')".
  const handleFileUpload = async (
    file: File,
    sheetName?: string,
    options?: { rethrow?: boolean }
  ) => {
    const rethrow = options?.rethrow ?? false
    setLoading(true)
    setDropProcessing(true)
    setError(null)
    setResultMessage(null)

    try {
      // In serverless mode this POST is routed in-process to a synchronous
      // XLSX parse — same paint yield as the bank path so the spinner shows.
      await nextPaint()
      const formData = new FormData()
      formData.append('file', file)
      if (sheetName) formData.append('sheetName', sheetName)

      const response = await apiFetch('/api/import/upload', {
        method: 'POST',
        headers: profileHeaders(),
        body: formData,
      })
      // A refusal names the file field (shared/importUpload.ts): thrown for a form to mark it.
      if (!response.ok) throw await apiErrorFrom(response)

      const data = (await response.json()) as {
        headers: string[]
        rows: string[][]
        selectedSheet: string
        sheetNames: string[]
      }

      setUploadedFile(file)
      setUploadResult({
        fileId: '',
        filename: file.name,
        sheetName: data.selectedSheet,
        sheetNames: data.sheetNames,
        headers: data.headers,
        rows: data.rows,
        totalRows: data.rows.length,
      })
      setSelectedSheet(data.selectedSheet)
      setHeaders(data.headers)
      setRows(data.rows)
      // On to the mapping step with the columns detected, as a pasted CSV and a Google Sheet go.
      goToMapping()
    } catch (err) {
      if (rethrow) throw err
      setError(err instanceof ApiError ? err.message : IMPORT_UPLOAD_MESSAGES.unreadable)
    } finally {
      setLoading(false)
      setDropProcessing(false)
    }
  }

  /**
   * Forgets the file read before, as soon as another is picked: whether or not the new one is
   * read, the old one's sheet and the way on to the mapping step are not left on the page.
   */
  const clearUpload = () => {
    setUploadResult(null)
    setUploadedFile(null)
    setSelectedSheet('')
    setHeaders([])
    setRows([])
  }

  /**
   * Uploads `file` for the mapping step, and throws when it is not read: an ApiError naming the
   * `file` field for a refusal, for the Import page's form to mark (uploadForm.ts).
   */
  const uploadFile = (file: File) => handleFileUpload(file, undefined, { rethrow: true })

  /**
   * Reads `file` as File Upload reads a chosen one, for a file that comes from elsewhere (the setup
   * wizard hands over one it could not import): on to the mapping step when it reads, and in the
   * flow's error, under the drop area (StepMessage.tsx), when it does not.
   */
  const readFile = (file: File) => {
    clearUpload()
    return handleFileUpload(file)
  }

  /** Read another sheet of the uploaded workbook: the file goes up again, with the sheet named. */
  const chooseUploadedSheet = (sheetName: string) => {
    const file = uploadedFile()
    if (!file || sheetName === selectedSheet()) return
    void handleFileUpload(file, sheetName)
  }

  const handleFileSelect = (event: Event) => {
    const target = event.target as HTMLInputElement
    const file = target.files?.[0]
    if (!file) return
    clearUpload()
    void handleFileUpload(file)
  }

  const handleDragOver = (event: DragEvent) => {
    event.preventDefault()
  }

  const handleDrop = (event: DragEvent) => {
    event.preventDefault()
    const file = event.dataTransfer?.files[0]
    if (!file) return
    clearUpload()
    void handleFileUpload(file)
  }

  // ---- Bank Imports ----
  // An account made in place from a statement's account picker. Listed at once, so the picker can
  // select it straight away: on the Import page the create's own write reloads the list, and
  // fetching it here as well was a second request for one write; the onboarding wizard does not
  // follow account writes, and learns of the account this way alone.
  const addBankAccount = (account: { id: number; name: string }) => {
    setBankAccounts((list) =>
      list.some((a) => a.id === account.id) ? list : [...list, { ...account, bank_name: null }]
    )
  }

  const loadBankAccounts = async () => {
    try {
      const res = await apiFetch('/api/accounts', { headers: profileHeaders() })
      if (!res.ok) return
      const list = await res.json()
      if (Array.isArray(list)) {
        // An import's rows go into accounts money moves through, never a home or a car.
        setBankAccounts(
          moneyAccounts(list as Array<Record<string, unknown> & { id: number }>).map((a) => ({
            id: a.id as number,
            name: a.name as string,
            bank_name: (a.bank_name as string) ?? null,
            currency: typeof a.currency === 'string' ? a.currency : null,
          }))
        )
      }
    } catch {
      // Account picker simply falls back to manual entry
    }
  }

  // Detect the bank + sniff metadata for one file, then best-effort resolve the
  // target account (remembered choice → IBAN/name heuristic).
  const analyzeBankFile = async (file: File): Promise<BankFileRow> => {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const det = detectBank(toDetectInput(file.name, bytes))
    let meta: StatementMeta = {}
    if (det) {
      try {
        meta = (await det.adapter.parse(bytes, file.name)).meta
      } catch {
        // Metadata is best-effort; parsing runs again at process time
      }
    }
    const targetAccount = det
      ? (resolveTargetAccount(
          det.adapter.id,
          meta,
          file.name,
          bankAccounts(),
          loadBankImportMemory()
        ) ?? '')
      : ''
    return {
      file,
      bytes,
      bankId: det?.adapter.id ?? null,
      confidence: det?.confidence ?? 0,
      meta,
      targetAccount,
    }
  }

  const addBankFiles = async (files: FileList | File[]) => {
    setError(null)
    // Snapshot synchronously — a DataTransfer file list is only guaranteed
    // valid during the drop event.
    const snapshot = Array.from(files)
    if (snapshot.length === 0) return
    // Reading + sniffing a large statement takes a moment; show the loading
    // overlay instead of appearing to ignore the drop. allSettled + the catch
    // below also fix the original silent failure: a rejected analysis used to
    // vanish into a void'ed promise, so the UI simply never reacted and only a
    // second drop "worked".
    setLoading(true)
    setDropProcessing(true)
    try {
      // Let the spinner paint before the synchronous XLS/CSV sniffing starts.
      await nextPaint()
      const results = await Promise.allSettled(snapshot.map(analyzeBankFile))
      const analyzed = results
        .filter((r): r is PromiseFulfilledResult<BankFileRow> => r.status === 'fulfilled')
        .map((r) => r.value)
      const failed = results
        .map((r, i) => (r.status === 'rejected' ? snapshot[i].name : null))
        .filter((name): name is string => name !== null)
      if (failed.length > 0) {
        setError(
          `Could not read ${failed.join(', ')}. Try dropping the file${failed.length === 1 ? '' : 's'} again.`
        )
      }
      if (analyzed.length > 0) {
        // Functional update: two quick drops both await here, so read the latest
        // list at commit time rather than a stale snapshot (else the second drop
        // clobbers the first).
        setBankFiles((prev) => [...prev, ...analyzed])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read the dropped files')
    } finally {
      setLoading(false)
      setDropProcessing(false)
    }
  }

  const handleBankFileSelect = (event: Event) => {
    const target = event.target as HTMLInputElement
    if (target.files?.length) void addBankFiles(target.files)
    target.value = ''
  }

  const handleBankDrop = (event: DragEvent) => {
    event.preventDefault()
    if (event.dataTransfer?.files?.length) void addBankFiles(event.dataTransfer.files)
  }

  const updateBankFile = (idx: number, patch: Partial<BankFileRow>) => {
    setBankFiles(bankFiles().map((r, i) => (i === idx ? { ...r, ...patch } : r)))
  }
  const removeBankFile = (idx: number) => {
    setBankFiles(bankFiles().filter((_, i) => i !== idx))
  }

  // Parse + transform every recognized file into the canonical table, then hand
  // off to the existing mapping step (which the user confirms/remaps).
  // Core bank transform shared by "Process" (upload) and "Recalculate" (preview):
  // validate the recognized files, run the adapters through the given rules (or the
  // persisted ones), and return the canonical table. Returns null on validation
  // failure (after surfacing the error). Throws propagate to the caller's try.
  const runBankTransform = async (rulesOverride?: {
    categoryRules: CategoryRuleSet
    transferRules: TransferRuleSet
  }) => {
    // Callers set `loading` right before this; give the overlay a frame to
    // paint before the adapters' synchronous parsing (XLSX.read) blocks.
    await nextPaint()
    const recognized = bankFiles().filter((r) => r.bankId)
    if (recognized.length === 0) {
      setError('None of the files were recognized as a supported bank statement')
      return null
    }
    if (rowsMissingAccount(bankFiles()).length > 0) {
      // The summary at the top of the page stays — it is useful on a wide screen — but on a phone
      // it is above the fold the user is nowhere near, so the rows themselves have to say which
      // one is wrong.
      setShowBankFieldErrors(true)
      setError('Choose a target account for every recognized file')
      return null
    }
    setShowBankFieldErrors(false)
    // The space's categories: their names for the rules' former names, their types to keep an
    // expense out of a category only income goes under (shared/bankImport/classify.ts).
    const categories = await importCategoryList()
    const categoryNames = categories.map((c) => c.name)
    const knownAccounts = bankAccounts().map((a) => a.name)
    const categoryRules = rulesOverride?.categoryRules ?? loadCategoryRules()
    const stored = rulesOverride?.transferRules ?? loadTransferRules()
    // The user's own account names always count as transfer endpoints, on top of
    // whatever they configured in the rules editor.
    const transferRules = {
      ...stored,
      ownAccounts: Array.from(new Set([...stored.ownAccounts, ...knownAccounts])),
    }
    const result = await processFiles(
      recognized.map((r) => ({
        filename: r.file.name,
        bytes: r.bytes,
        bankId: r.bankId!,
        targetAccount: r.targetAccount,
      })),
      {
        categoryRules,
        categoryNames,
        categories,
        transferRules,
        knownAccounts,
        xlsx: () => import('xlsx'),
      }
    )
    const filename =
      recognized.length === 1 ? recognized[0].file.name : `${recognized.length} statements`
    return { result, recognized, filename }
  }

  const bankUploadResult = (
    result: {
      headers: string[]
      rows: string[][]
      duplicateIndices: number[]
      sourceRows: string[][]
      occurrences: (number | null)[]
      statementAccounts: string[]
      statementBanks: string[]
      statementFiles: number[]
      categoryGuesses: (string | null)[]
    },
    filename: string
  ) => ({
    headers: result.headers,
    rows: result.rows,
    filename,
    fileId: `bank-${Date.now()}`,
    sheetName: 'Bank Import',
    sheetNames: ['Bank Import'],
    totalRows: result.rows.length,
    duplicateCount: result.duplicateIndices.length,
    duplicateIndices: result.duplicateIndices,
    sourceRows: result.sourceRows,
    occurrences: result.occurrences,
    statementAccounts: result.statementAccounts,
    statementBanks: result.statementBanks,
    statementFiles: result.statementFiles,
    categoryGuesses: result.categoryGuesses,
  })

  /**
   * A starting balance the file records (YNAB's "Starting Balance" row) is not income: it is
   * offered as the starting balance and date of that account, in the mapping step's account
   * row, where it stays editable. Only fields the person has not filled in are touched, and it
   * only reaches an account this import creates; an existing account keeps its own.
   */
  const offerStartingBalances = (metas: StatementMeta[]) => {
    const balances = { ...accountBalances() }
    const dates = { ...accountBalanceDates() }
    for (const meta of metas) {
      for (const [name, opening] of Object.entries(meta.startingBalances ?? {})) {
        if (!balances[name]?.trim()) balances[name] = opening.amount.toFixed(2)
        if (!dates[name]) dates[name] = opening.date
      }
    }
    setAccountBalances(balances)
    setAccountBalanceDates(dates)
  }

  const processBankFiles = async () => {
    setLoading(true)
    setError(null)
    setBankWarnings([])
    setBankFileRows([])
    try {
      const outcome = await runBankTransform()
      if (!outcome) return
      const { result, recognized, filename } = outcome
      setBankWarnings(result.warnings)
      // processFiles answers one entry per file it was given, in their order, rows and all.
      let start = 0
      setBankFileRows(
        recognized.map((row, index) => {
          const count = result.perFile[index]?.count ?? 0
          const range = { file: row.file, start, count }
          start += count
          return range
        })
      )
      // Remember each account choice so the next matching statement auto-routes.
      recognized.forEach((r) => {
        rememberBankImportChoice(r.bankId!, r.meta, r.file.name, r.targetAccount)
      })
      if (result.rows.length === 0) {
        setError('No transactions were found in the selected files')
        return
      }
      offerStartingBalances(result.perFile.map((f) => f.meta))
      setUploadResult(bankUploadResult(result, filename))
      setSheetResult(null)
      setHeaders(result.headers)
      setRows(result.rows)
      goToMapping()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process bank files')
    } finally {
      setLoading(false)
    }
  }

  // ---- Bank import rules editor ----
  const loadBankRules = () => {
    rulesLoadedFor = rulesScope()
    // The mapping group is stored per profile too.
    setRuleGroup(loadRuleGroup())
    setCategoryRuleDraft(
      reconcile(
        loadCategoryRules().map((r) => ({
          category: r.category,
          keywords: r.keywords.join(', '),
          ...(Array.isArray(r.formerly) && r.formerly.length > 0
            ? { formerly: [...r.formerly], loadedCategory: r.category }
            : {}),
        }))
      )
    )
    const t = loadTransferRules()
    setTransferKeywordDraft(t.keywords.join(', '))
    setCounterpartDraft(
      reconcile(
        Object.entries(t.counterparts).map(([signature, account]) => ({ signature, account }))
      )
    )
  }

  const applyServerRulesLocally = (data: ApiBankImportRulesResponse) => {
    setRulesConflict(null)
    setRulesSyncError(null)
    setHasLegacyLocalRules(false)
    localRulesDirty = false
    saveRuleGroup(data.baseGroup)
    saveCategoryRules(data.effectiveCategoryRules)
    saveTransferRules(data.effectiveTransferRules)
    saveSyncedRules({
      baseGroup: data.baseGroup,
      categoryRules: data.effectiveCategoryRules,
      transferRules: data.effectiveTransferRules,
    })
    loadBankRules()
  }

  const applySyncedRulesPayload = (data: ApiBankImportRulesResponse, forceAccept = false) => {
    storedRulesSeenFor = rulesScope()
    // The sheet parts never conflict with this device's keyword rules: they live only in the
    // synced rules, so they take effect whatever the keyword rules below decide.
    setRuleParts(plannerRulesOf(data))
    setSyncedRulesMeta({
      mode: data.mode,
      baseGroup: data.baseGroup,
      hasStoredRules: data.hasStoredRules,
      customCategoryRuleCount: data.customCategoryRuleCount,
      customKeywordCount: data.customKeywordCount,
      effectiveCategoryRuleCount: data.effectiveCategoryRuleCount,
      effectiveKeywordCount: data.effectiveKeywordCount,
      updatedAt: data.updatedAt,
    })
    if (data.hasStoredRules) {
      // Only rules edited on this device since the account last gave them can conflict. The
      // account's effective rules move on by themselves when a release changes a built-in
      // keyword (mode extend), and a device still holding the old ones is no edit: asking would
      // make the person pick a side nobody took, and keeping the device's would freeze the old
      // built-in rules into the account.
      if (
        !forceAccept &&
        (localRulesDirty || (hasCustomLocalRules() && !rulesUntouchedSinceSync(data)))
      ) {
        const localCat = loadCategoryRules()
        const localTransfer = loadTransferRules()
        const localGroup = loadRuleGroup()
        const differs =
          localGroup !== data.baseGroup ||
          !sameJson(localCat, data.effectiveCategoryRules) ||
          !sameJson(localTransfer, data.effectiveTransferRules)
        if (differs) {
          setHasLegacyLocalRules(false)
          setRulesConflict({
            serverData: data,
            localCategoryRuleCount: localCat.length,
            localKeywordCount: localCat.reduce((sum, r) => sum + r.keywords.length, 0),
          })
          return
        }
      }
      applyServerRulesLocally(data)
    } else if (!isLegacyDismissed(rulesScope()) && hasCustomLocalRules()) {
      setRulesConflict(null)
      setHasLegacyLocalRules(true)
    } else {
      setRulesConflict(null)
      setHasLegacyLocalRules(false)
    }
  }

  /** The open profile's rules as stored now, or null: not reached, or another profile since. */
  const readStoredRules = async (): Promise<ApiBankImportRulesResponse | null> => {
    const scopeBefore = rulesScope()
    try {
      const res = await apiFetch('/api/import-rules', { headers: profileHeaders() })
      if (!res.ok) return null
      const data = (await res.json().catch(() => null)) as ApiBankImportRulesResponse | null
      if (!data || typeof data !== 'object' || Array.isArray(data)) return null
      if (typeof data.baseGroup !== 'string' || rulesScope() !== scopeBefore) return null
      return data
    } catch {
      return null
    }
  }

  /** Offline or out of reach, this device's copy stays in use. */
  const syncBankRulesFromApi = async () => {
    const data = await readStoredRules()
    if (data) applySyncedRulesPayload(data)
  }

  /**
   * The profile's rule set, for the types an import gives the values of a category column: the
   * roles its names play (typeHints). Only reads it: the Import page's rule editor keeps its own
   * drafts and their cache (syncBankRulesFromApi). A saved sheet's Sync, Fetch & preview and Add a
   * sheet read it here, so their types match Map columns' and the daily sync's.
   */
  const loadRuleParts = async () => {
    const data = await readStoredRules()
    // Offline or out of reach, the types are read without the rule set's roles.
    if (data) setRuleParts(plannerRulesOf(data))
  }

  // Reload the drafts if the active profile is not the one they were loaded for, and only then:
  // profileVersion also moves on every quick-add, and a reload would discard unsaved edits.
  const reloadBankRulesIfProfileChanged = () => {
    if (rulesLoadedFor !== rulesScope()) {
      loadBankRules()
      void syncBankRulesFromApi()
    }
  }

  /**
   * The names of the categories this import files into: the active profile's. A built-in rule
   * gives a name it gave before where the profile has a category under it
   * (shared/bankImport/categoryRules.ts), so the rules need these before they run. Read fresh:
   * the list the rules editor offers may still be loading. Narrowed by profile_id: in local-first
   * the list answers for every profile in the household. Throws when the list can't be read, so
   * no row is filed by a guess; no answer at all keeps apiFetch's own words (offline, out of reach).
   */
  const importCategoryList = async (): Promise<
    Array<{
      id: number | null
      name: string
      type: string | null
      icon: string | null
      holds_loans?: boolean
    }>
  > => {
    const headers = profileHeaders()
    const profileId = Number(headers['X-Profile-Id'])
    const res = await apiFetch('/api/categories', { headers })
    const list: unknown = res.ok ? await res.json().catch(() => null) : null
    if (!Array.isArray(list)) throw new Error(BANK_CATEGORIES_UNREAD)
    return list
      .filter(
        (c: Record<string, unknown>) =>
          c.profile_id === undefined || c.profile_id === null || Number(c.profile_id) === profileId
      )
      .filter((c: Record<string, unknown>) => typeof c.name === 'string')
      .map((c: Record<string, unknown>) => ({
        id: typeof c.id === 'number' ? c.id : null,
        name: c.name as string,
        type: typeof c.type === 'string' ? c.type : null,
        icon: typeof c.icon === 'string' ? c.icon : null,
        holds_loans: Boolean(c.holds_loans),
      }))
  }

  // The names the rules editor suggests: the active profile's, the ones the import files into.
  const loadBankCategories = async () => {
    try {
      const list = await importCategoryList()
      setKnownCategories(list)
      const names = list.map((c) => c.name).filter(Boolean)
      setBankCategories([...new Set<string>(names)].sort(compareText))
    } catch {
      // Combobox simply offers no suggestions
    }
  }

  // Build rule sets from the editor drafts, persist them locally, and return both the
  // values and the server-sync promise so Save / Recalculate can await and surface failures.
  const persistBankRulesFromDraft = (): {
    categoryRules: CategoryRuleSet
    transferRules: TransferRuleSet
    sync: Promise<{ ok: true } | { ok: false; error: string }>
  } => {
    // A rule keeps the names it gave before (CategoryRule.formerly) unless it is saved with
    // another category than it was loaded with (savedFormerNames). Rules saved unchanged equal the
    // built-in ones, and saveCategoryRules keeps no copy of those.
    const categoryRules = categoryRuleDraft
      .map((r) => {
        const formerly = savedFormerNames(r)
        return {
          category: r.category.trim(),
          ...(formerly ? { formerly } : {}),
          keywords: r.keywords
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean),
        }
      })
      .filter((r) => r.category && r.keywords.length > 0)
    saveCategoryRules(categoryRules)

    const keywords = transferKeywordDraft()
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean)
    const counterparts: Record<string, string> = {}
    for (const c of counterpartDraft) {
      const sig = c.signature.trim().toLowerCase()
      if (sig && c.account) counterparts[sig] = c.account
    }
    const transferRules: TransferRuleSet = {
      ownAccounts: loadTransferRules().ownAccounts,
      keywords,
      counterparts,
    }
    saveTransferRules(transferRules)
    const sync = persistSyncedBankRules(categoryRules, transferRules, loadRuleGroup())
    return { categoryRules, transferRules, sync }
  }

  const persistSyncedBankRules = async (
    categoryRules: CategoryRuleSet,
    transferRules: TransferRuleSet,
    group: string
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    const spec = buildPersonalRulesSpec(categoryRules, transferRules, group)
    const checked = checkBankImportRulesSpec(spec)
    if (!checked.ok) {
      const firstErr = Object.values(checked.fields)[0] || 'Rules could not be validated.'
      localRulesDirty = true
      setRulesSyncError(firstErr)
      return { ok: false, error: firstErr }
    }
    // What is sent replaces the stored rules whole, so they are read right before. Rules nobody
    // here has seen would go: a phone whose read of them failed would send the built-in ones over
    // a year of the person's own, and a tab left open would undo what another device saved since.
    // Those ask which to keep, as any other difference does.
    const scope = rulesScope()
    const stored = await readStoredRules()
    if (rulesScope() !== scope) return { ok: false, error: RULES_KEPT_HERE }
    const seen =
      stored !== null &&
      storedRulesSeenFor === scope &&
      stored.updatedAt === syncedRulesMeta()?.updatedAt
    if (stored === null || !seen) {
      localRulesDirty = true
      if (stored !== null) applySyncedRulesPayload(stored)
      const refused =
        stored === null
          ? RULES_KEPT_HERE
          : rulesConflict() !== null
            ? 'Other rules are stored for this profile. Choose above which to keep.'
            : null
      if (refused !== null) {
        setRulesSyncError(refused)
        return { ok: false, error: refused }
      }
    }
    try {
      const res = await apiFetch('/api/import-rules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...profileHeaders() },
        body: JSON.stringify(checked.value),
      })
      const data = (await res.json().catch(() => null)) as
        ApiBankImportRulesResponse | { error?: string; fields?: Record<string, string> } | null
      if (!res.ok) {
        const fieldErr =
          data && 'fields' in data && data.fields ? Object.values(data.fields)[0] : undefined
        const errMsg =
          fieldErr ||
          (data && 'error' in data && typeof data.error === 'string' && data.error) ||
          RULES_KEPT_HERE
        localRulesDirty = true
        setRulesSyncError(errMsg)
        return { ok: false, error: errMsg }
      }
      if (
        data &&
        typeof data === 'object' &&
        !Array.isArray(data) &&
        'baseGroup' in data &&
        typeof data.baseGroup === 'string'
      ) {
        setRuleParts(plannerRulesOf(data))
        setSyncedRulesMeta({
          mode: data.mode,
          baseGroup: data.baseGroup,
          hasStoredRules: data.hasStoredRules,
          customCategoryRuleCount: data.customCategoryRuleCount,
          customKeywordCount: data.customKeywordCount,
          effectiveCategoryRuleCount: data.effectiveCategoryRuleCount,
          effectiveKeywordCount: data.effectiveKeywordCount,
          updatedAt: data.updatedAt,
        })
      }
      // The account took what this device sent, so from here any difference between the two
      // comes from the account or a release, not an edit here (rulesUntouchedSinceSync).
      saveSyncedRules({ baseGroup: group, categoryRules, transferRules })
      localRulesDirty = false
      setRulesSyncError(null)
      setRulesConflict(null)
      setHasLegacyLocalRules(false)
      return { ok: true }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : RULES_KEPT_HERE
      localRulesDirty = true
      setRulesSyncError(errMsg)
      return { ok: false, error: errMsg }
    }
  }

  /*
   * No `setResultMessage` here. That banner renders at the top of the page/panel, and the Save
   * rules button lives deep inside the rules editor — on a phone the confirmation appeared a
   * full screen above the click and was simply never seen. The editor confirms inline, beside
   * the button that was pressed.
   */
  const saveBankRules = async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    const { sync } = persistBankRulesFromDraft()
    loadBankRules()
    return sync
  }

  const resetBankRules = async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    resetBankImportRules()
    loadBankRules()
    setHasLegacyLocalRules(false)
    setRulesConflict(null)
    setLegacyDismissed(rulesScope(), false)
    try {
      const res = await apiFetch('/api/import-rules', {
        method: 'DELETE',
        headers: profileHeaders(),
      })
      const data = (await res.json().catch(() => null)) as
        ApiBankImportRulesResponse | { error?: string } | null
      if (!res.ok) {
        const errMsg =
          (data && 'error' in data && typeof data.error === 'string' && data.error) ||
          'Rules reset locally, but syncing the reset failed.'
        localRulesDirty = true
        setRulesSyncError(errMsg)
        return { ok: false, error: errMsg }
      }
      if (
        data &&
        typeof data === 'object' &&
        !Array.isArray(data) &&
        'baseGroup' in data &&
        typeof data.baseGroup === 'string'
      ) {
        setRuleParts(plannerRulesOf(data))
        setSyncedRulesMeta({
          mode: data.mode,
          baseGroup: data.baseGroup,
          hasStoredRules: data.hasStoredRules,
          customCategoryRuleCount: data.customCategoryRuleCount,
          customKeywordCount: data.customKeywordCount,
          effectiveCategoryRuleCount: data.effectiveCategoryRuleCount,
          effectiveKeywordCount: data.effectiveKeywordCount,
          updatedAt: data.updatedAt,
        })
      }
      localRulesDirty = false
      setRulesSyncError(null)
      return { ok: true }
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Rules reset locally, but syncing the reset failed.'
      localRulesDirty = true
      setRulesSyncError(errMsg)
      return { ok: false, error: errMsg }
    }
  }

  const switchRuleGroup = (id: string) => {
    setRuleGroup(id)
    saveRuleGroup(id)
    saveCategoryRules(rulesForGroup(id))
    loadBankRules()
    void persistSyncedBankRules(rulesForGroup(id), loadTransferRules(), id)
  }

  const syncLegacyLocalRules = async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    const group = loadRuleGroup()
    const categoryRules = loadCategoryRules()
    const transferRules = loadTransferRules()
    const outcome = await persistSyncedBankRules(categoryRules, transferRules, group)
    if (outcome.ok) {
      setHasLegacyLocalRules(false)
    }
    return outcome
  }

  const dismissLegacyLocalRules = () => {
    setLegacyDismissed(rulesScope(), true)
    setHasLegacyLocalRules(false)
  }

  const keepServerRules = () => {
    const conflict = rulesConflict()
    if (!conflict) return
    applyServerRulesLocally(conflict.serverData)
  }

  const mergeLocalRulesIntoServer = async (): Promise<
    { ok: true } | { ok: false; error: string }
  > => {
    const group = loadRuleGroup()
    const spec = buildPersonalRulesSpec(loadCategoryRules(), loadTransferRules(), group)
    const outcome = await sendRulesImport(JSON.stringify(spec), 'local-rules.json', 'merge', false)
    if (!outcome.ok) {
      setRulesSyncError(outcome.error)
      return { ok: false, error: outcome.error }
    }
    setRulesConflict(null)
    setRulesSyncError(null)
    localRulesDirty = false
    return { ok: true }
  }

  const exportBankRules = async (
    format: 'json' | 'csv'
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    try {
      const qs = format === 'csv' ? '?format=csv' : ''
      const res = await apiFetch(`/api/import-rules/export${qs}`, { headers: profileHeaders() })
      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as { error?: string } | null
        return {
          ok: false,
          error: errData?.error || 'Could not export bank rules. Try again.',
        }
      }
      const text = await res.text()
      const mime = format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8'
      const filename = format === 'csv' ? 'bank-import-rules.csv' : 'bank-import-rules.json'
      saveFile(new Blob([text], { type: mime }), filename)
      return { ok: true }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Could not export bank rules. Try again.',
      }
    }
  }

  const sendRulesImport = async (
    rawText: string,
    filename: string,
    strategy: BankImportRulesStrategy,
    dryRun: boolean
  ): Promise<{ ok: true; data: BankRulesImportPreview } | { ok: false; error: string }> => {
    const isCsv = filename.toLowerCase().endsWith('.csv') || !rawText.trim().startsWith('{')
    let payload: Record<string, unknown>
    if (isCsv) {
      payload = { csv: rawText, strategy, dryRun }
    } else {
      try {
        const parsed = JSON.parse(rawText) as unknown
        payload = { spec: parsed, strategy, dryRun }
      } catch {
        return { ok: false, error: 'Could not parse JSON. Check the file syntax and try again.' }
      }
    }
    try {
      const res = await apiFetch('/api/import-rules/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...profileHeaders() },
        body: JSON.stringify(payload),
      })
      const data = (await res.json().catch(() => null)) as
        (BankRulesImportPreview & { rules: ApiBankImportRulesResponse }) | { error?: string } | null
      // Imported, with its answer broken on the way: no failure. The rules are read again, and the
      // words say they went in (a preview is a read, and a broken one fails as before).
      if (res.ok && data === null && !dryRun) {
        await syncBankRulesFromApi()
        return {
          ok: false,
          error:
            "The rules were imported, but Token Circles didn't send them back. They're read again below.",
        }
      }
      if (!res.ok || !data || !('rules' in data)) {
        return {
          ok: false,
          error:
            (data && 'error' in data && typeof data.error === 'string' && data.error) ||
            'Could not import those rules. Check the format and try again.',
        }
      }
      if (!dryRun) {
        applySyncedRulesPayload(data.rules, true)
      }
      return { ok: true, data }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Could not import rules right now.',
      }
    }
  }

  const previewBankRulesImport = (
    rawText: string,
    filename: string,
    strategy: BankImportRulesStrategy
  ) => sendRulesImport(rawText, filename, strategy, true)

  const applyBankRulesImport = (
    rawText: string,
    filename: string,
    strategy: BankImportRulesStrategy
  ) => sendRulesImport(rawText, filename, strategy, false)

  // Re-run the transform with the just-saved edited rules and refresh the preview in
  // place, preserving the user's manual income/expense/account type choices.
  const recalculateBankPreview = async () => {
    setLoading(true)
    setError(null)
    setBankWarnings([])
    try {
      const rules = persistBankRulesFromDraft()
      loadBankRules()
      const outcome = await runBankTransform(rules)
      if (!outcome) return
      const { result, filename } = outcome
      setBankWarnings(result.warnings)
      if (result.rows.length === 0) {
        setError('No transactions after recalculation. Check your rules.')
        return
      }
      setUploadResult(bankUploadResult(result, filename))
      setSheetResult(null)
      setHeaders(result.headers)
      setRows(result.rows)
      // Headers are unchanged (fixed canonical set), so keep the user's column
      // mapping rather than reverting a manual remap; only auto-detect if none set.
      let mapping = columnMapping()
      if (Object.keys(mapping).length === 0) {
        mapping = autoDetectMapping(result.headers)
        setColumnMapping(mapping)
      }
      if (mapping['category'] !== undefined) {
        const existing = categoryTypes()
        const merged: Record<string, ImportValueType> = {}
        for (const cat of detectCategories()) {
          merged[cat] = existing[cat] ?? classifyCategory(cat)
        }
        // A recalculate must not drop the account-by-construction values, or the transfers that
        // resolved a moment ago stop resolving. An explicit user choice still wins.
        for (const name of detectAccountValues()) {
          merged[name] = existing[name] ?? 'account'
        }
        setCategoryTypes(merged)
      }
      await goToPreview()
      announceResult('Preview recalculated from your rules.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to recalculate the preview')
    } finally {
      setLoading(false)
    }
  }

  // Google Sheets fetch. By default (interactive Data-Entry use) it advances the step machine to
  // mapping/upload. A background "auto sync" / "fetch & preview" passes { navigate: false } to
  // fetch WITHOUT touching the active step, then drives mapping/preview/import itself. Returns
  // whether usable headers came back, so a headless caller can bail on a failed fetch.
  /**
   * Reads the sheet at `sheetUrl()` (the tab in `selectedSheet()`) for the mapping step. Without
   * `rethrow`, a failure is said in the page's error banner and the answer is false. With it, the
   * failure is thrown as an ApiError instead, for a form to mark its link field, and nothing goes
   * in the banner: a link that is not a sheet's (shared/importSourceSchema.ts), a sheet that could
   * not be read, and a sheet with no header row are all at `url`.
   */
  const fetchGoogleSheet = async (options?: {
    navigate?: boolean
    rethrow?: boolean
  }): Promise<boolean> => {
    const navigate = options?.navigate ?? true
    const rethrow = options?.rethrow ?? false
    const fail = (error: ApiError): false => {
      if (rethrow) throw error
      setError(error.message)
      return false
    }
    const link = readSheetUrl(sheetUrl())
    if ('error' in link) return fail(new ApiError(400, link.error, { url: link.error }))

    setLoading(true)
    setError(null)
    setRememberedChoices(null)

    try {
      const response = await apiFetch('/api/import/googlesheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...profileHeaders() },
        body: JSON.stringify({ url: link.value.url, sheetName: selectedSheet() }),
      })
      if (!response.ok) {
        const refused = await apiErrorFrom(response)
        // A sheet the runtime could not read (422 in local-first, 501 on the Worker) names no
        // field, and its `error` is marked at the link: how to share the sheet or upload it
        // instead (`sheetUnreadable`), or, from the Worker, that the sheet is empty (`sheetEmpty`).
        const unread =
          Object.keys(refused.fields).length === 0 &&
          (response.status === 422 || response.status === 501)
        return fail(
          unread ? new ApiError(refused.status, refused.message, { url: refused.message }) : refused
        )
      }

      const data = await response.json()
      const hasHeaders = Array.isArray(data.headers) && data.headers.length > 0
      if (!hasHeaders && rethrow) {
        const empty = () => IMPORT_SOURCE_MESSAGES.sheetEmpty
        throw new ApiError(422, empty, { url: empty() })
      }
      setSheetNames(data.sheetNames || [])
      setSheetResult({
        ...data,
        rows: data.rows || [],
        headers: data.headers || [],
        sheetNames: data.sheetNames || [],
        selectedSheet: data.selectedSheet,
      })
      setSelectedSheet(data.selectedSheet || data.sheetNames?.[0] || '')
      setHeaders(data.headers || [])
      setRows(data.rows || [])
      if (hasHeaders) setRememberedChoices(await loadRememberedChoices(link.value.url))

      if (navigate) {
        // On to Map columns with the tab's headers. Neither runtime names the tab (the link's gid
        // picks it), and this waited on the "Sheet1" they used to make up.
        if (hasHeaders) {
          goToMapping()
        } else {
          setActiveStep('upload')
        }
      }
      return hasHeaders
    } catch (err) {
      if (rethrow) throw err instanceof ApiError ? err : new ApiError(0, SHEET_UNREAD)
      setError(err instanceof ApiError ? err.message : SHEET_UNREAD)
      return false
    } finally {
      setLoading(false)
    }
  }

  // Column mapping changes
  const handleColumnMappingChange = (field: string, index: number) => {
    const mapping = { ...columnMapping() }
    mapping[field] = index
    setColumnMapping(mapping)

    /*
     * Another Category column. Every name typed before keeps its type, whoever gave it: the person,
     * the profile or the rule set. Only a name new to the column is typed, the way a fresh import
     * types it. The types were rebuilt from the keyword guess alone, which dropped the Means of
     * Payment accounts (shown as Expense from then on) and every role the person, the profile or
     * the rule set had given. A name the new column lacks keeps its type for when it comes back:
     * picking the same column again means picking another one first.
     */
    if (field === 'category') setCategoryTypes({ ...classifyAfresh(), ...categoryTypes() })
  }

  // Category type toggle: the person's pick, which the import reads as their choice. A name set to
  // Account after the Tracking start date was chosen takes that date too, unless it has a date of
  // its own.
  const handleCategoryTypeToggle = (category: string, type: ImportValueType) => {
    const types = { ...categoryTypes() }
    types[category] = type
    setCategoryTypes(types)
    setPickedTypes(new Set([...pickedTypes(), category]))
    const start = universalStartDate()
    if (type === 'account' && start && !accountBalanceDates()[category]) {
      setAccountBalanceDates({ ...accountBalanceDates(), [category]: start })
    }
  }

  // Preview actions
  const toggleRow = (index: number) => {
    if (invalidRowSet().has(index)) return
    const selected: Set<number> = new Set(selectedRows())
    if (selected.has(index)) {
      selected.delete(index)
    } else {
      selected.add(index)
    }
    setSelectedRows(selected)
  }

  const toggleAll = (select: boolean) => {
    const allSelected = new Set<number>()
    if (select) {
      currentRows().forEach((_, i) => {
        if (!invalidRowSet().has(i)) allSelected.add(i)
      })
    }
    setSelectedRows(allSelected)
  }

  // Pagination runs over the filtered set (visibleRowIndices), so page counts and
  // slicing stay correct whichever preview filter is active.
  const totalPages = () => {
    return Math.max(1, Math.ceil(visibleRowIndices().length / rowsPerPage()))
  }

  const startRow = () => {
    return (currentPage() - 1) * rowsPerPage()
  }

  const endRow = () => {
    return Math.min(startRow() + rowsPerPage(), visibleRowIndices().length)
  }

  // Parse a spreadsheet date cell to yyyy-mm-dd for range comparison. Handles the formats
  // the importer sees (yyyy-mm-dd, and day-first dd/mm/yyyy | dd.mm.yyyy | dd-mm-yyyy).
  // Returns '' when unrecognized — such a row is never skipped by the date filter.
  const toYmd = (v: string | undefined): string => {
    const s = (v ?? '').trim()
    if (!s) return ''
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
    const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
    return ''
  }

  // A parseable date outside the active [start, end] window is out of range.
  const isDateOutOfRange = (dateCell: string | undefined): boolean => {
    const start = importStartDate()
    const end = importEndDate()
    if (!start && !end) return false
    const ymd = toYmd(dateCell)
    if (!ymd) return false // unrecognized date — keep it (the importer handles it)
    return (!!start && ymd < start) || (!!end && ymd > end)
  }

  // Live count of rows the date filter would skip (for the preview note).
  const dateSkippedCount = (): number => {
    const dateIdx = columnMapping().date
    if (dateIdx === undefined || (!importStartDate() && !importEndDate())) return 0
    return currentRows().reduce((n, row) => n + (isDateOutOfRange(row[dateIdx]) ? 1 : 0), 0)
  }

  // The rows behind each group of "What the import found", from the dry run and the preview's
  // own repeat check, for the table's filter.
  const previewRowSets = createMemo<PreviewRowSets>(() => {
    const issues = previewIssues()
    const rowsOf = (wanted: (issue: ImportIssue) => boolean) =>
      issues.filter(wanted).flatMap((issue) => issue.rows)
    return {
      new: newRowIndices(),
      waiting: [...invalidRowSet()],
      'read-differently': rowsOf((issue) => issue.group === 'read_differently'),
      mirrored: rowsOf((issue) => issue.kind === 'mirrored_move'),
      changed: [...changedRows().keys()],
      existing: existingDuplicateIndices(),
      duplicates: duplicateIndices(),
    }
  })

  // Indices into currentRows() shown by the active preview filter.
  const visibleRowIndices = createMemo<number[]>(() =>
    visibleRowIndicesPure(previewFilter(), currentRows().length, previewRowSets())
  )

  // Row counts per filter, for the filter selector's buttons.
  const filterCounts = () => filterCountsPure(currentRows().length, previewRowSets())

  // Statements whose rows another account has already (shared/otherAccount.ts): that account, how
  // many rows, and the statements they came from. Each statement has its own note; the ones one
  // account has are asked about together, and another account's are next once those are settled.
  const otherAccount = createMemo(() => {
    const found = previewIssues().filter((issue) => issue.kind === 'other_account')
    if (found.length === 0) return null
    const name = found[0].names[0]
    const theirs = new Set(
      found.filter((issue) => issue.names[0] === name).flatMap((issue) => issue.rows)
    )
    const files = bankFileRows()
      .filter(({ start, count }) => {
        const rows = Array.from({ length: count }, (_, i) => start + i).filter((i) => theirs.has(i))
        return rows.length > 0 && rows.length * 2 >= count
      })
      .map(({ file }) => file)
    return { name, rows: theirs.size, files }
  })
  /** Points those statements at that account. They are read again after it (processBankFiles). */
  const takeOtherAccount = () => {
    const other = otherAccount()
    if (!other) return
    setBankFiles(
      bankFiles().map((row) =>
        other.files.includes(row.file) ? { ...row, targetAccount: other.name } : row
      )
    )
  }

  // The rows that look like a transaction already here (shared/lookAlikes.ts). They start ticked,
  // as the app can't tell; one button leaves them all out, or brings them in again.
  const lookAlike = createMemo(
    () => previewIssues().find((issue) => issue.kind === 'look_alike') ?? null
  )
  // A bank statement's repeat of an earlier row is a copy from an overlapping statement, so it
  // starts unticked (goToPreview). Any other source lists real repeats that way (two card fees on
  // one day), so they all import, and stored copies are skipped one for one.
  const repeatsAreCopies = () => bankFiles().length > 0

  // Switch the preview filter and jump back to page 1 (the old page may not exist
  // in the smaller filtered set).
  const applyPreviewFilter = (f: PreviewFilter) => {
    setPreviewFilter(f)
    setCurrentPage(1)
  }

  /**
   * The rows a Sync would bring in now: it sends every row of the sheet, and the import skips a
   * row only for a transaction there before it, one for one (round 4), joins the ones that surely
   * are a payment the person added, and changes the ones whose rows changed. Asked of the import's own
   * dry run, so the count is the dedupe Sync goes through on either runtime: a copy of another
   * row that an import left out comes in with the first Sync, and the count said it would not.
   * 0 when the dry run cannot say: the card then says only what Sync does.
   */
  const rowsASyncBringsIn = async (
    rows: string[][],
    mapping: Record<string, number>,
    types: Record<string, string>
  ): Promise<number> => {
    try {
      const res = await apiFetch('/api/import/execute?dry_run=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...profileHeaders() },
        body: JSON.stringify({
          rows,
          mapping,
          categoryTypes: types,
          defaultCurrency: getLocalCurrency(),
          source: importSource(),
          joins: 'sure',
          edits: 'sure',
          dry_run: true,
        }),
      })
      if (!res.ok) return 0
      const data = await res.json()
      return typeof data?.imported === 'number' ? data.imported : 0
    } catch {
      return 0
    }
  }

  /**
   * The rows an import sends, by index into the source's rows: the ticked ones for 'selected', the
   * preview's one action, and every row for 'all' (Sync). Rows outside the date range are left
   * out. Rows already in the app are skipped by the import itself, whatever the mode.
   */
  const rowsToSend = (mode: 'all' | 'selected') => {
    const allRows = currentRows()
    let sent = allRows.map((_, i) => i)
    if (mode === 'selected') {
      const picked = selectedRows()
      sent = sent.filter((i) => picked.has(i))
    }
    let dateSkipped = 0
    const dateIdx = columnMapping().date
    if (dateIdx !== undefined && (importStartDate() || importEndDate())) {
      sent = sent.filter((i) => {
        const out = isDateOutOfRange(allRows[i][dateIdx])
        if (out) dateSkipped++
        return !out
      })
    }
    return { sent, dateSkipped }
  }

  /**
   * What an import of the rows `sent` posts, by index into the source's rows. The import and the
   * dry run that counts its new rows both send it, so the count is of the import that follows.
   */
  const importBody = (sent: readonly number[], mode: 'all' | 'selected' = 'selected') => {
    const allRows = currentRows()
    // The pairs set to Same payment, by the place each row has among the rows sent. A Sync has no
    // preview: it joins the pairs nothing speaks against (shared/joinedLines.ts).
    const position = new Map(sent.map((index, at) => [index, at]))
    const joins =
      mode === 'all'
        ? 'sure'
        : [...joiningRows().values()].flatMap((pair) => {
            const at = position.get(pair.row)
            return at === undefined ? [] : [{ row: at, transaction_id: pair.transaction_id }]
          })
    // The rows changed in the sheet, named the same way: with some rows left out, a line that is
    // not among those sent may still be in the sheet. A Sync sends it whole.
    const edits =
      mode === 'all' && sent.length === allRows.length
        ? 'sure'
        : rowEdits().flatMap((edit) => {
            const at = position.get(edit.row)
            return at === undefined ? [] : [{ row: at, source_id: edit.source_id }]
          })
    const identities = rowIdentities()
    const picks = review.byRow()
    return {
      rows: sent.map((i) => allRows[i]),
      ...withIdentities({
        sourceRows: identities.sourceRows && sent.map((i) => identities.sourceRows![i]),
        occurrences: sent.map((i) => identities.occurrences[i] ?? null),
        statementAccounts:
          identities.statementAccounts && sent.map((i) => identities.statementAccounts![i] ?? ''),
        statementBanks:
          identities.statementBanks && sent.map((i) => identities.statementBanks![i] ?? ''),
        statementFiles:
          identities.statementFiles && sent.map((i) => identities.statementFiles![i] ?? null),
        categoryGuesses:
          identities.categoryGuesses && sent.map((i) => identities.categoryGuesses![i] ?? null),
      }),
      mapping: columnMapping(),
      categoryTypes: categoryTypes(),
      pickedCategoryTypes: [...pickedTypes()],
      accountTypes: accountTypes(),
      accountBalances: sentBalances(accountBalances()),
      accountBalanceDates: accountBalanceDates(),
      // Currency for any accounts this import creates: the user's base currency
      // (Settings; EUR by default) instead of a hard-coded USD.
      defaultCurrency: getLocalCurrency(),
      handling: importHandling(),
      source: importSource(),
      joins,
      edits,
      ...(picks.size > 0 ? { categoryChoices: sent.map((i) => picks.get(i) ?? null) } : {}),
      // The words, Move from Other and Ask me, written after the rows (shared/filing/teach.ts).
      ...(review.teachRequest() ? { remember: review.teachRequest() } : {}),
      // Only gate category creation when the preview surfaced new categories to
      // confirm; otherwise omit the field to keep auto-create-all (B5 backward-compat).
      ...(newCategories().length > 0 ? { approvedCategories: [...approvedCategories()] } : {}),
    }
  }

  /** A new preview, or none: nothing counted yet. */
  function forgetNewRows() {
    newRowsAsked++
    countedKey = null
    setNewRowIndices([])
    setNewRowCount(null)
    setNewRowsUnknown(false)
    setChangedCount(0)
    setSendOtherChanges(false)
    setRowsThatWait(null)
    setCountingNewRows(false)
  }

  // What the import would send now, as a key: the ticked rows inside the date range, the
  // categories approved and the preview they belong to. Null while there is no settled preview.
  const sendKey = createMemo<string | null>(() => {
    if (activeStep() !== 'preview' || !previewSettled()) return null
    const { sent } = rowsToSend('selected')
    const approved = newCategories().length > 0 ? [...approvedCategories()].sort() : []
    return JSON.stringify([previewVersion(), sent, approved, [...joiningRows().keys()]])
  })

  /**
   * Ask the import's dry run what an import of the rows it would send now inserts, and keep it as
   * the New filter's rows. An answer that a later count has overtaken is dropped.
   */
  const countNewRows = async (key: string, asked: number) => {
    const { sent } = rowsToSend('selected')
    let indices: number[] = []
    let others = false
    let changed = 0
    let unknown = false
    let waits: RowsThatWait | null = null
    if (sent.length > 0) {
      try {
        // The URL flag as well as the body's: see fetchDryRunPreview.
        const res = await apiFetch('/api/import/execute?dry_run=1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...profileHeaders() },
          body: JSON.stringify({ ...importBody(sent), dry_run: true }),
        })
        const data = res.ok ? await res.json() : null
        if (asked !== newRowsAsked) return
        unknown = !Array.isArray(data?.imported_indices)
        const inserted: unknown[] = unknown ? [] : data.imported_indices
        indices = inserted
          .filter((i): i is number => typeof i === 'number' && i >= 0 && i < sent.length)
          .map((i) => sent[i])
        if (!unknown) {
          setFiling(filingByRow(data, (index) => sent[index]))
          setFilingFacts(factsOf(data))
        }
        const linked = Array.isArray(data?.linked_indices) ? data.linked_indices.length : 0
        const booked = Array.isArray(data?.booked_indices) ? data.booked_indices.length : 0
        const waiting = waitingOf(data?.waiting_at_checks)
        const already = typeof data?.already_waiting === 'number' ? data.already_waiting : 0
        if (waiting || already > 0) waits = { checks: waiting?.checks ?? [], already }
        // A row that joins a payment the person added is a change too: its line is kept.
        const joined = Array.isArray(data?.joined_indices) ? data.joined_indices.length : 0
        others = linked + booked + joined + (waiting?.total ?? 0) > 0
        changed = Array.isArray(data?.edited_indices) ? data.edited_indices.length : 0
      } catch {
        if (asked !== newRowsAsked) return
        unknown = true
      }
    }
    if (asked !== newRowsAsked) return
    // A failed count is asked again when the rows sent change, even back to these.
    countedKey = unknown ? null : key
    setNewRowIndices(indices)
    setNewRowCount(unknown ? null : indices.length)
    setNewRowsUnknown(unknown)
    setChangedCount(changed)
    setSendOtherChanges(others)
    setRowsThatWait(waits)
    setCountingNewRows(false)
  }

  /** The import's button: "Import N new rows", from the count of the rows it sends. */
  const importAction = () =>
    importActionOf({
      newRows: newRowCount(),
      changedRows: changedCount(),
      countFailed: newRowsUnknown(),
      otherChanges: sendOtherChanges(),
      // The preview being asked again (Recalculate, a finding's action) is a recount too.
      counting: countingNewRows() || !previewSettled(),
      importing: loading(),
    })

  // Count again a moment after the ticks, the date range or the preview change.
  createEffect(
    on(sendKey, (key) => {
      if (key === null) return
      if (key === countedKey) {
        // Back to the send set already counted: its answer stands.
        newRowsAsked++
        setCountingNewRows(false)
        return
      }
      // Whatever is on its way is for an older send set from here on.
      const asked = ++newRowsAsked
      setCountingNewRows(true)
      const timer = setTimeout(() => void countNewRows(key, asked), NEW_ROWS_DEBOUNCE_MS)
      onCleanup(() => {
        clearTimeout(timer)
      })
    })
  )

  // Import execution
  const handleImport = (mode: 'all' | 'selected') => forThisProfile(() => runImport(mode))
  const runImport = async (mode: 'all' | 'selected') => {
    setLoading(true)
    setError(null)
    setResultMessage(null)

    try {
      await opts.beforeImport?.().catch((err: unknown) => {
        console.error('Before the import:', err)
      })
      const mapping = columnMapping()
      const types = categoryTypes()
      const allRows = currentRows()
      // The rows to import, by index into the source's rows.
      const { sent, dateSkipped } = rowsToSend(mode)

      // Reuse a stable id across retries so the worker can de-dupe a re-run of the same import.
      let iid = importId()
      if (!iid) {
        iid = window.crypto.randomUUID()
        setImportId(iid)
      }
      const response = await apiFetch('/api/import/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...profileHeaders() },
        body: JSON.stringify({ ...importBody(sent, mode), importId: iid }),
      })

      if (!response.ok) throw await apiErrorFrom(response)

      const data = await response.json().catch(() => null)

      // What this import of a sheet chose, for the next import of it (shared/importChoices.ts).
      if (activeImportTab() === 'google-sheets') await rememberChoices()

      // Imported, with its answer broken on the way: no failure, as run again it would report every
      // row as imported before. The summary, and what History needs to undo it, were in that answer:
      // said to be missing (core/apiError.ts, isAnswerLost).
      if (data === null) {
        toast(headed(IMPORT_SUMMARY_LOST), 'warning')
        if (opts.autoResetAfterImport !== false) resetForm()
        return
      }

      // What the first Sync of this sheet brings in, once this import is in: only a sheet's card
      // says it, and only rows this import did not send can be in it.
      const leftOut =
        activeImportTab() === 'google-sheets' && sent.length < allRows.length
          ? await rowsASyncBringsIn(allRows, mapping, types)
          : 0

      // Compose the outcome text ourselves (rather than trusting data.message)
      // so re-imports are honest in BOTH storage modes: rows the dedup pass
      // skipped as already-imported are named, and an all-duplicates run says
      // "nothing new" instead of a bare "Imported 0".
      const importedCount: number = data.imported ?? 0
      // Rows an earlier import left waiting at a balance check are found again, not imported
      // before: the answer counts them among its duplicates.
      const alreadyWaiting: number =
        typeof data.already_waiting === 'number' ? data.already_waiting : 0
      const alreadyExisted: number = Math.max(0, (data.duplicates ?? 0) - alreadyWaiting)
      const waitingNow: number = waitingOf(data.waiting_at_checks)?.total ?? 0
      const invalidSkipped: number = data.skipped ?? 0
      // Rows linked into another row's transfer instead of coming in, and pairs left for review.
      const linkedCount: number = Array.isArray(data.linked_indices)
        ? data.linked_indices.length
        : 0
      const toCheck: number = typeof data.to_check === 'number' ? data.to_check : 0
      const withoutCategory: number =
        typeof data.without_category === 'number' ? data.without_category : 0
      // Rows that joined a payment the person added: none of them is a row of its own.
      const joinedCount: number = Array.isArray(data.joined_indices)
        ? data.joined_indices.length
        : 0
      // Transactions whose rows changed in the sheet: updated, none of them new.
      const editedCount: number = Array.isArray(data.edited_indices)
        ? data.edited_indices.length
        : 0
      let text: string
      if (joinedCount > 0 || editedCount > 0) {
        const parts: string[] = []
        if (importedCount > 0 || joinedCount > 0) parts.push(`${importedCount} added`)
        if (editedCount > 0) parts.push(`${editedCount} updated`)
        if (joinedCount > 0) parts.push(`${joinedCount} joined`)
        if (alreadyExisted > 0) parts.push(`${alreadyExisted} already here`)
        if (invalidSkipped > 0) parts.push(`${invalidSkipped} invalid`)
        if (linkedCount > 0) {
          parts.push(`${linkedCount} linked into ${linkedCount === 1 ? 'a transfer' : 'transfers'}`)
        }
        if (toCheck > 0) parts.push(`${toCheck} ${toCheck === 1 ? 'pair' : 'pairs'} to check`)
        if (waitingNow > 0) parts.push(`${waitingNow} waiting at a balance check`)
        if (alreadyWaiting > 0) parts.push(`${alreadyWaiting} already waiting at a balance check`)
        if (dateSkipped > 0) parts.push(`${dateSkipped} outside date range`)
        text = `${parts.join(', ')}.`
      } else if (
        importedCount === 0 &&
        alreadyExisted > 0 &&
        linkedCount === 0 &&
        alreadyWaiting === 0 &&
        waitingNow === 0
      ) {
        text =
          alreadyExisted === 1
            ? 'No new transactions. Its one row was imported before, so it was skipped.'
            : `No new transactions. All ${alreadyExisted} rows were imported before, so they were skipped.`
      } else {
        const parts: string[] = []
        if (alreadyExisted > 0) parts.push(`${alreadyExisted} already imported, skipped`)
        if (invalidSkipped > 0) parts.push(`${invalidSkipped} invalid`)
        if (linkedCount > 0) {
          parts.push(`${linkedCount} linked into ${linkedCount === 1 ? 'a transfer' : 'transfers'}`)
        }
        if (toCheck > 0) parts.push(`${toCheck} ${toCheck === 1 ? 'pair' : 'pairs'} to check`)
        if (waitingNow > 0) parts.push(`${waitingNow} waiting at a balance check`)
        if (alreadyWaiting > 0) parts.push(`${alreadyWaiting} already waiting at a balance check`)
        if (dateSkipped > 0) parts.push(`${dateSkipped} outside date range`)
        text = `Imported ${importedCount} transaction${importedCount === 1 ? '' : 's'}${parts.length > 0 ? ` (${parts.join(', ')})` : ''}`
      }
      // The page heads its after-import card with it (onImported, below). Announced in the flow's
      // banner as well, it sat on the next step's form for the rest of its six seconds.

      // Record the session in the import log (best-effort; the import itself succeeded)
      const source =
        activeImportTab() === 'file-upload'
          ? uploadResult()?.filename || 'File upload'
          : activeImportTab() === 'google-sheets'
            ? `Google Sheet${selectedSheet() ? ` (${selectedSheet()})` : ''}`
            : activeImportTab() === 'bank-imports'
              ? uploadResult()?.filename || 'Bank statements'
              : 'Pasted CSV'
      // Duplicates avoided: the rows the execute-side dedup skipped as already imported. Without
      // them, a repeat import logged "0 imported, 0 duplicates" and looked like data loss.
      const totalDuplicatesSkipped = alreadyExisted
      // Nothing reloads the history after this: the write bumps its counter, which the page showing
      // the history follows. A reload here as well fetched it twice, and only ever refreshed this
      // flow's own copy — not the page's, when the import ran in Connected sources' flow.
      apiFetch('/api/import-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...profileHeaders() },
        body: JSON.stringify({
          import_id: iid,
          source,
          imported: importedCount,
          duplicates_skipped: totalDuplicatesSkipped,
          accounts_created: data.accounts_created ?? 0,
          categories_created: data.categories_created ?? 0,
          details: JSON.stringify({
            mode,
            created_accounts: data.created_accounts ?? [],
            created_categories: data.created_categories ?? [],
            rows_skipped_invalid: invalidSkipped,
            // Which rows, by their row in the source: the import numbers the rows it was sent,
            // which are a subset when rows were unticked or a date range was set.
            skipped_rows: skippedRowsForLog(data.skipped_items, sent),
            rows_linked: linkedCount,
            rows_joined: joinedCount,
            rows_edited: editedCount,
            transfers_to_check: toCheck,
            rows_without_category: withoutCategory,
            issues: issueMessagesForLog(data.issues),
            // Rows only: a warning without a row index is a note about the import as a whole
            // (a starting balance left alone), not a row imported with a change.
            rows_with_warnings: Array.isArray(data.warnings)
              ? data.warnings.filter((w: { index?: unknown }) => typeof w?.index === 'number')
                  .length
              : 0,
          }),
          bank_formats: importedBankFormats(activeImportTab(), bankFiles()),
        }),
      }).catch((e: unknown) => {
        console.error('Failed to record import log:', e)
      })

      // Opt-in: set each historical month's budgets to that month's spending so the
      // budget-vs-spent charts aren't empty for imported history.
      if (setBudgetsFromSpending() && (data.imported ?? 0) > 0) {
        try {
          const bf = await apiFetch('/api/budgets/backfill-from-spending', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...profileHeaders() },
            body: JSON.stringify({}),
          })
          const bfData = await bf.json()
          if (bfData?.ok) {
            toast(
              headed(
                `Set budgets for ${bfData.months} month${bfData.months === 1 ? '' : 's'} from spending`
              ),
              'success'
            )
          }
        } catch (e) {
          console.error('Failed to backfill budgets after import:', e)
        }
      }

      // The accounts the statements went into, by id as well (setup holds an account by it): the
      // ones this import made are read back first.
      const statementRows =
        activeImportTab() === 'bank-imports'
          ? bankFiles().filter(
              (row) => row.bankId !== null && !namesItsAccounts(row) && row.targetAccount
            )
          : []
      if (statementRows.length > 0 && (data.created_accounts ?? []).length > 0) {
        await loadBankAccounts()
      }
      const idOf = (name: string) => bankAccounts().find((a) => a.name === name)?.id ?? null

      if (leftBehind() !== null) toast(headed(text), 'success')

      const unnamedLoans = unnamedLoansOf(data.issues, data.unnamed_loan_rows)
      opts.onImported?.({
        imported: importedCount,
        skipped: invalidSkipped,
        duplicatesSkipped: totalDuplicatesSkipped,
        createdAccounts: data.created_accounts ?? [],
        createdCategories: data.created_categories ?? [],
        source,
        text,
        importId: iid,
        leftOut,
        mirrored: mirroredAfterImport(data.issues, linkedCount, toCheck),
        joined: joinedCount,
        edited: editedCount,
        keptEdits: keptEditsAfterImport(data.issues),
        lookAlike: mode === 'all' ? lookAlikesAfterImport(data.issues) : '',
        toCheck,
        withoutCategory,
        taught: data.taught ?? null,
        teachFailed: data.teach_failed ?? null,
        excluded: excludedToTurnOn(data.issues),
        unnamedLoanRows: unnamedLoans?.count,
        unnamedLoanMessage: unnamedLoans?.message,
        waiting: waitingOf(data.waiting_at_checks),
        statements: statementRows.map((row) => ({
          bankId: row.bankId as BankId,
          currency: (row.meta.currency || getLocalCurrency()).toUpperCase(),
          account: row.targetAccount,
          accountId: idOf(row.targetAccount),
        })),
      })

      // Start over at once: the page's card says what came in. Three seconds later, as it was, left
      // the preview under that card with Import selected and Import all live, for the same rows.
      if (opts.autoResetAfterImport !== false) resetForm()
    } catch (err) {
      if (leftBehind() !== null) {
        toast(headed(plainMessage(err, 'The import failed. Try again.')), 'error')
      }
      setError(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setLoading(false)
    }
  }

  // One-time data loads for a surface embedding the flow that does not follow writes itself (the
  // onboarding wizard's import step). The Import page loads the same lists through refetchOnActive.
  // Sync rule drafts immediately; network loads run in the background.
  const init = () => {
    loadBankRules()
    void syncBankRulesFromApi()
    void loadImportLogs()
    void loadBankAccounts()
    void loadBankCategories()
  }

  return {
    // signals
    activeImportTab,
    setActiveImportTab,
    chooseImportTab,
    activeStep,
    setActiveStep,
    setBudgetsFromSpending,
    setSetBudgetsFromSpending,
    importLogs,
    uploadResult,
    selectedSheet,
    setSelectedSheet,
    sheetUrl,
    setSheetUrl,
    setConnectionRef,
    sheetResult,
    sheetNames,
    pastedText,
    setPastedText,
    pasteDelimiter,
    setPasteDelimiter,
    bankFiles,
    bankFileRows,
    bankFilesMissingAccount,
    bankAccounts,
    bankWarnings,
    showBankRules,
    setShowBankRules,
    ruleGroup,
    setRuleGroup,
    categoryRuleDraft,
    setCategoryRuleDraft,
    transferKeywordDraft,
    setTransferKeywordDraft,
    counterpartDraft,
    setCounterpartDraft,
    bankCategories,
    columnMapping,
    categoryTypes,
    accountTypes,
    setAccountTypes,
    accountBalances,
    setAccountBalances,
    accountBalanceDates,
    setAccountBalanceDates,
    universalStartDate,
    rememberedChoices,
    remembersNoColumn,
    importStartDate,
    setImportStartDate,
    importEndDate,
    setImportEndDate,
    selectedRows,
    currentPage,
    setCurrentPage,
    rowsPerPage,
    setRowsPerPage,
    duplicateIndices,
    duplicateMatches,
    newCategories,
    newAccounts,
    approvedCategories,
    existingDuplicates,
    existingDuplicateIndices,
    previewValidationIssues,
    previewWarnings,
    invalidRowSet,
    loading,
    dropProcessing,
    error,
    resultMessage,
    // derived
    currentHeaders,
    currentRows,
    duplicateSet,
    detectCategories,
    mappingValues,
    dateSkippedCount,
    previewIssues,
    linkedRows,
    filing,
    filingFacts,
    review,
    pickable,
    pickedCategories,
    categoryCell,
    mirroredMoves,
    setMirroredMovesAndPreview,
    runPreviewAction,
    otherAccount,
    takeOtherAccount,
    rowsThatWait,
    lookAlike,
    joinPairs,
    changedRows,
    cellWas,
    joinsAsOne,
    joinAsOne,
    joinAllAsOne,
    joiningRows,
    repeatsAreCopies,
    previewRowSets,
    newRowIndices,
    newRowCount,
    sendOtherChanges,
    countingNewRows,
    importAction,
    previewFilter,
    visibleRowIndices,
    filterCounts,
    applyPreviewFilter,
    totalPages,
    startRow,
    endRow,
    // actions
    init,
    loadImportLogs,
    deleteImportLog,
    applyUniversalStartDate,
    parsePastedData,
    goToMapping,
    goToPreview,
    applySavedMapping,
    applySheetChoices,
    toggleApprovedCategory,
    resetForm,
    handleFileSelect,
    clearUpload,
    uploadFile,
    chooseUploadedSheet,
    handleDragOver,
    handleDrop,
    addBankAccount,
    loadBankAccounts,
    typeHints,
    accountTypeOf,
    loadBankCategories,
    addBankFiles,
    readFile,
    handleBankFileSelect,
    handleBankDrop,
    updateBankFile,
    removeBankFile,
    processBankFiles,
    loadBankRules,
    syncBankRulesFromApi,
    loadRuleParts,
    syncedRulesMeta,
    rulesSyncError,
    rulesConflict,
    keepServerRules,
    mergeLocalRulesIntoServer,
    hasLegacyLocalRules,
    syncLegacyLocalRules,
    dismissLegacyLocalRules,
    switchRuleGroup,
    exportBankRules,
    previewBankRulesImport,
    applyBankRulesImport,
    reloadBankRulesIfProfileChanged,
    saveBankRules,
    resetBankRules,
    recalculateBankPreview,
    fetchGoogleSheet,
    forThisProfile,
    leftBehind,
    headed,

    handleColumnMappingChange,
    handleCategoryTypeToggle,
    toggleRow,
    toggleAll,
    handleImport,
  }
}

export type ImportFlow = ReturnType<typeof createImportFlow>
