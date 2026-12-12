import { createRoot } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildPersonalRulesSpec,
  formatCategoryRulesCsv,
} from '../../../../../shared/bankImport/rulesSpec'
import { setPage } from '../../../core/appStore'
import { loadCategoryRules, rulesForGroup } from '../../../core/bankImport'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import type { ImportFlow } from '../importFlow'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../BankRulesEditor'),
    import('../importFlow'),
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
  await db.add('profiles', { id: 1, name: 'Main', created_at: '2026-01-01T00:00:00.000Z' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

async function openEditor(): Promise<ImportFlow> {
  setPage('import')
  const { BankRulesEditor } = await import('../BankRulesEditor')
  const { createImportFlow } = await import('../importFlow')
  let flow!: ImportFlow
  dispose = createRoot((disposeRoot) => {
    flow = createImportFlow({ initialTab: 'bank-imports' })
    flow.init()
    flow.setShowBankRules(true)
    const unmount = render(() => <BankRulesEditor flow={flow} />, host)
    return () => {
      unmount()
      disposeRoot()
    }
  })
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="bank-rules-sync-summary"]')).not.toBeNull()
  })
  return flow
}

describe('BankRulesEditor synced rules, legacy migration, and JSON/CSV import', () => {
  it('offers one-click migration when legacy localStorage edits exist and syncs them', async () => {
    localStorage.setItem(
      'bankImportCategoryRules:1',
      JSON.stringify([{ category: 'Legacy', keywords: ['old-shop'] }])
    )
    await openEditor()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="bank-rules-legacy-banner"]')).not.toBeNull()
    })
    host.querySelector<HTMLButtonElement>('[data-test-id="bank-rules-sync-legacy"]')!.click()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="bank-rules-legacy-banner"]')).toBeNull()
      expect(host.querySelector('[data-test-id="bank-rules-sync-summary"]')?.textContent).toContain(
        '1 custom rule'
      )
    })
  })

  it('previews a JSON rules import with dry-run diff and applies it to the editor', async () => {
    const flow = await openEditor()
    const sampleJson = JSON.stringify({
      version: 1,
      mode: 'extend',
      baseGroup: 'croatian',
      categoryRules: [{ category: 'Company', keywords: ['acme cloud', 'acme tool'] }],
      transferRules: { ownAccounts: ['Main'], keywords: [], counterparts: { '1111': 'Main' } },
    })

    const preview = await flow.previewBankRulesImport(sampleJson, 'personal.json', 'merge')
    expect(preview.ok).toBe(true)
    if (!preview.ok) return
    expect(preview.data.diff.addedCategories).toEqual(['Company'])
    expect(preview.data.diff.addedKeywords).toBe(2)

    const applied = await flow.applyBankRulesImport(sampleJson, 'personal.json', 'merge')
    expect(applied.ok).toBe(true)
    expect(loadCategoryRules().some((r) => r.category === 'Company')).toBe(true)
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="bank-rules-sync-summary"]')?.textContent).toContain(
        '1 custom rule'
      )
    })
  })

  it('preserves extend mode when adding personal rules, renders the export/import guide, and guards CSV formulas', async () => {
    const flow = await openEditor()

    // Inline collapsible guide explains Extend vs Replace and JSON/CSV workflows.
    const guide = host.querySelector('[data-test-id="bank-rules-guide"]')
    expect(guide?.textContent).toContain('How rules export & import work')
    expect(guide?.textContent).toContain('Extend vs. Replace')
    expect(guide?.textContent).toContain('JSON vs. CSV')

    // Adding a custom rule in the browser editor MUST stay in extend mode (storing only the delta).
    flow.setCategoryRuleDraft([
      ...flow.categoryRuleDraft,
      { category: 'Pets', keywords: 'petshop, vetclinic' },
    ])
    const saveOutcome = await flow.saveBankRules()
    expect(saveOutcome.ok).toBe(true)

    await vi.waitFor(() => {
      const summary = host.querySelector('[data-test-id="bank-rules-sync-summary"]')?.textContent
      expect(summary).toContain('Extend built-in')
      expect(summary).toContain('1 custom rule')
    })

    // Removing a built-in rule explicitly falls back to replace mode so deletions persist.
    const builtIn = rulesForGroup('croatian')
    const reduced = builtIn.slice(1)
    const replaceSpec = buildPersonalRulesSpec(
      reduced,
      { ownAccounts: [], keywords: [], counterparts: {} },
      'croatian'
    )
    expect(replaceSpec.mode).toBe('replace')

    // CSV export neutralizes leading spreadsheet formula characters.
    const csv = formatCategoryRulesCsv([{ category: '=SUM(A1)', keywords: ['+cmd', 'normal'] }])
    expect(csv).toContain("'=SUM(A1),'+cmd")
  })

  it('detects conflicts between stored rules and custom local rules instead of silently overwriting', async () => {
    // Seed stored rules in IndexedDB via first session, then plant differing custom localStorage rules.
    const firstFlow = await openEditor()
    const seedJson = JSON.stringify({
      version: 1,
      mode: 'extend',
      baseGroup: 'croatian',
      categoryRules: [{ category: 'ServerCat', keywords: ['server-merchant'] }],
      transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
    })
    expect((await firstFlow.applyBankRulesImport(seedJson, 'seed.json', 'merge')).ok).toBe(true)
    dispose?.()
    dispose = undefined

    // Simulate another device or unsynced local edits differing from the stored rules.
    localStorage.setItem(
      'bankImportCategoryRules:1',
      JSON.stringify([
        ...rulesForGroup('croatian'),
        { category: 'LocalOnlyCat', keywords: ['local-only-shop'] },
      ])
    )

    await openEditor()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="bank-rules-conflict-banner"]')).not.toBeNull()
    })

    // Local rules were NOT wiped before the user chose.
    expect(loadCategoryRules().some((r) => r.category === 'LocalOnlyCat')).toBe(true)

    // Clicking "Merge local rules" merges both cleanly.
    host.querySelector<HTMLButtonElement>('[data-test-id="bank-rules-conflict-merge"]')!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="bank-rules-conflict-banner"]')).toBeNull()
      const categories = loadCategoryRules().map((r) => r.category)
      expect(categories).toContain('ServerCat')
      expect(categories).toContain('LocalOnlyCat')
    })
  })
})
