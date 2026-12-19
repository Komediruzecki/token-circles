/**
 * The passkey checks the first screen makes, kept out of webauthn.ts so the ceremonies there load
 * only when one runs (components/PasskeyNudge.tsx imports them on demand).
 */
export function passkeysSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'PublicKeyCredential' in window &&
    !!window.navigator.credentials
  )
}

/**
 * One-shot flag bridging a login's reload to the "add a passkey?" nudge on the other side.
 * sessionStorage so it never outlives the tab, and try/catch because storage can be blocked.
 */
const NUDGE_KEY = 'fm:offer-passkey'

export function markPasskeyNudgeAfterLogin(): void {
  try {
    sessionStorage.setItem(NUDGE_KEY, '1')
  } catch {
    // No storage, no nudge — sign-in itself must never notice.
  }
}

export function consumePasskeyNudge(): boolean {
  try {
    const set = sessionStorage.getItem(NUDGE_KEY) === '1'
    if (set) sessionStorage.removeItem(NUDGE_KEY)
    return set
  } catch {
    return false
  }
}
