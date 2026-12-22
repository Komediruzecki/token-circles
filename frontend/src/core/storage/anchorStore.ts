/**
 * Balance anchors in local-first: the Worker's account_anchors (migration 0048), read and written
 * with the rules both runtimes share (shared/balanceAnchors.ts).
 *
 * An account's stored balance is its latest anchor plus the rows after it, or its starting balance
 * plus every row while it has no anchor. Local-first keeps it by moving it as rows change, so every
 * write that moves a balance reads the latest anchor day of the accounts it touches inside its own
 * transaction, and moves the balance only for a row dated after it (countingDeltas). A row dated
 * on or before it moves that anchor's drift instead, which is worked out when it is read.
 */
import {
  anchorPeriods,
  anchorsInOrder,
  computedBalance,
  defaultDriftCheck,
  openingAnchorFor,
  rowEffects,
} from '../../../../shared/balanceAnchors'
import { toCents } from '../../../../shared/money'
import type {
  AccountChecks,
  AnchorLike,
  CheckSettings,
  LedgerRow,
  RowEffect,
} from '../../../../shared/balanceAnchors'

/** The store of anchors, the Worker's account_anchors. */
export const ANCHORS_STORE = 'account_anchors'

/** An anchor as local-first stores it, with the Worker's columns. */
export interface LocalAnchor extends AnchorLike {
  profile_id: number
  currency: string
  holds: number | null
  note: string
  drift_at_save: number | null
  rows_at_save: number | null
  rows_from: string | null
  accepted_at: string | null
  created_at: string
  updated_at: string
}

/** A row as local-first stores it, enough of it for the balance. */
export interface StoredRow {
  id?: number
  profile_id?: number
  type?: string | null
  amount: number
  amount_local?: number | null
  account_id?: number | null
  transfer_account_id?: number | null
  date?: string | null
  transfer_date?: string | null
}

function ledgerRow(row: StoredRow): LedgerRow {
  return {
    ...(typeof row.id === 'number' ? { id: row.id } : {}),
    type: row.type ?? null,
    amount: row.amount,
    amount_local: row.amount_local,
    account_id: row.account_id ?? null,
    transfer_account_id: row.transfer_account_id ?? null,
    date: typeof row.date === 'string' ? row.date : '',
    transfer_date: row.transfer_date ?? null,
  }
}

/**
 * How a row moves each account in local-first, each side on its own day: the shared rule, with a
 * transfer stored without a destination moving nothing, as local-first always had it.
 */
export function localEffects(row: StoredRow): RowEffect[] {
  return rowEffects(ledgerRow(row), { transferWithoutDestination: 'skip' })
}

interface AnchorIndex {
  getAll(query: IDBValidKey): Promise<unknown[]>
}

/** The part of an anchors object store these helpers read. */
export interface AnchorReader {
  index(name: 'by_account'): AnchorIndex
}

/** One account's anchors, oldest first, read inside the caller's transaction. */
export async function anchorsOfAccount(
  store: AnchorReader,
  accountId: number
): Promise<LocalAnchor[]> {
  return anchorsInOrder((await store.index('by_account').getAll(accountId)) as LocalAnchor[])
}

/** The latest anchor day of each account given, null for one with no anchor. */
export async function latestAnchorDays(
  store: AnchorReader,
  accountIds: Iterable<number>
): Promise<Map<number, string | null>> {
  const out = new Map<number, string | null>()
  for (const accountId of new Set(accountIds)) {
    const anchors = await anchorsOfAccount(store, accountId)
    out.set(accountId, anchors.length > 0 ? anchors[anchors.length - 1].as_of_date : null)
  }
  return out
}

/** A balance move with the day it counts on. */
export interface DatedDelta {
  accountId: number
  delta: number
  date: string
}

/**
 * The moves that change today's balance: those dated after their account's latest anchor. A move
 * dated on or before it changes that anchor's drift, not the balance.
 */
export function countingDeltas<T extends DatedDelta>(
  deltas: readonly T[],
  latest: ReadonlyMap<number, string | null>
): T[] {
  return deltas.filter((d) => {
    const day = latest.get(d.accountId) ?? null
    return day === null || d.date > day
  })
}

/** An account's balance worked out from its anchors (oldest first) and its rows. */
export function localComputedBalance(
  account: { id: number; starting_balance?: number | null },
  anchors: readonly AnchorLike[],
  rows: readonly StoredRow[]
): number {
  const effects = rows.flatMap(localEffects).filter((e) => e.accountId === account.id)
  return computedBalance(anchors, effects, account.starting_balance ?? 0)
}

interface UpgradeStore {
  getAll(): Promise<unknown[]>
  put(value: unknown): Promise<unknown>
  add(value: unknown): Promise<unknown>
}

/**
 * The v17 upgrade, as migration 0048 does it on the Worker: each account gets its drift settings,
 * and its opening anchor on its starting date, or on the day before its first row when that is
 * earlier, with its stored balance less every row after it, so no balance anyone sees changes. An
 * account with neither a row nor a starting date gets none. A row moves only the accounts of its
 * own profile, as local-first has always moved them.
 */
export async function writeOpeningAnchors(
  stores: { accounts: UpgradeStore; transactions: UpgradeStore | null; anchors: UpgradeStore },
  now: string
): Promise<void> {
  const accounts = (await stores.accounts.getAll()) as Array<Record<string, any>>
  const rows = stores.transactions ? ((await stores.transactions.getAll()) as StoredRow[]) : []
  const profileOf = new Map<number, number>()
  for (const account of accounts) profileOf.set(account.id as number, account.profile_id as number)
  const effectsOf = new Map<number, RowEffect[]>()
  for (const row of rows) {
    for (const effect of localEffects(row)) {
      if (profileOf.get(effect.accountId) !== row.profile_id) continue
      const list = effectsOf.get(effect.accountId) ?? []
      list.push(effect)
      effectsOf.set(effect.accountId, list)
    }
  }
  for (const account of accounts) {
    const changes: Record<string, unknown> = {}
    if (account.drift_tolerance === undefined) changes.drift_tolerance = null
    if (account.drift_check === undefined) changes.drift_check = defaultDriftCheck(account.type)
    const effects = effectsOf.get(account.id as number) ?? []
    const opening = openingAnchorFor(
      { balance: Number(account.balance) || 0, starting_date: account.starting_date ?? null },
      effects
    )
    if (opening === null) {
      // No anchor: the account keeps the rule from before anchors, its starting balance plus every
      // row. Where its stored balance had drifted from that, the starting balance takes up the
      // difference, so its balance does not change either (migration 0048 does the same).
      const start = toCents(
        (Number(account.balance) || 0) - effects.reduce((sum, e) => sum + e.delta, 0)
      )
      if (Math.abs(start - (Number(account.starting_balance) || 0)) >= 0.005) {
        changes.starting_balance = start
      }
    }
    if (Object.keys(changes).length > 0) await stores.accounts.put({ ...account, ...changes })
    if (opening === null) continue
    await stores.anchors.add({
      profile_id: account.profile_id,
      account_id: account.id,
      as_of_date: opening.as_of_date,
      balance: opening.balance,
      currency: typeof account.currency === 'string' ? account.currency : '',
      source: 'migrated',
      holds: null,
      note: '',
      drift_at_save: null,
      rows_at_save: null,
      rows_from: null,
      accepted_at: null,
      created_at: now,
      updated_at: now,
    })
  }
}

/**
 * The v20 upgrade, as migration 0051 does it on the Worker: every anchor but the opening records
 * the rows its period has now (rows_at_save) and the day that period starts after (rows_from), so
 * an import holds rows at a check only while they are all there (shared/balanceAnchors.ts
 * agreesWithRows). A first anchor has no period and records none. A row moves only the accounts
 * of its own profile, as local-first has always moved them.
 */
export async function writeRowsAgreed(stores: {
  accounts: UpgradeStore
  transactions: UpgradeStore | null
  anchors: UpgradeStore
}): Promise<void> {
  const anchors = (await stores.anchors.getAll()) as LocalAnchor[]
  if (anchors.length === 0) return
  const accounts = (await stores.accounts.getAll()) as Array<Record<string, any>>
  const rows = stores.transactions ? ((await stores.transactions.getAll()) as StoredRow[]) : []
  const profileOf = new Map<number, number>()
  for (const account of accounts) profileOf.set(account.id as number, account.profile_id as number)
  const effectsOf = new Map<number, RowEffect[]>()
  for (const row of rows) {
    for (const effect of localEffects(row)) {
      if (profileOf.get(effect.accountId) !== row.profile_id) continue
      const list = effectsOf.get(effect.accountId) ?? []
      list.push(effect)
      effectsOf.set(effect.accountId, list)
    }
  }
  const byAccount = new Map<number, LocalAnchor[]>()
  for (const anchor of anchors) {
    const list = byAccount.get(anchor.account_id) ?? []
    list.push(anchor)
    byAccount.set(anchor.account_id, list)
  }
  for (const [accountId, own] of byAccount) {
    for (const period of anchorPeriods(anchorsInOrder(own), effectsOf.get(accountId) ?? [])) {
      const anchor = period.anchor
      const agreed =
        anchor.source !== 'migrated' && period.from !== null
          ? { rows_at_save: period.rows, rows_from: period.from }
          : { rows_at_save: null, rows_from: null }
      if (anchor.rows_at_save === agreed.rows_at_save && anchor.rows_from === agreed.rows_from) {
        continue
      }
      await stores.anchors.put({ ...anchor, ...agreed })
    }
  }
}

/** The part of the accounts object store the soft lock reads: an account by id. */
export interface AccountReader {
  get(key: IDBValidKey): Promise<unknown>
}

/**
 * The anchors of each account named, oldest first, with the drift settings that decide which of
 * them count as checks (shared/balanceAnchors.ts countsAsCheck): what the soft lock and an
 * import's hold read, as the Worker's checksForAccounts gives them.
 */
export async function checksForAccounts(
  stores: { anchors: AnchorReader; accounts: AccountReader },
  accountIds: Iterable<number | null | undefined>
): Promise<Map<number, AccountChecks<LocalAnchor>>> {
  const out = new Map<number, AccountChecks<LocalAnchor>>()
  for (const id of new Set(accountIds)) {
    if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) continue
    const account = (await stores.accounts.get(id)) as CheckSettings | undefined
    out.set(id, {
      anchors: await anchorsOfAccount(stores.anchors, id),
      settings: {
        drift_check: account?.drift_check ?? null,
        drift_tolerance: account?.drift_tolerance ?? null,
        type: account?.type,
      },
    })
  }
  return out
}
