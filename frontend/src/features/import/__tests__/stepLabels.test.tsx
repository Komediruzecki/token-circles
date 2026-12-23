/**
 * What names the boxes and the pills on Map columns and Preview: each box carries its label inside
 * (FloatingInput), an account's boxes are named with their account, and the preview's pills need no
 * word in front of them. Through the real local-first router. Every name and amount is invented.
 */
import { createRoot } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import type { JSX } from 'solid-js'
import type { ImportFlow } from '../importFlow'

let flow: ImportFlow
let dispose: () => void
let unmount: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../importFlow'),
    import('../ImportMappingStep'),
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
  const { createImportFlow } = await import('../importFlow')
  createRoot((done) => {
    dispose = done
    flow = createImportFlow({ initialTab: 'file-upload', autoResetAfterImport: false })
  })
  await upload()
})

afterEach(() => {
  unmount?.()
  unmount = undefined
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

// The last row is there twice, so the preview has a group of its own to filter by.
const CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  '2026-10-01,Pay,2000,Salary,Main account,Income',
  '2026-10-02,Market,30,Groceries,Second account,Expense',
  '2026-10-03,Printer ink,35,,Main account,Expense',
  '2026-10-03,Printer ink,35,,Main account,Expense',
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

function mount(view: () => JSX.Element): HTMLElement {
  const root = document.createElement('div')
  document.body.appendChild(root)
  unmount = render(view, root)
  return root
}

/** The input a label with these words names, inside `within`. */
function boxNamed(within: Element, words: string): HTMLInputElement {
  const label = [...within.querySelectorAll('label')].find((l) => l.textContent === words)
  const input = label?.control
  if (!(input instanceof HTMLInputElement)) throw new Error(`no box is named "${words}"`)
  return input
}

function type(input: HTMLInputElement, value: string, event: 'input' | 'change'): void {
  input.value = value
  input.dispatchEvent(new Event(event, { bubbles: true }))
}

describe('Map columns', () => {
  it("names each account's boxes, grouped under the account", async () => {
    const { ImportMappingStep } = await import('../ImportMappingStep')
    const root = mount(() => <ImportMappingStep flow={flow} />)
    const group = root.querySelector('[role="group"][aria-label="Second account"]')!
    expect(group.querySelector('select')!.getAttribute('aria-label')).toBe('Account type')

    type(boxNamed(group, 'Start date'), '2026-09-15', 'change')
    type(boxNamed(group, 'Starting balance (EUR)'), '1.150,50', 'input')
    expect(flow.accountBalanceDates()['Second account']).toBe('2026-09-15')
    expect(flow.accountBalances()['Second account']).toBe('1.150,50')
    // Neither reached the other account.
    expect(flow.accountBalanceDates()['Main account'] ?? '').toBe('')
    expect(flow.accountBalances()['Main account'] ?? '').toBe('')
  })

  it("fills every account's start date from the one above, which explains itself", async () => {
    const { ImportMappingStep } = await import('../ImportMappingStep')
    const root = mount(() => <ImportMappingStep flow={flow} />)
    type(boxNamed(root, 'Tracking start date'), '2026-09-30', 'change')
    for (const name of ['Main account', 'Second account']) {
      const group = root.querySelector(`[role="group"][aria-label="${name}"]`)!
      expect(boxNamed(group, 'Start date').value).toBe('2026-09-30')
    }
    root.querySelector<HTMLElement>('[data-test-id="import-tracking-start-info"]')!.click()
    await waitUntil(
      () => document.querySelector('[role="tooltip"]') !== null,
      'the explanation to open'
    )
    expect(document.querySelector('[role="tooltip"]')!.textContent).toContain(
      'It fills the start date of every account below.'
    )
  })
})

describe('Preview', () => {
  it('lets the pills say what the table shows', async () => {
    await flow.goToPreview()
    const { ImportPreviewStep } = await import('../ImportPreviewStep')
    const root = mount(() => <ImportPreviewStep flow={flow} />)
    const pills = root.querySelector('[data-test-id="import-preview-filter"]')!
    expect(pills.getAttribute('role')).toBe('group')
    expect(pills.getAttribute('aria-label')).toBe('Rows shown')
    const words = [...pills.querySelectorAll('button')].map((b) => b.textContent)
    expect(words.length).toBeGreaterThan(1)
    // Nothing in the bar but its pills.
    expect(pills.textContent).toBe(words.join(''))
  })

  it('names the two ends of the period, and Clear empties both', async () => {
    await flow.goToPreview()
    const { ImportPreviewStep } = await import('../ImportPreviewStep')
    const root = mount(() => <ImportPreviewStep flow={flow} />)
    const period = root.querySelector('[role="group"][aria-label="Date range"]')!
    const clear = () =>
      period.querySelector<HTMLElement>('[data-test-id="import-date-range-clear"]')
    expect(clear()).toBeNull()

    type(boxNamed(period, 'From'), '2026-10-02', 'input')
    expect(flow.importStartDate()).toBe('2026-10-02')
    expect(period.querySelector('[data-test-id="import-date-range-skipped"]')!.textContent).toBe(
      '1 of 4 rows outside this range will be skipped'
    )
    type(boxNamed(period, 'To'), '2026-10-02', 'input')
    expect(flow.importEndDate()).toBe('2026-10-02')

    clear()!.click()
    expect(boxNamed(period, 'From').value).toBe('')
    expect(boxNamed(period, 'To').value).toBe('')
    expect(clear()).toBeNull()
    expect(period.querySelector('[data-test-id="import-date-range-skipped"]')).toBeNull()
  })
})
