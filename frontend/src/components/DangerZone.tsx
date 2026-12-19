import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js'
import { formatDate } from '../../../shared/dateFormat'
import { toast } from '../core/api'
import { apiFetch } from '../core/apiFetch'
import {
  CLEAR_PROFILE_LINE,
  DELETE_ALL_LINE,
  DELETE_PROFILE_LINE,
  RESET_ALL_LINE,
} from '../core/deleteDisclosure'
import { isOwn } from '../core/profileAccess'
import { getStorageMode } from '../core/storage/storageFactory'
import styles from './DangerZone.module.css'
import type { ExampleResetPreview, ExampleResetProfile } from '../core/storage/idb'

/** The local database, loaded when the reseed is asked for: it is not on the first screen. */
const localDb = () => import('../core/storage/idb')

/** "Example Mid Income, made 1 Jun 2026, 2,431 transactions": enough to tell one of them apart. */
function profileDetails(p: ExampleResetProfile): string {
  // The day it was made where this browser is, as every date in the app is written.
  const made = p.created_at ? new Date(p.created_at) : null
  const day =
    made && Number.isFinite(made.getTime()) ? `made ${formatDate(made)}` : 'date not recorded'
  const count = `${p.transaction_count.toLocaleString('en-GB')} ${
    p.transaction_count === 1 ? 'transaction' : 'transactions'
  }`
  return `${p.name}, ${day}, ${count}`
}

/** "a", "a and b", "a, b and c". */
function listed(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

export interface DangerZoneProps {
  /**
   * The person's profiles, from the page that shows them. A profile renamed on that page is
   * offered here under its new name at once, so the name picked is always the profile deleted.
   */
  profiles: readonly { id: number; name: string; is_owner?: boolean | number }[]
  onReset: () => Promise<void>
  onDeleteProfile: (profileId: string | number) => Promise<void>
}

type ConfirmAction =
  'reset' | 'transactions' | 'categories' | 'profile' | 'profile-delete' | 'reseed-demo' | null

export default function DangerZone(props: DangerZoneProps) {
  const [confirming, setConfirming] = createSignal<ConfirmAction>(null)
  const [loading, setLoading] = createSignal(false)
  // Reseed Demo Data: the selected example profile only, or all of them.
  const [reseedScope, setReseedScope] = createSignal<'profile' | 'all'>('profile')
  // What the reseed would do, read when its confirmation opens. A signal, not a resource: a
  // resource read here would suspend the Settings page around it while the database loads.
  const [reseedPreview, setReseedPreview] = createSignal<ExampleResetPreview | null>(null)
  createEffect(
    on(confirming, (action) => {
      setReseedPreview(null)
      if (action !== 'reseed-demo') return
      void localDb()
        .then((db) => db.exampleResetPreview())
        .then((preview) => {
          if (confirming() === 'reseed-demo') setReseedPreview(preview)
        })
        .catch(() => {
          toast("Couldn't read the profiles in this browser. Try again.", 'error')
          setConfirming(null)
        })
    })
  )
  const [chosenProfileId, setChosenProfileId] = createSignal<number>(
    parseInt(localStorage.getItem('currentProfileId') || '1', 10)
  )

  // Shared profiles are excluded defensively even if a caller passes the unfiltered list.
  const ownedProfiles = () => props.profiles.filter(isOwn)

  // The profile chosen, while it is in the owned list; the first owned profile otherwise.
  const selectedProfileId = (): number => {
    const chosen = chosenProfileId()
    const list = ownedProfiles()
    return list.length === 0 || list.some((p) => p.id === chosen) ? chosen : list[0]!.id
  }

  const selectedProfileName = () => {
    const p = ownedProfiles().find((prof) => prof.id === selectedProfileId())
    return p ? p.name : 'Selected Profile'
  }

  // Both runtimes delete any profile but the last owned one.
  const isDeleteProfileDisabled = () => ownedProfiles().length <= 1
  const hasNoOwnedProfiles = () => ownedProfiles().length === 0

  // Clear any open confirmation if the owned profile list changes (for example, shrinks) so a
  // stale confirmation can never target a silently fallen-back profile.
  // A memo, so a refetch of the same list (the app reads the profiles again now and then) is no
  // change and leaves the confirmation open.
  const ownedProfileKey = createMemo(() =>
    ownedProfiles()
      .map((p) => p.id)
      .join(',')
  )
  createEffect(
    on(
      ownedProfileKey,
      () => {
        setConfirming(null)
      },
      { defer: true }
    )
  )

  /** The Target Profile, when it is an example profile the reseed can start over on its own. */
  const reseedTarget = () => reseedPreview()?.examples.find((p) => p.id === selectedProfileId())
  const reseedsAll = () => !reseedTarget() || reseedScope() === 'all'
  /** The examples the reseed fills again: the target only, or one of each tier. */
  const reseedResets = (): ExampleResetProfile[] => {
    const preview = reseedPreview()
    if (!preview) return []
    const target = reseedTarget()
    if (!reseedsAll() && target) return [target]
    const duplicates = new Set(preview.duplicates.map((p) => p.id))
    return preview.examples.filter((p) => !duplicates.has(p.id))
  }
  /** The second examples of a tier the reseed of all of them deletes. */
  const reseedRemoves = (): ExampleResetProfile[] =>
    reseedsAll() ? (reseedPreview()?.duplicates ?? []) : []
  const reseedHasWork = () =>
    reseedResets().length > 0 ||
    reseedRemoves().length > 0 ||
    (reseedsAll() && (reseedPreview()?.restores.length ?? 0) > 0)
  /** What else the reseed brings back and keeps. */
  const reseedLines = (): string[] => {
    const preview = reseedPreview()
    if (!preview) return []
    if (!reseedHasWork()) {
      return [
        'There are no example profiles to reseed, and none can come back: your own profiles have their names. Nothing changes.',
      ]
    }
    const touched = new Set([...reseedResets(), ...reseedRemoves()].map((p) => p.id))
    const keptExamples = preview.examples.filter((p) => !touched.has(p.id))
    const lines: string[] = []
    if (reseedsAll() && preview.restores.length > 0) {
      lines.push(`Brings back ${listed(preview.restores)}.`)
    }
    if (reseedsAll() && preview.blocked.length > 0) {
      lines.push(
        `${listed(preview.blocked)} ${preview.blocked.length === 1 ? 'stays' : 'stay'} out: one of your profiles has that name.`
      )
    }
    if (keptExamples.length > 0) {
      lines.push(
        `Leaves ${listed(keptExamples.map((p) => p.name))} as ${keptExamples.length === 1 ? 'it is' : 'they are'}.`
      )
    }
    lines.push(
      preview.own.length > 0
        ? `Keeps your own profiles as they are: ${listed(preview.own.map((p) => p.name))}.`
        : 'You have no profiles of your own yet, so nothing of yours is touched.'
    )
    lines.push("This can't be undone.")
    return lines
  }

  const executeReseed = async () => {
    const preview = reseedPreview()
    if (!preview || !reseedHasWork()) return
    const target = reseedTarget()
    const one = !reseedsAll() && target ? target : null
    setLoading(true)
    try {
      const res = await apiFetch('/api/profiles/reseed-demo', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(one ? { scope: 'profile', profile_id: one.id } : { scope: 'all' }),
      })
      if (!res.ok) {
        // A reset still running in another tab, or a tab that has to be reloaded, says so.
        const refused = (await res.json().catch(() => null)) as { error?: unknown } | null
        toast(
          typeof refused?.error === 'string'
            ? refused.error
            : "Couldn't reseed the demo data. Nothing changed. Try again.",
          'error'
        )
        return
      }
      const done = (await res.json().catch(() => null)) as {
        reset?: unknown[]
        restored?: unknown[]
        removed?: unknown[]
      } | null
      // A reset whose answer broke on the way did run: the page reloads onto what it left, rather
      // than saying nothing changed.
      const changed =
        done === null ||
        [done.reset, done.restored, done.removed].some(
          (list) => Array.isArray(list) && list.length > 0
        )
      if (!changed) {
        toast('There were no example profiles to reseed. Nothing changed.', 'info')
        return
      }
      toast(
        one ? `${one.name} has fresh sample data` : 'The example profiles have fresh sample data',
        'success'
      )
      window.location.reload()
    } catch {
      toast("Couldn't reseed the demo data. Nothing changed. Try again.", 'error')
    } finally {
      setLoading(false)
      setConfirming(null)
    }
  }

  const executeDelete = async (endpoint: string, successMsg: string) => {
    if (hasNoOwnedProfiles()) return
    setLoading(true)
    try {
      const res = await apiFetch(endpoint, {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          'X-Profile-Id': selectedProfileId().toString(),
        },
      })
      if (!res.ok) {
        // The server says why it refused, for example that only the profile's owner can delete
        // all of its transactions. Show that; keep the general message for an answer with none.
        const body: unknown = await res.json().catch(() => null)
        const reason =
          body &&
          typeof body === 'object' &&
          typeof (body as { error?: unknown }).error === 'string'
            ? (body as { error: string }).error
            : ''
        toast(reason || 'Failed to complete the operation', 'error')
        return
      }
      toast(successMsg, 'success')
      window.location.reload()
    } catch {
      toast('Failed to complete the operation', 'error')
    } finally {
      setLoading(false)
      setConfirming(null)
    }
  }

  const handleReset = async () => {
    setConfirming(null)
    await props.onReset()
  }

  return (
    <div class={styles['danger-zone']}>
      <div class={styles['danger-zone-title']}>
        <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" />
        </svg>
        Danger Zone
      </div>

      {/* Target Profile Selector */}
      <div class={styles['danger-zone-selector-card']}>
        <div class={styles['danger-zone-selector-header']}>
          <label class={styles['danger-zone-selector-label']} for="danger-profile-select">
            Target Profile for Destructive Actions:
          </label>
        </div>
        <div class={styles['select-wrapper']}>
          <select
            id="danger-profile-select"
            class={styles['profile-select']}
            value={selectedProfileId()}
            disabled={hasNoOwnedProfiles()}
            onchange={(e) => setChosenProfileId(parseInt(e.currentTarget.value, 10))}
          >
            <For each={ownedProfiles()}>
              {(p) => (
                <option value={p.id} selected={p.id === selectedProfileId()}>
                  {p.name}
                </option>
              )}
            </For>
          </select>
        </div>
        <p class={styles['danger-zone-selector-hint']}>
          Profile-specific actions below will only target the profile selected here.
        </p>
      </div>

      <div class={styles['danger-zone-items']}>
        {/* Delete All Transactions */}
        <div class={styles['danger-zone-item']}>
          <Show
            when={confirming() !== 'transactions'}
            fallback={
              <div class={styles['danger-confirm-box']}>
                <div class={styles['danger-confirm-info']}>
                  <div class={styles['danger-confirm-title']}>
                    Delete all transactions for "{selectedProfileName()}"?
                  </div>
                  <div class={styles['danger-confirm-desc']} data-test-id="danger-delete-all-line">
                    {DELETE_ALL_LINE}
                  </div>
                </div>
                <div class={styles['danger-confirm-actions']}>
                  <button class={styles['danger-zone-cancel']} onClick={() => setConfirming(null)}>
                    Cancel
                  </button>
                  <button
                    class={styles['danger-zone-confirm-button']}
                    onClick={() => executeDelete('/api/transactions', 'All transactions deleted')}
                    disabled={loading() || hasNoOwnedProfiles()}
                  >
                    {loading() ? 'Deleting...' : 'Yes, Delete Transactions'}
                  </button>
                </div>
              </div>
            }
          >
            <div class={styles['danger-zone-item-content']}>
              <div class={styles['danger-zone-item-title']}>Delete All Transactions</div>
              <div class={styles['danger-zone-item-desc']}>
                Permanently delete every transaction in the profile{' '}
                <strong>{selectedProfileName()}</strong>. The next import brings imported rows back.
                Budgets, categories and accounts stay.
              </div>
            </div>
            <button
              class={styles['danger-zone-button']}
              onClick={() => setConfirming('transactions')}
              disabled={loading() || hasNoOwnedProfiles()}
            >
              Delete Transactions
            </button>
          </Show>
        </div>

        {/* Reset Categories */}
        <div class={styles['danger-zone-item']}>
          <Show
            when={confirming() !== 'categories'}
            fallback={
              <div class={styles['danger-confirm-box']}>
                <div class={styles['danger-confirm-info']}>
                  <div class={styles['danger-confirm-title']}>
                    Reset all categories for "{selectedProfileName()}"?
                  </div>
                  <div class={styles['danger-confirm-desc']}>
                    This will replace all categories with defaults. Custom categories will be lost.
                    Food becomes Groceries and keeps its entries and budgets. A Groceries you
                    already have becomes part of it, and budgets for the same period are added
                    together.
                  </div>
                </div>
                <div class={styles['danger-confirm-actions']}>
                  <button class={styles['danger-zone-cancel']} onClick={() => setConfirming(null)}>
                    Cancel
                  </button>
                  <button
                    class={styles['danger-zone-confirm-button']}
                    onClick={() => executeDelete('/api/categories', 'Categories reset to defaults')}
                    disabled={loading() || hasNoOwnedProfiles()}
                  >
                    {loading() ? 'Resetting...' : 'Yes, Reset Categories'}
                  </button>
                </div>
              </div>
            }
          >
            <div class={styles['danger-zone-item-content']}>
              <div class={styles['danger-zone-item-title']}>Reset Categories</div>
              <div class={styles['danger-zone-item-desc']}>
                Remove your own categories and bring back the defaults for the profile{' '}
                <strong>{selectedProfileName()}</strong>. Transactions will be preserved.
              </div>
            </div>
            <button
              class={styles['danger-zone-button']}
              onClick={() => setConfirming('categories')}
              disabled={loading() || hasNoOwnedProfiles()}
            >
              Reset Categories
            </button>
          </Show>
        </div>

        {/* Clear Profile Data */}
        <div class={styles['danger-zone-item']}>
          <Show
            when={confirming() !== 'profile'}
            fallback={
              <div class={styles['danger-confirm-box']}>
                <div class={styles['danger-confirm-info']}>
                  <div class={styles['danger-confirm-title']}>
                    Clear all data for "{selectedProfileName()}"?
                  </div>
                  <div class={styles['danger-confirm-desc']} data-test-id="danger-clear-line">
                    {CLEAR_PROFILE_LINE}
                  </div>
                </div>
                <div class={styles['danger-confirm-actions']}>
                  <button class={styles['danger-zone-cancel']} onClick={() => setConfirming(null)}>
                    Cancel
                  </button>
                  <button
                    class={styles['danger-zone-confirm-button']}
                    onClick={() => executeDelete('/api/profile/data', 'Profile data cleared')}
                    disabled={loading() || hasNoOwnedProfiles()}
                  >
                    {loading() ? 'Clearing...' : 'Yes, Clear Profile Data'}
                  </button>
                </div>
              </div>
            }
          >
            <div class={styles['danger-zone-item-content']}>
              <div class={styles['danger-zone-item-title']}>Clear Profile Data</div>
              <div class={styles['danger-zone-item-desc']}>
                Delete all transactions, budgets, loans, and categories for the profile{' '}
                <strong>{selectedProfileName()}</strong>. The profile itself will be kept.
              </div>
            </div>
            <button
              class={styles['danger-zone-button']}
              onClick={() => setConfirming('profile')}
              disabled={loading() || hasNoOwnedProfiles()}
            >
              Clear Profile Data
            </button>
          </Show>
        </div>

        {/* Delete Target Profile */}
        <div class={styles['danger-zone-item']}>
          <Show
            when={confirming() !== 'profile-delete'}
            fallback={
              <div class={styles['danger-confirm-box']}>
                <div class={styles['danger-confirm-info']}>
                  <div class={styles['danger-confirm-title']}>
                    Delete profile "{selectedProfileName()}"?
                  </div>
                  <div
                    class={styles['danger-confirm-desc']}
                    data-test-id="danger-delete-profile-line"
                  >
                    {DELETE_PROFILE_LINE}
                  </div>
                </div>
                <div class={styles['danger-confirm-actions']}>
                  <button class={styles['danger-zone-cancel']} onClick={() => setConfirming(null)}>
                    Cancel
                  </button>
                  <button
                    class={styles['danger-zone-confirm-button']}
                    onClick={async () => {
                      if (isDeleteProfileDisabled()) return
                      setConfirming(null)
                      void props.onDeleteProfile(selectedProfileId())
                    }}
                    disabled={loading() || isDeleteProfileDisabled()}
                  >
                    {loading() ? 'Deleting...' : 'Yes, Delete Profile'}
                  </button>
                </div>
              </div>
            }
          >
            <div class={styles['danger-zone-item-content']}>
              <div class={styles['danger-zone-item-title']}>Delete Profile</div>
              <div class={styles['danger-zone-item-desc']}>
                Permanently delete the profile <strong>{selectedProfileName()}</strong> and all its
                data. You will be switched to another profile if one exists.
                <Show when={isDeleteProfileDisabled()}>
                  <span class={styles['danger-zone-note']}>
                    {' '}
                    (Cannot delete the last remaining profile)
                  </span>
                </Show>
              </div>
            </div>
            <button
              class={styles['danger-zone-button']}
              onClick={() => setConfirming('profile-delete')}
              disabled={loading() || isDeleteProfileDisabled()}
            >
              Delete Profile
            </button>
          </Show>
        </div>

        {/* The rich demo dataset only exists in browser-only storage. */}
        <Show when={getStorageMode() === 'serverless'}>
          <div class={styles['danger-zone-item']}>
            <Show
              when={confirming() !== 'reseed-demo'}
              fallback={
                <div class={styles['danger-confirm-box']} data-test-id="danger-reseed-confirm">
                  <div class={styles['danger-confirm-info']}>
                    <div class={styles['danger-confirm-title']}>Reseed demo data?</div>
                    <Show
                      when={reseedTarget()}
                      fallback={
                        <Show when={reseedPreview()}>
                          <div class={styles['danger-confirm-desc']}>
                            "{selectedProfileName()}" is your own profile, so this reseeds the
                            example profiles and keeps yours.
                          </div>
                        </Show>
                      }
                    >
                      {(target) => (
                        <fieldset
                          class={styles['danger-reseed-scope']}
                          data-test-id="danger-reseed-scope"
                        >
                          <legend class={styles['danger-reseed-legend']}>
                            Which example profiles to reseed
                          </legend>
                          <label class={styles['danger-reseed-choice']}>
                            <input
                              type="radio"
                              name="danger-reseed-scope"
                              value="profile"
                              data-test-id="danger-reseed-scope-profile"
                              checked={reseedScope() === 'profile'}
                              onChange={() => setReseedScope('profile')}
                            />
                            Only {target().name}
                          </label>
                          <label class={styles['danger-reseed-choice']}>
                            <input
                              type="radio"
                              name="danger-reseed-scope"
                              value="all"
                              data-test-id="danger-reseed-scope-all"
                              checked={reseedScope() === 'all'}
                              onChange={() => setReseedScope('all')}
                            />
                            All example profiles
                          </label>
                        </fieldset>
                      )}
                    </Show>
                    <Show when={reseedResets().length > 0}>
                      <div class={styles['danger-confirm-desc']}>
                        Deletes everything in {reseedResets().length === 1 ? 'it' : 'them'} and
                        fills {reseedResets().length === 1 ? 'it' : 'them'} with fresh sample data:
                      </div>
                      <ul class={styles['danger-reseed-lines']} data-test-id="danger-reseed-resets">
                        <For each={reseedResets()}>{(p) => <li>{profileDetails(p)}</li>}</For>
                      </ul>
                    </Show>
                    <Show when={reseedRemoves().length > 0}>
                      <div class={styles['danger-confirm-desc']}>
                        Deletes{' '}
                        {reseedRemoves().length === 1 ? 'this second copy' : 'these second copies'}{' '}
                        of an example, with everything in{' '}
                        {reseedRemoves().length === 1 ? 'it' : 'them'}. Only "All example profiles"
                        does this:
                      </div>
                      <ul
                        class={styles['danger-reseed-lines']}
                        data-test-id="danger-reseed-removes"
                      >
                        <For each={reseedRemoves()}>{(p) => <li>{profileDetails(p)}</li>}</For>
                      </ul>
                    </Show>
                    <ul class={styles['danger-reseed-lines']} data-test-id="danger-reseed-lines">
                      <For each={reseedLines()}>{(line) => <li>{line}</li>}</For>
                    </ul>
                  </div>
                  <div class={styles['danger-confirm-actions']}>
                    <button
                      class={styles['danger-zone-cancel']}
                      onClick={() => setConfirming(null)}
                    >
                      Cancel
                    </button>
                    <button
                      class={styles['danger-zone-confirm-button']}
                      data-test-id="danger-reseed-confirm-button"
                      onClick={() => void executeReseed()}
                      disabled={loading() || !reseedPreview() || !reseedHasWork()}
                    >
                      {loading() ? 'Reseeding...' : 'Yes, Reseed Demo Data'}
                    </button>
                  </div>
                </div>
              }
            >
              <div class={styles['danger-zone-item-content']}>
                <div class={styles['danger-zone-item-title']}>Reseed Demo Data</div>
                <div class={styles['danger-zone-item-desc']}>
                  Start the example profiles (Example Low, Mid and High Income) over with fresh
                  sample data, one of them or all three. Profiles you made stay as they are.
                </div>
              </div>
              <button
                class={styles['danger-zone-button']}
                data-test-id="danger-reseed-button"
                onClick={() => {
                  setReseedScope('profile')
                  setConfirming('reseed-demo')
                }}
                disabled={loading()}
              >
                Reseed Demo Data
              </button>
            </Show>
          </div>
        </Show>

        {/* Reset All Data */}
        <div class={styles['danger-zone-item']}>
          <Show
            when={confirming() !== 'reset'}
            fallback={
              <div class={styles['danger-confirm-box']}>
                <div class={styles['danger-confirm-info']}>
                  <div class={styles['danger-confirm-title']}>Are you absolutely sure?</div>
                  <div class={styles['danger-confirm-desc']} data-test-id="danger-reset-line">
                    {RESET_ALL_LINE}
                  </div>
                </div>
                <div class={styles['danger-confirm-actions']}>
                  <button class={styles['danger-zone-cancel']} onClick={() => setConfirming(null)}>
                    Cancel
                  </button>
                  <button
                    class={styles['danger-zone-confirm-button']}
                    onClick={handleReset}
                    disabled={loading()}
                  >
                    Yes, Delete Everything
                  </button>
                </div>
              </div>
            }
          >
            <div class={styles['danger-zone-item-content']}>
              <div class={styles['danger-zone-item-title']}>Reset All Data</div>
              <div class={styles['danger-zone-item-desc']}>
                Permanently delete all transactions, budgets, goals, loans, bills, housing expenses,
                and accounts across all profiles. This action cannot be undone.
              </div>
            </div>
            <button
              class={styles['danger-zone-button']}
              onClick={() => setConfirming('reset')}
              disabled={loading()}
            >
              Reset All Data
            </button>
          </Show>
        </div>
      </div>
    </div>
  )
}
