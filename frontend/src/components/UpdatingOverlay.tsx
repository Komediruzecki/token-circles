/**
 * UpdatingOverlay — the screen between tapping Reload on the update notice and the new version
 * taking over. State lives in core/updateReload.ts; this only draws it.
 *
 * Mounted in Root beside the toasts, outside App's loading gate, so it shows on any screen the
 * notice can appear on.
 */
import { Match, Show, Switch } from 'solid-js'
import { serverVersion } from '../core/appVersion'
import { dismissUpdateFailure, startUpdateReload, updatePhase } from '../core/updateReload'
import { UPDATING } from '../core/updating.messages'
import { WORDS } from '../core/words.messages'
import { OrbitSpinner } from './OrbitSpinner'
import styles from './UpdatingOverlay.module.css'

export default function UpdatingOverlay() {
  /** A sentence about the new version: by its number, once the server has said it. */
  const about = (sentence: 'switching' | 'offline' | 'stuck') => {
    const version = serverVersion()
    return UPDATING[sentence](version ? 'named' : 'unnamed', { version: version ?? '' })
  }
  const slow = () => {
    const phase = updatePhase()
    return phase.kind === 'updating' && phase.slow
  }
  const reason = () => {
    const phase = updatePhase()
    return phase.kind === 'failed' ? phase.reason : null
  }
  return (
    <Show when={updatePhase().kind !== 'idle'}>
      <div class={styles.overlay} data-test-id="update-overlay">
        <Switch>
          <Match when={updatePhase().kind === 'updating'}>
            <div
              class={styles.card}
              role="dialog"
              aria-modal="true"
              aria-labelledby="update-progress-title"
              aria-describedby="update-progress-detail"
            >
              <OrbitSpinner size={72} label={UPDATING.label} />
              <h2 id="update-progress-title" class={styles.title}>
                {UPDATING.title}
              </h2>
              <p id="update-progress-detail" class={styles.detail} aria-live="polite">
                {slow() ? UPDATING.slow : about('switching')}
              </p>
            </div>
          </Match>
          <Match when={updatePhase().kind === 'failed'}>
            <div
              class={styles.card}
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="update-failed-title"
              aria-describedby="update-failed-detail"
            >
              <svg
                class={styles.icon}
                viewBox="0 0 24 24"
                width="40"
                height="40"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <line x1="12" y1="7.5" x2="12" y2="13" />
                <line x1="12" y1="16.5" x2="12.01" y2="16.5" />
              </svg>
              <Switch>
                <Match when={reason() === 'offline'}>
                  <h2 id="update-failed-title" class={styles.title}>
                    {UPDATING.offlineTitle}
                  </h2>
                  <p id="update-failed-detail" class={styles.detail}>
                    {about('offline')}
                  </p>
                </Match>
                <Match when={reason() === 'stuck'}>
                  <h2 id="update-failed-title" class={styles.title}>
                    {UPDATING.stuckTitle}
                  </h2>
                  <p id="update-failed-detail" class={styles.detail}>
                    {about('stuck')}
                  </p>
                </Match>
              </Switch>
              <div class={styles.actions}>
                <button type="button" class={styles.secondary} onClick={dismissUpdateFailure}>
                  {UPDATING.notNow}
                </button>
                <button
                  type="button"
                  class={styles.primary}
                  // The failure notice is modal: put the keyboard on its main action.
                  ref={(el) => {
                    queueMicrotask(() => {
                      el.focus()
                    })
                  }}
                  onClick={() => {
                    startUpdateReload()
                  }}
                >
                  {WORDS.tryAgain}
                </button>
              </div>
            </div>
          </Match>
        </Switch>
      </div>
    </Show>
  )
}
