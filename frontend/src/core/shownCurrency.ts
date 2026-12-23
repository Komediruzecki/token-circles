/**
 * The currency amounts are shown in: the base currency of the profile that is open.
 *
 * The profile list says which it is (GET /api/profiles) and App shows it (App.tsx). The browser
 * keeps the last one as `localCurrency`, for the first screen, which comes before the list. Only
 * Settings and the setup wizard used to write that key, so a profile in dollars read in euros on
 * every other device, and what was added there was filed in euros.
 *
 * Read in JSX or an effect, it follows a change: a page that is already open is written again in
 * the new currency.
 *
 * Each tab keeps its own, as it keeps its own open profile (core/apiProfileScope.ts). It used to
 * follow the `storage` event, so a profile in forints opened in another tab turned this tab's euro
 * amounts into forints, and an account made here was filed in forints. localStorage keeps the last
 * one shown, for the first screen of a new tab, and sessionStorage this tab's, for a reload of it.
 * A base currency changed in another tab for the profile open here still arrives: through the
 * profile list, as any other write does (core/tabSync.ts, `entityVersion('profiles')`, App.tsx).
 */
import { createSignal } from 'solid-js'
import { onTabResetForTests } from './apiProfileScope'
import { getCurrentProfile, getProfiles, setProfileCurrency } from './appStore'
import { normalizeCurrencyCode } from './currencies'
import { getStorageMode } from './storage/storageFactory'

const KEY = 'localCurrency'
/** sessionStorage: this tab's own, for a reload of it. */
const TAB_KEY = 'tc:tab-currency'

const [changes, setChanges] = createSignal(0)

/**
 * This tab's own, once it has shown one. Until then the one it showed before a reload, or the last
 * one shown in any tab.
 */
let shown: string | null = null

function kept(): string {
  if (shown !== null) return shown
  try {
    return normalizeCurrencyCode(
      sessionStorage.getItem(TAB_KEY) ?? localStorage.getItem(KEY),
      'EUR'
    )
  } catch {
    return 'EUR'
  }
}

export function getLocalCurrency(): string {
  changes()
  return kept()
}

/** Show amounts in `code` from now on. A code that is not one changes nothing. */
export function showCurrency(code: string): void {
  const before = kept()
  const next = normalizeCurrencyCode(code, before)
  // This tab's from now on, the one it showed already included: another tab's is that tab's.
  shown = next
  try {
    sessionStorage.setItem(TAB_KEY, next)
    if (next !== before) localStorage.setItem(KEY, next)
  } catch {
    // This tab shows it all the same; the next start shows the one kept before.
  }
  if (next === before) return
  setChanges((n) => n + 1)
}

// A test starts as a new tab does: from what localStorage keeps (src/test-setup.ts).
onTabResetForTests(() => {
  shown = null
  sessionStorage.removeItem(TAB_KEY)
})

/**
 * The base currency stored for the open profile: null while none was chosen for it, undefined while
 * the profile list is not in.
 */
export function openProfileCurrency(): string | null | undefined {
  const open = getCurrentProfile()?.id
  return getProfiles().find((profile) => profile.id === open)?.currency
}

/** `code` was just saved as the open profile's base currency (PUT /api/settings). */
export function noteBaseCurrency(code: string): void {
  // The browser keeps one for all its profiles, the Worker one per profile.
  setProfileCurrency(code, getStorageMode() === 'serverless')
  showCurrency(code)
}
