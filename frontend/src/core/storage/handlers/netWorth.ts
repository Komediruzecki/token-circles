/**
 * Net worth's rows in local-first: the accounts and loans of the selected profiles, handed to the
 * one rule both runtimes use (shared/netWorth.ts). The Worker reads its own in
 * worker/src/net-worth.ts.
 */
import { dayOfMoment } from '../../../../../shared/dateFormat'
import { isPropertyAccount, netWorthBook } from '../../../../../shared/netWorth'
import { ANCHORS_STORE, anchorsOfAccount, localEffects } from '../anchorStore'
import { getDB } from '../idb'
import { adapter } from './helpers'
import { loanInput } from './loans'
import type { RowEffect } from '../../../../../shared/balanceAnchors'
import type { NetWorthAccount, NetWorthBook, NetWorthLoan } from '../../../../../shared/netWorth'
import type { StoredRow } from '../anchorStore'

type Row = Record<string, unknown>

export interface LocalNetWorthAccount extends NetWorthAccount {
  name: string
  type: string
  currency: string
  balance: number | null
  profile_id: number
}

export interface LocalNetWorthLoan extends NetWorthLoan {
  name: string
  profile_id: number
}

export interface LocalNetWorth {
  accounts: LocalNetWorthAccount[]
  loans: LocalNetWorthLoan[]
  book: NetWorthBook
}

/**
 * The selected profiles' accounts and loans, and the book that answers net worth for any day. With
 * `history`, each property carries its balance checks and rows, so its value on a day in the past
 * is its own; without, every day reads its stored balance.
 */
export async function loadLocalNetWorth(
  options: { history?: boolean } = {}
): Promise<LocalNetWorth> {
  const accounts = (await adapter.listAccounts()).map((account) => {
    const row = account as unknown as Row
    const created = row.created_at
    return {
      ...(row as unknown as LocalNetWorthAccount),
      ...(isPropertyAccount(row.type) && typeof created === 'string' && created !== ''
        ? { created_day: dayOfMoment(created) }
        : {}),
    }
  })
  const properties = accounts.filter((account) => isPropertyAccount(account.type))
  if (options.history && properties.length > 0) {
    const ids = new Set(properties.map((account) => account.id))
    const effectsOf = new Map<number, RowEffect[]>()
    for (const transaction of await adapter.listTransactions()) {
      for (const effect of localEffects(transaction as unknown as StoredRow)) {
        if (!ids.has(effect.accountId)) continue
        const list = effectsOf.get(effect.accountId)
        if (list) list.push(effect)
        else effectsOf.set(effect.accountId, [effect])
      }
    }
    const tx = (await getDB()).transaction(ANCHORS_STORE)
    for (const account of properties) {
      account.anchors = await anchorsOfAccount(tx.store, account.id)
      account.effects = effectsOf.get(account.id) ?? []
    }
  }
  const loans: LocalNetWorthLoan[] = (await adapter.listLoans()).map((stored) => {
    const loan = stored as unknown as Row
    return {
      id: Number(loan.id),
      name: typeof loan.name === 'string' ? loan.name : '',
      profile_id: Number(loan.profile_id),
      in_net_worth: loan.in_net_worth ?? null,
      property_account_id: loan.property_account_id ?? null,
      engine: loanInput(loan),
    }
  })
  return { accounts, loans, book: netWorthBook(accounts, loans) }
}
