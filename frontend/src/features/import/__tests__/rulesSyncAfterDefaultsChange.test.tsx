/**
 * A release that changes a built-in keyword asks nothing of a device that never edited its rules.
 *
 * The device keeps the account's effective rules (importFlow.ts, applyServerRulesLocally). An
 * account in mode extend gets new effective rules whenever the built-in ones change, as 6.0.1's
 * bounded keywords do ('plaća' became '[plaća]'), and comparing the device's copy with them read
 * that as an edit: the person was asked to settle a conflict nobody made, and keeping the device's
 * side would have frozen the old keywords into the account. The flow runs for real, with the
 * local-first router behind it.
 */
import { createRoot } from 'solid-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveEffectiveRules } from '../../../../../shared/bankImport/rulesSpec'
import { apiFetch } from '../../../core/apiFetch'
import { setPage } from '../../../core/appStore'
import croatian600 from '../../../core/bankImport/__tests__/fixtures/built-in-rules-croatian-v6.0.0.json'
import { loadCategoryRules } from '../../../core/bankImport/rulesStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import type * as CategoryRulesModule from '../../../../../shared/bankImport/categoryRules'
import type { BankImportRulesSpec } from '../../../../../shared/bankImport/rulesSpec'
import type { CategoryRuleSet } from '../../../../../shared/bankImport/types'
import type { ImportFlow } from '../importFlow'

/** On, the built-in rules hold one more keyword, as a later release's would. */
const release = vi.hoisted(() => ({ on: false }))
const RELEASE_KEYWORD = 'test later built-in'

vi.mock('../../../../../shared/bankImport/categoryRules', async (importOriginal) => {
  const real = await importOriginal<typeof CategoryRulesModule>()
  return {
    ...real,
    rulesForGroup: (id: string | null | undefined) => {
      const rules = real.rulesForGroup(id)
      if (!release.on) return rules
      return rules.map((rule, i) =>
        i === 0 ? { ...rule, keywords: [...rule.keywords, RELEASE_KEYWORD] } : rule
      )
    },
  }
})

/** The account's own rules: the built-in Croatian rules, and one keyword of its own. */
const SPEC: BankImportRulesSpec = {
  version: 1,
  mode: 'extend',
  baseGroup: 'croatian',
  categoryRules: [{ category: 'Groceries', keywords: ['test corner shop'] }],
  transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
}

let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../importFlow'), import('../../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  release.on = false
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await (db as unknown as { add(s: string, r: unknown): Promise<unknown> }).add('profiles', {
    id: 1,
    name: 'Home',
    created_at: '2026-01-01T00:00:00.000Z',
  })
  const saved = await apiFetch('/api/import-rules', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': '1' },
    body: JSON.stringify(SPEC),
  })
  expect(saved.ok).toBe(true)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
})

/** This device as 6.0.0 left it: the account's rules as 6.0.0's built-in rules resolved them. */
function deviceFrom600(rules: CategoryRuleSet = earlierEffective()) {
  localStorage.setItem('bankImportRuleGroup:1', 'croatian')
  localStorage.setItem('bankImportCategoryRules:1', JSON.stringify(rules))
  localStorage.setItem(
    'bankImportTransferRules:1',
    JSON.stringify(resolveEffectiveRules(SPEC, croatian600 as CategoryRuleSet).transferRules)
  )
}

function earlierEffective(): CategoryRuleSet {
  return resolveEffectiveRules(SPEC, croatian600 as CategoryRuleSet).categoryRules
}

async function openFlow(): Promise<ImportFlow> {
  setPage('import')
  const { createImportFlow } = await import('../importFlow')
  let flow!: ImportFlow
  dispose = createRoot((disposeRoot) => {
    flow = createImportFlow({ initialTab: 'bank-imports' })
    flow.init()
    return disposeRoot
  })
  await vi.waitFor(() => {
    expect(flow.syncedRulesMeta()).not.toBeNull()
  })
  return flow
}

const keywords = (rules: CategoryRuleSet) => rules.flatMap((rule) => rule.keywords)

describe('a device that synced on 6.0.0 and edited nothing', () => {
  it('takes the new built-in rules without a question and keeps the account keyword', async () => {
    // The 6.0.0 copy still holds the plain trap keyword.
    expect(keywords(earlierEffective())).toContain('plaća')
    deviceFrom600()
    const flow = await openFlow()

    expect(flow.rulesConflict()).toBeNull()
    const now = keywords(loadCategoryRules())
    expect(now).toContain('[plaća]')
    expect(now).not.toContain('plaća')
    expect(now).toContain('test corner shop')
  })

  it('still asks when the device holds an edit the account does not have', async () => {
    const edited = earlierEffective().map((rule) =>
      rule.category === 'Groceries'
        ? { ...rule, keywords: [...rule.keywords, 'test bakery'] }
        : rule
    )
    deviceFrom600(edited)
    const flow = await openFlow()

    expect(flow.rulesConflict()).not.toBeNull()
  })
})

describe('a device that synced on this release', () => {
  it('asks only once its own copy differs from what the account last gave it', async () => {
    const first = await openFlow()
    expect(first.rulesConflict()).toBeNull()
    dispose?.()
    expect((await openFlow()).rulesConflict()).toBeNull()
    dispose?.()

    const edited = loadCategoryRules().map((rule) =>
      rule.category === 'Groceries'
        ? { ...rule, keywords: [...rule.keywords, 'test bakery'] }
        : rule
    )
    localStorage.setItem('bankImportCategoryRules:1', JSON.stringify(edited))
    expect((await openFlow()).rulesConflict()).not.toBeNull()
  })
})

describe('a device that saved its own edit', () => {
  it('takes a later release without a question and keeps its keyword', async () => {
    const flow = await openFlow()
    expect(flow.rulesConflict()).toBeNull()
    flow.setCategoryRuleDraft((drafts) =>
      drafts.map((draft) =>
        draft.category === 'Shopping'
          ? { ...draft, keywords: `${draft.keywords}, test own keyword` }
          : draft
      )
    )
    expect(await flow.saveBankRules()).toEqual({ ok: true })
    dispose?.()

    release.on = true
    const later = await openFlow()
    expect(later.rulesConflict()).toBeNull()
    const now = keywords(loadCategoryRules())
    expect(now).toContain(RELEASE_KEYWORD)
    expect(now).toContain('test own keyword')
    expect(now).toContain('test corner shop')
  })

  it('after switching the mapping group, takes a later release without a question', async () => {
    const flow = await openFlow()
    flow.switchRuleGroup('worldwide')
    await vi.waitFor(async () => {
      const res = await apiFetch('/api/import-rules', { headers: { 'X-Profile-Id': '1' } })
      expect(((await res.json()) as { baseGroup: string }).baseGroup).toBe('worldwide')
    })
    dispose?.()

    release.on = true
    const later = await openFlow()
    expect(later.rulesConflict()).toBeNull()
    expect(keywords(loadCategoryRules())).toContain(RELEASE_KEYWORD)
  })
})
