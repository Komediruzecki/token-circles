/**
 * The preview's "What the import found" panel, for a sheet that records a move between two of the
 * person's accounts twice, once from each account. The pair links into one transfer: the panel
 * lists it, the row whose source joins the transfer carries a link badge, and "Import both rows of
 * each pair" changes only the preview and the import that follows it, with a way back before
 * importing. Through the real local-first router, so the planner is the one that imports. Every
 * name and amount here is invented.
 */
import { createRoot } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { mirroredAfterImport } from '../importFlow'
import type { ImportFlow, ImportSummary } from '../importFlow'

let flow: ImportFlow
let dispose: () => void
let summaries: ImportSummary[] = []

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
  summaries = []
  const { createImportFlow } = await import('../importFlow')
  createRoot((done) => {
    dispose = done
    flow = createImportFlow({
      initialTab: 'file-upload',
      autoResetAfterImport: false,
      onImported: (summary) => summaries.push(summary),
    })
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
  it('reads link before a preview answers, as the importer does', () => {
    // A preview that fails leaves the page with no handling from the importer: what it shows and
    // what the import does must still agree.
    expect(flow.mirroredMoves()).toBe('link')
  })

  it('links the pair into one transfer, lists it, and imports that', async () => {
    const { root, unmount } = await preview()
    try {
      await waitUntil(() => flow.linkedRows().length === 1, 'the preview to link the pair')
      expect(flow.mirroredMoves()).toBe('link')
      // The Expense row (row 2) joins the Transfer row's transfer as its second source.
      expect(flow.linkedRows()).toEqual([0])
      expect(text(root, 'import-findings')).toContain('1 linked move')
      expect(text(root, 'import-mirrored-rows')).toBe(
        'Rows 2 and 3 (1 Mar 2026 and 2 Mar 2026, 50.00 EUR from Checking to Jar) import as one transfer.'
      )
      expect(text(root, 'import-mirrored')).toContain(
        'The two rows import as one transfer, and both keep their source.'
      )
      expect(root.querySelector('[data-test-id="import-mirrored-keep-both"]')).not.toBeNull()

      await flow.handleImport('all')
      await waitUntil(() => !flow.loading(), 'the import')
      expect(flow.error()).toBeNull()
      expect(await balances()).toEqual({ Checking: -53, Jar: 50 })
      const db = await getDB()
      expect(await db.count('transactions')).toBe(2)
      expect(await db.count('transaction_sources')).toBe(3)
      // The card after the import says what happened to the pair.
      expect(summaries).toHaveLength(1)
      expect(summaries[0].text).toBe('Imported 2 transactions (1 linked into a transfer)')
      expect(summaries[0].mirrored).toBe(
        '1 move between your accounts came in twice, once from each account (Checking and Jar). The two rows were linked into one transfer, so it counts once.'
      )
      // And so does the import's entry under Recent imports, which is written after the import.
      let logs: { details: string }[] = []
      for (let i = 0; i < 400 && logs.length === 0; i++) {
        logs = (await db.getAll('import_logs')) as { details: string }[]
        if (logs.length === 0) await new Promise((resolve) => setTimeout(resolve, 5))
      }
      expect(logs).toHaveLength(1)
      expect(JSON.parse(logs[0].details)).toMatchObject({ rows_linked: 1, transfers_to_check: 0 })
    } finally {
      unmount()
    }
  })

  it('imports both rows on request', async () => {
    const { root, unmount } = await preview()
    try {
      await waitUntil(() => flow.linkedRows().length === 1, 'the preview to link the pair')
      root.querySelector<HTMLButtonElement>('[data-test-id="import-mirrored-keep-both"]')!.click()
      await waitUntil(() => flow.mirroredMoves() === 'keep-both', 'the switch to both rows')
      await waitUntil(
        () => text(root, 'import-mirrored-rows').startsWith('Rows 2 and 3:'),
        'the pair listed as two rows'
      )
      expect(text(root, 'import-mirrored-rows')).toBe(
        'Rows 2 and 3: 1 Mar 2026 and 2 Mar 2026, 50.00 EUR from Checking to Jar.'
      )
      expect(text(root, 'import-mirrored')).toContain('Both rows import, so the move counts twice.')
      expect(flow.linkedRows()).toEqual([])
      expect(root.querySelector('[data-test-id="import-mirrored-link"]')).not.toBeNull()

      await flow.handleImport('all')
      await waitUntil(() => !flow.loading(), 'the import')
      expect(await balances()).toEqual({ Checking: -103, Jar: 100 })
      expect(summaries[0].mirrored).toContain(
        'choose Link each pair into one transfer in the preview'
      )
    } finally {
      unmount()
    }
  })

  it('switches back to linking before importing', async () => {
    const { root, unmount } = await preview()
    try {
      await waitUntil(() => flow.linkedRows().length === 1, 'the preview to link the pair')
      root.querySelector<HTMLButtonElement>('[data-test-id="import-mirrored-keep-both"]')!.click()
      await waitUntil(
        () => text(root, 'import-mirrored-rows').startsWith('Rows 2 and 3:'),
        'the preview to import both rows'
      )
      root.querySelector<HTMLButtonElement>('[data-test-id="import-mirrored-link"]')!.click()
      await waitUntil(() => flow.linkedRows().length === 1, 'the preview to link again')
      expect(flow.mirroredMoves()).toBe('link')

      await flow.handleImport('all')
      await waitUntil(() => !flow.loading(), 'the import')
      expect(await balances()).toEqual({ Checking: -53, Jar: 50 })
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
    expect(flow.linkedRows()).toEqual([])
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

  it('says how many moves were linked into one transfer', () => {
    expect(mirroredAfterImport(issue(3, ['Checking', 'Jar']), 3, 0)).toBe(
      '3 moves between your accounts came in twice, once from each account (Checking and Jar). Each pair was linked into one transfer, so each move counts once.'
    )
  })

  it('says how to fix it when both rows came in', () => {
    expect(mirroredAfterImport(issue(1, ['Checking', 'Jar', 'Card', 'Wallet']), 0, 0)).toBe(
      '1 move between your accounts looks like it came in twice, once from each account (Checking, Jar, Card and 1 more). If so, it counts twice in your balances. To fix it, delete this import under Recent imports, import again and choose Link each pair into one transfer in the preview, or list the move once in the sheet.'
    )
  })

  it('says how many pairs wait in the transfers to check', () => {
    expect(mirroredAfterImport([], 0, 2)).toBe(
      '2 pairs of rows may each be one move recorded twice, but not surely enough to link on their own. The rows came in as they are, and the pairs wait in the transfers to check.'
    )
    expect(mirroredAfterImport(issue(1, ['Checking', 'Jar']), 1, 1)).toBe(
      '1 move between your accounts came in twice, once from each account (Checking and Jar). The two rows were linked into one transfer, so it counts once. 1 more pair of rows may be one move recorded twice, but not surely enough to link on its own. Both rows came in as they are, and the pair waits in the transfers to check.'
    )
  })

  it('says nothing when there were none', () => {
    expect(mirroredAfterImport([], 0, 0)).toBe('')
    expect(mirroredAfterImport(undefined, 0, 0)).toBe('')
  })
})
