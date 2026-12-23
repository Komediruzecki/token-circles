// What the list of rows waiting at a balance check reads beside its items in local-first (6.1.0,
// shared/checkedPeriod.ts WaitingLedger), as the Worker does (worker/src/waiting-ledger.ts).
import { waitingReads } from '../../../../../shared/checkedPeriod'
import { ANCHORS_STORE } from '../anchorStore'
import { getDB } from '../idb'
import type { AnchorLike } from '../../../../../shared/balanceAnchors'
import type { WaitingLedger } from '../../../../../shared/checkedPeriod'
import type { TransferReviewRow } from '../../../../../shared/transferReviews'
import type { WaitingStoredRow } from '../../../../../shared/waitingQuestion'

type Row = Record<string, unknown>

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export async function waitingLedger(
  pid: number,
  items: readonly TransferReviewRow[]
): Promise<WaitingLedger> {
  const reads = waitingReads(items)
  const db = await getDB()
  const accounts = (await db.getAllFromIndex('accounts', 'by_profile', pid)) as Row[]
  const anchors: AnchorLike[] = []
  for (const accountId of reads.accountIds) {
    const own = (await db.getAllFromIndex(ANCHORS_STORE, 'by_account', accountId)) as AnchorLike[]
    anchors.push(...own)
  }
  const twins = new Set(reads.twinIds)
  const near = reads.near
  const nearAccounts = new Set(near?.accountIds ?? [])
  const transactions: WaitingStoredRow[] = []
  if (twins.size > 0 || near) {
    for (const row of (await db.getAllFromIndex('transactions', 'by_profile', pid)) as Row[]) {
      const id = row.id as number
      const date = text(row.date).slice(0, 10)
      const nearby =
        near !== null &&
        date >= near.from &&
        date <= near.to &&
        (nearAccounts.has(row.account_id as number) ||
          nearAccounts.has(row.transfer_account_id as number))
      if (!twins.has(id) && !nearby) continue
      transactions.push({
        id,
        date,
        description: text(row.description),
        amount: Number(row.amount) || 0,
        currency: text(row.currency),
        type: text(row.type),
        account_id: typeof row.account_id === 'number' ? row.account_id : null,
        transfer_account_id:
          typeof row.transfer_account_id === 'number' ? row.transfer_account_id : null,
      })
    }
  }
  return {
    accounts: accounts.map((a) => ({
      id: a.id as number,
      name: text(a.name),
      type: a.type,
      balance: Number(a.balance) || 0,
      currency: text(a.currency),
    })),
    anchors,
    transactions,
  }
}
