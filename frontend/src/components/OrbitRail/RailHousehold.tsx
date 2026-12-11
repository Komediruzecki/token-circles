/**
 * The household at the Orbit rail's foot: a chip showing the profiles in view, which opens the
 * profile popover beside the rail. One profile alone is drawn like a token, its disc carrying the
 * profile's initials; several are linked circles, the primary one (where new entries go) on top
 * and ringed in the accent. With no profile at all there is nothing to show, and a Login token
 * takes the chip's place.
 *
 * The chip names the profiles in every layout: on its pill ('rail'), beside the circles ('open'),
 * and, on the narrow captioned rail, with a caption short enough for the column (the first name,
 * or how many profiles are in view). Its accessible name always carries the full names.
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
import profileStyles from '../Profile.module.css'
import { CONTROL_ICONS, RailIcon } from './icons'
import styles from './OrbitRail.module.css'
import own from './RailHousehold.module.css'
import { RailToken } from './RailToken'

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
  /** The names of the profiles in view, as the old header shows them. */
  readonly chipLabel: () => string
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
/** The chip draws up to three circles; past three, two and a count of the rest. */
const MAX_CIRCLES = 3
/** A name this long or shorter fits the captioned rail's 80 px column at 12 px. */
const CAPTION_CHARS = 11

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

/** The caption under the chip on the captioned rail: short enough for its column. */
export function chipCaption(names: readonly string[]): string {
  if (names.length > 1) return `${names.length} profiles`
  const name = names[0]?.trim() ?? ''
  if (name.length <= CAPTION_CHARS) return name
  return name.split(/\s+/)[0]
}

interface Circle {
  readonly key: string
  readonly text: string
  readonly kind: 'primary' | 'other' | 'more' | 'none'
}

export function RailHousehold(props: RailHouseholdProps) {
  let chip: HTMLButtonElement | undefined
  let circlesEl: HTMLSpanElement | undefined
  let wrapper: HTMLDivElement | undefined

  /** The profiles in view, the primary first. */
  const shown = createMemo(() => {
    const ids = props.selectedIds()
    const current = props.currentId()
    const inView = props.profiles().filter((p) => ids.includes(p.id) || p.id === current)
    const first = inView.find((p) => p.id === current)
    return first ? [first, ...inView.filter((p) => p !== first)] : inView
  })
  const circles = createMemo((): Circle[] => {
    const list = shown()
    if (list.length === 0) return [{ key: 'none', text: '?', kind: 'none' }]
    const drawn = list.length > MAX_CIRCLES ? list.slice(0, MAX_CIRCLES - 1) : list
    const out: Circle[] = drawn.map((p, i) => ({
      key: String(p.id),
      text: initialsOf(p.name),
      kind: i === 0 && p.id === props.currentId() ? 'primary' : 'other',
    }))
    if (list.length > drawn.length) {
      out.push({ key: 'more', text: `+${list.length - drawn.length}`, kind: 'more' })
    }
    return out
  })
  const names = () => shown().map((p) => p.name)
  const accessibleName = () =>
    names().length > 1 ? `${names().length} profiles: ${props.chipLabel()}` : props.chipLabel()

  // The pill sits where the circles are, as a token's sits where its disc is.
  const placePill = () => {
    if (!chip || !circlesEl) return
    chip.style.setProperty('--pill-y', `${circlesEl.getBoundingClientRect().top - 4}px`)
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
            data-caption={chipCaption(names())}
            aria-label={accessibleName()}
            aria-haspopup="dialog"
            aria-expanded={props.open()}
            aria-controls={props.open() ? POPOVER_ID : undefined}
            onPointerEnter={placePill}
            onFocus={placePill}
            onClick={() => {
              props.onToggle()
            }}
          >
            <span
              ref={circlesEl}
              class={styles.circles}
              data-single={shown().length === 1 ? '' : undefined}
              aria-hidden="true"
            >
              <For each={circles()}>
                {(circle) => (
                  <span class={styles.circle} data-kind={circle.kind}>
                    {circle.text}
                  </span>
                )}
              </For>
            </span>
            <span class={styles.pill}>{props.chipLabel()}</span>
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
  // Beside the rail, its foot level with the chip's, inside the window.
  const place = () => {
    const chip = props.chip()
    if (!chip) return
    const box = chip.getBoundingClientRect()
    const rail = chip.closest('[data-layout]')?.getBoundingClientRect()
    el.style.setProperty('--pop-x', `${(rail?.right ?? box.right) + 8}px`)
    el.style.setProperty('--pop-bottom', `${Math.max(8, window.innerHeight - box.bottom)}px`)
  }
  onMount(() => {
    place()
    window.addEventListener('resize', place)
    onCleanup(() => {
      window.removeEventListener('resize', place)
    })
    el.querySelector<HTMLElement>('input, button')?.focus()
  })
  const count = () => `${props.selectedIds().length} of ${props.profiles().length} selected`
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
                aria-label={`Include ${profile.name}`}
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
              <span class={own.popName}>{profile.name}</span>
              <Show when={props.currentId() === profile.id}>
                <span class={own.popTag}>primary</span>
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
            <button
              type="button"
              class={own.popAct}
              onClick={() => {
                // Closed first, as for Create Profile: nothing of it stays over what opens next.
                props.close(false)
                props.onLogin()
              }}
            >
              <RailIcon glyph={CONTROL_ICONS.login} size={18} class={own.popIcon} />
              Sign In
            </button>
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
