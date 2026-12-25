/**
 * The saved sheets of the Import page, and the editor of the bank import rules under it. Each sentence in
 * English, and no plain word left in the test language. What a press does is held by the parts' own tests.
 * Invented names.
 */
import { describe, expect, it, vi } from 'vitest'
import { Refusal, serverNowSays } from '../../../__tests__/fakeServer'
import {
  agree,
  byId,
  choose,
  click,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  said,
  setTheStage,
  settle,
  stage,
  type,
  words,
} from '../../../__tests__/scenes'
import { openProfile } from '../../../core/apiProfileScope'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { saveCategoryRules } from '../../../core/bankImport'
import { confirmRequests } from '../../../core/confirmStore'
import { toasts } from '../../../core/toastStore'
import { BankRulesEditor } from '../BankRulesEditor'
import { ConnectedSources } from '../ConnectedSources'
import { createImportFlow } from '../importFlow'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type { ImportFlow } from '../importFlow'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const NOW = new Date(2026, 11, 22, 12)
const LINK = 'https://docs.google.com/spreadsheets/d/example-sheet/edit#gid=0'
const PUBLISHED = 'https://docs.google.com/spreadsheets/d/e/example-sheet/pubhtml'
const HOME: Record<string, Answer> = {
  'GET /api/accounts': [
    { id: 5, name: 'BANK-A', type: 'giro', currency: 'EUR', profile_id: 1, balance: 0 },
  ],
  'GET /api/categories': [],
}
const open = () => {
  setPage('import')
  openProfile(1)
  setProfiles([{ id: 1, name: 'PROFILE-A' }] as never)
  setCurrentProfile({ id: 1, name: 'PROFILE-A' } as never)
  Element.prototype.scrollIntoView = () => {}
}
/** Lets the page work until it shows this. */
const until = async (selector: string) => {
  for (let i = 0; i < 200 && one(selector) === null; i++) await settle()
  if (one(selector) === null) throw new Error(`never shown: ${selector}`)
}
const shows = (id: string) => until(`[data-test-id="${id}"]`)
const plain = (text: string) => text.replaceAll('\u00a0', ' ').trim()

// --- the saved sheets

const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString()
const saved = (id: number, last_synced_at: string | null, more = {}) => ({
  ...{ id, profile_id: 1, kind: 'google_sheet', label: `SHEET-${id}`, config: { url: LINK } },
  ...{ schedule: 'manual', last_synced_at, mapping: { date: 'DATUM-A', amount: 'SUMA-A' } },
  ...more,
})
const SHEET: Answer = {
  ...{ headers: ['DATUM-A', 'SUMA-A'], sheetNames: [], selectedSheet: '' },
  rows: [
    ['2026-12-01', '-12.50'],
    ['2026-12-02', '-7.25'],
  ],
}
const NO_COLUMNS: Answer = { headers: [], rows: [], sheetNames: [], selectedSheet: '' }
const IMPORT = 'POST /api/import/execute'
const DRY = `${IMPORT}?dry_run=1`
const READ = 'POST /api/import/googlesheet'
const landed = (imported: number, duplicates: number) => ({
  ...{ imported, duplicates, skipped: 0, issues: [] },
  ...{ created_accounts: [], created_categories: [] },
})
const sheets = (list: Answer, then: Record<string, Answer> = {}): Record<string, Answer> => ({
  ...HOME,
  'GET /api/import-sources': list,
  ...then,
})
const drawSheets = async () => {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  open()
  await draw(() => <ConnectedSources />)
}
const sheet = (
  name: string,
  list: Answer,
  then: Record<string, Answer> = {},
  act = async () => {}
): Scene => [
  name,
  sheets(list, then),
  async () => {
    await drawSheets()
    await act()
  },
]
/** This answer, with another profile open by the time it comes. */
const asAnotherOpens = (answer: object) => ({
  toJSON() {
    openProfile(2)
    return answer
  },
})
const button = (at: number) => () =>
  click('[data-test-id="connected-sources"] [role="group"] button', at)
/** Until the sheet's press has gone all the way: its buttons can be pressed again. */
const done = async () => {
  const waits = '[data-test-id="connected-sources"] [role="group"] button:disabled'
  for (let i = 0; i < 200 && one(waits) !== null; i++) await settle()
}
const sync = async () => {
  await button(0)()
  await done()
}
const synced = (name: string, imported: number, duplicates: number) =>
  sheet(name, [saved(1, null)], { [READ]: SHEET, [IMPORT]: landed(imported, duplicates) }, sync)
const daily = (name: string, schedule: string, answer: Answer) =>
  sheet(name, [saved(1, null, { schedule })], { 'PUT /api/import-sources/1': answer }, () =>
    click('[data-test-id="connected-sources"] button[aria-pressed]')
  )
const askRemoval = () =>
  click(
    '[data-test-id="connected-sources"] button[aria-label^="Remove"], [data-test-id="connected-sources"] [role="group"] ~ button'
  )
const removed = (name: string, answer: Answer) =>
  sheet(name, [saved(1, null)], { 'DELETE /api/import-sources/1': answer }, async () => {
    await askRemoval()
    await agree()
  })
const openAdd = () =>
  click('[data-test-id="connected-sources"] button:has(svg):not([data-test-id])')
const saveSheet = async () => {
  await press('source-save')
  await settle()
}
const added = (name: string, then: Record<string, Answer>, link = LINK) =>
  sheet(name, [], { [READ]: SHEET, ...then }, async () => {
    await openAdd()
    await type('[data-test-id="source-url-input"]', link)
    await type('[data-test-id="source-label-input"]', 'SHEET-A')
    await saveSheet()
  })

const SHEETS: readonly Scene[] = [
  sheet('no sheet saved', []),
  sheet('a sheet', [saved(1, null)]),
  sheet('the sheets are not read', 500),
  sheet('sheets, by when they were synced', [
    saved(1, null),
    saved(2, 'never'),
    saved(3, ago(0)),
    saved(4, ago(5)),
    saved(5, ago(3 * 60)),
    saved(6, ago(4 * 24 * 60)),
  ]),
  sheet('sheets to check', [
    saved(1, null, { check_reason: 'deleted' }),
    saved(2, null, { check_reason: 'removed', schedule: 'daily' }),
  ]),
  sheet('a sheet to add', [], {}, openAdd),
  sheet('a sheet to add, with nothing in it', [], {}, async () => {
    await openAdd()
    await saveSheet()
  }),
  added('a sheet is added', { 'POST /api/import-sources': saved(1, null, { label: 'SHEET-A' }) }),
  added('a sheet is not added', { 'POST /api/import-sources': 'breaks' }),
  added('a sheet is not added, offline', { 'POST /api/import-sources': 'offline' }),
  added('a sheet is refused', {
    'POST /api/import-sources': new Refusal(400, {
      error: 'REFUSED-A',
      fields: { 'config.url': 'REFUSED-B' },
    }),
  }),
  added('a sheet is added, its answer lost', { 'POST /api/import-sources': 'unread' }),
  added('a sheet to add is not read', { [READ]: 'offline' }),
  sheet('a sheet is synced', [saved(1, null)], { [READ]: 'waits' }, button(0)),
  synced('rows came in', 2, 0),
  synced('some rows came in', 1, 1),
  synced('no new rows', 0, 2),
  synced('no rows', 0, 0),
  sheet('a sheet is not read', [saved(1, null)], { [READ]: 'offline' }, sync),
  sheet('a sheet is not read, without a reason', [saved(1, null)], { [READ]: 'breaks' }, sync),
  sheet('a sheet has no columns', [saved(1, null)], { [READ]: NO_COLUMNS }, sync),
  sheet('a sheet published to the web', [saved(1, null, { config: { url: PUBLISHED } })], {}, sync),
  sheet(
    'a sheet is not read for its preview',
    [saved(1, null)],
    { [READ]: 'offline' },
    async () => {
      await button(1)()
      await done()
    }
  ),
  sheet(
    'a sheet is read and not imported',
    [saved(1, null)],
    { [READ]: SHEET, [IMPORT]: 'offline' },
    sync
  ),
  sheet('the choices of a sheet', [saved(1, null)], { [READ]: SHEET }, async () => {
    await button(1)()
    await shows('import-continue-preview')
  }),
  sheet(
    'the preview of a sheet',
    [saved(1, null)],
    { [READ]: SHEET, [DRY]: landed(2, 0) },
    async () => {
      await button(1)()
      await shows('import-continue-preview')
      await press('import-continue-preview')
      await shows('import-preview-new')
    }
  ),
  daily('the daily sync is on', 'manual', {}),
  daily('the daily sync is off', 'daily', {}),
  daily('the daily sync is not changed', 'manual', 500),
  sheet('a sheet to remove', [saved(1, null)], {}, askRemoval),
  sheet(
    'a sheet to check, synced as another profile opens',
    [saved(1, null)],
    {
      [READ]: SHEET,
      [`GET /api/import-choices?url=${encodeURIComponent(LINK)}`]: asAnotherOpens({
        choices: {
          ...{ mapping: {}, category_types: {}, picked_types: [], account_types: {} },
          ...{ account_balances: {}, account_balance_dates: {}, check_reason: 'deleted' },
        },
      }),
    },
    sync
  ),
  sheet(
    'a sheet is not read as another profile opens',
    [saved(1, null)],
    { [READ]: new Refusal(422, asAnotherOpens({ error: 'REFUSED-A' })) },
    sync
  ),
  added('a sheet is added as another profile opens', {
    'POST /api/import-sources': asAnotherOpens(saved(1, null, { label: 'SHEET-A' })),
  }),
  removed('a sheet is removed', {}),
  removed('a sheet is not removed', 500),
]

/** What a failed send says at the link keeps the words it came with until the link is changed or sent again. */
const AT_THE_LINK = [added('a sheet to add has no columns', { [READ]: NO_COLUMNS })]

// --- the rules

const RULES = 'GET /api/import-rules'
const SAVE = 'PUT /api/import-rules'
const SEND = 'POST /api/import-rules/import'
const none = { ownAccounts: [], keywords: [], counterparts: {} }
const stored = (more = {}) => ({
  ...{ mode: 'extend', baseGroup: 'croatian', hasStoredRules: true, updatedAt: '2026-12-01' },
  ...{ customCategoryRuleCount: 2, customKeywordCount: 1, effectiveCategoryRuleCount: 1 },
  ...{ effectiveKeywordCount: 1204, categoryRules: [], transferRules: none },
  effectiveCategoryRules: [{ category: 'GROUP-A', keywords: ['WORD-A'] }],
  effectiveTransferRules: { ...none, keywords: ['WORD-B'], counterparts: { 'SIGN-A': 'BANK-A' } },
  ...more,
})
const BUILT_IN = stored({ hasStoredRules: false, effectiveCategoryRules: [] })
/** Where the rules are kept: with an account, or in this browser alone. */
type Kept = 'account' | 'browser'
const CUSTOM = [{ category: 'GROUP-B', keywords: ['WORD-C'] }]

let flow!: ImportFlow
const rules = (
  name: string,
  {
    says = stored() as Answer,
    then = {} as Record<string, Answer>,
    kept = 'account' as Kept,
    here = [] as typeof CUSTOM,
    shut = false,
    recalculates = false,
    act = async () => {},
  } = {}
): Scene => [
  name,
  { ...HOME, [RULES]: says, ...then },
  async () => {
    open()
    localStorage.setItem('finance_storage_mode', kept === 'browser' ? 'serverless' : 'self-hosted')
    if (here.length > 0) saveCategoryRules(here)
    await draw(() => {
      flow = createImportFlow({ initialTab: 'bank-imports' })
      flow.init()
      flow.setShowBankRules(!shut)
      return <BankRulesEditor flow={flow} onRecalculate={recalculates ? () => {} : undefined} />
    })
    await shows('bank-rules-sync-summary')
    await act()
  },
]
const both = (name: string, given: Parameters<typeof rules>[1] & { act?: () => Promise<void> }) =>
  (['account', 'browser'] as const).map((kept) =>
    rules(`${name}, kept in the ${kept}`, { ...given, kept })
  )
const pressed = (id: string) => async () => {
  await press(id)
  await settle()
}

const DIFF = {
  ...{ addedCategories: [], updatedCategories: [], removedCategories: [] },
  ...{ addedKeywords: 1, removedKeywords: 0, addedCounterparts: 0, addedOwnAccounts: 0 },
  ...{ addedTransferKeywords: 0, modeChanged: false, baseGroupChanged: false, warnings: [] },
}
const change = (more = {}) => ({
  ...{ dryRun: true, strategy: 'merge', rules: stored() },
  diff: { ...DIFF, ...more },
})
const hand = async (text = '{}') => {
  const field = one('[data-test-id="bank-rules-import-input"]') as HTMLInputElement
  const file = new File([text], 'FILE-A.json')
  Object.defineProperty(field, 'files', { configurable: true, value: [file] })
  field.dispatchEvent(new Event('change', { bubbles: true }))
  for (let i = 0; i < 5; i++) await settle()
}
const handed = (name: string, answer: Answer, act = async () => {}, text = '{}') =>
  rules(name, {
    then: { [SEND]: answer },
    act: async () => {
      await hand(text)
      await act()
    },
  })
/** A rule and a counterpart more, neither with anything beside its first part. */
const half = async () => {
  const addRule = one('[data-test-id="bank-rule-row"]').parentElement!.nextElementSibling!
  ;(addRule as HTMLElement).click()
  await settle()
  const row = [...document.querySelectorAll('[data-test-id="bank-rule-row"]')].at(-1)!
  row.querySelector('input')!.id ||= 'half-rule'
  await type(`#${CSS.escape(row.querySelector('input')!.id)}`, 'GROUP-C')
}

const EDITOR: readonly Scene[] = [
  rules('the editor, shut', { shut: true }),
  rules('the editor'),
  rules('the editor on the preview', { recalculates: true }),
  ...both('the editor in full', {}),
  rules('one rule of the worldwide set, in full', {
    says: stored({
      ...{ mode: 'replace', baseGroup: 'worldwide' },
      ...{ customCategoryRuleCount: 1, effectiveKeywordCount: 1 },
    }),
  }),
  rules('no rules of their own', { says: BUILT_IN }),
  rules('one keyword built in', { says: { ...BUILT_IN, effectiveKeywordCount: 1 } }),
  ...both('other rules here', { here: [...CUSTOM, { category: 'GROUP-C', keywords: ['WORD-D'] }] }),
  ...both('another rule here', { here: CUSTOM }),
  rules('the rules here are merged', {
    ...{ here: CUSTOM, then: { [SEND]: change() }, act: pressed('bank-rules-conflict-merge') },
  }),
  rules('the rules here are not merged', {
    ...{ here: CUSTOM, then: { [SEND]: 'offline' }, act: pressed('bank-rules-conflict-merge') },
  }),
  ...both('the stored rules are taken', {
    here: CUSTOM,
    act: pressed('bank-rules-conflict-server'),
  }),
  ...both('older rules here', { says: BUILT_IN, here: CUSTOM }),
  ...both('older rules are sent', {
    ...{ says: BUILT_IN, here: CUSTOM, then: { [SAVE]: stored() } },
    act: pressed('bank-rules-sync-legacy'),
  }),
  rules('older rules are not sent', {
    ...{ says: BUILT_IN, here: CUSTOM, then: { [SAVE]: 'offline' } },
    act: pressed('bank-rules-sync-legacy'),
  }),
  handed('a file that adds one keyword', change()),
  handed(
    'a file that changes one of each',
    change({
      ...{ addedKeywords: 2, addedCategories: ['GROUP-D'], updatedCategories: ['GROUP-A'] },
      ...{ addedCounterparts: 1, nameRolesChanged: 1, accountTypesChanged: 1 },
      ...{ handlingChanged: ['SETTING-A'], subAccountPhrasesChanged: 1, warnings: ['WARNING-A'] },
    })
  ),
  handed(
    'a file that changes more',
    change({
      ...{ addedKeywords: 1204, addedCategories: ['GROUP-D', 'GROUP-E'] },
      ...{ updatedCategories: ['GROUP-A', 'GROUP-B'], addedCounterparts: 2, nameRolesChanged: 2 },
      ...{ accountTypesChanged: 2, handlingChanged: ['SETTING-A', 'SETTING-B'] },
      subAccountPhrasesChanged: 2,
    })
  ),
  handed('a file to replace the rules', change(), () =>
    choose('[data-test-id="bank-rules-import-strategy"]', 'replace')
  ),
  handed('a file is applied', change(), pressed('bank-rules-import-apply')),
  handed('a file is not applied', change(), async () => {
    serverNowSays({ [SEND]: 'offline' })
    await pressed('bank-rules-import-apply')()
  }),
  handed('a file is refused', new Refusal(400, { error: 'REFUSED-A' })),
  handed('a file is refused without a reason', 500),
  handed('a file is not sent', 'offline'),
  handed('a file that is no JSON', {}, undefined, '{'),
  rules('the rules are not exported', {
    ...{ then: { 'GET /api/import-rules/export': 500 }, act: pressed('bank-rules-export-json') },
  }),
  rules('the rules are saved', {
    ...{ then: { [SAVE]: stored() }, act: pressed('bank-rules-save') },
  }),
  rules('the rules are not saved', {
    ...{ then: { [SAVE]: 'offline' }, act: pressed('bank-rules-save') },
  }),
  rules('the rules are refused', {
    says: stored({
      effectiveCategoryRules: [{ category: 'GROUP-A', keywords: ['W'.repeat(201)] }],
    }),
    act: pressed('bank-rules-save'),
  }),
  rules('a word for a transfer is refused', {
    says: stored({ effectiveTransferRules: { ...none, keywords: ['W'.repeat(150)] } }),
    act: pressed('bank-rules-save'),
  }),
  rules('a rule half filled in', {
    act: async () => {
      await half()
      await press('bank-rules-save')
    },
  }),
  rules('the rules are reset', {
    then: { 'DELETE /api/import-rules': BUILT_IN },
    act: async () => {
      await click('[data-test-id="bank-rules-save"] + button')
      await settle()
    },
  }),
  rules('the rules are reset here alone', {
    then: { 'DELETE /api/import-rules': 500 },
    act: async () => {
      await click('[data-test-id="bank-rules-save"] + button')
      await settle()
    },
  }),
]

setTheStage({ now: NOW })

/** What the card says that `known` does not have, then what is asked, and said in the corner. */
const news = (card: Element, known: readonly string[]) => [
  ...words(card).filter((text) => !known.includes(text)),
  ...confirmRequests().map(({ message, confirmText }) => `asks: ${message} [${confirmText}]`),
  ...toasts().map(({ type: kind, message }) => `${kind}: ${plain(message)}`),
]
const sheetsCard = () => byId('connected-sources')
const editorCard = () => stage().firstElementChild!
const NO_SHEET = [
  'Connected sources',
  'About connected sources',
  'Add a sheet',
  'No saved sheets yet. Add a Google Sheets link to sync it with one click.',
]
const A_SHEET = [
  'Connected sources',
  'About connected sources',
  'Add a sheet',
  'SHEET-1',
  'never synced',
  'Daily',
  'Actions for SHEET-1',
  'Sync SHEET-1',
  'Sync',
  'Fetch and preview SHEET-1',
  'Preview',
  'Remove SHEET-1',
]
const THE_EDITOR = [
  'Hide categorization & transfer rules',
  'Croatian · Extend built-in · 2 custom rules (1204 active keywords)',
  'Rules sync per profile and apply to browser, API, and MCP statement imports.',
  'Import JSON / CSV',
  'Export JSON',
  'Export CSV',
  'How rules export & import work',
  'By default (), only your added keywords and category overrides are saved on top of the selected built-in group, so future merchant updates keep arriving automatically. Removing built-in keywords switches to a standalone custom full set ().',
  'Extend vs. Replace:',
  'Extend built-in',
  'Replace',
  'Export JSON backs up the full profile rule set (mode, base group, category rules, transfer counterparts, and how a sheet import reads names, account types and rows). Export CSV creates a two-column  sheet for quick spreadsheet editing.',
  'JSON vs. CSV:',
  'category,keyword',
  'Uploading a file always previews changes before saving.  adds new keywords and moves reassigned ones without removing your other rules;  replaces the entire saved set.',
  'Import preview:',
  'Merge with existing',
  'Replace stored rules',
  'Mapping',
  'Choose the base rules: Croatian merchants, or a general Worldwide (English) set. Switching replaces the editable rules below with that set; refine them afterward.',
  'Croatian',
  'Worldwide (English)',
  'Category keyword rules',
  'A transaction gets the category whose longest matching keyword appears in its description (most specific wins). Pick an existing category or type a new one; comma-separate keywords, and put one in [brackets] to match only the whole word.',
  'Category',
  'Category (pick or type)',
  'Keywords',
  'keyword1, keyword2, ...',
  'Remove',
  'Add category rule',
  'Transfer rules',
  "A movement is treated as a transfer when its text contains one of these keywords or one of your account names. Map a counterpart signature (a keyword or a card's last 4 digits) to the account it represents so both sides are linked.",
  'Transfer keywords',
  'Transfer keywords: top-up, transfer, ibkr, ...',
  'Signature',
  'Signature (e.g. 1111)',
  '→',
  'Account',
  'Account…',
  'BANK-A',
  'Remove',
  'Add counterpart',
  'Save rules',
  'Reset to defaults',
]

describe('the saved sheets, word for word', () => {
  it.each([
    ['no sheet saved', NO_SHEET],
    ['a sheet', A_SHEET],
  ])('%s', async (name, says) => {
    await play(SHEETS, name)
    expect(words(sheetsCard())).toEqual(says)
  })

  it.each([
    ['the sheets are not read', ["Your saved sheets didn't load.", 'Try again']],
    [
      'sheets, by when they were synced',
      [
        'SHEET-2',
        'Actions for SHEET-2',
        'Sync SHEET-2',
        'Fetch and preview SHEET-2',
        'Remove SHEET-2',
        'SHEET-3',
        'synced just now',
        'Actions for SHEET-3',
        'Sync SHEET-3',
        'Fetch and preview SHEET-3',
        'Remove SHEET-3',
        'SHEET-4',
        'synced 5m ago',
        'Actions for SHEET-4',
        'Sync SHEET-4',
        'Fetch and preview SHEET-4',
        'Remove SHEET-4',
        'SHEET-5',
        'synced 3h ago',
        'Actions for SHEET-5',
        'Sync SHEET-5',
        'Fetch and preview SHEET-5',
        'Remove SHEET-5',
        'SHEET-6',
        'synced 4d ago',
        'Actions for SHEET-6',
        'Sync SHEET-6',
        'Fetch and preview SHEET-6',
        'Remove SHEET-6',
      ],
    ],
    [
      'sheets to check',
      [
        'Rows from this sheet were deleted. Sync opens Map columns first, so you can check its choices before the rows come back.',
        'SHEET-2',
        'Actions for SHEET-2',
        'Sync SHEET-2',
        'Fetch and preview SHEET-2',
        'Remove SHEET-2',
        'This sheet was removed from your saved sheets. Sync opens Map columns first, so you can check its choices. The daily sync skips it until you import it.',
      ],
    ],
    [
      'a sheet to add',
      [
        'Google Sheets link',
        'Google Sheets link',
        'Name',
        'Name (optional)',
        'Cancel',
        'Save sheet',
      ],
    ],
    [
      'a sheet to add, with nothing in it',
      [
        'Google Sheets link',
        'Google Sheets link',
        'Paste the link to a Google Sheet. It starts with https://docs.google.com/spreadsheets/d/.',
        'Name',
        'Name (optional)',
        'Cancel',
        'Save sheet',
      ],
    ],
    [
      'a sheet is added',
      [
        'SHEET-A',
        'Actions for SHEET-A',
        'Sync SHEET-A',
        'Fetch and preview SHEET-A',
        'Remove SHEET-A',
        'success: Saved "SHEET-A". Sync it from here whenever you like.',
      ],
    ],
    [
      'a sheet is not added',
      [
        "Couldn't save the sheet. Try again.",
        'Google Sheets link',
        'Google Sheets link',
        'Name',
        'Name (optional)',
        'Cancel',
        'Save sheet',
      ],
    ],
    [
      'a sheet is refused',
      [
        'Google Sheets link',
        'Google Sheets link',
        'REFUSED-B',
        'Name',
        'Name (optional)',
        'Cancel',
        'Save sheet',
      ],
    ],
    [
      'a sheet is added, its answer lost',
      [
        'Google Sheets link',
        'Google Sheets link',
        'Name',
        'Name (optional)',
        'Cancel',
        'Save sheet',
        "warning: The sheet was saved, but Token Circles didn't send it back, so this screen can't show it yet. Reload to see it.",
      ],
    ],
    [
      'a sheet to add is not read',
      [
        "You're offline. Reconnect and try again.",
        'Google Sheets link',
        'Google Sheets link',
        'Name',
        'Name (optional)',
        'Cancel',
        'Save sheet',
      ],
    ],
    [
      'a sheet is not added, offline',
      [
        "You're offline. Reconnect and try again.",
        'Google Sheets link',
        'Google Sheets link',
        'Name',
        'Name (optional)',
        'Cancel',
        'Save sheet',
      ],
    ],
    [
      'a sheet to add has no columns',
      [
        'Google Sheets link',
        'Google Sheets link',
        'That sheet has no header row to read. Check the link points at the tab with your transactions.',
        'Name',
        'Name (optional)',
        'Cancel',
        'Save sheet',
      ],
    ],
    ['a sheet is synced', ['Syncing…']],
    ['rows came in', ['synced just now', 'success: 2 imported']],
    ['some rows came in', ['synced just now', 'success: 1 imported · 1 skipped']],
    ['no new rows', ['synced just now', 'info: Nothing new: 2 already imported']],
    ['no rows', ['synced just now', 'info: Nothing new to import']],
    ['a sheet is not read', ["You're offline. Reconnect and try again."]],
    [
      'a sheet is not read, without a reason',
      [
        "Couldn't read that sheet. Check it is shared so anyone with the link can view it, and try again.",
      ],
    ],
    ['a sheet has no columns', ["Couldn't read the sheet. Try again."]],
    [
      'a sheet published to the web',
      [
        'A "Publish to web" link can\'t be read. In Google Sheets, choose Share, set General access to "Anyone with the link", and paste that link instead.',
      ],
    ],
    ['a sheet is not read for its preview', ["You're offline. Reconnect and try again."]],
    ['a sheet is read and not imported', ["You're offline. Reconnect and try again."]],
    ['the daily sync is on', ['success: This sheet will auto-sync daily']],
    ['the daily sync is off', ['success: Daily auto-sync turned off']],
    ['the daily sync is not changed', ['error: Could not change the schedule']],
    [
      'a sheet to remove',
      [
        'asks: Remove "SHEET-1"? This deletes only the saved link. Your imported transactions stay. [Remove]',
      ],
    ],
    ['a sheet is removed', ['success: Source removed']],
    ['a sheet is not removed', ['error: Could not remove the source']],
  ])('%s', async (name, says) => {
    await play([...SHEETS, ...AT_THE_LINK], name)
    expect(news(sheetsCard(), [...NO_SHEET, ...A_SHEET])).toEqual(says)
  })

  it.each([
    ['the choices of a sheet', 'Check the choices'],
    ['the preview of a sheet', 'Preview import'],
  ])('%s, in a dialog called for its step', async (name, says) => {
    await play(SHEETS, name)
    expect(words(one('[role="dialog"]'))).toContain(says)
    expect(one('[role="dialog"]').getAttribute('aria-label') ?? says).toBe(says)
  })
})

describe('the rules, word for word', () => {
  it('the editor', async () => {
    await play(EDITOR, 'the editor')
    expect(words(editorCard())).toEqual(THE_EDITOR)
  })

  it.each([
    ['the editor, shut', ['Edit categorization & transfer rules']],
    ['the editor on the preview', ['Recalculate preview']],
    ['the editor in full, kept in the account', []],
    [
      'the editor in full, kept in the browser',
      [
        'Rules are stored per profile in this browser and can be exported or imported as JSON or CSV.',
      ],
    ],
    [
      'one rule of the worldwide set, in full',
      ['Worldwide · Custom full set · 1 custom rule (1 active keyword)'],
    ],
    ['no rules of their own', ['Croatian · Extend built-in · 1204 built-in keywords']],
    ['one keyword built in', ['Croatian · Extend built-in · 1 built-in keyword']],
    [
      'other rules here, kept in the account',
      [
        'This browser has custom rules (2 rules) that differ from your synced account rules. Merge them or switch to the account copy?',
        'Merge local rules',
        'Use account rules',
      ],
    ],
    [
      'other rules here, kept in the browser',
      [
        'This browser has cached rules (2 rules) that differ from the stored profile rules. Merge them or use the stored copy?',
        'Merge local rules',
        'Use stored rules',
        'Rules are stored per profile in this browser and can be exported or imported as JSON or CSV.',
      ],
    ],
    [
      'another rule here, kept in the account',
      [
        'This browser has custom rules (1 rule) that differ from your synced account rules. Merge them or switch to the account copy?',
        'Merge local rules',
        'Use account rules',
      ],
    ],
    [
      'another rule here, kept in the browser',
      [
        'This browser has cached rules (1 rule) that differ from the stored profile rules. Merge them or use the stored copy?',
        'Merge local rules',
        'Use stored rules',
        'Rules are stored per profile in this browser and can be exported or imported as JSON or CSV.',
      ],
    ],
    ['the rules here are merged', ['Local rules merged.']],
    [
      'the rules here are not merged',
      [
        'This browser has custom rules (1 rule) that differ from your synced account rules. Merge them or switch to the account copy?',
        'Merge local rules',
        'Use account rules',
        "You're offline. Reconnect and try again.",
      ],
    ],
    ['the stored rules are taken, kept in the account', ['Loaded account rules.']],
    [
      'the stored rules are taken, kept in the browser',
      [
        'Rules are stored per profile in this browser and can be exported or imported as JSON or CSV.',
        'Loaded stored rules.',
      ],
    ],
    [
      'older rules here, kept in the account',
      [
        'Croatian · Extend built-in · 1204 built-in keywords',
        'Local browser rules found for this profile. Sync them to your account so they follow every device and API import.',
        'Sync to account',
        'Dismiss',
      ],
    ],
    [
      'older rules here, kept in the browser',
      [
        'Croatian · Extend built-in · 1204 built-in keywords',
        'Older browser-cached rules found for this profile. Save them to profile storage so export and import include them.',
        'Save to profile',
        'Dismiss',
        'Rules are stored per profile in this browser and can be exported or imported as JSON or CSV.',
      ],
    ],
    ['older rules are sent, kept in the account', ['Local rules synced to account.']],
    [
      'older rules are sent, kept in the browser',
      [
        'Rules are stored per profile in this browser and can be exported or imported as JSON or CSV.',
        'Local rules saved to profile.',
      ],
    ],
    [
      'older rules are not sent',
      [
        'Croatian · Extend built-in · 1204 built-in keywords',
        'Local browser rules found for this profile. Sync them to your account so they follow every device and API import.',
        'Sync to account',
        'Dismiss',
        "You're offline. Reconnect and try again.",
      ],
    ],
    [
      'a file that adds one keyword',
      ['Preview import: FILE-A.json', 'Strategy', '+1 keyword', 'Apply import', 'Cancel'],
    ],
    [
      'a file that changes one of each',
      [
        'Preview import: FILE-A.json',
        'Strategy',
        '+2 keywords · New categories: GROUP-D · Updated: GROUP-A · +1 counterpart · Types for 1 name · Account types for 1 account · Handling: SETTING-A · Sub-account phrases: 1',
        'WARNING-A',
        'Apply import',
        'Cancel',
      ],
    ],
    [
      'a file that changes more',
      [
        'Preview import: FILE-A.json',
        'Strategy',
        '+1204 keywords · New categories: GROUP-D, GROUP-E · Updated: GROUP-A, GROUP-B · +2 counterparts · Types for 2 names · Account types for 2 accounts · Handling: SETTING-A, SETTING-B · Sub-account phrases: 2',
        'Apply import',
        'Cancel',
      ],
    ],
    [
      'a file to replace the rules',
      ['Preview import: FILE-A.json', 'Strategy', '+1 keyword', 'Apply import', 'Cancel'],
    ],
    ['a file is applied', ['Rules imported and synced.']],
    [
      'a file is not applied',
      [
        "You're offline. Reconnect and try again.",
        'Preview import: FILE-A.json',
        'Strategy',
        '+1 keyword',
        'Apply import',
        'Cancel',
      ],
    ],
    ['a file is refused', ['REFUSED-A']],
    [
      'a file is refused without a reason',
      ['Could not import those rules. Check the format and try again.'],
    ],
    ['a file is not sent', ["You're offline. Reconnect and try again."]],
    ['a file that is no JSON', ['Could not parse JSON. Check the file syntax and try again.']],
    ['the rules are not exported', ['Could not export bank rules. Try again.']],
    ['the rules are saved', ['Rules saved.']],
    [
      'the rules are not saved',
      ["Couldn't save the rules. Try again.", "You're offline. Reconnect and try again."],
    ],
    ['the rules are refused', ['Keep each keyword between 1 and 200 characters.']],
    [
      'a word for a transfer is refused',
      [
        "Couldn't save the rules. Try again.",
        'Send up to 200 non-empty keywords in transferRules.keywords.',
      ],
    ],
    ['a rule half filled in', ['Add a keyword to match, like "konzum", or remove the rule.']],
    [
      'the rules are reset',
      ['Croatian · Extend built-in · 1204 built-in keywords', 'Rules reset to defaults.'],
    ],
    ['the rules are reset here alone', ['Rules reset locally, but syncing the reset failed.']],
  ])('%s', async (name, says) => {
    await play(EDITOR, name)
    expect(news(editorCard(), THE_EDITOR)).toEqual(says)
  })
})

describe('what is not written on the page', () => {
  it('the titles of a sheet synced before', async () => {
    await play(SHEETS, 'sheets, by when they were synced')
    const titles = [...stage().querySelectorAll('[title]')].map((element) =>
      element.getAttribute('title')
    )
    expect([...new Set(titles)]).toEqual([
      'Auto-sync this sheet once a day on the server',
      'synced',
    ])
  })

  it('the question before the rules a person changed are replaced by another set', async () => {
    await play(EDITOR, 'the editor')
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await choose('[data-test-id="bank-rules-form"] select', 'worldwide')
    expect(asked.mock.calls).toEqual([
      [
        "Switching the mapping replaces your edited category rules with the selected group's defaults. Your edits will be lost. Continue?",
      ],
    ])
  })
})

describe('what a sheet says once another profile is open', () => {
  it.each([
    [
      'a sheet to check, synced as another profile opens',
      'PROFILE-A: Rows from this sheet were deleted. Sync opens Map columns first, so you can check its choices before the rows come back.',
    ],
    ['a sheet is not read as another profile opens', 'PROFILE-A: REFUSED-A'],
    ['a sheet is added as another profile opens', 'PROFILE-A: Saved "SHEET-A".'],
  ])('%s', async (name, says) => {
    await play(SHEETS, name)
    expect(toasts().map(({ message }) => message)).toEqual([says])
  })
})

describe('what the tips say', () => {
  const tips = async () => {
    await said()
    return [...stage().querySelectorAll('[role="tooltip"]')].map((tip) => tip.textContent)
  }

  it('of the saved sheets', async () => {
    await play(SHEETS, 'no sheet saved')
    expect(await tips()).toEqual([
      'Share the sheet so anyone with the link can view it. We fetch it once to remember its columns.',
    ])
  })

  it('of the rules', async () => {
    await play(EDITOR, 'the editor')
    expect(await tips()).toMatchInlineSnapshot(`
      [
        "Choose the base rules: Croatian merchants, or a general Worldwide (English) set. Switching replaces the editable rules below with that set; refine them afterward.",
        "A transaction gets the category whose longest matching keyword appears in its description (most specific wins). Pick an existing category or type a new one; comma-separate keywords, and put one in [brackets] to match only the whole word.",
        "A movement is treated as a transfer when its text contains one of these keywords or one of your account names. Map a counterpart signature (a keyword or a card's last 4 digits) to the account it represents so both sides are linked.",
      ]
    `)
  })
})

/** Names, what a server says, and what stays as it is in a file. */
const THEIRS = [
  ...[
    'SHEET-A',
    'PROFILE-A',
    'BANK-A',
    'FILE-A.json',
    'REFUSED-A',
    'REFUSED-B',
    'WARNING-A',
    'category,keyword',
  ],
  ...[1, 2, 3, 4, 5, 6].map((n) => `SHEET-${n}`),
  ...[': GROUP-D', ': GROUP-A', ': SETTING-A', ', GROUP-E', ', GROUP-B', ', SETTING-B'],
  ...['DATUM-A', 'SUMA-A'],
]
noPlainWordIsLeft([...SHEETS, ...EDITOR], THEIRS)
