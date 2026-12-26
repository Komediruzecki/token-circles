/**
 * The Remembered tab on Categories, IndexedDB-backed, by the Worker's rules and words
 * (worker/src/routes/remembered.ts, shared/rememberedSchema.ts, shared/filing/rememberedList.ts).
 * The words and payees share the categoryMappings store with the Auto-categorize dialog's joined
 * texts, which never see them (handlers/categoryMappings.ts `isJoinedMapping`).
 */
import { resolveEffectiveRules } from '../../../../../shared/bankImport/rulesSpec'
import { rowReader } from '../../../../../shared/filing/history'
import { chosenRow, stopsOf } from '../../../../../shared/filing/remembered'
import {
  breakerChoice,
  rememberedList,
  wordPreview,
} from '../../../../../shared/filing/rememberedList'
import { NOT_FOUND } from '../../../../../shared/notFound.messages'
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
  inTransaction,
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
export async function rememberedListAll(query?: URLSearchParams): Promise<Response> {
  // Find: only what matches, and "From your rows" past its usual cut (rememberedList).
  const find = (query?.get('find') ?? '').slice(0, 120)
  const lines: RememberedEntry[] = []
  for (const pid of adapter.getCurrentProfileIds()) {
    const rows = await profileRows(pid)
    const rules = resolveEffectiveRules(await localBankImportRules(pid)).categoryRules
    lines.push(...rememberedList({ profileId: pid, ...rows, rules, find }))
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
  const stopped = input.stopped
  const restored = stopped
    ? {
        stopped_at: stopped.at,
        stopped_by: stopped.payee,
        stopped_category_id:
          stopped.category_id !== null && types.has(stopped.category_id)
            ? stopped.category_id
            : null,
      }
    : UNSTOPPED
  const tx = db.transaction(STORE, 'readwrite')
  const { id, existing } = await inTransaction(tx, async () => {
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
        ...restored,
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
        ...restored,
      })) as number
    }
    return { id, existing }
  })
  const kept =
    existing?.stopped_at && !stopped
      ? await keepBreaker(
          pid,
          { direction: input.direction, stopped_by: existing.stopped_by },
          input.category_id
        )
      : null
  return ok({ id, kept })
}

/**
 * When a word's stop is cleared, the payee that broke it stays where the person put it, as on the
 * Worker (shared/filing/rememberedList.ts breakerChoice). Answers that payee's entry, or null.
 */
async function keepBreaker(
  pid: number,
  word: { direction?: unknown; stopped_by?: unknown },
  categoryId: number | null
): Promise<{ id: number; text: string; category_id: number } | null> {
  if (word.direction !== 'expense' && word.direction !== 'income') return null
  const choice = breakerChoice({
    direction: word.direction,
    categoryId,
    stoppedBy: word.stopped_by,
    ...(await profileRows(pid)),
  })
  if (!choice) return null
  const db = await getDB()
  const tx = db.transaction(STORE, 'readwrite')
  return inTransaction(tx, async () => {
    const rows = (await tx.store.index('by_profile').getAll(pid)) as Stored[]
    if (
      rows.some(
        (row) =>
          row.match === 'payee' &&
          row.direction === choice.direction &&
          row.pattern === choice.pattern
      )
    ) {
      return null
    }
    const id = (await tx.store.add({
      profile_id: pid,
      pattern: choice.pattern,
      category_id: choice.category_id,
      confidence: 1,
      use_count: 1,
      match: 'payee',
      direction: choice.direction,
      action: 'file',
      created_at: new Date().toISOString(),
      ...UNSTOPPED,
    })) as number
    return { id, text: choice.text, category_id: choice.category_id }
  })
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
  if (!entry) return json({ error: NOT_FOUND.any }, 404)
  const edit = checked.value
  const db = await getDB()
  let categoryId = typeof entry.category_id === 'number' ? entry.category_id : null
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
    categoryId = edit.category_id!
    // Another category is a new choice: a stopped word files again under it.
    await db.put(STORE, { ...entry, action: 'file', category_id: edit.category_id, ...UNSTOPPED })
  }
  const kept = entry.stopped_at ? await keepBreaker(pid, entry, categoryId) : null
  return ok({ kept })
}

/** Forgetting an entry leaves every row it filed as it is. */
export async function rememberedDelete(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<Response> {
  const { pid, entry } = await entryOf(params, headers)
  if (pid === null) return profileGone()
  if (!entry) return json({ error: NOT_FOUND.any }, 404)
  const db = await getDB()
  await db.delete(STORE, entry.id)
  return ok()
}

/**
 * Whether the profile has a word that still files: a save on a profile that remembers nothing then
 * reads nothing more.
 */
export async function hasLiveWord(profileId: number): Promise<boolean> {
  return (await entriesOf(profileId)).some((row) => row.match === 'word' && !row.stopped_at)
}

/**
 * Stops each live word that one of `rows` contradicts, as the Worker records it
 * (worker/src/remembered.ts recordStops). A word already stopped keeps its first contradiction.
 * `stored` is the profile's entries when the caller has read them already, as an import has.
 */
export async function recordStops(
  profileId: number,
  rows: readonly (ChosenRow | null)[],
  stored?: readonly StoredRememberedRow[]
): Promise<void> {
  const chosen = rows.filter((row): row is ChosenRow => row !== null)
  if (chosen.length === 0) return
  const stops = stopsOf(stored ?? (await entriesOf(profileId)), chosen, rowReader())
  if (stops.length === 0) return
  const at = new Date().toISOString()
  const db = await getDB()
  const tx = db.transaction(STORE, 'readwrite')
  await inTransaction(tx, async () => {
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
  })
}

/** The stops as the saves call them, through one place a test can make fail. */
export const stopWriter = { recordStops }

/**
 * `recordStops` after a save is stored: a failure is logged and the save answers as it would have,
 * as on the Worker. An error for a stored row would have the person save it twice.
 */
export async function recordStopsSoftly(...args: Parameters<typeof recordStops>): Promise<void> {
  try {
    await stopWriter.recordStops(...args)
  } catch (error) {
    console.error('Recording a remembered word’s stop failed', error)
  }
}

/**
 * After a person's edit: stops the words that rows they filed under another category than they had
 * contradict, each as it is now against its category before. Soft, and nothing more is read when
 * the profile has no live word.
 */
export async function stopWordsSoftly(
  profileId: number,
  changes: readonly { before: number | null; row: Record<string, unknown> }[]
): Promise<void> {
  try {
    const changed = changes.filter(
      ({ before, row }) => typeof row.category_id === 'number' && row.category_id !== before
    )
    if (changed.length === 0 || !(await hasLiveWord(profileId))) return
    const db = await getDB()
    const names = new Map(
      (
        (await db.getAllFromIndex('categories', 'by_profile', profileId)) as {
          id: number
          name?: string
        }[]
      ).map((category) => [category.id, category.name ?? ''])
    )
    await stopWriter.recordStops(
      profileId,
      changed.map(({ row }) => {
        const id = row.category_id as number
        const name = names.get(id)
        return name === undefined
          ? null
          : chosenRow(row as Parameters<typeof chosenRow>[0], { id, name })
      })
    )
  } catch (error) {
    console.error('Recording a remembered word’s stop failed', error)
  }
}
