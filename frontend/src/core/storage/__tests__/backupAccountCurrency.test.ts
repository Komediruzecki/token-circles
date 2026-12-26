/**
 * What a restore into this browser does with an account that says another currency than it counts in.
 *
 * It comes back in this browser's, with the balance it had, and the restore names it. An account's
 * backup can hold profiles that count in different currencies, and this browser has one for all of
 * them (core/storage/baseCurrency.ts): an account in its own profile's stays in it, since it goes
 * back with that profile. The Worker's side of the rule: worker/test/backup-account-currency.test.ts.
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { getDB, IndexedDBAdapter } from '../idb'
import type { ExportData } from '../../../types/storage'

const account = (id: number, profile_id: number, name: string, currency?: string) => ({
  id,
  profile_id,
  name,
  type: 'giro',
  ...(currency === undefined ? {} : { currency }),
  balance: 1000 + id,
  starting_balance: 1000 + id,
})

const file = (over: Record<string, unknown>): ExportData =>
  ({
    version: '3.0.0',
    export_date: '2026-12-01T00:00:00.000Z',
    storage_mode: 'self-hosted',
    profiles: [
      { id: 1, name: 'Me', created_at: '2026-01-01' },
      { id: 2, name: 'Partner', created_at: '2026-01-01' },
    ],
    categories: [],
    transactions: [],
    accounts: [],
    budgets: [],
    goals: [],
    loans: [],
    settings: {},
    ...over,
  }) as unknown as ExportData

const stored = async () =>
  (await (await getDB()).getAll('accounts')).map((row) => [row.name, row.currency, row.balance])

const browsers = async () => (await (await getDB()).get('settings', 'currency'))?.value

beforeEach(async () => {
  localStorage.clear()
  const db = await getDB()
  for (const store of ['profiles', 'accounts', 'settings'] as const) await db.clear(store)
})

describe('an account whose backup says another currency than it counts in', () => {
  it("comes back in its profile's, with its balance, and is named", async () => {
    const outcome = await new IndexedDBAdapter().importData(
      file({
        settings: { currency: 'USD' },
        settingsRows: [
          { profile_id: 1, key: 'currency', value: 'USD' },
          { profile_id: 2, key: 'currency', value: 'USD' },
        ],
        accounts: [
          account(1, 1, 'Everyday', 'USD'),
          account(2, 1, ' Trip ', 'EUR'),
          account(3, 2, 'Joint', 'GBP'),
        ],
      })
    )
    expect(await browsers()).toBe('USD')
    expect(await stored()).toEqual([
      ['Everyday', 'USD', 1001],
      [' Trip ', 'USD', 1002],
      ['Joint', 'USD', 1003],
    ])
    expect(outcome.accounts_relabelled).toEqual([
      { name: 'Trip', profile: 'Me', from: 'EUR', to: 'USD' },
      { name: 'Joint', profile: 'Partner', from: 'GBP', to: 'USD' },
    ])
  })

  it("of a profile that never chose one, comes back in euros, as that account's app counted it", async () => {
    const outcome = await new IndexedDBAdapter().importData(
      file({
        settings: { currency: '', locale: 'de-DE' },
        settingsRows: [{ profile_id: 1, key: 'theme', value: 'dark' }],
        accounts: [
          account(1, 1, 'Everyday', 'eur'),
          account(2, 1, 'Dollar savings', 'USD'),
          account(3, 2, 'Joint'),
        ],
      })
    )
    expect(await browsers()).toBe('EUR')
    expect((await (await getDB()).get('settings', 'locale'))?.value).toBe('de-DE')
    expect((await stored()).map((row) => row[1])).toEqual(['EUR', 'EUR', 'EUR'])
    expect(outcome.accounts_relabelled).toEqual([
      { name: 'Dollar savings', profile: 'Me', from: 'USD', to: 'EUR' },
    ])
  })

  it('of an account before its settings had rows, takes what its first profile chose', async () => {
    const outcome = await new IndexedDBAdapter().importData(
      file({
        version: '2.0.0',
        settings: { currency: 'USD' },
        accounts: [account(1, 1, 'Everyday', 'EUR'), account(2, 2, 'Joint', 'EUR')],
      })
    )
    // The second profile's are kept as they are, for the way back.
    expect((await stored()).map((row) => row[1])).toEqual(['USD', 'EUR'])
    expect(outcome.accounts_relabelled).toEqual([
      { name: 'Everyday', profile: 'Me', from: 'EUR', to: 'USD' },
    ])
  })

  it("in a browser's own backup, comes back in the one that browser had", async () => {
    const outcome = await new IndexedDBAdapter().importData(
      file({
        storage_mode: 'serverless',
        settings: { currency: 'USD' },
        accounts: [
          account(1, 1, 'Everyday', 'USD'),
          account(2, 2, 'Trip', 'GBP'),
          account(3, 2, 'Cash'),
        ],
      })
    )
    expect((await stored()).map((row) => row[1])).toEqual(['USD', 'USD', 'USD'])
    expect(outcome.accounts_relabelled).toEqual([
      { name: 'Trip', profile: 'Partner', from: 'GBP', to: 'USD' },
    ])
  })

  it('keeps what it says when the backup has no currency at all: the first one chosen decides', async () => {
    const outcome = await new IndexedDBAdapter().importData(
      file({
        storage_mode: 'serverless',
        accounts: [account(1, 1, 'Everyday', 'USD'), account(2, 1, 'Cash', 'EUR')],
      })
    )
    expect(await browsers()).toBeUndefined()
    expect((await stored()).map((row) => row[1])).toEqual(['USD', 'EUR'])
    expect(outcome.accounts_relabelled).toEqual([])
  })
})

describe('an account in the currency of its own profile, where this browser has another', () => {
  const twoCurrencies = {
    settings: { currency: 'EUR' },
    settingsRows: [
      { profile_id: 1, key: 'currency', value: 'EUR' },
      { profile_id: 2, key: 'currency', value: 'USD' },
    ],
    accounts: [
      account(1, 1, 'Everyday', 'EUR'),
      account(2, 2, 'Till', 'USD'),
      account(3, 2, 'Cash box', 'EUR'),
      account(4, 2, 'Float', 'usd'),
    ],
  }

  it("stays in it, as one in this browser's does, and nothing is said", async () => {
    const outcome = await new IndexedDBAdapter().importData(file(twoCurrencies))
    expect(await browsers()).toBe('EUR')
    expect((await stored()).map((row) => row[1])).toEqual(['EUR', 'USD', 'EUR', 'USD'])
    expect(outcome.accounts_relabelled).toEqual([])
  })

  it('stays in it through a backup of this browser too', async () => {
    const adapter = new IndexedDBAdapter()
    await adapter.importData(file(twoCurrencies))
    const outcome = await adapter.importData(await adapter.exportData())
    expect((await stored()).map((row) => row[1])).toEqual(['EUR', 'USD', 'EUR', 'USD'])
    expect(outcome.accounts_relabelled).toEqual([])
  })
})
