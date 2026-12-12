import { createRoot } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../../core/appStore'
import { loadCategoryRules } from '../../../core/bankImport'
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
})
