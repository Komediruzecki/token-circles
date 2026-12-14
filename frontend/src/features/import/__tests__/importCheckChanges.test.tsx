/**
 * Rows an import brought in dated inside a checked period (L3): the after-import card says which
 * check they change and by how much, and Delete these rows takes them out again, through the real
 * local-first router, as deleted rows the next import skips. Invented names, dates and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { ImportAfter } from '../ImportAfter'

let host: HTMLElement
let dispose: (() => void) | null = null
let rows: number[] = []

beforeAll(async () => {
  await import('../../../core/storage/localApiRouter')
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  const account = (await db.add('accounts', {
    name: 'Everyday',
    type: 'giro',
    balance: 1237.6,
    starting_balance: 1250,
    profile_id: 1,
  })) as number
  rows = []
  for (const [description, amount] of [
    ['Bakery', 7.4],
    ['Bus pass', 5],
  ] as const) {
    rows.push(
      (await db.add('transactions', {
        profile_id: 1,
        type: 'expense',
        description,
        amount,
        date: '2026-11-20',
        account_id: account,
        import_id: 'import-into-november',
        created_at: '2026-12-01T08:00:00.000Z',
      })) as number
    )
  }
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = null
  host.remove()
})

describe('an import inside a checked period', () => {
  it('says which check its rows change, and Delete these rows takes them out', async () => {
    dispose = render(
      () => (
        <ImportAfter
          after={{
            text: 'Imported 2 transactions',
            imported: 2,
            scan: false,
            sheet: null,
            importId: 'import-into-november',
            leftOut: 0,
            checkChanges: [
              {
                anchor_id: 1,
                account_id: 1,
                as_of_date: '2026-11-30',
                rows: 2,
                change: -12.4,
                transaction_ids: rows,
                message: '2 rows fall inside your 30 Nov 2026 check and change it by 12.40.',
              },
            ],
          }}
          touched={[]}
          onScan={() => {}}
          onDismiss={() => {}}
        />
      ),
      host
    )
    const row = host.querySelector('[data-test-id="import-after-check-change"]')!
    expect(row.textContent).toContain('Inside a balance check')
    expect(row.textContent).toContain(
      '2 rows fall inside your 30 Nov 2026 check and change it by 12.40.'
    )
    ;(row.querySelector('[data-test-id="import-after-delete-rows"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(row.textContent).toContain('Deleted. Your 30 Nov 2026 check is back as it was.')
    })
    expect(row.querySelector('[data-test-id="import-after-delete-rows"]')).toBeNull()
    const db = await getDB()
    for (const id of rows) expect(await db.get('transactions', id)).toBeUndefined()
  })
})
