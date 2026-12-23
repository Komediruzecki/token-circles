/**
 * Client for saved import sources ("Connected Sources"). Talks to /api/import-sources, which
 * apiFetch routes either to the Cloudflare Worker (self-hosted/cloud) or the in-process
 * IndexedDB router (serverless) — so this one module works in both runtimes.
 *
 * A source is a saved, re-runnable import origin. v1 is a Google-Sheet link; the same shape
 * carries a Drive folder or bank-aggregator connection later. The column mapping is stored BY
 * HEADER NAME (see importMapping.ts) so it survives column reordering.
 */
import { apiErrorFrom } from './apiError'
import { apiFetch } from './apiFetch'
import { rowProfileHeaders } from './apiProfileScope'
import type { ImportValueType } from '../../../shared/importCategoryTypes'
import type { ImportCheckReason } from '../../../shared/importChoices'

export type SourceKind = 'google_sheet' | 'google_drive_folder' | 'bank_aggregator'
export type SourceSchedule = 'manual' | 'on_open' | 'daily'

export interface ImportSource {
  id: number
  profile_id: number
  kind: SourceKind
  label: string
  config: { url?: string; sheetName?: string; [k: string]: unknown }
  mapping?: Record<string, string> | null
  category_types?: Record<string, ImportValueType> | null
  default_account_id?: number | null
  schedule: SourceSchedule
  last_synced_at?: string | null
  last_cursor?: string | null
  created_at?: string
  updated_at?: string
  /**
   * The mark the sheet's remembered choices carry (shared/importChoices.ts): its rows were deleted,
   * or the sheet was removed and added again. Its next import opens Map columns first, and the
   * daily sync waits for it. Null, or left out, for none. Read only: an import clears it.
   */
  check_reason?: ImportCheckReason | null
}

export type ImportSourceInput = Partial<
  Omit<ImportSource, 'id' | 'profile_id' | 'created_at' | 'updated_at' | 'check_reason'>
>

/** The saved sheets of `profileId`, or of the open profile. */
export async function listImportSources(profileId?: number): Promise<ImportSource[]> {
  const res = await apiFetch('/api/import-sources', { headers: rowProfileHeaders(profileId) })
  // A refusal is no answer: read as an empty list, it said "No saved sheets yet" of saved ones.
  if (!res.ok) throw await apiErrorFrom(res)
  const rows: unknown = await res.json().catch(() => [])
  return Array.isArray(rows) ? (rows as ImportSource[]) : []
}

/**
 * Saves a new source, for `profileId` or the open profile. Throws an ApiError when it is not saved:
 * a refusal names the fields (shared/importSourceSchema.ts), for the form to mark them.
 */
export async function createImportSource(
  input: ImportSourceInput,
  profileId?: number
): Promise<ImportSource | null> {
  const res = await apiFetch('/api/import-sources', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...rowProfileHeaders(profileId) },
    body: JSON.stringify(input),
  })
  if (!res.ok) throw await apiErrorFrom(res)
  // Saved: an answer that broke on the way is no failure, which would make a second sheet that
  // syncs twice. The new source is found again by its label and address (the newest of them);
  // null when the list can't say either, for the form to say it was saved but can't be shown.
  const created = (await res.json().catch(() => null)) as ImportSource | null
  if (created !== null && Number.isInteger(created.id)) return created
  const rows = await listImportSources(profileId).catch(() => [])
  let newest: ImportSource | null = null
  for (const row of rows) {
    if (row.label !== input.label || row.config.url !== input.config?.url) continue
    if (newest === null || row.id > newest.id) newest = row
  }
  return newest
}

/** Changes a source. `profileId` is the source's own profile: the open one, when left out. */
export async function updateImportSource(
  id: number,
  patch: ImportSourceInput,
  profileId?: number
): Promise<ImportSource | null> {
  const res = await apiFetch(`/api/import-sources/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...rowProfileHeaders(profileId) },
    body: JSON.stringify(patch),
  })
  if (!res.ok) return null
  // Saved: an answer that broke on the way is the values sent (callers read only that it saved).
  const updated = (await res.json().catch(() => null)) as ImportSource | null
  return updated ?? ({ ...patch, id } as unknown as ImportSource)
}

export async function deleteImportSource(id: number): Promise<boolean> {
  const res = await apiFetch(`/api/import-sources/${id}`, {
    method: 'DELETE',
    headers: rowProfileHeaders(null),
  })
  return res.ok
}

/**
 * Extract the spreadsheet id + gid from a Google Sheets URL — used to label a saved source and
 * to detect when the user re-adds a sheet they've already saved. Returns nulls when absent. A
 * published link (`/d/e/2PACX…`) has its own id after the `e`: read as `e`, every published
 * sheet was the same one.
 */
export function parseSheetUrl(url: string): { id: string | null; gid: string | null } {
  const id =
    url.match(/\/d\/e\/([a-zA-Z0-9-_]+)/)?.[1] ?? url.match(/\/d\/([a-zA-Z0-9-_]+)/)?.[1] ?? null
  const gid = url.match(/[?&#]gid=(\d+)/)?.[1] ?? null
  return { id, gid }
}
