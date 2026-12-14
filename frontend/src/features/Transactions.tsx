/**
 * Transactions Component - EARS Specification
 *
 * GIVEN: A user is viewing the Transactions page
 * WHEN: The page loads
 * THEN: The header displays "Transactions" and filters/controls are visible
 *
 * GIVEN: A user wants to add a transaction
 * WHEN: They click the "Add Transaction" button
 * THEN: An "Add Transaction" modal opens with form fields for all transaction details
 *
 * GIVEN: A user is viewing transactions with reconciled items
 * WHEN: They click a checkbox to toggle reconciliation status
 * THEN: The row highlights and reconciliation state updates
 *
 * GIVEN: A user has uploaded a receipt image
 * WHEN: They view a transaction with a receipt
 * THEN: A receipt icon displays, clicking it opens the receipt image in a modal
 *
 * GIVEN: A user wants to edit a transaction
 * WHEN: They click the edit button on a transaction row
 * THEN: The "Add Transaction" modal populates with existing transaction data
 *
 * GIVEN: A user wants to delete a transaction
 * WHEN: They select a transaction and delete it
 * THEN: The transaction is removed from the list with a confirmation message
 */

/**
 * Transactions Component
 * Handles transaction listing, creation, and management with filtering, sorting, and pagination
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
import { internalTransferGroupIds } from '../../../shared/crossProfileTransfer'
import { isExcludedCategory } from '../../../shared/dataScope'
import { formatMoment } from '../../../shared/dateFormat'
import { parseTransactionFilterHash } from '../../../shared/transactionFilterUrl'
import { isUncategorised } from '../../../shared/uncategorised'
import AutoCategorizeModal from '../components/AutoCategorizeModal'
import BulkActionBar from '../components/BulkActionBar'
import FilterBar from '../components/FilterBar'
import { createForm, Field, FormNotice, SubmitButton } from '../components/form'
import InfoTip from '../components/InfoTip'
import Pagination from '../components/Pagination'
import PeriodBar from '../components/PeriodBar'
import ReconciliationModal from '../components/ReconciliationModal'
import RecurringSection from '../components/RecurringSection'
import { SkeletonTable } from '../components/Skeleton'
import TransactionSummaryBar from '../components/TransactionSummaryBar'
import TransactionTable from '../components/TransactionTable'
import { showReadOnlyNotice, Writable } from '../components/WriteGate'
import { accountTypeBadge } from '../core/accountTypes'
import { api, errorStatus, getLocalCurrency, toast } from '../core/api'
import { apiPut } from '../core/api'
import { ApiError, plainMessage } from '../core/apiError'
import { activeProfileId, householdProfileIds, profileReadScope } from '../core/apiProfileScope'
import { bumpTagsVersion, useAppState } from '../core/appStore'
import { receiptsLocked } from '../core/billingStore'
import { CHECK_KEPT, withCheckChange } from '../core/checkChange'
import { showConfirm } from '../core/confirmStore'
import { txBaseValue } from '../core/currency'
import { asOneWrite, entityVersion } from '../core/dataVersions'
import { isImported, transactionDeleteLine } from '../core/deleteDisclosure'
import { handFocusTo } from '../core/domFocus'
import { takeHashFlag } from '../core/hashRoute'
import { headerAddsShown, openQuickEntry } from '../core/orbitAdd'
import { refetchOnActive, usePageActive } from '../core/pageVisibility'
import { setPeriod, usePeriod } from '../core/periodStore'
import { activeIsReadOnly, readOnlyReason } from '../core/profileAccess'
import { rowsOfProfile } from '../core/quickEntryLists'
import { REDESIGN_CAN_OPEN } from '../core/redesignGate'
import { takeTransactionDraft, transactionDraftWaiting } from '../core/transactionDraft'
import { dialogFocus, dialogFocusWhile } from '../utils/dialogFocus'
import { fromPill, toRange } from '../utils/period'
import {
  blankTransaction,
  checkTransactionForm,
  draftValues,
  savedMessage,
  TRANSACTION_FORM_MESSAGES,
  transactionBody,
  transactionValues,
} from './transactionForm'
import styles from './TransactionsPage.module.css'
import type { TransactionFilterParams } from '../../../shared/transactionFilterUrl'
import type { Category, Receipt, Tag, Transaction, TransactionType } from '../types/models'
import type { TransactionFormValues } from './transactionForm'

/**
 * A first read of the transactions that failed, with the redesign gate open. "Try again" reads
 * again; it goes as the read starts, so focus, if it was on it, goes to `focusTarget`.
 */
function TransactionsDidNotLoad(props: {
  onRetry: () => void
  focusTarget: () => HTMLElement | undefined
}) {
  let retry: HTMLButtonElement | undefined
  onCleanup(() => {
    handFocusTo(props.focusTarget(), retry)
  })
  return (
    <div class={styles.emptyStart} role="alert" data-test-id="transactions-load-failed">
      <p class={styles.emptyStartTitle}>Transactions did not load.</p>
      <p class={styles.emptyStartText}>Check your connection and try again.</p>
      <div class={styles.emptyStartActions}>
        <button
          ref={retry}
          type="button"
          class={styles.btnPrimary}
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

/**
 * The add form's account field when the account list did not load: says so, and offers to read it
 * again. The retry takes this line away, and when its button held focus (a keyboard press) focus
 * goes to `focusTarget` rather than falling to the page.
 */
function AccountsDidNotLoad(props: {
  onRetry: () => void
  focusTarget: () => HTMLElement | undefined
}) {
  let retry: HTMLButtonElement | undefined
  onCleanup(() => {
    handFocusTo(props.focusTarget(), retry)
  })
  return (
    <div
      data-test-id="tx-accounts-failed"
      style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 4px 0"
    >
      <span style="font-size: 13px; color: var(--text-secondary)">Accounts didn't load.</span>
      <button
        ref={retry}
        type="button"
        data-test-id="tx-accounts-retry"
        onClick={() => {
          props.onRetry()
        }}
        style="padding: 6px 12px; background: transparent; color: var(--primary-text); border: 1px solid var(--border); border-radius: 8px; cursor: pointer; font-size: 13px; font-weight: 500"
      >
        Try again
      </button>
    </div>
  )
}

/**
 * The toast for a form that a profile switch closed with changes in it: what was lost, and where
 * to go to make them again. Without the profile's name, only what was lost.
 */
function unsavedOnSwitch(editing: boolean, profileName: string | undefined): string {
  if (profileName === undefined) {
    return editing ? "Your changes to this entry weren't saved." : "Your new entry wasn't saved."
  }
  return editing
    ? `Your changes weren't saved. Switch back to ${profileName} to edit this entry.`
    : `Your new entry wasn't saved. Switch back to ${profileName} to add it.`
}

/** The note above a list of the entries without a category, by how many it shows. */
function uncategorisedNote(n: number): string {
  if (n === 0) return 'Every entry has a category.'
  if (n === 1) return 'Showing the entry without a category.'
  return `Showing the ${n} entries without a category.`
}

export default function Transactions() {
  const state = useAppState()
  const { period, helpers } = usePeriod()
  // Set when we widened the focus period on the user's behalf, so the list can say so.
  const [periodWidenedFor, setPeriodWidenedFor] = createSignal<string | null>(null)
  // Set when navigated here from TraceDrawer (`#transactions?...&trace=<label>`).
  const [traceBannerLabel, setTraceBannerLabel] = createSignal<string | null>(null)
  // Local date-range override for Trace deep-links so following a trace never overwrites the
  // global periodStore shared with Dashboard and Analytics.
  const [traceRangeOverride, setTraceRangeOverride] = createSignal<
    { from: string; to: string } | 'all' | null
  >(null)
  const [traceExcludeExcluded, setTraceExcludeExcluded] = createSignal(false)
  const [traceNetTransfers, setTraceNetTransfers] = createSignal(false)
  let pendingHashFilter: TransactionFilterParams | null = null
  // On when the page was opened from Getting started's step for entries with no category
  // (`#transactions?uncategorised=1`, below): the list shows those entries alone.
  const [uncategorisedOnly, setUncategorisedOnly] = createSignal(false)
  // The global focus period drives the date filter unless a Trace deep-link provides a local window.
  const periodRange = () => {
    const override = traceRangeOverride()
    if (override === 'all') return null
    if (override) return override
    return period().preset === 'all' ? null : toRange(period())
  }
  createEffect(
    on(
      period,
      () => {
        setTraceRangeOverride(null)
      },
      { defer: true }
    )
  )
  const [transactions, setTransactions] = createSignal<Transaction[]>([])
  const [initialLoad, setInitialLoad] = createSignal(true)
  const [selectedTransactions, setSelectedTransactions] = createSignal<number[]>([])
  const [selectedReceipt, setSelectedReceipt] = createSignal<Receipt | null>(null)
  const [isReceiptModalOpen, setIsReceiptModalOpen] = createSignal(false)
  const [isTransactionModalOpen, setTransactionModalOpen] = createSignal(false)
  const [isAutoCategorizeModalOpen, setAutoCategorizeModalOpen] = createSignal(false)
  const [isReconciliationModalOpen, setReconciliationModalOpen] = createSignal(false)
  const [selectedFile, setSelectedFile] = createSignal<File | null>(null)
  const [receiptPreviewUrl, setReceiptPreviewUrl] = createSignal<string | null>(null)
  // Receipt already attached to the transaction being edited (shown in the edit modal).
  const [existingReceipt, setExistingReceipt] = createSignal<Receipt | null>(null)
  const [formId, setFormId] = createSignal<string | null>(null)
  /** The row an edit opened, which its check compares against; null for a new entry. */
  let openedRow: Transaction | null = null
  /**
   * The form's values, its field errors and its notice (components/form). The check is the
   * runtimes' rules and the form's own (features/transactionForm.ts); a refused save puts the
   * reason under the field it is about, and the dialog stays open with what was typed.
   */
  const txForm = createForm<TransactionFormValues, boolean>({
    initial: blankTransaction(null),
    check: (values) => checkTransactionForm(values, openedRow),
    send: (values) => saveTransaction(values),
    saved: () => {
      closeAfterSave()
    },
    failure: TRANSACTION_FORM_MESSAGES.failure,
  })
  const type = () => txForm.values.type
  // The tags the transaction in the form will carry, which Save attaches. Its own state: the
  // filter bar's `selectedTags` further down filters the list behind the form.
  const [formTags, setFormTags] = createSignal<Tag[]>([])
  // The ids the row had when the form opened. A save that left them alone sends no tag request.
  let formTagIdsAtOpen: number[] = []
  // Advanced fields (currency/FX, counterparties, tags, notes, receipt) start hidden.
  const [showAdvanced, setShowAdvanced] = createSignal(false)
  // The household's accounts and categories: every ticked profile's, which is what the filter bar
  // covers. The form offers one profile's of them, below.
  const [accounts, setAccounts] = createSignal<
    Array<{ id: number; name: string; type: string; profile_id: number }>
  >([])
  const [categories, setCategories] = createSignal<Category[]>([])
  /** The profiles `categories` is the server's answer for: null before one has come in. */
  const [categoriesAnsweredFor, setCategoriesAnsweredFor] = createSignal<string | null>(null)
  /**
   * Whether `categories` is the answer for the profiles read now, rather than the empty list
   * before one, or the profile's before a switch: until the new one's list is in, its entries are
   * not taken for uncategorised against the old profile's categories.
   */
  const categoriesLoaded = createMemo(
    on(
      [() => state.profileVersion, () => state.currentProfile?.id, categoriesAnsweredFor],
      ([, , answeredFor]) => answeredFor !== null && answeredFor === profileReadScope()
    )
  )
  /**
   * The active profile: where a write lands (X-Profile-Id), read where apiFetch reads it. Followed
   * on every profile notice: a switch bumps profileVersion, and creating a profile makes it the
   * active one by moving currentProfile alone.
   */
  const activeId = createMemo(
    on([() => state.profileVersion, () => state.currentProfile?.id], () => activeProfileId())
  )
  /**
   * The profile the open form writes to, set as it opens: the edited row's own, or the active
   * profile for a new entry. A save refuses a category or an account of any other profile
   * ("Category does not belong to this profile"), so the form offers that profile's alone, also
   * with two profiles ticked. Another profile's row never opens here: the table disables its
   * controls, because an edit is scoped to the profile in X-Profile-Id. And the form closes when the
   * active profile changes (below, after handleCopyTransaction).
   */
  const [formProfileId, setFormProfileId] = createSignal<number>(activeId())
  const formCategories = createMemo(() => rowsOfProfile(categories(), formProfileId()))
  const formAccounts = createMemo(() => rowsOfProfile(accounts(), formProfileId()))
  /**
   * The active profile's categories and accounts, for the other writes on this page: a bulk change
   * of category, whose rows are the active profile's (another profile's cannot be selected, #386),
   * a recurring entry, which is written to the active profile, and Auto Categorize, which edits the
   * active profile's rows. Each refuses another profile's.
   */
  const activeCategories = createMemo(() => rowsOfProfile(categories(), activeId()))
  const activeAccounts = createMemo(() => rowsOfProfile(accounts(), activeId()))
  // Filter categories by the selected transaction type
  const filteredCategories = createMemo(() => {
    const t = type()
    if (t === 'transfer') return []
    return formCategories().filter((c) => c.type === t)
  })
  // Both runtimes list the active profile's tags, each with its `profile_id` (see loadTags).
  const [tags, setTags] = createSignal<
    Array<{ id: number; name: string; color: string; profile_id?: number }>
  >([])
  const [selectedCategories, setSelectedCategories] = createSignal<number[]>([])
  const [selectedTags, setSelectedTags] = createSignal<number[]>([])
  const [selectedAccountIds, setSelectedAccountIds] = createSignal<number[]>([])
  const [dateRange, setDateRange] = createSignal<{ from: string; to: string }>({ from: '', to: '' })
  const [selectedPreset, setSelectedPreset] = createSignal<string>('')
  const [currentPage, setCurrentPage] = createSignal(1)
  const [itemsPerPage] = createSignal(50)
  const [sortField, setSortField] = createSignal<string>('date')
  const [sortOrder, setSortOrder] = createSignal<'asc' | 'desc'>('desc')
  const [filterType, setFilterType] = createSignal<string>('all')
  const [searchTerm, setSearchTerm] = createSignal<string>('')
  const [totalIncome, setTotalIncome] = createSignal(0)
  const [totalExpenses, setTotalExpenses] = createSignal(0)
  const [netBalance, setNetBalance] = createSignal(0)
  const [totalAmount, setTotalAmount] = createSignal(0)
  const [showReconciled, setShowReconciled] = createSignal(true)

  // The list follows the profile and every write that changes what its endpoint returns — from
  // this page, any other page, or on resume: the rows themselves, and the category, receipt and
  // tags that GET /api/transactions (and the local handler mirroring it) joins onto each row.
  // Writes that create transactions elsewhere — a bill marked paid, a recurring rule populated, an
  // import and its undo, a quick-add — reach `transactions` through the fan-out in
  // core/dataVersions.ts. While hidden, the page defers the refetch until it is next shown. The
  // focus period drives a client-side filter (periodRange), so it needs no refetch here.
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

  // Newest answer wins, as for the category and account lists below: an answer is shown only if
  // nothing asked for after it is on screen already. `tagsShownFor` is the profile the list on
  // screen was asked as: both runtimes list the active profile's tags, whatever the household.
  let tagsAsked = 0
  let tagsShown = 0
  let tagsShownFor: number | null = null

  /**
   * Load the tag list used by the filter bar, the form and the bulk-tag modal. A failed load keeps
   * the list on screen while it is the one asked for; after a profile switch it is another
   * profile's, and a failed load clears it. Every tag carries its `profile_id`: a row from a Worker
   * that answers without one (older than the field) is the profile the request was asked as, since
   * both runtimes list the active profile's tags alone.
   */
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

  // Tags are created on the Tags page, but this page keeps its own copy for the filter bar and
  // the bulk-tag modal. Pages stay mounted once visited and refetchOnActive only refires when a
  // tracked dep changes — so without tracking tagsVersion, a tag created after this page's first
  // mount never appeared here and the bulk-tag modal read "No tags yet".
  //
  // `tagsVersion` is the hand-wired counter that fix introduced; `entityVersion('tags')` is the
  // automatic one that now covers every tag write in both modes. Both are tracked while call
  // sites still bump the old one — they are counters, so a double bump is one refetch, not two.
  let tagHashApplied = false
  refetchOnActive(
    'transactions',
    () => [state.profileVersion, state.tagsVersion, entityVersion('tags')],
    () => {
      void (async () => {
        const list = await loadTags()
        // The Tags page links here with `?tag=<id>` preselected. Applying it needs the tag names,
        // so it waits for this first load rather than racing it from onMount.
        if (!tagHashApplied) {
          tagHashApplied = true
          applyTagFromHash(list)
        }
      })()
    }
  )

  // Calculate filtered-period totals (respects all active filters). Sum the
  // base-currency value so mixed-currency rows add up correctly (not raw amount).
  createEffect(() => {
    const txs = filteredTransactions()
    const income = txs
      .filter((t) => t.type === 'income')
      .reduce((sum, t) => sum + Math.abs(txBaseValue(t)), 0)
    const expenses = txs
      .filter((t) => t.type === 'expense')
      .reduce((sum, t) => sum + Math.abs(txBaseValue(t)), 0)
    const total = txs.reduce((sum, t) => sum + Math.abs(txBaseValue(t)), 0)
    setTotalIncome(income)
    setTotalExpenses(expenses)
    setNetBalance(income - expenses)
    setTotalAmount(total)
  })

  // Period label for summary context — follows the global focus period.
  const periodLabel = createMemo(() => helpers.label(period()))

  // Revoke a blob: object URL (no-op for data/file URLs from the picker preview)
  const revokePreviewUrl = () => {
    const url = receiptPreviewUrl()
    if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
    setReceiptPreviewUrl(null)
  }

  // Fetch the receipt file through the API client (cookie-authenticated, API_BASE-aware)
  // and expose it as an object URL — a plain <img src="/api/..."> would miss both on
  // deployed builds where the API lives on another origin.
  const loadReceiptBlobUrl = async (receiptId: number): Promise<string> => {
    const blob = await api.getReceiptFile(receiptId)
    return URL.createObjectURL(blob)
  }

  // Open the receipt view modal for a transaction (from the table's receipt chip)
  const openReceiptForTransaction = async (transaction: Transaction) => {
    if (typeof transaction.receipt_id !== 'number') return
    try {
      const receipt = (await api.getReceipt(transaction.receipt_id)) as Receipt
      const url = await loadReceiptBlobUrl(receipt.id)
      setSelectedReceipt(receipt)
      setReceiptPreviewUrl(url)
      setIsReceiptModalOpen(true)
    } catch (error) {
      console.error('Failed to load receipt:', error)
      toast('Failed to load receipt', 'error')
    }
  }

  /**
   * Handle receipt file selection
   */
  const _handleReceiptFileSelect = (_event: Event): void => {
    const target = _event.target as HTMLInputElement
    const file = target.files?.[0]

    if (!file) return

    // Check file size (max 5MB)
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

  // Close all modals
  const _closeModals = () => {
    setTransactionModalOpen(false)
  }

  // The form stays on the page while shut: focus goes into it each time it opens and back to what
  // opened it each time it shuts, however it shuts (dialogFocusWhile). Escape shuts it as Cancel
  // does, wherever focus is, unless something is open over it (a dialog, a menu, an (i) panel) or
  // another page is shown.
  let txModalRef: HTMLDivElement | undefined
  dialogFocusWhile(isTransactionModalOpen, () => txModalRef, { onEscape: _closeModals })

  // Close receipt modal
  const closeReceiptModal = () => {
    setIsReceiptModalOpen(false)
    revokePreviewUrl()
    setSelectedReceipt(null)
  }

  // Delete receipt
  const deleteReceipt = async () => {
    const receipt = selectedReceipt()
    if (!receipt) return
    if (
      !(await showConfirm(`Delete receipt "${receipt.original_name}"?`, {
        danger: true,
        confirmText: 'Delete',
      }))
    )
      return

    try {
      // The receipt chip leaves the row through the list's `receipts` counter.
      await api.deleteReceipt(receipt.id)
      closeReceiptModal()
    } catch (error) {
      console.error('Failed to delete receipt:', error)
      toast('Failed to delete receipt', 'error')
    }
  }

  // Handle selection changes
  const handleSelectionChange = (ids: number[]) => {
    setSelectedTransactions(ids)
  }

  // Handle sort changes
  const handleSortChange = (field: string) => {
    if (sortField() === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }

  // Both deletes run INSIDE the confirm dialog: it holds, shows what is happening, and
  // closes only once the row is actually gone from the database. It used to close on click
  // and then spend the whole round trip with nothing on screen, which on a slow connection
  // is indistinguishable from the button not working (reported from production). A failure
  // now stays on the dialog too, instead of going only to the console.
  const handleDeleteTransaction = async (transaction: Transaction) => {
    // What the delete leaves behind: an imported row keeps a record, so the next import skips it.
    await showConfirm(transactionDeleteLine(1, isImported(transaction) ? 1 : 0), {
      title: `Delete transaction "${transaction.description}"?`,
      danger: true,
      confirmText: 'Delete',
      onConfirm: async (report) => {
        report({ label: 'Deleting the transaction…' })
        try {
          // A row inside a checked period asks first (core/checkChange.ts); a no keeps the row.
          // The first try is the plain delete; only a yes sends the confirmation with it.
          const done = await withCheckChange((confirmCheckChange) =>
            confirmCheckChange
              ? api.deleteTransaction(transaction.id, { confirmCheckChange })
              : api.deleteTransaction(transaction.id)
          )
          if (done.kept) return
        } catch (error) {
          // A 404 means the row is already gone, which is exactly what this action wanted.
          // Treating it as failure made Try again unwinnable: if the delete succeeded and only
          // the response was lost, every retry would 404 on a row that no longer exists.
          if (errorStatus(error) !== 404) {
            // Anything else may have deleted it and failed afterwards — resync rather than
            // leaving the table asserting something we no longer know to be true.
            await refreshTransactions()
            throw error
          }
        }
        // Drop the row locally as well. The delete's counter refetches the list, but that asks
        // for EVERY transaction in the profile (the list request sends no limit) plus its tags,
        // so it grows with the table; the dialog must not wait for it, and neither should the
        // row. The row also leaves the selection — see the reconciliation effect below.
        setTransactions((prev) => prev.filter((t) => t.id !== transaction.id))
      },
    })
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
        report({ label: `Deleting ${ids.length} ${noun}…` })
        try {
          const done = await withCheckChange((confirmCheckChange) =>
            confirmCheckChange
              ? api.bulkDeleteTransactions(ids, { confirmCheckChange })
              : api.bulkDeleteTransactions(ids)
          )
          if (done.kept) return
        } catch (error) {
          // A bulk delete can fail part-way through, so the local list is no longer
          // trustworthy — pay for the refetch on the error path only.
          await refreshTransactions()
          throw error
        }
        const removed = new Set(ids)
        setTransactions((prev) => prev.filter((t) => !removed.has(t.id)))
        setSelectedTransactions([])
      },
    })
  }

  const handleBulkReconcile = () => {
    setReconciliationModalOpen(true)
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
    } catch (error) {
      console.error('Failed to bulk change category:', error)
    }
  }

  const handleBulkChangeType = async (type: string) => {
    const ids = selectedTransactions()
    if (ids.length === 0) return
    try {
      const done = await withCheckChange((confirmCheckChange) =>
        apiPut('/api/transactions/bulk', {
          ids,
          action: 'update',
          data: { type },
          ...(confirmCheckChange ? { confirmCheckChange: true } : {}),
        })
      )
      if (done.kept) return
      setSelectedTransactions([])
    } catch (error) {
      console.error('Failed to bulk change type:', error)
    }
  }

  // Add or remove tags across the current selection. Additive per tag (other tags on each row are
  // left alone); one request per tag keeps the endpoint per-tag and idempotent, and asOneWrite
  // keeps them one write, so the list refetches once for the lot.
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
    } catch (error) {
      console.error('Failed to bulk tag transactions:', error)
      toast('Failed to update tags', 'error')
    }
  }

  // Create a tag inline, from the bulk-tag modal or the transaction form, reflecting it in the local
  // list so its chip renders and it's immediately selectable.
  const createTagInline = async (
    name: string
  ): Promise<{ id: number; name: string; color: string } | null> => {
    // Created for the profile it goes out as, which is the one the lists below filter on.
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
      // Keep the Tags page (and any other consumer) in step with a tag created from here.
      bumpTagsVersion()
      return tag
    } catch (error) {
      // In the runtime's words, so a name the tag rules refuse says why ("Keep the name to 50
      // characters or fewer."), and the name stays in the box to be shortened.
      console.error('Failed to create tag:', error)
      toast(plainMessage(error, "Couldn't create the tag. Try again."), 'error')
      return null
    }
  }

  const addFormTag = (tag: Tag) => {
    if (!formTags().some((t) => t.id === tag.id)) setFormTags([...formTags(), tag])
  }
  const removeFormTag = (id: number) => setFormTags(formTags().filter((t) => t.id !== id))
  /**
   * The tags this page offers, in the form, the filter bar and the bulk-tag modal: the active
   * profile's. A row is written to that profile, and neither runtime attaches another profile's
   * tag to it. The list is already the active profile's in both runtimes; this also covers the
   * moment after a profile switch, before the list has reloaded. The active profile is `activeId`,
   * the one the form writes to, known before the profile record is. Every tag in the list names
   * its owner: loadTags sees to that for what it loads, and createTagInline for what it creates.
   */
  const ownTags = createMemo(() => {
    const active = activeId()
    return tags().filter((tag) => tag.profile_id === active)
  })
  /** The profile's tags the form's transaction does not carry yet, offered to add in one click. */
  const unpickedTags = createMemo(() =>
    ownTags().filter((tag) => !formTags().some((t) => t.id === tag.id))
  )
  /** A chip shows the tag as the page's tag list has it now, so a rename elsewhere reaches it. */
  const currentTag = (tag: Tag): Tag => tags().find((t) => t.id === tag.id) ?? tag

  // Enter in the form's tag box. A name the profile already has attaches that tag, matched
  // regardless of case, and only a new name creates one: the Worker refuses a second tag of the
  // same name, and the local store would keep both. For the same reason a held-down Enter, which
  // repeats while the first create is still out, creates nothing more.
  let formTagCreating = false
  const addFormTagByName = async (input: HTMLInputElement) => {
    const name = input.value.trim()
    if (!name || formTagCreating) return
    let tag: Tag | null = ownTags().find((t) => t.name.toLowerCase() === name.toLowerCase()) ?? null
    if (!tag) {
      formTagCreating = true
      // Never throws: a failed create is reported there, and comes back as null.
      tag = await createTagInline(name)
      formTagCreating = false
    }
    if (!tag) return
    addFormTag(tag)
    // Only the name that was added comes out of the box. A create takes a round trip, and the
    // user may have typed the next name meanwhile; clearing that would throw it away.
    if (input.value.trim() === name) input.value = ''
  }

  // Handle filter changes
  const handleFilterChange = (filters: any) => {
    setSelectedCategories(filters.selectedCategories || [])
    setSelectedTags(filters.selectedTags || [])
    setCurrentPage(1)
    if (filters.dateRange) {
      setDateRange(filters.dateRange)
    }
    if (filters.selectedPreset) {
      setSelectedPreset(filters.selectedPreset)
      if (filters.selectedPreset !== 'custom' && filters.selectedPreset !== 'all') {
        applyDatePreset(filters.selectedPreset)
      } else if (filters.selectedPreset === 'all') {
        setDateRange({ from: '', to: '' })
      }
    }
  }

  // Handle pagination changes
  const handlePageChange = (page: number) => {
    setCurrentPage(page)
  }

  // Keep the selection a subset of the rows we actually hold.
  //
  // Deleting a ticked row with its own row-level delete button used to leave the id behind: the
  // bulk bar kept counting a row that was gone, and the next bulk action posted an id the server
  // no longer had, so it silently under-applied. Every call site that drops rows would have to
  // remember to unselect them — and the refetch paths cannot, since a profile switch or a
  // background re-fetch swaps the whole list out from under whatever was selected. One invariant
  // in one place instead.
  //
  // Deliberately intersected against transactions() — the full list — and NOT
  // filteredTransactions(). Filtering here is derived, so a row hidden by a filter or sitting on
  // another page is still selected on purpose; selecting across pages and then acting on the lot
  // is the point of the bulk bar. Returning `prev` unchanged keeps the same array reference, so
  // the common case does not notify.
  //
  // Load-bearing: this assumes transactions() holds EVERY row of the profile, which it does only
  // because refreshTransactions() calls api.getTransactions() with no arguments and the worker
  // appends no LIMIT without one. The endpoint does accept `limit` (and date/category/type/search
  // filters), so anyone who server-paginates or server-filters this list must revisit the line
  // below first — otherwise a row merely outside the fetched window reads as deleted and is
  // silently unselected.
  createEffect(() => {
    const present = new Set(transactions().map((t) => t.id))
    setSelectedTransactions((prev) =>
      prev.every((id) => present.has(id)) ? prev : prev.filter((id) => present.has(id))
    )
  })

  /**
   * The active profile's categories, by id, once the list is in; null before, when an entry's
   * category cannot be told from one that is gone.
   */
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

  /**
   * An entry of the active profile with no category, transfers aside: what Auto Categorize offers,
   * and what Getting started counts as needing one. One filed under a category the profile no
   * longer has counts (shared/uncategorised.ts): before #384 deleting a category left its entries
   * pointing at it, and the row shows no category. Until the list is in, only an entry with none.
   */
  const isUncategorisedEntry = (tx: Transaction): boolean => {
    if (tx.profile_id !== activeId()) return false
    const own = ownCategoryIds()
    return isUncategorised(tx, (id) => own === null || own.has(id))
  }

  // Calculate filtered results
  const filteredTransactions = createMemo(() => {
    const allTransactions = transactions()
    const excludedCatIds = traceExcludeExcluded()
      ? new Set(
          categories()
            .filter((c) => isExcludedCategory(c))
            .map((c) => c.id)
        )
      : null
    const selectedPids = traceNetTransfers() ? householdProfileIds() : []
    const nettedGroups =
      selectedPids.length > 1
        ? internalTransferGroupIds(
            allTransactions as Array<{ profile_id: number; transfer_group_id?: string | null }>,
            selectedPids
          )
        : null
    const filtered = allTransactions.filter((tx) => {
      if (uncategorisedOnly() && !isUncategorisedEntry(tx)) return false

      if (excludedCatIds && tx.category_id && excludedCatIds.has(tx.category_id)) {
        return false
      }

      if (nettedGroups && tx.transfer_group_id && nettedGroups.has(tx.transfer_group_id)) {
        return false
      }

      // Filter by type
      if (filterType() !== 'all' && tx.type !== filterType()) {
        return false
      }

      // Filter by the global focus period (replaces the old month/range controls)
      const pr = periodRange()
      if (pr && (tx.date < pr.from || tx.date > pr.to)) {
        return false
      }

      // Filter by search term
      const search = searchTerm().toLowerCase()
      if (
        search &&
        !tx.description.toLowerCase().includes(search) &&
        !tx.beneficiary?.toLowerCase().includes(search)
      ) {
        return false
      }

      // Filter by category
      if (selectedCategories().length > 0 && !selectedCategories().includes(tx.category_id || 0)) {
        return false
      }

      // Filter by account — matches money moving in or out of any selected account:
      // its own income/expense/transfer-out (account_id) plus transfers received (transfer_account_id).
      const acctIds = selectedAccountIds()
      if (
        acctIds.length > 0 &&
        !acctIds.includes(tx.account_id ?? -1) &&
        !acctIds.includes(tx.transfer_account_id ?? -1)
      ) {
        return false
      }

      // Filter by tag
      if (
        selectedTags().length > 0 &&
        (!tx.tags || !selectedTags().some((id) => tx.tags?.some((t) => t.id === id)))
      ) {
        return false
      }

      // Filter by reconciled status
      if (!showReconciled() && tx.reconciled) {
        return false
      }

      return true
    })

    // Apply sorting
    const field = sortField()
    const order = sortOrder()
    filtered.sort((a, b) => {
      let valA: string | number | undefined
      let valB: string | number | undefined

      switch (field) {
        case 'date':
          valA = a.date
          valB = b.date
          break
        case 'description':
          valA = a.description
          valB = b.description
          break
        case 'amount':
          valA = a.amount
          valB = b.amount
          break
        case 'category':
          valA = a.category_name ?? undefined
          valB = b.category_name ?? undefined
          break
        default:
          return 0
      }

      if (valA !== undefined && valB !== undefined) {
        if (typeof valA === 'string') {
          return order === 'asc'
            ? valA.localeCompare(valB as string)
            : (valB as string).localeCompare(valA)
        }
        if (typeof valA === 'number' && typeof valB === 'number') {
          return order === 'asc' ? (valA > valB ? 1 : -1) : valB > valA ? 1 : -1
        }
      }
      return 0
    })

    return filtered
  })

  // The active profile's uncategorized transactions, for Auto Categorize.
  //
  // Transfers are excluded: a transfer has no category BY DESIGN — money moving between two of
  // your own accounts is not spending — so listing them here filled the modal with rows that
  // could not, and should not, be categorized. Only imports create genuinely uncategorized rows
  // (a gated category name imports with category_id null); the app itself will not.
  //
  // So are other profiles' rows. With two profiles ticked the list covers the household, but an
  // edit is scoped to the profile in X-Profile-Id: another profile's row answers 404, as its
  // category would be refused for this one's.
  const uncategorizedTransactions = createMemo(() =>
    transactions().filter((tx) => isUncategorisedEntry(tx))
  )

  // Calculate paginated results
  const paginatedTransactions = createMemo(() => {
    const filtered = filteredTransactions()
    const start = (currentPage() - 1) * itemsPerPage()
    return filtered.slice(start, start + itemsPerPage())
  })

  // Page-level totals (defined after paginatedTransactions to avoid TDZ — createMemo runs eagerly).
  // Base-currency value, so mixed-currency pages total correctly.
  const pageIncome = createMemo(() =>
    paginatedTransactions()
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + Math.abs(txBaseValue(t)), 0)
  )
  const pageExpenses = createMemo(() =>
    paginatedTransactions()
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + Math.abs(txBaseValue(t)), 0)
  )
  const pageTotal = createMemo(() =>
    paginatedTransactions().reduce((s, t) => s + Math.abs(txBaseValue(t)), 0)
  )

  const totalPages = createMemo(() => Math.ceil(filteredTransactions().length / itemsPerPage()))

  const reconciledCount = createMemo(() => transactions().filter((t) => t.reconciled).length)

  // Auto-categorize handler
  // One write per call, NO reload here: the modal applies its batch as one write (asOneWrite), so
  // the list follows the counter once at the end. Reloading the whole list after every row turned
  // "Apply 50" into 50 full refetches.
  /** One Auto Categorize pick. A refusal is the modal's to report: it says how many did not save. */
  const handleAutoApplyCategory = async (transactionId: number, categoryId: number) => {
    await api.updateTransaction(transactionId, { category_id: categoryId })
  }

  // Refetches overlap once every write and every resume triggers one, and their answers can land
  // in any order. An older answer shown after a newer one would put back a row a later write
  // removed, so an answer is shown only if nothing asked for after it is on screen already.
  let listAsked = 0
  let listShown = 0
  // Whether no read has come back yet and the last one failed: then the page has nothing true to
  // show, and an empty list would claim there are no transactions. Only the open gate draws it, so
  // only where the gate can open is it written.
  const [firstReadFailed, setFirstReadFailed] = createSignal(false)

  // Refresh transactions handler — keeps existing data visible during background
  // re-fetches so mutations feel instant instead of replacing content with a spinner.
  const refreshTransactions = async () => {
    const asked = ++listAsked
    try {
      const data = (await api.getTransactions()) as any
      if (asked < listShown) return
      listShown = asked
      const transactionsData: any[] = Array.isArray(data) ? data : (data?.rows ?? [])
      setTransactions(transactionsData as unknown as Transaction[])
      if (REDESIGN_CAN_OPEN) setFirstReadFailed(false)
    } catch (error) {
      console.error('Failed to reload transactions:', error)
      if (REDESIGN_CAN_OPEN && listShown === 0) setFirstReadFailed(true)
    } finally {
      setInitialLoad(false)
    }
  }

  /** The page's heading: where focus goes when "Try again" leaves with focus on it. */
  let heading: HTMLHeadingElement | undefined
  /**
   * The heading, focusable from script from the moment focus may have to go there. It carries no
   * tabindex before that, so with the gate closed, where "Try again" is never drawn, it is as it was.
   */
  const headingForFocus = () => {
    if (heading && !heading.hasAttribute('tabindex')) heading.tabIndex = -1
    return heading
  }

  /** "Try again" after a first read that failed: the loading look while it reads. */
  const retryFirstRead = () => {
    setFirstReadFailed(false)
    setInitialLoad(true)
    void refreshTransactions()
  }

  // Apply date preset — recalculates date range from preset
  // The months are the person's: utils/period builds and prints them on the local calendar.
  const applyDatePreset = (preset: string) => {
    const now = new Date()

    switch (preset) {
      case 'month':
        setDateRange(toRange(fromPill('thisMonth', now), now))
        break
      case 'lastMonth':
        setDateRange(toRange(fromPill('lastMonth', now), now))
        break
      case 'year':
        setDateRange({ from: `${now.getFullYear()}-01-01`, to: `${now.getFullYear()}-12-31` })
        break
    }
    setCurrentPage(1)
  }

  /** What the form holds, to tell whether the person changed anything since it opened. */
  const formFields = () => ({
    ...txForm.values,
    tags: formTags().map((t) => t.id),
    receipt: selectedFile() !== null,
  })
  let formAtOpen: ReturnType<typeof formFields> | null = null
  const formHasChanges = () =>
    formAtOpen !== null && JSON.stringify(untrack(formFields)) !== JSON.stringify(formAtOpen)

  // A closed form starts over: no values, no marks, and a save still out no longer closes it.
  createEffect(() => {
    if (!isTransactionModalOpen()) {
      setFormId(null)
      openedRow = null
      untrack(() => {
        txForm.reset(blankTransaction(null))
      })
    }
  })

  const openTransactionModal = () => {
    // The form writes to the active profile: on one shared with the person as View only or Totals
    // only, say why instead (components/WriteGate.tsx). A quick entry's draft waiting for this
    // page lands here too.
    if (activeIsReadOnly()) {
      showReadOnlyNotice()
      return
    }
    setFormProfileId(activeId())
    setFormId(null)
    openedRow = null
    const account = defaultAccountId()
    txForm.reset(blankTransaction(account))
    accountToPreselect = account === null
    setFormTags([])
    formTagIdsAtOpen = []
    setShowAdvanced(false)
    setSelectedFile(null)
    setExistingReceipt(null)
    revokePreviewUrl()
    formAtOpen = untrack(formFields)
    setTransactionModalOpen(true)
  }

  // Expand Advanced when editing/copying a row that already uses any advanced field,
  // so existing data is never hidden behind the collapsed section.
  const hasAdvancedData = (t: Transaction) =>
    !!(
      t.beneficiary ||
      t.payor ||
      t.notes ||
      t.amount_local ||
      t.receipt_id ||
      t.tags?.length ||
      (t.currency && t.currency !== getLocalCurrency())
    )

  // Remembering the last account used speeds up adding many transactions in a row.
  // Scoped per profile so switching profiles doesn't carry the wrong account over.
  const lastAccountKey = () => `lastAccountId:${localStorage.getItem('currentProfileId') || '1'}`
  // Prefill the account for a fresh entry: last-used if it still exists, else the
  // first account (the de-facto primary), else none.
  const defaultAccountId = (): number | null => {
    const accs = formAccounts()
    if (accs.length === 0) return null
    const stored = parseInt(localStorage.getItem(lastAccountKey()) || '', 10)
    if (Number.isFinite(stored) && accs.some((a) => a.id === stored)) return stored
    return accs[0].id
  }
  /**
   * A new entry opened before the accounts were in had nothing to prefill. It gets the account it
   * would have opened with once they arrive, and only then: not over the Cash account the person
   * made from the form meanwhile, and not on a later reload, over whatever they picked since. The
   * form still counts as unchanged with it: the person did not choose it.
   */
  let accountToPreselect = false
  createEffect(
    on(
      formAccounts,
      (accs) => {
        if (!accountToPreselect || !isTransactionModalOpen() || accs.length === 0) return
        accountToPreselect = false
        const account = defaultAccountId()
        txForm.set('account_id', account)
        if (formAtOpen !== null) formAtOpen = { ...formAtOpen, account_id: account }
      },
      { defer: true }
    )
  )
  // The quick entry's "Transfer or more fields" leaves what was entered as a draft and comes here
  // (core/transactionDraft.ts): the form opens with it as a new entry once this page shows, and
  // the values count as the person's own changes. An account from the draft is a choice, which the
  // late prefill above must not overwrite.
  if (REDESIGN_CAN_OPEN) {
    const pageShown = usePageActive('transactions')
    createEffect(() => {
      if (!transactionDraftWaiting() || !pageShown()) return
      const draft = takeTransactionDraft()
      if (!draft) return
      untrack(() => {
        openTransactionModal()
        const values = draftValues(draft, txForm.values, activeId())
        if (values.account_id !== null) accountToPreselect = false
        txForm.reset(values)
      })
    })
  }

  // Create a starter "Cash" account inline when the user has none, then select it. A failure is
  // said under the account field, where the button is: the form is still open in front of it.
  const createCashAccount = async () => {
    try {
      const acc = await api.createAccount({
        name: 'Cash',
        type: 'cash',
        currency: getLocalCurrency(),
        balance: 0,
      } as unknown as Parameters<typeof api.createAccount>[0])
      // The account list follows the create on its own (apiFetch bumps the accounts counter, and
      // loadAccounts answers it), so it is not fetched again here, outside that loader.
      accountToPreselect = false
      txForm.set('account_id', acc.id)
    } catch (error) {
      console.error('Failed to create Cash account:', error)
      txForm.mark('account_id', plainMessage(error, TRANSACTION_FORM_MESSAGES.cash))
    }
  }

  const handleEditTransaction = (transaction: Transaction) => {
    if (activeIsReadOnly()) {
      showReadOnlyNotice()
      return
    }
    setFormProfileId(transaction.profile_id ?? activeId())
    accountToPreselect = false
    setFormId(transaction.id.toString())
    openedRow = transaction
    // The row's own values, its exchange rate among them (transactionValues).
    txForm.reset(transactionValues(transaction))
    setFormTags(transaction.tags ?? [])
    formTagIdsAtOpen = (transaction.tags ?? []).map((t) => t.id)
    setShowAdvanced(hasAdvancedData(transaction))
    setSelectedFile(null)
    setExistingReceipt(null)
    revokePreviewUrl()
    formAtOpen = untrack(formFields)
    setTransactionModalOpen(true)
    // Show the already-attached receipt in the modal (async; modal opens immediately)
    if (typeof transaction.receipt_id === 'number') {
      void (async () => {
        try {
          const receipt = (await api.getReceipt(transaction.receipt_id!)) as Receipt
          const url = await loadReceiptBlobUrl(receipt.id)
          setExistingReceipt(receipt)
          setReceiptPreviewUrl(url)
        } catch (error) {
          console.error('Failed to load existing receipt:', error)
        }
      })()
    }
  }

  // Duplicate a row: prefill the add modal from an existing transaction so the user can
  // quickly log a similar one (tweak the amount, keep the rest). This is a NEW record —
  // formId stays null so submit creates instead of updates, and the receipt (which belongs
  // to the original row) is intentionally not carried over. Its tags do carry over, like its
  // category, since they describe the kind of transaction; the copy has none of them until Save
  // attaches them.
  const handleCopyTransaction = (transaction: Transaction) => {
    if (activeIsReadOnly()) {
      showReadOnlyNotice()
      return
    }
    setFormProfileId(activeId())
    accountToPreselect = false
    setFormId(null)
    openedRow = null
    // A copy is a new entry at an exchange rate of 1, as it always was.
    txForm.reset({ ...transactionValues(transaction), exchange_rate: '1' })
    setFormTags(transaction.tags ?? [])
    formTagIdsAtOpen = []
    setShowAdvanced(hasAdvancedData(transaction))
    setSelectedFile(null)
    setExistingReceipt(null)
    revokePreviewUrl()
    formAtOpen = untrack(formFields)
    setTransactionModalOpen(true)
  }

  /** A type button. The categories offered change with the type, so the one picked goes. */
  const chooseType = (next: TransactionType) => {
    txForm.set('type', next)
    txForm.set('category_id', null)
  }

  /**
   * The form's `send`: the row, then its tags and its receipt, as one write, so the list follows
   * the counters they bump and refetches once, after all of them. It throws to refuse, and the kit
   * puts the reason under the field it is about. It answers whether the tags were saved.
   */
  const saveTransaction = async (values: TransactionFormValues): Promise<boolean> => {
    const txId = formId()
    const tagIds = formTags().map((t) => t.id)
    const tagIdsAtOpen = formTagIdsAtOpen
    const file = selectedFile()
    const body = transactionBody(values)
    let tagsSaved: boolean
    try {
      tagsSaved = await asOneWrite(async () => {
        let savedId: number
        if (txId) {
          savedId = parseInt(txId)
          const data = body as Parameters<typeof api.updateTransaction>[1]
          const done = await withCheckChange((confirmCheckChange) =>
            confirmCheckChange
              ? api.updateTransaction(savedId, data, { confirmCheckChange })
              : api.updateTransaction(savedId, data)
          )
          // The person kept their check: the form stays open, with this said under it.
          if (done.kept) throw new ApiError(409, CHECK_KEPT)
        } else {
          const created = await api.createTransaction(
            body as Parameters<typeof api.createTransaction>[0]
          )
          savedId = (created as any).id ?? (created as any).transaction_id ?? 0
        }

        // The tags go as the row's whole set, and only when the form changed them, so an edit
        // that left them alone is still one request. A failure here does not fail the save: the
        // row is saved, and keeping the form open would invite a second Save that creates a new
        // row twice.
        let tagsOk = true
        const tagsChanged =
          tagIds.length !== tagIdsAtOpen.length || tagIds.some((id) => !tagIdsAtOpen.includes(id))
        if (tagsChanged && savedId) {
          try {
            // A new row can already carry tags the form never showed: auto-apply tag rules tag it
            // as it is created, in both runtimes. The set replaces the row's, so the form's tags
            // go on top of those rather than over them. An edit showed the row's tags, so there
            // the form's set is the whole set.
            let setIds = tagIds
            if (!txId) {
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
      console.error('Failed to save transaction:', error)
      // 409: the row moved under us. Another device edited or deleted it between this form
      // opening and Save. The refusal is only useful if the screen catches up to what is
      // actually there, so pull it in; the form stays open with the person's typing intact.
      if (errorStatus(error) === 409) await refreshTransactions()
      throw error
    }
    // The save happened, whatever the dialog does from here: it may have been closed and opened
    // again while the save was out. So the toast and the account to offer next are said now.
    if (tagsSaved) toast(savedMessage(values.description, txId !== null), 'success')
    else toast('Transaction saved, but its tags could not be saved', 'warning')
    if (values.account_id !== null) {
      localStorage.setItem(lastAccountKey(), String(values.account_id))
    }
    return tagsSaved
  }

  /** The form's `saved`: close the dialog that sent, and let go of its receipt preview. */
  const closeAfterSave = () => {
    setTransactionModalOpen(false)
    setSelectedFile(null)
    setExistingReceipt(null)
    revokePreviewUrl()
  }

  /**
   * A switch of the active profile closes the form. It writes to the profile it opened for, and
   * saved after a switch it would go out as the profile switched to: refused for the entry's
   * category and account, and answered 404 for an edit of the row. When that loses changes the
   * person made, a toast says so and names the profile to go back to. `activeId` changes only when
   * the active profile does, so the other notices that bump profileVersion (a quick-add saved, a
   * household edited) leave an open form alone.
   */
  createEffect(
    on(
      activeId,
      (active) => {
        if (!isTransactionModalOpen() || active === formProfileId()) return
        const lost = formHasChanges()
        const editing = formId() !== null
        const owner = state.profiles.find((p) => p.id === formProfileId())?.name
        setTransactionModalOpen(false)
        if (lost) toast(unsavedOnSwitch(editing, owner), 'warning')
      },
      { defer: true }
    )
  )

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

  /**
   * Apply standardized deep-link filters (`#transactions?from=...&to=...&type=...&categoryId=...&accountId=...&tag=...&trace=...`).
   * Runs both at mount and on `hashchange` (because keep-alive keeps Transactions mounted across navigations).
   */
  const applyStandardHashFilters = (_fromHashChange: boolean) => {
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

  const clearTraceFilters = () => {
    pendingHashFilter = null
    batch(() => {
      setFilterType('all')
      setSelectedCategories([])
      setSelectedAccountIds([])
      setSelectedTags([])
      setUncategorisedOnly(false)
      setTraceRangeOverride(null)
      setTraceExcludeExcluded(false)
      setTraceNetTransfers(false)
      setSearchTerm('')
      setPeriodWidenedFor(null)
      setTraceBannerLabel(null)
      setCurrentPage(1)
    })
    history.replaceState(history.state, '', '#transactions')
  }

  /**
   * Adopt a `?tag=<id>` filter from the URL hash. Called after the initial tag load
   * and on `hashchange` so unknown ids are ignored rather than producing an empty list.
   */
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

  onMount(() => {
    applyStandardHashFilters(false)
  })

  const handleTagHashChange = () => {
    applyStandardHashFilters(true)
  }
  window.addEventListener('hashchange', handleTagHashChange)
  onCleanup(() => {
    window.removeEventListener('hashchange', handleTagHashChange)
  })

  /**
   * Getting started's step for entries with no category links here as
   * `#transactions?uncategorised=1`. The list then shows what the step counted, from all time,
   * until "Show every entry" in the note above it: every other filter is cleared (type, search,
   * category, account, tag, and reconciled entries hidden), or a filter left from earlier would
   * narrow the list below the step's count, a category filter down to nothing. Pages stay mounted
   * once visited, so a later link arrives as a hashchange.
   */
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
  onMount(showUncategorisedFromLink)
  window.addEventListener('hashchange', showUncategorisedFromLink)
  onCleanup(() => {
    window.removeEventListener('hashchange', showUncategorisedFromLink)
  })

  /**
   * Adopt a `?category=<name>` or `?categoryId=<id>` filter from the URL hash.
   * First load only — see loadCategories.
   */
  const applyCategoryFromHash = (known: Category[]) => {
    const parsed = pendingHashFilter ?? parseTransactionFilterHash(window.location.hash)
    if (!parsed) return
    const ids = resolveCategoryFilter(parsed, known)
    if (ids && ids.length > 0) setSelectedCategories(ids)
  }

  /**
   * Adopt an `?account=<id>` or `?accountId=<id>` filter from the URL hash.
   * Unknown ids are dropped. First load only — see loadAccounts.
   */
  const applyAccountFromHash = (known: Array<{ id: number }>) => {
    const parsed = pendingHashFilter ?? parseTransactionFilterHash(window.location.hash)
    if (!parsed) return
    const ids = resolveAccountFilter(parsed, known)
    if (ids && ids.length > 0) setSelectedAccountIds(ids)
  }

  // The URL filters are a boot concern: they translate the link the user arrived on into filter
  // state. A refetch must not re-apply them, or every category someone adds elsewhere would yank
  // the filter back to whatever the address bar still says.
  let categoryHashApplied = false
  let accountHashApplied = false

  /** The profiles a read asks for now. Followed on every profile notice, as activeId is. */
  const scopeNow = createMemo(
    on([() => state.profileVersion, () => state.currentProfile?.id], () => profileReadScope())
  )
  /**
   * The profiles the account list on screen is the answer for: null until one has come in. The
   * empty list a failed load leaves is not an answer.
   */
  const [accountsAnsweredFor, setAccountsAnsweredFor] = createSignal<string | null>(null)
  /** The profiles the newest account read failed for. Cleared when another read is sent. */
  const [accountsFailedFor, setAccountsFailedFor] = createSignal<string | null>(null)
  /**
   * Whether the form's empty account list means "no accounts", rather than "not in yet". Only
   * then does it offer to create a Cash account: while the list loads, or after a switch until
   * the profile switched to has its own in, it says the accounts are loading.
   */
  const accountsAreIn = () => accountsAnsweredFor() === scopeNow()
  /**
   * The read for the profiles asked for now failed, with nothing of theirs on screen: the form
   * says the accounts did not load and offers to try again, rather than "Loading accounts…" for as
   * long as the page stays open. No Cash account is offered then either: the profile may have
   * accounts that simply did not arrive.
   */
  const accountsFailed = () => !accountsAreIn() && accountsFailedFor() === scopeNow()
  /** The account field, which takes focus when its "Try again" goes while holding it. */
  let accountField: HTMLDivElement | undefined

  // The two lists below load the way the transaction list does (listAsked/listShown): refetches
  // overlap once every write, switch and resume triggers one, and an older answer shown after a
  // newer one would put back a list that a later write or a switch replaced. So an answer is shown
  // only if nothing asked for after it is on screen already. `…ShownFor` is the scope the list on
  // screen was asked for.
  let categoriesAsked = 0
  let categoriesShown = 0
  let categoriesShownFor = ''
  let accountsAsked = 0
  let accountsShown = 0
  let accountsShownFor = ''

  /**
   * Load the category list backing the filter bar, the bulk-category modal and — the one that
   * mattered — the add/edit transaction form's type dropdown.
   *
   * This used to be a bare `onMount` fetch, so the list this page showed was whatever existed the
   * first time the page was opened. Pages stay mounted (#317), so a category created afterwards
   * on Categories, Budgets, Bills or Goals never appeared here, and neither did the right list
   * after a profile switch; only a browser reload fixed it. It is now driven by the effect below.
   *
   * A failed load keeps the list on screen while it is the one asked for: a dropped refresh should
   * not empty a dropdown the user is looking at. After a profile switch the list on screen is
   * another profile's, and a failed load clears it rather than leave it looking current.
   */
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

  /** Load the account list for the filter bar and the transaction form. See loadCategories. */
  const loadAccounts = async () => {
    const asked = ++accountsAsked
    const scope = profileReadScope()
    // Until this read answers, the field says the accounts are loading, a retry included.
    setAccountsFailedFor(null)
    try {
      const acctData = await api.getAccounts()
      if (!Array.isArray(acctData)) throw new TypeError('The account list is not a list')
      if (asked < accountsShown) return
      accountsShown = asked
      accountsShownFor = scope
      setAccounts(acctData as any[])
      setAccountsAnsweredFor(scope)
      if (!accountHashApplied) {
        accountHashApplied = true
        applyAccountFromHash(acctData as Array<{ id: number }>)
      }
    } catch {
      // The newest read failed: an older one's failure says nothing while a newer read is out.
      if (asked === accountsAsked) setAccountsFailedFor(scope)
      if (asked < accountsShown || accountsShownFor === scope) return
      accountsShown = asked
      accountsShownFor = scope
      setAccounts([])
    }
  }

  // Categories and accounts follow BOTH the active profile and any write to them from anywhere in
  // the app — `entityVersion` is bumped in apiFetch for every successful mutation, in either
  // storage mode (core/dataVersions.ts). refetchOnActive performs the initial load too, so there
  // is no onMount fetch here to double it, and a hidden page defers its refetch until it is shown.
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

  // The list under the period bar: its notes, its totals, the table and its pages. With the
  // redesign gate open it gives way to the two starting states (a first read that failed, a
  // profile with nothing in it yet); a production build with the gate closed draws it as it
  // always has, and has none of those states.
  const transactionList = () => (
    <>
      {/* We changed the focus period on the user's behalf when they arrived from a tag with
          nothing in the current month. Silently showing a different window than the period bar
          last said would be worse than saying so. */}
      <Show when={periodWidenedFor()}>
        {(tagName) => (
          <div class={styles.periodWidenedNote} data-test-id="period-widened-note">
            <span>
              No <strong>{tagName()}</strong> transactions in that month — showing{' '}
              <strong>all time</strong>.
            </span>
            <button
              class={styles.periodWidenedDismiss}
              type="button"
              onClick={() => setPeriodWidenedFor(null)}
            >
              Dismiss
            </button>
          </div>
        )}
      </Show>

      <Show when={traceBannerLabel()}>
        {(label) => (
          <div
            class={styles.periodWidenedNote}
            data-test-id="transactions-trace-banner"
            role="status"
          >
            <span>
              Filtered from Trace: <strong>{label()}</strong>
            </span>
            <button
              class={styles.periodWidenedDismiss}
              type="button"
              data-test-id="transactions-trace-clear"
              onClick={clearTraceFilters}
            >
              Clear
            </button>
          </div>
        )}
      </Show>

      <Show when={uncategorisedOnly()}>
        <div class={styles.periodWidenedNote} data-test-id="uncategorised-note">
          <span>{uncategorisedNote(filteredTransactions().length)}</span>
          <button
            class={styles.periodWidenedDismiss}
            type="button"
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

      {/* Page Summary (top) */}
      <TransactionSummaryBar
        totalAmount={pageTotal()}
        totalIncome={pageIncome()}
        totalExpenses={pageExpenses()}
        netBalance={pageIncome() - pageExpenses()}
        transactionCount={paginatedTransactions().length}
        label={`Page ${currentPage()} of ${totalPages()}`}
        variant="page"
      />

      {/* Top Pagination */}
      {totalPages() > 1 && (
        <div data-test-id="transactions-pagination">
          <Pagination
            currentPage={currentPage()}
            totalPages={totalPages()}
            itemsPerPage={itemsPerPage()}
            totalItems={filteredTransactions().length}
            onPageChange={handlePageChange}
          />
        </div>
      )}
      <TransactionTable
        transactions={paginatedTransactions()}
        accounts={accounts()}
        // The id every write goes out as, so a row is editable here exactly when its save can land.
        activeProfileId={activeId()}
        readOnlyReason={readOnlyReason()}
        selectedTransactions={selectedTransactions()}
        onSelectionChange={handleSelectionChange}
        onSort={handleSortChange}
        sortField={sortField()}
        sortOrder={sortOrder()}
        onEdit={handleEditTransaction}
        onCopy={handleCopyTransaction}
        onDelete={handleDeleteTransaction}
        onViewReceipt={(t) => void openReceiptForTransaction(t)}
      />
      {/* Page Summary (bottom) */}
      <TransactionSummaryBar
        totalAmount={pageTotal()}
        totalIncome={pageIncome()}
        totalExpenses={pageExpenses()}
        netBalance={pageIncome() - pageExpenses()}
        transactionCount={paginatedTransactions().length}
        label={`Page ${currentPage()} of ${totalPages()}`}
        variant="page"
      />
      {totalPages() > 1 && (
        <Pagination
          currentPage={currentPage()}
          totalPages={totalPages()}
          itemsPerPage={itemsPerPage()}
          totalItems={filteredTransactions().length}
          onPageChange={handlePageChange}
        />
      )}
    </>
  )

  return (
    <div
      class={`page page-transactions page-enter ${styles.transactionsPage}`}
      data-test-id="page-transactions"
    >
      <div class={styles.pageHeader}>
        <h1 ref={heading} data-test-id="transactions-header" data-tour="transactions-header">
          Transactions
        </h1>
        <Show when={(!REDESIGN_CAN_OPEN || headerAddsShown()) && !activeIsReadOnly()}>
          <div class={styles.tableActions} data-test-id="transactions-actions">
            <button
              class={`${styles.btnPrimary} ${styles.btnSm}`}
              onClick={openTransactionModal}
              data-test-id="add-transaction-btn"
              data-tour="transactions-add"
            >
              <svg
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              Add
            </button>
            <button
              class={`${styles.btnSecondary} ${styles.btnSm}`}
              onClick={() => setAutoCategorizeModalOpen(true)}
            >
              <svg
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
              Auto
            </button>
            <button
              class={`${styles.btnSecondary} ${styles.btnSm}`}
              onClick={() => setReconciliationModalOpen(true)}
              disabled={selectedTransactions().length === 0}
            >
              <svg
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2" />
                <rect x="8" y="2" width="8" height="4" rx="1" />
              </svg>
              Reconcile
            </button>
          </div>
        </Show>
      </div>

      {/* Global period navigator */}
      <PeriodBar class={styles.periodBarSlot} />

      {/* Filter Bar — everything in one row */}
      <FilterBar
        hideDateControls
        categories={categories() as any}
        tags={ownTags() as any}
        accounts={accounts() as any}
        selectedCategories={selectedCategories()}
        selectedTags={selectedTags()}
        selectedAccountIds={selectedAccountIds()}
        dateRange={dateRange()}
        selectedPreset={selectedPreset()}
        showReconciled={showReconciled()}
        reconciledCount={reconciledCount()}
        onToggleReconciled={() => setShowReconciled(!showReconciled())}
        onCategoryChange={(ids) => {
          setSelectedCategories(ids)
          setCurrentPage(1)
        }}
        onAccountChange={(ids) => {
          setSelectedAccountIds(ids)
          setCurrentPage(1)
        }}
        searchTerm={searchTerm()}
        onSearchChange={(t) => setSearchTerm(t)}
        filterType={filterType()}
        onFilterTypeChange={(t) => {
          setFilterType(t)
          setCurrentPage(1)
        }}
        // With the redesign gate open the header's tools are gone: Auto-categorize comes here,
        // and Reconcile stays on the selection bar ("Mark Reconciled" opens the same dialog).
        onAutoCategorize={
          REDESIGN_CAN_OPEN && !headerAddsShown() && !activeIsReadOnly()
            ? () => setAutoCategorizeModalOpen(true)
            : undefined
        }
        labelledTools={REDESIGN_CAN_OPEN && !headerAddsShown()}
        onChange={handleFilterChange}
      />

      {/* Period Summary Bar */}
      <div data-test-id="transactions-summary">
        <TransactionSummaryBar
          totalAmount={totalAmount()}
          totalIncome={totalIncome()}
          totalExpenses={totalExpenses()}
          netBalance={netBalance()}
          transactionCount={filteredTransactions().length}
          label={periodLabel()}
        />
      </div>

      {/* Bulk Action Bar */}
      <BulkActionBar
        selectedCount={selectedTransactions().length}
        categories={activeCategories()}
        tags={ownTags()}
        onClearSelection={() => setSelectedTransactions([])}
        onDeleteSelected={handleBulkDelete}
        onReconcileSelected={handleBulkReconcile}
        onChangeCategory={handleBulkChangeCategory}
        onChangeType={handleBulkChangeType}
        onApplyTags={handleBulkApplyTags}
        onCreateTag={createTagInline}
      />

      {/* Recurring Transactions */}
      <RecurringSection categories={activeCategories()} accounts={activeAccounts()} />

      {/* Transaction Modal. It stays in the page when closed, so it is modal only while open: an
          open dialog sends a phone's toasts to the top (Toast.module.css). */}
      <div
        ref={txModalRef}
        class={`${styles.modalOverlay} ${isTransactionModalOpen() ? styles.show : ''}`}
        data-test-id="tx-modal"
        role="dialog"
        aria-modal={isTransactionModalOpen() ? 'true' : undefined}
        onclick={() => {
          _closeModals()
        }}
      >
        <div
          class={styles.modal}
          onclick={(e) => {
            e.stopPropagation()
          }}
        >
          <div class={styles.modalHeader}>
            <div class={styles.modalTitle} id="tx-modal-title">
              {formId() ? 'Edit Transaction' : 'Add Transaction'}
            </div>
            <button class={styles.btnGhost} onclick={_closeModals as any} aria-label="Close modal">
              <svg width="20" height="20" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <div class={styles.modalBody}>
            <form id="tx-form" {...txForm.attrs}>
              <FormNotice form={txForm} testId="tx-form-notice" />
              <input type="hidden" value={formId() ?? ''} />
              <Field
                form={txForm}
                name="type"
                label="Type"
                group
                class={styles.formGroup}
                labelClass={styles.formLabel}
                tip={
                  <InfoTip text="Expense = money leaving an account. Income = money arriving. Transfer = moving money between two of your own accounts (counts as neither spending nor earning)." />
                }
              >
                {(control) => (
                  <div {...control} class={styles.typeSelector} data-test-id="tx-type-selector">
                    <button
                      type="button"
                      data-test-id="tx-type-expense"
                      class={`${styles.expense} ${type() === 'expense' ? styles.active : ''}`}
                      onClick={() => {
                        chooseType('expense')
                      }}
                    >
                      Expense
                    </button>
                    <button
                      type="button"
                      data-test-id="tx-type-income"
                      class={`${styles.income} ${type() === 'income' ? styles.active : ''}`}
                      onClick={() => {
                        chooseType('income')
                      }}
                    >
                      Income
                    </button>
                    <button
                      type="button"
                      data-test-id="tx-type-transfer"
                      class={`${styles.transfer} ${type() === 'transfer' ? styles.active : ''}`}
                      onClick={() => {
                        chooseType('transfer')
                      }}
                    >
                      Transfer
                    </button>
                  </div>
                )}
              </Field>
              <Field
                form={txForm}
                name="description"
                label="Description"
                class={styles.formGroup}
                labelClass={styles.formLabel}
                tip={
                  <InfoTip text="A short label for this entry (e.g. 'Weekly groceries', 'March salary'). Shown in lists and used by search and auto-categorization rules." />
                }
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={styles.formControl}
                    data-test-id="tx-description"
                    value={txForm.values.description}
                    onInput={(e) => txForm.set('description', e.currentTarget.value)}
                    required
                  />
                )}
              </Field>
              <div class={styles.formRow}>
                <Field
                  form={txForm}
                  name="amount"
                  label="Amount"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                  tip={
                    <InfoTip text="How much money moved, as a positive number. The Type sets the direction — expense subtracts from the account, income adds to it." />
                  }
                >
                  {(control) => (
                    <input
                      {...control}
                      type="number"
                      step="0.01"
                      class={styles.formControl}
                      data-test-id="tx-amount"
                      value={txForm.values.amount}
                      onInput={(e) => txForm.set('amount', e.currentTarget.value)}
                      required
                    />
                  )}
                </Field>
                <Field
                  form={txForm}
                  name="currency"
                  label="Currency"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                  tip={
                    <InfoTip text="The currency the Amount is in — defaults to your local currency. Only change it for a foreign-currency transaction, then fill 'Amount in local currency' under Advanced so all balances stay comparable." />
                  }
                >
                  {(control) => (
                    <select
                      {...control}
                      class={styles.formControl}
                      data-test-id="tx-currency"
                      value={txForm.values.currency}
                      onInput={(e) => txForm.set('currency', e.currentTarget.value)}
                    >
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="GBP">GBP</option>
                      <option value="JPY">JPY</option>
                      <option value="CAD">CAD</option>
                      <option value="AUD">AUD</option>
                      <option value="CHF">CHF</option>
                      <option value="CNY">CNY</option>
                      <option value="INR">INR</option>
                    </select>
                  )}
                </Field>
              </div>
              <div class={styles.formRow}>
                <Field
                  form={txForm}
                  name="date"
                  label="Date"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                  tip={
                    <InfoTip text="When the transaction happened. Drives every time-based view — monthly trends, this-month totals, budgets and the calendar heatmap." />
                  }
                >
                  {(control) => (
                    <input
                      {...control}
                      type="date"
                      class={styles.formControl}
                      data-test-id="tx-date"
                      value={txForm.values.date}
                      onInput={(e) => txForm.set('date', e.currentTarget.value)}
                      required
                    />
                  )}
                </Field>
                <Show
                  when={type() !== 'transfer'}
                  fallback={
                    <Field
                      form={txForm}
                      name="transfer_account_id"
                      label="To account"
                      class={styles.formGroup}
                      labelClass={styles.formLabel}
                      tip={
                        <InfoTip text="The account the transfer moves money INTO. With the From account below, the transfer debits one and credits the other — no income/expense is recorded." />
                      }
                    >
                      {(control) => (
                        <select
                          {...control}
                          class={styles.formControl}
                          data-test-id="tx-transfer-account"
                          value={txForm.values.transfer_account_id ?? ''}
                          onInput={(e) => {
                            const val = e.currentTarget.value
                            txForm.set('transfer_account_id', val ? parseInt(val) : null)
                          }}
                        >
                          <option value="">Select destination...</option>
                          <For each={formAccounts()}>
                            {(acct) => (
                              <option
                                value={String(acct.id)}
                                selected={acct.id === txForm.values.transfer_account_id}
                              >
                                {acct.name}
                              </option>
                            )}
                          </For>
                        </select>
                      )}
                    </Field>
                  }
                >
                  <Field
                    form={txForm}
                    name="category_id"
                    label="Category"
                    class={styles.formGroup}
                    labelClass={styles.formLabel}
                    tip={
                      <InfoTip text="What kind of spending or income this is (Groceries, Salary, ...). Powers category breakdowns and budgets. Required for income and expense." />
                    }
                  >
                    {(control) => (
                      <select
                        {...control}
                        class={styles.formControl}
                        data-test-id="tx-category"
                        value={txForm.values.category_id ?? ''}
                        onChange={(e) => {
                          const value = e.currentTarget.value
                          txForm.set('category_id', value !== '' ? parseInt(value) : null)
                        }}
                      >
                        <option value="">Uncategorized</option>
                        <For each={filteredCategories()}>
                          {(cat) => (
                            <option value={cat.id} selected={cat.id === txForm.values.category_id}>
                              {cat.name}
                            </option>
                          )}
                        </For>
                      </select>
                    )}
                  </Field>
                </Show>
              </div>
              <div ref={accountField} tabindex="-1">
                <Field
                  form={txForm}
                  name="account_id"
                  // With no accounts to choose from, the field is the line that says so and its
                  // button: labelled as a group, so the label cannot press the button.
                  group={formAccounts().length === 0}
                  label={
                    <>
                      {type() === 'transfer' ? 'From account' : 'Account'}
                      {type() !== 'transfer' && <span style="color: var(--danger-text)"> *</span>}
                    </>
                  }
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                  tip={
                    <InfoTip text="Which of YOUR accounts the money moved out of (expense / transfer From) or into (income). Links the entry to a real balance so per-account totals and net worth stay accurate. Required for income and expense." />
                  }
                >
                  {(control) => (
                    <Show
                      when={formAccounts().length > 0}
                      fallback={
                        <div {...control}>
                          <Switch
                            fallback={
                              <select
                                class={styles.formControl}
                                data-test-id="tx-account-loading"
                                disabled
                              >
                                <option>Loading accounts…</option>
                              </select>
                            }
                          >
                            <Match when={accountsFailed()}>
                              <AccountsDidNotLoad
                                onRetry={() => void loadAccounts()}
                                focusTarget={() => accountField}
                              />
                            </Match>
                            <Match when={accountsAreIn()}>
                              <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 4px 0">
                                <span style="font-size: 13px; color: var(--text-secondary)">
                                  No accounts yet.
                                </span>
                                <button
                                  type="button"
                                  data-test-id="tx-create-cash-account"
                                  onClick={() => void createCashAccount()}
                                  style="padding: 6px 12px; background: var(--primary); color: var(--on-primary); border: none; border-radius: 8px; cursor: pointer; font-size: 13px; font-weight: 500"
                                >
                                  Create a "Cash" account
                                </button>
                              </div>
                            </Match>
                          </Switch>
                        </div>
                      }
                    >
                      <select
                        {...control}
                        class={styles.formControl}
                        data-test-id="tx-account"
                        value={txForm.values.account_id ?? ''}
                        onInput={(e) => {
                          const val = e.currentTarget.value
                          txForm.set('account_id', val ? parseInt(val) : null)
                        }}
                      >
                        <option value="">Select account...</option>
                        <For each={formAccounts()}>
                          {(acct) => (
                            <option
                              value={String(acct.id)}
                              selected={acct.id === txForm.values.account_id}
                            >
                              {acct.name} ({accountTypeBadge(acct.type)})
                            </option>
                          )}
                        </For>
                      </select>
                    </Show>
                  )}
                </Field>
              </div>

              <button
                type="button"
                data-test-id="tx-advanced-toggle"
                onClick={() => setShowAdvanced(!showAdvanced())}
                style="display: inline-flex; align-items: center; gap: 6px; background: none; border: none; padding: 8px 0; margin: 4px 0; color: var(--primary-text); cursor: pointer; font-size: 13px; font-weight: 500"
              >
                <svg
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                  style={{
                    transform: showAdvanced() ? 'rotate(90deg)' : 'none',
                    transition: 'transform 0.15s',
                  }}
                >
                  <path d="M9 18l6-6-6-6" />
                </svg>
                {showAdvanced() ? 'Hide advanced options' : 'Show advanced options'}
              </button>

              <Show when={showAdvanced()}>
                <div class={`${styles.formGroup} ${styles.txTagSelector}`}>
                  <label class={styles.formLabel}>
                    Tags
                    <InfoTip text="Free-form labels you can attach to any transaction (e.g. tax-deductible, vacation, reimbursable) to slice reports beyond a single category." />
                  </label>
                  <Show when={formTags().length > 0}>
                    <div class={styles.txTagChips} data-test-id="tx-tag-chips">
                      <For each={formTags()}>
                        {(tag) => (
                          <span class={styles.txTagChip} data-test-id="tx-tag-chip">
                            <span
                              class={styles.txTagChipDot}
                              style={{ background: currentTag(tag).color || 'var(--primary)' }}
                            />
                            {currentTag(tag).name}
                            <button
                              type="button"
                              class={styles.txTagChipRemove}
                              aria-label={`Remove tag ${currentTag(tag).name}`}
                              title="Remove tag"
                              onClick={() => removeFormTag(tag.id)}
                            >
                              <svg
                                width="12"
                                height="12"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                viewBox="0 0 24 24"
                              >
                                <path d="M6 18L18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </span>
                        )}
                      </For>
                    </div>
                  </Show>
                  <Show when={unpickedTags().length > 0}>
                    <div class={styles.txTagOptions} data-test-id="tx-tag-options">
                      <For each={unpickedTags()}>
                        {(tag) => (
                          <button
                            type="button"
                            class={styles.txTagOption}
                            title="Add tag"
                            aria-label={`Add tag ${tag.name}`}
                            onClick={() => {
                              addFormTag(tag)
                            }}
                          >
                            <svg
                              width="12"
                              height="12"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              viewBox="0 0 24 24"
                            >
                              <path d="M12 5v14M5 12h14" />
                            </svg>
                            {tag.name}
                          </button>
                        )}
                      </For>
                    </div>
                  </Show>
                  <div class={styles.txTagInputRow}>
                    <input
                      type="text"
                      class={styles.txTagNewInput}
                      data-test-id="tx-tag-new-input"
                      placeholder="Type tag name, press Enter to add..."
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void addFormTagByName(e.currentTarget)
                        }
                      }}
                    />
                  </div>
                </div>
                <div class={styles.formRow}>
                  <Field
                    form={txForm}
                    name="beneficiary"
                    label="Beneficiary"
                    class={styles.formGroup}
                    labelClass={styles.formLabel}
                    tip={
                      <InfoTip text="Who you paid (the payee). Feeds the Counterparties view so you can see totals per merchant or person." />
                    }
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="text"
                        class={styles.formControl}
                        data-test-id="tx-beneficiary"
                        placeholder="Who you paid"
                        value={txForm.values.beneficiary}
                        onInput={(e) => txForm.set('beneficiary', e.currentTarget.value)}
                      />
                    )}
                  </Field>
                  <Field
                    form={txForm}
                    name="payor"
                    label="Payor"
                    class={styles.formGroup}
                    labelClass={styles.formLabel}
                    tip={
                      <InfoTip text="Who paid you (the source of income). Feeds the Counterparties view." />
                    }
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="text"
                        class={styles.formControl}
                        data-test-id="tx-payor"
                        placeholder="Who paid you"
                        value={txForm.values.payor}
                        onInput={(e) => txForm.set('payor', e.currentTarget.value)}
                      />
                    )}
                  </Field>
                </div>
                <div class={styles.formRow}>
                  <Field
                    form={txForm}
                    name="amount_local"
                    label="Amount in Local Currency"
                    class={styles.formGroup}
                    labelClass={styles.formLabel}
                    tip={
                      <InfoTip text="This transaction's value converted to your local currency. All balances and reports use this so foreign-currency rows add up correctly. Leave blank if the Amount is already in your local currency." />
                    }
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="number"
                        step="0.01"
                        class={styles.formControl}
                        data-test-id="tx-amount-local"
                        value={txForm.values.amount_local}
                        onInput={(e) => txForm.set('amount_local', e.currentTarget.value)}
                      />
                    )}
                  </Field>
                  <Field
                    form={txForm}
                    name="exchange_rate"
                    label="Exchange Rate"
                    class={styles.formGroup}
                    labelClass={styles.formLabel}
                    tip={
                      <InfoTip text="Optional record of the rate used (foreign amount x rate = local amount). Informational only — the 'Amount in local currency' above is what balances actually use." />
                    }
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="number"
                        step="0.0001"
                        class={styles.formControl}
                        data-test-id="tx-exchange-rate"
                        value={txForm.values.exchange_rate}
                        onInput={(e) => txForm.set('exchange_rate', e.currentTarget.value)}
                      />
                    )}
                  </Field>
                </div>
                <div class={styles.formGroup}>
                  <label class={styles.formLabel}>
                    Receipt
                    <InfoTip text="Attach a photo or PDF of the receipt/invoice for your records — viewable later from the transaction row." />
                  </label>
                  <div class={styles.receiptUploadContainer}>
                    <Show
                      when={!receiptsLocked()}
                      fallback={
                        <a
                          class={styles.receiptPlaceholder}
                          href="#settings"
                          data-test-id="tx-receipt-locked"
                          style="text-decoration:none; cursor:pointer;"
                        >
                          <svg
                            width="20"
                            height="20"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            viewBox="0 0 24 24"
                          >
                            <path
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              d="M8 11V7a4 4 0 118 0v4m-9 0h10a2 2 0 012 2v5a2 2 0 01-2 2H7a2 2 0 01-2-2v-5a2 2 0 012-2z"
                            />
                          </svg>
                          <span class={styles.receiptText}>
                            Receipts are a Premium feature — upgrade
                          </span>
                        </a>
                      }
                    >
                      <label
                        class={styles.receiptPlaceholder}
                        for="tx-receipt"
                        data-test-id="tx-receipt-label"
                      >
                        <svg
                          width="20"
                          height="20"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          viewBox="0 0 24 24"
                        >
                          <path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                        </svg>
                        <span class={styles.receiptText}>Click to upload receipt</span>
                      </label>
                      <input
                        id="tx-receipt"
                        type="file"
                        class={styles.receiptInput}
                        accept="image/*,.pdf"
                        onChange={_handleReceiptFileSelect}
                      />
                    </Show>
                    {receiptPreviewUrl() && (
                      <>
                        {(selectedFile()?.type || existingReceipt()?.file_type || '').startsWith(
                          'image/'
                        ) ? (
                          <img
                            src={receiptPreviewUrl()!}
                            alt="Receipt preview"
                            class={styles.receiptThumbnail}
                          />
                        ) : (
                          <div
                            style={{
                              padding: '16px',
                              background: 'var(--bg-secondary)',
                              border: '1px solid var(--border)',
                              'border-style': 'solid',
                              'border-radius': '8px',
                              'text-align': 'center',
                            }}
                          >
                            <svg
                              width="32"
                              height="32"
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                              style="opacity: 0.5; margin-bottom: 8px"
                            >
                              <path
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                stroke-width="2"
                                d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
                              />
                            </svg>
                            <div style="font-size: 14px">
                              {selectedFile()?.name ||
                                existingReceipt()?.original_name ||
                                'Unknown'}
                            </div>
                            <div style="font-size: 12px; color: var(--text-secondary)">
                              {(
                                (selectedFile()?.size ?? existingReceipt()?.file_size ?? 0) / 1024
                              ).toFixed(1)}{' '}
                              KB
                            </div>
                          </div>
                        )}
                        <div class={styles.receiptActions}>
                          <button
                            type="button"
                            class={`${styles.btnGhost} ${styles.btnSm}`}
                            onClick={async () => {
                              const existing = existingReceipt()
                              if (existing) {
                                // Removing a stored receipt deletes it server-side
                                if (
                                  !(await showConfirm(
                                    `Delete receipt "${existing.original_name}"?`,
                                    { danger: true, confirmText: 'Delete' }
                                  ))
                                )
                                  return
                                try {
                                  await api.deleteReceipt(existing.id)
                                  setExistingReceipt(null)
                                } catch (error) {
                                  console.error('Failed to delete receipt:', error)
                                  toast('Failed to delete receipt', 'error')
                                  return
                                }
                              }
                              setSelectedFile(null)
                              revokePreviewUrl()
                            }}
                            title="Remove receipt"
                          >
                            <svg
                              width="16"
                              height="16"
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <path d="M6 18L18 6M6 6l12 12" />
                            </svg>
                            Remove
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
                <Field
                  form={txForm}
                  name="notes"
                  label="Notes"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                  tip={
                    <InfoTip text="Any extra detail you want to keep — reference numbers, context, reminders. Not used in reports." />
                  }
                >
                  {(control) => (
                    <textarea
                      {...control}
                      class={styles.formControl}
                      data-test-id="tx-notes"
                      rows="2"
                      value={txForm.values.notes}
                      onInput={(e) => txForm.set('notes', e.currentTarget.value)}
                    />
                  )}
                </Field>
              </Show>
            </form>
          </div>
          <div class={styles.modalFooter}>
            <button
              type="button"
              class={styles.btnSecondary}
              data-test-id="tx-cancel-btn"
              onclick={_closeModals}
            >
              Cancel
            </button>
            <SubmitButton
              form="tx-form"
              class={styles.btnPrimary}
              data-test-id="tx-save-btn"
              busy={txForm.submitting()}
            >
              Save Transaction
            </SubmitButton>
          </div>
        </div>
      </div>

      {/* Receipt View Modal */}
      {isReceiptModalOpen() && selectedReceipt() && (
        <div
          class={`${styles.modalOverlay} ${styles.show}`}
          id="receipt-modal"
          data-test-id="receipt-modal"
          onclick={() => {
            closeReceiptModal()
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: closeReceiptModal })
            }}
            class={`${styles.modal} ${styles.receiptModal}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="receipt-modal-heading"
            onclick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={styles.modalHeader}>
              <div id="receipt-modal-heading" class={styles.modalTitle}>
                Receipt
              </div>
              <button class={styles.btnGhost} onclick={closeReceiptModal} aria-label="Close modal">
                <svg width="20" height="20" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div class={styles.modalBody}>
              {(selectedReceipt()!.file_type || '').startsWith('image/') ? (
                <img
                  src={receiptPreviewUrl() || ''}
                  alt="Receipt"
                  style={{
                    'max-width': '100%',
                    'max-height': '70vh',
                    display: 'block',
                    margin: '0 auto',
                    'border-radius': '8px',
                  }}
                />
              ) : (
                <iframe
                  src={receiptPreviewUrl() || ''}
                  title="Receipt"
                  style={{
                    width: '100%',
                    height: '60vh',
                    border: '1px solid var(--border)',
                    'border-radius': '8px',
                  }}
                />
              )}
              <div class={styles.receiptMeta}>
                <div class={styles.receiptMetaItem} data-test-id="receipt-meta-item">
                  <span class={styles.receiptMetaLabel}>File Name</span>
                  <span>{selectedReceipt()!.original_name}</span>
                </div>
                <div class={styles.receiptMetaItem} data-test-id="receipt-meta-item">
                  <span class={styles.receiptMetaLabel}>File Type</span>
                  <span>{selectedReceipt()!.file_type}</span>
                </div>
                <div class={styles.receiptMetaItem} data-test-id="receipt-meta-item">
                  <span class={styles.receiptMetaLabel}>Size</span>
                  <span>{((selectedReceipt()!.file_size || 0) / 1024).toFixed(2)} KB</span>
                </div>
                <div class={styles.receiptMetaItem} data-test-id="receipt-meta-item">
                  <span class={styles.receiptMetaLabel}>Uploaded</span>
                  <span>{formatMoment(selectedReceipt()!.uploaded_at)}</span>
                </div>
              </div>
            </div>
            <div class={styles.modalFooter}>
              <a
                href={receiptPreviewUrl() || '#'}
                download={selectedReceipt()!.original_name}
                class={styles.btnSecondary}
                data-test-id="receipt-download"
              >
                <svg
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  style="margin-right: 4px"
                >
                  <path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                </svg>
                Download
              </a>
              <button
                class={styles.btnDanger}
                onclick={deleteReceipt}
                data-test-id="receipt-delete"
              >
                <svg
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  style="margin-right: 4px"
                >
                  <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
                Delete
              </button>
              <button class={styles.btnSecondary} onclick={closeReceiptModal}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {initialLoad() && transactions().length === 0 ? (
        <SkeletonTable rows={8} cols={5} />
      ) : REDESIGN_CAN_OPEN ? (
        <Switch fallback={transactionList()}>
          {/* A first read that failed says so: an empty list here would tell someone with a full
              ledger that it is empty. */}
          <Match when={!headerAddsShown() && firstReadFailed()}>
            <TransactionsDidNotLoad onRetry={retryFirstRead} focusTarget={headingForFocus} />
          </Match>
          {/* A profile with no transactions at all says so, with the two ways in: by hand (the
              quick entry, as the add button opens it here) or from a statement. */}
          <Match when={!headerAddsShown() && transactions().length === 0}>
            <div class={styles.emptyStart} data-test-id="transactions-empty">
              <p class={styles.emptyStartTitle}>No transactions yet</p>
              <p class={styles.emptyStartText}>
                Add one by hand, or import a statement from your bank.
              </p>
              <div class={styles.emptyStartActions}>
                <Writable>
                  <button
                    type="button"
                    class={styles.btnPrimary}
                    data-test-id="transactions-empty-add"
                    onClick={openQuickEntry}
                  >
                    Add transaction
                  </button>
                </Writable>
                <Writable>
                  <button
                    type="button"
                    class={styles.btnSecondary}
                    data-test-id="transactions-empty-import"
                    onClick={() => {
                      // BANK_IMPORT_HASH (shared/importRoute.ts), written out: importing that file
                      // here would move it out of the chunk it shares with the Import page, and pages
                      // would ask for one more file with the gate closed. The page's test holds the
                      // two equal.
                      window.location.hash = '#import/bank'
                    }}
                  >
                    Import a statement
                  </button>
                </Writable>
              </div>
            </div>
          </Match>
        </Switch>
      ) : (
        transactionList()
      )}

      {/* Auto Categorize Modal */}
      <Writable>
        <AutoCategorizeModal
          isOpen={isAutoCategorizeModalOpen}
          onClose={() => setAutoCategorizeModalOpen(false)}
          uncategorizedTransactions={uncategorizedTransactions}
          categories={activeCategories}
          accountName={(id) => accounts().find((a) => a.id === id)?.name}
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
