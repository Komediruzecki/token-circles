/**
 * Who owes whom (People Ledger): per-person open balances, chronological rows with running
 * balance and role-disagreement flags, unnamed loan rows inbox, household profile linking,
 * person merge, and quick recording of money lent, borrowed, or repaid.
 *
 * GIVEN a person on Who owes whom
 * THEN each person is one compact row: their name, what is open with them and which way, and Edit,
 *   Lend and Borrow, each opening its dialog in place
 * WHEN they press a row (a click or a tap anywhere on it, or Enter or Space on the name)
 * THEN it opens downwards, the way a loan's card does on Loans: what is open, Record a repayment
 *   and Forgive the rest, the balance over time and every row in date order (PersonPanel). One
 *   row is open at a time; a second press, Close or Escape shuts it
 * WHEN they add a person
 * THEN it is the add button's Add person at the bottom right; with nobody here yet, the empty
 *   page's own Add person opens the same dialog
 * WHEN a link names a person (`#people?person=<id>`, or the old `#people/<id>`)
 * THEN People opens with that person's row open and brought into view (peopleRoute.ts)
 *
 * GIVEN loan rows that name nobody (an import's "borrowed" with no name beside it)
 * THEN "Not named yet" is the first row of the list, shown only while it has rows
 * WHEN they open it (or follow `#people?person=unnamed`, or an old link to #people/unnamed)
 * THEN it opens in place to those rows, each with Assign a person (someone on the list) and New
 *   person (add them and assign in one step), and Assign selected for several at once
 * WHEN the last of them is assigned
 * THEN the row goes, and focus moves to the person they went to
 */
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  untrack,
} from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import {
  formatPersonBalancePhrase,
  loanCategoryDefaults,
  pickLoanCategoryName,
} from '../../../../shared/peopleLedger'
import { sameProfileName } from '../../../../shared/profileSchema'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import PageTitle from '../../components/PageTitle'
import { Writable } from '../../components/WriteGate'
import { createdRow, savedButNotShown } from '../../core/afterLostAnswer'
import { api, apiPost, formatCurrency, getLocalCurrency, showToast } from '../../core/api'
import { ApiError, isAnswerLost, plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { changedFields } from '../../core/changedFields'
import { showConfirm } from '../../core/confirmStore'
import { convertToBase } from '../../core/currency'
import { entityVersion } from '../../core/dataVersions'
import { moneyAccounts } from '../../core/moneyAccounts'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive, usePageActive } from '../../core/pageVisibility'
import { activeIsReadOnly, isTotalsOnly } from '../../core/profileAccess'
import { rowsOfProfile } from '../../core/quickEntryLists'
import { readAmount, writeAmount } from '../../core/typedNumber'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { localToday } from '../../utils/period'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import styles from './PeoplePage.module.css'
import { takePersonFromAddress, UNNAMED_ROW } from './peopleRoute'
import PersonPanel, { ROLE_LABELS } from './PersonPanel'
import type { JSX } from 'solid-js'
import type {
  CurrencyOpenBalance,
  HouseholdUnlinkedSummaryItem,
  LoanRole,
  PeopleListSummary,
  PersonLedgerRow,
  PersonRecord,
  PersonSummaryItem,
  UnnamedLoanSummary,
} from '../../../../shared/peopleLedger'
import type { Account, Category } from '../../types/models'
import type { PeopleRow } from './peopleRoute'
import type { PanelStatus, PersonDetailData } from './PersonPanel'

interface UnnamedData {
  rows: PersonLedgerRow[]
  balances: CurrencyOpenBalance[]
  count: number
  last_date: string | null
}

/** What the record dialog needs of a person: who, and what is open with them. */
interface RecordTarget {
  id: number
  name: string
  balances: CurrencyOpenBalance[]
}

/** What the edit dialog needs of a person. */
type EditablePerson = Pick<PersonRecord, 'id' | 'name' | 'note' | 'linked_profile_id'>

/** What each of a row's quick actions records. */
type RecordKind = 'lend' | 'borrow' | 'repayment'

const panelId = (personId: number) => `person-panel-${personId}`

/** The open part of "Not named yet". */
const UNNAMED_PANEL_ID = 'people-unnamed-panel'

/** How the assign dialog opens: on the people list, or on a new person's name. */
type AssignMode = 'pick' | 'new'

/** The X in each dialog's corner. */
function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        d="M6 6l12 12M18 6L6 18"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
      />
    </svg>
  )
}

/** The pull at a row's end: it says the row opens downwards, and turns over once it has. */
function RowHandle() {
  return (
    <span class={styles.rowHandle} aria-hidden="true">
      <svg
        width="12"
        height="12"
        fill="none"
        stroke="currentColor"
        stroke-width="2.4"
        stroke-linecap="round"
        stroke-linejoin="round"
        viewBox="0 0 24 24"
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
    </span>
  )
}

export default function PeoplePage() {
  const state = useAppState()
  let headerRef: HTMLElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const active = usePageActive('people')

  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<string | null>(null)

  const [summary, setSummary] = createSignal<PeopleListSummary | null>(null)
  // The loan rows that name nobody, read while "Not named yet" is open.
  const [unnamedData, setUnnamedData] = createSignal<UnnamedData | null>(null)
  const [unnamedStatus, setUnnamedStatus] = createSignal<PanelStatus>('loading')
  const [accounts, setAccounts] = createSignal<Account[]>([])
  const [categories, setCategories] = createSignal<Category[]>([])

  const [settledOpen, setSettledOpen] = createSignal<boolean | null>(null)
  const [selectedUnnamedIds, setSelectedUnnamedIds] = createSignal<number[]>([])

  // The open row (a person's, or "Not named yet"), a person's rows as read for it, and how that
  // read went.
  const [openId, setOpenId] = createSignal<PeopleRow | null>(null)
  const [detail, setDetail] = createSignal<PersonDetailData | null>(null)
  const [detailStatus, setDetailStatus] = createSignal<PanelStatus>('loading')
  /** A row a link asked for: it is brought into view once the list has it. */
  const [pendingReveal, setPendingReveal] = createSignal<PeopleRow | null>(null)

  // Add / Edit Person modal
  const [personModalOpen, setPersonModalOpen] = createSignal(false)
  const [editingPerson, setEditingPerson] = createSignal<EditablePerson | null>(null)
  const [personName, setPersonName] = createSignal('')
  const [personNote, setPersonNote] = createSignal('')
  const [personLinkedProfile, setPersonLinkedProfile] = createSignal('')
  const [personFormError, setPersonFormError] = createSignal<string | null>(null)
  const [savingPerson, setSavingPerson] = createSignal(false)

  // The assign dialog, for loan rows that name nobody
  const [nameModalIds, setNameModalIds] = createSignal<number[] | null>(null)
  const [nameModalMode, setNameModalMode] = createSignal<AssignMode>('pick')
  /**
   * Who the last assign went to, and the list as it was: once the list is read again, focus goes to
   * that person when no loan row is left to assign, and back to "Not named yet" when some are.
   */
  const [assignedTo, setAssignedTo] = createSignal<{
    personId: number
    before: PeopleListSummary | null
  } | null>(null)
  const [nameTargetChoice, setNameTargetChoice] = createSignal('')
  const [nameNewInput, setNameNewInput] = createSignal('')
  const [nameFormError, setNameFormError] = createSignal<string | null>(null)
  const [savingName, setSavingName] = createSignal(false)

  // Record loan / repayment modal
  const [recordTarget, setRecordTarget] = createSignal<RecordTarget | null>(null)
  const [recordMode, setRecordMode] = createSignal<'loan' | 'repayment' | null>(null)
  const [recordDirection, setRecordDirection] = createSignal<'out' | 'in'>('out')
  const [recordAmount, setRecordAmount] = createSignal('')
  const [recordCurrency, setRecordCurrency] = createSignal(getLocalCurrency())
  const [recordDate, setRecordDate] = createSignal(localToday())
  const [recordAccountId, setRecordAccountId] = createSignal('')
  const [recordDescription, setRecordDescription] = createSignal('')
  const [recordFormError, setRecordFormError] = createSignal<string | null>(null)
  const [savingRecord, setSavingRecord] = createSignal(false)

  // Merge person modal
  const [mergeSource, setMergeSource] = createSignal<PersonSummaryItem | null>(null)
  const [mergeTargetId, setMergeTargetId] = createSignal('')
  const [mergeError, setMergeError] = createSignal<string | null>(null)
  const [savingMerge, setSavingMerge] = createSignal(false)

  useSheetViewport(
    () =>
      personModalOpen() ||
      nameModalIds() !== null ||
      recordMode() !== null ||
      mergeSource() !== null
  )

  /** Open a row (a person's, or "Not named yet") and bring it into view once the list has it. */
  const revealRow = (key: PeopleRow) => {
    setOpenId(key)
    setPendingReveal(key)
  }

  // A link that names a row: read once, at the start and on each change of address.
  const linked = takePersonFromAddress()
  if (linked !== null) revealRow(linked)

  onMount(() => {
    const syncHash = () => {
      const row = takePersonFromAddress()
      if (row !== null) revealRow(row)
    }
    window.addEventListener('hashchange', syncHash)
    onCleanup(() => {
      window.removeEventListener('hashchange', syncHash)
    })
  })

  let loadSeq = 0
  const loadView = async () => {
    const seq = ++loadSeq
    setLoadError(null)
    try {
      const [sum, accts, cats] = await Promise.all([
        api.getPeople(),
        api.getAccounts('active').catch((): Account[] => []),
        api.getCategories('active').catch((): Category[] => []),
      ])
      if (seq !== loadSeq) return
      const activeId = activeProfileId()
      setSummary(sum)
      // A payment to or from a person moves money: never through a home or a car.
      setAccounts(moneyAccounts(rowsOfProfile(Array.isArray(accts) ? accts : [], activeId)))
      setCategories(rowsOfProfile(Array.isArray(cats) ? cats : [], activeId))
    } catch (err) {
      if (seq !== loadSeq) return
      setLoadError(plainMessage(err, "Couldn't load Who owes whom. Try again."))
    } finally {
      if (seq === loadSeq) {
        setLoading(false)
        signalPageReady('people')
      }
    }
  }

  // Another profile, other people: the open row closes before the list loads, so a person id from
  // the last profile is never read in this one.
  let prevProfileVersion = state.profileVersion
  refetchOnActive(
    'people',
    () =>
      [
        state.profileVersion,
        entityVersion('people'),
        entityVersion('transactions'),
        entityVersion('categories'),
      ] as const,
    () => {
      if (state.profileVersion !== prevProfileVersion) {
        prevProfileVersion = state.profileVersion
        setOpenId(null)
        setPendingReveal(null)
      }
      void loadView()
    }
  )

  // The open row's rows: read as it opens, and again whenever what they are made of changes.
  let detailSeq = 0
  const loadDetail = async (personId: number) => {
    const seq = ++detailSeq
    setDetailStatus('loading')
    try {
      const res = await api.getPersonRows(personId)
      if (seq !== detailSeq || openId() !== personId) return
      setDetail(res)
      setDetailStatus('ready')
    } catch {
      if (seq !== detailSeq) return
      setDetailStatus('error')
    }
  }
  refetchOnActive(
    'people',
    () =>
      [
        openId(),
        state.profileVersion,
        entityVersion('people'),
        entityVersion('transactions'),
        entityVersion('categories'),
      ] as const,
    () => {
      const personId = openId()
      // Another person's rows never show under this one, even for the moment the read takes.
      if (detail()?.person.id !== personId) setDetail(null)
      if (typeof personId !== 'number') {
        detailSeq++
        return
      }
      void loadDetail(personId)
    }
  )

  // The loan rows that name nobody: read as "Not named yet" opens, and again whenever what they
  // are made of changes. What was read stays on screen while it is read again, so an assign does
  // not flash the list away.
  let unnamedSeq = 0
  const loadUnnamed = async () => {
    const seq = ++unnamedSeq
    if (!unnamedData()) setUnnamedStatus('loading')
    try {
      const res = await api.getUnnamedLoanRows()
      if (seq !== unnamedSeq || openId() !== UNNAMED_ROW) return
      setUnnamedData(res)
      const valid = new Set(res.rows.map((r) => r.id))
      setSelectedUnnamedIds((prev) => prev.filter((id) => valid.has(id)))
      setUnnamedStatus('ready')
    } catch {
      if (seq !== unnamedSeq) return
      setUnnamedStatus('error')
    }
  }
  refetchOnActive(
    'people',
    () =>
      [
        openId() === UNNAMED_ROW,
        state.profileVersion,
        entityVersion('people'),
        entityVersion('transactions'),
        entityVersion('categories'),
      ] as const,
    () => {
      if (openId() !== UNNAMED_ROW) {
        unnamedSeq++
        setUnnamedData(null)
        setSelectedUnnamedIds([])
        return
      }
      void loadUnnamed()
    }
  )

  const openPeople = createMemo(() => (summary()?.people ?? []).filter((p) => p.is_open))
  const settledPeople = createMemo(() => (summary()?.people ?? []).filter((p) => !p.is_open))
  const unlinkedHousehold = createMemo(() => summary()?.household_members ?? [])
  const unnamedCount = createMemo(() => summary()?.unnamed.count ?? 0)
  const unnamedSummary = createMemo(() => summary()?.unnamed ?? null)
  const isSettledExpanded = createMemo(
    () => settledOpen() ?? (openPeople().length === 0 && settledPeople().length > 0)
  )
  const hasAnything = createMemo(
    () =>
      openPeople().length > 0 ||
      settledPeople().length > 0 ||
      unlinkedHousehold().length > 0 ||
      unnamedCount() > 0
  )

  const linkableProfiles = createMemo(() => {
    const currentId = activeProfileId()
    return state.profiles.filter((p) => p.id !== currentId && !isTotalsOnly(p))
  })

  // What a loan can be forgiven into: spending categories that do not hold loans.
  const spendingCategories = createMemo(() =>
    categories()
      .filter((c) => c.type === 'expense' && !c.holds_loans)
      .sort((a, b) => a.name.localeCompare(b.name))
  )

  const otherPeople = (personId: number) =>
    (summary()?.people ?? []).filter((p) => p.id !== personId)

  let lists: HTMLDivElement | undefined
  const toggleOf = (key: PeopleRow) =>
    lists?.querySelector<HTMLButtonElement>(`[data-person-toggle="${key}"]`) ?? null

  /**
   * Close the open row, and give focus back to its name when focus was in the panel or nowhere,
   * brought into view, as focus somewhere out of sight is lost.
   */
  const closePanel = (refocus: boolean) => {
    const personId = openId()
    setOpenId(null)
    const button = refocus && personId !== null ? toggleOf(personId) : null
    if (!button) return
    button.focus({ preventScroll: true })
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    button.scrollIntoView?.({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
  }

  const focusWasInLists = () => {
    const at = document.activeElement
    return !at || at === document.body || Boolean(lists?.contains(at))
  }

  /**
   * Open or close a row. A row open higher up closes as this one opens, which would pull this row
   * up under the pointer: the page scrolls by as much, so the row stays put.
   */
  const toggleRow = (key: PeopleRow, button: HTMLButtonElement) => {
    // A click focuses no button in Safari: this one has to hold focus for Escape to find it.
    button.focus({ preventScroll: true })
    const row = button.closest('li')
    const before = row?.getBoundingClientRect().top ?? 0
    if (openId() === key) setOpenId(null)
    else setOpenId(key)
    const after = row?.getBoundingClientRect().top ?? 0
    if (after !== before) window.scrollBy({ top: after - before, behavior: 'auto' })
  }

  /**
   * A dialog or a menu open over the page takes Escape for itself. A dialog that stays in the page
   * while shut still says aria-modal, and so does one on a page that is not shown: neither has a box.
   */
  const overlayOpen = () =>
    Array.from(document.querySelectorAll('[aria-modal="true"], [role="menu"]')).some(
      (el) => el.getClientRects().length > 0
    )

  // Escape closes the open row: from the rows or the panel, or with nothing focused. Only while
  // this page is shown, and not when a dialog or a menu has it.
  createEffect(() => {
    if (openId() === null || !active()) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || overlayOpen()) return
      const target = e.target
      const nowhere =
        !(target instanceof Element) ||
        target === document.body ||
        target === document.documentElement
      if (!nowhere && !lists?.contains(target as Element)) return
      e.preventDefault()
      closePanel(true)
    }
    document.addEventListener('keydown', onKey)
    onCleanup(() => {
      document.removeEventListener('keydown', onKey)
    })
  })

  // A row a link asked for: once the list has loaded, open the settled list if the person is in it
  // and bring the row into view, with focus on its name. A row the list does not have (a link to
  // someone since deleted, or to "Not named yet" once every loan row is named) opens nothing.
  createEffect(() => {
    const key = pendingReveal()
    const sum = summary()
    if (key === null || !sum || loading() || !active()) return
    setPendingReveal(null)
    if (key === UNNAMED_ROW) {
      if (sum.unnamed.count === 0) {
        if (untrack(openId) === key) setOpenId(null)
        return
      }
    } else {
      const person = sum.people.find((p) => p.id === key)
      if (!person) {
        if (untrack(openId) === key) setOpenId(null)
        return
      }
      if (!person.is_open) setSettledOpen(true)
    }
    queueMicrotask(() => {
      const button = toggleOf(key)
      if (!button) return
      button.focus({ preventScroll: true })
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      button
        .closest('li')
        ?.scrollIntoView?.({ block: 'start', behavior: still ? 'auto' : 'smooth' })
    })
  })

  // The open row's person changes side: a repayment or a forgiven rest settles them, or a new loan
  // opens a settled one. Their row moves to the other list and stays open: Settled opens to show
  // it, and the row is brought into view, as an action taken in place should not lose its row.
  let lastSide: { id: number; open: boolean } | null = null
  createEffect(() => {
    const personId = openId()
    const person = personId === null ? undefined : summary()?.people.find((p) => p.id === personId)
    if (!person) {
      lastSide = null
      return
    }
    const moved = lastSide?.id === person.id && lastSide.open !== person.is_open
    lastSide = { id: person.id, open: person.is_open }
    if (!moved) return
    if (!person.is_open) setSettledOpen(true)
    setPendingReveal(person.id)
  })

  // The last loan row assigned: "Not named yet" goes, and its open part with it.
  createEffect(() => {
    if (openId() === UNNAMED_ROW && summary() && !loading() && unnamedCount() === 0) {
      setOpenId(null)
    }
  })

  // After an assign, once the list is read again: focus goes to the person the rows went to when
  // none is left to assign (their row is brought into view), and to "Not named yet" when some are.
  createEffect(() => {
    const wanted = assignedTo()
    const sum = summary()
    if (!wanted || !sum || sum === wanted.before) return
    setAssignedTo(null)
    if (sum.unnamed.count === 0) {
      setPendingReveal(wanted.personId)
      return
    }
    queueMicrotask(() => {
      toggleOf(UNNAMED_ROW)?.focus({ preventScroll: true })
    })
  })

  // Shown open because nobody had a balance, the Settled list stays open when someone in it gets
  // one: their row moves up to Open, and the rest stay where they were just seen.
  createEffect(() => {
    if (settledOpen() === null && openPeople().length === 0 && settledPeople().length > 0) {
      setSettledOpen(true)
    }
  })

  const toggleSettled = () => {
    const next = !isSettledExpanded()
    // A row open in the list that closes goes with it.
    if (!next && settledPeople().some((p) => p.id === openId())) setOpenId(null)
    setSettledOpen(next)
  }

  const openAddPersonModal = (prefill?: { name?: string; linkedProfileId?: number }) => {
    if (activeIsReadOnly()) return
    setEditingPerson(null)
    setPersonName(prefill?.name ?? '')
    setPersonNote('')
    setPersonLinkedProfile(prefill?.linkedProfileId ? String(prefill.linkedProfileId) : '')
    setPersonFormError(null)
    setPersonModalOpen(true)
  }

  // The add button's Add person (core/pageAdds.ts): the same dialog as the empty page's shortcut.
  usePageAdds('people', {
    person: () => {
      openAddPersonModal()
    },
  })

  const openEditPersonModal = (person: EditablePerson) => {
    if (activeIsReadOnly()) return
    setEditingPerson(person)
    setPersonName(person.name)
    setPersonNote(person.note ?? '')
    setPersonLinkedProfile(person.linked_profile_id ? String(person.linked_profile_id) : '')
    setPersonFormError(null)
    setPersonModalOpen(true)
  }

  const handleSavePerson = async (e: Event) => {
    e.preventDefault()
    if (savingPerson()) return
    const trimmed = personName().trim()
    if (!trimmed) {
      setPersonFormError('Give the person a name.')
      return
    }
    const linked = personLinkedProfile() ? parseInt(personLinkedProfile(), 10) : null
    setSavingPerson(true)
    setPersonFormError(null)
    try {
      const editing = editingPerson()
      if (editing) {
        // Only what changed, so an older tab cannot write its old values back (core/changedFields).
        const changed = changedFields(
          {
            name: editing.name.trim(),
            note: (editing.note ?? '').trim(),
            linked_profile_id: editing.linked_profile_id ?? null,
          },
          { name: trimmed, note: personNote().trim(), linked_profile_id: linked }
        )
        if (Object.keys(changed).length > 0) {
          await api.updatePerson(editing.id, changed as Parameters<typeof api.updatePerson>[1])
        }
        showToast(`Saved changes to ${trimmed}.`, 'success')
      } else {
        const created = await api.createPerson({
          name: trimmed,
          note: personNote().trim(),
          linked_profile_id: linked,
        })
        showToast(`Added ${isAnswerLost(created) ? trimmed : created.name}.`, 'success')
      }
      setPersonModalOpen(false)
    } catch (err) {
      setPersonFormError(plainMessage(err, "Couldn't save this person. Try again."))
    } finally {
      setSavingPerson(false)
    }
  }

  const handleDeletePerson = async (person: PersonSummaryItem) => {
    if (activeIsReadOnly()) return
    const confirmed = await showConfirm(
      `Remove ${person.name} from Who owes whom? People who still have loan rows cannot be deleted until those rows are moved or merged.`,
      {
        title: `Delete ${person.name}?`,
        danger: true,
        confirmText: 'Delete',
      }
    )
    if (!confirmed) return
    // Their row closes before the delete lands, so nothing reads the rows of someone gone. A delete
    // refused (they still have rows) opens it again.
    const wasOpen = openId() === person.id
    if (wasOpen) setOpenId(null)
    try {
      await api.deletePerson(person.id)
      showToast(`Removed ${person.name}.`, 'success')
    } catch (err) {
      if (wasOpen && openId() === null) setOpenId(person.id)
      showToast(
        plainMessage(err, 'This person still has loan rows. Move or merge those rows first.'),
        'error'
      )
    }
  }

  const openMergeModal = (person: PersonSummaryItem) => {
    if (activeIsReadOnly()) return
    const others = otherPeople(person.id)
    setMergeTargetId(others.length > 0 ? String(others[0]!.id) : '')
    setMergeError(null)
    setMergeSource(person)
  }

  const handleConfirmMerge = async (e: Event) => {
    e.preventDefault()
    const current = mergeSource()
    if (!current || savingMerge()) return
    const targetId = parseInt(mergeTargetId(), 10)
    if (!Number.isInteger(targetId) || targetId <= 0) {
      setMergeError('Choose another person to merge into.')
      return
    }
    setSavingMerge(true)
    setMergeError(null)
    // The person merged away is gone once the merge lands: their row closes first, so nothing
    // reads their rows after it, and the row of the person kept opens instead.
    const wasOpen = openId() === current.id
    if (wasOpen) setOpenId(null)
    try {
      const targetName =
        otherPeople(current.id).find((p) => p.id === targetId)?.name ?? 'the chosen person'
      await api.mergePerson(current.id, targetId)
      setMergeSource(null)
      showToast(`Merged ${current.name} into ${targetName}.`, 'success')
      revealRow(targetId)
    } catch (err) {
      if (wasOpen && openId() === null) setOpenId(current.id)
      setMergeError(plainMessage(err, "Couldn't merge these people. Try again."))
    } finally {
      setSavingMerge(false)
    }
  }

  /**
   * The assign dialog for `ids`: on the people list (Assign a person, Assign selected), or on a new
   * person's name (New person). With nobody on the list yet, it opens on a new person's name.
   */
  const openNameModal = (ids: number[], mode: AssignMode = 'pick') => {
    if (activeIsReadOnly() || ids.length === 0) return
    const existing = summary()?.people ?? []
    const picking = mode === 'pick' && existing.length > 0
    setNameModalMode(picking ? 'pick' : 'new')
    setNameModalIds(ids)
    setNameTargetChoice(picking ? String(existing[0]!.id) : '__new__')
    setNameNewInput('')
    setNameFormError(null)
  }

  const handleConfirmNameRows = async (e: Event) => {
    e.preventDefault()
    const ids = nameModalIds()
    if (!ids || ids.length === 0 || savingName()) return
    const choice = nameTargetChoice()
    const typed = nameNewInput().trim()
    const payload: { ids: number[]; person_id?: number; person_name?: string } = { ids }
    if (choice === '__new__') {
      if (!typed) {
        setNameFormError("Enter the person's name.")
        return
      }
      payload.person_name = typed
    } else if (choice) {
      payload.person_id = parseInt(choice, 10)
    } else {
      setNameFormError("Choose a person, or enter a new person's name.")
      return
    }
    setSavingName(true)
    setNameFormError(null)
    try {
      const before = summary()
      const res = await api.markTransactionsAsLoan(payload)
      setNameModalIds(null)
      setSelectedUnnamedIds([])
      if (res.person_id !== null) setAssignedTo({ personId: res.person_id, before })
      const noun = res.updated === 1 ? 'loan row' : 'loan rows'
      showToast(
        res.person_name
          ? `Assigned ${res.updated} ${noun} to ${res.person_name}.`
          : `Updated ${res.updated} ${noun}.`,
        'success'
      )
    } catch (err) {
      setNameFormError(plainMessage(err, "Couldn't assign these rows. Try again."))
    } finally {
      setSavingName(false)
    }
  }

  /**
   * The record dialog for a person: Lend and Borrow start it on money that went out or came in,
   * Record a repayment on the side that settles what is open.
   */
  const openRecordModal = (person: RecordTarget, kind: RecordKind) => {
    if (activeIsReadOnly()) return
    const primaryBalance = person.balances[0] ?? null
    const baseCur = getLocalCurrency()
    const preferredCur = primaryBalance?.currency?.toUpperCase() || null
    const matchedAcc =
      (preferredCur
        ? accounts().find((a) => (a.currency || baseCur).toUpperCase() === preferredCur)
        : undefined) ?? accounts()[0]
    const defaultCur = preferredCur || (matchedAcc?.currency || baseCur).toUpperCase()
    const defaultAcc = matchedAcc?.id
    setRecordTarget({ id: person.id, name: person.name, balances: person.balances })
    if (kind === 'repayment') {
      // If they owe you (open > 0), a repayment is money IN. If you owe them (open < 0), money OUT.
      const dir: 'out' | 'in' = primaryBalance && primaryBalance.open < 0 ? 'out' : 'in'
      setRecordMode('repayment')
      setRecordDirection(dir)
      setRecordAmount(primaryBalance ? writeAmount(Math.abs(primaryBalance.open)) : '')
      setRecordDescription(
        dir === 'in' ? `Repayment from ${person.name}` : `Repayment to ${person.name}`
      )
    } else {
      const dir: 'out' | 'in' = kind === 'lend' ? 'out' : 'in'
      setRecordMode('loan')
      setRecordDirection(dir)
      setRecordAmount('')
      setRecordDescription(
        dir === 'out' ? `Loan to ${person.name}` : `Borrowed from ${person.name}`
      )
    }
    setRecordCurrency(defaultCur)
    setRecordDate(localToday())
    setRecordAccountId(defaultAcc ? String(defaultAcc) : '')
    setRecordFormError(null)
  }

  const closeRecordModal = () => {
    setRecordMode(null)
    setRecordTarget(null)
  }

  const ensureLoanCategoryId = async (type: 'expense' | 'income'): Promise<number> => {
    const existing = categories()
      .filter((c) => c.type === type && Boolean(c.holds_loans))
      .sort((a, b) => a.id - b.id)[0]
    if (existing) return existing.id
    const name = pickLoanCategoryName(categories().map((c) => c.name))
    const visual = loanCategoryDefaults(type)
    // Saved with its answer lost, the category is found again (afterLostAnswer.ts): the row is
    // never filed under an id that is not there.
    const created = await createdRow(
      await apiPost<{ id: number }>('/api/categories', {
        name,
        type,
        color: visual.color,
        icon: visual.icon,
        holds_loans: true,
        exclude_from_totals: true,
      }),
      () => api.getCategories(),
      (c) => c.name === name && c.type === type && Boolean(c.holds_loans)
    )
    if (created === null) throw new ApiError(0, savedButNotShown(`The category "${name}"`))
    return created.id
  }

  const handleSaveRecord = async (e: Event) => {
    e.preventDefault()
    const mode = recordMode()
    const current = recordTarget()
    if (!mode || !current || savingRecord()) return
    const amt = readAmount(recordAmount()) ?? Number.NaN
    if (!Number.isFinite(amt) || amt <= 0) {
      setRecordFormError('Enter an amount greater than 0.')
      return
    }
    const acctId = parseInt(recordAccountId(), 10)
    if (!Number.isInteger(acctId) || acctId <= 0) {
      setRecordFormError('Choose an account.')
      return
    }
    const dateVal = recordDate().trim()
    if (!dateVal) {
      setRecordFormError('Enter a date.')
      return
    }
    const dir = recordDirection()
    const type: 'expense' | 'income' = dir === 'out' ? 'expense' : 'income'
    const loanRole: LoanRole = mode === 'repayment' ? 'repaid' : dir === 'out' ? 'lent' : 'borrowed'
    const desc =
      recordDescription().trim() ||
      (mode === 'repayment'
        ? dir === 'in'
          ? `Repayment from ${current.name}`
          : `Repayment to ${current.name}`
        : dir === 'out'
          ? `Loan to ${current.name}`
          : `Borrowed from ${current.name}`)

    setSavingRecord(true)
    setRecordFormError(null)
    try {
      const categoryId = await ensureLoanCategoryId(type)
      const baseCur = getLocalCurrency().toUpperCase()
      const rowCur = recordCurrency().trim().toUpperCase() || baseCur
      const converted = rowCur !== baseCur ? convertToBase(amt, rowCur, baseCur) : null
      const exchangeRate =
        converted !== null && amt > 0 ? Math.round((converted / amt) * 1e6) / 1e6 : 1
      const amountLocal = converted !== null ? Math.round(converted * 100) / 100 : undefined
      await api.createTransaction({
        type,
        description: desc,
        amount: amt,
        currency: rowCur,
        ...(amountLocal !== undefined
          ? { amount_local: amountLocal, exchange_rate: exchangeRate }
          : {}),
        date: dateVal,
        account_id: acctId,
        category_id: categoryId,
        person_id: current.id,
        loan_role: loanRole,
        beneficiary: dir === 'out' ? current.name : '',
        payor: dir === 'in' ? current.name : '',
      } as Parameters<typeof api.createTransaction>[0])
      closeRecordModal()
      showToast(
        mode === 'repayment'
          ? `Recorded repayment with ${current.name}.`
          : `Recorded loan row with ${current.name}.`,
        'success'
      )
    } catch (err) {
      setRecordFormError(plainMessage(err, "Couldn't save this entry. Try again."))
    } finally {
      setSavingRecord(false)
    }
  }

  const toggleUnnamedRow = (id: number) => {
    setSelectedUnnamedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const toggleAllUnnamed = (checked: boolean) => {
    const rows = unnamedData()?.rows ?? []
    setSelectedUnnamedIds(checked ? rows.map((r) => r.id) : [])
  }

  /** What is open with a person on their row: the side and the amount, the name said once. */
  const rowBalancePhrase = (bal: CurrencyOpenBalance) => {
    const amount = formatCurrency(Math.abs(bal.open), bal.currency)
    return bal.open > 0 ? `Owes you ${amount}` : `You owe ${amount}`
  }

  const renderPersonRow = (person: () => PersonSummaryItem) => {
    const isOpen = () => openId() === person().id
    const hasChips = () => Boolean(person().linked_profile_name) || person().flag_count > 0
    return (
      <li
        class={styles.rowItem}
        data-test-id="person-row"
        data-person-id={person().id}
        data-open={isOpen() ? '' : undefined}
      >
        <div class={styles.row} classList={{ [styles.rowWithChips]: hasChips() }}>
          <div class={styles.rowWho}>
            <h3 class={styles.rowName}>
              <button
                type="button"
                class={styles.rowToggle}
                data-test-id="person-row-toggle"
                data-person-toggle={person().id}
                aria-expanded={isOpen() ? 'true' : 'false'}
                aria-controls={isOpen() ? panelId(person().id) : undefined}
                aria-describedby="people-row-hint"
                onClick={(e) => {
                  toggleRow(person().id, e.currentTarget)
                }}
              >
                {person().name}
              </button>
            </h3>
            <Show when={hasChips()}>
              <div class={styles.rowChips} data-test-id="person-row-chips">
                <Show when={person().linked_profile_name}>
                  {(linkedName) => (
                    <span class={styles.badge}>
                      {/* A person linked to the profile of the same name is named once. */}
                      {sameProfileName(linkedName(), person().name)
                        ? 'Household'
                        : `Household: ${linkedName()}`}
                    </span>
                  )}
                </Show>
                <Show when={person().flag_count > 0}>
                  <span
                    class={`${styles.badge} ${styles.badgeWarn}`}
                    data-test-id="person-flag-badge"
                  >
                    {person().flag_count === 1
                      ? '1 note to check'
                      : `${person().flag_count} notes to check`}
                  </span>
                </Show>
              </div>
            </Show>
          </div>

          <p class={styles.rowMeta} data-test-id="person-row-meta">
            <Show when={person().last_date} fallback="No rows yet">
              {(d) => <>Last {formatDate(d(), 'dayMonth')}</>}
            </Show>
          </p>

          <div class={styles.rowAmounts} data-test-id="person-row-balance">
            <Show
              when={person().balances.length > 0}
              fallback={<span class={`${styles.rowAmount} ${styles.toneSettled}`}>Settled</span>}
            >
              <For each={person().balances}>
                {(bal) => (
                  <span
                    class={styles.rowAmount}
                    classList={{
                      [styles.toneOwed]: bal.open > 0,
                      [styles.toneOwe]: bal.open < 0,
                    }}
                  >
                    {rowBalancePhrase(bal)}
                  </span>
                )}
              </For>
            </Show>
          </div>

          <Writable>
            <div class={styles.rowActions}>
              <button
                type="button"
                class={shell.btnSecondary}
                data-test-id="person-edit-btn"
                aria-label={`Edit ${person().name}`}
                onClick={() => {
                  openEditPersonModal(person())
                }}
              >
                Edit
              </button>
              <button
                type="button"
                class={shell.btnSecondary}
                data-test-id="person-lend-btn"
                aria-label={`Lend to ${person().name}`}
                disabled={accounts().length === 0}
                title={accounts().length === 0 ? 'Add an account first' : undefined}
                onClick={() => {
                  openRecordModal(person(), 'lend')
                }}
              >
                Lend
              </button>
              <button
                type="button"
                class={shell.btnSecondary}
                data-test-id="person-borrow-btn"
                aria-label={`Borrow from ${person().name}`}
                disabled={accounts().length === 0}
                title={accounts().length === 0 ? 'Add an account first' : undefined}
                onClick={() => {
                  openRecordModal(person(), 'borrow')
                }}
              >
                Borrow
              </button>
            </div>
          </Writable>

          <RowHandle />
        </div>

        <Show when={isOpen()}>
          <PersonPanel
            id={panelId(person().id)}
            person={person()}
            detail={detail()?.person.id === person().id ? detail() : null}
            status={detailStatus()}
            canMerge={otherPeople(person().id).length > 0}
            hasAccounts={accounts().length > 0}
            spendingCategories={spendingCategories()}
            onRetry={() => void loadDetail(person().id)}
            onClose={() => {
              closePanel(focusWasInLists())
            }}
            onRepayment={() => {
              openRecordModal(person(), 'repayment')
            }}
            onMerge={() => {
              openMergeModal(person())
            }}
            onDelete={() => void handleDeletePerson(person())}
          />
        </Show>
      </li>
    )
  }

  /**
   * The rows of a list, keyed by id: every read of the list hands over new rows, and a list keyed
   * by row would build every row again, and with it an open panel and its chart.
   */
  const PersonRows = (props: {
    people: PersonSummaryItem[]
    testId: string
    lead?: JSX.Element
  }) => {
    const ids = createMemo(() => props.people.map((p) => p.id))
    return (
      <ul class={styles.rows} data-test-id={props.testId}>
        {props.lead}
        <For each={ids()}>
          {(id) => {
            let last = props.people.find((p) => p.id === id)!
            const person = () => (last = props.people.find((p) => p.id === id) ?? last)
            return renderPersonRow(person)
          }}
        </For>
      </ul>
    )
  }

  /** What is open on the loan rows that name nobody: the side and the amount. */
  const unnamedBalancePhrase = (bal: CurrencyOpenBalance) => {
    const amount = formatCurrency(Math.abs(bal.open), bal.currency)
    return bal.open > 0 ? `Owed to you ${amount}` : `You owe ${amount}`
  }

  const unnamedRows = () => unnamedData()?.rows ?? []
  const hasPeople = () => (summary()?.people.length ?? 0) > 0
  const allUnnamedSelected = () =>
    unnamedRows().length > 0 && selectedUnnamedIds().length === unnamedRows().length

  /**
   * "Not named yet": the loan rows that name nobody, as a row of the list. It opens in place to
   * those rows, each with Assign a person and New person, and Assign selected for several at once.
   */
  const renderUnnamedRow = (unnamed: () => UnnamedLoanSummary) => {
    const isOpen = () => openId() === UNNAMED_ROW
    const rowName = (row: PersonLedgerRow) => row.description || row.category_name || 'Loan row'
    return (
      <li
        class={styles.rowItem}
        data-test-id="unnamed-row-item"
        data-open={isOpen() ? '' : undefined}
      >
        <div class={`${styles.row} ${styles.rowNoActions}`}>
          <div class={styles.rowWho}>
            <h3 class={styles.rowName}>
              <button
                type="button"
                class={styles.rowToggle}
                data-test-id="unnamed-row-toggle"
                data-person-toggle={UNNAMED_ROW}
                aria-expanded={isOpen() ? 'true' : 'false'}
                aria-controls={isOpen() ? UNNAMED_PANEL_ID : undefined}
                aria-describedby="people-unnamed-hint"
                onClick={(e) => {
                  toggleRow(UNNAMED_ROW, e.currentTarget)
                }}
              >
                Not named yet
              </button>
            </h3>
          </div>

          <p class={styles.rowMeta} data-test-id="unnamed-row-meta">
            {unnamed().count} {unnamed().count === 1 ? 'loan row' : 'loan rows'}
            <Show when={unnamed().last_date}>
              {(d) => <> · Last {formatDate(d(), 'dayMonth')}</>}
            </Show>
          </p>

          <div class={styles.rowAmounts} data-test-id="unnamed-row-balance">
            <For each={unnamed().balances.filter((bal) => bal.open !== 0)}>
              {(bal) => (
                <span
                  class={styles.rowAmount}
                  classList={{
                    [styles.toneOwed]: bal.open > 0,
                    [styles.toneOwe]: bal.open < 0,
                  }}
                >
                  {unnamedBalancePhrase(bal)}
                </span>
              )}
            </For>
          </div>

          <RowHandle />
        </div>

        <Show when={isOpen()}>
          <section
            id={UNNAMED_PANEL_ID}
            class={styles.panel}
            aria-label="Loan rows that name nobody"
            data-test-id="unnamed-panel"
          >
            <div class={styles.panelBar}>
              <p class={styles.unnamedLead}>Loan rows with no person named.</p>
              <div class={styles.panelTools}>
                <button
                  type="button"
                  class={styles.panelClose}
                  aria-label="Close"
                  title="Close"
                  data-test-id="unnamed-panel-close"
                  onClick={() => {
                    closePanel(focusWasInLists())
                  }}
                >
                  <CloseIcon />
                </button>
              </div>
            </div>

            <Show when={!unnamedData()}>
              <Show
                when={unnamedStatus() === 'error'}
                fallback={
                  <div
                    class={styles.panelSkeleton}
                    aria-busy="true"
                    data-test-id="unnamed-panel-loading"
                  >
                    <span class={styles.visuallyHidden}>Loading the loan rows</span>
                  </div>
                }
              >
                <div class={styles.panelError} role="alert" data-test-id="unnamed-panel-error">
                  <p>These rows did not load. Try again in a moment.</p>
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    onClick={() => {
                      void loadUnnamed()
                    }}
                  >
                    Try again
                  </button>
                </div>
              </Show>
            </Show>

            <Show when={unnamedRows().length > 0}>
              <Show when={unnamedRows().length > 1}>
                <Writable>
                  <div class={styles.bulkStrip} data-test-id="unnamed-bulk-bar">
                    <label class={styles.bulkSelect}>
                      <input
                        type="checkbox"
                        class={styles.rowCheck}
                        data-test-id="unnamed-select-all"
                        checked={allUnnamedSelected()}
                        onChange={(e) => {
                          toggleAllUnnamed(e.currentTarget.checked)
                        }}
                      />
                      <span>
                        {selectedUnnamedIds().length > 0
                          ? `${selectedUnnamedIds().length} selected`
                          : 'Select all'}
                      </span>
                    </label>
                    <button
                      type="button"
                      class={shell.btnPrimary}
                      data-test-id="unnamed-bulk-assign-btn"
                      disabled={selectedUnnamedIds().length === 0}
                      onClick={() => {
                        openNameModal(selectedUnnamedIds())
                      }}
                    >
                      Assign selected
                    </button>
                  </div>
                </Writable>
              </Show>

              <ul class={styles.ledgerList} data-test-id="unnamed-rows">
                <For each={unnamedRows()}>
                  {(row) => (
                    <li class={styles.unnamedRow} data-test-id="unnamed-row" data-row-id={row.id}>
                      <div class={styles.unnamedLeft}>
                        <Show when={unnamedRows().length > 1}>
                          <Writable>
                            <label class={styles.checkHit}>
                              <input
                                type="checkbox"
                                class={styles.rowCheck}
                                data-test-id="unnamed-row-check"
                                aria-label={`Select ${rowName(row)}`}
                                checked={selectedUnnamedIds().includes(row.id)}
                                onChange={() => {
                                  toggleUnnamedRow(row.id)
                                }}
                              />
                            </label>
                          </Writable>
                        </Show>
                        <div class={styles.ledgerInfo}>
                          <div class={styles.ledgerTitleLine}>
                            <span class={styles.ledgerDesc}>{rowName(row)}</span>
                            <Show when={row.loan_role}>
                              {(role) => <span class={styles.badge}>{ROLE_LABELS[role()]}</span>}
                            </Show>
                          </div>
                          <div class={styles.ledgerMeta}>
                            {formatDate(row.date)}
                            <Show when={row.category_name}>{(cat) => <> · {cat()}</>}</Show>
                            <Show when={row.account_name}>{(acc) => <> · {acc()}</>}</Show>
                          </div>
                        </div>
                      </div>

                      <div class={styles.unnamedRight}>
                        <span
                          class={styles.ledgerAmount}
                          classList={{
                            [styles.toneOwed]: row.type === 'expense',
                            [styles.toneOwe]: row.type === 'income',
                          }}
                        >
                          {row.type === 'income' ? '+' : '-'}
                          {formatCurrency(Math.abs(row.amount), row.currency)}
                        </span>
                        <Writable>
                          <div class={styles.unnamedActions}>
                            <Show when={hasPeople()}>
                              <button
                                type="button"
                                class={shell.btnSecondary}
                                data-test-id="unnamed-assign-btn"
                                aria-label={`Assign ${rowName(row)} to a person`}
                                onClick={() => {
                                  openNameModal([row.id], 'pick')
                                }}
                              >
                                Assign a person
                              </button>
                            </Show>
                            <button
                              type="button"
                              class={shell.btnSecondary}
                              data-test-id="unnamed-new-person-btn"
                              aria-label={`Add a new person for ${rowName(row)}`}
                              onClick={() => {
                                openNameModal([row.id], 'new')
                              }}
                            >
                              New person
                            </button>
                          </div>
                        </Writable>
                      </div>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </section>
        </Show>
      </li>
    )
  }

  const renderUnlinkedHouseholdRow = (member: HouseholdUnlinkedSummaryItem) => (
    <div class={styles.householdRow} data-test-id="household-member-row">
      <div class={styles.personMain}>
        <div class={styles.personNameLine}>
          <span class={styles.personName}>{member.name}</span>
          <span class={styles.badge}>Household profile</span>
        </div>
        <div class={styles.personMeta}>
          {member.row_count} {member.row_count === 1 ? 'transfer' : 'transfers'}
          <Show when={member.last_date}>{(d) => <> · Last {formatDate(d())}</>}</Show>
        </div>
      </div>
      <div class={styles.actionRow}>
        <div class={styles.personBalances}>
          <Show
            when={member.balances.length > 0}
            fallback={<span class={`${styles.balanceLine} ${styles.toneSettled}`}>Settled</span>}
          >
            <For each={member.balances}>
              {(bal) => (
                <span
                  class={styles.balanceLine}
                  classList={{
                    [styles.toneOwed]: bal.open > 0,
                    [styles.toneOwe]: bal.open < 0,
                  }}
                >
                  {formatPersonBalancePhrase(
                    member.name,
                    bal.open,
                    formatCurrency(Math.abs(bal.open), bal.currency)
                  )}
                </span>
              )}
            </For>
          </Show>
        </div>
        <Writable>
          <button
            type="button"
            class={shell.btnSecondary}
            data-test-id={`link-household-profile-${member.profile_id}`}
            onClick={() => {
              openAddPersonModal({ name: member.name, linkedProfileId: member.profile_id })
            }}
          >
            Link to a person
          </button>
        </Writable>
      </div>
    </div>
  )

  return (
    <div class={shell.page} data-test-id="page-people">
      <header
        ref={headerRef}
        class={shell.pageHeader}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="people-header"
      >
        <div class={shell.titleWrap}>
          <PageTitle>Who owes whom</PageTitle>
        </div>

        <div class={shell.headerRight}>
          {/* Only while the add button at the bottom right failed to load (core/orbitAdd.ts):
              it carries Add person everywhere else. */}
          <Show when={headerAddsShown()}>
            <Writable>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="add-person-btn"
                onClick={() => {
                  openAddPersonModal()
                }}
              >
                Add person
              </button>
            </Writable>
          </Show>
          <GlobalHeaderActions page="people" />
        </div>
      </header>

      <Show when={loadError()}>
        {(message) => (
          <div class={styles.errorBanner} role="alert" data-test-id="people-load-error">
            <span>{message()}</span>
            <button type="button" class={shell.btnSecondary} onClick={() => void loadView()}>
              Retry
            </button>
          </div>
        )}
      </Show>

      <Show
        when={!loading()}
        fallback={
          <div class={shell.pageGrid} data-test-id="loading-state" aria-busy="true">
            <div class={`${shell.card} ${shell.c12}`}>
              <div class={styles.loadingBlock} />
            </div>
          </div>
        }
      >
        {/* ── THE LIST (#people) ── */}
        <div class={shell.pageGrid} ref={lists}>
          <span id="people-row-hint" hidden>
            Shows the balance over time and every row
          </span>
          <span id="people-unnamed-hint" hidden>
            Shows the loan rows that name nobody, to assign each to a person
          </span>

          <Show
            when={hasAnything()}
            fallback={
              // Only an answer says there is nobody: a failed read has its banner above.
              <Show when={summary()}>
                <section
                  class={`${shell.card} ${shell.c12} ${shell.emptyCard}`}
                  data-test-id="people-empty"
                >
                  <h2 class={shell.emptyTitle}>Nobody owes anybody yet</h2>
                  <p class={shell.emptyCopy}>
                    Add the people you lend money to or borrow from. Each loan and repayment stays
                    out of your spending and budgets.
                  </p>
                  <div class={styles.actionRow}>
                    <Writable>
                      <button
                        type="button"
                        class={shell.btnPrimary}
                        data-test-id="people-empty-add-btn"
                        onClick={() => {
                          openAddPersonModal()
                        }}
                      >
                        Add person
                      </button>
                    </Writable>
                    <a href="#categories" class={shell.btnSecondary}>
                      Review categories
                    </a>
                  </div>
                </section>
              </Show>
            }
          >
            <Show when={openPeople().length > 0 || unnamedCount() > 0}>
              <section
                class={`${shell.card} ${shell.c12}`}
                aria-label="Open balances"
                data-test-id="people-open-list"
              >
                <div class={shell.cardHead}>
                  <h2 class={shell.cardTitle}>Open</h2>
                  <Show when={openPeople().length > 0}>
                    <span class={shell.kpiSub}>
                      {openPeople().length} {openPeople().length === 1 ? 'person' : 'people'} with
                      an open balance
                    </span>
                  </Show>
                </div>
                <PersonRows
                  people={openPeople()}
                  testId="people-open-rows"
                  lead={
                    <Show when={unnamedSummary()?.count ? unnamedSummary() : null}>
                      {(unnamed) => renderUnnamedRow(unnamed)}
                    </Show>
                  }
                />
              </section>
            </Show>

            <Show when={unlinkedHousehold().length > 0}>
              <section
                class={`${shell.card} ${shell.c12}`}
                aria-label="Household profiles"
                data-test-id="people-household-list"
              >
                <div class={shell.cardHead}>
                  <InfoTipRow>
                    <h2 class={shell.cardTitle}>Household transfers</h2>
                    <InfoTip
                      label="About household transfers"
                      testId="people-household-info"
                      text="Cross-profile transfers with other profiles in your household. Link one to a person to combine them with one-sided loan rows."
                    />
                  </InfoTipRow>
                  <a href="#settings" class={`${shell.inlineLink} ${styles.headLink}`}>
                    Manage in Settings
                  </a>
                </div>
                <div class={styles.peopleList}>
                  <For each={unlinkedHousehold()}>
                    {(member) => renderUnlinkedHouseholdRow(member)}
                  </For>
                </div>
              </section>
            </Show>

            <Show when={settledPeople().length > 0}>
              <section class={`${shell.card} ${shell.c12}`} data-test-id="people-settled-section">
                <button
                  type="button"
                  class={styles.settledToggle}
                  aria-expanded={isSettledExpanded()}
                  data-test-id="toggle-settled-btn"
                  onClick={toggleSettled}
                >
                  <span>Settled ({settledPeople().length})</span>
                  <span>{isSettledExpanded() ? 'Hide' : 'Show'}</span>
                </button>
                <Show when={isSettledExpanded()}>
                  <PersonRows people={settledPeople()} testId="people-settled-list" />
                </Show>
              </section>
            </Show>
          </Show>
        </div>
      </Show>

      {/* ── ADD / EDIT PERSON MODAL ── */}
      <Show when={personModalOpen()}>
        <div
          class={shell.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPersonModalOpen(false)
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: () => setPersonModalOpen(false) })
            }}
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="person-modal-heading"
            data-test-id="person-modal"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={shell.modalHeader}>
              <h2 id="person-modal-heading" class={shell.modalTitle}>
                {editingPerson() ? 'Edit person' : 'Add person'}
              </h2>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close"
                onClick={() => setPersonModalOpen(false)}
              >
                <CloseIcon />
              </button>
            </div>

            <form onSubmit={(e) => void handleSavePerson(e)}>
              <Show when={personFormError()}>
                {(err) => (
                  <div class={styles.formError} role="alert" data-test-id="person-form-error">
                    {err()}
                  </div>
                )}
              </Show>

              <div class={styles.formGroup}>
                <label class={styles.formLabel} for="person-name-field">
                  Name
                </label>
                <input
                  id="person-name-field"
                  type="text"
                  class={shell.textInput}
                  data-test-id="person-name-input"
                  placeholder="e.g. Ana"
                  value={personName()}
                  onInput={(e) => setPersonName(e.currentTarget.value)}
                  required
                />
              </div>

              <div class={styles.formGroup}>
                <label class={styles.formLabel} for="person-note-field">
                  Note (optional)
                </label>
                <textarea
                  id="person-note-field"
                  class={shell.textInput}
                  data-test-id="person-note-input"
                  rows={2}
                  placeholder="Optional reminder or context"
                  value={personNote()}
                  onInput={(e) => setPersonNote(e.currentTarget.value)}
                />
              </div>

              <Show when={linkableProfiles().length > 0}>
                <div class={styles.formGroup}>
                  <div class={styles.formLabel}>
                    <label for="person-linked-profile">Link to household profile (optional)</label>
                    <InfoTip
                      text="Linking combines cross-profile transfers with this profile into one balance."
                      testId="person-linked-profile-info"
                      onLabel
                    />
                  </div>
                  <select
                    id="person-linked-profile"
                    class={shell.ctrlSelect}
                    data-test-id="person-linked-profile-select"
                    value={personLinkedProfile()}
                    onChange={(e) => setPersonLinkedProfile(e.currentTarget.value)}
                  >
                    <option value="">Not linked</option>
                    <For each={linkableProfiles()}>
                      {(prof) => (
                        <option
                          value={String(prof.id)}
                          selected={String(prof.id) === personLinkedProfile()}
                        >
                          {prof.name}
                        </option>
                      )}
                    </For>
                  </select>
                </div>
              </Show>

              <div class={shell.modalFooter}>
                <button
                  type="button"
                  class={shell.btnSecondary}
                  onClick={() => setPersonModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  class={shell.btnPrimary}
                  data-test-id="person-save-btn"
                  disabled={savingPerson()}
                >
                  {savingPerson() ? 'Saving...' : editingPerson() ? 'Save changes' : 'Add person'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </Show>

      {/* ── ASSIGN LOAN ROWS MODAL: to someone on the list, or to a new person ── */}
      <Show when={nameModalIds()}>
        {(ids) => (
          <div
            class={shell.modalOverlay}
            onClick={(e) => {
              if (e.target === e.currentTarget) setNameModalIds(null)
            }}
          >
            <div
              ref={(el) => {
                dialogFocus(el, { onEscape: () => setNameModalIds(null) })
              }}
              class={shell.modal}
              role="dialog"
              aria-modal="true"
              aria-labelledby="name-person-modal-heading"
              data-test-id="name-person-modal"
              onClick={(e) => {
                e.stopPropagation()
              }}
            >
              <div class={shell.modalHeader}>
                <h2 id="name-person-modal-heading" class={shell.modalTitle}>
                  {nameModalMode() === 'new' ? 'New person' : 'Assign a person'}
                </h2>
                <button
                  type="button"
                  class={shell.modalClose}
                  aria-label="Close"
                  onClick={() => setNameModalIds(null)}
                >
                  <CloseIcon />
                </button>
              </div>

              <form onSubmit={(e) => void handleConfirmNameRows(e)}>
                <Show when={nameFormError()}>
                  {(err) => (
                    <div class={styles.formError} role="alert">
                      {err()}
                    </div>
                  )}
                </Show>

                <p class={shell.cardDesc}>
                  {nameModalMode() === 'new'
                    ? `Add a person and assign ${ids().length === 1 ? 'this loan row' : `these ${ids().length} loan rows`} to them.`
                    : `Assign ${ids().length} ${ids().length === 1 ? 'loan row' : 'loan rows'} to a person.`}
                </p>

                <Show when={nameModalMode() === 'pick'}>
                  <div class={styles.formGroup}>
                    <label class={styles.formLabel} for="name-person-select">
                      Person
                    </label>
                    <select
                      id="name-person-select"
                      class={shell.ctrlSelect}
                      data-test-id="name-person-select"
                      value={nameTargetChoice()}
                      onChange={(e) => setNameTargetChoice(e.currentTarget.value)}
                    >
                      <For each={summary()?.people ?? []}>
                        {(p) => (
                          <option
                            value={String(p.id)}
                            selected={String(p.id) === nameTargetChoice()}
                          >
                            {p.name}
                          </option>
                        )}
                      </For>
                      <option value="__new__">+ New person...</option>
                    </select>
                  </div>
                </Show>

                <Show when={nameTargetChoice() === '__new__'}>
                  <div class={styles.formGroup}>
                    <label class={styles.formLabel} for="name-person-new-input">
                      Their name
                    </label>
                    <input
                      id="name-person-new-input"
                      type="text"
                      class={shell.textInput}
                      data-test-id="name-person-new-input"
                      placeholder="e.g. Ana"
                      value={nameNewInput()}
                      onInput={(e) => setNameNewInput(e.currentTarget.value)}
                      required
                    />
                  </div>
                </Show>

                <div class={shell.modalFooter}>
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    onClick={() => setNameModalIds(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    class={shell.btnPrimary}
                    data-test-id="name-person-submit"
                    disabled={savingName()}
                  >
                    {savingName()
                      ? 'Assigning...'
                      : nameTargetChoice() === '__new__'
                        ? 'Add and assign'
                        : 'Assign'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </Show>

      {/* ── RECORD LOAN / REPAYMENT MODAL ── */}
      <Show when={recordMode() && recordTarget()}>
        {(d) => (
          <div
            class={shell.modalOverlay}
            onClick={(e) => {
              if (e.target === e.currentTarget) closeRecordModal()
            }}
          >
            <div
              ref={(el) => {
                dialogFocus(el, { onEscape: closeRecordModal })
              }}
              class={shell.modal}
              role="dialog"
              aria-modal="true"
              aria-labelledby="record-loan-modal-heading"
              data-test-id="record-loan-modal"
              onClick={(e) => {
                e.stopPropagation()
              }}
            >
              <div class={shell.modalHeader}>
                <h2 id="record-loan-modal-heading" class={shell.modalTitle}>
                  {recordMode() === 'repayment'
                    ? `Record a repayment with ${d().name}`
                    : `Record money with ${d().name}`}
                </h2>
                <button
                  type="button"
                  class={shell.modalClose}
                  aria-label="Close"
                  onClick={closeRecordModal}
                >
                  <CloseIcon />
                </button>
              </div>

              <form onSubmit={(e) => void handleSaveRecord(e)}>
                <Show when={recordFormError()}>
                  {(err) => (
                    <div class={styles.formError} role="alert">
                      {err()}
                    </div>
                  )}
                </Show>

                <div class={styles.formGroup}>
                  <span class={styles.formLabel}>Direction</span>
                  <div class={styles.radioRow} role="group" aria-label="Direction">
                    <button
                      type="button"
                      class={styles.radioBtn}
                      classList={{ [styles.radioBtnActive]: recordDirection() === 'out' }}
                      aria-pressed={recordDirection() === 'out'}
                      data-test-id="record-dir-out"
                      onClick={() => {
                        setRecordDirection('out')
                        setRecordDescription(
                          recordMode() === 'repayment'
                            ? `Repayment to ${d().name}`
                            : `Loan to ${d().name}`
                        )
                      }}
                    >
                      {recordMode() === 'repayment' ? 'You repaid them' : 'You lent money'}
                    </button>
                    <button
                      type="button"
                      class={styles.radioBtn}
                      classList={{ [styles.radioBtnActive]: recordDirection() === 'in' }}
                      aria-pressed={recordDirection() === 'in'}
                      data-test-id="record-dir-in"
                      onClick={() => {
                        setRecordDirection('in')
                        setRecordDescription(
                          recordMode() === 'repayment'
                            ? `Repayment from ${d().name}`
                            : `Borrowed from ${d().name}`
                        )
                      }}
                    >
                      {recordMode() === 'repayment' ? 'They repaid you' : 'You borrowed money'}
                    </button>
                  </div>
                </div>

                <div class={styles.twoCol}>
                  <div class={styles.formGroup}>
                    <label class={styles.formLabel} for="record-amount-field">
                      Amount
                    </label>
                    <input
                      id="record-amount-field"
                      type="text"
                      inputmode="decimal"
                      autocomplete="off"
                      class={shell.textInput}
                      data-test-id="record-amount-input"
                      placeholder="0.00"
                      value={recordAmount()}
                      onInput={(e) => setRecordAmount(e.currentTarget.value)}
                      required
                    />
                  </div>
                  <div class={styles.formGroup}>
                    <label class={styles.formLabel} for="record-currency-field">
                      Currency
                    </label>
                    <input
                      id="record-currency-field"
                      type="text"
                      maxLength={3}
                      class={shell.textInput}
                      data-test-id="record-currency-input"
                      value={recordCurrency()}
                      onInput={(e) => setRecordCurrency(e.currentTarget.value.toUpperCase())}
                      required
                    />
                  </div>
                </div>

                <div class={styles.twoCol}>
                  <div class={styles.formGroup}>
                    <label class={styles.formLabel} for="record-date-field">
                      Date
                    </label>
                    <input
                      id="record-date-field"
                      type="date"
                      class={shell.textInput}
                      data-test-id="record-date-input"
                      value={recordDate()}
                      onInput={(e) => setRecordDate(e.currentTarget.value)}
                      required
                    />
                  </div>
                  <div class={styles.formGroup}>
                    <label class={styles.formLabel} for="record-account-field">
                      Account
                    </label>
                    <select
                      id="record-account-field"
                      class={shell.ctrlSelect}
                      data-test-id="record-account-select"
                      value={recordAccountId()}
                      onChange={(e) => {
                        const nextId = e.currentTarget.value
                        setRecordAccountId(nextId)
                        const chosen = accounts().find((a) => String(a.id) === nextId)
                        if (chosen?.currency) {
                          setRecordCurrency(chosen.currency.toUpperCase())
                        }
                      }}
                      required
                    >
                      <For each={accounts()}>
                        {(acc) => (
                          <option
                            value={String(acc.id)}
                            selected={String(acc.id) === recordAccountId()}
                          >
                            {acc.name}
                          </option>
                        )}
                      </For>
                    </select>
                  </div>
                </div>

                <div class={styles.formGroup}>
                  <label class={styles.formLabel} for="record-desc-field">
                    Description
                  </label>
                  <input
                    id="record-desc-field"
                    type="text"
                    class={shell.textInput}
                    data-test-id="record-desc-input"
                    value={recordDescription()}
                    onInput={(e) => setRecordDescription(e.currentTarget.value)}
                    required
                  />
                </div>

                <div class={shell.modalFooter}>
                  <button type="button" class={shell.btnSecondary} onClick={closeRecordModal}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    class={shell.btnPrimary}
                    data-test-id="record-save-btn"
                    disabled={savingRecord()}
                  >
                    {savingRecord() ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </Show>

      {/* ── MERGE PERSON MODAL ── */}
      <Show when={mergeSource()}>
        {(d) => (
          <div
            class={shell.modalOverlay}
            onClick={(e) => {
              if (e.target === e.currentTarget) setMergeSource(null)
            }}
          >
            <div
              ref={(el) => {
                dialogFocus(el, { onEscape: () => setMergeSource(null) })
              }}
              class={shell.modal}
              role="dialog"
              aria-modal="true"
              aria-labelledby="merge-person-heading"
              data-test-id="merge-person-modal"
              onClick={(e) => {
                e.stopPropagation()
              }}
            >
              <div class={shell.modalHeader}>
                <h2 id="merge-person-heading" class={shell.modalTitle}>
                  Merge {d().name} into...
                </h2>
                <button
                  type="button"
                  class={shell.modalClose}
                  aria-label="Close"
                  onClick={() => setMergeSource(null)}
                >
                  <CloseIcon />
                </button>
              </div>

              <form onSubmit={(e) => void handleConfirmMerge(e)}>
                <Show when={mergeError()}>
                  {(err) => (
                    <div class={styles.formError} role="alert">
                      {err()}
                    </div>
                  )}
                </Show>

                <p class={shell.cardDesc}>
                  All loan rows for {d().name} will move to the chosen person, and {d().name} will
                  be removed.
                </p>

                <div class={styles.formGroup}>
                  <label class={styles.formLabel} for="merge-target-select">
                    Keep this person
                  </label>
                  <select
                    id="merge-target-select"
                    class={shell.ctrlSelect}
                    data-test-id="merge-target-select"
                    value={mergeTargetId()}
                    onChange={(e) => setMergeTargetId(e.currentTarget.value)}
                  >
                    <For each={otherPeople(d().id)}>
                      {(other) => (
                        <option
                          value={String(other.id)}
                          selected={String(other.id) === mergeTargetId()}
                        >
                          {other.name}
                        </option>
                      )}
                    </For>
                  </select>
                </div>

                <div class={shell.modalFooter}>
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    onClick={() => setMergeSource(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    class={shell.btnPrimary}
                    data-test-id="merge-confirm-btn"
                    disabled={savingMerge() || !mergeTargetId()}
                  >
                    {savingMerge() ? 'Merging...' : 'Merge'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </Show>
    </div>
  )
}
