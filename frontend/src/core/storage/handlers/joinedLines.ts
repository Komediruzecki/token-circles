/**
 * A line joined to a payment the person added (shared/joinedLines.ts), in local-first: Separate,
 * and what undoing an import does to the lines joined to its rows, as on the Worker
 * (worker/src/joined-lines.ts). The import writes joins itself (importFlow.ts importExecute).
 */
import { filedColumns } from '../../../../../shared/filedBy'
import { planImport } from '../../../../../shared/importPlan'
import {
  categoryGivenBack,
  isJoined,
  JOIN_KIND,
  JOINED_STATUS,
  joinedSourceIds,
  readSeparateSource,
  SEPARATED_STATUS,
} from '../../../../../shared/joinedLines'
import { SEPARATE_MESSAGES } from '../../../../../shared/joinedLines.messages'
import { ROW_GUARD_MESSAGES } from '../../../../../shared/rowGuard'
import {
  readReviewDetail,
  rebuiltRow,
  rebuiltRowCategory,
  sourceRowFields,
} from '../../../../../shared/transferReviews'
import { localToday } from '../../../utils/period'
import { getLocalCurrency } from '../../api'
import { getDB, REVIEWS_STORE, SOURCES_STORE } from '../idb'
import { adapter, idParam, json, writeProfileIdFromHeaders } from './helpers'
import { rereadEnv } from './transferReviews'
import type { FiledMark } from '../../../../../shared/filedBy'
import type { PlannedRow } from '../../../../../shared/importPlan'
import type { SeparateResult } from '../../../../../shared/joinedLines'
import type { ReviewSource, TransferReviewRow } from '../../../../../shared/transferReviews'
import type { RereadEnv } from './transferReviews'

type Row = Record<string, any>

/** The sources of `pids` that are lines joined to a row. */
export async function joinedLinesOf(pids: readonly number[]): Promise<Set<number>> {
  const db = await getDB()
  const records = (
    await Promise.all(pids.map((pid) => db.getAllFromIndex(REVIEWS_STORE, 'by_profile', pid)))
  ).flat() as Row[]
  return joinedSourceIds(records)
}

/** The line read again as an import reads it today, filed as the import that joined it would. */
function lineRow(
  env: RereadEnv,
  line: ReviewSource,
  record: TransferReviewRow,
  transactionId: number
): { row: PlannedRow; categoryId: number | null; filed: FiledMark | null } | null {
  const reread = planImport(
    [sourceRowFields(line)],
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
      transferRules: env.transferRules,
      subAccountPhrases: env.options.subAccountPhrases,
    }
  )
  const row = rebuiltRow(reread, transactionId)
  if ('error' in row) return null
  const second = readReviewDetail(record.detail).second ?? null
  const category = rebuiltRowCategory({ second }, row, null, env.categories)
  return { row, categoryId: category.category_id, filed: category.filed }
}

const accountOf = (ref: PlannedRow['account']): number | null =>
  ref !== null && 'id' in ref ? ref.id : null

/** The line's own row, in the line's import. */
function lineRecord(
  pid: number,
  line: ReviewSource,
  read: { row: PlannedRow; categoryId: number | null; filed: FiledMark | null },
  now: string
): Row {
  const { row } = read
  return {
    profile_id: pid,
    type: row.type,
    description: row.description,
    date: row.date,
    amount: row.amount,
    amount_local: row.amountLocal,
    currency: row.currency,
    exchange_rate: row.exchangeRate,
    category_id: read.categoryId,
    ...filedColumns(read.filed, read.categoryId),
    notes: row.notes,
    beneficiary: row.beneficiary,
    payor: row.payor,
    means_of_payment: row.meansOfPayment,
    account_id: accountOf(row.account),
    transfer_account_id: accountOf(row.transferAccount) ?? undefined,
    import_id: line.import_id ?? null,
    transfer_date: null,
    reconciled: 0,
    reconciled_at: null,
    transfer_reconciled: 0,
    transfer_reconciled_at: null,
    created_at: now,
  }
}

/** The person's row with the category it had before the line gave it one, or null to keep it. */
function givenBack(record: TransferReviewRow, row: Row, now: string): Row | null {
  const back = categoryGivenBack(readReviewDetail(record.detail), row)
  if (!back) return null
  return {
    ...row,
    category_id: back.categoryId,
    ...filedColumns(back.filed, back.categoryId),
    updated_at: now,
  }
}

/** The joined record of the line `sourceId` on `transactionId`, else of its newest line. */
async function joinedRecordOf(
  pid: number,
  transactionId: number,
  sourceId: number | null
): Promise<TransferReviewRow | null> {
  const db = await getDB()
  const rows = ((await db.getAllFromIndex(REVIEWS_STORE, 'by_first', transactionId)) as Row[])
    .filter((row) => row.profile_id === pid && isJoined(row))
    .filter((row) => sourceId === null || row.second_source_id === sourceId)
  rows.sort((a, b) => b.id - a.id)
  return (rows[0] as TransferReviewRow | undefined) ?? null
}

// ── POST /transactions/:id/separate ──
export async function transactionSeparate(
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
    return json({ error: SEPARATE_MESSAGES.notFound({ id }) }, 404)
  }
  const record = await joinedRecordOf(pid, id, readSeparateSource(sent))
  const line =
    record && record.second_source_id !== null
      ? ((await db.get(SOURCES_STORE, record.second_source_id)) as ReviewSource | undefined)
      : undefined
  if (!record || !line || line.transaction_id !== id || line.status !== 'active') {
    return json({ error: SEPARATE_MESSAGES.notJoined({ id }) }, 409)
  }
  const read = lineRow(await rereadEnv(pid), line, record, id)
  if (!read) return json({ error: SEPARATE_MESSAGES.unreadable({ id }) }, 422)
  const result: SeparateResult = {
    dry_run: dryRun,
    transaction_id: id,
    separated_transaction_id: null,
    source_id: line.id,
    row: {
      type: read.row.type,
      date: read.row.date,
      description: read.row.description,
      amount: read.row.amount,
      currency: read.row.currency,
      account_id: accountOf(read.row.account),
      transfer_account_id: accountOf(read.row.transferAccount),
      category_id: read.categoryId,
    },
  }
  if (dryRun) return json(result)
  const now = new Date().toISOString()
  const tx = db.transaction(['transactions', SOURCES_STORE, REVIEWS_STORE], 'readwrite')
  const sourceStore = tx.objectStore(SOURCES_STORE)
  const reviewStore = tx.objectStore(REVIEWS_STORE)
  // Read again inside the write, as the Worker's statements check them: another device may have
  // separated the line, or deleted the row, since.
  const again = (await sourceStore.get(line.id)) as Row | undefined
  const stillJoined = (await reviewStore.get(record.id)) as Row | undefined
  const rowThere = (await tx.objectStore('transactions').get(id)) as Row | undefined
  if (
    !rowThere ||
    again?.transaction_id !== id ||
    again.status !== 'active' ||
    !stillJoined ||
    !isJoined(stillJoined)
  ) {
    tx.abort()
    await tx.done.catch(() => undefined)
    return json({ error: ROW_GUARD_MESSAGES.changed }, 409)
  }
  const separatedId = (await tx
    .objectStore('transactions')
    .add(lineRecord(pid, line, read, now))) as number
  await sourceStore.put({ ...again, transaction_id: separatedId, updated_at: now })
  const back = givenBack(record, rowThere, now)
  if (back) await tx.objectStore('transactions').put(back)
  await reviewStore.put({
    ...stillJoined,
    status: SEPARATED_STATUS,
    second_transaction_id: separatedId,
    decided_at: now,
  })
  await tx.done
  await adapter.recomputeBalances(pid)
  return json({ ...result, separated_transaction_id: separatedId })
}

/**
 * Before an import is undone, as on the Worker (separateJoinsOfImport): each line of another import
 * joined to one of its rows gets its own row, filed as its import filed it, and the record goes
 * with the row. `changed`: whether a row was added.
 */
export async function separateJoinsOfImport(
  pid: number,
  importId: string
): Promise<{ changed: boolean; changedElsewhere: boolean }> {
  const db = await getDB()
  const records = ((await db.getAllFromIndex(REVIEWS_STORE, 'by_profile', pid)) as Row[]).filter(
    (row) => row.kind === JOIN_KIND && row.status === JOINED_STATUS
  ) as TransferReviewRow[]
  const work: Array<{
    record: TransferReviewRow
    line: ReviewSource
    read: NonNullable<ReturnType<typeof lineRow>>
  }> = []
  // This import's lines on rows of another: those rows get their category back.
  const backs: TransferReviewRow[] = []
  let env: RereadEnv | null = null
  for (const record of records) {
    const transactionId = record.first_transaction_id
    if (transactionId === null || record.second_source_id === null) continue
    const row = (await db.get('transactions', transactionId)) as Row | undefined
    if (!row || row.profile_id !== pid) continue
    const line = (await db.get(SOURCES_STORE, record.second_source_id)) as ReviewSource | undefined
    if (!line || line.transaction_id !== transactionId) continue
    if (line.import_id === importId) {
      if (row.import_id !== importId) backs.push(record)
      continue
    }
    if (row.import_id !== importId) continue
    env ??= await rereadEnv(pid)
    const read = lineRow(env, line, record, transactionId)
    if (read) work.push({ record, line, read })
  }
  if (work.length === 0 && backs.length === 0) return { changed: false, changedElsewhere: false }
  const now = new Date().toISOString()
  const tx = db.transaction(['transactions', SOURCES_STORE, REVIEWS_STORE], 'readwrite')
  for (const record of backs) {
    const row = (await tx.objectStore('transactions').get(record.first_transaction_id!)) as
      Row | undefined
    const back = row ? givenBack(record, row, now) : null
    if (back) await tx.objectStore('transactions').put(back)
  }
  for (const { record, line, read } of work) {
    const again = (await tx.objectStore(SOURCES_STORE).get(line.id)) as Row | undefined
    if (again?.transaction_id !== record.first_transaction_id || again.status !== 'active') {
      tx.abort()
      await tx.done.catch(() => undefined)
      return { changed: false, changedElsewhere: true }
    }
    const separatedId = (await tx
      .objectStore('transactions')
      .add(lineRecord(pid, line, read, now))) as number
    await tx
      .objectStore(SOURCES_STORE)
      .put({ ...again, transaction_id: separatedId, updated_at: now })
    await tx.objectStore(REVIEWS_STORE).delete(record.id)
  }
  await tx.done
  return { changed: true, changedElsewhere: false }
}
