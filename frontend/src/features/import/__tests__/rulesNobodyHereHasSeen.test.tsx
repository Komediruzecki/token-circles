/**
 * A save of the bank import rules never replaces stored rules this device has not seen.
 *
 * The rules are one record, sent whole. A save went out from the copy on this device whatever the
 * device knew of the stored ones: where their read had failed (a new phone, a weak signal) it sent
 * the built-in rules plus one edit over all of the person's own, and a tab left open undid what
 * another device had saved since. The save reads them first now, and rules it has not seen ask
 * which to keep, as an edit on two devices always did. The flow runs for real, with the
 * local-first router behind it.
 */
import { createRoot } from 'solid-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFetch } from '../../../core/apiFetch'
import { setPage } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import type { BankImportRulesSpec } from '../../../../../shared/bankImport/rulesSpec'
import type * as ApiFetchModule from '../../../core/apiFetch'
import type { ImportFlow } from '../importFlow'

/** On, every read of the stored rules fails. Their writes still arrive, as they did. */
const outage = vi.hoisted(() => ({ reads: false, writes: [] as string[] }))

vi.mock('../../../core/apiFetch', async (importOriginal) => {
  const real = await importOriginal<typeof ApiFetchModule>()
  const apiFetchHere: typeof real.apiFetch = (input, init) => {
    const rules = typeof input === 'string' && input.startsWith('/api/import-rules')
    const method = init?.method ?? 'GET'
    if (rules && method !== 'GET') outage.writes.push(`${method} ${input as string}`)
    if (rules && method === 'GET' && outage.reads) {
      return Promise.resolve(new Response('{"error":"Sample failure"}', { status: 500 }))
    }
    return real.apiFetch(input, init)
  }
  return { ...real, apiFetch: apiFetchHere }
})

const rulesWith = (keywords: string[]): BankImportRulesSpec => ({
  version: 1,
  mode: 'extend',
  baseGroup: 'croatian',
  categoryRules: [{ category: 'Groceries', keywords }],
  transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
})

let dispose: (() => void) | undefined

async function store(spec: BankImportRulesSpec) {
  const saved = await apiFetch('/api/import-rules', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': '1' },
    body: JSON.stringify(spec),
  })
  expect(saved.ok).toBe(true)
}

/** Every keyword the stored rules hold for an import now. */
async function storedKeywords(): Promise<string[]> {
  const reads = outage.reads
  outage.reads = false
  const res = await apiFetch('/api/import-rules', { headers: { 'X-Profile-Id': '1' } })
  outage.reads = reads
  const data = (await res.json()) as {
    effectiveCategoryRules: Array<{ keywords: string[] }>
  }
  return data.effectiveCategoryRules.flatMap((rule) => rule.keywords)
}

beforeAll(async () => {
  await Promise.all([import('../importFlow'), import('../../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  outage.reads = false
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const name of Array.from(db.objectStoreNames)) await db.clear(name)
  await (db as unknown as { add(s: string, r: unknown): Promise<unknown> }).add('profiles', {
    id: 1,
    name: 'Home',
    created_at: '2026-01-01T00:00:00.000Z',
  })
  await store(rulesWith(['test corner shop']))
  outage.writes = []
})

afterEach(() => {
  dispose?.()
  dispose = undefined
})

async function openFlow(): Promise<ImportFlow> {
  setPage('import')
  const { createImportFlow } = await import('../importFlow')
  let flow!: ImportFlow
  dispose = createRoot((disposeRoot) => {
    flow = createImportFlow({ initialTab: 'bank-imports' })
    flow.init()
    return disposeRoot
  })
  if (outage.reads) await new Promise((done) => setTimeout(done, 0))
  else
    await vi.waitFor(() => {
      expect(flow.syncedRulesMeta()).not.toBeNull()
    })
  return flow
}

const addKeyword = (flow: ImportFlow, keyword: string) => {
  flow.setCategoryRuleDraft((drafts) =>
    drafts.map((draft) =>
      draft.category === 'Shopping'
        ? { ...draft, keywords: `${draft.keywords}, ${keyword}` }
        : draft
    )
  )
}

const whyNot = (outcome: Awaited<ReturnType<ImportFlow['saveBankRules']>>) =>
  outcome.ok ? null : outcome.says()

describe('a device that could not read the stored rules', () => {
  it('sends nothing over them, and asks once it has read them', async () => {
    outage.reads = true
    const flow = await openFlow()
    addKeyword(flow, 'test own keyword')

    expect(whyNot(await flow.saveBankRules())).toBe(
      'Rules were saved locally, but syncing failed. Try again.'
    )
    expect(outage.writes).toEqual([])

    outage.reads = false
    expect(whyNot(await flow.saveBankRules())).toBe(
      'Other rules are stored for this profile. Choose above which to keep.'
    )
    expect(flow.rulesConflict()).not.toBeNull()
    expect(outage.writes).toEqual([])
    expect(await storedKeywords()).toContain('test corner shop')

    // Merge keeps both.
    expect(await flow.mergeLocalRulesIntoServer()).toEqual({ ok: true })
    const now = await storedKeywords()
    expect(now).toContain('test corner shop')
    expect(now).toContain('test own keyword')
  })
})

describe('a tab left open while another device saved', () => {
  it('asks before its next save replaces them', async () => {
    const flow = await openFlow()
    await store(rulesWith(['test corner shop', 'test night market']))
    outage.writes = []

    addKeyword(flow, 'test own keyword')
    expect(await flow.saveBankRules()).toMatchObject({ ok: false })
    expect(flow.rulesConflict()).not.toBeNull()
    expect(outage.writes).toEqual([])
    expect(await storedKeywords()).toContain('test night market')
  })
})

describe('a device whose rules are the stored ones', () => {
  it('saves its edits without a question, one after the other', async () => {
    const flow = await openFlow()
    addKeyword(flow, 'test first')
    expect(await flow.saveBankRules()).toEqual({ ok: true })
    addKeyword(flow, 'test second')
    expect(await flow.saveBankRules()).toEqual({ ok: true })

    expect(flow.rulesConflict()).toBeNull()
    expect(outage.writes).toEqual(['PUT /api/import-rules', 'PUT /api/import-rules'])
    const now = await storedKeywords()
    for (const keyword of ['test corner shop', 'test first', 'test second']) {
      expect(now).toContain(keyword)
    }
  })
})
