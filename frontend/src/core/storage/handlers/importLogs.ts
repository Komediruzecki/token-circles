/**
 * Import session log handlers — IndexedDB-backed (mirrors worker migrations 0014 and 0038).
 * One row per successful import: counts + a JSON details blob with created names, and the bank
 * formats the session read (shared/bankFormats.ts).
 */
import { storedBankFormats } from '../../../../../shared/bankFormats'
import { NOT_FOUND } from '../../../../../shared/notFound.messages'
import { ROW_GUARD_MESSAGES } from '../../../../../shared/rowGuard'
import {
  dropPaymentsOfDeleted,
  getDB,
  PAYMENT_STORES,
  paymentStoresOf,
  removeSourcesOfImport,
  SOURCES_STORE,
} from '../idb'
import { adapter, idParam, json, writeProfileIdFromHeaders } from './helpers'
import { separateJoinsOfImport } from './joinedLines'
import { undoLinksOfImport } from './transferReviews'

export async function importLogsList(): Promise<Response> {
  const db = await getDB()
  const pids = adapter.getCurrentProfileIds()
  const all: Record<string, unknown>[] = []
  for (const pid of pids) {
    const rows = await db.getAllFromIndex('import_logs', 'by_profile', pid)
    all.push(...rows)
  }
  all.sort((a, b) => (b.id as number) - (a.id as number))
  // A row from before bank formats were kept has none, as the Worker answers.
  return json(all.slice(0, 50).map((row) => ({ bank_formats: null, ...row })))
}

export async function importLogsCreate(body: unknown, headers?: HeadersInit): Promise<Response> {
  if (!body || typeof body !== 'object') return json({ error: 'Invalid import log' }, 400)
  const b = body as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0)
  const db = await getDB()
  const row = {
    profile_id: await writeProfileIdFromHeaders(headers),
    import_id: typeof b.import_id === 'string' ? b.import_id.slice(0, 64) : null,
    source: typeof b.source === 'string' ? b.source.slice(0, 200) : '',
    imported: num(b.imported),
    duplicates_skipped: num(b.duplicates_skipped),
    accounts_created: num(b.accounts_created),
    categories_created: num(b.categories_created),
    details: typeof b.details === 'string' ? b.details.slice(0, 8000) : null,
    // The formats the app reads, from a list or comma-separated text; any other id is dropped.
    bank_formats: storedBankFormats(b.bank_formats),
    created_at: new Date().toISOString(),
  }
  const id = (await db.add('import_logs', row)) as number
  return json({ id, ...row }, 201)
}

/**
 * Undo a whole import: delete every transaction stamped with the log's import_id and the sources
 * the import wrote, recompute account balances, then remove the log row. With the sources gone,
 * importing the same file again brings the rows back. Only imports whose transactions carry an
 * import_id can be undone (older imports predate batch stamping) — those delete 0 rows and
 * just clear the log entry. DELETE /api/import-logs/:id.
 */
export async function importLogsDelete(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<Response> {
  const db = await getDB()
  const pid = await writeProfileIdFromHeaders(headers)
  const logId = idParam(params)
  const log = (await db.get('import_logs', logId)) as Record<string, unknown> | undefined
  if (!log || log.profile_id !== pid) return json({ error: NOT_FOUND.import }, 404)

  const importId = typeof log.import_id === 'string' ? log.import_id : ''
  let deleted = 0
  if (importId) {
    // The links the import took part in come apart first, and the review items naming its
    // sources go, as on the Worker (importBatchDeletes).
    // A line of another import joined to one of its rows gets its own row first, as on the Worker.
    const separated = await separateJoinsOfImport(pid, importId)
    if (separated.changedElsewhere) return json({ error: ROW_GUARD_MESSAGES.changed }, 409)
    const unlinked = await undoLinksOfImport(pid, importId)
    // Another device changed a linked row meanwhile: nothing was written and the log stays.
    if (unlinked.changedElsewhere) return json({ error: ROW_GUARD_MESSAGES.changed }, 409)
    // The rows and their sources go together, as the Worker deletes them in one batch.
    // The bills those rows paid are unpaid again, as the Worker's trigger takes their payments.
    const tx = db.transaction(['transactions', SOURCES_STORE, ...PAYMENT_STORES], 'readwrite')
    const transactions = tx.objectStore('transactions')
    const txns = (await transactions.index('by_profile').getAll(pid)) as Record<string, unknown>[]
    const deletedIds: number[] = []
    for (const t of txns) {
      if (t.import_id === importId) {
        await transactions.delete(t.id as number)
        deletedIds.push(t.id as number)
        deleted++
      }
    }
    await removeSourcesOfImport(tx.objectStore(SOURCES_STORE), pid, importId)
    await dropPaymentsOfDeleted(paymentStoresOf(tx), deletedIds)
    await tx.done
    if (deleted > 0 || unlinked.changed || separated.changed) await adapter.recomputeBalances(pid)
  }
  await db.delete('import_logs', logId)
  return json({ deleted, import_id: importId || null })
}
