/**
 * The circles where a person reads them: Your next step on Dashboard and on Progress, one circle's
 * sheet with its checks, its numbers and its questions, and the row of the reached ones. Each sentence
 * in English, and no plain word left in the test language. What they do is held by
 * progressCircles.test.tsx and dashboardCircles.test.tsx, and what the circles say by the guidance
 * tests in core/__tests__.
 */
import { createMemo } from 'solid-js'
import { describe, expect, it, vi } from 'vitest'
import { ARTICLES } from '../../../../../shared/articles'
import { BENCHMARKS } from '../../../../../shared/guidance/benchmarks'
import { paceToNext, pathCircles } from '../../../../../shared/guidance/path'
import { language } from '../../../../../shared/i18n/languages'
import {
  byId,
  click,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  setTheStage,
  settle,
  stage,
  words,
} from '../../../__tests__/scenes'
import { facts, viewOf } from '../../../core/__tests__/guidanceFixtures'
import { setCurrentProfile } from '../../../core/appStore'
import CircleSheet from '../../../features/progress/CircleSheet'
import NextStepPart from '../../../features/progress/NextStepPart'
import ProgressSheet, { Stepper } from '../../../features/progress/ProgressSheet'
import ReachedRow from '../../../features/progress/ReachedRow'
import NextStepCard, { AllCircles } from '../NextStepCard'
import WorkingOut from '../WorkingOut'
import type { JSX } from 'solid-js'
import type { Answers } from '../../../../../shared/guidance/answers'
import type { CircleNumber } from '../../../../../shared/guidance/circles'
import type { GuidanceFacts } from '../../../../../shared/guidance/facts'
import type { Scene } from '../../../__tests__/scenes'
import type { ProgressData } from '../../../features/progress/progressData'

const failure = vi.hoisted(() => ({ said: null as string | null }))
vi.mock('../../../core/achievementsStore', () => ({
  evaluationFailure: () => failure.said,
  refreshAchievements: vi.fn(async () => []),
}))
vi.mock('../../../core/guidance', () => ({ takeAnswers: vi.fn(), readInputsAgain: vi.fn() }))

const HOME = { id: 1, name: 'Home', is_owner: true }
/** The view as the store makes it: worked out again when the language changes. */
const viewer = (f: GuidanceFacts, answers: Answers = {}, gate = false) =>
  createMemo(() => {
    void language()
    return viewOf(f, gate, answers)
  })

type More = { before?: () => void; then?: () => Promise<unknown> }
const scene = (name: string, card: () => JSX.Element, { before, then }: More = {}): Scene => [
  name,
  {},
  async () => {
    failure.said = null
    setCurrentProfile(HOME as never)
    before?.()
    await draw(card)
    await then?.()
  },
]
/** Opens what stands behind an (i), which is drawn over the page. */
const behind = (label: string) => async () => {
  // Found by its place, as its name is in the language of the moment.
  one(label).click()
  await settle()
}
const step = (name: string, over: Partial<GuidanceFacts>, extra: object = {}): readonly Scene[] => [
  scene(`${name}, on Dashboard`, () => {
    const view = viewer(facts(over))
    return (
      <NextStepCard
        step={view().next}
        view={view()}
        level={3}
        compact
        onCollapsedChange={() => {}}
        footer={<AllCircles />}
        {...extra}
      />
    )
  }),
  scene(`${name}, on Progress`, () => {
    const view = viewer(facts(over))
    return <NextStepPart step={view().next} view={view()} />
  }),
]

type Shown = { readOnly?: boolean; gate?: boolean; answers?: Answers } & More
const sheet = (
  name: string,
  circle: CircleNumber,
  over: Partial<GuidanceFacts>,
  { readOnly = false, gate = false, answers = {}, then }: Shown = {}
): Scene =>
  scene(
    name,
    () => {
      const f = facts(over)
      const view = viewer(f, answers, gate)
      const data = {
        view,
        circles: () => pathCircles(view().placement, f, view().rows, view().words),
        pace: () => paceToNext(view().placement, f),
        readOnly: () => readOnly,
        explore: () => false,
      } as unknown as ProgressData
      return (
        <ProgressSheet
          kind="circle"
          label={view().placement.circles[circle - 1].name}
          onClose={() => {}}
          returnTo={() => null}
          ref={() => {}}
        >
          <CircleSheet circle={circle} data={data} onStep={() => {}} />
        </ProgressSheet>
      )
    },
    { then }
  )

const ALLOWANCE = { id: 1, name: 'Allowance', type: 'income' as const, perMonth: 400 }
const RENT = { id: 2, name: 'Rent', type: 'expense' as const, perMonth: 900 }
const windowCategories = [
  { ...ALLOWANCE, essential: false, via: null },
  { ...RENT, essential: true, via: 'no-kind' as const },
]
/** Behind the benchmarks gate, with a card that asks how a household lives and one that asks for whom. */
const COMPARED = {
  subscriptions: { count: 3, perMonth: 40 },
  spendingByKind: { groceries: 300, eating_out: 100, transport: 300, housing: 900 },
}
/** The cards load by themselves: wait for them. */
const compared = async () => {
  await vi.waitFor(() => {
    byId('benchmark-card')
  })
  await settle()
}
/** Two years of spending is where the money goes next, 60,000 of it, and 500 a month is kept. */
const CHOOSING = {
  cushionMonths: 7,
  liquid: 14000,
  invested: 10000,
  setsAsideYearly: true,
  yearlyBills: { count: 2, perYear: 900, perMonth: 75 },
}
const CARD = {
  cushionMonths: 1,
  liquid: 2000,
  debts: [
    {
      ...{ kind: 'card' as const, id: 3, name: null, owed: 900, rate: 19.9 },
      ...{ payment: null, carried: true, expensive: true },
    },
  ],
}
const ENOUGH = { cushionMonths: 7, liquid: 14000, invested: 800000 }

const SCENES: readonly Scene[] = [
  ...step('a cushion to grow', {}),
  ...step('a question about yearly bills', {
    cushionMonths: 4,
    liquid: 8000,
    yearlyBills: { count: 2, perYear: 900, perMonth: 75 },
  }),
  ...step('the amount of a year', ENOUGH),
  ...step('the accounts are not read', {
    accountsKnown: false,
    liquid: null,
    cushionMonths: null,
  }),
  ...step('months to import', { monthsInYear: 4, firm: false }),
  ...step('a card to pay off', CARD),
  scene(
    'what comes after a debt',
    () => {
      const view = viewer(facts(CARD))
      return <NextStepPart step={view().next} view={view()} />
    },
    { then: behind('[data-test-id="next-step-more"]') }
  ),
  scene('the step of one profile of two, folded', () => {
    const view = viewer(facts())
    return (
      <NextStepCard
        step={view().next}
        view={view()}
        profile="Beach house"
        collapsed
        onCollapsedChange={() => {}}
      />
    )
  }),
  scene('what is reached', () => {
    const f = facts()
    const view = viewer(f)
    return (
      <ReachedRow
        circles={pathCircles(view().placement, f, view().rows, view().words)}
        rows={view().rows}
      />
    )
  }),
  scene('working it out', () => <WorkingOut button="" />),
  scene('it did not work out', () => <WorkingOut button="" />, {
    before: () => (failure.said = 'Beach house'),
  }),
  scene('one beside another', () => (
    <Stepper label="Beach house" onStep={{ back: () => {}, on: null }} />
  )),
  sheet('a circle being made, with its pace', 5, CHOOSING, {
    then: behind('[data-leaf="5"] button'),
  }),
  sheet('a circle that is reached', 3, {}),
  sheet('a circle still to come', 6, {}),
  sheet('a circle that waits on the months', 2, {
    ...{ months: [], averaged: false, monthsInYear: 12 },
    ...{ income: null, ownIncome: null, spending: null, annualSpending: null, essentials: null },
  }),
  sheet('the questions under the numbers', 2, { windowCategories }),
  sheet('what is needed every month', 3, {
    windowCategories,
    unsure: { categories: 1, uncategorised: 0, all: false },
  }),
  sheet('the question under a check', 4, {
    yearlyBills: { count: 2, perYear: 900, perMonth: 75 },
  }),
  sheet('the amount of a year, in the sheet', 7, ENOUGH),
  sheet(
    'the amount of a year, given',
    7,
    { ...ENOUGH, enoughPerYear: 45000 },
    { answers: { enoughPerYear: { amount: 45000, currency: 'EUR' } } }
  ),
  sheet(
    'a circle that is shared',
    4,
    { yearlyBills: { count: 2, perYear: 900, perMonth: 75 } },
    {
      readOnly: true,
    }
  ),
  sheet('the numbers of one that is shared', 2, { windowCategories }, { readOnly: true }),
  sheet('the figures a circle is compared with', 2, COMPARED, { gate: true, then: compared }),
  sheet('the figures one that is shared is compared with', 2, COMPARED, {
    ...{ readOnly: true, gate: true, then: compared },
  }),
]

/**
 * Names a person gave, the titles of the articles, which shared/articles.ts still says in English, and
 * what benchmarks.json says of its figures: how a band was drawn, and what a source is called.
 */
const THEIRS = [
  ...['Beach house', 'Allowance', 'Rent', 'Home', 'EUR'],
  ...Object.values(ARTICLES).map(({ title }) => title),
  ...BENCHMARKS.derivations.map(({ text }) => text),
  ...BENCHMARKS.sources.flatMap(({ title, publisher }) => [title, publisher]),
]

setTheStage({ now: new Date('2026-10-15T09:00:00') })

const part = (selector: string) => words(one(selector))
const card = () => part('[data-test-id="next-step-card"]')
const leaf = (circle: CircleNumber) => part(`[data-leaf="${circle}"]`)
const checks = () => part('[data-test-id="circle-fold-checks"]')
const numbers = () => part('[data-test-id="circle-fold-numbers"]')
const tip = () => plain(one('[role="tooltip"]').textContent)
const plain = (text: string) => text.replaceAll('\u00a0', ' ')

describe('Your next step, word for word', () => {
  it.each([
    [
      'a cushion to grow, on Dashboard',
      [
        ...['Your next step', 'Solid ground', 'Step details'],
        'Grow your cushion to three months',
        '€2,000 to go: €4,000 you can reach, against €2,000 needed a month.',
        ...['2 months', '3 months', 'Open Goals'],
        ...['grow your cushion to six months and keep €30 more a month.', 'After this:'],
        ...['See all seven circles', 'How circles work'],
      ],
    ],
    [
      'the amount of a year, on Dashboard',
      [
        ...['Your next step', 'More than enough', 'Step details'],
        'What would a year of more than enough cost?',
        'Work optional is reached. Your own number decides the last circle; there is no default.',
        ...['EUR', 'A year of more than enough, in EUR', 'Save'],
        ...['See all seven circles', 'How circles work'],
      ],
    ],
    [
      'the amount of a year, on Progress',
      [
        ...['Your next step', 'What would a year of more than enough cost?'],
        'Work optional is reached. Your own number decides the last circle; there is no default.',
        ...['EUR', 'A year of more than enough, in EUR', 'Save'],
      ],
    ],
    [
      'the accounts are not read, on Progress',
      [
        ...['Your next step', 'Reload your accounts'],
        ...["They didn't load, so the cushion check is waiting.", 'Reload'],
      ],
    ],
    [
      'the accounts are not read, on Dashboard',
      [
        ...['Your next step', 'Breathing room', 'Step details', 'Reload your accounts'],
        ...["They didn't load, so the cushion check is waiting.", 'Reload'],
        ...['See all seven circles', 'How circles work'],
      ],
    ],
    [
      'months to import, on Progress',
      [
        ...['Your next step', 'About this step', 'Import the rest of your year'],
        'A month counts once it holds 3 entries.',
        ...[ARTICLES['bank-year'].title, '(lesson, opens in a new tab)', 'Open Import'],
      ],
    ],
    [
      'the step of one profile of two, folded',
      [
        ...['Your next step', 'Solid ground', 'Step details', 'For Beach house only'],
        'Grow your cushion to three months',
      ],
    ],
  ])('%s', async (scene, says) => {
    await play(SCENES, scene)
    expect(card()).toEqual(says)
  })

  it('what comes after it reads as one sentence', async () => {
    await play(SCENES, 'a cushion to grow, on Dashboard')
    const after = byId('next-step-then')
    expect(plain(after.textContent)).toBe(
      'After this: grow your cushion to six months and keep €30 more a month.'
    )
    expect(after.querySelector('b')!.textContent).toBe('After this:')
  })

  it('and stands behind the (i) on Progress, after the small print', async () => {
    await play(SCENES, 'what comes after a debt')
    expect(tip()).toBe(
      '10% is a rule of thumb from personal-finance guides, not an official line. After this: grow your cushion to three months, then to six months.'
    )
  })
})

describe('the seven, word for word', () => {
  it('the row of the reached', async () => {
    await play(SCENES, 'what is reached')
    expect(words(stage())).toEqual([
      '3 of 7 reached',
      ...['Clear picture', '12 of 12 months on file', '96% of spending sorted.'],
      ...['Paying your way', 'Own income covers 120% of spending'],
      '€3,000 in, €2,500 out a month.',
      ...['Breathing room', '2 months of essentials'],
      '€4,000 you can reach, against €2,000 needed a month.',
    ])
  })

  it.each([
    ['working it out', ['Working it out from your numbers.']],
    ['it did not work out', ['Beach house', 'Try again']],
    ['one beside another', ['Previous', 'Beach house', 'Next']],
  ])('%s', async (scene, says) => {
    await play(SCENES, scene)
    expect(words(stage())).toEqual(says)
  })
})

describe('the sheet of a circle, word for word', () => {
  it('one being made: how far it is, and at which pace', async () => {
    await play(SCENES, 'a circle being made, with its pace')
    expect(byId('progress-sheet-close').getAttribute('aria-label')).toBe('Close')
    expect(leaf(5)).toEqual([
      ...["You're here", 'Room to choose'],
      'Two years of spending set aside: room to change jobs, move or take time off.',
      ...['20%', '€12,000 of €60,000', '€48,000 to two years of spending.'],
      ...['About 8 years at your pace', 'About this pace'],
    ])
    expect(tip()).toBe(
      "Counts what you've invested, plus money in reach beyond six months of essentials. The pace is what you kept over your last 12 finished months, €500 a month, if all of it goes here."
    )
    expect(part('nav')).toEqual([
      ...['Clear picture', 'Paying your way', 'Breathing room', 'Solid ground'],
      ...['Room to choose', 'Work optional', 'More than enough'],
    ])
    expect(one('nav').getAttribute('aria-label')).toBe('Your seven circles')
    expect(byId('circles-guide-link').textContent.trim()).toBe('How circles work')
  })

  it('one with no share to say keeps its figure', async () => {
    await play(SCENES, 'a circle that is reached')
    expect(leaf(4).slice(3, 7)).toEqual([
      '2',
      'of 3 months',
      '€2,000 to go.',
      'About 4 months at your pace',
    ])
  })

  it.each([
    [
      'a circle that is reached',
      [
        ...['Checks', 'It needs this one.'],
        ...['A month of essentials', 'Met', 'Needed to reach Breathing room'],
        ...[ARTICLES['first-cushion'].title, '(lesson, opens in a new tab)'],
      ],
    ],
    [
      'the question under a check',
      [
        ...['Checks', 'It needs 2 of these, and 2 more are optional.'],
        ...['No debt at 10% or more', 'Met', 'No loans or cards on file.'],
        'Needed to reach Solid ground',
        '10% is a rule of thumb from personal-finance guides, not an official line.',
        ...['Yearly bills set aside', 'Not known yet', 'Waiting on your answer'],
        ...['Do you set this aside each month?', 'Do you set this aside each month?'],
        ...['Yes', 'Not yet'],
        ...['Three months of essentials', 'Not yet', '€6,000 would be three months. €2,000 to go.'],
        'Needed to reach Solid ground',
        ...['Six months of essentials', 'Not yet'],
        '€12,000 would be six months. €8,000 to go. Six is where most guides stop.',
      ],
    ],
  ])('the checks: %s', async (scene, says) => {
    await play(SCENES, scene)
    expect(checks()).toEqual(says)
  })

  it.each(['on Dashboard', 'on Progress'])('the amount of a year, left empty %s', async (where) => {
    await play(SCENES, `the amount of a year, ${where}`)
    await click('form button')
    expect(words(one('form'))).toContain('Enter what a year would cost, above 0.')
  })

  it('the amount of a year, given', async () => {
    await play(SCENES, 'the amount of a year, given')
    expect(words(byId('circle-question-enough'))).toEqual([
      'What would a year of more than enough cost?',
      'EUR',
      'A year of more than enough, in EUR',
      'Save',
    ])
  })

  it('the checks of one that is shared', async () => {
    await play(SCENES, 'a circle that is shared')
    expect(checks()).toContain('Only the profile owner can answer this question.')
  })

  it('the numbers of one that is shared', async () => {
    await play(SCENES, 'the numbers of one that is shared')
    expect(numbers()).toContain(
      'The owner shares this profile as View only, so its answers are theirs to change.'
    )
  })

  it.each([
    [
      'the questions under the numbers',
      [
        ...['Your numbers', 'Averages over January 2025 to December 2025. Balances as of today.'],
        ...[
          'Income a month',
          '€3,000',
          'Own income a month',
          '€3,000',
          'Spending a month',
          '€2,500',
        ],
        'Is any of your income support you expect to stop, from family for example?',
        'Tick each one that is. Own income is counted without them.',
        ...['Allowance', '€400 a month', 'Save'],
      ],
    ],
    [
      'what is needed every month',
      [
        ...['Your numbers', 'Averages over January 2025 to December 2025. Balances as of today.'],
        ...['Money you can reach', '€4,000', 'Needed every month', '€2,000'],
        '1 category counts as needed because nothing says otherwise. Choose what you need every month.',
        ...['Debts', 'None'],
        'Which of these do you need every month, whatever happens?',
        'Your cushion is counted in months of these. Each choice is kept with its category on Categories.',
        ...['Rent', '€900 a month', 'Save'],
      ],
    ],
  ])('the numbers: %s', async (scene, says) => {
    await play(SCENES, scene)
    expect(numbers()).toEqual(says)
  })
})

noPlainWordIsLeft(SCENES, THEIRS)
