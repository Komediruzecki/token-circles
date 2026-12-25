/**
 * Start-up could not tell who is signed in (App's onMount: no answer, or the Worker failing its
 * own question). Ask again until `/auth/me` itself answers, not the app origin: the API lives on
 * another host, and a reload on the origin's word alone would repeat while the API stays out of
 * reach. Then a reload runs start-up again with the answer, when it changes what is on screen:
 * always for the app opened on trust (`inApp`), and for the sign-in screen only when the session
 * holds after all. Not over something half typed or a form not saved yet, not while a change is
 * still on its way, and not twice within two minutes, so a Worker that flaps cannot reload the
 * page in a loop: a toast offers the reload instead.
 *
 * A chunk of its own, which App imports after such a start: none of it runs before the first
 * screen, so it stays out of the entry chunk (scripts/check-entry-size.mjs). An offline start is
 * when it runs, so the service worker's install brings it in (SHELL_CHUNKS, src/shellChunks.ts).
 */
import { api, toast } from './api.js'
import { userIsMidEntry } from './appVersion'
import { noteServerTrouble, whenReachable } from './connectivity'
import { FAILURE } from './failures.messages'
import { formsHoldInput } from './unsavedInput'
import { WORDS } from './words.messages'
import { writesInFlight } from './writesInFlight'

/** When this tab last reloaded for an answer, so a flapping Worker cannot loop it. */
const RELOADED_KEY = 'tc-start-again'

/** `closed`: whether the App that asked has closed meanwhile; it stops at once if so. */
export async function startAgainOnceAnswered(inApp: boolean, closed: () => boolean): Promise<void> {
  let answer: Awaited<ReturnType<typeof api.sessionCheck>>
  for (let wait = 2_000; ; wait = Math.min(wait * 2, 30_000)) {
    await whenReachable()
    if (closed()) return
    answer = await api.sessionCheck()
    if (closed()) return
    if (answer.kind !== 'unanswered') break
    noteServerTrouble(answer.why === 'server')
    await new Promise((done) => setTimeout(done, wait))
    if (closed()) return
  }
  noteServerTrouble(false)
  if (!inApp && answer.kind !== 'signed-in') return
  let lately = false
  try {
    const at = Number(sessionStorage.getItem(RELOADED_KEY) ?? 0)
    lately = at > 0 && Date.now() - at < 2 * 60_000
  } catch {
    /* storage blocked: no guard, still one reload per answer */
  }
  // Never while a change is on its way (a reload would cut it: core/apiFetch.ts) or a form holds
  // what someone typed and has not saved: the toast offers the reload instead.
  if (!lately && !userIsMidEntry() && writesInFlight() === 0 && !formsHoldInput()) {
    try {
      sessionStorage.setItem(RELOADED_KEY, String(Date.now()))
    } catch {
      /* see above */
    }
    window.location.reload()
    return
  }
  toast(FAILURE.answersAgain, 'info', {
    durationMs: 60_000,
    // Reload would lose what is typed in an open sheet.
    waits: true,
    action: {
      label: WORDS.reload,
      onClick: () => {
        window.location.reload()
      },
    },
  })
}
