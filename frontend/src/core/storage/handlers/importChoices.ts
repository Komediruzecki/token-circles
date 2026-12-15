/**
 * The choices each sheet tab's import made (shared/importChoices.ts), IndexedDB-backed: mirrors
 * worker migration 0049 / routes/import-choices.ts. Stored as plain objects, one per profile per
 * sheet tab (the store's unique by_sheet index), and answered as the Worker answers them.
 */
import {
  checkImportChoices,
  IMPORT_CHOICE_FIELDS,
  importCheckReasonOf,
  noImportChoices,
  sheetKeyOf,
  storedImportChoices,
} from '../../../../../shared/importChoices'
import { CHOICES_STORE, getDB } from '../idb'
import { json, refuse, writeProfileIdFromHeaders } from './helpers'
import type {
  ImportCheckReason,
  ImportChoices,
  ImportChoicesRecord,
  SheetKey,
} from '../../../../../shared/importChoices'

/** Only the choices, without a kept row's sheet, tab, profile or times. */
function choicesOf(value: ImportChoices): ImportChoices {
  const out = noImportChoices() as unknown as Record<string, unknown>
  for (const field of IMPORT_CHOICE_FIELDS) out[field] = value[field]
  return out as unknown as ImportChoices
}

// GET /api/import-choices?url=<a link to the sheet>
export async function importChoicesGet(
  query: URLSearchParams,
  headers?: HeadersInit
): Promise<Response> {
  const key = sheetKeyOf(query.get('url'))
  if ('error' in key) return refuse({ url: key.error })
  const profileId = await writeProfileIdFromHeaders(headers)
  const db = await getDB()
  const row = (await db.getFromIndex(CHOICES_STORE, 'by_sheet', [
    profileId,
    key.value.sheet_id,
    key.value.tab,
  ])) as Record<string, unknown> | undefined
  return json({ choices: row ? storedImportChoices(row) : null })
}

/**
 * Keeps `choices` for a sheet tab: each one given replaces the one kept; one left out stays, or
 * starts empty for a tab with none. `check` sets the mark that says to check them before the next
 * import, null clearing it, as an import does; left out, the mark stays as it is. Answers the
 * choices as kept now.
 */
export async function rememberImportChoices(
  profileId: number,
  key: SheetKey,
  choices: Partial<ImportChoices>,
  check?: ImportCheckReason | null
): Promise<ImportChoicesRecord> {
  const db = await getDB()
  const tx = db.transaction(CHOICES_STORE, 'readwrite')
  const store = tx.objectStore(CHOICES_STORE)
  const row = (await store.index('by_sheet').get([profileId, key.sheet_id, key.tab])) as
    Record<string, unknown> | undefined
  const next = choicesOf({
    ...noImportChoices(),
    ...(row ? storedImportChoices(row) : {}),
    ...choices,
  })
  const checkReason = check !== undefined ? check : importCheckReasonOf(row?.check_reason)
  const now = new Date().toISOString()
  await store.put({
    ...(row ?? { created_at: now }),
    profile_id: profileId,
    sheet_id: key.sheet_id,
    tab: key.tab,
    ...next,
    check_reason: checkReason,
    updated_at: now,
  })
  await tx.done
  return { ...key, ...next, check_reason: checkReason }
}

// PUT /api/import-choices: each choice the body sends replaces the one kept; one it leaves out
// stays, or starts empty.
export async function importChoicesPut(body: unknown, headers?: HeadersInit): Promise<Response> {
  const checked = checkImportChoices(body)
  if (!checked.ok) return refuse(checked.fields)
  const { key, choices, check } = checked.value
  const profileId = await writeProfileIdFromHeaders(headers)
  return json({ choices: await rememberImportChoices(profileId, key, choices, check) })
}

/** Where a mark is found: a profile's sheet tab. */
function checkKey(profileId: unknown, key: SheetKey): string {
  return `${String(profileId)}\u0001${key.sheet_id}\u0001${key.tab}`
}

/** The marks the profiles' remembered sheets carry, by profile and tab (F4). */
export async function choiceChecks(
  profileIds: readonly number[]
): Promise<Map<string, ImportCheckReason>> {
  const db = await getDB()
  const out = new Map<string, ImportCheckReason>()
  for (const profileId of profileIds) {
    const rows = (await db.getAllFromIndex(CHOICES_STORE, 'by_profile', profileId)) as Array<
      Record<string, unknown>
    >
    for (const row of rows) {
      const reason = importCheckReasonOf(row.check_reason)
      const key = { sheet_id: String(row.sheet_id), tab: String(row.tab) }
      if (reason) out.set(checkKey(profileId, key), reason)
    }
  }
  return out
}

/**
 * A saved sheet with the mark its sheet's choices carry, or null, as the Worker answers it
 * (worker/src/importChoiceChecks.ts withCheck): the Import page says so at the sheet's row.
 */
export function withCheck<T extends Record<string, unknown>>(
  source: T,
  checks: Map<string, ImportCheckReason>
): T & { check_reason: ImportCheckReason | null } {
  const key = sheetKeyOf((source.config as { url?: unknown } | null | undefined)?.url)
  const reason = 'error' in key ? undefined : checks.get(checkKey(source.profile_id, key.value))
  return { ...source, check_reason: reason ?? null }
}
