/**
 * Redesigned Transactions page (Wave-3a, behind core/redesignGate.ts in router.tsx).
 *
 * - Sticky top gradient header (useStickyHeader + stickyPeriodBar) with PageTitle, compact
 *   PeriodCtrl + PeriodOrbit dialog, roving-tabIndex type pills (with single warm amber touch on
 *   the uncategorized pill when > 0), desktop inline search, mobile 44px search & filter toggles,
 *   and headerAddsShown() fallback add button.
 * - Unified 4-cell flat hairline KPI strip (Income, Expenses, Net flow, Entries) with a flat 3px
 *   income/expense proportion bar (2x2 on mobile portrait, 4-across on desktop & mobile landscape).
 * - Desktop inline filter bar (data-test-id="filter-bar") with Category/Account/Tag selects,
 *   Reconciled toggle, Clear filters, and accent-outlined Auto-categorize button.
 * - Collapsible single-line RecurringStrip (remembers recurringListOpen) and flat hairline BulkBar.
 * - Mobile (<= 768px): zero-overflow date-grouped compact ~60px rows with sticky day headers.
 * - Desktop (> 768px): fixed-layout 6-column aligned ledger with date-group divider rows.
 * - Slide-over (desktop 420px) / keyboard-aware bottom sheet (mobile) TransactionDetailDrawer for
 *   Add, Edit, Duplicate, and Read-Only inspection.
 */
import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  on,
  onCleanup,
  onMount,
  Show,
  Switch,
  untrack,
} from 'solid-js'
import { formatDate, formatMoment } from '../../../../shared/dateFormat'
import { personNameKey } from '../../../../shared/peopleLedger'
import { parseTransactionFilterHash } from '../../../../shared/transactionFilterUrl'
import { isUncategorised } from '../../../../shared/uncategorised'
import AutoCategorizeModal from '../../components/AutoCategorizeModal'
import { getCategorySvg } from '../../components/CategoryIcon'
import { createForm } from '../../components/form'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import MultiSelectDropdown from '../../components/MultiSelectDropdown'
import PageTitle from '../../components/PageTitle'
import PeriodOrbit from '../../components/PeriodOrbit'
import ReconciliationModal from '../../components/ReconciliationModal'
import { showReadOnlyNotice, Writable } from '../../components/WriteGate'
import { knownAccountType } from '../../core/accountTypes'
import { api, apiPut, errorStatus, formatCurrency, getLocalCurrency, toast } from '../../core/api'
import { ApiError, plainMessage } from '../../core/apiError'
import { activeProfileId, householdProfileIds, profileReadScope } from '../../core/apiProfileScope'
import { bumpTagsVersion, useAppState } from '../../core/appStore'
import { CHECK_KEPT, withCheckChange } from '../../core/checkChange'
import { showConfirm } from '../../core/confirmStore'
import { isEstimatedBaseValue, originalAmountLabel, txBaseValue } from '../../core/currency'
import { asOneWrite, entityVersion } from '../../core/dataVersions'
import { isImported, transactionDeleteLine } from '../../core/deleteDisclosure'
import { handFocusTo } from '../../core/domFocus'
import { takeHashFlag } from '../../core/hashRoute'
import { headerAddsShown, openQuickEntry } from '../../core/orbitAdd'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive, usePageActive } from '../../core/pageVisibility'
import { setPeriod, usePeriod } from '../../core/periodStore'
import { activeIsReadOnly, readOnlyReason } from '../../core/profileAccess'
import { rowsOfProfile } from '../../core/quickEntryLists'
import { takeTransactionDraft, transactionDraftWaiting } from '../../core/transactionDraft'
import { listTransferReviews, unlinkTransfer } from '../../core/transferReviews'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { fromPill, toRange } from '../../utils/period'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import {
  blankTransaction,
  checkTransactionForm,
  draftValues,
  savedMessage,
  TRANSACTION_FORM_MESSAGES,
  transactionBody,
  transactionValues,
} from '../transactionForm'
import BulkBar from './BulkBar'
import RecurringStrip from './RecurringStrip'
import TransactionDetailDrawer from './TransactionDetailDrawer'
import TransactionFilterSheet from './TransactionFilterSheet'
import {
  accountFlowLabel,
  computePeriodMetrics,
  countSecondaryFilters,
  dayGroupNetLabel,
  filterTransactionsList,
  formatSignedMoney,
  groupTransactionsByDate,
} from './transactionGrouping'
import styles from './TransactionsRedesign.module.css'
import type { LoanRole } from '../../../../shared/peopleLedger'
import type { TransactionFilterParams } from '../../../../shared/transactionFilterUrl'
import type { MultiSelectOption } from '../../components/MultiSelectDropdown'
import type { Category, Receipt, Tag, Transaction } from '../../types/models'
import type { TransactionFormValues } from '../transactionForm'
import type { SortField, SortOrder, TypeFilter } from './transactionGrouping'

const ITEMS_PER_PAGE = 50
const SHORT_ACCOUNT_TYPES: Record<string, string> = {
  giro: 'Checking',
  savings: 'Savings',
  ib: 'Investment',
  cash: 'Cash',
  credit: 'Credit',
}
const CATEGORY_GROUP_ORDER: Record<string, number> = {
  Expense: 0,
  Income: 1,
  Transfer: 2,
}
const FOREIGN_ROW_HINT =
  'This transaction belongs to another profile. Switch to that profile to edit it.'

type PillId = TypeFilter | 'uncategorised'

function unsavedOnSwitch(editing: boolean, profileName: string | undefined): string {
  if (profileName === undefined) {
    return editing ? "Your changes to this entry weren't saved." : "Your new entry wasn't saved."
  }
  return editing
    ? `Your changes weren't saved. Switch back to ${profileName} to edit this entry.`
    : `Your new entry wasn't saved. Switch back to ${profileName} to add it.`
}

function uncategorisedNote(n: number): string {
  if (n === 0) return 'Every entry has a category.'
  if (n === 1) return 'Showing the entry without a category.'
  return `Showing the ${n} entries without a category.`
}

function useIsMobile(): () => boolean {
  const query = '(max-width: 768px)'
  const read = () =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false
  const [mobile, setMobile] = createSignal(read())
  onMount(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia(query)
    setMobile(mql.matches)
    const onChange = (e: MediaQueryListEvent) => setMobile(e.matches)
    mql.addEventListener('change', onChange)
    onCleanup(() => {
      mql.removeEventListener('change', onChange)
    })
  })
  return mobile
}

function TransactionsDidNotLoad(props: {
  onRetry: () => void
  focusTarget: () => HTMLElement | undefined
}) {
  let retry: HTMLButtonElement | undefined
  onCleanup(() => {
    handFocusTo(props.focusTarget(), retry)
  })
  return (
    <div class={styles.emptyCard} role="alert" data-test-id="transactions-load-failed">
      <p class={styles.emptyTitle}>Transactions did not load.</p>
      <p class={styles.emptyCopy}>Check your connection and try again.</p>
      <div class={styles.emptyActions}>
        <button
          ref={retry}
          type="button"
          class={shell.btnPrimary}
          onClick={() => {
            props.onRetry()
          }}
        >
          Try again
        </button>
      </div>
    </div>
  )
}

function TransferIcon(props: { size: number }) {
  return (
    <svg
      width={props.size}
      height={props.size}
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M7 10l-4 4 4 4M3 14h14M17 14l4-4-4-4M21 10H7" />
    </svg>
  )
}

export default function TransactionsRedesign() {
  const state = useAppState()
  const { period, step, helpers } = usePeriod()
  const isMobile = useIsMobile()

  let headerRef: HTMLElement | undefined
  let mobileSearchInputRef: HTMLInputElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const pillRefs: Partial<Record<PillId, HTMLButtonElement>> = {}

  const [orbitPickerOpen, setOrbitPickerOpen] = createSignal(false)
  const [periodWidenedFor, setPeriodWidenedFor] = createSignal<string | null>(null)
  const [traceBannerLabel, setTraceBannerLabel] = createSignal<string | null>(null)
  const [traceRangeOverride, setTraceRangeOverride] = createSignal<
    { from: string; to: string } | 'all' | null
  >(null)
  const [traceExcludeExcluded, setTraceExcludeExcluded] = createSignal(false)
  const [traceNetTransfers, setTraceNetTransfers] = createSignal(false)
  let pendingHashFilter: TransactionFilterParams | null = null

  const [uncategorisedOnly, setUncategorisedOnly] = createSignal(false)

  const periodRange = createMemo(() => {
    const override = traceRangeOverride()
    if (override === 'all') return null
    if (override) return override
    return period().preset === 'all' ? null : toRange(period())
  })

  createEffect(
    on(
      period,
      () => {
        setTraceRangeOverride(null)
        setCurrentPage(1)
      },
      { defer: true }
    )
  )

  const [transactions, setTransactions] = createSignal<Transaction[]>([])
  const [initialLoad, setInitialLoad] = createSignal(true)
  const [firstReadFailed, setFirstReadFailed] = createSignal(false)
  const [selectedTransactions, setSelectedTransactions] = createSignal<number[]>([])
  const [mobileSelectMode, setMobileSelectMode] = createSignal(false)
  const [mobileSearchOpen, setMobileSearchOpen] = createSignal(false)
  const [filterSheetOpen, setFilterSheetOpen] = createSignal(false)

  const [selectedReceipt, setSelectedReceipt] = createSignal<Receipt | null>(null)
  const [isReceiptModalOpen, setIsReceiptModalOpen] = createSignal(false)
  const [isAutoCategorizeModalOpen, setAutoCategorizeModalOpen] = createSignal(false)
  const [isReconciliationModalOpen, setReconciliationModalOpen] = createSignal(false)

  // Drawer state
  const [drawerMode, setDrawerMode] = createSignal<'add' | 'edit' | 'copy' | 'readonly' | null>(
    null
  )
  const [drawerTx, setDrawerTx] = createSignal<Transaction | null>(null)
  const [unlinking, setUnlinking] = createSignal(false)
  const [openReviewCount, setOpenReviewCount] = createSignal(0)
  const [drawerReconciled, setDrawerReconciled] = createSignal(false)
  let reconciledAtOpen = false
  const [selectedFile, setSelectedFile] = createSignal<File | null>(null)
  const [receiptPreviewUrl, setReceiptPreviewUrl] = createSignal<string | null>(null)
  const [existingReceipt, setExistingReceipt] = createSignal<Receipt | null>(null)
  const [formTags, setFormTags] = createSignal<Tag[]>([])
  let formTagIdsAtOpen: number[] = []
  const [showMoreFields, setShowMoreFields] = createSignal(false)

  useSheetViewport(() => isReceiptModalOpen())

  const [accounts, setAccounts] = createSignal<
    Array<{ id: number; name: string; type: string; profile_id: number }>
  >([])
  const [categories, setCategories] = createSignal<Category[]>([])
  const [categoriesAnsweredFor, setCategoriesAnsweredFor] = createSignal<string | null>(null)
  const [tags, setTags] = createSignal<
    Array<{ id: number; name: string; color: string; profile_id?: number }>
  >([])
  const [people, setPeople] = createSignal<Array<{ id: number; name: string }>>([])

  const [selectedCategories, setSelectedCategories] = createSignal<number[]>([])
  const [selectedTags, setSelectedTags] = createSignal<number[]>([])
  const [selectedAccountIds, setSelectedAccountIds] = createSignal<number[]>([])
  const [currentPage, setCurrentPage] = createSignal(1)
  const [sortField, setSortField] = createSignal<SortField>('date')
  const [sortOrder, setSortOrder] = createSignal<SortOrder>('desc')
  const [filterType, setFilterType] = createSignal<TypeFilter>('all')
  const [searchTerm, setSearchTerm] = createSignal('')
  const [showReconciled, setShowReconciled] = createSignal(true)

  const activeId = createMemo(
    on([() => state.profileVersion, () => state.currentProfile?.id], () => activeProfileId())
  )
  const scopeNow = createMemo(
    on([() => state.profileVersion, () => state.currentProfile?.id], () => profileReadScope())
  )
  const categoriesLoaded = createMemo(
    on(
      [() => state.profileVersion, () => state.currentProfile?.id, categoriesAnsweredFor],
      ([, , answeredFor]) => answeredFor !== null && answeredFor === profileReadScope()
    )
  )

  const [formProfileId, setFormProfileId] = createSignal<number>(activeId())
  const formCategories = createMemo(() => rowsOfProfile(categories(), formProfileId()))
  const formAccounts = createMemo(() => rowsOfProfile(accounts(), formProfileId()))
  const activeCategories = createMemo(() => rowsOfProfile(categories(), activeId()))
  const activeAccounts = createMemo(() => rowsOfProfile(accounts(), activeId()))

  const [accountsAnsweredFor, setAccountsAnsweredFor] = createSignal<string | null>(null)
  const [accountsFailedFor, setAccountsFailedFor] = createSignal<string | null>(null)
  const accountsAreIn = () => accountsAnsweredFor() === scopeNow()
  const accountsFailed = () => !accountsAreIn() && accountsFailedFor() === scopeNow()

  let openedRow: Transaction | null = null

  const revokePreviewUrl = () => {
    const url = receiptPreviewUrl()
    if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
    setReceiptPreviewUrl(null)
  }

  onCleanup(() => {
    revokePreviewUrl()
  })

  const lastAccountKey = () => `lastAccountId:${localStorage.getItem('currentProfileId') || '1'}`

  const defaultAccountId = (): number | null => {
    const accs = formAccounts()
    if (accs.length === 0) return null
    const stored = parseInt(localStorage.getItem(lastAccountKey()) || '', 10)
    if (Number.isFinite(stored) && accs.some((a) => a.id === stored)) return stored
    return accs[0]!.id
  }

  const closeDrawer = () => {
    setDrawerMode(null)
    setDrawerTx(null)
    setSelectedFile(null)
    setExistingReceipt(null)
    revokePreviewUrl()
  }

  const saveTransaction = async (values: TransactionFormValues): Promise<'saved' | 'cancelled'> => {
    const mode = drawerMode()
    const editingRow = mode === 'edit' ? drawerTx() : null
    const txId = editingRow ? editingRow.id : null
    const tagIds = formTags().map((t) => t.id)
    const tagIdsAtOpen = formTagIdsAtOpen
    const wantReconciled = drawerReconciled()
    const hadReconciled = reconciledAtOpen
    const file = selectedFile()
    const body = transactionBody(values)
    const chosenCat =
      values.type !== 'transfer' && values.category_id !== null
        ? formCategories().find((c) => c.id === values.category_id)
        : undefined
    const targetIsLoan = Boolean(chosenCat?.holds_loans)

    // Confirm when moving an existing loan row to an ordinary category (clears person + loan_role).
    if (editingRow) {
      const wasLoan =
        Boolean(editingRow.category_holds_loans) ||
        (editingRow.person_id !== null && editingRow.person_id !== undefined) ||
        (editingRow.loan_role !== null && editingRow.loan_role !== undefined) ||
        Boolean(
          editingRow.category_id !== null &&
          editingRow.category_id !== undefined &&
          categoryById().get(editingRow.category_id)?.holds_loans
        )
      if (wasLoan && !targetIsLoan) {
        const confirmed = await showConfirm(
          'Moving this row out of a loan category will clear its person and loan role, and it will count in totals again.',
          {
            title: 'Move out of loans?',
            confirmText: 'Move row',
          }
        )
        if (!confirmed) return 'cancelled'
      }
    }

    if (!targetIsLoan) {
      body.person_id = null
      body.loan_role = null
    }

    let tagsSaved: boolean
    try {
      tagsSaved = await asOneWrite(async () => {
        if (
          targetIsLoan &&
          (body.person_id === null || body.person_id === undefined) &&
          values.person_name.trim()
        ) {
          const typedName = values.person_name.trim()
          const match = people().find((p) => personNameKey(p.name) === personNameKey(typedName))
          if (match) {
            body.person_id = match.id
          } else {
            const createdPerson = await api.createPerson({ name: typedName })
            body.person_id = createdPerson.id
            setPeople((prev) =>
              prev.some((p) => p.id === createdPerson.id)
                ? prev
                : [...prev, { id: createdPerson.id, name: createdPerson.name }].sort((a, b) =>
                    a.name.localeCompare(b.name)
                  )
            )
          }
        }

        let savedId: number
        if (txId !== null) {
          savedId = txId
          const data = body as Parameters<typeof api.updateTransaction>[1]
          const done = await withCheckChange((confirmCheckChange) =>
            confirmCheckChange
              ? api.updateTransaction(savedId, data, { confirmCheckChange })
              : api.updateTransaction(savedId, data)
          )
          if (done.kept) throw new ApiError(409, CHECK_KEPT)
        } else {
          const created = await api.createTransaction(
            body as Parameters<typeof api.createTransaction>[0]
          )
          savedId =
            (created as { id?: number; transaction_id?: number }).id ??
            (created as { id?: number; transaction_id?: number }).transaction_id ??
            0
        }

        if (savedId && wantReconciled !== hadReconciled) {
          try {
            await api.toggleReconcile(savedId)
          } catch (recErr) {
            console.error('Failed to update reconciled state:', recErr)
          }
        }

        let tagsOk = true
        const tagsChanged =
          tagIds.length !== tagIdsAtOpen.length || tagIds.some((id) => !tagIdsAtOpen.includes(id))
        if (tagsChanged && savedId) {
          try {
            let setIds = tagIds
            if (txId === null) {
              const stored = await api.getTransactionTags(savedId)
              setIds = [...new Set([...tagIds, ...stored.map((t) => t.id)])]
            }
            await api.setTransactionTags(savedId, setIds)
          } catch (tagErr) {
            console.error('Failed to save tags:', tagErr)
            tagsOk = false
          }
        }

        if (file && savedId) {
          try {
            await api.uploadReceipt(savedId, file)
          } catch (receiptErr) {
            console.error('Failed to upload receipt:', receiptErr)
          }
        }
        return tagsOk
      })
    } catch (error) {
      if (errorStatus(error) === 409) await refreshTransactions()
      throw error
    }

    if (tagsSaved) toast(savedMessage(values.description, txId !== null), 'success')
    else toast('Transaction saved, but its tags could not be saved', 'warning')
    if (values.account_id !== null) {
      localStorage.setItem(lastAccountKey(), String(values.account_id))
    }
    return 'saved'
  }

  const txForm = createForm<TransactionFormValues, 'saved' | 'cancelled'>({
    initial: blankTransaction(null),
    check: (values) => checkTransactionForm(values, openedRow),
    send: (values) => saveTransaction(values),
    saved: (outcome) => {
      if (outcome !== 'cancelled') closeDrawer()
    },
    failure: TRANSACTION_FORM_MESSAGES.failure,
  })

  const filteredFormCategories = createMemo(() => {
    const t = txForm.values.type
    if (t === 'transfer') return []
    return formCategories().filter((c) => c.type === t)
  })

  const formFields = () => ({
    ...txForm.values,
    tags: formTags().map((t) => t.id),
    receipt: selectedFile() !== null,
    reconciled: drawerReconciled(),
  })
  let formAtOpen: ReturnType<typeof formFields> | null = null
  const formHasChanges = () =>
    formAtOpen !== null && JSON.stringify(untrack(formFields)) !== JSON.stringify(formAtOpen)

  createEffect(() => {
    if (drawerMode() === null) {
      openedRow = null
      untrack(() => {
        txForm.reset(blankTransaction(null))
      })
    }
  })

  let accountToPreselect = false
  createEffect(
    on(
      formAccounts,
      (accs) => {
        if (!accountToPreselect || drawerMode() === null || accs.length === 0) return
        accountToPreselect = false
        const account = defaultAccountId()
        txForm.set('account_id', account)
        if (formAtOpen !== null) formAtOpen = { ...formAtOpen, account_id: account }
      },
      { defer: true }
    )
  )

  createEffect(
    on(
      activeId,
      (active) => {
        if (drawerMode() === null || drawerMode() === 'readonly' || active === formProfileId()) {
          return
        }
        const lost = formHasChanges()
        const editing = drawerMode() === 'edit'
        const owner = state.profiles.find((p) => p.id === formProfileId())?.name
        closeDrawer()
        if (lost) toast(unsavedOnSwitch(editing, owner), 'warning')
      },
      { defer: true }
    )
  )

  const hasMoreData = (t: Transaction) =>
    Boolean(t.beneficiary || t.payor || (t.currency && t.currency !== getLocalCurrency()))

  const openAddDrawer = () => {
    if (activeIsReadOnly()) {
      showReadOnlyNotice()
      return
    }
    setFormProfileId(activeId())
    setDrawerTx(null)
    openedRow = null
    const account = defaultAccountId()
    txForm.reset(blankTransaction(account))
    accountToPreselect = account === null
    setFormTags([])
    formTagIdsAtOpen = []
    setDrawerReconciled(false)
    reconciledAtOpen = false
    setShowMoreFields(false)
    setSelectedFile(null)
    setExistingReceipt(null)
    revokePreviewUrl()
    formAtOpen = untrack(formFields)
    setDrawerMode('add')
  }

  const isForeignRow = (t: Transaction): boolean =>
    Boolean(readOnlyReason()) || t.profile_id !== activeId()

  const lockedHint = () => readOnlyReason() || FOREIGN_ROW_HINT

  const loadReceiptBlobUrl = async (receiptId: number): Promise<string> => {
    const blob = await api.getReceiptFile(receiptId)
    return URL.createObjectURL(blob)
  }

  const openInspectOrEditDrawer = (tx: Transaction) => {
    const readOnly = isForeignRow(tx)
    setFormProfileId(tx.profile_id ?? activeId())
    accountToPreselect = false
    setDrawerTx(tx)
    openedRow = tx
    txForm.reset(transactionValues(tx))
    setFormTags(tx.tags ?? [])
    formTagIdsAtOpen = (tx.tags ?? []).map((t) => t.id)
    const rec = Boolean(tx.reconciled)
    setDrawerReconciled(rec)
    reconciledAtOpen = rec
    setShowMoreFields(hasMoreData(tx))
    setSelectedFile(null)
    setExistingReceipt(null)
    revokePreviewUrl()
    formAtOpen = untrack(formFields)
    setDrawerMode(readOnly ? 'readonly' : 'edit')

    if (typeof tx.receipt_id === 'number') {
      const targetId = tx.id
      void (async () => {
        try {
          const receipt = (await api.getReceipt(tx.receipt_id!)) as Receipt
          const url = await loadReceiptBlobUrl(receipt.id)
          if (drawerTx()?.id !== targetId) {
            URL.revokeObjectURL(url)
            return
          }
          setExistingReceipt(receipt)
          setReceiptPreviewUrl(url)
        } catch (error) {
          console.error('Failed to load existing receipt:', error)
        }
      })()
    }
  }

  const openDuplicateDrawer = (tx: Transaction) => {
    if (activeIsReadOnly()) {
      showReadOnlyNotice()
      return
    }
    setFormProfileId(activeId())
    accountToPreselect = false
    setDrawerTx(null)
    openedRow = null
    txForm.reset({ ...transactionValues(tx), exchange_rate: '1' })
    setFormTags(tx.tags ?? [])
    formTagIdsAtOpen = []
    setDrawerReconciled(false)
    reconciledAtOpen = false
    setShowMoreFields(hasMoreData(tx))
    setSelectedFile(null)
    setExistingReceipt(null)
    revokePreviewUrl()
    formAtOpen = untrack(formFields)
    setDrawerMode('copy')
  }

  const pageShown = usePageActive('transactions')
  createEffect(() => {
    if (!transactionDraftWaiting() || !pageShown()) return
    const draft = takeTransactionDraft()
    if (!draft) return
    untrack(() => {
      openAddDrawer()
      const values = draftValues(draft, txForm.values, activeId())
      if (values.account_id !== null) accountToPreselect = false
      txForm.reset(values)
    })
  })

  // Data loading with newest-answer-wins guards
  let listAsked = 0
  let listShown = 0
  const refreshTransactions = async () => {
    const asked = ++listAsked
    try {
      const data = (await api.getTransactions()) as Transaction[] | { rows?: Transaction[] }
      if (asked < listShown) return
      listShown = asked
      const list = Array.isArray(data) ? data : (data?.rows ?? [])
      setTransactions(list)
      setFirstReadFailed(false)
    } catch (error) {
      console.error('Failed to reload transactions:', error)
      if (listShown === 0) setFirstReadFailed(true)
    } finally {
      setInitialLoad(false)
      signalPageReady('transactions')
    }
  }

  refetchOnActive(
    'transactions',
    () => [
      state.profileVersion,
      entityVersion('transactions'),
      entityVersion('categories'),
      entityVersion('receipts'),
      entityVersion('tags'),
    ],
    () => {
      void refreshTransactions()
    }
  )

  let categoriesAsked = 0
  let categoriesShown = 0
  let categoriesShownFor = ''
  let accountsAsked = 0
  let accountsShown = 0
  let accountsShownFor = ''
  let tagsAsked = 0
  let tagsShown = 0
  let tagsShownFor: number | null = null
  let categoryHashApplied = false
  let accountHashApplied = false
  let tagHashApplied = false

  const resolveCategoryFilter = (
    parsed: TransactionFilterParams,
    known: Category[]
  ): number[] | null => {
    if (parsed.categoryId !== undefined) {
      const hit = known.find((c) => c.id === parsed.categoryId)
      return hit ? [hit.id] : []
    }
    if (parsed.category) {
      const wanted = parsed.category.toLowerCase()
      const hit = known.find((c) => c.name.toLowerCase() === wanted)
      return hit ? [hit.id] : []
    }
    return null
  }

  const resolveAccountFilter = (
    parsed: TransactionFilterParams,
    known: Array<{ id: number }>
  ): number[] | null => {
    const wanted = parsed.accountIds ?? (parsed.accountId !== undefined ? [parsed.accountId] : [])
    if (wanted.length === 0) return null
    const knownIds = new Set(known.map((a) => a.id))
    return wanted.filter((id) => knownIds.has(id))
  }

  const resolveTagFilter = (
    parsed: TransactionFilterParams,
    known: Array<{ id: number; name?: string }>
  ): number[] | null => {
    const wanted = parsed.tagIds ?? (parsed.tag !== undefined ? [parsed.tag] : [])
    if (wanted.length === 0) return null
    const knownIds = new Set(known.map((t) => t.id))
    return wanted.filter((id) => knownIds.has(id))
  }

  const applyCategoryFromHash = (known: Category[]) => {
    const parsed = pendingHashFilter ?? parseTransactionFilterHash(window.location.hash)
    if (!parsed) return
    const ids = resolveCategoryFilter(parsed, known)
    if (ids && ids.length > 0) setSelectedCategories(ids)
  }

  const applyAccountFromHash = (known: Array<{ id: number }>) => {
    const parsed = pendingHashFilter ?? parseTransactionFilterHash(window.location.hash)
    if (!parsed) return
    const ids = resolveAccountFilter(parsed, known)
    if (ids && ids.length > 0) setSelectedAccountIds(ids)
  }

  const applyTagFromHash = (known?: Array<{ id: number; name?: string }>) => {
    const parsed = pendingHashFilter ?? parseTransactionFilterHash(window.location.hash)
    if (!parsed) return
    const ids = resolveTagFilter(parsed, known ?? tags())
    if (!ids || ids.length === 0) return
    setSelectedTags(ids)
    if (parsed.period === 'all' && !parsed.trace) {
      setPeriod(fromPill('all'))
      setPeriodWidenedFor((known ?? tags()).find((t) => t.id === ids[0])?.name ?? 'this tag')
    }
  }

  const loadCategories = async () => {
    const asked = ++categoriesAsked
    const scope = profileReadScope()
    try {
      const cats = await api.getCategories()
      if (!Array.isArray(cats)) throw new TypeError('The category list is not a list')
      if (asked < categoriesShown) return
      categoriesShown = asked
      categoriesShownFor = scope
      setCategories(cats as Category[])
      setCategoriesAnsweredFor(scope)
      if (!categoryHashApplied) {
        categoryHashApplied = true
        applyCategoryFromHash(cats as Category[])
      }
    } catch {
      if (asked < categoriesShown || categoriesShownFor === scope) return
      categoriesShown = asked
      categoriesShownFor = scope
      setCategories([])
      setCategoriesAnsweredFor(null)
    }
  }

  const loadAccounts = async () => {
    const asked = ++accountsAsked
    const scope = profileReadScope()
    setAccountsFailedFor(null)
    try {
      const acctData = await api.getAccounts()
      if (!Array.isArray(acctData)) throw new TypeError('The account list is not a list')
      if (asked < accountsShown) return
      accountsShown = asked
      accountsShownFor = scope
      setAccounts(acctData as Array<{ id: number; name: string; type: string; profile_id: number }>)
      setAccountsAnsweredFor(scope)
      if (!accountHashApplied) {
        accountHashApplied = true
        applyAccountFromHash(acctData as Array<{ id: number }>)
      }
    } catch {
      if (asked === accountsAsked) setAccountsFailedFor(scope)
      if (asked < accountsShown || accountsShownFor === scope) return
      accountsShown = asked
      accountsShownFor = scope
      setAccounts([])
    }
  }

  const loadTags = async (): Promise<Array<{ id: number; name: string; color: string }>> => {
    const asked = ++tagsAsked
    const askedAs = activeProfileId()
    try {
      const tagData = await api.getTags()
      if (!Array.isArray(tagData)) throw new TypeError('The tag list is not a list')
      if (asked < tagsShown) return tags()
      tagsShown = asked
      tagsShownFor = askedAs
      const list = (
        tagData as Array<{ id: number; name: string; color: string; profile_id?: number }>
      ).map((tag) => (tag.profile_id === undefined ? { ...tag, profile_id: askedAs } : tag))
      setTags(list)
      return list
    } catch {
      if (asked < tagsShown || tagsShownFor === askedAs) return tags()
      tagsShown = asked
      tagsShownFor = askedAs
      setTags([])
      return []
    }
  }

  let openReviewsAsked = 0
  let openReviewsShownFor: number | null = null
  refetchOnActive(
    'transactions',
    () => [state.profileVersion, entityVersion('transfer-reviews'), entityVersion('transactions')],
    () => {
      const asked = ++openReviewsAsked
      const profileVer = state.profileVersion
      void listTransferReviews()
        .then((res) => {
          if (asked !== openReviewsAsked || profileVer !== state.profileVersion) return
          openReviewsShownFor = profileVer
          setOpenReviewCount(res.items.length)
        })
        .catch(() => {
          if (asked !== openReviewsAsked) return
          if (openReviewsShownFor !== profileVer) setOpenReviewCount(0)
        })
    }
  )

  const loadPeople = async () => {
    try {
      const summary = await api.getPeople()
      setPeople(
        (summary.people ?? [])
          .map((p) => ({ id: p.id, name: p.name }))
          .sort((a, b) => a.name.localeCompare(b.name))
      )
    } catch {
      setPeople([])
    }
  }

  refetchOnActive(
    'transactions',
    () => [state.profileVersion, entityVersion('people')],
    () => {
      void loadPeople()
    }
  )
  refetchOnActive(
    'transactions',
    () => [state.profileVersion, entityVersion('categories')],
    () => {
      void loadCategories()
    }
  )
  refetchOnActive(
    'transactions',
    () => [state.profileVersion, entityVersion('accounts')],
    () => {
      void loadAccounts()
    }
  )
  refetchOnActive(
    'transactions',
    () => [state.profileVersion, state.tagsVersion, entityVersion('tags')],
    () => {
      void (async () => {
        const list = await loadTags()
        if (!tagHashApplied) {
          tagHashApplied = true
          applyTagFromHash(list)
        }
      })()
    }
  )

  const applyStandardHashFilters = () => {
    const parsed = parseTransactionFilterHash(window.location.hash)
    if (!parsed) return
    pendingHashFilter = parsed

    const isTrace = Boolean(parsed.trace)

    batch(() => {
      if (isTrace) {
        setSearchTerm('')
        setShowReconciled(true)
        setPeriodWidenedFor(null)
        setFilterType(parsed.type ?? 'all')
        setUncategorisedOnly(Boolean(parsed.uncategorised))
        setTraceExcludeExcluded(Boolean(parsed.excludeExcluded))
        setTraceNetTransfers(Boolean(parsed.netTransfers))
        setTraceBannerLabel(parsed.trace ?? null)
        setCurrentPage(1)

        if (parsed.categoryId === undefined && !parsed.category) {
          setSelectedCategories([])
        } else if (categories().length > 0) {
          setSelectedCategories(resolveCategoryFilter(parsed, categories()) ?? [])
        }

        if (!parsed.accountIds?.length && parsed.accountId === undefined) {
          setSelectedAccountIds([])
        } else if (accounts().length > 0) {
          setSelectedAccountIds(resolveAccountFilter(parsed, accounts()) ?? [])
        }

        if (!parsed.tagIds?.length && parsed.tag === undefined) {
          setSelectedTags([])
        } else if (tags().length > 0) {
          setSelectedTags(resolveTagFilter(parsed, tags()) ?? [])
        }

        if (parsed.period === 'all') {
          setTraceRangeOverride('all')
        } else if (parsed.from && parsed.to) {
          setTraceRangeOverride({ from: parsed.from, to: parsed.to })
        } else {
          setTraceRangeOverride(null)
        }
      } else {
        setTraceRangeOverride(null)
        setTraceExcludeExcluded(false)
        setTraceNetTransfers(false)
        setTraceBannerLabel(null)
        if (parsed.search) {
          setSearchTerm(parsed.search)
          setCurrentPage(1)
        }
        if (parsed.type) setFilterType(parsed.type)
        if (categories().length > 0) {
          const catIds = resolveCategoryFilter(parsed, categories())
          if (catIds && catIds.length > 0) setSelectedCategories(catIds)
        }
        if (accounts().length > 0) {
          const accIds = resolveAccountFilter(parsed, accounts())
          if (accIds && accIds.length > 0) setSelectedAccountIds(accIds)
        }
        if (tags().length > 0) {
          const tagIds = resolveTagFilter(parsed, tags())
          if (tagIds && tagIds.length > 0) {
            setSelectedTags(tagIds)
            if (parsed.period === 'all') {
              setPeriodWidenedFor(tags().find((t) => t.id === tagIds[0])?.name ?? 'this tag')
            }
          }
        }
        if (parsed.period === 'all') {
          setPeriod(fromPill('all'))
        } else if (parsed.from && parsed.to) {
          setPeriod({
            mode: 'range',
            year: Number(parsed.from.slice(0, 4)),
            from: parsed.from,
            to: parsed.to,
            preset: 'custom',
          })
        }
      }
    })
  }

  const showUncategorisedFromLink = () => {
    if (!takeHashFlag('transactions', 'uncategorised')) return
    batch(() => {
      setFilterType('all')
      setSearchTerm('')
      setSelectedCategories([])
      setSelectedAccountIds([])
      setSelectedTags([])
      setShowReconciled(true)
      setUncategorisedOnly(true)
      setPeriod(fromPill('all'))
      setCurrentPage(1)
    })
  }

  onMount(() => {
    applyStandardHashFilters()
    showUncategorisedFromLink()
    const onHash = () => {
      applyStandardHashFilters()
      showUncategorisedFromLink()
    }
    window.addEventListener('hashchange', onHash)
    onCleanup(() => {
      window.removeEventListener('hashchange', onHash)
    })
  })

  // Keep selected transaction IDs a subset of held transactions
  createEffect(() => {
    const present = new Set(transactions().map((t) => t.id))
    setSelectedTransactions((prev) =>
      prev.every((id) => present.has(id)) ? prev : prev.filter((id) => present.has(id))
    )
  })

  const ownTags = createMemo(() => {
    const active = activeId()
    return tags().filter((tag) => tag.profile_id === active)
  })

  const categoryFilterOptions = createMemo<MultiSelectOption[]>(() =>
    categories()
      .map((cat) => ({
        id: cat.id,
        label: cat.name,
        color: cat.color || 'var(--primary)',
        icon: cat.icon ?? null,
        group: cat.type === 'income' ? 'Income' : cat.type === 'transfer' ? 'Transfer' : 'Expense',
      }))
      .sort((a, b) => {
        const gDiff = (CATEGORY_GROUP_ORDER[a.group] ?? 99) - (CATEGORY_GROUP_ORDER[b.group] ?? 99)
        if (gDiff !== 0) return gDiff
        return a.label.localeCompare(b.label)
      })
  )

  const accountFilterOptions = createMemo<MultiSelectOption[]>(() =>
    accounts().map((acc) => {
      const known = knownAccountType(acc.type)
      return {
        id: acc.id,
        label: acc.name,
        meta: known ? SHORT_ACCOUNT_TYPES[known] : undefined,
      }
    })
  )

  const tagFilterOptions = createMemo<MultiSelectOption[]>(() =>
    ownTags().map((tag) => ({
      id: tag.id,
      label: tag.name,
      color: tag.color || 'var(--primary)',
    }))
  )

  const accountsById = createMemo(() => {
    const map = new Map<number, string>()
    for (const acc of accounts()) map.set(acc.id, acc.name)
    return map
  })

  const categoryById = createMemo(() => {
    const map = new Map<number, Category>()
    for (const cat of categories()) map.set(cat.id, cat)
    return map
  })

  const ownCategoryIds = createMemo((): Set<number> | null => {
    if (!categoriesLoaded()) return null
    const active = activeId()
    return new Set(
      categories()
        .filter(
          (c) => c.profile_id === undefined || c.profile_id === null || c.profile_id === active
        )
        .map((c) => c.id)
    )
  })

  const isUncategorisedEntry = (tx: Transaction): boolean => {
    if (tx.profile_id !== activeId()) return false
    const own = ownCategoryIds()
    return isUncategorised(tx, (id) => own === null || own.has(id))
  }

  const uncategorizedTransactions = createMemo(() =>
    transactions().filter((tx) => isUncategorisedEntry(tx))
  )

  const uncategorizedInPeriodCount = createMemo(() => {
    const pr = periodRange()
    return uncategorizedTransactions().filter(
      (tx) => !pr || (tx.date >= pr.from && tx.date <= pr.to)
    ).length
  })

  const filteredTransactions = createMemo(() =>
    filterTransactionsList({
      transactions: transactions(),
      categories: categories(),
      accountsById: accountsById(),
      filterType: filterType(),
      uncategorisedOnly: uncategorisedOnly(),
      isUncategorised: isUncategorisedEntry,
      periodRange: periodRange(),
      searchTerm: searchTerm(),
      selectedCategories: selectedCategories(),
      selectedAccountIds: selectedAccountIds(),
      selectedTags: selectedTags(),
      showReconciled: showReconciled(),
      traceExcludeExcluded: traceExcludeExcluded(),
      traceNetTransfers: traceNetTransfers(),
      householdProfileIds: householdProfileIds(),
      sortField: sortField(),
      sortOrder: sortOrder(),
    })
  )

  const metrics = createMemo(() => computePeriodMetrics(filteredTransactions()))

  const totalPages = createMemo(() =>
    Math.max(1, Math.ceil(filteredTransactions().length / ITEMS_PER_PAGE))
  )

  createEffect(() => {
    const max = totalPages()
    if (currentPage() > max) setCurrentPage(max)
  })

  const paginatedTransactions = createMemo(() => {
    const start = (currentPage() - 1) * ITEMS_PER_PAGE
    return filteredTransactions().slice(start, start + ITEMS_PER_PAGE)
  })

  const dateGroups = createMemo(() => groupTransactionsByDate(paginatedTransactions()))

  const selectableOnPage = createMemo(() => paginatedTransactions().filter((t) => !isForeignRow(t)))

  const allOnPageSelected = createMemo(() => {
    const selectable = selectableOnPage()
    if (selectable.length === 0) return false
    const selectedSet = new Set(selectedTransactions())
    return selectable.every((t) => selectedSet.has(t.id))
  })

  const secondaryFilterCount = createMemo(() =>
    countSecondaryFilters({
      selectedCategories: selectedCategories(),
      selectedAccountIds: selectedAccountIds(),
      selectedTags: selectedTags(),
      showReconciled: showReconciled(),
    })
  )

  const hasAnyActiveFilter = createMemo(
    () =>
      filterType() !== 'all' ||
      uncategorisedOnly() ||
      searchTerm().trim().length > 0 ||
      secondaryFilterCount() > 0 ||
      traceBannerLabel() !== null
  )

  const reconciledCount = createMemo(() => transactions().filter((t) => t.reconciled).length)

  const periodLabel = createMemo(() => helpers.label(period()))
  const localCurrency = () => getLocalCurrency()

  // Type pills (roving tabIndex)
  const activePillId = createMemo<PillId>(() =>
    uncategorisedOnly() ? 'uncategorised' : filterType()
  )

  const visiblePills = createMemo<Array<{ id: PillId; label: string; warm?: boolean }>>(() => {
    const base: Array<{ id: PillId; label: string; warm?: boolean }> = [
      { id: 'all', label: 'All' },
      { id: 'expense', label: 'Expenses' },
      { id: 'income', label: 'Income' },
      { id: 'transfer', label: 'Transfers' },
    ]
    const uncat = uncategorizedInPeriodCount()
    if (uncat > 0) {
      base.push({ id: 'uncategorised', label: `${uncat} uncategorized`, warm: true })
    }
    return base
  })

  const selectPill = (id: PillId) => {
    batch(() => {
      if (id === 'uncategorised') {
        setFilterType('all')
        setUncategorisedOnly(true)
      } else {
        setUncategorisedOnly(false)
        setFilterType(id)
      }
      setCurrentPage(1)
    })
  }

  const handlePillKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    const list = visiblePills()
    if (list.length === 0) return
    e.preventDefault()
    e.stopPropagation()
    let next = index
    if (e.key === 'ArrowRight') next = (index + 1) % list.length
    else if (e.key === 'ArrowLeft') next = (index - 1 + list.length) % list.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = list.length - 1
    const nextId = list[next]!.id
    selectPill(nextId)
    pillRefs[nextId]?.focus()
  }

  // Clear filters
  const clearAllFilters = () => {
    pendingHashFilter = null
    batch(() => {
      setFilterType('all')
      setSelectedCategories([])
      setSelectedAccountIds([])
      setSelectedTags([])
      setUncategorisedOnly(false)
      setShowReconciled(true)
      setSearchTerm('')
      setTraceRangeOverride(null)
      setTraceExcludeExcluded(false)
      setTraceNetTransfers(false)
      setTraceBannerLabel(null)
      setPeriodWidenedFor(null)
      setCurrentPage(1)
    })
    if (window.location.hash.includes('?')) {
      history.replaceState(history.state, '', '#transactions')
    }
  }

  // Sorting
  const handleSort = (field: SortField) => {
    if (sortField() === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortOrder(field === 'date' || field === 'amount' ? 'desc' : 'asc')
    }
    setCurrentPage(1)
  }

  // Selection toggles
  const toggleRowSelection = (id: number) => {
    setSelectedTransactions((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const toggleAllOnPage = (checked: boolean) => {
    const pageIds = selectableOnPage().map((t) => t.id)
    if (checked) {
      setSelectedTransactions((prev) => [...new Set([...prev, ...pageIds])])
    } else {
      const drop = new Set(pageIds)
      setSelectedTransactions((prev) => prev.filter((id) => !drop.has(id)))
    }
  }

  // CRUD handlers
  const handleDeleteFromDrawer = async (tx: Transaction) => {
    try {
      const done = await withCheckChange((confirmCheckChange) =>
        confirmCheckChange
          ? api.deleteTransaction(tx.id, { confirmCheckChange })
          : api.deleteTransaction(tx.id)
      )
      if (done.kept) return
    } catch (error) {
      if (errorStatus(error) !== 404) {
        await refreshTransactions()
        toast(plainMessage(error, "Couldn't delete that transaction."), 'error')
        return
      }
    }
    setTransactions((prev) => prev.filter((t) => t.id !== tx.id))
    closeDrawer()
    toast(`Deleted "${tx.description}".`, 'success')
  }

  const handleUnlinkFromDrawer = async (tx: Transaction) => {
    if (unlinking()) return
    setUnlinking(true)
    try {
      const preview = await unlinkTransfer(tx.id, true)
      const describeRow = (row: {
        type: string
        description: string
        date: string
        account_id: number | null
        transfer_account_id: number | null
      }): string => {
        const from = row.account_id ? accountsById().get(row.account_id) : undefined
        const to = row.transfer_account_id ? accountsById().get(row.transfer_account_id) : undefined
        const acct =
          row.type === 'transfer' && from && to ? `${from} to ${to}` : (from ?? to ?? 'No account')
        return `${row.description || 'Untitled entry'} (${acct}, ${formatDate(row.date)})`
      }
      const confirmed = await showConfirm(
        [
          'This splits the linked transfer back into two separate rows and keeps them apart on future imports.',
          `First row: ${describeRow(preview.kept)}`,
          `Second row: ${describeRow(preview.rebuilt)}`,
        ],
        {
          title: 'Unlink this transfer?',
          confirmText: 'Unlink',
        }
      )
      if (!confirmed) return
      const before = listAsked
      await unlinkTransfer(tx.id, false)
      toast('Transfer unlinked into two rows.', 'success')
      closeDrawer()
      if (listAsked === before) await refreshTransactions()
    } catch (error) {
      const status = errorStatus(error)
      toast(plainMessage(error, "Couldn't unlink this transfer. Try again."), 'error')
      await refreshTransactions()
      if (status === 404 || status === 409) {
        const updated = transactions().find((t) => t.id === tx.id)
        if (!updated || (updated.source_count ?? 0) < 2) {
          closeDrawer()
        } else {
          setDrawerTx(updated)
        }
      }
    } finally {
      setUnlinking(false)
    }
  }

  const handleBulkDelete = async () => {
    const ids = selectedTransactions()
    if (ids.length === 0) return
    const noun = `transaction${ids.length !== 1 ? 's' : ''}`
    const chosen = new Set(ids)
    const imported = transactions().filter((t) => chosen.has(t.id) && isImported(t)).length
    await showConfirm(transactionDeleteLine(ids.length, imported), {
      title: `Delete ${ids.length} selected ${noun}?`,
      danger: true,
      confirmText: 'Delete',
      onConfirm: async (report) => {
        report({ label: `Deleting ${ids.length} ${noun}...` })
        try {
          const done = await withCheckChange((confirmCheckChange) =>
            confirmCheckChange
              ? api.bulkDeleteTransactions(ids, { confirmCheckChange })
              : api.bulkDeleteTransactions(ids)
          )
          if (done.kept) return
        } catch (error) {
          await refreshTransactions()
          throw error
        }
        const removed = new Set(ids)
        setTransactions((prev) => prev.filter((t) => !removed.has(t.id)))
        setSelectedTransactions([])
        setMobileSelectMode(false)
      },
    })
  }

  const handleBulkChangeCategory = async (categoryId: number | null) => {
    const ids = selectedTransactions()
    if (ids.length === 0) return
    try {
      await apiPut('/api/transactions/bulk', {
        ids,
        action: 'update',
        data: { category_id: categoryId },
      })
      setSelectedTransactions([])
      setMobileSelectMode(false)
    } catch (error) {
      toast(plainMessage(error, "Couldn't update categories."), 'error')
    }
  }

  const handleBulkChangeType = async (nextType: string) => {
    const ids = selectedTransactions()
    if (ids.length === 0) return
    try {
      const done = await withCheckChange((confirmCheckChange) =>
        apiPut('/api/transactions/bulk', {
          ids,
          action: 'update',
          data: { type: nextType },
          ...(confirmCheckChange ? { confirmCheckChange: true } : {}),
        })
      )
      if (done.kept) return
      setSelectedTransactions([])
      setMobileSelectMode(false)
    } catch (error) {
      toast(plainMessage(error, "Couldn't update transaction types."), 'error')
    }
  }

  const handleBulkApplyTags = async (tagIds: number[], mode: 'add' | 'remove') => {
    const ids = selectedTransactions()
    if (ids.length === 0 || tagIds.length === 0) return
    try {
      await asOneWrite(async () => {
        for (const tagId of tagIds) {
          await api.bulkTagTransactions(tagId, ids, mode)
        }
      })
      const tagWord = tagIds.length === 1 ? 'tag' : 'tags'
      const txWord = ids.length === 1 ? 'transaction' : 'transactions'
      toast(
        mode === 'add'
          ? `Added ${tagIds.length} ${tagWord} to ${ids.length} ${txWord}`
          : `Removed ${tagIds.length} ${tagWord} from ${ids.length} ${txWord}`,
        'success'
      )
      setSelectedTransactions([])
      setMobileSelectMode(false)
    } catch {
      toast('Failed to update tags', 'error')
    }
  }

  const handleBulkMarkAsLoan = async (params: {
    person_id?: number | null
    person_name?: string | null
    loan_role?: LoanRole | null
  }) => {
    const ids = selectedTransactions()
    if (ids.length === 0) return
    try {
      const res = await api.markTransactionsAsLoan({ ids, ...params })
      const noun = res.updated === 1 ? 'row' : 'rows'
      toast(
        res.person_name
          ? `Marked ${res.updated} ${noun} as loan rows for ${res.person_name}.`
          : `Marked ${res.updated} ${noun} as loan rows.`,
        'success'
      )
      setSelectedTransactions([])
      setMobileSelectMode(false)
    } catch (error) {
      toast(plainMessage(error, "Couldn't mark selected rows as loans."), 'error')
      throw error
    }
  }

  const createTagInline = async (
    name: string
  ): Promise<{ id: number; name: string; color: string } | null> => {
    const owner = activeId()
    try {
      const created = await api.createTag(name, '#6e9bff')
      const tag = {
        id: created.id,
        name: created.name ?? name,
        color: created.color ?? '#6e9bff',
        profile_id: owner,
      }
      if (!tags().some((t) => t.id === tag.id)) setTags([...tags(), tag])
      bumpTagsVersion()
      return tag
    } catch (error) {
      toast(plainMessage(error, "Couldn't create the tag. Try again."), 'error')
      return null
    }
  }

  let formTagCreating = false
  const addFormTagByName = async (input: HTMLInputElement) => {
    const name = input.value.trim()
    if (!name || formTagCreating) return
    let tag: Tag | null = ownTags().find((t) => t.name.toLowerCase() === name.toLowerCase()) ?? null
    if (!tag) {
      formTagCreating = true
      tag = await createTagInline(name)
      formTagCreating = false
    }
    if (!tag) return
    if (!formTags().some((t) => t.id === tag.id)) setFormTags([...formTags(), tag])
    if (input.value.trim() === name) input.value = ''
  }

  const createCashAccount = async () => {
    try {
      const acc = await api.createAccount({
        name: 'Cash',
        type: 'cash',
        currency: getLocalCurrency(),
        balance: 0,
      } as unknown as Parameters<typeof api.createAccount>[0])
      accountToPreselect = false
      txForm.set('account_id', acc.id)
    } catch (error) {
      txForm.mark('account_id', plainMessage(error, TRANSACTION_FORM_MESSAGES.cash))
    }
  }

  const handleReceiptFileSelect = (event: Event): void => {
    const target = event.target as HTMLInputElement
    const file = target.files?.[0]
    if (!file) return
    if (file.size > 5 * 1024 * 1024) {
      toast('File size must be less than 5MB', 'warning')
      target.value = ''
      return
    }
    setSelectedFile(file)
    setExistingReceipt(null)
    revokePreviewUrl()
    setReceiptPreviewUrl(URL.createObjectURL(file))
  }

  const handleRemoveReceiptInDrawer = async () => {
    const existing = existingReceipt()
    if (existing) {
      if (
        !(await showConfirm(`Delete receipt "${existing.original_name}"?`, {
          danger: true,
          confirmText: 'Delete',
        }))
      ) {
        return
      }
      try {
        await api.deleteReceipt(existing.id)
        setExistingReceipt(null)
      } catch {
        toast('Failed to delete receipt', 'error')
        return
      }
    }
    setSelectedFile(null)
    revokePreviewUrl()
  }

  const openReceiptViewer = async (tx: Transaction) => {
    if (typeof tx.receipt_id !== 'number') return
    try {
      const receipt = (await api.getReceipt(tx.receipt_id)) as Receipt
      const url = await loadReceiptBlobUrl(receipt.id)
      setSelectedReceipt(receipt)
      setReceiptPreviewUrl(url)
      setIsReceiptModalOpen(true)
    } catch {
      toast('Failed to load receipt', 'error')
    }
  }

  const closeReceiptViewer = () => {
    setIsReceiptModalOpen(false)
    if (drawerMode() === null) revokePreviewUrl()
    setSelectedReceipt(null)
  }

  const deleteReceiptFromViewer = async () => {
    const receipt = selectedReceipt()
    if (!receipt) return
    if (
      !(await showConfirm(`Delete receipt "${receipt.original_name}"?`, {
        danger: true,
        confirmText: 'Delete',
      }))
    ) {
      return
    }
    try {
      await api.deleteReceipt(receipt.id)
      if (existingReceipt()?.id === receipt.id) setExistingReceipt(null)
      closeReceiptViewer()
    } catch {
      toast('Failed to delete receipt', 'error')
    }
  }

  const handleAutoApplyCategory = async (transactionId: number, categoryId: number) => {
    await api.updateTransaction(transactionId, { category_id: categoryId })
  }

  const headingForFocus = () => {
    const h = headerRef?.querySelector<HTMLElement>('h1, h2') ?? headerRef
    if (h && !h.hasAttribute('tabindex')) h.tabIndex = -1
    return h
  }

  const retryFirstRead = () => {
    setFirstReadFailed(false)
    setInitialLoad(true)
    void refreshTransactions()
  }

  const toggleMobileSearch = () => {
    const next = !mobileSearchOpen()
    setMobileSearchOpen(next)
    if (next) {
      queueMicrotask(() => {
        mobileSearchInputRef?.focus()
      })
    } else {
      setSearchTerm('')
    }
  }

  const renderCategoryGlyph = (tx: Transaction, size: number) => {
    if (tx.type === 'transfer') return <TransferIcon size={size} />
    const cat =
      tx.category_id !== null && tx.category_id !== undefined
        ? categoryById().get(tx.category_id)
        : undefined
    return getCategorySvg(tx.category_name || 'Uncategorized', size, cat?.icon ?? null)
  }

  const formatRowAmount = (tx: Transaction): string => {
    const val = Math.abs(txBaseValue(tx))
    const formatted = formatCurrency(val, localCurrency())
    if (tx.type === 'income') return `+${formatted}`
    if (tx.type === 'transfer') return formatted
    return `-${formatted}`
  }

  const activeFilterChips = createMemo(() => {
    const chips: Array<{ key: string; label: string; remove: () => void }> = []
    for (const catId of selectedCategories()) {
      const name = categoryById().get(catId)?.name ?? `Category #${catId}`
      chips.push({
        key: `cat-${catId}`,
        label: `Category: ${name}`,
        remove: () => {
          setSelectedCategories((prev) => prev.filter((id) => id !== catId))
          setCurrentPage(1)
        },
      })
    }
    for (const accId of selectedAccountIds()) {
      const name = accountsById().get(accId) ?? `Account #${accId}`
      chips.push({
        key: `acc-${accId}`,
        label: `Account: ${name}`,
        remove: () => {
          setSelectedAccountIds((prev) => prev.filter((id) => id !== accId))
          setCurrentPage(1)
        },
      })
    }
    for (const tagId of selectedTags()) {
      const name = tags().find((t) => t.id === tagId)?.name ?? `Tag #${tagId}`
      chips.push({
        key: `tag-${tagId}`,
        label: `Tag: ${name}`,
        remove: () => {
          setSelectedTags((prev) => prev.filter((id) => id !== tagId))
          setCurrentPage(1)
        },
      })
    }
    if (!showReconciled()) {
      chips.push({
        key: 'reconciled-hidden',
        label: 'Reconciled: Hidden',
        remove: () => {
          setShowReconciled(true)
          setCurrentPage(1)
        },
      })
    }
    return chips
  })

  const visiblePageNumbers = createMemo(() => {
    const total = totalPages()
    const current = currentPage()
    const maxVisible = 5
    if (total <= maxVisible) {
      return Array.from({ length: total }, (_, i) => i + 1)
    }
    const half = Math.floor(maxVisible / 2)
    let start = Math.max(1, current - half)
    const end = Math.min(total, start + maxVisible - 1)
    start = Math.max(1, end - maxVisible + 1)
    return Array.from({ length: end - start + 1 }, (_, i) => start + i)
  })

  const renderSortChevron = (field: SortField) => (
    <Show when={sortField() === field}>
      <svg
        class={styles.sortChevron}
        width="11"
        height="11"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d={sortOrder() === 'asc' ? 'M18 15l-6-6-6 6' : 'M6 9l6 6 6-6'} />
      </svg>
    </Show>
  )

  const fxLineFor = (tx: Transaction): string => {
    const orig = originalAmountLabel(tx)
    if (orig) return orig
    if (isEstimatedBaseValue(tx)) return `~ from ${tx.currency}`
    return ''
  }

  const renderDesktopRow = (tx: Transaction) => {
    const selected = () => selectedTransactions().includes(tx.id)
    const foreign = () => isForeignRow(tx)
    const fxLine = () => fxLineFor(tx)
    return (
      <tr
        class={styles.txTr}
        classList={{
          [styles.txTrSelected]: selected(),
          [styles.txTrReconciled]: Boolean(tx.reconciled),
        }}
        data-test-id="transactions-row"
        onClick={() => {
          openInspectOrEditDrawer(tx)
        }}
      >
        <td
          class={styles.centerCol}
          onClick={(e) => {
            e.stopPropagation()
          }}
        >
          <input
            type="checkbox"
            class={styles.rowCheck}
            aria-label={`Select ${tx.description || 'transaction'}`}
            disabled={foreign()}
            title={foreign() ? lockedHint() : undefined}
            checked={selected()}
            onChange={() => {
              toggleRowSelection(tx.id)
            }}
          />
        </td>
        <td class={styles.dateCell} data-test-id="transactions-cell-date">
          <span class={styles.dateCellInner}>
            <Show when={tx.reconciled}>
              <svg
                class={styles.reconciledIcon}
                width="12"
                height="12"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                viewBox="0 0 24 24"
                aria-label="Reconciled"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            </Show>
            <span>{formatDate(tx.date, 'dayMonth')}</span>
          </span>
        </td>
        <td data-test-id="transactions-cell-description">
          <div class={styles.descTop}>
            <button
              type="button"
              class={styles.descBtn}
              onClick={(e) => {
                e.stopPropagation()
                openInspectOrEditDrawer(tx)
              }}
            >
              {tx.description || 'Untitled entry'}
            </button>
          </div>
          <Show
            when={
              typeof tx.receipt_id === 'number' ||
              (tx.tags && tx.tags.length > 0) ||
              (tx.source_count ?? 0) >= 2
            }
          >
            <div class={styles.descMetaRow}>
              <Show when={(tx.source_count ?? 0) >= 2}>
                <span class={styles.sourcePillSm} data-test-id="tx-linked-pill">
                  From {tx.source_count} rows
                </span>
              </Show>
              <Show when={typeof tx.receipt_id === 'number'}>
                <button
                  type="button"
                  class={styles.receiptPillBtn}
                  aria-label="View receipt"
                  onClick={(e) => {
                    e.stopPropagation()
                    void openReceiptViewer(tx)
                  }}
                >
                  Receipt
                </button>
              </Show>
              <For each={(tx.tags ?? []).slice(0, 2)}>
                {(tag) => (
                  <span class={styles.tagPillSm}>
                    <span
                      class={styles.tagDotSm}
                      style={{ background: tag.color || 'var(--primary)' }}
                      aria-hidden="true"
                    />
                    {tag.name}
                  </span>
                )}
              </For>
              <Show when={(tx.tags?.length ?? 0) > 2}>
                <span class={styles.tagPillSm}>+{(tx.tags?.length ?? 0) - 2}</span>
              </Show>
            </div>
          </Show>
        </td>
        <td data-test-id="transactions-cell-category">
          <span class={styles.catCell}>
            <span class={styles.catIconSm} aria-hidden="true">
              {renderCategoryGlyph(tx, 14)}
            </span>
            <span
              class={styles.catLabel}
              classList={{
                [styles.catLabelMuted]: tx.type !== 'transfer' && !tx.category_name,
              }}
            >
              {tx.type === 'transfer' ? 'Transfer' : tx.category_name || 'Uncategorized'}
            </span>
          </span>
        </td>
        <td>
          <span class={styles.flowText}>{accountFlowLabel(tx, accountsById())}</span>
        </td>
        <td class={styles.amtCell} data-test-id="transactions-cell-amount">
          <div
            class={styles.amtMain}
            classList={{
              [styles.toneIncome]: tx.type === 'income',
              [styles.toneExpense]: tx.type === 'expense',
              [styles.toneTransfer]: tx.type === 'transfer',
            }}
          >
            {formatRowAmount(tx)}
          </div>
          <Show when={fxLine()}>{(fx) => <div class={styles.amtFx}>{fx()}</div>}</Show>
        </td>
      </tr>
    )
  }

  return (
    <div class={shell.page} data-test-id="page-transactions">
      <header
        ref={headerRef}
        class={`${shell.pageHeader} ${styles.txHeader}`}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="transactions-header"
        data-tour="transactions-header"
      >
        <div class={shell.titleWrap}>
          <PageTitle>Transactions</PageTitle>
        </div>

        {/* Compact pill period stepper + PeriodOrbit dialog */}
        <div
          class={`${shell.periodCtrl} ${styles.txPeriodCtrl}`}
          role="group"
          aria-label="Select transactions period"
          data-test-id="period-bar"
        >
          <button
            type="button"
            class={shell.periodStep}
            aria-label="Previous period"
            data-test-id="period-prev"
            onClick={() => {
              step(-1)
            }}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              <path
                d="M15 6l-6 6 6 6"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            class={shell.periodLabelBtn}
            aria-haspopup="dialog"
            aria-expanded={orbitPickerOpen()}
            data-test-id="period-label"
            onClick={() => {
              setOrbitPickerOpen(true)
            }}
          >
            {periodLabel()}
          </button>
          <button
            type="button"
            class={shell.periodStep}
            aria-label="Next period"
            data-test-id="period-next"
            onClick={() => {
              step(1)
            }}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              <path
                d="M9 6l6 6-6 6"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </div>

        {/* Roving-tabIndex type filter pills */}
        <div class={`${shell.tabPillsWrap} ${styles.txTabWrap}`}>
          <div
            class={shell.tabPills}
            role="tablist"
            aria-label="Filter transactions by type"
            data-test-id="transactions-type-pills"
          >
            <For each={visiblePills()}>
              {(item, index) => {
                const active = () => activePillId() === item.id
                return (
                  <button
                    ref={(el) => {
                      pillRefs[item.id] = el
                    }}
                    id={`tx-tab-${item.id}`}
                    type="button"
                    role="tab"
                    class={`${shell.tabPill} ${styles.pillWithDot}`}
                    classList={{ [shell.tabPillActive]: active() }}
                    aria-selected={active()}
                    aria-controls="transactions-ledger-panel"
                    tabIndex={active() ? 0 : -1}
                    data-test-id={`tx-filter-${item.id}`}
                    onClick={() => {
                      selectPill(item.id)
                    }}
                    on:keydown={(e) => {
                      handlePillKeyDown(e, index())
                    }}
                  >
                    <Show when={item.warm}>
                      <span class={styles.warmDot} data-warm-touch="true" aria-hidden="true" />
                    </Show>
                    <span>{item.label}</span>
                  </button>
                )
              }}
            </For>
          </div>
        </div>

        {/* Right controls: desktop inline search + fallback add; mobile 44px search & filter toggles */}
        <div class={`${shell.headerRight} ${styles.txHeaderRight}`}>
          <div class={styles.desktopSearchWrap}>
            <label class={styles.searchField}>
              <svg
                viewBox="0 0 24 24"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.8-3.8" stroke-linecap="round" />
              </svg>
              <input
                type="text"
                class={styles.searchInput}
                placeholder="Search entries..."
                aria-label="Search transactions"
                data-test-id="transactions-search-input"
                value={searchTerm()}
                onInput={(e) => {
                  setSearchTerm(e.currentTarget.value)
                  setCurrentPage(1)
                }}
              />
              <Show when={searchTerm().length > 0}>
                <button
                  type="button"
                  class={styles.searchClearBtn}
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchTerm('')
                    setCurrentPage(1)
                  }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="13"
                    height="13"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6L6 18" stroke-linecap="round" />
                  </svg>
                </button>
              </Show>
            </label>
          </div>

          <button
            type="button"
            class={styles.mobileIconBtn}
            classList={{
              [styles.mobileIconBtnActive]: mobileSearchOpen() || searchTerm().length > 0,
            }}
            aria-label={mobileSearchOpen() ? 'Close transaction search' : 'Search transactions'}
            aria-expanded={mobileSearchOpen()}
            data-test-id="transactions-mobile-search-toggle"
            onClick={toggleMobileSearch}
          >
            <svg
              viewBox="0 0 24 24"
              width="17"
              height="17"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.8-3.8" stroke-linecap="round" />
            </svg>
          </button>

          <button
            type="button"
            class={styles.mobileIconBtn}
            classList={{
              [styles.mobileIconBtnActive]: secondaryFilterCount() > 0 || mobileSelectMode(),
            }}
            aria-label="Open filters and tools"
            aria-haspopup="dialog"
            aria-expanded={filterSheetOpen()}
            data-test-id="transactions-filter-toggle"
            data-tour="transactions-filters"
            onClick={() => {
              setFilterSheetOpen(true)
            }}
          >
            <svg
              viewBox="0 0 24 24"
              width="17"
              height="17"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M4 6h16M7 12h10M10 18h4" />
            </svg>
            <Show when={secondaryFilterCount() > 0}>
              <span class={styles.filterBadge} data-test-id="transactions-filter-badge">
                {secondaryFilterCount()}
              </span>
            </Show>
          </button>

          <Writable>
            <Show when={headerAddsShown()}>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="add-transaction-btn"
                data-tour="transactions-add"
                onClick={() => {
                  openAddDrawer()
                }}
              >
                Add transaction
              </button>
            </Show>
          </Writable>
          <GlobalHeaderActions page="transactions" />
        </div>

        {/* Mobile expandable search input (16px floor) */}
        <Show when={mobileSearchOpen() || searchTerm().length > 0}>
          <div class={styles.mobileSearchRow}>
            <label class={styles.searchField}>
              <svg
                viewBox="0 0 24 24"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.8-3.8" stroke-linecap="round" />
              </svg>
              <input
                ref={mobileSearchInputRef}
                type="text"
                class={styles.searchInput}
                placeholder="Search entries..."
                aria-label="Search transactions"
                data-test-id="transactions-mobile-search-input"
                value={searchTerm()}
                onInput={(e) => {
                  setSearchTerm(e.currentTarget.value)
                  setCurrentPage(1)
                }}
              />
              <Show when={searchTerm().length > 0}>
                <button
                  type="button"
                  class={styles.searchClearBtn}
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchTerm('')
                    setCurrentPage(1)
                  }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="13"
                    height="13"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6L6 18" stroke-linecap="round" />
                  </svg>
                </button>
              </Show>
            </label>
          </div>
        </Show>
      </header>

      {/* Deep-link / status banners */}
      <Show when={openReviewCount() > 0}>
        <div
          class={styles.statusBanner}
          data-test-id="transactions-open-reviews-banner"
          role="status"
        >
          <span>
            {openReviewCount() === 1
              ? '1 transfer is waiting to check.'
              : `${openReviewCount()} transfers are waiting to check.`}
          </span>
          <a
            href="#transfers-to-check"
            class={styles.bannerAction}
            data-test-id="transactions-open-reviews-link"
          >
            Review transfers
          </a>
        </div>
      </Show>

      <Show when={periodWidenedFor()}>
        {(tagName) => (
          <div class={styles.statusBanner} data-test-id="period-widened-note" role="status">
            <span>
              No <strong>{tagName()}</strong> transactions in that month. Showing{' '}
              <strong>all time</strong>.
            </span>
            <button
              type="button"
              class={styles.bannerAction}
              onClick={() => setPeriodWidenedFor(null)}
            >
              Dismiss
            </button>
          </div>
        )}
      </Show>

      <Show when={traceBannerLabel()}>
        {(label) => (
          <div class={styles.statusBanner} data-test-id="transactions-trace-banner" role="status">
            <span>
              Filtered from Trace: <strong>{label()}</strong>
            </span>
            <button
              type="button"
              class={styles.bannerAction}
              data-test-id="transactions-trace-clear"
              onClick={clearAllFilters}
            >
              Clear
            </button>
          </div>
        )}
      </Show>

      <Show when={uncategorisedOnly()}>
        <div class={styles.statusBanner} data-test-id="uncategorised-note" role="status">
          <span>{uncategorisedNote(filteredTransactions().length)}</span>
          <button
            type="button"
            class={styles.bannerAction}
            data-test-id="uncategorised-show-all"
            onClick={() => {
              setUncategorisedOnly(false)
              setCurrentPage(1)
            }}
          >
            Show every entry
          </button>
        </div>
      </Show>

      {/* Unified 4-cell flat hairline KPI strip + flat 3px ratio bar */}
      <section
        class={styles.kpiWrap}
        aria-label="Period summary"
        data-test-id="transactions-summary"
      >
        <div class={styles.kpiGrid}>
          <div class={styles.kpiCell} data-test-id="tx-kpi-income">
            <span class={styles.kpiLabel}>Income</span>
            <span class={`${styles.kpiValue} ${styles.toneIncome}`}>
              +{formatCurrency(metrics().income, localCurrency())}
            </span>
            <span class={`${styles.kpiSub} ${styles.kpiSubHide}`}>
              {metrics().incomeCount} {metrics().incomeCount === 1 ? 'entry' : 'entries'}
            </span>
          </div>

          <div class={styles.kpiCell} data-test-id="tx-kpi-expenses">
            <span class={styles.kpiLabel}>Expenses</span>
            <span class={`${styles.kpiValue} ${styles.toneExpense}`}>
              -{formatCurrency(metrics().expenses, localCurrency())}
            </span>
            <span class={`${styles.kpiSub} ${styles.kpiSubHide}`}>
              {metrics().expenseCount} {metrics().expenseCount === 1 ? 'entry' : 'entries'}
            </span>
          </div>

          <div class={styles.kpiCell} data-test-id="tx-kpi-net">
            <span class={styles.kpiLabel}>Net flow</span>
            <span
              class={styles.kpiValue}
              classList={{
                [styles.toneIncome]: metrics().net > 0,
                [styles.toneExpense]: metrics().net < 0,
              }}
            >
              {formatSignedMoney(metrics().net, localCurrency())}
            </span>
            <span class={`${styles.kpiSub} ${styles.kpiSubHide}`}>
              {metrics().savingsRatePct !== null
                ? metrics().net >= 0
                  ? `${metrics().savingsRatePct}% saved`
                  : 'Net outflow'
                : periodLabel()}
            </span>
          </div>

          <div class={styles.kpiCell} data-test-id="tx-kpi-entries">
            <span class={styles.kpiLabel}>Entries</span>
            <span class={styles.kpiValue}>{metrics().count}</span>
            <Show
              when={uncategorizedInPeriodCount() > 0}
              fallback={
                <span class={`${styles.kpiSub} ${styles.kpiSubHide}`}>{periodLabel()}</span>
              }
            >
              <button
                type="button"
                class={`${styles.kpiSubLink} ${styles.kpiSubHide}`}
                onClick={() => {
                  selectPill('uncategorised')
                }}
              >
                {uncategorizedInPeriodCount()} uncategorized
              </button>
            </Show>
          </div>
        </div>

        <div class={styles.flowBar} aria-hidden="true">
          <div class={styles.flowIn} style={{ width: `${metrics().incomeSharePct}%` }} />
          <div class={styles.flowOut} style={{ width: `${metrics().expenseSharePct}%` }} />
        </div>
      </section>

      {/* Desktop inline filter bar */}
      <div class={styles.filterToolbar} data-test-id="filter-bar" data-tour="transactions-filters">
        <MultiSelectDropdown
          testId="filter-category"
          ariaLabel="Filter by category"
          allLabel="All categories"
          selectedCountLabel={(n) => (n === 1 ? '1 category' : `${n} categories`)}
          options={categoryFilterOptions()}
          selectedIds={selectedCategories()}
          renderIcon={(opt) => getCategorySvg(opt.label, 14, opt.icon ?? null)}
          onChange={(next) => {
            setSelectedCategories(next)
            setCurrentPage(1)
          }}
        />

        <MultiSelectDropdown
          testId="filter-account"
          ariaLabel="Filter by account"
          allLabel="All accounts"
          selectedCountLabel={(n) => (n === 1 ? '1 account' : `${n} accounts`)}
          options={accountFilterOptions()}
          selectedIds={selectedAccountIds()}
          onChange={(next) => {
            setSelectedAccountIds(next)
            setCurrentPage(1)
          }}
        />

        <MultiSelectDropdown
          testId="filter-tag"
          ariaLabel="Filter by tag"
          allLabel="All tags"
          selectedCountLabel={(n) => (n === 1 ? '1 tag' : `${n} tags`)}
          options={tagFilterOptions()}
          selectedIds={selectedTags()}
          onChange={(next) => {
            setSelectedTags(next)
            setCurrentPage(1)
          }}
        />

        <button
          type="button"
          class={styles.filterBtn}
          classList={{ [styles.filterBtnActive]: !showReconciled() }}
          aria-pressed={!showReconciled()}
          data-test-id="filter-reconciled"
          onClick={() => {
            setShowReconciled(!showReconciled())
            setCurrentPage(1)
          }}
        >
          {showReconciled()
            ? `Reconciled: Shown${reconciledCount() > 0 ? ` (${reconciledCount()})` : ''}`
            : 'Reconciled: Hidden'}
        </button>

        <button
          type="button"
          class={styles.filterBtn}
          data-test-id="filter-clear"
          onClick={clearAllFilters}
        >
          Clear filters
        </button>

        <Writable>
          <button
            type="button"
            class={styles.autoCatBtn}
            data-test-id="auto-categorize-btn"
            onClick={() => {
              setAutoCategorizeModalOpen(true)
            }}
          >
            <svg
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M13 10V3L4 14h7v7l9-11h-7z" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            Auto-categorize
          </button>
        </Writable>
      </div>

      {/* Removable active filter chips (desktop + mobile) */}
      <Show when={activeFilterChips().length > 0}>
        <div class={styles.activeChips} data-test-id="transactions-active-chips">
          <For each={activeFilterChips()}>
            {(chip) => (
              <span class={styles.chip} data-test-id={`active-chip-${chip.key}`}>
                <span>{chip.label}</span>
                <button
                  type="button"
                  class={styles.chipRemove}
                  aria-label={`Remove ${chip.label}`}
                  onClick={() => {
                    chip.remove()
                  }}
                >
                  <svg
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path d="M6 18L18 6M6 6l12 12" stroke-linecap="round" />
                  </svg>
                </button>
              </span>
            )}
          </For>
          <button type="button" class={styles.clearAllLink} onClick={clearAllFilters}>
            Clear all
          </button>
        </div>
      </Show>

      {/* Collapsible single-line Recurring strip */}
      <RecurringStrip categories={activeCategories()} accounts={activeAccounts()} />

      {/* Inline flat hairline Bulk Action Bar */}
      <BulkBar
        selectedCount={selectedTransactions().length}
        mobileSelectMode={mobileSelectMode()}
        categories={activeCategories()}
        tags={ownTags()}
        people={people()}
        onClearSelection={() => setSelectedTransactions([])}
        onExitMobileSelectMode={() => setMobileSelectMode(false)}
        onDeleteSelected={() => {
          void handleBulkDelete()
        }}
        onReconcileSelected={() => setReconciliationModalOpen(true)}
        onChangeCategory={(catId) => {
          void handleBulkChangeCategory(catId)
        }}
        onChangeType={(nextType) => {
          void handleBulkChangeType(nextType)
        }}
        onApplyTags={handleBulkApplyTags}
        onCreateTag={createTagInline}
        onMarkAsLoan={handleBulkMarkAsLoan}
      />

      {/* Main ledger / list panel */}
      <div
        id="transactions-ledger-panel"
        role="tabpanel"
        aria-labelledby={`tx-tab-${activePillId()}`}
      >
        <Switch>
          <Match when={initialLoad() && transactions().length === 0}>
            <div class={styles.loadingCard} data-test-id="transactions-loading" aria-busy="true">
              <div class={styles.skeletonRow} />
              <div class={styles.skeletonRow} />
              <div class={styles.skeletonRow} />
              <div class={styles.skeletonRow} />
            </div>
          </Match>

          <Match when={firstReadFailed()}>
            <TransactionsDidNotLoad onRetry={retryFirstRead} focusTarget={headingForFocus} />
          </Match>

          <Match when={transactions().length === 0}>
            <div
              class={styles.emptyCard}
              data-test-id="transactions-empty"
              data-tour="transactions-table"
              data-tour-empty="true"
            >
              <h2 class={styles.emptyTitle}>No transactions yet</h2>
              <p class={styles.emptyCopy}>Add one by hand, or import a statement from your bank.</p>
              <div class={styles.emptyActions}>
                <Writable>
                  <button
                    type="button"
                    class={shell.btnPrimary}
                    data-test-id="transactions-empty-add"
                    onClick={() => {
                      if (!headerAddsShown()) openQuickEntry()
                      else openAddDrawer()
                    }}
                  >
                    Add transaction
                  </button>
                </Writable>
                <Writable>
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    data-test-id="transactions-empty-import"
                    onClick={() => {
                      window.location.hash = '#import/bank'
                    }}
                  >
                    Import a statement
                  </button>
                </Writable>
              </div>
            </div>
          </Match>

          <Match when={filteredTransactions().length === 0}>
            <div
              class={styles.emptyCard}
              data-test-id="transactions-filter-empty"
              data-tour="transactions-table"
              data-tour-empty="true"
            >
              <h2 class={styles.emptyTitle}>No matching transactions</h2>
              <p class={styles.emptyCopy}>
                {hasAnyActiveFilter()
                  ? 'No entries match your active filters in this period.'
                  : `No entries recorded in ${periodLabel()}.`}
              </p>
              <div class={styles.emptyActions}>
                <Show when={hasAnyActiveFilter()}>
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    data-test-id="transactions-reset-filters-btn"
                    onClick={clearAllFilters}
                  >
                    Reset filters
                  </button>
                </Show>
                <Show when={period().preset !== 'all'}>
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    data-test-id="transactions-show-all-time-btn"
                    onClick={() => {
                      setPeriod(fromPill('all'))
                    }}
                  >
                    Show all time
                  </button>
                </Show>
              </div>
            </div>
          </Match>

          <Match when={isMobile()}>
            {/* Mobile date-grouped compact rows (<= 768px, zero horizontal scroll) */}
            <div
              class={styles.mobileLedger}
              data-test-id="transactions-mobile-list"
              data-tour="transactions-table"
            >
              <For each={dateGroups()}>
                {(group) => (
                  <div class={styles.dayGroup} data-test-id="transactions-day-group">
                    <div
                      class={styles.dayHeader}
                      classList={{ [styles.dayHeaderStickyOffset]: stickyPeriodBar() }}
                    >
                      <span>{group.label}</span>
                      <span class={styles.dayDividerNet}>
                        {dayGroupNetLabel(group, localCurrency())}
                      </span>
                    </div>
                    <div class={styles.dayRows}>
                      <For each={group.transactions}>
                        {(tx) => {
                          const selected = () => selectedTransactions().includes(tx.id)
                          const foreign = () => isForeignRow(tx)
                          const subline = () => {
                            const flow = accountFlowLabel(tx, accountsById())
                            const linked =
                              (tx.source_count ?? 0) >= 2 ? `From ${tx.source_count} rows` : ''
                            const parts: string[] = []
                            if (tx.type !== 'transfer')
                              parts.push(tx.category_name || 'Uncategorized')
                            if (flow) parts.push(flow)
                            if (linked) parts.push(linked)
                            return parts.join(' · ')
                          }
                          const fxLine = () => fxLineFor(tx)
                          const activateMobileRow = () => {
                            if (mobileSelectMode()) {
                              if (!foreign()) toggleRowSelection(tx.id)
                              return
                            }
                            openInspectOrEditDrawer(tx)
                          }
                          return (
                            <div
                              class={styles.txRowMobile}
                              classList={{ [styles.txRowMobileSelected]: selected() }}
                              data-test-id="transactions-row"
                              onClick={activateMobileRow}
                            >
                              <span
                                class={styles.txTile}
                                classList={{
                                  [styles.txTileCheck]: mobileSelectMode(),
                                  [styles.txTileCheckSelected]: mobileSelectMode() && selected(),
                                }}
                                aria-hidden="true"
                              >
                                <Show
                                  when={mobileSelectMode()}
                                  fallback={renderCategoryGlyph(tx, 16)}
                                >
                                  <Show when={selected()}>
                                    <svg
                                      width="15"
                                      height="15"
                                      fill="none"
                                      stroke="currentColor"
                                      stroke-width="2.5"
                                      viewBox="0 0 24 24"
                                    >
                                      <path
                                        d="M5 13l4 4L19 7"
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                      />
                                    </svg>
                                  </Show>
                                </Show>
                              </span>

                              <span class={styles.txMid}>
                                <span class={styles.txLine1}>
                                  <button
                                    type="button"
                                    class={styles.txTitleBtn}
                                    data-test-id="transactions-cell-description"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      activateMobileRow()
                                    }}
                                  >
                                    {tx.description || 'Untitled entry'}
                                  </button>
                                  <Show when={typeof tx.receipt_id === 'number'}>
                                    <svg
                                      class={styles.txMicroIcon}
                                      width="12"
                                      height="12"
                                      fill="none"
                                      stroke="currentColor"
                                      stroke-width="2"
                                      viewBox="0 0 24 24"
                                      aria-label="Receipt attached"
                                    >
                                      <path
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                        d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48"
                                      />
                                    </svg>
                                  </Show>
                                  <Show when={tx.reconciled}>
                                    <svg
                                      class={styles.txMicroIconOk}
                                      width="12"
                                      height="12"
                                      fill="none"
                                      stroke="currentColor"
                                      stroke-width="2.2"
                                      viewBox="0 0 24 24"
                                      aria-label="Reconciled"
                                    >
                                      <path
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                        d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                                      />
                                    </svg>
                                  </Show>
                                </span>
                                <span class={styles.txLine2}>{subline()}</span>
                              </span>

                              <span class={styles.txRight} data-test-id="transactions-cell-amount">
                                <span
                                  class={styles.txAmount}
                                  classList={{
                                    [styles.toneIncome]: tx.type === 'income',
                                    [styles.toneExpense]: tx.type === 'expense',
                                    [styles.toneTransfer]: tx.type === 'transfer',
                                  }}
                                >
                                  {formatRowAmount(tx)}
                                </span>
                                <Show when={fxLine()}>
                                  {(fx) => <span class={styles.amtFx}>{fx()}</span>}
                                </Show>
                              </span>
                            </div>
                          )
                        }}
                      </For>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </Match>

          <Match when={!isMobile()}>
            {/* Desktop fixed-layout 6-column aligned ledger (> 768px, zero horizontal scroll) */}
            <div
              class={styles.ledgerCard}
              data-test-id="transactions-table"
              data-tour="transactions-table"
            >
              <table class={styles.ledgerTable}>
                <colgroup>
                  <col class={styles.colCheck} />
                  <col class={styles.colDate} />
                  <col />
                  <col class={styles.colCat} />
                  <col class={styles.colFlow} />
                  <col class={styles.colAmt} />
                </colgroup>
                <thead>
                  <tr>
                    <th class={styles.centerCol}>
                      <input
                        type="checkbox"
                        class={styles.rowCheck}
                        aria-label="Select all transactions on this page"
                        disabled={selectableOnPage().length === 0}
                        checked={allOnPageSelected()}
                        onChange={(e) => {
                          toggleAllOnPage(e.currentTarget.checked)
                        }}
                      />
                    </th>
                    <th data-test-id="transactions-sort-date">
                      <button
                        type="button"
                        class={styles.sortThBtn}
                        onClick={() => {
                          handleSort('date')
                        }}
                      >
                        <span>Date</span>
                        {renderSortChevron('date')}
                      </button>
                    </th>
                    <th>
                      <button
                        type="button"
                        class={styles.sortThBtn}
                        onClick={() => {
                          handleSort('description')
                        }}
                      >
                        <span>Description</span>
                        {renderSortChevron('description')}
                      </button>
                    </th>
                    <th>
                      <button
                        type="button"
                        class={styles.sortThBtn}
                        onClick={() => {
                          handleSort('category')
                        }}
                      >
                        <span>Category</span>
                        {renderSortChevron('category')}
                      </button>
                    </th>
                    <th>Account / Flow</th>
                    <th class={styles.numCol}>
                      <button
                        type="button"
                        class={styles.sortThBtn}
                        onClick={() => {
                          handleSort('amount')
                        }}
                      >
                        <span>Amount</span>
                        {renderSortChevron('amount')}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <Show
                    when={sortField() === 'date'}
                    fallback={
                      <For each={paginatedTransactions()}>{(tx) => renderDesktopRow(tx)}</For>
                    }
                  >
                    <For each={dateGroups()}>
                      {(group) => (
                        <>
                          <tr class={styles.dayDividerRow} data-test-id="transactions-day-group">
                            <td colSpan={6}>
                              <div class={styles.dayDividerFlex}>
                                <span>{group.label}</span>
                                <span class={styles.dayDividerNet}>
                                  {dayGroupNetLabel(group, localCurrency())}
                                </span>
                              </div>
                            </td>
                          </tr>
                          <For each={group.transactions}>{(tx) => renderDesktopRow(tx)}</For>
                        </>
                      )}
                    </For>
                  </Show>
                </tbody>
              </table>
            </div>
          </Match>
        </Switch>

        {/* Reactive flat hairline pagination */}
        <Show when={filteredTransactions().length > ITEMS_PER_PAGE}>
          <nav
            class={styles.paginationBar}
            aria-label="Transactions pagination"
            data-test-id="transactions-pagination"
          >
            <span class={styles.paginationInfo}>
              {filteredTransactions().length} entries (page {currentPage()} of {totalPages()})
            </span>
            <div class={styles.paginationControls}>
              <button
                type="button"
                class={styles.pageBtn}
                aria-label="Previous page"
                disabled={currentPage() <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </button>
              <For each={visiblePageNumbers()}>
                {(num) => (
                  <button
                    type="button"
                    class={styles.pageBtn}
                    classList={{ [styles.pageBtnActive]: num === currentPage() }}
                    aria-current={num === currentPage() ? 'page' : undefined}
                    onClick={() => setCurrentPage(num)}
                  >
                    {num}
                  </button>
                )}
              </For>
              <button
                type="button"
                class={styles.pageBtn}
                aria-label="Next page"
                disabled={currentPage() >= totalPages()}
                onClick={() => setCurrentPage((p) => Math.min(totalPages(), p + 1))}
              >
                Next
              </button>
            </div>
          </nav>
        </Show>
      </div>

      {/* Period Orbit picker */}
      <Show when={orbitPickerOpen()}>
        <PeriodOrbit
          pillTestIds
          onClose={() => {
            setOrbitPickerOpen(false)
          }}
        />
      </Show>

      {/* Transaction Detail & Quick-Edit Drawer (desktop 420px slide-over / mobile bottom sheet) */}
      <Show when={drawerMode()}>
        {(mode) => (
          <TransactionDetailDrawer
            mode={mode()}
            transaction={drawerTx()}
            readOnlyReason={lockedHint()}
            txForm={txForm}
            filteredCategories={filteredFormCategories()}
            people={people()}
            formAccounts={formAccounts()}
            accountsAreIn={accountsAreIn()}
            accountsFailed={accountsFailed()}
            onRetryAccounts={() => {
              void loadAccounts()
            }}
            onCreateCashAccount={createCashAccount}
            ownTags={ownTags()}
            formTags={formTags()}
            onAddTag={(tag) => {
              if (!formTags().some((t) => t.id === tag.id)) setFormTags([...formTags(), tag])
            }}
            onRemoveTag={(id) => setFormTags(formTags().filter((t) => t.id !== id))}
            onAddTagByName={addFormTagByName}
            reconciled={drawerReconciled()}
            onToggleReconciled={() => setDrawerReconciled((v) => !v)}
            existingReceipt={existingReceipt()}
            selectedFile={selectedFile()}
            receiptPreviewUrl={receiptPreviewUrl()}
            onReceiptFileSelect={handleReceiptFileSelect}
            onViewReceipt={(tx) => {
              void openReceiptViewer(tx)
            }}
            onRemoveReceipt={handleRemoveReceiptInDrawer}
            showMore={showMoreFields()}
            onToggleMore={() => setShowMoreFields((v) => !v)}
            onChooseType={(next) => {
              txForm.set('type', next)
              txForm.set('category_id', null)
              txForm.set('person_id', null)
              txForm.set('person_name', '')
              txForm.set('loan_role', null)
            }}
            onDuplicate={openDuplicateDrawer}
            onDelete={handleDeleteFromDrawer}
            onUnlink={handleUnlinkFromDrawer}
            unlinking={unlinking()}
            onClose={closeDrawer}
          />
        )}
      </Show>

      {/* Mobile Filters & Tools Bottom Sheet */}
      <Show when={filterSheetOpen()}>
        <TransactionFilterSheet
          categories={categories()}
          accounts={accounts()}
          tags={ownTags()}
          selectedCategories={selectedCategories()}
          selectedAccountIds={selectedAccountIds()}
          selectedTags={selectedTags()}
          showReconciled={showReconciled()}
          uncategorizedCount={uncategorizedTransactions().length}
          mobileSelectMode={mobileSelectMode()}
          matchCount={filteredTransactions().length}
          onCategoriesChange={(ids) => {
            setSelectedCategories(ids)
            setCurrentPage(1)
          }}
          onAccountsChange={(ids) => {
            setSelectedAccountIds(ids)
            setCurrentPage(1)
          }}
          onTagsChange={(ids) => {
            setSelectedTags(ids)
            setCurrentPage(1)
          }}
          onToggleReconciled={() => {
            setShowReconciled((v) => !v)
            setCurrentPage(1)
          }}
          onOpenAutoCategorize={() => setAutoCategorizeModalOpen(true)}
          onToggleMobileSelectMode={() => {
            const next = !mobileSelectMode()
            setMobileSelectMode(next)
            if (!next) setSelectedTransactions([])
          }}
          onResetFilters={clearAllFilters}
          onClose={() => setFilterSheetOpen(false)}
        />
      </Show>

      {/* Full Receipt Viewer Modal */}
      <Show when={isReceiptModalOpen() && selectedReceipt()}>
        {(receipt) => (
          <div
            class={shell.modalOverlay}
            data-test-id="receipt-modal"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeReceiptViewer()
            }}
          >
            <div
              ref={(el) => {
                dialogFocus(el, { onEscape: closeReceiptViewer })
              }}
              class={shell.modal}
              role="dialog"
              aria-modal="true"
              aria-labelledby="receipt-viewer-heading"
              onClick={(e) => {
                e.stopPropagation()
              }}
            >
              <div class={shell.modalHeader}>
                <h2 id="receipt-viewer-heading" class={shell.modalTitle}>
                  Receipt
                </h2>
                <button
                  type="button"
                  class={shell.modalClose}
                  aria-label="Close receipt viewer"
                  onClick={closeReceiptViewer}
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

              <Show
                when={(receipt().file_type || '').startsWith('image/')}
                fallback={
                  <iframe
                    src={receiptPreviewUrl() || ''}
                    title="Receipt document"
                    class={styles.receiptPdfFrame}
                  />
                }
              >
                <img src={receiptPreviewUrl() || ''} alt="Receipt" class={styles.receiptImgFull} />
              </Show>

              <div class={styles.receiptMetaGrid}>
                <div class={styles.receiptMetaItem} data-test-id="receipt-meta-item">
                  <span class={styles.receiptMetaLabel}>File name</span>
                  <span>{receipt().original_name}</span>
                </div>
                <div class={styles.receiptMetaItem} data-test-id="receipt-meta-item">
                  <span class={styles.receiptMetaLabel}>File type</span>
                  <span>{receipt().file_type}</span>
                </div>
                <div class={styles.receiptMetaItem} data-test-id="receipt-meta-item">
                  <span class={styles.receiptMetaLabel}>Size</span>
                  <span>{((receipt().file_size || 0) / 1024).toFixed(2)} KB</span>
                </div>
                <div class={styles.receiptMetaItem} data-test-id="receipt-meta-item">
                  <span class={styles.receiptMetaLabel}>Uploaded</span>
                  <span>{formatMoment(receipt().uploaded_at)}</span>
                </div>
              </div>

              <div class={shell.modalFooter}>
                <a
                  href={receiptPreviewUrl() || '#'}
                  download={receipt().original_name}
                  class={shell.btnSecondary}
                  data-test-id="receipt-download"
                >
                  Download
                </a>
                <Writable>
                  <button
                    type="button"
                    class={styles.dangerBtn}
                    data-test-id="receipt-delete"
                    onClick={() => {
                      void deleteReceiptFromViewer()
                    }}
                  >
                    Delete
                  </button>
                </Writable>
                <button type="button" class={shell.btnSecondary} onClick={closeReceiptViewer}>
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </Show>

      {/* Auto Categorize Modal */}
      <Writable>
        <AutoCategorizeModal
          isOpen={isAutoCategorizeModalOpen}
          onClose={() => setAutoCategorizeModalOpen(false)}
          uncategorizedTransactions={uncategorizedTransactions}
          categories={activeCategories}
          accountName={(id) => accountsById().get(id)}
          onApply={handleAutoApplyCategory}
        />
      </Writable>

      {/* Reconciliation Modal */}
      <Writable>
        <ReconciliationModal
          isOpen={isReconciliationModalOpen}
          onClose={() => setReconciliationModalOpen(false)}
          selectedTransactionIds={selectedTransactions()}
        />
      </Writable>
    </div>
  )
}
