/**
 * What was typed into Rent vs. Buy, kept on this device for each profile: a home someone is
 * thinking of is nobody else's to read (PROFILE_LOCAL_KEY_PREFIXES has it too).
 */
import type { RentBuyInput } from './calcHelpers'

const SAVED = 'rentBuyCalculatorSettings'
const keyFor = (owner: string): string => `${SAVED}:${owner}`

/**
 * What was kept for `owner` (core/deviceOwner.ts), each value to be checked by its field. Up to
 * 6.0 one entry served every profile in the browser: `takesOld` hands it to this one.
 */
export function readRentBuy(
  owner: string,
  takesOld: boolean
): Partial<Record<keyof RentBuyInput, unknown>> {
  try {
    const old = takesOld ? localStorage.getItem(SAVED) : null
    if (old !== null) {
      if (localStorage.getItem(keyFor(owner)) === null) localStorage.setItem(keyFor(owner), old)
      localStorage.removeItem(SAVED)
    }
    const kept: unknown = JSON.parse(localStorage.getItem(keyFor(owner)) ?? '{}')
    return kept !== null && typeof kept === 'object' ? kept : {}
  } catch {
    // Unreadable, or storage is off: the page opens with its own figures.
    return {}
  }
}

export function saveRentBuy(owner: string, input: RentBuyInput): void {
  try {
    localStorage.setItem(keyFor(owner), JSON.stringify(input))
  } catch {
    // Storage off or full: the page works, it only forgets.
  }
}
