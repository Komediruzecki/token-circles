/**
 * The Retirement page: each sentence in English, and no plain word left in the test language. What it does
 * is held by retirementPlanner.test.tsx and the form tests beside it, what its chart and the two checks say
 * by retirementWords.test.ts.
 */
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../../shared/retirementSettings'
import { serverSays } from '../../__tests__/fakeServer'
import {
  agree,
  byId,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  settle,
  stage,
  type,
  words,
} from '../../__tests__/scenes'
import { unmovedTexts } from '../../__tests__/unmovedTexts'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { confirmRequests } from '../../core/confirmStore'
import { openLanguage } from '../../core/language'
import { setOrbitAddFailed } from '../../core/orbitAdd'
import { toasts } from '../../core/toastStore'
import type { Answer } from '../../__tests__/fakeServer'
import type { Scene } from '../../__tests__/scenes'

vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)

const HOME = { id: 1, name: 'Home', is_owner: true }
const PLAN = '/api/retirement/settings'
const GOALS = '/api/retirement-goals'

const lifestyle = (id: string, label: string, monthlySpendToday: number) => ({
  id,
  label,
  monthlySpendToday,
})
/** Three years to go, so the chart has few points: the village is within reach, the yacht is not. */
const settings = (extra: object = {}) => ({
  ...DEFAULT_SETTINGS,
  netWorth: 350_000,
  monthlyContribution: 1500,
  birthMonth: '1940-05',
  lifestyles: [lifestyle('a', 'Village', 1200), lifestyle('b', 'Yacht', 90_000)],
  ...extra,
})
const plan = (extra: object = {}) => ({
  settings: settings(extra),
  filled: [],
  missing: [],
  startMonth: '2026-12',
})
const DETAIL = { mode: 'advanced', monthlyIncome: 3000, monthlyExpenses: 1500 }

const goal = (id: number, extra: object = {}) => ({
  id,
  name: `Pot ${id}`,
  target_amount: 1000,
  current_amount: 250,
  deadline: null,
  monthly_contribution: null,
  expected_return_rate: null,
  current_age: null,
  retirement_age: null,
  profile_id: 1,
  ...extra,
})
const BRIDGE = goal(2, { monthly_contribution: 20, expected_return_rate: 6.5, retirement_age: 65 })

const scene = (
  name: string,
  {
    says = plan(),
    goals = { goals: [] },
    then = {},
    act = async () => {},
  }: {
    says?: Answer
    goals?: Answer
    then?: Record<string, Answer>
    act?: () => Promise<unknown>
  } = {}
): Scene => [
  name,
  { [`GET ${PLAN}`]: says, [`GET ${GOALS}`]: goals, ...then },
  async () => {
    setPage('retirement')
    setProfiles([HOME] as never)
    setCurrentProfile(HOME as never)
    const { default: Page } = await import('../retirementRedesign/RetirementRedesign')
    await draw(() => <Page />)
    await act()
  },
]
const inOrder =
  (...acts: readonly (() => Promise<unknown>)[]) =>
  async () => {
    for (const act of acts) await act()
  }
/** Sent as Enter sends it. */
const send = (within: string) => async () => {
  one(`${within} form`).dispatchEvent(
    new SubmitEvent('submit', { bubbles: true, cancelable: true })
  )
  await settle()
}
const write = (id: string, value: string) => () => type(`[data-test-id="${id}"]`, value)

const savePlan = send('[data-test-id="retirement-assumptions"]')
const inflation = write('retirement-input-inflation', '3')
const change = (name: string, answer: Answer) =>
  scene(name, {
    says: plan(DETAIL),
    then: { [`PUT ${PLAN}`]: answer },
    act: inOrder(inflation, savePlan),
  })

const saveGoal = send('[data-test-id="retirement-modal"]')
const editGoal = () => press('retirement-goal-edit-btn')
/** The one button of a list with nothing in it yet. */
const newGoal = async () => {
  one('section h3 ~ button').click()
  await settle()
}

const fill = inOrder(
  write('retirement-form-name', 'Pot 3'),
  write('retirement-form-target-amount', '1000'),
  write('retirement-form-current-age', '40'),
  write('retirement-form-retirement-age', '65'),
  write('retirement-form-expected-return', '5')
)
const added = (name: string, answer: Answer) =>
  scene(name, {
    then: { [`POST ${GOALS}`]: answer },
    act: inOrder(newGoal, fill, saveGoal),
  })
const edited = (name: string, answer: Answer) =>
  scene(name, {
    goals: { goals: [BRIDGE] },
    then: { [`PUT ${GOALS}/2`]: answer },
    act: inOrder(editGoal, saveGoal),
  })
const askToDelete = () => press('retirement-goal-delete-btn')
const deleted = (name: string, answer: Answer) =>
  scene(name, {
    goals: { goals: [goal(1)] },
    then: { [`DELETE ${GOALS}/1`]: answer },
    act: inOrder(askToDelete, agree),
  })

const TWO_GOALS = { goals: [goal(1), BRIDGE] }
const STEADY: readonly Scene[] = [
  scene('a plan'),
  scene('a plan with no birth month', {
    says: plan({ birthMonth: null, lifestyles: [lifestyle('a', 'Village', 1200)] }),
  }),
  scene('a plan in detail', { says: plan(DETAIL), goals: TWO_GOALS }),
  scene('a plan in detail with no birth month', {
    says: plan({ ...DETAIL, birthMonth: null }),
    goals: { goals: [goal(1)] },
  }),
  scene('a plan with one year to go', { says: plan({ birthMonth: '1936-12' }) }),
  scene('one year of the chart', {
    act: async () => {
      one('rect[tabindex]').dispatchEvent(new FocusEvent('focus'))
      await settle()
    },
  }),
  scene('one year of the chart with no birth month', {
    says: plan({ birthMonth: null }),
    act: async () => {
      one('rect[tabindex]').dispatchEvent(new FocusEvent('focus'))
      await settle()
    },
  }),
  scene('the goals are not read', { goals: 'offline' }),
  scene('the plan changed', { says: plan(DETAIL), act: inflation }),
  change('the plan is saved', {
    settings: settings({ ...DETAIL, annualInflationPct: 3 }),
    filled: [],
    missing: [],
  }),
  change('the plan is not saved', 'offline'),
  change('the plan is refused without a reason', 'breaks'),
  scene('figures that do not fit', {
    says: plan(DETAIL),
    act: inOrder(
      write('retirement-input-inflation', '60'),
      write('retirement-input-swr', '30'),
      write('retirement-input-life', '200'),
      savePlan
    ),
  }),
  scene('a new goal', { act: newGoal }),
  scene('a goal opened to edit', { goals: { goals: [BRIDGE] }, act: editGoal }),
  scene('a goal with nothing in it', { act: inOrder(newGoal, saveGoal) }),
  added('a goal is added', { id: 3 }),
  added('a goal is not added', 'offline'),
  added('a goal is refused without a reason', 'breaks'),
  edited('a goal is saved', { ok: true }),
  scene('a goal to delete', { goals: { goals: [goal(1)] }, act: askToDelete }),
  deleted('a goal is deleted', { ok: true }),
  deleted('a goal is not deleted', 'offline'),
  deleted('a goal is not deleted, without a reason', 'breaks'),
]
const nameless = () => type('[data-test-id="retirement-lifestyles"] input[type="text"]', '')
/**
 * A lifestyle the app named: its name is the person's from then on, in the language it was made in. One
 * whose own name was taken out has none until it is saved, so what stands for it follows the language.
 */
const NAMED: readonly Scene[] = [
  scene('the plan is not read', { says: 500 }),
  scene('the plan is reset', { act: () => press('retirement-reset-defaults') }),
  scene('one more lifestyle', {
    says: plan(DETAIL),
    act: () => press('retirement-add-lifestyle'),
  }),
  scene('a lifestyle whose name is taken out', { says: plan(DETAIL), act: nameless }),
]
const SCENES: readonly Scene[] = [...STEADY, ...NAMED]

/** Names a person gave, and the tour's name, which core/spotlightStore.ts still says in English. */
const THEIRS = ['Village', 'Yacht', 'Pot 1', 'Pot 2', 'Pot 3', 'Home', ': Retirement']

setTheStage({ now: new Date('2026-12-25T09:00:00') })

const plain = (text: string) => text.replaceAll('\u00a0', ' ')
const part = (id: string) => words(byId(id))
/** From the goals' heading to the end of the page. */
const goalsPart = () => {
  const all = words(stage())
  return all.slice(all.indexOf('Retirement goals'))
}
const notices = () => toasts().map(({ type: kind, message }) => [kind, plain(message)])
const notice = (id: string) => plain(byId(id).textContent)

/** A part without the months and years its menus list. */
const besideMenus = (id: string) => {
  const menus = new Set([...document.querySelectorAll('option')].map((o) => o.textContent.trim()))
  return part(id).filter((text) => text === 'Month' || text === 'Year' || !menus.has(text))
}
const MENUS = ['Birth month', 'Month', 'Month', 'Year', 'Year']
const DERIVED = 'Derived from €350,000 in your accounts and €1,500 in monthly savings.'
const simple = (horizon: string) => [
  'Plan assumptions',
  DERIVED,
  ...MENUS,
  'Monthly contribution',
  '€',
  'Monthly contribution slider',
  'Expected return',
  '7.0%',
  'Plan horizon',
  horizon,
  'Safe withdrawal rate',
  '4.0%',
  'Village',
  '€1,200 / mo',
  '€360k pot',
]
const oneLifestyle = [
  'Lifestyle name',
  'Lifestyle name',
  "Monthly spending in today's money",
  "Monthly spending in today's money",
  'Remove lifestyle',
]
const inDetail = (untilAge: string[], button: string) => [
  'Plan assumptions',
  DERIVED,
  ...MENUS,
  'Expected return',
  '7.0%',
  'Savings and investments today',
  'Inflation (%)',
  'Monthly income',
  'Monthly expenses',
  'Withdrawal rate (%)',
  'Plan until age',
  ...untilAge,
  'Retirement lifestyles',
  ...oneLifestyle,
  ...oneLifestyle,
  'Add a lifestyle',
  button,
]

describe('the plan, word for word', () => {
  it('its header', async () => {
    await play(SCENES, 'a plan')
    expect(part('retirement-header')).toEqual([
      'Retirement',
      'Retirement planner complexity',
      'Simple',
      'Advanced',
      'Saved',
      'Reset defaults',
      'Tour this page',
      'Search',
      'Activity',
    ])
  })

  // Only while the add button at the bottom right did not load (core/orbitAdd.ts).
  it('its header, with an add button of its own', async () => {
    setOrbitAddFailed(true)
    try {
      await play(SCENES, 'a plan')
      expect(byId('add-retirement-goal-btn').textContent.trim()).toBe('Add goal')
    } finally {
      setOrbitAddFailed(false)
    }
  })

  it.each([
    ['a plan', [...simple('Age 90 (3 yrs)'), 'Yacht', '€90,000 / mo', '€27.00M pot', 'Saved']],
    ['a plan with no birth month', [...simple('Add your birth month'), 'Saved']],
    ['a plan in detail', inDetail([], 'Saved')],
    [
      'a plan in detail with no birth month',
      inDetail(['Add your birth month to plan to an age.'], 'Saved'),
    ],
    ['the plan changed', inDetail([], 'Save assumptions')],
  ])('%s', async (scene, says) => {
    await play(SCENES, scene)
    expect(besideMenus('retirement-assumptions')).toEqual(says)
  })

  it('what its sliders stand at', async () => {
    await play(SCENES, 'a plan')
    expect(
      ['retirement-input-return', 'retirement-input-life', 'retirement-slider-swr'].map((id) =>
        byId(id).getAttribute('aria-valuetext')
      )
    ).toEqual(['7.0%', 'Age 90', '4.0%'])
  })

  it.each([
    ['the plan changed', 'Unsaved changes'],
    ['the plan is saved', 'Saved · just now'],
    ['the plan is reset', 'Unsaved changes'],
  ])('how it stands: %s', async (scene, says) => {
    await play(SCENES, scene)
    expect(part('retirement-header')[4]).toBe(says)
  })

  it.each([
    [
      'the plan is not read',
      'retirement-settings-error',
      ["Your retirement assumptions didn't load. Try again in a moment.", 'Retry'],
    ],
    [
      'the goals are not read',
      'retirement-goals-error',
      ["Your retirement goals didn't load. You're offline. Reconnect and try again.", 'Retry'],
    ],
  ])('%s', async (scene, id, says) => {
    await play(SCENES, scene)
    expect(part(id)).toEqual(says)
  })

  it('what does not fit', async () => {
    await play(SCENES, 'figures that do not fit')
    const fine = new Set([...inDetail([], 'Save assumptions')])
    expect(besideMenus('retirement-assumptions').filter((text) => !fine.has(text))).toEqual([
      'Enter inflation from 0 to 50 percent, like 2.5.',
      'Enter a withdrawal rate from 0.1 to 20 percent, like 4.',
      'Enter an age from 40 to 120, in whole years.',
    ])
  })

  it('the names a lifestyle starts with', async () => {
    await play(SCENES, 'one more lifestyle')
    expect(plain(byId('retirement-results').textContent)).toContain(
      'Yacht and New lifestyle stay out of reach through 2030.'
    )
    await play(SCENES, 'the plan is reset')
    expect(plain(byId('retirement-results').textContent)).toContain(
      'Retirement stays out of reach through 2030.'
    )
  })

  it('a lifestyle whose name is taken out', async () => {
    await play(SCENES, 'a lifestyle whose name is taken out')
    expect(plain(byId('retirement-results').textContent)).toContain(
      'reaches the target for Lifestyle 1 in '
    )
  })

  it('a plan with one year to go', async () => {
    await play(SCENES, 'a plan with one year to go')
    expect(part('retirement-assumptions')).toContain('Age 90 (1 yr)')
    expect(part('retirement-results').filter((text) => text.endsWith('1 year'))).toEqual([
      'Projected net worth over 1 year',
      'Projected net worth over 1 year',
    ])
  })
})

const CHART = 'Projected net worth over 3 years'
describe('the projection, word for word', () => {
  it('the chart and what it comes to', async () => {
    await play(SCENES, 'a plan')
    expect(part('retirement-results')).toEqual([
      'Net worth projection',
      'Your net worth reaches the target for Village in Apr 2027 (age 86). Yacht stays out of reach through 2030.',
      'Projection display toggles',
      "Today's money",
      'Return range ±3%',
      'Milestones',
      CHART,
      CHART,
      ...['€0', '€8.0M', '€16.0M', '€24.0M', '€32.0M'],
      ...['2026', '2027', '2028', '2029'],
      '+3%',
      'Village · €360k',
      'Yacht · €27.00M',
      'Projected',
      '€469k',
      'Age 86 · Village',
      '2026 (Age 86): €350,000',
      '2027 (Age 87): €383,483',
      '2028 (Age 88): €417,995',
      '2029 (Age 89): €453,590',
      '2030 (Age 90): €468,755',
      'Return range ±3%',
      ...['Paid in', '€411,500'],
      ...['Investment growth', '+€57,255'],
      ...['Real return', '4.39%'],
      ...['Runway', '€1,563/mo at 4.0%'],
    ])
  })

  it('both ends of the range, and no age', async () => {
    await play(SCENES, 'a plan with no birth month')
    const says = part('retirement-results')
    expect(says[1]).toBe('Your net worth reaches the target for Village in Apr 2027.')
    expect(says.filter((text) => /^[-+]3|years$|·|: €(350,000|8,043,267)$/.test(text))).toEqual([
      'Projected net worth over 60 years',
      'Projected net worth over 60 years',
      '+3%',
      '-3%',
      'Village · €360k',
      'Apr 2027 · Village',
      '2026: €350,000',
      '2086: €8,043,267',
    ])
  })

  it.each([
    ['one year of the chart', '2026 · Age 86'],
    ['one year of the chart with no birth month', '2026'],
  ])('%s', async (scene, title) => {
    await play(SCENES, scene)
    const says = part('retirement-chart')
    expect(says.slice(says.lastIndexOf(title))).toEqual([
      title,
      ...['Projected', '€350,000', 'Paid in', '€350,000'],
      ...['+3% return', '€350,000', '-3% return', '€350,000'],
    ])
  })
})

const DIALOG = [
  'Goal name',
  'Early retirement pot',
  'Target amount',
  'Saved so far',
  'Current age',
  'Retirement age',
  'Monthly contribution',
  'Expected return (%)',
  'Target date (optional)',
  'Cancel',
]
const NEW = ['Add retirement goal', 'Close retirement goal dialog']
describe('the goals, word for word', () => {
  it.each([
    [
      'a plan',
      [
        'No separate retirement pots added yet',
        'Add your first retirement goal',
        'Track dedicated pots such as an early retirement fund, pension bridge, or healthcare reserve alongside your overall projection.',
        'Add retirement goal',
      ],
    ],
    [
      'a plan in detail',
      [
        '€500 allocated across 2 pots',
        ...['Pot 1', 'Edit Pot 1', 'Delete Pot 1', 'of €1,000 (25%)', '€250', 'Target pot'],
        ...['Pot 2', 'Edit Pot 2', 'Delete Pot 2', 'of €1,000 (25%)', '€250'],
        'Age 65 · €20/mo · 6.5%',
      ],
    ],
    [
      'a plan in detail with no birth month',
      [
        '€250 allocated across 1 pot',
        ...['Pot 1', 'Edit Pot 1', 'Delete Pot 1', 'of €1,000 (25%)', '€250', 'Target pot'],
      ],
    ],
    [
      'the goals are not read',
      [
        "Retirement goals didn't load",
        "Your retirement goals didn't load. You're offline. Reconnect and try again.",
        'Retry',
      ],
    ],
  ])('%s', async (scene, says) => {
    await play(SCENES, scene)
    expect(goalsPart()).toEqual(['Retirement goals', ...says])
  })

  it('what is saved comes first', async () => {
    await play(SCENES, 'a plan in detail')
    expect(notice('retirement-goal-balance')).toBe('€250 of €1,000 (25%)')
  })

  it.each([
    ['a new goal', [...NEW, ...DIALOG, 'Create goal']],
    [
      'a goal opened to edit',
      ['Edit retirement goal', 'Close retirement goal dialog', ...DIALOG, 'Save changes'],
    ],
    [
      'a goal with nothing in it',
      [
        ...NEW,
        ...['Goal name', 'Early retirement pot', 'Give the goal a name.'],
        ...['Target amount', 'Enter the amount you want to retire with.'],
        'Saved so far',
        ...['Current age', 'Enter your age as a whole number from 18 to 100.'],
        'Retirement age',
        'Enter the age you want to retire at, a whole number from 18 to 100.',
        'Monthly contribution',
        'Expected return (%)',
        'Enter the return you expect each year, like 7, or 0 for none.',
        ...['Target date (optional)', 'Cancel', 'Create goal'],
      ],
    ],
  ])('%s', async (scene, says) => {
    await play(SCENES, scene)
    expect(part('retirement-modal')).toEqual(says)
  })

  it.each([
    [
      'the plan is not saved',
      'retirement-assumptions-notice',
      "You're offline. Reconnect and try again.",
    ],
    [
      'the plan is refused without a reason',
      'retirement-assumptions-notice',
      "Couldn't save your retirement plan. Try again.",
    ],
    ['a goal is not added', 'retirement-form-notice', "You're offline. Reconnect and try again."],
    [
      'a goal is refused without a reason',
      'retirement-form-notice',
      "Couldn't save the retirement goal. Try again.",
    ],
  ])('%s', async (scene, id, says) => {
    await play(SCENES, scene)
    expect(notice(id)).toBe(says)
  })

  it('the question before one is deleted', async () => {
    await play(SCENES, 'a goal to delete')
    expect(
      confirmRequests().map(({ title, message, confirmText }) => [title, message, confirmText])
    ).toEqual([[null, 'Are you sure? This can’t be undone.', 'Delete']])
  })

  it.each([
    ['the plan is saved', 'success', 'Saved your retirement assumptions.'],
    ['the plan is reset', 'info', 'Reset retirement assumptions to defaults.'],
    ['a goal is added', 'success', 'Added "Pot 3" to your retirement goals.'],
    ['a goal is saved', 'success', 'Saved your changes to "Pot 2".'],
    ['a goal is deleted', 'success', 'Deleted "Pot 1".'],
    ['a goal is not deleted', 'error', "You're offline. Reconnect and try again."],
    ['a goal is not deleted, without a reason', 'error', "Couldn't delete that retirement goal."],
  ])('%s, in the corner', async (scene, kind, says) => {
    await play(SCENES, scene)
    expect(notices()).toEqual([[kind, says]])
  })
})

noPlainWordIsLeft(STEADY, THEIRS)
noPlainWordIsLeft(NAMED, [...THEIRS, 'Retirement', 'New lifestyle'])

describe('a lifestyle the app names', () => {
  it.each(NAMED)('%s: in the language of the moment', async (_name, answers, act) => {
    serverSays(answers)
    await openLanguage('en-XA')
    await act()
    expect(unmovedTexts(document.body, THEIRS)).toEqual([])
  })
})
