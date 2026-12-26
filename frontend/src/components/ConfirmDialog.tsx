import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, Show } from 'solid-js'
import { CONFIRM } from '../core/confirm.messages'
import {
  acceptConfirm,
  chooseAlternative,
  confirmRequests,
  resolveConfirm,
} from '../core/confirmStore'
import { useSheetViewport } from '../core/visualViewport'
import { WORDS } from '../core/words.messages'
import { dialogFocus } from '../utils/dialogFocus'
import { pressBeside } from '../utils/pressBeside'
import styles from './ConfirmDialog.module.css'
import { OrbitSpinner } from './OrbitSpinner'

/**
 * How long a red question is up before a tap on its red button counts. The second tap of a double
 * tap comes within that time, and on a phone it can land right there: the dialog comes up in the
 * middle of the screen, over what was tapped.
 */
const SECOND_TAP_MS = 350

export default function ConfirmDialog() {
  useSheetViewport(() => confirmRequests().length > 0)
  // Index, not For: a progress report replaces the request object, and For is keyed by
  // reference — it would tear down and rebuild the dialog on every tick, restarting the
  // spinner. Index keys by position, so the open dialog survives its own updates.
  return (
    <Index each={confirmRequests()}>
      {(req) => {
        const progress = () => req().progress
        const percent = () => {
          const p = progress()
          if (!p || p.done === undefined || p.total === undefined || p.total <= 0) return null
          return Math.min(100, Math.max(0, Math.round((p.done / p.total) * 100)))
        }
        const busyLabel = () => progress()?.label ?? CONFIRM.working
        const lines = () => {
          const message = req().message
          return typeof message === 'string' ? [message] : message
        }
        /** The work takes long, and may never settle: there is a way out. */
        const mayLeave = () => req().stalled && !req().holds
        const [justOpened, setJustOpened] = createSignal(true)
        // By the question's id: one that follows another takes its place in the same dialog. What
        // the work reports leaves the id as it is, so "Try again" takes a tap at once.
        const id = createMemo(() => req().id)
        createEffect(
          on(id, () => {
            setJustOpened(true)
            const timer = setTimeout(() => {
              setJustOpened(false)
            }, SECOND_TAP_MS)
            onCleanup(() => {
              clearTimeout(timer)
            })
          })
        )
        const tooSoon = () => req().danger && justOpened()
        const titleId = () => `confirm-title-${String(req().id)}`
        const bodyId = () => `confirm-body-${String(req().id)}`
        return (
          <div
            class={styles.overlay}
            {...pressBeside(() => {
              resolveConfirm(req().id, false)
            })}
          >
            <div
              ref={(el) => {
                dialogFocus(el, {
                  onEscape: () => {
                    resolveConfirm(req().id, false)
                  },
                })
              }}
              class={styles.dialog}
              role="alertdialog"
              aria-modal="true"
              // Named by its title, or by its message when it has none: a dialog with no name
              // is announced as "alert dialog" and nothing else.
              aria-labelledby={req().title ? titleId() : bodyId()}
              aria-describedby={req().title && lines().length > 0 ? bodyId() : undefined}
              aria-busy={req().busy}
              onClick={(e) => {
                e.stopPropagation()
              }}
            >
              <Show when={req().title}>
                {(title) => (
                  <h2 class={styles.title} id={titleId()}>
                    {title()}
                  </h2>
                )}
              </Show>
              {/* A title that says it all has no line under it. */}
              <Show when={lines().length > 0}>
                <div class={styles.messages} id={bodyId()}>
                  <For each={lines()}>{(line) => <p class={styles.message}>{line}</p>}</For>
                </div>
              </Show>

              <Show when={req().busy}>
                <div class={styles.progress} data-test-id="confirm-progress">
                  {/* OrbitSpinner renders `label` as visible text itself — a second copy here
                      would show the phase twice. */}
                  <OrbitSpinner size={36} label={busyLabel()} />
                  <Show when={percent() !== null}>
                    <div
                      class={styles.barTrack}
                      role="progressbar"
                      aria-label={busyLabel()}
                      aria-valuenow={percent() ?? 0}
                      aria-valuemin="0"
                      aria-valuemax="100"
                    >
                      <div class={styles.barFill} style={{ width: `${percent() ?? 0}%` }} />
                    </div>
                  </Show>
                  <Show when={req().stalled}>
                    <p class={styles.progressLabel} data-test-id="confirm-stalled">
                      {mayLeave() ? CONFIRM.mayClose : CONFIRM.keepOpen}
                    </p>
                  </Show>
                </div>
              </Show>

              <Show when={req().error}>
                <p class={styles.error} data-test-id="confirm-error" role="alert">
                  {req().error}
                </p>
              </Show>

              <div class={styles.actions}>
                <button
                  class={styles.btnCancel}
                  data-test-id="confirm-cancel"
                  disabled={req().busy && !mayLeave()}
                  onClick={() => {
                    resolveConfirm(req().id, false)
                  }}
                >
                  {req().error || mayLeave() ? WORDS.close : req().cancelText}
                </button>
                <Show when={req().alternativeText}>
                  {(text) => (
                    <button
                      class={styles.btnCancel}
                      data-test-id="confirm-alternative"
                      disabled={req().busy}
                      onClick={() => {
                        chooseAlternative(req().id)
                      }}
                    >
                      {text()}
                    </button>
                  )}
                </Show>
                <button
                  class={`${styles.btnConfirm} ${req().danger ? styles.btnDanger : ''}`}
                  data-test-id="confirm-accept"
                  disabled={req().busy}
                  aria-disabled={tooSoon() || undefined}
                  onClick={(e) => {
                    // `detail` counts a pointer's presses; a keyboard's is 0, and it starts on Cancel.
                    if (tooSoon() && e.detail > 0) return
                    void acceptConfirm(req().id)
                  }}
                >
                  {req().busy ? CONFIRM.working : req().error ? WORDS.tryAgain : req().confirmText}
                </button>
              </div>
            </div>
          </div>
        )
      }}
    </Index>
  )
}
