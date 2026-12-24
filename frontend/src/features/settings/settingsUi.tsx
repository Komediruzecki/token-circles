/**
 * Settings, its shared icons, card head and words: moved out of features/Settings.tsx as it was (no change in behaviour).
 */
import { onMount, Show } from 'solid-js'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import styles from '../SettingsPage.module.css'
import type { JSX } from 'solid-js'

// Account self-deletion is dev-only for now: visible on the dev domain + local builds, hidden on the
// production build (the worker also 501s DELETE /api/account in production). On prod, users delete
// profiles and data in Settings, Data, Danger zone, or contact support. Set VITE_ENABLE_ACCOUNT_DELETION=true to force-on.
export const ACCOUNT_DELETION_ENABLED =
  import.meta.env.MODE !== 'production' || import.meta.env.VITE_ENABLE_ACCOUNT_DELETION === 'true'

// ── Inline icon set (stroke-based, inherit currentColor; sized by container CSS) ──
export function Svg(props: { children: JSX.Element }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      {props.children}
    </svg>
  )
}

// Rail (navigation) icons — reuse the approved mockup's paths.
export const IconGeneral = () => (
  <Svg>
    <path d="M4 6h16M4 12h16M4 18h16" />
    <circle cx="8" cy="6" r="2" fill="currentColor" stroke="none" />
    <circle cx="16" cy="12" r="2" fill="currentColor" stroke="none" />
    <circle cx="9" cy="18" r="2" fill="currentColor" stroke="none" />
  </Svg>
)
export const IconExports = () => (
  <Svg>
    <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
  </Svg>
)
export const IconBilling = () => (
  <Svg>
    <rect x="3" y="6" width="18" height="12" rx="2" />
    <path d="M3 10h18" />
  </Svg>
)
export const IconAccount = () => (
  <Svg>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0116 0" />
  </Svg>
)
export const IconChevronRight = () => (
  <Svg>
    <path d="M9 6l6 6-6 6" />
  </Svg>
)
export const IconChevronLeft = () => (
  <Svg>
    <path d="M15 6l-6 6 6 6" />
  </Svg>
)
export const IconSignOut = () => (
  <Svg>
    <path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 17l-5-5 5-5M5 12h11" />
  </Svg>
)
export const IconShield = () => (
  <Svg>
    <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
  </Svg>
)
export const IconApi = () => (
  <Svg>
    <path d="M8 4l-4 8 4 8M16 4l4 8-4 8" />
  </Svg>
)
export const IconAbout = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 16v-4M12 8h.01" />
  </Svg>
)

// Card-header (halo) + action icons — semantic, theme-agnostic.
export const IconSun = () => (
  <Svg>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5.6 5.6l2 2M16.4 16.4l2 2M18.4 5.6l-2 2M7.6 16.4l-2 2" />
  </Svg>
)
export const IconInstall = () => (
  <Svg>
    <path d="M12 3v12" />
    <path d="M7 10l5 5 5-5" />
    <path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
  </Svg>
)
export const IconCoin = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 6.5v11" />
    <path d="M15 9.3a3.4 3 0 00-3-1.3c-1.7 0-3 .9-3 2s1.3 2 3 2 3 .9 3 2-1.3 2-3 2a3.4 3 0 01-3-1.3" />
  </Svg>
)
export const IconPin = () => (
  <Svg>
    <path d="M12 21s-7-6.2-7-11.5a7 7 0 0114 0C19 14.8 12 21 12 21z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </Svg>
)
export const IconDatabase = () => (
  <Svg>
    <ellipse cx="12" cy="5" rx="8" ry="3" />
    <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
    <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
  </Svg>
)
export const IconMail = () => (
  <Svg>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m3 7 9 6 9-6" />
  </Svg>
)
export const IconFileText = () => (
  <Svg>
    <path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V8z" />
    <path d="M14 3v5h5M8 13h8M8 17h5" />
  </Svg>
)
export const IconImage = () => (
  <Svg>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <path d="m21 15-5-5L5 21" />
  </Svg>
)
export const IconDownload = () => (
  <Svg>
    <path d="M12 3v12" />
    <path d="m7 11 5 4 5-4" />
    <path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
  </Svg>
)
export const IconUsers = () => (
  <Svg>
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3.5 20a5.5 5.5 0 0111 0" />
    <path d="M16 5.2a3.2 3.2 0 010 6M17.5 20a5.5 5.5 0 00-3-4.9" />
  </Svg>
)
export const IconSwap = () => (
  <Svg>
    <path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />
  </Svg>
)
export const IconTerminal = () => (
  <Svg>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="m7 9 3 3-3 3M13 15h4" />
  </Svg>
)
export const IconCheck = () => (
  <Svg>
    <path d="M5 12l5 5L20 7" />
  </Svg>
)
export const IconSend = () => (
  <Svg>
    <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
  </Svg>
)
export const IconBell = () => (
  <Svg>
    <path d="M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M10 21a2 2 0 004 0" />
  </Svg>
)
export const IconX = () => (
  <Svg>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
)

/**
 * Shared card header: halo icon + title, an optional info tip after the title, and an optional move
 * tag or small button (`styles.iconAction`) at the right end. There is no description line: a card's
 * title and its controls say what it is for, and an explanation that still matters goes in `info`.
 * The tip overhangs because the title line is centred against the 36 px halo, with the card's
 * padding above and the head's margin below.
 */
export function CardHead(props: {
  icon: JSX.Element
  title: string
  info?: { text: string; testId: string }
  tag?: string
  action?: JSX.Element
}) {
  return (
    <div class={styles.cardHead}>
      <span class={styles.halo}>{props.icon}</span>
      <div class={styles.cardHeadText}>
        <InfoTipRow>
          <h2 class={styles.cardHeadTitle}>{props.title}</h2>
          <Show when={props.info}>
            {(info) => (
              <InfoTip
                text={info().text}
                label={`About ${props.title}`}
                testId={info().testId}
                overhang
              />
            )}
          </Show>
        </InfoTipRow>
      </div>
      <Show when={props.tag}>
        <span class={styles.moveTag}>{props.tag}</span>
      </Show>
      <Show when={props.action}>
        {(action) => <div class={styles.cardHeadAction}>{action()}</div>}
      </Show>
    </div>
  )
}

/** What a failed checkout or test email says when the answer brought no words of its own. */
export const CHECKOUT_FAILED = "Couldn't start checkout. Try again."
export const TEST_EMAIL_FAILED = "Couldn't send the test email. Try again."

/** Why the active profile's household checkbox cannot be cleared. Shown on hover and read by screen readers. */
export const HOUSEHOLD_LOCKED_HINT =
  'This is your active profile, so it is always included: new transactions, categories and accounts are saved to it. To change it, switch profiles in the profile menu.'

/** Said when a backup was not restored and the runtime gave no words of its own. */
export const RESTORE_FAILED =
  "Couldn't restore that backup. Check it's a backup file Token Circles saved. Your data is as it was."

/**
 * A subview's row in its section (Plan & billing in Account, API access in Data): the subview's
 * name, its state now (the plan's name, how many tokens) and a chevron. It opens in place.
 */
export function SubviewRow(props: {
  icon: JSX.Element
  title: string
  state: string | null
  testId: string
  onOpen: (from: HTMLElement) => void
}) {
  return (
    <button
      type="button"
      class={`${styles.card} ${styles.subviewRow}`}
      data-test-id={props.testId}
      onClick={(event) => {
        props.onOpen(event.currentTarget)
      }}
    >
      <span class={styles.halo}>{props.icon}</span>
      <span class={styles.subviewRowTitle}>{props.title}</span>
      <Show when={props.state}>
        {(state) => <span class={styles.subviewRowState}>{state()}</span>}
      </Show>
      <span class={styles.subviewRowChevron} aria-hidden="true">
        <IconChevronRight />
      </span>
    </button>
  )
}

/**
 * The top of an open subview: a back control that names its section, and the subview's heading,
 * which takes focus when it opens.
 */
export function SubviewHead(props: { section: string; title: string; onBack: () => void }) {
  let heading: HTMLHeadingElement | undefined
  onMount(() => {
    heading?.focus()
  })
  return (
    <div class={styles.subviewHead}>
      <button
        type="button"
        class={styles.subviewBack}
        data-test-id="settings-subview-back"
        onClick={() => {
          props.onBack()
        }}
      >
        <IconChevronLeft />
        {props.section}
      </button>
      <h2 ref={heading} class={styles.subviewTitle} tabindex="-1">
        {props.title}
      </h2>
    </div>
  )
}
