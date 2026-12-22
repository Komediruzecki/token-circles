/**
 * What an import's review teaches, IndexedDB-backed, as on the Worker (worker/src/teach.ts,
 * shared/filing/teach.ts): the words and payees, and the stored rows a taught word moves from the
 * catch-all. One transaction over both stores, so all of it is written or none.
 */
import { checkTeachBody, checkUntaughtBody } from '../../../../../shared/rememberedSchema'
import { getDB } from '../idb'
import { createProfileId, inTransaction, json, ok, profileGone, refuse } from './helpers'
import type {
  EntryBefore,
  Taught,
  TeachBody,
  UntaughtBody,
} from '../../../../../shared/rememberedSchema'

const STORE = 'categoryMappings'

interface StoredEntry extends EntryBefore {
  id: number
  profile_id: number
  match: string
  direction: string
  pattern: string
}

interface StoredTransaction {
  id: number
  profile_id: number
  type: string
  category_id?: number | null
  filed_by?: string | null
  filed_category_id?: number | null
  filed_at?: string | null
}

const keyOf = (row: { match: string; direction: string; pattern: string }) =>
  `${row.match}|${row.direction}|${row.pattern}`

async function writeTeaching(pid: number, body: TeachBody): Promise<Taught> {
  const db = await getDB()
  const tx = db.transaction([STORE, 'transactions', 'categories'], 'readwrite')
  return inTransaction(tx, async () => {
    const categories = (await tx.objectStore('categories').index('by_profile').getAll(pid)) as {
      id: number
      name: string
    }[]
    const names = new Map(categories.map((category) => [category.id, category.name]))
    const mappings = tx.objectStore(STORE)
    const stored = ((await mappings.index('by_profile').getAll(pid)) as StoredEntry[]).filter(
      (row) => row.match === 'word' || row.match === 'payee'
    )
    const before = new Map(stored.map((row) => [keyOf(row), row]))
    const now = new Date().toISOString()
    const entries: Taught['entries'] = []
    for (const entry of body.entries) {
      if (entry.category_id !== null && !names.has(entry.category_id)) continue
      const was = before.get(keyOf(entry))
      const fields = {
        category_id: entry.category_id,
        action: entry.action,
        stopped_at: null,
        stopped_by: null,
        stopped_category_id: null,
      }
      let id: number
      if (was) {
        await mappings.put({ ...was, ...fields })
        id = was.id
      } else {
        id = (await mappings.add({
          profile_id: pid,
          pattern: entry.pattern,
          confidence: 1,
          use_count: 1,
          match: entry.match,
          direction: entry.direction,
          created_at: now,
          ...fields,
        })) as number
      }
      entries.push({
        ...entry,
        id,
        before: was
          ? {
              category_id: was.category_id ?? null,
              action: was.action === 'ask' ? 'ask' : 'file',
              stopped_at: was.stopped_at ?? null,
              stopped_by: was.stopped_by ?? null,
              stopped_category_id: was.stopped_category_id ?? null,
            }
          : null,
      })
    }
    // Only rows still under a catch-all now: one moved by hand since the preview stays where it is.
    const transactions = tx.objectStore('transactions')
    const rows: { id: number; from: number }[] = []
    for (const move of body.moves) {
      if (!names.has(move.to)) continue
      for (const { id, from } of move.rows) {
        if (!names.has(from)) continue
        const row = (await transactions.get(id)) as StoredTransaction | undefined
        if (!row || row.profile_id !== pid || row.category_id !== from) continue
        if (row.type !== 'expense' && row.type !== 'income') continue
        await transactions.put({
          ...row,
          category_id: move.to,
          filed_by: 'accepted',
          filed_category_id: move.to,
          filed_at: now,
        })
        rows.push({ id, from })
      }
    }
    const from = [...new Set(rows.map((row) => names.get(row.from) ?? ''))].filter(Boolean)
    return { entries, moved: rows.length > 0 ? { filed_at: now, rows, from } : null }
  })
}

async function undoTeaching(pid: number, body: UntaughtBody): Promise<void> {
  const db = await getDB()
  const tx = db.transaction([STORE, 'transactions', 'categories'], 'readwrite')
  await inTransaction(tx, async () => {
    const categories = (await tx.objectStore('categories').index('by_profile').getAll(pid)) as {
      id: number
    }[]
    const held = new Set(categories.map((category) => category.id))
    const mappings = tx.objectStore(STORE)
    for (const { id, before, category_id, action } of body.entries) {
      const row = (await mappings.get(id)) as StoredEntry | undefined
      if (!row || row.profile_id !== pid || (row.match !== 'word' && row.match !== 'payee'))
        continue
      // Only while it is as the import wrote it: one the person has given another category or Ask
      // me since stays. A stop since is no change of the person's, and is taken back with it.
      if ((row.category_id ?? null) !== category_id) continue
      if ((row.action === 'ask' ? 'ask' : 'file') !== action) continue
      if (before === null) await mappings.delete(id)
      else if (before.category_id === null || held.has(before.category_id)) {
        await mappings.put({ ...row, ...before })
      }
    }
    if (body.moved) {
      const transactions = tx.objectStore('transactions')
      for (const { id, from } of body.moved.rows) {
        const row = (await transactions.get(id)) as StoredTransaction | undefined
        if (!row || row.profile_id !== pid || !held.has(from)) continue
        if (row.filed_by !== 'accepted' || row.filed_at !== body.moved.filed_at) continue
        if (row.category_id !== row.filed_category_id) continue
        await transactions.put({
          ...row,
          category_id: from,
          filed_by: null,
          filed_category_id: null,
          filed_at: null,
        })
      }
    }
  })
}

/** The writes, through one place a test can make fail. */
export const teachWriter = { writeTeaching, undoTeaching }

/**
 * The teach an import writes after its rows, soft: the import stands whatever happens here. The
 * answer says what was written, or what Try again sends when the write failed.
 */
export async function teachAfterImport(
  pid: number,
  body: TeachBody | null
): Promise<{ taught: Taught } | { teach_failed: TeachBody } | Record<string, never>> {
  if (body === null) return {}
  try {
    return { taught: await teachWriter.writeTeaching(pid, body) }
  } catch (error) {
    console.error('Writing what the review taught failed', error)
    return { teach_failed: body }
  }
}

/** POST /api/remembered/teach: Try again on an import's result. */
export async function rememberedTeach(body: unknown, headers?: HeadersInit): Promise<Response> {
  const checked = checkTeachBody(body)
  if (!checked.ok) return refuse(checked.fields)
  const pid = await createProfileId(headers)
  if (pid === null) return profileGone()
  return json({ ok: true, taught: await teachWriter.writeTeaching(pid, checked.value) })
}

/** POST /api/remembered/teach/undo: Undo on an import's result. */
export async function rememberedUntaught(body: unknown, headers?: HeadersInit): Promise<Response> {
  const checked = checkUntaughtBody(body)
  if (!checked.ok) return refuse(checked.fields)
  const pid = await createProfileId(headers)
  if (pid === null) return profileGone()
  await teachWriter.undoTeaching(pid, checked.value)
  return ok({})
}
