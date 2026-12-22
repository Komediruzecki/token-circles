/**
 * API access — personal access tokens for the MCP server and the account API.
 *
 * The Settings panel behind `/mcp` and `/api/v1/*`. Until this existed a token could only be
 * minted with curl, which is why the feature shipped without a user-facing changelog line.
 *
 * The one rule the whole screen is built around: the worker returns the token secret exactly
 * once, on create, and stores only a SHA-256 hash (see worker/src/apitoken.ts). It cannot be
 * shown again, so the reveal is a modal you have to acknowledge rather than a line in the table
 * that a stray refresh would take away.
 */
import { createEffect, createSignal, For, onMount, Show, untrack } from 'solid-js'
import { Portal } from 'solid-js/web'
import { formatMoment } from '../../../shared/dateFormat'
import InfoTip from '../components/InfoTip'
import { toast } from '../core/api'
import { isCancelled } from '../core/apiError'
import { API_ORIGIN, apiFetch } from '../core/apiFetch'
import { activeProfileId } from '../core/apiProfileScope'
import { getProfileVersion } from '../core/appStore'
import { showConfirm } from '../core/confirmStore'
import { useSheetViewport } from '../core/visualViewport'
import { dialogFocus } from '../utils/dialogFocus'
import styles from './ApiAccess.module.css'

/** The scopes the worker accepts; `VALID_SCOPES` in worker/src/routes/api-tokens.ts. */
const SCOPES = [
  { id: 'read', label: 'Read', hint: 'Transactions, budgets, reference data, snapshots' },
  { id: 'write', label: 'Write', hint: 'Add transactions, categorize, tag rules, budgets' },
  { id: 'import', label: 'Import', hint: 'Upload statements and undo import batches' },
] as const

type ScopeId = (typeof SCOPES)[number]['id']

interface ApiToken {
  id: string
  name: string
  hint: string
  scopes: string[]
  default_profile_id: number | null
  created_at: string
  last_used_at: string | null
  expires_at: string | null
  revoked_at: string | null
}

interface Profile {
  id: number
  name: string
}

/** A token made whose answer, and so its one-time secret, never arrived whole. */
const TOKEN_SECRET_LOST =
  "The token was made, but Token Circles didn't send its secret back, so it can't be shown. Delete it in the list below and make another."

interface MintedToken {
  id: string
  secret: string
  hint: string
}

/** Dates arrive as SQLite `datetime('now')` strings; show the day, not the second. */
function shortDate(value: string | null): string {
  if (!value) return ''
  return formatMoment(value, { time: false })
}

function ListLoadFailed(props: { onRetry: () => void }) {
  return (
    <p class={styles.empty} data-test-id="api-token-list-error">
      Could not load your tokens.{' '}
      <button type="button" class={styles.copyBtn} onClick={props.onRetry}>
        Try again
      </button>
    </p>
  )
}

export default function ApiAccess() {
  const [tokens, setTokens] = createSignal<ApiToken[]>([])
  const [profiles, setProfiles] = createSignal<Profile[]>([])
  const [loading, setLoading] = createSignal(true)
  const [loadFailed, setLoadFailed] = createSignal(false)
  const [creating, setCreating] = createSignal(false)
  // The reveal's only way out, where focus starts. The Create button that had focus is disabled
  // the moment the create lands, which drops focus to <body>, outside a dialog with no other exit.
  let ackButton: HTMLButtonElement | undefined
  let nameField: HTMLInputElement | undefined

  const [name, setName] = createSignal('')
  const [scopes, setScopes] = createSignal<ScopeId[]>(['read'])
  const [profileId, setProfileId] = createSignal<number | null>(null)

  // Held only until the user acknowledges it. Never written anywhere else.
  const [minted, setMinted] = createSignal<MintedToken | null>(null)
  useSheetViewport(() => minted() !== null)
  const [copied, setCopied] = createSignal(false)

  /** Whose data a token acts on. Its profile may be deleted: its calls are refused then. */
  const profileName = (id: number | null): string => {
    if (id === null) return 'First profile'
    const name = profiles().find((p) => p.id === id)?.name
    return name ?? (profiles().length > 0 ? 'Its profile was deleted' : `Profile ${id}`)
  }

  async function loadTokens(): Promise<void> {
    const res = await apiFetch('/api/account/api-tokens', { credentials: 'include' })
    if (!res.ok) throw new Error('Could not load tokens')
    const body = (await res.json()) as { tokens: ApiToken[] }
    setTokens(body.tokens ?? [])
  }

  /** Re-seed the pin from the profile the app is actually on. */
  const seedProfilePin = (rows: Profile[]): void => {
    const active = activeProfileId()
    setProfileId(rows.some((p) => p.id === active) ? active : null)
  }

  async function loadProfiles(): Promise<void> {
    const res = await apiFetch('/api/profiles', { credentials: 'include' })
    // A non-ok response is not a thrown error: without this the pin would silently fall back
    // to "no default", and the token would act on whichever profile sorts first.
    if (!res.ok) throw new Error('Could not load profiles')
    const rows = (await res.json()) as Profile[]
    setProfiles(rows)
    seedProfilePin(rows)
  }

  const refresh = async (): Promise<void> => {
    try {
      await Promise.all([loadProfiles(), loadTokens()])
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void refresh()
  })

  // Pages stay mounted, so a profile switch while this panel is open would otherwise leave the
  // pin on the previous profile — the one thing this control exists to prevent.
  createEffect(() => {
    getProfileVersion()
    if (!untrack(loading)) seedProfilePin(untrack(profiles))
  })

  const canCreate = (): boolean => name().trim().length > 0 && scopes().length > 0 && !creating()

  function toggleScope(id: ScopeId): void {
    setScopes((current) =>
      current.includes(id) ? current.filter((s) => s !== id) : [...current, id]
    )
  }

  async function createToken(): Promise<void> {
    // The button is disabled in this state; the guard is for the keyboard path.
    if (!canCreate()) return
    setCreating(true)
    try {
      const res = await apiFetch('/api/account/api-tokens', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name().trim(),
          scopes: scopes(),
          defaultProfileId: profileId(),
        }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        toast(body.error ?? 'Could not create the token', 'error')
        return
      }
      // Made: a body that broke on the way is no failure, which would invite a second token. But
      // its one-time secret is in that body, so without it there is nothing to show.
      const minted = (await res.json().catch(() => null)) as MintedToken | null
      if (minted === null || typeof minted.secret !== 'string') {
        toast(TOKEN_SECRET_LOST, 'warning')
      } else {
        setMinted(minted)
        setCopied(false)
      }
      setName('')
      setScopes(['read'])
    } catch (error) {
      if (!isCancelled(error)) toast('Could not create the token', 'error')
      return
    } finally {
      setCreating(false)
    }
    // The token exists and its secret is on screen exactly once. A failure of the refresh
    // below is not a failure of the create, and must never be reported as one — the user
    // would discard an unrecoverable working secret.
    await loadTokens().catch(() => setLoadFailed(true))
  }

  async function revokeToken(token: ApiToken): Promise<void> {
    // Named, not just confirmed: the rows differ only by an eight-character hint.
    const ok = await showConfirm(
      `Revoke "${token.name}"? Anything still using this token stops working immediately.`,
      { confirmText: 'Revoke', danger: true }
    )
    if (!ok) return
    try {
      const res = await apiFetch(`/api/account/api-tokens/${token.id}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      if (!res.ok) {
        toast('Could not revoke the token', 'error')
        return
      }
    } catch {
      toast('Could not revoke the token', 'error')
      return
    }
    // Revoked. As with create, a failed refresh afterwards must not read as a failed revoke —
    // that sends the user retrying against a token that is already dead.
    toast(`"${token.name}" revoked`, 'success')
    await loadTokens().catch(() => setLoadFailed(true))
  }

  /** Where an MCP client connects. VITE_API_URL is the API origin; same-origin builds leave it
   *  empty, in which case the SPA's own origin is correct. */
  const mcpUrl = (): string => `${API_ORIGIN || window.location.origin}/mcp`

  async function copySecret(): Promise<void> {
    const secret = minted()?.secret
    if (!secret) return
    try {
      await window.navigator.clipboard.writeText(secret)
      setCopied(true)
    } catch {
      // Clipboard is unavailable over plain HTTP and when permission is refused. The secret is
      // on screen and selectable, so say so rather than implying the token failed to create.
      toast('Could not copy — select the token and copy it manually', 'error')
    }
  }

  return (
    <div>
      {/* What a token is for and what it can reach is the card's info tip (Settings.tsx). */}
      <div class={styles.createForm} data-test-id="api-token-create">
        <div class={styles.field}>
          <label class={styles.label} for="api-token-name">
            Token name
          </label>
          <input
            ref={nameField}
            id="api-token-name"
            class={styles.input}
            type="text"
            placeholder="e.g. Claude on my laptop"
            maxlength="100"
            value={name()}
            onInput={(e) => {
              setName(e.currentTarget.value)
            }}
          />
        </div>

        <div class={styles.field}>
          <span class={styles.label}>Scopes</span>
          <For each={SCOPES}>
            {(scope) => (
              <label class={styles.scope}>
                <input
                  type="checkbox"
                  checked={scopes().includes(scope.id)}
                  onChange={() => {
                    toggleScope(scope.id)
                  }}
                />
                <span>
                  <strong>{scope.label}</strong>
                  <span class={styles.hint}>{scope.hint}</span>
                </span>
              </label>
            )}
          </For>
        </div>

        <div class={styles.field}>
          {/* The label and its tip on one line: a button inside the label would join its name. */}
          <div style={{ display: 'flex', 'align-items': 'center' }}>
            <label class={styles.label} for="api-token-profile">
              Default profile
            </label>
            <InfoTip
              text="Which profile a request acts on when it does not name one. Worth setting if you have more than one, so a client cannot write into the wrong ledger."
              label="About Default profile"
              testId="api-token-profile-info"
            />
          </div>
          <select
            id="api-token-profile"
            class={styles.input}
            value={profileId() === null ? '' : String(profileId())}
            onChange={(e) => {
              setProfileId(e.currentTarget.value === '' ? null : Number(e.currentTarget.value))
            }}
          >
            <option value="">No default — use the first profile</option>
            <For each={profiles()}>
              {(profile) => (
                <option value={String(profile.id)} selected={profile.id === profileId()}>
                  {profile.name}
                </option>
              )}
            </For>
          </select>
        </div>

        <button
          type="button"
          class={styles.primaryBtn}
          disabled={!canCreate()}
          onClick={() => {
            void createToken()
          }}
        >
          {creating() ? 'Creating…' : 'Create token'}
        </button>
      </div>

      <Show when={!loading()} fallback={<p class={styles.empty}>Loading…</p>}>
        <Show
          when={tokens().length > 0}
          fallback={
            // "No tokens yet." to someone who came here to revoke a leaked token would be a
            // lie with consequences, so a failed load says so and offers a retry instead.
            <Show when={!loadFailed()} fallback={<ListLoadFailed onRetry={() => void refresh()} />}>
              <p class={styles.empty}>No tokens yet.</p>
            </Show>
          }
        >
          <ul class={styles.list} data-test-id="api-token-list">
            <For each={tokens()}>
              {(token) => (
                <li class={token.revoked_at ? styles.rowRevoked : styles.row}>
                  <div class={styles.rowMain}>
                    <span class={styles.rowName}>{token.name}</span>
                    <code class={styles.hintCode}>tc_pat_{token.hint}…</code>
                    <Show when={token.revoked_at}>
                      <span class={styles.badgeRevoked}>Revoked</span>
                    </Show>
                  </div>
                  <div class={styles.rowScopes}>
                    <For each={token.scopes}>
                      {(scope) => <span class={styles.badge}>{scope}</span>}
                    </For>
                    <span class={styles.rowMeta}>{profileName(token.default_profile_id)}</span>
                  </div>
                  <div class={styles.rowMeta}>
                    Created {shortDate(token.created_at)}
                    {' · '}
                    {token.last_used_at ? (
                      `Last used ${shortDate(token.last_used_at)}`
                    ) : (
                      // Worth calling out: a token that never reported use is usually one that
                      // was pasted somewhere it never worked.
                      <span class={styles.neverUsed}>Never used</span>
                    )}
                  </div>
                  <Show when={!token.revoked_at}>
                    <button
                      type="button"
                      class={styles.revokeBtn}
                      onClick={() => {
                        void revokeToken(token)
                      }}
                    >
                      Revoke
                    </button>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>

      <Show when={minted()}>
        {(token) => (
          // Portalled to <body>: this panel sits inside a Settings card whose backdrop-filter
          // makes it the containing block for fixed positioning, which would trap the overlay
          // inside the card and leave the rest of the page uncovered and clickable.
          <Portal>
            <div class={styles.overlay} data-test-id="api-token-reveal">
              {/* No overlay click-to-close and no escape hatch: closing without saving the secret
                loses it for good, so the acknowledgement is the only way out. Focus moves to the
                acknowledge button, or a keyboard user is left tabbing through covered controls.
                Acknowledged, focus goes to the name field: Create token, which opened this, is
                disabled by then, its name cleared. */}
              <div
                ref={(el) => {
                  dialogFocus(el, { first: () => ackButton, returnTo: () => nameField })
                }}
                class={styles.dialog}
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="api-token-reveal-title"
              >
                <h3 class={styles.dialogTitle} id="api-token-reveal-title">
                  Copy your token now
                </h3>
                <p class={styles.dialogBody}>
                  This is the only time it can be shown. We store only a hash of it, so if you lose
                  it you will need to revoke this token and create another.
                </p>
                <code class={styles.secret}>{token().secret}</code>
                <button
                  type="button"
                  class={styles.copyBtn}
                  onClick={() => {
                    void copySecret()
                  }}
                >
                  {copied() ? 'Copied' : 'Copy token'}
                </button>

                <p class={styles.dialogBody}>Point an MCP client at:</p>
                <code class={styles.config}>
                  {mcpUrl()}
                  {'\n'}Authorization: Bearer {token().secret}
                </code>

                <button
                  type="button"
                  class={styles.primaryBtn}
                  data-test-id="api-token-ack"
                  ref={ackButton}
                  onClick={() => {
                    setMinted(null)
                  }}
                >
                  I&rsquo;ve saved it
                </button>
              </div>
            </div>
          </Portal>
        )}
      </Show>
    </div>
  )
}
