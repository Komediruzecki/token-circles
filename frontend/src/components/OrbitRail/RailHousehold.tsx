/**
 * The Orbit rail's household area, as a placeholder until slice R2 replaces it: a chip with the
 * current profile's initial that opens today's profile menu in a plain popover beside the rail,
 * and a Login token while no one is signed in. The menu is the old sidebar's: the profiles to
 * include, the primary one, Create Profile, Manage Account or Sign In, and Logout, which the old
 * sidebar kept in a strip under the menu.
 *
 * App owns the state (showDropdown and the profile selection) and its click-outside handler finds
 * the chip and the popover by the old menu's `profileDropdown` class, which the wrapper wears.
 */
import { For, onMount, Show } from 'solid-js'
import profileStyles from '../Profile.module.css'
import { CONTROL_ICONS, RailIcon } from './icons'
import styles from './OrbitRail.module.css'
import own from './RailHousehold.module.css'
import { placePill, RailToken } from './RailToken'

export interface HouseholdProfile {
  readonly id: number
  readonly name: string
}

export interface RailHouseholdProps {
  readonly open: () => boolean
  /** App's toggleDropdown: opens the menu, or applies the selection and closes it. */
  readonly onToggle: () => void
  /** Applies the selection and closes the menu, as a click outside it does. */
  readonly onDismiss: () => void
  readonly profiles: () => readonly HouseholdProfile[]
  readonly selectedIds: () => readonly number[]
  readonly currentId: () => number | undefined
  /** The chip's name: the household's names, or the current profile's. */
  readonly chipLabel: () => string
  readonly initial: () => string
  /** Signed in to an account with a profile: Manage Account and Logout instead of Sign In. */
  readonly signedIn: () => boolean
  readonly onToggleProfile: (id: number) => void
  readonly onSelectProfile: (id: number) => void
  readonly onCreateProfile: () => void
  readonly onLogin: () => void
  readonly onLogout: () => void
  /** The chip, for the Create Profile dialog to hand focus back to. */
  readonly chipRef: (el: HTMLButtonElement) => void
}

const POPOVER_ID = 'rail-household'

export function RailHousehold(props: RailHouseholdProps) {
  let chip!: HTMLButtonElement
  const dismiss = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !props.open()) return
    e.preventDefault()
    props.onDismiss()
    chip.focus()
  }
  return (
    <div class={styles.household}>
      <Show when={!props.signedIn()}>
        <RailToken
          glyph={CONTROL_ICONS.login}
          label="Login"
          onClick={() => {
            props.onLogin()
          }}
        />
      </Show>
      <div class={profileStyles.profileDropdown} onKeyDown={dismiss}>
        <button
          ref={(el) => {
            chip = el
            props.chipRef(el)
          }}
          type="button"
          class={styles.token}
          data-test-id="profile-dropdown-btn"
          aria-expanded={props.open()}
          aria-controls={POPOVER_ID}
          onPointerEnter={() => {
            placePill(chip)
          }}
          onFocus={() => {
            placePill(chip)
          }}
          onClick={() => {
            props.onToggle()
          }}
        >
          <span class={styles.disc}>
            <span class={styles.initial} aria-hidden="true">
              {props.initial()}
            </span>
          </span>
          <span class={styles.pill}>{props.chipLabel()}</span>
        </button>
        <Show when={props.open()}>
          <Popover {...props} chip={() => chip} />
        </Show>
      </div>
    </div>
  )
}

function Popover(props: RailHouseholdProps & { readonly chip: () => HTMLButtonElement }) {
  let el!: HTMLDivElement
  // Beside the rail, its foot level with the chip's, inside the window.
  onMount(() => {
    const chip = props.chip().getBoundingClientRect()
    const rail = props.chip().closest('[data-layout]')?.getBoundingClientRect()
    el.style.setProperty('--pop-x', `${(rail?.right ?? chip.right) + 8}px`)
    el.style.setProperty('--pop-bottom', `${Math.max(8, window.innerHeight - chip.bottom)}px`)
  })
  const header = () =>
    props.profiles().length === 0
      ? 'No profiles'
      : `Profiles (${props.selectedIds().length} of ${props.profiles().length} selected)`
  return (
    <div ref={el} id={POPOVER_ID} class={own.popover}>
      <div class={profileStyles.profileDropdownHeader}>{header()}</div>
      <Show
        when={props.profiles().length > 0}
        fallback={
          <button
            type="button"
            class={`${profileStyles.profileDropdownItem} ${own.row}`}
            onClick={() => {
              props.onLogin()
            }}
          >
            Sign In
          </button>
        }
      >
        <For each={props.profiles()}>
          {(profile) => (
            <div
              data-profile-id={profile.id}
              class={`${profileStyles.profileDropdownItem} ${
                props.currentId() === profile.id ? profileStyles.active : ''
              }`}
            >
              <input
                type="checkbox"
                class={own.check}
                aria-label={`Include ${profile.name}`}
                checked={props.selectedIds().includes(profile.id)}
                onClick={(e) => {
                  e.stopPropagation()
                }}
                onChange={() => {
                  props.onToggleProfile(profile.id)
                }}
              />
              <span
                class={own.name}
                title="Set as primary profile"
                onClick={() => {
                  props.onSelectProfile(profile.id)
                }}
              >
                {profile.name}
              </span>
              <Show when={props.currentId() === profile.id}>
                <span class={own.tag}>primary</span>
              </Show>
            </div>
          )}
        </For>
      </Show>
      <button
        type="button"
        class={`${profileStyles.profileDropdownItem} ${own.row}`}
        data-test-id="profile-create-item"
        onClick={() => {
          props.onCreateProfile()
        }}
      >
        <RailIcon glyph={CONTROL_ICONS.plus} size={14} class={own.icon} />
        Create Profile
      </button>
      <div class={profileStyles.profileDropdownDivider} />
      <Show
        when={props.signedIn()}
        fallback={
          <button
            type="button"
            class={`${profileStyles.profileDropdownItem} ${own.row}`}
            onClick={() => {
              props.onLogin()
            }}
          >
            <RailIcon glyph={CONTROL_ICONS.login} size={14} class={own.icon} />
            Sign In
          </button>
        }
      >
        <button
          type="button"
          class={`${profileStyles.profileDropdownItem} ${own.row} ${own.muted}`}
          onClick={() => {
            props.onLogin()
          }}
        >
          <RailIcon glyph={CONTROL_ICONS.user} size={14} class={own.icon} />
          Manage Account
        </button>
        <button
          type="button"
          class={`${profileStyles.profileDropdownItem} ${own.row}`}
          title="Logout"
          onClick={() => {
            props.onLogout()
          }}
        >
          <RailIcon glyph={CONTROL_ICONS.logout} size={14} class={own.icon} />
          Logout
        </button>
      </Show>
    </div>
  )
}
