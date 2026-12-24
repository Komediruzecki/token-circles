/**
 * ConnectionNotice — the one line that says Token Circles can't be reached, on the screen that is
 * showing: above the page in the app, at the top of the card on the sign-in screen.
 *
 * It is the only offline indicator the app has. Pages and cards that failed to load say "You're
 * offline" in their own place (describeFailure), but nothing else keeps a banner of its own, so
 * a dropped connection reads the same on every page. When the connection comes back it says so
 * for a moment and goes; the data reloads by itself (dataRevalidation.ts).
 *
 * Its words depend on what needs the connection: a signed-in account, the sign-in itself, or
 * nothing at all on a device whose data is local.
 *
 * Signed in, it also counts the quick-entry adds waiting on this device for the connection
 * (core/entryQueue.ts), online too while any waits for a fix, and Review opens their list.
 */
import { createEffect, createSignal, on, onCleanup, Show } from 'solid-js'
import { connection, serverIsFailing } from '../core/connectivity'
import { openWaitingEntries, refusedCount, waitingCount } from '../core/entryQueue'
import { writesStillSaving } from '../core/writesInFlight'
import { CONNECTION } from './connectionNotice.messages'
import styles from './ConnectionNotice.module.css'
import type { Connection } from '../core/connectivity'

/** What the connection is needed for: the signed-in account, signing in, or nothing (local). */
export type NoticeContext = 'account' | 'sign-in' | 'device'

/** How long "You're back online." stays before the line goes. */
export const BACK_ONLINE_MS = 3_000

/** What the line says while the Worker answers the sign-in check with an error of its own. */
const serverTroubleWords = (where: NoticeContext): string | null =>
  where === 'device' ? null : CONNECTION.failing(where)

/** The line for `state` in `where`, or null when there is nothing to say. */
export function connectionWords(state: Connection, where: NoticeContext): string | null {
  if (state === 'online') return null
  return state === 'offline' ? CONNECTION.offline(where) : CONNECTION.unreachable(where)
}

/** The count of quick entries waiting on this device, with how many need a fix. */
function waitingWords(count: number, refused: number): string | null {
  if (count === 0) return null
  const waiting = CONNECTION.waiting(count)
  if (refused === 0) return waiting
  return CONNECTION.waitingAndFix({ waiting, fix: CONNECTION.needFix(refused) })
}

function WaitingIcon() {
  return (
    <svg
      class={styles.icon}
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  )
}

function NoConnectionIcon() {
  return (
    <svg
      class={styles.icon}
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 8.8a14 14 0 0 1 5-2.9" />
      <path d="M12 5.2a14 14 0 0 1 9.5 3.6" />
      <path d="M5.6 12.4a9 9 0 0 1 3.7-2.1" />
      <path d="M15.4 10.9a9 9 0 0 1 3 1.5" />
      <path d="M9 15.8a4.5 4.5 0 0 1 6 0" />
      <circle cx="12" cy="19.4" r="0.9" fill="currentColor" stroke="none" />
      <path d="M4 3l16 18" />
    </svg>
  )
}

function ConnectedIcon() {
  return (
    <svg
      class={styles.icon}
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 8.8a14 14 0 0 1 19 0" />
      <path d="M5.6 12.4a9 9 0 0 1 12.8 0" />
      <path d="M9 15.8a4.5 4.5 0 0 1 6 0" />
      <circle cx="12" cy="19.4" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  )
}

export default function ConnectionNotice(props: { where: NoticeContext }) {
  const [backOnline, setBackOnline] = createSignal(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  createEffect(
    on(connection, (now, before) => {
      clearTimeout(timer)
      if (now !== 'online') {
        setBackOnline(false)
        return
      }
      if (before === undefined || before === 'online') return
      setBackOnline(true)
      timer = setTimeout(() => setBackOnline(false), BACK_ONLINE_MS)
    })
  )
  onCleanup(() => {
    clearTimeout(timer)
  })
  // A change past STILL_SAVING_MS is never cut off (core/apiFetch.ts), and closing the app could
  // leave it unsaved.
  const words = () =>
    connectionWords(connection(), props.where) ??
    (serverIsFailing() ? serverTroubleWords(props.where) : null) ??
    (writesStillSaving() ? CONNECTION.stillSaving : null)
  const waiting = () =>
    props.where === 'account' ? waitingWords(waitingCount(), refusedCount()) : null
  const state = () => {
    if (words() === null) return 'entries-waiting'
    if (connection() !== 'online') return connection()
    return serverIsFailing() ? 'server-failing' : 'still-saving'
  }
  return (
    // The live region is always there, so a screen reader hears the line when it appears.
    <div class={styles.slot} role="status" aria-live="polite">
      <Show when={words() !== null || waiting() !== null}>
        <p class={styles.notice} data-test-id="connection-notice" data-state={state()}>
          <Show when={words() !== null} fallback={<WaitingIcon />}>
            <NoConnectionIcon />
          </Show>
          <Show when={words()}>{(text) => <span class={styles.text}>{text()}</span>}</Show>
          <Show when={waiting()}>
            {(line) => (
              <>
                <span class={styles.waiting} data-test-id="entries-waiting">
                  {line()}
                </span>
                <button
                  type="button"
                  class={styles.review}
                  data-test-id="entries-waiting-review"
                  onClick={openWaitingEntries}
                >
                  {CONNECTION.review}
                </button>
              </>
            )}
          </Show>
        </p>
      </Show>
      <Show when={words() === null && waiting() === null && backOnline()}>
        <p
          class={`${styles.notice} ${styles.back}`}
          data-test-id="connection-notice"
          data-state="back-online"
        >
          <ConnectedIcon />
          <span class={styles.text}>{CONNECTION.backOnline}</span>
        </p>
      </Show>
    </div>
  )
}
