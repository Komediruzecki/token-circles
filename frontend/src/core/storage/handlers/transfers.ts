/**
 * Cross-profile Borrowed / Reimbursements / Standard transfers — IndexedDB-backed parity
 * with worker/src/routes/transfers.ts.
 */
import {
  categoryNameForTransferRole,
  computeInterProfileBalances,
  validateCrossProfileTransferInput,
} from '../../../../../shared/crossProfileTransfer'
import { localToday } from '../../../utils/period'
import { ensureBaseCurrency } from '../baseCurrency'
import { getDB } from '../idb'
import { json } from './helpers'
import type {
  CrossProfileLeg,
  CrossProfileTransferRole,
} from '../../../../../shared/crossProfileTransfer'

async function ensureRoleCategoryLocal(
  profileId: number,
  role: CrossProfileTransferRole,
  type: 'expense' | 'income'
): Promise<number | null> {
  const name = categoryNameForTransferRole(role)
  if (!name) return null
  const db = await getDB()
  const cats = await db.getAllFromIndex('categories', 'by_profile', profileId)
  const existing = cats.find(
    (c) => c.type === type && String(c.name ?? '').toLowerCase() === name.toLowerCase()
  )
  if (existing) return existing.id
  const color = role === 'borrowed' ? '#f59e0b' : '#10b981'
  const icon = role === 'borrowed' ? 'arrow-left-right' : 'refresh-cw'
  const id = await db.add('categories', {
    name,
    color,
    icon,
    type,
    parent_id: null,
    tax_deductible: false,
    profile_id: profileId,
    created_at: new Date().toISOString(),
  } as never)
  return Number(id)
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
    return json({ error: 'Write access to both source and destination profiles is required' }, 403)
  }

  const [fromAcct, toAcct] = await Promise.all([
    db.get('accounts', input.fromAccountId),
    db.get('accounts', input.toAccountId),
  ])
  if (!fromAcct || fromAcct.profile_id !== input.fromProfileId) {
    return json({ error: 'Source account does not belong to the source profile' }, 400)
  }
  if (!toAcct || toAcct.profile_id !== input.toProfileId) {
    return json({ error: 'Destination account does not belong to the destination profile' }, 400)
  }

  const [fromCatId, toCatId, baseCurrency] = await Promise.all([
    ensureRoleCategoryLocal(input.fromProfileId, input.role, 'expense'),
    ensureRoleCategoryLocal(input.toProfileId, input.role, 'income'),
    ensureBaseCurrency(undefined, false),
  ])

  const fromCurr = (fromAcct.currency || baseCurrency || 'EUR').trim().toUpperCase()
  const toCurr = (toAcct.currency || baseCurrency || 'EUR').trim().toUpperCase()
  if (fromCurr !== toCurr) {
    return json(
      {
        error: `Source account (${fromCurr}) and destination account (${toCurr}) must use the same currency`,
      },
      400
    )
  }
  const explicitCurr = input.currency ? input.currency.trim().toUpperCase() : ''
  if (explicitCurr && explicitCurr !== fromCurr) {
    return json(
      {
        error: `Transfer currency (${explicitCurr}) must match the account currency (${fromCurr})`,
      },
      400
    )
  }

  const currency = fromCurr
  const groupId = makeGroupId()
  const now = new Date().toISOString()

  const outId = await db.add('transactions', {
    description: input.description,
    amount: input.amount,
    date: input.date,
    beneficiary: toProfile.name,
    payor: fromProfile.name,
    category_id: fromCatId,
    currency,
    amount_local: input.amount,
    exchange_rate: 1.0,
    type: 'expense',
    notes: input.notes ?? '',
    reconciled: false,
    account_id: input.fromAccountId,
    profile_id: input.fromProfileId,
    transfer_group_id: groupId,
    transfer_role: input.role,
    created_at: now,
    updated_at: now,
  } as never)

  const inId = await db.add('transactions', {
    description: input.description,
    amount: input.amount,
    date: input.date,
    beneficiary: toProfile.name,
    payor: fromProfile.name,
    category_id: toCatId,
    currency,
    amount_local: input.amount,
    exchange_rate: 1.0,
    type: 'income',
    notes: input.notes ?? '',
    reconciled: false,
    account_id: input.toAccountId,
    profile_id: input.toProfileId,
    transfer_group_id: groupId,
    transfer_role: input.role,
    created_at: now,
    updated_at: now,
  } as never)

  await db.put('accounts', { ...fromAcct, balance: (fromAcct.balance || 0) - input.amount })
  await db.put('accounts', { ...toAcct, balance: (toAcct.balance || 0) + input.amount })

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

  const db = await getDB()
  const allTxns = (await db.getAll('transactions')) as unknown as CrossProfileLeg[]
  const legs = allTxns.filter((t) => t.transfer_group_id === groupId)
  if (legs.length === 0) return json({ error: 'Cross-profile transfer not found' }, 404)

  for (const leg of legs) {
    const val = typeof leg.amount_local === 'number' ? leg.amount_local : leg.amount
    if (leg.account_id) {
      const acct = await db.get('accounts', leg.account_id)
      if (acct && acct.profile_id === leg.profile_id) {
        const reverseDelta = leg.type === 'expense' ? val : leg.type === 'income' ? -val : 0
        if (reverseDelta !== 0) {
          await db.put('accounts', { ...acct, balance: (acct.balance || 0) + reverseDelta })
        }
      }
    }
    await db.delete('transactions', leg.id)
  }

  return json({ ok: true, deleted: legs.length })
}
