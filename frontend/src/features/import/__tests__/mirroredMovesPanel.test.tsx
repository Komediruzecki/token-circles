/**
 * The preview's "What the import found" panel, for a sheet that records a move between two of the
 * person's accounts twice, once from each account. It names the pair, and "Keep one row of each
 * pair" changes only the preview and the import that follows it: the left-out rows are listed
 * with their date, amount and accounts and the row kept, and the person can switch back before
 * importing. Through the real local-first router, so the planner is the one that imports. Every
 * name and amount here is invented.
 */
import { createRoot } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { mirroredAfterImport } from '../importFlow'
import type { ImportFlow } from '../importFlow'

let flow: ImportFlow
let dispose: () => void

beforeAll(async () => {
  await Promise.all([
    import('../importFlow'),
    import('../ImportPreviewStep'),
    import('../../../core/storage/localApiRouter'),
  ])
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
  await db.put('settings', { key: 'currency', value: 'EUR' })
  for (const name of ['Checking', 'Jar']) {
    await db.add('accounts', { name, type: 'giro', balance: 0, starting_balance: 0, profile_id: 1 })
  }
  const { createImportFlow } = await import('../importFlow')
  createRoot((done) => {
    dispose = done
    flow = createImportFlow({ initialTab: 'file-upload', autoResetAfterImport: false })
  })
})

afterEach(() => {
  dispose()
})

async function waitUntil(predicate: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

// The move from Checking's statement (an Expense into Jar) and from Jar's (a Transfer), a day
// apart, then a coffee that pairs with nothing.
const CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  '2026-03-01,Card payment JAR,-50,Jar,Checking,Expense',
  '2026-03-02,Top-up from Checking,50,Jar,Checking,Transfer',
  '2026-03-03,Coffee,-3,Cafes,Checking,Expense',
].join('\n')

async function upload(csv: string): Promise<void> {
  // The profile's accounts, as the Import page loads them: they type Jar as an account.
  await flow.loadBankAccounts()
  flow.handleFileSelect({
    target: { files: [new File([csv], 'sheet.csv', { type: 'text/csv' })] },
  } as unknown as Event)
  await new Promise((resolve) => setTimeout(resolve, 0))
  await waitUntil(() => !flow.loading(), 'the upload')
}

async function preview(): Promise<{ root: HTMLElement; unmount: () => void }> {
  await upload(CSV)
  await flow.goToPreview()
  const { ImportPreviewStep } = await import('../ImportPreviewStep')
  const root = document.createElement('div')
  document.body.appendChild(root)
  const unmount = render(() => <ImportPreviewStep flow={flow} />, root)
  return {
    root,
    unmount: () => {
      unmount()
      root.remove()
    },
  }
}

const text = (root: HTMLElement, id: string) =>
  root.querySelector(`[data-test-id="${id}"]`)?.textContent ?? ''

async function balances(): Promise<Record<string, number>> {
  const accounts = (await (await getDB()).getAll('accounts')) as { name: string; balance: number }[]
  return Object.fromEntries(accounts.map((a) => [a.name, a.balance]))
}

describe('a move recorded from both accounts, on the preview', () => {
  it('names the pair, keeps one row of it on request, lists what stays out, and imports that', async () => {
    const { root, unmount } = await preview()
    try {
      expect(text(root, 'import-findings')).toContain('1 move recorded twice')
      expect(text(root, 'import-mirrored-rows')).toBe(
        'Rows 2 and 3: 1 Mar 2026 and 2 Mar 2026, 50.00 EUR from Checking to Jar.'
      )
      expect(text(root, 'import-mirrored')).toContain('Both rows import, so the move counts twice.')

      root.querySelector<HTMLButtonElement>('[data-test-id="import-mirrored-keep-one"]')!.click()
      await waitUntil(() => flow.mirrorsLeftOut().length === 1, 'the preview to keep one row')
      expect(flow.mirrorsLeftOut()).toEqual([0])
      expect(text(root, 'import-mirrored-rows')).toBe(
        'Row 2 (1 Mar 2026, 50.00 EUR from Checking to Jar) stays out. Row 3 imports.'
      )
      expect(text(root, 'import-mirrored')).toContain(
        'One row imports and the other stays out. If they are really two moves, import both.'
      )
      expect(root.querySelector('[data-test-id="import-mirrored-keep-both"]')).not.toBeNull()

      await flow.handleImport('all')
      await waitUntil(() => !flow.loading(), 'the import')
      expect(flow.error()).toBeNull()
      expect(await balances()).toEqual({ Checking: -53, Jar: 50 })
    } finally {
      unmount()
    }
  })

  it('switches back to both rows before importing', async () => {
    const { root, unmount } = await preview()
    try {
      root.querySelector<HTMLButtonElement>('[data-test-id="import-mirrored-keep-one"]')!.click()
      await waitUntil(() => flow.mirrorsLeftOut().length === 1, 'the preview to keep one row')
      root.querySelector<HTMLButtonElement>('[data-test-id="import-mirrored-keep-both"]')!.click()
      await waitUntil(() => flow.mirroredMoves() === 'keep-both', 'the switch back')
      await waitUntil(
        () => text(root, 'import-mirrored-rows').startsWith('Rows 2 and 3'),
        'the pair listed again'
      )
      expect(flow.mirrorsLeftOut()).toEqual([])

      await flow.handleImport('all')
      await waitUntil(() => !flow.loading(), 'the import')
      expect(await balances()).toEqual({ Checking: -103, Jar: 100 })
    } finally {
      unmount()
    }
  })

  it('shows no such group for a sheet that lists each move once', async () => {
    const once = CSV.split('\n')
      .filter((line) => !line.startsWith('2026-03-01'))
      .join('\n')
    await upload(once)
    await flow.goToPreview()
    expect(flow.previewIssues().some((issue) => issue.kind === 'mirrored_move')).toBe(false)
    expect(flow.mirrorsLeftOut()).toEqual([])
  })
})

describe('what the card says after an import', () => {
  const issue = (pairs: number, names: string[]) => [
    {
      kind: 'mirrored_move',
      group: 'mirrored',
      rows: [],
      names,
      message: '',
      pairs: Array.from({ length: pairs }, (_, i) => ({ kept: i * 2, other: i * 2 + 1 })),
    },
  ]

  it('says how many moves came in twice and how to fix it', () => {
    expect(mirroredAfterImport(issue(3, ['Checking', 'Jar']), 0)).toBe(
      '3 moves between your accounts look like they came in twice, once from each account (Checking and Jar). If so, they count twice in your balances. To fix it, delete this import under Recent imports, import again and choose Keep one row of each pair in the preview, or list each move once in the sheet.'
    )
  })

  it('says one row of each was left out when the import kept one', () => {
    expect(mirroredAfterImport(issue(1, ['Checking', 'Jar', 'Card', 'Wallet']), 1)).toBe(
      '1 move between your accounts was in the sheet twice, once from each account (Checking, Jar, Card and 1 more). One row came in and the other was left out.'
    )
  })

  it('says nothing when there were none', () => {
    expect(mirroredAfterImport([], 0)).toBe('')
    expect(mirroredAfterImport(undefined, 0)).toBe('')
  })
})
