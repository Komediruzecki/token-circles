/**
 * Settings > General, About this space, against the real local-first router on fake-indexeddb:
 * the production build holds back setup's region and household questions with the benchmarks they
 * choose figures for (core/guidanceGate.ts); every other build asks them. The answers the circles
 * asked for are listed in every build, each changeable, and "Remove answer" clears one so its
 * circle asks again. Round invented values.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { __resetExploreForTest, exploreAllLevels } from '../../core/guidanceExplore'
import { setSettingsTab } from '../../core/settingsStore'
import { getDB } from '../../core/storage/idb'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../Settings'), import('../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  __resetExploreForTest()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  __resetExploreForTest()
  sessionStorage.clear()
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const card = () => host.querySelector('[data-test-id="settings-about-space"]')

async function openGeneral(): Promise<void> {
  // About this space loads while Settings is the page on screen (refetchOnActive).
  setPage('settings')
  setSettingsTab('general')
  const { default: Settings } = await import('../Settings')
  dispose = render(() => <Settings />, host)
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="settings-currency-select"]')).not.toBeNull()
  })
}

/** The answers record as the local-first router keeps it for profile 1. */
async function storedAnswers(): Promise<Record<string, unknown>> {
  const db = await getDB()
  const row = (await db.get('settings', 'guidance:1')) as { value?: unknown } | undefined
  return typeof row?.value === 'string' ? (JSON.parse(row.value) as Record<string, unknown>) : {}
}

async function storeAnswers(answers: Record<string, unknown>): Promise<void> {
  const db = await getDB()
  await db.put('settings', { key: 'guidance:1', value: JSON.stringify(answers) })
}

const answer = (name: string) => host.querySelector(`[data-test-id="settings-answer-${name}"]`)

it("holds back the space questions in the production build, and keeps the circles' answers", async () => {
  vi.stubEnv('MODE', 'production')
  await openGeneral()
  expect(card()).not.toBeNull()
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="settings-circle-answers-empty"]')?.textContent).toBe(
      'Nothing yet. A circle asks when an answer would change one of its checks.'
    )
  })
  expect(host.textContent).toContain('What your circles asked')
  expect(host.textContent).not.toContain('Where do you live?')
  expect(host.querySelector('[data-test-id="settings-space-region"]')).toBeNull()
  expect(host.querySelector('[data-test-id="explore-all-levels-card"]')).toBeNull()
  expect(host.querySelector('[data-test-id="explore-all-levels-toggle"]')).toBeNull()
})

it('lists each answer the circles asked for, with the support by name', async () => {
  vi.stubEnv('MODE', 'production')
  const db = await getDB()
  const income = { profile_id: 1, type: 'income', color: '#3b6fe0' }
  await db.add('categories', { ...income, id: 5, name: 'Family help' })
  await db.add('categories', { ...income, id: 6, name: 'Allowance' })
  await storeAnswers({
    carriesCardBalance: false,
    setsAsideYearly: true,
    supportCategoryIds: [5, 6],
    kindsAsked: true,
    savedElsewhere: { amount: 12000, currency: 'EUR' },
    enoughPerYear: { amount: 48000, currency: 'EUR' },
    freeMoney: { region: 'DE', answer: 'taken' },
    tenure: 'mortgage',
  })
  await openGeneral()
  await vi.waitFor(() => {
    expect(answer('yearly-bills')).not.toBeNull()
  })
  // The card question was dropped on 16 Nov 2026: a stored answer to it is not listed.
  expect(answer('card')).toBeNull()
  expect(host.textContent).not.toContain('carry a balance')
  const chosen = (name: string) =>
    [...(answer(name)?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ?? [])]
      .filter((radio) => radio.checked)
      .map((radio) => radio.closest('label')?.textContent)
  expect(chosen('yearly-bills')).toEqual(['Yes'])
  expect(host.querySelector('[data-test-id="settings-answer-support-value"]')?.textContent).toBe(
    'Family help and Allowance.'
  )
  expect(answer('essentials')?.textContent).toContain(
    'Each choice is kept with its category on Categories.'
  )
  expect(
    host.querySelector<HTMLInputElement>('[data-test-id="settings-answer-saved-elsewhere-amount"]')
      ?.value
  ).toBe('12000')
  expect(
    host.querySelector<HTMLInputElement>('[data-test-id="settings-answer-enough-amount"]')?.value
  ).toBe('48000')
  // Free money and how the household lives are held back with the benchmarks in production.
  expect(answer('free-money')).toBeNull()
  expect(answer('tenure')).toBeNull()
  expect(host.textContent).not.toContain('How do you live?')
})

it("lists the answers when the categories can't be read, the support as a count", async () => {
  vi.stubEnv('MODE', 'production')
  const db = await getDB()
  // No colour: the categories read fails its check.
  await db.add('categories', { id: 5, profile_id: 1, name: 'Family help', type: 'income' })
  await storeAnswers({ supportCategoryIds: [5, 6], carriesCardBalance: true })
  await openGeneral()
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="settings-answer-support-value"]')?.textContent).toBe(
      '2 income categories.'
    )
  })
  expect(answer('card')).toBeNull()
})

// Guard: the card question was dropped on 16 Nov 2026. A card answer stored before then is not an
// answer the circles asked for, so on its own it leaves the list empty.
it('lists nothing for a stored card answer alone', async () => {
  const { CircleAnswers } = await import('../../components/guidance/CircleAnswers')
  for (const carriesCardBalance of [false, true]) {
    dispose = render(
      () => (
        <CircleAnswers
          answers={{ carriesCardBalance }}
          currency="EUR"
          categoryNames={null}
          gate
          region="DE"
          disabled={false}
          onSave={async () => true}
        />
      ),
      host
    )
    expect(host.querySelector('[data-test-id="settings-circle-answers-empty"]')).not.toBeNull()
    expect(answer('card')).toBeNull()
    expect(host.textContent).not.toContain('carry a balance')
    dispose()
    dispose = undefined
  }
})

it('changes an answer here, and removes one so its circle asks again', async () => {
  vi.stubEnv('MODE', 'production')
  // A card answer stored before the question was dropped is kept as it is, unread.
  await storeAnswers({ carriesCardBalance: false, setsAsideYearly: true })
  await openGeneral()
  await vi.waitFor(() => {
    expect(answer('yearly-bills')).not.toBeNull()
  })
  const notYet = [...answer('yearly-bills')!.querySelectorAll('label')].find(
    (label) => label.textContent === 'Not yet'
  )!
  notYet.querySelector('input')!.click()
  await vi.waitFor(async () => {
    expect((await storedAnswers()).setsAsideYearly).toBe(false)
  })

  host
    .querySelector<HTMLButtonElement>('[data-test-id="settings-answer-yearly-bills-remove"]')!
    .click()
  await vi.waitFor(async () => {
    expect(await storedAnswers()).toEqual({ carriesCardBalance: false })
  })
  await vi.waitFor(() => {
    expect(answer('yearly-bills')).toBeNull()
  })
})

it('asks where you live and who the space covers in every other build', async () => {
  vi.stubEnv('MODE', 'dev')
  await storeAnswers({ freeMoney: { region: 'DE', answer: 'not-sure' } })
  await openGeneral()
  expect(card()).not.toBeNull()
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="settings-space-region"]')).not.toBeNull()
  })
  expect(host.querySelector('[data-test-id="settings-space-household"]')).not.toBeNull()
  // The free-money answer, with its question for the region it was asked for.
  await vi.waitFor(() => {
    expect(answer('free-money')?.textContent).toContain('salary conversion')
  })
})

it('lists how the household lives in every other build, to change or remove', async () => {
  vi.stubEnv('MODE', 'dev')
  await storeAnswers({ region: 'UK', tenure: 'rentSocial' })
  await openGeneral()
  await vi.waitFor(() => {
    expect(answer('tenure')).not.toBeNull()
  })
  const chips = () => [...answer('tenure')!.querySelectorAll('label')]
  // The UK's figures tell social renters apart, so its choices do too.
  expect(chips().map((label) => label.textContent)).toEqual([
    'Rent privately',
    'Rent social housing',
    'Own with a mortgage',
    'Own outright',
    'Live with family',
  ])
  expect(chips().find((label) => label.querySelector('input')!.checked)?.textContent).toBe(
    'Rent social housing'
  )
  chips()
    .find((label) => label.textContent === 'Own outright')!
    .querySelector('input')!
    .click()
  await vi.waitFor(async () => {
    expect((await storedAnswers()).tenure).toBe('outright')
  })
  host.querySelector<HTMLButtonElement>('[data-test-id="settings-answer-tenure-remove"]')!.click()
  await vi.waitFor(async () => {
    expect(await storedAnswers()).toEqual({ region: 'UK' })
  })
  await vi.waitFor(() => {
    expect(answer('tenure')).toBeNull()
  })
})

it('shows the dev-only Explore all levels toggle in dev, flips preview state, and never writes settings', async () => {
  vi.stubEnv('MODE', 'dev')
  await openGeneral()
  const exploreCard = host.querySelector('[data-test-id="explore-all-levels-card"]')
  expect(exploreCard).not.toBeNull()
  expect(exploreCard?.textContent).toContain('Dev only')
  expect(exploreCard?.textContent).toContain('Explore all levels (preview)')

  const toggle = host.querySelector<HTMLButtonElement>(
    '[data-test-id="explore-all-levels-toggle"]'
  )!
  expect(toggle.getAttribute('role')).toBe('switch')
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  expect(host.querySelector('[data-test-id="explore-all-levels-open"]')).toBeNull()

  toggle.click()
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  expect(exploreAllLevels()).toBe(true)
  expect(sessionStorage.getItem('tc_dev_explore_all_levels')).toBe('1')
  const openLink = host.querySelector<HTMLAnchorElement>('[data-test-id="explore-all-levels-open"]')
  expect(openLink?.getAttribute('href')).toBe('#progress')
  expect(openLink?.textContent).toBe('Open Progress')

  // Turning preview mode on/off never persists anything into profile settings.
  expect(await storedAnswers()).toEqual({})

  toggle.click()
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  expect(exploreAllLevels()).toBe(false)
  expect(sessionStorage.getItem('tc_dev_explore_all_levels')).toBeNull()
  expect(await storedAnswers()).toEqual({})
})

// Progress ignores the preview on a profile shared as View only, so the toggle must not offer it.
it('leaves the Explore all levels toggle out on a profile shared as View only', async () => {
  vi.stubEnv('MODE', 'dev')
  const { setCurrentProfile } = await import('../../core/appStore')
  const { ExploreLevelsToggle } = await import('../../components/guidance/ExploreLevelsToggle')
  setCurrentProfile({
    id: 2,
    name: 'Robin Sample',
    created_at: '2026-01-01T00:00:00.000Z',
    visibility: 'household_view',
    is_owner: false,
  })
  try {
    dispose = render(() => <ExploreLevelsToggle />, host)
    expect(host.querySelector('[data-test-id="explore-all-levels-card"]')).toBeNull()
    dispose()
    setCurrentProfile(null)
    dispose = render(() => <ExploreLevelsToggle />, host)
    expect(host.querySelector('[data-test-id="explore-all-levels-card"]')).not.toBeNull()
  } finally {
    setCurrentProfile(null)
  }
})
