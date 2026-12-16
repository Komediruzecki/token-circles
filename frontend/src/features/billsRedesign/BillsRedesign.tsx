/**
 * Redesigned Bills & Subscriptions page (Wave-3b).
 *
 * - Default unified Overview tab (Overview | Subscriptions N | Bills N | Calendar) so users
 *   with subscriptions and 0 regular bills never land on an empty void.
 * - Page title "Bills & Subscriptions" with zero legacy subtitle.
 * - Compact 4-cell flat hairline KPI strip (Monthly pace, Remaining <Month>, Next charge,
 *   Regular bills) collapsing to a 2x2 hairline grid on <= 768px phones.
 * - 2-tier clustered Recurring Orbit (c7) + Interactive Monthly Calendar (c5) height-aligned
 *   on desktop, synced bidirectionally with the unified Subscriptions & Bills list below (c12).
 * - Reuses createBillForm, createCategoryForm, SubscriptionScanModal, and SubscriptionCatalogModal.
 * - Full WriteGate / activeIsReadOnly() gating and OrbitAdd page registration.
 */
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from 'solid-js'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import SubscriptionCatalogModal from '../../components/SubscriptionCatalogModal'
import { SubscriptionScanModal } from '../../components/SubscriptionScan'
import ToggleField from '../../components/ToggleField'
import { Writable } from '../../components/WriteGate'
import {
  apiDelete,
  apiHouseholdGet,
  apiPost,
  apiPut,
  errorStatus,
  formatCurrency,
  getLocalCurrency,
  showToast,
} from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { takeHashFlag } from '../../core/hashRoute'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { signalPageReady } from '../../core/pageTransition'
import { gatedSource } from '../../core/pageVisibility'
import { activeIsReadOnly } from '../../core/profileAccess'
import { frequencySuffix } from '../../core/subscriptionMath'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { localToday } from '../../utils/period'
import { daysToDue, dueDateLabel, nextDue } from '../billDue'
import { createBillForm } from '../billForm'
import { createCategoryForm } from '../categoryForm'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import styles from './BillsRedesign.module.css'
import {
  clusterRecurringItems,
  compactDueWords,
  isRecurringActive,
  itemMonthlyEquiv,
  recurringCategoryLabel,
  recurringKind,
} from './clusterRecurringItems'
import RecurringCalendar from './RecurringCalendar'
import RecurringDetailDrawer from './RecurringDetailDrawer'
import RecurringIconTile from './RecurringIconTile'
import RecurringOrbit, { wholeMoney } from './RecurringOrbit'
import type { BillKind } from '../billForm'
import type { CategoryFormValues } from '../categoryForm'
import type { RecurringRecord } from './clusterRecurringItems'

type BillsTab = 'overview' | 'subscriptions' | 'bills' | 'calendar'

interface ExpenseCategory {
  id: number
  name: string
  type: 'expense' | 'income'
  color: string
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

const FREQUENCY_LABELS: Record<string, string> = {
  monthly: 'Monthly',
  weekly: 'Weekly',
  biweekly: 'Biweekly',
  yearly: 'Yearly',
}

function frequencyLabel(freq: string): string {
  return FREQUENCY_LABELS[freq] ?? 'Monthly'
}

export default function BillsRedesign() {
  const state = useAppState()
  let headerRef: HTMLElement | undefined
  let listSectionRef: HTMLElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const tabRefs: Partial<Record<BillsTab, HTMLButtonElement>> = {}

  const [billTab, setBillTab] = createSignal<BillsTab>('overview')
  const [lockedClusterId, setLockedClusterId] = createSignal<string | null>(null)
  const [listFilter, setListFilter] = createSignal<string>('all')
  const [drawerItemId, setDrawerItemId] = createSignal<number | null>(null)

  const [showAddModal, setShowAddModal] = createSignal(false)
  const [showCatalog, setShowCatalog] = createSignal(false)
  const [showScan, setShowScan] = createSignal(false)
  const [showCategoryModal, setShowCategoryModal] = createSignal(false)
  const [editingBill, setEditingBill] = createSignal<RecurringRecord | null>(null)
  const [markingPaid, setMarkingPaid] = createSignal<Set<number>>(new Set())

  useSheetViewport(() => showAddModal() || showCategoryModal())

  const [billsResource, { refetch: refetchBills, mutate: mutateBills }] = createResource(
    gatedSource('bills', () =>
      [state.profileVersion, entityVersion('categories'), entityVersion('bills')].join('|')
    ),
    async () => {
      const [allRes, categoryRes] = await Promise.all([
        apiHouseholdGet<RecurringRecord[]>('/api/bills'),
        apiHouseholdGet<ExpenseCategory[]>('/api/categories'),
      ])
      return {
        bills: Array.isArray(allRes) ? allRes : [],
        categories: Array.isArray(categoryRes)
          ? categoryRes.filter((c) => c.type === 'expense')
          : [],
      }
    }
  )

  createEffect(() => {
    if (!billsResource.loading) signalPageReady('bills')
  })

  const initialLoad = () => billsResource.loading && !billsResource.latest
  const bills = () => billsResource.latest?.bills ?? []
  const categories = () => billsResource.latest?.categories ?? []

  const closeBillModal = () => {
    setShowAddModal(false)
    setEditingBill(null)
  }

  const billForm = createBillForm({ onSaved: closeBillModal })

  const openAddModal = (kind: BillKind) => {
    if (activeIsReadOnly()) return
    setEditingBill(null)
    billForm.open(null, kind)
    setShowAddModal(true)
  }

  const openEditModal = (item: RecurringRecord) => {
    if (activeIsReadOnly()) return
    setDrawerItemId(null)
    setEditingBill(item)
    billForm.open({
      id: item.id,
      name: item.name,
      amount: item.amount,
      due_date: item.due_date,
      category_id: item.category_id,
      frequency: item.frequency,
      type: recurringKind(item),
      autopay: item.autopay,
    })
    setShowAddModal(true)
  }

  usePageAdds('bills', {
    bill: () => {
      openAddModal('bill')
    },
    subscription: () => {
      openAddModal('subscription')
    },
  })

  const categoryOptions = createMemo(() => {
    const list = categories()
    const bill = editingBill()
    const id = bill?.category_id
    if (!id || list.some((c) => c.id === id)) return list
    return [...list, { id, name: bill?.category_name ?? "This bill's category" }]
  })

  const categoryForm = createCategoryForm({
    color: '#7182a8',
    onSaved: () => setShowCategoryModal(false),
  })

  const openCategoryModal = () => {
    if (activeIsReadOnly()) return
    categoryForm.open()
    setShowCategoryModal(true)
  }

  // Handle #bills?scan=1 deep link from Getting Started / Welcome mail.
  const openScanFromLink = () => {
    if (!takeHashFlag('bills', 'scan')) return
    setBillTab('subscriptions')
    if (!activeIsReadOnly()) setShowScan(true)
  }
  onMount(openScanFromLink)
  window.addEventListener('hashchange', openScanFromLink)
  onCleanup(() => {
    window.removeEventListener('hashchange', openScanFromLink)
  })

  // Escape unlocks an active cluster when no dialog/drawer is open.
  onMount(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (
        drawerItemId() !== null ||
        showAddModal() ||
        showCategoryModal() ||
        showScan() ||
        showCatalog()
      ) {
        return
      }
      if (lockedClusterId() !== null) {
        setLockedClusterId(null)
        setListFilter('all')
      }
    }
    window.addEventListener('keydown', onEsc)
    onCleanup(() => {
      window.removeEventListener('keydown', onEsc)
    })
  })

  const today = () => localToday()
  const currentMonthShort = createMemo(() => {
    const monthNum = Number(today().split('-')[1])
    return MONTH_SHORT[(monthNum || 1) - 1] ?? 'Month'
  })

  const orbitModel = createMemo(() => clusterRecurringItems(bills(), today()))

  // Keep lockedClusterId & listFilter valid if data changes (e.g. item paused or deleted).
  createEffect(() => {
    const locked = lockedClusterId()
    if (locked && !orbitModel().clusters.some((c) => c.id === locked)) {
      setLockedClusterId(null)
      setListFilter('all')
    }
  })

  const activeItems = () => orbitModel().activeItems
  const activeSubscriptions = createMemo(() =>
    activeItems().filter((b) => recurringKind(b) === 'subscription')
  )
  const activeRegularBills = createMemo(() =>
    activeItems().filter((b) => recurringKind(b) === 'bill')
  )

  const unpaidActive = createMemo(() => activeItems().filter((b) => !b.paid))
  const paidActive = createMemo(() => activeItems().filter((b) => b.paid))
  const unpaidMonthSum = createMemo(() =>
    unpaidActive().reduce((sum, b) => sum + itemMonthlyEquiv(b), 0)
  )
  const regularBillsMonthly = createMemo(() =>
    activeRegularBills().reduce((sum, b) => sum + itemMonthlyEquiv(b), 0)
  )
  const regularBillsAutopay = createMemo(
    () => activeRegularBills().filter((b) => Boolean(b.autopay)).length
  )

  // Map item id -> cluster id for quick bidirectional filtering/highlighting.
  const clusterIdByItemId = createMemo(() => {
    const map = new Map<number, string>()
    for (const cluster of orbitModel().clusters) {
      for (const item of cluster.items) map.set(item.id, cluster.id)
    }
    return map
  })

  const handleLockCluster = (clusterId: string | null) => {
    setLockedClusterId(clusterId)
    setListFilter(clusterId ?? 'all')
  }

  const handleSelectListFilter = (next: string) => {
    setListFilter(next)
    setLockedClusterId(next === 'all' || next === 'paused' ? null : next)
  }

  const scrollToList = () => {
    listSectionRef?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const tabScopedItems = createMemo(() => {
    const tab = billTab()
    const all = bills()
    if (tab === 'subscriptions') return all.filter((b) => recurringKind(b) === 'subscription')
    if (tab === 'bills') return all.filter((b) => recurringKind(b) === 'bill')
    return all
  })

  const tabActiveCount = createMemo(() => tabScopedItems().filter(isRecurringActive).length)
  const tabPausedCount = createMemo(
    () => tabScopedItems().filter((b) => !isRecurringActive(b)).length
  )

  const visibleListItems = createMemo(() => {
    const scoped = tabScopedItems()
    const filter = listFilter()
    const byCluster = clusterIdByItemId()
    let rows: RecurringRecord[]

    if (filter === 'paused') {
      rows = scoped.filter((b) => !isRecurringActive(b))
    } else if (filter === 'all') {
      rows = scoped.filter(isRecurringActive)
    } else {
      rows = scoped.filter((b) => isRecurringActive(b) && byCluster.get(b.id) === filter)
    }

    const t = today()
    return [...rows].sort((a, b) => {
      if (a.paid !== b.paid) return a.paid ? 1 : -1
      const diff = daysToDue(a, t) - daysToDue(b, t)
      if (diff !== 0) return diff
      return a.name.localeCompare(b.name)
    })
  })

  const selectedDrawerItem = createMemo(() => {
    const id = drawerItemId()
    if (id === null) return null
    return bills().find((b) => b.id === id) ?? null
  })

  // Mutations
  const markPaid = async (id: number) => {
    if (activeIsReadOnly()) return
    mutateBills((prev) =>
      prev
        ? { ...prev, bills: prev.bills.map((b) => (b.id === id ? { ...b, paid: true } : b)) }
        : prev
    )
    setMarkingPaid(new Set([...markingPaid(), id]))
    try {
      await apiPost(`/api/bills/${id}/mark-paid`, {})
      showToast('Bill marked as paid', 'success')
    } catch (err) {
      // Deleted elsewhere first: the same answer Delete gives, not a failure.
      if (errorStatus(err) === 404) {
        if (drawerItemId() === id) setDrawerItemId(null)
        showToast('That bill was already deleted.', 'info')
        await refetchBills()
        return
      }
      showToast(plainMessage(err, "Couldn't mark the bill paid. Try again."), 'error')
      await refetchBills()
    } finally {
      const next = new Set(markingPaid())
      next.delete(id)
      setMarkingPaid(next)
    }
  }

  const togglePause = async (id: number) => {
    if (activeIsReadOnly()) return
    const item = bills().find((b) => b.id === id)
    if (!item) return
    const next = isRecurringActive(item) ? 0 : 1
    try {
      await apiPut(`/api/bills/${id}`, { is_active: next })
      showToast(next === 0 ? `Paused "${item.name}".` : `Resumed "${item.name}".`, 'success')
    } catch (err) {
      showToast(
        plainMessage(
          err,
          next === 0
            ? "Couldn't pause the item. Try again."
            : "Couldn't resume the item. Try again."
        ),
        'error'
      )
    }
  }

  const deleteBill = async (id: number) => {
    if (activeIsReadOnly()) return
    try {
      await apiDelete(`/api/bills/${id}`)
      if (drawerItemId() === id) setDrawerItemId(null)
      showToast('Bill deleted successfully', 'success')
    } catch (err) {
      if (errorStatus(err) === 404) {
        if (drawerItemId() === id) setDrawerItemId(null)
        showToast('That bill was already deleted.', 'info')
        await refetchBills()
        return
      }
      showToast(plainMessage(err, "Couldn't delete the bill. Try again."), 'error')
    }
  }

  const tabs: ReadonlyArray<{ id: BillsTab; label: string; count?: () => number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'subscriptions', label: 'Subscriptions', count: () => activeSubscriptions().length },
    { id: 'bills', label: 'Bills', count: () => activeRegularBills().length },
    { id: 'calendar', label: 'Calendar' },
  ]

  const handleTabKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    let nextIdx = index
    if (e.key === 'ArrowRight') nextIdx = (index + 1) % tabs.length
    else if (e.key === 'ArrowLeft') nextIdx = (index - 1 + tabs.length) % tabs.length
    else if (e.key === 'Home') nextIdx = 0
    else if (e.key === 'End') nextIdx = tabs.length - 1
    const next = tabs[nextIdx]!.id
    setBillTab(next)
    tabRefs[next]?.focus()
  }

  const lockedClusterObj = createMemo(() => {
    const id = lockedClusterId()
    if (!id) return null
    return orbitModel().clusters.find((c) => c.id === id) ?? null
  })

  const renderToolButtons = (variant: 'subscriptions' | 'overview') => (
    <Writable>
      <div
        class={variant === 'subscriptions' ? styles.subTools : styles.listTools}
        data-test-id={variant === 'subscriptions' ? 'subscription-tools' : undefined}
      >
        <button
          type="button"
          class={shell.ctrlBtn}
          data-test-id={
            variant === 'subscriptions' ? 'scan-subscriptions-btn' : 'overview-scan-btn'
          }
          onClick={() => setShowScan(true)}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.9"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 12l5-5" />
            <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
          </svg>
          Scan transactions
        </button>
        <button
          type="button"
          class={shell.ctrlBtn}
          data-test-id={variant === 'subscriptions' ? 'browse-catalog-btn' : 'overview-catalog-btn'}
          onClick={() => setShowCatalog(true)}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.9"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          Browse catalog
        </button>
      </div>
    </Writable>
  )

  const renderFilterChips = () => {
    const clusters = orbitModel().clusters
    const byCluster = clusterIdByItemId()
    const scopedActive = tabScopedItems().filter(isRecurringActive)

    return (
      <div class={styles.filterRow} role="group" aria-label="Filter items by category">
        <button
          type="button"
          class={styles.filterChip}
          classList={{ [styles.filterChipActive]: listFilter() === 'all' }}
          data-read-only-ok="true"
          data-test-id="list-filter-all"
          aria-pressed={listFilter() === 'all'}
          onClick={() => {
            handleSelectListFilter('all')
          }}
        >
          All active ({tabActiveCount()})
        </button>
        <For each={clusters}>
          {(cluster) => {
            const count = () =>
              scopedActive.filter((item) => byCluster.get(item.id) === cluster.id).length
            return (
              <Show when={count() > 0}>
                <button
                  type="button"
                  class={styles.filterChip}
                  classList={{ [styles.filterChipActive]: listFilter() === cluster.id }}
                  data-read-only-ok="true"
                  data-test-id={`list-filter-${cluster.id}`}
                  aria-pressed={listFilter() === cluster.id}
                  onClick={() => {
                    handleSelectListFilter(cluster.id)
                  }}
                >
                  {cluster.shortName} ({count()})
                </button>
              </Show>
            )
          }}
        </For>
        <Show when={tabPausedCount() > 0}>
          <button
            type="button"
            class={styles.filterChip}
            classList={{ [styles.filterChipActive]: listFilter() === 'paused' }}
            data-read-only-ok="true"
            data-test-id="list-filter-paused"
            aria-pressed={listFilter() === 'paused'}
            onClick={() => {
              handleSelectListFilter('paused')
            }}
          >
            Paused ({tabPausedCount()})
          </button>
        </Show>
      </div>
    )
  }

  const renderRows = () => (
    <Show
      when={visibleListItems().length > 0}
      fallback={<p class={shell.cardDesc}>No items match this filter.</p>}
    >
      <div class={styles.recurringList}>
        <For each={visibleListItems()}>
          {(item) => {
            const active = () => isRecurringActive(item)
            const kind = () => recurringKind(item)
            const isSoonest = () => orbitModel().soonestItem?.id === item.id
            const isYearly = () => item.frequency === 'yearly'
            const isHighlighted = () =>
              lockedClusterId() !== null && clusterIdByItemId().get(item.id) === lockedClusterId()
            const dueText = () => compactDueWords(item, today())
            const isPaying = () => markingPaid().has(item.id)

            return (
              <div
                class={styles.recurringRow}
                classList={{
                  [styles.recurringRowHighlighted]: isHighlighted(),
                  [styles.recurringRowPaused]: !active(),
                }}
                data-test-id="recurring-row"
                data-item-id={item.id}
                onClick={() => setDrawerItemId(item.id)}
              >
                <RecurringIconTile item={item} size="sm" paid={item.paid} />

                <div class={styles.rowCopy}>
                  <div class={styles.rowTitleLine}>
                    <button
                      type="button"
                      class={styles.rowOpenBtn}
                      data-read-only-ok="true"
                      data-test-id="recurring-row-name"
                      onClick={(e) => {
                        e.stopPropagation()
                        setDrawerItemId(item.id)
                      }}
                    >
                      {item.name}
                    </button>
                    <span class={styles.kindBadge}>
                      {kind() === 'bill'
                        ? item.autopay
                          ? 'Bill · Autopay'
                          : 'Regular bill'
                        : 'Subscription'}
                    </span>
                  </div>
                  <div class={styles.rowMeta}>
                    {recurringCategoryLabel(item)} · {dueDateLabel(nextDue(item), false)} ·{' '}
                    {frequencyLabel(item.frequency)}
                  </div>
                </div>

                <div class={styles.rowAmountCol}>
                  <span class={styles.rowAmount} data-test-id="recurring-row-amount">
                    {formatCurrency(item.amount, getLocalCurrency())}
                    <span class={styles.rowFreq}>/{frequencySuffix(item.frequency)}</span>
                  </span>
                  <span
                    class={styles.rowDue}
                    classList={{
                      [styles.rowDuePaid]: active() && item.paid,
                      [styles.rowDueSoon]: active() && !item.paid && isSoonest(),
                    }}
                  >
                    <Show when={isYearly()}>
                      {formatCurrency(itemMonthlyEquiv(item), getLocalCurrency())}/mo ·{' '}
                    </Show>
                    {dueText()}
                  </span>
                </div>

                <div
                  class={styles.rowActionCol}
                  onClick={(e) => {
                    e.stopPropagation()
                  }}
                >
                  <Show when={active()} fallback={<span class={styles.kindBadge}>Paused</span>}>
                    <Show when={!item.paid} fallback={<span class={styles.paidPill}>Paid</span>}>
                      <Writable>
                        <button
                          type="button"
                          class={styles.quickPayBtn}
                          data-test-id={`row-mark-paid-${item.id}`}
                          disabled={isPaying()}
                          onClick={() => void markPaid(item.id)}
                        >
                          {isPaying() ? 'Paying...' : 'Mark paid'}
                        </button>
                      </Writable>
                    </Show>
                  </Show>
                </div>

                <span class={styles.chev} aria-hidden="true">
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  >
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </span>
              </div>
            )
          }}
        </For>
      </div>
    </Show>
  )

  return (
    <div class={`${shell.page} ${styles.billsPage}`} data-test-id="page-bills">
      <header
        ref={headerRef}
        class={`${shell.pageHeader} ${styles.billsHeader}`}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
      >
        <div class={shell.titleWrap}>
          <h1 data-test-id="bills-header" data-tour="bills-header">
            Bills & Subscriptions
          </h1>
        </div>

        <div class={`${shell.tabPillsWrap} ${styles.billsTabWrap}`}>
          <div
            class={shell.tabPills}
            role="tablist"
            aria-label="Bills and subscriptions views"
            data-tour="bills-tabs"
          >
            <For each={tabs}>
              {(tab, index) => {
                const active = () => billTab() === tab.id
                return (
                  <button
                    ref={(el) => {
                      tabRefs[tab.id] = el
                    }}
                    id={`bills-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    data-read-only-ok="true"
                    class={`${shell.tabPill} ${styles.billsTabPill}`}
                    classList={{ [shell.tabPillActive]: active() }}
                    aria-selected={active()}
                    aria-controls="bills-tabpanel"
                    tabIndex={active() ? 0 : -1}
                    data-test-id={`bills-tab-${tab.id}`}
                    onClick={() => {
                      setBillTab(tab.id)
                      if (tab.id !== 'overview') {
                        setListFilter('all')
                        setLockedClusterId(null)
                      }
                    }}
                    on:keydown={(e) => {
                      handleTabKeyDown(e, index())
                    }}
                  >
                    {tab.label}
                    <Show when={tab.count && tab.count() > 0}>
                      <span class={styles.tabCount}>{tab.count!()}</span>
                    </Show>
                  </button>
                )
              }}
            </For>
          </div>
        </div>

        <div class={shell.headerRight}>
          <Show when={headerAddsShown()}>
            <Writable>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="add-bill-btn"
                data-tour="bills-add"
                onClick={() => {
                  openAddModal(billTab() === 'subscriptions' ? 'subscription' : 'bill')
                }}
              >
                {billTab() === 'subscriptions' ? 'Add Subscription' : 'Add Bill'}
              </button>
            </Writable>
          </Show>
          <GlobalHeaderActions page="bills" />
        </div>
      </header>

      <Show when={billsResource.error}>
        <div class={styles.errorBanner} role="alert" data-test-id="bills-load-error">
          <span>Couldn't load your bills and subscriptions. Try again.</span>
          <button
            type="button"
            class={shell.btnSecondary}
            data-read-only-ok="true"
            onClick={() => void refetchBills()}
          >
            Retry
          </button>
        </div>
      </Show>

      <div id="bills-tabpanel" role="tabpanel" aria-labelledby={`bills-tab-${billTab()}`}>
        <div class={`${shell.pageGrid} ${styles.billsSplitGrid}`}>
          {/* Unified 4-cell flat hairline KPI strip */}
          <section
            class={`${shell.kpiStrip} ${shell.cols4} ${shell.c12} ${styles.billsKpiStrip}`}
            aria-label="Bills and subscriptions summary"
            data-test-id="bills-kpi-strip"
          >
            <div class={`${shell.kpiCell} ${styles.billsKpiCell}`} data-test-id="kpi-monthly-pace">
              <span class={shell.kpiLabel}>Monthly pace</span>
              <span class={`${shell.kpiValue} ${styles.billsKpiValue}`}>
                {wholeMoney(orbitModel().totalMonthly)}
              </span>
              <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                {wholeMoney(orbitModel().totalYearly)}/yr · {activeItems().length} active
              </span>
            </div>

            <div class={`${shell.kpiCell} ${styles.billsKpiCell}`} data-test-id="kpi-remaining">
              <span class={shell.kpiLabel}>Remaining {currentMonthShort()}</span>
              <span class={`${shell.kpiValue} ${styles.billsKpiValue}`}>
                {wholeMoney(unpaidMonthSum())}
              </span>
              <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                {unpaidActive().length} unpaid · {paidActive().length} paid
              </span>
            </div>

            <div class={`${shell.kpiCell} ${styles.billsKpiCell}`} data-test-id="kpi-next-charge">
              <span class={shell.kpiLabel}>Next charge</span>
              <span class={`${shell.kpiValue} ${styles.billsKpiValue}`}>
                {orbitModel().soonestItem
                  ? formatCurrency(orbitModel().soonestItem!.amount, getLocalCurrency())
                  : 'All paid'}
              </span>
              <span
                class={`${shell.kpiSub} ${styles.kpiSubHide}`}
                classList={{ [styles.toneWarn]: orbitModel().soonestItem !== null }}
              >
                {orbitModel().soonestItem
                  ? `${orbitModel().soonestItem!.name} · ${compactDueWords(orbitModel().soonestItem!, today())}`
                  : 'Nothing due this month'}
              </span>
            </div>

            <div class={`${shell.kpiCell} ${styles.billsKpiCell}`} data-test-id="kpi-regular-bills">
              <span class={shell.kpiLabel}>Regular bills</span>
              <span class={`${shell.kpiValue} ${styles.billsKpiValue}`}>
                {wholeMoney(regularBillsMonthly())}
              </span>
              <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                {activeRegularBills().length} active · {regularBillsAutopay()} autopay
              </span>
            </div>
          </section>

          <Show
            when={!initialLoad()}
            fallback={
              <div class={`${shell.card} ${shell.c12}`} data-test-id="loading-state">
                <div class={styles.loadingBlock} />
              </div>
            }
          >
            <Show
              when={billTab() === 'calendar'}
              fallback={
                <Show
                  when={bills().length > 0}
                  fallback={
                    <section
                      class={`${shell.card} ${shell.c12} ${shell.emptyCard}`}
                      data-test-id="bills-empty"
                    >
                      <h2 class={shell.emptyTitle}>No bills or subscriptions yet</h2>
                      <p class={shell.emptyCopy}>
                        Track regular utility bills and recurring subscriptions in one place, or
                        scan recent transactions to pick them up automatically.
                      </p>
                      <Writable>
                        <div class={styles.emptyActions}>
                          <button
                            type="button"
                            class={shell.btnPrimary}
                            onClick={() => {
                              openAddModal('subscription')
                            }}
                          >
                            Add subscription
                          </button>
                          <button
                            type="button"
                            class={shell.ctrlBtn}
                            data-test-id="scan-subscriptions-btn"
                            onClick={() => setShowScan(true)}
                          >
                            Scan transactions
                          </button>
                          <button
                            type="button"
                            class={shell.ctrlBtn}
                            data-test-id="browse-catalog-btn"
                            onClick={() => setShowCatalog(true)}
                          >
                            Browse catalog
                          </button>
                        </div>
                      </Writable>
                    </section>
                  }
                >
                  <Show
                    when={billTab() === 'overview'}
                    fallback={
                      <>
                        {/* Subscription tools sit directly under tabs/KPIs on Subscriptions tab */}
                        <Show when={billTab() === 'subscriptions'}>
                          <div class={shell.c12}>{renderToolButtons('subscriptions')}</div>
                        </Show>

                        <Show
                          when={tabScopedItems().length > 0}
                          fallback={
                            <section
                              class={`${shell.card} ${shell.c12} ${shell.emptyCard}`}
                              data-test-id={
                                billTab() === 'subscriptions'
                                  ? 'subscriptions-empty'
                                  : 'regular-bills-empty'
                              }
                            >
                              <h2 class={shell.emptyTitle}>
                                {billTab() === 'subscriptions'
                                  ? 'No subscriptions yet'
                                  : 'No regular bills yet'}
                              </h2>
                              <p class={shell.emptyCopy}>
                                {billTab() === 'subscriptions'
                                  ? 'Add recurring services, scan your transactions, or pick from the catalog.'
                                  : 'Add rent, utilities, or other regular monthly bills to track their due dates.'}
                              </p>
                              <Writable>
                                <div class={styles.emptyActions}>
                                  <button
                                    type="button"
                                    class={shell.btnPrimary}
                                    onClick={() => {
                                      openAddModal(
                                        billTab() === 'subscriptions' ? 'subscription' : 'bill'
                                      )
                                    }}
                                  >
                                    {billTab() === 'subscriptions'
                                      ? 'Add subscription'
                                      : 'Add bill'}
                                  </button>
                                </div>
                              </Writable>
                            </section>
                          }
                        >
                          <section
                            class={`${shell.card} ${shell.c12}`}
                            data-test-id="bills-filtered-list"
                          >
                            <div class={shell.cardHead}>
                              <h2 class={shell.cardTitle}>
                                {billTab() === 'subscriptions' ? 'Subscriptions' : 'Regular bills'}
                              </h2>
                              <span class={styles.kpiHeaderNote}>
                                {visibleListItems().length}{' '}
                                {visibleListItems().length === 1 ? 'item' : 'items'}
                              </span>
                            </div>
                            <div class={styles.listToolbar}>{renderFilterChips()}</div>
                            {renderRows()}
                          </section>
                        </Show>
                      </>
                    }
                  >
                    {/* Overview tab: Left 2-Tier Recurring Orbit (c7) + Right Calendar (c5) */}
                    <section class={`${shell.card} ${shell.c7}`} data-test-id="bills-orbit-card">
                      <div class={shell.cardHead}>
                        <h2 class={shell.cardTitle}>Recurring orbit</h2>
                        <span class={styles.kpiHeaderNote}>
                          {lockedClusterObj()
                            ? `Locked: ${lockedClusterObj()!.shortName}`
                            : 'Hover or tap a cluster to expand'}
                        </span>
                      </div>
                      <p class={`${shell.cardDesc} ${styles.mobileHideDesc}`}>
                        Monthly pace at the core, grouped by spending cluster with live spoke
                        expansion.
                      </p>
                      <Show
                        when={orbitModel().clusters.length > 0}
                        fallback={
                          <p class={shell.cardDesc}>
                            All items are currently paused. Resume an item below to plot it on the
                            orbit.
                          </p>
                        }
                      >
                        <RecurringOrbit
                          model={orbitModel()}
                          lockedClusterId={lockedClusterId()}
                          onLockCluster={handleLockCluster}
                          onOpenItem={(id) => setDrawerItemId(id)}
                          onShowAllInList={() => {
                            scrollToList()
                          }}
                          today={today()}
                        />
                      </Show>
                    </section>

                    <RecurringCalendar
                      fullView={false}
                      bills={bills()}
                      soonestItemId={orbitModel().soonestItem?.id ?? null}
                      markingPaid={markingPaid}
                      onMarkPaid={markPaid}
                      onOpenItem={(id) => setDrawerItemId(id)}
                      monthlyPaceTotal={orbitModel().totalMonthly}
                    />

                    {/* Full-width unified Subscriptions & Bills list synced with Orbit */}
                    <section
                      ref={listSectionRef}
                      id="bills-unified-list"
                      class={`${shell.card} ${shell.c12}`}
                      data-test-id="bills-unified-list"
                    >
                      <div class={shell.cardHead}>
                        <h2 class={shell.cardTitle}>Subscriptions and bills</h2>
                        <span class={styles.kpiHeaderNote}>
                          {visibleListItems().length} shown · Select a row for details
                        </span>
                      </div>
                      <div class={styles.listToolbar}>
                        {renderFilterChips()}
                        {renderToolButtons('overview')}
                      </div>
                      {renderRows()}
                    </section>
                  </Show>
                </Show>
              }
            >
              {/* Full-width Calendar tab */}
              <RecurringCalendar
                fullView={true}
                bills={bills()}
                soonestItemId={orbitModel().soonestItem?.id ?? null}
                markingPaid={markingPaid}
                onMarkPaid={markPaid}
                onOpenItem={(id) => setDrawerItemId(id)}
                monthlyPaceTotal={orbitModel().totalMonthly}
              />
            </Show>
          </Show>
        </div>
      </div>

      {/* Item Detail Slide-Over / Bottom Sheet Drawer */}
      <Show when={selectedDrawerItem()} keyed>
        {(item) => (
          <RecurringDetailDrawer
            item={item}
            markingPaid={markingPaid}
            onClose={() => setDrawerItemId(null)}
            onMarkPaid={markPaid}
            onTogglePause={togglePause}
            onEdit={openEditModal}
            onDelete={deleteBill}
          />
        )}
      </Show>

      {/* Add / Edit Bill or Subscription Modal (exact field & validation parity via createBillForm) */}
      <Show when={showAddModal()}>
        <div
          class={shell.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeBillModal()
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: closeBillModal })
            }}
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bill-modal-heading"
            data-test-id="bill-modal"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={shell.modalHeader}>
              <h2 id="bill-modal-heading" class={shell.modalTitle} data-test-id="bill-modal-title">
                {editingBill() ? 'Edit' : 'Add'}{' '}
                {billForm.values.type === 'subscription' ? 'Subscription' : 'Bill'}
              </h2>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close bill dialog"
                onClick={closeBillModal}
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
            </div>
            <form class={shell.formGrid} {...billForm.attrs}>
              <FormNotice form={billForm} testId="bill-form-notice" />
              <Field
                form={billForm}
                name="name"
                label="Name"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={shell.textInput}
                    data-test-id="bill-form-name"
                    placeholder="e.g., Rent, Electricity, Spotify"
                    value={billForm.values.name}
                    onInput={(e) => billForm.set('name', e.currentTarget.value)}
                    required
                  />
                )}
              </Field>
              <div class={shell.formTwoCol}>
                <Field
                  form={billForm}
                  name="amount"
                  label="Amount"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="decimal"
                      class={shell.textInput}
                      data-test-id="bill-form-amount"
                      placeholder="50.00"
                      value={billForm.values.amount}
                      onInput={(e) => billForm.set('amount', e.currentTarget.value)}
                      required
                    />
                  )}
                </Field>
                <Field
                  form={billForm}
                  name="due_date"
                  label="Due Date"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="date"
                      class={shell.textInput}
                      data-test-id="bill-form-date"
                      value={billForm.values.due_date}
                      onInput={(e) => billForm.set('due_date', e.currentTarget.value)}
                      required
                    />
                  )}
                </Field>
              </div>
              <Field
                form={billForm}
                name="category_id"
                label="Category"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <>
                    <select
                      {...control}
                      class={`${shell.ctrlSelect} ${styles.formSelect}`}
                      data-test-id="bill-form-category"
                      value={billForm.values.category_id}
                      onInput={(e) => billForm.set('category_id', e.currentTarget.value)}
                    >
                      <option value="">No category</option>
                      <For each={categoryOptions()}>
                        {(cat) => (
                          <option
                            value={String(cat.id)}
                            selected={String(cat.id) === billForm.values.category_id}
                          >
                            {cat.name}
                          </option>
                        )}
                      </For>
                    </select>
                    <button type="button" class={shell.inlineLink} onClick={openCategoryModal}>
                      + Add category
                    </button>
                  </>
                )}
              </Field>
              <div class={shell.formTwoCol}>
                <Field
                  form={billForm}
                  name="frequency"
                  label="Frequency"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <select
                      {...control}
                      class={`${shell.ctrlSelect} ${styles.formSelect}`}
                      data-test-id="bill-form-frequency"
                      value={billForm.values.frequency}
                      onInput={(e) => billForm.set('frequency', e.currentTarget.value)}
                    >
                      <option value="monthly">Monthly</option>
                      <option value="weekly">Weekly</option>
                      <option value="biweekly">Biweekly</option>
                      <option value="yearly">Yearly</option>
                    </select>
                  )}
                </Field>
                <Field
                  form={billForm}
                  name="type"
                  label="Type"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <select
                      {...control}
                      class={`${shell.ctrlSelect} ${styles.formSelect}`}
                      data-test-id="bill-form-type"
                      value={billForm.values.type}
                      onInput={(e) => billForm.set('type', e.currentTarget.value as BillKind)}
                    >
                      <option value="bill">Regular Bill</option>
                      <option value="subscription">Subscription</option>
                    </select>
                  )}
                </Field>
              </div>
              <div class={styles.formGroup}>
                <ToggleField
                  title="Autopay"
                  description="Indicate that this charge is paid automatically."
                  checked={() => billForm.values.autopay}
                  onChange={(v) => billForm.set('autopay', v)}
                />
              </div>
              <div class={shell.modalFooter}>
                <button type="button" class={shell.btnSecondary} onClick={closeBillModal}>
                  Cancel
                </button>
                <SubmitButton
                  class={shell.btnPrimary}
                  data-test-id="bill-form-submit"
                  busy={billForm.submitting()}
                  busyLabel={editingBill() ? 'Saving...' : 'Adding...'}
                >
                  {editingBill() ? 'Update' : 'Add'}{' '}
                  {billForm.values.type === 'subscription' ? 'Subscription' : 'Bill'}
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      </Show>

      {/* Add Category Modal */}
      <Show when={showCategoryModal()}>
        <div
          class={shell.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCategoryModal(false)
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: () => setShowCategoryModal(false) })
            }}
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bill-category-modal-heading"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={shell.modalHeader}>
              <h2 id="bill-category-modal-heading" class={shell.modalTitle}>
                Add Category
              </h2>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close category dialog"
                onClick={() => setShowCategoryModal(false)}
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
            </div>
            <form class={shell.formGrid} {...categoryForm.attrs}>
              <FormNotice form={categoryForm} />
              <Field
                form={categoryForm}
                name="name"
                label="Category Name"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={shell.textInput}
                    placeholder="e.g., Utilities, Entertainment"
                    value={categoryForm.values.name}
                    onInput={(e) => categoryForm.set('name', e.currentTarget.value)}
                    required
                  />
                )}
              </Field>
              <Field
                form={categoryForm}
                name="type"
                label="Type"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <select
                    {...control}
                    class={`${shell.ctrlSelect} ${styles.formSelect}`}
                    value={categoryForm.values.type}
                    onInput={(e) =>
                      categoryForm.set('type', e.currentTarget.value as CategoryFormValues['type'])
                    }
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                  </select>
                )}
              </Field>
              <Field
                form={categoryForm}
                name="color"
                label="Color"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="color"
                    class={styles.colorInput}
                    value={categoryForm.values.color}
                    onInput={(e) => categoryForm.set('color', e.currentTarget.value)}
                  />
                )}
              </Field>
              <div class={shell.modalFooter}>
                <button
                  type="button"
                  class={shell.btnSecondary}
                  onClick={() => setShowCategoryModal(false)}
                >
                  Cancel
                </button>
                <SubmitButton
                  class={shell.btnPrimary}
                  busy={categoryForm.submitting()}
                  busyLabel="Adding..."
                >
                  Add Category
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      </Show>

      <Writable>
        <SubscriptionCatalogModal
          isOpen={showCatalog}
          onClose={() => setShowCatalog(false)}
          categories={categories}
        />
      </Writable>

      <Writable>
        <SubscriptionScanModal isOpen={showScan} onClose={() => setShowScan(false)} />
      </Writable>
    </div>
  )
}
