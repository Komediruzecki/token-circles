import { createSignal, onMount, Show } from 'solid-js'
import { toast } from '../core/api'
import { apiFetch } from '../core/apiFetch'
import { orbitAddOpen } from '../core/orbitAdd'
import { consumePasskeyNudge, passkeysSupported } from '../core/passkeyNudge'
import layoutStyles from './Layout.module.css'
import { PASSKEY_NUDGE } from './passkeyNudge.messages'
import styles from './PasskeyNudge.module.css'

/** The WebAuthn ceremonies, loaded once the nudge shows: the first screen does not need them. */
const webauthn = () => import('../core/webauthn')

/**
 * One-time offer after a fresh sign-in on a WebAuthn-capable device with no passkey yet:
 * "add one and skip the password next time". The flag is set just before the login reload
 * (markPasskeyNudgeAfterLogin) and consumed here exactly once, so the banner never nags —
 * dismissing it means not seeing it again until another sign-in.
 */
export default function PasskeyNudge() {
  const [visible, setVisible] = createSignal(false)
  const [busy, setBusy] = createSignal(false)

  onMount(() => {
    if (!consumePasskeyNudge() || !passkeysSupported()) return
    void (async () => {
      try {
        const res = await apiFetch('/api/auth/passkeys')
        if (!res.ok) return // local mode or signed out — nothing to offer
        const { passkeys } = (await res.json()) as { passkeys: unknown[] }
        if (passkeys.length === 0) {
          setVisible(true)
          // The ceremony's code, ahead of the tap: the browser asks for a passkey only soon after it.
          void webauthn().catch(() => undefined)
        }
      } catch {
        // Offline is no time to offer new sign-in methods.
      }
    })()
  })

  const add = async () => {
    setBusy(true)
    try {
      // Their code may not load at the tap (offline on a first visit): the nudge says so and stays.
      const ceremonies = await webauthn().catch(() => null)
      if (ceremonies === null) {
        toast(
          window.navigator.onLine ? PASSKEY_NUDGE.notLoaded : PASSKEY_NUDGE.needsConnection,
          'error'
        )
        return
      }
      const result = await ceremonies.registerPasskey(PASSKEY_NUDGE.thisDevice)
      if (result.ok) {
        toast(PASSKEY_NUDGE.added, 'success')
        setVisible(false)
      } else if (result.aborted) {
        setVisible(false)
      } else {
        toast(result.error, 'error')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    // Off the screen while the add fan is open: it sits just above the button, where the chips go.
    <Show when={visible() && !orbitAddOpen()}>
      <div data-test-id="passkey-nudge" class={styles.nudge}>
        <div class={styles.title}>{PASSKEY_NUDGE.title}</div>
        <p class={styles.text}>{PASSKEY_NUDGE.offer}</p>
        <div class={styles.actions}>
          <button
            data-test-id="passkey-nudge-add"
            class={`${layoutStyles.btn} ${layoutStyles.btnPrimary}`}
            disabled={busy()}
            onClick={() => void add()}
          >
            {busy() ? PASSKEY_NUDGE.waiting : PASSKEY_NUDGE.add}
          </button>
          <button
            data-test-id="passkey-nudge-dismiss"
            class={`${layoutStyles.btn} ${layoutStyles.btnSecondary}`}
            onClick={() => setVisible(false)}
          >
            {PASSKEY_NUDGE.notNow}
          </button>
        </div>
      </div>
    </Show>
  )
}
