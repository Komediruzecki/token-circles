/**
 * Profile switching, multi-select household filter, and account controls for the
 * mobile RailStrip profile dialog (hosted inside GlobalUtilityHost's solid card dialog).
 *
 * Intentionally independent of OrbitRail/RailHousehold* so production entry markers stay clean.
 */
import { For, onCleanup, Show, untrack } from 'solid-js'
import { isExampleProfileName } from '../../core/demoMode'
import { isTotalsOnly, isViewOnly } from '../../core/profileAccess'
import { PROFILE_MENU } from '../profileMenu.messages'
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
  return profile.name.trim() || PROFILE_MENU.unnamed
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
    if (total === 0) return PROFILE_MENU.none
    return PROFILE_MENU.selected(props.household.selectedIds().length, { total })
  }

  const activeProfile = () => {
    const list = props.household.profiles()
    const current = props.household.currentId()
    return list.find((p) => p.id === current) ?? list[0]
  }

  const localStatus = () =>
    isExampleProfileName(activeProfile()?.name)
      ? PROFILE_MENU.exampleData
      : PROFILE_MENU.thisBrowser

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
              {props.household.signedIn() ? PROFILE_MENU.manageAccount : PROFILE_MENU.signIn}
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
                      aria-label={PROFILE_MENU.include({ name: name() })}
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
                    title={PROFILE_MENU.setPrimary}
                    onClick={() => {
                      skipCommitOnClose = true
                      props.household.onSelectProfile(profile.id)
                      props.onClose(false)
                    }}
                  >
                    <span class={styles.name}>{name()}</span>
                    <Show when={props.household.currentId() === profile.id}>
                      <span class={styles.primaryTag}>{PROFILE_MENU.primary}</span>
                    </Show>
                    <Show when={isTotalsOnly(profile)}>
                      <span
                        class={styles.primaryTag}
                        data-test-id="profile-totals-only-tag"
                        title={PROFILE_MENU.totalsOnlyTip}
                      >
                        {PROFILE_MENU.totalsOnly}
                      </span>
                    </Show>
                    <Show when={isViewOnly(profile)}>
                      <span
                        class={styles.primaryTag}
                        data-test-id="profile-view-only-tag"
                        title={PROFILE_MENU.viewOnlyTip}
                      >
                        {PROFILE_MENU.viewOnly}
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
            {PROFILE_MENU.create}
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
                  {PROFILE_MENU.signIn}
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
              {PROFILE_MENU.manageAccount}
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
              {PROFILE_MENU.logOut}
            </button>
          </Show>
        </div>
      </Show>
    </div>
  )
}
