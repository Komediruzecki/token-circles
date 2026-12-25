import { createSignal, For, onMount, Show } from 'solid-js'
import { toast } from '../core/api'
import { apiErrorFrom, isCancelled, plainMessage } from '../core/apiError'
import { apiFetch } from '../core/apiFetch'
import { showConfirm } from '../core/confirmStore'
import { PASSKEYS } from '../core/passkeys.messages'
import { passkeysSupported, registerPasskey } from '../core/webauthn'
import InfoTip from './InfoTip'
import layoutStyles from './Layout.module.css'

/**
 * Settings card for passkeys: list, add, remove. Renders nothing on browsers without WebAuthn —
 * an option that cannot work is worse than an absent one. Adding and removing one can meet "Is it
 * you?" (core/reauth.ts); cancelled there, the card stays as it was and says nothing.
 */
interface PasskeyRow {
  id: string
  name: string | null
  backed_up: number
  created_at: string
  last_used_at: string | null
}

export default function PasskeySettings() {
  const [passkeys, setPasskeys] = createSignal<PasskeyRow[] | null>(null)
  const [busy, setBusy] = createSignal(false)

  if (!passkeysSupported()) return null

  const load = async () => {
    try {
      const res = await apiFetch('/api/auth/passkeys')
      if (res.ok) setPasskeys(((await res.json()) as { passkeys: PasskeyRow[] }).passkeys)
    } catch {
      // The card just stays in its loading-quiet state; adding still works and reloads the list.
    }
  }
  onMount(() => {
    void load()
  })

  const add = async () => {
    setBusy(true)
    try {
      const result = await registerPasskey(PASSKEYS.thisDevice)
      if (result.ok) {
        toast(PASSKEYS.added, 'success')
        void load()
      } else if (!result.aborted) {
        toast(result.error, 'error')
      }
    } finally {
      setBusy(false)
    }
  }

  const remove = async (row: PasskeyRow) => {
    const confirmed = await showConfirm(
      PASSKEYS.removeSure({ name: row.name ?? PASSKEYS.unnamed }),
      { confirmText: PASSKEYS.remove, danger: true }
    )
    if (!confirmed) return
    try {
      const res = await apiFetch(`/api/auth/passkeys/${row.id}`, { method: 'DELETE' })
      if (!res.ok) throw await apiErrorFrom(res)
      setPasskeys((list) => (list ?? []).filter((p) => p.id !== row.id))
    } catch (error) {
      if (!isCancelled(error)) toast(plainMessage(error, PASSKEYS.notRemoved), 'error')
    }
  }

  return (
    <div style={{ 'margin-top': '16px' }}>
      {/* The tip's 44 px line also spaces the title from the list or the button under it. */}
      <div
        style={{
          display: 'flex',
          'align-items': 'center',
          'font-weight': 600,
          'font-size': '14px',
        }}
      >
        {PASSKEYS.title}
        <InfoTip text={PASSKEYS.info} label={PASSKEYS.about} testId="passkey-info" />
      </div>
      <Show when={(passkeys() ?? []).length > 0}>
        <div
          style={{ display: 'flex', 'flex-direction': 'column', gap: '6px', margin: '0 0 10px' }}
        >
          <For each={passkeys() ?? []}>
            {(row) => (
              <div
                data-test-id="passkey-row"
                style={{
                  display: 'flex',
                  'align-items': 'center',
                  gap: '10px',
                  padding: '8px 10px',
                  'border-radius': '8px',
                  border: '1px solid var(--border, rgba(255,255,255,0.12))',
                  'font-size': '13px',
                }}
              >
                <span style={{ flex: 1 }}>
                  {row.name ?? PASSKEYS.unnamed}
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {` · ${row.backed_up ? PASSKEYS.synced : PASSKEYS.onlyHere}`}
                  </span>
                </span>
                <button
                  data-test-id="passkey-delete"
                  class={`${layoutStyles.btn} ${layoutStyles.btnSecondary}`}
                  onClick={() => void remove(row)}
                >
                  {PASSKEYS.remove}
                </button>
              </div>
            )}
          </For>
        </div>
      </Show>
      <button
        data-test-id="passkey-add"
        class={`${layoutStyles.btn} ${layoutStyles.btnSecondary}`}
        disabled={busy()}
        onClick={() => void add()}
      >
        {busy() ? PASSKEYS.waiting : PASSKEYS.add}
      </button>
    </div>
  )
}
