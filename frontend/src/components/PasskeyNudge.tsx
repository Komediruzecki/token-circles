import { createSignal, onMount, Show } from 'solid-js'
import { toast } from '../core/api'
import { apiFetch } from '../core/apiFetch'
import { orbitAddOpen } from '../core/orbitAdd'
import { consumePasskeyNudge, passkeysSupported } from '../core/passkeyNudge'
import layoutStyles from './Layout.module.css'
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
          window.navigator.onLine
            ? "Couldn't load passkeys. Reload Token Circles, then try again."
            : "Adding a passkey needs a connection. Try again once you're back online.",
          'error'
        )
        return
      }
      const result = await ceremonies.registerPasskey('This device')
      if (result.ok) {
        toast('Passkey added. Your next sign-in is one tap.', 'success')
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
        <div class={styles.title}>Sign in faster next time</div>
        <p class={styles.text}>
          This device supports passkeys. Add one and your screen lock signs you in, no password.
        </p>
        <div class={styles.actions}>
          <button
            data-test-id="passkey-nudge-add"
            class={`${layoutStyles.btn} ${layoutStyles.btnPrimary}`}
            disabled={busy()}
            onClick={() => void add()}
          >
            {busy() ? 'Waiting…' : 'Add passkey'}
          </button>
          <button
            data-test-id="passkey-nudge-dismiss"
            class={`${layoutStyles.btn} ${layoutStyles.btnSecondary}`}
            onClick={() => setVisible(false)}
          >
            Not now
          </button>
        </div>
      </div>
    </Show>
  )
}
