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
 */
import { createSignal } from 'solid-js'
import { getCurrentProfile, getProfiles, setProfileCurrency } from './appStore'
import { normalizeCurrencyCode } from './currencies'
import { getStorageMode } from './storage/storageFactory'

const KEY = 'localCurrency'

const [changes, setChanges] = createSignal(0)

function kept(): string {
  try {
    return normalizeCurrencyCode(localStorage.getItem(KEY), 'EUR')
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
  const next = normalizeCurrencyCode(code, kept())
  if (next === kept()) return
  try {
    localStorage.setItem(KEY, next)
  } catch {
    return
  }
  setChanges((n) => n + 1)
}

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

// Another tab changed it: the profile it opened is the one this tab's next read is for, too.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === KEY || event.key === null) setChanges((n) => n + 1)
  })
}
