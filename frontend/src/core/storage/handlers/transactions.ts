/**
 * Transactions handlers — IndexedDB-backed implementations
 */
import {
  checkChangeRefusal,
  confirmsCheckChange,
  confirmsCheckChangeQuery,
} from '../../../../../shared/balanceAnchors'
import { bodyFingerprint } from '../../../../../shared/bodyFingerprint'
import {
  CLIENT_KEY_MESSAGE,
  CLIENT_KEY_REUSED,
  CLIENT_KEY_REUSED_MESSAGE,
  readClientKey,
} from '../../../../../shared/clientKey'
import {
  CLIENT_KEY_DELETED,
  CLIENT_KEY_DELETED_MESSAGE,
  CLIENT_KEY_DELETED_STATUS,
} from '../../../../../shared/clientKeyDeleted'
import { internalTransferGroupIds } from '../../../../../shared/crossProfileTransfer'
import { namesCategory, NOT_FILED } from '../../../../../shared/filedBy'
import { joinedLineView } from '../../../../../shared/joinedLines'
import { FORGIVE_MESSAGES, forgiveRowEditProblems } from '../../../../../shared/peopleForgive'
import {
  assignChronologicalLoanRoles,
  PERSON_MESSAGES,
  readLoanRole,
  validateTransactionLoanFields,
} from '../../../../../shared/peopleLedger'
import { parseTagIdParam } from '../../../../../shared/tagFilter'
import { transactionInvariantError } from '../../../../../shared/transactionInvariant'
import {
  PageQueryError,
  readTransactionPageQuery,
  selectTransactionPage,
  wantsKeysetPage,
} from '../../../../../shared/transactionPage'
import {
  checkTransactionCreate,
  checkTransactionEdit,
  editedLocalAmount,
  TRANSACTION_MESSAGES,
} from '../../../../../shared/transactionSchema'
import { localTransactionDefaults } from '../../validation'
import { ANCHORS_STORE, checksForAccounts, localEffects } from '../anchorStore'
import { ensureBaseCurrency } from '../baseCurrency'
import { ClientKeyDeletedError, getDB, PEOPLE_STORE, SOURCES_STORE } from '../idb'
import { excludedCategoryIds } from './dataScope'
import { recalcGoalsByCategory } from './goals'
import {
  adapter,
  currentProfileOwns,
  currentProfileRecord,
  getAmount,
  idParam,
  json,
  notFound,
  ok,
  refuse,
  writeProfileIdFromHeaders,
} from './helpers'
import { joinedLinesOf } from './joinedLines'
import { normalizeTransaction } from './normalize'
import { findOrCreateLocalPerson, loadLocalPersonExistingLoanRows } from './people'
import { stopWordsSoftly } from './remembered'
import { autoApplyTagRules } from './tagRules'
import { ensureLoanCategoryLocal } from './transfers'
import type { CheckChangeRefusal, RowEffect } from '../../../../../shared/balanceAnchors'
import type { LoanRole, PersonRecord } from '../../../../../shared/peopleLedger'
import type { FieldErrors } from '../../../../../shared/refusal'
import type {
  PageLookups,
  PageRow,
  TransactionPageQuery,
} from '../../../../../shared/transactionPage'
import type { TransactionDefaults } from '../../../../../shared/transactionSchema'

/**
 * What a blank date or currency means in a body: today on this device's calendar, and the base
 * currency the balances are kept in, as the Worker reads its profile's (configuredBaseCurrency).
 * The browser's own currency stands in until one is stored, as it does for a new account. It was
 * always the browser's: a base currency stored by PUT /api/settings went unread here.
 */
async function transactionDefaults(): Promise<TransactionDefaults> {
  return { ...localTransactionDefaults(), currency: await ensureBaseCurrency(undefined, false) }
}

const toCat = (v: unknown): number | null =>
  typeof v === 'number' ? v : typeof v === 'string' && v ? Number(v) : null

const CROSS_PROFILE_LEG_CONFLICT =
  'This transaction is one half of a transfer between two profiles. Reverse the transfer under Who owes whom in Settings, Household, which removes both halves together.'

const CROSS_PROFILE_SAFE_EDIT_KEYS = new Set(['reconciled', 'notes'])

/**
 * The groups among these halves whose other half is still on this device. Their transfer can be
 * reversed under Who owes whom, so both halves stay locked. A half whose partner is gone can never
 * be reversed: it is the person's to edit or delete, and an edit drops its link. The Worker frees
 * both halves the same way once nobody can reverse their transfer (worker/src/transfer-halves.ts);
 * local-first holds every profile, so a missing partner is the only way a half gets there.
 */
async function reversibleGroups(
  halves: readonly { id: unknown; transfer_group_id?: unknown }[]
): Promise<Set<string>> {
  const groups = new Set(
    halves
      .map((half) => half.transfer_group_id)
      .filter((group): group is string => typeof group === 'string' && group !== '')
  )
  if (groups.size === 0) return new Set()
  const own = new Set(halves.map((half) => Number(half.id)))
  const reversible = new Set<string>()
  for (const row of await (await getDB()).getAll('transactions')) {
    const group: unknown = row.transfer_group_id
    if (typeof group === 'string' && groups.has(group) && !own.has(Number(row.id))) {
      reversible.add(group)
    }
  }
  return reversible
}

/** A patch that also drops the row's link to a transfer that can no longer be reversed. */
const unlinkedPatch = <T extends object>(patch: T) => ({
  ...patch,
  transfer_group_id: null,
  transfer_role: null,
})

function extractRowTagIds(row: Record<string, any>): number[] {
  const out: number[] = []
  if (Array.isArray(row.tag_ids)) {
    for (const id of row.tag_ids) {
      if (typeof id === 'number' && Number.isInteger(id)) out.push(id)
    }
  }
  if (out.length === 0 && Array.isArray(row.tags)) {
    for (const item of row.tags) {
      if (typeof item === 'number' && Number.isInteger(item)) out.push(item)
      else if (item && typeof item === 'object' && typeof item.id === 'number') out.push(item.id)
    }
  }
  return out
}

/**
 * `GET /api/transactions`'s filters, by the names the app sends them under: the Worker's
 * (`startDate`, `endDate`, `category_ids`, `account_id`, `reconciled`, `tagId`, `tag_ids`,
 * `uncategorised`, `exclude_excluded`, `net_transfers`, `sort`, `order`, `limit`, `offset`).
 */
function narrowList<T extends Record<string, any>>(
  rows: T[],
  query: URLSearchParams,
  opts: {
    pids: number[]
    excludedCatIds: ReadonlySet<number>
    validTagProfileById: ReadonlyMap<number, number>
    nettedTransferGroups: ReadonlySet<string>
  }
): { rows: T[]; total: number; limit: number | null; offset: number } {
  let out = rows
  const uncategorised = query.get('uncategorised') === '1' || query.get('uncategorised') === 'true'
  if (uncategorised) {
    out = out.filter((t) => t.category_id === null || t.category_id === undefined)
  } else {
    const categoryIds = (query.get('category_ids') ?? query.get('category_id') ?? '')
      .split(',')
      .map((id) => parseInt(id, 10))
      .filter((id) => !isNaN(id))
    if (categoryIds.length > 0) out = out.filter((t) => categoryIds.includes(t.category_id))
  }
  const accountId = parseInt(query.get('account_id') ?? '', 10)
  if (!isNaN(accountId)) {
    out = out.filter((t) => t.account_id === accountId || t.transfer_account_id === accountId)
  }
  const personId = parseInt(query.get('person_id') ?? '', 10)
  if (!isNaN(personId)) {
    out = out.filter((t) => t.person_id === personId)
  }
  const reconciled = query.get('reconciled')
  if (reconciled === '0' || reconciled === 'false') out = out.filter((t) => !t.reconciled)
  if (reconciled === '1' || reconciled === 'true')
    out = out.filter((t) => Number(t.reconciled) === 1)

  const singleTag = parseTagIdParam(query.get('tagId') ?? query.get('tag_id'))
  const multiTags =
    singleTag !== null
      ? [singleTag]
      : (query.get('tag_ids') ?? '')
          .split(',')
          .map((id) => parseInt(id, 10))
          .filter((id) => Number.isInteger(id) && id > 0)
  if (multiTags.length > 0) {
    const wanted = new Set(multiTags)
    out = out.filter((t) =>
      extractRowTagIds(t).some(
        (tid) => wanted.has(tid) && opts.validTagProfileById.get(tid) === t.profile_id
      )
    )
  }

  const excludeExcluded =
    query.get('exclude_excluded') === '1' || query.get('exclude_excluded') === 'true'
  if (excludeExcluded && opts.excludedCatIds.size > 0) {
    out = out.filter(
      (t) =>
        t.category_id === null ||
        t.category_id === undefined ||
        !opts.excludedCatIds.has(Number(t.category_id))
    )
  }

  const netTransfers = query.get('net_transfers') === '1' || query.get('net_transfers') === 'true'
  if (netTransfers && opts.nettedTransferGroups.size > 0) {
    out = out.filter(
      (t) => !t.transfer_group_id || !opts.nettedTransferGroups.has(String(t.transfer_group_id))
    )
  }

  const sort = query.get('sort')
  const order = query.get('order') === 'asc' ? 1 : -1
  if (sort === 'amount_abs') {
    out = [...out].sort((a, b) => {
      const diff = (Math.abs(getAmount(a)) - Math.abs(getAmount(b))) * order
      if (diff !== 0) return diff
      return (Number(a.id) - Number(b.id)) * order
    })
  } else if (sort === 'amount') {
    out = [...out].sort((a, b) => {
      const diff = (Number(a.amount) - Number(b.amount)) * order
      if (diff !== 0) return diff
      return (Number(a.id) - Number(b.id)) * order
    })
  }

  const total = out.length
  // A window as the Worker cuts it: a limit that is not a number means 50, and no more than 1000.
  const limitRaw = query.get('limit')
  const offset = parseInt(query.get('offset') ?? '', 10)
  const from = !isNaN(offset) && offset > 0 ? offset : 0
  if (limitRaw) {
    const parsed = parseInt(limitRaw, 10)
    const lim = isNaN(parsed) ? 50 : Math.min(parsed, 1000)
    return { rows: out.slice(from, from + lim), total, limit: lim, offset: from }
  }
  return { rows: from > 0 ? out.slice(from) : out, total, limit: null, offset: from }
}

/**
 * The soft lock (decision 4), as the Worker runs it: a write whose effects change a checked
 * period asks first (shared/balanceAnchors.ts checkChangeRefusal).
 */
async function checkedPeriodRefusal(
  before: readonly RowEffect[],
  after: readonly RowEffect[],
  confirmed: boolean
): Promise<CheckChangeRefusal | null> {
  if (confirmed || (before.length === 0 && after.length === 0)) return null
  const db = await getDB()
  const read = db.transaction([ANCHORS_STORE, 'accounts'])
  const checks = await checksForAccounts(
    { anchors: read.objectStore(ANCHORS_STORE) as never, accounts: read.objectStore('accounts') },
    [...before, ...after].map((effect) => effect.accountId)
  )
  return checkChangeRefusal(checks, before, after, false)
}

/**
 * What the list adds to each stored row, each from the row's own profile as the Worker's joins
 * read them: its category's name and colour, its person, its receipt, its tags and how many
 * active sources it has.
 */
function rowEnricher(from: {
  catMap: ReadonlyMap<unknown, Record<string, any>>
  personMap: ReadonlyMap<unknown, PersonRecord>
  tagMap: ReadonlyMap<number, Record<string, any>>
  receipts: readonly Record<string, any>[]
  sourceRows: readonly Record<string, any>[]
  /** Lines joined to a row (shared/joinedLines.ts): no row it was built from. */
  joined?: ReadonlySet<number>
}): (t: Record<string, any>) => ReturnType<typeof normalizeTransaction> {
  const { catMap, personMap, tagMap } = from
  const receiptKey = (profileId: unknown, transactionId: unknown) => `${profileId}:${transactionId}`
  const receiptByTx = new Map(
    from.receipts
      .filter((r) => typeof r.transaction_id === 'number')
      .map((r) => [receiptKey(r.profile_id, r.transaction_id), r])
  )
  const sourcesByTx = new Map<string, number>()
  const joinedByTx = new Map<string, ReturnType<typeof joinedLineView>[]>()
  for (const src of [...from.sourceRows].sort((a, b) => a.id - b.id)) {
    if (src.status !== 'active' || typeof src.transaction_id !== 'number') continue
    if (from.joined?.has(src.id as number)) {
      // A line joined to the row (shared/joinedLines.ts): listed in its details, as on the Worker.
      const key = receiptKey(src.profile_id, src.transaction_id)
      joinedByTx.set(key, [...(joinedByTx.get(key) ?? []), joinedLineView(src as never)])
      continue
    }
    const key = receiptKey(src.profile_id, src.transaction_id)
    sourcesByTx.set(key, (sourcesByTx.get(key) ?? 0) + 1)
  }
  return (t) => {
    const linked = catMap.get(t.category_id)
    const cat = linked?.profile_id === t.profile_id ? linked : undefined
    const linkedPerson = typeof t.person_id === 'number' ? personMap.get(t.person_id) : undefined
    const person = linkedPerson?.profile_id === t.profile_id ? linkedPerson : undefined
    const receipt = receiptByTx.get(receiptKey(t.profile_id, t.id))
    const tagIds = t.tag_ids as number[] | undefined
    const tags = Array.isArray(tagIds)
      ? tagIds
          .map((tagId) => tagMap.get(tagId))
          .filter((tag): tag is Record<string, any> => Boolean(tag))
          .map((tag) => ({ id: tag.id as number, name: tag.name, color: tag.color }))
      : t.tags
    return normalizeTransaction({
      ...t,
      tags,
      category_name: cat?.name || null,
      category_color: cat?.color || null,
      category_holds_loans: Boolean(cat?.holds_loans),
      person_name: person?.name ?? null,
      receipt_id: receipt?.id ?? null,
      receipt_name: receipt?.original_name ?? null,
      source_count: sourcesByTx.get(receiptKey(t.profile_id, t.id)) ?? 0,
      joined_lines: joinedByTx.get(receiptKey(t.profile_id, t.id)) ?? [],
    })
  }
}

type StoredRow = PageRow & Record<string, any>

/**
 * `GET /api/transactions?keyset=1` over IndexedDB: the Worker's worker/src/transaction-page.ts,
 * answered by the shared selector so both runtimes cut the same pages from the same rows. Every row
 * of the profiles read is loaded, as the totals and the netting need them all; only the page's rows
 * are enriched.
 */
async function transactionPage(params: URLSearchParams): Promise<Response> {
  let query: TransactionPageQuery
  try {
    query = readTransactionPageQuery(params)
  } catch (err) {
    if (err instanceof PageQueryError) return json({ error: err.message }, 400)
    throw err
  }
  const db = await getDB()
  const pids = adapter.getCurrentProfileIds()
  const byProfile = <R>(store: string) =>
    Promise.all(pids.map((p) => db.getAllFromIndex(store as never, 'by_profile', p))).then(
      (lists) => lists.flat() as R[]
    )
  const [
    every,
    cats,
    accounts,
    peopleRows,
    receipts,
    tagRows,
    sourceRows,
    activeProfileId,
    base,
    joined,
  ] = await Promise.all([
    byProfile<StoredRow>('transactions'),
    byProfile<Record<string, any>>('categories'),
    byProfile<Record<string, any>>('accounts'),
    byProfile<PersonRecord>(PEOPLE_STORE),
    byProfile<Record<string, any>>('receipts'),
    byProfile<Record<string, any>>('tags'),
    byProfile<Record<string, any>>(SOURCES_STORE),
    adapter.getCurrentProfileId(),
    query.base ? Promise.resolve(query.base) : ensureBaseCurrency(undefined, false),
    joinedLinesOf(pids),
  ])
  const catMap = new Map(cats.map((c) => [c.id, c]))
  const accountMap = new Map(accounts.map((a) => [a.id, a]))
  const tagMap = new Map(tagRows.map((tag) => [tag.id as number, tag]))
  const lookups: PageLookups<StoredRow> = {
    activeProfileId,
    categoryOf: (row) => {
      const cat = catMap.get(row.category_id)
      return cat && cat.profile_id === row.profile_id ? cat : undefined
    },
    accountName: (row, accountId) => {
      const account = accountMap.get(accountId)
      return account && account.profile_id === row.profile_id
        ? String(account.name ?? '')
        : undefined
    },
    tagsOf: (row) =>
      extractRowTagIds(row)
        .map((id) => tagMap.get(id))
        .filter((tag): tag is Record<string, any> => tag?.profile_id === row.profile_id)
        .map((tag) => ({ id: tag.id as number, name: tag.name as string })),
    nettedGroups: query.netTransfers ? internalTransferGroupIds(every, pids) : new Set(),
  }
  const answer = selectTransactionPage(every, query, lookups, base)
  const enrich = rowEnricher({
    catMap,
    personMap: new Map(peopleRows.map((p) => [p.id, p])),
    tagMap,
    receipts,
    sourceRows,
    joined,
  })
  return json({ ...answer, rows: answer.rows.map(enrich) })
}

export async function transactionsList(query: URLSearchParams): Promise<Response> {
  // `keyset=1`: the Transactions page reading one page at a time (shared/transactionPage.ts).
  if (wantsKeysetPage(query)) return transactionPage(query)
  const filters: Record<string, unknown> = {}
  const df = query.get('startDate') || query.get('date_from')
  const dt = query.get('endDate') || query.get('date_to')
  const type = query.get('type')
  const search = query.get('search')
  if (df) filters.date_from = df
  if (dt) filters.date_to = dt
  if (type) filters.type = type
  if (search) filters.search = search

  const db = await getDB()
  // In household view the rows come from every selected profile, and each is enriched from its
  // own, as the Worker's joins do (`c.profile_id = t.profile_id`). Looking categories, receipts
  // and tags up in the active profile's alone left every other profile's rows with none.
  const pids = adapter.getCurrentProfileIds()
  const needsNetting =
    (query.get('net_transfers') === '1' || query.get('net_transfers') === 'true') && pids.length > 1
  const [rawTxns, cats, peopleRows, receipts, tagRows, sourceRows, allProfileTxns, joined] =
    await Promise.all([
      adapter.listTransactions(filters as Parameters<typeof adapter.listTransactions>[0]),
      Promise.all(pids.map((p) => db.getAllFromIndex('categories', 'by_profile', p))).then((a) =>
        a.flat()
      ),
      Promise.all(pids.map((p) => db.getAllFromIndex(PEOPLE_STORE, 'by_profile', p))).then(
        (a) => a.flat() as PersonRecord[]
      ),
      Promise.all(pids.map((p) => db.getAllFromIndex('receipts', 'by_profile', p))).then((a) =>
        a.flat()
      ),
      Promise.all(pids.map((p) => db.getAllFromIndex('tags', 'by_profile', p))).then(
        (a) => a.flat() as Record<string, any>[]
      ),
      Promise.all(pids.map((p) => db.getAllFromIndex(SOURCES_STORE, 'by_profile', p))).then(
        (a) => a.flat() as Record<string, any>[]
      ),
      needsNetting
        ? Promise.all(pids.map((p) => db.getAllFromIndex('transactions', 'by_profile', p))).then(
            (a) => a.flat() as Array<{ profile_id: number; transfer_group_id?: string | null }>
          )
        : Promise.resolve([]),
      joinedLinesOf(pids),
    ])

  const catMap = new Map(cats.map((c) => [c.id, c]))
  const personMap = new Map(peopleRows.map((p) => [p.id, p]))
  const excludedCatIds = excludedCategoryIds(cats as any[])
  const tagMap = new Map(tagRows.map((tag) => [tag.id as number, tag]))
  const validTagProfileById = new Map(
    tagRows.map((tag) => [tag.id as number, tag.profile_id as number])
  )
  // Compute internal transfer groups across ALL unfiltered transactions in `pids` so filtering
  // by `type=expense` (which hides the counterpart `income` leg) still nets internal pairs.
  const nettedTransferGroups = needsNetting
    ? internalTransferGroupIds(allProfileTxns, pids)
    : new Set<string>()

  const narrowed = narrowList(rawTxns, query, {
    pids,
    excludedCatIds,
    validTagProfileById,
    nettedTransferGroups,
  })
  const txns = narrowed.rows
  const enrich = rowEnricher({ catMap, personMap, tagMap, receipts, sourceRows, joined })
  const enriched = txns.map(enrich)

  if (query.get('with_total') === '1') {
    return json({
      rows: enriched,
      total: narrowed.total,
      limit: narrowed.limit ?? narrowed.total,
      offset: narrowed.offset,
    })
  }
  return json(enriched)
}

/**
 * Links to another profile's account or category, each at its field, as the Worker refuses them.
 * Only the links given are checked (a link left out or cleared is no link): an edit passes the
 * ones it changes.
 */
async function foreignLinks(
  links: {
    account_id?: unknown
    transfer_account_id?: unknown
    category_id?: unknown
    person_id?: unknown
  },
  profileId: number
): Promise<FieldErrors> {
  const fields: FieldErrors = {}
  if (!(await currentProfileOwns('accounts', links.account_id, profileId))) {
    fields.account_id = TRANSACTION_MESSAGES.account
  }
  if (!(await currentProfileOwns('accounts', links.transfer_account_id, profileId))) {
    fields.transfer_account_id = TRANSACTION_MESSAGES.account
  }
  if (!(await currentProfileOwns('categories', links.category_id, profileId))) {
    fields.category_id = TRANSACTION_MESSAGES.category
  }
  if (!(await currentProfileOwns(PEOPLE_STORE, links.person_id, profileId))) {
    fields.person_id = PERSON_MESSAGES.person
  }
  return fields
}

async function localCategoryHoldsLoans(
  categoryId: number | null | undefined,
  profileId: number
): Promise<boolean> {
  if (categoryId === null || categoryId === undefined) return false
  const cat = await currentProfileRecord('categories', categoryId, profileId)
  return Boolean(cat?.holds_loans)
}

/**
 * The answer to a key the profile holds already, as the Worker gives it (routes/transactions.ts):
 * the stored row for the same body, or for a row stored before the fingerprint; for another body a
 * 422 with that row's id and CLIENT_KEY_REUSED, so the app puts the new values on it.
 */
function answerForKey(
  saved: NonNullable<Awaited<ReturnType<typeof adapter.transactionWithClientKey>>>,
  fingerprint: string
): Response {
  const stored = (saved as { client_key_fingerprint?: unknown }).client_key_fingerprint
  if (stored === null || stored === undefined || stored === fingerprint) {
    return json(normalizeTransaction(saved), 200)
  }
  return json({ error: CLIENT_KEY_REUSED_MESSAGE, code: CLIENT_KEY_REUSED, id: saved.id }, 422)
}

/** The answer to a key whose row the profile deleted, as the Worker gives it: nothing stored. */
function keyDeletedAnswer(): Response {
  return json(
    { error: CLIENT_KEY_DELETED_MESSAGE, code: CLIENT_KEY_DELETED },
    CLIENT_KEY_DELETED_STATUS
  )
}

export async function transactionsCreate(body: unknown, headers?: HeadersInit): Promise<Response> {
  // A quick entry's key (shared/clientKey.ts), which the field check below leaves out of the row.
  const keyRead = readClientKey(body)
  if (!keyRead.ok) return refuse({ client_key: CLIENT_KEY_MESSAGE })
  const clientKey = keyRead.key
  // The Worker's rules and words (shared/transactionSchema.ts). The router has already run this
  // check on the way in; a direct call (tests, other handlers) gets the same answer.
  const checked = checkTransactionCreate(body, await transactionDefaults())
  if (!checked.ok) return refuse(checked.fields)
  const profileId = await writeProfileIdFromHeaders(headers)
  // An entry this profile stored already under its key is answered with that row, as the Worker
  // answers a resend. (Local-first answers every write, so its own entries are never sent again:
  // the router's field check runs first here, where the Worker looks the key up first.)
  // The body the key is bound to (shared/bodyFingerprint.ts), as the Worker binds it.
  const fingerprint = clientKey === null ? null : bodyFingerprint(body)
  if (clientKey !== null && fingerprint !== null) {
    const saved = await adapter.transactionWithClientKey(profileId, clientKey)
    if (saved) return answerForKey(saved, fingerprint)
    // Stored once and deleted since (KEY_TOMBSTONES_STORE): it stays deleted.
    if (await adapter.clientKeyDeleted(profileId, clientKey)) return keyDeletedAnswer()
  }
  const foreign = await foreignLinks(checked.value, profileId)
  if (Object.keys(foreign).length > 0) return refuse(foreign)
  const holdsLoans = await localCategoryHoldsLoans(checked.value.category_id, profileId)
  const loanProblems = validateTransactionLoanFields({
    type: checked.value.type,
    categoryHoldsLoans: holdsLoans,
    personId: checked.value.person_id,
    loanRole: checked.value.loan_role,
  })
  if (Object.keys(loanProblems).length > 0) return refuse(loanProblems)
  // The row the Worker stores, not the body as it came: every field the read schema needs, with
  // its default, and nothing the body made up.
  const now = new Date().toISOString()
  const tx: Record<string, unknown> = {
    ...checked.value,
    profile_id: profileId,
    created_at: now,
    updated_at: now,
    ...(clientKey === null ? {} : { client_key: clientKey, client_key_fingerprint: fingerprint }),
  }
  let id: number
  try {
    id = await adapter.createTransaction(
      tx as unknown as Parameters<typeof adapter.createTransaction>[0]
    )
  } catch (error) {
    // Deleted between the check above and the add, which refused it in its own transaction.
    if (error instanceof ClientKeyDeletedError) return keyDeletedAnswer()
    // Two sends of one key at once (two tabs): the other one stored it, and that row is the answer.
    const saved =
      clientKey === null ? undefined : await adapter.transactionWithClientKey(profileId, clientKey)
    if (saved && fingerprint !== null) return answerForKey(saved, fingerprint)
    throw error
  }
  // Apply auto-apply tag rules to the new row (mirrors the Worker's create path). Fail-soft
  // inside the helper — the transaction is already stored, so tagging must never fail the create.
  const autoTags = await autoApplyTagRules(id, profileId)
  await recalcGoalsByCategory(toCat(tx.category_id))
  // A row typed in under another category than a remembered word it holds stops that word.
  await stopWordsSoftly(profileId, [{ before: null, row: tx }])
  // Normalize like the list endpoint: the client validates this response against the
  // full TransactionSchema.
  return json(
    normalizeTransaction({ id, ...tx, ...(autoTags.length ? { tags: autoTags } : {}) }),
    201
  )
}

export async function transactionsGet(params: Record<string, string>): Promise<Response> {
  const txn = await currentProfileRecord('transactions', idParam(params))
  if (!txn) return notFound('Transaction')
  const db = await getDB()
  const sources = (await db.getAllFromIndex(SOURCES_STORE, 'by_transaction', txn.id)) as Array<
    Record<string, unknown>
  >
  const own = sources.filter((s) => s.profile_id === txn.profile_id && s.status === 'active')
  // A line joined to the row (shared/joinedLines.ts) is listed apart: no row it was built from.
  const joined = await joinedLinesOf([txn.profile_id as number])
  const sourceCount = own.filter((s) => !joined.has(s.id as number)).length
  const joinedLines = own
    .filter((s) => joined.has(s.id as number))
    .sort((a, b) => (a.id as number) - (b.id as number))
    .map((s) => joinedLineView(s as never))
  const cat =
    typeof txn.category_id === 'number' ? await db.get('categories', txn.category_id) : undefined
  const validCat = cat && cat.profile_id === txn.profile_id ? cat : undefined
  const person =
    typeof txn.person_id === 'number'
      ? ((await db.get(PEOPLE_STORE, txn.person_id)) as PersonRecord | undefined)
      : undefined
  const validPerson = person && person.profile_id === txn.profile_id ? person : undefined
  return json(
    normalizeTransaction({
      ...txn,
      source_count: sourceCount,
      joined_lines: joinedLines,
      category: validCat?.name ?? null,
      category_color: validCat?.color ?? null,
      category_holds_loans: Boolean(validCat?.holds_loans),
      person_name: validPerson?.name ?? null,
    })
  )
}

export async function transactionsUpdate(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const id = idParam(params)
  const profileId = await writeProfileIdFromHeaders(headers)
  const before = await currentProfileRecord('transactions', id, profileId)
  if (!before) return notFound('Transaction')
  // Only the fields the body changes, checked as the Worker checks them (shared/
  // transactionSchema.ts). The Transactions form sends every field on every save: a field sent
  // back with the value the row holds is neither checked nor written, so a row saved under older
  // rules can still be edited. An edit that changes how the row moves money is checked against
  // the whole row it leaves behind, as the balances are reversed and applied again from it.
  const checked = checkTransactionEdit(body, before, await transactionDefaults())
  if (!checked.ok) {
    // The router logs this for every body its checks refuse, and the release suite fails a
    // local-first run that shows one (tests/release/release-fixtures.ts). An edit is checked here,
    // against the stored row, so it is said here.
    console.error('[transactionsUpdate] Validation failed', { id, body, fields: checked.fields })
    return refuse(checked.fields)
  }
  const patch = checked.value
  const unlink =
    Boolean(before.transfer_group_id) &&
    Object.entries(patch).some(([k, v]) => v !== undefined && !CROSS_PROFILE_SAFE_EDIT_KEYS.has(k))
  if (
    unlink &&
    (await reversibleGroups([{ id, transfer_group_id: before.transfer_group_id }])).size > 0
  ) {
    return json({ error: CROSS_PROFILE_LEG_CONFLICT }, 409)
  }
  const foreign = await foreignLinks(patch, profileId)
  if (Object.keys(foreign).length > 0) return refuse(foreign)

  const resultingCatId =
    patch.category_id !== undefined ? patch.category_id : toCat(before.category_id)
  const resultingType = patch.type ?? before.type
  const resultingHoldsLoans = await localCategoryHoldsLoans(resultingCatId, profileId)
  // A forgive row keeps its link (the body never sets it) and stays ordinary spending.
  const forgiveProblems = forgiveRowEditProblems({
    forgivesPersonId: before.forgives_person_id,
    type: resultingType,
    categoryHoldsLoans: resultingHoldsLoans,
    accountId: patch.account_id !== undefined ? patch.account_id : before.account_id,
  })
  if (Object.keys(forgiveProblems).length > 0) return refuse(forgiveProblems)
  if (!resultingHoldsLoans) {
    if (
      (patch.person_id !== null && patch.person_id !== undefined) ||
      (patch.loan_role !== null && patch.loan_role !== undefined)
    ) {
      const errs = validateTransactionLoanFields({
        type: resultingType,
        categoryHoldsLoans: false,
        personId: patch.person_id ?? null,
        loanRole: patch.loan_role ?? null,
      })
      if (Object.keys(errs).length > 0) return refuse(errs)
    }
    if (
      before.person_id !== null &&
      before.person_id !== undefined &&
      patch.person_id === undefined
    )
      patch.person_id = null
    if (
      before.loan_role !== null &&
      before.loan_role !== undefined &&
      patch.loan_role === undefined
    )
      patch.loan_role = null
  } else {
    const resultingPersonId =
      patch.person_id !== undefined
        ? patch.person_id
        : ((before.person_id as number | null) ?? null)
    const resultingLoanRole =
      patch.loan_role !== undefined
        ? patch.loan_role
        : ((before.loan_role as LoanRole | null) ?? null)
    const errs = validateTransactionLoanFields({
      type: resultingType,
      categoryHoldsLoans: true,
      personId: resultingPersonId,
      loanRole: resultingLoanRole,
    })
    if (Object.keys(errs).length > 0) return refuse(errs)
  }

  // An edit that names the category makes it the person's, one that names the category the app
  // chose included, as on the Worker (shared/filedBy.ts).
  const confirmed = before.filed_by && namesCategory(body) ? NOT_FILED : {}
  // Nothing to change: a save that changed only the tags, which go in a request of their own.
  if (Object.keys({ ...patch, ...confirmed }).length === 0) return ok()
  // The soft lock (decision 4): an edit that changes a checked period asks first, as on the
  // Worker. The row after the edit is the one updateTransaction stores, its local amount included.
  const local =
    patch.amount_local === undefined && typeof before.amount_local === 'number'
      ? editedLocalAmount(before, patch)
      : undefined
  const after = { ...before, ...patch, ...(local !== undefined ? { amount_local: local } : {}) }
  const locked = await checkedPeriodRefusal(
    localEffects(before as never),
    localEffects(after as never),
    confirmsCheckChange(body)
  )
  if (locked) return json(locked, 409)
  await adapter.updateTransaction(id, {
    ...(unlink ? unlinkedPatch(patch) : patch),
    ...confirmed,
  } as Parameters<typeof adapter.updateTransaction>[1])
  // Recompute both the previous and new category (an edit may re-categorize the tx).
  const oldCat = toCat(before.category_id)
  const newCat = patch.category_id !== undefined ? patch.category_id : oldCat
  await recalcGoalsByCategory(oldCat)
  if (newCat !== oldCat) {
    await recalcGoalsByCategory(newCat)
    // Moved by the person: a remembered word it holds that says otherwise stops.
    await stopWordsSoftly(profileId, [{ before: oldCat, row: { ...before, ...patch } }])
  }
  return ok()
}

export async function transactionsDelete(
  params: Record<string, string>,
  headers?: HeadersInit,
  query?: URLSearchParams,
  body?: unknown
): Promise<Response> {
  const id = idParam(params)
  const profileId = await writeProfileIdFromHeaders(headers)
  const before = await currentProfileRecord('transactions', id, profileId)
  if (!before) return notFound('Transaction')
  if ((await reversibleGroups([{ id, transfer_group_id: before.transfer_group_id }])).size > 0) {
    return json({ error: CROSS_PROFILE_LEG_CONFLICT }, 409)
  }
  // The soft lock (decision 4): a delete that changes a checked period asks first.
  const locked = await checkedPeriodRefusal(
    localEffects(before as never),
    [],
    confirmsCheckChangeQuery(query?.get('confirmCheckChange')) || confirmsCheckChange(body)
  )
  if (locked) return json(locked, 409)
  await adapter.deleteTransaction(id)
  await recalcGoalsByCategory(toCat(before?.category_id))
  return ok()
}

export async function transactionsSummary(): Promise<Response> {
  const txns = await adapter.listTransactions()
  const totalIncome = txns
    .filter((t) => t.type === 'income')
    .reduce((s, t) => s + getAmount(t as unknown as Record<string, unknown>), 0)
  const totalExpenses = txns
    .filter((t) => t.type === 'expense')
    .reduce((s, t) => s + getAmount(t as unknown as Record<string, unknown>), 0)
  return json({ totalIncome, totalExpenses, count: txns.length })
}

// ── Reconciliation ───────────────────────────────────────────────────────────

/**
 * PATCH /transactions/:id/reconcile, as the Worker answers it: the state the body sends
 * (`{ reconciled: true | false }`), so a second send changes nothing; a flip with no body.
 */
export async function reconcileToggle(
  params: Record<string, string>,
  headers?: HeadersInit,
  body?: unknown
): Promise<Response> {
  const asked = (body as { reconciled?: unknown } | null | undefined)?.reconciled
  if (asked !== undefined && asked !== null && ![true, false, 0, 1].includes(asked as never)) {
    return json(
      {
        error: 'Send reconciled as true or false.',
        fields: { reconciled: 'Send reconciled as true or false.' },
      },
      400
    )
  }
  const db = await getDB()
  const profileId = await writeProfileIdFromHeaders(headers)
  const txn = await currentProfileRecord('transactions', idParam(params), profileId)
  if (!txn) return notFound('Transaction')
  const was = txn.reconciled ? 1 : 0
  const next =
    asked === undefined || asked === null ? 1 - was : asked === true || asked === 1 ? 1 : 0
  if (next === was)
    return json({ reconciled: next, reconciled_at: next ? txn.reconciled_at : null })
  txn.reconciled = next
  txn.reconciled_at = next ? new Date().toISOString() : null
  await db.put('transactions', txn)
  return json({ reconciled: txn.reconciled, reconciled_at: txn.reconciled_at })
}

export async function reconcileBulk(body: unknown, headers?: HeadersInit): Promise<Response> {
  if (!body || typeof body !== 'object') return json({ error: 'Invalid data' }, 400)
  const { date_from, date_to } = body as Record<string, unknown>
  const txns = await adapter.listTransactions({
    date_from: date_from as string | undefined,
    date_to: date_to as string | undefined,
  })
  const db = await getDB()
  const pid = await writeProfileIdFromHeaders(headers)
  const now = new Date().toISOString()
  let count = 0
  for (const t of txns) {
    if (t.profile_id !== pid) continue
    if (!t.reconciled) {
      t.reconciled = 1
      t.reconciled_at = now
      await db.put('transactions', t)
      count++
    }
  }
  return json({ message: `${count} transactions reconciled`, count })
}

/**
 * GET /transactions/essentials: the active profile's entries with only what the badges count, as
 * the Worker answers it (worker/src/routes/transactions.ts): the full list enriches every entry
 * with names and tags, and the badges read it again after every write.
 */
export async function transactionEssentials(): Promise<Response> {
  const pid = await adapter.getCurrentProfileId()
  const rows = await adapter.listTransactions({})
  return json(
    rows
      .filter((t) => t.profile_id === pid)
      .map((t) => ({
        id: t.id,
        profile_id: t.profile_id,
        date: t.date,
        type: t.type,
        amount: t.amount,
        amount_local: (t as { amount_local?: number | null }).amount_local ?? null,
        currency: t.currency,
        category_id: t.category_id ?? null,
        account_id: t.account_id ?? null,
        transfer_account_id: t.transfer_account_id ?? null,
        reconciled: Boolean(t.reconciled),
        description: t.description ?? null,
        beneficiary: t.beneficiary ?? null,
        payor: t.payor ?? null,
        notes: t.notes ?? null,
      }))
      .sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1))
  )
}

export async function reconcileSummary(): Promise<Response> {
  const txns = await adapter.listTransactions()
  const reconciled = txns.filter((t) => t.reconciled)
  const unreconciled = txns.filter((t) => !t.reconciled)
  return json({
    reconciled_count: reconciled.length,
    unreconciled_count: unreconciled.length,
    reconciled_total: reconciled.reduce(
      (s, t) => s + getAmount(t as unknown as Record<string, unknown>),
      0
    ),
    unreconciled_total: unreconciled.reduce(
      (s, t) => s + getAmount(t as unknown as Record<string, unknown>),
      0
    ),
  })
}

export async function transactionsBulk(body: unknown, headers?: HeadersInit): Promise<Response> {
  try {
    const db = await getDB()
    const pid = await writeProfileIdFromHeaders(headers)
    const data = body as Record<string, unknown>
    const ids = (data.ids || data.transactionIds) as number[] | undefined
    const action = ((data.action || data._method || 'update') as string).toLowerCase()
    const updateData = (data.data || data) as Record<string, unknown>

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return json({ error: 'No transaction IDs provided' }, 400)
    }
    if (ids.length > 1000) {
      return json({ error: 'Cannot update more than 1000 transactions at once' }, 400)
    }

    if (action === 'delete') {
      // Ownership first, then ONE IndexedDB write transaction for the whole batch. The
      // per-id loop this replaces opened a readwrite transaction per row and reapplied the
      // account-balance deltas each time, so deleting a full page cost 50 of them on the
      // main thread — the "deleting is slow" report. bulkDeleteTransactions does not filter
      // by profile, which is why the ownership pass stays.
      // Deduplicated: the loop this replaces re-read each id AFTER the previous delete had
      // committed, so a repeated id read back undefined and was skipped. Checking ownership
      // up front instead would otherwise count the same row twice.
      const owned: number[] = []
      const halves: { id: number; transfer_group_id?: unknown }[] = []
      const moves: ReturnType<typeof localEffects> = []
      for (const id of new Set(ids)) {
        const tx = await db.get('transactions', id)
        if (tx && tx.profile_id === pid) {
          if (tx.transfer_group_id) halves.push(tx)
          owned.push(id)
          moves.push(...localEffects(tx as never))
        }
      }
      if ((await reversibleGroups(halves)).size > 0) {
        return json({ error: CROSS_PROFILE_LEG_CONFLICT }, 409)
      }
      // The soft lock (decision 4), over the whole selection before anything is written.
      const locked = await checkedPeriodRefusal(moves, [], confirmsCheckChange(data))
      if (locked) return json(locked, 409)
      // The count is of the rows deleted, as the Worker answers it.
      const deleted = owned.length > 0 ? await adapter.bulkDeleteTransactions(owned) : 0
      return json({ ok: true, deleted })
    }

    if (action === 'update') {
      if (!updateData || typeof updateData !== 'object') {
        return json({ error: 'No update data provided' }, 400)
      }
      // Category ownership is the same for the whole batch — check it once, before any write.
      if (
        'category_id' in updateData &&
        !(await currentProfileOwns('categories', updateData.category_id, pid))
      ) {
        return json({ error: 'Category does not belong to this profile' }, 400)
      }
      const bulkTargetCatHoldsLoans =
        'category_id' in updateData
          ? await localCategoryHoldsLoans(toCat(updateData.category_id), pid)
          : null
      const allowedFields = [
        'category_id',
        'type',
        'description',
        'beneficiary',
        'payor',
        'notes',
        'reconciled',
      ]
      // Pass 1 — validate every affected row against the shared invariant and stage its patch.
      // The bulk is all-or-nothing: one invariant-violating row (e.g. a legacy malformed row
      // swept into the selection) rejects the WHOLE request before any write, so we never
      // partially apply and leave earlier rows mutated (audit H-02). Mirrors the Worker bulk
      // path and the single-update handler, which validate the resulting row too.
      const staged: {
        id: number
        patch: Record<string, unknown>
        before: Record<string, unknown>
      }[] = []
      const halves: { id: number; transfer_group_id?: unknown }[] = []
      const movesBefore: ReturnType<typeof localEffects> = []
      const movesAfter: ReturnType<typeof localEffects> = []
      for (const id of ids) {
        const tx = await db.get('transactions', id)
        if (!tx || tx.profile_id !== pid) continue
        const patch: Record<string, unknown> = {}
        for (const field of allowedFields) {
          if (field in updateData) {
            if (field === 'reconciled') {
              patch.reconciled = updateData.reconciled ? 1 : 0
            } else if (field === 'type') {
              const t = updateData.type as string
              if (t === 'transfer') {
                return json(
                  { error: 'Bulk conversion to transfer requires choosing two accounts' },
                  400
                )
              }
              if (!['income', 'expense', 'deduction'].includes(t)) continue
              patch.type = t
            } else {
              patch[field] = updateData[field]
            }
          }
        }
        if (Object.keys(patch).length > 0) {
          // A forgive row stays ordinary spending (shared/peopleForgive.ts), as on a single edit.
          const forgiveProblems = forgiveRowEditProblems({
            forgivesPersonId: tx.forgives_person_id,
            type: patch.type ?? tx.type,
            categoryHoldsLoans: 'category_id' in patch && Boolean(bulkTargetCatHoldsLoans),
          })
          if (Object.keys(forgiveProblems).length > 0) return refuse(forgiveProblems)
          if (patch.type !== undefined && tx.type === 'transfer') {
            patch.transfer_account_id = null
          }
          // The person's from now on, the app's own choice picked again included.
          if ('category_id' in patch) Object.assign(patch, NOT_FILED)
          if ('category_id' in patch && !bulkTargetCatHoldsLoans) {
            patch.person_id = null
            patch.loan_role = null
          }
          if (patch.type === 'transfer' || patch.type === 'deduction') {
            patch.person_id = null
            patch.loan_role = null
          } else if (
            patch.type === 'income' &&
            tx.loan_role === 'lent' &&
            !('loan_role' in patch)
          ) {
            patch.loan_role = null
          } else if (
            patch.type === 'expense' &&
            tx.loan_role === 'borrowed' &&
            !('loan_role' in patch)
          ) {
            patch.loan_role = null
          }
          const invariantError = transactionInvariantError({ ...tx, ...patch })
          if (invariantError) return json({ error: invariantError }, 400)
          const unlink =
            Boolean(tx.transfer_group_id) &&
            Object.keys(patch).some((k) => !CROSS_PROFILE_SAFE_EDIT_KEYS.has(k))
          if (unlink) halves.push(tx)
          staged.push({ id, patch: unlink ? unlinkedPatch(patch) : patch, before: tx })
          movesBefore.push(...localEffects(tx as never))
          movesAfter.push(...localEffects({ ...tx, ...patch } as never))
        }
      }
      // A half whose transfer can still be reversed refuses the whole request, before any write.
      if ((await reversibleGroups(halves)).size > 0) {
        return json({ error: CROSS_PROFILE_LEG_CONFLICT }, 409)
      }
      // The soft lock (decision 4), over the whole selection before anything is written.
      const locked = await checkedPeriodRefusal(movesBefore, movesAfter, confirmsCheckChange(data))
      if (locked) return json(locked, 409)
      // Pass 2 — every staged row passed validation, so apply them.
      let updated = 0
      for (const { id, patch } of staged) {
        await adapter.updateTransaction(id, patch)
        updated++
      }
      // Rows the person moved stop a remembered word that says otherwise, as on the Worker.
      await stopWordsSoftly(
        pid,
        staged
          .filter(({ patch }) => 'category_id' in patch)
          .map(({ patch, before }) => ({
            before: toCat(before.category_id),
            row: { ...before, ...patch },
          }))
      )
      return json({ ok: true, updated })
    }

    return json({ error: `Unknown action: ${action}` }, 400)
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

export async function transactionsMarkLoan(
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const db = await getDB()
  const pid = await writeProfileIdFromHeaders(headers)
  const b =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {}
  const rawIds = b.ids ?? b.transactionIds
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return json({ error: 'No transaction IDs provided' }, 400)
  }
  if (rawIds.length > 1000) {
    return json({ error: 'Cannot update more than 1000 transactions at once' }, 400)
  }
  const uniqueIds = [
    ...new Set(
      rawIds
        .map((x) => (typeof x === 'number' ? x : parseInt(String(x), 10)))
        .filter((n) => Number.isInteger(n) && n > 0)
    ),
  ]
  if (uniqueIds.length === 0) {
    return json({ error: 'No valid transaction IDs provided' }, 400)
  }

  const roleRead = readLoanRole(b.loan_role)
  if ('error' in roleRead) return refuse({ loan_role: roleRead.error })
  const explicitRole: LoanRole | null = roleRead.value

  const cats = await db.getAllFromIndex('categories', 'by_profile', pid)
  const loanCatIds = new Set(cats.filter((c) => Boolean(c.holds_loans)).map((c) => Number(c.id)))

  const rows: Record<string, any>[] = []
  for (const id of uniqueIds) {
    const tx = await db.get('transactions', id)
    if (tx && tx.profile_id === pid) rows.push(tx)
  }
  if (rows.length === 0) {
    return json({ error: 'No matching transactions found' }, 404)
  }

  for (const row of rows) {
    // A forgive row stays spending: moving it into loans would count it twice.
    if (row.forgives_person_id !== null && row.forgives_person_id !== undefined) {
      return refuse({ ids: FORGIVE_MESSAGES.rowForgives })
    }
    if (row.type !== 'expense' && row.type !== 'income') {
      return json(
        {
          error:
            'Only money out (expense) and money in (income) transactions can be marked as loans.',
        },
        400
      )
    }
    if (explicitRole) {
      const errs = validateTransactionLoanFields({
        type: row.type,
        categoryHoldsLoans: true,
        personId: null,
        loanRole: explicitRole,
      })
      if (Object.keys(errs).length > 0) return refuse(errs)
    }
  }

  const halves = rows
    .filter((r) => Boolean(r.transfer_group_id))
    .map((r) => ({ id: r.id, transfer_group_id: r.transfer_group_id }))
  if ((await reversibleGroups(halves)).size > 0) {
    return json({ error: CROSS_PROFILE_LEG_CONFLICT }, 409)
  }

  let resolvedPerson: PersonRecord | null = null
  if (b.person_id !== undefined && b.person_id !== null && b.person_id !== '') {
    const personId =
      typeof b.person_id === 'number'
        ? b.person_id
        : typeof b.person_id === 'string'
          ? Number(b.person_id.trim())
          : Number.NaN
    if (!Number.isInteger(personId) || personId <= 0) {
      return refuse({ person_id: PERSON_MESSAGES.person })
    }
    const found = (await db.get(PEOPLE_STORE, personId)) as PersonRecord | undefined
    if (!found || found.profile_id !== pid) {
      return refuse({ person_id: PERSON_MESSAGES.person })
    }
    resolvedPerson = found
  } else if (typeof b.person_name === 'string' && b.person_name.trim() !== '') {
    const res = await findOrCreateLocalPerson(pid, b.person_name)
    if ('errorResponse' in res) return res.errorResponse
    resolvedPerson = res
  }

  const needsExpenseCat = rows.some(
    (r) =>
      r.type === 'expense' && !(typeof r.category_id === 'number' && loanCatIds.has(r.category_id))
  )
  const needsIncomeCat = rows.some(
    (r) =>
      r.type === 'income' && !(typeof r.category_id === 'number' && loanCatIds.has(r.category_id))
  )
  // Ensure expense then income loan categories sequentially so both get distinct non-clashing names.
  const expenseLoanCatId = needsExpenseCat ? await ensureLoanCategoryLocal(pid, 'expense') : null
  const incomeLoanCatId = needsIncomeCat ? await ensureLoanCategoryLocal(pid, 'income') : null
  const fallbackCurrency = await ensureBaseCurrency(undefined, false)

  let inferredRoles: Map<number, LoanRole> | null = null
  if (!explicitRole && resolvedPerson) {
    const existingRows = await loadLocalPersonExistingLoanRows(pid, resolvedPerson)
    inferredRoles = assignChronologicalLoanRoles(
      existingRows,
      rows.map((r) => ({
        id: Number(r.id),
        date: String(r.date ?? ''),
        type: String(r.type ?? 'expense'),
        amount: Number(r.amount) || 0,
        currency: (r.currency as string | null) ?? fallbackCurrency,
      })),
      fallbackCurrency
    )
  }

  const affectedCategories = new Set<number>()
  const updatesOut: Array<{
    id: number
    category_id: number
    person_id: number | null
    loan_role: LoanRole
  }> = []
  const now = new Date().toISOString()
  const writeTx = db.transaction(['transactions'], 'readwrite')
  const txStore = writeTx.objectStore('transactions')
  for (const row of rows) {
    const alreadyLoan = typeof row.category_id === 'number' && loanCatIds.has(row.category_id)
    const targetCatId = alreadyLoan
      ? Number(row.category_id)
      : row.type === 'expense'
        ? (expenseLoanCatId as number)
        : (incomeLoanCatId as number)
    const role: LoanRole =
      explicitRole ??
      inferredRoles?.get(Number(row.id)) ??
      (row.type === 'expense' ? 'lent' : 'borrowed')

    if (typeof row.category_id === 'number') affectedCategories.add(row.category_id)
    affectedCategories.add(targetCatId)

    const updatedRow = {
      ...row,
      category_id: targetCatId,
      ...NOT_FILED,
      person_id: resolvedPerson?.id ?? null,
      loan_role: role,
      ...(row.transfer_group_id ? { transfer_group_id: null, transfer_role: null } : {}),
      updated_at: now,
    }
    await txStore.put(updatedRow as never)
    updatesOut.push({
      id: Number(row.id),
      category_id: targetCatId,
      person_id: resolvedPerson?.id ?? null,
      loan_role: role,
    })
  }
  await writeTx.done

  for (const catId of affectedCategories) await recalcGoalsByCategory(catId)

  return json({
    ok: true,
    updated: updatesOut.length,
    person: resolvedPerson,
    person_id: resolvedPerson?.id ?? null,
    person_name: resolvedPerson?.name ?? null,
    rows: updatesOut,
  })
}

export async function reconcileBatch(body: unknown, headers?: HeadersInit): Promise<Response> {
  if (!body || typeof body !== 'object') return json({ error: 'Invalid data' }, 400)
  const ids = (body as Record<string, unknown>).transaction_ids as number[]
  if (!Array.isArray(ids)) return json({ error: 'transaction_ids array required' }, 400)
  const db = await getDB()
  const pid = await writeProfileIdFromHeaders(headers)
  const now = new Date().toISOString()
  let updated = 0
  for (const id of ids) {
    const txn = await db.get('transactions', id)
    if (txn && txn.profile_id === pid && !txn.reconciled) {
      txn.reconciled = 1
      txn.reconciled_at = now
      await db.put('transactions', txn)
      updated++
    }
  }
  return json({ message: `${updated} transactions reconciled`, updated })
}
