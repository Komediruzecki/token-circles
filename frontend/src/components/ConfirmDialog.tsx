import { For, Index, Show } from 'solid-js'
import {
  acceptConfirm,
  chooseAlternative,
  confirmRequests,
  resolveConfirm,
} from '../core/confirmStore'
import { useSheetViewport } from '../core/visualViewport'
import { dialogFocus } from '../utils/dialogFocus'
import styles from './ConfirmDialog.module.css'
import { OrbitSpinner } from './OrbitSpinner'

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
        const busyLabel = () => progress()?.label ?? 'Working…'
        const lines = () => {
          const message = req().message
          return typeof message === 'string' ? [message] : message
        }
        /** The work takes long, and may never settle: there is a way out. */
        const mayLeave = () => req().stalled && !req().holds
        const titleId = () => `confirm-title-${String(req().id)}`
        const bodyId = () => `confirm-body-${String(req().id)}`
        return (
          <div
            class={styles.overlay}
            onClick={() => {
              resolveConfirm(req().id, false)
            }}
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
              aria-describedby={req().title ? bodyId() : undefined}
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
              <div class={styles.messages} id={bodyId()}>
                <For each={lines()}>{(line) => <p class={styles.message}>{line}</p>}</For>
              </div>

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
                      {mayLeave()
                        ? 'This is taking longer than usual. You can close this: the action may still finish on its own.'
                        : 'This can take a few minutes. Keep this page open.'}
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
                  {req().error || mayLeave() ? 'Close' : req().cancelText}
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
                  onClick={() => {
                    void acceptConfirm(req().id)
                  }}
                >
                  {req().busy ? 'Working…' : req().error ? 'Try again' : req().confirmText}
                </button>
              </div>
            </div>
          </div>
        )
      }}
    </Index>
  )
}
