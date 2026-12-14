/**
 * Accounts handlers — IndexedDB-backed implementations
 */
import { checkAccountCreate, checkAccountEdit } from '../../../../../shared/accountSchema'
import { ANCHOR_MESSAGES, openingReachesBalance } from '../../../../../shared/balanceAnchors'
import { netWorthTimeline, snapshotDay } from '../../../../../shared/netWorthTimeline'
import { isoDate } from '../../../utils/period'
import { getLocalCurrency } from '../../api'
import { ANCHORS_STORE, anchorsOfAccount } from '../anchorStore'
import { BaseCurrencyConflictError, ensureBaseCurrency } from '../baseCurrency'
import { AccountInUseError, getDB } from '../idb'
import {
  adapter,
  currentProfileRecord,
  getAmount,
  idParam,
  json,
  notFound,
  ok,
  refuse,
  targetProfileIdsFromHeaders,
} from './helpers'
import { normalizeAccount } from './normalize'
import type { BalanceSnapshot } from '../../../../../shared/netWorthTimeline'

export async function accountsList(headers?: HeadersInit): Promise<Response> {
  const explicit = targetProfileIdsFromHeaders(headers)
  if (explicit && explicit.length > 0) {
    const db = await getDB()
    const rows = (
      await Promise.all(explicit.map((pid) => db.getAllFromIndex('accounts', 'by_profile', pid)))
    ).flat()
    return json(rows.map(normalizeAccount))
  }
  const accts = await adapter.listAccounts()
  return json(accts.map(normalizeAccount))
}

export async function accountsCreate(body: unknown): Promise<Response> {
  // The Worker's rules and words (shared/accountSchema.ts). The router has already run this check
  // on the way in; a direct call (tests, other handlers) gets the same answer. The row stored is
  // the one the check gives back: every field with its default, a new account at its starting
  // balance, and nothing the body made up.
  const checked = checkAccountCreate(body)
  if (!checked.ok) return refuse(checked.fields)
  let currency: string
  try {
    currency = await ensureBaseCurrency(checked.value.currency ?? getLocalCurrency())
  } catch (error) {
    if (error instanceof BaseCurrencyConflictError) return json({ error: error.message }, 409)
    throw error
  }
  const acct = { ...checked.value, currency, profile_id: await adapter.getCurrentProfileId() }
  const id = await adapter.createAccount(
    acct as unknown as Parameters<typeof adapter.createAccount>[0]
  )
  return json({ id, ...acct }, 201)
}

export async function accountsGet(params: Record<string, string>): Promise<Response> {
  const acct = await currentProfileRecord('accounts', idParam(params))
  if (!acct) return notFound('Account')
  return json(acct)
}

export async function accountsUpdate(
  params: Record<string, string>,
  body: unknown
): Promise<Response> {
  const id = idParam(params)
  const before = await currentProfileRecord('accounts', id)
  if (!before) return notFound('Account')
  // Only the fields the body changes, checked as the Worker checks them (shared/accountSchema.ts).
  // The Accounts form sends every field it shows on every save: one sent back with the value the
  // row holds is neither checked nor written, so a row stored under older rules stays editable.
  const checked = checkAccountEdit(body, before)
  if (!checked.ok) {
    // The router logs this for every body its checks refuse, and the release suite fails a
    // local-first run that shows one. An edit is checked here, against the stored row, so it is
    // said here.
    console.error('[accountsUpdate] Validation failed', { id, body, fields: checked.fields })
    return refuse(checked.fields)
  }
  const update: Record<string, unknown> = { ...checked.value }
  // A currency the edit changes has to be the base currency: another one is the 409.
  if (typeof update.currency === 'string') {
    try {
      update.currency = await ensureBaseCurrency(update.currency)
      if (update.currency === before.currency) delete update.currency
    } catch (error) {
      if (error instanceof BaseCurrencyConflictError) return json({ error: error.message }, 409)
      throw error
    }
  }
  // The stored balance is a cache of anchors and rows: an edit moves the opening instead, which
  // stops reaching the balance once a later balance check exists (as on the Worker).
  if (update.balance !== undefined) {
    const db = await getDB()
    const anchors = await anchorsOfAccount(db.transaction(ANCHORS_STORE).store, id)
    if (!openingReachesBalance(anchors)) return refuse({ balance: ANCHOR_MESSAGES.followsCheck })
  }
  if (Object.keys(update).length > 0) await adapter.updateAccount(id, update)
  return ok()
}

export async function accountsDelete(params: Record<string, string>): Promise<Response> {
  try {
    const id = idParam(params)
    if (!(await currentProfileRecord('accounts', id))) return notFound('Account')
    await adapter.deleteAccount(id)
  } catch (err) {
    // Referenced accounts are rejected (audit A6) with a 409 so the UI can prompt the user
    // to reassign/delete the transactions first.
    if (err instanceof AccountInUseError) return json({ error: err.message }, 409)
    throw err
  }
  return ok()
}

// POST /api/accounts/recompute-balances — repair stored balances for the active profile
// from starting_balance + the ledger (audit A1/D3).
export async function accountsRecomputeBalances(): Promise<Response> {
  const pid = await adapter.getCurrentProfileId()
  await adapter.recomputeBalances(pid)
  const accts = await adapter.listAccounts()
  return json({ ok: true, accounts: accts.map(normalizeAccount) })
}

export async function accountsHistory(params: Record<string, string>): Promise<Response> {
  const id = idParam(params)
  if (!(await currentProfileRecord('accounts', id))) return notFound('Account')
  const history = await adapter.getBalanceHistory(id)
  return json(history)
}

export async function accountsHistoryRecord(
  params: Record<string, string>,
  body: unknown
): Promise<Response> {
  if (!body || typeof body !== 'object') return json({ error: 'Invalid data' }, 400)
  const balance = (body as Record<string, unknown>).balance as number
  if (typeof balance !== 'number') return json({ error: 'Balance required' }, 400)
  const accountId = idParam(params)
  if (!(await currentProfileRecord('accounts', accountId))) return notFound('Account')
  const id = await adapter.recordBalance(accountId, balance)
  return json({ id, account_id: accountId, balance, date: new Date().toISOString() }, 201)
}

export async function accountsHistoryDelete(params: Record<string, string>): Promise<Response> {
  const db = await getDB()
  const accountId = idParam(params)
  if (!(await currentProfileRecord('accounts', accountId))) return notFound('Account')
  const historyId = idParam(params, 'p2')
  const entry = await db.get('balanceHistory', historyId)
  if (!entry || entry.account_id !== accountId) return notFound('Balance history')
  await db.delete('balanceHistory', historyId)
  return ok()
}

/**
 * A day's figure is each account's latest balance on or before it, as the Worker answers. A
 * snapshot is filed under its day on the device's calendar, read as the Worker reads it
 * (shared/netWorthTimeline.ts snapshotDay).
 */
export async function accountsTimeline(): Promise<Response> {
  try {
    const db = await getDB()
    const pids = adapter.getCurrentProfileIds()
    const allHistory = await db.getAll('balanceHistory')
    const snapshots: BalanceSnapshot[] = []
    for (const entry of allHistory as Record<string, unknown>[]) {
      const accountId = entry.account_id as number
      try {
        const acct = await db.get('accounts', accountId)
        if (!acct || !pids.includes(acct.profile_id)) continue
      } catch {
        continue
      }
      snapshots.push({
        account: accountId,
        day: snapshotDay(entry.recorded_at ?? entry.date, isoDate),
        id: entry.id as number,
        balance: entry.balance as number,
      })
    }
    return json(netWorthTimeline(snapshots))
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

export async function accountsReconciliationSummary(
  params: Record<string, string>
): Promise<Response> {
  try {
    const db = await getDB()
    const pid = await adapter.getCurrentProfileId()
    const accountId = idParam(params)
    const account = await db.get('accounts', accountId)
    if (!account || account.profile_id !== pid) return notFound('Account')

    const allTxns = await db.getAllFromIndex('transactions', 'by_profile', pid)
    const txns = (allTxns as Record<string, unknown>[]).filter((t) => t.account_id === accountId)

    const unreconciled = txns.filter((t) => !t.reconciled)
    const reconciled = txns.filter((t) => !!t.reconciled)

    return json({
      account_id: accountId,
      account_name: account.name,
      unreconciled_count: unreconciled.length,
      unreconciled_total: unreconciled.reduce(
        (s, t) => s + getAmount(t as Record<string, unknown>),
        0
      ),
      reconciled_count: reconciled.length,
      total_transactions: txns.length,
    })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}
