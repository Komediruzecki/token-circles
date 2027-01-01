/**
 * Someone with no account yet asked to make one, and the app starts again on the sign-in screen: it
 * then opens on Create account. Kept for this tab, and only for the next time the screen opens.
 */
const KEY = 'sign_up_first'

export function askForSignUp(): void {
  try {
    sessionStorage.setItem(KEY, '1')
  } catch {
    /* the screen opens on signing in, one press away */
  }
}

export function takeSignUpFirst(): boolean {
  try {
    const asked = sessionStorage.getItem(KEY) !== null
    sessionStorage.removeItem(KEY)
    return asked
  } catch {
    return false
  }
}
