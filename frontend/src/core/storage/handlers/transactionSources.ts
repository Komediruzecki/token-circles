// The sources of deleted rows in local-first (the v14 store, shared/transactionSources.ts), as the
// Worker serves them (worker/src/routes/transaction-sources.ts): each keeps its row out of the next
// import. Listing them shows what stays out; restoring one deletes it, with the transfer reviews
// and decisions that name it, so the next import of its row brings the row back with a fresh
// source.
import {
  deletedSourceItem,
  readDeletedSourcesPage,
  readRestoreRequest,
  restoreRefusal,
} from '../../../../../shared/transactionSources'
import { getDB, REVIEWS_STORE, SOURCES_STORE } from '../idb'
import { json, writeProfileIdFromHeaders } from './helpers'

type SourceRow = Record<string, unknown>

const deletedAt = (row: SourceRow): string =>
  typeof row.updated_at === 'string' ? row.updated_at : ''

/** Deleted sources, the most recently deleted first, as the Worker orders them. */
function newestDeletedFirst(rows: SourceRow[]): SourceRow[] {
  return rows
    .filter((row) => row.status === 'deleted')
    .sort((a, b) => deletedAt(b).localeCompare(deletedAt(a)) || Number(b.id) - Number(a.id))
}

// ── GET /transaction-sources/deleted ──
export async function transactionSourcesDeleted(
  query: URLSearchParams,
  headers?: HeadersInit
): Promise<Response> {
  const profileId = await writeProfileIdFromHeaders(headers)
  const page = readDeletedSourcesPage(query.get('limit'), query.get('offset'))
  const rows = (await (
    await getDB()
  ).getAllFromIndex(SOURCES_STORE, 'by_profile', profileId)) as SourceRow[]
  const deleted = newestDeletedFirst(rows)
  return json({
    sources: deleted.slice(page.offset, page.offset + page.limit).map(deletedSourceItem),
    total: deleted.length,
  })
}

// ── POST /transaction-sources/restore ──
// The profile a transaction delete writes to (writeProfileIdFromHeaders), as on the Worker. One
// readwrite transaction: the ids are checked and deleted together, all or none, and the reviews
// and decisions naming them go with them: the row's next source is a new one, which no pair key
// names.
export async function transactionSourcesRestore(
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const request = readRestoreRequest(body)
  if ('error' in request) return json({ error: request.error }, 400)
  const profileId = await writeProfileIdFromHeaders(headers)
  const tx = (await getDB()).transaction([SOURCES_STORE, REVIEWS_STORE], 'readwrite')
  const store = tx.objectStore(SOURCES_STORE)
  let ids: number[]
  if ('all' in request) {
    const rows = (await store.index('by_profile').getAll(profileId)) as SourceRow[]
    ids = newestDeletedFirst(rows).map((row) => Number(row.id))
  } else {
    ids = request.ids
    const found: Array<{ id: unknown; status: unknown }> = []
    for (const id of ids) {
      const row = (await store.get(id)) as SourceRow | undefined
      if (row && row.profile_id === profileId) found.push({ id: row.id, status: row.status })
    }
    const refused = restoreRefusal(ids, found)
    if (refused) {
      await tx.done
      return json({ error: refused.error }, refused.status)
    }
  }
  const restoring = new Set(ids)
  const reviews = tx.objectStore(REVIEWS_STORE)
  for (const review of (await reviews.index('by_profile').getAll(profileId)) as SourceRow[]) {
    const named = [review.first_source_id, review.second_source_id]
    if (named.some((id) => typeof id === 'number' && restoring.has(id))) {
      await reviews.delete(review.id as number)
    }
  }
  for (const id of ids) await store.delete(id)
  await tx.done
  return json({ restored: ids.length })
}
