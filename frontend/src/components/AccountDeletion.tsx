import { createSignal, Show } from 'solid-js'
import { toast } from '../core/api'
import { isCancelled } from '../core/apiError'
import { apiFetch } from '../core/apiFetch'
import { forgetProfile } from '../core/apiProfileScope'
import { dropWaitingEntriesHere } from '../core/eraseEverything'
import { slots, withSlots } from '../core/richText'
import { WORDS } from '../core/words.messages'
import { dialogFocus } from '../utils/dialogFocus'
import { ACCOUNT_DELETION } from './accountDeletion.messages'
import styles from './DangerZone.module.css'

/**
 * Account-level Danger Zone (Settings, Account). Permanently deletes the signed-in user's
 * account and ALL of its data across every profile, and cancels the subscription. Distinct from
 * the profile-level DangerZone (reset / delete a single profile).
 *
 * The worker (DELETE /api/account) requires the user to type their email (or the word "delete"),
 * does the cascade + R2 cleanup + best-effort Stripe cancel, and clears the session cookie — so on
 * success we just drop local profile selection and reload to the sign-in screen.
 */
export default function AccountDeletion() {
  const [confirming, setConfirming] = createSignal(false)
  const [confirmText, setConfirmText] = createSignal('')
  const [loading, setLoading] = createSignal(false)

  const cancel = () => {
    setConfirming(false)
    setConfirmText('')
  }

  const handleDelete = async () => {
    const confirm = confirmText().trim()
    if (!confirm) return
    setLoading(true)
    try {
      const res = await apiFetch('/api/account', {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        toast(data.error || ACCOUNT_DELETION.notDeleted, 'error')
        return
      }
      // Its entries waiting on this device can never go now (core/eraseEverything.ts).
      await dropWaitingEntriesHere()
      // Account + session are gone server-side; clear local selection and reload into sign-in.
      forgetProfile()
      toast(ACCOUNT_DELETION.deleted, 'success')
      window.location.href = '/'
    } catch (error) {
      if (!isCancelled(error)) toast(ACCOUNT_DELETION.notDeleted, 'error')
    } finally {
      setLoading(false)
    }
  }

  let deleteItem: HTMLDivElement | undefined
  return (
    <div class={styles['danger-zone']}>
      <div class={styles['danger-zone-title']}>
        <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" />
        </svg>
        {ACCOUNT_DELETION.title}
      </div>

      <div ref={deleteItem} class={styles['danger-zone-item']}>
        <div>
          <div class={styles['danger-zone-item-title']}>{ACCOUNT_DELETION.heading}</div>
          <div class={styles['danger-zone-item-desc']}>{ACCOUNT_DELETION.means}</div>
        </div>
        <Show when={!confirming()}>
          <button
            class={styles['danger-zone-button']}
            onClick={() => setConfirming(true)}
            disabled={loading()}
          >
            {ACCOUNT_DELETION.title}
          </button>
        </Show>
      </div>

      <Show when={confirming()}>
        <div
          ref={(el) => {
            // Delete account is taken off while this asks, and made again when it shuts. It opens
            // in place, so Escape cancels it only from inside it.
            dialogFocus(el, {
              returnTo: () => deleteItem?.querySelector<HTMLElement>('button'),
              inPlace: true,
              onEscape: cancel,
            })
          }}
          class={styles['danger-zone-item']}
        >
          <div style="flex: 1;">
            <div class={styles['danger-zone-item-title']}>{ACCOUNT_DELETION.sure}</div>
            <div class={styles['danger-zone-item-desc']}>
              {withSlots(ACCOUNT_DELETION.typeToConfirm(slots('word')), {
                word: () => <strong>delete</strong>,
              })}
            </div>
            <input
              type="text"
              value={confirmText()}
              onInput={(e) => setConfirmText(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleDelete()
              }}
              placeholder="you@example.com"
              autocomplete="off"
              style="margin-top: 10px; width: 100%; padding: 8px 10px; border: 1px solid var(--border-field); border-radius: 6px; background: var(--bg); color: var(--text); box-sizing: border-box;"
            />
            <div style="display: flex; gap: 8px; margin-top: 10px;">
              <button
                onClick={cancel}
                disabled={loading()}
                style="padding: 8px 14px; border: 1px solid var(--border); border-radius: 6px; background: transparent; color: var(--text); cursor: pointer;"
              >
                {WORDS.cancel}
              </button>
              <button
                class={styles['danger-zone-button']}
                onClick={() => void handleDelete()}
                disabled={loading() || !confirmText().trim()}
              >
                {loading() ? ACCOUNT_DELETION.deleting : ACCOUNT_DELETION.deleteForever}
              </button>
            </div>
          </div>
        </div>
      </Show>
    </div>
  )
}
