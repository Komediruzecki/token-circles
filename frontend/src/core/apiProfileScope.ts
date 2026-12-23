export type ApiProfileScope = 'none' | 'active' | 'household'

/**
 * The profile this tab reads and writes, and the profiles its household reads cover.
 *
 * **What a tab shows is what it reads and writes.** Both used to live in localStorage only, which
 * every tab of the browser shares, and every request built its headers from there. A switch in one
 * tab so moved every other open tab's next write to the profile picked there, while those tabs
 * still showed their own: an entry typed in tab A was saved to the profile tab B had opened, and
 * A's next read filled its page with B's rows under A's profile's name.
 *
 * So this module keeps the tab's own two values in memory, and is the only code that changes them
 * (`openProfile`, `setProfileSelection`, `forgetProfile`, `rememberProfile`, `keepProfilesIn`,
 * `dropProfiles`, `followProfileIds`). A choice (the profile menu, the household ticks, a profile
 * created, restored or seeded) writes both keys from this tab; a repair after the profile list
 * came in (`keepProfilesIn`) only drops from them the ids the list no longer has, so the pair in
 * localStorage always comes from one tab's one choice.
 * Each writes memory and localStorage together. localStorage keeps the last choice made in any
 * tab, and a new tab starts from it. A reload starts from this tab's own choice, which
 * sessionStorage keeps (TAB_CHOICE_KEY): the app reloads itself for an update, and a tab that came
 * back on the profile another tab had opened was one entry away from the wrong profile. The reads
 * below answer from memory once this tab has opened a profile, and from those two until then,
 * which is how the many unit tests that set `localStorage.currentProfileId` themselves and never
 * mount App keep working. A caller that hands in its own `storage` gets that storage's answer.
 *
 * A guard test (`__tests__/profileKeysOwnedHere.test.ts`) fails when code elsewhere names either
 * key again.
 */
const CURRENT_PROFILE_ID_KEY = 'currentProfileId'
const SELECTED_PROFILE_IDS_KEY = 'selectedProfileIds'
/** sessionStorage: this tab's own open profile and selection, for a reload of this tab. */
const TAB_CHOICE_KEY = 'tc:tab-profile'

/**
 * The value a tab names when the profile it shows cannot be named here any more: the storage
 * mode changed under it (`followStorageMode`). Neither runtime has a profile 0, and both refuse a
 * write that names it (worker/src/profile.ts getProfileId, local-first's rowWriteProfileId), so a
 * write cannot land on a profile of the other mode: local-first ids and account ids both start
 * at 1.
 */
export const NO_PROFILE_HERE = 0

/** This tab's own values: null until it opens a profile or sets a selection. */
let openedId: number | null = null
let openedSelection: number[] | null = null
/** The storage mode the values above were set in, when one is followed. */
let openedMode: string | null = null
let modeNow: (() => string) | null = null

function positiveInteger(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

function uniqueIds(ids: readonly unknown[]): number[] {
  return [...new Set(ids.map(positiveInteger).filter((id): id is number => id !== null))]
}

function readSelection(storage: Pick<Storage, 'getItem'>): number[] {
  let raw: string | null
  try {
    raw = storage.getItem(SELECTED_PROFILE_IDS_KEY)
  } catch {
    return []
  }
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? uniqueIds(parsed) : []
  } catch {
    return []
  }
}

function readActive(storage: Pick<Storage, 'getItem'>): number | null {
  try {
    return positiveInteger(storage.getItem(CURRENT_PROFILE_ID_KEY))
  } catch {
    return null
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Storage refused (private mode, full): this tab keeps its own values all the same.
  }
}

interface Choice {
  id: number | null
  selection: number[]
}

/** Keep what this tab has open for a reload of it, with the storage mode it was opened in. */
function keepForReload(): void {
  if (openedId === null) return
  try {
    sessionStorage.setItem(
      TAB_CHOICE_KEY,
      JSON.stringify({ id: openedId, selection: openedSelection ?? [], mode: openedMode })
    )
  } catch {
    // Storage refused: a reload starts from the last choice made in any tab.
  }
}

function dropTabChoice(): void {
  try {
    sessionStorage.removeItem(TAB_CHOICE_KEY)
  } catch {
    // Storage refused: nothing is kept there.
  }
}

/** What this tab had open before a reload, or null: none, unreadable, or of another storage mode. */
function readTabChoice(): Choice | null {
  let raw: string | null
  try {
    raw = sessionStorage.getItem(TAB_CHOICE_KEY)
  } catch {
    return null
  }
  if (raw === null) return null
  try {
    const kept = JSON.parse(raw) as { id?: unknown; selection?: unknown; mode?: unknown } | null
    const id = positiveInteger(kept?.id)
    const now = currentMode()
    if (id === null || (typeof kept?.mode === 'string' && now !== null && kept.mode !== now)) {
      return null
    }
    return { id, selection: Array.isArray(kept?.selection) ? uniqueIds(kept.selection) : [] }
  } catch {
    return null
  }
}

/** Where a tab starts that has opened no profile yet: its own choice before a reload, or the last. */
function startingChoice(): Choice {
  return readTabChoice() ?? { id: readActive(localStorage), selection: readSelection(localStorage) }
}

/**
 * The last choice is this tab's choice now: both keys, from this tab's own values. The pair in
 * localStorage always comes from one tab's one choice. Written one key at a time, a tab's
 * selection beside another tab's open profile made a new tab read two profiles' rows under one
 * name.
 */
function writeChoice(): void {
  if (openedId === null) return
  keepForReload()
  write(CURRENT_PROFILE_ID_KEY, String(openedId))
  write(SELECTED_PROFILE_IDS_KEY, JSON.stringify(openedSelection ?? []))
}

function currentMode(): string | null {
  if (!modeNow) return null
  try {
    return modeNow()
  } catch {
    return null
  }
}

/** Whether this tab's own values were set in another storage mode than the one in use now. */
function carriedAcrossModes(): boolean {
  return openedMode !== null && currentMode() !== null && currentMode() !== openedMode
}

function stamp(): void {
  if (openedId === null && openedSelection === null) openedMode = currentMode()
}

/**
 * Bind this tab's values to the storage mode they were set in (storageFactory.ts hands in
 * `getStorageMode`). The mode is kept in localStorage too, so a tab that moves to the other
 * runtime in another tab sends its next request there: its profile then names
 * `NO_PROFILE_HERE`, never an id of the other mode.
 */
export function followStorageMode(read: (() => string) | null): void {
  modeNow = read
}

/** Whether this tab has opened a profile of its own (App's start-up does, and every switch). */
export function profileOpenedHere(): boolean {
  return openedId !== null
}

/** The profile a tab opens when it starts: the one it had before a reload, or the last choice's. */
export function storedProfileId(storage?: Pick<Storage, 'getItem'>): number | null {
  return storage === undefined ? startingChoice().id : readActive(storage)
}

export function activeProfileId(storage?: Pick<Storage, 'getItem'>): number {
  if (storage !== undefined) return readActive(storage) ?? 1
  if (openedId !== null) return carriedAcrossModes() ? NO_PROFILE_HERE : openedId
  return startingChoice().id ?? 1
}

/**
 * The profiles a household-scoped read should cover.
 *
 * **The active profile is always included, whatever the selection says.** These two values
 * decide two different things — the active profile is where a write lands (`X-Profile-Id`), the
 * selection is what a read returns (`X-Profile-Ids`) — and several places across the app set one
 * or the other. When they diverged, everything the user created went to a profile no read asked
 * for: the row existed (a duplicate name was still rejected) but appeared nowhere, and a browser
 * reload could not help because both values are persisted. Unchecking your own profile in
 * Settings > Household was enough to cause it.
 *
 * Enforcing it here rather than at each writer means a future writer that forgets cannot bring
 * the bug back. The user's own selection is preserved in full; the active profile is added to it.
 */
export function householdProfileIds(storage?: Pick<Storage, 'getItem'>): number[] {
  const active = activeProfileId(storage)
  if (active === NO_PROFILE_HERE) return [NO_PROFILE_HERE]
  const ids = storedProfileSelection(storage)
  if (ids.length === 0) return [active]
  return ids.includes(active) ? ids : [active, ...ids]
}

/**
 * The selection exactly as this tab keeps it, without the active profile added: for code that
 * rewrites it, such as the example profiles coming back under new ids. A read is scoped with
 * `householdProfileIds`, never with this.
 */
export function storedProfileSelection(storage?: Pick<Storage, 'getItem'>): number[] {
  if (storage !== undefined) return readSelection(storage)
  if (openedSelection !== null) return carriedAcrossModes() ? [] : [...openedSelection]
  return startingChoice().selection
}

/**
 * Open `id` in this tab: where its writes land from now on. `selection` sets the household with
 * it; left out, the tab keeps the one it has (the one it starts with, read once, before it had
 * one). A choice: both keys are this tab's, for a new tab.
 */
export function openProfile(id: number, selection?: readonly number[]): void {
  const opened = positiveInteger(id)
  if (opened === null) return
  if (selection === undefined && openedSelection === null) {
    openedSelection = startingChoice().selection
  }
  if (carriedAcrossModes()) openedSelection = []
  if (selection !== undefined) openedSelection = uniqueIds(selection)
  openedMode = currentMode()
  openedId = opened
  writeChoice()
}

/**
 * `id` is the profile in use from now on, said by the storage layer rather than by a person's
 * choice: a profile just created, the first one when the one kept is gone, the example profiles
 * seeded, a backup restored. It is the last choice, for a new tab and a reload; and this tab's,
 * when it has one of its own open. A tab that has none yet goes on reading the last choice, which
 * is how code that never mounts App (and its tests) keeps choosing a profile through
 * localStorage. App opens its profile with `openProfile`.
 */
export function rememberProfile(id: number, selection?: readonly number[]): void {
  if (openedId !== null) {
    openProfile(id, selection)
    return
  }
  const remembered = positiveInteger(id)
  if (remembered === null) return
  // What this tab had open before a reload gives way to it.
  dropTabChoice()
  write(CURRENT_PROFILE_ID_KEY, String(remembered))
  if (selection !== undefined) write(SELECTED_PROFILE_IDS_KEY, JSON.stringify(uniqueIds(selection)))
}

/**
 * The profiles this tab's household reads cover, as picked in the profile menu or Settings >
 * Household. A choice: both keys are this tab's, for a new tab. The active profile is added at
 * read time (`householdProfileIds`).
 */
export function setProfileSelection(ids: readonly number[]): void {
  stamp()
  if (carriedAcrossModes()) openedMode = currentMode()
  const next = uniqueIds(ids)
  openedSelection = next
  if (openedId === null) {
    // A selection set before any profile opened here keeps the open profile it was set under, so
    // the tab's two values come from one choice.
    openedId = startingChoice().id
  }
  if (openedId !== null) writeChoice()
  else write(SELECTED_PROFILE_IDS_KEY, JSON.stringify(next))
}

/**
 * The profile list came in with the profiles `existing`: a repair, no choice. This tab keeps only
 * those in its household (or `selection`, the household App repaired from them), and opens `open`:
 * the one it starts with, or another when the profile it had open went. The last choice in
 * localStorage stays whole, another tab's as much as this one's: only the ids the list no longer
 * has are dropped from it. When there is none, its open profile is gone, or it is the one this tab
 * has open, the pair becomes this tab's.
 */
export function keepProfilesIn(
  existing: readonly number[],
  repair: { open?: number; selection?: readonly number[] } = {}
): void {
  const kept = new Set(uniqueIds(existing))
  const instead = repair.open === undefined ? null : positiveInteger(repair.open)
  if (instead !== null) {
    if (carriedAcrossModes()) openedSelection = []
    if (openedSelection === null) openedSelection = startingChoice().selection
    openedId = instead
    openedMode = currentMode()
  }
  if (repair.selection !== undefined && openedId !== null) {
    openedSelection = uniqueIds(repair.selection)
  }
  if (openedSelection !== null) openedSelection = openedSelection.filter((id) => kept.has(id))
  keepForReload()
  const stored = readActive(localStorage)
  if (stored === null || !kept.has(stored) || stored === openedId) {
    writeChoice()
    return
  }
  const storedSelection = readSelection(localStorage)
  const left = storedSelection.filter((id) => kept.has(id))
  if (left.length !== storedSelection.length) write(SELECTED_PROFILE_IDS_KEY, JSON.stringify(left))
}

/**
 * This tab and the browser keep no profile: sign-out, a session ended, the move to the other
 * storage mode, everything erased. The next profile opened here comes from the profile list.
 */
export function forgetProfile(): void {
  openedId = null
  openedSelection = null
  openedMode = null
  dropTabChoice()
  write(CURRENT_PROFILE_ID_KEY, null)
  write(SELECTED_PROFILE_IDS_KEY, null)
}

/**
 * The profiles `ids` were deleted here: neither this tab nor the last choice names them any more.
 * A tab whose open profile went opens another when its profile list comes in (App.tsx).
 */
export function dropProfiles(ids: readonly number[]): void {
  const gone = new Set(uniqueIds(ids))
  if (gone.size === 0) return
  if (openedSelection !== null) openedSelection = openedSelection.filter((id) => !gone.has(id))
  if (openedId !== null && gone.has(openedId)) openedId = null
  const before = readTabChoice()
  if (before !== null && before.id !== null && gone.has(before.id)) dropTabChoice()
  else keepForReload()
  const stored = readActive(localStorage)
  if (stored !== null && gone.has(stored)) write(CURRENT_PROFILE_ID_KEY, null)
  const storedSelection = readSelection(localStorage)
  if (storedSelection.some((id) => gone.has(id))) {
    const kept = storedSelection.filter((id) => !gone.has(id))
    write(SELECTED_PROFILE_IDS_KEY, kept.length > 0 ? JSON.stringify(kept) : null)
  }
}

/**
 * The profiles in `moved` came back under new ids (`old id -> new id`), the example profiles a
 * reseed made again: this tab and the last choice follow them.
 */
export function followProfileIds(moved: ReadonlyMap<number, number>): void {
  if (moved.size === 0) return
  const follow = (id: number) => moved.get(id) ?? id
  if (openedId !== null) openedId = follow(openedId)
  if (openedSelection !== null) openedSelection = uniqueIds(openedSelection.map(follow))
  if (openedId !== null) keepForReload()
  // Seeded again before this tab opened one: what it had before a reload is gone with its old id.
  else if (moved.has(readTabChoice()?.id ?? 0)) dropTabChoice()
  const stored = readActive(localStorage)
  if (stored !== null && moved.has(stored)) write(CURRENT_PROFILE_ID_KEY, String(follow(stored)))
  const storedSelection = readSelection(localStorage)
  if (storedSelection.some((id) => moved.has(id))) {
    write(SELECTED_PROFILE_IDS_KEY, JSON.stringify(uniqueIds(storedSelection.map(follow))))
  }
}

const testResets: Array<() => void> = []

/** Test use: `reset` runs with `resetTabProfileForTests`, for another tab-own value (shownCurrency). */
export function onTabResetForTests(reset: () => void): void {
  testResets.push(reset)
}

/**
 * Test use: this tab forgets its own values and reads localStorage again, as a new tab does. The
 * shared test setup runs it before each test, so a profile App opened in one test is not the next
 * test's. A reload is this module loaded afresh, with sessionStorage as it was.
 */
export function resetTabProfileForTests(): void {
  openedId = null
  openedSelection = null
  openedMode = null
  dropTabChoice()
  for (const reset of testResets) reset()
}

export function profileRequestHeaders(
  scope: ApiProfileScope,
  storage?: Pick<Storage, 'getItem'>
): Record<string, string> {
  if (scope === 'none') return {}

  const headers: Record<string, string> = {
    'X-Profile-Id': String(activeProfileId(storage)),
  }
  if (scope === 'household') {
    headers['X-Profile-Ids'] = JSON.stringify(householdProfileIds(storage))
  }
  return headers
}

/**
 * The profile a request about one row names: the row's own (`profile_id`), whatever profile is
 * active.
 *
 * A household view lists the rows of every selected profile, so a row on screen need not be the
 * active profile's. A change to it belongs to the profile that owns it: sent as the active profile
 * it answered 404 "Bill not found", and it must never land on the active profile instead. Both
 * runtimes check the person may change the profile named (worker/src/profile.ts getProfileId,
 * local-first's rowWriteProfileId) and refuse View only, Totals only and a profile that is gone.
 *
 * A row without a profile id (an older fixture, a list that never carried one) names the active
 * profile, as every request did before. Both runtimes look a row up by its id and that profile
 * together, so such a request finds no other profile's row.
 */
export function rowProfileId(
  profileId: number | null | undefined,
  storage?: Pick<Storage, 'getItem'>
): number {
  return positiveInteger(profileId) ?? activeProfileId(storage)
}

/** The headers of a request about a row of `profileId`: X-Profile-Id names that row's profile. */
export function rowProfileHeaders(
  profileId: number | null | undefined,
  storage?: Pick<Storage, 'getItem'>
): Record<string, string> {
  return { 'X-Profile-Id': String(rowProfileId(profileId, storage)) }
}

/**
 * The profiles a household read is asked for (X-Profile-Id and X-Profile-Ids), as one comparable
 * key. A page that reloads a list on every write, switch and resume keeps it beside the list on
 * screen, to tell an answer for the profiles asked for now from one for those asked for before.
 */
export function profileReadScope(storage?: Pick<Storage, 'getItem'>): string {
  return JSON.stringify(profileRequestHeaders('household', storage))
}
