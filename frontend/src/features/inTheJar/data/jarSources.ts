import { storedAccountType } from '../../../../../shared/accountSchema'
import { balanceMoves, investedOf, spendingPerMonth } from '../../../../../shared/guidance/facts'
import { MIN_MONTHS_FOR_AVERAGES } from '../../../../../shared/retirementSettings'
import { keptByYear } from './keptByYear'
import type { FactsAccount, FactsEntry } from '../../../../../shared/guidance/facts'
import type { ProfileSnapshot } from '../../whereItWent/data/readProfile'
import type { JarGoalTarget, JarLayer, JarSourceKind } from '../model'
import type { MoneySnapshot } from './readMoney'

export interface JarSourceOption {
  kind: JarSourceKind
  label: string
  layers: JarLayer[]
  goal: JarGoalTarget | null
  deficitNote: string | null
  deficitNoteHidden: string | null
  disabledReason: string | null
}

export interface JarRealSources {
  keptByYear: JarSourceOption
  cash: JarSourceOption
  invested: JarSourceOption
  allSaved: JarSourceOption
  goals: Array<{ goal: JarGoalTarget; currentCents: number }>
  spendingPerMonthCents: number | null
}

function isoToday(now: Date): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function toCents(amount: number): number {
  return Math.round(amount * 100)
}

/**
 * Rewind future-dated entries out of stored balances so accounts reflect their exact balance today.
 */
export function accountsAtToday(
  accounts: readonly FactsAccount[],
  transactions: readonly FactsEntry[],
  today: string
): FactsAccount[] {
  const later = new Map<number, number>()
  for (const entry of transactions) {
    if (entry.date.slice(0, 10) <= today) continue
    for (const move of balanceMoves(entry)) {
      later.set(move.account, (later.get(move.account) ?? 0) + move.delta)
    }
  }
  return accounts.map((account) => {
    const moved = later.get(account.id)
    return moved === undefined ? account : { ...account, balance: account.balance - moved }
  })
}

/**
 * Build all five read-only Token Circles source buckets (Kept by year, Cash & savings, Invested,
 * All saved, Goals) plus average monthly spending (when >= 3 tracked months exist).
 */
export function buildJarSources(
  entriesSnap: ProfileSnapshot,
  moneySnap: MoneySnapshot,
  now: Date = new Date()
): JarRealSources {
  const today = isoToday(now)
  const factsEntries: FactsEntry[] = entriesSnap.entries.map((e) => ({
    date: e.date,
    type: e.type,
    amount: e.amount,
    amount_local: e.amount_local,
    category_id: e.category_id,
    account_id: e.account_id,
    transfer_account_id: e.transfer_account_id,
  }))

  const todayAccounts = accountsAtToday(
    moneySnap.accounts.map((a) => ({
      id: a.id,
      type: a.type,
      balance: a.balance,
      name: a.name,
      credit_rate: a.credit_rate,
    })),
    factsEntries,
    today
  )

  // 1. Kept by year
  const kept = keptByYear(entriesSnap.entries, entriesSnap.categories, entriesSnap.currency, now)
  const keptOption: JarSourceOption = {
    kind: 'keptByYear',
    label: 'Kept by year',
    layers: kept.layers,
    goal: null,
    deficitNote: kept.deficitNote,
    deficitNoteHidden: kept.deficitNoteHidden,
    disabledReason: kept.layers.length === 0 ? 'No positive finished years yet.' : null,
  }

  // 2. Cash & savings (balances today, never credit cards or overdrafts)
  let savings = 0
  let current = 0
  let cash = 0
  for (const acc of todayAccounts) {
    if (!Number.isFinite(acc.balance) || acc.balance <= 0) continue
    const t = storedAccountType(acc.type)
    if (t === 'savings') savings += acc.balance
    else if (t === 'giro') current += acc.balance
    else if (t === 'cash') cash += acc.balance
  }
  const cashLayers: JarLayer[] = []
  if (toCents(savings) > 0)
    cashLayers.push({ id: 'cash-savings', label: 'Savings', cents: toCents(savings) })
  if (toCents(current) > 0)
    cashLayers.push({ id: 'cash-current', label: 'Current', cents: toCents(current) })
  if (toCents(cash) > 0) cashLayers.push({ id: 'cash-hand', label: 'Cash', cents: toCents(cash) })

  const cashTotalCents = cashLayers.reduce((s, l) => s + l.cents, 0)
  const cashOption: JarSourceOption = {
    kind: 'cash',
    label: 'Cash & savings',
    layers: cashLayers,
    goal: null,
    deficitNote: null,
    deficitNoteHidden: null,
    disabledReason: cashLayers.length === 0 ? 'No positive cash or savings accounts.' : null,
  }

  // 3. Invested (larger of ib accounts today or portfolio holdings, never summed)
  const investedTotal = investedOf(todayAccounts, moneySnap.holdingsTotal, null)
  const investedCents = toCents(Math.max(0, investedTotal))
  const investedLayers: JarLayer[] =
    investedCents > 0 ? [{ id: 'invested', label: 'Invested', cents: investedCents }] : []
  const investedOption: JarSourceOption = {
    kind: 'invested',
    label: 'Invested',
    layers: investedLayers,
    goal: null,
    deficitNote: null,
    deficitNoteHidden: null,
    disabledReason: investedCents <= 0 ? 'No investment accounts or holdings yet.' : null,
  }

  // 4. All saved (Cash & savings + Invested)
  const allLayers: JarLayer[] = []
  if (cashTotalCents > 0) {
    allLayers.push({ id: 'all-cash', label: 'Cash & savings', cents: cashTotalCents })
  }
  if (investedCents > 0) {
    allLayers.push({ id: 'all-invested', label: 'Invested', cents: investedCents })
  }
  const allSavedOption: JarSourceOption = {
    kind: 'allSaved',
    label: 'All saved',
    layers: allLayers,
    goal: null,
    deficitNote: null,
    deficitNoteHidden: null,
    disabledReason: allLayers.length === 0 ? 'No cash, savings, or invested balances yet.' : null,
  }

  // 5. Goals
  const goals = moneySnap.goals
    .filter((g) => Number.isFinite(g.current_amount) && g.current_amount > 0)
    .map((g) => ({
      goal: {
        id: g.id,
        name: g.name.trim() || 'Goal',
        targetCents: Math.max(0, toCents(g.target_amount)),
      },
      currentCents: toCents(g.current_amount),
    }))

  // 6. Average monthly spending (for personal runway row when >= 3 tracked months)
  const sp = spendingPerMonth({
    today,
    transactions: factsEntries,
    categories: entriesSnap.categories,
  })
  const spendingPerMonthCents =
    sp.months.length >= MIN_MONTHS_FOR_AVERAGES && sp.perMonth !== null && sp.perMonth > 0
      ? toCents(sp.perMonth)
      : null

  return {
    keptByYear: keptOption,
    cash: cashOption,
    invested: investedOption,
    allSaved: allSavedOption,
    goals,
    spendingPerMonthCents,
  }
}
