import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js'
import { formatDate } from '../../../shared/dateFormat'
import { formatList, formatNumber } from '../../../shared/i18n/format'
import { toast } from '../core/api'
import { apiFetch } from '../core/apiFetch'
import { activeProfileId } from '../core/apiProfileScope'
import { DELETE_LINES } from '../core/deleteDisclosure.messages'
import { isOwn } from '../core/profileAccess'
import { slots, withSlots } from '../core/richText'
import { getStorageMode } from '../core/storage/storageFactory'
import { WORDS } from '../core/words.messages'
import { DANGER } from './dangerZone.messages'
import styles from './DangerZone.module.css'
import type { ExampleResetPreview, ExampleResetProfile } from '../core/storage/idb'

/** The local database, loaded when the reseed is asked for: it is not on the first screen. */
const localDb = () => import('../core/storage/idb')

/** "Example Mid Income, made 1 Jun 2026, 2,431 transactions": enough to tell one of them apart. */
function profileDetails(p: ExampleResetProfile): string {
  const { name, transaction_count: count } = p
  const n = formatNumber(count)
  // The day it was made where this browser is, as every date in the app is written.
  const made = p.created_at ? new Date(p.created_at) : null
  return made && Number.isFinite(made.getTime())
    ? DANGER.example(count, { name, date: formatDate(made), n })
    : DANGER.exampleNoDate(count, { name, n })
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
  // Reseed demo data: the selected example profile only, or all of them.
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
          toast(DANGER.profilesNotRead, 'error')
          setConfirming(null)
        })
    })
  )
  const [chosenProfileId, setChosenProfileId] = createSignal<number>(activeProfileId())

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
    return p ? p.name : DANGER.selectedProfile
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
      return [DANGER.nothingToReseed]
    }
    const touched = new Set([...reseedResets(), ...reseedRemoves()].map((p) => p.id))
    const keptExamples = preview.examples.filter((p) => !touched.has(p.id))
    const lines: string[] = []
    if (reseedsAll() && preview.restores.length > 0) {
      lines.push(DANGER.bringsBack({ names: formatList(preview.restores) }))
    }
    if (reseedsAll() && preview.blocked.length > 0) {
      lines.push(DANGER.staysOut(preview.blocked.length, { names: formatList(preview.blocked) }))
    }
    if (keptExamples.length > 0) {
      lines.push(
        DANGER.leaves(keptExamples.length, { names: formatList(keptExamples.map((p) => p.name)) })
      )
    }
    lines.push(
      preview.own.length > 0
        ? DANGER.keepsOwn({ names: formatList(preview.own.map((p) => p.name)) })
        : DANGER.noneOfYours
    )
    lines.push(DANGER.cannotUndo)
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
        toast(typeof refused?.error === 'string' ? refused.error : DANGER.notReseeded, 'error')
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
        toast(DANGER.nothingReseeded, 'info')
        return
      }
      toast(one ? DANGER.oneReseeded({ name: one.name }) : DANGER.allReseeded, 'success')
      window.location.reload()
    } catch {
      toast(DANGER.notReseeded, 'error')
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
        toast(reason || DANGER.failed, 'error')
        return
      }
      toast(successMsg, 'success')
      window.location.reload()
    } catch {
      toast(DANGER.failed, 'error')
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
        {DANGER.title}
      </div>

      {/* Target Profile Selector */}
      <div class={styles['danger-zone-selector-card']}>
        <div class={styles['danger-zone-selector-header']}>
          <label class={styles['danger-zone-selector-label']} for="danger-profile-select">
            {DANGER.profile}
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
      </div>

      <div class={styles['danger-zone-items']}>
        {/* Delete all transactions */}
        <div class={styles['danger-zone-item']}>
          <Show
            when={confirming() !== 'transactions'}
            fallback={
              <div class={styles['danger-confirm-box']}>
                <div class={styles['danger-confirm-info']}>
                  <div class={styles['danger-confirm-title']}>
                    {DANGER.deleteAllSure({ name: selectedProfileName() })}
                  </div>
                  <div class={styles['danger-confirm-desc']} data-test-id="danger-delete-all-line">
                    {DELETE_LINES.allTransactions}
                  </div>
                </div>
                <div class={styles['danger-confirm-actions']}>
                  <button class={styles['danger-zone-cancel']} onClick={() => setConfirming(null)}>
                    {WORDS.cancel}
                  </button>
                  <button
                    class={styles['danger-zone-confirm-button']}
                    onClick={() => executeDelete('/api/transactions', DANGER.allDeleted)}
                    disabled={loading() || hasNoOwnedProfiles()}
                  >
                    {loading() ? DANGER.deleting : DANGER.deleteAllYes}
                  </button>
                </div>
              </div>
            }
          >
            <div class={styles['danger-zone-item-content']}>
              <div class={styles['danger-zone-item-title']}>{DANGER.deleteAll}</div>
              <div class={styles['danger-zone-item-desc']}>
                {withSlots(DANGER.deleteAllMeans(slots('name')), {
                  name: () => <strong>{selectedProfileName()}</strong>,
                })}
              </div>
            </div>
            <button
              class={styles['danger-zone-button']}
              onClick={() => setConfirming('transactions')}
              disabled={loading() || hasNoOwnedProfiles()}
            >
              {DANGER.deleteTransactions}
            </button>
          </Show>
        </div>

        {/* Reset categories */}
        <div class={styles['danger-zone-item']}>
          <Show
            when={confirming() !== 'categories'}
            fallback={
              <div class={styles['danger-confirm-box']}>
                <div class={styles['danger-confirm-info']}>
                  <div class={styles['danger-confirm-title']}>
                    {DANGER.resetCategoriesSure({ name: selectedProfileName() })}
                  </div>
                  <div class={styles['danger-confirm-desc']}>{DANGER.resetCategoriesWarning}</div>
                </div>
                <div class={styles['danger-confirm-actions']}>
                  <button class={styles['danger-zone-cancel']} onClick={() => setConfirming(null)}>
                    {WORDS.cancel}
                  </button>
                  <button
                    class={styles['danger-zone-confirm-button']}
                    onClick={() => executeDelete('/api/categories', DANGER.categoriesReset)}
                    disabled={loading() || hasNoOwnedProfiles()}
                  >
                    {loading() ? DANGER.resetting : DANGER.resetCategoriesYes}
                  </button>
                </div>
              </div>
            }
          >
            <div class={styles['danger-zone-item-content']}>
              <div class={styles['danger-zone-item-title']}>{DANGER.resetCategories}</div>
              <div class={styles['danger-zone-item-desc']}>
                {withSlots(DANGER.resetCategoriesMeans(slots('name')), {
                  name: () => <strong>{selectedProfileName()}</strong>,
                })}
              </div>
            </div>
            <button
              class={styles['danger-zone-button']}
              onClick={() => setConfirming('categories')}
              disabled={loading() || hasNoOwnedProfiles()}
            >
              {DANGER.resetCategories}
            </button>
          </Show>
        </div>

        {/* Clear profile data */}
        <div class={styles['danger-zone-item']}>
          <Show
            when={confirming() !== 'profile'}
            fallback={
              <div class={styles['danger-confirm-box']}>
                <div class={styles['danger-confirm-info']}>
                  <div class={styles['danger-confirm-title']}>
                    {DANGER.clearSure({ name: selectedProfileName() })}
                  </div>
                  <div class={styles['danger-confirm-desc']} data-test-id="danger-clear-line">
                    {DELETE_LINES.clearProfile}
                  </div>
                </div>
                <div class={styles['danger-confirm-actions']}>
                  <button class={styles['danger-zone-cancel']} onClick={() => setConfirming(null)}>
                    {WORDS.cancel}
                  </button>
                  <button
                    class={styles['danger-zone-confirm-button']}
                    onClick={() => executeDelete('/api/profile/data', DANGER.cleared)}
                    disabled={loading() || hasNoOwnedProfiles()}
                  >
                    {loading() ? DANGER.clearing : DANGER.clearYes}
                  </button>
                </div>
              </div>
            }
          >
            <div class={styles['danger-zone-item-content']}>
              <div class={styles['danger-zone-item-title']}>{DANGER.clear}</div>
              <div class={styles['danger-zone-item-desc']}>
                {withSlots(DANGER.clearMeans(slots('name')), {
                  name: () => <strong>{selectedProfileName()}</strong>,
                })}
              </div>
            </div>
            <button
              class={styles['danger-zone-button']}
              onClick={() => setConfirming('profile')}
              disabled={loading() || hasNoOwnedProfiles()}
            >
              {DANGER.clear}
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
                    {DANGER.deleteProfileSure({ name: selectedProfileName() })}
                  </div>
                  <div
                    class={styles['danger-confirm-desc']}
                    data-test-id="danger-delete-profile-line"
                  >
                    {DELETE_LINES.profile}
                  </div>
                </div>
                <div class={styles['danger-confirm-actions']}>
                  <button class={styles['danger-zone-cancel']} onClick={() => setConfirming(null)}>
                    {WORDS.cancel}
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
                    {loading() ? DANGER.deleting : DANGER.deleteProfileYes}
                  </button>
                </div>
              </div>
            }
          >
            <div class={styles['danger-zone-item-content']}>
              <div class={styles['danger-zone-item-title']}>{DANGER.deleteProfile}</div>
              <div class={styles['danger-zone-item-desc']}>
                {withSlots(DANGER.deleteProfileMeans(slots('name')), {
                  name: () => <strong>{selectedProfileName()}</strong>,
                })}
                <Show when={isDeleteProfileDisabled()}>
                  <span class={styles['danger-zone-note']}> {DANGER.lastProfile}</span>
                </Show>
              </div>
            </div>
            <button
              class={styles['danger-zone-button']}
              onClick={() => setConfirming('profile-delete')}
              disabled={loading() || isDeleteProfileDisabled()}
            >
              {DANGER.deleteProfile}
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
                    <div class={styles['danger-confirm-title']}>{DANGER.reseedSure}</div>
                    <Show
                      when={reseedTarget()}
                      fallback={
                        <Show when={reseedPreview()}>
                          <div class={styles['danger-confirm-desc']}>
                            {DANGER.reseedKeepsYours({ name: selectedProfileName() })}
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
                            {DANGER.whichExamples}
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
                            {DANGER.onlyThis({ name: target().name })}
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
                            {DANGER.allExamples}
                          </label>
                        </fieldset>
                      )}
                    </Show>
                    <Show when={reseedResets().length > 0}>
                      <div class={styles['danger-confirm-desc']}>
                        {DANGER.refills(reseedResets().length)}
                      </div>
                      <ul class={styles['danger-reseed-lines']} data-test-id="danger-reseed-resets">
                        <For each={reseedResets()}>{(p) => <li>{profileDetails(p)}</li>}</For>
                      </ul>
                    </Show>
                    <Show when={reseedRemoves().length > 0}>
                      <div class={styles['danger-confirm-desc']}>
                        {DANGER.secondCopies(reseedRemoves().length)}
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
                      {WORDS.cancel}
                    </button>
                    <button
                      class={styles['danger-zone-confirm-button']}
                      data-test-id="danger-reseed-confirm-button"
                      onClick={() => void executeReseed()}
                      disabled={loading() || !reseedPreview() || !reseedHasWork()}
                    >
                      {loading() ? DANGER.reseeding : DANGER.reseedYes}
                    </button>
                  </div>
                </div>
              }
            >
              <div class={styles['danger-zone-item-content']}>
                <div class={styles['danger-zone-item-title']}>{DANGER.reseed}</div>
                <div class={styles['danger-zone-item-desc']}>{DANGER.reseedMeans}</div>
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
                {DANGER.reseed}
              </button>
            </Show>
          </div>
        </Show>

        {/* Reset all data */}
        <div class={styles['danger-zone-item']}>
          <Show
            when={confirming() !== 'reset'}
            fallback={
              <div class={styles['danger-confirm-box']}>
                <div class={styles['danger-confirm-info']}>
                  <div class={styles['danger-confirm-title']}>{DANGER.resetAllSure}</div>
                  <div class={styles['danger-confirm-desc']} data-test-id="danger-reset-line">
                    {DELETE_LINES.everything}
                  </div>
                </div>
                <div class={styles['danger-confirm-actions']}>
                  <button class={styles['danger-zone-cancel']} onClick={() => setConfirming(null)}>
                    {WORDS.cancel}
                  </button>
                  <button
                    class={styles['danger-zone-confirm-button']}
                    onClick={handleReset}
                    disabled={loading()}
                  >
                    {DANGER.resetAllYes}
                  </button>
                </div>
              </div>
            }
          >
            <div class={styles['danger-zone-item-content']}>
              <div class={styles['danger-zone-item-title']}>{DANGER.resetAll}</div>
              <div class={styles['danger-zone-item-desc']}>{DANGER.resetAllMeans}</div>
            </div>
            <button
              class={styles['danger-zone-button']}
              onClick={() => setConfirming('reset')}
              disabled={loading()}
            >
              {DANGER.resetAll}
            </button>
          </Show>
        </div>
      </div>
    </div>
  )
}
