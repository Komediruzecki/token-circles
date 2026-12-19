/**
 * writesInFlight — the writes to Token Circles still waiting for their answer.
 *
 * apiFetch never cuts a write off (core/apiFetch.ts): a client that hangs up can stop the Worker's
 * work halfway through. So a write on a slow connection is simply still going, and the person is
 * told so: past STILL_SAVING_MS the submit button reads "Still saving…" (components/form) and the
 * connection notice says to keep the app open. Start-up's reload waits for none to be open
 * (core/startAgain.ts), as a reload would cut them.
 */
import { createSignal } from 'solid-js'

const [open, setOpen] = createSignal(0)
const [slow, setSlow] = createSignal(0)

/** How many writes are on their way and unanswered. Reactive. */
export function writesInFlight(): number {
  return open()
}

/** Whether a write has been on its way past STILL_SAVING_MS. Reactive. */
export function writesStillSaving(): boolean {
  return slow() > 0
}

/** A write left: returns `slowNow` (it passed STILL_SAVING_MS) and `done` (it was answered). */
export function trackWrite(): { slowNow: () => void; done: () => void } {
  let counted = false
  let finished = false
  setOpen((n) => n + 1)
  return {
    slowNow: () => {
      if (counted || finished) return
      counted = true
      setSlow((n) => n + 1)
    },
    done: () => {
      if (finished) return
      finished = true
      setOpen((n) => n - 1)
      if (counted) setSlow((n) => n - 1)
    },
  }
}
