/**
 * Cross-profile Borrowed / Reimbursements / Standard transfers — IndexedDB-backed parity
 * with worker/src/routes/transfers.ts.
 */
import {
  computeInterProfileBalances,
  validateCrossProfileTransferInput,
} from '../../../../../shared/crossProfileTransfer'
import { CROSS_PROFILE_TRANSFER } from '../../../../../shared/crossProfileTransfer.messages'
import { toCents } from '../../../../../shared/money'
import { NOT_FOUND } from '../../../../../shared/notFound.messages'
import { loanCategoryDefaults, pickLoanCategoryName } from '../../../../../shared/peopleLedger'
import { localToday } from '../../../utils/period'
import { ANCHORS_STORE, countingDeltas, latestAnchorDays } from '../anchorStore'
import { ensureBaseCurrency } from '../baseCurrency'
import {
  dropPaymentsOfDeleted,
  getDB,
  keepSourcesOfDeleted,
  PAYMENT_STORES,
  paymentStoresOf,
  REVIEWS_STORE,
  settleReviewsOfDeleted,
  SOURCES_STORE,
} from '../idb'
import { json } from './helpers'
import type {
  CrossProfileLeg,
  CrossProfileTransferRole,
} from '../../../../../shared/crossProfileTransfer'

/**
 * Return the oldest loan category (`holds_loans = true`) for `(profileId, type)`, creating one with
 * `holds_loans: true, exclude_from_totals: true` and a non-clashing name if none exists yet.
 * Never matches or mutates an ordinary category by name.
 */
export async function ensureLoanCategoryLocal(
  profileId: number,
  type: 'expense' | 'income'
): Promise<number> {
  const db = await getDB()
  const cats = (await db.getAllFromIndex('categories', 'by_profile', profileId)).sort(
    (a, b) => Number(a.id) - Number(b.id)
  )
  const existing = cats.find((c) => c.type === type && Boolean(c.holds_loans))
  if (existing) return Number(existing.id)
  const name = pickLoanCategoryName(cats.map((c) => String(c.name ?? '')))
  const { color, icon } = loanCategoryDefaults(type)
  const id = await db.add('categories', {
    name,
    color,
    icon,
    type,
    parent_id: null,
    tax_deductible: false,
    exclude_from_totals: true,
    holds_loans: true,
    kind: null,
    essential: null,
    profile_id: profileId,
    created_at: new Date().toISOString(),
  } as never)
  return Number(id)
}

async function ensureRoleLoanCategoryLocal(
  profileId: number,
  role: CrossProfileTransferRole,
  type: 'expense' | 'income'
): Promise<number | null> {
  if (role === 'standard') return null
  return ensureLoanCategoryLocal(profileId, type)
}

let fallbackSeq = 0

function makeGroupId(): string {
  const webCrypto = globalThis.crypto
  if (typeof webCrypto?.randomUUID === 'function') {
    return webCrypto.randomUUID()
  }
  fallbackSeq += 1
  return `xfer-${Date.now()}-${fallbackSeq}`
}

/** Roll back a transaction that failed part way; its `done` rejects, which is expected here. */
function abandon(tx: { abort(): void; done: Promise<void> }): void {
  tx.done.catch(() => {})
  try {
    tx.abort()
  } catch {
    /* already finished or aborting */
  }
}

export async function crossProfileTransferCreate(body: unknown): Promise<Response> {
  const check = validateCrossProfileTransferInput(body, localToday())
  if (!check.ok) return json({ error: check.error }, 400)
  const input = check.value

  const db = await getDB()
  const [fromProfile, toProfile] = await Promise.all([
    db.get('profiles', input.fromProfileId),
    db.get('profiles', input.toProfileId),
  ])
  if (!fromProfile || !toProfile) {
    return json({ error: CROSS_PROFILE_TRANSFER.bothSides }, 403)
  }

  const [fromAcct, toAcct] = await Promise.all([
    db.get('accounts', input.fromAccountId),
    db.get('accounts', input.toAccountId),
  ])
  if (!fromAcct || fromAcct.profile_id !== input.fromProfileId) {
    return json({ error: CROSS_PROFILE_TRANSFER.fromElsewhere }, 400)
  }
  if (!toAcct || toAcct.profile_id !== input.toProfileId) {
    return json({ error: CROSS_PROFILE_TRANSFER.toElsewhere }, 400)
  }

  const [fromCatId, toCatId, baseCurrency] = await Promise.all([
    ensureRoleLoanCategoryLocal(input.fromProfileId, input.role, 'expense'),
    ensureRoleLoanCategoryLocal(input.toProfileId, input.role, 'income'),
    ensureBaseCurrency(undefined, false),
  ])

  const fromCurr = (fromAcct.currency || baseCurrency || 'EUR').trim().toUpperCase()
  const toCurr = (toAcct.currency || baseCurrency || 'EUR').trim().toUpperCase()
  if (fromCurr !== toCurr) {
    return json(
      {
        error: CROSS_PROFILE_TRANSFER.currencies({ from: fromCurr, to: toCurr }),
      },
      400
    )
  }
  const explicitCurr = input.currency ? input.currency.trim().toUpperCase() : ''
  if (explicitCurr && explicitCurr !== fromCurr) {
    return json(
      {
        error: CROSS_PROFILE_TRANSFER.currency({ currency: explicitCurr, account: fromCurr }),
      },
      400
    )
  }

  const currency = fromCurr
  const groupId = makeGroupId()
  const now = new Date().toISOString()

  const leg = (
    side: 'expense' | 'income',
    accountId: number,
    profileId: number,
    categoryId: number | null
  ) => ({
    description: input.description,
    amount: input.amount,
    date: input.date,
    beneficiary: toProfile.name,
    payor: fromProfile.name,
    category_id: categoryId,
    currency,
    amount_local: input.amount,
    exchange_rate: 1.0,
    type: side,
    notes: input.notes ?? '',
    reconciled: false,
    account_id: accountId,
    profile_id: profileId,
    transfer_group_id: groupId,
    transfer_role: input.role,
    created_at: now,
    updated_at: now,
  })

  // Both halves and both balances in one transaction, as the Worker writes them in one batch: a
  // failure part way (a full disk, a tab closed mid-save) leaves nothing behind, never one half
  // without its partner. The balances are read inside it, so a write in between is not lost.
  const tx = db.transaction(['transactions', 'accounts', ANCHORS_STORE], 'readwrite')
  let outId: IDBValidKey
  let inId: IDBValidKey
  try {
    const transactions = tx.objectStore('transactions')
    outId = await transactions.add(
      leg('expense', input.fromAccountId, input.fromProfileId, fromCatId) as never
    )
    inId = await transactions.add(
      leg('income', input.toAccountId, input.toProfileId, toCatId) as never
    )
    const accounts = tx.objectStore('accounts')
    const from = (await accounts.get(input.fromAccountId)) ?? fromAcct
    const to = (await accounts.get(input.toAccountId)) ?? toAcct
    // A half dated on or before its account's latest anchor moves that anchor's drift, not the
    // balance (shared/balanceAnchors.ts).
    const moves = countingDeltas(
      [
        { accountId: input.fromAccountId, delta: -input.amount, date: input.date },
        { accountId: input.toAccountId, delta: input.amount, date: input.date },
      ],
      await latestAnchorDays(tx.objectStore(ANCHORS_STORE), [
        input.fromAccountId,
        input.toAccountId,
      ])
    )
    for (const move of moves) {
      const acct = move.accountId === input.fromAccountId ? from : to
      await accounts.put({ ...acct, balance: toCents((acct.balance || 0) + move.delta) })
    }
    await tx.done
  } catch (err) {
    abandon(tx)
    throw err
  }

  return json(
    {
      transfer_group_id: groupId,
      role: input.role,
      amount: input.amount,
      currency,
      date: input.date,
      description: input.description,
      from_profile_id: input.fromProfileId,
      from_account_id: input.fromAccountId,
      to_profile_id: input.toProfileId,
      to_account_id: input.toAccountId,
      from_transaction_id: Number(outId),
      to_transaction_id: Number(inId),
    },
    201
  )
}

export async function crossProfileTransferBalances(): Promise<Response> {
  const db = await getDB()
  const [profiles, allTxns] = await Promise.all([db.getAll('profiles'), db.getAll('transactions')])
  const profileNames = new Map(profiles.map((p) => [p.id, p.name]))
  const legs = (allTxns as unknown as CrossProfileLeg[]).filter((t) => Boolean(t.transfer_group_id))
  return json(computeInterProfileBalances(legs, profileNames))
}

export async function crossProfileTransferDelete(
  params: Record<string, string>
): Promise<Response> {
  const groupId = (params.p1 ?? '').trim()
  if (!groupId) return json({ error: 'Transfer group id is required' }, 400)

  // Both halves and both balances in one transaction, as the Worker reverses them in one batch.
  const db = await getDB()
  const tx = db.transaction(
    ['transactions', 'accounts', SOURCES_STORE, REVIEWS_STORE, ANCHORS_STORE, ...PAYMENT_STORES],
    'readwrite'
  )
  let legs: CrossProfileLeg[]
  try {
    const transactions = tx.objectStore('transactions')
    const accounts = tx.objectStore('accounts')
    legs = ((await transactions.getAll()) as unknown as CrossProfileLeg[]).filter(
      (t) => t.transfer_group_id === groupId
    )
    const latest = await latestAnchorDays(
      tx.objectStore(ANCHORS_STORE),
      legs.flatMap((leg) => (leg.account_id ? [leg.account_id] : []))
    )
    for (const leg of legs) {
      const val = typeof leg.amount_local === 'number' ? leg.amount_local : leg.amount
      if (leg.account_id) {
        const acct = await accounts.get(leg.account_id)
        if (acct && acct.profile_id === leg.profile_id) {
          const reverseDelta = leg.type === 'expense' ? val : leg.type === 'income' ? -val : 0
          // A half dated on or before its account's latest anchor never moved the balance.
          const counts = countingDeltas(
            [{ accountId: leg.account_id, delta: reverseDelta, date: leg.date }],
            latest
          )
          if (reverseDelta !== 0 && counts.length > 0) {
            await accounts.put({ ...acct, balance: toCents((acct.balance || 0) + reverseDelta) })
          }
        }
      }
      await transactions.delete(leg.id)
    }
    await keepSourcesOfDeleted(
      tx.objectStore(SOURCES_STORE),
      legs.map((leg) => leg.id)
    )
    await settleReviewsOfDeleted(
      tx.objectStore(REVIEWS_STORE),
      legs.map((leg) => leg.id)
    )
    await dropPaymentsOfDeleted(
      paymentStoresOf(tx),
      legs.map((leg) => leg.id)
    )
    await tx.done
  } catch (err) {
    abandon(tx)
    throw err
  }
  if (legs.length === 0) return json({ error: NOT_FOUND.transfer }, 404)

  return json({ ok: true, deleted: legs.length })
}
