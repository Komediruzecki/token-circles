/**
 * A sign-out asked for from a page (Settings > Account > Sign out): App's signOutAsked runs it, the
 * same as the rail's and the phone panel's Log out, so entries waiting on the device are asked
 * about first. App listens for the event; nothing else signs out from a page.
 */
export const SIGN_OUT_REQUEST_EVENT = 'tc:sign-out-request'

export function requestSignOut(): void {
  window.dispatchEvent(new Event(SIGN_OUT_REQUEST_EVENT))
}
