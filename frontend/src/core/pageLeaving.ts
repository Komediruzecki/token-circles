/**
 * pageLeaving — is this page going away (a reload, a link to another address)?
 *
 * When it is, the browser cancels every request still on its way, and each one fails as if the
 * network had: Chromium fires `pagehide` and then rejects them all with "Failed to fetch", Firefox
 * cancels them after `beforeunload`. Those are not failures. apiFetch reads this to hand them back
 * as cancelled (ApiError.cancelled), which nothing logs and the connection notice does not hear.
 *
 * A page that stays after `beforeunload` (a download, a mailto: link) is in use again at the next
 * tap or key, and a page shown again from the back-forward cache fires `pageshow`: either one ends
 * the leaving, so a real failure after it is reported as before.
 */
let leaving = false

export function pageIsLeaving(): boolean {
  return leaving
}

/** Follow the page's unload and return. Call once, before the app renders; returns the teardown. */
export function watchPageLeaving(): () => void {
  const going = () => {
    leaving = true
  }
  const staying = () => {
    leaving = false
  }
  const events: Array<[string, () => void]> = [
    ['beforeunload', going],
    ['pagehide', going],
    ['pageshow', staying],
    ['pointerdown', staying],
    ['keydown', staying],
  ]
  for (const [name, handler] of events) window.addEventListener(name, handler, true)
  return () => {
    for (const [name, handler] of events) window.removeEventListener(name, handler, true)
    leaving = false
  }
}
