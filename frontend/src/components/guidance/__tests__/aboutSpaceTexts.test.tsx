/**
 * Settings, About this space: every state the card can be brought to (__tests__/scenes.tsx), and in
 * the test language no plain word is left in any. It asks where a person lives and who the space
 * covers, says whose figures it is compared with, and lists what the circles asked.
 */
import { createRoot } from 'solid-js'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MONEY_MAX } from '../../../../../shared/fieldReaders'
import { QUESTIONS } from '../../../../../shared/guidance/questions.messages'
import { serverNowSays, serverSays } from '../../../__tests__/fakeServer'
import {
  byId,
  draw,
  lines,
  noPlainWordIsLeft,
  play as playOf,
  press,
  setTheStage,
  settle,
  stage,
  type,
} from '../../../__tests__/scenes'
import { bumpProfileVersion, setPage } from '../../../core/appStore'
import { openLanguage } from '../../../core/language'
import type { Answers } from '../../../../../shared/guidance/answers'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)
// For developers alone, in no build a person gets.
vi.mock('../ExploreLevelsToggle', () => ({ ExploreLevelsToggle: () => null }))

const NOW = new Date('2026-11-19T12:00:00Z')

const CATEGORIES = ['Allowance', 'Gifts'].map((name, at) => ({
  id: at + 1,
  name,
  type: 'income',
  color: '#6e9bff',
  icon: 'gift',
  parent_id: null,
  tax_deductible: false,
  created_at: '2026-01-01 08:00:00',
  profile_id: 1,
}))

/** What the server holds for a profile that gave these answers. */
const holds = (
  answers: Answers,
  more: Readonly<Record<string, Answer>> = {}
): Readonly<Record<string, Answer>> => ({
  'GET /api/settings': { currency: 'EUR', guidance: JSON.stringify(answers) },
  'GET /api/import-logs': [],
  'GET /api/categories': CATEGORIES,
  ...more,
})

async function open(currency = 'EUR') {
  localStorage.setItem('localCurrency', currency)
  const { AboutThisSpace } = await import('../AboutThisSpace')
  await draw(() => <AboutThisSpace />)
}
/** A statement of each bank, as the log of an import names it. */
const imported = (bank: string): Readonly<Record<string, Answer>> => ({
  'GET /api/import-logs': [{ id: 1, created_at: '2026-10-01 08:00:00', bank_formats: bank }],
})

const REGIONS = ['DE', 'HR', 'EU27', 'UK', 'US', 'elsewhere', 'skipped'] as const
const GIVEN: readonly (readonly [name: string, answers: Answers])[] = [
  ['yearly bills set aside', { setsAsideYearly: true }],
  ['yearly bills not set aside', { setsAsideYearly: false }],
  ['income that is support', { supportCategoryIds: [1, 2] }],
  ['income that is support, its category deleted', { supportCategoryIds: [9] }],
  ['no income that is support', { supportCategoryIds: [] }],
  ['the essentials', { kindsAsked: true }],
  ['nothing saved elsewhere', { savedElsewhere: { amount: 0, currency: 'EUR' } }],
  ['savings elsewhere', { savedElsewhere: { amount: 12000, currency: 'EUR' } }],
  ['savings elsewhere, in dollars', { savedElsewhere: { amount: 12000, currency: 'USD' } }],
  ['more than enough', { enoughPerYear: { amount: 60000, currency: 'EUR' } }],
  ['more than enough, in dollars', { enoughPerYear: { amount: 60000, currency: 'USD' } }],
]

const SCENES: readonly Scene[] = [
  ['nothing answered', holds({}), () => open()],
  ...REGIONS.map((region): Scene => [`lives in: ${region}`, holds({ region }), () => open()]),
  ...['dkb', 'sparkasse', 'erste', 'pbz', 'ing'].map((bank): Scene => [
    `compared by a statement: ${bank}`,
    holds({}, imported(bank)),
    () => open(),
  ]),
  ...['GBP', 'USD', 'CHF'].map((currency): Scene => [
    `compared by the base currency: ${currency}`,
    holds({}),
    () => open(currency),
  ]),
  ...[undefined, 1, 2, 3, 5].flatMap((adults) =>
    [undefined, 0, 1, 2, 3, 5].map((children): Scene => [
      `covers ${adults ?? 'unanswered'} and ${children ?? 'unanswered'}`,
      holds({ adults, children }),
      () => open(),
    ])
  ),
  ...GIVEN.map(([name, answers]): Scene => [name, holds(answers), () => open()]),
  ...[[], [1], [1, 2]].map((supportCategoryIds): Scene => [
    `${supportCategoryIds.length} categories of support, their names not read`,
    holds({ supportCategoryIds }, { 'GET /api/categories': 500 }),
    () => open(),
  ]),
  ...(['DE', 'HR', 'UK', 'US'] as const).map((region): Scene => [
    `free money in: ${region}`,
    holds({ region, freeMoney: { region, answer: 'taken' } }),
    () => open(),
  ]),
  ...(['DE', 'UK'] as const).map((region): Scene => [
    `how a home is lived in, in: ${region}`,
    holds({ region, tenure: 'mortgage' }),
    () => open(),
  ]),
  [
    'how a home is lived in, kept from another country',
    holds({ region: 'DE', tenure: 'rentSocial' }),
    () => open(),
  ],
  [
    'the setup screen, on a phone',
    {},
    async () => {
      const { SpaceQuestions } = await import('../SpaceQuestions')
      const { spaceQuestionsLead } = await import('../regionWords')
      await draw(() => (
        <>
          <p>{spaceQuestionsLead()}</p>
          <SpaceQuestions
            idPrefix="setup"
            answers={{ adults: 2 }}
            onChoose={() => {}}
            onAskAgain={() => {}}
            compact
          />
        </>
      ))
    },
  ],
  ['the answers not loaded', { 'GET /api/settings': 500 }, () => open()],
  ...([500, 'offline', 'lost', 'breaks'] as const).map((failure): Scene => [
    `an answer not saved: ${failure}`,
    holds({}, { 'PUT /api/settings': failure }),
    async () => {
      await open()
      await press('settings-space-region-HR')
    },
  ]),
  ...(
    [
      ['settings-space-region-ask-again', { region: 'HR' }],
      ['settings-space-household-ask-again', { adults: 1 }],
      ['settings-answer-yearly-bills-remove', { setsAsideYearly: true }],
    ] as const
  ).map(([button, answers]): Scene => [
    `removed: ${Object.keys(answers).join()}`,
    holds(answers),
    async () => {
      await open()
      await press(button)
    },
  ]),
  [
    'an amount left empty',
    holds({ savedElsewhere: { amount: 0, currency: 'EUR' } }),
    async () => {
      await open()
      await press('settings-answer-saved-elsewhere-choice', 1)
      stage().querySelector('form')!.requestSubmit()
      await settle()
    },
  ],
  ...['0', '1000000000000'].map((amount): Scene => [
    `a year of more than enough, at ${amount}`,
    holds({ enoughPerYear: { amount: 60000, currency: 'EUR' } }),
    async () => {
      await open()
      await type('[data-test-id="settings-answer-enough-amount"]', amount)
      stage().querySelector('form')!.requestSubmit()
      await settle()
    },
  ]),
]
const play = (name: string) => playOf(SCENES, name)

/** What a person wrote, what a bank and a currency are called, and the app's own name. */
const BANKS = ['DKB', 'Sparkasse', 'Erste', 'PBZ', 'ING']
const THEIRS = ['Allowance', 'Gifts', ...BANKS, 'EUR', 'USD', 'GBP', 'CHF', 'Token Circles']

beforeAll(async () => {
  await Promise.all([import('../AboutThisSpace'), import('../SpaceQuestions')])
}, 120_000)
setTheStage({ now: NOW })
beforeEach(() => {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  setPage('settings')
})

const note = (question: 'region' | 'household') =>
  byId(`settings-space-${question}-note`)!.textContent
const answered = (answer: string) => byId(`settings-answer-${answer}`)!

describe('the lines put together from an answer and what it means', () => {
  it.each([
    ['lives in: HR', 'Compared with Croatia, from your answer.'],
    [
      'lives in: skipped',
      'You skipped this in setup. Compared with the EU average, going by your base currency, EUR.',
    ],
    [
      'nothing answered',
      'Not answered yet. Compared with the EU average, going by your base currency, EUR.',
    ],
    [
      'compared by a statement: sparkasse',
      'Not answered yet. Compared with Germany, going by your Sparkasse statements.',
    ],
    [
      'compared by a statement: ing',
      'Not answered yet. Compared with the EU average, going by your ING statements.',
    ],
    [
      'compared by the base currency: GBP',
      'Not answered yet. Compared with the United Kingdom, going by your base currency, GBP.',
    ],
    [
      'compared by the base currency: CHF',
      'Not answered yet. Compared with the EU average, as nothing yet says where you live.',
    ],
    [
      'removed: region',
      'Not answered yet. Compared with the EU average, going by your base currency, EUR.',
    ],
  ])('%s', async (scene, line) => {
    await play(scene)
    expect(note('region')).toBe(line)
  })

  it.each([
    ['income that is support', 'Allowance and Gifts.'],
    ['income that is support, its category deleted', 'None of it.'],
    ['no income that is support', 'None of it.'],
    ['1 categories of support, their names not read', '1 income category.'],
    ['2 categories of support, their names not read', '2 income categories.'],
    ['0 categories of support, their names not read', 'None of it.'],
  ])('%s', async (scene, line) => {
    await play(scene)
    expect(byId('settings-answer-support-value')!.textContent).toBe(line)
  })

  it.each([
    [
      'savings elsewhere, in dollars',
      'saved-elsewhere',
      'Pension or investment savings outside Token Circles, in EUR',
      'You gave $12,000. Your circles count it again once you save it in EUR, your base currency now.',
    ],
    [
      'more than enough, in dollars',
      'enough',
      'A year of more than enough, in EUR',
      'You gave $60,000. Your circles count it again once you save it in EUR, your base currency now.',
    ],
  ])('%s', async (scene, answer, label, line) => {
    await play(scene)
    expect(answered(answer).querySelector('input[inputmode]')!.getAttribute('aria-label')).toBe(
      label
    )
    expect(answered(answer).textContent).toContain(line)
  })
})

describe('each question, its answers and the way to change it', () => {
  /** The words of a part, element by element, without its icons. */
  const words = (part: Element) =>
    [...part.querySelectorAll('*')]
      .filter((element) => element.childElementCount === 0 && element.textContent.trim() !== '')
      .map((element) => element.textContent.trim())

  it.each([
    [
      'yearly bills set aside',
      'yearly-bills',
      ['Do you set aside money for yearly bills each month?', 'Yes', 'Not yet', 'Remove answer'],
    ],
    [
      'income that is support',
      'support',
      [
        'Is any of your income support you expect to stop, from family for example?',
        'Allowance and Gifts.',
        'Change it in Paying your way',
        'Remove answer',
      ],
    ],
    [
      'the essentials',
      'essentials',
      [
        'Which of these do you need every month, whatever happens?',
        'Each choice is kept with its category on Categories.',
        'Open Categories',
      ],
    ],
    [
      'savings elsewhere',
      'saved-elsewhere',
      [
        "Do you have pension or investment savings that aren't in Token Circles?",
        'Counted as invested, at the amount you give.',
        'No',
        'Yes',
        'EUR',
        'Save',
        'Remove answer',
      ],
    ],
    [
      'more than enough',
      'enough',
      ['What would a year of more than enough cost?', 'EUR', 'Save', 'Remove answer'],
    ],
    [
      'how a home is lived in, in: DE',
      'tenure',
      [
        'How do you live?',
        'Rent',
        'Own with a mortgage',
        'Own outright',
        'Live with family',
        'Remove answer',
      ],
    ],
    [
      'how a home is lived in, kept from another country',
      'tenure',
      [
        'How do you live?',
        'Rent privately',
        'Rent social housing',
        'Own with a mortgage',
        'Own outright',
        'Live with family',
        'Remove answer',
      ],
    ],
  ])('%s', async (scene, answer, said) => {
    await play(scene)
    expect(words(answered(answer))).toEqual(said)
  })

  it('explains the circles behind an i', async () => {
    await play('yearly bills set aside')
    const tip = byId('settings-circle-answers-info')
    expect(tip.getAttribute('aria-label')).toBe('About What your circles asked')
    tip.click()
    await settle()
    expect(document.querySelector('[role="tooltip"]')!.textContent).toBe(
      'Remove an answer and its circle asks again.'
    )
  })

  it('says why it asks where a person lives', async () => {
    await play('nothing answered')
    expect(words(byId('settings-space-region')).slice(0, 2)).toEqual([
      'Where do you live?',
      'We compare your numbers with official statistics for that place.',
    ])
  })
})

describe('what an amount is refused with', () => {
  it.each([
    ['an amount left empty', 'Enter an amount above 0.'],
    ['a year of more than enough, at 0', 'Enter what a year would cost, above 0.'],
    ['a year of more than enough, at 1000000000000', 'Enter an amount under 1,000,000,000,000.'],
  ])('%s', async (scene, line) => {
    await play(scene)
    expect(lines('[role="alert"]')).toEqual([line])
  })

  it('is gone once the amount is right', async () => {
    await play('an amount left empty')
    await type('[data-test-id="settings-answer-saved-elsewhere-amount"]', '200')
    stage().querySelector('form')!.requestSubmit()
    await settle()
    expect(lines('[role="alert"]')).toEqual([])
  })

  it('names the limit it is held to', () => {
    expect(QUESTIONS.amountTooBig).toContain(MONEY_MAX.toLocaleString('en-US'))
  })
})

describe('an answer that was not saved', () => {
  it('is said until another profile is open', async () => {
    await play('an answer not saved: 500')
    expect(lines('[role="alert"]')).toEqual(["Couldn't save your answer. Try again."])
    localStorage.setItem('currentProfileId', '2')
    bumpProfileVersion()
    await settle()
    expect(lines('[role="alert"]')).toEqual([])
  })

  it('is said until one is', async () => {
    await play('an answer not saved: 500')
    serverNowSays({ 'PUT /api/settings': {} })
    await press('settings-space-region-DE')
    expect(lines('[role="alert"]')).toEqual([])
  })

  it("is said by Your next step until it's answered again", async () => {
    const { createStepAnswer } = await import('../stepAnswer')
    serverSays({ 'PUT /api/settings': 500 })
    await createRoot(async (dispose) => {
      const step = createStepAnswer({
        step: { id: 'yearly-bills', action: { kind: 'question', question: 'yearly-bills' } },
        view: { profileId: 1, region: { region: 'DE' }, inputs: { answers: {} } },
      } as unknown as Parameters<typeof createStepAnswer>[0])
      await step.answer({ setsAsideYearly: true }, true)
      expect(step.problem()).toBe("Couldn't save your answer. Try again.")
      serverNowSays({ 'PUT /api/settings': {} })
      await step.answer({ setsAsideYearly: true }, true)
      expect(step.problem()).toBeNull()
      dispose()
    })
  })
})

describe('a chip with the focus on it', () => {
  const chips = (testId: string) => [
    ...stage().querySelectorAll<HTMLInputElement>(`[data-test-id="${testId}"] input`),
  ]

  it.each([
    ['free money in: DE', 'settings-answer-free-money-choice'],
    ['how a home is lived in, in: UK', 'settings-answer-tenure-choice'],
    ['yearly bills set aside', 'settings-answer-yearly-bills-choice'],
    ['nothing saved elsewhere', 'settings-answer-saved-elsewhere-choice'],
  ])('stays while its answer is saved and another language opens: %s', async (scene, testId) => {
    await play(scene)
    const before = chips(testId)
    before[1].focus()
    before[1].click()
    await settle()
    expect(chips(testId)).toEqual(before)
    await openLanguage('en-XA')
    await settle()
    expect(chips(testId)).toEqual(before)
    expect(document.activeElement).toBe(before[1])
  })
})

noPlainWordIsLeft(SCENES, THEIRS)
