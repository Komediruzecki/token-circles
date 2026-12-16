/**
 * Who owes whom (People Ledger): per-person open balances, chronological rows with running
 * balance and role-disagreement flags, unnamed loan rows inbox, household profile linking,
 * person merge, and quick recording of money lent, borrowed, or repaid.
 *
 * Sub-routes:
 *   #people           -> open people, unnamed bucket, household members, collapsible settled list
 *   #people/unnamed   -> loan rows without a person name (per-row and bulk naming)
 *   #people/:id       -> one person's chronological ledger and actions, including "Forgive the
 *                        rest" (what they owe you becomes spending in a category you pick)
 */
import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import {
  formatPersonBalancePhrase,
  loanCategoryDefaults,
  pickLoanCategoryName,
} from '../../../../shared/peopleLedger'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import PageTitle from '../../components/PageTitle'
import { Writable } from '../../components/WriteGate'
import { api, apiPost, formatCurrency, getLocalCurrency, showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { showConfirm } from '../../core/confirmStore'
import { convertToBase } from '../../core/currency'
import { entityVersion } from '../../core/dataVersions'
import { hashRouteName } from '../../core/hashRoute'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive } from '../../core/pageVisibility'
import { activeIsReadOnly, isTotalsOnly } from '../../core/profileAccess'
import { rowsOfProfile } from '../../core/quickEntryLists'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { localToday } from '../../utils/period'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import styles from './PeoplePage.module.css'
import type {
  CurrencyOpenBalance,
  HouseholdUnlinkedSummaryItem,
  LoanRole,
  PeopleListSummary,
  PersonLedgerRow,
  PersonRecord,
  PersonSummaryItem,
} from '../../../../shared/peopleLedger'
import type { Account, Category } from '../../types/models'

type PeopleRoute = { view: 'list' } | { view: 'unnamed' } | { view: 'detail'; personId: number }

function parsePeopleHash(rawHash: string): PeopleRoute {
  const name = hashRouteName(rawHash)
  if (!name.startsWith('people/')) return { view: 'list' }
  const rest = name.slice('people/'.length).split('/')[0]
  if (rest === 'unnamed') return { view: 'unnamed' }
  const id = Number(rest)
  if (Number.isInteger(id) && id > 0) return { view: 'detail', personId: id }
  return { view: 'list' }
}

const ROLE_LABELS: Record<LoanRole, string> = {
  lent: 'Lent',
  borrowed: 'Borrowed',
  repaid: 'Repaid',
}

interface PersonDetailData {
  person: PersonRecord & { linked_profile_name: string | null }
  rows: PersonLedgerRow[]
  balances: CurrencyOpenBalance[]
  last_date: string | null
  flag_count: number
}

interface UnnamedData {
  rows: PersonLedgerRow[]
  balances: CurrencyOpenBalance[]
  count: number
  last_date: string | null
}

export default function PeoplePage() {
  const state = useAppState()
  let headerRef: HTMLElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)

  const [route, setRoute] = createSignal<PeopleRoute>(parsePeopleHash(window.location.hash))
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<string | null>(null)

  const [summary, setSummary] = createSignal<PeopleListSummary | null>(null)
  const [detail, setDetail] = createSignal<PersonDetailData | null>(null)
  const [unnamedData, setUnnamedData] = createSignal<UnnamedData | null>(null)
  const [accounts, setAccounts] = createSignal<Account[]>([])
  const [categories, setCategories] = createSignal<Category[]>([])

  const [settledOpen, setSettledOpen] = createSignal<boolean | null>(null)
  const [selectedUnnamedIds, setSelectedUnnamedIds] = createSignal<number[]>([])

  // Add / Edit Person modal
  const [personModalOpen, setPersonModalOpen] = createSignal(false)
  const [editingPerson, setEditingPerson] = createSignal<PersonRecord | null>(null)
  const [personName, setPersonName] = createSignal('')
  const [personNote, setPersonNote] = createSignal('')
  const [personLinkedProfile, setPersonLinkedProfile] = createSignal('')
  const [personFormError, setPersonFormError] = createSignal<string | null>(null)
  const [savingPerson, setSavingPerson] = createSignal(false)

  // Name unnamed rows modal
  const [nameModalIds, setNameModalIds] = createSignal<number[] | null>(null)
  const [nameTargetChoice, setNameTargetChoice] = createSignal('')
  const [nameNewInput, setNameNewInput] = createSignal('')
  const [nameFormError, setNameFormError] = createSignal<string | null>(null)
  const [savingName, setSavingName] = createSignal(false)

  // Record loan / repayment modal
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
  const [mergeModalOpen, setMergeModalOpen] = createSignal(false)
  const [mergeTargetId, setMergeTargetId] = createSignal('')
  const [mergeError, setMergeError] = createSignal<string | null>(null)
  const [savingMerge, setSavingMerge] = createSignal(false)

  // Forgive the rest: one currency at a time, in a panel under the person's balances
  const [forgiveCurrency, setForgiveCurrency] = createSignal<string | null>(null)
  const [forgiveCategoryId, setForgiveCategoryId] = createSignal('')
  const [forgiveError, setForgiveError] = createSignal<string | null>(null)
  const [savingForgive, setSavingForgive] = createSignal(false)

  useSheetViewport(
    () => personModalOpen() || nameModalIds() !== null || recordMode() !== null || mergeModalOpen()
  )

  onMount(() => {
    const syncHash = () => setRoute(parsePeopleHash(window.location.hash))
    window.addEventListener('hashchange', syncHash)
    onCleanup(() => {
      window.removeEventListener('hashchange', syncHash)
    })
  })

  const navigateTo = (hash: string) => {
    setForgiveCurrency(null)
    window.location.hash = hash
    setRoute(parsePeopleHash(hash))
  }

  let loadSeq = 0
  const loadView = async () => {
    const seq = ++loadSeq
    const current = route()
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
      setAccounts(rowsOfProfile(Array.isArray(accts) ? accts : [], activeId))
      setCategories(rowsOfProfile(Array.isArray(cats) ? cats : [], activeId))

      if (current.view === 'detail') {
        const res = await api.getPersonRows(current.personId)
        if (seq !== loadSeq) return
        setDetail(res)
        setUnnamedData(null)
      } else if (current.view === 'unnamed') {
        const res = await api.getUnnamedLoanRows()
        if (seq !== loadSeq) return
        setUnnamedData(res)
        setDetail(null)
        setSelectedUnnamedIds((prev) => {
          const valid = new Set(res.rows.map((r) => r.id))
          return prev.filter((id) => valid.has(id))
        })
      } else {
        setDetail(null)
        setUnnamedData(null)
      }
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

  // Reset detail route back to list before loading when switching profiles so stale person IDs
  // from another profile never trigger a transient 404 fetch.
  let prevProfileVersion = state.profileVersion
  refetchOnActive(
    'people',
    () =>
      [
        state.profileVersion,
        entityVersion('people'),
        entityVersion('transactions'),
        entityVersion('categories'),
        route(),
      ] as const,
    () => {
      if (state.profileVersion !== prevProfileVersion) {
        prevProfileVersion = state.profileVersion
        if (route().view === 'detail') {
          navigateTo('#people')
          return
        }
      }
      void loadView()
    }
  )

  const openPeople = createMemo(() => (summary()?.people ?? []).filter((p) => p.is_open))
  const settledPeople = createMemo(() => (summary()?.people ?? []).filter((p) => !p.is_open))
  const unlinkedHousehold = createMemo(() => summary()?.household_members ?? [])
  const unnamedCount = createMemo(() => summary()?.unnamed.count ?? 0)
  const isSettledExpanded = createMemo(
    () => settledOpen() ?? (openPeople().length === 0 && settledPeople().length > 0)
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

  // The balance the forgive panel is open for, while the person still owes you in that currency.
  const forgiveTarget = createMemo(() => {
    const currency = forgiveCurrency()
    if (!currency) return null
    return detail()?.balances.find((b) => b.currency === currency && b.open >= 0.005) ?? null
  })

  const otherPeopleForMerge = createMemo(() => {
    const currentId = detail()?.person.id
    if (!currentId) return []
    return (summary()?.people ?? []).filter((p) => p.id !== currentId)
  })

  const openAddPersonModal = (prefill?: { name?: string; linkedProfileId?: number }) => {
    if (activeIsReadOnly()) return
    setEditingPerson(null)
    setPersonName(prefill?.name ?? '')
    setPersonNote('')
    setPersonLinkedProfile(prefill?.linkedProfileId ? String(prefill.linkedProfileId) : '')
    setPersonFormError(null)
    setPersonModalOpen(true)
  }

  const openEditPersonModal = (person: PersonRecord) => {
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
        await api.updatePerson(editing.id, {
          name: trimmed,
          note: personNote().trim(),
          linked_profile_id: linked,
        })
        showToast(`Saved changes to ${trimmed}.`, 'success')
      } else {
        const created = await api.createPerson({
          name: trimmed,
          note: personNote().trim(),
          linked_profile_id: linked,
        })
        showToast(`Added ${created.name}.`, 'success')
      }
      setPersonModalOpen(false)
    } catch (err) {
      setPersonFormError(plainMessage(err, "Couldn't save this person. Try again."))
    } finally {
      setSavingPerson(false)
    }
  }

  const handleDeletePerson = async (person: PersonRecord) => {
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
    try {
      await api.deletePerson(person.id)
      showToast(`Removed ${person.name}.`, 'success')
      navigateTo('#people')
    } catch (err) {
      showToast(
        plainMessage(err, 'This person still has loan rows. Move or merge those rows first.'),
        'error'
      )
    }
  }

  const openMergeModal = () => {
    if (activeIsReadOnly()) return
    const others = otherPeopleForMerge()
    setMergeTargetId(others.length > 0 ? String(others[0]!.id) : '')
    setMergeError(null)
    setMergeModalOpen(true)
  }

  const handleConfirmMerge = async (e: Event) => {
    e.preventDefault()
    const current = detail()?.person
    if (!current || savingMerge()) return
    const targetId = parseInt(mergeTargetId(), 10)
    if (!Number.isInteger(targetId) || targetId <= 0) {
      setMergeError('Choose another person to merge into.')
      return
    }
    setSavingMerge(true)
    setMergeError(null)
    try {
      const targetName =
        otherPeopleForMerge().find((p) => p.id === targetId)?.name ?? 'the chosen person'
      await api.mergePerson(current.id, targetId)
      setMergeModalOpen(false)
      showToast(`Merged ${current.name} into ${targetName}.`, 'success')
      navigateTo(`#people/${targetId}`)
    } catch (err) {
      setMergeError(plainMessage(err, "Couldn't merge these people. Try again."))
    } finally {
      setSavingMerge(false)
    }
  }

  const openNameModal = (ids: number[]) => {
    if (activeIsReadOnly() || ids.length === 0) return
    const existing = summary()?.people ?? []
    setNameModalIds(ids)
    setNameTargetChoice(existing.length > 0 ? String(existing[0]!.id) : '__new__')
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
        setNameFormError('Enter a person name.')
        return
      }
      payload.person_name = typed
    } else if (choice) {
      payload.person_id = parseInt(choice, 10)
    } else {
      setNameFormError('Choose or enter a person name.')
      return
    }
    setSavingName(true)
    setNameFormError(null)
    try {
      const res = await api.markTransactionsAsLoan(payload)
      setNameModalIds(null)
      setSelectedUnnamedIds([])
      const noun = res.updated === 1 ? 'row' : 'rows'
      showToast(
        res.person_name
          ? `Named ${res.updated} ${noun} as ${res.person_name}.`
          : `Updated ${res.updated} ${noun}.`,
        'success'
      )
    } catch (err) {
      setNameFormError(plainMessage(err, "Couldn't assign these rows. Try again."))
    } finally {
      setSavingName(false)
    }
  }

  const openRecordModal = (mode: 'loan' | 'repayment') => {
    if (activeIsReadOnly()) return
    const d = detail()
    if (!d) return
    const primaryBalance = d.balances[0] ?? null
    const baseCur = getLocalCurrency()
    const preferredCur = primaryBalance?.currency?.toUpperCase() || null
    const matchedAcc =
      (preferredCur
        ? accounts().find((a) => (a.currency || baseCur).toUpperCase() === preferredCur)
        : undefined) ?? accounts()[0]
    const defaultCur = preferredCur || (matchedAcc?.currency || baseCur).toUpperCase()
    const defaultAcc = matchedAcc?.id
    setRecordMode(mode)
    if (mode === 'repayment') {
      // If they owe you (open > 0), a repayment is money IN. If you owe them (open < 0), money OUT.
      const dir: 'out' | 'in' = primaryBalance && primaryBalance.open < 0 ? 'out' : 'in'
      setRecordDirection(dir)
      setRecordAmount(primaryBalance ? String(Math.abs(primaryBalance.open)) : '')
      setRecordDescription(
        dir === 'in' ? `Repayment from ${d.person.name}` : `Repayment to ${d.person.name}`
      )
    } else {
      setRecordDirection('out')
      setRecordAmount('')
      setRecordDescription(`Loan to ${d.person.name}`)
    }
    setRecordCurrency(defaultCur)
    setRecordDate(localToday())
    setRecordAccountId(defaultAcc ? String(defaultAcc) : '')
    setRecordFormError(null)
  }

  const ensureLoanCategoryId = async (type: 'expense' | 'income'): Promise<number> => {
    const existing = categories()
      .filter((c) => c.type === type && Boolean(c.holds_loans))
      .sort((a, b) => a.id - b.id)[0]
    if (existing) return existing.id
    const name = pickLoanCategoryName(categories().map((c) => c.name))
    const visual = loanCategoryDefaults(type)
    const created = await apiPost<{ id: number }>('/api/categories', {
      name,
      type,
      color: visual.color,
      icon: visual.icon,
      holds_loans: true,
      exclude_from_totals: true,
    })
    return created.id
  }

  const handleSaveRecord = async (e: Event) => {
    e.preventDefault()
    const mode = recordMode()
    const current = detail()?.person
    if (!mode || !current || savingRecord()) return
    const amt = Number(recordAmount().trim())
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
      setRecordMode(null)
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

  const openForgive = (currency: string) => {
    if (activeIsReadOnly()) return
    setForgiveCurrency(currency)
    setForgiveCategoryId('')
    setForgiveError(null)
  }

  const handleForgive = async (e: Event) => {
    e.preventDefault()
    const current = detail()?.person
    const bal = forgiveTarget()
    if (!current || !bal || savingForgive()) return
    const categoryId = parseInt(forgiveCategoryId(), 10)
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      setForgiveError('Pick a spending category.')
      return
    }
    setSavingForgive(true)
    setForgiveError(null)
    try {
      await api.forgivePersonLoan(current.id, {
        currency: bal.currency,
        category_id: categoryId,
        date: localToday(),
      })
      setForgiveCurrency(null)
      showToast(
        `${current.name} no longer owes you ${formatCurrency(bal.open, bal.currency)}.`,
        'success'
      )
    } catch (err) {
      setForgiveError(plainMessage(err, "Couldn't forgive this loan. Try again."))
    } finally {
      setSavingForgive(false)
    }
  }

  const handleRemoveForgiven = async (row: PersonLedgerRow) => {
    if (activeIsReadOnly()) return
    const name = detail()?.person.name ?? 'This person'
    const amount = formatCurrency(Math.abs(row.amount), row.currency)
    const confirmed = await showConfirm(
      `${name} will owe you ${amount} again, and the row leaves your spending.`,
      {
        title: 'Remove the forgiven row?',
        danger: true,
        confirmText: 'Remove',
      }
    )
    if (!confirmed) return
    try {
      await api.deleteTransaction(row.id)
      showToast(`${name} owes you ${amount} again.`, 'success')
    } catch (err) {
      showToast(plainMessage(err, "Couldn't remove the forgiven row. Try again."), 'error')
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

  const formatRunningAfter = (personLabel: string, row: PersonLedgerRow): string => {
    if (Math.abs(row.open_after) < 0.005) return 'After: Settled'
    return `After: ${formatPersonBalancePhrase(
      personLabel,
      row.open_after,
      formatCurrency(Math.abs(row.open_after), row.currency)
    )}`
  }

  const renderPersonRow = (person: PersonSummaryItem) => (
    <a
      href={`#people/${person.id}`}
      class={styles.personRow}
      data-test-id="person-row"
      data-person-id={person.id}
      onClick={(e) => {
        e.preventDefault()
        navigateTo(`#people/${person.id}`)
      }}
    >
      <div class={styles.personMain}>
        <div class={styles.personNameLine}>
          <span class={styles.personName}>{person.name}</span>
          <Show when={person.linked_profile_name}>
            {(linkedName) => <span class={styles.badge}>Household: {linkedName()}</span>}
          </Show>
          <Show when={person.flag_count > 0}>
            <span class={`${styles.badge} ${styles.badgeWarn}`} data-test-id="person-flag-badge">
              {person.flag_count === 1 ? '1 note to check' : `${person.flag_count} notes to check`}
            </span>
          </Show>
        </div>
        <div class={styles.personMeta}>
          {person.row_count} {person.row_count === 1 ? 'row' : 'rows'}
          <Show when={person.last_date}>{(d) => <> · Last {formatDate(d())}</>}</Show>
          <Show when={person.note}>{(n) => <> · {n()}</>}</Show>
        </div>
      </div>

      <div class={styles.personBalances}>
        <Show
          when={person.balances.length > 0}
          fallback={<span class={`${styles.balanceLine} ${styles.toneSettled}`}>Settled</span>}
        >
          <For each={person.balances}>
            {(bal) => (
              <span
                class={styles.balanceLine}
                classList={{
                  [styles.toneOwed]: bal.open > 0,
                  [styles.toneOwe]: bal.open < 0,
                }}
              >
                {formatPersonBalancePhrase(
                  person.name,
                  bal.open,
                  formatCurrency(Math.abs(bal.open), bal.currency)
                )}
              </span>
            )}
          </For>
        </Show>
      </div>
    </a>
  )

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
          <Show when={route().view !== 'list'}>
            <a
              href="#people"
              class={styles.backBtn}
              data-test-id="people-back-btn"
              onClick={(e) => {
                e.preventDefault()
                navigateTo('#people')
              }}
            >
              Back to people
            </a>
          </Show>
          <Show when={route().view === 'list'}>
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
        {/* ── LIST VIEW (#people) ── */}
        <Show when={route().view === 'list'}>
          <div class={shell.pageGrid}>
            <Show when={unnamedCount() > 0}>
              <section
                class={`${styles.unnamedBanner} ${shell.c12}`}
                data-test-id="people-unnamed-banner"
              >
                <div class={styles.unnamedBannerCopy}>
                  <span class={styles.unnamedBannerTitle}>Not named yet ({unnamedCount()})</span>
                  <span class={styles.unnamedBannerSub}>
                    {unnamedCount() === 1
                      ? '1 loan row has no person name yet.'
                      : `${unnamedCount()} loan rows have no person name yet.`}
                  </span>
                </div>
                <a
                  href="#people/unnamed"
                  class={shell.btnPrimary}
                  data-test-id="open-unnamed-btn"
                  onClick={(e) => {
                    e.preventDefault()
                    navigateTo('#people/unnamed')
                  }}
                >
                  Name them
                </a>
              </section>
            </Show>

            <Show
              when={
                openPeople().length > 0 ||
                settledPeople().length > 0 ||
                unlinkedHousehold().length > 0 ||
                unnamedCount() > 0
              }
              fallback={
                <section
                  class={`${shell.card} ${shell.c12} ${shell.emptyCard}`}
                  data-test-id="people-empty"
                >
                  <h2 class={shell.emptyTitle}>No people tracked yet</h2>
                  <p class={shell.emptyCopy}>
                    Keep track of money you lent, borrowed, or repaid per person, without distorting
                    your spending totals or budgets.
                  </p>
                  <div class={styles.actionRow}>
                    <Writable>
                      <button
                        type="button"
                        class={shell.btnPrimary}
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
              }
            >
              <Show when={openPeople().length > 0}>
                <section
                  class={`${shell.card} ${shell.c12}`}
                  aria-label="Open balances"
                  data-test-id="people-open-list"
                >
                  <div class={shell.cardHead}>
                    <h2 class={shell.cardTitle}>Open</h2>
                    <span class={shell.kpiSub}>
                      {openPeople().length} {openPeople().length === 1 ? 'person' : 'people'} with
                      an open balance
                    </span>
                  </div>
                  <div class={styles.peopleList}>
                    <For each={openPeople()}>{(p) => renderPersonRow(p)}</For>
                  </div>
                </section>
              </Show>

              <Show when={unlinkedHousehold().length > 0}>
                <section
                  class={`${shell.card} ${shell.c12}`}
                  aria-label="Household profiles"
                  data-test-id="people-household-list"
                >
                  <div class={shell.cardHead}>
                    <h2 class={shell.cardTitle}>Household transfers</h2>
                    <a href="#settings" class={shell.inlineLink}>
                      Manage in Settings
                    </a>
                  </div>
                  <p class={shell.cardDesc}>
                    Cross-profile transfers with other profiles in your household. Link one to a
                    person to combine them with one-sided loan rows.
                  </p>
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
                    onClick={() => setSettledOpen(!isSettledExpanded())}
                  >
                    <span>Settled ({settledPeople().length})</span>
                    <span>{isSettledExpanded() ? 'Hide' : 'Show'}</span>
                  </button>
                  <Show when={isSettledExpanded()}>
                    <div class={styles.peopleList} data-test-id="people-settled-list">
                      <For each={settledPeople()}>{(p) => renderPersonRow(p)}</For>
                    </div>
                  </Show>
                </section>
              </Show>
            </Show>
          </div>
        </Show>

        {/* ── UNNAMED VIEW (#people/unnamed) ── */}
        <Show when={route().view === 'unnamed'}>
          <div class={shell.pageGrid}>
            <section class={`${shell.card} ${shell.c12}`} data-test-id="unnamed-rows-card">
              <div class={shell.cardHead}>
                <h2 class={shell.cardTitle}>Not named yet</h2>
                <span class={shell.kpiSub}>
                  {unnamedData()?.count ?? 0} {(unnamedData()?.count ?? 0) === 1 ? 'row' : 'rows'}
                </span>
              </div>
              <p class={shell.cardDesc}>
                Loan rows without a person name. Choose who each row belongs to so it moves into
                their balance.
              </p>

              <Show
                when={(unnamedData()?.rows.length ?? 0) > 0}
                fallback={
                  <div class={shell.emptyCard} data-test-id="unnamed-empty">
                    <h3 class={shell.emptyTitle}>Every loan row is named</h3>
                    <p class={shell.emptyCopy}>There are no unnamed loan rows right now.</p>
                    <a
                      href="#people"
                      class={shell.btnSecondary}
                      onClick={(e) => {
                        e.preventDefault()
                        navigateTo('#people')
                      }}
                    >
                      Back to Who owes whom
                    </a>
                  </div>
                }
              >
                <Writable>
                  <div class={styles.bulkStrip} data-test-id="unnamed-bulk-bar">
                    <label style={{ display: 'inline-flex', 'align-items': 'center', gap: '8px' }}>
                      <input
                        type="checkbox"
                        class={styles.rowCheck}
                        checked={
                          (unnamedData()?.rows.length ?? 0) > 0 &&
                          selectedUnnamedIds().length === (unnamedData()?.rows.length ?? 0)
                        }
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
                      data-test-id="unnamed-bulk-name-btn"
                      disabled={selectedUnnamedIds().length === 0}
                      onClick={() => {
                        openNameModal(selectedUnnamedIds())
                      }}
                    >
                      Name selected
                    </button>
                  </div>
                </Writable>

                <div class={styles.ledgerList}>
                  <For each={unnamedData()?.rows ?? []}>
                    {(row) => (
                      <div class={styles.unnamedRow} data-test-id="unnamed-row">
                        <div class={styles.unnamedLeft}>
                          <Writable>
                            <input
                              type="checkbox"
                              class={styles.rowCheck}
                              aria-label={`Select ${row.description || 'loan row'}`}
                              checked={selectedUnnamedIds().includes(row.id)}
                              onChange={() => {
                                toggleUnnamedRow(row.id)
                              }}
                            />
                          </Writable>
                          <div class={styles.ledgerInfo}>
                            <div class={styles.ledgerTitleLine}>
                              <span class={styles.ledgerDesc}>
                                {row.description || row.category_name || 'Loan row'}
                              </span>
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
                            <button
                              type="button"
                              class={shell.btnSecondary}
                              data-test-id="unnamed-name-row-btn"
                              onClick={() => {
                                openNameModal([row.id])
                              }}
                            >
                              Name the person
                            </button>
                          </Writable>
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </section>
          </div>
        </Show>

        {/* ── DETAIL VIEW (#people/:id) ── */}
        <Show when={route().view === 'detail' && detail()}>
          {(d) => (
            <div class={shell.pageGrid}>
              <section
                class={`${shell.card} ${shell.c12} ${styles.detailHero}`}
                data-test-id="person-detail-header"
              >
                <div class={styles.detailTop}>
                  <div class={styles.detailNameWrap}>
                    <div class={styles.personNameLine}>
                      <h2 class={styles.detailName} data-test-id="person-detail-name">
                        {d().person.name}
                      </h2>
                      <Show when={d().person.linked_profile_name}>
                        {(linked) => <span class={styles.badge}>Household: {linked()}</span>}
                      </Show>
                    </div>
                    <Show when={d().person.note}>
                      {(note) => <p class={styles.detailNote}>{note()}</p>}
                    </Show>
                  </div>

                  <Writable>
                    <div class={styles.actionRow}>
                      <button
                        type="button"
                        class={shell.btnSecondary}
                        data-test-id="edit-person-btn"
                        onClick={() => {
                          openEditPersonModal(d().person)
                        }}
                      >
                        Edit
                      </button>
                      <Show when={otherPeopleForMerge().length > 0}>
                        <button
                          type="button"
                          class={shell.btnSecondary}
                          data-test-id="merge-person-btn"
                          onClick={openMergeModal}
                        >
                          Merge into...
                        </button>
                      </Show>
                      <button
                        type="button"
                        class={styles.btnDangerGhost}
                        data-test-id="delete-person-btn"
                        onClick={() => void handleDeletePerson(d().person)}
                      >
                        Delete
                      </button>
                    </div>
                  </Writable>
                </div>

                <div class={styles.detailBalances} data-test-id="person-detail-balance">
                  <Show
                    when={d().balances.length > 0}
                    fallback={
                      <span class={`${styles.detailBalanceLine} ${styles.toneSettled}`}>
                        Settled with {d().person.name}
                      </span>
                    }
                  >
                    <For each={d().balances}>
                      {(bal) => (
                        <div class={styles.balanceRow}>
                          <span
                            class={styles.detailBalanceLine}
                            classList={{
                              [styles.toneOwed]: bal.open > 0,
                              [styles.toneOwe]: bal.open < 0,
                            }}
                          >
                            {formatPersonBalancePhrase(
                              d().person.name,
                              bal.open,
                              formatCurrency(Math.abs(bal.open), bal.currency)
                            )}
                          </span>
                          <Show when={bal.open >= 0.005}>
                            <Writable>
                              <button
                                type="button"
                                class={shell.btnSecondary}
                                data-test-id="forgive-open-btn"
                                data-currency={bal.currency}
                                aria-label={`Forgive the rest of ${formatCurrency(bal.open, bal.currency)}`}
                                aria-expanded={forgiveCurrency() === bal.currency}
                                onClick={() => {
                                  openForgive(bal.currency)
                                }}
                              >
                                Forgive the rest
                              </button>
                            </Writable>
                          </Show>
                        </div>
                      )}
                    </For>
                  </Show>
                </div>

                <Show when={forgiveTarget()}>
                  {(bal) => (
                    <Writable>
                      <form
                        class={styles.forgivePanel}
                        data-test-id="forgive-form"
                        onSubmit={(e) => void handleForgive(e)}
                      >
                        <p class={styles.forgiveCopy}>
                          {d().person.name} owes you {formatCurrency(bal().open, bal().currency)}.
                          Forgiving it turns it into spending in the category you pick, dated today.
                          Remove it later to open the loan again.
                        </p>
                        <Show when={forgiveError()}>
                          {(message) => (
                            <div
                              class={styles.formError}
                              role="alert"
                              data-test-id="forgive-form-error"
                            >
                              {message()}
                            </div>
                          )}
                        </Show>
                        <Show
                          when={spendingCategories().length > 0}
                          fallback={
                            <p class={styles.formHint} data-test-id="forgive-no-categories">
                              Add a spending category first, then come back to forgive this.{' '}
                              <a href="#categories" class={shell.inlineLink}>
                                Open Categories
                              </a>
                            </p>
                          }
                        >
                          <div class={styles.formGroup}>
                            <label class={styles.formLabel} for="forgive-category-field">
                              Spending category
                            </label>
                            <select
                              id="forgive-category-field"
                              class={shell.ctrlSelect}
                              data-test-id="forgive-category-select"
                              value={forgiveCategoryId()}
                              onChange={(e) => {
                                setForgiveCategoryId(e.currentTarget.value)
                              }}
                            >
                              <option value="">Choose a category</option>
                              <For each={spendingCategories()}>
                                {(cat) => (
                                  <option
                                    value={String(cat.id)}
                                    selected={String(cat.id) === forgiveCategoryId()}
                                  >
                                    {cat.name}
                                  </option>
                                )}
                              </For>
                            </select>
                          </div>
                        </Show>
                        <div class={styles.actionRow}>
                          <button
                            type="submit"
                            class={shell.btnPrimary}
                            data-test-id="forgive-confirm-btn"
                            disabled={savingForgive() || spendingCategories().length === 0}
                          >
                            {savingForgive()
                              ? 'Forgiving...'
                              : `Forgive ${formatCurrency(bal().open, bal().currency)}`}
                          </button>
                          <button
                            type="button"
                            class={shell.btnSecondary}
                            data-test-id="forgive-cancel-btn"
                            onClick={() => setForgiveCurrency(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    </Writable>
                  )}
                </Show>

                <Writable>
                  <div class={styles.actionRow}>
                    <button
                      type="button"
                      class={shell.btnPrimary}
                      data-test-id="record-loan-btn"
                      disabled={accounts().length === 0}
                      onClick={() => {
                        openRecordModal('loan')
                      }}
                    >
                      Record money lent or borrowed
                    </button>
                    <button
                      type="button"
                      class={shell.btnSecondary}
                      data-test-id="record-repayment-btn"
                      disabled={accounts().length === 0}
                      onClick={() => {
                        openRecordModal('repayment')
                      }}
                    >
                      Record a repayment
                    </button>
                  </div>
                </Writable>
              </section>

              <section
                class={`${shell.card} ${shell.c12}`}
                aria-label="Chronological loan rows"
                data-test-id="person-ledger"
              >
                <div class={shell.cardHead}>
                  <h3 class={shell.cardTitle}>History</h3>
                  <span class={shell.kpiSub}>
                    {d().rows.length} {d().rows.length === 1 ? 'row' : 'rows'} in date order
                  </span>
                </div>

                <Show
                  when={d().rows.length > 0}
                  fallback={
                    <div class={shell.emptyCard} data-test-id="person-ledger-empty">
                      <h3 class={shell.emptyTitle}>No rows yet</h3>
                      <p class={shell.emptyCopy}>
                        Record money lent, borrowed, or repaid with {d().person.name}, or mark
                        existing rows as loans on Transactions.
                      </p>
                    </div>
                  }
                >
                  <div class={styles.ledgerList}>
                    <For each={d().rows}>
                      {(row) => (
                        <div class={styles.ledgerRow} data-test-id="person-ledger-row">
                          <div class={styles.ledgerRowTop}>
                            <div class={styles.ledgerInfo}>
                              <div class={styles.ledgerTitleLine}>
                                <span class={styles.ledgerDesc}>
                                  {row.description || row.category_name || 'Loan row'}
                                </span>
                                <Show when={row.source === 'household_transfer'}>
                                  <span class={styles.badge}>Household transfer</span>
                                </Show>
                                <Show when={row.source === 'forgiven'}>
                                  <span class={styles.badge} data-test-id="ledger-forgiven-badge">
                                    Forgiven
                                  </span>
                                </Show>
                                <Show when={row.source === 'loan' && row.loan_role}>
                                  {(role) => (
                                    <span class={styles.badge}>{ROLE_LABELS[role()]}</span>
                                  )}
                                </Show>
                              </div>
                              <div class={styles.ledgerMeta}>
                                {formatDate(row.date)}
                                <Show when={row.category_name}>{(cat) => <> · {cat()}</>}</Show>
                                <Show when={row.account_name}>{(acc) => <> · {acc()}</>}</Show>
                              </div>
                            </div>

                            <div class={styles.ledgerNumbers}>
                              <Show
                                when={row.source === 'forgiven'}
                                fallback={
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
                                }
                              >
                                {/* Spending, not money that moved: no sign and no owed colour. */}
                                <span class={styles.ledgerAmount}>
                                  {formatCurrency(Math.abs(row.amount), row.currency)}
                                </span>
                              </Show>
                              <span
                                class={styles.ledgerRunning}
                                data-test-id="ledger-running-balance"
                              >
                                {formatRunningAfter(d().person.name, row)}
                              </span>
                            </div>
                          </div>

                          <Show when={row.source === 'forgiven'}>
                            <Writable>
                              <div class={styles.ledgerActions}>
                                <button
                                  type="button"
                                  class={shell.btnSecondary}
                                  data-test-id="ledger-remove-forgiven-btn"
                                  aria-label={`Remove the forgiven row of ${formatCurrency(Math.abs(row.amount), row.currency)}`}
                                  onClick={() => void handleRemoveForgiven(row)}
                                >
                                  Remove
                                </button>
                              </div>
                            </Writable>
                          </Show>

                          <Show when={row.flag}>
                            {(flagText) => (
                              <div
                                class={styles.flagCallout}
                                role="note"
                                data-test-id="ledger-row-flag"
                              >
                                {flagText()}
                              </div>
                            )}
                          </Show>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>
              </section>
            </div>
          )}
        </Show>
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
                  <label class={styles.formLabel} for="person-linked-profile">
                    Link to household profile (optional)
                  </label>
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
                  <span class={styles.formHint}>
                    Linking combines cross-profile transfers with this profile into one balance.
                  </span>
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

      {/* ── NAME UNNAMED ROWS MODAL ── */}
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
                  Name the person
                </h2>
                <button
                  type="button"
                  class={shell.modalClose}
                  aria-label="Close"
                  onClick={() => setNameModalIds(null)}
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

              <form onSubmit={(e) => void handleConfirmNameRows(e)}>
                <Show when={nameFormError()}>
                  {(err) => (
                    <div class={styles.formError} role="alert">
                      {err()}
                    </div>
                  )}
                </Show>

                <p class={shell.cardDesc}>
                  Assign {ids().length} {ids().length === 1 ? 'loan row' : 'loan rows'} to a person.
                </p>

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
                        <option value={String(p.id)} selected={String(p.id) === nameTargetChoice()}>
                          {p.name}
                        </option>
                      )}
                    </For>
                    <option value="__new__">+ New person...</option>
                  </select>
                </div>

                <Show when={nameTargetChoice() === '__new__'}>
                  <div class={styles.formGroup}>
                    <label class={styles.formLabel} for="name-person-new-input">
                      New person name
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
                    {savingName() ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </Show>

      {/* ── RECORD LOAN / REPAYMENT MODAL ── */}
      <Show when={recordMode() && detail()}>
        {(d) => (
          <div
            class={shell.modalOverlay}
            onClick={(e) => {
              if (e.target === e.currentTarget) setRecordMode(null)
            }}
          >
            <div
              ref={(el) => {
                dialogFocus(el, { onEscape: () => setRecordMode(null) })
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
                    ? `Record a repayment with ${d().person.name}`
                    : `Record money with ${d().person.name}`}
                </h2>
                <button
                  type="button"
                  class={shell.modalClose}
                  aria-label="Close"
                  onClick={() => setRecordMode(null)}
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
                            ? `Repayment to ${d().person.name}`
                            : `Loan to ${d().person.name}`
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
                            ? `Repayment from ${d().person.name}`
                            : `Borrowed from ${d().person.name}`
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
                      type="number"
                      inputmode="decimal"
                      step="0.01"
                      min="0.01"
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
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    onClick={() => setRecordMode(null)}
                  >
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
      <Show when={mergeModalOpen() && detail()}>
        {(d) => (
          <div
            class={shell.modalOverlay}
            onClick={(e) => {
              if (e.target === e.currentTarget) setMergeModalOpen(false)
            }}
          >
            <div
              ref={(el) => {
                dialogFocus(el, { onEscape: () => setMergeModalOpen(false) })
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
                  Merge {d().person.name} into...
                </h2>
                <button
                  type="button"
                  class={shell.modalClose}
                  aria-label="Close"
                  onClick={() => setMergeModalOpen(false)}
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

              <form onSubmit={(e) => void handleConfirmMerge(e)}>
                <Show when={mergeError()}>
                  {(err) => (
                    <div class={styles.formError} role="alert">
                      {err()}
                    </div>
                  )}
                </Show>

                <p class={shell.cardDesc}>
                  All loan rows for {d().person.name} will move to the chosen person, and{' '}
                  {d().person.name} will be removed.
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
                    <For each={otherPeopleForMerge()}>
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
                    onClick={() => setMergeModalOpen(false)}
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
