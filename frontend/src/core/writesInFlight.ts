/**
 * writesInFlight — the writes to Token Circles still waiting for their answer.
 *
 * apiFetch never cuts a write off (core/apiFetch.ts): a client that hangs up can stop the Worker's
 * work halfway through. So a write on a slow connection is simply still going, and the person is
 * told so: between STILL_SAVING_MS and its cap the connection notice says to keep the app open (a
 * write's own button says "Still saving…" on its own clock, components/form/SubmitButton.tsx).
 * Sign-in, sign-out, 2FA and passkey requests are no change to data and are not counted. Start-up's
 * reload waits for none to be open (core/startAgain.ts), as a reload would cut them, the ones past
 * their cap included.
 */
import { createSignal } from 'solid-js'

/** When a save counts as still saving: 30 s. Its button reads it too (form/SubmitButton.tsx). */
export const STILL_SAVING_MS = 30_000

let stillSavingForTest: number | null = null

/** STILL_SAVING_MS, or the time a test cut it to (apiFetch's __setRequestDeadlinesForTest). */
export const stillSavingMs = (): number => stillSavingForTest ?? STILL_SAVING_MS

/** Test-only: cut STILL_SAVING_MS to `ms`, or put it back with null. */
export function __setStillSavingMsForTest(ms: number | null): void {
  stillSavingForTest = ms
}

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
export function trackWrite(): { slowNow: () => void; pastCap: () => void; done: () => void } {
  let counted = false
  let capped = false
  let finished = false
  setOpen((n) => n + 1)
  const uncount = () => {
    if (!counted) return
    counted = false
    setSlow((n) => n - 1)
  }
  return {
    slowNow: () => {
      if (counted || capped || finished) return
      counted = true
      setSlow((n) => n + 1)
    },
    // Its caller was told it may still go through: the notice stops saying it is still saving, and
    // the write still holds start-up's reload until it settles.
    pastCap: () => {
      capped = true
      uncount()
    },
    done: () => {
      if (finished) return
      finished = true
      setOpen((n) => n - 1)
      uncount()
    },
  }
}

const [queued, setQueued] = createSignal(0)

/** Whether a save waits for an earlier change to its row to settle (apiFetch's lanes). */
export function writesWaitingForEarlier(): boolean {
  return queued() > 0
}

/** One write waiting in its row's lane; call the answer once it goes. */
export function trackWaiting(): () => void {
  let left = false
  setQueued((n) => n + 1)
  return () => {
    if (left) return
    left = true
    setQueued((n) => n - 1)
  }
}
