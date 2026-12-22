/**
 * Settings, Data, for data that is only in this browser (local-first): whether the browser keeps it
 * (core/keptInBrowser.ts), and when it was last backed up (core/lastBackup.ts). Two rows above the
 * Backup card's buttons. A signed-in account's data is on the server, and these are not drawn.
 */
import { createSignal, onMount, Show } from 'solid-js'
import { toast } from '../../core/api'
import { askToKeep, readKept } from '../../core/keptInBrowser'
import { lastBackup, lastBackupText } from '../../core/lastBackup'
import styles from '../SettingsPage.module.css'
import type { KeptAnswer } from '../../core/keptInBrowser'

/** The Backup card's "i" says it, in local-first: one "i" per card keeps the rows on one line at 320 px. */
export const KEPT_INFO =
  "Browsers may clear a site's data when space runs low, and Safari after seven days of use without a visit, unless the app is on the Home Screen. Protected means this browser has agreed to keep it until you clear it yourself."

export function KeptHere() {
  // Null until the browser answers; it always answers, so the row never waits on the page.
  const [answer, setAnswer] = createSignal<KeptAnswer | null>(null)
  const [asking, setAsking] = createSignal(false)
  onMount(() => {
    void readKept().then(setAnswer)
  })

  const ask = async () => {
    if (asking()) return
    setAsking(true)
    try {
      const after = await askToKeep()
      setAnswer(after)
      if (!after.kept) toast("The browser declined. A backup is a copy it can't clear.", 'info')
    } finally {
      setAsking(false)
    }
  }

  const state = () => {
    const now = answer()
    if (now === null) return ''
    return now.kept ? 'Protected' : 'The browser may clear it'
  }

  return (
    <div class={styles.keptRows} data-test-id="settings-kept-here">
      <div class={styles.keptRow}>
        <div class={styles.keptText}>
          <span class={styles.rowLabel}>Kept in this browser</span>
          <span class={styles.keptValue} data-test-id="settings-kept-state">
            {state()}
          </span>
        </div>
        <Show when={answer()?.canAsk}>
          <button
            type="button"
            class={`${styles.btnSecondary} ${styles.keptAsk}`}
            onClick={() => void ask()}
            disabled={asking()}
            data-test-id="settings-kept-ask"
          >
            {asking() ? 'Asking...' : 'Protect'}
          </button>
        </Show>
      </div>
      <div class={styles.keptRow}>
        <div class={styles.keptText}>
          <span class={styles.rowLabel}>Last backup</span>
          <span class={styles.keptValue} data-test-id="settings-last-backup">
            {lastBackupText(lastBackup())}
          </span>
        </div>
      </div>
    </div>
  )
}
