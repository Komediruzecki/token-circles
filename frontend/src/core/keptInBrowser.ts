/**
 * Whether this browser keeps the local-first data, and asking it to.
 *
 * On the Free plan everything is in the browser's own storage, which browsers keep on a best effort
 * basis: they may clear it when space runs low, and Safari clears a site's storage after seven days
 * of use without a visit to it (https://webkit.org/blog/10218/). A site can ask to be kept
 * (`navigator.storage.persist()`, https://webkit.org/blog/14403/).
 *
 * - Chromium and WebKit answer without a question to the person, from what they know of the site
 *   (installed, bookmarked, used often; WebKit: opened from the Home Screen). So the app asks by
 *   itself after an entry of the person's own (core/ownEntries.ts) and after a restore, again at
 *   most once in 24 hours until the browser agrees (askAfterOwnEntry).
 * - Firefox asks the person in a prompt. There the app asks only when the person presses the button
 *   in Settings, Data.
 *
 * What is shown always comes from `navigator.storage.persisted()`: the browser's answer of now. The
 * one thing remembered here is when the app last asked by itself.
 * Without the API nothing happens and nothing breaks.
 */

/** The localStorage key with the moment the app last asked by itself in this browser. */
export const KEEP_ASKED_KEY = 'finance_keep_asked'

/** The part of the Storage API this uses. */
export interface KeepApi {
  persist(): Promise<boolean>
  persisted(): Promise<boolean>
}

/** What Settings shows. */
export interface KeptAnswer {
  /** True when the browser has agreed to keep the data. */
  kept: boolean
  /** True when asking again may change the answer: the API is there, and nobody said no for good. */
  canAsk: boolean
}

/** The Storage API, or null in a browser without it. */
export function keepApi(nav: Navigator | undefined = globalThis.navigator): KeepApi | null {
  const storage = nav?.storage as Partial<KeepApi> | undefined
  if (!storage) return null
  if (typeof storage.persist !== 'function' || typeof storage.persisted !== 'function') return null
  return storage as KeepApi
}

/**
 * True in Firefox, which asks the person rather than deciding itself. Firefox on iOS is WebKit and
 * says FxiOS, not Firefox/.
 */
export function asksThePerson(userAgent: string = globalThis.navigator?.userAgent ?? ''): boolean {
  return /\bFirefox\//.test(userAgent) && !/\bSeamonkey\//.test(userAgent)
}

/** The permission's state, or null where the browser cannot say (Safari throws for this name). */
async function permissionState(nav: Navigator | undefined): Promise<PermissionState | null> {
  try {
    const status = await nav?.permissions?.query({ name: 'persistent-storage' as PermissionName })
    return status?.state ?? null
  } catch {
    return null
  }
}

/**
 * The browser's answer of now. An API that throws, as in some private windows, counts as not kept,
 * and asking it again cannot help.
 */
export async function readKept(
  nav: Navigator | undefined = globalThis.navigator
): Promise<KeptAnswer> {
  const api = keepApi(nav)
  if (!api) return { kept: false, canAsk: false }
  let kept: boolean
  try {
    kept = await api.persisted()
  } catch {
    return { kept: false, canAsk: false }
  }
  if (kept) return { kept: true, canAsk: false }
  // A person who said no in Firefox's prompt has said it for good: the browser asks no more.
  return { kept: false, canAsk: (await permissionState(nav)) !== 'denied' }
}

/** Asks now, on a press: in Firefox this is the person's prompt. Resolves to the answer after it. */
export async function askToKeep(
  nav: Navigator | undefined = globalThis.navigator
): Promise<KeptAnswer> {
  const api = keepApi(nav)
  if (!api) return { kept: false, canAsk: false }
  try {
    await api.persist()
  } catch {
    // The answer below says what the browser decided, a refusal included.
  }
  return readKept(nav)
}

/** The least time between two asks the app makes by itself: 24 hours, not a calendar day. */
export const ASK_AGAIN_AFTER_MS = 24 * 60 * 60 * 1000

/** When the app last asked by itself, in ms, or null when it never has (or cannot remember). */
function lastAsk(): number | null {
  try {
    const at = Date.parse(localStorage.getItem(KEEP_ASKED_KEY) ?? '')
    return Number.isFinite(at) ? at : null
  } catch {
    // No storage to remember it in: asking on each entry is harmless, never asking is not.
    return null
  }
}

function rememberAsk(now: number): void {
  try {
    localStorage.setItem(KEEP_ASKED_KEY, new Date(now).toISOString())
  } catch {
    // As above.
  }
}

/**
 * Asks by itself, after an entry of the person's own, in a browser that answers without a question
 * to the person. Chromium decides from how well it knows the site, so the first answer is often a
 * silent no, and a later one can be yes ("it can be requested again later and will be evaluated
 * using the same heuristics", https://web.dev/articles/persistent-storage). So while the browser
 * has not agreed, it asks again, at most once in 24 hours: never on a page load, and not on every
 * save. `soon` asks whatever the time since the last ask: a restore, the moment that matters most
 * in a fresh Home Screen app. Resolves true when it asked. The moment is written before the ask,
 * so a tab closed while the browser decides still counts.
 */
export async function askAfterOwnEntry(
  nav: Navigator | undefined = globalThis.navigator,
  { now = Date.now(), soon = false }: { now?: number; soon?: boolean } = {}
): Promise<boolean> {
  const api = keepApi(nav)
  if (!api || asksThePerson(nav?.userAgent ?? '')) return false
  const last = lastAsk()
  if (!soon && last !== null && now - last < ASK_AGAIN_AFTER_MS && now >= last) return false
  try {
    if (await api.persisted()) return false
  } catch {
    // A private window: asking cannot help.
    return false
  }
  rememberAsk(now)
  try {
    await api.persist()
  } catch {
    // A browser that refuses by throwing: Settings shows what it answers.
  }
  return true
}
