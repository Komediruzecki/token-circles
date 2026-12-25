// Rows waiting at a balance check (L4a, shared/checkedPeriod.ts), in local-first: the list, Import
// anyway and Skip, as the Worker serves them (worker/src/checked-period.ts).
import {
  ANCHOR_CHECK_CHANGES,
  CHECK_NOT_YOURS,
  checkChangeMessage,
  sumChanges,
  sumMoves,
} from '../../../../../shared/balanceAnchors'
import {
  CHECKED_PERIOD_KIND,
  CHECKED_PERIOD_MESSAGES,
  checkedPeriodList,
  chosenItems,
  countOutcomes,
  emptyCheckedPeriodResult,
  listForAccount,
  NOT_WAITING,
  readCheckedPeriodDetail,
  readCheckedPeriodRequest,
  REPLAY_MAPPING,
  replayGroups,
  replayRows,
} from '../../../../../shared/checkedPeriod'
import { refusalOf } from '../../../../../shared/refusal'
import { ROW_GUARD_MESSAGES } from '../../../../../shared/rowGuard'
import { minimalTombstone } from '../../../../../shared/transactionSources'
import { getDB, REVIEWS_STORE, SOURCES_STORE } from '../idb'
import { json, writeProfileIdFromHeaders } from './helpers'
import { importExecute } from './importFlow'
import { waitingLedger } from './waitingLedger'
import type { AnchorChange, AnchorMove } from '../../../../../shared/balanceAnchors'
import type {
  CheckedPeriodRequest,
  CheckedPeriodResult,
  HeldSource,
  ReplayItem,
} from '../../../../../shared/checkedPeriod'
import type { TransferReviewRow } from '../../../../../shared/transferReviews'

type Row = Record<string, any>

async function accountNames(pid: number): Promise<(id: number | null) => string | null> {
  const accounts = (await (await getDB()).getAllFromIndex('accounts', 'by_profile', pid)) as Row[]
  const names = new Map(accounts.map((a) => [a.id as number, String(a.name ?? '')]))
  return (id) => (id === null ? null : (names.get(id) ?? null))
}

async function openItems(pid: number): Promise<TransferReviewRow[]> {
  const rows = (await (
    await getDB()
  ).getAllFromIndex(REVIEWS_STORE, 'by_profile', pid)) as TransferReviewRow[]
  return rows
    .filter((row) => row.kind === CHECKED_PERIOD_KIND && row.status === 'open')
    .sort((a, b) => a.id - b.id)
}

// ── GET /transfer-reviews/checked-period ──
export async function checkedPeriodListHandler(
  query: URLSearchParams,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const raw = query.get('account_id')
  const accountId = raw === null || raw === '' ? null : Number(raw)
  if (accountId !== null && (!Number.isSafeInteger(accountId) || accountId <= 0)) {
    return json({ error: CHECKED_PERIOD_MESSAGES.account }, 400)
  }
  const items = await openItems(pid)
  const list = checkedPeriodList(items, await accountNames(pid), await waitingLedger(pid, items))
  return json(accountId === null ? list : listForAccount(list, accountId))
}

async function chosen(
  pid: number,
  request: CheckedPeriodRequest
): Promise<TransferReviewRow[] | { error: string }> {
  const items = chosenItems(await openItems(pid), request)
  const missing = request.ids?.find((id) => !items.some((item) => item.id === id))
  if (missing !== undefined) return { error: CHECKED_PERIOD_MESSAGES.notFound({ id: missing }) }
  return items
}

async function heldSources(
  pid: number,
  items: readonly TransferReviewRow[]
): Promise<Map<number, HeldSource>> {
  const db = await getDB()
  const out = new Map<number, HeldSource>()
  for (const item of items) {
    if (item.first_source_id === null) continue
    const source = (await db.get(SOURCES_STORE, item.first_source_id)) as Row | undefined
    if (source?.profile_id !== pid || source.status !== 'held') continue
    out.set(source.id as number, {
      id: source.id as number,
      import_id: (source.import_id as string | null) ?? null,
      kind: (source.kind as string | null) ?? null,
      source_ref: (source.source_ref as string | null) ?? null,
      raw_row: (source.raw_row as string | null) ?? null,
      occurrence: typeof source.occurrence === 'number' ? source.occurrence : null,
    })
  }
  return out
}

/** One replay group sent to the import executor, as the Import page would send its rows. */
async function runGroup(
  profileId: number,
  group: readonly ReplayItem[],
  dryRun: boolean,
  confirm: boolean,
  check: CheckedPeriodRequest['check']
): Promise<{ status: number; body: Row }> {
  const rows = replayRows(group)
  const [first] = group
  const { reading } = first!.detail
  const res = await importExecute(
    {
      rows: rows.map((row) => row.cells),
      mapping: REPLAY_MAPPING,
      categoryTypes: reading.categoryTypes ?? {},
      pickedCategoryTypes: reading.pickedCategoryTypes ?? undefined,
      accountTypes: reading.accountTypes ?? {},
      approvedCategories: reading.approvedCategories ?? undefined,
      defaultCurrency: reading.defaultCurrency || undefined,
      handling: reading.handling,
      importId: first!.source.import_id,
      source: {
        kind: first!.source.kind ?? 'csv',
        ref: first!.source.source_ref ?? '',
        statement: reading.statement,
      },
      sourceRows: rows.map((row) => row.sourceRow),
      occurrences: rows.map((row) => row.occurrence),
      statementAccounts: reading.statement ? rows.map((row) => row.statementAccount ?? '') : null,
      statementBanks: reading.statement ? rows.map((row) => row.statementBank ?? '') : null,
      categoryGuesses: reading.statement ? rows.map((row) => row.categoryGuess) : null,
      categoryChoices: rows.map((row) => row.categoryChoice),
      account_id: reading.defaultAccountId,
      dry_run: dryRun,
    },
    undefined,
    { profileId, sourceIds: group.map((item) => item.source.id), confirm, check }
  )
  return { status: res.status, body: (await res.json()) as Row }
}

const indicesOf = (value: unknown): Set<number> =>
  new Set(Array.isArray(value) ? value.map(Number) : [])

// ── POST /transfer-reviews/checked-period/import — Import anyway ──
export async function checkedPeriodImport(body: unknown, headers?: HeadersInit): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const read = readCheckedPeriodRequest(body)
  if (!read.ok) return json(refusalOf(read.fields), 400)
  const request = read.value
  const items = await chosen(pid, request)
  if ('error' in items) return json(items, 404)
  const result = emptyCheckedPeriodResult(request.dryRun)
  const sources = await heldSources(pid, items)
  const ready: ReplayItem[] = []
  for (const review of items) {
    const source = review.first_source_id === null ? undefined : sources.get(review.first_source_id)
    if (!source) {
      result.refused.push({
        id: review.id,
        error: CHECKED_PERIOD_MESSAGES.notOpen({ id: review.id }),
      })
      continue
    }
    ready.push({ review, source, detail: readCheckedPeriodDetail(review.detail) })
  }
  const groups = replayGroups(ready)
  // Moving the checks with the rows, as on the Worker: refused as a whole, before anything is
  // written, when a check that would move is not the person's own.
  if (request.check === 'move') {
    for (const group of groups) {
      const preview = await runGroup(pid, group, true, false, 'move')
      if (preview.status === 409 && preview.body.code === CHECK_NOT_YOURS) {
        return json(preview.body, 409)
      }
    }
  }
  // The soft lock over the whole request first, as on the Worker: a dry run of every group, and
  // one question about what they change together.
  let confirmed = request.confirm
  if (request.check !== 'move' && !request.dryRun && !request.confirm) {
    const changes: AnchorChange[] = []
    const asks: AnchorChange[] = []
    for (const group of groups) {
      const preview = await runGroup(pid, group, true, false, 'keep')
      if (preview.status !== 200) continue
      changes.push(...((preview.body.check_changes as AnchorChange[] | undefined) ?? []))
      asks.push(...((preview.body.check_asks as AnchorChange[] | undefined) ?? []))
    }
    const asked = sumChanges(asks)
    if (asked.length > 0) {
      const error = checkChangeMessage(asked)
      return json({ error, code: ANCHOR_CHECK_CHANGES, changes: sumChanges(changes) }, 409)
    }
    // Groups that cancel each other out change no check, so none of them asks alone below.
    confirmed = asks.length > 0
  }
  const changes: AnchorChange[] = []
  const moves: AnchorMove[] = []
  for (const group of groups) {
    const ran = await runGroup(pid, group, request.dryRun, confirmed, request.check)
    if (ran.status === 409 && ran.body.code === NOT_WAITING) {
      // Another request ended their wait first: nothing of this group was written.
      for (const item of group) {
        result.refused.push({
          id: item.review.id,
          error: CHECKED_PERIOD_MESSAGES.notOpen({ id: item.review.id }),
        })
      }
      continue
    }
    if (ran.status !== 200) {
      const error =
        ran.status === 409 &&
        ran.body.code !== ANCHOR_CHECK_CHANGES &&
        ran.body.code !== CHECK_NOT_YOURS
          ? ROW_GUARD_MESSAGES.changed
          : String(ran.body.error ?? ROW_GUARD_MESSAGES.changed)
      for (const item of group) result.refused.push({ id: item.review.id, error })
      continue
    }
    changes.push(...((ran.body.check_changes as AnchorChange[] | undefined) ?? []))
    moves.push(...((ran.body.check_moves as AnchorMove[] | undefined) ?? []))
    const imported = indicesOf(ran.body.imported_indices)
    const linked = indicesOf(ran.body.linked_indices)
    // A row the app holds already, or one that booked a pending row it holds: its wait ends.
    const duplicates = new Set([
      ...indicesOf(ran.body.duplicate_indices),
      ...indicesOf(ran.body.booked_indices),
    ])
    const skipped = new Map(
      ((ran.body.skipped_items as Array<{ index: number; reason: string }> | undefined) ?? []).map(
        (s) => [s.index, s.reason]
      )
    )
    group.forEach((item, index) => {
      const outcome = imported.has(index)
        ? 'imported'
        : linked.has(index)
          ? 'linked'
          : duplicates.has(index)
            ? 'already_in'
            : null
      if (outcome) result.items.push({ id: item.review.id, outcome })
      else {
        result.refused.push({
          id: item.review.id,
          error: skipped.get(index) ?? CHECKED_PERIOD_MESSAGES.notOpen({ id: item.review.id }),
        })
      }
    })
  }
  const answer: CheckedPeriodResult & { check_changes?: AnchorChange[] } = countOutcomes(result)
  if (request.dryRun) answer.check_changes = sumChanges(changes)
  if (request.check === 'move') answer.check_moves = sumMoves(moves)
  answer.balances = await balancesOf(pid, items)
  return json(answer)
}

/** The balance of each account the items touch, as it is now, as on the Worker. */
async function balancesOf(
  pid: number,
  items: readonly TransferReviewRow[]
): Promise<NonNullable<CheckedPeriodResult['balances']>> {
  const ids = new Set(
    items.flatMap((item) =>
      [item.proposed_from_account_id, item.proposed_to_account_id].filter(
        (id): id is number => typeof id === 'number'
      )
    )
  )
  const accounts = (await (await getDB()).getAllFromIndex('accounts', 'by_profile', pid)) as Row[]
  return accounts
    .filter((a) => ids.has(a.id as number))
    .sort((a, b) => (a.id as number) - (b.id as number))
    .map((a) => ({
      account_id: a.id as number,
      account: String(a.name ?? ''),
      balance: Math.round((Number(a.balance) || 0) * 100) / 100,
    }))
}

// ── POST /transfer-reviews/checked-period/skip — Skip ──
export async function checkedPeriodSkip(body: unknown, headers?: HeadersInit): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const read = readCheckedPeriodRequest(body)
  if (!read.ok) return json(refusalOf(read.fields), 400)
  const request = read.value
  const items = await chosen(pid, request)
  if ('error' in items) return json(items, 404)
  const result = emptyCheckedPeriodResult(request.dryRun)
  if (request.dryRun) {
    const sources = await heldSources(pid, items)
    for (const item of items) {
      if (item.first_source_id !== null && sources.has(item.first_source_id)) {
        result.items.push({ id: item.id, outcome: 'skipped' })
      } else {
        result.refused.push({
          id: item.id,
          error: CHECKED_PERIOD_MESSAGES.notOpen({ id: item.id }),
        })
      }
    }
    return json(countOutcomes(result))
  }
  // Each held source becomes a deleted row's tombstone and its item goes, in one transaction.
  const db = await getDB()
  const tx = db.transaction([SOURCES_STORE, REVIEWS_STORE], 'readwrite')
  const now = new Date().toISOString()
  for (const item of items) {
    const source =
      item.first_source_id === null
        ? undefined
        : ((await tx.objectStore(SOURCES_STORE).get(item.first_source_id)) as Row | undefined)
    const stored = (await tx.objectStore(REVIEWS_STORE).get(item.id)) as Row | undefined
    if (source?.profile_id !== pid || source.status !== 'held' || stored?.status !== 'open') {
      result.refused.push({ id: item.id, error: CHECKED_PERIOD_MESSAGES.notOpen({ id: item.id }) })
      continue
    }
    await tx
      .objectStore(SOURCES_STORE)
      .put(minimalTombstone({ ...source, status: 'deleted', updated_at: now }))
    await tx.objectStore(REVIEWS_STORE).delete(item.id)
    result.items.push({ id: item.id, outcome: 'skipped' })
  }
  await tx.done
  return json(countOutcomes(result))
}
