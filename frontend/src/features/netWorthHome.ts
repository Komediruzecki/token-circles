/**
 * "Add your home's value": from the Dashboard's question or the lists behind net worth, Add account
 * opens on Property, and once the property is saved the loans the question named are counted.
 * The loans wait in this tab's session storage between the two pages.
 */
import { apiPut } from '../core/api'

/** The Accounts page, with Add account open on Property. */
export const ADD_HOME_HASH = '#accounts?add=property'

const PENDING_KEY = 'net_worth_count_after_home'

interface PendingLoan {
  id: number
  profile_id: number
}

/** Whether `hash` asks the Accounts page to open Add account on Property. */
export function asksToAddHome(hash: string): boolean {
  const [path, query = ''] = hash.replace(/^#/, '').split('?')
  return path === 'accounts' && new URLSearchParams(query).get('add') === 'property'
}

/** Opens Add account on Property; `loans` are counted once the property is saved. */
export function addHomeValue(loans: readonly PendingLoan[] = []): void {
  try {
    if (loans.length > 0) {
      sessionStorage.setItem(
        PENDING_KEY,
        JSON.stringify(loans.map(({ id, profile_id }) => ({ id, profile_id })))
      )
    } else {
      sessionStorage.removeItem(PENDING_KEY)
    }
  } catch {
    /* ignore storage failures: the home is still added */
  }
  window.location.hash = ADD_HOME_HASH
}

/** Forgets the loans waiting: Add account was shut without a property. */
export function forgetHomeLoans(): void {
  try {
    sessionStorage.removeItem(PENDING_KEY)
  } catch {
    /* ignore storage failures */
  }
}

/**
 * A property was saved: the loans waiting are counted, each in its own profile. Answers how many
 * were. A loan that cannot be counted stays as it was, and the Dashboard asks about it again.
 */
export async function countLoansAfterHome(): Promise<number> {
  let pending: PendingLoan[] = []
  try {
    const raw = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? '[]') as unknown
    if (Array.isArray(raw)) {
      pending = raw.filter(
        (row): row is PendingLoan =>
          typeof row === 'object' &&
          row !== null &&
          Number.isInteger((row as PendingLoan).id) &&
          Number.isInteger((row as PendingLoan).profile_id)
      )
    }
    sessionStorage.removeItem(PENDING_KEY)
  } catch {
    return 0
  }
  let counted = 0
  for (const loan of pending) {
    try {
      await apiPut(`/api/loans/${loan.id}`, { in_net_worth: 1 }, { profileId: loan.profile_id })
      counted++
    } catch {
      /* left as it was: the question asks about it again */
    }
  }
  return counted
}
