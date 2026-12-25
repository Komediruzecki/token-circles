/**
 * Local-first concurrency and partial-commit guards for POST /api/transfer-reviews/scan:
 * 1. If a concurrent transfer_reviews row (kept_apart, open, or dismissed) appears before the
 *    scan's write transaction starts, nothing mutates (no transaction update, no source move,
 *    no deletion, no review overwrite) and the scan returns 409 ROW_GUARD_MESSAGES when linked === 0.
 * 2. If link 0 commits and link 1 hits a concurrent review or edit, the scan skips link 1,
 *    continues to open review pairs, and returns 200 with accurate { linked, opened, skipped }.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROW_GUARD_MESSAGES } from '../../../../../shared/rowGuard'
import { transferPairKey } from '../../../../../shared/transferLinks'
import * as baseCurrency from '../baseCurrency'
import { getDB, REVIEWS_STORE, SOURCES_STORE } from '../idb'
import { routeApiRequest } from '../localApiRouter'
import { transferReviewsScan } from '../localHandlers'

const MAPPING = {
  date: 0,
  description: 1,
  amount: 2,
  category: 3,
  means_of_payment: 4,
  type: 5,
}

async function postLocal(pid: number, path: string, body: unknown): Promise<Response> {
  localStorage.setItem('currentProfileId', String(pid))
  localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
  return routeApiRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(pid) },
    body: JSON.stringify(body),
  })
}

async function seedProfileAndAccounts(names: readonly string[]): Promise<number> {
  const db = await getDB()
  const pid = (await db.add('profiles', {
    name: 'Scan Guard Profile',
    created_at: '2026-01-01T00:00:00.000Z',
  })) as number
  for (const name of names) {
    const res = await postLocal(pid, '/api/accounts', {
      name,
      type: 'giro',
      currency: 'EUR',
      balance: name === 'Checking' ? 1000 : 0,
      starting_balance: name === 'Checking' ? 1000 : 0,
      starting_date: '2026-01-01',
    })
    expect(res.status).toBe(201)
  }
  return pid
}

async function importKeepBoth(pid: number, rows: string[][], importId: string): Promise<void> {
  const res = await postLocal(pid, '/api/import/execute', {
    rows,
    mapping: MAPPING,
    categoryTypes: {
      Checking: 'account',
      Jar: 'account',
      Savings: 'account',
      Pocket: 'account',
    },
    defaultCurrency: 'EUR',
    importId,
    handling: { mirroredMoves: 'keep-both' },
  })
  expect(res.status).toBe(200)
}

async function sourcesForDescriptions(
  pid: number,
  descriptions: readonly string[]
): Promise<Array<{ id: number; transaction_id: number }>> {
  const db = await getDB()
  const txns = (await db.getAllFromIndex('transactions', 'by_profile', pid)) as Array<{
    id: number
    description: string
  }>
  const wantedIds = new Set(
    txns.filter((t) => descriptions.includes(t.description)).map((t) => t.id)
  )
  const sources = (await db.getAllFromIndex(SOURCES_STORE, 'by_profile', pid)) as Array<{
    id: number
    transaction_id: number | null
    status: string
  }>
  return sources
    .filter(
      (s) => s.status === 'active' && s.transaction_id !== null && wantedIds.has(s.transaction_id)
    )
    .map((s) => ({ id: s.id, transaction_id: s.transaction_id! }))
    .sort((a, b) => a.id - b.id)
}

describe('local-first transferReviewsScan concurrency guards', () => {
  beforeEach(async () => {
    localStorage.clear()
    localStorage.setItem('localCurrency', 'EUR')
    const db = await getDB()
    for (const store of db.objectStoreNames) {
      await db.clear(store)
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  for (const status of ['kept_apart', 'open', 'dismissed'] as const) {
    it(`aborts with 409 and mutates nothing if a concurrent ${status} review appears mid-scan`, async () => {
      const pid = await seedProfileAndAccounts(['Checking', 'Jar', 'Savings'])
      await importKeepBoth(
        pid,
        [
          ['2026-03-02', 'Card payment', '-40.00', 'Jar', 'Checking', 'Expense'],
          ['2026-03-01', 'Top-up from Checking', '40.00', 'Jar', 'Checking', 'Transfer'],
          ['2026-07-01', 'To savings', '100.00', 'Savings', 'Checking', 'Transfer'],
          ['2026-07-05', 'From checking', '100.00', 'Savings', 'Checking', 'Transfer'],
        ],
        'local-scan-race'
      )

      const pair = await sourcesForDescriptions(pid, ['Card payment', 'Top-up from Checking'])
      expect(pair).toHaveLength(2)
      const [first, second] = pair
      const pairKey = transferPairKey(first!.id, second!.id)

      const origEnsure = baseCurrency.ensureBaseCurrency
      let injected = false
      vi.spyOn(baseCurrency, 'ensureBaseCurrency').mockImplementation(async (req, persist) => {
        if (!injected) {
          injected = true
          const db = await getDB()
          await db.add(REVIEWS_STORE, {
            profile_id: pid,
            kind: 'pair',
            status,
            first_transaction_id: first!.transaction_id,
            first_source_id: first!.id,
            second_transaction_id: second!.transaction_id,
            second_source_id: second!.id,
            pair_key: pairKey,
            proposed_from_account_id: null,
            proposed_to_account_id: null,
            proposed_amount: 40,
            proposed_currency: 'EUR',
            proposed_date: '2026-03-02',
            proposed_transfer_date: null,
            proposed_description: '',
            reason: '',
            detail: null,
            created_at: '2026-03-02T10:00:00.000Z',
            decided_at: status === 'open' ? null : '2026-03-02T10:00:00.000Z',
          })
        }
        return origEnsure(req, persist)
      })

      const res = await transferReviewsScan({ dryRun: false }, { 'X-Profile-Id': String(pid) })
      expect(injected).toBe(true)
      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: ROW_GUARD_MESSAGES.changed })

      const db = await getDB()
      const txns = await db.getAllFromIndex('transactions', 'by_profile', pid)
      expect(txns).toHaveLength(4)
      const afterSources = await sourcesForDescriptions(pid, [
        'Card payment',
        'Top-up from Checking',
      ])
      expect(afterSources).toEqual(pair)
      const review = (await db
        .transaction(REVIEWS_STORE)
        .objectStore(REVIEWS_STORE)
        .index('by_pair')
        .get([pid, pairKey])) as { status: string } | undefined
      expect(review?.status).toBe(status)
    })
  }

  it('commits earlier links and skips a later conflicted link, returning 200 with exact counts', async () => {
    const pid = await seedProfileAndAccounts(['Checking', 'Jar', 'Pocket', 'Savings'])
    await importKeepBoth(
      pid,
      [
        ['2026-03-02', 'Card payment', '-40.00', 'Jar', 'Checking', 'Expense'],
        ['2026-03-01', 'Top-up from Checking', '40.00', 'Jar', 'Checking', 'Transfer'],
        ['2026-04-02', 'Pocket card payment', '-25.00', 'Pocket', 'Checking', 'Expense'],
        ['2026-04-01', 'Top-up to Pocket', '25.00', 'Pocket', 'Checking', 'Transfer'],
        ['2026-07-01', 'To savings', '100.00', 'Savings', 'Checking', 'Transfer'],
        ['2026-07-05', 'From checking', '100.00', 'Savings', 'Checking', 'Transfer'],
      ],
      'local-scan-partial'
    )

    const pocketPair = await sourcesForDescriptions(pid, [
      'Pocket card payment',
      'Top-up to Pocket',
    ])
    expect(pocketPair).toHaveLength(2)
    const [pFirst, pSecond] = pocketPair
    const pocketKey = transferPairKey(pFirst!.id, pSecond!.id)

    const origEnsure = baseCurrency.ensureBaseCurrency
    let injected = false
    vi.spyOn(baseCurrency, 'ensureBaseCurrency').mockImplementation(async (req, persist) => {
      if (!injected) {
        injected = true
        const db = await getDB()
        await db.add(REVIEWS_STORE, {
          profile_id: pid,
          kind: 'pair',
          status: 'kept_apart',
          first_transaction_id: pFirst!.transaction_id,
          first_source_id: pFirst!.id,
          second_transaction_id: pSecond!.transaction_id,
          second_source_id: pSecond!.id,
          pair_key: pocketKey,
          proposed_from_account_id: null,
          proposed_to_account_id: null,
          proposed_amount: 25,
          proposed_currency: 'EUR',
          proposed_date: '2026-04-02',
          proposed_transfer_date: null,
          proposed_description: '',
          reason: '',
          detail: null,
          created_at: '2026-04-02T10:00:00.000Z',
          decided_at: '2026-04-02T10:00:00.000Z',
        })
      }
      return origEnsure(req, persist)
    })

    const res = await transferReviewsScan({ dryRun: false }, { 'X-Profile-Id': String(pid) })
    expect(injected).toBe(true)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      dry_run: false,
      linked: 1,
      opened: 1,
      skipped: 1,
    })

    const db = await getDB()
    const txns = await db.getAllFromIndex('transactions', 'by_profile', pid)
    expect(txns).toHaveLength(5)
    expect(await sourcesForDescriptions(pid, ['Pocket card payment', 'Top-up to Pocket'])).toEqual(
      pocketPair
    )
  })
})
