/**
 * The household at the Orbit rail's foot: a chip showing the profiles in view, which opens the
 * profile popover beside the rail. The chip is drawn like a token: a disc carrying the primary
 * profile's initials (the primary is where new entries go), with a satellite on its ring for each
 * other profile in view, placed as a group token's are. With no profile at all there is nothing
 * to show, and a Login token takes the chip's place.
 *
 * Its label is the primary profile's name and how many others are in view ("Ana + 2"): on its
 * pill ('rail') and beside the disc ('open'), where a long name gives way before the count. The
 * captioned rail's caption is the name alone. Its accessible name says the count in words.
 *
 * The popover is rendered only while open, takes focus when it opens, and closes on Escape (focus
 * back on the chip), on a click outside it, or when focus leaves it. Its rows keep the old profile
 * menu's behaviour: a checkbox to include a profile in the household view, its name to make it the
 * only one and the primary, the primary marker, Create Profile, Manage Account and Logout, or Sign In.
 *
 * App owns the state (showDropdown and the profile selection) and its click-outside handler finds
 * the chip and the popover by the old menu's `profileDropdown` class, which the wrapper wears.
 */
import { createMemo, For, onCleanup, onMount, Show } from 'solid-js'
import { isExampleProfileName } from '../../core/demoMode'
import { isTotalsOnly, isViewOnly } from '../../core/profileAccess'
import profileStyles from '../Profile.module.css'
import { CONTROL_ICONS, RailIcon } from './icons'
import { satelliteAngle } from './orbitGeometry'
import styles from './OrbitRail.module.css'
import own from './RailHousehold.module.css'
import { placePill, RailToken } from './RailToken'
import type { Profile } from '../../types/models'

export interface HouseholdProfile {
  readonly id: number
  readonly name: string
  readonly visibility?: Profile['visibility']
  readonly is_owner?: Profile['is_owner']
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
/** Past this many, the satellites stop and the count on the label carries the rest. */
const MAX_SATELLITES = 8

/**
 * A word's letters. Where the browser segments text, a letter stays whole even when it is an emoji
 * or carries marks; elsewhere (Firefox before 125, Safari before 14.1) a letter is a code point.
 * The segmenter is made on first use: this module loads with every page, gate open or closed, and
 * one made at load would stop the app from starting where Intl.Segmenter is missing.
 */
let graphemes: Intl.Segmenter | null | undefined

function lettersOf(word: string): string[] {
  if (graphemes === undefined) {
    const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter
    graphemes =
      typeof Segmenter === 'function' ? new Segmenter(undefined, { granularity: 'grapheme' }) : null
  }
  return graphemes ? [...graphemes.segment(word)].map((g) => g.segment) : Array.from(word)
}

/**
 * Two letters for a profile: the first letters of its first two words, or the first two letters of
 * a single word ("Example Mid Income" EM, "Lena" Le), so profiles that share a first word still
 * read apart.
 */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length > 1) return `${lettersOf(words[0])[0]}${lettersOf(words[1])[0]}`.toUpperCase()
  const [first, second = ''] = lettersOf(words[0])
  return first.toUpperCase() + second
}

/** The chip's words with profiles to choose from and none in view. */
const NONE_IN_VIEW = 'No profile selected'

/**
 * A profile's name wherever the rail shows or says it: on the chip and in its name, and in the
 * popover's rows and their checkboxes. A blank one reads "Unnamed profile": a local-first rename
 * stored a name as sent before profiles shared one set of rules, and a rename that sends it back
 * keeps it.
 */
function displayNameOf(profile: HouseholdProfile): string {
  return profile.name.trim() || 'Unnamed profile'
}

export function RailHousehold(props: RailHouseholdProps) {
  let chip: HTMLButtonElement | undefined
  let wrapper: HTMLDivElement | undefined

  /** The profiles in view, the primary first. */
  const shown = createMemo(() => {
    const ids = props.selectedIds()
    const current = props.currentId()
    const inView = props.profiles().filter((p) => ids.includes(p.id) || p.id === current)
    const first = inView.find((p) => p.id === current)
    return first ? [first, ...inView.filter((p) => p !== first)] : inView
  })
  const primary = () => shown().at(0)
  /** How many other profiles are in view. */
  const others = () => Math.max(0, shown().length - 1)
  const satellites = createMemo(() =>
    Array.from({ length: Math.min(others(), MAX_SATELLITES) }, (_, i) => i)
  )
  const accessibleName = () => {
    const first = primary()
    if (!first) return NONE_IN_VIEW
    const more = others()
    if (more === 0) return displayNameOf(first)
    return `${displayNameOf(first)} and ${more} more ${more === 1 ? 'profile' : 'profiles'}`
  }

  const close = (refocus: boolean) => {
    props.onDismiss()
    if (refocus) chip?.focus()
  }

  return (
    <div class={styles.household}>
      <Show
        when={props.profiles().length > 0}
        fallback={
          <RailToken
            glyph={CONTROL_ICONS.login}
            label="Login"
            onClick={() => {
              props.onLogin()
            }}
          />
        }
      >
        <div
          ref={wrapper}
          class={profileStyles.profileDropdown}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || !props.open()) return
            e.preventDefault()
            e.stopPropagation()
            close(true)
          }}
          onFocusOut={(e) => {
            // Tabbing or clicking away to another control closes it, as a click outside does.
            const next = e.relatedTarget as Node | null
            if (props.open() && next !== null && !wrapper?.contains(next)) close(false)
          }}
        >
          <button
            ref={(el) => {
              chip = el
              props.chipRef(el)
            }}
            type="button"
            class={`${styles.token} ${styles.chip}`}
            data-test-id="profile-dropdown-btn"
            aria-label={accessibleName()}
            aria-haspopup="dialog"
            aria-expanded={props.open()}
            aria-controls={props.open() ? POPOVER_ID : undefined}
            onPointerEnter={(e) => {
              placePill(e.currentTarget)
            }}
            onFocus={(e) => {
              placePill(e.currentTarget)
            }}
            onClick={() => {
              props.onToggle()
            }}
          >
            <span class={styles.disc} data-none={primary() ? undefined : ''} aria-hidden="true">
              <span class={styles.initial}>
                {primary() ? initialsOf(displayNameOf(primary()!)) : '?'}
              </span>
              <For each={satellites()}>
                {(i) => (
                  <span
                    class={styles.sat}
                    style={{ '--a': `${satelliteAngle(i, satellites().length)}deg` }}
                  />
                )}
              </For>
            </span>
            <span class={styles.pill}>
              <span class={styles.chipName}>
                {primary() ? displayNameOf(primary()!) : NONE_IN_VIEW}
              </span>
              <Show when={others() > 0}>
                <span class={styles.chipMore}>{` + ${others()}`}</span>
              </Show>
            </span>
            <RailIcon glyph={CONTROL_ICONS.chevDown} size={16} class={styles.chipChev} />
          </button>
          <Show when={props.open()}>
            <Popover {...props} chip={() => chip} close={close} />
          </Show>
        </div>
      </Show>
    </div>
  )
}

function Popover(
  props: RailHouseholdProps & {
    readonly chip: () => HTMLButtonElement | undefined
    readonly close: (refocus: boolean) => void
  }
) {
  let el!: HTMLDivElement
  // Beside the rail, its foot level with the chip's, inside the window. In a phone's drawer there
  // is no beside: it opens over the drawer, inside its width, its foot 8 px above the chip's top.
  const place = () => {
    const chip = props.chip()
    if (!chip) return
    const box = chip.getBoundingClientRect()
    const column = chip.closest<HTMLElement>('[data-layout]')
    const rail = column?.getBoundingClientRect()
    if (column?.hasAttribute('data-drawer') && rail) {
      const edge = parseFloat(window.getComputedStyle(column).paddingLeft) || 0
      const room = rail.width - edge - el.offsetWidth
      el.style.setProperty('--pop-x', `${rail.left + edge + Math.max(0, room / 2)}px`)
      // Align with the foot's bottom (2 px above the chip) so no sliver of Tours peeks below.
      el.style.setProperty('--pop-bottom', `${window.innerHeight - box.top + 2}px`)
      // Keep at least 8 px clear below the drawer's head.
      const head = column.firstElementChild?.getBoundingClientRect().bottom ?? rail.top
      el.style.setProperty('--pop-max', `${Math.max(0, box.top - 10 - head)}px`)
      return
    }
    el.style.setProperty('--pop-x', `${(rail?.right ?? box.right) + 8}px`)
    el.style.setProperty('--pop-bottom', `${Math.max(8, window.innerHeight - box.bottom)}px`)
    el.style.removeProperty('--pop-max')
  }
  onMount(() => {
    place()
    window.addEventListener('resize', place)
    // The rail changes width with no resize of the window when another tab pins it open or lets
    // it go: the popover follows its edge.
    const rail = props.chip()?.closest('[data-layout]')
    const sizes = rail && typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    if (rail) sizes?.observe(rail)
    onCleanup(() => {
      window.removeEventListener('resize', place)
      sizes?.disconnect()
    })
    el.querySelector<HTMLElement>('input, button')?.focus()
  })
  const count = () => `${props.selectedIds().length} of ${props.profiles().length} selected`
  const activeProfile = () =>
    props.profiles().find((p) => p.id === props.currentId()) ?? props.profiles()[0]
  const localStatus = () =>
    isExampleProfileName(activeProfile()?.name) ? 'Example data' : 'This browser only'
  return (
    <div ref={el} id={POPOVER_ID} class={own.popover} role="dialog" aria-label="Profiles">
      <div class={own.popHead}>
        <span class={own.popTitle}>Profiles</span>
        <span class={own.popCount}>{props.profiles().length > 0 ? count() : 'No profiles'}</span>
      </div>
      <For each={props.profiles()}>
        {(profile) => (
          <div class={own.popRow} data-profile-id={profile.id}>
            <label class={own.popCheck}>
              <input
                type="checkbox"
                aria-label={`Include ${displayNameOf(profile)}`}
                checked={props.selectedIds().includes(profile.id)}
                onChange={(e) => {
                  props.onToggleProfile(profile.id)
                  // The last profile in view stays in view: put the tick back when App refused.
                  e.currentTarget.checked = props.selectedIds().includes(profile.id)
                }}
              />
              <i aria-hidden="true" />
            </label>
            <button
              type="button"
              class={own.popPick}
              title="Set as primary profile"
              onClick={() => {
                props.onSelectProfile(profile.id)
                props.chip()?.focus()
              }}
            >
              <span class={own.popName}>{displayNameOf(profile)}</span>
              <Show when={props.currentId() === profile.id}>
                <span class={own.popTag}>primary</span>
              </Show>
              <Show when={isTotalsOnly(profile)}>
                <span
                  class={own.popTag}
                  data-test-id="profile-totals-only-tag"
                  title="Its owner shares totals and charts only"
                >
                  totals only
                </span>
              </Show>
              <Show when={isViewOnly(profile)}>
                <span
                  class={own.popTag}
                  data-test-id="profile-view-only-tag"
                  title="Its owner shares every record to see, none to change"
                >
                  view only
                </span>
              </Show>
            </button>
          </div>
        )}
      </For>
      <div class={own.popSep} />
      <div class={own.popActions}>
        <button
          type="button"
          class={own.popAct}
          data-test-id="profile-create-item"
          onClick={() => {
            // The popover closes before the dialog opens; the dialog hands focus to the chip.
            props.close(false)
            props.onCreateProfile()
          }}
        >
          <RailIcon glyph={CONTROL_ICONS.plus} size={18} class={own.popIcon} />
          Create Profile
        </button>
        <Show
          when={props.signedIn()}
          fallback={
            <>
              <div class={own.popSep} />
              <p class={own.popStatus} data-test-id="household-auth-status">
                {localStatus()}
              </p>
              <button
                type="button"
                class={own.popAct}
                data-test-id="household-sign-in"
                onClick={() => {
                  // Closed first, as for Create Profile: nothing of it stays over what opens next.
                  props.close(false)
                  props.onLogin()
                }}
              >
                <RailIcon glyph={CONTROL_ICONS.login} size={18} class={own.popIcon} />
                Sign In
              </button>
            </>
          }
        >
          <button
            type="button"
            class={own.popAct}
            onClick={() => {
              props.close(false)
              props.onLogin()
            }}
          >
            <RailIcon glyph={CONTROL_ICONS.user} size={18} class={own.popIcon} />
            Manage Account
          </button>
          <button
            type="button"
            class={own.popAct}
            title="Logout"
            onClick={() => {
              props.onLogout()
            }}
          >
            <RailIcon glyph={CONTROL_ICONS.logout} size={18} class={own.popIcon} />
            Logout
          </button>
        </Show>
      </div>
    </div>
  )
}
