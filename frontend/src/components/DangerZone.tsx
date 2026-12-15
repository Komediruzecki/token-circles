import { createEffect, createSignal, For, on, Show } from 'solid-js'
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
  createEffect(
    on(
      () =>
        ownedProfiles()
          .map((p) => p.id)
          .join(','),
      () => {
        setConfirming(null)
      },
      { defer: true }
    )
  )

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
                <div class={styles['danger-confirm-box']}>
                  <div class={styles['danger-confirm-info']}>
                    <div class={styles['danger-confirm-title']}>Reseed demo data?</div>
                    <div class={styles['danger-confirm-desc']}>
                      This will delete all current data and restore the three example profiles. This
                      cannot be undone.
                    </div>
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
                      onClick={async () => {
                        setLoading(true)
                        try {
                          const res = await apiFetch('/api/profiles/reseed-demo', {
                            method: 'POST',
                            credentials: 'include',
                            headers: {
                              'X-Profile-Id': selectedProfileId().toString(),
                            },
                          })
                          if (!res.ok) throw new Error('Reseed failed')
                          toast('Demo data has been restored', 'success')
                          window.location.reload()
                        } catch {
                          toast('Failed to reseed demo data', 'error')
                        } finally {
                          setLoading(false)
                          setConfirming(null)
                        }
                      }}
                      disabled={loading()}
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
                  Delete all data and restore the three example profiles (Low/Mid/High Income) with
                  sample transactions. All your current data will be lost.
                </div>
              </div>
              <button
                class={styles['danger-zone-button']}
                onClick={() => setConfirming('reseed-demo')}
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
