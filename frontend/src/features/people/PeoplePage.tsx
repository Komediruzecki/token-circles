/**
 * Who owes whom (People Ledger): per-person open balances, chronological rows with running
 * balance and role-disagreement flags, unnamed loan rows inbox, household profile linking,
 * person merge, and quick recording of money lent, borrowed, or repaid.
 *
 * GIVEN a person on Who owes whom
 * THEN each person is one row: their name on one line, when last and what to check under it, and at the
 *   right what is open with them, in words
 * WHEN they press a row (a click or a tap anywhere on it, or Enter or Space on the name)
 * THEN it opens downwards, the way a loan's card does on Loans: Record money, a menu with the rest
 *   (Edit, Forgive the rest, Merge, Delete), the balance over time and every row in date order
 *   (PersonPanel). One row is open at a time; a second press or Escape shuts it
 * WHEN they add a person
 * THEN it is the add button's Add person at the bottom right; with nobody here yet, the empty
 *   page's own Add person opens the same dialog
 * WHEN a link names a person (`#people?person=<id>`, or the old `#people/<id>`)
 * THEN People opens with that person's row open and brought into view (peopleRoute.ts)
 *
 * GIVEN loan rows that name nobody (an import's "borrowed" with no name beside it)
 * THEN "Not named yet" is the first row of the list, shown only while it has rows
 * WHEN they open it (or follow `#people?person=unnamed`, or an old link to #people/unnamed)
 * THEN it opens in place to those rows, each with Assign (to someone on the list, or to a new person),
 *   and Assign selected for several at once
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
import { compareText } from '../../../../shared/i18n/format'
import { PERSON_MESSAGES } from '../../../../shared/peopleLedger'
import { sameProfileName } from '../../../../shared/profileSchema'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import PageTitle from '../../components/PageTitle'
import { Writable } from '../../components/WriteGate'
import { api, formatCurrency, showToast } from '../../core/api'
import { isAnswerLost, plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { showConfirm } from '../../core/confirmStore'
import { entityVersion } from '../../core/dataVersions'
import { moneyAccounts } from '../../core/moneyAccounts'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive, usePageActive } from '../../core/pageVisibility'
import { activeIsReadOnly, isTotalsOnly } from '../../core/profileAccess'
import { rowsOfProfile } from '../../core/quickEntryLists'
import { slots, withSlots } from '../../core/richText'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { WORDS } from '../../core/words.messages'
import { localToday } from '../../utils/period'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import AssignDialog from './AssignDialog'
import ForgiveSheet from './ForgiveSheet'
import LedgerRow from './LedgerRow'
import MergeDialog from './MergeDialog'
import { PEOPLE } from './people.messages'
import styles from './PeoplePage.module.css'
import { takePersonFromAddress, UNNAMED_ROW } from './peopleRoute'
import PersonDialog from './PersonDialog'
import PersonPanel from './PersonPanel'
import RecordMoneySheet from './RecordMoneySheet'
import type { JSX } from 'solid-js'
import type {
  CurrencyOpenBalance,
  HouseholdUnlinkedSummaryItem,
  PeopleListSummary,
  PersonLedgerRow,
  PersonSummaryItem,
  UnnamedLoanSummary,
} from '../../../../shared/peopleLedger'
import type { Account, Category } from '../../types/models'
import type { AssignTo } from './AssignDialog'
import type { PeopleRow } from './peopleRoute'
import type { EditablePerson, PersonDialogProps } from './PersonDialog'
import type { PanelStatus, PersonDetailData } from './PersonPanel'
import type { RecordTarget } from './RecordMoneySheet'

interface UnnamedData {
  rows: PersonLedgerRow[]
  balances: CurrencyOpenBalance[]
  count: number
  last_date: string | null
}

const panelId = (personId: number) => `person-panel-${personId}`

/** A row's last day: "3 Dec" this year, with its year in another ("3 Dec 2024"). */
const lastDay = (day: string) =>
  formatDate(day, day.slice(0, 4) === localToday().slice(0, 4) ? 'dayMonth' : 'day')

/** The open part of "Not named yet". */
const UNNAMED_PANEL_ID = 'people-unnamed-panel'

/** At a row's end: it says the row opens downwards, and turns over once it has. */
function RowHandle() {
  return (
    <svg
      class={styles.rowHandle}
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

/** What is open in each currency: which way in words, then the amount. */
function OpenAmounts(props: {
  balances: CurrencyOpenBalance[]
  testId: string
  /** Of rows that name nobody: there it is owed to you, by nobody in particular. */
  unnamed?: boolean
}) {
  const says = (balance: CurrencyOpenBalance) => {
    if (balance.open < 0) return PEOPLE.youOwe(slots('amount'))
    return props.unnamed ? PEOPLE.owedToYou(slots('amount')) : PEOPLE.owesYou(slots('amount'))
  }
  return (
    <div class={styles.rowAmounts} data-test-id={props.testId}>
      <For
        each={props.balances}
        fallback={
          <Show when={!props.unnamed}>
            <span>{PEOPLE.settled}</span>
          </Show>
        }
      >
        {(balance) => (
          <span>
            {withSlots(says(balance), {
              amount: () => (
                <strong class={styles.rowSum}>
                  {formatCurrency(Math.abs(balance.open), balance.currency)}
                </strong>
              ),
            })}
          </span>
        )}
      </For>
    </div>
  )
}

export default function PeoplePage() {
  const state = useAppState()
  let headerRef: HTMLElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const active = usePageActive('people')

  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<(() => string) | null>(null)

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

  // The dialogs: a person (null for somebody new, and what they start with), and who loan rows go to.
  const [personOpen, setPersonOpen] = createSignal<{
    person: EditablePerson | null
    from?: PersonDialogProps['from']
  } | null>(null)
  const [assigning, setAssigning] = createSignal<number[] | null>(null)
  /**
   * Who the last assign went to, and the list as it was: once the list is read again, focus goes to
   * that person when no loan row is left to assign, and back to "Not named yet" when some are.
   */
  const [assignedTo, setAssignedTo] = createSignal<{
    /** Null for a new person whose answer was lost: their row is not known. */
    personId: number | null
    before: PeopleListSummary | null
  } | null>(null)

  // Record money, and Forgive the rest: a person's id and the currency they owe you in
  const [recordTarget, setRecordTarget] = createSignal<RecordTarget | null>(null)
  const [forgiving, setForgiving] = createSignal<{ id: number; currency: string } | null>(null)

  const [mergeSource, setMergeSource] = createSignal<PersonSummaryItem | null>(null)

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
      setLoadError(() => () => plainMessage(err, PEOPLE.didNotLoad))
    } finally {
      if (seq === loadSeq) {
        setLoading(false)
        signalPageReady('people')
      }
    }
  }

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
      .sort((a, b) => compareText(a.name, b.name))
  )

  const otherPeople = (personId: number) =>
    (summary()?.people ?? []).filter((p) => p.id !== personId)

  let lists: HTMLDivElement | undefined
  const toggleOf = (key: PeopleRow) =>
    lists?.querySelector<HTMLButtonElement>(`[data-person-toggle="${key}"]`) ?? null

  /**
   * Close the open row, and give focus back to its name, brought into view, as focus somewhere out of
   * sight is lost.
   */
  const closePanel = () => {
    const key = openId()
    setOpenId(null)
    const button = key === null ? null : toggleOf(key)
    if (!button) return
    button.focus({ preventScroll: true })
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    button.scrollIntoView?.({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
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
      closePanel()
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
      if (wanted.personId !== null) setPendingReveal(wanted.personId)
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

  const openAddPerson = (from?: PersonDialogProps['from']) => {
    if (!activeIsReadOnly()) setPersonOpen({ person: null, from })
  }

  // The add button's Add person (core/pageAdds.ts): the same dialog as the empty page's shortcut.
  usePageAdds('people', {
    person: () => {
      openAddPerson()
    },
  })

  const openEditPerson = (person: EditablePerson) => {
    if (!activeIsReadOnly()) setPersonOpen({ person })
  }

  const handleDeletePerson = async (person: PersonSummaryItem) => {
    if (activeIsReadOnly()) return
    const { name } = person
    const confirmed = await showConfirm(PEOPLE.deleteQuestion({ name }), {
      title: PEOPLE.deleteTitle({ name }),
      danger: true,
      confirmText: PEOPLE.delete,
    })
    if (!confirmed) return
    // Their row closes before the delete lands, so nothing reads the rows of someone gone. A delete
    // refused (they still have rows) opens it again.
    const wasOpen = openId() === person.id
    if (wasOpen) setOpenId(null)
    try {
      await api.deletePerson(person.id)
      showToast(PEOPLE.deleted({ name }), 'success')
    } catch (err) {
      if (wasOpen && openId() === null) setOpenId(person.id)
      showToast(plainMessage(err, PEOPLE.notDeleted), 'error')
    }
  }

  const openMergeModal = (person: PersonSummaryItem) => {
    if (!activeIsReadOnly()) setMergeSource(person)
  }

  const mergeInto = async (current: PersonSummaryItem, into: number) => {
    // The person merged away is gone once the merge lands: their row closes first, so nothing
    // reads their rows after it, and the row of the person kept opens instead.
    const wasOpen = openId() === current.id
    if (wasOpen) setOpenId(null)
    const { name } = current
    const other = otherPeople(current.id).find((p) => p.id === into)?.name
    try {
      await api.mergePerson(current.id, into)
    } catch (err) {
      if (wasOpen && openId() === null) setOpenId(current.id)
      throw err
    }
    showToast(
      other === undefined ? PEOPLE.mergedChosen({ name }) : PEOPLE.merged({ name, other }),
      'success'
    )
    revealRow(into)
  }

  const openAssign = (ids: number[]) => {
    if (!activeIsReadOnly() && ids.length > 0) setAssigning(ids)
  }

  const assignRows = async (ids: number[], to: AssignTo) => {
    const before = summary()
    const answer = await api.markTransactionsAsLoan({ ids, ...to })
    // Assigned with its answer lost: what was asked for is what was done.
    const res = isAnswerLost(answer)
      ? {
          updated: ids.length,
          person_id: 'person_id' in to ? to.person_id : null,
          person_name:
            'person_name' in to
              ? to.person_name
              : before?.people.find((person) => person.id === to.person_id)?.name,
        }
      : answer
    setSelectedUnnamedIds((chosen) => chosen.filter((id) => !ids.includes(id)))
    setAssignedTo({ personId: res.person_id, before })
    showToast(
      res.person_name
        ? PEOPLE.assigned(res.updated, { name: res.person_name })
        : PEOPLE.updated(res.updated),
      'success'
    )
  }

  const openRecord = (person: PersonSummaryItem) => {
    if (activeIsReadOnly()) return
    setRecordTarget({ id: person.id, name: person.name, balances: person.balances })
  }

  /** The balance being forgiven, as the list reads it now. Gone, it takes its sheet with it. */
  const forgiven = createMemo(() => {
    const wanted = forgiving()
    const person = summary()?.people.find((p) => p.id === wanted?.id)
    const balance = person?.balances.find((b) => b.currency === wanted?.currency && b.open >= 0.005)
    return person && balance ? { person, balance } : null
  })

  const toggleUnnamedRow = (id: number) => {
    setSelectedUnnamedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const toggleAllUnnamed = (checked: boolean) => {
    const rows = unnamedData()?.rows ?? []
    setSelectedUnnamedIds(checked ? rows.map((r) => r.id) : [])
  }

  const renderPersonRow = (person: () => PersonSummaryItem) => {
    const isOpen = () => openId() === person().id
    return (
      <li
        class={styles.rowItem}
        data-test-id="person-row"
        data-person-id={person().id}
        data-open={isOpen() ? '' : undefined}
      >
        <div class={styles.row} classList={{ [styles.rowTwo]: person().balances.length > 1 }}>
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

          {/* The household gives way first: the day and the notes to check stay whole. */}
          <p class={styles.rowMeta} data-test-id="person-row-meta">
            <Show when={person().linked_profile_name}>
              {(linkedName) => (
                <>
                  <span class={styles.rowHousehold} data-test-id="person-row-chips">
                    {/* A person linked to the profile of the same name is named once. */}
                    {sameProfileName(linkedName(), person().name)
                      ? PEOPLE.household
                      : PEOPLE.householdNamed({ name: linkedName() })}
                  </span>
                  <span> · </span>
                </>
              )}
            </Show>
            <span>
              <Show when={person().last_date} fallback={PEOPLE.noRows}>
                {(d) => <>{PEOPLE.last({ date: lastDay(d()) })}</>}
              </Show>
            </span>
            <Show when={person().flag_count > 0}>
              <span> · </span>
              <span class={styles.rowNotes} data-test-id="person-flag-badge">
                {PEOPLE.notes(person().flag_count)}
              </span>
            </Show>
          </p>

          <OpenAmounts balances={person().balances} testId="person-row-balance" />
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
            onRetry={() => void loadDetail(person().id)}
            onRecord={() => {
              openRecord(person())
            }}
            onEdit={() => {
              openEditPerson(person())
            }}
            onForgive={(currency) => {
              if (!activeIsReadOnly()) setForgiving({ id: person().id, currency })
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

  const unnamedRows = () => unnamedData()?.rows ?? []
  const allUnnamedSelected = () =>
    unnamedRows().length > 0 && selectedUnnamedIds().length === unnamedRows().length

  /**
   * "Not named yet": the loan rows that name nobody, as a row of the list. It opens in place to
   * those rows, each with Assign, and Assign selected for several at once.
   */
  const renderUnnamedRow = (unnamed: () => UnnamedLoanSummary) => {
    const isOpen = () => openId() === UNNAMED_ROW
    const rowName = (row: PersonLedgerRow) => row.description || row.category_name || PEOPLE.loanRow
    const balances = () => unnamed().balances.filter((balance) => balance.open !== 0)
    return (
      <li
        class={styles.rowItem}
        data-test-id="unnamed-row-item"
        data-open={isOpen() ? '' : undefined}
      >
        <div class={styles.row} classList={{ [styles.rowTwo]: balances().length > 1 }}>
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
              {PERSON_MESSAGES.notNamed}
            </button>
          </h3>

          <p class={styles.rowMeta} data-test-id="unnamed-row-meta">
            <span>
              {PEOPLE.loanRows(unnamed().count)}
              <Show when={unnamed().last_date}>
                {(d) => <> · {PEOPLE.last({ date: lastDay(d()) })}</>}
              </Show>
            </span>
          </p>

          <OpenAmounts balances={balances()} testId="unnamed-row-balance" unnamed />
          <RowHandle />
        </div>

        <Show when={isOpen()}>
          <section
            id={UNNAMED_PANEL_ID}
            class={styles.panel}
            aria-label={PEOPLE.unnamedRows}
            data-test-id="unnamed-panel"
          >
            <Show when={!unnamedData()}>
              <Show
                when={unnamedStatus() === 'error'}
                fallback={
                  <div
                    class={styles.panelSkeleton}
                    aria-busy="true"
                    data-test-id="unnamed-panel-loading"
                  >
                    <span class={styles.visuallyHidden}>{PEOPLE.loadingUnnamed}</span>
                  </div>
                }
              >
                <div class={styles.panelError} role="alert" data-test-id="unnamed-panel-error">
                  <p>{PEOPLE.unnamedDidNotLoad}</p>
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    onClick={() => {
                      void loadUnnamed()
                    }}
                  >
                    {WORDS.tryAgain}
                  </button>
                </div>
              </Show>
            </Show>

            <Show when={unnamedRows().length > 0}>
              <Show when={unnamedRows().length > 1}>
                <Writable>
                  <div class={styles.bulk} data-test-id="unnamed-bulk-bar">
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
                          ? PEOPLE.selected(selectedUnnamedIds().length)
                          : PEOPLE.selectAll}
                      </span>
                    </label>
                    <button
                      type="button"
                      class={shell.btnPrimary}
                      data-test-id="unnamed-bulk-assign-btn"
                      disabled={selectedUnnamedIds().length === 0}
                      onClick={() => {
                        openAssign(selectedUnnamedIds())
                      }}
                    >
                      {PEOPLE.assignSelected}
                    </button>
                  </div>
                </Writable>
              </Show>

              <ul class={styles.ledgerList} data-test-id="unnamed-rows">
                <For each={unnamedRows()}>
                  {(row) => (
                    <LedgerRow
                      row={row}
                      name={rowName(row)}
                      testId="unnamed-row"
                      mark={
                        <Show when={unnamedRows().length > 1}>
                          <Writable>
                            <label class={styles.checkHit}>
                              <input
                                type="checkbox"
                                class={styles.rowCheck}
                                data-test-id="unnamed-row-check"
                                aria-label={PEOPLE.select({ row: rowName(row) })}
                                checked={selectedUnnamedIds().includes(row.id)}
                                onChange={() => {
                                  toggleUnnamedRow(row.id)
                                }}
                              />
                            </label>
                          </Writable>
                        </Show>
                      }
                      end={
                        <Writable>
                          <button
                            type="button"
                            class={`${shell.inlineLink} ${styles.ledgerAct}`}
                            data-test-id="unnamed-assign-btn"
                            aria-label={PEOPLE.assignRow({ row: rowName(row) })}
                            onClick={() => {
                              openAssign([row.id])
                            }}
                          >
                            {PEOPLE.assign}
                          </button>
                        </Writable>
                      }
                    />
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
    <li class={styles.rowItem} data-test-id="household-member-row">
      <div class={`${styles.row} ${styles.rowMember}`}>
        <h3 class={styles.rowName}>
          <span class={styles.rowToggle}>{member.name}</span>
        </h3>
        <p class={styles.rowMeta}>
          <span>
            {PEOPLE.transfers(member.row_count)}
            <Show when={member.last_date}>
              {(d) => <> · {PEOPLE.last({ date: lastDay(d()) })}</>}
            </Show>
          </span>
        </p>
        <OpenAmounts balances={member.balances} testId="household-member-balance" />
        <Writable>
          <button
            type="button"
            class={`${shell.inlineLink} ${styles.rowLink}`}
            data-test-id={`link-household-profile-${member.profile_id}`}
            onClick={() => {
              openAddPerson({ name: member.name, linkedProfileId: member.profile_id })
            }}
          >
            {PEOPLE.linkToPerson}
          </button>
        </Writable>
      </div>
    </li>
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
          <PageTitle>{PEOPLE.title}</PageTitle>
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
                  openAddPerson()
                }}
              >
                {PEOPLE.addPerson}
              </button>
            </Writable>
          </Show>
          <GlobalHeaderActions page="people" />
        </div>
      </header>

      <Show when={loadError()}>
        {(message) => (
          <div class={styles.errorBanner} role="alert" data-test-id="people-load-error">
            <span>{message()()}</span>
            <button type="button" class={shell.btnSecondary} onClick={() => void loadView()}>
              {PEOPLE.retry}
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
            {PEOPLE.rowHint}
          </span>
          <span id="people-unnamed-hint" hidden>
            {PEOPLE.unnamedHint}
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
                  <h2 class={shell.emptyTitle}>{PEOPLE.empty}</h2>
                  <p class={shell.emptyCopy}>{PEOPLE.emptyLead}</p>
                  <div class={styles.actionRow}>
                    <Writable>
                      <button
                        type="button"
                        class={shell.btnPrimary}
                        data-test-id="people-empty-add-btn"
                        onClick={() => {
                          openAddPerson()
                        }}
                      >
                        {PEOPLE.addPerson}
                      </button>
                    </Writable>
                    <a href="#categories" class={shell.btnSecondary}>
                      {PEOPLE.reviewCategories}
                    </a>
                  </div>
                </section>
              </Show>
            }
          >
            <Show when={openPeople().length > 0 || unnamedCount() > 0}>
              <section
                class={`${shell.card} ${shell.c12}`}
                aria-label={PEOPLE.openBalances}
                data-test-id="people-open-list"
              >
                <div class={shell.cardHead}>
                  <h2 class={shell.cardTitle}>{PEOPLE.open}</h2>
                  <Show when={openPeople().length > 0}>
                    <span class={shell.kpiSub}>{PEOPLE.openCount(openPeople().length)}</span>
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
                aria-label={PEOPLE.householdProfiles}
                data-test-id="people-household-list"
              >
                <div class={shell.cardHead}>
                  <InfoTipRow>
                    <h2 class={shell.cardTitle}>{PEOPLE.householdTransfers}</h2>
                    <InfoTip
                      label={PEOPLE.householdAbout}
                      testId="people-household-info"
                      text={PEOPLE.householdInfo}
                    />
                  </InfoTipRow>
                  <a href="#settings" class={`${shell.inlineLink} ${styles.headLink}`}>
                    {PEOPLE.manageInSettings}
                  </a>
                </div>
                <ul class={styles.rows}>
                  <For each={unlinkedHousehold()}>
                    {(member) => renderUnlinkedHouseholdRow(member)}
                  </For>
                </ul>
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
                  <span>{PEOPLE.settledCount({ n: settledPeople().length })}</span>
                  <span>{isSettledExpanded() ? PEOPLE.hide : PEOPLE.show}</span>
                </button>
                <Show when={isSettledExpanded()}>
                  <PersonRows people={settledPeople()} testId="people-settled-list" />
                </Show>
              </section>
            </Show>
          </Show>
        </div>
      </Show>

      <Show when={personOpen()} keyed>
        {(open) => (
          <PersonDialog
            person={open.person}
            from={open.from}
            profiles={linkableProfiles()}
            onClose={() => setPersonOpen(null)}
          />
        )}
      </Show>

      <Show when={assigning()} keyed>
        {(ids) => (
          <AssignDialog
            count={ids.length}
            people={summary()?.people ?? []}
            assign={(to) => assignRows(ids, to)}
            onClose={() => setAssigning(null)}
          />
        )}
      </Show>

      <Show when={recordTarget()}>
        {(person) => (
          <RecordMoneySheet
            person={person()}
            accounts={accounts()}
            categories={categories()}
            onClose={() => setRecordTarget(null)}
          />
        )}
      </Show>

      <Show when={forgiven()}>
        {(open) => (
          <ForgiveSheet
            personId={open().person.id}
            name={open().person.name}
            balance={open().balance}
            categories={spendingCategories()}
            onClose={() => setForgiving(null)}
          />
        )}
      </Show>

      <Show when={mergeSource()} keyed>
        {(person) => (
          <MergeDialog
            name={person.name}
            others={otherPeople(person.id)}
            merge={(into) => mergeInto(person, into)}
            onClose={() => setMergeSource(null)}
          />
        )}
      </Show>
    </div>
  )
}
