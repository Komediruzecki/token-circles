/**
 * Back from paying at Stripe: `/?billing=success&plan=…&interval=…#settings` (the Worker's
 * `success_url`, routes/billing.ts).
 *
 * A bank's app can open that address in another browser than the one that paid. The plan belongs to
 * the account, so the app asks for the account first, and Settings then waits for the plan on Billing.
 *
 * What was paid for is noted for this tab and leaves the address, for two reasons: Google sign-in
 * comes back to the plain address, and "Continue with no account" loads the same address again, where
 * the mode must stay as the person chose it.
 */
import { toAccountMode } from './emailVerification'
import { getStorageMode } from './storage/storageFactory'

const KEY = 'tc:paid-return'

export interface PaidReturn {
  /** The tier the checkout was for; none on an address from before it was named there. */
  plan: string | null
  interval: string | null
}

/** Called before render, on every load (index.tsx). */
export function notePaidReturn(): void {
  try {
    const url = new URL(window.location.href)
    const query = url.searchParams
    if (query.get('billing') === 'success') {
      const paid: PaidReturn = { plan: query.get('plan'), interval: query.get('interval') }
      sessionStorage.setItem(KEY, JSON.stringify(paid))
      for (const name of ['billing', 'plan', 'interval']) query.delete(name)
      toAccountMode()
    } else if (sessionStorage.getItem(KEY) === null || getStorageMode() !== 'self-hosted') {
      return
    }
    if (url.hash === '') url.hash = 'settings'
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  } catch {
    /* no storage: the app opens as on any other address */
  }
}

/** What was paid for, once: Settings waits for it. Without an account there is no plan to wait for. */
export function takePaidReturn(): PaidReturn | null {
  try {
    const noted = sessionStorage.getItem(KEY)
    forgetPaidReturn()
    if (noted === null || getStorageMode() !== 'self-hosted') return null
    return JSON.parse(noted) as PaidReturn
  } catch {
    return null
  }
}

/** The person goes on with no account. */
export function forgetPaidReturn(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* nothing was noted */
  }
}
