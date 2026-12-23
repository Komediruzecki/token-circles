import { createMemo, createSignal, For, Match, onMount, Show, Switch } from 'solid-js'
import BadgeMedallion from '../../components/BadgeMedallion'
import { getCategorySvg } from '../../components/CategoryIcon'
import { badgesRead, refreshAchievements } from '../../core/achievementsStore'
import { toast } from '../../core/api'
import { setPage } from '../../core/appStore'
import { resolveSettingsRequest, setSettingsTab } from '../../core/settingsStore'
import MissedPaymentPrompt from '../billsRedesign/MissedPayment'
import BrandGlyph from '../BrandGlyph'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import { matchBrand } from '../subscriptionBrands'
import styles from './ActivityPanel.module.css'
import {
  activityRead,
  dismissActivityItem,
  dismissedBadgeCount,
  getActivityItems,
  markActivityRead,
  markAllActivityRead,
  refreshActivityFeeds,
  respondToHouseholdInvite,
  restoreDismissedBadges,
} from './activityStore'
import type { SettingsRequest } from '../../core/settingsStore'
import type { ActivityCategory, ActivityItem } from './activityStore'
import type { DashboardFocus } from './dashboardFocus'

type ActivityFilter = 'all' | ActivityCategory

export interface ActivityPanelProps {
  onClose: () => void
  onSelectFocus: (focus: DashboardFocus) => void
  /** Optional deterministic today override for tests. */
  today?: string
}

const MAX_KEPT_COLLAPSED = 5

function renderActivityIcon(item: ActivityItem) {
  if (item.kind === 'badge' && item.badgeId && item.badgeBand) {
    return (
      <BadgeMedallion
        id={item.badgeId}
        band={item.badgeBand}
        size={32}
        lit={true}
        label={item.title}
      />
    )
  }
  if (item.kind === 'household_invite' || item.kind === 'household_join') {
    return (
      <span class={styles.iconBubble} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16">
          <circle cx="9" cy="9" r="3" fill="none" stroke="currentColor" stroke-width="1.8" />
          <path
            d="M3.5 19c.6-2.8 2.6-4.4 5.5-4.4s4.9 1.6 5.5 4.4"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          />
          <circle cx="16.5" cy="9.5" r="2.2" fill="none" stroke="currentColor" stroke-width="1.6" />
          <path
            d="M16 14.5c2 .3 3.6 1.7 4.2 4.2"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
          />
        </svg>
      </span>
    )
  }
  if (item.kind === 'import') {
    return (
      <span class={styles.iconBubble} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16">
          <path
            d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </span>
    )
  }
  const name = item.iconName ?? item.title
  const brand = item.kind === 'bill' ? matchBrand(name) : null
  if (brand?.displayName) {
    return (
      <span class={styles.iconBubble} aria-hidden="true">
        <BrandGlyph brand={brand} class={styles.brandGlyph} />
      </span>
    )
  }
  return (
    <span class={styles.iconBubble} aria-hidden="true">
      {getCategorySvg(name, 16)}
    </span>
  )
}

export default function ActivityPanel(props: ActivityPanelProps) {
  const [filter, setFilter] = createSignal<ActivityFilter>('all')
  const [showAllKept, setShowAllKept] = createSignal(false)
  const [inviteBusyId, setInviteBusyId] = createSignal<number | null>(null)

  onMount(() => {
    void refreshActivityFeeds()
  })

  const allItems = createMemo(() => getActivityItems(props.today))
  const filteredItems = createMemo(() => {
    const f = filter()
    if (f === 'all') return allItems()
    return allItems().filter((item) => item.category === f)
  })

  const keptItems = createMemo(() => filteredItems().filter((item) => item.kept))
  const visibleKept = createMemo(() =>
    showAllKept() ? keptItems() : keptItems().slice(0, MAX_KEPT_COLLAPSED)
  )
  const hiddenKeptCount = () => Math.max(0, keptItems().length - visibleKept().length)

  const inviteItems = createMemo(() =>
    filteredItems().filter((item) => item.kind === 'household_invite')
  )
  const needsYou = (item: ActivityItem) => item.kind === 'missed' || item.kind === 'standing_order'
  const needsYouItems = createMemo(() => filteredItems().filter(needsYou))
  const billItems = createMemo(() =>
    filteredItems().filter((item) => !item.kept && item.category === 'bills' && !needsYou(item))
  )
  const systemItems = createMemo(() =>
    filteredItems().filter(
      (item) => !item.kept && item.category === 'system' && item.kind !== 'household_invite'
    )
  )

  const unreadIds = createMemo(() =>
    allItems()
      .filter((item) => item.unread)
      .map((item) => item.id)
  )
  const removedBadges = () => dismissedBadgeCount()

  let filters: HTMLDivElement | undefined
  const didNotLoad = (said: string) => (
    <DidNotLoad
      testId="activity"
      focusTarget={() => filters?.querySelector<HTMLElement>('[aria-pressed="true"]')}
      onRetry={() => {
        void refreshActivityFeeds()
        if (badgesRead() === 'failed') refreshAchievements().catch(() => undefined)
      }}
    >
      {said}
    </DidNotLoad>
  )

  const navigateToItem = (item: ActivityItem) => {
    markActivityRead(item.id)
    if (item.targetFocus) {
      props.onSelectFocus(item.targetFocus)
      props.onClose()
      return
    }
    const [rawPage, rawQuery] = item.targetHref.replace(/^#/, '').split('?')
    const page = rawPage ?? ''
    window.location.hash = item.targetHref
    if (page === 'settings') {
      // Every name Settings opens, the old ones included (core/settingsStore.ts).
      const requestedTab = new URLSearchParams(rawQuery ?? '').get('tab')
      if (resolveSettingsRequest(requestedTab) !== null) {
        setSettingsTab(requestedTab as SettingsRequest)
      }
      setPage('settings')
    } else if (
      page === 'dashboard' ||
      page === 'budgets' ||
      page === 'transactions' ||
      page === 'bills' ||
      page === 'progress' ||
      page === 'accounts' ||
      page === 'categories' ||
      page === 'import' ||
      page === 'goals' ||
      page === 'loans' ||
      page === 'portfolio'
    ) {
      setPage(page)
    }
    props.onClose()
  }

  const handleInviteDecision = async (item: ActivityItem, decision: 'accept' | 'decline') => {
    if (item.inviteId === undefined || inviteBusyId() !== null) return
    setInviteBusyId(item.inviteId)
    try {
      const res = await respondToHouseholdInvite(item.inviteId, decision)
      if (!res.ok) {
        toast(res.error || `Could not ${decision} household invite`, 'error')
        return
      }
      toast(
        decision === 'accept'
          ? `Joined ${item.householdName || 'household'}`
          : `Declined invite to ${item.householdName || 'household'}`,
        'success'
      )
    } finally {
      setInviteBusyId(null)
    }
  }

  const renderRow = (item: ActivityItem) => (
    <div
      class={styles.row}
      classList={{ [styles.rowUnread]: item.unread }}
      data-test-id={`activity-item-${item.id}`}
      data-warm-touch={item.warm ? 'true' : undefined}
    >
      <div class={styles.lead}>
        <span class={styles.dotSlot} aria-hidden="true">
          <Show when={item.warm || item.unread}>
            <span
              class={item.warm ? styles.warmDot : styles.unreadDot}
              data-test-id={item.warm ? 'activity-warm-dot' : 'activity-unread-dot'}
            />
          </Show>
        </span>
        {renderActivityIcon(item)}
      </div>

      <div class={styles.copy}>
        <div class={styles.title}>{item.title}</div>
        <div class={styles.detail}>{item.detail}</div>
        <Show when={item.kind === 'missed' && item.bill}>
          {(bill) => (
            <div class={styles.missedActions}>
              <MissedPaymentPrompt
                bill={bill()}
                today={props.today}
                hideQuestion
                onChanged={() => void refreshActivityFeeds()}
              />
            </div>
          )}
        </Show>
        <div class={styles.metaRow}>
          <span class={styles.date}>{item.dateLabel}</span>
          <button
            type="button"
            class={styles.actionLink}
            data-test-id={`activity-open-${item.id}`}
            onClick={() => {
              navigateToItem(item)
            }}
          >
            {item.actionLabel}
          </button>
        </div>
      </div>

      <button
        type="button"
        class={styles.dismissBtn}
        aria-label={`Remove ${item.title}`}
        title={item.kept ? 'Remove from Activity' : 'Dismiss'}
        data-test-id={`activity-dismiss-${item.id}`}
        onClick={() => {
          dismissActivityItem(item.id)
        }}
      >
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path
            d="M6 6l12 12M18 6L6 18"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </button>
    </div>
  )

  return (
    <div class={styles.wrap} data-test-id="activity-panel-body">
      <div class={styles.toolbar}>
        <div class={styles.filterPills} role="group" aria-label="Filter activity">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'badges', label: 'Badges' },
              { id: 'bills', label: 'Bills' },
              { id: 'system', label: 'System' },
            ] as const
          ).map((tab) => (
            <button
              type="button"
              class={styles.filterPill}
              classList={{ [styles.filterPillActive]: filter() === tab.id }}
              aria-pressed={filter() === tab.id}
              data-test-id={`activity-filter-${tab.id}`}
              onClick={() => {
                setFilter(tab.id)
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <Show when={unreadIds().length > 0}>
          <button
            type="button"
            class={styles.markReadBtn}
            data-test-id="activity-mark-all-read"
            onClick={() => {
              markAllActivityRead(unreadIds())
            }}
          >
            Mark all read
          </button>
        </Show>
      </div>

      <Show
        when={filteredItems().length > 0}
        fallback={
          <Switch
            fallback={
              <div class={styles.emptyState} data-test-id="activity-empty">
                <p class={styles.emptyTitle}>All clear here.</p>
                <p class={styles.emptyText}>
                  Earned badges stay in Activity until you remove them. Upcoming bills, budget
                  alerts, and finished imports appear here as they happen.
                </p>
              </div>
            }
          >
            <Match when={activityRead() === 'waiting'}>
              <div class={styles.emptyState} role="status" data-test-id="activity-loading">
                <p class={styles.emptyText}>Loading your activity...</p>
              </div>
            </Match>
            <Match when={activityRead() === 'failed'}>
              {didNotLoad("Your activity didn't load.")}
            </Match>
          </Switch>
        }
      >
        <div class={styles.sections}>
          <Show when={inviteItems().length > 0}>
            <div class={styles.section} data-test-id="activity-section-household-invites">
              <div class={styles.sectionLabel}>Household invites</div>
              <div class={styles.list}>
                <For each={inviteItems()}>
                  {(item) => {
                    const anyBusy = () => inviteBusyId() !== null
                    const houseLabel = item.householdName || 'household'
                    return (
                      <div
                        class={styles.row}
                        classList={{ [styles.rowUnread]: item.unread }}
                        data-test-id={`activity-item-${item.id}`}
                      >
                        <div class={styles.lead}>
                          <span class={styles.dotSlot} aria-hidden="true">
                            <Show when={item.unread}>
                              <span class={styles.unreadDot} data-test-id="activity-unread-dot" />
                            </Show>
                          </span>
                          {renderActivityIcon(item)}
                        </div>
                        <div class={styles.copy}>
                          <div class={styles.title}>{item.title}</div>
                          <div class={styles.detail}>{item.detail}</div>
                          <div class={styles.metaRow}>
                            <span class={styles.date}>{item.dateLabel}</span>
                          </div>
                          <div class={styles.inviteActions}>
                            <button
                              type="button"
                              class={styles.inviteAcceptBtn}
                              disabled={anyBusy()}
                              aria-label={`Accept invite to ${houseLabel}`}
                              data-test-id={`activity-invite-accept-${item.inviteId}`}
                              onClick={() => void handleInviteDecision(item, 'accept')}
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              class={styles.inviteDeclineBtn}
                              disabled={anyBusy()}
                              aria-label={`Decline invite to ${houseLabel}`}
                              data-test-id={`activity-invite-decline-${item.inviteId}`}
                              onClick={() => void handleInviteDecision(item, 'decline')}
                            >
                              Decline
                            </button>
                            <button
                              type="button"
                              class={styles.actionLink}
                              data-test-id={`activity-open-${item.id}`}
                              onClick={() => {
                                navigateToItem(item)
                              }}
                            >
                              {item.actionLabel}
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  }}
                </For>
              </div>
            </div>
          </Show>

          <Show when={visibleKept().length > 0}>
            <div class={styles.section} data-test-id="activity-section-kept">
              <div class={styles.sectionLabel}>Kept · stays until you remove it</div>
              <div class={styles.list}>
                <For each={visibleKept()}>{(item) => renderRow(item)}</For>
              </div>
              <Show when={hiddenKeptCount() > 0}>
                <button
                  type="button"
                  class={styles.expandBtn}
                  data-test-id="activity-show-earlier-badges"
                  onClick={() => {
                    setShowAllKept(true)
                  }}
                >
                  Show {hiddenKeptCount()} earlier {hiddenKeptCount() === 1 ? 'badge' : 'badges'}
                </button>
              </Show>
            </div>
          </Show>

          <Show when={needsYouItems().length > 0}>
            <div class={styles.section} data-test-id="activity-section-needs-you">
              <div class={styles.sectionLabel}>Needs you</div>
              <div class={styles.list}>
                <For each={needsYouItems()}>{(item) => renderRow(item)}</For>
              </div>
            </div>
          </Show>

          <Show when={billItems().length > 0}>
            <div class={styles.section} data-test-id="activity-section-bills">
              <div class={styles.sectionLabel}>Due soon</div>
              <div class={styles.list}>
                <For each={billItems()}>{(item) => renderRow(item)}</For>
              </div>
            </div>
          </Show>

          <Show when={systemItems().length > 0}>
            <div class={styles.section} data-test-id="activity-section-system">
              <div class={styles.sectionLabel}>Budgets &amp; imports</div>
              <div class={styles.list}>
                <For each={systemItems()}>{(item) => renderRow(item)}</For>
              </div>
            </div>
          </Show>

          <Show when={activityRead() === 'failed'}>
            {didNotLoad("Some of your activity didn't load.")}
          </Show>
        </div>
      </Show>

      <div class={styles.footer}>
        <button
          type="button"
          class={styles.footerLink}
          onClick={() => {
            props.onSelectFocus('progress')
            props.onClose()
          }}
        >
          See all badges
        </button>
        <Show when={removedBadges() > 0}>
          <button
            type="button"
            class={styles.restoreBtn}
            data-test-id="activity-restore-badges"
            onClick={() => {
              restoreDismissedBadges()
            }}
          >
            Restore {removedBadges()} removed
          </button>
        </Show>
      </div>
    </div>
  )
}
