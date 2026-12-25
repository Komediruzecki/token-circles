// Transfers to check and linked transfers in local-first (the v15 store, shared/transferReviews.ts),
// as the Worker serves them (worker/src/transfer-reviews.ts): the open review items, a decision on
// one item or a whole section, unlinking a transfer, and taking an import's links apart before it
// is undone. Rules, accounts and categories are read before each write transaction opens, so the
// transaction only reads and writes its own stores.
import {
  importOptionsWithRules,
  resolveEffectiveRules,
} from '../../../../../shared/bankImport/rulesSpec'
import { SUB_ACCOUNT_CATEGORY } from '../../../../../shared/bankImport/subAccounts'
import { CHECKED_PERIOD_KIND, CHECKED_PERIOD_MESSAGES } from '../../../../../shared/checkedPeriod'
import { filedColumns, NOT_FILED } from '../../../../../shared/filedBy'
import { kindForName } from '../../../../../shared/guidance/kinds'
import { planImport } from '../../../../../shared/importPlan'
import { isJoined, joinPairKey } from '../../../../../shared/joinedLines'
import { ROW_GUARD_MESSAGES, rowAsRead, stillAsRead } from '../../../../../shared/rowGuard'
import {
  effectiveLinkSettings,
  readTransferDecision,
  readTransferScanRequest,
  readTransferSectionDecision,
  TRANSFER_REVIEW_MESSAGES,
} from '../../../../../shared/transferLinks'
import {
  categoryBeforeLink,
  decisionTargets,
  emptyDecisionResult,
  heldRowsOfDecidedPair,
  heldRowWaitingItem,
  planReviewLink,
  planStoredTransferScan,
  planUnlink,
  rebuiltRow,
  rebuiltRowCategory,
  suggestedReviews,
  transferReviewList,
  unlinkHeldRows,
} from '../../../../../shared/transferReviews'
import { localToday } from '../../../utils/period'
import { getLocalCurrency } from '../../api'
import { ensureBaseCurrency } from '../baseCurrency'
import {
  dropPaymentsOfDeleted,
  getDB,
  keepKeysOfDeleted,
  keepSourcesOfDeleted,
  KEY_TOMBSTONES_STORE,
  PAYMENT_STORES,
  paymentStoresOf,
  PEOPLE_STORE,
  REVIEWS_STORE,
  settleReviewsOfDeleted,
  SOURCES_STORE,
} from '../idb'
import { adapter, idParam, json, writeProfileIdFromHeaders } from './helpers'
import { CATEGORY_PALETTE } from './importFlow'
import { localBankImportRules } from './importRules'
import type { TransferRuleSet } from '../../../../../shared/bankImport/types'
import type { FiledMark } from '../../../../../shared/filedBy'
import type { PlannedRow } from '../../../../../shared/importPlan'
import type { RowAsRead } from '../../../../../shared/rowGuard'
import type { LinkSettings, TransferDecision } from '../../../../../shared/transferLinks'
import type {
  HeldRow,
  PlanRefusal,
  ReviewLinkPlan,
  ReviewSource,
  ReviewTransaction,
  StoredCandidateCategory,
  StoredCandidatePerson,
  StoredCandidateReview,
  StoredCandidateSource,
  TransferDecisionResult,
  TransferReviewRow,
  TransferScanResult,
  UnlinkHeldRows,
  UnlinkPlan,
  UnlinkResult,
} from '../../../../../shared/transferReviews'

type Row = Record<string, any>

const idOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null

/** A stored transaction as a decision reads it. */
function asTransaction(row: Row): ReviewTransaction {
  return {
    id: row.id,
    date: String(row.date ?? ''),
    description: row.description ?? null,
    amount: Number(row.amount) || 0,
    currency: row.currency ?? null,
    type: String(row.type ?? ''),
    account_id: idOrNull(row.account_id),
    transfer_account_id: idOrNull(row.transfer_account_id),
    category_id: idOrNull(row.category_id),
    notes: row.notes ?? null,
    transfer_date: row.transfer_date ?? null,
    import_id: row.import_id ?? null,
    reconciled: row.reconciled ?? 0,
    reconciled_at: row.reconciled_at ?? null,
    transfer_reconciled: row.transfer_reconciled ?? 0,
    transfer_reconciled_at: row.transfer_reconciled_at ?? null,
    filed_by: row.filed_by ?? null,
    filed_category_id: idOrNull(row.filed_category_id),
    filed_at: row.filed_at ?? null,
  }
}

/** The rows `ids` names, as a decision reads them; `asRead` gets what a write's guard checks. */
async function transactionsById(
  pid: number,
  ids: Iterable<number | null>,
  asRead?: Map<number, RowAsRead>
): Promise<Map<number, ReviewTransaction>> {
  const db = await getDB()
  const out = new Map<number, ReviewTransaction>()
  for (const id of new Set([...ids].filter((id): id is number => id !== null))) {
    const row = (await db.get('transactions', id)) as Row | undefined
    if (row && row.profile_id === pid) {
      out.set(id, asTransaction(row))
      asRead?.set(id, rowAsRead(row as Row & { id: number }))
    }
  }
  return out
}

async function accountNames(pid: number): Promise<(id: number | null) => string | null> {
  const accounts = (await (await getDB()).getAllFromIndex('accounts', 'by_profile', pid)) as Row[]
  const names = new Map(accounts.map((a) => [a.id as number, String(a.name ?? '')]))
  return (id) => (id === null ? null : (names.get(id) ?? null))
}

async function openReviews(pid: number, kind?: string): Promise<TransferReviewRow[]> {
  const rows = (await (
    await getDB()
  ).getAllFromIndex(REVIEWS_STORE, 'by_profile', pid)) as TransferReviewRow[]
  return rows.filter((row) => row.status === 'open' && (kind === undefined || row.kind === kind))
}

/**
 * The held sub-account rows the pairs in `reviews` let go of when kept apart or dismissed, as the
 * Worker reads them (worker/src/transfer-reviews.ts heldRowsWaitAgain), and the link settings
 * their waiting items' reason reads.
 */
async function heldRowsWaitAgain(
  pid: number,
  reviews: readonly TransferReviewRow[]
): Promise<{ rows: Array<HeldRow & { transactionId: number }>; settings: LinkSettings }> {
  const pairs = reviews.filter((review) => review.status === 'open' && review.kind !== 'waiting')
  if (pairs.length === 0) return { rows: [], settings: effectiveLinkSettings({}) }
  const transactions = await transactionsById(
    pid,
    pairs.flatMap((review) => [review.first_transaction_id, review.second_transaction_id])
  )
  const env = await rereadEnv(pid)
  const names = new Map(env.categories.map((c) => [c.id, c.name]))
  return {
    rows: pairs.flatMap((review) =>
      heldRowsOfDecidedPair(review, transactions, (id) =>
        id === null ? '' : (names.get(id) ?? '')
      )
    ),
    settings: effectiveLinkSettings(env.options.handling),
  }
}

// ── GET /transfer-reviews ──
export async function transferReviewsList(headers?: HeadersInit): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const open = await openReviews(pid)
  const transactions = await transactionsById(
    pid,
    open.flatMap((r) => [r.first_transaction_id, r.second_transaction_id])
  )
  return json(transferReviewList(open, transactions, await accountNames(pid)))
}

/**
 * Decide the items `targets` names, as the Worker does (worker/src/transfer-reviews.ts decide):
 * the first target is the one asked about, and a refusal for it refuses the decision; one for
 * another target is reported as skipped.
 */
async function decide(
  pid: number,
  targets: Array<{ review: TransferReviewRow; to: number | null }>,
  action: TransferDecision['action'],
  dryRun: boolean,
  strictFirst: boolean
): Promise<Response> {
  const result: TransferDecisionResult = emptyDecisionResult(dryRun)
  const db = await getDB()
  const now = new Date().toISOString()
  if (action !== 'link') {
    const ids = targets.map((t) => t.review.id)
    if (!dryRun && ids.length > 0) {
      const waitAgain = await heldRowsWaitAgain(
        pid,
        targets.map((t) => t.review)
      )
      const tx = db.transaction(REVIEWS_STORE, 'readwrite')
      for (const id of ids) {
        const row = (await tx.store.get(id)) as Row | undefined
        if (!row || row.profile_id !== pid || row.status !== 'open') continue
        await tx.store.put({
          ...row,
          status: action === 'keep_apart' ? 'kept_apart' : 'dismissed',
          decided_at: now,
        })
      }
      // The held sub-account rows the pairs let go of wait again, in the same transaction.
      for (const held of waitAgain.rows) {
        await addWaiting(tx.store, pid, held, held.transactionId, waitAgain.settings, now)
      }
      await tx.done
    }
    if (action === 'keep_apart') result.kept_apart = ids
    else result.dismissed = ids
    return json(result)
  }
  const name = await accountNames(pid)
  const asRead = new Map<number, RowAsRead>()
  const transactions = await transactionsById(
    pid,
    targets.flatMap((t) => [t.review.first_transaction_id, t.review.second_transaction_id]),
    asRead
  )
  const plans: ReviewLinkPlan[] = []
  const used = new Set<number>()
  for (const [i, target] of targets.entries()) {
    const { review } = target
    const plan = planReviewLink({
      review,
      first:
        review.first_transaction_id === null
          ? undefined
          : transactions.get(review.first_transaction_id),
      second:
        review.second_transaction_id === null
          ? undefined
          : transactions.get(review.second_transaction_id),
      to: target.to,
      accountName: name,
    })
    if ('error' in plan) {
      if (i === 0 && strictFirst) return json({ error: plan.error }, plan.status)
      result.skipped.push({ review_id: review.id, error: plan.error })
      continue
    }
    if (used.has(plan.keptId) || used.has(plan.otherId)) {
      result.skipped.push({
        review_id: review.id,
        error: TRANSFER_REVIEW_MESSAGES.rowsGone({ id: review.id }),
      })
      continue
    }
    used.add(plan.keptId)
    used.add(plan.otherId)
    plans.push(plan)
    result.linked.push({
      review_id: review.id,
      transaction_id: plan.keptId,
      removed_transaction_id: plan.otherId,
    })
  }
  if (!dryRun && plans.length > 0) {
    // Every link in one transaction: the kept row becomes the transfer, the other row's sources
    // and tags move onto it, the item is stored as linked, the other open items naming either
    // row close, and the other row is deleted.
    const tx = db.transaction(
      ['transactions', SOURCES_STORE, REVIEWS_STORE, KEY_TOMBSTONES_STORE, ...PAYMENT_STORES],
      'readwrite'
    )
    const txStore = tx.objectStore('transactions')
    const sourceStore = tx.objectStore(SOURCES_STORE)
    const reviewStore = tx.objectStore(REVIEWS_STORE)
    for (const [i, plan] of plans.entries()) {
      const kept = (await txStore.get(plan.keptId)) as Row | undefined
      const other = (await txStore.get(plan.otherId)) as Row | undefined
      // Both rows read again inside the write, as the Worker's statements check them
      // (shared/rowGuard.ts): another device may have changed one since the plan read it.
      const unchanged =
        stillAsRead(asRead.get(plan.keptId)!, kept as Row & { id: number }) &&
        stillAsRead(asRead.get(plan.otherId)!, other as Row & { id: number })
      if (!kept || !other || !unchanged) {
        if (i === 0 && strictFirst && plan.reviewId === targets[0]?.review.id) {
          tx.abort()
          await tx.done.catch(() => undefined)
          return json({ error: ROW_GUARD_MESSAGES.changed }, 409)
        }
        result.linked = result.linked.filter((link) => link.review_id !== plan.reviewId)
        result.skipped.push({ review_id: plan.reviewId, error: ROW_GUARD_MESSAGES.changed })
        continue
      }
      const tags = [
        ...new Set([
          ...(Array.isArray(kept.tag_ids) ? kept.tag_ids : []),
          ...(Array.isArray(other.tag_ids) ? other.tag_ids : []),
        ]),
      ]
      await txStore.put({
        ...kept,
        ...plan.kept,
        ...NOT_FILED,
        person_id: null,
        loan_role: null,
        tag_ids: tags,
        updated_at: now,
      })
      for (const source of (await sourceStore
        .index('by_transaction')
        .getAll(plan.otherId)) as Row[]) {
        if (source.status !== 'active') continue
        await sourceStore.put({ ...source, transaction_id: plan.keptId, updated_at: now })
      }
      const record = (await reviewStore.get(plan.reviewId)) as Row | undefined
      if (record) await reviewStore.put({ ...record, ...plan.record, decided_at: now })
      for (const id of [plan.keptId, plan.otherId]) {
        for (const index of ['by_first', 'by_second'] as const) {
          for (const row of (await reviewStore.index(index).getAll(id)) as Row[]) {
            if (row.status === 'open' && row.id !== plan.reviewId) await reviewStore.delete(row.id)
          }
        }
      }
      await txStore.delete(plan.otherId)
      // Linked into the kept row, the other row is gone, and its key with it (migration 0064).
      await keepKeysOfDeleted(tx, [other])
      await keepSourcesOfDeleted(sourceStore, [plan.otherId])
      await settleReviewsOfDeleted(reviewStore, [plan.otherId])
      await dropPaymentsOfDeleted(paymentStoresOf(tx), [plan.otherId])
    }
    await tx.done
    await adapter.recomputeBalances(pid)
  }
  return json(result)
}

// ── POST /transfer-reviews/:id/decide ──
export async function transferReviewsDecide(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const id = idParam(params)
  if (!Number.isSafeInteger(id) || id <= 0) {
    return json({ error: 'Send the id of a transfer to check.' }, 400)
  }
  const decision = readTransferDecision(body)
  if ('error' in decision) return json({ error: decision.error }, 400)
  const review = (await (await getDB()).get(REVIEWS_STORE, id)) as TransferReviewRow | undefined
  if (!review || review.profile_id !== pid) {
    return json({ error: TRANSFER_REVIEW_MESSAGES.notFound({ id }) }, 404)
  }
  // A row waiting at a balance check is decided with Import anyway or Skip (handlers/checkedPeriod).
  if (review.kind === CHECKED_PERIOD_KIND) {
    return json({ error: CHECKED_PERIOD_MESSAGES.decideHere }, 409)
  }
  if (review.status !== 'open')
    return json({ error: TRANSFER_REVIEW_MESSAGES.notOpen({ id }) }, 409)
  const open = decision.sameRoute ? await openReviews(pid, review.kind) : [review]
  return decide(
    pid,
    decisionTargets(open, review, decision),
    decision.action,
    decision.dryRun,
    true
  )
}

// ── POST /transfer-reviews/decide-all ──
export async function transferReviewsDecideAll(
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const request = readTransferSectionDecision(body)
  if ('error' in request) return json({ error: request.error }, 400)
  const open = await openReviews(pid, request.kind)
  const chosen =
    request.action !== 'link'
      ? open
      : request.kind === 'pair'
        ? suggestedReviews(open)
        : open.filter((review) => review.proposed_to_account_id !== null)
  return decide(
    pid,
    chosen.map((review) => ({ review, to: null })),
    request.action,
    request.dryRun,
    false
  )
}

// ── POST /transfer-reviews/scan ──
export async function transferReviewsScan(body: unknown, headers?: HeadersInit): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const request = readTransferScanRequest(body)
  const db = await getDB()
  const rawTxns = ((await db.getAllFromIndex('transactions', 'by_profile', pid)) as Row[]).filter(
    (t) => typeof t.id === 'number'
  )
  const asRead = new Map<number, RowAsRead>(
    rawTxns.map((t) => [t.id as number, rowAsRead(t as Row & { id: number })])
  )
  const sources = (
    (await db.getAllFromIndex(SOURCES_STORE, 'by_profile', pid)) as StoredCandidateSource[]
  ).filter((s) => s.status === 'active' && typeof s.transaction_id === 'number')
  const categories = (
    (await db.getAllFromIndex('categories', 'by_profile', pid)) as Row[]
  ).map<StoredCandidateCategory>((c) => ({
    id: c.id as number,
    name: String(c.name ?? ''),
    exclude_from_totals: c.exclude_from_totals,
    holds_loans: c.holds_loans,
  }))
  const people = (
    (await db.getAllFromIndex(PEOPLE_STORE, 'by_profile', pid)) as Row[]
  ).map<StoredCandidatePerson>((p) => ({
    id: p.id as number,
    name: String(p.name ?? ''),
    name_key: typeof p.name_key === 'string' ? p.name_key : undefined,
  }))
  const reviews = (await db.getAllFromIndex(
    REVIEWS_STORE,
    'by_profile',
    pid
  )) as StoredCandidateReview[]
  const name = await accountNames(pid)
  const spec = await localBankImportRules(pid)
  const options = importOptionsWithRules(spec, {})
  const settings = effectiveLinkSettings(options.handling)
  const transferRules = resolveEffectiveRules(spec).transferRules
  const defaultCurrency = await ensureBaseCurrency(undefined, false)

  const plan = planStoredTransferScan({
    transactions: rawTxns.map((t) => ({
      ...asTransaction(t),
      transfer_group_id: typeof t.transfer_group_id === 'string' ? t.transfer_group_id : null,
      person_id: idOrNull(t.person_id),
    })),
    sources,
    categories,
    people,
    reviews,
    settings,
    transferRules,
    defaultCurrency,
    accountName: name,
    link: request.link,
  })

  if (request.dryRun) {
    return json({
      dry_run: true,
      linked: plan.links.length,
      opened: plan.reviews.length,
      skipped: 0,
      items_preview: plan.preview,
    } satisfies TransferScanResult)
  }

  const now = new Date().toISOString()
  let linked = 0
  let opened = 0
  let skipped = 0

  if (plan.links.length > 0 || plan.reviews.length > 0) {
    const tx = db.transaction(
      ['transactions', SOURCES_STORE, REVIEWS_STORE, KEY_TOMBSTONES_STORE, ...PAYMENT_STORES],
      'readwrite'
    )
    const txStore = tx.objectStore('transactions')
    const sourceStore = tx.objectStore(SOURCES_STORE)
    const reviewStore = tx.objectStore(REVIEWS_STORE)

    for (const link of plan.links) {
      const kept = (await txStore.get(link.keptId)) as Row | undefined
      const other = (await txStore.get(link.otherId)) as Row | undefined
      const existingLink = (await reviewStore.index('by_pair').get([pid, link.pairKey])) as
        Row | undefined
      const unchanged =
        stillAsRead(asRead.get(link.keptId)!, kept as (Row & { id: number }) | undefined) &&
        stillAsRead(asRead.get(link.otherId)!, other as (Row & { id: number }) | undefined)
      if (!kept || !other || !unchanged || existingLink) {
        if (linked === 0) {
          tx.abort()
          await tx.done.catch(() => undefined)
          return json({ error: ROW_GUARD_MESSAGES.changed }, 409)
        }
        skipped += 1
        continue
      }
      const tags = [
        ...new Set([
          ...(Array.isArray(kept.tag_ids) ? kept.tag_ids : []),
          ...(Array.isArray(other.tag_ids) ? other.tag_ids : []),
        ]),
      ]
      await txStore.put({
        ...kept,
        ...link.kept,
        ...NOT_FILED,
        person_id: null,
        loan_role: null,
        tag_ids: tags,
        updated_at: now,
      })
      for (const source of (await sourceStore
        .index('by_transaction')
        .getAll(link.otherId)) as Row[]) {
        if (source.status !== 'active') continue
        await sourceStore.put({ ...source, transaction_id: link.keptId, updated_at: now })
      }
      await reviewStore.add({
        profile_id: pid,
        ...link.record,
        created_at: now,
        decided_at: now,
      })
      for (const id of [link.keptId, link.otherId]) {
        for (const index of ['by_first', 'by_second'] as const) {
          for (const row of (await reviewStore.index(index).getAll(id)) as Row[]) {
            if (row.status === 'open' && row.pair_key !== link.pairKey) {
              await reviewStore.delete(row.id)
            }
          }
        }
      }
      await txStore.delete(link.otherId)
      await keepKeysOfDeleted(tx, [other])
      await keepSourcesOfDeleted(sourceStore, [link.otherId])
      await settleReviewsOfDeleted(reviewStore, [link.otherId])
      await dropPaymentsOfDeleted(paymentStoresOf(tx), [link.otherId])
      linked += 1
    }

    for (const review of plan.reviews) {
      const first = (await txStore.get(review.first_transaction_id)) as Row | undefined
      const second = (await txStore.get(review.second_transaction_id)) as Row | undefined
      const unchanged =
        stillAsRead(
          asRead.get(review.first_transaction_id)!,
          first as (Row & { id: number }) | undefined
        ) &&
        stillAsRead(
          asRead.get(review.second_transaction_id)!,
          second as (Row & { id: number }) | undefined
        )
      if (!first || !second || !unchanged) {
        skipped += 1
        continue
      }
      const existing = (await reviewStore.index('by_pair').get([pid, review.pair_key])) as
        Row | undefined
      if (!existing) {
        await reviewStore.add({
          profile_id: pid,
          status: 'open',
          ...review,
          created_at: now,
          decided_at: null,
        })
        opened += 1
      } else if (existing.status === 'dismissed') {
        await reviewStore.put({
          ...existing,
          ...review,
          status: 'open',
          decided_at: null,
        })
        opened += 1
      } else {
        skipped += 1
      }
    }

    await tx.done
    if (linked > 0) await adapter.recomputeBalances(pid)
  }

  return json({
    dry_run: false,
    linked,
    opened,
    skipped,
    items_preview: plan.preview,
  } satisfies TransferScanResult)
}

// ---- Unlinking --------------------------------------------------------------------------------

/** What the second row is read again with: the profile's accounts, categories and rules. */
export interface RereadEnv {
  accounts: Array<{ id: number; name: string; bank_name: unknown }>
  categories: Array<{ id: number; name: string; type: string | null }>
  options: ReturnType<typeof importOptionsWithRules>
  transferRules: TransferRuleSet
}

export async function rereadEnv(pid: number): Promise<RereadEnv> {
  const db = await getDB()
  const accounts = ((await db.getAllFromIndex('accounts', 'by_profile', pid)) as Row[])
    .filter((a) => typeof a.id === 'number')
    .map((a) => ({ id: a.id as number, name: String(a.name ?? ''), bank_name: a.bank_name }))
  const categories = ((await db.getAllFromIndex('categories', 'by_profile', pid)) as Row[]).map(
    (c) => ({
      id: c.id as number,
      name: String(c.name ?? ''),
      type: typeof c.type === 'string' ? c.type : null,
    })
  )
  const spec = await localBankImportRules(pid)
  const options = importOptionsWithRules(spec, {
    handling: { mirroredMoves: 'keep-both' },
  })
  return { accounts, categories, options, transferRules: resolveEffectiveRules(spec).transferRules }
}

interface UnlinkContext {
  transaction: Row
  plan: UnlinkPlan
  row: PlannedRow
  kept: UnlinkResult['kept']
  rebuilt: UnlinkResult['rebuilt']
  /** Who filed the second row under the category it comes back with; null: the person. */
  rebuiltFiled: FiledMark | null
  /** The rows that come back as held sub-account rows, to wait again. */
  held: UnlinkHeldRows
  linkSettings: LinkSettings
}

/**
 * What unlinking would write: the kept row's values, and its second row read again from its
 * source with the profile's rules, with nothing stored to match, nothing to link and no category
 * made but the held sub-account rows' own, as on the Worker.
 */
function unlinkContext(
  env: RereadEnv,
  transaction: Row,
  sources: ReviewSource[],
  record: TransferReviewRow | null
): UnlinkContext | PlanRefusal {
  const plan = planUnlink({ transaction: asTransaction(transaction), sources, record })
  if ('error' in plan) return plan
  const reread = planImport(
    [plan.row],
    { accounts: env.accounts, categories: env.categories, transactions: [] },
    {
      accountTypes: env.options.accountTypes,
      approvedCategories: [],
      today: localToday(),
      defaultCurrency: getLocalCurrency(),
      preview: false,
      noMeansOfPayment: 'book-into-account',
      handling: { ...env.options.handling, mirroredMoves: 'keep-both' },
      ruleRoles: env.options.ruleRoles,
      // The rule set's transfer rules and sub-account wording, as an import reads the row.
      transferRules: env.transferRules,
      subAccountPhrases: env.options.subAccountPhrases,
    }
  )
  const row = rebuiltRow(reread, transaction.id)
  if ('error' in row) return row
  const accountOf = (ref: PlannedRow['account']): number | null =>
    ref !== null && 'id' in ref ? ref.id : null
  const k = plan.kept
  const keptCategory = categoryBeforeLink(k, k.type, env.categories)
  const held = unlinkHeldRows({
    plan,
    transaction: asTransaction(transaction),
    keptCategoryId: keptCategory,
    row,
    categories: env.categories,
  })
  const before = rebuiltRowCategory(plan, row, held.rebuilt, env.categories)
  return {
    transaction,
    plan,
    row,
    kept: { ...k, category_id: keptCategory },
    rebuilt: {
      type: row.type,
      date: row.date,
      description: row.description,
      amount: row.amount,
      currency: row.currency,
      account_id: accountOf(row.account),
      transfer_account_id: accountOf(row.transferAccount),
      // A held row's category not made yet is made on the real run (heldCategoryOf).
      category_id: before.category_id,
    },
    rebuiltFiled: before.filed,
    held,
    linkSettings: effectiveLinkSettings(env.options.handling),
  }
}

/**
 * The second row's category when it comes back as a held sub-account row the profile has no
 * category for yet: SUB_ACCOUNT_CATEGORY, made once per type in `made`, as an import makes it, out
 * of totals. Without it the row would count as income or spending.
 */
async function heldCategoryOf(
  categoryStore: { add(value: Row): Promise<IDBValidKey> },
  pid: number,
  ctx: UnlinkContext,
  made: Map<string, number>
): Promise<void> {
  const held = ctx.held.rebuilt
  if (!held || !ctx.held.makeHeldCategory) return
  let id = made.get(held.type)
  if (id === undefined) {
    id = (await categoryStore.add({
      name: SUB_ACCOUNT_CATEGORY,
      type: held.type,
      color: CATEGORY_PALETTE[0],
      icon: 'tag',
      tax_deductible: false,
      kind: held.type === 'expense' ? kindForName(SUB_ACCOUNT_CATEGORY) : null,
      essential: null,
      exclude_from_totals: true,
      profile_id: pid,
    })) as number
    made.set(held.type, id)
  }
  ctx.rebuilt.category_id = id
}

/**
 * A held sub-account row a link let go of waits again for the move that funded it: its waiting
 * item, unless one is stored for its source (an item someone decided stays as they left it).
 */
async function addWaiting(
  reviewStore: {
    add(value: Row): Promise<IDBValidKey>
    index(name: 'by_pair'): { get(key: IDBValidKey): Promise<unknown> }
  },
  pid: number,
  held: HeldRow | null,
  transactionId: number,
  settings: LinkSettings,
  now: string
): Promise<void> {
  if (!held) return
  const item = heldRowWaitingItem(held, settings)
  if (await reviewStore.index('by_pair').get([pid, item.pair_key])) return
  await reviewStore.add({
    ...item,
    profile_id: pid,
    first_transaction_id: transactionId,
    created_at: now,
    decided_at: null,
  })
}

/** The kept row as it was before linking, keeping the fields linking never touched. */
function keptRecord(ctx: UnlinkContext, now: string): Row {
  const { category_name: _name, ...kept } = ctx.kept
  const filed = filedColumns(ctx.plan.keptFiled, kept.category_id)
  return { ...ctx.transaction, ...kept, ...filed, updated_at: now }
}

/** The second row as its own transaction, in its source's import. */
function rebuiltRecord(ctx: UnlinkContext, pid: number, now: string): Row {
  const { row, rebuilt, plan } = ctx
  return {
    profile_id: pid,
    type: row.type,
    description: row.description,
    date: row.date,
    amount: row.amount,
    amount_local: row.amountLocal,
    currency: row.currency,
    exchange_rate: row.exchangeRate,
    category_id: rebuilt.category_id,
    ...filedColumns(ctx.rebuiltFiled, rebuilt.category_id),
    notes: row.notes,
    beneficiary: row.beneficiary,
    payor: row.payor,
    means_of_payment: row.meansOfPayment,
    account_id: rebuilt.account_id,
    transfer_account_id: rebuilt.transfer_account_id ?? undefined,
    import_id: plan.secondSource.import_id ?? null,
    transfer_date: null,
    reconciled: plan.secondCleared.reconciled,
    reconciled_at: plan.secondCleared.reconciled_at,
    transfer_reconciled: 0,
    transfer_reconciled_at: null,
    created_at: now,
  }
}

/** A transaction's active sources, but the lines joined to it: no leg of a linked transfer. */
async function activeSources(transactionId: number): Promise<ReviewSource[]> {
  const db = await getDB()
  const rows = (await db.getAllFromIndex(SOURCES_STORE, 'by_transaction', transactionId)) as Row[]
  const active = rows.filter((row) => row.status === 'active')
  const joined = await Promise.all(
    active.map((row) =>
      db.getFromIndex(REVIEWS_STORE, 'by_pair', [row.profile_id, joinPairKey(row.id as number)])
    )
  )
  return active.filter((_, at) => {
    const record = joined[at] as Row | undefined
    return !record || !isJoined(record)
  }) as ReviewSource[]
}

async function linkedRecordOf(
  pid: number,
  transactionId: number
): Promise<TransferReviewRow | null> {
  const db = await getDB()
  const rows = [
    ...((await db.getAllFromIndex(REVIEWS_STORE, 'by_first', transactionId)) as Row[]),
    ...((await db.getAllFromIndex(REVIEWS_STORE, 'by_second', transactionId)) as Row[]),
  ].filter((row) => row.profile_id === pid && row.status === 'linked')
  rows.sort((a, b) => b.id - a.id)
  return (rows[0] as TransferReviewRow | undefined) ?? null
}

// ── POST /transactions/:id/unlink ──
export async function transactionUnlink(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const id = idParam(params)
  if (!Number.isSafeInteger(id) || id <= 0)
    return json({ error: 'Send the id of a transaction.' }, 400)
  const sent = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const dryRun = sent.dryRun === true || sent.dry_run === true
  const db = await getDB()
  const transaction = (await db.get('transactions', id)) as Row | undefined
  if (!transaction || transaction.profile_id !== pid) {
    return json({ error: TRANSFER_REVIEW_MESSAGES.transactionNotFound({ id }) }, 404)
  }
  const record = await linkedRecordOf(pid, id)
  const ctx = unlinkContext(await rereadEnv(pid), transaction, await activeSources(id), record)
  if ('error' in ctx) return json({ error: ctx.error }, ctx.status)
  const { plan } = ctx
  if (dryRun) {
    return json({
      dry_run: true,
      transaction_id: id,
      rebuilt_transaction_id: null,
      review_id: plan.recordId,
      kept: ctx.kept,
      rebuilt: ctx.rebuilt,
    } satisfies UnlinkResult)
  }
  const now = new Date().toISOString()
  const tx = db.transaction(
    ['transactions', 'categories', SOURCES_STORE, REVIEWS_STORE],
    'readwrite'
  )
  const txStore = tx.objectStore('transactions')
  const sourceStore = tx.objectStore(SOURCES_STORE)
  const reviewStore = tx.objectStore(REVIEWS_STORE)
  // The linked row and its second source read again inside the write, as the Worker's statements
  // check them (shared/rowGuard.ts): another device may have changed the row since it was read.
  const second = (await sourceStore.get(plan.secondSource.id)) as Row | undefined
  const unchanged = stillAsRead(
    rowAsRead(transaction as Row & { id: number }),
    (await txStore.get(id)) as (Row & { id: number }) | undefined
  )
  if (!unchanged || second?.transaction_id !== id || second.status !== 'active') {
    tx.abort()
    await tx.done.catch(() => undefined)
    return json({ error: ROW_GUARD_MESSAGES.changed }, 409)
  }
  await heldCategoryOf(tx.objectStore('categories'), pid, ctx, new Map())
  await txStore.put(keptRecord(ctx, now))
  const rebuiltId = (await txStore.add(rebuiltRecord(ctx, pid, now))) as number
  await sourceStore.put({ ...second, transaction_id: rebuiltId, updated_at: now })
  const decision = {
    status: 'kept_apart',
    first_transaction_id: id,
    first_source_id: plan.firstSource.id,
    second_transaction_id: rebuiltId,
    second_source_id: plan.secondSource.id,
    decided_at: now,
  }
  let reviewId: number
  const stored =
    plan.recordId !== null
      ? ((await reviewStore.get(plan.recordId)) as Row | undefined)
      : ((await reviewStore.index('by_pair').get([pid, plan.pairKey])) as Row | undefined)
  if (stored) {
    await reviewStore.put({ ...stored, ...decision })
    reviewId = stored.id
  } else {
    reviewId = (await reviewStore.add({
      profile_id: pid,
      kind: 'pair',
      pair_key: plan.pairKey,
      proposed_from_account_id: null,
      proposed_to_account_id: null,
      proposed_amount: Math.abs(Number(transaction.amount) || 0),
      proposed_currency: String(transaction.currency ?? ''),
      proposed_date: String(transaction.date ?? ''),
      proposed_transfer_date: null,
      proposed_description: '',
      reason: '',
      detail: null,
      created_at: now,
      ...decision,
    })) as number
  }
  // A row that comes back as a held sub-account row waits again for the move that funded it.
  await addWaiting(reviewStore, pid, ctx.held.kept, id, ctx.linkSettings, now)
  await addWaiting(reviewStore, pid, ctx.held.rebuilt, rebuiltId, ctx.linkSettings, now)
  await tx.done
  await adapter.recomputeBalances(pid)
  return json({
    dry_run: false,
    transaction_id: id,
    rebuilt_transaction_id: rebuiltId,
    review_id: reviewId,
    kept: ctx.kept,
    rebuilt: ctx.rebuilt,
  } satisfies UnlinkResult)
}

/**
 * Before an import is undone, as on the Worker (undoLinksOfImport): every link it took part in
 * comes apart, and every review item and decision naming one of its sources goes. A row of
 * another import that this one's row was linked into gets its values from before back; a row of
 * another import linked into one of this import's rows is read again from its source and stays.
 * `changed`: whether any row changed. `changedElsewhere`: another device changed a linked row
 * since it was read, and nothing was written (the undo answers 409, as on the Worker).
 */
export async function undoLinksOfImport(
  pid: number,
  importId: string
): Promise<{ changed: boolean; changedElsewhere: boolean }> {
  const db = await getDB()
  const own = new Set(
    ((await db.getAllFromIndex(SOURCES_STORE, 'by_profile', pid)) as Row[])
      .filter((source) => source.import_id === importId)
      .map((source) => source.id as number)
  )
  if (own.size === 0) return { changed: false, changedElsewhere: false }
  const reviews = (await db.getAllFromIndex(REVIEWS_STORE, 'by_profile', pid)) as Row[]
  const env = await rereadEnv(pid)
  const contexts: Array<{ ctx: UnlinkContext; keepKept: boolean; read: RowAsRead }> = []
  for (const record of reviews as TransferReviewRow[]) {
    if (record.status !== 'linked' || record.first_transaction_id === null) continue
    const firstOwn = record.first_source_id !== null && own.has(record.first_source_id)
    const secondOwn = record.second_source_id !== null && own.has(record.second_source_id)
    if (firstOwn === secondOwn) continue
    const transaction = (await db.get('transactions', record.first_transaction_id)) as
      Row | undefined
    if (!transaction || transaction.profile_id !== pid) continue
    const ctx = unlinkContext(env, transaction, await activeSources(transaction.id), record)
    if ('error' in ctx) continue
    contexts.push({
      ctx,
      keepKept: secondOwn,
      read: rowAsRead(transaction as Row & { id: number }),
    })
  }
  const now = new Date().toISOString()
  const tx = db.transaction(
    ['transactions', 'categories', SOURCES_STORE, REVIEWS_STORE],
    'readwrite'
  )
  const txStore = tx.objectStore('transactions')
  const sourceStore = tx.objectStore(SOURCES_STORE)
  const reviewStore = tx.objectStore(REVIEWS_STORE)
  const heldCategories = new Map<string, number>()
  // A row that stays and comes back as a held sub-account row waits again, as on the Worker.
  const waiting: Array<{ held: HeldRow | null; transactionId: number; ctx: UnlinkContext }> = []
  for (const { ctx, keepKept, read } of contexts) {
    // Each linked row read again inside the write (shared/rowGuard.ts): when another device has
    // changed one, nothing of the undo is written.
    const second = (await sourceStore.get(ctx.plan.secondSource.id)) as Row | undefined
    const unchanged = stillAsRead(
      read,
      (await txStore.get(ctx.transaction.id)) as (Row & { id: number }) | undefined
    )
    if (!unchanged || second?.transaction_id !== ctx.transaction.id) {
      tx.abort()
      await tx.done.catch(() => undefined)
      return { changed: false, changedElsewhere: true }
    }
    if (keepKept) {
      // The kept row is another import's: it gets its values from before back.
      await txStore.put(keptRecord(ctx, now))
      waiting.push({ held: ctx.held.kept, transactionId: ctx.transaction.id, ctx })
    } else {
      // The second row is another import's: it stays, as its own transaction.
      await heldCategoryOf(tx.objectStore('categories'), pid, ctx, heldCategories)
      const rebuiltId = (await txStore.add(rebuiltRecord(ctx, pid, now))) as number
      await sourceStore.put({ ...second, transaction_id: rebuiltId, updated_at: now })
      waiting.push({ held: ctx.held.rebuilt, transactionId: rebuiltId, ctx })
    }
  }
  for (const review of reviews) {
    if (own.has(review.first_source_id) || own.has(review.second_source_id)) {
      await reviewStore.delete(review.id)
    }
  }
  for (const { held, transactionId, ctx } of waiting) {
    await addWaiting(reviewStore, pid, held, transactionId, ctx.linkSettings, now)
  }
  await tx.done
  return { changed: contexts.length > 0, changedElsewhere: false }
}
