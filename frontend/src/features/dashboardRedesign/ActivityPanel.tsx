/**
 * Activity, the panel under the bell: what asks for an answer and what is due first, the badges last.
 * A row is one press to its own badge, bill or page; its title is the button, and its area is the
 * whole row. The cross that takes a row away shows under the mouse and with the keyboard's focus, and
 * on a touch screen after Edit list; a screen reader finds it at any time.
 */
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Match,
  onMount,
  Show,
  Switch,
} from 'solid-js'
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
import { ACTIVITY } from './activity.messages'
import styles from './ActivityPanel.module.css'
import {
  activityRead,
  dismissActivityItems,
  dismissedBadgeCount,
  getActivityItems,
  markActivityRead,
  markAllActivityRead,
  refreshActivityFeeds,
  respondToHouseholdInvite,
  restoreDismissedBadges,
} from './activityStore'
import type { JSX } from 'solid-js'
import type { SettingsRequest } from '../../core/settingsStore'
import type { BillEditorLauncher } from '../billsRedesign/billEditorLauncher'
import type { ActivityCategory, ActivityItem } from './activityStore'
import type { DashboardFocus } from './dashboardFocus'

type ActivityFilter = 'all' | ActivityCategory

export interface ActivityPanelProps {
  onClose: () => void
  onSelectFocus: (focus: DashboardFocus) => void
  /** Opens a row's bill in the bill editor, which the panel's host draws, as for Search. */
  billEditor?: BillEditorLauncher
  /** Optional deterministic today override for tests. */
  today?: string
}

const BADGES_AT_FIRST = 5

function renderActivityIcon(item: ActivityItem) {
  if (item.kind === 'badge' && item.badgeId) {
    return <BadgeMedallion id={item.badgeId} size={32} lit={true} />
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
  /** On a touch screen: every row shows its cross. */
  const [editing, setEditing] = createSignal(false)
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
    showAllKept() ? keptItems() : keptItems().slice(0, BADGES_AT_FIRST)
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

  let panel: HTMLDivElement | undefined
  let filters: HTMLDivElement | undefined
  const focusOn = (el: HTMLElement | null | undefined) => {
    const place = el ?? filters?.querySelector<HTMLElement>('[aria-pressed="true"]')
    place?.focus()
  }
  /** An answered row goes, and the focus with it: on to the tabs, unless the person has moved on. */
  const keepFocus = () => {
    const at = document.activeElement
    if (at === null || at === document.body) focusOn(null)
  }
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

  /** The row's bill, where it opens in its editor: not one shared View only or Totals only. */
  const openableBill = (item: ActivityItem) =>
    item.bill && props.billEditor?.opensBill(item.bill) ? item.bill : undefined

  const navigateToItem = (item: ActivityItem) => {
    markActivityRead(item.id)
    const bill = openableBill(item)
    if (bill) {
      props.onClose()
      // The row went with the panel, so the bell takes the focus: the editor gives it back there.
      document.querySelector<HTMLElement>('[data-global-utility="activity"]')?.focus()
      props.billEditor?.openBill(bill)
      return
    }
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
        toast(
          res.error || (decision === 'accept' ? ACTIVITY.notAccepted : ACTIVITY.notDeclined),
          'error'
        )
        return
      }
      const household = item.householdName ?? ''
      toast(
        decision === 'accept'
          ? ACTIVITY.joinedHousehold({ household })
          : ACTIVITY.declinedInvite({ household }),
        'success'
      )
    } finally {
      setInviteBusyId(null)
      keepFocus()
    }
  }

  /** One row goes, and focus with it to the cross of the next one (the rows are drawn again). */
  const remove = (item: ActivityItem) => {
    const crosses = () => [...(panel?.querySelectorAll<HTMLElement>('[data-remove]') ?? [])]
    const ids = crosses().map((cross) => cross.dataset.remove)
    const at = ids.indexOf(item.id)
    const next = ids[at + 1] ?? ids[at - 1]
    dismissActivityItems([item.id])
    focusOn(crosses().find((cross) => cross.dataset.remove === next))
  }

  const clearBadges = () => {
    dismissActivityItems(keptItems().map((item) => item.id))
    focusOn(panel?.querySelector<HTMLElement>('[data-restore]'))
  }

  /** Where a row's day stands: at the end of its first line, or after its detail where that end is
      taken. A budget's is today, and a missed payment's question names it. */
  const day = (item: ActivityItem): 'end' | 'after' | 'none' => {
    if (item.kind === 'badge' || item.kind === 'import') return 'end'
    const after = item.kind === 'bill' || item.kind.startsWith('household')
    return after ? 'after' : 'none'
  }

  const renderRow = (item: ActivityItem, actions?: JSX.Element) => {
    const detailId = `activity-detail-${createUniqueId()}`
    return (
      <li
        class={styles.row}
        data-test-id={`activity-item-${item.id}`}
        data-warm-touch={item.warm ? 'true' : undefined}
      >
        <Show when={item.warm || item.unread}>
          <span
            class={`${styles.dot} ${item.warm ? styles.warmDot : ''}`}
            role={item.unread ? 'img' : undefined}
            aria-label={item.unread ? ACTIVITY.unread : undefined}
            aria-hidden={item.unread ? undefined : 'true'}
            data-test-id={item.warm ? 'activity-warm-dot' : 'activity-unread-dot'}
          />
        </Show>
        <span aria-hidden="true">{renderActivityIcon(item)}</span>
        <div class={styles.copy}>
          <div class={styles.line}>
            <button
              type="button"
              class={styles.press}
              classList={{ [styles.oneLine]: item.category === 'bills' }}
              aria-describedby={detailId}
              aria-haspopup={openableBill(item) ? 'dialog' : undefined}
              data-test-id={`activity-open-${item.id}`}
              onClick={() => {
                navigateToItem(item)
              }}
            >
              {item.title}
            </button>
            <span class={styles.aside}>
              {item.amount ?? (day(item) === 'end' ? item.dateLabel : '')}
            </span>
          </div>
          <p id={detailId} class={styles.detail}>
            <span>{item.detail}</span>
            <Show when={day(item) === 'after'}>
              <span>{item.dateLabel}</span>
            </Show>
          </p>
          <Show when={item.kind === 'missed' && item.bill}>
            {(bill) => (
              <div class={styles.actions}>
                <MissedPaymentPrompt
                  bill={bill()}
                  today={props.today}
                  compact
                  onChanged={() => void refreshActivityFeeds().then(keepFocus)}
                />
              </div>
            )}
          </Show>
          {actions}
        </div>
        <Show when={item.kind !== 'household_invite'}>
          <button
            type="button"
            class={styles.cross}
            aria-label={ACTIVITY.remove({ entry: item.title })}
            title={ACTIVITY.remove({ entry: item.title })}
            data-remove={item.id}
            data-test-id={`activity-dismiss-${item.id}`}
            onClick={() => {
              remove(item)
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </Show>
      </li>
    )
  }

  /** An invite waits for one of two answers; its row leads to the household's settings. */
  const inviteActions = (item: ActivityItem) => {
    const household = item.householdName ?? ''
    return (
      <div class={styles.actions}>
        <button
          type="button"
          class={styles.accept}
          disabled={inviteBusyId() !== null}
          aria-label={ACTIVITY.acceptInvite({ household })}
          data-test-id={`activity-invite-accept-${item.inviteId}`}
          onClick={() => void handleInviteDecision(item, 'accept')}
        >
          {ACTIVITY.accept}
        </button>
        <button
          type="button"
          class={styles.decline}
          disabled={inviteBusyId() !== null}
          aria-label={ACTIVITY.declineInvite({ household })}
          data-test-id={`activity-invite-decline-${item.inviteId}`}
          onClick={() => void handleInviteDecision(item, 'decline')}
        >
          {ACTIVITY.decline}
        </button>
      </div>
    )
  }

  const section = (
    testId: string,
    label: () => string,
    items: () => readonly ActivityItem[],
    more: { head?: () => JSX.Element; foot?: () => JSX.Element } = {}
  ) => (
    <Show when={items().length > 0}>
      <section data-test-id={`activity-section-${testId}`}>
        <div class={styles.sectionHead}>
          <h3 class={styles.sectionLabel}>{label()}</h3>
          {more.head?.()}
        </div>
        <ul class={styles.list} role="list">
          <For each={items()}>
            {(item) =>
              renderRow(item, item.kind === 'household_invite' ? inviteActions(item) : undefined)
            }
          </For>
        </ul>
        {more.foot?.()}
      </section>
    </Show>
  )

  return (
    <div
      ref={panel}
      class={styles.wrap}
      data-editing={editing() ? 'true' : undefined}
      data-test-id="activity-panel-body"
    >
      <div class={styles.toolbar}>
        <div class={styles.trackRow}>
          <div ref={filters} class={styles.track} role="group" aria-label={ACTIVITY.filter}>
            <For each={['all', 'badges', 'bills', 'system'] as const}>
              {(id) => (
                <button
                  type="button"
                  class={styles.segment}
                  aria-pressed={filter() === id}
                  data-test-id={`activity-filter-${id}`}
                  onClick={() => {
                    setFilter(id)
                  }}
                >
                  {ACTIVITY[id]}
                </button>
              )}
            </For>
          </div>
        </div>

        <Show when={unreadIds().length > 0}>
          <button
            type="button"
            class={styles.markRead}
            aria-label={ACTIVITY.markAllRead}
            title={ACTIVITY.markAllRead}
            data-test-id="activity-mark-all-read"
            onClick={() => {
              markAllActivityRead(unreadIds())
              focusOn(null)
            }}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                d="M2.5 12.5l4.5 4.5L16.5 7.5M12.5 17l9-9.5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </Show>
      </div>

      <Show
        when={filteredItems().length > 0}
        fallback={
          <Switch
            fallback={
              <div class={styles.emptyState} data-test-id="activity-empty">
                <p class={styles.emptyTitle}>{ACTIVITY.emptyTitle}</p>
                <p class={styles.emptyText}>{ACTIVITY.emptyText}</p>
              </div>
            }
          >
            <Match when={activityRead() === 'waiting'}>
              <div class={styles.emptyState} role="status" data-test-id="activity-loading">
                <p class={styles.emptyText}>{ACTIVITY.loading}</p>
              </div>
            </Match>
            <Match when={activityRead() === 'failed'}>{didNotLoad(ACTIVITY.notRead)}</Match>
          </Switch>
        }
      >
        <div class={styles.sections}>
          {section('household-invites', () => ACTIVITY.householdInvites, inviteItems)}
          {section('needs-you', () => ACTIVITY.needsYou, needsYouItems)}
          {section('bills', () => ACTIVITY.dueSoon, billItems)}
          {section('system', () => ACTIVITY.budgetsAndImports, systemItems)}
          {section('kept', () => ACTIVITY.badges, visibleKept, {
            head: () => (
              <button
                type="button"
                class={styles.word}
                aria-label={ACTIVITY.clearBadges}
                data-test-id="activity-clear-badges"
                onClick={clearBadges}
              >
                {ACTIVITY.clear}
              </button>
            ),
            foot: () => (
              <Show when={hiddenKeptCount() > 0}>
                <button
                  type="button"
                  class={styles.word}
                  data-test-id="activity-show-earlier-badges"
                  onClick={() => {
                    const first = visibleKept().length
                    setShowAllKept(true)
                    focusOn(
                      panel?.querySelectorAll<HTMLElement>(
                        '[data-test-id^="activity-open-badge:"]'
                      )[first]
                    )
                  }}
                >
                  {ACTIVITY.earlierBadges(hiddenKeptCount())}
                </button>
              </Show>
            ),
          })}

          <Show when={activityRead() === 'failed'}>{didNotLoad(ACTIVITY.partNotRead)}</Show>
        </div>
      </Show>

      <div class={styles.footer}>
        <button
          type="button"
          class={styles.word}
          onClick={() => {
            props.onSelectFocus('progress')
            props.onClose()
          }}
        >
          {ACTIVITY.seeAllBadges}
        </button>
        <Show when={removedBadges() > 0}>
          <button
            type="button"
            class={styles.word}
            data-restore=""
            data-test-id="activity-restore-badges"
            onClick={() => {
              restoreDismissedBadges()
              focusOn(panel?.querySelector<HTMLElement>('[data-test-id="activity-clear-badges"]'))
            }}
          >
            {ACTIVITY.restoreRemoved(removedBadges())}
          </button>
        </Show>
        <Show when={filteredItems().some((item) => item.kind !== 'household_invite')}>
          <button
            type="button"
            class={`${styles.word} ${styles.edit}`}
            data-test-id="activity-edit"
            onClick={() => setEditing(!editing())}
          >
            {editing() ? ACTIVITY.done : ACTIVITY.editList}
          </button>
        </Show>
      </div>
    </div>
  )
}
