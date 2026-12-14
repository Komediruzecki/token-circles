import { createMemo, createSignal, For, onMount, Show } from 'solid-js'
import BadgeMedallion from '../../components/BadgeMedallion'
import { getCategorySvg } from '../../components/CategoryIcon'
import { setPage } from '../../core/appStore'
import { matchBrand } from '../subscriptionBrands'
import styles from './ActivityPanel.module.css'
import {
  dismissActivityItem,
  dismissedBadgeCount,
  getActivityItems,
  markActivityRead,
  markAllActivityRead,
  refreshActivityFeeds,
  restoreDismissedBadges,
} from './activityStore'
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
        <span class={styles.brandGlyph}>{brand.icon()}</span>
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

  const billItems = createMemo(() =>
    filteredItems().filter((item) => !item.kept && item.category === 'bills')
  )
  const systemItems = createMemo(() =>
    filteredItems().filter((item) => !item.kept && item.category === 'system')
  )

  const unreadIds = createMemo(() =>
    allItems()
      .filter((item) => item.unread)
      .map((item) => item.id)
  )
  const removedBadges = () => dismissedBadgeCount()

  const navigateToItem = (item: ActivityItem) => {
    markActivityRead(item.id)
    if (item.targetFocus) {
      props.onSelectFocus(item.targetFocus)
      props.onClose()
      return
    }
    const page = item.targetHref.replace(/^#/, '').split('?')[0]
    window.location.hash = item.targetHref
    if (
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
          <div class={styles.emptyState} data-test-id="activity-empty">
            <p class={styles.emptyTitle}>All clear here.</p>
            <p class={styles.emptyText}>
              Earned badges stay in Activity until you remove them. Upcoming bills, budget alerts,
              and finished imports appear here as they happen.
            </p>
          </div>
        }
      >
        <div class={styles.sections}>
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
