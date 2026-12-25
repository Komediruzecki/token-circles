/**
 * What a change to the bank rules answers with when it fails: each sentence in English, and another one
 * in the test language. The editor's own words are in importRulesAndSheetsTexts.test.tsx. Invented names.
 */
import { createRoot } from 'solid-js'
import { describe, expect, it, vi } from 'vitest'
import { Refusal, serverNowSays, serverSays } from '../../../__tests__/fakeServer'
import { setTheStage, settle } from '../../../__tests__/scenes'
import { openProfile } from '../../../core/apiProfileScope'
import { openLanguage } from '../../../core/language'
import { createImportFlow } from '../importFlow'
import type { Answer } from '../../../__tests__/fakeServer'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

setTheStage({ now: new Date(2026, 11, 22, 12) })

/** An answer that ends in what is no error, so that nothing says why. */
const SILENT = {
  toJSON() {
    // eslint-disable-next-line no-throw-literal
    throw 'gone'
  },
}
const open = (answers: Record<string, Answer>) => {
  serverSays({ 'GET /api/categories': [], ...answers })
  openProfile(1)
  return createRoot(() => createImportFlow({ initialTab: 'bank-imports' }))
}
/** What a change to the rules answers with. */
const refused = async (outcome: Promise<{ ok: boolean; says?: () => string }>) => [
  (await outcome).says?.() ?? '',
]

/** What the account has of the bank rules: none of its own, and then some another device saved. */
const RULES = {
  ...{ mode: 'extend', baseGroup: 'global', hasStoredRules: false, updatedAt: null },
  ...{ customCategoryRuleCount: 0, customKeywordCount: 0 },
  ...{ effectiveCategoryRuleCount: 0, effectiveKeywordCount: 0 },
  ...{ effectiveCategoryRules: [], effectiveTransferRules: {} },
}
const OTHERS = {
  ...{ ...RULES, hasStoredRules: true, updatedAt: '2026-12-20T10:00:00.000Z' },
  effectiveCategoryRules: [{ category: 'GROUP-A', keywords: ['shop-a'] }],
  effectiveTransferRules: { ownAccounts: [], keywords: [], counterparts: {} },
}
const seen = async (answers: Record<string, Answer>) => {
  const flow = open({ 'GET /api/import-rules': RULES })
  flow.init()
  await settle()
  serverNowSays(answers)
  return flow
}
const RULES_PUT = 'PUT /api/import-rules'
const RULES_RESET = 'DELETE /api/import-rules'
const RULES_SENT = 'POST /api/import-rules/import'

const KEPT = 'Rules were saved locally, but syncing failed. Try again.'
const RESET = 'Rules reset locally, but syncing the reset failed.'

type Case = readonly [name: string, act: () => Promise<string[]>, says: string[]]
const CASES: Case[] = [
  [
    'rules that are not sent',
    async () => refused((await seen({ [RULES_PUT]: 500 })).saveBankRules()),
    [KEPT],
  ],
  [
    'rules whose sending breaks',
    async () => refused((await seen({ [RULES_PUT]: SILENT })).saveBankRules()),
    [KEPT],
  ],
  [
    'rules while those of the account are not read',
    async () => refused((await seen({ 'GET /api/import-rules': 500 })).saveBankRules()),
    [KEPT],
  ],
  [
    'rules once another profile is open',
    async () => {
      const flow = await seen({})
      const saving = flow.saveBankRules()
      openProfile(2)
      return refused(saving)
    },
    [KEPT],
  ],
  [
    'rules another device has changed',
    async () => {
      const flow = await seen({ 'GET /api/import-rules': OTHERS })
      flow.setCategoryRuleDraft([{ category: 'GROUP-B', keywords: 'shop-b' }] as never)
      return refused(flow.saveBankRules())
    },
    ['Other rules are stored for this profile. Choose above which to keep.'],
  ],
  [
    'rules set back, and not in the account',
    async () => refused((await seen({ [RULES_RESET]: 500 })).resetBankRules()),
    [RESET],
  ],
  [
    'rules whose setting back breaks',
    async () => refused((await seen({ [RULES_RESET]: SILENT })).resetBankRules()),
    [RESET],
  ],
  [
    'rules that are not saved to a file',
    async () => [
      ...(await refused(open({ 'GET /api/import-rules/export': 500 }).exportBankRules('json'))),
      ...(await refused(open({ 'GET /api/import-rules/export': SILENT }).exportBankRules('json'))),
    ],
    Array<string>(2).fill('Could not export bank rules. Try again.'),
  ],
  [
    'a file of rules that is no JSON',
    async () => refused(open({}).previewBankRulesImport('{nope', 'FILE-A.json', 'merge')),
    ['Could not parse JSON. Check the file syntax and try again.'],
  ],
  [
    'a file of rules whose answer broke on the way',
    async () => refused(open({ [RULES_SENT]: 'unread' }).applyBankRulesImport('{}', 'A', 'merge')),
    ["The rules were imported, but Token Circles didn't send them back. They're read again below."],
  ],
  [
    'a file of rules that is refused without a word',
    async () => refused(open({ [RULES_SENT]: 500 }).applyBankRulesImport('{}', 'A', 'merge')),
    ['Could not import those rules. Check the format and try again.'],
  ],
  [
    'a file of rules whose sending breaks',
    async () => refused(open({ [RULES_SENT]: SILENT }).applyBankRulesImport('{}', 'A', 'merge')),
    ['Could not import rules right now.'],
  ],
]

describe('a change to the bank rules that fails', () => {
  it.each(CASES)('%s', async (_, act, says) => {
    expect(await act()).toEqual(says)
  })

  it.each(CASES)('%s, in another language', async (_, act, says) => {
    await openLanguage('en-XA')
    const said = await act()
    expect(said).toHaveLength(says.length)
    for (const [at, text] of said.entries()) {
      expect(text).not.toBe('')
      expect(text).not.toBe(says[at])
    }
  })

  it('keeps the words of a server that says why', async () => {
    const flow = await seen({ [RULES_PUT]: new Refusal(400, { error: 'REASON-A' }) })
    expect(await refused(flow.saveBankRules())).toEqual(['REASON-A'])
  })
})
