/**
 * Small parts that several pages share, in words: a filter of several choices, whose row it is, the
 * wheel of a month's renewals, the free alternatives, how often a bill comes, what the Budgets page
 * says after it fills a month, and a tag rule. Each is held in English, and no plain word is left in
 * the test language.
 */
import { describe, expect, it, vi } from 'vitest'
import { ACCOUNT_ANSWERS } from '../../../shared/accountAnswers.messages'
import { AUTOPAY_MESSAGES } from '../../../shared/billAutopay.messages'
import { CROSS_PROFILE_TRANSFER } from '../../../shared/crossProfileTransfer.messages'
import { ENTRY_ANSWERS } from '../../../shared/entryAnswers.messages'
import { SEPARATE_MESSAGES } from '../../../shared/joinedLines.messages'
import { PAYEE_WORDS_MESSAGES } from '../../../shared/payeeWords.messages'
import { SERVER_FAILURE } from '../../../shared/serverFailure.messages'
import {
  describeTagRuleCriteria,
  EMPTY_TAG_RULE_CRITERIA,
  splitTagRuleConditions,
  TAG_RULE_TEXT_MODES,
  TAG_RULE_TYPES,
} from '../../../shared/tagRules'
import MultiSelectDropdown from '../components/MultiSelectDropdown'
import ProfileOwnerBadge from '../components/ProfileOwnerBadge'
import RenewalCycle from '../components/RenewalCycle'
import { setProfiles } from '../core/appStore'
import { openLanguage } from '../core/language'
import { frequencyLabel, frequencySuffix } from '../core/subscriptionMath'
import { fromSpendingToast } from '../features/budgetToasts'
import { copyLastMonthToast } from '../features/copyLastMonth'
import FreeAlternativesList from '../features/freeAlternatives/FreeAlternativesList'
import FreeAlternativesRow from '../features/freeAlternatives/FreeAlternativesRow'
import { click, draw, noPlainWordIsLeft, play, said, setTheStage, type, words } from './scenes'
import { unmovedTexts } from './unmovedTexts'
import type { AlternativeAnswers, AlternativeTool } from '../../../shared/freeAlternatives'
import type { TagRuleCriteria } from '../../../shared/tagRules'
import type { MultiSelectDropdownProps } from '../components/MultiSelectDropdown'
import type { FreeAlternativesOfSheet } from '../features/freeAlternatives/createFreeAlternatives'
import type { Scene } from './scenes'

vi.mock('../core/apiFetch', async () => (await import('./fakeServer')).apiFetchModule)

setTheStage({ now: new Date(2041, 2, 9, 12) })

const OPTIONS = [
  { id: 1, label: 'ACCOUNT-A' },
  { id: 2, label: 'ACCOUNT-B' },
  { id: 3, label: 'ACCOUNT-C' },
]
const filter = (
  name: string,
  over: Partial<MultiSelectDropdownProps>,
  then?: () => Promise<unknown>
): Scene => [
  `a filter: ${name}`,
  {},
  async () => {
    await draw(() => (
      <MultiSelectDropdown
        testId="filter"
        ariaLabel="FILTER BY"
        allLabel="ACCOUNT ALL"
        options={OPTIONS}
        selectedIds={[]}
        onChange={() => {}}
        searchable
        {...over}
      />
    ))
    await click('[data-test-id="filter"], [data-test-id="filter-trigger"]')
    await then?.()
  },
]

const tool = (over: Partial<AlternativeTool>): AlternativeTool => ({
  ...{ name: 'TOOL-A', what: 'WHAT-A', link: 'https://www.example.org/a', runsOn: ['browser'] },
  ...{ checkedOn: '2041-02-03', ...over },
})
const program = (
  id: string,
  move: 'easy' | 'evening' | 'project',
  of: Partial<AlternativeTool>
) => ({
  ...{ id, move, giveUp: 'GIVE-A', how: 'HOW-A' },
  tool: tool(of),
})
const NONE: AlternativeAnswers = {
  ...{ id: 'a', verdict: 'none', why: 'WHY-A', freePlan: null, programs: [], count: 0 },
  checkedOn: '2041-02-03',
}
const PROGRAMS = [
  program('a', 'easy', { openSource: true, server: 'yes', runsOn: ['browser', 'Linux', 'TV'] }),
  program('b', 'evening', { runsOn: ['browser', 'e-readers'] }),
  program('c', 'project', { runsOn: ['iPhone', 'browser'], server: 'optional' }),
]
const ways = (name: string, over: Partial<AlternativeAnswers>, yearly: string | null): Scene => [
  `free alternatives: ${name}`,
  {},
  async () => {
    await draw(() => (
      <FreeAlternativesList
        name="BILL-A"
        answers={{ ...NONE, ...over }}
        yearly={yearly}
        onBack={() => {}}
        onClose={() => {}}
      />
    ))
    for (const row of document.querySelectorAll<HTMLElement>('li button[aria-expanded="false"]'))
      row.click()
  },
]

const SCENES: readonly Scene[] = [
  filter('open, none chosen', {}),
  filter('one chosen', { selectedIds: [2] }),
  filter('one chosen that is gone', { selectedIds: [9] }),
  filter('two chosen', { selectedIds: [1, 2] }),
  filter('nothing found', {}, () => type('[data-test-id="filter-search"]', 'qqq')),
  filter('nothing to choose', { options: [] }),
  filter('still waiting', { options: [], read: 'waiting' }),
  [
    'whose row it is',
    {},
    async () => {
      setProfiles([{ id: 1, name: 'PROFILE-A' }] as never)
      await draw(() => (
        <>
          <ProfileOwnerBadge profileId={1} />
          <ProfileOwnerBadge profileId={9} />
        </>
      ))
    },
  ],
  [
    'the wheel of renewals',
    {},
    () =>
      draw(() => (
        <RenewalCycle
          subs={[
            { name: 'BILL-A', amount: 9.99, due_date: '2041-03-20' },
            { name: 'BILL-B', amount: 5, due_date: '2041-03-02' },
          ]}
        />
      )),
  ],
  [
    'free alternatives: the row in a sheet',
    {},
    () =>
      draw(() => (
        <FreeAlternativesRow
          alternatives={
            {
              answers: () => NONE,
              holdRow: () => {},
              show: () => {},
            } as unknown as FreeAlternativesOfSheet
          }
        />
      )),
  ],
  ways(
    'programs, and a free plan',
    {
      ...{ verdict: 'replaces', programs: PROGRAMS, count: 4 },
      freePlan: { service: 'PLAN-A', what: 'WHAT-B', link: 'https://example.org/b' },
    },
    '€12.00'
  ),
  ways('part of it, while paused', { verdict: 'part' }, null),
  ways('none', {}, '€12.00'),
]

/** What a title says when a pointer rests on it, beside what the page shows. */
const titles = () =>
  [...document.querySelectorAll('[title]')].map((one) => one.getAttribute('title'))

const rule = (over: Partial<TagRuleCriteria>): TagRuleCriteria => ({
  ...EMPTY_TAG_RULE_CRITERIA,
  ...over,
})
const RULES: TagRuleCriteria[] = [
  rule({}),
  ...TAG_RULE_TYPES.map((one) => rule({ types: [one] })),
  rule({ types: ['income', 'expense', 'deduction'], categoryIds: [1], accountIds: [1] }),
  rule({ match: 'any', types: ['income', 'transfer'], categoryIds: [1, 2], accountIds: [1, 2] }),
  ...TAG_RULE_TEXT_MODES.map((mode) =>
    rule({
      ...{ description: 'TEXT-A', descriptionMode: mode, counterparty: 'TEXT-B' },
      ...{ counterpartyMode: mode, notes: 'TEXT-C', notesMode: mode },
      ...{ meansOfPayment: 'TEXT-D', meansOfPaymentMode: mode },
    })
  ),
  rule({ amountMin: 12345.5, dateFrom: '2041-01-01' }),
  rule({ amountMax: 0.05, dateTo: '2041-02-01' }),
  rule({ amountMin: 1, amountMax: 20000, dateFrom: '2041-01-01', dateTo: '2041-02-01' }),
  // What a person wrote is theirs, also when it looks like a place for a value.
  rule({ description: '{second} {text}', notes: '{first}' }),
]

const COUNTS = [0, 1, 2, 5] as const
/** What is said without a page. */
const spoken = (): string[] => [
  ...[
    ...['daily', 'weekly', 'biweekly', 'monthly', 'yearly', 'annual', 'Weekly'],
    'once',
    '',
    null,
  ].flatMap((often) => [frequencyLabel(often), frequencySuffix(often)]),
  ...RULES.flatMap((one) => [
    describeTagRuleCriteria(one),
    ...splitTagRuleConditions(one).map(({ label }) => label),
  ]),
  ...COUNTS.flatMap((count) =>
    COUNTS.flatMap((already_budgeted) => {
      const answer = { ok: true, count, already_budgeted }
      return [
        fromSpendingToast(answer, 'MONTH-A', 'MONTH-B').text,
        copyLastMonthToast(answer, '2041-01').message,
      ]
    })
  ),
  fromSpendingToast({ ok: false }, 'MONTH-A', 'MONTH-B').text,
]

/** Refusals that both runtimes give, and the server's own failures. */
const refused = (): string[] => [
  ...[ENTRY_ANSWERS.oneHalf, ENTRY_ANSWERS.changedElsewhere],
  CROSS_PROFILE_TRANSFER.reversedElsewhere,
  ACCOUNT_ANSWERS.tryAgain,
  ...[AUTOPAY_MESSAGES.badAnswer, AUTOPAY_MESSAGES.settled],
  SEPARATE_MESSAGES.notFound({ id: 12345 }),
  SEPARATE_MESSAGES.notJoined({ id: 12345 }),
  SEPARATE_MESSAGES.unreadable({ id: 12345 }),
  ...(['holder', 'transfers', 'transfer'] as const).map((why) => PAYEE_WORDS_MESSAGES[why]),
  ...[SERVER_FAILURE.onOurSide, SERVER_FAILURE.busy],
]

describe('in English', () => {
  it.each(SCENES.map(([name]) => name))('%s', async (name) => {
    await play(SCENES, name)
    expect([...words(await said()), ...titles()]).toMatchSnapshot()
  })

  it('what is said without a page', () => {
    expect(spoken()).toMatchSnapshot()
  })

  it('what a request is refused with', () => {
    expect(refused()).toMatchSnapshot()
  })
})

const THEIRS = [
  ...['ACCOUNT ALL', 'ACCOUNT-A', 'ACCOUNT-B', 'ACCOUNT-C', 'FILTER BY', 'filter by', 'PROFILE-A'],
  ...['BILL-A', 'BILL-B', 'TOOL-A', 'WHAT-A', 'WHAT-B', 'WHY-A', 'GIVE-A', 'HOW-A', 'PLAN-A'],
  ...['MONTH-A', 'MONTH-B', 'TEXT-A', 'TEXT-B', 'TEXT-C', 'TEXT-D', '{second} {text}', '{first}'],
  ...['example.org', 'iPhone', 'Linux', '12345', 'PR'],
]
noPlainWordIsLeft(SCENES, THEIRS)

it('in another language, no plain word is left in what is said without a page', async () => {
  await openLanguage('en-XA')
  const div = document.createElement('div')
  for (const textContent of [...spoken(), ...refused()])
    div.append(Object.assign(document.createElement('p'), { textContent }))
  expect(unmovedTexts(div, THEIRS)).toEqual([])
})
