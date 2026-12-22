/**
 * Remembers that a visitor left `/where-it-went` only to sign in, so App returns them to the card
 * maker once their account session is established.
 */
const CARD_RETURN_KEY = 'tc-where-it-went-return'

export function markCardReturn(): void {
  try {
    sessionStorage.setItem(CARD_RETURN_KEY, '1')
  } catch {
    // Private browsing or blocked storage: skip the redirect memory.
  }
}

export function takeCardReturn(): boolean {
  try {
    const flagged = sessionStorage.getItem(CARD_RETURN_KEY) === '1'
    if (flagged) sessionStorage.removeItem(CARD_RETURN_KEY)
    return flagged
  } catch {
    return false
  }
}
