import { IN_THE_JAR, WHERE_IT_WENT } from './hashRoute'
import type { CardRoute } from './hashRoute'

/**
 * Remembers that a visitor left a public card route only to sign in, so App returns them to that
 * card once their account session is established.
 */
const CARD_RETURN_KEY = 'tc-where-it-went-return'

export function markCardReturn(view: CardRoute = WHERE_IT_WENT): void {
  try {
    sessionStorage.setItem(CARD_RETURN_KEY, view)
  } catch {
    // Private browsing or blocked storage: skip the redirect memory.
  }
}

export function takeCardReturn(): CardRoute | null {
  try {
    const raw = sessionStorage.getItem(CARD_RETURN_KEY)
    if (raw === '1' || raw === WHERE_IT_WENT) {
      sessionStorage.removeItem(CARD_RETURN_KEY)
      return WHERE_IT_WENT
    }
    if (raw === IN_THE_JAR) {
      sessionStorage.removeItem(CARD_RETURN_KEY)
      return IN_THE_JAR
    }
    return null
  } catch {
    return null
  }
}
