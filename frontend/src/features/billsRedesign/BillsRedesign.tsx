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
 * - With several profiles selected the list holds each one's bills: a row says whose it is
 *   (ProfileOwnerBadge), its actions follow that profile's share (rowIsReadOnly), and a change to
 *   it goes to that profile, never the active one (billForm.ts, billPayment.ts).
 */
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js'
import { WAITING_FOR_IMPORT } from '../../../../shared/billMissedCopy'
import { leftThisMonth } from '../../../../shared/billsDue'
import { DEFAULT_CATEGORY_COLOR } from '../../../../shared/categorySchema'
import { monthName } from '../../../../shared/dateFormat'
import { compareText } from '../../../../shared/i18n/format'
import { Figure, FigureLine, readState } from '../../components/Figure'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import OrbitalDivider from '../../components/OrbitalDivider'
import ProfileOwnerBadge, { spansProfiles } from '../../components/ProfileOwnerBadge'
import SubscriptionCatalogModal from '../../components/SubscriptionCatalogModal'
import { SubscriptionScanModal } from '../../components/SubscriptionScan'
import { Writable } from '../../components/WriteGate'
import { answered } from '../../core/answered'
import {
  apiDelete,
  apiHouseholdGet,
  apiPut,
  errorStatus,
  formatCurrency,
  getLocalCurrency,
  showToast,
} from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { takeHashFlag } from '../../core/hashRoute'
import { keyedRows } from '../../core/keyedRows'
import { describeFailure, failureFollowUp } from '../../core/loadFailure'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { signalPageReady } from '../../core/pageTransition'
import { gatedSource } from '../../core/pageVisibility'
import { activeIsReadOnly, rowIsReadOnly } from '../../core/profileAccess'
import { frequencyLabel, frequencySuffix } from '../../core/subscriptionMath'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { createViewChoice } from '../../core/viewChoice'
import { dialogOpen } from '../../utils/dialogFocus'
import { localToday } from '../../utils/period'
import { daysToDue, dueDateLabel, nextDue } from '../billDue'
import { createBillForm } from '../billForm'
import { markBillPaid } from '../billPayment'
import { createCategoryForm } from '../categoryForm'
import { missedStillAsks } from '../dashboardRedesign/activityStore'
import { LoanIcon } from '../loans/LoanIcon'
import { LOAN_BADGE, LOAN_PAYMENTS_HEADING } from '../loans/loanPaymentCopy'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import BillEditorDialog from './BillEditorDialog'
import { BILLS } from './bills.messages'
import styles from './BillsRedesign.module.css'
import {
  clusterRecurringItems,
  compactDueWords,
  isRecurringActive,
  itemMonthlyEquiv,
  recurringCategoryLabel,
  recurringKind,
} from './clusterRecurringItems'
import MarkPaidSheet from './MarkPaidSheet'
import MissedPaymentPrompt from './MissedPayment'
import PayeeWordsOff, { payeeWordsOff } from './PayeeWordsOff'
import PaymentsToCheck from './PaymentsToCheck'
import RecurringCalendar from './RecurringCalendar'
import RecurringDetailDrawer from './RecurringDetailDrawer'
import RecurringIconTile from './RecurringIconTile'
import RecurringOrbit, { wholeMoney } from './RecurringOrbit'
import type { Accessor } from 'solid-js'
import type { BillKind } from '../billForm'
import type { MarkPaidBody } from '../billPayment'
import type { RecurringCluster, RecurringRecord } from './clusterRecurringItems'

type BillsTab = 'overview' | 'subscriptions' | 'bills' | 'calendar'

interface ExpenseCategory {
  id: number
  name: string
  type: 'expense' | 'income'
  color: string
  icon?: string | null
  /** The profile that owns the category: a bill takes its own profile's only. */
  profile_id?: number | null
}

/** What the page opens with: the bills, and the categories their forms offer. */
interface BillsRead {
  bills: RecurringRecord[]
  categories: ExpenseCategory[]
}

/** How long the list waits for the card over it (Payments to check). */
const CHECKS_WAIT_MS = 1500

export default function BillsRedesign() {
  const state = useAppState()
  let headerRef: HTMLElement | undefined
  let listSectionRef: HTMLElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const tabRefs: Partial<Record<BillsTab, HTMLButtonElement>> = {}

  const [billTab, setBillTab] = createViewChoice<BillsTab>('bills.tab', 'overview')
  const [lockedClusterId, setLockedClusterId] = createSignal<string | null>(null)
  const [listFilter, setListFilter] = createSignal<string>('all')
  const [drawerItemId, setDrawerItemId] = createSignal<number | null>(null)

  const [showAddModal, setShowAddModal] = createSignal(false)
  const [showCatalog, setShowCatalog] = createSignal(false)
  const [showScan, setShowScan] = createSignal(false)
  const [showCategoryModal, setShowCategoryModal] = createSignal(false)
  const [editingBill, setEditingBill] = createSignal<RecurringRecord | null>(null)
  const [markingPaid, setMarkingPaid] = createSignal<Set<number>>(new Set())
  /** The bill the Mark paid sheet is open for. */
  const [payingId, setPayingId] = createSignal<number | null>(null)

  const [billsResource, { refetch: refetchBills, mutate: mutateBills }] = createResource(
    gatedSource('bills', () =>
      [state.profileVersion, entityVersion('categories'), entityVersion('bills')].join('|')
    ),
    async (): Promise<BillsRead> => {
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

  /** The last answer. When a later read fails, the bills stay, under what the page says about it. */
  const billsRead = createMemo<BillsRead | undefined>((last) => answered(billsResource) ?? last)
  const bills = () => billsRead()?.bills ?? []
  const categories = () => billsRead()?.categories ?? []
  /** Kept until a retry settles, so its button keeps the focus while the bars are back. */
  const loadFailure = () => (billsResource.error ? describeFailure(billsResource.error) : null)
  const figures = () =>
    readState({ answered: billsRead() !== undefined, failed: billsResource.state === 'errored' })

  // The list waits for the payments card over it, so no row moves under a finger. Not for long:
  // the first read of that card after an update weighs every charge against every bill.
  const [checksIn, setChecksIn] = createSignal(false)
  createEffect(() => {
    if (figures() !== 'ready' || checksIn()) return
    const late = setTimeout(() => setChecksIn(true), CHECKS_WAIT_MS)
    onCleanup(() => {
      clearTimeout(late)
    })
  })
  const listShown = () => figures() === 'ready' && checksIn()
  createEffect(() => {
    if (listShown() || figures() === 'failed') signalPageReady('bills')
  })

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
    if (rowIsReadOnly(item.profile_id)) return
    setDrawerItemId(null)
    setEditingBill(item)
    billForm.open({
      id: item.id,
      profile_id: item.profile_id,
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

  // A bill takes a category of its own profile only (both runtimes refuse another's at the field),
  // so an edit offers that profile's categories, and "+ Add category" adds one there. A new bill
  // goes to the active profile, and takes the active profile's.
  const editingProfile = () => editingBill()?.profile_id ?? activeProfileId()
  const categoryOptions = createMemo(() => {
    const profile = editingProfile()
    const list = categories().filter(
      (c) => c.profile_id === undefined || c.profile_id === null || c.profile_id === profile
    )
    const bill = editingBill()
    const id = bill?.category_id
    if (!id || list.some((c) => c.id === id)) return list
    return [...list, { id, name: bill?.category_name ?? "This bill's category" }]
  })

  const categoryForm = createCategoryForm({
    color: DEFAULT_CATEGORY_COLOR,
    onSaved: () => setShowCategoryModal(false),
    profileId: () => editingBill()?.profile_id,
  })

  const openCategoryModal = () => {
    if (editingBill() ? rowIsReadOnly(editingBill()?.profile_id) : activeIsReadOnly()) return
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
      if (painting()) setPainting(false)
      else if (lockedClusterId() !== null) {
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
    return monthName(monthNum || 1) || 'Month'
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

  // What is still to pay by the month's end: each date left at its full amount, an overdue one
  // included (shared/billsDue.ts). It was the monthly equivalent of every bill not paid up, so a
  // yearly bill due next month counted a twelfth, and one due this month counted a twelfth too.
  const remaining = createMemo(() => leftThisMonth(activeItems(), today()))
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

  // The wheel's colours. A circle takes the colour of its category, and a category belongs to a profile:
  // with several selected, the same name in each is painted in each the person may change.
  const [painting, setPainting] = createSignal(false)
  const paintedBy = (cluster: RecurringCluster) => {
    const named = new Set(cluster.folded ? [] : cluster.items.map((item) => item.category_id))
    return categories().filter((c) => named.has(c.id) && c.name.trim() === cluster.name)
  }
  const iconOf = (cluster: RecurringCluster) => paintedBy(cluster)[0]?.icon
  const mayPaint = (cluster: RecurringCluster) =>
    paintedBy(cluster).filter((c) => !rowIsReadOnly(c.profile_id ?? activeProfileId()))
  const notPainted = (cluster: RecurringCluster) => {
    if (cluster.folded) return BILLS.severalCategories
    if (paintedBy(cluster).length === 0) return BILLS.noCategory
    return mayPaint(cluster).length === 0 ? BILLS.notYours : null
  }
  const paintable = () => orbitModel().clusters.some((cluster) => notPainted(cluster) === null)
  const paint = async (cluster: RecurringCluster, picked: string | null) => {
    const color = picked ?? DEFAULT_CATEGORY_COLOR
    const taking = mayPaint(cluster)
    const ids = new Set(taking.map((c) => c.id))
    // On the wheel at once; the read that follows the save brings the same.
    mutateBills(
      (read) =>
        read && {
          bills: read.bills.map((bill) =>
            ids.has(bill.category_id ?? -1) ? { ...bill, category_color: color } : bill
          ),
          categories: read.categories.map((c) => (ids.has(c.id) ? { ...c, color } : c)),
        }
    )
    try {
      for (const c of taking)
        await apiPut(`/api/categories/${c.id}`, { color }, { profileId: c.profile_id })
    } catch (err) {
      showToast(plainMessage(err, "Couldn't save the color. Try again."), 'error')
      void refetchBills()
    }
  }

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
      return compareText(a.name, b.name)
    })
  })

  const selectedDrawerItem = createMemo(() => {
    const id = drawerItemId()
    if (id === null) return null
    return bills().find((b) => b.id === id) ?? null
  })

  // The drawer's item, kept for the moment between the row leaving the list and the drawer shutting.
  const drawerItem = createMemo<RecurringRecord | null>(
    (last) => selectedDrawerItem() ?? last,
    null
  )

  // With rows from more than one profile, each says whose it is.
  const multiProfile = createMemo(() => spansProfiles(bills()))

  // Mutations. Each goes to the profile that owns the bill, and only where that profile takes one.
  const billById = (id: number) => bills().find((b) => b.id === id)
  const payingBill = createMemo(() => {
    const id = payingId()
    return id === null ? null : (billById(id) ?? null)
  })

  /**
   * Mark paid asks how first (MarkPaidSheet.tsx): which charge paid it, or outside the app. A drawer
   * it was asked from stays open under the sheet, and shows the payment once it is made.
   */
  const markPaid = async (id: number) => {
    if (rowIsReadOnly(billById(id)?.profile_id)) return
    setPayingId(id)
  }

  const pay = async (id: number, body: MarkPaidBody) => {
    setPayingId(null)
    const bill = billById(id)
    if (rowIsReadOnly(bill?.profile_id)) return
    mutateBills((prev) =>
      prev
        ? { ...prev, bills: prev.bills.map((b) => (b.id === id ? { ...b, paid: true } : b)) }
        : prev
    )
    setMarkingPaid(new Set([...markingPaid(), id]))
    try {
      // The toast offers Undo (billPayment.ts); the list follows the undo through the bills version.
      await markBillPaid({ id, name: bill?.name ?? 'Bill', profile_id: bill?.profile_id }, body)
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
    const item = billById(id)
    if (!item || rowIsReadOnly(item.profile_id)) return
    const next = isRecurringActive(item) ? 0 : 1
    try {
      await apiPut(`/api/bills/${id}`, { is_active: next }, { profileId: item.profile_id })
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
    const item = billById(id)
    if (rowIsReadOnly(item?.profile_id)) return
    try {
      await apiDelete(`/api/bills/${id}`, { profileId: item?.profile_id })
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

  // Loan payments (bills that name a loan) go under their own heading, after the other rows.
  const isLoanPayment = (item: RecurringRecord) => (item.loan_id ?? null) !== null
  // A row stays while the list is read again, and with it the focus of whoever pressed something in it.
  const billKey = (item: RecurringRecord) => String(item.id)
  const otherRows = keyedRows(() => visibleListItems().filter((i) => !isLoanPayment(i)), billKey)
  const loanRows = keyedRows(() => visibleListItems().filter(isLoanPayment), billKey)

  const renderRows = () => (
    <Show
      when={visibleListItems().length > 0}
      fallback={<p class={shell.cardDesc}>No items match this filter.</p>}
    >
      <div class={styles.recurringList}>
        <For each={otherRows.keys()}>{(key) => renderRow(otherRows.row(key))}</For>
      </div>
      <Show when={loanRows.keys().length > 0}>
        <h3 class={styles.loanGroupHeading} data-test-id="bills-loan-payments">
          {LOAN_PAYMENTS_HEADING}
        </h3>
        <div class={styles.recurringList} data-test-id="bills-loan-payments-list">
          <For each={loanRows.keys()}>{(key) => renderRow(loanRows.row(key))}</For>
        </div>
      </Show>
    </Show>
  )

  // Focus stays with its bill. Mark paid leaves the page once the bill is paid, and the bill's row
  // moves down the list: either way the browser drops focus to the page. The bill's name takes it.
  const billNames = new Map<number, HTMLElement>()
  let focusedBill: number | null = null
  const billName = () => (focusedBill === null ? undefined : billNames.get(focusedBill))
  const openDrawer = (id: number) => {
    focusedBill = id
    setDrawerItemId(id)
  }
  const onFocusElsewhere = (e: FocusEvent) => {
    const at = e.target as Element
    if (!at.closest('[data-item-id], [role="dialog"], [role="alertdialog"]')) focusedBill = null
  }
  createEffect(
    on(
      () => [otherRows.keys(), loanRows.keys()],
      () => {
        queueMicrotask(() => {
          const active = document.activeElement
          if ((active === null || active === document.body) && !dialogOpen())
            billName()?.focus({ preventScroll: true })
        })
      },
      { defer: true }
    )
  )

  const renderRow = (item: Accessor<RecurringRecord>) => {
    const { id } = item()
    let name: HTMLButtonElement | undefined
    onCleanup(() => {
      if (billNames.get(id) === name) billNames.delete(id)
    })
    const active = () => isRecurringActive(item())
    const kind = () => recurringKind(item())
    const isSoonest = () => orbitModel().soonestItem?.id === item().id
    const isYearly = () => item().frequency === 'yearly'
    // While the import hasn't reached the bill's date, the row waits for it instead of calling
    // the bill overdue (shared/billMissed.ts).
    const waiting = () => active() && item().missed_payment?.state === 'waiting'
    const dueText = () => (waiting() ? WAITING_FOR_IMPORT : compactDueWords(item(), today()))
    const missedShown = () => missedStillAsks(item())
    const isPaying = () => markingPaid().has(item().id)

    return (
      <div
        class={styles.recurringRow}
        classList={{ [styles.recurringRowPaused]: !active() }}
        data-test-id="recurring-row"
        data-item-id={item().id}
        onFocusIn={() => {
          focusedBill = item().id
        }}
        onClick={() => {
          openDrawer(item().id)
        }}
      >
        <RecurringIconTile item={item()} size="sm" paid={item().paid} />

        <div class={styles.rowCopy}>
          <div class={styles.rowTitleLine}>
            <button
              type="button"
              ref={(el) => {
                name = el
                billNames.set(id, el)
              }}
              class={styles.rowOpenBtn}
              data-read-only-ok="true"
              data-test-id="recurring-row-name"
              onClick={(e) => {
                e.stopPropagation()
                openDrawer(item().id)
              }}
            >
              {item().name}
            </button>
            <Show
              when={isLoanPayment(item())}
              fallback={
                <span class={styles.kindBadge}>
                  {kind() === 'bill'
                    ? item().autopay
                      ? 'Bill · Autopay'
                      : 'Regular bill'
                    : 'Subscription'}
                </span>
              }
            >
              <span class={styles.loanBadge} data-test-id="recurring-row-loan-badge">
                <LoanIcon size={12} />
                {LOAN_BADGE}
              </span>
            </Show>
          </div>
          <div class={styles.rowMeta}>
            <Show when={multiProfile()}>
              <ProfileOwnerBadge profileId={item().profile_id} class={styles.rowOwner} />{' '}
            </Show>
            {recurringCategoryLabel(item())} · {dueDateLabel(nextDue(item()), false)} ·{' '}
            {frequencyLabel(item().frequency)}
          </div>
        </div>

        <div class={styles.rowAmountCol}>
          <span class={styles.rowAmount} data-test-id="recurring-row-amount">
            {formatCurrency(item().amount, getLocalCurrency())}
            <span class={styles.rowFreq}>/{frequencySuffix(item().frequency)}</span>
          </span>
          <span
            class={styles.rowDue}
            classList={{
              [styles.rowDuePaid]: active() && item().paid,
              [styles.rowDueSoon]: active() && !item().paid && isSoonest(),
            }}
            data-test-id="recurring-row-due"
          >
            <Show when={isYearly()}>
              {formatCurrency(itemMonthlyEquiv(item()), getLocalCurrency())}/mo ·{' '}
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
            {/* A paid row says so in its due words ("Paid", "Paid until 2 Jan"), once. */}
            <Show when={!item().paid}>
              <Writable profileId={item().profile_id}>
                <button
                  type="button"
                  class={styles.quickPayBtn}
                  data-test-id={`row-mark-paid-${item().id}`}
                  disabled={isPaying()}
                  onClick={() => void markPaid(item().id)}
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

        <Show when={missedShown()}>
          <MissedPaymentPrompt bill={item()} onChanged={() => void refetchBills()} />
        </Show>
        <Show when={payeeWordsOff(item())}>
          <PayeeWordsOff bill={item()} onChanged={() => void refetchBills()} />
        </Show>
      </div>
    )
  }

  return (
    <div class={shell.page} data-test-id="page-bills" onFocusIn={onFocusElsewhere}>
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
                    <Show when={tab.count && (figures() === 'waiting' || tab.count() > 0)}>
                      <span class={styles.tabCount}>
                        <Figure state={figures()} chars={1}>
                          {tab.count!()}
                        </Figure>
                      </span>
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

      <Show when={loadFailure()}>
        {(failure) => (
          <div class={styles.errorBanner} role="alert" data-test-id="bills-load-error">
            <span>Your bills and subscriptions didn't load. {failureFollowUp(failure())}</span>
            <Show when={failure().retry}>
              <button
                type="button"
                class={shell.btnSecondary}
                data-read-only-ok="true"
                onClick={() => void refetchBills()}
              >
                Try again
              </button>
            </Show>
          </div>
        )}
      </Show>

      <div id="bills-tabpanel" role="tabpanel" aria-labelledby={`bills-tab-${billTab()}`}>
        <div class={`${shell.pageGrid} ${styles.billsSplitGrid}`}>
          {/* Unified 4-cell flat hairline KPI strip */}
          <section
            class={`${shell.kpiStrip} ${shell.cols4} ${shell.c12} ${styles.billsKpiStrip}`}
            aria-label="Bills and subscriptions summary"
            aria-busy={figures() === 'waiting' ? 'true' : undefined}
            data-test-id="bills-kpi-strip"
          >
            <div class={`${shell.kpiCell} ${styles.billsKpiCell}`} data-test-id="kpi-monthly-pace">
              <span class={shell.kpiLabel}>Monthly pace</span>
              <span class={`${shell.kpiValue} ${styles.billsKpiValue}`}>
                <Figure state={figures()}>{wholeMoney(orbitModel().totalMonthly)}</Figure>
              </span>
              <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                <FigureLine state={figures()}>
                  {wholeMoney(orbitModel().totalYearly)}/yr · {activeItems().length} active
                </FigureLine>
              </span>
            </div>

            <div class={`${shell.kpiCell} ${styles.billsKpiCell}`} data-test-id="kpi-remaining">
              <span class={shell.kpiLabel}>Remaining {currentMonthShort()}</span>
              <span class={`${shell.kpiValue} ${styles.billsKpiValue}`}>
                <Figure state={figures()} chars={6}>
                  {formatCurrency(remaining().amount, getLocalCurrency())}
                </Figure>
              </span>
              <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                <FigureLine state={figures()}>
                  {remaining().payments} left · {remaining().paid} paid
                </FigureLine>
              </span>
            </div>

            <div class={`${shell.kpiCell} ${styles.billsKpiCell}`} data-test-id="kpi-next-charge">
              <span class={shell.kpiLabel}>Next charge</span>
              <span class={`${shell.kpiValue} ${styles.billsKpiValue}`}>
                <Figure state={figures()} chars={6}>
                  {orbitModel().soonestItem
                    ? formatCurrency(orbitModel().soonestItem!.amount, getLocalCurrency())
                    : 'All paid'}
                </Figure>
              </span>
              <span
                class={`${shell.kpiSub} ${styles.kpiSubHide}`}
                classList={{ [styles.toneWarn]: orbitModel().soonestItem !== null }}
              >
                <FigureLine state={figures()}>
                  {orbitModel().soonestItem
                    ? `${orbitModel().soonestItem!.name} · ${compactDueWords(orbitModel().soonestItem!, today())}`
                    : 'Nothing due this month'}
                </FigureLine>
              </span>
            </div>

            <div class={`${shell.kpiCell} ${styles.billsKpiCell}`} data-test-id="kpi-regular-bills">
              <span class={shell.kpiLabel}>Regular bills</span>
              <span class={`${shell.kpiValue} ${styles.billsKpiValue}`}>
                <Figure state={figures()}>{wholeMoney(regularBillsMonthly())}</Figure>
              </span>
              <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                <FigureLine state={figures()}>
                  {activeRegularBills().length} active · {regularBillsAutopay()} autopay
                </FigureLine>
              </span>
            </div>
          </section>

          <PaymentsToCheck onRead={() => setChecksIn(true)} />

          <Show
            when={listShown()}
            fallback={
              <Show when={figures() !== 'failed'}>
                <div
                  class={`${shell.card} ${shell.c12}`}
                  data-test-id="loading-state"
                  aria-busy="true"
                >
                  <div class={styles.loadingBlock} />
                </div>
              </Show>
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
                    <OrbitalDivider
                      label={BILLS.thisMonth}
                      class={shell.c12}
                      testId="bills-divider-month"
                    />
                    <section class={`${shell.card} ${shell.c7}`} data-test-id="bills-orbit-card">
                      <div class={shell.cardHead}>
                        <InfoTipRow>
                          <h2 class={shell.cardTitle}>Recurring orbit</h2>
                          <InfoTip
                            text={BILLS.wheel}
                            label="About Recurring orbit"
                            testId="bills-orbit-info"
                            overhang
                          />
                        </InfoTipRow>
                        <Show when={paintable()}>
                          <button
                            type="button"
                            class={styles.brushBtn}
                            classList={{ [styles.brushBtnOn]: painting() }}
                            aria-label={painting() ? BILLS.colorsDone : BILLS.categoryColors}
                            title={painting() ? BILLS.colorsDone : BILLS.categoryColors}
                            data-test-id="orbit-paint"
                            onClick={() => setPainting((on) => !on)}
                          >
                            <svg
                              width="22"
                              height="22"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              aria-hidden="true"
                            >
                              <path
                                d={
                                  painting()
                                    ? 'm5 12.5 4.5 4.5L19 7.5'
                                    : 'M12 4a8 8 0 1 0 0 16c1.5 0 2-1 1.6-2-.6-1.4.2-2.5 1.7-2.5H17a3.5 3.5 0 0 0 3.5-3.5C20.5 7.5 16.7 4 12 4ZM8 12.5h.01M9.8 8.3h.01M14.3 8.3h.01'
                                }
                              />
                            </svg>
                          </button>
                        </Show>
                      </div>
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
                          onOpenItem={openDrawer}
                          onShowAllInList={() => {
                            scrollToList()
                          }}
                          today={today()}
                          iconOf={iconOf}
                          painting={painting()}
                          notPainted={notPainted}
                          onPaint={(cluster, color) => void paint(cluster, color)}
                        />
                      </Show>
                    </section>

                    <RecurringCalendar
                      fullView={false}
                      bills={bills()}
                      soonestItemId={orbitModel().soonestItem?.id ?? null}
                      markingPaid={markingPaid}
                      onMarkPaid={markPaid}
                      onOpenItem={openDrawer}
                      monthlyPaceTotal={orbitModel().totalMonthly}
                    />

                    {/* Full-width unified Subscriptions & Bills list synced with Orbit */}
                    <OrbitalDivider
                      label={BILLS.everyPayment}
                      class={shell.c12}
                      testId="bills-divider-list"
                    />
                    <section
                      ref={listSectionRef}
                      id="bills-unified-list"
                      class={`${shell.card} ${shell.c12}`}
                      data-test-id="bills-unified-list"
                    >
                      <div class={shell.cardHead}>
                        <h2 class={shell.cardTitle}>Subscriptions and bills</h2>
                        <span class={styles.kpiHeaderNote}>{visibleListItems().length} shown</span>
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
                onOpenItem={openDrawer}
                monthlyPaceTotal={orbitModel().totalMonthly}
              />
            </Show>
          </Show>
        </div>
      </div>

      {/* Item Detail Slide-Over / Bottom Sheet Drawer */}
      {/* Keyed on the id, not the row: a list reload while it is open keeps the sheet as it is, and
          the free alternatives read in it. A tap on one of their links leaves the app, and coming
          back reads the list again. */}
      <Show when={selectedDrawerItem()?.id} keyed>
        {(_id) => (
          <RecurringDetailDrawer
            item={drawerItem()!}
            showOwner={multiProfile()}
            markingPaid={markingPaid}
            returnFocusTo={() => billName() ?? tabRefs[billTab()]}
            onClose={() => setDrawerItemId(null)}
            onMarkPaid={markPaid}
            onTogglePause={togglePause}
            onEdit={openEditModal}
            onDelete={deleteBill}
          />
        )}
      </Show>

      {/* Keyed on the id, not the row: a list reload while it is open keeps the sheet as it is. */}
      <Show when={payingId()} keyed>
        {(id) => (
          <MarkPaidSheet
            bill={{
              id,
              name: payingBill()?.name ?? 'Bill',
              amount: payingBill()?.amount ?? 0,
              profile_id: payingBill()?.profile_id,
            }}
            onClose={() => setPayingId(null)}
            onPay={(body) => void pay(id, body)}
            onGone={() => {
              setPayingId(null)
              showToast('That bill was already deleted.', 'info')
              void refetchBills()
            }}
          />
        )}
      </Show>

      <BillEditorDialog
        open={showAddModal()}
        form={billForm}
        editing={editingBill() !== null}
        billId={editingBill()?.id ?? null}
        profileId={editingBill()?.profile_id ?? null}
        showOwner={multiProfile()}
        categories={categoryOptions()}
        onClose={closeBillModal}
        categoryForm={categoryForm}
        categoryOpen={showCategoryModal()}
        onAddCategory={openCategoryModal}
        onCloseCategory={() => setShowCategoryModal(false)}
      />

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
