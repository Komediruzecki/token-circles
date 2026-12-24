/**
 * A kit form's submit button, which says the form is working while it sends.
 *
 * While `busy` it reads "Saving…", or `savingLabel` where the save has its own verb ("Adding…"), or
 * `busyLabel` where nothing is saved ("Signing in…"). It is `aria-disabled` then, not `disabled`: a
 * disabled button loses focus, so a keyboard user who pressed it would be dropped at the top of the
 * page. It stays focusable, and a click on it while it is busy does nothing. The form's own submit
 * sends once anyway, however it is triggered.
 *
 * `unchanged` is the same for a form with nothing new to send, like a settings form that is saved:
 * the button says what its children say ("Saved"), is `aria-disabled`, and a click on it sends
 * nothing. The person who just saved keeps their place on the button.
 *
 * A save still on its way after STILL_SAVING_MS on this button's own clock reads "Still saving…",
 * and one that waits for an earlier change to its row reads "Waiting for your earlier change…"
 * (core/apiFetch.ts): only for a save, never under a `busyLabel`, for signing in or sending a code.
 * Token Circles never cuts a write off, so on a slow connection the person is told it is still
 * going rather than left looking at the same word.
 *
 * `blocked` is the same while something beside the button has to be done first, like ticking the
 * captcha's box: the button keeps its words, and the line that says what to do describes it
 * (pass its id as `aria-describedby`). Give the form the same as its `blocked` option, so a submit
 * that does not come through the button (Enter in a field) does nothing either.
 */
import { createEffect, createSignal, onCleanup, splitProps } from 'solid-js'
import { stillSavingMs, writesWaitingSince } from '../../core/writesInFlight'
import styles from './Form.module.css'
import type { JSX } from 'solid-js'

export interface SubmitButtonProps extends Omit<
  JSX.ButtonHTMLAttributes<HTMLButtonElement>,
  'type' | 'disabled' | 'onClick'
> {
  /** True while the form sends: pass `form.submitting()`. */
  busy: boolean
  /** What the button says while it saves, where "Saving…" is not the word: "Adding…". */
  savingLabel?: string
  /** What the button says while it does something that saves nothing: "Signing in…". Goes first. */
  busyLabel?: string
  /** True while there is nothing new to send: the button is inactive but keeps focus. */
  unchanged?: boolean
  /** True while something beside the button has to be done first: inactive, and keeps focus. */
  blocked?: boolean
  children: JSX.Element
}

export const SAVING = 'Saving…'
export const STILL_SAVING = 'Still saving…'
export const WAITING_FOR_EARLIER = 'Waiting for your earlier change…'

export default function SubmitButton(props: SubmitButtonProps): JSX.Element {
  const [local, button] = splitProps(props, [
    'busy',
    'savingLabel',
    'busyLabel',
    'unchanged',
    'blocked',
    'children',
    'class',
  ])
  const inactive = () => local.busy || local.unchanged === true || local.blocked === true
  // Blocked looks like unchanged: inactive, and nothing in progress. It waits for the person.
  const classes = () =>
    [
      styles.submit,
      (local.unchanged || local.blocked) && !local.busy ? styles.unchanged : '',
      local.class,
    ]
      .filter(Boolean)
      .join(' ')
  // This button's own save, on its own clock (review of #894, round 3): past STILL_SAVING_MS it is
  // still saving, whatever another form's write is doing. Work that saves nothing never says so.
  const [slowHere, setSlowHere] = createSignal(false)
  /** When this button's save began: a write queued since then is its own (writesWaitingSince). */
  const [busySince, setBusySince] = createSignal(Number.POSITIVE_INFINITY)
  createEffect(() => {
    if (!local.busy) {
      setSlowHere(false)
      setBusySince(Number.POSITIVE_INFINITY)
      return
    }
    setBusySince(Date.now())
    const timer = setTimeout(() => setSlowHere(true), stillSavingMs())
    onCleanup(() => {
      clearTimeout(timer)
    })
  })
  const busyText = () => {
    if (local.busyLabel !== undefined) return local.busyLabel
    if (writesWaitingSince(busySince())) return WAITING_FOR_EARLIER
    if (slowHere()) return STILL_SAVING
    return local.savingLabel ?? SAVING
  }
  return (
    <button
      {...button}
      type="submit"
      class={classes()}
      aria-disabled={inactive() ? 'true' : undefined}
      onClick={(event) => {
        if (inactive()) event.preventDefault()
      }}
    >
      {local.busy ? busyText() : local.children}
    </button>
  )
}
