/**
 * The choices each sheet tab's import made (shared/importChoices.ts), IndexedDB-backed: mirrors
 * worker migration 0049 / routes/import-choices.ts. Stored as plain objects, one per profile per
 * sheet tab (the store's unique by_sheet index), and answered as the Worker answers them.
 */
import {
  checkImportChoices,
  IMPORT_CHOICE_FIELDS,
  noImportChoices,
  sheetKeyOf,
  storedImportChoices,
} from '../../../../../shared/importChoices'
import { CHOICES_STORE, getDB } from '../idb'
import { json, refuse, writeProfileIdFromHeaders } from './helpers'
import type {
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
 * starts empty for a tab with none. Answers the choices as kept now.
 */
export async function rememberImportChoices(
  profileId: number,
  key: SheetKey,
  choices: Partial<ImportChoices>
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
  const now = new Date().toISOString()
  await store.put({
    ...(row ?? { created_at: now }),
    profile_id: profileId,
    sheet_id: key.sheet_id,
    tab: key.tab,
    ...next,
    updated_at: now,
  })
  await tx.done
  return { ...key, ...next }
}

// PUT /api/import-choices: each choice the body sends replaces the one kept; one it leaves out
// stays, or starts empty.
export async function importChoicesPut(body: unknown, headers?: HeadersInit): Promise<Response> {
  const checked = checkImportChoices(body)
  if (!checked.ok) return refuse(checked.fields)
  const { key, choices } = checked.value
  const profileId = await writeProfileIdFromHeaders(headers)
  return json({ choices: await rememberImportChoices(profileId, key, choices) })
}
