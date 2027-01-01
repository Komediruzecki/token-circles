/**
 * IndexedDB Storage Adapter
 * Implements StorageAdapter for serverless/client-only operation using IndexedDB
 */
import { openDB } from 'idb'
import {
  profileCurrencies,
  relabelAccounts,
  UNCHOSEN_CURRENCY,
} from '../../../../shared/accountCurrency'
import { ACCOUNT_MESSAGES } from '../../../../shared/accountSchema'
import {
  defaultDriftCheck,
  openingMove,
  openingReachesBalance,
} from '../../../../shared/balanceAnchors'
import {
  checkBankImportRulesSpec,
  defaultBankImportRulesSpec,
  plannerRulesOf,
  storedPlannerRules,
} from '../../../../shared/bankImport/rulesSpec'
import { autopayAsks, autopayOn, autopayPlan, autopayStart } from '../../../../shared/billAutopay'
import {
  chargesFrom,
  describeChecks,
  matchBillPayments,
  newestChargeFirst,
  patternToLearn,
  paymentsToForget,
} from '../../../../shared/billMatcher'
import { isDueDateGoneBy } from '../../../../shared/billMissed'
import {
  baseAmountOf,
  legacyPaymentRows,
  paymentBehind,
  paymentToUndo,
  wroteExpense,
} from '../../../../shared/billPayments'
import {
  occurrenceNear,
  openOccurrence,
  paidDateFor,
  periodBegun,
} from '../../../../shared/billSchedule'
import {
  CHECKED_PERIOD_KIND,
  checkedPeriodPairKey,
  namesOneRow,
  remapCheckedPeriodDetail,
} from '../../../../shared/checkedPeriod'
import { planCategoryReset, resetKeepsIcon } from '../../../../shared/defaultCategories'
import { filedAfterMove, NOT_FILED } from '../../../../shared/filedBy'
import { storedImportChoices } from '../../../../shared/importChoices'
import {
  isImportSourceKind,
  isImportSourceSchedule,
  sourceJsonObject,
} from '../../../../shared/importSourceSchema'
import { JOIN_KIND, joinPairKey } from '../../../../shared/joinedLines'
import { toCents } from '../../../../shared/money'
import {
  inertVerdict,
  nextVerdict,
  PAYEE_WORD_SAMPLE,
  payeeWordStats,
} from '../../../../shared/payeeWords'
import {
  loanCategoryDefaults,
  personNameKey,
  pickLoanCategoryName,
  readLoanRole,
} from '../../../../shared/peopleLedger'
import { clashingProfileName, distinctProfileNames } from '../../../../shared/profileSchema'
import {
  isProfileSettingKey,
  localProfileSettingKey,
  PROFILE_SETTING_KEYS,
  splitLocalProfileSettingKey,
} from '../../../../shared/profileSettings'
import {
  RECEIPT_DOWNLOAD_TYPE,
  receiptTypeOfBytes,
  safeReceiptName,
} from '../../../../shared/receiptFiles'
import { readCurrencyCode } from '../../../../shared/settingsSchema'
import { editedLocalAmount } from '../../../../shared/transactionSchema'
import {
  backfillSourceOf,
  minimalTombstone,
  needsMinimizing,
} from '../../../../shared/transactionSources'
import { transferPairKey, waitingPairKey } from '../../../../shared/transferLinks'
import {
  STORAGE_NEW_EVENT,
  STORAGE_OPENED_EVENT,
  STORAGE_RELEASED_EVENT,
  STORAGE_UPGRADE_FAILED_EVENT,
  STORAGE_UPGRADING_EVENT,
} from '../apiError'
import {
  activeProfileId,
  followProfileIds,
  forgetProfile,
  householdProfileIds,
  NO_PROFILE_HERE,
  profileOpenedHere,
  rememberProfile,
} from '../apiProfileScope'
import { theme } from '../theme'
import {
  ANCHORS_STORE,
  anchorsOfAccount,
  countingDeltas,
  latestAnchorDays,
  localComputedBalance,
  localEffects,
  writeOpeningAnchors,
  writeRowsAgreed,
} from './anchorStore'
import {
  BACKUP_EXTENSION_SETTINGS_KEY,
  BACKUP_VERSION,
  backupExtensionsFrom,
  backupSettingsRows,
  decodeBase64,
  exportReceiptFiles,
  readBackupExtensions,
  receiptBytesFrom,
  validateBackupForLocalRestore,
} from './backup'
import {
  announceConnectionReleased,
  announceUpgradeBlocked,
  clearUpgradeBlocked,
} from './connectionNotices'
import { DB_VERSION } from './dbVersion'
import { EDITS } from './exampleEdits.messages'
import { EXAMPLE_TIERS, exampleProfilesAmong, forgetProfileLocalKeys } from './exampleProfiles'
import {
  EXAMPLE_CATEGORY_COLORS,
  EXAMPLE_SEED_VERSION,
  EXAMPLE_TIER_NAMES,
  LOAN_CATEGORIES,
  localDay,
  planExampleProfiles,
} from './exampleSeed'
import { openRestoredProfile } from './restoredProfile'
import { addKeepingIds, asRetirementGoalRow, isLegacyRetirementGoal } from './retirementGoalRows'
import { StorageBlockedError } from './storageTrouble'
import { DEFAULT_PROFILE_NAME, fileUnfiledRows } from './unfiledProfileRows'
import type { IDBPDatabase, IDBPTransaction } from 'idb'
import type {
  AutopayAnswer,
  AutopayAsk,
  AutopayBill,
  AutopayRecord,
  ImportedDays,
} from '../../../../shared/billAutopay'
import type {
  CheckedCharge,
  MatchBill,
  MatchDecision,
  MatchPayment,
  PaymentToCheck,
} from '../../../../shared/billMatcher'
import type {
  BillPayment,
  LegacyPaidBill,
  LegacyTransaction,
  MarkPaidChoice,
  NewBillPayment,
  ReplacedPayment,
  UndoTarget,
} from '../../../../shared/billPayments'
import type { Kind, KindedCategory } from '../../../../shared/guidance/kinds'
import type { ImportCheckReason, SheetKey } from '../../../../shared/importChoices'
import type { PayeeWordRow, PayeeWordStats } from '../../../../shared/payeeWords'
import type {
  Account,
  BalanceEntry,
  Budget,
  Category,
  ExportData,
  ExportProfile,
  Goal,
  Loan,
  LogEntry,
  RestoreOutcome,
  Settings,
  StorageAdapter,
  Transaction,
  TransactionFilters,
} from '../../types/storage'
import type { ExampleTier } from './exampleProfiles'
import type { AccountKey, ExamplePlan, PlannedTransaction } from './exampleSeed'

const DB_NAME = 'finance-manager'

/** A readwrite transaction a caller opened and commits, over the stores the callee names. */
type WriteTx = IDBPTransaction<unknown, string[], 'readwrite'>
// DB_VERSION lives in ./dbVersion, which the build stamps into version.json for the deploy's
// never-go-down check (deploy-frontend.yml). Raise it there.

/** The store of people for the People Ledger (shared/peopleLedger.ts), the Worker's `people` table. */
export const PEOPLE_STORE = 'people'

/** The store of source records (shared/transactionSources.ts), the Worker's transaction_sources. */
export const SOURCES_STORE = 'transaction_sources'

/**
 * The store of the choices each sheet tab's import made (shared/importChoices.ts), the Worker's
 * import_choices (migration 0049): one per profile per sheet tab.
 */
export const CHOICES_STORE = 'import_choices'

/**
 * The store of transfers to check and decisions on pairs of rows (shared/transferReviews.ts), the
 * Worker's transfer_reviews (migration 0046).
 */
export const REVIEWS_STORE = 'transfer_reviews'

/**
 * The store of bill payments (shared/billPayments.ts), the Worker's bill_payments (migration
 * 0054): one row per date a bill is paid for, naming the transaction that paid it, or none when it
 * was paid outside the app.
 */
export const PAYMENTS_STORE = 'bill_payments'

/**
 * The store of charges a person said are not a bill's ("Not this one", "Keep both", or an undo of
 * a linked charge), the Worker's bill_match_decisions (migration 0054): the matcher neither links
 * such a charge to the bill nor asks about it again. It goes with its profile, its bill and its
 * transaction.
 */
export const DECISIONS_STORE = 'bill_match_decisions'

/**
 * The store of a loan's linked payments (shared/loanHistory), the Worker's loan_payments (migration
 * 0070): one row per installment, extra payment, fee, interim interest, premium or payout linked to
 * a loan, naming the transaction that paid it (none when paid another way) and the run it was
 * linked in. A transaction pays one loan, and a loan or a bill, never both.
 */
export const LOAN_PAYMENTS_STORE = 'loan_payments'

/** A "paid another way" row's key in LOAN_PAYMENTS_STORE's unique by_outside index. */
export function loanOutsideKey(loanId: number, dueDate: string, role: string): string {
  return `${loanId}|${dueDate}|${role}`
}

/** The store of transactions a person said are not a loan's ("Not this loan"), the Worker's loan_match_decisions. */
export const LOAN_DECISIONS_STORE = 'loan_match_decisions'

/**
 * The store of the keys of deleted transactions (shared/clientKey.ts), the Worker's
 * transaction_key_tombstones (migration 0064): one per profile per key, keyed [profile_id,
 * client_key], with the instant the row was deleted. An add under a key the profile deleted is
 * refused (ClientKeyDeletedError), so a deleted entry never comes back. Deleting rows writes them
 * and clearing a profile's data keeps them; deleting the profile, resetting the example data and
 * erasing everything take them.
 */
export const KEY_TOMBSTONES_STORE = 'clientKeyTombstones'

/** An add under a key whose row this profile deleted (KEY_TOMBSTONES_STORE): nothing was stored. */
export class ClientKeyDeletedError extends Error {
  constructor() {
    super('client_key_deleted')
    this.name = 'ClientKeyDeletedError'
  }
}

/**
 * Within a readwrite transaction over the transactions it deletes: a tombstone for each deleted
 * row that had a key, as the Worker's trigger writes it (migration 0064). The store is opened only
 * when a row has a key, so a caller deleting rows that never have one (the example data, a bill's
 * own expense) need not open it.
 */
export async function keepKeysOfDeleted(
  t: { objectStore(name: string): { put(value: unknown): Promise<unknown> } },
  rows: Iterable<{ profile_id?: unknown; client_key?: unknown } | undefined>
): Promise<void> {
  const deletedAt = new Date().toISOString()
  for (const row of rows) {
    if (typeof row?.client_key !== 'string' || typeof row.profile_id !== 'number') continue
    await t.objectStore(KEY_TOMBSTONES_STORE).put({
      profile_id: row.profile_id,
      client_key: row.client_key,
      deleted_at: deletedAt,
    })
  }
}

/** The stores a delete that can take payments with it opens, beside its own. */
export const PAYMENT_STORES = [
  'bills',
  PAYMENTS_STORE,
  DECISIONS_STORE,
  LOAN_PAYMENTS_STORE,
  LOAN_DECISIONS_STORE,
] as const

/**
 * The profile rows each profile's payee-words verdicts were last judged on, as their count and
 * newest id (_refreshPayeeVerdictsInTx): this tab judges again only when they changed.
 */
const payeeVerdictMarkers = new Map<number, string>()

/**
 * What `profileId`'s rows say about payee words (shared/payeeWords.ts), read in `t` as the Worker
 * reads them (worker/src/payeeWords.ts): its newest PAYEE_WORD_SAMPLE rows, by date and then id,
 * walked back on the date index so a profile of 20,000 rows reads 2,000 of them, and its
 * categories.
 */
export async function payeeWordStatsIn(t: any, profileId: number): Promise<PayeeWordStats> {
  const rows: PayeeWordRow[] = []
  let cursor = await t.objectStore('transactions').index('by_date').openCursor(null, 'prev')
  while (cursor && rows.length < PAYEE_WORD_SAMPLE) {
    const row = cursor.value as PayeeWordRow & { profile_id?: unknown }
    if (row.profile_id === profileId) rows.push(row)
    cursor = await cursor.continue()
  }
  const categories = await t.objectStore('categories').index('by_profile').getAll(profileId)
  return payeeWordStats(rows, categories as KindedCategory[])
}

/** One of autopay's questions, as the Worker's AutopayToAsk lists it. */
export interface LocalAutopayToAsk extends AutopayAsk {
  bill_name: string
  profile_id: number
}

/** What checkBillPayments answers: the matcher's questions about charges, and autopay's. */
export interface LocalBillQuestions {
  checks: PaymentToCheck[]
  asks: LocalAutopayToAsk[]
  /** Where the profile's imports reach, as this run read them: missed payments read it too. */
  imported?: ImportedDays
}

type PaymentStore = {
  index(name: 'by_bill' | 'by_transaction' | 'by_profile' | 'by_loan'): {
    getAll(query: IDBValidKey): Promise<any[]>
  }
  put(value: any): Promise<unknown>
  delete(key: IDBValidKey): Promise<unknown>
}

/** The bills, payments and decisions stores of an open readwrite transaction on PAYMENT_STORES. */
export interface PaymentStores {
  bills: { get(key: IDBValidKey): Promise<any>; put(value: any): Promise<unknown> }
  payments: PaymentStore
  decisions: PaymentStore
  /** A loan's linked payments and its "Not this loan" decisions (LOAN_PAYMENTS_STORE). */
  loanPayments: PaymentStore
  loanDecisions: PaymentStore
}

/** PAYMENT_STORES of `t`, for the functions below. */
export function paymentStoresOf(t: { objectStore(name: string): unknown }): PaymentStores {
  return {
    bills: t.objectStore('bills') as PaymentStores['bills'],
    payments: t.objectStore(PAYMENTS_STORE) as PaymentStore,
    decisions: t.objectStore(DECISIONS_STORE) as PaymentStore,
    // Opened when read: a delete of a bill alone opens no loan store.
    get loanPayments() {
      return t.objectStore(LOAN_PAYMENTS_STORE) as PaymentStore
    },
    get loanDecisions() {
      return t.objectStore(LOAN_DECISIONS_STORE) as PaymentStore
    },
  }
}

/**
 * Within a readwrite transaction on the bills and payments stores: each bill's last_paid_date (and
 * last_paid, which older versions of this app read) becomes the latest paid_date of its rows, or
 * null with none, as the Worker's triggers keep it (migration 0054). Every place that adds or
 * removes a payment runs this after, since IndexedDB has no triggers.
 */
export async function syncBillPaidDates(
  stores: Pick<PaymentStores, 'bills' | 'payments'>,
  billIds: Iterable<number>
): Promise<void> {
  for (const billId of new Set(billIds)) {
    const bill = (await stores.bills.get(billId)) as Record<string, unknown> | undefined
    if (!bill) continue
    let latest: string | null = null
    for (const row of await stores.payments.index('by_bill').getAll(billId)) {
      const day = row.paid_date
      if (typeof day === 'string' && (latest === null || day > latest)) latest = day
    }
    if (bill.last_paid_date === latest && (bill.last_paid ?? null) === latest) continue
    await stores.bills.put({ ...bill, last_paid_date: latest, last_paid: latest })
  }
}

/**
 * A payment whose transaction is being deleted: it goes, or, when the bank's charge took it over
 * from a payment made outside the app, it goes back to that payment (shared/billPayments.ts
 * paymentBehind), as the Worker's trigger on transactions does (migrations 0055 and 0056).
 * Autopay's comes back with no transaction, and the next read writes its expense again.
 */
async function releasePaymentOfDeleted(
  payments: PaymentStore,
  row: BillPayment & ReplacedPayment
): Promise<void> {
  const behind = paymentBehind(row)
  if (behind === null) {
    await payments.delete(row.id)
    return
  }
  // Autopay's comes back with no transaction: the next read of the profile's bills writes its
  // expense again (IndexedDBAdapter._refillAutopayInTx), as the Worker's does.
  await payments.put({
    ...row,
    kind: behind.kind,
    transaction_id: null,
    amount: behind.amount,
    paid_date: behind.paid_date,
    replaced_kind: null,
    replaced_amount: null,
    replaced_paid_date: null,
  })
}

/**
 * Within a readwrite transaction on PAYMENT_STORES: the payments and "Not this one" decisions
 * naming transactions being deleted go, so the dates they paid are open again, and those bills'
 * paid dates follow, as the Worker's AFTER DELETE trigger on transactions does (migrations 0054
 * and 0055). A row the bank's charge took over from a payment made outside the app goes back to
 * that payment instead. Every local delete of transactions runs this beside settleReviewsOfDeleted
 * or the purge.
 */
export async function dropPaymentsOfDeleted(
  stores: PaymentStores,
  transactionIds: Iterable<number>
): Promise<void> {
  const bills = new Set<number>()
  for (const transactionId of new Set(transactionIds)) {
    for (const row of await stores.payments.index('by_transaction').getAll(transactionId)) {
      await releasePaymentOfDeleted(stores.payments, row)
      bills.add(row.bill_id)
    }
    for (const decision of await stores.decisions.index('by_transaction').getAll(transactionId)) {
      await stores.decisions.delete(decision.id)
    }
    await dropLoanRowsOf(stores, 'by_transaction', transactionId)
  }
  await syncBillPaidDates(stores, bills)
}

/**
 * Within a readwrite transaction on PAYMENT_STORES: the loan payments and "Not this loan"
 * decisions a transaction, a loan or a profile names go (`index` and `key`), as the Worker's
 * triggers on transactions and loans and its profile deletes take them (migration 0070).
 */
export async function dropLoanRowsOf(
  stores: Pick<PaymentStores, 'loanPayments' | 'loanDecisions'>,
  index: 'by_transaction' | 'by_loan' | 'by_profile',
  key: number
): Promise<void> {
  for (const store of [stores.loanPayments, stores.loanDecisions]) {
    for (const row of await store.index(index).getAll(key)) await store.delete(row.id)
  }
}

/**
 * Within a readwrite transaction on the payments and decisions stores: a deleted bill's payments
 * and decisions go with it, as the Worker's AFTER DELETE trigger on bills does (migration 0054).
 */
export async function dropPaymentsOfBills(
  stores: Pick<PaymentStores, 'payments' | 'decisions'>,
  billIds: Iterable<number>
): Promise<void> {
  for (const billId of new Set(billIds)) {
    for (const row of await stores.payments.index('by_bill').getAll(billId)) {
      await stores.payments.delete(row.id)
    }
    for (const decision of await stores.decisions.index('by_bill').getAll(billId)) {
      await stores.decisions.delete(decision.id)
    }
  }
}

/**
 * Within a readwrite transaction on PAYMENT_STORES, once every transaction of the profiles is
 * deleted: their payments that named one go (or go back to the payment made outside the app they
 * took over), and every decision of theirs (each names one), with the bills' paid dates following,
 * as dropPaymentsOfDeleted does row by row.
 */
export async function dropPaymentsOfProfilesRows(
  stores: PaymentStores,
  profileIds: Iterable<number>
): Promise<void> {
  const bills = new Set<number>()
  for (const profileId of new Set(profileIds)) {
    for (const row of await stores.payments.index('by_profile').getAll(profileId)) {
      // Autopay's payments go with every transaction, as on the Worker, rather than coming back to
      // write a new expense: the ones the bank's charge took the place of, and any put back
      // already with no expense.
      if (
        row.replaced_kind === 'autopay' ||
        (row.kind === 'autopay' && (row.transaction_id ?? null) === null)
      ) {
        await stores.payments.delete(row.id)
        bills.add(row.bill_id)
        continue
      }
      if (row.transaction_id === null || row.transaction_id === undefined) continue
      await releasePaymentOfDeleted(stores.payments, row)
      bills.add(row.bill_id)
    }
    for (const decision of await stores.decisions.index('by_profile').getAll(profileId)) {
      await stores.decisions.delete(decision.id)
    }
    await dropLoanRowsOf(stores, 'by_profile', profileId)
  }
  await syncBillPaidDates(stores, bills)
}

/** A bill as the schedule reads it: a payment an older version recorded may carry only last_paid. */
export function billTiming<T extends Record<string, unknown>>(bill: T): T {
  return { ...bill, last_paid_date: bill.last_paid_date ?? bill.last_paid ?? null }
}

/**
 * The payment rows legacyPaymentRows makes for `bills`, from `transactions`, ready to add: each
 * bill read with its older last_paid when it has no last_paid_date, and a row that would clash with
 * one before it on its date or its transaction left out, as the Worker's INSERT OR IGNORE leaves
 * it (migration 0054), so a damaged pair of bills naming one expense cannot fail the write. Each
 * is made on the day it was paid (`createdAt` stands in for one with none), as the Worker's
 * migration 0058 dates the rows 0054 made.
 */
export function legacyPaymentRowsOf(
  bills: readonly Record<string, unknown>[],
  transactions: readonly Record<string, unknown>[],
  createdAt: string
): (NewBillPayment & { created_at: string })[] {
  const ided = <T extends Record<string, unknown>>(rows: readonly T[]) =>
    rows.filter(
      (row): row is T & { id: number; profile_id: number } =>
        Number.isSafeInteger(row.id) && Number.isSafeInteger(row.profile_id)
    )
  const made = legacyPaymentRows(
    ided(bills).map((bill) => billTiming(bill)) as unknown as LegacyPaidBill[],
    ided(transactions) as unknown as LegacyTransaction[]
  )
  const dates = new Set<string>()
  const taken = new Set<number>()
  const rows: (NewBillPayment & { created_at: string })[] = []
  for (const row of made) {
    const date = `${row.bill_id} ${row.occurrence}`
    if (dates.has(date)) continue
    if (row.transaction_id !== null && taken.has(row.transaction_id)) continue
    dates.add(date)
    if (row.transaction_id !== null) taken.add(row.transaction_id)
    // Made on the day it was paid, as Mark paid made it: missed payments (shared/billMissed.ts)
    // would read a row made today as a miss answered late.
    rows.push({ ...row, created_at: row.paid_date || createdAt })
  }
  return rows
}

/** Migration 0053's payment fields, cleared: payment rows hold what they held. */
export const LEGACY_PAYMENT_CLEARED = {
  payment_transaction_id: null,
  payment_wrote_transaction: null,
  payment_previous_paid_date: null,
} as const

/**
 * Within a readwrite transaction on the reviews store: the open items naming transactions being
 * deleted go (there is no pair left to decide), and every decision stays, without their ids, as
 * the Worker's AFTER DELETE trigger does (migration 0046). Every local delete that keeps the rows'
 * sources (keepSourcesOfDeleted) runs this beside it; one that removes the sources removes the
 * reviews keyed by them too (purgeSourcesOfProfiles; an undo runs undoLinksOfImport first).
 */
export async function settleReviewsOfDeleted(
  store: {
    index(name: 'by_first' | 'by_second'): { getAll(query: IDBValidKey): Promise<any[]> }
    put(value: any): Promise<unknown>
    delete(key: IDBValidKey): Promise<unknown>
  },
  transactionIds: Iterable<number>
): Promise<void> {
  for (const transactionId of transactionIds) {
    for (const side of ['first', 'second'] as const) {
      const index = side === 'first' ? 'by_first' : 'by_second'
      for (const review of await store.index(index).getAll(transactionId)) {
        // A line joined to the row goes with it too: there is no pair left (migration 0078).
        if (review.status === 'open' || (review.kind === 'join' && review.status === 'joined'))
          await store.delete(review.id)
        else await store.put({ ...review, [`${side}_transaction_id`]: null })
      }
    }
  }
}

/**
 * Within a readwrite transaction on the sources store: the sources of transactions being deleted
 * stay, marked deleted and naming no transaction, so the next import leaves those rows out. Each
 * keeps only what matching and the list of deleted rows read (minimalTombstone). A delete of
 * one transaction or a selection runs this, as the Worker's AFTER DELETE trigger does (migrations
 * 0045 and 0047). Deleting every transaction of a profile, an undo, a profile clear and a profile
 * deletion remove the sources instead.
 */
export async function keepSourcesOfDeleted(
  store: {
    index(name: 'by_transaction'): { getAll(query: IDBValidKey): Promise<any[]> }
    put(value: any): Promise<unknown>
  },
  transactionIds: Iterable<number>
): Promise<void> {
  const now = new Date().toISOString()
  for (const transactionId of transactionIds) {
    for (const source of await store.index('by_transaction').getAll(transactionId)) {
      await store.put({
        ...minimalTombstone(source),
        status: 'deleted',
        transaction_id: null,
        updated_at: now,
      })
    }
  }
}

/**
 * Within a readwrite transaction on the choices store: marks the profiles' remembered sheets with
 * `reason`, or only `key`'s tab (F4, shared/importChoices.ts check_reason). Their next import opens
 * Map columns first, and an import clears the mark, as on the Worker (importChoiceChecks.ts).
 */
export async function markChoicesToCheck(
  choices: {
    index(name: 'by_profile'): { getAll(query: IDBValidKey): Promise<any[]> }
    put(value: any): Promise<unknown>
  },
  profileIds: Iterable<number>,
  reason: ImportCheckReason,
  key?: SheetKey
): Promise<void> {
  const now = new Date().toISOString()
  for (const profileId of profileIds) {
    for (const row of await choices.index('by_profile').getAll(profileId)) {
      if (key && (row.sheet_id !== key.sheet_id || row.tab !== key.tab)) continue
      await choices.put({ ...row, check_reason: reason, updated_at: now })
    }
  }
}

/**
 * Within a readwrite transaction on the sources and reviews stores: every source record of the
 * given profiles goes, deleted rows' tombstones included, and every transfer review and decision,
 * which name those sources. Deleting every transaction of a profile runs this, as the Worker's
 * DELETE /api/transactions does, so the next import brings the rows back.
 */
export async function purgeSourcesOfProfiles(
  sources: {
    index(name: 'by_profile'): { getAll(query: IDBValidKey): Promise<any[]> }
    delete(key: IDBValidKey): Promise<unknown>
  },
  reviews: {
    index(name: 'by_profile'): { getAll(query: IDBValidKey): Promise<any[]> }
    delete(key: IDBValidKey): Promise<unknown>
  },
  profileIds: Iterable<number>
): Promise<void> {
  for (const profileId of profileIds) {
    for (const review of await reviews.index('by_profile').getAll(profileId)) {
      await reviews.delete(review.id)
    }
    for (const source of await sources.index('by_profile').getAll(profileId)) {
      await sources.delete(source.id)
    }
  }
}

/**
 * Within a readwrite transaction on the sources store: remove the sources one import wrote, as
 * undoing it does on the Worker (importBatchDeletes), so importing the same file again brings the
 * rows back.
 */
export async function removeSourcesOfImport(
  store: {
    index(name: 'by_profile'): { getAll(query: IDBValidKey): Promise<any[]> }
    delete(key: IDBValidKey): Promise<unknown>
  },
  profileId: number,
  importId: string
): Promise<number> {
  let removed = 0
  for (const source of await store.index('by_profile').getAll(profileId)) {
    if (source.import_id !== importId) continue
    await store.delete(source.id)
    removed++
  }
  return removed
}

/** Thrown by deleteAccount when transactions still reference the account.
 *  The accounts handler maps this to a 409 JSON response. */
export class AccountInUseError extends Error {
  constructor(message: string = ACCOUNT_MESSAGES.inUse) {
    super(message)
    this.name = 'AccountInUseError'
  }
}

export class ProfileOwnershipError extends Error {
  constructor(message = 'Linked record does not belong to this profile.') {
    super(message)
    this.name = 'ProfileOwnershipError'
  }
}

/**
 * Thrown by getCurrentProfileId when the profile this tab has open is not in the browser any more:
 * deleted in another tab, or every profile given a new id by a restore there. The router answers
 * it as the Worker does, 403 `profileGone` (handlers/helpers.ts), so the
 * write is refused, never filed on another profile. The tab opens one that exists when its profile
 * list comes in (App.tsx).
 */
export class ProfileGoneError extends Error {
  constructor() {
    super('The profile open in this tab is gone')
    this.name = 'ProfileGoneError'
  }
}

/**
 * Repair one transaction row's foreign keys in place (audit H-03): null any account / transfer
 * account / category FK that points at a record the row's own profile does NOT own, or at a
 * record that no longer exists. `acctProfile` / `catProfile` map record id → owning profile_id.
 * Returns true when at least one key was nulled. Pure and exported so the v11 migration and its
 * test share exactly the same decision logic.
 */
export function repairTransactionProfileLinks(
  row: {
    profile_id: number
    account_id?: number | null
    transfer_account_id?: number | null
    category_id?: number | null
  },
  acctProfile: Map<number, number>,
  catProfile: Map<number, number>
): boolean {
  let changed = false
  for (const key of ['account_id', 'transfer_account_id'] as const) {
    const fk = row[key]
    if (fk !== null && fk !== undefined && acctProfile.get(fk) !== row.profile_id) {
      row[key] = null
      changed = true
    }
  }
  const cat = row.category_id
  if (cat !== null && cat !== undefined && catProfile.get(cat) !== row.profile_id) {
    row.category_id = null
    changed = true
  }
  return changed
}

/**
 * The upgrade getDB() runs. Exported for the upgrade tests, which drive it at a version above
 * DB_VERSION to stand for a database another build has already moved on.
 */
export async function upgradeSchema(
  db: IDBPDatabase,
  oldVersion: number,
  _newVersion: number | null,
  // The versionchange transaction from idb; typed loosely so the v10/v11 data migrations can
  // walk the object stores without importing idb's deep generic cursor types. All store/index
  // creation (v1–v9) runs synchronously above the first `await` so IndexedDB still sees the
  // schema changes before the versionchange transaction starts committing.
  tx?: any
): Promise<void> {
  // v1: base stores
  if (oldVersion < 1) {
    db.createObjectStore('profiles', { keyPath: 'id', autoIncrement: true })

    const txns = db.createObjectStore('transactions', { keyPath: 'id', autoIncrement: true })
    txns.createIndex('by_profile', 'profile_id')
    txns.createIndex('by_date', 'date')
    txns.createIndex('by_category', 'category_id')
    txns.createIndex('by_type', 'type')

    const cats = db.createObjectStore('categories', { keyPath: 'id', autoIncrement: true })
    cats.createIndex('by_profile', 'profile_id')
    cats.createIndex('by_type', 'type')

    const accts = db.createObjectStore('accounts', { keyPath: 'id', autoIncrement: true })
    accts.createIndex('by_profile', 'profile_id')

    const budgets = db.createObjectStore('budgets', { keyPath: 'id', autoIncrement: true })
    budgets.createIndex('by_profile', 'profile_id')

    const goals = db.createObjectStore('goals', { keyPath: 'id', autoIncrement: true })
    goals.createIndex('by_profile', 'profile_id')

    const loans = db.createObjectStore('loans', { keyPath: 'id', autoIncrement: true })
    loans.createIndex('by_profile', 'profile_id')

    const bh = db.createObjectStore('balanceHistory', { keyPath: 'id', autoIncrement: true })
    bh.createIndex('by_account', 'account_id')

    const receipts = db.createObjectStore('receipts', { keyPath: 'id', autoIncrement: true })
    receipts.createIndex('by_profile', 'profile_id')
    receipts.createIndex('by_transaction', 'transaction_id')

    const pf = db.createObjectStore('portfolioHoldings', { keyPath: 'id', autoIncrement: true })
    pf.createIndex('by_profile', 'profile_id')

    db.createObjectStore('settings', { keyPath: 'key' })
  }

  // v2: bills store
  if (oldVersion < 2) {
    const bills = db.createObjectStore('bills', { keyPath: 'id', autoIncrement: true })
    bills.createIndex('by_profile', 'profile_id')
  }

  // v3: housings store
  if (oldVersion < 3) {
    const housings = db.createObjectStore('housings', { keyPath: 'id', autoIncrement: true })
    housings.createIndex('by_profile', 'profile_id')
  }

  // v4: recurring store
  if (oldVersion < 4) {
    const recurring = db.createObjectStore('recurring', { keyPath: 'id', autoIncrement: true })
    recurring.createIndex('by_profile', 'profile_id')
  }

  // v5: tags store
  if (oldVersion < 5) {
    const tags = db.createObjectStore('tags', { keyPath: 'id', autoIncrement: true })
    tags.createIndex('by_profile', 'profile_id')
  }

  // v6: logs store
  if (oldVersion < 6) {
    const logs = db.createObjectStore('logs', { keyPath: 'id', autoIncrement: true })
    logs.createIndex('by_level', 'level')
    logs.createIndex('by_timestamp', 'timestamp')
  }

  // v7: categoryMappings store
  if (oldVersion < 7) {
    const cm = db.createObjectStore('categoryMappings', { keyPath: 'id', autoIncrement: true })
    cm.createIndex('by_profile', 'profile_id')
  }

  // v8: no schema change — bills get `type` field via seed data and handler defaults.
  // IndexedDB is schemaless so existing records default to type='bill' in application code.

  // v9: import session logs (mirrors worker migration 0014_import_logs)
  if (oldVersion < 9) {
    const il = db.createObjectStore('import_logs', { keyPath: 'id', autoIncrement: true })
    il.createIndex('by_profile', 'profile_id')
  }

  // v12: saved import sources ("Connected Sources", mirrors worker migration 0020). Store
  // creation stays here — synchronous, above the first `await` in this function — so the
  // schema change lands before the v10/v11 data migrations start awaiting on `tx`.
  if (oldVersion < 12) {
    const is = db.createObjectStore('import_sources', { keyPath: 'id', autoIncrement: true })
    is.createIndex('by_profile', 'profile_id')
  }

  // v13: retirement goals get a store of their own, as they have a table of their own in the
  // worker (retirement_goals, apart from savings_goals). Created here, above the first `await`;
  // the rows that belong in it move at the end of this function.
  if (oldVersion < 13) {
    const rg = db.createObjectStore('retirement_goals', { keyPath: 'id', autoIncrement: true })
    rg.createIndex('by_profile', 'profile_id')
  }

  // v14: source records, one per row an import brought in (mirrors worker migration 0045). Created
  // here, above the first `await`; the backfill runs at the end of this function.
  if (oldVersion < 14) {
    const sources = db.createObjectStore(SOURCES_STORE, { keyPath: 'id', autoIncrement: true })
    sources.createIndex('by_profile', 'profile_id')
    sources.createIndex('by_transaction', 'transaction_id')
  }

  // v15: transfers to check and decisions on pairs of rows (mirrors worker migration 0046). One
  // record per pair of sources in a profile, as the Worker's unique (profile_id, pair_key).
  if (oldVersion < 15) {
    const reviews = db.createObjectStore(REVIEWS_STORE, { keyPath: 'id', autoIncrement: true })
    reviews.createIndex('by_profile', 'profile_id')
    reviews.createIndex('by_pair', ['profile_id', 'pair_key'], { unique: true })
    reviews.createIndex('by_first', 'first_transaction_id')
    reviews.createIndex('by_second', 'second_transaction_id')
  }

  // v17: balance anchors (mirrors worker migration 0048): one per account per day, as the Worker's
  // unique (account_id, as_of_date). Created here, above the first `await`; each account's opening
  // anchor is written at the end of this function.
  if (oldVersion < 17) {
    const anchors = db.createObjectStore(ANCHORS_STORE, { keyPath: 'id', autoIncrement: true })
    anchors.createIndex('by_profile', 'profile_id')
    anchors.createIndex('by_account', 'account_id')
    anchors.createIndex('by_account_day', ['account_id', 'as_of_date'], { unique: true })
  }

  // v18: the choices each sheet tab's import made (mirrors worker migration 0049), one per profile
  // per sheet tab, as the Worker's unique (profile_id, sheet_id, tab). A new store and nothing to
  // move: the choices start with the first import of each sheet after it.
  if (oldVersion < 18) {
    const choices = db.createObjectStore(CHOICES_STORE, { keyPath: 'id', autoIncrement: true })
    choices.createIndex('by_profile', 'profile_id')
    choices.createIndex('by_sheet', ['profile_id', 'sheet_id', 'tab'], { unique: true })
  }

  // v19: people store (mirrors worker migration 0050_people_ledger.sql), keyed per profile by
  // unique (profile_id, name_key). Created here, above the first `await`; existing cross-profile
  // borrowed/reimbursement legs move to a dedicated holds_loans category at the end of this function.
  if (oldVersion < 19) {
    const people = db.createObjectStore(PEOPLE_STORE, { keyPath: 'id', autoIncrement: true })
    people.createIndex('by_profile', 'profile_id')
    people.createIndex('by_name_key', ['profile_id', 'name_key'], { unique: true })
  }

  // v21: bill payments and "Not this one" decisions (mirrors worker migration 0054). One payment
  // per bill per date and one per transaction, as the Worker's unique keys: a row paid outside the
  // app names no transaction, and IndexedDB leaves a record whose key is null out of the index, as
  // the Worker's partial index leaves it. Created here, above the first `await`; the payments the
  // bills recorded before are moved into rows at the end of this function.
  if (oldVersion < 21) {
    const payments = db.createObjectStore(PAYMENTS_STORE, { keyPath: 'id', autoIncrement: true })
    payments.createIndex('by_profile', 'profile_id')
    payments.createIndex('by_bill', 'bill_id')
    payments.createIndex('by_bill_occurrence', ['bill_id', 'occurrence'], { unique: true })
    payments.createIndex('by_transaction', 'transaction_id', { unique: true })
    const decisions = db.createObjectStore(DECISIONS_STORE, { keyPath: 'id', autoIncrement: true })
    decisions.createIndex('by_profile', 'profile_id')
    decisions.createIndex('by_bill', 'bill_id')
    decisions.createIndex('by_transaction', 'transaction_id')
    decisions.createIndex('by_pair', ['bill_id', 'transaction_id'], { unique: true })
  }

  // v23: the key a quick entry is sent with (mirrors worker migration 0059, shared/clientKey.ts):
  // one transaction per key in a profile, so an entry sent again lands once. A row stored with no
  // key, every other one, is left out of the index, as the Worker's partial index leaves it out.
  if (oldVersion < 23 && tx) {
    const transactions = tx.objectStore('transactions')
    if (!transactions.indexNames.contains('by_client_key')) {
      transactions.createIndex('by_client_key', ['profile_id', 'client_key'], { unique: true })
    }
  }

  // v25: the keys of deleted transactions (mirrors worker migration 0064, shared/clientKey.ts), so a
  // resend of an entry deleted since is refused. Gated on the store, not the version alone: a
  // database another build moved past 25 still gets it. Created above the first `await`.
  if (!db.objectStoreNames.contains(KEY_TOMBSTONES_STORE)) {
    const tombstones = db.createObjectStore(KEY_TOMBSTONES_STORE, {
      keyPath: ['profile_id', 'client_key'],
    })
    tombstones.createIndex('by_profile', 'profile_id')
  }

  // v26: a loan's linked payments and "Not this loan" decisions (mirrors worker migration 0070,
  // shared/loanHistory). Gated on the stores, not the version alone (dbVersion.ts). One row per
  // transaction, due date and role, as the Worker's unique index; the rules that a transaction pays
  // one loan and no bill are kept by the handlers, which IndexedDB cannot check across stores.
  if (!db.objectStoreNames.contains(LOAN_PAYMENTS_STORE)) {
    const loanPayments = db.createObjectStore(LOAN_PAYMENTS_STORE, {
      keyPath: 'id',
      autoIncrement: true,
    })
    loanPayments.createIndex('by_profile', 'profile_id')
    loanPayments.createIndex('by_loan', 'loan_id')
    loanPayments.createIndex('by_transaction', 'transaction_id')
    loanPayments.createIndex('by_payment', ['transaction_id', 'due_date', 'role'], { unique: true })
    // One "paid another way" per date and role (the Worker's partial unique index): only such a
    // row has an outside_key, `${loan_id}|${due_date}|${role}` (loanOutsideKey).
    loanPayments.createIndex('by_outside', 'outside_key', { unique: true })
  }
  if (!db.objectStoreNames.contains(LOAN_DECISIONS_STORE)) {
    const loanDecisions = db.createObjectStore(LOAN_DECISIONS_STORE, {
      keyPath: 'id',
      autoIncrement: true,
    })
    loanDecisions.createIndex('by_profile', 'profile_id')
    loanDecisions.createIndex('by_loan', 'loan_id')
    loanDecisions.createIndex('by_transaction', 'transaction_id')
    loanDecisions.createIndex('by_pair', ['loan_id', 'transaction_id'], { unique: true })
  }

  // v10: unify the account starting-date field name (audit D7). The same concept was
  // written under three names — canonical `starting_date` (read by the UI + worker), plus
  // legacy `starting_balance_date` (demo seed) and `balance_date` (CSV/bank import). Only
  // `starting_date` is ever read, so backfill it from either legacy field for any account
  // row that lacks it. Uses the upgrade transaction so the data migration commits with the
  // version bump. Guarded on `tx` so a fresh DB (no legacy rows) is a no-op.
  if (oldVersion < 10 && oldVersion >= 1 && tx) {
    const store = tx.objectStore('accounts')
    // Cursor walk is awaited request-by-request within the upgrade transaction (idb keeps
    // it alive as long as each awaited op belongs to that transaction).
    let cursor = await store.openCursor()
    while (cursor) {
      const a = cursor.value as Record<string, unknown>
      if (a && (a.starting_date === null || a.starting_date === undefined)) {
        const legacy = a.starting_balance_date ?? a.balance_date
        if (legacy !== null && legacy !== undefined) {
          a.starting_date = legacy
          await cursor.update(a)
        }
      }
      cursor = await cursor.continue()
    }
  }

  // v11: repair cross-profile foreign keys on existing transactions (audit H-03). PR #377
  // began rejecting NEW transactions whose account/category belongs to another profile, but
  // rows corrupted before that (e.g. a household import that linked a profile-A transaction to
  // profile-B's account) still exist. Because the adapter used to re-validate the whole row on
  // every edit, those rows became un-editable — ANY edit (even description-only) threw
  // ProfileOwnershipError. Null out each foreign key that points at a record the row's own
  // profile doesn't own (or a record that no longer exists) so the row is consistent and
  // editable again. Account balances that drifted from the old worker mis-scoping are healed
  // separately by recomputeBalances (accounts > recompute-balances).
  if (oldVersion < 11 && oldVersion >= 1 && tx) {
    const accounts = (await tx.objectStore('accounts').getAll()) as Record<string, any>[]
    const categories = (await tx.objectStore('categories').getAll()) as Record<string, any>[]
    const acctProfile = new Map<number, number>(accounts.map((a) => [a.id, a.profile_id]))
    const catProfile = new Map<number, number>(categories.map((cat) => [cat.id, cat.profile_id]))
    const store = tx.objectStore('transactions')
    let cursor = await store.openCursor()
    while (cursor) {
      const row = cursor.value as {
        profile_id: number
        account_id?: number | null
        transfer_account_id?: number | null
        category_id?: number | null
      }
      if (repairTransactionProfileLinks(row, acctProfile, catProfile)) {
        await cursor.update(row)
      }
      cursor = await cursor.continue()
    }
  }

  // v12: tagRules store — saved filters that attach a tag to matching transactions
  // (mirrors worker migration 0021_tag_rules).
  if (oldVersion < 12) {
    const tagRules = db.createObjectStore('tagRules', { keyPath: 'id', autoIncrement: true })
    tagRules.createIndex('by_profile', 'profile_id')
    tagRules.createIndex('by_tag', 'tag_id')
  }

  // v13: move the retirement goals into their store. Until now the Retirement page's goals were
  // filed among the savings goals, where the Goals page listed them; and a backup restore parked
  // a server backup's retirement goals in the backup extensions, where no page read them. Both
  // move. A row moves out of `goals` only when it is certainly a retirement goal
  // (isLegacyRetirementGoal); every savings goal stays exactly as it was. A test database may
  // lack either source store, so each is checked.
  //
  // Everything is copied before anything is removed. idb does not abort the upgrade when this
  // function throws, so whatever ran before a throw commits: that must never be a removal whose
  // copy had not been written.
  if (oldVersion < 13 && oldVersion >= 1 && tx) {
    const moving: Record<string, unknown>[] = []
    const movedKeys: IDBValidKey[] = []
    if (db.objectStoreNames.contains('goals')) {
      let cursor = await tx.objectStore('goals').openCursor()
      while (cursor) {
        const row = cursor.value as Record<string, unknown>
        if (isLegacyRetirementGoal(row)) {
          moving.push(asRetirementGoalRow(row))
          movedKeys.push(cursor.primaryKey)
        }
        cursor = await cursor.continue()
      }
    }
    const settings = db.objectStoreNames.contains('settings') ? tx.objectStore('settings') : null
    const parked = settings ? await settings.get(BACKUP_EXTENSION_SETTINGS_KEY) : undefined
    const parkedRows = readBackupExtensions(parked?.value).retirementGoals
    for (const row of parkedRows) {
      if (row && typeof row === 'object' && !Array.isArray(row)) {
        moving.push(asRetirementGoalRow(row))
      }
    }
    // The two sources were numbered independently, so their ids can collide.
    await addKeepingIds(tx.objectStore('retirement_goals'), moving)
    for (const key of movedKeys) await tx.objectStore('goals').delete(key)
    if (settings && parkedRows.length > 0) {
      await settings.put({ ...parked, value: { ...parked.value, retirementGoals: [] } })
    }
  }

  // v14: every stored transaction with an import id gets one source of kind 'backfill' from its
  // stored columns, as worker migration 0045 does (backfillSourceOf), so an imported row edited or
  // deleted after this upgrade stays as it is on the next import. Rows typed in the app get none.
  if (oldVersion < 14 && oldVersion >= 1 && tx && db.objectStoreNames.contains('transactions')) {
    const now = new Date().toISOString()
    const transactions = (await tx.objectStore('transactions').getAll()) as Record<
      string,
      unknown
    >[]
    const sources = tx.objectStore(SOURCES_STORE)
    for (const transaction of transactions) {
      const source = backfillSourceOf(transaction, now)
      if (source) await sources.add(source)
    }
  }

  // v15: sources made before keep the Type and Category cells empty, as the Worker's columns
  // default (migration 0046).
  if (oldVersion < 15 && oldVersion >= 14 && tx) {
    const sources = tx.objectStore(SOURCES_STORE)
    for (const source of (await sources.getAll()) as Record<string, unknown>[]) {
      if (typeof source.raw_type === 'string' && typeof source.raw_category === 'string') continue
      await sources.put({
        ...source,
        raw_type: typeof source.raw_type === 'string' ? source.raw_type : '',
        raw_category: typeof source.raw_category === 'string' ? source.raw_category : '',
      })
    }
  }

  // v16: the tombstones of rows deleted before keep only what matching and the list of deleted
  // rows read, as worker migration 0047 clears them (minimalTombstone). updated_at stays: it says
  // when the row was deleted.
  if (oldVersion < 16 && oldVersion >= 14 && tx && db.objectStoreNames.contains(SOURCES_STORE)) {
    const sources = tx.objectStore(SOURCES_STORE)
    for (const source of (await sources.getAll()) as Record<string, unknown>[]) {
      if (needsMinimizing(source)) await sources.put(minimalTombstone(source))
    }
  }

  // v17: each account's drift settings and opening anchor, as worker migration 0048 writes them
  // (anchorStore.ts writeOpeningAnchors): no balance anyone sees changes.
  if (oldVersion < 17 && oldVersion >= 1 && tx && db.objectStoreNames.contains('accounts')) {
    await writeOpeningAnchors(
      {
        accounts: tx.objectStore('accounts'),
        transactions: db.objectStoreNames.contains('transactions')
          ? tx.objectStore('transactions')
          : null,
        anchors: tx.objectStore(ANCHORS_STORE),
      },
      new Date().toISOString()
    )
  }

  // v19: move existing cross-profile borrowed/reimbursement legs into a dedicated holds_loans
  // category per (profile_id, type), leaving ordinary categories (like Reimbursements) and their
  // other rows completely untouched (mirrors worker migration 0050_people_ledger.sql).
  if (
    oldVersion < 19 &&
    oldVersion >= 1 &&
    tx &&
    db.objectStoreNames.contains('transactions') &&
    db.objectStoreNames.contains('categories')
  ) {
    const catStore = tx.objectStore('categories')
    const txStore = tx.objectStore('transactions')
    const allCats = (await catStore.getAll()) as Array<Record<string, unknown>>
    const allTxns = (await txStore.getAll()) as Array<Record<string, unknown>>
    const crossLoanLegs = allTxns.filter(
      (row) =>
        typeof row.transfer_group_id === 'string' &&
        row.transfer_group_id !== '' &&
        (row.transfer_role === 'borrowed' || row.transfer_role === 'reimbursement') &&
        (row.type === 'expense' || row.type === 'income')
    )
    if (crossLoanLegs.length > 0) {
      const neededByProfile = new Map<number, Set<'expense' | 'income'>>()
      for (const leg of crossLoanLegs) {
        const pid = Number(leg.profile_id)
        const set = neededByProfile.get(pid) ?? new Set<'expense' | 'income'>()
        set.add(leg.type as 'expense' | 'income')
        neededByProfile.set(pid, set)
      }
      const now = new Date().toISOString()
      const loanCatByProfileType = new Map<string, number>()
      for (const [pid, types] of neededByProfile) {
        const profileCats = allCats
          .filter((c) => Number(c.profile_id) === pid)
          .sort((a, b) => Number(a.id) - Number(b.id))
        const existingNames = new Set(
          profileCats.map((c) => (typeof c.name === 'string' ? c.name.trim().toLowerCase() : ''))
        )
        for (const type of ['expense', 'income'] as const) {
          if (!types.has(type)) continue
          const existing = profileCats.find((c) => c.type === type && Boolean(c.holds_loans))
          if (existing && typeof existing.id === 'number') {
            loanCatByProfileType.set(`${pid}:${type}`, existing.id)
            continue
          }
          const name = pickLoanCategoryName(existingNames)
          existingNames.add(name.toLowerCase())
          const defaults = loanCategoryDefaults(type)
          const createdId = (await catStore.add({
            name,
            color: defaults.color,
            icon: defaults.icon,
            type,
            parent_id: null,
            tax_deductible: false,
            exclude_from_totals: true,
            holds_loans: true,
            kind: null,
            essential: null,
            profile_id: pid,
            created_at: now,
          })) as number
          loanCatByProfileType.set(`${pid}:${type}`, createdId)
        }
      }
      for (const leg of crossLoanLegs) {
        const targetId = loanCatByProfileType.get(`${Number(leg.profile_id)}:${String(leg.type)}`)
        if (targetId !== undefined && leg.category_id !== targetId) {
          await txStore.put({ ...leg, category_id: targetId })
        }
      }
    }
  }

  // v20: every balance anchor but the opening records the rows its period has now, as worker
  // migration 0051 does (anchorStore.ts writeRowsAgreed): an import holds rows at a check only
  // while they are all there. A new field on the anchors and no new store or index.
  if (oldVersion < 20 && oldVersion >= 17 && tx && db.objectStoreNames.contains(ANCHORS_STORE)) {
    await writeRowsAgreed({
      accounts: tx.objectStore('accounts'),
      transactions: db.objectStoreNames.contains('transactions')
        ? tx.objectStore('transactions')
        : null,
      anchors: tx.objectStore(ANCHORS_STORE),
    })
  }

  // v21: each bill's payments as rows, as worker migration 0054 makes them
  // (shared/billPayments.ts legacyPaymentRows): its latest payment with the expense it named, the
  // one before it that an undo put back, and Mark paid's expense for one that named none. The
  // bills' payment fields are cleared after, as nothing reads or writes them again. The paid dates
  // stay as they were, as the Worker's do: its triggers come after the backfill.
  if (
    oldVersion < 21 &&
    oldVersion >= 1 &&
    tx &&
    db.objectStoreNames.contains('bills') &&
    db.objectStoreNames.contains('transactions')
  ) {
    const billStore = tx.objectStore('bills')
    const bills = (await billStore.getAll()) as Record<string, unknown>[]
    const transactions = (await tx.objectStore('transactions').getAll()) as Record<
      string,
      unknown
    >[]
    const payments = tx.objectStore(PAYMENTS_STORE)
    for (const row of legacyPaymentRowsOf(bills, transactions, new Date().toISOString())) {
      await payments.add(row)
    }
    for (const bill of bills) await billStore.put({ ...bill, ...LEGACY_PAYMENT_CLEARED })
  }

  // v24 (written as v22, shipped after main's v23): a loan has one payment bill, as worker
  // migration 0057's unique index holds it. A bill naming no loan (null) is not in the index. A
  // database that has two bills naming one loan keeps the one the Loans page reads
  // (as shared/loanPayments.ts paymentBillOf picks it: an active one, the lowest id first) and the others name
  // no loan, so the index can be made.
  //
  // Gated on the index being missing, not on oldVersion (dbVersion.ts): a database at 21, 22 or 23,
  // or one a later build moved past without it, gets the index and the repair from whichever
  // upgrade runs next.
  if (
    tx &&
    db.objectStoreNames.contains('bills') &&
    !tx.objectStore('bills').indexNames.contains('by_loan')
  ) {
    const billStore = tx.objectStore('bills')
    const bills = (await billStore.getAll()) as Record<string, unknown>[]
    const byLoan = new Map<number, Record<string, unknown>[]>()
    for (const bill of bills) {
      const loanId = bill.loan_id
      if (loanId === null || loanId === undefined || loanId === '') continue
      const list = byLoan.get(Number(loanId)) ?? []
      list.push(bill)
      byLoan.set(Number(loanId), list)
    }
    for (const named of byLoan.values()) {
      if (named.length < 2) continue
      // As paymentBillOf picks it, written out here so the local database's chunk loads none
      // of the loan payment code: an active one first, then the lowest id.
      const active = (bill: Record<string, unknown>) =>
        bill.is_active !== 0 && bill.is_active !== false
      const kept = [...named].sort(
        (a, b) => Number(active(b)) - Number(active(a)) || Number(a.id) - Number(b.id)
      )[0]
      for (const bill of named) {
        if (bill !== kept) await billStore.put({ ...bill, loan_id: null })
      }
    }
    billStore.createIndex('by_loan', 'loan_id', { unique: true })
  }
}

let dbPromise: ReturnType<typeof openDB> | null = null
/** Why this tab gave its connection up for another tab, once it has. */
let releasedFor: 'upgrade' | 'reset' | null = null
/** A page covers the app and says so (ReleasedNotice), so the notice would only repeat it. */
let releaseCovered = false
/** This tab's upgrade is waiting for another tab to close its connection. */
let upgradeBlocked = false
/** A request gave up waiting for the open (databaseOpen): say so on window once it opens. */
let gaveUpWaiting = false
/**
 * This tab's own upgrade is running. Some steps rewrite every transaction (the v14, v21 and v23
 * backfills), which takes a while on a phone with years of rows, and a reload in the middle aborts
 * it and starts it again from the beginning. While it runs, a request waits with no deadline.
 */
let upgrading = false
/** This tab's latest open upgraded older data: a failure of that open is the upgrade stopping partway. */
let upgradeRan = false

/**
 * How long a request waits for the database to open before it says why it cannot (databaseOpen).
 * An open with nothing to upgrade takes milliseconds; one that upgrades a phone's worth of rows
 * takes a few seconds. Ten is past both, and short enough that the boot screen says why soon
 * after it said it is still loading (STILL_LOADING_MS in components/OrbitSpinner.tsx).
 */
export const OPEN_DEADLINE_MS = 10_000
let openDeadlineMs = OPEN_DEADLINE_MS

/** Tests only: a shorter wait for the open. */
export function __setOpenDeadlineForTest(ms: number | null): void {
  openDeadlineMs = ms ?? OPEN_DEADLINE_MS
}

/**
 * The database, or a StorageBlockedError once it has not opened within the deadline: blocked by
 * another tab, given up to a newer one, or not answered at all (storageTrouble.ts). The open itself
 * carries on, so a later request (Try again, or the boot screen on STORAGE_OPENED_EVENT) gets the
 * database as soon as it opens. An open that fails says why too: a VersionError means a newer
 * build moved the data on. While this tab's own upgrade runs there is no deadline (`upgrading`).
 */
export function databaseOpen(): Promise<IDBPDatabase> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      // Still upgrading here: not stalled, and a reload would start it over. It finishes by
      // itself, and the boot screen says so meanwhile (STORAGE_UPGRADING_EVENT).
      if (upgrading) return
      gaveUpWaiting = true
      reject(
        new StorageBlockedError(releasedFor ? 'released' : upgradeBlocked ? 'blocked' : 'stalled')
      )
    }, openDeadlineMs)
    getDB().then(
      (db) => {
        clearTimeout(timer)
        resolve(db as unknown as IDBPDatabase)
      },
      (error: unknown) => {
        clearTimeout(timer)
        const newer = (error as { name?: unknown } | null)?.name === 'VersionError'
        const reason = newer ? 'released' : upgradeRan ? 'unfinished' : 'stalled'
        reject(new StorageBlockedError(reason, error))
      }
    )
  })
}

/**
 * The one connection to the local database.
 *
 * Another tab can need this tab out of the way: a newer build upgrading the database, or a reset
 * deleting it. Neither can start while this connection is open, so it closes when asked
 * (`blocking`), and the tab asks for a reload: this build cannot open the database again once it
 * is upgraded or gone. A notice covers the app at once (STORAGE_RELEASED_EVENT), so no page shows
 * what it can no longer read as an empty list, and a request after that fails once its deadline
 * passes with the reason to reload (databaseOpen, StorageBlockedError 'released').
 *
 * The other way round, this tab's upgrade waits for older tabs (`blocked`): it says so until they
 * are closed, as builds before this one never close on their own. A connection the browser closes
 * by itself (`terminated`, when site data is cleared, for one) is dropped, so the next call opens
 * a new one instead of failing on the dead handle.
 */
export function getDB() {
  if (releasedFor && !releaseCovered) announceConnectionReleased(releasedFor)
  if (upgradeBlocked) announceUpgradeBlocked()
  if (!dbPromise) {
    let current: ReturnType<typeof openDB> | null = null
    upgradeRan = false
    const opening = openDB(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, newVersion, tx) {
        // An aborted upgrade rejects idb's tx.done too: handled first, so it never reaches the app.
        tx.done.catch(() => undefined)
        upgrading = true
        // The browser makes a new database through here too, from version 0. Nothing older is brought
        // up then, so nobody is told of an update, nor of one that stopped.
        if (oldVersion > 0) {
          upgradeRan = true
          window.dispatchEvent(new Event(STORAGE_UPGRADING_EVENT))
        } else window.dispatchEvent(new Event(STORAGE_NEW_EVENT))
        // idb does not wait for what this returns, and a plain error in a step aborts nothing by
        // itself: the transaction would commit what the steps before it wrote, at DB_VERSION, and
        // the next open would run no upgrade. So a failed step aborts the transaction: the data and
        // its version stay as they were, the open fails ('unfinished'), and Try again runs every
        // step again.
        void upgradeSchema(db, oldVersion, newVersion, tx).catch((error: unknown) => {
          console.warn('The local data upgrade stopped before it finished', error)
          try {
            tx.abort()
          } catch {
            // Already ended: a browser abort (a quota error, the tab closing) got there first.
          }
        })
      },
      blocked() {
        upgradeBlocked = true
        announceUpgradeBlocked()
      },
      blocking(_currentVersion, nextVersion) {
        releasedFor = nextVersion === null ? 'reset' : 'upgrade'
        void opening.then((db) => {
          db.close()
        })
        dbPromise = new Promise<never>(() => {})
        markReleased?.()
        releaseCovered = !window.dispatchEvent(
          new CustomEvent(STORAGE_RELEASED_EVENT, { detail: releasedFor, cancelable: true })
        )
        if (!releaseCovered) announceConnectionReleased(releasedFor, true)
      },
      terminated() {
        if (dbPromise === current) dbPromise = null
      },
    })
    listenForExampleResets()
    // Rows the old code filed on profile 0 go to a real profile before anything reads (see
    // unfiledProfileRows.ts). A failure is logged and the database opens anyway: the rows stay
    // where they were, and the next load tries again.
    const ready = opening.then(async (db) => {
      try {
        await fileUnfiledRows(db as unknown as IDBPDatabase)
      } catch (error) {
        console.warn('Could not file rows saved without a profile', error)
      }
      return db
    })
    current = ready
    dbPromise = ready
    void opening.then(
      () => {
        upgrading = false
      },
      () => {
        upgrading = false
        // A failed open is asked of the browser again by the next request (Try again): a failure
        // the browser had once (Safari losing its database server) is not this tab's for good.
        if (dbPromise === ready) dbPromise = null
        // A page already gone (a test's torn-down window) has no screen to tell.
        if (!upgradeRan || typeof window === 'undefined') return
        // An upgrade that stopped partway starts over with that open, and a boot screen waiting
        // on it with no request pending hears why.
        window.dispatchEvent(
          new CustomEvent(STORAGE_UPGRADE_FAILED_EVENT, {
            detail: new StorageBlockedError('unfinished'),
          })
        )
      }
    )
    void ready.then(
      () => {
        if (gaveUpWaiting) {
          gaveUpWaiting = false
          window.dispatchEvent(new Event(STORAGE_OPENED_EVENT))
        }
        if (!upgradeBlocked) return
        upgradeBlocked = false
        clearUpgradeBlocked()
      },
      () => {}
    )
  }
  return dbPromise
}

/** The channel a tab tells the others on that it has reset the example profiles. */
export const EXAMPLES_RESET_CHANNEL = 'tc-local-examples-reset'
/** This tab, so it does not act on its own message. */
const THIS_TAB = `${Date.now()}-${Math.random().toString(36).slice(2)}`
let examplesChannel: BroadcastChannel | null = null

/** What a tab posts on EXAMPLES_RESET_CHANNEL. */
export interface ExamplesResetMessage {
  kind: 'tc-examples-reset'
  tab: string
}

function examplesResetChannel(): BroadcastChannel | null {
  if (examplesChannel || typeof BroadcastChannel === 'undefined') return examplesChannel
  try {
    examplesChannel = new BroadcastChannel(EXAMPLES_RESET_CHANNEL)
  } catch {
    return null
  }
  // A Node test run must not wait on the channel to exit.
  ;(examplesChannel as unknown as { unref?: () => void }).unref?.()
  examplesChannel.onmessage = (event: MessageEvent) => {
    const data = event.data as Partial<ExamplesResetMessage> | null
    if (data?.kind === 'tc-examples-reset' && data.tab !== THIS_TAB) heardExampleReset()
  }
  return examplesChannel
}

function listenForExampleResets(): void {
  examplesResetChannel()
}

/**
 * Another tab has reset the example profiles. This tab's lists of them are out of date, so the
 * notice asks for a reload. Its connection stays: closing it would cut a write of this tab's in
 * half (an import into the person's own profile, say). Anything it writes from the old lists can
 * only reach example profiles, by ids of rows that are gone, and is refused or lands in an example.
 */
function heardExampleReset(): void {
  announceConnectionReleased('examples', true)
}

/** Tells the other open tabs that this one has reset the example profiles. */
function announceExamplesReset(): void {
  const message: ExamplesResetMessage = { kind: 'tc-examples-reset', tab: THIS_TAB }
  try {
    examplesResetChannel()?.postMessage(message)
  } catch {
    // A closed channel: the other tabs catch up on their next reload.
  }
}

/**
 * The workspace's first profile, made when there is none, or the first one there is. One
 * read-write transaction: the boot sends many reads at once, and IndexedDB runs two such
 * transactions in turn, so the second finds the profile the first made instead of adding another.
 */
async function ensureAProfile(): Promise<number> {
  const db = await getDB()
  const tx = db.transaction(['profiles', 'categories'], 'readwrite')
  const profiles = tx.objectStore('profiles')
  const existing = (await profiles.getAll()) as Array<{ id: number }>
  if (existing.length > 0) {
    await tx.done
    return existing[0].id
  }
  const id = (await profiles.add({
    name: DEFAULT_PROFILE_NAME,
    created_at: new Date().toISOString(),
  })) as number
  await addDefaultCategories(tx.objectStore('categories'), id)
  await tx.done
  return id
}

/**
 * Give a profile just made the default categories (DEFAULT_CATEGORIES below), as complete rows,
 * in the transaction that makes it, as the Worker does (defaultCategoryInserts in
 * worker/src/profileData.ts). Every local path that makes a profile for a person runs it: a new
 * profile from setup or the profile menu, and the one a workspace without any is given. The example
 * profiles have their own set, and a restore brings the backup's.
 */
async function addDefaultCategories(
  store: { add: (row: Record<string, unknown>) => Promise<unknown> },
  profileId: number
): Promise<void> {
  const now = new Date().toISOString()
  for (const category of DEFAULT_CATEGORIES) {
    // icon/parent_id/created_at are required by CategorySchema — write complete rows.
    await store.add({
      icon: '',
      parent_id: null,
      created_at: now,
      ...category,
      profile_id: profileId,
    })
  }
}

// ---- Seed Data ----

/**
 * The categories a local-first profile starts from, and what "Reset to defaults" sets it back to:
 * the Worker's list (worker/src/profileData.ts). Of its icons, only Groceries' and Eating out's,
 * which the name alone would draw otherwise; the rest come from the name. Each expense category carries
 * its kind (shared/guidance/kinds.ts); income categories take none. Groceries and Eating out
 * replaced Food, which a reset renames to Groceries (shared/defaultCategories.ts).
 */
export const DEFAULT_CATEGORIES: ReadonlyArray<{
  type: 'income' | 'expense'
  name: string
  color: string
  tax_deductible: boolean
  kind: Kind | null
  /** Only where the name alone draws another icon: Groceries a mug, Eating out none. */
  icon?: string
}> = [
  { type: 'income', name: 'Salary', color: '#22C55E', tax_deductible: false, kind: null },
  { type: 'income', name: 'Freelance', color: '#16A34A', tax_deductible: false, kind: null },
  { type: 'income', name: 'Investments', color: '#15803D', tax_deductible: false, kind: null },
  { type: 'income', name: 'Gifts', color: '#86EFAC', tax_deductible: false, kind: null },
  { type: 'expense', name: 'Housing', color: '#EF4444', tax_deductible: false, kind: 'housing' },
  {
    type: 'expense',
    name: 'Groceries',
    color: '#F97316',
    tax_deductible: false,
    kind: 'groceries',
    icon: 'shopping-cart',
  },
  {
    type: 'expense',
    name: 'Eating out',
    color: '#84CC16',
    tax_deductible: false,
    kind: 'eating_out',
    icon: 'utensils',
  },
  {
    type: 'expense',
    name: 'Transportation',
    color: '#EAB308',
    tax_deductible: false,
    kind: 'transport',
  },
  {
    type: 'expense',
    name: 'Utilities',
    color: '#8B5CF6',
    tax_deductible: false,
    kind: 'utilities',
  },
  { type: 'expense', name: 'Healthcare', color: '#EC4899', tax_deductible: true, kind: 'health' },
  {
    type: 'expense',
    name: 'Entertainment',
    color: '#06B6D4',
    tax_deductible: false,
    kind: 'leisure',
  },
  {
    type: 'expense',
    name: 'Insurance',
    color: '#3B82F6',
    tax_deductible: false,
    kind: 'insurance',
  },
  { type: 'expense', name: 'Shopping', color: '#D946EF', tax_deductible: false, kind: 'shopping' },
  { type: 'expense', name: 'Education', color: '#14B8A6', tax_deductible: true, kind: 'childcare' },
  {
    type: 'expense',
    name: 'Subscriptions',
    color: '#F43F5E',
    tax_deductible: false,
    kind: 'subscriptions',
  },
]

interface BalanceAdjustment {
  accountId: number
  delta: number
}

/** Compute how a transaction affects account balances.
 *  Returns an array of {accountId, delta} pairs.
 *  Positive delta = add to balance, negative = subtract.
 *  Uses the base-currency value (amount_local) so balances stay in one currency
 *  even when transactions are imported in a foreign currency. */
export function computeBalanceDeltas(tx: {
  account_id?: number | null
  transfer_account_id?: number | null
  type: string
  amount: number
  amount_local?: number | null
}): BalanceAdjustment[] {
  const value = typeof tx.amount_local === 'number' ? tx.amount_local : tx.amount
  const adj: BalanceAdjustment[] = []
  if (tx.account_id) {
    if (tx.type === 'transfer' && tx.transfer_account_id) {
      adj.push({ accountId: tx.account_id, delta: -value })
      adj.push({ accountId: tx.transfer_account_id, delta: value })
    } else if (tx.type === 'transfer') {
      // Transfer without a destination — money would vanish. Skip the adjustment
      // so balances aren't silently corrupted; the UI should validate this upstream.
    } else if (tx.type === 'income' || tx.type === 'expense') {
      adj.push({ accountId: tx.account_id, delta: tx.type === 'income' ? value : -value })
    }
  }
  if (
    !tx.account_id &&
    tx.transfer_account_id &&
    (tx.type === 'income' || tx.type === 'transfer')
  ) {
    adj.push({ accountId: tx.transfer_account_id, delta: value })
  }
  return adj
}

/**
 * How a transaction moves account balances, each move with the day it counts on: money leaving on
 * the row's date, money arriving by transfer on `transfer_date` (or the date). The same moves as
 * computeBalanceDeltas, through the rule both runtimes share (shared/balanceAnchors.ts), so a
 * write can tell which of them change today's balance and which change an anchor's drift.
 */
export function datedBalanceDeltas(tx: {
  id?: number
  profile_id?: number
  account_id?: number | null
  transfer_account_id?: number | null
  type: string
  amount: number
  amount_local?: number | null
  date?: string | null
  transfer_date?: string | null
}): Array<BalanceAdjustment & { date: string }> {
  return localEffects(tx).map(({ accountId, delta, date }) => ({ accountId, delta, date }))
}

/**
 * The profile a settings key belongs to, for the settings local-first keeps per profile by naming
 * the profile in the key (`retirement_settings:<id>`, `achievements:<id>`), or null for a setting
 * of the whole browser.
 */
function profileOfSettingKey(key: string): number | null {
  return splitLocalProfileSettingKey(key)?.profileId ?? null
}

/**
 * Before the given profiles' transactions go: the other half of each transfer between profiles
 * that lives in a profile staying behind becomes an ordinary transaction, as the Worker does
 * (worker/src/profileData.ts, unlinkTransferHalvesOutside). Left linked, it points at a group
 * with one half, which no screen lists and the single-half guard refuses to edit or delete.
 * Runs inside the caller's readwrite transaction on the transactions store.
 */
async function unlinkTransferHalvesOutside(
  store: { getAll(): Promise<unknown[]>; put(value: any): Promise<unknown> },
  wipedProfileIds: ReadonlySet<number>
): Promise<void> {
  const rows = (await store.getAll()) as Array<Record<string, unknown>>
  const groupOf = (row: Record<string, unknown>): string | null =>
    typeof row.transfer_group_id === 'string' && row.transfer_group_id !== ''
      ? row.transfer_group_id
      : null
  const groups = new Set<string>()
  for (const row of rows) {
    const group = groupOf(row)
    if (group !== null && wipedProfileIds.has(row.profile_id as number)) groups.add(group)
  }
  if (groups.size === 0) return
  for (const row of rows) {
    const group = groupOf(row)
    if (group !== null && groups.has(group) && !wipedProfileIds.has(row.profile_id as number)) {
      await store.put({ ...row, transfer_group_id: null, transfer_role: null })
    }
  }
}

/** Who the account shares a profile with, kept on its row under a name nothing here reads. */
interface SharedInAccount {
  visibility: string
  household_id: number | null
}

/**
 * A browser shares nothing, but a profile that came from an account may go back to it. Without
 * this it came back private, and the household it was shared with lost it without a word. The
 * account decides: it keeps the profile shared only while it still shares it itself.
 */
function sharedInAccount(profile: ExportProfile): { shared_in_account?: SharedInAccount } {
  const { visibility, household_id: household } = profile
  if (typeof visibility !== 'string' || visibility === '' || visibility === 'private') return {}
  return { shared_in_account: { visibility, household_id: household ?? null } }
}

/** A stored profile as a backup has it: who it is shared with, where an account's file says it. */
function withItsSharing(
  profile: ExportProfile & { shared_in_account?: SharedInAccount }
): ExportProfile {
  const { shared_in_account: sharing, ...row } = profile
  return { ...row, ...sharing }
}

export class IndexedDBAdapter implements StorageAdapter {
  /** This tab's open profile (core/apiProfileScope.ts), or the last choice before it has one. */
  private getProfileId(): number {
    return activeProfileId()
  }

  /**
   * Get all selected profile IDs (for household/multi-profile view).
   *
   * Delegates to the shared helper so local-first mode and server mode cannot disagree about
   * what "the household" is. This used to be a second copy of that logic and carried the same
   * defect: it returned the stored selection verbatim, so once the selection no longer listed
   * the profile being written to (unchecking your own profile in Settings > Household was
   * enough), every row created here was filed where none of the ~30 handlers that call this
   * would look for it. The invariant lives in one place now.
   */
  getCurrentProfileIds(): number[] {
    return householdProfileIds()
  }

  // ---- Profiles ----

  async getCurrentProfileId(): Promise<number> {
    const db = await getDB()
    let profiles = await db.getAll('profiles')

    // A tab that has a profile open writes there or nowhere. Its profile went in another tab (a
    // delete, a restore, everything erased) or belongs to the other storage mode: refused, until
    // the tab hears of it and opens one that exists. Moving it to the first profile here filed
    // what it wrote under a profile it did not show.
    if (profileOpenedHere()) {
      const open = this.getProfileId()
      if (open !== NO_PROFILE_HERE && profiles.some((p) => p.id === open)) return open
      throw new ProfileGoneError()
    }

    // No profiles: a browser that never had any gets the example profiles. The seed adds all three
    // in one transaction that only runs on an empty store, and ensureAProfile below adds its one in
    // one transaction that only runs on an empty store too, so whichever runs first, the other
    // finds its profiles and adds none: two seeds make one set, and a seed and the guard never make
    // "Personal Profile" beside the examples. The seed marks the browser (`finance_had_profiles`)
    // only once its profiles are stored, so the guard cannot even start while a seed is starting.
    if (profiles.length === 0 && !localStorage.getItem('finance_had_profiles')) {
      await seedDemoProfiles()
      profiles = await db.getAll('profiles')
      if (profiles.length > 0) return profiles[0].id
    }

    const profileId = this.getProfileId()
    if (profiles.find((p) => p.id === profileId)) return profileId
    if (profiles.length > 0) {
      rememberProfile(profiles[0].id)
      return profiles[0].id
    }
    // No profile at all: make the one the workspace needs, as the Worker does for an account with
    // none (ensureProfile). This used to answer 0, and every writer filed its rows on profile 0,
    // which no read asks for: an import into a workspace that had left the setup wizard before
    // naming its space reported every row imported and showed none of them.
    const id = await ensureAProfile()
    rememberProfile(id)
    return id
  }

  async createProfile(name: string): Promise<number> {
    const db = await getDB()
    // The profile and its default categories, together or not at all.
    const tx = db.transaction(['profiles', 'categories'], 'readwrite')
    const id = (await tx
      .objectStore('profiles')
      .add({ name, created_at: new Date().toISOString() })) as number
    await addDefaultCategories(tx.objectStore('categories'), id)
    await tx.done
    rememberProfile(id)
    return id
  }

  async updateProfile(id: number, name: string): Promise<void> {
    const db = await getDB()
    const profile = await db.get('profiles', id)
    if (profile) {
      profile.name = name
      await db.put('profiles', profile)
    }
  }

  async deleteProfile(id: number): Promise<void> {
    const db = await getDB()
    await db.delete('profiles', id)
  }

  async clearProfileData(
    profileIds: number[],
    options: {
      deleteProfiles?: boolean
      seedDefaults?: boolean
      /**
       * Deletes every row of the profiles as `deleteProfiles` does, their import choices and
       * settings included, but keeps the profile rows, and the links other profiles' people have
       * to them: a reset of the example data writes fresh rows onto the same profiles.
       */
      resetProfiles?: boolean
    } = {},
    /**
     * A transaction the caller opened over every store and commits itself, with its database: a
     * reset of the example data deletes and writes in one, so a failure leaves it as it was.
     */
    outer?: { tx: WriteTx; db: IDBPDatabase }
  ): Promise<void> {
    const db = outer?.db ?? (await getDB())
    const pidSet = new Set(profileIds)
    if (pidSet.size === 0) return
    // Everything of the profiles goes: on a delete, and on a reset that keeps only the rows.
    const wipesAll = Boolean(options.deleteProfiles || options.resetProfiles)

    const profileStores = [
      'transactions',
      // Clearing the data is the one delete that also forgets where the rows came from, so the
      // same files import again afterwards (shared/transactionSources.ts).
      SOURCES_STORE,
      // And the transfers to check and decisions that name those rows and sources.
      REVIEWS_STORE,
      PEOPLE_STORE,
      'categories',
      'accounts',
      'budgets',
      'goals',
      'retirement_goals',
      'loans',
      'receipts',
      'portfolioHoldings',
      // A bill's payments and decisions go with the profile's bills and transactions, as the
      // Worker's PROFILE_TABLES lists them (worker/src/profileData.ts), and so does a loan's history.
      PAYMENTS_STORE,
      DECISIONS_STORE,
      LOAN_PAYMENTS_STORE,
      LOAN_DECISIONS_STORE,
      'bills',
      'housings',
      'recurring',
      'tags',
      'tagRules',
      'categoryMappings',
      'import_logs',
      'import_sources',
      ANCHORS_STORE,
      // How the profile's imports read their rows (each sheet tab's choices; its rule set is a
      // setting, below) goes with the profile only: clearing its data keeps them (maff, 14 Dec), so
      // the next import of the cleared profile reads its rows as the last one did.
      ...(wipesAll ? [CHOICES_STORE] : []),
    ].filter((store) => db.objectStoreNames.contains(store))
    const transactionStores = [
      ...profileStores,
      ...(db.objectStoreNames.contains('balanceHistory') ? ['balanceHistory'] : []),
      // A clear keeps the sheets' choices and marks them to check, below.
      ...(!wipesAll && db.objectStoreNames.contains(CHOICES_STORE) ? [CHOICES_STORE] : []),
      ...(options.deleteProfiles && db.objectStoreNames.contains('profiles') ? ['profiles'] : []),
      ...(db.objectStoreNames.contains('settings') ? ['settings'] : []),
      // The keys of deleted rows: a clear writes one for each keyed row and keeps them, so an entry
      // from before stays out; a delete or a reset takes them all (the Worker's profileRowDeletes).
      ...(db.objectStoreNames.contains(KEY_TOMBSTONES_STORE) ? [KEY_TOMBSTONES_STORE] : []),
    ]
    const tx = outer?.tx ?? db.transaction(transactionStores, 'readwrite')
    const keepsKeys = !wipesAll && transactionStores.includes(KEY_TOMBSTONES_STORE)

    const accountIds = new Set<number>()
    if (profileStores.includes('accounts')) {
      const accounts = (await tx.objectStore('accounts').getAll()) as Array<Record<string, unknown>>
      for (const account of accounts) {
        if (pidSet.has(account.profile_id as number) && typeof account.id === 'number') {
          accountIds.add(account.id)
        }
      }
    }

    if (profileStores.includes('transactions')) {
      await unlinkTransferHalvesOutside(tx.objectStore('transactions'), pidSet)
    }

    for (const storeName of profileStores) {
      const store = tx.objectStore(storeName)
      const rows = (await store.getAll()) as Array<Record<string, unknown>>
      for (const row of rows) {
        if (pidSet.has(row.profile_id as number)) {
          await store.delete(row.id as number)
          if (keepsKeys && storeName === 'transactions') await keepKeysOfDeleted(tx, [row])
        } else if (
          options.deleteProfiles &&
          storeName === PEOPLE_STORE &&
          typeof row.linked_profile_id === 'number' &&
          pidSet.has(row.linked_profile_id)
        ) {
          await store.put({ ...row, linked_profile_id: null })
        }
      }
    }

    if (wipesAll && transactionStores.includes(KEY_TOMBSTONES_STORE)) {
      const tombstones = tx.objectStore(KEY_TOMBSTONES_STORE)
      for (const pid of pidSet) {
        for (const key of await tombstones.index('by_profile').getAllKeys(pid)) {
          await tombstones.delete(key)
        }
      }
    }

    if (!wipesAll && transactionStores.includes(CHOICES_STORE)) {
      // Each sheet's next import opens Map columns filled in from its choices (F4, as the Worker's
      // clear does in worker/src/profileData.ts).
      await markChoicesToCheck(tx.objectStore(CHOICES_STORE), pidSet, 'deleted')
    }
    if (transactionStores.includes('balanceHistory')) {
      const historyStore = tx.objectStore('balanceHistory')
      const rows = (await historyStore.getAll()) as Array<Record<string, unknown>>
      for (const row of rows) {
        if (accountIds.has(row.account_id as number)) await historyStore.delete(row.id as number)
      }
    }

    if (options.seedDefaults && profileStores.includes('categories')) {
      const categoryStore = tx.objectStore('categories')
      for (const profileId of pidSet) {
        for (const category of DEFAULT_CATEGORIES) {
          await categoryStore.add({ ...category, profile_id: profileId })
        }
      }
    }

    if (options.deleteProfiles && transactionStores.includes('profiles')) {
      const profileStore = tx.objectStore('profiles')
      for (const profileId of pidSet) await profileStore.delete(profileId)
    }

    if (transactionStores.includes('settings')) {
      const settingsStore = tx.objectStore('settings')
      for (const profileId of pidSet) {
        if (wipesAll) {
          await settingsStore.delete(bankImportRulesKey(profileId))
          for (const key of PROFILE_SETTING_KEYS) {
            await settingsStore.delete(localProfileSettingKey(key, profileId))
          }
          await settingsStore.delete(emergencyFundConfigKey(profileId))
        }
      }
    }

    if (!outer) await tx.done
  }

  async resetProfileCategories(profileId: number): Promise<void> {
    const db = await getDB()
    const stores = [
      'categories',
      'transactions',
      'budgets',
      'goals',
      'bills',
      'recurring',
      'categoryMappings',
    ].filter((store) => db.objectStoreNames.contains(store))
    const tx = db.transaction(stores, 'readwrite')
    const categoryStore = tx.objectStore('categories')
    const existing = (await categoryStore.getAll()) as Array<Record<string, unknown>>
    const profileCategories = existing
      .filter((category) => category.profile_id === profileId)
      .sort((a, b) => Number(a.id) - Number(b.id))
    const defaultsByName = new Map(
      DEFAULT_CATEGORIES.map((category) => [category.name.toLocaleLowerCase(), category])
    )
    const canonicalIds = new Map<string, number>()
    const rowsByStore = new Map<string, Array<Record<string, unknown>>>()
    for (const storeName of stores) {
      if (storeName !== 'categories') {
        rowsByStore.set(
          storeName,
          (await tx.objectStore(storeName).getAll()) as Array<Record<string, unknown>>
        )
      }
    }

    const replaceCategoryReferences = async (categoryId: number, replacementId: number | null) => {
      for (const storeName of ['transactions', 'goals', 'bills', 'recurring']) {
        if (!stores.includes(storeName)) continue
        const store = tx.objectStore(storeName)
        const rows = rowsByStore.get(storeName) ?? []
        for (const row of rows) {
          if (row.profile_id !== profileId) continue
          const filed =
            storeName === 'transactions' ? filedAfterMove(row, categoryId, replacementId) : null
          if (row.category_id === categoryId) {
            row.category_id = replacementId
            if (storeName === 'transactions') {
              row.person_id = null
              row.loan_role = null
            }
          } else if (!filed) continue
          await store.put(Object.assign(row, filed))
        }
      }

      if (stores.includes('budgets')) {
        const store = tx.objectStore('budgets')
        const rows = rowsByStore.get('budgets') ?? []
        for (const row of rows) {
          if (row.profile_id !== profileId || row.category_id !== categoryId) continue
          if (replacementId === null) {
            await store.delete(row.id as number)
            continue
          }
          // A budget for the same period and start as one the kept category has is added to that
          // one (the first, of two), so the kept category has one budget for it, as on the Worker.
          const kept = rows
            .filter(
              (other) =>
                other.profile_id === profileId &&
                other.category_id === replacementId &&
                other.period === row.period &&
                other.start_date === row.start_date
            )
            .sort((a, b) => Number(a.id) - Number(b.id))[0]
          if (kept) {
            kept.amount = Number(kept.amount) + Number(row.amount)
            await store.put(kept)
            await store.delete(row.id as number)
          } else {
            row.category_id = replacementId
            await store.put(row)
          }
        }
      }

      if (stores.includes('categoryMappings')) {
        const store = tx.objectStore('categoryMappings')
        const rows = rowsByStore.get('categoryMappings') ?? []
        for (const row of rows) {
          if (row.profile_id !== profileId) continue
          if (row.category_id === categoryId) {
            if (replacementId === null) {
              await store.delete(row.id as number)
              continue
            }
            // One entry per word and direction, whatever its category: a fold never makes two.
            row.category_id = replacementId
          } else if (row.stopped_category_id !== categoryId) continue
          // Where a stopped word's contradiction went follows the category (worker migration 0073).
          if (row.stopped_category_id === categoryId) row.stopped_category_id = replacementId
          // A fold that brings the word and that category together settles the contradiction.
          if (
            replacementId !== null &&
            row.match === 'word' &&
            row.stopped_category_id !== null &&
            row.stopped_category_id === row.category_id
          ) {
            Object.assign(row, { stopped_at: null, stopped_by: null, stopped_category_id: null })
          }
          await store.put(row)
        }
      }
    }

    // Matched by name and type (shared/defaultCategories.ts `planCategoryReset`). A replaced
    // default (Food) is matched to the default that replaced it (Groceries), and so is renamed to
    // it with its entries instead of being deleted.
    const { kept, removed } = planCategoryReset(
      profileCategories.map((category) => ({
        id: category.id as number,
        name: typeof category.name === 'string' ? category.name : '',
        type: typeof category.type === 'string' ? category.type : null,
      })),
      DEFAULT_CATEGORIES
    )
    for (const [key, id] of kept) {
      canonicalIds.set(key, id)
      const category = profileCategories.find((row) => row.id === id)!
      await categoryStore.put({
        ...category,
        ...defaultsByName.get(key)!,
        // An icon the person chose for Food stays as it becomes Groceries.
        ...(resetKeepsIcon(String(category.name), category.icon as string | null)
          ? { icon: category.icon }
          : {}),
        essential: null,
        parent_id: null,
        holds_loans: false,
        profile_id: profileId,
      })
      if (stores.includes('transactions')) {
        const txStore = tx.objectStore('transactions')
        for (const row of rowsByStore.get('transactions') ?? []) {
          if (
            row.profile_id === profileId &&
            row.category_id === id &&
            ((row.person_id !== null && row.person_id !== undefined) ||
              (row.loan_role !== null && row.loan_role !== undefined))
          ) {
            row.person_id = null
            row.loan_role = null
            await txStore.put(row)
          }
        }
      }
    }
    for (const [id, into] of removed) {
      await replaceCategoryReferences(id, into)
      await categoryStore.delete(id)
    }

    for (const category of DEFAULT_CATEGORIES) {
      if (!canonicalIds.has(category.name.toLocaleLowerCase())) {
        await categoryStore.add({ ...category, profile_id: profileId })
      }
    }

    await tx.done
  }

  // ---- Transactions ----

  async listTransactions(filters?: TransactionFilters): Promise<Transaction[]> {
    const db = await getDB()
    const pids = this.getCurrentProfileIds()
    const pidSet = new Set(pids)
    let txns: Transaction[] = []

    // Use the by_date index for date-range queries (O(log N + M) instead of O(N)).
    // Falls back to by_profile when no date filters are provided.
    const hasDateRange = !!(filters?.date_from || filters?.date_to)
    if (hasDateRange) {
      let range: IDBKeyRange | null = null
      if (filters!.date_from && filters!.date_to) {
        range = IDBKeyRange.bound(filters!.date_from, filters!.date_to)
      } else if (filters!.date_from) {
        range = IDBKeyRange.lowerBound(filters!.date_from)
      } else if (filters!.date_to) {
        range = IDBKeyRange.upperBound(filters!.date_to)
      }
      if (range) {
        const rows = await db.getAllFromIndex('transactions', 'by_date', range)
        // Filter to current profile(s) — by_date spans all profiles.
        txns = rows.filter((r: Transaction) => pidSet.has(r.profile_id))
      }
    } else {
      for (const pid of pids) {
        const rows = await db.getAllFromIndex('transactions', 'by_profile', pid)
        txns.push(...rows)
      }
    }

    if (filters) {
      if (filters.type) txns = txns.filter((t) => t.type === filters.type)
      if (filters.category_id) txns = txns.filter((t) => t.category_id === filters.category_id)
      if (!hasDateRange) {
        // Apply date filters in JS only when we didn't use the by_date index.
        if (filters.date_from) txns = txns.filter((t) => t.date >= filters.date_from!)
        if (filters.date_to) txns = txns.filter((t) => t.date <= filters.date_to!)
      }
      if (filters.search) {
        const q = filters.search.toLowerCase()
        txns = txns.filter(
          (t) =>
            t.description.toLowerCase().includes(q) ||
            t.notes?.toLowerCase().includes(q) ||
            t.beneficiary?.toLowerCase().includes(q) ||
            t.payor?.toLowerCase().includes(q)
        )
      }
    }

    // Newest first, and within one day the last entered first: the Worker's
    // `ORDER BY t.date DESC, t.id DESC`. Sorting on the date alone kept a day's rows in key order,
    // oldest entry first, so a row just added landed below the ones from earlier that day.
    return txns.sort((a, b) => b.date.localeCompare(a.date) || (b.id ?? 0) - (a.id ?? 0))
  }

  /** Whether `profileId` stored a row under `key` and deleted it since (KEY_TOMBSTONES_STORE). */
  async clientKeyDeleted(profileId: number, key: string): Promise<boolean> {
    const db = await getDB()
    return (await db.get(KEY_TOMBSTONES_STORE, [profileId, key])) !== undefined
  }

  /** The transaction `profileId` stored under a quick entry's key (`by_client_key`), if any. */
  async transactionWithClientKey(profileId: number, key: string): Promise<Transaction | undefined> {
    const db = await getDB()
    return (await db.getFromIndex('transactions', 'by_client_key', [profileId, key])) as
      Transaction | undefined
  }

  async createTransaction(tx: Transaction): Promise<number> {
    const db = await getDB()
    const data = { ...tx }
    // Resolve the profile id BEFORE opening the transaction — awaiting an
    // unrelated read would let the readwrite transaction auto-commit early.
    if (!data.profile_id) data.profile_id = await this.getCurrentProfileId()
    // Row insert + balance adjustment share one transaction so the read-modify-write
    // on accounts is atomic and IndexedDB serializes concurrent balance mutations
    // (otherwise interleaved create/update calls lost-update the balance — see audit D4).
    const clientKey = (data as { client_key?: unknown }).client_key
    const keyed = typeof clientKey === 'string'
    const t = db.transaction(
      [
        'transactions',
        'accounts',
        'categories',
        PEOPLE_STORE,
        ANCHORS_STORE,
        ...(keyed ? [KEY_TOMBSTONES_STORE] : []),
      ],
      'readwrite'
    )
    await this._assertTransactionLinks(t, data)
    // A key whose row the profile deleted is refused in the same transaction as the add, as the
    // Worker's trigger refuses it (migration 0064): a send racing the handler's check stores nothing.
    if (
      keyed &&
      (await t.objectStore(KEY_TOMBSTONES_STORE).get([data.profile_id, clientKey])) !== undefined
    ) {
      t.abort()
      t.done.catch(() => undefined)
      throw new ClientKeyDeletedError()
    }
    let id: number
    try {
      id = (await t.objectStore('transactions').add(data)) as number
    } catch (error) {
      // A refused add (a quick entry's key the profile holds, `by_client_key`) aborts the
      // transaction, whose `done` then rejects with nobody waiting on it.
      t.done.catch(() => undefined)
      throw error
    }
    await this._applyDeltasInTx(t, datedBalanceDeltas(data), data.profile_id)
    await t.done
    return id
  }

  /**
   * Mark a bill paid as the Worker's mark-paid does (shared/billPayments.ts markPaidChoice):
   *
   * - `recorded`: for the date it is due on `payment.today` (shared/billSchedule.ts
   *   openOccurrence), an expense for the bill's amount, on its account and category, that moves
   *   the account's balance, and a payment row naming it;
   * - `outside`: for that date, the row alone, naming no transaction;
   * - `confirmed`: a row linking the charge named to the date nearest it (_linkChargeInTx), which
   *   must be an expense of the bill's profile that pays no bill yet. No expense is written.
   *
   * Every payment and charge is the bill's own profile's. The checks and every write are one
   * IndexedDB transaction, as they are one batch on the Worker: a second tap, or a second tab, runs
   * after the first and finds the bill paid, so the money never leaves twice. Nothing is written
   * for a bill that is missing, another profile's, or paid up.
   */
  async payBill(
    billId: number,
    profileId: number,
    choice: MarkPaidChoice,
    payment: { today: string; currency: string; createdAt: string }
  ): Promise<
    | { paymentId: number; transactionId?: number }
    | 'missing'
    | 'already-paid'
    | 'charge-missing'
    | 'charge-not-expense'
    | 'charge-too-far'
    | 'charge-too-early'
    | 'charge-taken'
    | 'charge-taken-by-loan'
    | 'bad-occurrence'
  > {
    const db = await getDB()
    const t = db.transaction(
      [
        'transactions',
        'accounts',
        'categories',
        PEOPLE_STORE,
        ANCHORS_STORE,
        SOURCES_STORE,
        REVIEWS_STORE,
        ...PAYMENT_STORES,
      ],
      'readwrite'
    )
    const done = async <T>(answer: T): Promise<T> => {
      await t.done
      return answer
    }
    const bill = (await t.objectStore('bills').get(billId)) as Record<string, unknown> | undefined
    if (!bill || bill.profile_id !== profileId) return done('missing' as const)
    if (choice.kind === 'confirmed') {
      return done(await this._linkChargeInTx(t, bill, choice, payment))
    }
    const owner = bill.profile_id as number
    const timing = billTiming(bill)
    // Paid outside the app for a missed date (shared/billMissed.ts): filed under that date and
    // counting as paid on it, so a date in an earlier period leaves the current one unpaid.
    const missed = choice.kind === 'outside' ? choice.occurrence : undefined
    if (missed !== undefined && !isDueDateGoneBy(timing, missed, payment.today)) {
      return done('bad-occurrence' as const)
    }
    const occurrence = missed ?? openOccurrence(timing, payment.today)
    const payments = t.objectStore(PAYMENTS_STORE)
    if (
      occurrence === null ||
      (await payments.index('by_bill_occurrence').count([billId, occurrence])) > 0
    ) {
      return done('already-paid' as const)
    }

    let transactionId: number | undefined
    const amount = Math.abs(Number(bill.amount) || 0)
    if (choice.kind === 'recorded') {
      transactionId = await this._writeBillExpenseInTx(t, bill, {
        date: payment.today,
        currency: payment.currency,
        createdAt: payment.createdAt,
      })
    }

    const paymentId = (await payments.add({
      profile_id: owner,
      bill_id: billId,
      occurrence,
      transaction_id: transactionId ?? null,
      kind: choice.kind,
      amount,
      paid_date: missed ?? paidDateFor(timing, occurrence, payment.today, payment.today),
      created_at: payment.createdAt,
    })) as number
    await syncBillPaidDates({ bills: t.objectStore('bills'), payments }, [billId])
    await t.done
    return transactionId === undefined ? { paymentId } : { paymentId, transactionId }
  }

  /**
   * Within a readwrite transaction on the transactions, accounts, categories, people and anchors
   * stores: the expense the app writes for a bill's payment, as the Worker's billExpenses.ts
   * recordedPaymentStatements writes it, for Mark paid's `recorded` and autopay alike. The bill's
   * amount, account, category and notes, dated `date`, moving the account's balance. A bill has no
   * currency of its own: its amount is in the base currency, so the row says so and carries
   * amount_local = amount. Answers the expense's id.
   */
  private async _writeBillExpenseInTx(
    t: any,
    bill: Record<string, unknown>,
    expense: { date: string; currency: string; createdAt: string }
  ): Promise<number> {
    const owner = bill.profile_id as number
    // On the bill's account while the profile still has it; on none once it was deleted, as the
    // Worker writes it (billExpenses.ts recordedPaymentStatements).
    const accountId = (bill.account_id ?? null) as number | null
    const account =
      accountId === null
        ? undefined
        : ((await t.objectStore('accounts').get(accountId)) as { profile_id?: unknown } | undefined)
    const row = {
      profile_id: owner,
      description: bill.name,
      amount: bill.amount,
      type: 'expense',
      category_id: bill.category_id ?? null,
      account_id: account !== undefined && account.profile_id === owner ? accountId : null,
      transfer_account_id: null,
      date: expense.date,
      notes: bill.notes || '',
      currency: expense.currency,
      amount_local: bill.amount,
      exchange_rate: 1,
      reconciled: 0,
      created_at: expense.createdAt,
    } as unknown as Transaction
    await this._assertTransactionLinks(t, row)
    const id = (await t.objectStore('transactions').add(row)) as number
    // To the cent, as the Worker's mark-paid: 10.3 less 0.1 less 0.2 is 10, not 10.000000000000002.
    await this._applyDeltasInTx(t, datedBalanceDeltas(row), owner, { toCents: true })
    return id
  }

  /**
   * Within a readwrite transaction on the transactions, accounts, sources, reviews, anchors and
   * payment stores: take back an expense the app wrote for a bill's payment, as deleteTransaction
   * takes a row back: the row, what it moved on its account, and a payment still naming it, the
   * bill's paid date following. For an undo, "Remove mine", "Replace" and the bank's charge taking
   * an autopay payment's place.
   */
  private async _removeBillExpenseInTx(
    t: any,
    expense: Record<string, unknown>,
    owner: number
  ): Promise<void> {
    const id = expense.id as number
    const deltas = datedBalanceDeltas(expense as any).map((adj) => ({ ...adj, delta: -adj.delta }))
    await t.objectStore('transactions').delete(id)
    await keepSourcesOfDeleted(t.objectStore(SOURCES_STORE), [id])
    await settleReviewsOfDeleted(t.objectStore(REVIEWS_STORE), [id])
    await dropPaymentsOfDeleted(paymentStoresOf(t), [id])
    await this._applyDeltasInTx(t, deltas, owner, { toCents: true })
  }

  /**
   * The note and category of the expense autopay wrote, given to the bank's charge that takes its
   * place, each only when the charge has none, as the Worker's carryExpenseStatement does.
   */
  private async _carryBillExpenseInTx(
    t: any,
    expense: Record<string, unknown>,
    chargeId: number
  ): Promise<void> {
    const store = t.objectStore('transactions')
    const charge = (await store.get(chargeId)) as Record<string, unknown> | undefined
    if (!charge) return
    const notes = typeof charge.notes === 'string' ? charge.notes.trim() : ''
    const carried = { ...charge }
    if (notes === '') carried.notes = expense.notes ?? null
    if (charge.category_id === null || charge.category_id === undefined) {
      // The bill's category, which the person chose (shared/filedBy.ts).
      Object.assign(carried, NOT_FILED, { category_id: expense.category_id ?? null })
    }
    if (carried.notes !== charge.notes || carried.category_id !== charge.category_id) {
      await store.put(carried)
    }
  }

  /**
   * Within payBill's transaction: link the charge `choice` names to the bill's date nearest it
   * (shared/billSchedule.ts occurrenceNear), as the Worker's linkCharge does. A date already paid
   * is refused unless `replaces` names its payment and that one was recorded by the app or made
   * outside the app: it goes first, a recorded one with its expense and what that moved, as its
   * undo takes it. The first charge linked to a bill whose name words it does not carry teaches the
   * bill its payee pattern (shared/billMatcher.ts patternToLearn).
   */
  private async _linkChargeInTx(
    t: any,
    bill: Record<string, unknown>,
    choice: Extract<MarkPaidChoice, { kind: 'confirmed' }>,
    payment: { today: string; createdAt: string }
  ): Promise<
    | { paymentId: number; transactionId: number }
    | 'already-paid'
    | 'charge-missing'
    | 'charge-not-expense'
    | 'charge-too-far'
    | 'charge-too-early'
    | 'charge-taken'
    | 'charge-taken-by-loan'
  > {
    const billId = bill.id as number
    const owner = bill.profile_id as number
    const timing = billTiming(bill)
    const txStore = t.objectStore('transactions')
    const charge = (await txStore.get(choice.transactionId)) as Record<string, unknown> | undefined
    if (!charge || charge.profile_id !== owner) return 'charge-missing'
    if (charge.type !== 'expense') return 'charge-not-expense'
    const day = typeof charge.date === 'string' ? charge.date.slice(0, 10) : ''
    const occurrence = occurrenceNear(timing, day)
    if (occurrence === null) return 'charge-too-far'
    if (!periodBegun(timing, occurrence, payment.today)) return 'charge-too-early'
    const stores = paymentStoresOf(t)
    const payments = t.objectStore(PAYMENTS_STORE)
    const existing = (await payments.index('by_bill_occurrence').get([billId, occurrence])) as
      BillPayment | undefined
    const replacing =
      existing !== undefined &&
      choice.replaces === existing.id &&
      (existing.kind === 'recorded' || existing.kind === 'autopay' || existing.kind === 'outside')
    if (existing && !replacing) return 'already-paid'
    if ((await payments.index('by_transaction').count(choice.transactionId)) > 0) {
      return 'charge-taken'
    }
    if (
      (await stores.loanPayments.index('by_transaction').getAll(choice.transactionId)).length > 0
    ) {
      return 'charge-taken-by-loan'
    }
    let replacedAccount: number | null = null
    if (existing && replacing) {
      const expense =
        wroteExpense(existing.kind) && existing.transaction_id !== null
          ? await txStore.get(existing.transaction_id)
          : undefined
      replacedAccount = (expense?.account_id as number | null | undefined) ?? null
      if (expense && expense.profile_id === owner) {
        // Autopay's expense gives the charge its note and category first, when it has none.
        if (existing.kind === 'autopay') {
          await this._carryBillExpenseInTx(t, expense, choice.transactionId)
        }
        // As unpayBill takes a recorded payment back: the expense, what it moved, and its row.
        await this._removeBillExpenseInTx(t, expense, owner)
      }
      await payments.delete(existing.id)
    }
    // A payment made outside the app, or autopay's, is remembered, so an undo or a deleted charge
    // puts it back (shared/billPayments.ts paymentBehind), as on the Worker: autopay's with its
    // expense written again. An expense recorded by hand is gone for good.
    const remembered =
      replacing && existing && (existing.kind === 'outside' || existing.kind === 'autopay')
        ? existing
        : null
    const paymentId = (await payments.add({
      profile_id: owner,
      bill_id: billId,
      occurrence,
      transaction_id: choice.transactionId,
      kind: 'confirmed',
      amount: baseAmountOf(charge),
      paid_date: paidDateFor(timing, occurrence, day, payment.today),
      created_at: payment.createdAt,
      ...(remembered
        ? {
            replaced_kind: remembered.kind,
            replaced_amount: remembered.amount,
            replaced_paid_date: remembered.paid_date,
            replaced_account_id: remembered.kind === 'autopay' ? replacedAccount : null,
          }
        : {}),
    })) as number
    const learnFor = {
      name: typeof bill.name === 'string' ? bill.name : '',
      payee_pattern: bill.payee_pattern as string | null,
    }
    // Through the guard, as on the Worker: no words that name no payee on the profile, none from a
    // transfer. The rows are read only when there are words to learn.
    let pattern = patternToLearn(learnFor, charge)
    if (pattern !== null) {
      const words = await payeeWordStatsIn(t, owner)
      pattern = patternToLearn(learnFor, charge, words, {
        transfer: words.isTransfer(charge as PayeeWordRow),
      })
    }
    if (pattern !== null) {
      const fresh = (await stores.bills.get(billId)) as Record<string, unknown>
      await stores.bills.put({ ...fresh, payee_pattern: pattern })
    }
    await syncBillPaidDates(stores, [billId])
    return { paymentId, transactionId: choice.transactionId }
  }

  /**
   * Let the charges of `profileId` pay its active bills on `today`, as the Worker's
   * checkBillPayments does (shared/billMatcher.ts the rule): the payments it answers are written as
   * `matched` rows, a date paid outside the app takes the bank's charge in place, and so does a
   * date autopay recorded, its expense going with what it moved (its note and category carried to
   * the charge when the charge has none). Then autopay records the payment of each bill with
   * autopay on whose date has come (shared/billAutopay.ts): the expense Mark paid would write,
   * dated on the due date in `currency`, its `autopay` row, and the bill's autopay_through moved
   * to the date. Answers the charges it asks about, newest first.
   *
   * One IndexedDB transaction, so a second tab running it at the same moment runs after this one
   * and finds nothing left to write.
   */
  async checkBillPayments(
    profileId: number,
    today: string,
    currency: string
  ): Promise<LocalBillQuestions> {
    const db = await getDB()
    const t = db.transaction(
      [
        'transactions',
        'accounts',
        'categories',
        PEOPLE_STORE,
        ANCHORS_STORE,
        SOURCES_STORE,
        REVIEWS_STORE,
        ...PAYMENT_STORES,
      ],
      'readwrite'
    )
    const createdAt = new Date().toISOString()
    // Whether each bill's saved payee words name a payee, on the rows as they are now, before the
    // matcher reads the verdict from the bill, as the Worker's run works it out first
    // (worker/src/payeeWords.ts refreshPayeeVerdicts). Local-first keeps no record of the last run,
    // so this reads the profile's rows on each read, and only while a bill keeps words.
    await this._refreshPayeeVerdictsInTx(t, profileId)
    // Who imports is read once for both passes.
    const imported = await this._importedDaysInTx(t, profileId)
    let checks = await this._matchAndRecordInTx(t, profileId, today, imported, {
      currency,
      createdAt,
    })
    // A payment autopay just recorded is one the bank's charge can replace: match again, so the
    // question about that charge asks whether to replace it, not whether it pays an open date.
    if (checks === true) {
      const again = await this._matchAndRecordInTx(t, profileId, today, imported, null)
      checks = again === true ? { checks: [], asks: [] } : again
    }
    await t.done
    return { ...checks, imported }
  }

  /** _importedDaysInTx in a transaction of its own: what missed payments read (handlers/bills.ts). */
  async importedDays(profileId: number): Promise<ImportedDays> {
    const db = await getDB()
    const t = db.transaction(['transactions', SOURCES_STORE], 'readonly')
    const days = await this._importedDaysInTx(t, profileId)
    await t.done
    return days
  }

  /**
   * Within a transaction on the transactions and source stores: where the profile's imports reach
   * (shared/billAutopay.ts ImportedDays), as the Worker's importedDays reads it: the latest day of a
   * row with an import_id, or one a source record names, on each account and on the profile.
   */
  private async _importedDaysInTx(t: any, profileId: number): Promise<ImportedDays> {
    // From the source records alone (by_profile), not every transaction of the profile: an import
    // writes one for each row it brings in, and version 14 gave every row with an import id one
    // (backfillSourceOf), so they name every imported row.
    const ids = new Set<number>()
    for (const source of (await t
      .objectStore(SOURCES_STORE)
      .index('by_profile')
      .getAll(profileId)) as { transaction_id?: number | null }[]) {
      if (typeof source.transaction_id === 'number') ids.add(source.transaction_id)
    }
    const txStore = t.objectStore('transactions')
    const byAccount = new Map<number, string>()
    let profile: string | null = null
    for (const id of ids) {
      const row = (await txStore.get(id)) as Record<string, unknown> | undefined
      if (!row || row.profile_id !== profileId || typeof row.date !== 'string') continue
      const day = row.date.slice(0, 10)
      const account = row.account_id
      if (typeof account === 'number' && day > (byAccount.get(account) ?? '')) {
        byAccount.set(account, day)
      }
      if (profile === null || day > profile) profile = day
    }
    return { byAccount, profile }
  }

  /**
   * Within a transaction on the transactions, accounts and payment stores: autopay's payment of
   * `record` for `bill`, as the Worker's autopayRecordStatements writes it: the expense dated on the
   * due date, its `autopay` row and autopay_through moved to the date. Nothing when the bill is no
   * longer the profile's or on autopay, the date was recorded already, or it or a later date has a
   * payment. Answers whether it wrote.
   */
  private async _recordAutopayInTx(
    t: any,
    profileId: number,
    record: AutopayRecord,
    expense: { currency: string; createdAt: string },
    /** For the answer to autopay's question: hold back only for a payment on that date. */
    onlyThatDate = false
  ): Promise<boolean> {
    const billStore = t.objectStore('bills')
    const paymentStore = t.objectStore(PAYMENTS_STORE)
    const bill = (await billStore.get(record.bill_id)) as Record<string, unknown> | undefined
    if (!bill || bill.profile_id !== profileId || !autopayOn(bill)) return false
    if (typeof bill.autopay_through === 'string' && bill.autopay_through >= record.occurrence) {
      return false
    }
    // A payment on the date or, for a read's own record, a later one: the date is paid.
    if (
      (await paymentStore
        .index('by_bill_occurrence')
        .count(
          onlyThatDate
            ? IDBKeyRange.only([record.bill_id, record.occurrence])
            : IDBKeyRange.bound([record.bill_id, record.occurrence], [record.bill_id, '\uffff'])
        )) > 0
    )
      return false
    const transactionId = await this._writeBillExpenseInTx(t, bill, {
      date: record.occurrence,
      currency: expense.currency,
      createdAt: expense.createdAt,
    })
    await paymentStore.add({
      profile_id: profileId,
      bill_id: record.bill_id,
      occurrence: record.occurrence,
      transaction_id: transactionId,
      kind: 'autopay',
      amount: record.amount,
      paid_date: record.paid_date,
      created_at: expense.createdAt,
    })
    const fresh = (await billStore.get(record.bill_id)) as Record<string, unknown>
    await billStore.put({ ...fresh, autopay_through: record.occurrence })
    await syncBillPaidDates(paymentStoresOf(t), [record.bill_id])
    return true
  }

  /**
   * Within a transaction on the transactions, accounts and payment stores: the expense of an
   * `autopay` row put back with none (the bank's charge that had taken its place was undone or
   * deleted), written again as autopay first wrote it, dated on its due date, as the Worker's
   * refilledPaymentStatements writes it. Nothing for a row no longer waiting for it, or a bill no
   * longer the profile's.
   */
  private async _refillAutopayInTx(
    t: any,
    profileId: number,
    paymentId: number,
    currency: string
  ): Promise<boolean> {
    const paymentStore = t.objectStore(PAYMENTS_STORE)
    const row = (await paymentStore.get(paymentId)) as Record<string, unknown> | undefined
    if (!row || row.kind !== 'autopay' || (row.transaction_id ?? null) !== null) return false
    const bill = (await t.objectStore('bills').get(row.bill_id)) as
      Record<string, unknown> | undefined
    if (!bill || bill.profile_id !== profileId) return false
    // At the payment's own amount, on the account its expense was on, whatever the bill says now,
    // as the Worker's refilledPaymentStatements writes it.
    const kept = row.replaced_account_id
    const transactionId = await this._writeBillExpenseInTx(
      t,
      {
        ...bill,
        amount: Number(row.amount) || 0,
        account_id: kept === undefined || kept === null ? bill.account_id : kept,
      },
      {
        date: row.occurrence as string,
        currency,
        createdAt: new Date().toISOString(),
      }
    )
    await paymentStore.put({ ...row, transaction_id: transactionId, replaced_account_id: null })
    return true
  }

  /**
   * The answer to autopay's question about a date no import covers, as the Worker's
   * POST /api/bills/:id/autopay takes it: `add` records the payment as autopay would have; `add:
   * false` leaves the date unpaid and asks no more. 'settled' when the question no longer stands.
   */
  async answerAutopay(
    billId: number,
    profileId: number,
    answer: AutopayAnswer,
    today: string,
    currency: string
  ): Promise<'ok' | 'missing' | 'settled'> {
    const db = await getDB()
    const t = db.transaction(
      [
        'transactions',
        'accounts',
        'categories',
        PEOPLE_STORE,
        ANCHORS_STORE,
        SOURCES_STORE,
        REVIEWS_STORE,
        ...PAYMENT_STORES,
      ],
      'readwrite'
    )
    const bill = (await t.objectStore('bills').get(billId)) as Record<string, unknown> | undefined
    let result: 'ok' | 'missing' | 'settled' = 'ok'
    if (!bill || bill.profile_id !== profileId) result = 'missing'
    else {
      const payments = (await t.objectStore(PAYMENTS_STORE).index('by_bill').getAll(billId)) as {
        bill_id: number
        occurrence: string
      }[]
      const imported = await this._importedDaysInTx(t, profileId)
      const timed = {
        ...billTiming(bill),
        id: billId,
        amount: Number(bill.amount) || 0,
      } as unknown as AutopayBill
      if (!autopayAsks(timed, answer.occurrence, { payments, today, imported })) {
        result = 'settled'
      } else if (answer.add) {
        const record: AutopayRecord = {
          bill_id: billId,
          occurrence: answer.occurrence,
          amount: Math.abs(Number(bill.amount) || 0),
          paid_date: paidDateFor(timed, answer.occurrence, answer.occurrence, today),
        }
        // Nothing written (a payment got there first): refused, as on the Worker.
        const wrote = await this._recordAutopayInTx(
          t,
          profileId,
          record,
          { currency, createdAt: new Date().toISOString() },
          true
        )
        if (!wrote) result = 'settled'
      } else if (
        typeof bill.autopay_through !== 'string' ||
        bill.autopay_through < answer.occurrence
      ) {
        await t.objectStore('bills').put({ ...bill, autopay_through: answer.occurrence })
      } else {
        result = 'settled'
      }
    }
    await t.done
    return result
  }

  /**
   * Each bill's live payee words judged again, marked inert where they no longer name a payee
   * (shared/payeeWords.ts), never back to live, as on the Worker.
   */
  private async _refreshPayeeVerdictsInTx(t: any, profileId: number): Promise<void> {
    const billStore = t.objectStore('bills')
    // Only words still judged live: inert stays inert (shared/payeeWords.ts nextVerdict).
    const bills = (
      (await billStore.index('by_profile').getAll(profileId)) as Record<string, unknown>[]
    ).filter(
      (bill) =>
        typeof bill.payee_pattern === 'string' &&
        bill.payee_pattern.trim() !== '' &&
        Number(bill.payee_words_inert ?? 0) === 0
    )
    if (bills.length === 0) return
    // Judged again only when the profile's rows, or the live words, changed since the last
    // verdict: the Worker judges on a matcher run, which runs only then; local-first keeps no run
    // record, so it keeps the count and the newest id of the profile's rows it last judged on (two
    // index reads, no rows) beside the words. An edit to an older row's text waits for the next
    // row added or removed.
    const txIndex = t.objectStore('transactions').index('by_profile')
    const newest = await txIndex.openKeyCursor(IDBKeyRange.only(profileId), 'prev')
    const marker = JSON.stringify([
      await txIndex.count(profileId),
      newest?.primaryKey ?? null,
      bills.map((bill) => [bill.id, bill.payee_pattern]),
    ])
    if (payeeVerdictMarkers.get(profileId) === marker) return
    const words = await payeeWordStatsIn(t, profileId)
    // A bill with PROVEN_PAYMENTS payments the words did not make keeps them on, as on the Worker.
    const payments = (await t
      .objectStore(PAYMENTS_STORE)
      .index('by_profile')
      .getAll(profileId)) as BillPayment[]
    for (const bill of bills) {
      const paid = payments.filter(
        (p) =>
          p.bill_id === bill.id &&
          p.transaction_id !== null &&
          (p.kind === 'confirmed' ||
            (p.kind === 'matched' &&
              Number((p as { by_payee_pattern?: unknown }).by_payee_pattern ?? 0) === 0))
      ).length
      const verdict = nextVerdict(
        bill.payee_words_inert,
        inertVerdict(bill as { payee_pattern?: string | null }, words, paid)
      )
      if (Number(bill.payee_words_inert ?? 0) !== verdict) {
        await billStore.put({ ...bill, payee_words_inert: verdict })
      }
    }
    payeeVerdictMarkers.set(profileId, marker)
  }

  /**
   * Within checkBillPayments' transaction: one run of the matcher and, with `autopay` given,
   * autopay after it on the same reads. Answers the checks, or true when autopay recorded a
   * payment.
   */
  private async _matchAndRecordInTx(
    t: any,
    profileId: number,
    today: string,
    imported: ImportedDays,
    autopay: { currency: string; createdAt: string } | null
  ): Promise<LocalBillQuestions | true> {
    const billStore = t.objectStore('bills')
    const rows = (
      (await billStore.index('by_profile').getAll(profileId)) as Record<string, unknown>[]
    ).filter((bill) => bill.is_active !== 0 && bill.is_active !== false)
    if (rows.length === 0) return { checks: [], asks: [] }
    // A bill kept from before autopay recorded payments, or restored from a backup made before it,
    // has no autopay_through: one with autopay on starts from the day before today, as the Worker
    // starts such bills on their first read, so no date already past is recorded.
    for (const [i, bill] of rows.entries()) {
      if ((bill.autopay_through ?? null) === null && autopayOn(bill)) {
        rows[i] = { ...bill, autopay_through: autopayStart(today) }
        await billStore.put(rows[i])
      }
    }
    const bills = rows.map(
      (bill) =>
        ({
          ...billTiming(bill),
          id: bill.id as number,
          name: typeof bill.name === 'string' ? bill.name : '',
          amount: Number(bill.amount) || 0,
        }) as MatchBill & AutopayBill
    )
    const stores = paymentStoresOf(t)
    const paymentStore = t.objectStore(PAYMENTS_STORE)
    const payments = (await paymentStore.index('by_profile').getAll(profileId)) as MatchPayment[]
    // From each bill's matchFrom, and back to the charge window of autopay's payments still holding
    // their expense, three months back, as the Worker reads them (shared/billMatcher.ts).
    const from = chargesFrom(bills, payments, today)
    const decisions = (await t
      .objectStore(DECISIONS_STORE)
      .index('by_profile')
      .getAll(profileId)) as MatchDecision[]
    const linked = new Set(payments.map((row) => row.transaction_id).filter((id) => id !== null))
    // A charge linked to a loan's history pays that loan, not a bill (worker migration 0070).
    for (const row of (await stores.loanPayments.index('by_profile').getAll(profileId)) as {
      transaction_id: number | null
    }[]) {
      if (row.transaction_id !== null && row.transaction_id !== undefined)
        linked.add(row.transaction_id)
    }
    const txStore = t.objectStore('transactions')
    const charges = (
      (await txStore
        .index('by_date')
        .getAll(IDBKeyRange.bound(from, `${today}\uffff`))) as CheckedCharge[]
    ).filter(
      (row) =>
        (row as { profile_id?: unknown }).profile_id === profileId &&
        row.type === 'expense' &&
        !linked.has(row.id)
    )
    const { links, takeovers, checks } = matchBillPayments({
      bills,
      charges,
      payments,
      decisions,
      today,
    })
    const paid = new Set<number>()
    const createdAt = autopay?.createdAt ?? new Date().toISOString()
    for (const link of links) {
      if (
        (await paymentStore.index('by_bill_occurrence').count([link.bill_id, link.occurrence])) > 0
      )
        continue
      if ((await paymentStore.index('by_transaction').count(link.transaction_id)) > 0) continue
      await paymentStore.add({
        profile_id: profileId,
        ...link,
        kind: 'matched',
        created_at: createdAt,
      })
      paid.add(link.bill_id)
    }
    for (const {
      payment_id: id,
      payment_kind: kind,
      expense_id: expenseId,
      ...takeover
    } of takeovers) {
      const row = (await paymentStore.get(id)) as Record<string, unknown> | undefined
      if (!row || row.kind !== kind) continue
      if ((row.transaction_id ?? null) !== (kind === 'autopay' ? expenseId : null)) continue
      if ((await paymentStore.index('by_transaction').count(takeover.transaction_id)) > 0) continue
      const expense =
        kind === 'autopay' && expenseId !== null
          ? ((await txStore.get(expenseId)) as Record<string, unknown> | undefined)
          : undefined
      // The row takes the charge first, so removing the expense leaves it. It remembers what it
      // was, and autopay's the account its expense was on, so an undo puts that back (as the
      // Worker's row does, migrations 0055 and 0056).
      await paymentStore.put({
        ...row,
        ...takeover,
        // Filed under its own date still, as the Worker's UPDATE leaves it: a payment the charge
        // reached through the date its day covers after the due day moved (paymentCovers) is never
        // filed again under the new one.
        occurrence: row.occurrence,
        kind: 'matched',
        replaced_kind: row.kind,
        replaced_amount: row.amount,
        replaced_paid_date: row.paid_date,
        replaced_account_id: (expense?.account_id as number | null | undefined) ?? null,
      })
      paid.add(takeover.bill_id)
      if (kind !== 'autopay' || expenseId === null) continue
      if (!expense || expense.profile_id !== profileId) continue
      await this._carryBillExpenseInTx(t, expense, takeover.transaction_id)
      await this._removeBillExpenseInTx(t, expense, profileId)
    }
    if (paid.size > 0) await syncBillPaidDates(stores, paid)

    // An autopay payment put back with no expense (the bank's charge that had taken its place was
    // deleted, or its import undone): its expense is written again, as on the Worker.
    let refilled = 0
    if (autopay) {
      const active = new Set(bills.map((bill) => bill.id))
      for (const row of payments) {
        if (row.kind !== 'autopay' || row.transaction_id !== null || !active.has(row.bill_id))
          continue
        if (await this._refillAutopayInTx(t, profileId, row.id, autopay.currency)) refilled++
      }
    }

    // Autopay, on what the matcher has just made too: a date it filled is paid. It records only on
    // what the person keeps by hand, and asks about the rest (shared/billAutopay.ts).
    const plan = autopayPlan({ bills, payments: [...payments, ...links], today, imported })
    const records = autopay ? plan.records : []
    for (const record of records) {
      await this._recordAutopayInTx(t, profileId, record, {
        currency: autopay!.currency,
        createdAt,
      })
    }
    if (records.length > 0 || refilled > 0) return true
    const names = new Map(bills.map((bill) => [bill.id, bill.name]))
    return {
      checks: describeChecks(checks, bills, charges, profileId).sort(newestChargeFirst),
      asks: plan.asks.map((ask) => ({
        ...ask,
        bill_name: names.get(ask.bill_id) ?? '',
        profile_id: profileId,
      })),
    }
  }

  /**
   * "Not this one" and "Keep both", as the Worker answers them: the charge is not the bill's
   * payment, stored once. 'missing' for a bill not in `profileId`, 'charge-missing' for a
   * transaction not in the bill's profile.
   */
  async declineCharge(
    billId: number,
    profileId: number,
    transactionId: number,
    createdAt: string
  ): Promise<'ok' | 'missing' | 'charge-missing'> {
    const db = await getDB()
    const t = db.transaction(['bills', 'transactions', DECISIONS_STORE], 'readwrite')
    const bill = (await t.objectStore('bills').get(billId)) as Record<string, unknown> | undefined
    const charge = (await t.objectStore('transactions').get(transactionId)) as
      Record<string, unknown> | undefined
    let answer: 'ok' | 'missing' | 'charge-missing' = 'ok'
    if (!bill || bill.profile_id !== profileId) answer = 'missing'
    else if (!charge || charge.profile_id !== bill.profile_id) answer = 'charge-missing'
    else {
      const decisions = t.objectStore(DECISIONS_STORE)
      if ((await decisions.index('by_pair').count([billId, transactionId])) === 0) {
        await decisions.add({
          profile_id: bill.profile_id,
          bill_id: billId,
          transaction_id: transactionId,
          created_at: createdAt,
        })
      }
    }
    await t.done
    return answer
  }

  /**
   * Forget a bill's payee words, as the Worker's forget-payee does: the words go, and so do the
   * payments only they let the matcher make (shared/billMatcher.ts paymentsToForget), each giving
   * back the payment it replaced (one made outside the app, or autopay's with its expense written
   * again) and becoming "Not this one" for the bill. One IndexedDB transaction. 'missing' for a
   * bill not in `profileId`.
   */
  async forgetBillPayee(
    billId: number,
    profileId: number,
    /** The base currency an autopay expense written again is in, as autopay's. */
    currency = 'EUR'
  ): Promise<number | 'missing'> {
    const db = await getDB()
    const t = db.transaction(
      [
        'transactions',
        'accounts',
        'categories',
        PEOPLE_STORE,
        ANCHORS_STORE,
        SOURCES_STORE,
        REVIEWS_STORE,
        ...PAYMENT_STORES,
      ],
      'readwrite'
    )
    const stores = paymentStoresOf(t)
    const bill = (await stores.bills.get(billId)) as Record<string, unknown> | undefined
    if (!bill || bill.profile_id !== profileId) {
      await t.done
      return 'missing'
    }
    const owner = bill.profile_id as number
    const txStore = t.objectStore('transactions')
    const rows = (
      (await stores.payments.index('by_bill').getAll(billId)) as (BillPayment & ReplacedPayment)[]
    ).filter((row) => row.profile_id === owner && row.kind === 'matched')
    const withCharges = []
    for (const row of rows) {
      const charge =
        row.transaction_id === null
          ? undefined
          : ((await txStore.get(row.transaction_id)) as Record<string, unknown> | undefined)
      withCharges.push({
        ...row,
        charge:
          charge && charge.profile_id === owner
            ? {
                description: (charge.description as string | null | undefined) ?? null,
                beneficiary: (charge.beneficiary as string | null | undefined) ?? null,
                payor: (charge.payor as string | null | undefined) ?? null,
              }
            : null,
      })
    }
    const forgotten = paymentsToForget(
      { name: typeof bill.name === 'string' ? bill.name : '' },
      withCharges
    )
    const decisions = t.objectStore(DECISIONS_STORE)
    for (const row of forgotten) {
      if ((await decisions.index('by_pair').count([billId, row.transaction_id])) === 0) {
        await decisions.add({
          profile_id: owner,
          bill_id: billId,
          transaction_id: row.transaction_id,
          created_at: new Date().toISOString(),
        })
      }
      const stored = rows.find((r) => r.id === row.id)!
      if (row.behind) {
        await stores.payments.put({
          ...stored,
          kind: row.behind.kind,
          transaction_id: null,
          amount: row.behind.amount,
          paid_date: row.behind.paid_date,
          replaced_kind: null,
          replaced_amount: null,
          replaced_paid_date: null,
          by_payee_pattern: 0,
        })
        // Autopay's payment comes back with its expense, as an undo brings it back.
        if (row.behind.kind === 'autopay') {
          await this._refillAutopayInTx(t, owner, row.id, currency)
        }
      } else {
        await stores.payments.delete(row.id)
      }
    }
    await stores.bills.put({ ...bill, payee_pattern: null, payee_words_inert: 0 })
    await syncBillPaidDates(stores, [billId])
    await t.done
    return forgotten.length
  }

  /**
   * Undo one of a bill's payments as the Worker's mark-unpaid does (shared/billPayments.ts
   * paymentToUndo): the one `target` names, or the latest. The row goes, so its date is open
   * again and the paid date goes back to the payment before. A `recorded` payment's expense goes
   * too, with what it moves on its account now, as deleteTransaction takes a row back; a linked
   * charge stays, as it is the bank's. A charge that took the place of a payment made outside the
   * app gives that payment back instead. One IndexedDB transaction, so a second undo runs after the
   * first and finds nothing to undo: 'already-undone' when it named a payment, 'nothing' when not.
   */
  async unpayBill(
    billId: number,
    profileId: number,
    target: UndoTarget,
    /** The base currency an autopay expense written again is in, as autopay's. */
    currency = 'EUR'
  ): Promise<{ lastPaidDate: string | null } | 'missing' | 'nothing' | 'already-undone'> {
    const db = await getDB()
    const t = db.transaction(
      [
        'transactions',
        'accounts',
        'categories',
        PEOPLE_STORE,
        SOURCES_STORE,
        REVIEWS_STORE,
        ANCHORS_STORE,
        ...PAYMENT_STORES,
      ],
      'readwrite'
    )
    const bill = (await t.objectStore('bills').get(billId)) as Record<string, unknown> | undefined
    if (!bill || bill.profile_id !== profileId) {
      await t.done
      return 'missing'
    }
    const owner = bill.profile_id as number
    const stores = paymentStoresOf(t)
    const rows = (
      (await stores.payments.index('by_bill').getAll(billId)) as (BillPayment & ReplacedPayment)[]
    ).filter((row) => row.profile_id === owner)
    const row = paymentToUndo(rows, target)
    if (!row) {
      await t.done
      return target.paymentId !== null || target.transactionId !== null
        ? 'already-undone'
        : 'nothing'
    }
    const txStore = t.objectStore('transactions')
    // A linked charge stays, and the undo says it is not this bill's payment, so the matcher does
    // not link it straight back on the next read, as on the Worker.
    if ((row.kind === 'matched' || row.kind === 'confirmed') && row.transaction_id !== null) {
      const decisions = t.objectStore(DECISIONS_STORE)
      if ((await decisions.index('by_pair').count([billId, row.transaction_id])) === 0) {
        await decisions.add({
          profile_id: owner,
          bill_id: billId,
          transaction_id: row.transaction_id,
          created_at: new Date().toISOString(),
        })
      }
    }
    const expense =
      wroteExpense(row.kind) && row.transaction_id !== null
        ? await txStore.get(row.transaction_id)
        : undefined
    // A date paid outside the app that the bank's charge took over goes back to the payment made
    // outside the app, as the row remembers it, rather than to unpaid. Autopay's comes back too,
    // with its expense written again.
    const behind = paymentBehind(row)
    if (behind) {
      await t.objectStore(PAYMENTS_STORE).put({
        ...row,
        kind: behind.kind,
        transaction_id: null,
        amount: behind.amount,
        paid_date: behind.paid_date,
        replaced_kind: null,
        replaced_amount: null,
        replaced_paid_date: null,
      })
      if (behind.kind === 'autopay') {
        await this._refillAutopayInTx(t, owner, row.id, currency)
      }
      await syncBillPaidDates(stores, [billId])
    } else if (expense && expense.profile_id === owner) {
      // As deleteTransaction takes a row back; the row and the bill's paid date follow it.
      await this._removeBillExpenseInTx(t, expense, owner)
    } else {
      await stores.payments.delete(row.id)
      await syncBillPaidDates(stores, [billId])
    }
    const after = (await stores.bills.get(billId)) as Record<string, unknown> | undefined
    await t.done
    return { lastPaidDate: (after?.last_paid_date as string | null | undefined) ?? null }
  }

  async updateTransaction(id: number, tx: Partial<Transaction>): Promise<void> {
    const db = await getDB()
    const t = db.transaction(
      ['transactions', 'accounts', 'categories', PEOPLE_STORE, ANCHORS_STORE],
      'readwrite'
    )
    const txStore = t.objectStore('transactions')
    const existing = await txStore.get(id)
    if (!existing) {
      await t.done
      return
    }
    // Reverse the old row's effect, apply the new one — all in one transaction.
    const deltas = datedBalanceDeltas(existing).map((adj) => ({ ...adj, delta: -adj.delta }))
    // Merge the patch, handling amount_local so a partial edit can't drift the balance:
    //  - if the caller sent amount_local, honour it (including an explicit null);
    //  - else if the caller changed amount, the local amount follows it, by the rule the Worker's
    //    PUT takes too (shared/transactionSchema.ts, editedLocalAmount). A stale one used to be
    //    kept, so editing a foreign-currency amount left the balance as it was (audit D8);
    //  - else preserve the existing amount_local (an unrelated-field edit must not wipe it).
    const preserved: Record<string, unknown> = { ...tx }
    delete preserved.profile_id
    if (!('amount_local' in tx) && typeof (existing as any).amount_local === 'number') {
      const local = editedLocalAmount(existing, tx)
      preserved.amount_local = local === undefined ? (existing as any).amount_local : local
    }
    Object.assign(existing, preserved)
    // Only re-validate the links this patch actually changes — an unchanged cross-profile link
    // on a legacy row must not block an unrelated edit (audit H-03).
    await this._assertTransactionLinks(t, existing, new Set(Object.keys(tx)))
    await txStore.put(existing)
    deltas.push(...datedBalanceDeltas(existing))
    await this._applyDeltasInTx(t, deltas, existing.profile_id)
    await t.done
  }

  async deleteTransaction(id: number): Promise<void> {
    const db = await getDB()
    const t = db.transaction(
      [
        'transactions',
        'accounts',
        SOURCES_STORE,
        REVIEWS_STORE,
        ANCHORS_STORE,
        KEY_TOMBSTONES_STORE,
        ...PAYMENT_STORES,
      ],
      'readwrite'
    )
    const txStore = t.objectStore('transactions')
    const old = await txStore.get(id)
    if (old) {
      const deltas = datedBalanceDeltas(old).map((adj) => ({ ...adj, delta: -adj.delta }))
      await txStore.delete(id)
      await keepKeysOfDeleted(t, [old])
      await keepSourcesOfDeleted(t.objectStore(SOURCES_STORE), [id])
      await settleReviewsOfDeleted(t.objectStore(REVIEWS_STORE), [id])
      await dropPaymentsOfDeleted(paymentStoresOf(t), [id])
      await this._applyDeltasInTx(t, deltas, old.profile_id)
    }
    await t.done
  }

  /** Deletes the rows `ids` names that are still there, and answers how many it deleted. */
  async bulkDeleteTransactions(ids: number[], outer?: WriteTx): Promise<number> {
    const t =
      outer ??
      (await getDB()).transaction(
        [
          'transactions',
          'accounts',
          SOURCES_STORE,
          REVIEWS_STORE,
          ANCHORS_STORE,
          KEY_TOMBSTONES_STORE,
          ...PAYMENT_STORES,
        ],
        'readwrite'
      )
    const txStore = t.objectStore('transactions')
    const deltasByProfile = new Map<number, { accountId: number; delta: number; date: string }[]>()
    const deleted: number[] = []
    const deletedRows: Transaction[] = []
    for (const id of ids) {
      const old = await txStore.get(id)
      if (old) {
        const deltas = deltasByProfile.get(old.profile_id) ?? []
        for (const adj of datedBalanceDeltas(old)) deltas.push({ ...adj, delta: -adj.delta })
        deltasByProfile.set(old.profile_id, deltas)
        await txStore.delete(id)
        deleted.push(id)
        deletedRows.push(old)
      }
    }
    // A caller's own transaction (the example data reset) deletes rows that have no key.
    await keepKeysOfDeleted(t, deletedRows)
    await keepSourcesOfDeleted(t.objectStore(SOURCES_STORE), deleted)
    await settleReviewsOfDeleted(t.objectStore(REVIEWS_STORE), deleted)
    await dropPaymentsOfDeleted(paymentStoresOf(t), deleted)
    for (const [profileId, deltas] of deltasByProfile) {
      await this._applyDeltasInTx(t, deltas, profileId)
    }
    if (!outer) await t.done
    return deleted.length
  }

  async deleteAllTransactions(pids?: number[]): Promise<void> {
    const db = await getDB()
    const targets = pids && pids.length > 0 ? pids : this.getCurrentProfileIds()
    // One transaction, so the balances, the other halves of transfers and the rows go together.
    // The rows' sources go too, deleted rows' tombstones included, with the transfer reviews and
    // decisions keyed by them: unlike a delete of some rows, deleting them all forgets where they
    // came from, as clearing the profile does, so the next import brings them back (the Worker's
    // DELETE /api/transactions).
    const t = db.transaction(
      [
        'accounts',
        'transactions',
        SOURCES_STORE,
        REVIEWS_STORE,
        ANCHORS_STORE,
        CHOICES_STORE,
        KEY_TOMBSTONES_STORE,
        ...PAYMENT_STORES,
      ],
      'readwrite'
    )
    const accounts = t.objectStore('accounts')
    const anchors = t.objectStore(ANCHORS_STORE)
    const transactions = t.objectStore('transactions')
    await unlinkTransferHalvesOutside(transactions, new Set(targets))
    await purgeSourcesOfProfiles(
      t.objectStore(SOURCES_STORE),
      t.objectStore(REVIEWS_STORE),
      targets
    )
    for (const pid of targets) {
      // With no rows left, a balance is its latest anchor, or its starting balance without one.
      for (const a of await accounts.index('by_profile').getAll(pid)) {
        a.balance = localComputedBalance(a, await anchorsOfAccount(anchors, a.id), [])
        await accounts.put(a)
      }
      for (const row of await transactions.index('by_profile').getAll(pid)) {
        await transactions.delete(row.id)
        await keepKeysOfDeleted(t, [row])
      }
    }
    // The payments those rows made go, and "Not this one" about them, as the Worker's trigger takes
    // them with each row: the bills they paid are unpaid again. A payment made outside the app
    // names no row and stays.
    await dropPaymentsOfProfilesRows(paymentStoresOf(t), targets)
    // Each sheet the profiles remember opens Map columns at its next import: the rows it brings
    // back are checked first (F4, as the Worker's DELETE /api/transactions).
    await markChoicesToCheck(t.objectStore(CHOICES_STORE), targets, 'deleted')
    await t.done
  }

  /**
   * Apply a set of balance deltas within an already-open readwrite transaction that
   * includes the 'accounts' store. Deltas are coalesced per account so a transfer
   * (two deltas) or a batch touches each account with a single read-modify-write,
   * and the whole thing commits atomically with the caller's row change.
   *
   * Only a move dated after its account's latest anchor changes the balance (anchorStore.ts
   * countingDeltas): one dated on or before it changes that anchor's drift instead. The anchors
   * are read inside the same transaction, which therefore includes the anchors store.
   */
  private async _applyDeltasInTx(
    t: {
      objectStore(name: 'accounts'): {
        get(key: number): Promise<any>
        put(value: any): Promise<unknown>
      }
      objectStore(name: typeof ANCHORS_STORE): {
        index(name: 'by_account'): { getAll(query: IDBValidKey): Promise<unknown[]> }
      }
    },
    dated: { accountId: number; delta: number; date: string }[],
    profileId?: number,
    options: { toCents?: boolean } = {}
  ): Promise<void> {
    if (dated.length === 0) return
    const latest = await latestAnchorDays(
      t.objectStore(ANCHORS_STORE),
      dated.map((d) => d.accountId)
    )
    const deltas = countingDeltas(dated, latest)
    if (deltas.length === 0) return
    const byAccount = new Map<number, number>()
    for (const { accountId, delta } of deltas) {
      byAccount.set(accountId, (byAccount.get(accountId) ?? 0) + delta)
    }
    const store = t.objectStore('accounts')
    for (const [accountId, delta] of byAccount) {
      const acct = await store.get(accountId)
      if (acct && (profileId === undefined || acct.profile_id === profileId)) {
        const balance = (acct.balance ?? 0) + delta
        acct.balance = options.toCents ? toCents(balance) : balance
        await store.put(acct)
      }
    }
  }

  /**
   * Assert a transaction's foreign keys (source account, transfer account, category) belong to
   * the transaction's own profile.
   *
   * On CREATE, omit `changedKeys` to validate every link. On UPDATE, pass the set of keys the
   * caller is actually changing so ONLY those links are re-checked: re-validating an UNCHANGED
   * link would reject every edit — even a description-only one — of a pre-existing cross-profile
   * row (audit H-03), turning legacy data corruption into a row the user can never fix. Links
   * the caller does change are still validated, so no new cross-profile link can be introduced.
   */
  private async _assertTransactionLinks(
    t: {
      objectStore(name: 'accounts' | 'categories' | typeof PEOPLE_STORE): {
        get(key: number): Promise<any>
      }
    },
    transaction: Transaction,
    changedKeys?: Set<string>
  ): Promise<void> {
    const isChanged = (key: string): boolean => changedKeys === undefined || changedKeys.has(key)
    const profileId = transaction.profile_id
    for (const [field, key, value] of [
      ['source account', 'account_id', transaction.account_id],
      ['destination account', 'transfer_account_id', transaction.transfer_account_id],
    ] as const) {
      if (!isChanged(key)) continue
      if (value === null || value === undefined) continue
      const account = await t.objectStore('accounts').get(value)
      if (!account || account.profile_id !== profileId) {
        throw new ProfileOwnershipError(`The ${field} does not belong to this profile.`)
      }
    }
    if (
      isChanged('category_id') &&
      transaction.category_id !== null &&
      transaction.category_id !== undefined
    ) {
      const category = await t.objectStore('categories').get(transaction.category_id)
      if (!category || category.profile_id !== profileId) {
        throw new ProfileOwnershipError('The category does not belong to this profile.')
      }
    }
    if (
      isChanged('person_id') &&
      transaction.person_id !== null &&
      transaction.person_id !== undefined
    ) {
      const person = await t.objectStore(PEOPLE_STORE).get(transaction.person_id)
      if (!person || person.profile_id !== profileId) {
        throw new ProfileOwnershipError('The person does not belong to this profile.')
      }
    }
  }

  // ---- Categories ----

  async listCategories(type?: 'income' | 'expense'): Promise<Category[]> {
    const db = await getDB()
    const pids = this.getCurrentProfileIds()
    let cats: Category[] = []
    for (const pid of pids) {
      const rows = await db.getAllFromIndex('categories', 'by_profile', pid)
      cats.push(...rows)
    }
    if (type) cats = cats.filter((c) => c.type === type)
    return cats
  }

  async createCategory(category: Category): Promise<number> {
    const db = await getDB()
    const data = { ...category }
    if (!data.profile_id) data.profile_id = await this.getCurrentProfileId()
    return (await db.add('categories', data)) as number
  }

  async updateCategory(id: number, category: Partial<Category>): Promise<void> {
    const db = await getDB()
    const existing = await db.get('categories', id)
    if (existing) {
      const patch = { ...category }
      delete patch.profile_id
      Object.assign(existing, patch)
      await db.put('categories', existing)
    }
  }

  async deleteCategory(id: number): Promise<void> {
    const db = await getDB()
    const category = await db.get('categories', id)
    if (!category) return
    const profileId = category.profile_id as number
    // Repoint dependents so nothing is orphaned (audit M-07), matching the bulk
    // reset policy: nullable references become uncategorized; budgets and
    // mappings that require a category are removed; child categories are
    // re-parented to the top level. One atomic IndexedDB transaction.
    const stores = [
      'categories',
      'transactions',
      'goals',
      'bills',
      'recurring',
      'budgets',
      'categoryMappings',
    ].filter((store) => db.objectStoreNames.contains(store))
    const tx = db.transaction(stores, 'readwrite')
    const rowsByStore = new Map<string, Array<Record<string, unknown>>>()
    for (const storeName of stores) {
      rowsByStore.set(
        storeName,
        (await tx.objectStore(storeName).getAll()) as Array<Record<string, unknown>>
      )
    }
    for (const storeName of ['transactions', 'goals', 'bills', 'recurring']) {
      if (!stores.includes(storeName)) continue
      const store = tx.objectStore(storeName)
      for (const row of rowsByStore.get(storeName) ?? []) {
        if (row.profile_id !== profileId) continue
        const filed = storeName === 'transactions' ? filedAfterMove(row, id, null) : null
        if (row.category_id === id) {
          row.category_id = null
          if (storeName === 'transactions') {
            row.person_id = null
            row.loan_role = null
          }
        } else if (!filed) continue
        await store.put(Object.assign(row, filed))
      }
    }
    for (const storeName of ['budgets', 'categoryMappings']) {
      if (!stores.includes(storeName)) continue
      const store = tx.objectStore(storeName)
      for (const row of rowsByStore.get(storeName) ?? []) {
        if (row.profile_id !== profileId) continue
        if (row.category_id === id) {
          await store.delete(row.id as number)
        } else if (storeName === 'categoryMappings' && row.stopped_category_id === id) {
          // A stopped word stays, without the category its contradiction went to.
          row.stopped_category_id = null
          await store.put(row)
        }
      }
    }
    const categoryStore = tx.objectStore('categories')
    for (const row of rowsByStore.get('categories') ?? []) {
      if (row.profile_id === profileId && row.parent_id === id) {
        row.parent_id = null
        await categoryStore.put(row)
      }
    }
    await categoryStore.delete(id)
    await tx.done
  }

  async deleteAllCategories(): Promise<void> {
    const db = await getDB()
    const pids = this.getCurrentProfileIds()
    for (const pid of pids) {
      const cats = await db.getAllFromIndex('categories', 'by_profile', pid)
      for (const c of cats) {
        await db.delete('categories', c.id)
      }
    }
  }

  // ---- Accounts ----

  async listAccounts(): Promise<Account[]> {
    const db = await getDB()
    const pids = this.getCurrentProfileIds()
    const result: Account[] = []
    for (const pid of pids) {
      const rows = await db.getAllFromIndex('accounts', 'by_profile', pid)
      result.push(...rows)
    }
    return result
  }

  async createAccount(account: Account): Promise<number> {
    const db = await getDB()
    const data = { ...account } as Account & Record<string, unknown>
    if (!data.profile_id) data.profile_id = await this.getCurrentProfileId()
    // The drift settings migration 0048 gave every account: no tolerance of its own (0.01), and
    // the drift check on except for a brokerage account (decision 11).
    if (data.drift_tolerance === undefined) data.drift_tolerance = null
    if (data.drift_check === undefined) data.drift_check = defaultDriftCheck(data.type)
    return (await db.add('accounts', data)) as number
  }

  async updateAccount(id: number, account: Partial<Account>): Promise<void> {
    const db = await getDB()
    // The stored balance is a cache of the one anchors and rows give (anchorStore.ts), so it is
    // never written from the edit: a durable correction moves the opening, and the form sends the
    // new starting balance with the matching balance. Moving the starting balance moves the
    // account's opening anchor (the migrated one) by as much, since that anchor stands for the
    // opening once the account has one, as on the Worker (PUT /api/accounts/:id).
    const t = db.transaction(['accounts', ANCHORS_STORE], 'readwrite')
    const accounts = t.objectStore('accounts')
    const existing = await accounts.get(id)
    if (existing) {
      const patch = { ...account }
      delete patch.profile_id
      const moved = openingMove(existing, patch)
      delete patch.balance
      if (moved !== 0 && patch.starting_balance === undefined) {
        patch.starting_balance = toCents((Number(existing.starting_balance) || 0) + moved)
      }
      Object.assign(existing, patch)
      if (moved !== 0) {
        const anchors = t.objectStore(ANCHORS_STORE)
        const own = await anchorsOfAccount(anchors, id)
        for (const anchor of own) {
          if (anchor.source !== 'migrated') continue
          await anchors.put({
            ...anchor,
            balance: toCents(anchor.balance + moved),
            updated_at: new Date().toISOString(),
          })
        }
        // The move reaches today's balance while the opening is the latest anchor, or the account
        // has none; after a later anchor it changes that anchor's drift instead.
        if (openingReachesBalance(own)) {
          existing.balance = toCents((Number(existing.balance) || 0) + moved)
        }
      }
      await accounts.put(existing)
    }
    await t.done
  }

  async deleteAccount(id: number): Promise<void> {
    const db = await getDB()
    // Block deletion while transactions still reference the account (audit A6) — removing it
    // would leave those transactions pointing at a missing account. Callers must reassign or
    // delete them first. The account's own balance-history snapshots are owned by it and are
    // removed with it (cascade).
    const txns = (await db.getAll('transactions')) as Transaction[]
    if (txns.some((t) => t.account_id === id || t.transfer_account_id === id)) {
      throw new AccountInUseError()
    }
    const history = await db.getAllFromIndex('balanceHistory', 'by_account', id)
    const t = db.transaction(['accounts', 'balanceHistory', ANCHORS_STORE, 'loans'], 'readwrite')
    for (const h of history) await t.objectStore('balanceHistory').delete(h.id as number)
    // Its anchors go with it, as the Worker's cascade takes them (migration 0048).
    const anchors = t.objectStore(ANCHORS_STORE)
    for (const anchor of await anchors.index('by_account').getAll(id)) {
      await anchors.delete((anchor as { id: number }).id)
    }
    // It is no loan's property any more, as the Worker's trigger clears it (migration 0075).
    const loans = t.objectStore('loans')
    for (const loan of (await loans.getAll()) as Record<string, unknown>[]) {
      if (loan.property_account_id === id) await loans.put({ ...loan, property_account_id: null })
    }
    await t.objectStore('accounts').delete(id)
    await t.done
  }

  /**
   * Repair/recompute stored account balances for a profile (audit A1/D3). Each account's balance
   * becomes the one worked out from its anchors and the profile's rows (anchorStore.ts
   * localComputedBalance): its latest anchor plus the rows after it, or its starting balance plus
   * every row while it has no anchor. The same moves as the create/update paths, to the cent, as
   * the Worker's recompute. Fixes balances that drifted from a crash, an interrupted write, or a
   * legacy bug.
   */
  async recomputeBalances(profileId: number): Promise<void> {
    const db = await getDB()
    const t = db.transaction(['accounts', 'transactions', ANCHORS_STORE], 'readwrite')
    const accounts = await t.objectStore('accounts').index('by_profile').getAll(profileId)
    const txns = (await t
      .objectStore('transactions')
      .index('by_profile')
      .getAll(profileId)) as Transaction[]
    const anchors = t.objectStore(ANCHORS_STORE)
    for (const a of accounts) {
      a.balance = localComputedBalance(a, await anchorsOfAccount(anchors, a.id), txns)
      await t.objectStore('accounts').put(a)
    }
    await t.done
  }

  // ---- Budgets ----

  async listBudgets(): Promise<Budget[]> {
    const db = await getDB()
    const pids = this.getCurrentProfileIds()
    const result: Budget[] = []
    for (const pid of pids) {
      const rows = await db.getAllFromIndex('budgets', 'by_profile', pid)
      result.push(...rows)
    }
    return result
  }

  async createBudget(budget: Budget): Promise<number> {
    const db = await getDB()
    // IndexedDB has no column defaults. D1 fills these two on insert (NULL, and now), and
    // BudgetSchema requires both keys, so a row without them fails every typed read.
    const data = { end_date: null, created_at: new Date().toISOString(), ...budget }
    if (!data.profile_id) data.profile_id = await this.getCurrentProfileId()
    return (await db.add('budgets', data)) as number
  }

  async updateBudget(id: number, budget: Partial<Budget>): Promise<void> {
    const db = await getDB()
    const existing = await db.get('budgets', id)
    if (existing) {
      const patch = { ...budget }
      delete patch.profile_id
      Object.assign(existing, patch)
      await db.put('budgets', existing)
    }
  }

  async deleteBudget(id: number): Promise<void> {
    const db = await getDB()
    await db.delete('budgets', id)
  }

  // ---- Goals ----

  async listGoals(): Promise<Goal[]> {
    const db = await getDB()
    const pids = this.getCurrentProfileIds()
    const result: Goal[] = []
    for (const pid of pids) {
      const rows = await db.getAllFromIndex('goals', 'by_profile', pid)
      result.push(...rows)
    }
    return result
  }

  async createGoal(goal: Goal): Promise<number> {
    const db = await getDB()
    // D1's `created_at DEFAULT (datetime('now'))`, which SavingsGoalSchema requires.
    const data = { created_at: new Date().toISOString(), ...goal }
    if (!data.profile_id) data.profile_id = await this.getCurrentProfileId()
    return (await db.add('goals', data)) as number
  }

  async updateGoal(id: number, goal: Partial<Goal>): Promise<void> {
    const db = await getDB()
    const existing = await db.get('goals', id)
    if (existing) {
      const patch = { ...goal }
      delete patch.profile_id
      Object.assign(existing, patch)
      await db.put('goals', existing)
    }
  }

  async deleteGoal(id: number): Promise<void> {
    const db = await getDB()
    await db.delete('goals', id)
  }

  // ---- Loans ----

  async listLoans(): Promise<Loan[]> {
    const db = await getDB()
    const pids = this.getCurrentProfileIds()
    const result: Loan[] = []
    for (const pid of pids) {
      const rows = await db.getAllFromIndex('loans', 'by_profile', pid)
      result.push(...rows)
    }
    return result
  }

  async createLoan(loan: Loan): Promise<number> {
    const db = await getDB()
    // D1's `created_at DEFAULT (datetime('now'))`, which LoanSchema requires.
    const data = { created_at: new Date().toISOString(), ...loan }
    if (!data.profile_id) data.profile_id = await this.getCurrentProfileId()
    return (await db.add('loans', data)) as number
  }

  async updateLoan(id: number, loan: Partial<Loan>): Promise<void> {
    const db = await getDB()
    const existing = await db.get('loans', id)
    if (existing) {
      const patch = { ...loan }
      delete patch.profile_id
      Object.assign(existing, patch)
      await db.put('loans', existing)
    }
  }

  /**
   * Delete a loan. Its payment stays as a plain bill: every bill of the loan's profile that names
   * it loses its loan_id in the same transaction, as the Worker's trigger clears it (migration
   * 0057).
   */
  async deleteLoan(id: number): Promise<void> {
    const db = await getDB()
    const tx = db.transaction(
      ['loans', 'bills', LOAN_PAYMENTS_STORE, LOAN_DECISIONS_STORE],
      'readwrite'
    )
    const loan = await tx.objectStore('loans').get(id)
    if (loan) {
      const bills = tx.objectStore('bills')
      for (const bill of await bills.index('by_profile').getAll(loan.profile_id)) {
        if (Number(bill.loan_id) === id) await bills.put({ ...bill, loan_id: null })
      }
      // Its history goes with it, as the Worker's trigger on loans takes it (migration 0070).
      await dropLoanRowsOf(
        {
          loanPayments: tx.objectStore(LOAN_PAYMENTS_STORE) as unknown as PaymentStore,
          loanDecisions: tx.objectStore(LOAN_DECISIONS_STORE) as unknown as PaymentStore,
        },
        'by_loan',
        id
      )
      await tx.objectStore('loans').delete(id)
    }
    await tx.done
  }

  // ---- Balance History ----

  async getBalanceHistory(accountId: number): Promise<BalanceEntry[]> {
    const db = await getDB()
    return db.getAllFromIndex('balanceHistory', 'by_account', accountId)
  }

  async recordBalance(accountId: number, balance: number): Promise<number> {
    const db = await getDB()
    return (await db.add('balanceHistory', {
      account_id: accountId,
      balance,
      date: new Date().toISOString(),
      notes: '',
    })) as number
  }

  // ---- Settings ----

  async getSettings(): Promise<Settings> {
    const db = await getDB()
    const all = await db.getAll('settings')
    const result: Record<string, unknown> = {
      theme: 'dark',
      currency: 'EUR',
      primary_currency: 'EUR',
    }
    for (const s of all) {
      if (typeof s.key === 'string' && s.key.startsWith('__cache__')) continue
      if (typeof s.key === 'string' && s.key.startsWith(BANK_IMPORT_RULES_SETTING_PREFIX)) continue
      if (s.key === BACKUP_EXTENSION_SETTINGS_KEY) continue
      result[s.key] = s.value
    }
    return result as unknown as Settings
  }

  async updateSettings(settings: Partial<Settings>): Promise<void> {
    const db = await getDB()
    for (const [key, value] of Object.entries(settings)) {
      await db.put('settings', { key, value })
    }
  }

  // ---- Transaction wrapper ----

  async transaction<T>(callback: (tx: StorageAdapter) => Promise<T>): Promise<T> {
    return callback(this)
  }

  // ---- Export/Import ----

  async exportData(profileIds?: number[]): Promise<ExportData> {
    const db = await getDB()
    const [
      transactions,
      categories,
      people,
      accounts,
      budgets,
      goals,
      retirementGoals,
      loans,
      portfolioHoldings,
      bills,
      recurring,
      tags,
      tagRules,
      housings,
      categoryMappings,
      receipts,
      balanceHistoryRows,
      importLogs,
      importSources,
      importChoices,
      transactionSources,
      transferReviews,
      accountAnchors,
      billPayments,
      billMatchDecisions,
      loanPayments,
      loanMatchDecisions,
      profiles,
      rawSettings,
      settings,
    ] = await Promise.all([
      db.getAll('transactions'),
      db.getAll('categories'),
      db.objectStoreNames.contains(PEOPLE_STORE) ? db.getAll(PEOPLE_STORE) : [],
      db.getAll('accounts'),
      db.getAll('budgets'),
      db.getAll('goals'),
      db.getAll('retirement_goals'),
      db.getAll('loans'),
      db.getAll('portfolioHoldings'),
      db.getAll('bills'),
      db.getAll('recurring'),
      db.getAll('tags'),
      db.getAll('tagRules'),
      db.getAll('housings'),
      db.getAll('categoryMappings'),
      db.getAll('receipts'),
      db.getAll('balanceHistory'),
      db.getAll('import_logs'),
      db.objectStoreNames.contains('import_sources') ? db.getAll('import_sources') : [],
      db.objectStoreNames.contains(CHOICES_STORE) ? db.getAll(CHOICES_STORE) : [],
      db.objectStoreNames.contains(SOURCES_STORE) ? db.getAll(SOURCES_STORE) : [],
      db.objectStoreNames.contains(REVIEWS_STORE) ? db.getAll(REVIEWS_STORE) : [],
      db.objectStoreNames.contains(ANCHORS_STORE) ? db.getAll(ANCHORS_STORE) : [],
      db.objectStoreNames.contains(PAYMENTS_STORE) ? db.getAll(PAYMENTS_STORE) : [],
      db.objectStoreNames.contains(DECISIONS_STORE) ? db.getAll(DECISIONS_STORE) : [],
      db.objectStoreNames.contains(LOAN_PAYMENTS_STORE) ? db.getAll(LOAN_PAYMENTS_STORE) : [],
      db.objectStoreNames.contains(LOAN_DECISIONS_STORE) ? db.getAll(LOAN_DECISIONS_STORE) : [],
      db.getAll('profiles'),
      db.getAll('settings'),
      this.getSettings(),
    ])

    const pids = profileIds && profileIds.length > 0 ? new Set(profileIds) : null

    const filterByProfile = <T extends { profile_id?: number }>(arr: T[]): T[] => {
      if (!pids) return arr
      return arr.filter((x) => x.profile_id !== undefined && pids.has(x.profile_id))
    }

    const exportedAccounts = filterByProfile(accounts)
    const exportedProfiles = pids ? profiles.filter((p) => pids.has(p.id)) : profiles
    const exportedTransactions = filterByProfile(transactions)
    const exportedLoans = filterByProfile(loans)
    const exportedReceipts = filterByProfile(receipts)
    const exportedAccountIds = new Set(exportedAccounts.map((a) => a.id))
    const exportedBalanceHistory = pids
      ? balanceHistoryRows.filter((r) => exportedAccountIds.has(r.account_id))
      : balanceHistoryRows
    const { metadata: receiptMetadata, files: receiptFiles } = exportReceiptFiles(exportedReceipts)

    const extensions = readBackupExtensions(
      rawSettings.find((row) => row.key === BACKUP_EXTENSION_SETTINGS_KEY)?.value
    )
    const filterExtensionByProfile = (source: Record<string, unknown>[]) =>
      pids ? source.filter((row) => pids.has(Number(row.profile_id))) : source
    // A setting of one profile carries it in its key (`retirement_settings:<id>`,
    // `achievements:<id>`): it goes in the file only with its profile, and only under it. Every
    // other setting is the whole browser's, so every exported profile's.
    const exportedSettings = Object.fromEntries(
      Object.entries(settings).filter(([key]) => {
        const owner = profileOfSettingKey(key)
        return owner === null || !pids || pids.has(owner)
      })
    ) as typeof settings
    // The app keeps the theme beside the settings, which answer a fixed one.
    exportedSettings.theme = theme.isDark() ? 'dark' : 'light'
    const settingsRows = backupSettingsRows(
      exportedProfiles.map((profile) => profile.id),
      exportedSettings,
      new Set(rawSettings.map((row) => String(row.key))),
      extensions
    )
    const loanRatePeriods = exportedLoans.flatMap((loan) =>
      Array.isArray(loan.rate_periods)
        ? loan.rate_periods.map((period: Record<string, unknown>) => ({
            ...period,
            loan_id: loan.id,
          }))
        : []
    )
    const loanPrepayments = exportedLoans.flatMap((loan) =>
      Array.isArray(loan.prepayments)
        ? loan.prepayments.map((prepayment: Record<string, unknown>) => ({
            ...prepayment,
            loan_id: loan.id,
          }))
        : []
    )
    // A loan's insurance policies and fees, as the Worker's file lists them (migration 0067).
    const childrenOf = (key: 'insurances' | 'fees') =>
      exportedLoans.flatMap((loan) =>
        Array.isArray(loan[key])
          ? (loan[key] as Record<string, unknown>[]).map((row) => ({ ...row, loan_id: loan.id }))
          : []
      )
    const loanInsurances = childrenOf('insurances')
    const loanFees = childrenOf('fees')
    const transactionTags = exportedTransactions.flatMap((transaction) =>
      Array.isArray(transaction.tag_ids)
        ? transaction.tag_ids.map((tagId: unknown) => ({
            transaction_id: transaction.id,
            tag_id: tagId,
          }))
        : []
    )

    const bankImportRules = rawSettings
      .filter(
        (row) => typeof row.key === 'string' && row.key.startsWith(BANK_IMPORT_RULES_SETTING_PREFIX)
      )
      .map((row) => {
        const pid = Number(String(row.key).slice(BANK_IMPORT_RULES_SETTING_PREFIX.length))
        const stored = (row.value ?? {}) as Record<string, unknown>
        const checked = checkBankImportRulesSpec(stored.spec ?? stored)
        const spec = checked.ok ? checked.value : defaultBankImportRulesSpec()
        return {
          profile_id: pid,
          version: spec.version,
          mode: spec.mode,
          baseGroup: spec.baseGroup,
          ...(spec.notes ? { notes: spec.notes } : {}),
          categoryRules: spec.categoryRules,
          transferRules: spec.transferRules,
          ...plannerRulesOf(spec),
          updated_at: typeof stored.updatedAt === 'string' ? stored.updatedAt : null,
        }
      })
      .filter((row) => Number.isInteger(row.profile_id) && (!pids || pids.has(row.profile_id)))

    return {
      version: BACKUP_VERSION,
      export_date: new Date().toISOString(),
      storage_mode: 'serverless',
      profiles: exportedProfiles.map(withItsSharing),
      categories: filterByProfile(categories),
      people: filterByProfile(people),
      transactions: exportedTransactions,
      accounts: exportedAccounts,
      budgets: filterByProfile(budgets),
      goals: filterByProfile(goals),
      loans: exportedLoans,
      loanRatePeriods,
      loanPrepayments,
      loanInsurances,
      loanFees,
      portfolioHoldings: filterByProfile(portfolioHoldings),
      bills: filterByProfile(bills),
      recurring: filterByProfile(recurring),
      tags: filterByProfile(tags),
      tagRules: filterByProfile(tagRules),
      transactionTags,
      housings: filterByProfile(housings),
      categoryMappings: filterByProfile(categoryMappings),
      receipts: receiptMetadata,
      receiptFiles,
      balanceHistoryRows: exportedBalanceHistory,
      importLogs: filterByProfile(importLogs),
      importSources: filterByProfile(importSources),
      // As GET /api/import-choices answers them, which is how the Worker's backup carries them.
      importChoices: filterByProfile(importChoices).map((row) => ({
        id: row.id,
        profile_id: row.profile_id,
        ...storedImportChoices(row),
        created_at: row.created_at ?? null,
        updated_at: row.updated_at ?? null,
      })),
      transactionSources: filterByProfile(transactionSources),
      transferReviews: filterByProfile(transferReviews),
      accountAnchors: filterByProfile(accountAnchors),
      billPayments: filterByProfile(billPayments),
      billMatchDecisions: filterByProfile(billMatchDecisions),
      // The outside key is this browser's index, not the row's: the file carries what the Worker's does.
      loanPayments: filterByProfile(loanPayments).map(({ outside_key: _key, ...row }) => row),
      loanMatchDecisions: filterByProfile(loanMatchDecisions),
      bankImportRules,
      budgetsZeroBased: filterExtensionByProfile(extensions.budgetsZeroBased),
      retirementGoals: filterByProfile(retirementGoals),
      emergencyFundConfig: filterExtensionByProfile(extensions.emergencyFundConfig),
      customReports: extensions.customReports,
      settingsRows,
      settings: exportedSettings,
    }
  }

  async importData(data: ExportData, open?: string | null): Promise<RestoreOutcome> {
    validateBackupForLocalRestore(data)
    const db = await getDB()
    /** The receipts whose file in the backup had no bytes, by name (RestoreOutcome). */
    const receiptsWithoutFile: string[] = []
    const receiptFiles = new Map(
      (data.receiptFiles ?? []).map((file) => [file.receipt_id, decodeBase64(file.data_base64)])
    )
    // An account's profile that never stored a currency is a euro one there. Left unsaid, the next
    // screen took this device's own currency, and gave it to every account here (baseCurrency.ts).
    const given = data.settings as Record<string, unknown>
    const settings =
      data.storage_mode === 'serverless' || readCurrencyCode(given.currency) !== null
        ? given
        : { ...given, currency: UNCHOSEN_CURRENCY }
    // An account in its own profile's currency stays in it, also where that is not this browser's: it
    // goes back to the account with that profile. One that says neither counts in this browser's.
    const browsers = readCurrencyCode(settings.currency)
    const currencyOf = profileCurrencies(data)
    const profileNames = new Map(data.profiles.map((profile) => [profile.id, profile.name]))
    const { accounts, relabelled } = relabelAccounts(
      data.accounts ?? [],
      (account) => {
        const own = currencyOf(account.profile_id) ?? UNCHOSEN_CURRENCY
        return readCurrencyCode(account.currency) === own ? own : browsers
      },
      (id) => profileNames.get(id) ?? ''
    )
    const ratePeriodsByLoan = new Map<number, Record<string, unknown>[]>()
    for (const period of data.loanRatePeriods ?? []) {
      const loanId = Number(period.loan_id)
      const current = ratePeriodsByLoan.get(loanId) ?? []
      current.push(period)
      ratePeriodsByLoan.set(loanId, current)
    }
    const prepaymentsByLoan = new Map<number, Record<string, unknown>[]>()
    for (const prepayment of data.loanPrepayments ?? []) {
      const loanId = Number(prepayment.loan_id)
      const current = prepaymentsByLoan.get(loanId) ?? []
      current.push(prepayment)
      prepaymentsByLoan.set(loanId, current)
    }
    const byLoanOf = (list: Record<string, unknown>[] | undefined) => {
      const byLoan = new Map<number, Record<string, unknown>[]>()
      for (const row of list ?? []) {
        const loanId = Number(row.loan_id)
        byLoan.set(loanId, [...(byLoan.get(loanId) ?? []), row])
      }
      return byLoan
    }
    const insurancesByLoan = byLoanOf(data.loanInsurances)
    const feesByLoan = byLoanOf(data.loanFees)
    const tagsByTransaction = new Map<number, number[]>()
    for (const relation of data.transactionTags ?? []) {
      const transactionId = Number(relation.transaction_id)
      const tagId = Number(relation.tag_id)
      const current = tagsByTransaction.get(transactionId) ?? []
      current.push(tagId)
      tagsByTransaction.set(transactionId, current)
    }

    const requestedStores = [
      'transactions',
      PEOPLE_STORE,
      'categories',
      'accounts',
      'budgets',
      'goals',
      'retirement_goals',
      'loans',
      'balanceHistory',
      'receipts',
      'profiles',
      'portfolioHoldings',
      'bills',
      'recurring',
      'tags',
      'tagRules',
      'housings',
      'categoryMappings',
      'import_logs',
      // A backup carries the profiles' saved import sources; older ones have none, and the
      // sources of the profiles being replaced go with those profiles either way.
      'import_sources',
      // So it does each sheet tab's import choices.
      CHOICES_STORE,
      SOURCES_STORE,
      REVIEWS_STORE,
      ANCHORS_STORE,
      // A bill's payments and its "Not this one" decisions, and a loan's history.
      PAYMENTS_STORE,
      DECISIONS_STORE,
      LOAN_PAYMENTS_STORE,
      LOAN_DECISIONS_STORE,
      // The keys of the replaced profiles' deleted rows go with those profiles.
      KEY_TOMBSTONES_STORE,
      'settings',
    ]
    const stores = requestedStores.filter((store) => db.objectStoreNames.contains(store))
    const tx = db.transaction(stores, 'readwrite')
    const restoredIds: number[] = []
    try {
      for (const store of stores) await tx.objectStore(store).clear()

      const profileIdMap = new Map<number, number>()
      if (data.profiles && data.profiles.length > 0) {
        // Names that differ only in case come back numbered, "Name (2)", as on the Worker: the
        // Worker took such names before the rule, and a backup must restore.
        const names = distinctProfileNames(data.profiles.map((p) => p.name))
        for (const [index, p] of data.profiles.entries()) {
          const oldId = p.id
          const mark = (p as { example_tier?: unknown }).example_tier
          const newId = (await tx.objectStore('profiles').add({
            name: names[index],
            // A restore keeps when a profile was made and whether it is an example, both of
            // which say which profiles a reset of the example data may delete
            // (exampleProfiles.ts). A backup that does not say when keeps it unsaid: the list
            // fills in a time to show, and the rule keeps an undated profile as the person's.
            ...(typeof p.created_at === 'string' && p.created_at !== ''
              ? { created_at: p.created_at }
              : {}),
            ...(mark === 'low' || mark === 'mid' || mark === 'high' ? { example_tier: mark } : {}),
            ...sharedInAccount(p),
          })) as number
          profileIdMap.set(oldId, newId)
          restoredIds.push(newId)
        }
      }

      // Helper: remap profile_id on imported records
      const remap = <T extends { profile_id?: unknown }>(record: T): T => {
        const oldProfileId = Number(record.profile_id)
        if (Number.isSafeInteger(oldProfileId) && oldProfileId > 0) {
          const mapped = profileIdMap.get(oldProfileId)
          if (mapped === undefined)
            throw new Error(`Backup row references missing profile ${oldProfileId}`)
          record = { ...record, profile_id: mapped }
        }
        return record
      }

      const truthyFlag = (value: unknown): boolean =>
        value === true || value === 1 || value === '1' || value === 'true'
      if (data.categories)
        for (const category of data.categories) {
          const holdsLoans = truthyFlag(category.holds_loans)
          await tx.objectStore('categories').add(
            remap({
              ...category,
              holds_loans: holdsLoans,
              exclude_from_totals: holdsLoans || truthyFlag(category.exclude_from_totals),
            })
          )
        }
      const personIdMap = new Map<number, number>()
      const seenLinkedByProfile = new Map<number, Set<number>>()
      if (Array.isArray(data.people) && stores.includes(PEOPLE_STORE)) {
        const peopleStore = tx.objectStore(PEOPLE_STORE)
        const now = new Date().toISOString()
        for (const person of data.people) {
          const oldId = Number(person.id)
          const name = typeof person.name === 'string' ? person.name.trim() : ''
          const remapped = remap(person)
          const newProfileId = Number(remapped.profile_id)
          const oldLinked = person.linked_profile_id
          let linkedProfileId =
            oldLinked === null || oldLinked === undefined || oldLinked === ''
              ? null
              : (profileIdMap.get(Number(oldLinked)) ?? null)
          if (linkedProfileId === newProfileId) linkedProfileId = null
          if (linkedProfileId !== null) {
            let seen = seenLinkedByProfile.get(newProfileId)
            if (!seen) {
              seen = new Set<number>()
              seenLinkedByProfile.set(newProfileId, seen)
            }
            if (seen.has(linkedProfileId)) linkedProfileId = null
            else seen.add(linkedProfileId)
          }
          const row: Record<string, unknown> = {
            ...remapped,
            name,
            name_key: personNameKey(name),
            note: typeof person.note === 'string' ? person.note : '',
            linked_profile_id: linkedProfileId,
            created_at: typeof person.created_at === 'string' ? person.created_at : now,
            updated_at: typeof person.updated_at === 'string' ? person.updated_at : now,
          }
          delete row.id
          const storedId = (await peopleStore.add(row)) as number
          if (Number.isSafeInteger(oldId) && oldId > 0) personIdMap.set(oldId, storedId)
        }
      }
      for (const account of accounts) await tx.objectStore('accounts').add(remap(account))
      if (data.budgets)
        for (const budget of data.budgets) await tx.objectStore('budgets').add(remap(budget))
      // A backup made before v13 carries the Retirement page's goals inside `goals`; they are
      // told apart as the v13 upgrade tells them apart. One from the worker, or from this
      // adapter since v13, carries them as retirementGoals.
      const restoredRetirementGoals: Record<string, unknown>[] = []
      for (const goal of data.goals ?? []) {
        const row = remap(goal as unknown as Record<string, unknown>)
        if (isLegacyRetirementGoal(row)) restoredRetirementGoals.push(asRetirementGoalRow(row))
        else await tx.objectStore('goals').add(row)
      }
      for (const goal of backupExtensionsFrom(data).retirementGoals) {
        restoredRetirementGoals.push(asRetirementGoalRow(remap(goal)))
      }
      if (stores.includes('retirement_goals')) {
        await addKeepingIds(tx.objectStore('retirement_goals'), restoredRetirementGoals)
      }
      if (data.loans) {
        for (const loan of data.loans) {
          const id = loan.id
          await tx.objectStore('loans').add(
            remap({
              ...loan,
              rate_periods: ratePeriodsByLoan.get(id) ?? loan.rate_periods ?? [],
              prepayments: prepaymentsByLoan.get(id) ?? loan.prepayments ?? [],
              insurances: insurancesByLoan.get(id) ?? loan.insurances ?? [],
              fees: feesByLoan.get(id) ?? loan.fees ?? [],
            })
          )
        }
      }
      const transactionIdMap = new Map<number, number>()
      const restoredTransactions: Record<string, unknown>[] = []
      if (data.transactions) {
        for (const transaction of data.transactions) {
          const id = transaction.id
          const toRestoredPerson = (raw: unknown): number | null =>
            raw === null || raw === undefined || raw === ''
              ? null
              : (personIdMap.get(Number(raw)) ?? null)
          const mappedPersonId = toRestoredPerson(transaction.person_id)
          const parsedLoanRole = readLoanRole(transaction.loan_role)
          const normalizedLoanRole = 'value' in parsedLoanRole ? parsedLoanRole.value : null
          const row = remap({
            ...transaction,
            person_id: mappedPersonId,
            // A forgive row keeps naming the person whose loan it closes, under that person's new id.
            forgives_person_id: toRestoredPerson(transaction.forgives_person_id),
            loan_role: normalizedLoanRole,
            tag_ids: tagsByTransaction.get(id) ?? transaction.tag_ids ?? [],
          })
          const storedId = (await tx.objectStore('transactions').add(row)) as number
          transactionIdMap.set(id, storedId)
          restoredTransactions.push({ ...row, id: storedId })
        }
      }
      // The file's source ids, to the ids the store gives them afresh: review items name them.
      const sourceIdMap = new Map<number, number>()
      if (stores.includes(SOURCES_STORE)) {
        const sourceStore = tx.objectStore(SOURCES_STORE)
        if (Array.isArray(data.transactionSources)) {
          for (const source of data.transactionSources) {
            const fileTransactionId = source.transaction_id
            const row: Record<string, unknown> = {
              ...remap(source),
              transaction_id:
                fileTransactionId === null || fileTransactionId === undefined
                  ? null
                  : (transactionIdMap.get(Number(fileTransactionId)) ?? null),
            }
            delete row.id
            // A deleted row's source keeps only what a tombstone keeps, as on the Worker: a file
            // made before IndexedDB version 16 still carries the whole row.
            const storedId = (await sourceStore.add(
              row.status === 'deleted' ? minimalTombstone(row) : row
            )) as number
            sourceIdMap.set(Number(source.id), storedId)
          }
        } else {
          // A file made before source records: its imported rows get the source the v14 upgrade
          // (and the Worker's migration 0045) gives every imported row.
          const now = new Date().toISOString()
          for (const transaction of restoredTransactions) {
            const made = backfillSourceOf(transaction, now)
            if (made) await sourceStore.add(made)
          }
        }
      }
      // Review items and decisions follow their rows and sources to the new ids, the pair key made
      // again from the new source ids, as on the Worker. One naming a source the file lacks is
      // about rows that can no longer pair, and is left out. A waiting item, and a row waiting at
      // a balance check (L4a), names one row and no second source.
      if (stores.includes(REVIEWS_STORE) && Array.isArray(data.transferReviews)) {
        const reviewStore = tx.objectStore(REVIEWS_STORE)
        const transactionOf = (id: unknown) =>
          id === null || id === undefined ? null : (transactionIdMap.get(Number(id)) ?? null)
        for (const review of data.transferReviews) {
          const oneRow = namesOneRow(review)
          // A joined line's record names the line and the person's row, and no first source when
          // that row was typed (shared/joinedLines.ts): its key is the line's.
          const joined = review.kind === JOIN_KIND
          const noFirst =
            joined && (review.first_source_id === null || review.first_source_id === undefined)
          const first = noFirst ? null : sourceIdMap.get(Number(review.first_source_id))
          const second = oneRow ? null : sourceIdMap.get(Number(review.second_source_id))
          if (first === undefined || second === undefined) continue
          if (joined && second === null) continue
          const row: Record<string, unknown> = {
            ...remap(review),
            // A row waiting at a check names its twin by transaction id (6.1.0): it follows the
            // transaction, or goes when the file lacks it. Account ids are kept here.
            ...(review.kind === CHECKED_PERIOD_KIND
              ? { detail: remapCheckedPeriodDetail(review.detail, null, transactionIdMap) }
              : {}),
            first_transaction_id: transactionOf(review.first_transaction_id),
            second_transaction_id: transactionOf(review.second_transaction_id),
            first_source_id: first,
            second_source_id: second,
            pair_key: joined
              ? joinPairKey(second!)
              : second !== null
                ? transferPairKey(first!, second)
                : review.kind === CHECKED_PERIOD_KIND
                  ? checkedPeriodPairKey(first!)
                  : waitingPairKey(first!),
          }
          delete row.id
          await reviewStore.add(row)
        }
      }
      if (data.portfolioHoldings)
        for (const holding of data.portfolioHoldings)
          await tx.objectStore('portfolioHoldings').add(remap(holding))

      const addAll = async (store: string, rows?: Record<string, unknown>[]) => {
        if (!rows || !stores.includes(store)) return
        for (const row of rows) await tx.objectStore(store).add(remap(row))
      }
      // Migration 0053's payment fields are read-only since version 21 moved them into payment
      // rows. A file from before it still carries them: its rows are made from them below.
      await addAll(
        'bills',
        data.bills?.map((bill) =>
          Object.keys(LEGACY_PAYMENT_CLEARED).some((key) => key in bill)
            ? { ...bill, ...LEGACY_PAYMENT_CLEARED }
            : bill
        )
      )
      // Each payment under its bill, which keeps its id, and its transaction's restored id, with a
      // fresh id of its own. A file made before bill payments carries none: each paid bill it put
      // back gets the rows the version 21 upgrade (and the Worker's migration 0054) gives it, made
      // from its paid date, its payment fields and the file's transactions. Those are made, not
      // restored, so the restore's count leaves them out. The bills' paid dates follow their rows,
      // as the Worker's triggers move them.
      if (stores.includes(PAYMENTS_STORE) && stores.includes('bills')) {
        const restoredBills = new Set((data.bills ?? []).map((bill) => Number(bill.id)))
        const rows: Record<string, unknown>[] = Array.isArray(data.billPayments)
          ? data.billPayments.map((row) => {
              const restored: Record<string, unknown> = { ...row }
              delete restored.id
              return restored
            })
          : legacyPaymentRowsOf(
              data.bills ?? [],
              (data.transactions ?? []) as unknown as Record<string, unknown>[],
              new Date().toISOString()
            )
        const paymentStore = tx.objectStore(PAYMENTS_STORE)
        const paidBills = new Set<number>()
        for (const row of rows) {
          const billId = Number(row.bill_id)
          if (!restoredBills.has(billId)) continue
          const fileTransactionId = row.transaction_id
          await paymentStore.add({
            ...remap(row),
            bill_id: billId,
            transaction_id:
              fileTransactionId === null || fileTransactionId === undefined
                ? null
                : (transactionIdMap.get(Number(fileTransactionId)) ?? null),
            created_at:
              typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
          })
          paidBills.add(billId)
        }
        await syncBillPaidDates(
          { bills: tx.objectStore('bills'), payments: paymentStore },
          paidBills
        )
      }
      // Each "Not this one" under its bill and its transaction's restored id, with a fresh id.
      if (stores.includes(DECISIONS_STORE) && Array.isArray(data.billMatchDecisions)) {
        const restoredBills = new Set((data.bills ?? []).map((bill) => Number(bill.id)))
        const decisionStore = tx.objectStore(DECISIONS_STORE)
        for (const row of data.billMatchDecisions) {
          const billId = Number(row.bill_id)
          const transactionId = transactionIdMap.get(Number(row.transaction_id))
          if (!restoredBills.has(billId) || transactionId === undefined) continue
          const restored: Record<string, unknown> = { ...row }
          delete restored.id
          await decisionStore.add({
            ...remap(restored),
            bill_id: billId,
            transaction_id: transactionId,
            created_at:
              typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
          })
        }
      }
      // Each loan payment and "Not this loan" under its loan and its transaction's restored id,
      // with a fresh id (worker migration 0070). A payment paid another way names no transaction.
      if (stores.includes(LOAN_PAYMENTS_STORE) && stores.includes(LOAN_DECISIONS_STORE)) {
        const restoredLoans = new Set((data.loans ?? []).map((loan) => loan.id))
        for (const [store, list, needsTransaction] of [
          [LOAN_PAYMENTS_STORE, data.loanPayments, false],
          [LOAN_DECISIONS_STORE, data.loanMatchDecisions, true],
        ] as const) {
          for (const row of Array.isArray(list) ? list : []) {
            const loanId = Number(row.loan_id)
            const file = row.transaction_id
            const transactionId =
              file === null || file === undefined
                ? null
                : (transactionIdMap.get(Number(file)) ?? undefined)
            if (!restoredLoans.has(loanId) || transactionId === undefined) continue
            if (needsTransaction && transactionId === null) continue
            const restored: Record<string, unknown> = { ...row }
            delete restored.id
            await tx.objectStore(store).add({
              ...remap(restored),
              loan_id: loanId,
              transaction_id: transactionId,
              ...(store === LOAN_PAYMENTS_STORE && transactionId === null
                ? { outside_key: loanOutsideKey(loanId, String(row.due_date), String(row.role)) }
                : {}),
              created_at:
                typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
            })
          }
        }
      }
      await addAll('recurring', data.recurring)
      await addAll('tags', data.tags)
      await addAll('tagRules', data.tagRules)
      await addAll('housings', data.housings)
      await addAll('categoryMappings', data.categoryMappings)
      await addAll('import_logs', data.importLogs)
      // Balance anchors keep their ids and their accounts', as the accounts do. A file made before
      // anchors carries none: each account it put back gets the opening anchor the v17 upgrade
      // gave every account, or, with no day for one, a starting balance that takes up any drift,
      // so no balance changes when it is next worked out, as on the Worker. Those are made, not
      // restored, so the restore's count leaves them out.
      if (Array.isArray(data.accountAnchors)) await addAll(ANCHORS_STORE, data.accountAnchors)
      else if (stores.includes(ANCHORS_STORE)) {
        await writeOpeningAnchors(
          {
            accounts: tx.objectStore('accounts'),
            transactions: stores.includes('transactions') ? tx.objectStore('transactions') : null,
            anchors: tx.objectStore(ANCHORS_STORE),
          },
          new Date().toISOString()
        )
      }
      if (data.importSources && stores.includes('import_sources')) {
        // Stored as objects here; a Worker backup carries them the same way, but read text too.
        for (const source of data.importSources) {
          await tx.objectStore('import_sources').add(
            remap<Record<string, unknown>>({
              ...source,
              kind: isImportSourceKind(source.kind) ? source.kind : 'google_sheet',
              schedule: isImportSourceSchedule(source.schedule) ? source.schedule : 'manual',
              config: sourceJsonObject(source.config, {}),
              mapping: sourceJsonObject(source.mapping, null),
              category_types: sourceJsonObject(source.category_types, null),
            })
          )
        }
      }
      if (Array.isArray(data.importChoices) && stores.includes(CHOICES_STORE)) {
        // Each tab's choices, read as a body is: a choice that does not read comes back empty. A
        // file that names a tab twice for one profile keeps the last, as a second import of it
        // would, where the store's unique index would refuse the second.
        const byTab = new Map<string, Record<string, unknown>>()
        for (const row of data.importChoices) {
          const choices = storedImportChoices(row)
          if (!choices.sheet_id) continue
          const { profile_id } = remap({ profile_id: row.profile_id })
          const now = new Date().toISOString()
          byTab.set(`${String(profile_id)} ${choices.sheet_id} ${choices.tab}`, {
            profile_id,
            ...choices,
            created_at: typeof row.created_at === 'string' ? row.created_at : now,
            updated_at: typeof row.updated_at === 'string' ? row.updated_at : now,
          })
        }
        for (const row of byTab.values()) await tx.objectStore(CHOICES_STORE).add(row)
      }
      if (data.receipts && stores.includes('receipts')) {
        for (const receipt of data.receipts) {
          const id = Number(receipt.id)
          const existingBytes = receiptBytesFrom(receipt.file_data)
          const fileData = existingBytes?.buffer ?? receiptFiles.get(id)
          if (fileData === undefined) {
            const label =
              typeof receipt.original_name === 'string'
                ? receipt.original_name
                : typeof receipt.filename === 'string'
                  ? receipt.filename
                  : id.toString()
            throw new Error(`Receipt "${label}" has no file bytes`)
          }
          // Its type is what its bytes are, as the Worker's restore reads it, whatever type and name
          // the file gives it (shared/receiptFiles.ts). Bytes that are none of the five receipt
          // types are kept, and only ever answered as a download.
          const restoredReceipt: Record<string, unknown> = {
            ...receipt,
            file_data: fileData,
            file_type: receiptTypeOfBytes(new Uint8Array(fileData)) ?? RECEIPT_DOWNLOAD_TYPE,
            original_name: safeReceiptName(receipt.original_name),
          }
          if (fileData.byteLength === 0) {
            receiptsWithoutFile.push(restoredReceipt.original_name as string)
          }
          await tx.objectStore('receipts').add(remap(restoredReceipt))
        }
      }
      if (data.balanceHistoryRows && stores.includes('balanceHistory')) {
        for (const row of data.balanceHistoryRows) {
          await tx.objectStore('balanceHistory').add({
            ...row,
            date: row.date ?? row.recorded_at,
          })
        }
      }
      // A retirement plan, a badge record and the guidance answers belong to one profile
      // (shared/profileSettings.ts), kept here under a key that names it, and the restore gave
      // every profile a new id: each follows its profile, and one of a profile the file does not
      // carry is left out. A cloud backup keeps them as rows of their profiles, under the plain
      // key; those are filed the same way, and the plain keys among the first profile's settings
      // are left out, since a badge record under the plain key is taken over by the first profile
      // to open.
      const putProfileSetting = async (key: string, fileProfileId: number, value: unknown) => {
        if (!isProfileSettingKey(key)) return
        const restoredId = profileIdMap.get(fileProfileId)
        if (restoredId === undefined) return
        await tx
          .objectStore('settings')
          .put({ key: localProfileSettingKey(key, restoredId), value })
      }
      const fromCloud = data.storage_mode !== 'serverless' && (data.settingsRows ?? []).length > 0
      if (fromCloud) {
        for (const row of data.settingsRows ?? []) {
          await putProfileSetting(String(row.key), Number(row.profile_id), row.value)
        }
      }
      for (const [key, value] of Object.entries(settings)) {
        const local = splitLocalProfileSettingKey(key)
        if (local) {
          await putProfileSetting(local.key, local.profileId, value)
          continue
        }
        if (fromCloud && isProfileSettingKey(key)) continue
        await tx.objectStore('settings').put({ key, value })
      }

      if (Array.isArray(data.bankImportRules)) {
        const parseJsonArray = (raw: unknown): unknown[] => {
          if (Array.isArray(raw)) return raw
          if (typeof raw !== 'string') return []
          try {
            const parsedJson = JSON.parse(raw)
            return Array.isArray(parsedJson) ? parsedJson : []
          } catch {
            return []
          }
        }
        for (const row of data.bankImportRules) {
          const newProfileId = profileIdMap.get(Number(row.profile_id))
          if (newProfileId === undefined) continue
          const parsed = checkBankImportRulesSpec({
            version: row.version ?? 1,
            mode: row.mode,
            baseGroup: row.baseGroup ?? row.base_group,
            notes: row.notes,
            categoryRules: row.categoryRules ?? parseJsonArray(row.category_rules_json),
            transferRules:
              row.transferRules ??
              (typeof row.transfer_rules_json === 'string'
                ? sourceJsonObject(row.transfer_rules_json, {})
                : {}),
            ...storedPlannerRules(row),
          })
          const spec = parsed.ok ? parsed.value : defaultBankImportRulesSpec()
          await tx.objectStore('settings').put({
            key: bankImportRulesKey(newProfileId),
            value: {
              spec,
              updatedAt:
                typeof row.updated_at === 'string' && row.updated_at
                  ? row.updated_at
                  : new Date().toISOString(),
            },
          })
        }
      }

      const remapExtensionRows = (source: Record<string, unknown>[]) =>
        source.map((row) => remap(row))
      const extensions = backupExtensionsFrom({ ...data, settings } as ExportData)
      await tx.objectStore('settings').put({
        key: BACKUP_EXTENSION_SETTINGS_KEY,
        value: {
          budgetsZeroBased: remapExtensionRows(extensions.budgetsZeroBased),
          // Restored into their own store above; kept as a key for the shape's sake.
          retirementGoals: [],
          emergencyFundConfig: remapExtensionRows(extensions.emergencyFundConfig),
          customReports: extensions.customReports,
          settingsRows: remapExtensionRows(extensions.settingsRows),
          givenSettings: extensions.givenSettings,
        },
      })

      await tx.done
    } catch (error) {
      try {
        tx.abort()
      } catch {
        // The failing IndexedDB request may already have aborted the transaction.
      }
      await tx.done.catch(() => undefined)
      throw error
    }
    openRestoredProfile(data.profiles, restoredIds, open)
    // Local-first has no households, so no profile here is shared, and none comes back private.
    return {
      profile_ids: restoredIds,
      profiles_made_private: [],
      receipts_without_file: receiptsWithoutFile,
      accounts_relabelled: relabelled,
    }
  }

  // ---- Cleanup ----

  async clearAllData(options: { includeProfiles?: boolean } = {}): Promise<void> {
    const db = await getDB()
    const stores = [
      'transactions',
      PEOPLE_STORE,
      'categories',
      'accounts',
      'budgets',
      'goals',
      'retirement_goals',
      'loans',
      'balanceHistory',
      'receipts',
      'portfolioHoldings',
      'settings',
      'bills',
      'housings',
      'recurring',
      'tags',
      'tagRules',
      'logs',
      'categoryMappings',
      'import_logs',
      'import_sources',
      CHOICES_STORE,
      SOURCES_STORE,
      REVIEWS_STORE,
      ANCHORS_STORE,
      PAYMENTS_STORE,
      DECISIONS_STORE,
      LOAN_PAYMENTS_STORE,
      LOAN_DECISIONS_STORE,
      // Erasing everything leaves no key of a deleted row behind either.
      KEY_TOMBSTONES_STORE,
    ]
    if (options.includeProfiles) stores.push('profiles')
    const existingStores = stores.filter((store) => db.objectStoreNames.contains(store))
    if (existingStores.length > 0) {
      const tx = db.transaction(existingStores, 'readwrite')
      for (const store of existingStores) await tx.objectStore(store).clear()
      await tx.done
    }
    if (options.includeProfiles) {
      forgetProfile()
      localStorage.removeItem('finance_had_profiles')
    }
  }

  // ---- Logs ----

  async addLog(entry: {
    timestamp: string
    level: string
    source: string
    error: string
    stack?: string | null
    request?: Record<string, unknown> | null
  }): Promise<number> {
    const db = await getDB()
    const id = (await db.add('logs', entry)) as number
    const all = await db.getAll('logs')
    if (all.length > 500) {
      const sorted = all.sort((a, b) => (a.id as number) - (b.id as number))
      for (const e of sorted.slice(0, all.length - 500)) {
        await db.delete('logs', e.id)
      }
    }
    return id
  }

  async getLogs(query: { level?: string; limit?: number; offset?: number }): Promise<LogEntry[]> {
    const db = await getDB()
    let logs = await db.getAll('logs')
    if (query.level) {
      logs = logs.filter((l) => l.level === query.level)
    }
    logs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    const offset = query.offset ?? 0
    const limit = query.limit ?? 50
    return logs.slice(offset, offset + limit)
  }

  async clearLogs(): Promise<void> {
    const db = await getDB()
    await db.clear('logs')
  }
}

/** Seed default categories for a first-time profile */
export async function seedDefaultCategories(profileId: number): Promise<void> {
  const db = await getDB()
  const existing = await db.getAllFromIndex('categories', 'by_profile', profileId)
  if (existing.length > 0) return // Already seeded

  const tx = db.transaction('categories', 'readwrite')
  await addDefaultCategories(tx.store, profileId)
  await tx.done
}

// ── Demo Profile Seeding ──────────────────────────────────────────────────────

/** Prefix under `settings` where local-first keeps each profile's bank-import rules spec. */
export const BANK_IMPORT_RULES_SETTING_PREFIX = '__bank_import_rules__:'

/** Key under `settings` for a profile's bank-import rules spec (mirrors D1 `bank_import_rules`). */
export function bankImportRulesKey(profileId: number): string {
  return `${BANK_IMPORT_RULES_SETTING_PREFIX}${String(profileId)}`
}

/** Where the example seed keeps a profile's emergency fund plan; deleting the profile removes it. */
export function emergencyFundConfigKey(profileId: number): string {
  return `emergency_fund_config_${String(profileId)}`
}

export { DEMO_SUBSCRIPTIONS, demoYearShape } from './exampleSeed'

/**
 * Add the example profiles inside the seed's transaction, if the store is empty, and answer their
 * ids in EXAMPLE_TIER_NAMES order, or null when the store already has a profile. Two tabs seeding at
 * once used to add a set each, one profile per transaction; now the second finds the first's and
 * stops.
 */
async function claimExampleProfiles(t: WriteTx): Promise<number[] | null> {
  const store = t.objectStore('profiles')
  if ((await store.count()) > 0) return null
  const ids: number[] = []
  for (const [index, name] of EXAMPLE_TIER_NAMES.entries()) {
    // The mark that makes it an example (exampleProfiles.ts): a profile the person names after
    // one never has it.
    ids.push(
      (await store.add({
        name,
        created_at: new Date().toISOString(),
        example_tier: EXAMPLE_TIERS[index],
      })) as number
    )
  }
  return ids
}

/**
 * Seed the example profiles into an empty workspace. A workspace that has a profile, or gets one
 * from another seed first, is left as it is.
 *
 * The profiles and every row of theirs are one transaction, aborted on any error, so a seed that
 * fails part-way (storage full, or a throw in this code) leaves the workspace empty, and the next
 * read seeds it again, never a half-seeded example. The browser is marked as having had profiles
 * (`finance_had_profiles`) only once they are stored.
 */
export async function seedDemoProfiles(): Promise<void> {
  const db = await getDB()
  const plans = planExampleProfiles(new Date())
  const t = db.transaction(exampleStores(db), 'readwrite')
  let claimed: number[] | null
  try {
    claimed = await claimExampleProfiles(t)
    if (claimed) {
      const idsByTier = new Map(EXAMPLE_TIERS.map((tier, index) => [tier, claimed![index]!]))
      await writeExampleTiers(t, plans, idsByTier, new Set(EXAMPLE_TIERS), new Map())
    }
    await t.done
  } catch (error) {
    await abortWriteTx(t)
    throw error
  }
  if (!claimed) return
  localStorage.setItem('finance_had_profiles', '1')
  // The profile in use is the mid-income (second) one.
  rememberProfile(claimed[1])
}

/** Aborts a readwrite transaction that failed, and waits for it to end. */
async function abortWriteTx(t: WriteTx): Promise<void> {
  try {
    t.abort()
  } catch {
    // The failing request may already have aborted it.
  }
  await t.done.catch(() => undefined)
}

/** Every store a seed or a reset of the example data writes to: all of them but the log. */
function exampleStores(db: { objectStoreNames: DOMStringList }): string[] {
  return Array.from(db.objectStoreNames).filter((store) => store !== 'logs')
}

/**
 * Writes the plans onto the example profiles of the tiers `fresh`, which have no rows, inside the
 * caller's transaction. The examples of the other tiers in `idsByTier` keep theirs, apart from the
 * transfers they have with a fresh one: a transfer between two examples belongs to both, and their
 * halves of it are written again with the fresh one's (the caller deleted the old ones), stamped
 * with `stampOf` that profile's own seed time, so they do not read as the person's edits
 * (exampleEdits). A transfer whose other example is not there at all is written as an ordinary row,
 * as a delete leaves one (unlinkTransferHalvesOutside), so the account's balance still adds up. The
 * seed record says the data is today's only when every example there is.
 */
async function writeExampleTiers(
  t: WriteTx,
  plans: readonly ExamplePlan[],
  idsByTier: ReadonlyMap<ExampleTier, number>,
  fresh: ReadonlySet<ExampleTier>,
  stampOf: ReadonlyMap<number, string>
): Promise<void> {
  const profileOfTier = new Map<string, number>(idsByTier)
  // A household transfer's two halves share one group id, written on two profiles.
  const groups = new Map<string, string>()
  const groupId = (key: string): string => {
    if (!groups.has(key)) groups.set(key, newTransferGroupId())
    return groups.get(key)!
  }
  const tiersOfGroup = new Map<string, Set<ExampleTier>>()
  for (const plan of plans) {
    for (const row of plan.transactions) {
      if (!row.household) continue
      const tiers = tiersOfGroup.get(row.household.group) ?? new Set<ExampleTier>()
      tiers.add(plan.tier)
      tiersOfGroup.set(row.household.group, tiers)
    }
  }
  const partnersOf = (tier: ExampleTier, row: PlannedTransaction): ExampleTier[] =>
    row.household
      ? [...(tiersOfGroup.get(row.household.group) ?? [])].filter((other) => other !== tier)
      : []
  for (const plan of plans) {
    const profileId = idsByTier.get(plan.tier)
    if (profileId === undefined) continue
    const paired = (row: PlannedTransaction) =>
      partnersOf(plan.tier, row).every((other) => idsByTier.has(other))
    if (fresh.has(plan.tier)) {
      await writeExamplePlan(t, profileId, plan, profileOfTier, groupId, paired)
    } else {
      const shared = plan.transactions.filter((row) =>
        partnersOf(plan.tier, row).some((other) => fresh.has(other))
      )
      if (shared.length > 0) {
        await writeExampleTransfers(t, profileId, plan, shared, groupId, stampOf.get(profileId))
      }
    }
  }
  if ([...idsByTier.keys()].every((tier) => fresh.has(tier))) {
    const record: ExampleSeedRecord = {
      version: EXAMPLE_SEED_VERSION,
      seeded_at: new Date().toISOString(),
    }
    await t.objectStore('settings').put({ key: EXAMPLE_SEED_KEY, value: record })
  }
}

/** The settings key of the example data's seed record. */
export const EXAMPLE_SEED_KEY = 'example_seed'

/** Which version of the seed (exampleSeed.ts) made the example profiles, and when. */
export interface ExampleSeedRecord {
  version: number
  seeded_at: string
}

type ProfileRecord = {
  id: number
  name: string
  created_at?: string
  example_tier?: unknown
  shared_in_account?: SharedInAccount
}

/** The example profiles in this browser (exampleProfiles.ts says which they are), with their tier. */
async function exampleProfilesIn(
  db: Awaited<ReturnType<typeof getDB>>
): Promise<Array<ProfileRecord & { tier: ExampleTier }>> {
  const profiles = (await db.getAll('profiles')) as ProfileRecord[]
  const tiers = new Map(exampleProfilesAmong(profiles).map((p) => [p.id, p.tier]))
  return profiles.filter((p) => tiers.has(p.id)).map((p) => ({ ...p, tier: tiers.get(p.id)! }))
}

/**
 * Whether the example data is older than the seed this build makes: a record from an earlier
 * version, or none at all (a browser seeded before the record existed). False when this browser
 * has no example profiles.
 */
export async function exampleDataStale(): Promise<boolean> {
  const db = await getDB()
  if ((await exampleProfilesIn(db)).length === 0) return false
  const stored = (await db.get('settings', EXAMPLE_SEED_KEY)) as
    { value?: Partial<ExampleSeedRecord> } | undefined
  const version = stored?.value?.version
  return typeof version !== 'number' || version < EXAMPLE_SEED_VERSION
}

/** The stores a person can change on an example profile, as a refresh names them. */
const EXAMPLE_EDIT_STORES: ReadonlyArray<readonly [store: string, kind: keyof typeof EDITS]> = [
  ['transactions', 'transactions'],
  ['accounts', 'accounts'],
  ['bills', 'bills'],
  ['budgets', 'budgets'],
  ['goals', 'goals'],
  ['loans', 'loans'],
  ['categories', 'categories'],
  [PEOPLE_STORE, 'people'],
  [ANCHORS_STORE, 'balanceChecks'],
  ['portfolioHoldings', 'holdings'],
  ['tags', 'tags'],
]

/**
 * What a refresh would lose: the rows added or changed on the example profiles since they were
 * seeded, by kind ("3 transactions"), most first. A row counts when it was written more than a
 * minute after its profile was made. Rows deleted from them come back with the refresh, so they
 * are not lost.
 */
export async function exampleEdits(): Promise<string[]> {
  const db = await getDB()
  const examples = await exampleProfilesIn(db)
  const madeAt = new Map(
    examples.map((p) => [p.id, (p.created_at ? Date.parse(p.created_at) : 0) + 60_000])
  )
  const counts: Array<[number, string]> = []
  for (const [store, kind] of EXAMPLE_EDIT_STORES) {
    if (!db.objectStoreNames.contains(store as never)) continue
    const rows = (await db.getAll(store as never)) as Array<Record<string, unknown>>
    let count = 0
    for (const row of rows) {
      const cutoff = madeAt.get(row.profile_id as number)
      if (cutoff === undefined) continue
      const stamp = (value: unknown) => (typeof value === 'string' ? Date.parse(value) || 0 : 0)
      const written = Math.max(stamp(row.updated_at), stamp(row.created_at))
      if (written > cutoff) count += 1
    }
    if (count > 0) counts.push([count, EDITS[kind](count)])
  }
  return counts.sort((a, b) => b[0] - a[0]).map(([, label]) => label)
}

/**
 * Replaces every example profile with today's seed and brings back the ones the person deleted,
 * leaving their own profiles as they are (resetExampleProfiles). The Example data strip's Refresh
 * example data.
 */
export async function refreshExampleProfiles(): Promise<void> {
  await resetExampleProfiles('all')
}

/** A reset asked for one profile that is not an example profile. */
export class NotAnExampleProfileError extends Error {
  constructor(readonly profileId: number) {
    super(`Profile ${String(profileId)} is not an example profile`)
    this.name = 'NotAnExampleProfileError'
  }
}

/** One example profile, as the Danger Zone lists it before a reset. */
export interface ExampleResetProfile {
  id: number
  name: string
  tier: ExampleTier
  /** When it was made, or null when the row does not say. */
  created_at: string | null
  transaction_count: number
}

/** What a reset of the example data would do, for the Danger Zone to say before it starts. */
export interface ExampleResetPreview {
  /** Every example profile there is (exampleProfiles.ts), in id order. */
  examples: ExampleResetProfile[]
  /**
   * The examples a reset of all of them deletes instead of filling again: a second example of a
   * tier, as two tabs seeding at once could make before 30 Oct 2026. The first of each tier stays.
   */
  duplicates: ExampleResetProfile[]
  /** Every other profile: the person's own, which no reset changes. */
  own: Array<{ id: number; name: string }>
  /** The examples a reset of all of them brings back: deleted ones, or renamed ones. */
  restores: string[]
  /** The examples that cannot come back, because one of the person's own profiles has the name. */
  blocked: string[]
}

/** The examples among `profiles`, each with its stored row. */
function exampleRowsOf(
  profiles: readonly ProfileRecord[]
): Array<ProfileRecord & { tier: ExampleTier }> {
  const tiers = new Map(exampleProfilesAmong(profiles).map((p) => [p.id, p.tier]))
  return profiles.filter((p) => tiers.has(p.id)).map((p) => ({ ...p, tier: tiers.get(p.id)! }))
}

/** The first example of each tier, by id: the one a reset of all of them keeps. */
function firstOfEachTier(
  examples: ReadonlyArray<{ id: number; tier: ExampleTier }>
): Map<ExampleTier, number> {
  const first = new Map<ExampleTier, number>()
  for (const profile of [...examples].sort((a, b) => a.id - b.id)) {
    if (!first.has(profile.tier)) first.set(profile.tier, profile.id)
  }
  return first
}

/** The missing tiers a reset of all of them brings back, and the ones a profile's name blocks. */
function missingTiers(
  profiles: readonly ProfileRecord[],
  present: ReadonlyMap<ExampleTier, number>
): { restores: ExampleTier[]; blocked: ExampleTier[] } {
  const restores: ExampleTier[] = []
  const blocked: ExampleTier[] = []
  for (const [index, tier] of EXAMPLE_TIERS.entries()) {
    if (present.has(tier)) continue
    if (clashingProfileName(profiles, EXAMPLE_TIER_NAMES[index]!) === null) restores.push(tier)
    else blocked.push(tier)
  }
  return { restores, blocked }
}

const nameOfTier = (tier: ExampleTier): string => EXAMPLE_TIER_NAMES[EXAMPLE_TIERS.indexOf(tier)]!

/**
 * The ids of this browser's example profiles, by exampleProfiles.ts's rule: the only profiles any
 * removal of the example data may delete.
 */
export async function exampleProfileIds(): Promise<number[]> {
  const db = await getDB()
  return exampleProfilesAmong((await db.getAll('profiles')) as ProfileRecord[]).map((p) => p.id)
}

export async function exampleResetPreview(): Promise<ExampleResetPreview> {
  const db = await getDB()
  const t = db.transaction(['profiles', 'transactions'], 'readonly')
  const profiles = (await t.objectStore('profiles').getAll()) as ProfileRecord[]
  const examples = exampleRowsOf(profiles)
  const listed: ExampleResetProfile[] = []
  for (const profile of examples) {
    listed.push({
      id: profile.id,
      name: profile.name,
      tier: profile.tier,
      created_at: typeof profile.created_at === 'string' ? profile.created_at : null,
      transaction_count: await t.objectStore('transactions').index('by_profile').count(profile.id),
    })
  }
  await t.done
  const exampleIds = new Set(examples.map((p) => p.id))
  const first = firstOfEachTier(examples)
  const kept = new Set(first.values())
  const { restores, blocked } = missingTiers(profiles, first)
  return {
    examples: listed,
    duplicates: listed.filter((p) => !kept.has(p.id)),
    own: profiles.filter((p) => !exampleIds.has(p.id)).map(({ id, name }) => ({ id, name })),
    restores: restores.map(nameOfTier),
    blocked: blocked.map(nameOfTier),
  }
}

/** The transfer group a transaction belongs to, or null. */
function transferGroupOf(row: Record<string, unknown>): string | null {
  return typeof row.transfer_group_id === 'string' && row.transfer_group_id !== ''
    ? row.transfer_group_id
    : null
}

/** What a reset did: the profiles it filled again, brought back and deleted. */
export interface ExampleResetOutcome {
  reset: number[]
  restored: number[]
  /** Second examples of a tier, deleted by a reset of all of them, with the one kept instead. */
  removed: Array<{ id: number; keptId: number }>
}

/**
 * How long a reset waits for one already running, in this tab or another, before it gives up. A
 * reset is one transaction of about 7,000 rows: a few seconds on a laptop (the Danger Zone E2E run
 * takes under ten), longer on a slow phone, so a minute leaves room for the slowest one there is
 * and still answers the person while they are looking at "Reseeding...".
 */
export const EXAMPLE_RESET_WAIT_MS = 60_000

/** Another reset, in this tab or another, did not finish within EXAMPLE_RESET_WAIT_MS. */
export class ExampleResetBusyError extends Error {
  constructor() {
    super(
      'Another tab is still resetting the example profiles. Wait for it to finish, or close that tab, then try again.'
    )
    this.name = 'ExampleResetBusyError'
  }
}

/** This tab let its database go for another tab (getDB's `blocking`) and cannot reset. */
export class ExampleResetReleasedError extends Error {
  constructor() {
    super(
      "Token Circles changed in another tab, so this tab can't reach its data. Reload this tab, then try again."
    )
    this.name = 'ExampleResetReleasedError'
  }
}

/** Rejects once this tab has let its database go; the reset races its waits against it. */
let released: Promise<never> | null = null
let markReleased: (() => void) | null = null

function whenReleased(): Promise<never> {
  if (!released) {
    released = new Promise<never>((_resolve, reject) => {
      markReleased = () => {
        reject(new ExampleResetReleasedError())
      }
    })
    released.catch(() => undefined)
    if (releasedFor) markReleased?.()
  }
  return released
}

/** One reset at a time, across the tabs where the browser has Web Locks, and in this tab. */
const EXAMPLE_RESET_LOCK = 'tc-example-reset'
let resetInThisTab: Promise<unknown> = Promise.resolve()

/**
 * Runs `run` once no other reset is running: after the ones queued in this tab, then holding the
 * Web Lock `tc-example-reset`. Both waits together end EXAMPLE_RESET_WAIT_MS after the call with
 * ExampleResetBusyError, and at once with ExampleResetReleasedError when this tab lets its database
 * go, so neither the reset nor the lock is held on a database this tab can no longer open.
 */
function underExampleResetLock<T>(run: () => Promise<T>): Promise<T> {
  const ahead = resetInThisTab
  const mine = (async (): Promise<T> => {
    const deadline = Date.now() + EXAMPLE_RESET_WAIT_MS
    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = (ms: number) =>
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new ExampleResetBusyError())
        }, ms)
      })
    try {
      await Promise.race([ahead, timedOut(EXAMPLE_RESET_WAIT_MS), whenReleased()])
    } finally {
      clearTimeout(timer)
    }
    const guarded = (): Promise<T> =>
      releasedFor ? Promise.reject(new ExampleResetReleasedError()) : run()
    const locks = (globalThis.navigator as { locks?: LockManager } | undefined)?.locks
    if (typeof locks?.request !== 'function') return guarded()
    const controller = new AbortController()
    let lostTheTab = false
    const giveUp = setTimeout(
      () => {
        controller.abort()
      },
      Math.max(0, deadline - Date.now())
    )
    whenReleased().catch(() => {
      lostTheTab = true
      controller.abort()
    })
    try {
      return (await locks.request(EXAMPLE_RESET_LOCK, { signal: controller.signal }, () => {
        clearTimeout(giveUp)
        return guarded()
      })) as T
    } catch (error) {
      if (controller.signal.aborted && (error as { name?: string } | null)?.name === 'AbortError') {
        throw lostTheTab ? new ExampleResetReleasedError() : new ExampleResetBusyError()
      }
      throw error
    } finally {
      clearTimeout(giveUp)
    }
  })()
  resetInThisTab = mine.catch(() => undefined)
  return mine
}

/**
 * Starts example profiles over with today's seed: `'all'` every example profile, and the examples
 * the person deleted come back; a profile id that one example profile only, which must be one
 * (NotAnExampleProfileError otherwise). Which profiles are examples is exampleProfiles.ts's rule.
 *
 * Every row of a profile it starts over goes, in every store, with its import choices, its settings
 * (exampleProfiles.ts lists the localStorage keys) and the rows a restored backup kept for it. The
 * profile row stays, with its id: the profile in use, the profiles in view and the people linked to
 * it on other profiles still name it, and reach the fresh copy. A reset of all of them deletes a
 * second example of a tier (ExampleResetPreview.duplicates), and what named it names the first.
 *
 * Every other profile keeps its rows as they are, with one change, the one a profile delete makes:
 * the person's half of a transfer with an example becomes an ordinary transaction, because a half
 * whose other half is gone shows on no screen. The halves another example has of a transfer with
 * one that starts over are made again with it (writeExampleTiers).
 *
 * All of it is one readwrite transaction over every store, with the fresh plans made first: a
 * failure or a closed tab leaves the old examples, never half of the new ones. Resets run one at a
 * time (Web Locks), and once one has committed the other open tabs are told (announceExamplesReset).
 * A tab that still shows the old examples can only write to example profiles, which keep their
 * ids, by row ids that are gone: the person's own profiles are out of its reach either way.
 */
export function resetExampleProfiles(target: 'all' | number): Promise<ExampleResetOutcome> {
  return underExampleResetLock(async () => {
    // A database this tab let go never opens again: say so rather than wait on it.
    const db = await Promise.race([getDB(), whenReleased()])
    const plans = planExampleProfiles(new Date())
    const t = db.transaction(exampleStores(db), 'readwrite')
    let outcome: ExampleResetOutcome
    try {
      outcome = await resetInTransaction(t, db as unknown as IDBPDatabase, target, plans)
      await t.done
    } catch (error) {
      await abortWriteTx(t)
      throw error
    }
    const touched = [...outcome.reset, ...outcome.removed.map((r) => r.id)]
    if (touched.length === 0 && outcome.restored.length === 0) return outcome
    forgetProfileLocalKeys(touched)
    followRemovedProfiles(outcome.removed)
    if (outcome.restored.length > 0) localStorage.setItem('finance_had_profiles', '1')
    announceExamplesReset()
    return outcome
  })
}

async function resetInTransaction(
  t: WriteTx,
  db: IDBPDatabase,
  target: 'all' | number,
  plans: readonly ExamplePlan[]
): Promise<ExampleResetOutcome> {
  const profileStore = t.objectStore('profiles')
  const profiles = (await profileStore.getAll()) as ProfileRecord[]
  const examples = exampleRowsOf(profiles)
  const first = firstOfEachTier(examples)

  let kept: Array<ProfileRecord & { tier: ExampleTier }>
  let extra: Array<ProfileRecord & { tier: ExampleTier }> = []
  if (target === 'all') {
    kept = examples.filter((p) => first.get(p.tier) === p.id)
    extra = examples.filter((p) => first.get(p.tier) !== p.id)
  } else {
    const chosen = examples.find((p) => p.id === target)
    if (!chosen) throw new NotAnExampleProfileError(target)
    kept = [chosen]
  }
  const restores = target === 'all' ? missingTiers(profiles, first).restores : []
  if (kept.length === 0 && extra.length === 0 && restores.length === 0) {
    return { reset: [], restored: [], removed: [] }
  }

  // The first reset marks the examples it found by the rule for browsers seeded before the mark,
  // so from now on the mark decides (exampleProfiles.ts).
  for (const profile of examples) {
    if (profile.example_tier !== profile.tier) {
      const { tier: _tier, ...row } = profile
      await profileStore.put({ ...row, example_tier: profile.tier })
    }
  }

  const keptIds = new Set(kept.map((p) => p.id))
  const goneIds = new Set([...keptIds, ...extra.map((p) => p.id)])
  const others = examples.filter((p) => !goneIds.has(p.id))
  const tierOf = new Map(examples.map((p) => [p.id, p.tier]))

  const rows = (await t.objectStore('transactions').getAll()) as Array<Record<string, unknown>>
  const membersOf = new Map<string, Array<Record<string, unknown>>>()
  for (const row of rows) {
    const group = transferGroupOf(row)
    if (group !== null) membersOf.set(group, [...(membersOf.get(group) ?? []), row])
  }

  // Which profile of each tier the fresh rows go to and pair with.
  const idsByTier = new Map<ExampleTier, number>()
  // The other examples' halves that go, to be written again with the fresh ones; and the rows that
  // lose their other half that way and stay as ordinary rows.
  let halves: Array<Record<string, unknown>> = []
  let unlinked: Array<Record<string, unknown>> = []
  if (target === 'all') {
    for (const [tier, id] of first) idsByTier.set(tier, id)
  } else {
    // A browser with two sets (two tabs seeding at once) pairs them by place: the second Example
    // Low Income with the second Example Mid Income, and with the first when there is no second.
    const reset = kept[0]!
    const copiesOf = (tier: ExampleTier) =>
      others.filter((p) => p.tier === tier).sort((a, b) => a.id - b.id)
    const place = [...examples]
      .filter((p) => p.tier === reset.tier)
      .sort((a, b) => a.id - b.id)
      .findIndex((p) => p.id === reset.id)
    for (const tier of EXAMPLE_TIERS) {
      if (tier === reset.tier) continue
      const copies = copiesOf(tier)
      if (copies.length > 0) idsByTier.set(tier, (copies[place] ?? copies[0]!).id)
    }
    idsByTier.set(reset.tier, reset.id)
    // Every half a partner holds of a transfer with any copy of the reset one's tier, or with none
    // left, goes: the partner ends with exactly the one set written with the fresh copy.
    const partners = new Set([...idsByTier.values()].filter((id) => id !== reset.id))
    const pairsWithResetTier = (row: Record<string, unknown>) =>
      (membersOf.get(transferGroupOf(row)!) ?? [])
        .filter((member) => member !== row)
        .every((member) => tierOf.get(member.profile_id as number) === reset.tier)
    halves = rows.filter(
      (row) =>
        partners.has(row.profile_id as number) &&
        transferGroupOf(row) !== null &&
        pairsWithResetTier(row)
    )
    const goneRows = new Set(halves)
    const goneGroups = new Set(halves.map((row) => transferGroupOf(row)!))
    unlinked = rows.filter(
      (row) =>
        !goneRows.has(row) &&
        goneGroups.has(transferGroupOf(row) ?? '') &&
        !keptIds.has(row.profile_id as number)
    )
  }

  const adapter = new IndexedDBAdapter()
  for (const row of unlinked) {
    await t
      .objectStore('transactions')
      .put({ ...row, transfer_group_id: null, transfer_role: null })
  }
  if (halves.length > 0) {
    await adapter.bulkDeleteTransactions(
      halves.map((row) => row.id as number),
      t
    )
  }
  if (extra.length > 0) {
    await adapter.clearProfileData(
      extra.map((p) => p.id),
      { deleteProfiles: true },
      { tx: t, db }
    )
  }
  await adapter.clearProfileData([...keptIds], { resetProfiles: true }, { tx: t, db })
  await dropBackupExtensionRows(t, goneIds)

  // The fresh copies count their rows from now (exampleEdits), and the missing examples come back.
  const now = new Date().toISOString()
  const fresh = new Set<ExampleTier>(kept.map((p) => p.tier))
  for (const profile of kept) {
    const { tier: _tier, ...row } = profile
    await profileStore.put({ ...row, created_at: now, example_tier: profile.tier })
  }
  const restored: number[] = []
  for (const tier of restores) {
    const id = (await profileStore.add({
      name: nameOfTier(tier),
      created_at: now,
      example_tier: tier,
    })) as number
    idsByTier.set(tier, id)
    fresh.add(tier)
    restored.push(id)
  }

  const stampOf = new Map<number, string>()
  for (const profile of others) {
    if (typeof profile.created_at === 'string') stampOf.set(profile.id, profile.created_at)
  }
  await writeExampleTiers(t, plans, idsByTier, fresh, stampOf)
  return {
    reset: [...keptIds],
    restored,
    removed: extra.map((p) => ({ id: p.id, keptId: first.get(p.tier)! })),
  }
}

/**
 * Points what named a deleted second example at the first one of its tier, as profilesDelete moves
 * the profile in use and the profiles in view off a profile it deletes.
 */
function followRemovedProfiles(removed: ReadonlyArray<{ id: number; keptId: number }>): void {
  if (removed.length === 0) return
  followProfileIds(new Map(removed.map((r) => [r.id, r.keptId])))
}

/** Drops the rows a restored backup kept for the profiles `ids` (backup.ts, its extensions). */
async function dropBackupExtensionRows(t: WriteTx, ids: ReadonlySet<number>): Promise<void> {
  if (ids.size === 0) return
  const settings = t.objectStore('settings')
  const stored = (await settings.get(BACKUP_EXTENSION_SETTINGS_KEY)) as
    { value?: unknown } | undefined
  if (!stored) return
  const extensions = readBackupExtensions(stored.value)
  const keep = (list: Record<string, unknown>[]) =>
    list.filter((row) => !ids.has(Number(row.profile_id)))
  await settings.put({
    key: BACKUP_EXTENSION_SETTINGS_KEY,
    value: {
      ...(stored.value && typeof stored.value === 'object' ? stored.value : {}),
      budgetsZeroBased: keep(extensions.budgetsZeroBased),
      emergencyFundConfig: keep(extensions.emergencyFundConfig),
      settingsRows: keep(extensions.settingsRows),
    },
  })
}

let exampleGroupSeq = 0

/** A new transfer group id, as the local router makes one for a cross-profile transfer. */
function newTransferGroupId(): string {
  const webCrypto = globalThis.crypto
  if (typeof webCrypto?.randomUUID === 'function') return webCrypto.randomUUID()
  exampleGroupSeq += 1
  return `xfer-${Date.now()}-${exampleGroupSeq}`
}

/** What the examples count in, their figures as they are: this browser's currency, once it has one. */
async function examplesCurrency(t: WriteTx): Promise<string> {
  const chosen = (await t.objectStore('settings').get('currency')) as
    { value?: unknown } | undefined
  return readCurrencyCode(chosen?.value) ?? UNCHOSEN_CURRENCY
}

/** What one example profile's transaction rows are written with. */
interface ExampleRowContext {
  profileId: number
  currency: string
  seededAt: string
  thisMonth: string
  catOf: (name: string | null) => number | null
  accountId: ReadonlyMap<AccountKey, number>
  personId: ReadonlyMap<string, number>
  groupId: (key: string) => string
  /** Whether a household transfer's other example is there to hold the other half. */
  paired: (row: PlannedTransaction) => boolean
}

/** One planned transaction as the seed stores it. */
function exampleTransactionRecord(
  row: PlannedTransaction,
  context: ExampleRowContext
): Record<string, unknown> {
  const { profileId, currency, seededAt, thisMonth, catOf, accountId, personId, groupId } = context
  // Written on its day, and never later than the seed itself: a row of today, at midnight UTC,
  // can be hours ahead of the seed east of Greenwich, and would read as edited (exampleEdits).
  const onItsDay = `${row.date}T00:00:00.000Z`
  const stamp = onItsDay < seededAt ? onItsDay : seededAt
  const household = row.household && context.paired(row) ? row.household : null
  return {
    description: row.description,
    amount: row.amount,
    type: row.type,
    category_id: catOf(row.category),
    date: row.date,
    currency,
    profile_id: profileId,
    reconciled: row.date < thisMonth ? 1 : 0,
    notes: row.notes,
    account_id: row.account === null ? null : (accountId.get(row.account) ?? null),
    ...(row.transferAccount
      ? { transfer_account_id: accountId.get(row.transferAccount) ?? null }
      : {}),
    ...(row.person ? { person_id: personId.get(row.person), loan_role: row.loanRole } : {}),
    ...(row.forgivesPerson
      ? { forgives_person_id: personId.get(row.forgivesPerson), transfer_account_id: null }
      : {}),
    ...(household
      ? {
          transfer_group_id: groupId(household.group),
          transfer_role: household.role,
          reconciled: false,
        }
      : {}),
    beneficiary: row.beneficiary,
    payor: row.payor,
    amount_local: household ? row.amount : null,
    exchange_rate: 1,
    created_at: stamp,
    updated_at: stamp,
  }
}

/**
 * Writes the planned transfer halves `rows` onto the example profile `profileId`, which keeps its
 * other rows, inside the caller's transaction: its categories and accounts are found by the plan's
 * names, the account balances move as a written transaction moves them, and the rows are stamped
 * `stamp` (the profile's own seed time) when there is one.
 */
async function writeExampleTransfers(
  t: WriteTx,
  profileId: number,
  plan: ExamplePlan,
  rows: readonly PlannedTransaction[],
  groupId: (key: string) => string,
  stamp: string | undefined
): Promise<void> {
  const categories = (await t
    .objectStore('categories')
    .index('by_profile')
    .getAll(profileId)) as Array<Record<string, unknown>>
  const categoryId = new Map(categories.map((c) => [String(c.name), c.id as number]))
  const accounts = (await t.objectStore('accounts').index('by_profile').getAll(profileId)) as Array<
    Record<string, unknown>
  >
  const accountOfName = new Map(accounts.map((a) => [String(a.name), a.id as number]))
  const accountId = new Map<AccountKey, number>()
  for (const account of plan.accounts) {
    const id = accountOfName.get(account.name)
    if (id !== undefined) accountId.set(account.key, id)
  }
  const context: ExampleRowContext = {
    profileId,
    currency: await examplesCurrency(t),
    seededAt: new Date().toISOString(),
    thisMonth: localDay(new Date()).slice(0, 7),
    catOf: (name) => (name === null ? null : (categoryId.get(name) ?? null)),
    accountId,
    personId: new Map(),
    groupId,
    paired: () => true,
  }
  const deltas: Array<{ accountId: number; delta: number; date: string }> = []
  for (const row of rows) {
    const record = {
      ...exampleTransactionRecord(row, context),
      ...(stamp ? { created_at: stamp, updated_at: stamp } : {}),
    }
    const id = (await t.objectStore('transactions').add(record)) as number
    deltas.push(...datedBalanceDeltas({ ...(record as unknown as Transaction), id }))
  }
  await new IndexedDBAdapter()['_applyDeltasInTx'](t, deltas, profileId)
}

/**
 * Write one example profile's plan (exampleSeed.ts) onto the profile `profileId`, inside the
 * caller's transaction: its categories and accounts first, for their ids, then every other row.
 * Every key the API contract requires is written out: IndexedDB has no column defaults, so a key
 * left off is absent on the row and fails ApiClient's validation on every read.
 */
async function writeExamplePlan(
  t: WriteTx,
  profileId: number,
  plan: ExamplePlan,
  profileOfTier: ReadonlyMap<string, number>,
  groupId: (key: string) => string,
  paired: (row: PlannedTransaction) => boolean = () => true
): Promise<void> {
  const seededAt = new Date().toISOString()
  const thisMonth = localDay(new Date()).slice(0, 7)
  const currency = await examplesCurrency(t)

  const head = t
  const catStore = head.objectStore('categories')
  if ((await catStore.index('by_profile').getAll(profileId)).length === 0) {
    await addDefaultCategories(catStore, profileId)
  }
  // The loan categories People rows and household transfers are filed in, as
  // ensureLoanCategoryLocal makes them: kept out of the totals.
  if (plan.transactions.some((r) => r.person || r.household)) {
    for (const type of ['expense', 'income'] as const) {
      await catStore.add({
        name: LOAN_CATEGORIES[type],
        ...loanCategoryDefaults(type),
        type,
        parent_id: null,
        tax_deductible: false,
        exclude_from_totals: true,
        holds_loans: true,
        kind: null,
        essential: null,
        profile_id: profileId,
        created_at: seededAt,
      })
    }
  }
  const categories = await catStore.index('by_profile').getAll(profileId)
  const categoryId = new Map<string, number>()
  for (const c of categories) {
    categoryId.set(String(c.name), c.id as number)
    const picked = EXAMPLE_CATEGORY_COLORS[String(c.name)]
    if (picked) await catStore.put({ ...c, color: picked })
  }
  const accountId = new Map<AccountKey, number>()
  for (const account of plan.accounts) {
    const { key, ...row } = account
    accountId.set(
      key,
      (await head
        .objectStore('accounts')
        .add({ ...row, currency, profile_id: profileId })) as number
    )
  }
  const personId = new Map<string, number>()
  for (const person of plan.people) {
    personId.set(
      person.key,
      (await head.objectStore(PEOPLE_STORE).add({
        profile_id: profileId,
        name: person.name,
        name_key: personNameKey(person.name),
        note: person.note,
        linked_profile_id: person.linkedTier
          ? (profileOfTier.get(person.linkedTier) ?? null)
          : null,
        created_at: seededAt,
        updated_at: seededAt,
      })) as number
    )
  }

  const catOf = (name: string | null): number | null =>
    name === null ? null : (categoryId.get(name) ?? null)
  const writes: Promise<unknown>[] = []
  // Each write is awaited below, all together. Watched from the start: when the transaction aborts
  // part-way, the ones still queued reject, and none of them may go unhandled.
  const write = (request: Promise<unknown>) => {
    request.catch(() => undefined)
    writes.push(request)
  }
  const txStore = t.objectStore('transactions')
  const context: ExampleRowContext = {
    profileId,
    currency,
    seededAt,
    thisMonth,
    catOf,
    accountId,
    personId,
    groupId,
    paired,
  }
  const installments: Array<{ row: PlannedTransaction; id: Promise<IDBValidKey> }> = []
  for (const row of plan.transactions) {
    const id = txStore.add(exampleTransactionRecord(row, context))
    write(id)
    if (row.installment) installments.push({ row, id })
  }
  for (const { account, ...anchor } of plan.anchors) {
    write(
      t.objectStore(ANCHORS_STORE).add({
        ...anchor,
        profile_id: profileId,
        account_id: accountId.get(account),
        currency,
        holds: null,
        created_at: seededAt,
        updated_at: seededAt,
      })
    )
  }
  // An example's loans count in net worth from the start (migration 0075): a visitor on example
  // data has nothing to decide.
  const loanId = new Map<string, number>()
  for (const { property, ...loan } of plan.loans) {
    loanId.set(
      loan.name,
      (await t.objectStore('loans').add({
        ...loan,
        in_net_worth: 1,
        // The home or the flat it paid for: they count together.
        property_account_id: property ? (accountId.get(property) ?? null) : null,
        profile_id: profileId,
        created_at: seededAt,
      })) as number
    )
  }
  // Each installment is linked to its loan, as Month by month links what it finds. From the first
  // due date of the loan's bill on, they are the bill's: a charge pays a loan or a bill, never both.
  const billFrom = new Map(plan.bills.map((bill) => [bill.loan, bill.due_date]))
  for (const { row, id } of installments) {
    const { loan, due } = row.installment!
    if (due >= (billFrom.get(loan) ?? '9999-12-31')) continue
    write(
      t.objectStore(LOAN_PAYMENTS_STORE).add({
        profile_id: profileId,
        loan_id: loanId.get(loan),
        transaction_id: await id,
        due_date: due,
        role: 'installment',
        amount: row.amount,
        found_by: 'matcher',
        run_id: `example-${String(loanId.get(loan))}`,
        created_at: seededAt,
      })
    )
  }
  for (const bill of plan.bills) {
    write(
      t.objectStore('bills').add({
        name: bill.name,
        amount: bill.amount,
        due_date: bill.due_date,
        category_id: catOf(bill.category),
        recurring: 1,
        frequency: bill.frequency,
        notes: bill.notes,
        is_active: 1,
        last_paid_date: bill.last_paid_date,
        next_due_date: null,
        profile_id: profileId,
        type: bill.type,
        ...(bill.loan ? { loan_id: loanId.get(bill.loan) } : {}),
        created_at: seededAt,
      })
    )
  }
  for (const budget of plan.budgets) {
    const category = catOf(budget.category)
    if (category === null) continue
    write(
      t.objectStore('budgets').add({
        category_id: category,
        amount: budget.amount,
        period: 'monthly',
        start_date: budget.start_date,
        end_date: null,
        rollover_enabled: 0,
        rollover_amount: 0,
        profile_id: profileId,
        created_at: seededAt,
      })
    )
  }
  for (const goal of plan.goals) {
    write(t.objectStore('goals').add({ ...goal, profile_id: profileId, created_at: seededAt }))
  }
  for (const holding of plan.holdings) {
    write(t.objectStore('portfolioHoldings').add({ ...holding, profile_id: profileId }))
  }
  for (const { pattern, category } of plan.learned) {
    const category_id = catOf(category)
    if (category_id === null) continue
    write(
      t.objectStore('categoryMappings').add({
        profile_id: profileId,
        pattern,
        category_id,
        confidence: 0.9,
        use_count: 1,
        created_at: seededAt,
      })
    )
  }
  write(
    t.objectStore('settings').put({
      key: emergencyFundConfigKey(profileId),
      value: JSON.stringify({ monthly_expenses: plan.monthlyExpenses, profile_id: profileId }),
    })
  )
  // The Retirement page's plan, stored as the page saves it (handlers/calculators.ts).
  write(
    t.objectStore('settings').put({
      key: `retirement_settings:${profileId}`,
      value: { ...plan.retirement },
    })
  )
  await Promise.all(writes)
}
