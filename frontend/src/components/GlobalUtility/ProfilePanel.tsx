/**
 * Profile switching, multi-select household filter, and account controls for the
 * mobile RailStrip profile dialog (hosted inside GlobalUtilityHost's solid card dialog).
 *
 * Intentionally independent of OrbitRail/RailHousehold* so production entry markers stay clean.
 */
import { For, onCleanup, Show, untrack } from 'solid-js'
import { isExampleProfileName } from '../../core/demoMode'
import { isTotalsOnly, isViewOnly } from '../../core/profileAccess'
import styles from './ProfilePanel.module.css'
import type { Profile } from '../../types/models'

export interface GlobalProfileItem {
  readonly id: number
  readonly name: string
  readonly visibility?: Profile['visibility']
  readonly is_owner?: Profile['is_owner']
}

export interface GlobalHouseholdActions {
  readonly profiles: () => readonly GlobalProfileItem[]
  readonly selectedIds: () => readonly number[]
  readonly currentId: () => number | undefined
  readonly signedIn: () => boolean
  readonly onToggleProfile: (id: number) => void
  readonly onSelectProfile: (id: number) => void
  readonly onApplySelection: () => void
  readonly onCreateProfile: () => void
  readonly onLogin: () => void
  /** Manage Account: Settings, Account. */
  readonly onManageAccount: () => void
  readonly onLogout: () => void
}

export interface ProfilePanelProps {
  readonly household: GlobalHouseholdActions
  readonly onClose: (returnFocus: boolean) => void
}

function displayNameOf(profile: GlobalProfileItem): string {
  return profile.name.trim() || 'Unnamed profile'
}

function selectionKey(ids: readonly number[]): string {
  return [...new Set(ids)].sort((a, b) => a - b).join(',')
}

export default function ProfilePanel(props: ProfilePanelProps) {
  // Capture household reference and initial selection untracked so closing/unmounting never reads
  // a stale reactive accessor and checkbox toggles never re-mount the panel.
  const householdRef = untrack(() => props.household)
  const initialSelection = untrack(() => selectionKey(householdRef.selectedIds()))
  let skipCommitOnClose = false
  let committed = false

  onCleanup(() => {
    if (committed || skipCommitOnClose) return
    committed = true
    if (untrack(() => selectionKey(householdRef.selectedIds())) !== initialSelection) {
      householdRef.onApplySelection()
    }
  })

  const countLabel = () => {
    const total = props.household.profiles().length
    if (total === 0) return 'No profiles'
    return `${props.household.selectedIds().length} of ${total} selected`
  }

  const activeProfile = () => {
    const list = props.household.profiles()
    const current = props.household.currentId()
    return list.find((p) => p.id === current) ?? list[0]
  }

  const localStatus = () =>
    isExampleProfileName(activeProfile()?.name) ? 'Example data' : 'This browser only'

  const handleSignIn = () => {
    skipCommitOnClose = true
    props.onClose(false)
    props.household.onLogin()
  }

  return (
    <div class={styles.root} data-test-id="profile-panel-body">
      <p class={styles.subtitle} data-test-id="profile-panel-count">
        {countLabel()}
      </p>

      <Show
        when={props.household.profiles().length > 0}
        fallback={
          <div class={styles.actions}>
            <button
              type="button"
              class={styles.actionBtn}
              data-test-id={
                props.household.signedIn()
                  ? 'profile-panel-manage-account'
                  : 'profile-panel-sign-in'
              }
              onClick={() => {
                skipCommitOnClose = true
                props.onClose(false)
                if (props.household.signedIn()) props.household.onManageAccount()
                else props.household.onLogin()
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                class={styles.actionIcon}
                aria-hidden="true"
              >
                <path
                  d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M10 17l5-5-5-5M13.8 12H3"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              {props.household.signedIn() ? 'Manage Account' : 'Sign In'}
            </button>
          </div>
        }
      >
        <div class={styles.list}>
          <For each={props.household.profiles()}>
            {(profile) => {
              const isSelected = () => props.household.selectedIds().includes(profile.id)
              const isSoleSelected = () => isSelected() && props.household.selectedIds().length <= 1
              const name = () => displayNameOf(profile)

              return (
                <div class={styles.row} data-profile-id={profile.id}>
                  <label
                    class={styles.checkWrap}
                    classList={{ [styles.checkDisabled]: isSoleSelected() }}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Include ${name()}`}
                      checked={isSelected()}
                      disabled={isSoleSelected()}
                      onChange={(e) => {
                        props.household.onToggleProfile(profile.id)
                        e.currentTarget.checked = props.household.selectedIds().includes(profile.id)
                      }}
                    />
                    <span class={styles.checkBox} aria-hidden="true" />
                  </label>
                  <button
                    type="button"
                    class={styles.pickBtn}
                    title="Set as primary profile"
                    onClick={() => {
                      skipCommitOnClose = true
                      props.household.onSelectProfile(profile.id)
                      props.onClose(false)
                    }}
                  >
                    <span class={styles.name}>{name()}</span>
                    <Show when={props.household.currentId() === profile.id}>
                      <span class={styles.primaryTag}>primary</span>
                    </Show>
                    <Show when={isTotalsOnly(profile)}>
                      <span
                        class={styles.primaryTag}
                        data-test-id="profile-totals-only-tag"
                        title="Its owner shares totals and charts only"
                      >
                        totals only
                      </span>
                    </Show>
                    <Show when={isViewOnly(profile)}>
                      <span
                        class={styles.primaryTag}
                        data-test-id="profile-view-only-tag"
                        title="Its owner shares every record to see, none to change"
                      >
                        view only
                      </span>
                    </Show>
                  </button>
                </div>
              )
            }}
          </For>
        </div>

        <div class={styles.divider} />

        <div class={styles.actions}>
          <button
            type="button"
            class={styles.actionBtn}
            data-test-id="profile-panel-create"
            onClick={() => {
              props.onClose(false)
              props.household.onCreateProfile()
            }}
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              class={styles.actionIcon}
              aria-hidden="true"
            >
              <path
                d="M12 5v14M5 12h14"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
              />
            </svg>
            Create Profile
          </button>

          <Show
            when={props.household.signedIn()}
            fallback={
              <>
                <div class={styles.divider} />
                <p class={styles.status} data-test-id="profile-panel-auth-status">
                  {localStatus()}
                </p>
                <button
                  type="button"
                  class={styles.actionBtn}
                  data-test-id="profile-panel-sign-in"
                  onClick={handleSignIn}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    class={styles.actionIcon}
                    aria-hidden="true"
                  >
                    <path
                      d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M10 17l5-5-5-5M13.8 12H3"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.8"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                  Sign In
                </button>
              </>
            }
          >
            <button
              type="button"
              class={styles.actionBtn}
              data-test-id="profile-panel-manage-account"
              onClick={() => {
                props.onClose(false)
                props.household.onManageAccount()
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                class={styles.actionIcon}
                aria-hidden="true"
              >
                <path
                  d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <circle cx="12" cy="7" r="4" fill="none" stroke="currentColor" stroke-width="1.8" />
              </svg>
              Manage Account
            </button>
            <button
              type="button"
              class={styles.actionBtn}
              data-test-id="profile-panel-logout"
              onClick={() => {
                skipCommitOnClose = true
                props.onClose(false)
                props.household.onLogout()
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                class={styles.actionIcon}
                aria-hidden="true"
              >
                <path
                  d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              Logout
            </button>
          </Show>
        </div>
      </Show>
    </div>
  )
}
