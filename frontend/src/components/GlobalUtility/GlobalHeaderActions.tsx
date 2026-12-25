/**
 * Shared Search + Activity (notifications) trigger buttons.
 *
 * Placement model:
 * - `variant="strip"`: renders inside the 44 px phone RailStrip on every page (<= 768 px).
 * - `variant="header"`: renders inline inside redesigned page headers on desktop/tablet (> 768 px)
 *   for the active page only (preventing duplicate DOM controls or unread dots across keep-alive
 *   pages), and yields automatically to RailStrip on phones when the global host is mounted.
 * - `variant="fallback"`: renders a slim top-right desktop utility bar on pages whose own header
 *   does not embed `variant="header"`.
 *
 * Every variant leads with the page's tour button while that page's tour has not been taken:
 * one tap starts it, and once it is finished or ended early the button is gone for that page until
 * Settings, About, Show page tours again.
 */
import { onCleanup, onMount, Show } from 'solid-js'
import { useAppState } from '../../core/appStore'
import {
  globalUnreadActivity,
  globalUtilityHostMounted,
  globalUtilityPanel,
  hasInlineUtilityPage,
  registerInlineUtilityPage,
  toggleGlobalUtilityPanel,
} from '../../core/globalUtilityStore'
import {
  loadAccountTours,
  pageTourFor,
  pageTourOffered,
  startTour,
} from '../../core/spotlightStore'
import { railMode } from '../OrbitRail/railState'
import { PROFILE_MENU } from '../profileMenu.messages'
import styles from './GlobalHeaderActions.module.css'
import { UTILITY } from './globalUtility.messages'
import type { GlobalUtilityPanelKind } from '../../core/globalUtilityStore'

export type HeaderUtilityPanelKind = 'search' | 'activity'

export interface GlobalHeaderActionsProps {
  /** Page identifier when mounted inline inside a page header (e.g. 'dashboard', 'accounts'). */
  readonly page?: string
  readonly variant?: 'header' | 'strip' | 'fallback'
  /** Optional standalone overrides (used when DashboardHeader mounts without App's global host). */
  readonly activePanelOverride?: () => HeaderUtilityPanelKind | null
  readonly unreadOverride?: () => number
  readonly onToggleOverride?: (kind: HeaderUtilityPanelKind) => void
  readonly searchRef?: (el: HTMLButtonElement) => void
  readonly activityRef?: (el: HTMLButtonElement) => void
}

export function GlobalHeaderActions(props: GlobalHeaderActionsProps) {
  const state = useAppState()
  const variant = () => props.variant ?? 'header'

  /** The page whose tour this offers: the page it sits in, or the one on screen. */
  const tourPage = () => props.page ?? state.page

  onMount(() => {
    // Signed in, the tours taken live on the account; read them so the button knows.
    void loadAccountTours()
    if (variant() === 'header' && props.page) {
      const unregister = registerInlineUtilityPage(props.page)
      onCleanup(unregister)
    }
  })

  const visible = () => {
    const mode = variant()
    if (mode === 'strip') return railMode() === 'drawer'
    if (mode === 'fallback') {
      return railMode() !== 'drawer' && !hasInlineUtilityPage(state.page)
    }
    // Inline header variant: render only for the active page (keep-alive safety), and yield on
    // phones when App's global host is mounted so RailStrip holds the single mobile trigger pair.
    if (props.page && state.page !== props.page) return false
    if (globalUtilityHostMounted() && railMode() === 'drawer') return false
    return true
  }

  const activePanel = () =>
    !globalUtilityHostMounted() && props.activePanelOverride
      ? props.activePanelOverride()
      : globalUtilityPanel()

  const unread = () =>
    !globalUtilityHostMounted() && props.unreadOverride
      ? props.unreadOverride()
      : globalUnreadActivity()

  const isDashboard = () =>
    props.page === 'dashboard' || (!props.page && state.page === 'dashboard')

  const searchTestId = () => (isDashboard() ? 'dashboard-search' : 'global-search')
  const activityTestId = () => (isDashboard() ? 'dashboard-activity' : 'global-activity')
  const activityDotTestId = () => (isDashboard() ? 'dashboard-activity-dot' : 'global-activity-dot')

  const activeProfileName = () =>
    (state.currentProfile?.name ?? state.profiles[0]?.name ?? '').trim()
  const profileInitial = () => {
    const name = activeProfileName()
    return name ? (Array.from(name)[0]?.toUpperCase() ?? '') : ''
  }

  const handleToggle = (kind: GlobalUtilityPanelKind, el: HTMLButtonElement) => {
    if (
      !globalUtilityHostMounted() &&
      props.onToggleOverride &&
      (kind === 'search' || kind === 'activity')
    ) {
      props.onToggleOverride(kind)
      return
    }
    toggleGlobalUtilityPanel(kind, el)
  }

  const buttons = () => {
    const isStrip = variant() === 'strip'
    const btnClass = isStrip ? styles.stripBtn : styles.iconBtn
    const activeClass = isStrip ? styles.stripBtnActive : styles.iconBtnActive
    return (
      <div class={isStrip ? styles.stripActions : styles.actions}>
        <Show when={pageTourOffered(tourPage())}>
          <button
            type="button"
            class={isStrip ? `${btnClass} ${styles.stripTourBtn}` : btnClass}
            aria-label={UTILITY.tour}
            title={UTILITY.tourNamed({ name: pageTourFor(tourPage())?.label ?? '' })}
            data-read-only-ok=""
            data-test-id="page-tour-btn"
            onClick={() => {
              const tour = pageTourFor(tourPage())
              if (tour) startTour(tour.id)
            }}
          >
            {/*
              A compass, and no dot: Activity's unread dot sits right beside it, and two dots
              read as two alerts. The button only shows until the tour is taken, which says new.
            */}
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <circle
                cx="12"
                cy="12"
                r="8.5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
              />
              <path
                d="M15.2 8.8l-1.9 4.5-4.5 1.9 1.9-4.5z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </Show>
        <button
          ref={(el) => {
            props.searchRef?.(el)
          }}
          type="button"
          class={btnClass}
          classList={{ [activeClass]: activePanel() === 'search' }}
          aria-label={UTILITY.panel('search')}
          aria-expanded={activePanel() === 'search'}
          aria-haspopup="dialog"
          title={UTILITY.searchKey({ key: '/' })}
          data-header-panel-trigger=""
          data-global-utility="search"
          data-read-only-ok=""
          data-test-id={searchTestId()}
          onClick={(e) => {
            handleToggle('search', e.currentTarget)
          }}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="1.8" />
            <path
              d="M20 20l-3.8-3.8"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            />
          </svg>
        </button>

        <button
          ref={(el) => {
            props.activityRef?.(el)
          }}
          type="button"
          class={btnClass}
          classList={{ [activeClass]: activePanel() === 'activity' }}
          aria-label={unread() > 0 ? UTILITY.unread(unread()) : UTILITY.panel('activity')}
          aria-expanded={activePanel() === 'activity'}
          aria-haspopup="dialog"
          title={UTILITY.panel('activity')}
          data-header-panel-trigger=""
          data-global-utility="activity"
          data-read-only-ok=""
          data-test-id={activityTestId()}
          onClick={(e) => {
            handleToggle('activity', e.currentTarget)
          }}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <Show when={unread() > 0}>
              <circle
                cx="18.5"
                cy="5.5"
                r="3"
                fill="var(--primary)"
                data-test-id={activityDotTestId()}
              />
            </Show>
          </svg>
        </button>

        <Show when={isStrip}>
          <button
            type="button"
            class={`${styles.stripBtn} ${styles.stripProfileBtn}`}
            classList={{ [styles.stripProfileBtnActive]: activePanel() === 'profile' }}
            aria-label={
              activeProfileName()
                ? PROFILE_MENU.open({ name: activeProfileName() })
                : PROFILE_MENU.title
            }
            aria-expanded={activePanel() === 'profile'}
            aria-haspopup="dialog"
            title={activeProfileName() || PROFILE_MENU.title}
            data-header-panel-trigger=""
            data-global-utility="profile"
            data-read-only-ok=""
            data-test-id="strip-profile-btn"
            onClick={(e) => {
              handleToggle('profile', e.currentTarget)
            }}
          >
            <Show
              when={profileInitial()}
              fallback={
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path
                    d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <circle
                    cx="12"
                    cy="7"
                    r="4"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                  />
                </svg>
              }
            >
              {(initial) => (
                <span class={styles.profileBadge} aria-hidden="true">
                  {initial()}
                </span>
              )}
            </Show>
          </button>
        </Show>
      </div>
    )
  }

  return (
    <Show when={visible()}>
      <Show when={variant() === 'fallback'} fallback={buttons()}>
        <div class={styles.fallbackSlot}>
          <div class={styles.fallbackBar} data-test-id="global-utility-bar">
            {buttons()}
          </div>
        </div>
      </Show>
    </Show>
  )
}
