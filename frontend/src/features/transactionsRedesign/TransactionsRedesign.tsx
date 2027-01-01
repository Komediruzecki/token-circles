/**
 * Redesigned Transactions page (Wave-3a).
 *
 * - Sticky top gradient header (useStickyHeader + stickyPeriodBar) with PageTitle, compact
 *   PeriodCtrl + PeriodOrbit dialog, roving-tabIndex type pills (with single warm amber touch on
 *   the uncategorized pill when > 0), desktop inline search, mobile 44px search & filter toggles,
 *   and headerAddsShown() fallback add button.
 * - Unified 4-cell flat hairline KPI strip (Income, Expenses, Net flow, Entries) with a flat 3px
 *   income/expense proportion bar (2x2 on mobile portrait, 4-across on desktop & mobile landscape).
 * - Desktop inline filter bar (data-test-id="filter-bar") with Category/Account/Tag selects,
 *   Reconciled toggle, Clear filters, and the page's three-dot menu (TransactionTools.tsx), which on
 *   a phone stands beside the filters' button.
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
import { CLIENT_KEY_REUSED } from '../../../../shared/clientKey'
import { CLIENT_KEY_DELETED, CLIENT_KEY_DELETED_STATUS } from '../../../../shared/clientKeyDeleted'
import { formatDate, formatMoment } from '../../../../shared/dateFormat'
import { compareText, formatNumber } from '../../../../shared/i18n/format'
import { personNameKey } from '../../../../shared/peopleLedger'
import { receiptPreview } from '../../../../shared/receiptFiles'
import { fieldErrorsOf } from '../../../../shared/refusal'
import { checkTagCreate, defaultTagColor } from '../../../../shared/tagSchema'
import { parseTransactionFilterHash } from '../../../../shared/transactionFilterUrl'
import {
  dayOf,
  PAGE_IDS_MAX,
  PAGE_LIMIT_MAX,
  PAGE_SEARCH_MAX,
} from '../../../../shared/transactionPage'
import AutoCategorizeModal from '../../components/AutoCategorizeModal'
import { getCategorySvg } from '../../components/CategoryIcon'
import { Figure, FigureLine, readState } from '../../components/Figure'
import { createForm } from '../../components/form'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import MultiSelectDropdown from '../../components/MultiSelectDropdown'
import PageTitle from '../../components/PageTitle'
import PeriodOrbit from '../../components/PeriodOrbit'
import { showReadOnlyNotice, Writable } from '../../components/WriteGate'
import { knownAccountType } from '../../core/accountTypes'
import { createdRow } from '../../core/afterLostAnswer'
import { SAVED_NOT_SHOWN } from '../../core/afterLostAnswer.messages'
import { api, apiPut, errorStatus, formatCurrency, getLocalCurrency, toast } from '../../core/api'
import { ApiError, isAnswerLost, plainMessage } from '../../core/apiError'
import { activeProfileId, householdProfileIds, profileReadScope } from '../../core/apiProfileScope'
import { bumpTagsVersion, useAppState } from '../../core/appStore'
import { ownColour, tagColour } from '../../core/categoryColour'
import { withCheckChange } from '../../core/checkChange'
import { CHECK_CHANGE } from '../../core/checkChange.messages'
import { showConfirm } from '../../core/confirmStore'
import { isEstimatedBaseValue, originalAmountLabel, txBaseValue } from '../../core/currency'
import { asOneWrite, entityVersion } from '../../core/dataVersions'
import { isImported, transactionDeleteLine } from '../../core/deleteDisclosure'
import { handFocusTo } from '../../core/domFocus'
import { newEntryKey } from '../../core/entryQueue'
import { forgetWaitingEntry } from '../../core/entryQueueWrites'
import { takeHashFlag } from '../../core/hashRoute'
import { describeFailure, failureFollowUp } from '../../core/loadFailure'
import { moneyAccounts } from '../../core/moneyAccounts'
import { headerAddsShown, openQuickEntry } from '../../core/orbitAdd'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive, usePageActive } from '../../core/pageVisibility'
import { setPeriod, usePeriod } from '../../core/periodStore'
import { activeIsReadOnly, readOnlyReason } from '../../core/profileAccess'
import { rowsOfProfile } from '../../core/quickEntryLists'
import { slots, withSlots } from '../../core/richText'
import { takeTransactionDraft, transactionDraftWaiting } from '../../core/transactionDraft'
import { listTransferReviews, separateLine, unlinkTransfer } from '../../core/transferReviews'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { createViewChoice } from '../../core/viewChoice'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { fromPill, stepLabel, toRange } from '../../utils/period'
import { pressBeside } from '../../utils/pressBeside'
import { handFocusOn } from '../../utils/returnFocus'
import { bulkCharges } from '../loans/loanPaymentCharges'
import { createFlowMarks } from '../redesignShell/flowMarks'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import {
  blankTransaction,
  checkTransactionForm,
  copiedValues,
  draftValues,
  inLoanCategory,
  namedInFull,
  savedMessage,
  transactionBody,
  transactionValues,
  UNCATEGORIZED,
} from '../transactionForm'
import { TRANSACTION_FORM } from '../transactionForm.messages'
import BulkBar from './BulkBar'
import { stepTarget } from './listKeys'
import QueuedRows from './QueuedRows'
import { askToReconcile } from './reconcile'
import RecurringStrip from './RecurringStrip'
import TransactionDetailDrawer from './TransactionDetailDrawer'
import TransactionFilterSheet from './TransactionFilterSheet'
import {
  accountFlowLabel,
  countSecondaryFilters,
  dayGroupLabel,
  dayGroupNetLabel,
  formatSignedMoney,
  summaryMetrics,
} from './transactionGrouping'
import { TransactionPager } from './transactionPager'
import { createPageSource } from './transactionPageSource'
import styles from './TransactionsRedesign.module.css'
import TransactionTools from './TransactionTools'
import { TOOLS } from './transactionTools.messages'
import { indexAt } from './virtualList'
import { createVirtualWindow } from './virtualWindow'
import type { JSX } from 'solid-js'
import type { LoanRole } from '../../../../shared/peopleLedger'
import type { TransactionFilterParams } from '../../../../shared/transactionFilterUrl'
import type { PageSort } from '../../../../shared/transactionPage'
import type { ReadState } from '../../components/Figure'
import type { MultiSelectOption } from '../../components/MultiSelectDropdown'
import type { Category, Receipt, Tag, Transaction } from '../../types/models'
import type { TransactionFormValues } from '../transactionForm'
import type { SortField, SortOrder, TypeFilter } from './transactionGrouping'
import type { BaseQuery, Segment } from './transactionPager'

/** Rows held at most: pages far from the screen give theirs up past this, and come back on the way. */
const HELD_ROWS_MAX = 600
/** Heights before an item is first measured, close to what each layout draws. */
const ESTIMATES = {
  desktop: { row: 53, day: 37 },
  mobile: { row: 61, day: 47 },
} as const
const SORT_KEYS: Record<SortField, PageSort> = {
  date: 'date',
  description: 'description',
  category: 'category_name',
  amount: 'amount_abs',
}
/** The most uncategorised entries Auto-categorize reads when it opens. */
const AUTO_ROWS_MAX = 5000
/** How long typing in the search waits before the list asks for the new matches. */
const SEARCH_WAIT_MS = 250

/** One line of the list as the virtual window places it. */
type ListItem =
  | { kind: 'row'; key: string; estimate: number; tx: Transaction; first: boolean; last: boolean }
  | { kind: 'day'; key: string; estimate: number; day: string }
  | { kind: 'gap'; key: string; estimate: number; seg: Segment<Transaction>; state: string }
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
  /** What the first read failed with. */
  failure: unknown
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
      <p class={styles.emptyCopy}>{failureFollowUp(describeFailure(props.failure))}</p>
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

/** A page with a folded corner: a receipt file the viewer offers as a download only. */
function FileIcon() {
  return (
    <svg
      width="28"
      height="28"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </svg>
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

/**
 * The toast for a transaction that saved while something with it did not: what, and what to do.
 * A failed receipt upload never reads as saved. Tags alone keep the words the release suite reads.
 */
/**
 * What a Save says when the key's first Save landed and its row was deleted since, often on another
 * device (CLIENT_KEY_DELETED, worker migration 0064): nothing was stored, and the next Save adds the
 * entry again, under a new key.
 */
export const SAVED_THEN_DELETED =
  'This entry was saved, then deleted, maybe on another device. Press Save to add it again as a new entry.'

/** What a Save says when the key's first Save had already landed, and took this Save's values. */
export const FIRST_SAVE_LANDED =
  'Saved. Your first Save had already gone through, so it now has these details.'

export function partlySavedMessage(unsaved: readonly string[], tagsSaved: boolean): string {
  if (unsaved.length === 1 && !tagsSaved)
    return 'Transaction saved, but its tags could not be saved'
  if (unsaved.length === 1 && unsaved[0] === 'its receipt') {
    return "Transaction saved, but its receipt didn't upload. Open the transaction and add the receipt again."
  }
  const what =
    unsaved.length === 1
      ? unsaved[0]
      : `${unsaved.slice(0, -1).join(', ')} and ${unsaved[unsaved.length - 1]}`
  return `Transaction saved, but ${what} didn't save. Open the transaction and try again.`
}

export default function TransactionsRedesign() {
  const state = useAppState()
  const { period, step, helpers } = usePeriod()
  const isMobile = useIsMobile()

  let headerRef: HTMLElement | undefined
  let showEveryRef: HTMLButtonElement | undefined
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
      },
      { defer: true }
    )
  )

  // Bumped whenever the pager's state changes (below): everything the list shows reads through it.
  const [listVersion, setListVersion] = createSignal(0)
  const [liveMessage, setLiveMessage] = createSignal('')
  const [selectedTransactions, setSelectedTransactions] = createSignal<number[]>([])
  // The rows behind the selection as they were when picked, so a bulk action and its confirmation
  // still know them after their page was dropped or a filter hid them.
  const selectedRows = new Map<number, Transaction>()
  const [mobileSelectMode, setMobileSelectMode] = createSignal(false)
  const [mobileSearchOpen, setMobileSearchOpen] = createSignal(false)
  const [filterSheetOpen, setFilterSheetOpen] = createSignal(false)

  const [selectedReceipt, setSelectedReceipt] = createSignal<Receipt | null>(null)
  const [isReceiptModalOpen, setIsReceiptModalOpen] = createSignal(false)
  const [isAutoCategorizeModalOpen, setAutoCategorizeModalOpen] = createSignal(false)

  // Drawer state
  const [drawerMode, setDrawerMode] = createSignal<'add' | 'edit' | 'copy' | 'readonly' | null>(
    null
  )
  const [drawerTx, setDrawerTx] = createSignal<Transaction | null>(null)
  const [unlinking, setUnlinking] = createSignal(false)
  const [separating, setSeparating] = createSignal(false)
  const [openReviewCount, setOpenReviewCount] = createSignal(0)
  const [drawerReconciled, setDrawerReconciled] = createSignal(false)
  let reconciledAtOpen = false
  const [selectedFile, setSelectedFile] = createSignal<File | null>(null)
  const [receiptPreviewUrl, setReceiptPreviewUrl] = createSignal<string | null>(null)
  /** The type of the Blob behind receiptPreviewUrl, which decides how the viewer shows it. */
  const [receiptPreviewType, setReceiptPreviewType] = createSignal('')
  const [existingReceipt, setExistingReceipt] = createSignal<Receipt | null>(null)
  const [formTags, setFormTags] = createSignal<Tag[]>([])
  let formTagIdsAtOpen: number[] = []

  useSheetViewport(() => isReceiptModalOpen())

  const [accounts, setAccounts] = createSignal<
    Array<{ id: number; name: string; type: string; profile_id: number }>
  >([])
  const [categories, setCategories] = createSignal<Category[]>([])
  const [categoriesAnsweredFor, setCategoriesAnsweredFor] = createSignal<string | null>(null)
  const [tags, setTags] = createSignal<
    Array<{ id: number; name: string; color: string; profile_id?: number }>
  >([])
  /** The open profile's tags: with none in, the filter and the bulk bar say why. */
  const [tagsRead, setTagsRead] = createSignal<ReadState>('waiting')
  const [people, setPeople] = createSignal<Array<{ id: number; name: string }>>([])

  const [selectedCategories, setSelectedCategories] = createSignal<number[]>([])
  const [selectedTags, setSelectedTags] = createSignal<number[]>([])
  const [selectedAccountIds, setSelectedAccountIds] = createSignal<number[]>([])
  const [sortField, setSortField] = createViewChoice<SortField>('transactions.sort', 'date')
  const [sortOrder, setSortOrder] = createViewChoice<SortOrder>('transactions.order', 'desc')
  const [filterType, setFilterType] = createSignal<TypeFilter>('all')
  const [searchTerm, setSearchTerm] = createSignal('')
  const [showReconciled, setShowReconciled] = createSignal(true)
  // The search the list asks for: what was typed, once typing pauses. Clearing it is immediate.
  const [searchQuery, setSearchQuery] = createSignal('')
  createEffect(
    on(searchTerm, (term) => {
      const next = term.trim().toLowerCase().slice(0, PAGE_SEARCH_MAX)
      if (next === '') {
        setSearchQuery('')
        return
      }
      const timer = setTimeout(() => setSearchQuery(next), SEARCH_WAIT_MS)
      onCleanup(() => {
        clearTimeout(timer)
      })
    })
  )

  const activeId = createMemo(
    on([() => state.profileVersion, () => state.currentProfile?.id], () => activeProfileId())
  )
  const scopeNow = createMemo(
    on([() => state.profileVersion, () => state.currentProfile?.id], () => profileReadScope())
  )
  /** The profiles whose rows the list shows. */
  const shownProfileIds = createMemo(
    on([() => state.profileVersion, () => state.currentProfile?.id], () => householdProfileIds())
  )
  const categoriesLoaded = createMemo(
    on(
      [() => state.profileVersion, () => state.currentProfile?.id, categoriesAnsweredFor],
      ([, , answeredFor]) => answeredFor !== null && answeredFor === profileReadScope()
    )
  )

  const [formProfileId, setFormProfileId] = createSignal<number>(activeId())
  const formCategories = createMemo(() => rowsOfProfile(categories(), formProfileId()))
  // The accounts a transaction can go in: money moves through them, not through a home or a car.
  // The row being edited keeps its own, whatever it is.
  const formAccounts = createMemo(() => {
    const row = drawerMode() === 'edit' ? drawerTx() : null
    return moneyAccounts(rowsOfProfile(accounts(), formProfileId()), [
      row?.account_id,
      row?.transfer_account_id,
    ])
  })
  const activeCategories = createMemo(() => rowsOfProfile(categories(), activeId()))
  const activeAccounts = createMemo(() => rowsOfProfile(accounts(), activeId()))

  const [accountsAnsweredFor, setAccountsAnsweredFor] = createSignal<string | null>(null)
  const [accountsFailedFor, setAccountsFailedFor] = createSignal<string | null>(null)
  const accountsAreIn = () => accountsAnsweredFor() === scopeNow()
  const accountsFailed = () => !accountsAreIn() && accountsFailedFor() === scopeNow()
  /** Said by the filters while nothing is in: a read still out, or one that failed. */
  const accountsRead = () => readState({ answered: accountsAreIn(), failed: accountsFailed() })
  const [categoriesFailedFor, setCategoriesFailedFor] = createSignal<string | null>(null)
  const categoriesRead = () =>
    readState({
      answered: categoriesAnsweredFor() === scopeNow(),
      failed: categoriesFailedFor() === scopeNow(),
    })

  let openedRow: Transaction | null = null
  /** The row a duplicate was made from, while its form is open: none when it is another profile's. */
  const [copiedRow, setCopiedRow] = createSignal<Transaction | null>(null)

  const revokePreviewUrl = () => {
    const url = receiptPreviewUrl()
    if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
    setReceiptPreviewUrl(null)
    setReceiptPreviewType('')
  }

  onCleanup(() => {
    revokePreviewUrl()
  })

  const lastAccountKey = () => `lastAccountId:${activeProfileId()}`

  const defaultAccountId = (): number | null => {
    const accs = formAccounts()
    if (accs.length === 0) return null
    const stored = parseInt(localStorage.getItem(lastAccountKey()) || '', 10)
    if (Number.isFinite(stored) && accs.some((a) => a.id === stored)) return stored
    return accs[0]!.id
  }

  /**
   * One open add/copy form's create identity (shared/clientKey.ts): its client key, the waiting
   * entry it fixes (WaitingEntriesDialog), and the row id once a Save with other values has learnt
   * where its first send landed. Replaced as a whole whenever the form opens or closes, so an
   * in-flight Save from a cancelled form can never write its row onto, or clear the key of, a
   * later form.
   */
  interface CreateAttempt {
    key: string | null
    landedRow: number | null
    fixing: string | null
  }
  let createAttempt: CreateAttempt = { key: null, landedRow: null, fixing: null }
  /**
   * The open edit, and whether it was sent before: with no answer, nobody knows whether its row has
   * those values. Replaced with each form, as `createAttempt` is.
   */
  let editAttempt = { sent: false }

  /** What the form saves next is another entry, with its own key and landed row. */
  const forgetCreate = () => {
    createAttempt = { key: null, landedRow: null, fixing: null }
  }

  const closeDrawer = () => {
    // A fix left unsaved leaves its entry waiting, and no later save may take its key.
    forgetCreate()
    setDrawerMode(null)
    setDrawerTx(null)
    setCopiedRow(null)
    setSelectedFile(null)
    setExistingReceipt(null)
    revokePreviewUrl()
  }

  const saveTransaction = async (values: TransactionFormValues): Promise<'saved' | 'cancelled'> => {
    // Bound to the form that starts this Save, before its first await: cancelling and opening
    // another entry swaps `createAttempt`, so late answers here never leak into the next form.
    const attempt = createAttempt
    const edit = editAttempt
    const mode = drawerMode()
    const editingRow = mode === 'edit' ? drawerTx() : null
    const txId = editingRow ? editingRow.id : null
    const tagIds = formTags().map((t) => t.id)
    const tagIdsAtOpen = formTagIdsAtOpen
    const wantReconciled = drawerReconciled()
    const hadReconciled = reconciledAtOpen
    const file = selectedFile()
    const body = transactionBody(values, editingRow)
    const targetIsLoan = inLoanCategory(values, formCategories(), drawerTx() ?? copiedRow())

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
    /** What saved with the row but did not save itself: said in the toast, never "saved". */
    const unsaved: string[] = []
    /** The key's first Save had landed with other values, and now has these (shared/clientKey.ts). */
    let firstSaveLanded = false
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
            // Saved with its answer lost, the person is found again by name (afterLostAnswer.ts):
            // an id that is not there never goes into the transaction.
            const createdPerson = await createdRow(
              await api.createPerson({ name: typedName }),
              async () => (await api.getPeople()).people,
              (p) => personNameKey(p.name) === personNameKey(typedName)
            )
            if (createdPerson === null)
              throw new ApiError(0, SAVED_NOT_SHOWN.person({ name: typedName }))
            body.person_id = createdPerson.id
            setPeople((prev) =>
              prev.some((p) => p.id === createdPerson.id)
                ? prev
                : [...prev, { id: createdPerson.id, name: createdPerson.name }].sort((a, b) =>
                    compareText(a.name, b.name)
                  )
            )
          }
        }

        /**
         * The values on screen, put on the stored row `id` (a check-period change asks first).
         * `unsure`: an earlier Save may have changed that row, so what they count as is named.
         */
        const updateRow = async (id: number, unsure: boolean) => {
          const data = (
            unsure ? { ...body, ...namedInFull(values, editingRow) } : body
          ) as Parameters<typeof api.updateTransaction>[1]
          const done = await withCheckChange((confirmCheckChange) =>
            confirmCheckChange
              ? api.updateTransaction(id, data, { confirmCheckChange })
              : api.updateTransaction(id, data)
          )
          if (done.kept) throw new ApiError(409, () => CHECK_CHANGE.kept)
        }

        let savedId: number
        if (txId !== null) {
          savedId = txId
          const again = edit.sent
          edit.sent = true
          await updateRow(savedId, again)
        } else {
          const fixing = attempt.fixing
          attempt.key ??= newEntryKey()
          const sent = {
            ...(body as Parameters<typeof api.createTransaction>[0]),
            client_key: fixing ?? attempt.key,
          }
          let created = await api.createTransaction(sent).catch(async (error: unknown) => {
            // The key's first send landed and its row was deleted since: nothing was stored. The
            // key is dropped, with the waiting entry it fixes, so the next Save adds a new entry.
            if (
              error instanceof ApiError &&
              error.status === CLIENT_KEY_DELETED_STATUS &&
              error.code === CLIENT_KEY_DELETED
            ) {
              attempt.key = null
              attempt.landedRow = null
              if (fixing !== null) {
                // The waiting entry leaves the list with the notice the sender gives one
                // (core/entrySender.ts), a chunk of its own.
                forgetWaitingEntry(fixing)
                attempt.fixing = null
                void import('../../core/entrySender').then(
                  ({ deletedWords }) => {
                    toast(deletedWords(1), 'info', { durationMs: 12_000 })
                  },
                  () => undefined
                )
              }
              throw new ApiError(CLIENT_KEY_DELETED_STATUS, SAVED_THEN_DELETED)
            }
            // The key's first send was stored with other values: this Save came after an answer
            // that never arrived, or fixes a waiting entry whose first send landed.
            if (
              !(error instanceof ApiError) ||
              error.code !== CLIENT_KEY_REUSED ||
              error.rowId === undefined
            ) {
              throw error
            }
            attempt.landedRow = error.rowId
            return { id: error.rowId } as Awaited<ReturnType<typeof api.createTransaction>>
          })
          // That row takes the values on screen, the person's latest Save (shared/clientKey.ts).
          // So it does from then on: a later Save on this same form that matches the first send
          // again is answered with that row, and the row holds the Save between them.
          if (attempt.landedRow !== null) {
            await updateRow(attempt.landedRow, true)
            firstSaveLanded = true
            created = { id: attempt.landedRow } as Awaited<ReturnType<typeof api.createTransaction>>
          } else if (isAnswerLost(created)) {
            // Saved, but its answer broke on the way (core/apiError.ts): the same send again is
            // answered with the row it stored, by its key, and so gives the id the rest needs.
            created = await api.createTransaction(sent).catch(() => created)
          }
          attempt.key = null
          attempt.landedRow = null
          // Saved: the waiting entry it fixes leaves the list (core/entryQueue.ts).
          if (fixing !== null) {
            forgetWaitingEntry(fixing)
            attempt.fixing = null
          }
          savedId =
            (created as { id?: number; transaction_id?: number }).id ??
            (created as { id?: number; transaction_id?: number }).transaction_id ??
            0
        }

        // With no id (the answer to the create never arrived whole), nothing below can reach the
        // row: each part is said as not saved, never skipped without a word.
        if (wantReconciled !== hadReconciled) {
          try {
            if (!savedId) throw new Error('The saved transaction did not say its id')
            await api.setReconciled(savedId, wantReconciled)
          } catch (recErr) {
            console.error('Failed to update reconciled state:', recErr)
            unsaved.push(wantReconciled ? 'its reconciled mark' : 'clearing its reconciled mark')
          }
        }

        let tagsOk = true
        const tagsChanged =
          tagIds.length !== tagIdsAtOpen.length || tagIds.some((id) => !tagIdsAtOpen.includes(id))
        if (tagsChanged) {
          try {
            if (!savedId) throw new Error('The saved transaction did not say its id')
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

        if (file) {
          try {
            // No id: the create's answer never arrived, though it was saved (core/api.ts).
            if (!savedId) throw new Error('The saved transaction did not say its id')
            await api.uploadReceipt(savedId, file)
          } catch (receiptErr) {
            console.error('Failed to upload receipt:', receiptErr)
            unsaved.push('its receipt')
          }
        }
        if (!tagsOk) unsaved.push('its tags')
        return tagsOk
      })
    } catch (error) {
      if (errorStatus(error) === 409) refreshList()
      throw error
    }

    if (unsaved.length > 0) toast(partlySavedMessage(unsaved, tagsSaved), 'warning')
    else if (firstSaveLanded) toast(FIRST_SAVE_LANDED, 'success')
    else toast(savedMessage(values.description, txId !== null), 'success')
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
    failure: () => TRANSACTION_FORM.failure,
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

  const openAddDrawer = () => {
    forgetCreate()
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
    setSelectedFile(null)
    setExistingReceipt(null)
    revokePreviewUrl()
    formAtOpen = untrack(formFields)
    setDrawerMode('add')
  }

  const isForeignRow = (t: Transaction): boolean =>
    Boolean(readOnlyReason()) || t.profile_id !== activeId()

  const lockedHint = () => readOnlyReason() || FOREIGN_ROW_HINT

  const loadReceiptBlobUrl = async (receiptId: number): Promise<{ url: string; type: string }> => {
    const blob = await api.getReceiptFile(receiptId)
    return { url: URL.createObjectURL(blob), type: blob.type }
  }

  const openInspectOrEditDrawer = (tx: Transaction) => {
    const readOnly = isForeignRow(tx)
    setFormProfileId(tx.profile_id ?? activeId())
    accountToPreselect = false
    setDrawerTx(tx)
    openedRow = tx
    editAttempt = { sent: false }
    txForm.reset(transactionValues(tx))
    setFormTags(tx.tags ?? [])
    formTagIdsAtOpen = (tx.tags ?? []).map((t) => t.id)
    const rec = Boolean(tx.reconciled)
    setDrawerReconciled(rec)
    reconciledAtOpen = rec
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
          const { url, type } = await loadReceiptBlobUrl(receipt.id)
          if (drawerTx()?.id !== targetId) {
            URL.revokeObjectURL(url)
            return
          }
          setExistingReceipt(receipt)
          setReceiptPreviewUrl(url)
          setReceiptPreviewType(type)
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
    setCopiedRow((tx.profile_id ?? activeId()) === activeId() ? tx : null)
    openedRow = null
    txForm.reset(copiedValues(tx))
    setFormTags(tx.tags ?? [])
    formTagIdsAtOpen = []
    setDrawerReconciled(false)
    reconciledAtOpen = false
    setSelectedFile(null)
    setExistingReceipt(null)
    revokePreviewUrl()
    formAtOpen = untrack(formFields)
    forgetCreate()
    setDrawerMode('copy')
  }

  const pageShown = usePageActive('transactions')
  createEffect(() => {
    if (!transactionDraftWaiting() || !pageShown()) return
    const draft = takeTransactionDraft()
    if (!draft) return
    untrack(() => {
      openAddDrawer()
      // A waiting entry the Worker refused, opened here to be fixed: saved with its own key.
      createAttempt.fixing = draft.clientKey ?? null
      const values = draftValues(draft, txForm.values, activeId())
      if (values.account_id !== null) accountToPreselect = false
      txForm.reset(values)
    })
  })

  // The list's pages (transactionPager.ts), one request at a time: from the server, or cut here
  // from every row when the server predates keyset paging (transactionPageSource.ts).
  const source = createPageSource({
    request: (query, signal) => api.getTransactionPage(query, signal),
    everyRow: async () => {
      const data = (await api.getTransactions()) as Transaction[] | { rows?: Transaction[] }
      return Array.isArray(data) ? data : (data?.rows ?? [])
    },
    lookups: () => {
      const cats = categoryById()
      const accountRows = new Map(accounts().map((acc) => [acc.id, acc]))
      return {
        activeProfileId: activeId(),
        categoryOf: (row) => {
          const cat = typeof row.category_id === 'number' ? cats.get(row.category_id) : undefined
          const owned =
            cat?.profile_id === undefined ||
            cat.profile_id === null ||
            cat.profile_id === row.profile_id
          if (cat && owned) return cat
          // Until the categories are in, a row's category is taken at its word.
          if (!categoriesLoaded() && typeof row.category_id === 'number') {
            return { name: row.category_name ?? '' }
          }
          return undefined
        },
        accountName: (row, accountId) => {
          const acc = accountRows.get(accountId)
          return acc && acc.profile_id === row.profile_id ? acc.name : undefined
        },
        tagsOf: (row) => row.tags ?? [],
      }
    },
    profileIds: () => householdProfileIds(),
  })

  let phaseSeen = 'idle'
  let tailSeen = 'more'
  let loadsSeen = 0
  const pager = new TransactionPager<Transaction>({
    fetchPage: (query, signal) => source.fetchPage(query, signal),
    sizeOf: (seg) => segmentHeight(seg.key),
    onChange: () => {
      if (phaseSeen === 'first' && pager.phase !== 'first') {
        // The new list is in: the rows that were in view belonged to the one before it.
        virtual.forget()
        signalPageReady('transactions')
      }
      if (pager.loads !== loadsSeen) {
        loadsSeen = pager.loads
        const n = pager.lastAdded
        if (n > 0) setLiveMessage(`Loaded ${n} more ${n === 1 ? 'entry' : 'entries'}.`)
      }
      if (pager.tail === 'failed' && tailSeen !== 'failed') {
        setLiveMessage("Couldn't load more entries.")
      }
      phaseSeen = pager.phase
      tailSeen = pager.tail
      setListVersion((v) => v + 1)
    },
  })

  /** Every row the list holds, in its order. */
  const transactions = createMemo(() => {
    listVersion()
    return pager.loadedRows()
  })
  const listPhase = () => {
    listVersion()
    return pager.phase
  }
  const listTail = () => {
    listVersion()
    return pager.tail
  }
  const listStale = () => {
    listVersion()
    return pager.stale
  }
  const listBusy = () => {
    listVersion()
    return pager.busy !== null
  }
  const summary = () => {
    listVersion()
    return pager.summary
  }

  /** Data changed: read the stretch on screen again, with the totals. */
  const refreshList = () => {
    source.invalidate()
    pager.refresh()
  }

  // The filters as the server reads them. Any change starts the list over at its top.
  const baseQuery = createMemo<BaseQuery, BaseQuery | undefined>(
    () => {
      const range = periodRange()
      const type = filterType()
      const q = searchQuery()
      return {
        from: range?.from,
        to: range?.to,
        type: type === 'all' ? undefined : type,
        uncategorised: uncategorisedOnly() || undefined,
        q: q || undefined,
        categoryIds: selectedCategories().length > 0 ? [...selectedCategories()] : undefined,
        accountIds: selectedAccountIds().length > 0 ? [...selectedAccountIds()] : undefined,
        tagIds: selectedTags().length > 0 ? [...selectedTags()] : undefined,
        reconciled: showReconciled() ? undefined : false,
        excludeExcluded: traceExcludeExcluded() || undefined,
        netTransfers: traceNetTransfers() || undefined,
        sort: SORT_KEYS[sortField()],
        order: sortOrder(),
        base: getLocalCurrency(),
      }
    },
    undefined,
    { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) }
  )
  /** What the list was last started for: its filters, scope and profile. */
  const listKey = createMemo(() => JSON.stringify([baseQuery(), scopeNow(), activeId()]))
  let listKeyUsed: string | null = null
  let listScopeUsed: string | null = null

  // On a server that predates keyset paging, the source holds every row it read. A write to what
  // the rows hold, seen while the page is hidden too, makes the next list read them again: a list
  // started while hidden (a period stepped on the Dashboard) would cut the rows read before it.
  createEffect(
    on(
      () => [entityVersion('transactions'), entityVersion('categories'), entityVersion('tags')],
      () => {
        source.invalidate()
      },
      { defer: true }
    )
  )

  /** Start the list over, from its top, for the filters, scope and profile now. */
  const startList = () => {
    const scope = JSON.stringify([scopeNow(), activeId()])
    // On a server that predates keyset paging, the source holds every row it read for one scope
    // and profile. Another one reads again; a filter change cuts the same rows anew.
    if (scope !== listScopeUsed) source.invalidate()
    listScopeUsed = scope
    listKeyUsed = listKey()
    pager.reset(baseQuery())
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
      if (pager.query === null) {
        startList()
        return
      }
      refreshList()
      void validateSelection()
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
      // Each profile shown may have one of the name, and a figure adds them up.
      const wanted = parsed.category.toLowerCase()
      return known.filter((c) => c.name.toLowerCase() === wanted).map((c) => c.id)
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
    setCategoriesFailedFor(null)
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
      if (asked === categoriesAsked) setCategoriesFailedFor(scope)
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
    if (tagsShownFor !== askedAs || tagsRead() === 'failed') setTagsRead('waiting')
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
      setTagsRead('ready')
      return list
    } catch {
      // A list already in stays: only one that never came did not load. A later ask decides.
      if (asked === tagsAsked && tagsRead() === 'waiting') setTagsRead('failed')
      if (asked < tagsShown || tagsShownFor === askedAs) return tags()
      tagsShown = asked
      tagsShownFor = askedAs
      setTags([])
      return []
    }
  }

  /** The tags, then the address's tag filter once: a list that didn't load can't name its tag. */
  const readTags = async () => {
    const list = await loadTags()
    if (tagHashApplied || tagsRead() !== 'ready') return
    tagHashApplied = true
    applyTagFromHash(list)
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
          .sort((a, b) => compareText(a.name, b.name))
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
      void readTags()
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
    // A figure's link names its type and its days beside it: applyStandardHashFilters took them all.
    if (parseTransactionFilterHash(window.location.hash)?.trace) return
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

  // A selection outlives a filter and a dropped page, so it cannot be pruned to the rows held.
  // After every write it is checked against the server instead: entries deleted since they were
  // picked leave it, and the rest are kept as they are now.
  let selectionAsked = 0
  const validateSelection = async () => {
    const ids = untrack(selectedTransactions)
    if (ids.length === 0) return
    const asked = ++selectionAsked
    const present = new Map<number, Transaction>()
    try {
      for (let i = 0; i < ids.length; i += PAGE_IDS_MAX) {
        const answer = await source.fetchPage(
          { ids: ids.slice(i, i + PAGE_IDS_MAX), sort: 'date', order: 'desc', limit: PAGE_IDS_MAX },
          new AbortController().signal
        )
        for (const row of answer.rows) present.set(row.id, row)
      }
    } catch {
      return
    }
    if (asked !== selectionAsked) return
    for (const [id, row] of present) if (selectedRows.has(id)) selectedRows.set(id, row)
    const asking = new Set(ids)
    const gone = (id: number) => asking.has(id) && !present.has(id)
    for (const id of ids) if (gone(id)) selectedRows.delete(id)
    setSelectedTransactions((prev) => (prev.some(gone) ? prev.filter((id) => !gone(id)) : prev))
  }

  /** A selected row, as held now or as it was when picked. */
  const selectedRow = (id: number): Transaction | undefined =>
    transactions().find((t) => t.id === id) ?? selectedRows.get(id)

  const dropFromSelection = (ids: Iterable<number>) => {
    const out = new Set(ids)
    for (const id of out) selectedRows.delete(id)
    setSelectedTransactions((prev) =>
      prev.some((id) => out.has(id)) ? prev.filter((id) => !out.has(id)) : prev
    )
  }

  const ownTags = createMemo(() => {
    const active = activeId()
    return tags().filter((tag) => tag.profile_id === active)
  })

  const categoryFilterOptions = createMemo<MultiSelectOption[]>(() =>
    categories()
      .map((cat) => ({
        id: cat.id,
        label: cat.name,
        color: ownColour(cat.color),
        icon: cat.icon ?? null,
        group: cat.type === 'income' ? 'Income' : cat.type === 'transfer' ? 'Transfer' : 'Expense',
      }))
      .sort((a, b) => {
        const gDiff = (CATEGORY_GROUP_ORDER[a.group] ?? 99) - (CATEGORY_GROUP_ORDER[b.group] ?? 99)
        if (gDiff !== 0) return gDiff
        return compareText(a.label, b.label)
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
      color: tagColour(tag.color),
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

  // A number, so the type pills built from it stay the same elements while it holds: a new
  // summary object for every page would rebuild them and drop the focus from the pill just chosen.
  const uncategorizedInPeriodCount = createMemo(() => summary()?.uncategorised ?? 0)
  const metrics = createMemo(() => summaryMetrics(summary()))
  /** The strip's figures: bars until the first page answers, a dash when it failed. */
  const figures = () =>
    readState({
      answered: summary() !== null || listPhase() === 'ready',
      failed: listPhase() === 'failed',
    })

  // ---- The list as the virtual window places it (virtualWindow.ts) ----
  const [listEl, setListEl] = createSignal<HTMLElement>()
  let panelRef: HTMLDivElement | undefined
  let listStartRef: HTMLElement | undefined
  const layout = () => (isMobile() ? 'mobile' : 'desktop')

  // A row keeps its item, and so its DOM, while it reads the same: a refresh that brings the
  // rows on screen back unchanged moves nothing and keeps focus where it was.
  let itemCache = new Map<string, ListItem>()
  const rowText = new WeakMap<Transaction, string>()
  const textOf = (tx: Transaction) => {
    let text = rowText.get(tx)
    if (text === undefined) {
      text = JSON.stringify(tx)
      rowText.set(tx, text)
    }
    return text
  }

  /** The items in list order: day headers, rows, and dropped stretches as one block each. */
  const built = createMemo(() => {
    listVersion()
    const sizes = ESTIMATES[layout()]
    const grouped = pager.query?.sort === 'date'
    type Proto =
      | { kind: 'row'; key: string; tx: Transaction; seg: number }
      | { kind: 'day'; key: string; day: string; seg: number }
      | { kind: 'gap'; key: string; seg: Segment<Transaction> }
    const protos: Proto[] = []
    const keys = new Set<string>()
    let prevDay: string | null = null
    for (const seg of pager.segments) {
      if (!seg.rows) {
        protos.push({ kind: 'gap', key: `g:${seg.key}`, seg })
        prevDay = null
        continue
      }
      for (const tx of seg.rows) {
        const day = dayOf(tx.date)
        if (grouped && day !== prevDay) {
          // A day split by a dropped stretch heads both of its parts.
          const key = keys.has(`h:${day}`) ? `h:${day}:${seg.key}` : `h:${day}`
          keys.add(key)
          protos.push({ kind: 'day', key, day, seg: seg.key })
        }
        prevDay = day
        protos.push({ kind: 'row', key: `r:${tx.id}`, tx, seg: seg.key })
      }
    }
    const items: ListItem[] = []
    const segOf: number[] = []
    const next = new Map<string, ListItem>()
    for (let i = 0; i < protos.length; i++) {
      const proto = protos[i]!
      const cached = itemCache.get(proto.key)
      let item: ListItem
      if (proto.kind === 'gap') {
        const estimate =
          proto.seg.size > 0 ? proto.seg.size : Math.max(1, proto.seg.count) * sizes.row
        item =
          cached?.kind === 'gap' &&
          cached.seg === proto.seg &&
          cached.state === proto.seg.state &&
          cached.estimate === estimate
            ? cached
            : { kind: 'gap', key: proto.key, estimate, seg: proto.seg, state: proto.seg.state }
        segOf.push(proto.seg.key)
      } else if (proto.kind === 'day') {
        item =
          cached?.kind === 'day' && cached.estimate === sizes.day
            ? cached
            : { kind: 'day', key: proto.key, estimate: sizes.day, day: proto.day }
        segOf.push(proto.seg)
      } else {
        const first = protos[i - 1]?.kind !== 'row'
        const last = protos[i + 1]?.kind !== 'row'
        item =
          cached?.kind === 'row' &&
          cached.first === first &&
          cached.last === last &&
          cached.estimate === sizes.row &&
          (cached.tx === proto.tx || textOf(cached.tx) === textOf(proto.tx))
            ? cached
            : { kind: 'row', key: proto.key, estimate: sizes.row, tx: proto.tx, first, last }
        segOf.push(proto.seg)
      }
      items.push(item)
      next.set(item.key, item)
    }
    itemCache = next
    return { items, segOf }
  })

  const virtual = createVirtualWindow<ListItem>({
    items: () => built().items,
    list: listEl,
    active: pageShown,
    layout,
    overscan: 800,
  })

  /** The height a segment's items take now: what it keeps when it gives its rows up. */
  const segmentHeight = (segKey: number): number => {
    const { items, segOf } = untrack(built)
    let sum = 0
    for (let i = 0; i < items.length; i++) {
      if (segOf[i] === segKey) sum += virtual.sizeOf([items[i]!])
    }
    return sum
  }

  // On the phone the day header of the rows at the top of the screen stays rendered, so it sticks.
  const pinnedHeader = createMemo(() => {
    if (!isMobile()) return null
    const items = built().items
    const { start } = virtual.range()
    // The range is for this list (virtualWindow.ts), but a header it cannot find is no reason to
    // take the page down: nothing is pinned for that moment.
    if (start === 0 || start > items.length || items[start]?.kind === 'day') return null
    for (let i = start - 1; i >= 0; i--) {
      const item = items[i]
      if (!item || item.kind === 'gap') return null
      if (item.kind === 'day') return { item, index: i }
    }
    return null
  })
  const topSpace = () => {
    const o = virtual.offsets()
    const pinned = pinnedHeader()
    return o[pinned ? pinned.index : virtual.range().start] ?? 0
  }
  const pinnedGap = () => {
    const o = virtual.offsets()
    const pinned = pinnedHeader()
    if (!pinned) return 0
    return Math.max(0, (o[virtual.range().start] ?? 0) - (o[pinned.index + 1] ?? 0))
  }
  const bottomSpace = () => {
    const o = virtual.offsets()
    return Math.max(0, virtual.total() - (o[virtual.range().end] ?? 0))
  }

  // What the screen needs: the next page within a screen and a half of the end, and the dropped
  // stretches on screen or about to be, nearest first. The pager asks for one at a time.
  createEffect(() => {
    const view = virtual.view()
    const offsets = virtual.offsets()
    const { start, end } = virtual.range()
    const { items, segOf } = built()
    if (!pageShown() || listPhase() !== 'ready') return
    const total = offsets[offsets.length - 1] ?? 0
    const nearEnd = total - view.bottom < view.height * 1.5
    const wanted: Array<{ key: number; distance: number }> = []
    for (let i = start; i < end; i++) {
      const item = items[i]
      if (item?.kind !== 'gap' || item.seg.state === 'failed') continue
      const top = offsets[i]!
      const bottom = offsets[i + 1]!
      const distance =
        bottom < view.top ? view.top - bottom : top > view.bottom ? top - view.bottom : 0
      wanted.push({ key: item.seg.key, distance })
    }
    wanted.sort((a, b) => a.distance - b.distance)
    const at = Math.min(items.length - 1, indexAt(offsets, Math.max(0, view.top)))
    const onScreen = at >= 0 ? (segOf[at] ?? null) : null
    untrack(() => {
      pager.want(
        nearEnd,
        wanted.map((w) => w.key),
        onScreen
      )
    })
  })

  // Memory stays bounded: past HELD_ROWS_MAX rows, the pages furthest from the screen give their
  // rows up and keep their height, so nothing on screen moves.
  createEffect(() => {
    listVersion()
    const view = virtual.view()
    if (!pageShown() || pager.loadedCount() <= HELD_ROWS_MAX + pager.pageSize) return
    const offsets = untrack(virtual.offsets)
    const { items, segOf } = untrack(built)
    const margin = view.height * 3
    const near = new Set<number>()
    for (let i = 0; i < items.length; i++) {
      if (offsets[i + 1]! >= view.top - margin && offsets[i]! <= view.bottom + margin) {
        near.add(segOf[i]!)
      }
    }
    untrack(() => {
      pager.drop(HELD_ROWS_MAX, (seg) => near.has(seg.key))
    })
  })

  /** A new filter starts the list at its top: scroll back up to it when the person is below. */
  const scrollListToTop = () => {
    if (!panelRef || typeof window === 'undefined' || !untrack(pageShown)) return
    const covered =
      stickyPeriodBar() && headerRef ? Math.max(0, headerRef.getBoundingClientRect().bottom) : 56
    const target = panelRef.getBoundingClientRect().top + window.scrollY - covered - 8
    if (window.scrollY > target) window.scrollTo(0, Math.max(0, target))
  }

  // Filters, order, search, period or profile changed: a new list, from its top. The request
  // still out is aborted and whatever it answers is ignored (transactionPager.ts).
  // Compared with the key the list was last started for, not the memo's previous value: a link's
  // filters applied on mount land before this effect first runs, and must still start a new list.
  createEffect(() => {
    const key = listKey()
    if (pager.query === null || key === listKeyUsed) return
    untrack(() => {
      virtual.forget()
      startList()
      scrollListToTop()
    })
  })

  // The keyboard on the phone list: one stop at the list's top, then Up and Down through the rows
  // and Enter to open one. The rows stay tap targets with no stop of their own: a control must
  // never pass under the add button on a phone (DESIGN.md), and a row is the width of the screen.
  // A step is read from the list's items (listKeys.ts): a day header is stepped over, and a step
  // into a stretch let go, or onto the next page, waits for it and is taken when it lands.
  let listKeysRef: HTMLButtonElement | undefined
  const itemNode = (key: string) =>
    Array.from(listEl()?.querySelectorAll<HTMLElement>('[data-vkey]') ?? []).find(
      (node) => node.dataset.vkey === key
    )
  const rowNode = (key: string) =>
    itemNode(key)?.querySelector<HTMLElement>('[data-test-id="transactions-row"]') ?? null
  const focusMobileRow = (row: HTMLElement | null | undefined) => {
    if (!row) return false
    row.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'nearest' })
    return true
  }
  /** What the sticky header covers at the screen's top, measured as scrollListToTop does. */
  const coveredTop = () =>
    stickyPeriodBar() && headerRef ? Math.max(0, headerRef.getBoundingClientRect().bottom) : 0
  /** From the stop at the top: the first row below what covers the screen, else the first. */
  const enterMobileRows = () => {
    const rows = Array.from(
      listEl()?.querySelectorAll<HTMLElement>('[data-test-id="transactions-row"]') ?? []
    )
    const top = coveredTop()
    focusMobileRow(rows.find((row) => row.getBoundingClientRect().top >= top) ?? rows[0])
  }
  let pendingStep: { from: string; by: 1 | -1 } | null = null
  const keyOfRow = (row: HTMLElement) => row.closest<HTMLElement>('[data-vkey]')?.dataset.vkey
  /** Brings item `index` in, so the stretch it is gets fetched and its rows rendered. */
  const scrollItemIn = (index: number, by: 1 | -1) => {
    const offsets = untrack(virtual.offsets)
    const edge = by > 0 ? offsets[index]! : offsets[index + 1]!
    window.scrollTo(0, Math.max(0, virtual.listTop() + edge - (window.innerHeight || 800) / 2))
  }
  const stepMobileRow = (from: HTMLElement, by: 1 | -1) => {
    const key = keyOfRow(from)
    if (!key) return
    pendingStep = null
    const target = stepTarget(untrack(built).items, key, by)
    if (target.kind === 'row' && focusMobileRow(rowNode(target.key))) return
    if (target.kind !== 'none') {
      scrollItemIn(target.index, by)
      pendingStep = { from: key, by }
    } else if (by < 0) {
      listKeysRef?.focus()
    } else if (pager.tail === 'more' || pager.tail === 'loading') {
      // Past the last row loaded: the next page brings the row to go to.
      pendingStep = { from: key, by }
    }
  }
  // A step that waited is taken once its row is rendered, while focus is still where it was.
  createEffect(
    on(
      virtual.rendered,
      () => {
        const step = pendingStep
        if (!step) return
        queueMicrotask(() => {
          if (pendingStep !== step) return
          // Focus moved on elsewhere: the step is dropped. On the page itself it is still the
          // step's: the row it is from can be made again as the rows it waited for land.
          const active = document.activeElement
          if (active !== null && active !== document.body && active !== rowNode(step.from)) {
            pendingStep = null
            return
          }
          const target = stepTarget(untrack(built).items, step.from, step.by)
          if (target.kind === 'row' && focusMobileRow(rowNode(target.key))) pendingStep = null
        })
      },
      { defer: true }
    )
  )
  const mobileRowKey = (event: KeyboardEvent, open: () => void) => {
    const row = event.currentTarget as HTMLElement
    if (event.target !== row) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      stepMobileRow(row, event.key === 'ArrowDown' ? 1 : -1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      open()
    }
  }

  // Focus stays with its row. A row's element is made again when it changes (a save, a neighbour
  // added or deleted on its day) and goes when the row is deleted: focus on it would drop to the
  // page, and from the drawer to the add button. The row and the control focus is on are kept and
  // given back to the row's new element; for a deleted row, to the row after it, else before it.
  const FOCUSABLE = 'button, input, select, a[href], [tabindex]'
  let heldFocus: { key: string; part: number; el: Element; lostAt?: number } | null = null
  const holdFocus = (event: FocusEvent) => {
    const el = event.target instanceof Element ? event.target : null
    const item = el?.closest<HTMLElement>('[data-vkey]')
    if (el && item?.dataset.vkey && listEl()?.contains(item)) {
      const part = Array.from(item.querySelectorAll(FOCUSABLE)).indexOf(el)
      heldFocus = { key: item.dataset.vkey, part, el }
    } else if (el && !el.closest('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')) {
      // Somewhere else on the page, not into a dialog the row opened (or its confirm).
      heldFocus = null
    }
  }
  const heldTarget = (): HTMLElement | null => {
    const held = heldFocus
    const item = held ? itemNode(held.key) : undefined
    if (!held || !item) return null
    return item.querySelectorAll<HTMLElement>(FOCUSABLE)[Math.max(0, held.part)] ?? null
  }
  onMount(() => {
    document.addEventListener('focusin', holdFocus)
    onCleanup(() => {
      document.removeEventListener('focusin', holdFocus)
    })
  })
  createEffect(
    on(
      virtual.rendered,
      () => {
        const held = heldFocus
        if (!held || held.el.isConnected) return
        queueMicrotask(() => {
          if (heldFocus !== held || held.el.isConnected) return
          const active = document.activeElement
          if (active !== null && active !== document.body) return
          const target = heldTarget()
          if (target) {
            target.focus({ preventScroll: true })
            return
          }
          // Not rendered: made again a render later, or scrolled away from. It is kept a moment
          // for the first, then forgotten.
          held.lostAt ??= Date.now()
          if (Date.now() - held.lostAt > 1000) heldFocus = null
        })
      },
      { defer: true }
    )
  )
  /** A row about to go: focus held on it moves to the row after it, else the one before. */
  const passHeldFocusOn = (key: string) => {
    const held = heldFocus
    if (held?.key !== key) return
    const { items } = untrack(built)
    const at = items.findIndex((item) => item.key === key)
    const next =
      items.slice(at + 1).find((item) => item.kind === 'row') ??
      items
        .slice(0, Math.max(0, at))
        .reverse()
        .find((item) => item.kind === 'row')
    heldFocus = next ? { ...held, key: next.key } : null
  }

  // The bulk bar floats at the foot of the screen (BulkBar's .bulkBar): it takes the list panel's
  // column across, and its own height decides the room the end of the list, toasts (through
  // --bulk-bar-room) and, from 769 px, Back to top leave for it.
  const bulkShown = () => selectedTransactions().length > 0 || mobileSelectMode()
  const [bulkColumn, setBulkColumn] = createSignal<{ left: number; width: number } | null>(null)
  const [bulkHeight, setBulkHeight] = createSignal(0)
  const measureBulkColumn = () => {
    const box = panelRef?.getBoundingClientRect()
    if (box && box.width > 0) setBulkColumn({ left: box.left, width: box.width })
  }
  createEffect(() => {
    if (!bulkShown() || !pageShown()) return
    measureBulkColumn()
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(measureBulkColumn) : undefined
    if (panelRef) observer?.observe(panelRef)
    window.addEventListener('resize', measureBulkColumn)
    onCleanup(() => {
      observer?.disconnect()
      window.removeEventListener('resize', measureBulkColumn)
    })
  })
  let bulkObserver: ResizeObserver | undefined
  const bulkBarRef = (el: HTMLDivElement) => {
    bulkObserver?.disconnect()
    const read = () => setBulkHeight(el.offsetHeight)
    bulkObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(read) : undefined
    bulkObserver?.observe(el)
    read()
  }
  const bulkStyle = (): JSX.CSSProperties | undefined => {
    const column = bulkColumn()
    return column
      ? { left: `${column.left}px`, width: `${column.width}px`, right: 'auto' }
      : undefined
  }
  /** What the floating bar takes from the foot of the screen, with a gap above it. */
  const bulkRoom = () => (bulkShown() && pageShown() && bulkHeight() > 0 ? bulkHeight() + 12 : 0)
  createEffect(() => {
    const room = bulkRoom()
    const root = document.documentElement
    if (room > 0) root.style.setProperty('--bulk-bar-room', `${String(room)}px`)
    else root.style.removeProperty('--bulk-bar-room')
  })
  onCleanup(() => {
    bulkObserver?.disconnect()
    document.documentElement.style.removeProperty('--bulk-bar-room')
  })

  const backToTopShown = createMemo(
    () => listPhase() === 'ready' && virtual.view().top > virtual.view().height * 2
  )
  const backToTop = () => {
    const view = untrack(virtual.view)
    const reduce =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // Far down, a smooth scroll would pass every page on the way: jump instead.
    const behavior: ScrollBehavior = reduce || view.top > view.height * 4 ? 'auto' : 'smooth'
    window.scrollTo({ top: 0, behavior })
    // The button goes once the top is reached: focus goes to the list's start, so the next Tab
    // goes on from there, without scrolling a second time.
    listStartRef?.focus({ preventScroll: true })
  }

  const selectableLoaded = createMemo(() => transactions().filter((t) => !isForeignRow(t)))

  const allLoadedSelected = createMemo(() => {
    const selectable = selectableLoaded()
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

  const reconciledCount = () => summary()?.reconciled ?? 0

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
  }

  // Selection toggles
  const toggleRowSelection = (id: number) => {
    if (selectedTransactions().includes(id)) {
      dropFromSelection([id])
      return
    }
    const row = transactions().find((t) => t.id === id)
    if (row) selectedRows.set(id, row)
    setSelectedTransactions((prev) => [...prev, id])
  }

  // Select all picks the rows the list holds, never every match of the filter: each bulk action
  // takes the ids it is given, so it only touches rows the person could see when picking them.
  const toggleAllLoaded = (checked: boolean) => {
    const loaded = selectableLoaded()
    if (checked) {
      for (const row of loaded) selectedRows.set(row.id, row)
      setSelectedTransactions((prev) => [...new Set([...prev, ...loaded.map((t) => t.id)])])
    } else {
      dropFromSelection(loaded.map((t) => t.id))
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
        refreshList()
        toast(plainMessage(error, "Couldn't delete that transaction."), 'error')
        return
      }
    }
    passHeldFocusOn(`r:${String(tx.id)}`)
    pager.remove(new Set([tx.id]))
    dropFromSelection([tx.id])
    closeDrawer()
    toast(`Deleted "${tx.description}".`, 'success')
  }

  // A bank line joined to a payment the person added gets its own row again (shared/joinedLines.ts).
  const handleSeparateFromDrawer = async (tx: Transaction, sourceId: number) => {
    if (separating()) return
    setSeparating(true)
    try {
      const preview = await separateLine(tx.id, sourceId, true)
      const what = (
        tx.joined_lines?.find((line) => line.source_id === sourceId)?.label ?? 'Bank line'
      ).toLowerCase()
      const account = preview.row.account_id
        ? accountsById().get(preview.row.account_id)
        : undefined
      const category = preview.row.category_id
        ? categories().find((c) => c.id === preview.row.category_id)?.name
        : undefined
      const confirmed = await showConfirm(
        [
          `New row: ${preview.row.description || 'Untitled entry'} (${account ?? 'No account'}, ${formatDate(preview.row.date)})${category ? `, ${category}` : ''}`,
        ],
        { title: `Separate the ${what}?`, confirmText: 'Separate' }
      )
      if (!confirmed) return
      const before = pager.stats.started
      await separateLine(tx.id, sourceId, false)
      toast(`The ${what} has its own row now.`, 'success')
      closeDrawer()
      if (pager.stats.started === before) refreshList()
    } catch (error) {
      toast(plainMessage(error, "Couldn't separate the line. Try again."), 'error')
      refreshList()
      await pager.settled()
      const updated = transactions().find((t) => t.id === tx.id)
      if (!updated || (updated.joined_lines?.length ?? 0) === 0) closeDrawer()
      else setDrawerTx(updated)
    } finally {
      setSeparating(false)
    }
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
      const before = pager.stats.started
      await unlinkTransfer(tx.id, false)
      toast('Transfer unlinked into two rows.', 'success')
      closeDrawer()
      if (pager.stats.started === before) refreshList()
    } catch (error) {
      const status = errorStatus(error)
      toast(plainMessage(error, "Couldn't unlink this transfer. Try again."), 'error')
      refreshList()
      await pager.settled()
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
    const imported = ids.filter((id) => {
      const row = selectedRow(id)
      return row !== undefined && isImported(row)
    }).length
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
          refreshList()
          throw error
        }
        pager.remove(new Set(ids))
        selectedRows.clear()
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
      const answer = await api.markTransactionsAsLoan({ ids, ...params })
      // Marked with its answer lost: what was asked for is what was done.
      const res = isAnswerLost(answer)
        ? {
            updated: ids.length,
            person_name:
              params.person_name ?? people().find((one) => one.id === params.person_id)?.name,
          }
        : answer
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

  /** Makes a tag of a name and lists it. Null when it was saved and its answer never came. */
  const storeTag = async (
    name: string
  ): Promise<{ id: number; name: string; color: string } | null> => {
    const owner = activeId()
    // Saved with its answer lost, the tag is found again by name (afterLostAnswer.ts).
    const created = await createdRow(
      await api.createTag(name),
      () => api.getTags(),
      (t) => t.name.trim().toLowerCase() === name.trim().toLowerCase()
    )
    if (created === null) {
      bumpTagsVersion()
      return null
    }
    const tag = {
      id: created.id,
      name: created.name ?? name,
      color: created.color,
      profile_id: owner,
    }
    if (!tags().some((t) => t.id === tag.id)) setTags([...tags(), tag])
    bumpTagsVersion()
    return tag
  }

  const createTagInline = async (
    name: string
  ): Promise<{ id: number; name: string; color: string } | null> => {
    try {
      const tag = await storeTag(name)
      if (tag === null) toast(SAVED_NOT_SHOWN.tag({ name }), 'warning')
      return tag
    } catch (error) {
      toast(plainMessage(error, "Couldn't create the tag. Try again."), 'error')
      return null
    }
  }

  /** A tag made in the form by its name, or the one that has the name. What is wrong is said there. */
  const makeFormTag = async (name: string): Promise<{ value: string } | { refused: string }> => {
    const had = ownTags().find((t) => t.name.toLowerCase() === name.toLowerCase())
    if (had) return { value: String(had.id) }
    const [wrong] = Object.values(fieldErrorsOf(checkTagCreate({ name }, defaultTagColor(0))))
    if (wrong !== undefined) return { refused: wrong }
    try {
      const made = await storeTag(name)
      return made ? { value: String(made.id) } : { refused: SAVED_NOT_SHOWN.tag({ name }) }
    } catch (error) {
      return { refused: plainMessage(error, TRANSACTION_FORM.tag) }
    }
  }

  const createCashAccount = async () => {
    try {
      // Saved with its answer lost, the account is found again (afterLostAnswer.ts): an id that
      // is not there is never picked.
      const acc = await createdRow(
        await api.createAccount({
          name: 'Cash',
          type: 'cash',
          currency: getLocalCurrency(),
          balance: 0,
        } as unknown as Parameters<typeof api.createAccount>[0]),
        () => api.getAccounts(),
        (a) => a.name === 'Cash' && a.type === 'cash'
      )
      if (acc === null) {
        txForm.mark('account_id', SAVED_NOT_SHOWN.cashAccount)
        return
      }
      accountToPreselect = false
      txForm.set('account_id', acc.id)
    } catch (error) {
      txForm.mark('account_id', plainMessage(error, TRANSACTION_FORM.cash))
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
    setReceiptPreviewType(file.type)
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
      const { url, type } = await loadReceiptBlobUrl(receipt.id)
      setSelectedReceipt(receipt)
      setReceiptPreviewUrl(url)
      setReceiptPreviewType(type)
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

  // Auto-categorize works through the uncategorised entries, not only the loaded ones: it reads
  // them when it opens, a page of PAGE_LIMIT_MAX at a time.
  const [autoRows, setAutoRows] = createSignal<Transaction[]>([])
  const [autoRead, setAutoRead] = createSignal<ReadState>('waiting')
  const [autoTries, setAutoTries] = createSignal(0)
  createEffect(
    on([isAutoCategorizeModalOpen, autoTries], ([open]) => {
      if (!open) return
      setAutoRead('waiting')
      let cancelled = false
      onCleanup(() => {
        cancelled = true
      })
      void (async () => {
        const rows: Transaction[] = []
        let cursor: string | undefined
        let failed = false
        try {
          do {
            const answer = await source.fetchPage(
              { uncategorised: true, sort: 'date', order: 'desc', limit: PAGE_LIMIT_MAX, cursor },
              new AbortController().signal
            )
            rows.push(...answer.rows)
            cursor = answer.next_cursor ?? undefined
          } while (cursor && rows.length < AUTO_ROWS_MAX && !cancelled)
        } catch (error) {
          console.error('Failed to read the uncategorised entries:', error)
          failed = true
        }
        if (cancelled) return
        batch(() => {
          setAutoRows(rows)
          // What came before a page that failed is there to work through.
          setAutoRead(failed && rows.length === 0 ? 'failed' : 'ready')
        })
      })()
    })
  )

  const handleAutoApplyCategory = async (transactionId: number, categoryId: number) => {
    await api.updateTransaction(transactionId, { category_id: categoryId })
    // Saved: it leaves the modal's list at once (AutoCategorizeModal's applyAll counts on it), so
    // a second Apply after some saves failed sends only those again.
    setAutoRows((rows) => rows.filter((row) => row.id !== transactionId))
  }

  const headingForFocus = () => {
    const h = headerRef?.querySelector<HTMLElement>('h1, h2') ?? headerRef
    if (h && !h.hasAttribute('tabindex')) h.tabIndex = -1
    return h
  }

  const retryFirstRead = () => {
    source.invalidate()
    pager.retry()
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
    // Two profiles' categories of one name are one chip: a figure opens the entries of both.
    const nameOfCategory = (id: number) => categoryById().get(id)?.name ?? `Category #${id}`
    for (const catId of selectedCategories()) {
      const name = nameOfCategory(catId)
      if (chips.some((chip) => chip.label === `Category: ${name}`)) continue
      chips.push({
        key: `cat-${catId}`,
        label: `Category: ${name}`,
        remove: () => {
          setSelectedCategories((prev) => prev.filter((id) => nameOfCategory(id) !== name))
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
        },
      })
    }
    if (!showReconciled()) {
      chips.push({
        key: 'reconciled-hidden',
        label: 'Reconciled: hidden',
        remove: () => {
          setShowReconciled(true)
        },
      })
    }
    return chips
  })

  /** The page's three dots: beside the filters' button on a phone, at the end of the filters else. */
  const pageTools = () => (
    <Writable>
      <span class={styles.tools}>
        <TransactionTools
          class={styles.toolsDots}
          uncategorized={summary()?.uncategorised_all ?? 0}
          onAutoCategorize={() => setAutoCategorizeModalOpen(true)}
          selection={
            isMobile()
              ? {
                  on: mobileSelectMode,
                  onToggle: () => {
                    const next = !mobileSelectMode()
                    setMobileSelectMode(next)
                    if (!next) setSelectedTransactions([])
                  },
                }
              : undefined
          }
        />
      </span>
    </Writable>
  )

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

  const renderDesktopRow = (tx: Transaction, vkey: string) => {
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
        data-vkey={vkey}
        aria-rowindex={virtual.indexOf(vkey) + 2}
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
          {/* The label draws nothing; with a finger on a tablet it takes the whole cell. */}
          <label class={styles.rowCheckArea}>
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
          </label>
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
              data-test-id="transactions-row-name"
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
                      style={{ background: tagColour(tag.color) }}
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

  /** A day's net as its header shows it: every matching entry of the day, loaded or not. */
  const dayNetLabel = (day: string): string => {
    listVersion()
    const total = pager.dayTotals.get(day)
    if (!total) return ''
    return dayGroupNetLabel(
      { dailyNet: total.net, hasIncomeOrExpense: total.flow, transferCount: total.transfers },
      localCurrency()
    )
  }

  /** The height rows are drawn at now, for the placeholders that stand in for them. */
  const rowHeight = createMemo(() => {
    const rows = virtual.rendered().filter((item) => item.kind === 'row')
    if (rows.length === 0) return ESTIMATES[layout()].row
    return Math.round(virtual.sizeOf(rows) / rows.length)
  })

  const entriesLabel = () => {
    const n = summary()?.count ?? transactions().length
    return `${formatNumber(n)} ${n === 1 ? 'entry' : 'entries'}`
  }

  const renderListEnd = () => (
    <p class={styles.listEnd} data-test-id="transactions-list-end">
      {entriesLabel()}
    </p>
  )

  const renderLoadMoreFailed = (message = "Couldn't load more entries.") => (
    <div class={styles.loadMoreFailed} data-test-id="transactions-load-more-failed">
      <span>{message}</span>
      <button
        type="button"
        class={shell.btnSecondary}
        onClick={() => {
          pager.retry()
        }}
      >
        Retry
      </button>
    </div>
  )

  /** A dropped stretch: placeholder rows at the height the real ones took, until they are back. */
  const gapStyle = (item: Extract<ListItem, { kind: 'gap' }>) => ({
    height: `${item.estimate}px`,
    '--row-h': `${rowHeight()}px`,
  })

  const renderDesktopItem = (item: ListItem) => {
    if (item.kind === 'row') return renderDesktopRow(item.tx, item.key)
    if (item.kind === 'day') {
      return (
        <tr
          class={styles.dayDividerRow}
          data-test-id="transactions-day-group"
          data-vkey={item.key}
          aria-rowindex={virtual.indexOf(item.key) + 2}
        >
          <td colSpan={6}>
            <div class={styles.dayDividerFlex}>
              <span>{dayGroupLabel(item.day)}</span>
              <span class={styles.dayLine} aria-hidden="true" />
              <span class={styles.dayDividerNet}>{dayNetLabel(item.day)}</span>
            </div>
          </td>
        </tr>
      )
    }
    return (
      <tr
        class={styles.gapRow}
        data-vkey={item.key}
        data-test-id="transactions-gap"
        aria-hidden={item.state === 'failed' ? undefined : 'true'}
      >
        <td colSpan={6} style={gapStyle(item)}>
          <Show when={item.state === 'failed'}>
            {renderLoadMoreFailed("Couldn't load these entries.")}
          </Show>
        </td>
      </tr>
    )
  }

  const renderMobileRow = (item: Extract<ListItem, { kind: 'row' }>) => {
    const tx = item.tx
    const selected = () => selectedTransactions().includes(tx.id)
    const foreign = () => isForeignRow(tx)
    const subline = () => {
      const flow = accountFlowLabel(tx, accountsById())
      const linked = (tx.source_count ?? 0) >= 2 ? `From ${tx.source_count} rows` : ''
      const parts: string[] = []
      if (tx.type !== 'transfer') parts.push(tx.category_name || 'Uncategorized')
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
        class={styles.mItem}
        classList={{ [styles.mItemLast]: item.last }}
        data-vkey={item.key}
        role="listitem"
      >
        <div
          class={styles.txRowMobile}
          classList={{
            [styles.txRowMobileSelected]: selected(),
            [styles.mRowFirst]: item.first,
            [styles.mRowLast]: item.last,
            [styles.txRowStickyOffset]: stickyPeriodBar(),
          }}
          data-test-id="transactions-row"
          tabIndex={-1}
          onClick={activateMobileRow}
          onKeyDown={(event) => {
            mobileRowKey(event, activateMobileRow)
          }}
        >
          <span
            class={styles.txTile}
            classList={{
              [styles.txTileCheck]: mobileSelectMode(),
              [styles.txTileCheckSelected]: mobileSelectMode() && selected(),
            }}
            aria-hidden="true"
          >
            <Show when={mobileSelectMode()} fallback={renderCategoryGlyph(tx, 16)}>
              <Show when={selected()}>
                <svg
                  width="15"
                  height="15"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                  viewBox="0 0 24 24"
                >
                  <path d="M5 13l4 4L19 7" stroke-linecap="round" stroke-linejoin="round" />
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
                tabIndex={-1}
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
            <Show when={fxLine()}>{(fx) => <span class={styles.amtFx}>{fx()}</span>}</Show>
          </span>
        </div>
      </div>
    )
  }

  // A day's heading covers the one before it at the top, so it is solid from the first touch.
  const dayInFlow = createFlowMarks(36)
  const renderMobileItem = (item: ListItem) => {
    if (item.kind === 'row') return renderMobileRow(item)
    if (item.kind === 'day') {
      return (
        <div
          ref={dayInFlow}
          class={styles.dayHeader}
          classList={{ [styles.dayHeaderStickyOffset]: stickyPeriodBar() }}
          data-test-id="transactions-day-group"
          data-vkey={item.key}
          role="listitem"
        >
          <span>{dayGroupLabel(item.day)}</span>
          <span class={styles.dayLine} aria-hidden="true" />
          <span class={styles.dayDividerNet}>{dayNetLabel(item.day)}</span>
        </div>
      )
    }
    return (
      <div
        class={styles.mGap}
        style={gapStyle(item)}
        data-vkey={item.key}
        data-test-id="transactions-gap"
        role={item.state === 'failed' ? 'listitem' : undefined}
        aria-hidden={item.state === 'failed' ? undefined : 'true'}
      >
        <Show when={item.state === 'failed'}>
          {renderLoadMoreFailed("Couldn't load these entries.")}
        </Show>
      </div>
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
            aria-label={stepLabel(period(), -1)}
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
            aria-label={stepLabel(period(), 1)}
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
                }}
              />
              <Show when={searchTerm().length > 0}>
                <button
                  type="button"
                  class={styles.searchClearBtn}
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchTerm('')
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
              [styles.mobileIconBtnActive]: secondaryFilterCount() > 0,
            }}
            aria-label={TOOLS.openFilters}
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

          <Show when={isMobile()}>{pageTools()}</Show>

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
                }}
              />
              <Show when={searchTerm().length > 0}>
                <button
                  type="button"
                  class={styles.searchClearBtn}
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchTerm('')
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
              {withSlots(TOOLS.openedFrom(slots('figure')), {
                figure: () => <strong>{label()}</strong>,
              })}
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
          <span>{uncategorisedNote(summary()?.count ?? 0)}</span>
          <span class={styles.bannerActions}>
            <Show when={(summary()?.count ?? 0) > 0}>
              <Writable>
                <button
                  ref={(el) => {
                    // It leaves with the last entry filed: focus goes on to the button beside it.
                    handFocusOn(el, () => showEveryRef ?? null)
                    onCleanup(() => {
                      if (document.activeElement === el) showEveryRef?.focus()
                    })
                  }}
                  type="button"
                  class={styles.bannerAction}
                  data-test-id="uncategorised-auto-categorize"
                  onClick={() => {
                    setAutoCategorizeModalOpen(true)
                  }}
                >
                  {TOOLS.autoCategorize}
                </button>
              </Writable>
            </Show>
            <button
              ref={showEveryRef}
              type="button"
              class={styles.bannerAction}
              data-test-id="uncategorised-show-all"
              onClick={() => {
                setUncategorisedOnly(false)
              }}
            >
              Show every entry
            </button>
          </span>
        </div>
      </Show>

      {/* Unified 4-cell flat hairline KPI strip + flat 3px ratio bar */}
      <section
        class={styles.kpiWrap}
        aria-label="Period summary"
        aria-busy={figures() === 'waiting' ? 'true' : undefined}
        data-test-id="transactions-summary"
      >
        <div class={`${styles.kpiGrid} ${shell.kpiFlow}`}>
          <div class={styles.kpiCell} data-test-id="tx-kpi-income">
            <span class={styles.kpiLabel}>Income</span>
            <span class={`${styles.kpiValue} ${styles.toneIncome}`}>
              <Figure state={figures()} chars={6}>
                +{formatCurrency(metrics().income, localCurrency())}
              </Figure>
            </span>
            <span class={`${styles.kpiSub} ${styles.kpiSubHide}`}>
              <FigureLine state={figures()}>
                {metrics().incomeCount} {metrics().incomeCount === 1 ? 'entry' : 'entries'}
              </FigureLine>
            </span>
          </div>

          <div class={styles.kpiCell} data-test-id="tx-kpi-expenses">
            <span class={styles.kpiLabel}>Expenses</span>
            <span class={`${styles.kpiValue} ${styles.toneExpense}`}>
              <Figure state={figures()} chars={6}>
                -{formatCurrency(metrics().expenses, localCurrency())}
              </Figure>
            </span>
            <span class={`${styles.kpiSub} ${styles.kpiSubHide}`}>
              <FigureLine state={figures()}>
                {metrics().expenseCount} {metrics().expenseCount === 1 ? 'entry' : 'entries'}
              </FigureLine>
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
              <Figure state={figures()} chars={6}>
                {formatSignedMoney(metrics().net, localCurrency())}
              </Figure>
            </span>
            <span class={`${styles.kpiSub} ${styles.kpiSubHide}`}>
              <FigureLine state={figures()}>
                {metrics().savingsRatePct !== null
                  ? metrics().net >= 0
                    ? `${metrics().savingsRatePct}% saved`
                    : 'Net outflow'
                  : periodLabel()}
              </FigureLine>
            </span>
          </div>

          <div class={styles.kpiCell} data-test-id="tx-kpi-entries">
            <span class={styles.kpiLabel}>Entries</span>
            <span class={styles.kpiValue}>
              <Figure state={figures()} chars={4}>
                {metrics().count}
              </Figure>
            </span>
            <span class={`${styles.kpiSub} ${styles.kpiSubHide}`}>
              <FigureLine state={figures()}>{periodLabel()}</FigureLine>
            </span>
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
          read={categoriesRead()}
          readFailed="Your categories didn't load."
          onRetry={() => void loadCategories()}
          selectedIds={selectedCategories()}
          renderIcon={(opt) => getCategorySvg(opt.label, 14, opt.icon ?? null)}
          onChange={(next) => {
            setSelectedCategories(next)
          }}
        />

        <MultiSelectDropdown
          testId="filter-account"
          ariaLabel="Filter by account"
          allLabel="All accounts"
          selectedCountLabel={(n) => (n === 1 ? '1 account' : `${n} accounts`)}
          options={accountFilterOptions()}
          read={accountsRead()}
          readFailed="Your accounts didn't load."
          onRetry={() => void loadAccounts()}
          selectedIds={selectedAccountIds()}
          onChange={(next) => {
            setSelectedAccountIds(next)
          }}
        />

        <MultiSelectDropdown
          testId="filter-tag"
          ariaLabel="Filter by tag"
          allLabel="All tags"
          selectedCountLabel={(n) => (n === 1 ? '1 tag' : `${n} tags`)}
          options={tagFilterOptions()}
          read={tagsRead()}
          readFailed="Your tags didn't load."
          onRetry={() => void readTags()}
          selectedIds={selectedTags()}
          onChange={(next) => {
            setSelectedTags(next)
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
          }}
        >
          {showReconciled()
            ? `Reconciled: shown${reconciledCount() > 0 ? ` (${reconciledCount()})` : ''}`
            : 'Reconciled: hidden'}
        </button>

        <button
          type="button"
          class={styles.filterBtn}
          data-test-id="filter-clear"
          onClick={clearAllFilters}
        >
          Clear filters
        </button>

        <Show when={!isMobile()}>{pageTools()}</Show>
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
      <RecurringStrip categories={activeCategories()} accounts={moneyAccounts(activeAccounts())} />

      {/* Inline flat hairline Bulk Action Bar */}
      <BulkBar
        ref={bulkBarRef}
        style={bulkStyle()}
        selectedCount={selectedTransactions().length}
        mobileSelectMode={mobileSelectMode()}
        categories={activeCategories()}
        tags={ownTags()}
        categoriesRead={categoriesRead()}
        tagsRead={tagsRead()}
        onRetryCategories={() => void loadCategories()}
        onRetryTags={() => void readTags()}
        people={people()}
        onClearSelection={() => setSelectedTransactions([])}
        onExitMobileSelectMode={() => setMobileSelectMode(false)}
        onDeleteSelected={() => {
          void handleBulkDelete()
        }}
        onReconcileSelected={() => void askToReconcile(selectedTransactions())}
        onChangeCategory={(catId) => {
          void handleBulkChangeCategory(catId)
        }}
        onChangeType={(nextType) => {
          void handleBulkChangeType(nextType)
        }}
        onApplyTags={handleBulkApplyTags}
        onCreateTag={createTagInline}
        onMarkAsLoan={handleBulkMarkAsLoan}
        loanPayment={() => {
          const chosen = new Set(selectedTransactions())
          return bulkCharges(transactions().filter((t) => chosen.has(t.id)))
        }}
        onLoanPaymentBound={() => {
          setSelectedTransactions([])
          setMobileSelectMode(false)
        }}
      />

      {/* The quick entries waiting on this device, drawn as rows, outside the panel's states so
          they show while it loads, failed or is empty (QueuedRows.tsx) */}
      <QueuedRows
        query={baseQuery()}
        activeProfileId={activeId()}
        profileIds={shownProfileIds()}
        categories={categories()}
        accounts={accounts()}
        mobile={isMobile()}
        listRows={transactions()}
        listSettled={() => pager.settled()}
      />

      {/* Main ledger / list panel: rows load as the list scrolls, and only those near the screen
          are rendered (virtualWindow.ts) */}
      <div
        id="transactions-ledger-panel"
        ref={panelRef}
        class={styles.ledgerPanel}
        style={{ 'padding-bottom': bulkRoom() > 0 ? `${String(bulkRoom())}px` : undefined }}
        role="tabpanel"
        aria-labelledby={`tx-tab-${activePillId()}`}
      >
        <Switch>
          <Match when={listPhase() === 'idle' || (listPhase() === 'first' && !listStale())}>
            <div class={styles.loadingCard} data-test-id="transactions-loading" aria-busy="true">
              <div class={styles.skeletonRow} />
              <div class={styles.skeletonRow} />
              <div class={styles.skeletonRow} />
              <div class={styles.skeletonRow} />
            </div>
          </Match>

          <Match when={listPhase() === 'failed'}>
            <TransactionsDidNotLoad
              failure={pager.failure}
              onRetry={retryFirstRead}
              focusTarget={headingForFocus}
            />
          </Match>

          <Match
            when={
              !listStale() && transactions().length === 0 && (summary()?.scope_count ?? 0) === 0
            }
          >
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

          <Match when={!listStale() && built().items.length === 0 && listTail() === 'done'}>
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
              ref={(el) => {
                listStartRef = el
              }}
              class={styles.mobileLedgerWrap}
              tabIndex={-1}
            >
              <button
                ref={listKeysRef}
                type="button"
                class={styles.listKeys}
                data-test-id="transactions-list-keys"
                onClick={enterMobileRows}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowDown') return
                  event.preventDefault()
                  enterMobileRows()
                }}
              >
                Up and Down move through the entries, Enter opens one
              </button>
              <div
                ref={setListEl}
                class={styles.mobileLedger}
                classList={{ [styles.listStale]: listStale() }}
                data-test-id="transactions-mobile-list"
                data-tour="transactions-table"
                role="list"
                aria-label="Transactions"
                aria-busy={listBusy() || listStale() ? 'true' : 'false'}
              >
                <div
                  class={styles.vSpacer}
                  style={{ height: `${topSpace()}px` }}
                  aria-hidden="true"
                />
                <Show when={pinnedHeader()?.item} keyed>
                  {(item) => renderMobileItem(item)}
                </Show>
                <Show when={pinnedHeader()}>
                  <div
                    class={styles.vSpacer}
                    style={{ height: `${pinnedGap()}px` }}
                    aria-hidden="true"
                  />
                </Show>
                <For each={virtual.rendered()}>{(item) => renderMobileItem(item)}</For>
                <div
                  class={styles.vSpacer}
                  style={{ height: `${bottomSpace()}px` }}
                  aria-hidden="true"
                />
              </div>
              <Switch>
                <Match when={listTail() === 'failed'}>{renderLoadMoreFailed()}</Match>
                <Match when={listTail() !== 'done'}>
                  <For each={[0, 1, 2]}>
                    {() => (
                      <div
                        class={styles.mSkeleton}
                        style={{ height: `${rowHeight()}px` }}
                        aria-hidden="true"
                        data-test-id="transactions-skeleton"
                      >
                        <span class={styles.skeletonBar} />
                      </div>
                    )}
                  </For>
                </Match>
                <Match when={built().items.length > 0}>{renderListEnd()}</Match>
              </Switch>
            </div>
          </Match>

          <Match when={!isMobile()}>
            {/* Desktop fixed-layout 6-column aligned ledger (> 768px, zero horizontal scroll) */}
            <div
              ref={(el) => {
                listStartRef = el
              }}
              class={styles.ledgerCard}
              data-test-id="transactions-table"
              data-tour="transactions-table"
              tabIndex={-1}
            >
              <table
                class={styles.ledgerTable}
                classList={{ [styles.listStale]: listStale() }}
                aria-rowcount={-1}
                aria-busy={listBusy() || listStale() ? 'true' : 'false'}
              >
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
                      <label class={styles.rowCheckArea}>
                        <input
                          type="checkbox"
                          class={styles.rowCheck}
                          aria-label="Select all loaded transactions"
                          title="Selects the entries loaded so far"
                          disabled={selectableLoaded().length === 0}
                          checked={allLoadedSelected()}
                          onChange={(e) => {
                            toggleAllLoaded(e.currentTarget.checked)
                          }}
                        />
                      </label>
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
                    <th>Account / flow</th>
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
                <tbody ref={setListEl}>
                  <tr class={styles.vSpacerRow} aria-hidden="true">
                    <td colSpan={6} style={{ height: `${topSpace()}px` }} />
                  </tr>
                  <For each={virtual.rendered()}>{(item) => renderDesktopItem(item)}</For>
                  <tr class={styles.vSpacerRow} aria-hidden="true">
                    <td colSpan={6} style={{ height: `${bottomSpace()}px` }} />
                  </tr>
                </tbody>
                <tbody>
                  <Switch>
                    <Match when={listTail() === 'failed'}>
                      <tr class={styles.tailRow}>
                        <td colSpan={6}>{renderLoadMoreFailed()}</td>
                      </tr>
                    </Match>
                    <Match when={listTail() !== 'done'}>
                      <For each={[0, 1, 2]}>
                        {() => (
                          <tr
                            class={styles.skeletonTr}
                            aria-hidden="true"
                            data-test-id="transactions-skeleton"
                          >
                            <td colSpan={6} style={{ height: `${rowHeight()}px` }}>
                              <span class={styles.skeletonBar} />
                            </td>
                          </tr>
                        )}
                      </For>
                    </Match>
                  </Switch>
                </tbody>
              </table>
              <Show when={listTail() === 'done' && built().items.length > 0}>
                {renderListEnd()}
              </Show>
            </div>
          </Match>
        </Switch>

        <div
          class={styles.srOnly}
          role="status"
          aria-live="polite"
          data-test-id="transactions-live"
        >
          {liveMessage()}
        </div>
      </div>

      <Show when={backToTopShown()}>
        <button
          type="button"
          class={styles.backToTop}
          style={{
            // From 769 px the bulk bar stands at the foot of the list's column: Back to top over it.
            bottom:
              !isMobile() && bulkRoom() > 0
                ? `calc(${String(20 + bulkRoom())}px + env(safe-area-inset-bottom, 0px))`
                : undefined,
          }}
          data-test-id="transactions-back-to-top"
          data-back-to-top=""
          onClick={backToTop}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
          <span>Back to top</span>
        </button>
      </Show>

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
            returnFocusTo={heldTarget}
            mode={mode()}
            transaction={drawerTx()}
            copiedFrom={copiedRow()}
            readOnlyReason={lockedHint()}
            txForm={txForm}
            profileId={formProfileId()}
            filteredCategories={filteredFormCategories()}
            categoriesRead={categoriesRead()}
            onRetryCategories={() => {
              void loadCategories()
            }}
            people={people()}
            formAccounts={formAccounts()}
            accountsRead={accountsRead()}
            onRetryAccounts={() => {
              void loadAccounts()
            }}
            onCreateCashAccount={createCashAccount}
            ownTags={ownTags()}
            formTags={formTags()}
            tagsRead={tagsRead()}
            onRetryTags={() => void readTags()}
            onTags={setFormTags}
            onMakeTag={makeFormTag}
            reconciled={drawerReconciled()}
            onReconciled={setDrawerReconciled}
            existingReceipt={existingReceipt()}
            selectedFile={selectedFile()}
            receiptPreviewUrl={receiptPreviewUrl()}
            onReceiptFileSelect={handleReceiptFileSelect}
            onViewReceipt={(tx) => {
              void openReceiptViewer(tx)
            }}
            onRemoveReceipt={handleRemoveReceiptInDrawer}
            onChooseType={(next) => {
              txForm.set('type', next)
              // One of the other kind does not fit. "Uncategorized" does.
              if (txForm.values.category_id !== UNCATEGORIZED) txForm.set('category_id', null)
              txForm.set('person_id', null)
              txForm.set('person_name', '')
              txForm.set('loan_role', null)
            }}
            onDuplicate={openDuplicateDrawer}
            onDelete={handleDeleteFromDrawer}
            onUnlink={handleUnlinkFromDrawer}
            unlinking={unlinking()}
            onSeparate={handleSeparateFromDrawer}
            separating={separating()}
            onClose={closeDrawer}
          />
        )}
      </Show>

      {/* The filters on a phone, a sheet from the bottom */}
      <Show when={filterSheetOpen()}>
        <TransactionFilterSheet
          categories={categories()}
          accounts={accounts()}
          tags={ownTags()}
          categoriesRead={categoriesRead()}
          accountsRead={accountsRead()}
          tagsRead={tagsRead()}
          onRetryCategories={() => void loadCategories()}
          onRetryAccounts={() => void loadAccounts()}
          onRetryTags={() => void readTags()}
          selectedCategories={selectedCategories()}
          selectedAccountIds={selectedAccountIds()}
          selectedTags={selectedTags()}
          showReconciled={showReconciled()}
          matchCount={summary()?.count ?? 0}
          onCategoriesChange={(ids) => {
            setSelectedCategories(ids)
          }}
          onAccountsChange={(ids) => {
            setSelectedAccountIds(ids)
          }}
          onTagsChange={(ids) => {
            setSelectedTags(ids)
          }}
          onToggleReconciled={() => {
            setShowReconciled((v) => !v)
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
            {...pressBeside(() => {
              closeReceiptViewer()
            })}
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

              {/* A photo as an image and a PDF in the browser's PDF viewer, each from a Blob the
                  app typed itself (api.getReceiptFile); any other file only as a download. */}
              <Switch
                fallback={
                  <div class={styles.receiptNoPreview} data-test-id="receipt-no-preview">
                    <FileIcon />
                    <span>No preview for this file</span>
                  </div>
                }
              >
                <Match when={receiptPreview(receiptPreviewType()) === 'image'}>
                  <img
                    src={receiptPreviewUrl() || ''}
                    alt="Receipt"
                    class={styles.receiptImgFull}
                  />
                </Match>
                <Match when={receiptPreview(receiptPreviewType()) === 'pdf'}>
                  <object
                    type="application/pdf"
                    data={receiptPreviewUrl() || ''}
                    aria-label="Receipt document"
                    class={styles.receiptPdfFrame}
                    data-test-id="receipt-pdf"
                  >
                    <div class={styles.receiptNoPreview}>
                      <FileIcon />
                      <span>No preview for this file</span>
                    </div>
                  </object>
                </Match>
              </Switch>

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
          uncategorizedTransactions={autoRows}
          read={autoRead}
          onRetry={() => setAutoTries((n) => n + 1)}
          categories={activeCategories}
          accountName={(id) => accountsById().get(id)}
          onApply={handleAutoApplyCategory}
        />
      </Writable>
    </div>
  )
}
