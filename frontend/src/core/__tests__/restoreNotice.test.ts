/**
 * The notice after a restore that brought shared profiles back private, receipts without their file,
 * or accounts in another currency than their backup says (restoreNotice.ts), and the names it reads
 * from the Worker's answer (storageFactory.ts, the cloud adapter's importData).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  keepRestoreNotice,
  madePrivateNotice,
  otherCurrencyNotices,
  receiptsWithoutFileNotice,
  takeRestoreNotice,
} from '../restoreNotice'
import { getStorageAdapter, resetAdapter, setStorageMode } from '../storage/storageFactory'
import type { ExportData } from '../../types/storage'

describe('the notice for profiles a restore brought back private', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it('says nothing when no profile came back private', () => {
    expect(madePrivateNotice([])).toBeNull()
  })

  it('names one profile, and where to share it again', () => {
    expect(madePrivateNotice(['Joint'])).toBe(
      'Joint came back private. You can share it again under Multi-user households & sharing.'
    )
  })

  it('names several in one sentence', () => {
    expect(madePrivateNotice(['Joint', 'Kids'])).toBe(
      'Joint and Kids came back private. You can share them again under Multi-user households & sharing.'
    )
    expect(madePrivateNotice(['Joint', 'Kids', 'Trip'])).toMatch(/^Joint, Kids and Trip came back/)
  })

  it('crosses the reload once', () => {
    keepRestoreNotice(['Joint'])
    expect(takeRestoreNotice()).toBe(madePrivateNotice(['Joint']))
    expect(takeRestoreNotice()).toBeNull()
  })

  it('keeps nothing for a restore that brought none back private', () => {
    keepRestoreNotice([])
    expect(sessionStorage.length).toBe(0)
    expect(takeRestoreNotice()).toBeNull()
  })

  it('drops a kept value that names no one', () => {
    sessionStorage.setItem('tc:restore-made-private', '{"not":"names"}')
    expect(takeRestoreNotice()).toBeNull()
    expect(sessionStorage.length).toBe(0)
  })

  it('reads a list of names, as it kept them before it said receipts too', () => {
    sessionStorage.setItem('tc:restore-made-private', '["Joint"]')
    expect(takeRestoreNotice()).toBe(madePrivateNotice(['Joint']))
  })
})

describe('the line for receipts a restore brought back without their file', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it('names the count, and says nothing for none', () => {
    expect(receiptsWithoutFileNotice(0)).toBeNull()
    expect(receiptsWithoutFileNotice(1)).toBe('1 receipt came back without its file.')
    expect(receiptsWithoutFileNotice(2)).toBe('2 receipts came back without their file.')
  })

  it('crosses the reload once, alone or after the profiles that came back private', () => {
    keepRestoreNotice([], 2)
    expect(takeRestoreNotice()).toBe('2 receipts came back without their file.')
    expect(takeRestoreNotice()).toBeNull()

    keepRestoreNotice(['Joint'], 1)
    expect(takeRestoreNotice()).toBe(
      `${madePrivateNotice(['Joint'])} 1 receipt came back without its file.`
    )
  })
})

describe('the lines for accounts a restore brought back in another currency', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  const relabelled = (name: string, from: string, to: string, profile = 'Me') => ({
    name,
    profile,
    from,
    to,
  })
  const savings = relabelled('Dollar savings', 'USD', 'EUR')
  const oneLine =
    'Dollar savings was in USD and now counts in EUR. Its balance is still the same number, so check it.'

  it('says nothing for none', () => {
    expect(otherCurrencyNotices([])).toEqual([])
  })

  it('names the account, both currencies, and what to do', () => {
    expect(otherCurrencyNotices([savings])).toEqual([oneLine])
  })

  it('names the accounts of one pair of currencies together, and each other pair after them', () => {
    expect(
      otherCurrencyNotices([
        savings,
        relabelled('Joint', 'EUR', 'CHF'),
        relabelled('Trip', 'USD', 'EUR'),
        relabelled('Cash box', 'GBP', 'EUR'),
        relabelled('Till', 'USD', 'CHF'),
      ])
    ).toEqual([
      'Dollar savings and Trip were in USD and now count in EUR. Their balances are still the same numbers, so check them.',
      'Joint was in EUR and now counts in CHF. Its balance is still the same number, so check it.',
      'Cash box was in GBP and now counts in EUR. Its balance is still the same number, so check it.',
      'Till was in USD and now counts in CHF. Its balance is still the same number, so check it.',
    ])
  })

  it('says which profile each is in, where there are several', () => {
    expect(
      otherCurrencyNotices([
        savings,
        relabelled('Dollar savings', 'USD', 'EUR', 'Partner'),
        relabelled('Till', 'USD', 'EUR', ''),
      ])
    ).toEqual([
      'Dollar savings (Me), Dollar savings (Partner) and Till were in USD and now count in EUR. Their balances are still the same numbers, so check them.',
    ])
  })

  it('says it in every line, also where each names the accounts of one', () => {
    expect(otherCurrencyNotices([savings, relabelled('Till', 'GBP', 'CHF', 'Partner')])).toEqual([
      'Dollar savings (Me) was in USD and now counts in EUR. Its balance is still the same number, so check it.',
      'Till (Partner) was in GBP and now counts in CHF. Its balance is still the same number, so check it.',
    ])
  })

  it('names three of a long list and counts the rest, and four as they are', () => {
    const many = (count: number) =>
      otherCurrencyNotices(
        Array.from({ length: count }, (_, i) => relabelled(`Example ${i + 1}`, 'USD', 'EUR'))
      )[0]
    expect(many(4)).toContain('Example 1, Example 2, Example 3 and Example 4 were in USD')
    expect(many(28)).toContain('Example 1, Example 2, Example 3 and 25 more were in USD')
  })

  it('crosses the reload once, alone or after the rest', () => {
    keepRestoreNotice([], 0, [savings])
    expect(takeRestoreNotice()).toBe(oneLine)
    expect(takeRestoreNotice()).toBeNull()

    keepRestoreNotice(['Joint'], 1, [savings])
    expect(takeRestoreNotice()).toBe(
      `${madePrivateNotice(['Joint'])} 1 receipt came back without its file. ${oneLine}`
    )
  })

  it('leaves out a kept account it cannot read, and says the rest', () => {
    sessionStorage.setItem(
      'tc:restore-made-private',
      JSON.stringify({
        relabelled: [
          { name: 'Dollar savings', from: 'usd', to: 'EUR' },
          { name: 'Trip', from: 'USD' },
          { name: 'Joint', from: 'U$D', to: 'EUR' },
          { name: '', from: 'USD', to: 'EUR' },
          null,
          'Joint',
        ],
      })
    )
    expect(takeRestoreNotice()).toBe(oneLine)
  })
})

describe("the cloud restore's answer", () => {
  const file = { version: '3.0.0', profiles: [] } as unknown as ExportData

  beforeEach(() => {
    setStorageMode('self-hosted')
    resetAdapter()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    resetAdapter()
  })

  const answering = (body: Record<string, unknown>) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(body))
    )

  it('passes on what the Worker says of the profiles, the receipts and the accounts', async () => {
    answering({
      profiles_restored: 2,
      rows_restored: 10,
      first_profile_id: 41,
      profile_ids: [41, 42],
      profiles_made_private: ['Kids'],
      receipts_without_file: ['blank.png'],
      accounts_relabelled: [{ name: 'Trip', profile: 'Me', from: 'USD', to: 'EUR' }],
    })
    const outcome = await (await getStorageAdapter()).importData(file)
    expect(outcome).toEqual({
      profile_ids: [41, 42],
      profiles_made_private: ['Kids'],
      receipts_without_file: ['blank.png'],
      accounts_relabelled: [{ name: 'Trip', profile: 'Me', from: 'USD', to: 'EUR' }],
    })
  })

  it('reads none from a Worker that does not name them', async () => {
    answering({ profiles_restored: 1, rows_restored: 3, first_profile_id: 41 })
    const outcome = await (await getStorageAdapter()).importData(file)
    expect(outcome).toEqual({
      profile_ids: [41],
      profiles_made_private: [],
      receipts_without_file: [],
      accounts_relabelled: [],
    })
  })
})
