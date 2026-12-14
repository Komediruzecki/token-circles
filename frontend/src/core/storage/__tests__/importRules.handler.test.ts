import { beforeEach, describe, expect, it } from 'vitest'
import { BANK_IMPORT_RULES_SCHEMA } from '../../../../../shared/bankImport/rulesSpec'
import { bankImportRulesKey, getDB, IndexedDBAdapter } from '../idb'
import { routeApiRequest } from '../localApiRouter'

const adapter = new IndexedDBAdapter()

async function req(path: string, init?: RequestInit) {
  return routeApiRequest(`http://localhost${path}`, init)
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Main', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('profiles', { id: 2, name: 'Second', created_at: '2026-01-01T00:00:00.000Z' })
})

describe('local-first /api/import-rules', () => {
  it('saves, merges CSV with dry-run, exports JSON/CSV, isolates profiles, and never leaks into settings', async () => {
    const put = await req('/api/import-rules', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': '1' },
      body: JSON.stringify({
        version: 1,
        mode: 'extend',
        baseGroup: 'croatian',
        categoryRules: [{ category: 'Company', keywords: ['acme saas'] }],
        transferRules: { ownAccounts: ['Main'], keywords: [], counterparts: { '1111': 'Main' } },
      }),
    })
    expect(put.status).toBe(200)
    expect(((await put.json()) as any).hasStoredRules).toBe(true)

    // Must not leak into generic settings reads.
    const settings = await adapter.getSettings()
    expect(Object.keys(settings).some((k) => k.includes('bank_import_rules'))).toBe(false)

    // Profile 2 remains untouched.
    const p2 = (await (
      await req('/api/import-rules', { headers: { 'X-Profile-Id': '2' } })
    ).json()) as any
    expect(p2.hasStoredRules).toBe(false)

    // Dry-run CSV merge then commit.
    const dry = (await (
      await req('/api/import-rules/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': '1' },
        body: JSON.stringify({ strategy: 'merge', dryRun: true, csv: 'Tax,porez\n' }),
      })
    ).json()) as any
    expect(dry.diff.addedCategories).toEqual(['Tax'])

    const commit = (await (
      await req('/api/import-rules/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': '1' },
        body: JSON.stringify({ strategy: 'merge', csv: 'Tax,porez\n' }),
      })
    ).json()) as any
    expect(commit.rules.customCategoryRuleCount).toBe(2)

    // Export JSON + CSV.
    const exp = (await (
      await req('/api/import-rules/export', { headers: { 'X-Profile-Id': '1' } })
    ).json()) as any
    expect(exp.$schema).toBe(BANK_IMPORT_RULES_SCHEMA)
    expect(exp.categoryRules).toHaveLength(2)

    const csv = await (
      await req('/api/import-rules/export?format=csv', { headers: { 'X-Profile-Id': '1' } })
    ).text()
    expect(csv).toContain('Tax,porez')
  })

  it('round-trips through exportData/importData, stays on a profile reset and goes with the profile', async () => {
    await req('/api/import-rules', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': '1' },
      body: JSON.stringify({
        version: 1,
        mode: 'extend',
        baseGroup: 'worldwide',
        categoryRules: [{ category: 'Company', keywords: ['backup-tool'] }],
        transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
      }),
    })

    const exported = await adapter.exportData([1])
    expect(exported.bankImportRules).toHaveLength(1)
    expect(exported.bankImportRules?.[0]).toMatchObject({ baseGroup: 'worldwide' })

    // Clearing profile 1 keeps its bank-import rules (maff, 14 Dec): the next import reads its rows
    // as the last one did. Deleting the profile deletes them.
    await adapter.clearProfileData([1], { deleteProfiles: false })
    const db = await getDB()
    expect(await db.get('settings', bankImportRulesKey(1))).toMatchObject({
      value: { spec: { baseGroup: 'worldwide' } },
    })
    await adapter.clearProfileData([1], { deleteProfiles: true })
    expect(await db.get('settings', bankImportRulesKey(1))).toBeUndefined()

    // Restoring the backup puts the rules back under the restored profile.
    await adapter.importData(exported)
    const restored = (await (await req('/api/import-rules')).json()) as any
    expect(restored.hasStoredRules).toBe(true)
    expect(restored.baseGroup).toBe('worldwide')
    expect(restored.categoryRules).toEqual([{ category: 'Company', keywords: ['backup-tool'] }])
  })
})
