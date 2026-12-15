/**
 * Excluded from totals on the Import page (L2b): the fourth Category type pill in Map columns, the
 * category the import makes for it with "Exclude from totals & charts" on, and Turn it on where a
 * category of that name already counts, on the preview and on the card after the import. Through
 * the real local-first router. Every name, amount and date here is invented.
 */
import { createRoot } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { mirroredAfterImport } from '../importFlow'
import type { JSX } from 'solid-js'
import type { ImportFlow, ImportSummary } from '../importFlow'

let flow: ImportFlow
let dispose: () => void
let summaries: ImportSummary[] = []
let officeId = 0

beforeAll(async () => {
  await Promise.all([
    import('../importFlow'),
    import('../ImportMappingStep'),
    import('../ImportPreviewStep'),
    import('../ImportAfter'),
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
  await db.add('accounts', {
    name: 'Checking',
    type: 'giro',
    balance: 0,
    starting_balance: 0,
    profile_id: 1,
  })
  officeId = (await db.add('categories', {
    name: 'Office',
    type: 'expense',
    color: '#336699',
    icon: 'tag',
    exclude_from_totals: false,
    profile_id: 1,
  })) as number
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
  document.body.innerHTML = ''
})

async function waitUntil(predicate: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

const CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  '2026-10-14,Desk lamp,-120.00,Business costs,Checking,Expense',
  '2026-10-15,Weekly shop,-45.50,Groceries,Checking,Expense',
  '2026-10-16,Printer ink,-35.00,Office,Checking,Expense',
].join('\n')

async function upload(): Promise<void> {
  await flow.loadBankAccounts()
  flow.handleFileSelect({
    target: { files: [new File([CSV], 'sheet.csv', { type: 'text/csv' })] },
  } as unknown as Event)
  await new Promise((resolve) => setTimeout(resolve, 0))
  await waitUntil(() => !flow.loading(), 'the upload')
  flow.goToMapping()
}

function mount(view: () => JSX.Element) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const unmount = render(view, root)
  return { root, unmount }
}

async function category(name: string): Promise<Record<string, unknown> | undefined> {
  const all = (await (await getDB()).getAll('categories')) as Array<Record<string, unknown>>
  return all.find((c) => c.name === name)
}

describe('the Excluded from totals pill in Map columns', () => {
  it('sets the value, as a choice the person made, and the import keeps its category out', async () => {
    await upload()
    const { ImportMappingStep } = await import('../ImportMappingStep')
    const { root, unmount } = mount(() => <ImportMappingStep flow={flow} />)
    try {
      const rowOf = (name: string) =>
        [...root.querySelectorAll('[data-test-id="import-category-types"] tbody tr')].find(
          (tr) => tr.querySelector('td')?.textContent === name
        )!
      const pills = [...rowOf('Business costs').querySelectorAll('button')]
      expect(pills.map((b) => b.textContent)).toEqual([
        'Expense',
        'Income',
        'Account',
        'Excluded from totals',
        'Money lent or borrowed',
      ])
      pills[3].click()
      expect(flow.categoryTypes()['Business costs']).toBe('excluded')
      expect(pills[3].className).toContain('excludedActive')
    } finally {
      unmount()
    }

    await flow.goToPreview()
    await flow.handleImport('all')
    await waitUntil(() => !flow.loading(), 'the import')
    expect(flow.error()).toBeNull()
    expect(await category('Business costs')).toMatchObject({
      type: 'expense',
      exclude_from_totals: true,
    })
    // A category set to Expense is made as before: it counts.
    expect(Boolean((await category('Groceries'))?.exclude_from_totals)).toBe(false)
  })
})

describe('Turn it on, where a category of that name counts', () => {
  it('on the preview: turns the switch on and reads the import again', async () => {
    await upload()
    flow.handleCategoryTypeToggle('Office', 'excluded')
    await flow.goToPreview()
    const { ImportPreviewStep } = await import('../ImportPreviewStep')
    const { root, unmount } = mount(() => <ImportPreviewStep flow={flow} />)
    try {
      await waitUntil(
        () => root.querySelector('[data-test-id="import-issue-action"]') !== null,
        'the finding with its action'
      )
      const finding = root
        .querySelector('[data-test-id="import-issue-action"]')!
        .closest('[data-test-id="import-issue-notes"]')!
      expect(finding.textContent).toContain(
        '1 row files under Office, which is set to Excluded from totals here, but that category counts in your totals and charts. The import does not change it: turn on Exclude from totals & charts for Office to keep it out.'
      )
      const button = root.querySelector<HTMLButtonElement>('[data-test-id="import-issue-action"]')!
      expect(button.textContent).toBe('Turn it on')
      // The dry run never changed it.
      expect(Boolean((await category('Office'))?.exclude_from_totals)).toBe(false)
      button.click()
      await waitUntil(
        () => !flow.previewIssues().some((issue) => issue.kind === 'excluded_counted'),
        'the preview read again'
      )
      expect(root.querySelector('[data-test-id="import-issue-action"]')).toBeNull()
      expect(await category('Office')).toMatchObject({ id: officeId, exclude_from_totals: true })
    } finally {
      unmount()
    }
  })

  it('after the import: the card offers it, and says so once it is on', async () => {
    await upload()
    flow.handleCategoryTypeToggle('Office', 'excluded')
    await flow.goToPreview()
    await flow.handleImport('all')
    await waitUntil(() => !flow.loading(), 'the import')
    expect(summaries).toHaveLength(1)
    const [issue] = summaries[0].excluded ?? []
    expect(issue).toMatchObject({
      kind: 'excluded_counted',
      category: { id: officeId, name: 'Office' },
      message:
        '1 row was filed under Office, which was set to Excluded from totals, but that category counts in your totals and charts. The import did not change it: turn on Exclude from totals & charts for Office to keep it out.',
    })
    expect(Boolean((await category('Office'))?.exclude_from_totals)).toBe(false)

    const { ImportAfter } = await import('../ImportAfter')
    const after = {
      text: summaries[0].text,
      imported: summaries[0].imported,
      scan: false,
      sheet: null,
      importId: summaries[0].importId,
      leftOut: 0,
      excluded: summaries[0].excluded,
    }
    const { root, unmount } = mount(() => (
      <ImportAfter after={after} touched={[]} onScan={() => {}} onDismiss={() => {}} />
    ))
    try {
      const row = root.querySelector('[data-test-id="import-after-excluded"]')!
      expect(row.querySelector('h3')?.textContent).toBe('Excluded from totals')
      const button = root.querySelector<HTMLButtonElement>('[data-test-id="import-after-turn-on"]')!
      expect(button.textContent).toBe('Turn it on')
      button.click()
      await waitUntil(
        () => root.querySelector('[data-test-id="import-after-excluded-on"]') !== null,
        'the switch saved'
      )
      expect(root.querySelector('[data-test-id="import-after-excluded-on"]')!.textContent).toBe(
        'Exclude from totals & charts is on for Office. Its rows are out of your totals and charts.'
      )
      expect(root.querySelector('[data-test-id="import-after-turn-on"]')).toBeNull()
      expect(await category('Office')).toMatchObject({ exclude_from_totals: true })
    } finally {
      unmount()
    }
  })
})

describe('what the card says about held sub-account rows', () => {
  it('passes the finding on, after the pairs', () => {
    const held = {
      kind: 'sub_account_held',
      group: 'read_differently',
      rows: [0],
      names: ['Revolut'],
      message: 'One row was held.',
    }
    expect(mirroredAfterImport([held], 0, 0)).toBe('One row was held.')
    expect(mirroredAfterImport([held], 0, 1)).toBe(
      '1 pair of rows may be one move recorded twice, but not surely enough to link on its own. Both rows came in as they are, and the pair waits in the transfers to check. One row was held.'
    )
  })
})
