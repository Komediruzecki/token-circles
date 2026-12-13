/**
 * The sheet parts of a profile's rule set in local-first (nameRoles, accountTypes, handling):
 * stored in IndexedDB with the keyword rules, kept when a save does not send them, carried by
 * backups, and read by importExecute. The Worker mirror is worker/test/import-rules-planner.test.ts.
 * Every name and amount here is invented.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { getDB, IndexedDBAdapter } from '../idb'
import { routeApiRequest } from '../localApiRouter'
import { importExecute } from '../localHandlers'

const adapter = new IndexedDBAdapter()
const JSON_HEADERS = { 'Content-Type': 'application/json', 'X-Profile-Id': '1' }

async function req(path: string, init?: RequestInit) {
  return routeApiRequest(`http://localhost${path}`, init)
}

async function putRules(body: unknown): Promise<Record<string, any>> {
  const res = await req('/api/import-rules', {
    method: 'PUT',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  })
  expect(res.status).toBe(200)
  return (await res.json()) as Record<string, any>
}

const RULES = {
  version: 1,
  nameRoles: { Brokerage: 'account', Refunds: 'income' },
  accountTypes: { Brokerage: 'investment' },
  handling: { mirroredMoves: 'keep-one' },
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Main', created_at: '2026-01-01T00:00:00.000Z' })
})

describe('local-first /api/import-rules with the sheet parts', () => {
  it('stores them, keeps them through a keyword-only save and a reset, and clears an empty one', async () => {
    expect(await putRules(RULES)).toMatchObject({
      nameRoles: { Brokerage: 'account', Refunds: 'income' },
      accountTypes: { Brokerage: 'ib' },
      handling: { mirroredMoves: 'keep-one' },
    })
    const afterEditor = await putRules({
      version: 1,
      mode: 'extend',
      baseGroup: 'worldwide',
      categoryRules: [{ category: 'Pets', keywords: ['vet clinic'] }],
      transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
    })
    expect(afterEditor.categoryRules).toEqual([{ category: 'Pets', keywords: ['vet clinic'] }])
    expect(afterEditor.nameRoles).toEqual({ Brokerage: 'account', Refunds: 'income' })

    const exported = (await (await req('/api/import-rules/export')).json()) as Record<string, any>
    expect(exported.handling).toEqual({ mirroredMoves: 'keep-one' })

    const reset = (await (
      await req('/api/import-rules', { method: 'DELETE', headers: { 'X-Profile-Id': '1' } })
    ).json()) as Record<string, any>
    expect(reset.categoryRules).toEqual([])
    expect(reset.nameRoles).toEqual({ Brokerage: 'account', Refunds: 'income' })

    const cleared = await putRules({ version: 1, nameRoles: {} })
    expect(cleared).not.toHaveProperty('nameRoles')
    expect(cleared.accountTypes).toEqual({ Brokerage: 'ib' })
  })

  it('imports a rule file with the parts in one step and carries them through a backup', async () => {
    const applied = (await (
      await req('/api/import-rules/import', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ spec: RULES, strategy: 'merge' }),
      })
    ).json()) as Record<string, any>
    expect(applied.diff).toMatchObject({ nameRolesChanged: 2, handlingChanged: ['mirroredMoves'] })

    const exported = await adapter.exportData([1])
    expect(exported.bankImportRules?.[0]).toMatchObject({
      nameRoles: { Brokerage: 'account', Refunds: 'income' },
      accountTypes: { Brokerage: 'ib' },
    })
    await adapter.clearProfileData([1], { deleteProfiles: false })
    await adapter.importData(exported)
    const restored = (await (await req('/api/import-rules')).json()) as Record<string, any>
    expect(restored.handling).toEqual({ mirroredMoves: 'keep-one' })
    expect(restored.accountTypes).toEqual({ Brokerage: 'ib' })
  })
})

const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 }

describe('importExecute reads the rule set', () => {
  // One move from Checking to Jar, recorded from both accounts' statements a day apart.
  const MOVE_TWICE = [
    ['2026-03-01', 'Card payment JAR', '-50.00', 'Jar', 'Checking', 'Expense'],
    ['2026-03-02', 'Top-up from Checking', '50.00', 'Jar', 'Checking', 'Transfer'],
  ]
  const TYPES = { Jar: 'account', Checking: 'account' }

  it('imports both rows of each pair when the rule set says keep-both, unless the request says otherwise', async () => {
    await putRules({ version: 1, handling: { mirroredMoves: 'keep-both' } })
    const preview = (await (
      await importExecute({
        rows: MOVE_TWICE,
        mapping: MAPPING,
        categoryTypes: TYPES,
        dry_run: true,
      })
    ).json()) as Record<string, any>
    expect(preview).toMatchObject({ imported: 2, linked: 0, linked_indices: [] })
    expect(preview.handling.mirroredMoves).toBe('keep-both')

    const linked = (await (
      await importExecute({
        rows: MOVE_TWICE,
        mapping: MAPPING,
        categoryTypes: TYPES,
        dry_run: true,
        handling: { mirroredMoves: 'link' },
      })
    ).json()) as Record<string, any>
    expect(linked).toMatchObject({ imported: 1, linked: 1, linked_indices: [0] })
  })

  it('reads keep-one in the rule set, the setting before linking, as link', async () => {
    await putRules({ version: 1, handling: { mirroredMoves: 'keep-one' } })
    const preview = (await (
      await importExecute({
        rows: MOVE_TWICE,
        mapping: MAPPING,
        categoryTypes: TYPES,
        dry_run: true,
      })
    ).json()) as Record<string, any>
    expect(preview).toMatchObject({ imported: 1, linked: 1, linked_indices: [0] })
    expect(preview.handling.mirroredMoves).toBe('link')
  })

  it('creates the accounts the rule set names with its types, beside a category of the same name', async () => {
    const db = await getDB()
    // A new profile's default income category can share its name with the person's account.
    await db.add('categories', { name: 'Brokerage', type: 'income', profile_id: 1 })
    await putRules(RULES)
    const rows = [
      ['2026-03-01', 'Pay in', '-200.00', 'Brokerage', 'Checking', 'Expense'],
      ['2026-03-02', 'Move more', '-100.00', 'Brokerage', 'Checking', 'Transfer'],
    ]
    const res = await importExecute({
      rows,
      mapping: MAPPING,
      categoryTypes: { Checking: 'account', Brokerage: 'account' },
    })
    expect(res.status).toBe(200)
    const accounts = (await db.getAllFromIndex('accounts', 'by_profile', 1)) as Array<{
      name: string
      type: string
    }>
    expect(accounts.map((a) => [a.name, a.type]).sort()).toEqual([
      ['Brokerage', 'ib'],
      ['Checking', 'giro'],
    ])
    const txns = (await db.getAllFromIndex('transactions', 'by_profile', 1)) as Array<{
      type: string
    }>
    expect(txns.map((t) => t.type)).toEqual(['transfer', 'transfer'])
  })
})
