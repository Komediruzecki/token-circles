/**
 * Whether this browser keeps the local-first data, and asking it to.
 *
 * On the Free plan everything is in the browser's own storage, which browsers keep on a best effort
 * basis: they may clear it when space runs low, and Safari clears a site's storage after seven days
 * of use without a visit to it (https://webkit.org/blog/10218/). A site can ask to be kept
 * (`navigator.storage.persist()`, https://webkit.org/blog/14403/).
 *
 * - Chromium and WebKit answer without a question to the person, from what they know of the site
 *   (installed, bookmarked, used often; WebKit: opened from the Home Screen). So the app asks once
 *   by itself, after the person's first entry of their own (core/ownEntries.ts).
 * - Firefox asks the person in a prompt. There the app asks only when the person presses the button
 *   in Settings, Data.
 *
 * What is shown always comes from `navigator.storage.persisted()`: the browser's answer of now. The
 * one thing remembered here is that the app has asked, so it asks by itself once per browser.
 * Without the API nothing happens and nothing breaks.
 */

/** The localStorage key that says the app has asked by itself in this browser. */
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

function askedBefore(): boolean {
  try {
    return localStorage.getItem(KEEP_ASKED_KEY) !== null
  } catch {
    // No storage to remember it in: asking again each time is harmless, never asking is not.
    return false
  }
}

function rememberAsked(): void {
  try {
    localStorage.setItem(KEEP_ASKED_KEY, new Date().toISOString())
  } catch {
    // As above.
  }
}

/**
 * Asks by itself, once per browser, in a browser that answers without a question to the person.
 * Resolves true when it asked. Remembered before the ask, so a tab closed while the browser decides
 * still counts as asked.
 */
export async function askOnceByItself(
  nav: Navigator | undefined = globalThis.navigator
): Promise<boolean> {
  const api = keepApi(nav)
  if (!api || asksThePerson(nav?.userAgent ?? '') || askedBefore()) return false
  rememberAsked()
  try {
    if (await api.persisted()) return false
    await api.persist()
  } catch {
    // A private window, or a browser that refuses: Settings shows what it answers.
  }
  return true
}
