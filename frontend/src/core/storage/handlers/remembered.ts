/**
 * The Remembered tab on Categories, IndexedDB-backed, by the Worker's rules and words
 * (worker/src/routes/remembered.ts, shared/rememberedSchema.ts, shared/filing/rememberedList.ts).
 * The words and payees share the categoryMappings store with the Auto-categorize dialog's joined
 * texts, which never see them (handlers/categoryMappings.ts `isJoinedMapping`).
 */
import { resolveEffectiveRules } from '../../../../../shared/bankImport/rulesSpec'
import { rowReader } from '../../../../../shared/filing/history'
import { chosenRow, stopsOf } from '../../../../../shared/filing/remembered'
import { rememberedList, wordPreview } from '../../../../../shared/filing/rememberedList'
import {
  checkRememberedCreate,
  checkRememberedEdit,
  checkRememberedPreview,
  REMEMBERED_MESSAGES,
} from '../../../../../shared/rememberedSchema'
import { getDB } from '../idb'
import {
  adapter,
  createProfileId,
  idParam,
  json,
  ok,
  profileGone,
  refuse,
  rowWriteProfileId,
} from './helpers'
import { localBankImportRules } from './importRules'
import type { ChosenRow } from '../../../../../shared/filing/remembered'
import type {
  ListedTransaction,
  RememberedEntry,
  StoredRememberedRow,
} from '../../../../../shared/filing/rememberedList'

const STORE = 'categoryMappings'

type Stored = StoredRememberedRow & { id: number; profile_id: number }

const isRemembered = (row: { match?: unknown }) => row.match === 'word' || row.match === 'payee'

async function entriesOf(profileId: number): Promise<Stored[]> {
  const db = await getDB()
  const rows = (await db.getAllFromIndex(STORE, 'by_profile', profileId)) as Stored[]
  return rows.filter(isRemembered).sort((a, b) => a.id - b.id)
}

/** The words and payees of a profile, as an import and the stops read them. */
export const rememberedRows = entriesOf

async function profileRows(profileId: number) {
  const db = await getDB()
  const [mappings, transactions, categories] = await Promise.all([
    entriesOf(profileId),
    db.getAllFromIndex('transactions', 'by_profile', profileId) as Promise<ListedTransaction[]>,
    db.getAllFromIndex('categories', 'by_profile', profileId) as Promise<
      { id: number; name: string; type?: string | null }[]
    >,
  ])
  return { mappings, transactions, categories }
}

/** Each profile's own lines, for every profile the view holds. */
export async function rememberedListAll(): Promise<Response> {
  const lines: RememberedEntry[] = []
  for (const pid of adapter.getCurrentProfileIds()) {
    const rows = await profileRows(pid)
    const rules = resolveEffectiveRules(await localBankImportRules(pid)).categoryRules
    lines.push(...rememberedList({ profileId: pid, ...rows, rules }))
  }
  return json(lines)
}

export async function rememberedPreview(body: unknown, headers?: HeadersInit): Promise<Response> {
  const checked = checkRememberedPreview(body)
  if (!checked.ok) return refuse(checked.fields)
  const pid = await createProfileId(headers)
  if (pid === null) return profileGone()
  const rows = await profileRows(pid)
  const { pattern, direction, category_id } = checked.value
  return json(wordPreview({ pattern, direction, categoryId: category_id, ...rows }))
}

const UNSTOPPED = { stopped_at: null, stopped_by: null, stopped_category_id: null }

/**
 * A word or payee to remember. Saved again in the same direction it is that entry: it takes the new
 * category or Ask me, and a stopped word files again. One IndexedDB transaction, so two saves of one
 * word cannot both add it.
 */
export async function rememberedCreate(body: unknown, headers?: HeadersInit): Promise<Response> {
  const pid = await createProfileId(headers)
  if (pid === null) return profileGone()
  const db = await getDB()
  const categories = (await db.getAllFromIndex('categories', 'by_profile', pid)) as {
    id: number
    type?: string | null
  }[]
  const types = new Map(categories.map((category) => [category.id, category.type ?? null]))
  const checked = checkRememberedCreate(body, (id) => types.get(id) ?? null)
  if (!checked.ok) return refuse(checked.fields)
  const input = checked.value
  if (input.category_id !== null && !types.has(input.category_id)) {
    return refuse({ category_id: REMEMBERED_MESSAGES.category })
  }
  const tx = db.transaction(STORE, 'readwrite')
  const rows = (await tx.store.index('by_profile').getAll(pid)) as Stored[]
  const existing = rows.find(
    (row) =>
      row.match === input.match &&
      row.direction === input.direction &&
      row.pattern === input.pattern
  )
  let id: number
  if (existing) {
    await tx.store.put({
      ...existing,
      category_id: input.category_id,
      action: input.action,
      ...UNSTOPPED,
    })
    id = existing.id
  } else {
    id = (await tx.store.add({
      profile_id: pid,
      pattern: input.pattern,
      category_id: input.category_id,
      confidence: 1,
      use_count: 1,
      match: input.match,
      direction: input.direction,
      action: input.action,
      created_at: new Date().toISOString(),
      ...UNSTOPPED,
    })) as number
  }
  await tx.done
  return ok({ id })
}

/** The stored entry the request names, on the profile it names; null when it has none. */
async function entryOf(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<{ pid: number | null; entry: Stored | null }> {
  const pid = await rowWriteProfileId(headers)
  if (pid === null) return { pid, entry: null }
  const db = await getDB()
  const entry = (await db.get(STORE, idParam(params))) as Stored | undefined
  return { pid, entry: entry && entry.profile_id === pid && isRemembered(entry) ? entry : null }
}

export async function rememberedEdit(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const checked = checkRememberedEdit(body)
  if (!checked.ok) return refuse(checked.fields)
  const { pid, entry } = await entryOf(params, headers)
  if (pid === null) return profileGone()
  if (!entry) return json({ error: 'Not found' }, 404)
  const edit = checked.value
  const db = await getDB()
  if (edit.use_again) {
    await db.put(STORE, { ...entry, ...UNSTOPPED })
  } else if (edit.action === 'ask') {
    if (entry.match !== 'payee') return refuse({ action: REMEMBERED_MESSAGES.askWord })
    await db.put(STORE, { ...entry, action: 'ask', category_id: null, ...UNSTOPPED })
  } else {
    const category = (await db.get('categories', edit.category_id!)) as
      { profile_id?: number } | undefined
    if (!category || category.profile_id !== pid) {
      return refuse({ category_id: REMEMBERED_MESSAGES.category })
    }
    // Another category is a new choice: a stopped word files again under it.
    await db.put(STORE, { ...entry, action: 'file', category_id: edit.category_id, ...UNSTOPPED })
  }
  return ok()
}

/** Forgetting an entry leaves every row it filed as it is. */
export async function rememberedDelete(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<Response> {
  const { pid, entry } = await entryOf(params, headers)
  if (pid === null) return profileGone()
  if (!entry) return json({ error: 'Not found' }, 404)
  const db = await getDB()
  await db.delete(STORE, entry.id)
  return ok()
}

/**
 * Stops each live word that one of `rows` contradicts, as the Worker records it
 * (worker/src/remembered.ts recordStops). A word already stopped keeps its first contradiction.
 */
export async function recordStops(
  profileId: number,
  rows: readonly (ChosenRow | null)[]
): Promise<void> {
  const chosen = rows.filter((row): row is ChosenRow => row !== null)
  if (chosen.length === 0) return
  const stored = await entriesOf(profileId)
  const stops = stopsOf(stored, chosen, rowReader())
  if (stops.length === 0) return
  const at = new Date().toISOString()
  const db = await getDB()
  const tx = db.transaction(STORE, 'readwrite')
  for (const stop of stops) {
    const entry = (await tx.store.get(stop.id)) as Stored | undefined
    if (!entry || entry.stopped_at) continue
    await tx.store.put({
      ...entry,
      stopped_at: at,
      stopped_by: stop.payee,
      stopped_category_id: stop.categoryId,
    })
  }
  await tx.done
}

/**
 * Rows a person edit filed under another category than they had, as `recordStops` reads them:
 * each as it is now, against its category before.
 */
export async function stopWordsFor(
  profileId: number,
  changes: readonly { before: number | null; row: Record<string, unknown> }[]
): Promise<void> {
  const changed = changes.filter(
    ({ before, row }) => typeof row.category_id === 'number' && row.category_id !== before
  )
  if (changed.length === 0) return
  const db = await getDB()
  const names = new Map(
    (
      (await db.getAllFromIndex('categories', 'by_profile', profileId)) as {
        id: number
        name?: string
      }[]
    ).map((category) => [category.id, category.name ?? ''])
  )
  await recordStops(
    profileId,
    changed.map(({ row }) => {
      const id = row.category_id as number
      const name = names.get(id)
      return name === undefined
        ? null
        : chosenRow(row as Parameters<typeof chosenRow>[0], { id, name })
    })
  )
}
