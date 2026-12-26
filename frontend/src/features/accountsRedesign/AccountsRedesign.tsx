/**
 * Redesigned Accounts page (Pillar A of Wave-2 redesign).
 *
 * - Sticky top gradient header (useStickyHeader + stickyPeriodBar) with roving tabIndex type
 *   filter pills, desktop inline filter input / mobile 44px expandable search icon toggle, and
 *   headerAddsShown() fallback Add account button + usePageAdds('accounts', { account }).
 * - Unified 4-cell flat hairline KPI strip (Total balance, Cash & checking, Savings & invest,
 *   Credit & debt) staying a compact 2x2 grid on <= 768px so AccountCircles and first rows sit
 *   above the fold.
 * - Flat whole-unit AccountCircles (CORE_R = 68, zero glow/blur, cool non-amber palette).
 * - Grouped compact ~60px accounts directory (grouped by role or by profile when multiProfile()),
 *   with strictly one warm touch (data-warm-touch="true") on the highest-priority flagged/waiting
 *   account and click-to-inspect AccountDetailDrawer.
 * - Full WriteGate protection (no duplicate ViewOnlyBanner; App.tsx renders it above 'accounts').
 */
import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { isPropertyAccount } from '../../../../shared/accountKinds'
import { takesCreditLine } from '../../../../shared/accountSchema'
import { formatDate } from '../../../../shared/dateFormat'
import { isHousingLoanName } from '../../../../shared/netWorth'
import { Figure, FigureLine, readState } from '../../components/Figure'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import OrbitalDivider from '../../components/OrbitalDivider'
import PageTitle from '../../components/PageTitle'
import ToggleField from '../../components/ToggleField'
import { Writable } from '../../components/WriteGate'
import {
  ACCOUNT_TYPE_NAMES,
  accountTypeBadge,
  accountTypeIcon,
  knownAccountType,
  PLAIN_ACCOUNT,
} from '../../core/accountTypes'
import {
  apiDelete,
  apiGet,
  apiPut,
  errorStatus,
  formatCurrency,
  getLocalCurrency,
  showToast,
} from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { openScope, useAppState } from '../../core/appStore'
import { listWaiting } from '../../core/checkedPeriod'
import { asOneWrite, entityVersion } from '../../core/dataVersions'
import { moneyAccounts } from '../../core/moneyAccounts'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive } from '../../core/pageVisibility'
import { activeIsReadOnly } from '../../core/profileAccess'
import { sharedProfileList } from '../../core/profileList'
import { normalizedTransactionAmount } from '../../core/transactionAmount'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { localToday } from '../../utils/period'
import { createAccountForm, isPropertyForm } from '../accountForm'
import { BalanceCheckDialog, BalanceChecksList } from '../BalanceCheck'
import { LoanIcon } from '../loans/LoanIcon'
import { loansHash } from '../loans/loanRoute'
import { asksToAddHome, countLoansAfterHome, forgetHomeLoans } from '../netWorthHome'
import { PropertyValueDialog } from '../PropertyValue'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import AccountCircles, { wholeMoney } from './AccountCircles'
import AccountDetailDrawer, { transactionPresentationForAccount } from './AccountDetailDrawer'
import { ACCOUNTS } from './accounts.messages'
import styles from './AccountsRedesign.module.css'
import type { CheckedPeriodList } from '../../../../shared/checkedPeriod'
import type { NetWorthResponse } from '../../types/models'
import type { BalanceCheckItem } from '../BalanceCheck'
import type { AccountTransaction, RedesignedAccount } from './AccountDetailDrawer'

/** The (i) of a balance: a card's is what is owed on it, and a corrected one keeps the ledger. */
const CARD_BALANCE = 'Money you owe on the card is a balance below zero, like -350.'
const CORRECTION =
  'Correcting this adjusts the starting balance so your transaction history stays intact.'

type AccountFilter = 'all' | 'cash' | 'savings' | 'invest' | 'credit'

const ACCOUNT_FILTERS: readonly { id: AccountFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'cash', label: 'Cash & checking' },
  { id: 'savings', label: 'Savings' },
  { id: 'invest', label: 'Investments' },
  { id: 'credit', label: 'Credit' },
]

type AccountRoleGroup =
  'Cash & checking' | 'Savings & investments' | 'Credit' | 'Property' | 'Other'

const ROLE_GROUP_ORDER: readonly AccountRoleGroup[] = [
  'Cash & checking',
  'Savings & investments',
  'Credit',
  'Property',
  'Other',
]

function roleGroupOf(type: string): AccountRoleGroup {
  const known = knownAccountType(type)
  if (known === 'giro' || known === 'cash') return 'Cash & checking'
  if (known === 'savings' || known === 'ib') return 'Savings & investments'
  if (known === 'credit') return 'Credit'
  if (known === 'property') return 'Property'
  return 'Other'
}

/** A counted loan as the Accounts list shows it: what it owes, and its next payment. */
interface OwedLoan {
  id: number
  name: string
  owed: number
  nextPayment: number | null
  nextDate: string | null
}

function matchesAccountFilter(type: string, filter: AccountFilter): boolean {
  if (filter === 'all') return true
  const known = knownAccountType(type)
  if (filter === 'cash') return known === 'giro' || known === 'cash'
  if (filter === 'savings') return known === 'savings'
  if (filter === 'invest') return known === 'ib'
  return known === 'credit'
}

export default function AccountsRedesign() {
  const state = useAppState()
  let headerRef: HTMLElement | undefined
  let mobileSearchInputRef: HTMLInputElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const filterTabRefs: Partial<Record<AccountFilter, HTMLButtonElement>> = {}

  const [accounts, setAccounts] = createSignal<RedesignedAccount[]>([])
  const [transactions, setTransactions] = createSignal<AccountTransaction[]>([])
  const [profiles, setProfiles] = createSignal<Array<{ id: number; name: string }>>([])
  const [balanceChecks, setBalanceChecks] = createSignal<BalanceCheckItem[]>([])
  const [waiting, setWaiting] = createSignal<CheckedPeriodList | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<string | null>(null)
  /** Whether the accounts were read once: the strip's figures wait for that, a failure is a dash. */
  const [accountsRead, setAccountsRead] = createSignal(false)
  const figures = () => readState({ answered: accountsRead(), failed: loadError() !== null })

  const [filter, setFilter] = createSignal<AccountFilter>('all')
  const [searchQuery, setSearchQuery] = createSignal('')
  const [mobileSearchOpen, setMobileSearchOpen] = createSignal(false)
  const [hoveredAccountId, setHoveredAccountId] = createSignal<number | null>(null)
  const [drawerAccountId, setDrawerAccountId] = createSignal<number | null>(null)
  const [checking, setChecking] = createSignal<{
    id: number
    name: string
    opening?: boolean
  } | null>(null)
  const [modalMode, setModalMode] = createSignal<'add' | 'edit' | null>(null)
  const [editedId, setEditedId] = createSignal<number | null>(null)
  /** Net worth's parts and lines (/api/dashboard/net-worth): the loans each property carries. */
  const [worthRead, setWorthRead] = createSignal<{ for: string; read: NetWorthResponse } | null>(
    null
  )
  const worth = () => {
    const held = worthRead()
    return held && held.for === openScope() ? held.read : null
  }
  const [loanRows, setLoanRows] = createSignal<
    { id: number; monthly_payment?: number; next_payment_date?: string | null }[]
  >([])

  useSheetViewport(() => modalMode() !== null)

  let loadSeq = 0
  const loadAccounts = async () => {
    const seq = ++loadSeq
    setLoadError(null)
    try {
      const [accountsRes, txRes, profilesRes, checksRes, waitingRes, worthRes, loansRes] =
        await Promise.all([
          apiGet<RedesignedAccount[]>('/api/accounts'),
          apiGet<
            | AccountTransaction[]
            | { transactions?: AccountTransaction[]; rows?: AccountTransaction[] }
          >('/api/transactions?limit=500').catch(() => []),
          // Shared with App's household list, which follows the same changes (core/profileList.ts).
          sharedProfileList().catch((): Array<{ id: number; name: string }> => []),
          apiGet<{ checks: BalanceCheckItem[] }>('/api/balance-checks').catch(() => ({
            checks: [],
          })),
          listWaiting().catch((): CheckedPeriodList | null => null),
          // The parts alone: no timeline, no transaction read (parts=1).
          apiGet<NetWorthResponse>('/api/dashboard/net-worth?parts=1').catch(() => null),
          apiGet<{ id: number; monthly_payment?: number; next_payment_date?: string | null }[]>(
            '/api/loans'
          ).catch(() => []),
        ])
      if (seq !== loadSeq) return
      const txList = Array.isArray(txRes) ? txRes : (txRes?.transactions ?? txRes?.rows ?? [])
      setAccounts(Array.isArray(accountsRes) ? accountsRes : [])
      setAccountsRead(true)
      setTransactions(Array.isArray(txList) ? txList : [])
      setProfiles(Array.isArray(profilesRes) ? profilesRes : [])
      setBalanceChecks(Array.isArray(checksRes?.checks) ? checksRes.checks : [])
      setWaiting(waitingRes)
      // A read that failed keeps the last answer for these profiles; without one, the strip is
      // the one without net worth's parts, never a part read as €0.
      const scope = openScope()
      if (worthRes) setWorthRead({ for: scope, read: worthRes })
      else if (worthRead()?.for !== scope) setWorthRead(null)
      setLoanRows(Array.isArray(loansRes) ? loansRes : [])
    } catch (err) {
      if (seq !== loadSeq) return
      setLoadError(plainMessage(err, "Couldn't load your accounts. Try again."))
    } finally {
      if (seq === loadSeq) {
        setLoading(false)
        signalPageReady('accounts')
      }
    }
  }

  refetchOnActive(
    'accounts',
    () =>
      [
        state.profileVersion,
        entityVersion('accounts'),
        entityVersion('transactions'),
        entityVersion('profiles'),
        entityVersion('transfer-reviews'),
      ] as const,
    () => {
      void loadAccounts()
    }
  )

  // "Add your home's value" waits here for a property: saved, the loans it named are counted;
  // shut without one, they are forgotten.
  let homeWanted = false
  const closeModal = () => {
    if (homeWanted) {
      homeWanted = false
      forgetHomeLoans()
    }
    setModalMode(null)
  }

  // A new property's housing loans, ticked under its fields: saved, each ticked one is tied to it
  // and counted. Ticked from the start when the dialog came from "Add your home's value". Only the
  // open profile's: the property is added to it, and a loan's property is of the loan's profile.
  const [ticksByDefault, setTicksByDefault] = createSignal(false)
  const [toggledLoans, setToggledLoans] = createSignal<ReadonlySet<number>>(new Set())
  const homeLoans = createMemo(() =>
    (worth()?.loanLines ?? []).filter(
      (line) =>
        line.property_account_id === null &&
        isHousingLoanName(line.name) &&
        (line.profile_id ?? activeProfileId()) === activeProfileId()
    )
  )
  const loanTicked = (id: number) => ticksByDefault() !== toggledLoans().has(id)
  const toggleLoan = (id: number) => {
    const next = new Set(toggledLoans())
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setToggledLoans(next)
  }

  /** The property is saved: its ticked loans are tied to it and counted, then the rest named. */
  const tieHomeLoans = async (homeId: number | null, homeName: string, fromQuestion: boolean) => {
    const ticked = homeLoans().filter((loan) => loanTicked(loan.id))
    const failed: string[] = []
    // One write for the pages that show net worth, this one among them, however many loans.
    await asOneWrite(async () => {
      if (homeId !== null) {
        for (const loan of ticked) {
          try {
            await apiPut(`/api/loans/${loan.id}`, { property_account_id: homeId, in_net_worth: 1 })
          } catch {
            failed.push(loan.name)
          }
        }
      } else {
        failed.push(...ticked.map((loan) => loan.name))
      }
      // The loans "Add your home's value" named: counted once the home is in.
      if (fromQuestion) await countLoansAfterHome()
      else forgetHomeLoans()
    })
    if (failed.length > 0) {
      const names = failed.join(' and ')
      showToast(
        `${homeName} is saved, but ${names} could not be tied to it. Open the loan and choose ${homeName} under Property.`,
        'error'
      )
    }
  }

  const accountForm = createAccountForm({
    onSaved: () => {
      const property = isPropertyForm(accountForm.values) && modalMode() === 'add'
      if (property) {
        const fromQuestion = homeWanted
        homeWanted = false
        setModalMode(null)
        // The list here follows the loans' writes, as the other pages do.
        void tieHomeLoans(accountForm.createdId(), accountForm.values.name.trim(), fromQuestion)
      } else {
        closeModal()
      }
    },
  })

  const isCard = () => accountForm.values.type === 'credit'
  /** What the current balance's (i) says: a card's sign, and what a correction changes. */
  const balanceInfo = () =>
    [isCard() ? CARD_BALANCE : '', modalMode() === 'edit' ? CORRECTION : '']
      .filter(Boolean)
      .join(' ')

  /** `#accounts?add=property`: Add account opens on Property, worth on today. */
  const openFromHash = () => {
    if (!asksToAddHome(window.location.hash)) return
    history.replaceState(null, '', '#accounts')
    if (activeIsReadOnly()) return
    homeWanted = true
    setTicksByDefault(true)
    setToggledLoans(new Set<number>())
    accountForm.open(null, { type: 'property', starting_date: localToday() })
    setEditedId(null)
    setModalMode('add')
  }
  onMount(() => {
    openFromHash()
    window.addEventListener('hashchange', openFromHash)
  })
  onCleanup(() => {
    window.removeEventListener('hashchange', openFromHash)
  })

  const openAccountModal = (account: RedesignedAccount | null) => {
    if (activeIsReadOnly()) return
    accountForm.open(account)
    // Picked by hand, Property may be a car: its loans start unticked.
    setTicksByDefault(false)
    setToggledLoans(new Set<number>())
    setEditedId(account?.id ?? null)
    setModalMode(account ? 'edit' : 'add')
  }

  /**
   * What a property's switch takes along: the counted loans that name it ("Sample Home Loan with
   * it"). Undefined when it carries none.
   */
  const propertyTakesAlong = (): string | undefined => {
    const id = editedId()
    const names = (worth()?.loanLines ?? [])
      .filter((line) => line.property_account_id === id && line.answer === 1)
      .map((line) => line.name)
    if (names.length === 0) return undefined
    const list =
      names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
    return `${list} with it`
  }

  usePageAdds('accounts', {
    account: () => {
      openAccountModal(null)
    },
  })

  const handleDeleteAccount = async (account: RedesignedAccount) => {
    if (activeIsReadOnly()) return
    try {
      await apiDelete(`/api/accounts/${account.id}`)
      if (drawerAccountId() === account.id) setDrawerAccountId(null)
      showToast(`Deleted "${account.name}".`, 'success')
    } catch (err) {
      if (errorStatus(err) === 404) {
        if (drawerAccountId() === account.id) setDrawerAccountId(null)
        showToast(`"${account.name}" was already deleted.`, 'info')
        void loadAccounts()
        return
      }
      showToast(plainMessage(err, "Couldn't delete that account."), 'error')
    }
  }

  const waitingCountByAccount = createMemo(() => {
    const counts = new Map<number, number>()
    for (const item of waiting()?.items ?? []) {
      const seen = new Set<number>()
      for (const check of item.checks) {
        if (!seen.has(check.account_id)) {
          seen.add(check.account_id)
          counts.set(check.account_id, (counts.get(check.account_id) ?? 0) + 1)
        }
      }
    }
    return counts
  })

  const waitingAt = (id: number) => waitingCountByAccount().get(id) ?? 0

  // Map each account to its latest transaction once so row rendering stays O(1).
  const latestTxByAccount = createMemo(() => {
    const map = new Map<number, AccountTransaction>()
    const register = (accountId: number | null | undefined, tx: AccountTransaction) => {
      if (typeof accountId !== 'number') return
      const existing = map.get(accountId)
      if (
        !existing ||
        tx.date > existing.date ||
        (tx.date === existing.date && tx.id > existing.id)
      ) {
        map.set(accountId, tx)
      }
    }
    for (const tx of transactions()) {
      register(tx.account_id, tx)
      register(tx.transfer_account_id, tx)
    }
    return map
  })

  // The accounts money moves through, and the homes and cars beside them (migration 0075).
  const moneyList = createMemo(() => moneyAccounts(accounts()))
  const propertyList = createMemo(() => accounts().filter((a) => isPropertyAccount(a.type)))
  /** The counted loans, with what each owes today and its next payment. */
  const owedLoans = createMemo<OwedLoan[]>(() => {
    const plans = new Map(loanRows().map((loan) => [loan.id, loan]))
    return (worth()?.loanLines ?? [])
      .filter((line) => line.status === 'counted' && line.owed > 0)
      .map((line) => ({
        id: line.id,
        name: line.name,
        owed: line.owed,
        nextPayment: plans.get(line.id)?.monthly_payment ?? null,
        nextDate: plans.get(line.id)?.next_payment_date ?? null,
      }))
  })
  /**
   * Someone with a property or a counted loan sees net worth first, then money, property and what
   * is owed. Everyone else keeps the page as it was.
   */
  const netWorthMode = createMemo(
    () => worth() !== null && (propertyList().length > 0 || owedLoans().length > 0)
  )

  // KPI computations (whole-unit summaries across all loaded accounts).
  const totalBalance = createMemo(() => moneyList().reduce((sum, a) => sum + a.balance, 0))

  const cashAccounts = createMemo(() =>
    accounts().filter((a) => {
      const known = knownAccountType(a.type)
      return known === 'giro' || known === 'cash'
    })
  )
  const cashTotal = createMemo(() => cashAccounts().reduce((sum, a) => sum + a.balance, 0))
  /** Money in accounts of a type this build does not know: with cash, so the four add up. */
  const otherMoney = createMemo(() =>
    moneyList()
      .filter((a) => knownAccountType(a.type) === null)
      .reduce((sum, a) => sum + a.balance, 0)
  )

  const savingsInvestAccounts = createMemo(() =>
    accounts().filter((a) => {
      const known = knownAccountType(a.type)
      return known === 'savings' || known === 'ib'
    })
  )
  const savingsInvestTotal = createMemo(() =>
    savingsInvestAccounts().reduce((sum, a) => sum + a.balance, 0)
  )

  const creditAccounts = createMemo(() =>
    accounts().filter((a) => knownAccountType(a.type) === 'credit')
  )
  const creditTotal = createMemo(() => creditAccounts().reduce((sum, a) => sum + a.balance, 0))
  /** What is owed: the cards, less what the counted loans still owe. */
  const owedTotal = createMemo(
    () => creditTotal() - owedLoans().reduce((sum, loan) => sum + loan.owed, 0)
  )
  const debtTotal = createMemo(() =>
    accounts()
      .filter((a) => knownAccountType(a.type) === 'credit' || a.balance < 0)
      .reduce((sum, a) => sum + a.balance, 0)
  )

  const creditUtilizationSub = createMemo(() => {
    const withLimit = creditAccounts().filter(
      (a) => typeof a.credit_limit === 'number' && a.credit_limit > 0
    )
    const totalLimit = withLimit.reduce((sum, a) => sum + (a.credit_limit ?? 0), 0)
    if (totalLimit > 0) {
      const owed = withLimit.reduce((sum, a) => sum + Math.max(0, -a.balance), 0)
      const pct = Math.round((owed / totalLimit) * 100)
      return `${pct}% of ${wholeMoney(totalLimit)} limit`
    }
    const count = creditAccounts().length
    if (count > 0) return `${count} ${count === 1 ? 'credit account' : 'credit accounts'}`
    return debtTotal() < 0 ? 'Overdrawn balance' : 'No credit debt'
  })

  // Strictly one warm touch across the page: single highest-priority active-profile account with
  // flagged balance checks or waiting import rows.
  const warmAccountId = createMemo<number | null>(() => {
    const activePid = activeProfileId()
    const candidates = accounts()
      .filter((a) => a.profile_id === activePid)
      .filter((a) => (a.flagged_anchors ?? 0) > 0 || waitingAt(a.id) > 0)
      .sort((a, b) => {
        const flagDiff = (b.flagged_anchors ?? 0) - (a.flagged_anchors ?? 0)
        if (flagDiff !== 0) return flagDiff
        const waitDiff = waitingAt(b.id) - waitingAt(a.id)
        if (waitDiff !== 0) return waitDiff
        const balDiff = Math.abs(b.balance) - Math.abs(a.balance)
        if (balDiff !== 0) return balDiff
        return a.id - b.id
      })
    return candidates[0]?.id ?? null
  })

  // Filtered accounts for directory listing.
  const filteredAccounts = createMemo(() => {
    const activeFilter = filter()
    const q = searchQuery().trim().toLowerCase()
    return accounts().filter((a) => {
      if (!matchesAccountFilter(a.type, activeFilter)) return false
      if (!q) return true
      const nameHit = a.name.toLowerCase().includes(q)
      const bankHit = (a.bank_name ?? '').toLowerCase().includes(q)
      const typeHit = accountTypeBadge(a.type).toLowerCase().includes(q)
      return nameHit || bankHit || typeHit
    })
  })

  const profileNameMap = createMemo(() => {
    const map = new Map<number, string>()
    for (const p of profiles()) map.set(p.id, p.name)
    return map
  })

  const multiProfile = createMemo(() => {
    const ids = new Set(accounts().map((a) => a.profile_id))
    return ids.size > 1
  })

  const directoryGroups = createMemo(() => {
    const list = filteredAccounts()
    if (multiProfile()) {
      const byProfile = new Map<number, RedesignedAccount[]>()
      for (const account of list) {
        const bucket = byProfile.get(account.profile_id) ?? []
        bucket.push(account)
        byProfile.set(account.profile_id, bucket)
      }
      const names = profileNameMap()
      return Array.from(byProfile.entries()).map(([pid, groupAccounts]) => ({
        key: `profile-${pid}`,
        title: names.get(pid) || `Profile ${pid}`,
        countLabel: `${groupAccounts.length} ${groupAccounts.length === 1 ? 'account' : 'accounts'}`,
        total: groupAccounts.reduce((sum, a) => sum + a.balance, 0),
        accounts: groupAccounts,
        loans: [] as OwedLoan[],
      }))
    }

    return ROLE_GROUP_ORDER.map((groupName) => {
      const groupAccounts = list.filter((a) => roleGroupOf(a.type) === groupName)
      return {
        key: `role-${groupName}`,
        title: groupName as string,
        countLabel: null as string | null,
        total: groupAccounts.reduce((sum, a) => sum + a.balance, 0),
        accounts: groupAccounts,
        loans: [] as OwedLoan[],
      }
    })
      .filter((g) => g.accounts.length > 0)
      .concat(
        // The counted loans, under all accounts: what each owes, and its next payment.
        filter() === 'all' && owedLoans().length > 0
          ? [
              {
                key: 'loans',
                title: 'Loans',
                countLabel: null,
                total: -owedLoans().reduce((sum, loan) => sum + loan.owed, 0),
                accounts: [] as RedesignedAccount[],
                loans: owedLoans(),
              },
            ]
          : []
      )
  })

  const selectedAccount = createMemo(() => {
    const id = drawerAccountId()
    if (id === null) return null
    return accounts().find((a) => a.id === id) ?? null
  })

  const handleFilterKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    let nextIndex = index
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % ACCOUNT_FILTERS.length
    else if (e.key === 'ArrowLeft') {
      nextIndex = (index - 1 + ACCOUNT_FILTERS.length) % ACCOUNT_FILTERS.length
    } else if (e.key === 'Home') nextIndex = 0
    else if (e.key === 'End') nextIndex = ACCOUNT_FILTERS.length - 1

    const next = ACCOUNT_FILTERS[nextIndex]!.id
    setFilter(next)
    filterTabRefs[next]?.focus()
  }

  const toggleMobileSearch = () => {
    const next = !mobileSearchOpen()
    setMobileSearchOpen(next)
    if (next) {
      queueMicrotask(() => {
        mobileSearchInputRef?.focus()
      })
    } else {
      setSearchQuery('')
    }
  }

  /** A loan's own page. */
  const loanHref = (loanId: number) =>
    loansHash({ view: 'loan', loanId, tab: 'compare', b: null, a: null })

  /** What a loan owes, with the minus the amounts carry: "−€170,010". */
  const owedWhole = (amount: number) => `\u2212${wholeMoney(amount)}`
  /** A payment's day: "1 Jan" this year, with its year in another ("1 Jan 2028"). */
  const nextDay = (day: string) =>
    // A date never breaks across lines: "1 Jan 2090" stays one piece when the line wraps.
    (day.slice(0, 4) === localToday().slice(0, 4)
      ? formatDate(day, 'dayMonth')
      : formatDate(day)
    ).replace(/ /g, '\u00a0')

  /** A property's line under its name: the day its value is from ("Value from 22 Dec"). */
  const valueFrom = (account: RedesignedAccount): string => {
    const day = account.anchor_date || account.starting_date?.slice(0, 10) || null
    if (!day) return accountTypeBadge(account.type)
    // C9: a home left out of net worth says so beside its value.
    const out = netWorthMode() && account.in_net_worth === 0 ? ' · not counted' : ''
    return `Value from ${nextDay(day)}${out}`
  }

  const latestActivityCue = (account: RedesignedAccount): string => {
    const tx = latestTxByAccount().get(account.id)
    if (!tx) return accountTypeBadge(account.type)
    const pres = transactionPresentationForAccount(tx, account.id)
    const amt = wholeMoney(normalizedTransactionAmount(tx))
    const desc = tx.description?.trim() || 'Entry'
    return `${desc} · ${pres.prefix}${amt} · ${formatDate(tx.date, 'dayMonth')}`
  }

  const renderTypeIcon = (type: string) => (
    <svg
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d={accountTypeIcon(type)} />
    </svg>
  )

  return (
    <div class={shell.page} data-test-id="page-accounts">
      <header
        ref={headerRef}
        class={`${shell.pageHeader} ${styles.accountsHeader}`}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="accounts-header"
        data-tour="accounts-header"
      >
        <div class={shell.titleWrap}>
          <PageTitle>Accounts</PageTitle>
        </div>

        <div class={`${shell.tabPillsWrap} ${styles.accountsTabWrap}`}>
          <div class={shell.tabPills} role="tablist" aria-label="Filter accounts by type">
            <For each={ACCOUNT_FILTERS}>
              {(item, index) => {
                const active = () => filter() === item.id
                return (
                  <button
                    ref={(el) => {
                      filterTabRefs[item.id] = el
                    }}
                    id={`accounts-tab-${item.id}`}
                    type="button"
                    role="tab"
                    class={shell.tabPill}
                    classList={{ [shell.tabPillActive]: active() }}
                    aria-selected={active()}
                    aria-controls="accounts-directory-panel"
                    tabIndex={active() ? 0 : -1}
                    data-test-id={`accounts-filter-${item.id}`}
                    onClick={() => setFilter(item.id)}
                    on:keydown={(e) => {
                      handleFilterKeyDown(e, index())
                    }}
                  >
                    {item.label}
                  </button>
                )
              }}
            </For>
          </div>
        </div>

        <div class={`${shell.headerRight} ${styles.accountsHeaderRight}`}>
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
                type="search"
                class={styles.searchInput}
                placeholder="Filter accounts..."
                aria-label="Filter accounts"
                data-test-id="accounts-search-input"
                value={searchQuery()}
                onInput={(e) => setSearchQuery(e.currentTarget.value)}
              />
              <Show when={searchQuery().length > 0}>
                <button
                  type="button"
                  class={styles.searchClearBtn}
                  aria-label="Clear account filter"
                  onClick={() => setSearchQuery('')}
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
            class={styles.mobileSearchToggle}
            classList={{
              [styles.mobileSearchToggleActive]: mobileSearchOpen() || searchQuery().length > 0,
            }}
            aria-label={mobileSearchOpen() ? 'Close account filter' : 'Filter accounts'}
            aria-expanded={mobileSearchOpen()}
            data-test-id="accounts-search-toggle"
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

          <Writable>
            <Show when={headerAddsShown()}>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="add-account-btn"
                data-tour="accounts-add"
                onClick={() => {
                  openAccountModal(null)
                }}
              >
                Add account
              </button>
            </Show>
          </Writable>
          <GlobalHeaderActions page="accounts" />
        </div>

        <Show when={mobileSearchOpen() || searchQuery().length > 0}>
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
                type="search"
                class={styles.searchInput}
                placeholder="Filter accounts..."
                aria-label="Filter accounts"
                data-test-id="accounts-mobile-search-input"
                value={searchQuery()}
                onInput={(e) => setSearchQuery(e.currentTarget.value)}
              />
              <Show when={searchQuery().length > 0}>
                <button
                  type="button"
                  class={styles.searchClearBtn}
                  aria-label="Clear account filter"
                  onClick={() => setSearchQuery('')}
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

      <Show when={loadError()}>
        {(message) => (
          <div class={styles.errorBanner} role="alert" data-test-id="accounts-load-error">
            <span>{message()}</span>
            <button
              type="button"
              class={shell.btnSecondary}
              data-test-id="accounts-retry-btn"
              onClick={() => {
                void loadAccounts()
              }}
            >
              Retry
            </button>
          </div>
        )}
      </Show>

      <BalanceChecksList
        checks={balanceChecks()}
        onOpen={(check) => {
          setChecking({ id: check.account_id, name: check.account_name })
        }}
      />

      <div
        id="accounts-directory-panel"
        role="tabpanel"
        aria-labelledby={`accounts-tab-${filter()}`}
      >
        <div class={shell.pageGrid}>
          <Show
            when={netWorthMode()}
            fallback={
              <>
                {/* Unified 4-cell flat hairline KPI strip */}
                <section
                  class={`${shell.kpiStrip} ${shell.cols4} ${shell.c12} ${styles.accountsKpiStrip}`}
                  aria-label="Account summary"
                  aria-busy={figures() === 'waiting' ? 'true' : undefined}
                  data-test-id="accounts-summary"
                  data-tour="accounts-summary"
                >
                  <div
                    class={`${shell.kpiCell} ${styles.accountsKpiCell}`}
                    data-test-id="summary-total-balance"
                  >
                    <span class={shell.kpiLabel}>Total balance</span>
                    <span
                      class={`${shell.kpiValue} ${styles.accountsKpiValue}`}
                      data-test-id="summary-balance-value"
                    >
                      <Figure state={figures()}>{wholeMoney(totalBalance())}</Figure>
                    </span>
                    <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                      <FigureLine state={figures()}>
                        {moneyList().length}{' '}
                        {moneyList().length === 1 ? 'active account' : 'active accounts'}
                      </FigureLine>
                    </span>
                  </div>

                  <div
                    class={`${shell.kpiCell} ${styles.accountsKpiCell}`}
                    data-test-id="summary-cash"
                  >
                    <span class={shell.kpiLabel}>Cash & checking</span>
                    <span class={`${shell.kpiValue} ${styles.accountsKpiValue}`}>
                      <Figure state={figures()}>{wholeMoney(cashTotal())}</Figure>
                    </span>
                    <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                      <FigureLine state={figures()}>
                        {cashAccounts().length}{' '}
                        {cashAccounts().length === 1 ? 'liquid account' : 'liquid accounts'}
                      </FigureLine>
                    </span>
                  </div>

                  <div
                    class={`${shell.kpiCell} ${styles.accountsKpiCell}`}
                    data-test-id="summary-savings-invest"
                  >
                    <span class={shell.kpiLabel}>Savings & invest</span>
                    <span class={`${shell.kpiValue} ${styles.accountsKpiValue}`}>
                      <Figure state={figures()}>{wholeMoney(savingsInvestTotal())}</Figure>
                    </span>
                    <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                      <FigureLine state={figures()}>
                        {savingsInvestAccounts().length}{' '}
                        {savingsInvestAccounts().length === 1
                          ? 'long-term account'
                          : 'long-term accounts'}
                      </FigureLine>
                    </span>
                  </div>

                  <div
                    class={`${shell.kpiCell} ${styles.accountsKpiCell}`}
                    data-test-id="summary-credit-debt"
                  >
                    <span class={shell.kpiLabel}>Credit & debt</span>
                    <span
                      class={`${shell.kpiValue} ${styles.accountsKpiValue}`}
                      classList={{ [shell.kpiExpense]: debtTotal() < 0 }}
                    >
                      <Figure state={figures()}>{wholeMoney(debtTotal())}</Figure>
                    </span>
                    <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                      <FigureLine state={figures()}>{creditUtilizationSub()}</FigureLine>
                    </span>
                  </div>
                </section>
              </>
            }
          >
            {/* Net worth first, then the four parts it is made of: they add up to it. */}
            <section
              class={`${shell.kpiStrip} ${shell.c12} ${styles.accountsKpiStrip} ${styles.worthStrip}`}
              aria-label="Account summary"
              aria-busy={figures() === 'waiting' ? 'true' : undefined}
              data-test-id="accounts-summary"
              data-tour="accounts-summary"
            >
              <div
                class={`${shell.kpiCell} ${styles.accountsKpiCell} ${styles.worthCell} ${styles.worthFirst}`}
                data-test-id="summary-net-worth"
              >
                <span class={shell.kpiLabel}>Net worth</span>
                <span class={`${shell.kpiValue} ${styles.accountsKpiValue}`}>
                  <Figure state={figures()}>
                    {wholeMoney(worth()?.totalNetWorth ?? totalBalance())}
                  </Figure>
                </span>
              </div>
              <div
                class={`${shell.kpiCell} ${styles.accountsKpiCell} ${styles.worthCell}`}
                data-test-id="summary-cash"
              >
                <span class={shell.kpiLabel}>Cash & checking</span>
                <span class={`${shell.kpiValue} ${styles.accountsKpiValue}`}>
                  <Figure state={figures()}>{wholeMoney(cashTotal() + otherMoney())}</Figure>
                </span>
              </div>
              <div
                class={`${shell.kpiCell} ${styles.accountsKpiCell} ${styles.worthCell}`}
                data-test-id="summary-savings-invest"
              >
                <span class={shell.kpiLabel}>Savings & invest</span>
                <span class={`${shell.kpiValue} ${styles.accountsKpiValue}`}>
                  <Figure state={figures()}>{wholeMoney(savingsInvestTotal())}</Figure>
                </span>
              </div>
              <div
                class={`${shell.kpiCell} ${styles.accountsKpiCell} ${styles.worthCell}`}
                data-test-id="summary-property"
              >
                <span class={shell.kpiLabel}>Property</span>
                <span class={`${shell.kpiValue} ${styles.accountsKpiValue}`}>
                  <Figure state={figures()}>{wholeMoney(worth()?.property ?? 0)}</Figure>
                </span>
              </div>
              <div
                class={`${shell.kpiCell} ${styles.accountsKpiCell} ${styles.worthCell}`}
                data-test-id="summary-owed"
              >
                <span class={shell.kpiLabel}>Owed</span>
                <span
                  class={`${shell.kpiValue} ${styles.accountsKpiValue}`}
                  classList={{ [shell.kpiExpense]: owedTotal() < 0 }}
                >
                  <Figure state={figures()}>
                    {owedTotal() < 0 ? owedWhole(-owedTotal()) : wholeMoney(owedTotal())}
                  </Figure>
                </span>
              </div>
            </section>
          </Show>

          <Show
            when={!loading() || accounts().length > 0}
            fallback={
              <div
                class={`${shell.card} ${shell.c12}`}
                data-test-id="loading-state"
                aria-busy="true"
              >
                <div class={styles.loadingBlock} />
              </div>
            }
          >
            <Show
              when={accounts().length > 0}
              fallback={
                <Show when={accountsRead()}>
                  <section
                    class={`${shell.card} ${shell.c12} ${shell.emptyCard}`}
                    data-test-id="accounts-empty"
                    data-tour="accounts-list"
                    data-tour-empty="true"
                  >
                    <h2 class={shell.emptyTitle}>No accounts yet</h2>
                    <p class={shell.emptyCopy}>
                      Add your first checking, savings, investment, cash, or credit account to map
                      your balances and track history.
                    </p>
                    <Writable>
                      <button
                        type="button"
                        class={shell.btnPrimary}
                        onClick={() => {
                          openAccountModal(null)
                        }}
                      >
                        Add account
                      </button>
                    </Writable>
                  </section>
                </Show>
              }
            >
              {/* Flat Whole-Unit Account Circles (c5) */}
              <OrbitalDivider
                label={ACCOUNTS.balances}
                class={shell.c12}
                testId="accounts-divider-balances"
              />
              <section class={`${shell.card} ${shell.c5}`} data-test-id="accounts-circles-card">
                <div class={shell.cardHead}>
                  <InfoTipRow>
                    <h2 class={shell.cardTitle}>Account circles</h2>
                    <InfoTip
                      text={
                        propertyList().length > 0 || netWorthMode()
                          ? 'Your money sits at the center. Each account is a circle sized by its balance.'
                          : 'Net worth sits at the center. Each account is a circle sized by its balance.'
                      }
                      label="About Account circles"
                      testId="accounts-circles-info"
                      overhang
                    />
                  </InfoTipRow>
                </div>
                <AccountCircles
                  accounts={moneyList()}
                  centerLabel={propertyList().length > 0 || netWorthMode() ? 'money' : 'net worth'}
                  hoveredId={hoveredAccountId()}
                  onHoverChange={setHoveredAccountId}
                  onSelect={(id) => setDrawerAccountId(id)}
                />
              </section>

              {/* Grouped Compact Accounts Directory (c7) */}
              <section
                class={`${shell.card} ${shell.c7}`}
                data-test-id="accounts-grid"
                data-tour="accounts-list"
              >
                <div class={shell.cardHead}>
                  <h2 class={shell.cardTitle}>Your accounts</h2>
                </div>

                <Show
                  when={directoryGroups().length > 0}
                  fallback={
                    <div class={styles.emptyFilterState} data-test-id="accounts-filter-empty">
                      <p class={styles.emptyFilterCopy}>No accounts match the current filter.</p>
                      <button
                        type="button"
                        class={shell.btnSecondary}
                        onClick={() => {
                          setFilter('all')
                          setSearchQuery('')
                        }}
                      >
                        Reset filter
                      </button>
                    </div>
                  }
                >
                  <For each={directoryGroups()}>
                    {(group) => (
                      <div class={styles.groupSection} data-test-id="accounts-group">
                        <div class={styles.groupHead}>
                          <span class={styles.groupHeadTitle}>
                            <span>{group.title}</span>
                            <Show when={group.countLabel}>
                              {(count) => <span class={styles.groupHeadCount}>{count()}</span>}
                            </Show>
                          </span>
                          <span class={styles.groupHeadTotal}>
                            {group.key === 'loans'
                              ? owedWhole(-group.total)
                              : wholeMoney(group.total)}
                          </span>
                        </div>

                        <For each={group.accounts}>
                          {(account) => {
                            const isActiveProfile = () => account.profile_id === activeProfileId()
                            const flagged = () =>
                              isActiveProfile() ? (account.flagged_anchors ?? 0) : 0
                            const waitCount = () => (isActiveProfile() ? waitingAt(account.id) : 0)
                            const hasCheckAlert = () => flagged() > 0 || waitCount() > 0
                            const isWarm = () => warmAccountId() === account.id && hasCheckAlert()

                            return (
                              <div
                                class={styles.accountRow}
                                classList={{
                                  [styles.accountRowActive]: hoveredAccountId() === account.id,
                                }}
                                data-test-id="account-card"
                                onMouseEnter={() => setHoveredAccountId(account.id)}
                                onMouseLeave={() => setHoveredAccountId(null)}
                                onClick={() => setDrawerAccountId(account.id)}
                              >
                                <span class={styles.acctIconTile} data-test-id="account-icon">
                                  {renderTypeIcon(account.type)}
                                </span>

                                <div class={styles.acctCopy}>
                                  <div class={styles.acctTop}>
                                    <button
                                      type="button"
                                      class={styles.acctOpenBtn}
                                      data-test-id="account-name"
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        setDrawerAccountId(account.id)
                                      }}
                                    >
                                      {account.name}
                                    </button>
                                    <Show when={account.bank_name}>
                                      <span class={styles.acctBank} data-test-id="account-bank">
                                        {account.bank_name}
                                      </span>
                                    </Show>
                                    <Show when={hasCheckAlert()}>
                                      <span
                                        class={styles.acctCheckWrap}
                                        data-test-id="account-balance-check"
                                      >
                                        <button
                                          type="button"
                                          class={styles.acctCheckBtn}
                                          classList={{
                                            [styles.acctCheckWarm]: isWarm(),
                                            [styles.acctCheckMuted]: !isWarm(),
                                          }}
                                          aria-label={`Balance check for ${account.name}`}
                                          data-test-id="account-balance-check-open"
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            setChecking({ id: account.id, name: account.name })
                                          }}
                                        >
                                          <Show when={isWarm()}>
                                            <span
                                              class={shell.warmDot}
                                              data-warm-touch="true"
                                              aria-hidden="true"
                                            />
                                          </Show>
                                          <Show when={flagged() > 0}>
                                            <span data-test-id="account-balance-check-flag">
                                              {flagged() === 1
                                                ? '1 check to look at'
                                                : `${flagged()} checks to look at`}
                                            </span>
                                          </Show>
                                          <Show when={flagged() > 0 && waitCount() > 0}>
                                            <span aria-hidden="true">·</span>
                                          </Show>
                                          <Show when={waitCount() > 0}>
                                            <span data-test-id="account-balance-check-waiting">
                                              {waitCount() === 1
                                                ? '1 row waiting at a check'
                                                : `${waitCount()} rows waiting at a check`}
                                            </span>
                                          </Show>
                                        </button>
                                      </span>
                                    </Show>
                                  </div>
                                  <span
                                    class={styles.acctLast}
                                    classList={{
                                      [styles.acctLastWrap]: isPropertyAccount(account.type),
                                    }}
                                    data-test-id="account-last-entry"
                                  >
                                    {isPropertyAccount(account.type)
                                      ? valueFrom(account)
                                      : latestActivityCue(account)}
                                  </span>
                                </div>

                                <div class={styles.acctRight}>
                                  <span
                                    class={styles.acctBal}
                                    classList={{ [styles.toneExpense]: account.balance < 0 }}
                                    data-test-id="account-balance"
                                  >
                                    {wholeMoney(account.balance)}
                                  </span>
                                  <Show
                                    when={
                                      account.anchor_date &&
                                      account.anchor_source !== 'migrated' &&
                                      !isPropertyAccount(account.type)
                                    }
                                  >
                                    <span class={styles.acctMeta}>
                                      Checked {formatDate(account.anchor_date, 'dayMonth')}
                                    </span>
                                  </Show>
                                </div>

                                <span class={styles.chev} aria-hidden="true">
                                  <svg
                                    viewBox="0 0 24 24"
                                    width="15"
                                    height="15"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="2"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                  >
                                    <path d="M9 6l6 6-6 6" />
                                  </svg>
                                </span>
                              </div>
                            )
                          }}
                        </For>

                        <For each={group.loans}>
                          {(loan) => (
                            <div
                              class={styles.accountRow}
                              data-test-id="accounts-loan-row"
                              // The row opens the loan as an account's row opens it; its name is
                              // the one control, as an account's is.
                              onClick={() => {
                                window.location.hash = loanHref(loan.id)
                              }}
                            >
                              <span class={styles.acctIconTile} aria-hidden="true">
                                <LoanIcon size={17} />
                              </span>
                              <div class={styles.acctCopy}>
                                <div class={styles.acctTop}>
                                  <a
                                    class={`${styles.acctOpenBtn} ${styles.acctLoanName}`}
                                    href={loanHref(loan.id)}
                                    data-test-id="accounts-loan-name"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                    }}
                                  >
                                    {loan.name}
                                  </a>
                                </div>
                                <Show when={loan.nextPayment !== null && loan.nextDate}>
                                  <span class={`${styles.acctLast} ${styles.acctLastWrap}`}>
                                    {`${formatCurrency(loan.nextPayment ?? 0, getLocalCurrency())} on ${nextDay(loan.nextDate ?? '')}`}
                                  </span>
                                </Show>
                              </div>
                              <div class={styles.acctRight}>
                                <span
                                  class={`${styles.acctBal} ${styles.toneExpense}`}
                                  data-test-id="accounts-loan-owed"
                                >
                                  {owedWhole(loan.owed)}
                                </span>
                              </div>
                              <span class={styles.chev} aria-hidden="true">
                                <svg
                                  viewBox="0 0 24 24"
                                  width="15"
                                  height="15"
                                  fill="none"
                                  stroke="currentColor"
                                  stroke-width="2"
                                  stroke-linecap="round"
                                  stroke-linejoin="round"
                                >
                                  <path d="M9 6l6 6-6 6" />
                                </svg>
                              </span>
                            </div>
                          )}
                        </For>
                      </div>
                    )}
                  </For>
                </Show>
              </section>
            </Show>
          </Show>
        </div>
      </div>

      {/* Account Detail Slide-Over / Bottom Sheet Drawer */}
      <Show when={selectedAccount()} keyed>
        {(account) => (
          <AccountDetailDrawer
            account={account}
            preloadedTransactions={transactions()}
            waiting={waiting()}
            onClose={() => setDrawerAccountId(null)}
            onEdit={(target) => {
              setDrawerAccountId(null)
              openAccountModal(target)
            }}
            onDelete={handleDeleteAccount}
            onOpenBalanceCheck={(target, options) => {
              setDrawerAccountId(null)
              setChecking({ id: target.id, name: target.name, opening: options?.opening === true })
            }}
            onWaitingActed={() => loadAccounts()}
          />
        )}
      </Show>

      {/* Balance Check Dialog */}
      <Show when={checking()} keyed>
        {(account) => {
          const type = () => accounts().find((a) => a.id === account.id)?.type
          return (
            <Show
              when={isPropertyAccount(type())}
              fallback={
                <BalanceCheckDialog
                  account={{ id: account.id, name: account.name, type: type() }}
                  opening={account.opening}
                  onClose={() => {
                    setChecking(null)
                  }}
                />
              }
            >
              {/* A home's or a car's worth: its own words, and never a drift to look at. */}
              <PropertyValueDialog
                account={{ id: account.id, name: account.name }}
                onClose={() => {
                  setChecking(null)
                  void loadAccounts()
                }}
              />
            </Show>
          )
        }}
      </Show>

      {/* Add / Edit Account Modal */}
      <Show when={modalMode() !== null}>
        <div
          data-test-id={modalMode() === 'edit' ? 'edit-account-modal' : 'add-account-modal'}
          class={shell.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal()
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: closeModal })
            }}
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-modal-heading"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={shell.modalHeader}>
              <h2 id="account-modal-heading" class={shell.modalTitle}>
                {modalMode() === 'edit' ? 'Edit Account' : 'Add Account'}
              </h2>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close account dialog"
                onClick={closeModal}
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

            <form class={shell.formGrid} {...accountForm.attrs}>
              <FormNotice form={accountForm} testId="account-form-notice" />

              <Field
                form={accountForm}
                name="name"
                label="Account Name"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={shell.textInput}
                    placeholder={
                      isPropertyForm(accountForm.values)
                        ? 'e.g., Home, Car'
                        : 'e.g., Checking, Savings'
                    }
                    value={accountForm.values.name}
                    onInput={(e) => accountForm.set('name', e.currentTarget.value)}
                    required
                  />
                )}
              </Field>

              <Field
                form={accountForm}
                name="type"
                label="Account Type"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <select
                    {...control}
                    class={shell.ctrlSelect}
                    value={accountForm.values.type}
                    onInput={(e) => {
                      const type = e.currentTarget.value
                      accountForm.set('type', type)
                      // A home's worth is on a day: today, until the person says another.
                      if (
                        type === 'property' &&
                        modalMode() === 'add' &&
                        !accountForm.values.starting_date
                      ) {
                        accountForm.set('starting_date', localToday())
                      }
                    }}
                  >
                    <Show when={knownAccountType(accountForm.values.type) === null}>
                      <option value={accountForm.values.type} selected disabled>
                        {PLAIN_ACCOUNT}
                      </option>
                    </Show>
                    <option value="giro">{ACCOUNT_TYPE_NAMES.giro}</option>
                    <option value="savings">{ACCOUNT_TYPE_NAMES.savings}</option>
                    <option value="ib">{ACCOUNT_TYPE_NAMES.ib}</option>
                    <option value="cash">{ACCOUNT_TYPE_NAMES.cash}</option>
                    <option value="credit">{ACCOUNT_TYPE_NAMES.credit}</option>
                    <option value="property">{ACCOUNT_TYPE_NAMES.property}</option>
                  </select>
                )}
              </Field>

              <Show when={takesCreditLine(accountForm.values.type)}>
                <Field
                  form={accountForm}
                  name="credit_limit"
                  label={`${isCard() ? 'Credit Limit' : 'Overdraft Limit'} (${getLocalCurrency()})`}
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                  info={
                    isCard()
                      ? undefined
                      : "How far below zero the bank lets this account go. Leave it blank if there's no overdraft."
                  }
                  infoTestId="account-credit-limit-info"
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="decimal"
                      class={shell.textInput}
                      placeholder="0.00"
                      data-test-id="account-credit-limit"
                      value={accountForm.values.credit_limit}
                      onInput={(e) => accountForm.set('credit_limit', e.currentTarget.value)}
                    />
                  )}
                </Field>

                <Field
                  form={accountForm}
                  name="credit_rate"
                  label="Interest Rate (%)"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                  info={
                    isCard()
                      ? 'The yearly rate the card charges on money you owe.'
                      : 'The yearly rate the bank charges while the account is below zero.'
                  }
                  infoTestId="account-credit-rate-info"
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="decimal"
                      class={shell.textInput}
                      placeholder="e.g., 15.9"
                      data-test-id="account-credit-rate"
                      value={accountForm.values.credit_rate}
                      onInput={(e) => accountForm.set('credit_rate', e.currentTarget.value)}
                    />
                  )}
                </Field>
              </Show>

              <Show when={!isPropertyForm(accountForm.values)}>
                <Field
                  form={accountForm}
                  name="bank_name"
                  label="Bank / Institution"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      class={shell.textInput}
                      placeholder="e.g., Nordbank, Adria Bank"
                      value={accountForm.values.bank_name}
                      onInput={(e) => accountForm.set('bank_name', e.currentTarget.value)}
                    />
                  )}
                </Field>
              </Show>

              <Show when={modalMode() === 'add'}>
                <Field
                  form={accountForm}
                  name="starting_balance"
                  label={
                    isPropertyForm(accountForm.values)
                      ? `Worth (${getLocalCurrency()})`
                      : `Starting Balance (${getLocalCurrency()})`
                  }
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                  info={isCard() ? CARD_BALANCE : undefined}
                  infoTestId="account-starting-balance-info"
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="decimal"
                      class={shell.textInput}
                      placeholder={isCard() ? '-350.00' : '0.00'}
                      value={accountForm.values.starting_balance}
                      onInput={(e) => accountForm.set('starting_balance', e.currentTarget.value)}
                    />
                  )}
                </Field>
              </Show>

              <Show when={!isPropertyForm(accountForm.values) || modalMode() === 'add'}>
                <Field
                  form={accountForm}
                  name="starting_date"
                  label={isPropertyForm(accountForm.values) ? 'On' : 'Starting Date'}
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="date"
                      class={shell.textInput}
                      value={accountForm.values.starting_date}
                      onInput={(e) => accountForm.set('starting_date', e.currentTarget.value)}
                    />
                  )}
                </Field>
              </Show>

              <Show
                when={
                  isPropertyForm(accountForm.values) &&
                  modalMode() === 'add' &&
                  homeLoans().length > 0
                }
              >
                <fieldset class={styles.homeLoans} data-test-id="account-home-loans">
                  <legend class={styles.formLabel}>
                    {homeLoans().length === 1 ? 'Loan on this property' : 'Loans on this property'}
                  </legend>
                  <For each={homeLoans()}>
                    {(loan) => (
                      <label class={styles.homeLoan} data-test-id="account-home-loan">
                        <input
                          type="checkbox"
                          checked={loanTicked(loan.id)}
                          onChange={() => {
                            toggleLoan(loan.id)
                          }}
                        />
                        <span class={styles.homeLoanName}>{loan.name}</span>
                        <span class={styles.homeLoanOwed}>{owedWhole(loan.owed)}</span>
                      </label>
                    )}
                  </For>
                </fieldset>
              </Show>

              <Show when={isPropertyForm(accountForm.values) && modalMode() === 'edit'}>
                <ToggleField
                  title="Counts in net worth"
                  description={propertyTakesAlong()}
                  checked={() => accountForm.values.in_net_worth}
                  onChange={(value) => accountForm.set('in_net_worth', value)}
                  data-test-id="account-in-net-worth"
                />
              </Show>

              <Show when={!isPropertyForm(accountForm.values)}>
                <Field
                  form={accountForm}
                  name="balance"
                  label={`Current Balance (${getLocalCurrency()})`}
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                  info={balanceInfo()}
                  infoTestId="account-balance-info"
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="decimal"
                      class={shell.textInput}
                      placeholder={isCard() ? '-350.00' : '0.00'}
                      value={accountForm.values.balance}
                      onInput={(e) => accountForm.set('balance', e.currentTarget.value)}
                    />
                  )}
                </Field>

                <div class={styles.formGroup}>
                  <div class={styles.formLabel}>
                    <label for="account-balance-currency">Balance Currency</label>
                    <InfoTip
                      text="Account balances use the base currency selected in Settings."
                      testId="account-balance-currency-info"
                      onLabel
                    />
                  </div>
                  <input
                    id="account-balance-currency"
                    type="text"
                    class={`${shell.textInput} ${styles.readOnlyInput}`}
                    value={getLocalCurrency()}
                    readOnly
                    aria-label="Balance currency"
                  />
                </div>
              </Show>

              <div class={shell.modalFooter}>
                <button type="button" class={shell.btnSecondary} onClick={closeModal}>
                  Cancel
                </button>
                <SubmitButton
                  class={shell.btnPrimary}
                  busy={accountForm.submitting()}
                  savingLabel={modalMode() === 'edit' ? 'Saving...' : 'Adding...'}
                >
                  {modalMode() === 'edit' ? 'Save Changes' : 'Add Account'}
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      </Show>
    </div>
  )
}
