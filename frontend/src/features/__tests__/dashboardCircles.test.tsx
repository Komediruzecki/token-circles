/**
 * The circles on the Dashboard: the savings gauge and Your next step.
 *
 * Both are worked out for the active profile, while the cards around them add up every profile
 * selected (review A6). With more than one selected, both name the profile they are about; with
 * one, the whole page is that profile and neither does. On the redesigned Dashboard
 * (features/dashboardRedesign) Your next step sits on Overview and the savings gauge on Wealth.
 *
 * Pages stay mounted once visited (core/appStore.ts), so both follow a change of the selection
 * while the Dashboard is open: Settings and the sidebar store the new selection and bump the
 * profile version, and the name comes or goes with it.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { placeCircle } from '../../../../shared/guidance/circles'
import { ledgerRows, ledgerStatus } from '../../../../shared/guidance/ledger'
import { nextStepOf, nextStepOnceHidden } from '../../../../shared/guidance/nextStep'
import { facts, words } from '../../core/__tests__/guidanceFixtures'
import { bumpProfileVersion, setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { setPeriod } from '../../core/periodStore'
import type { GuidanceView } from '../../core/guidance'

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  const empty = async (url: string) => {
    const path = url.split('?')[0]
    if (path === '/api/analytics/daily-heatmap') return { dates: {} }
    if (path === '/api/budgets/alerts') return { alerts: [] }
    return []
  }
  const typed: Record<string, () => Promise<unknown>> = {
    getDashboard: async () => ({
      totalIncome: 0,
      totalExpenses: 0,
      balance: 0,
      incomeByCategory: [],
      expenseByCategory: [],
      recentTransactions: [],
      upcomingBills: [],
    }),
    getDashboardCharts: async () => ({
      monthly: [],
      cashFlow: [],
      currency: 'EUR',
    }),
    getNetWorth: async () => ({ totalNetWorth: 0, timeline: [] }),
  }
  return {
    ...original,
    apiGet: vi.fn(empty),
    apiHouseholdGet: vi.fn(empty),
    showToast: vi.fn(),
    toast: vi.fn(),
    api: new Proxy(typed, { get: (target, name: string) => target[name] ?? (async () => []) }),
  }
})

/** The circles for profile 2, as the store would answer them. */
const VIEW: GuidanceView = (() => {
  const f = facts()
  const placement = placeCircle(f, { freeMoney: false })
  return {
    profileId: 2,
    snapshot: {} as never,
    inputs: { profileId: 2, answers: {}, withdrawalRatePct: 4, currency: 'EUR', holdings: 0 },
    gate: false,
    language: 'en',
    region: { region: 'EU27', reason: 'fallback', via: null },
    facts: f,
    placement,
    rows: ledgerRows(placement, f, words),
    status: ledgerStatus(placement, f, words),
    next: nextStepOf({ placement, facts: f, orientation: [], words }),
    nextOnceHidden: nextStepOnceHidden({ placement, facts: f, orientation: [], words }),
    words,
  }
})()

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => VIEW, takeAnswers: vi.fn() }))
// Getting started hidden, so its place holds Your next step.
vi.mock('../../core/gettingStarted', () => ({
  gettingStartedRecord: () => ({ hidden: true }),
  gettingStartedKnown: () => true,
  loadGettingStarted: vi.fn(async () => null),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined
const flush = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  await flush()
  await flush()
  await flush()
}

// Loading the page module is the slow part of a mount: once, up front.
beforeAll(async () => {
  await import('../dashboardRedesign/DashboardRedesign')
}, 60_000)

beforeEach(() => {
  history.replaceState(null, '', '#dashboard')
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
  setPeriod({ mode: 'month', year: 2026, month: 8 })
  setProfiles([
    { id: 2, name: 'Holiday house' },
    { id: 3, name: 'Side business' },
  ] as never)
  setCurrentProfile({ id: 2, name: 'Holiday house' } as never)
  localStorage.setItem('currentProfileId', '2')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  localStorage.removeItem('dashboard_focus')
  history.replaceState(null, '', '#')
  localStorage.removeItem('currentProfileId')
  localStorage.removeItem('selectedProfileIds')
  setProfiles([])
  setCurrentProfile(null)
  vi.unstubAllGlobals()
})

async function mountDashboard(focus: 'overview' | 'wealth') {
  localStorage.setItem('dashboard_focus', focus)
  setPage('dashboard')
  const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
  dispose = render(() => <Dashboard />, host)
  await settle()
}

const gaugeProfile = () =>
  host.querySelector('[data-test-id="savings-gauge-profile"]')?.textContent ?? null
const stepProfile = () =>
  host.querySelector('[data-test-id="next-step-profile"]')?.textContent ?? null

describe('the profile the circles are about, on a Dashboard that adds up a household', () => {
  it('is named on Your next step (Overview)', async () => {
    localStorage.setItem('selectedProfileIds', JSON.stringify([2, 3]))
    await mountDashboard('overview')
    expect(host.querySelector('[data-test-id="next-step-card"]')).not.toBeNull()
    expect(stepProfile()).toBe('For Holiday house only')
  })

  it('is named on the savings gauge (Wealth)', async () => {
    localStorage.setItem('selectedProfileIds', JSON.stringify([2, 3]))
    await mountDashboard('wealth')
    expect(host.querySelector('[data-test-id="savings-gauge"]')).not.toBeNull()
    expect(gaugeProfile()).toBe('For Holiday house only')
  })

  it.each([
    ['overview', stepProfile, '[data-test-id="next-step-card"]'],
    ['wealth', gaugeProfile, '[data-test-id="savings-gauge"]'],
  ] as const)(
    'is not named while the Dashboard shows that profile alone, and follows the selection (%s)',
    async (focus, named, circle) => {
      localStorage.setItem('selectedProfileIds', JSON.stringify([2]))
      await mountDashboard(focus)
      expect(host.querySelector(circle)).not.toBeNull()
      expect(named()).toBeNull()

      // Settings > Household or the sidebar adds a profile: the stored selection, and the bump.
      localStorage.setItem('selectedProfileIds', JSON.stringify([2, 3]))
      bumpProfileVersion()
      await settle()
      expect(named()).toBe('For Holiday house only')
    }
  )
})

describe('Your next step on Overview: folded or hidden, and back with Reset to defaults', () => {
  const card = () => host.querySelector('[data-test-id="next-step-card"]')
  const remount = async () => {
    dispose?.()
    dispose = undefined
    host.innerHTML = ''
    await mountDashboard('overview')
  }
  const openViews = async () => {
    host.querySelector<HTMLButtonElement>('[data-test-id="dashboard-views"]')!.click()
    await settle()
  }
  const reset = () =>
    host.querySelector<HTMLButtonElement>('[data-test-id="dashboard-views-reset"]')
  const nextStep = () =>
    host.querySelector<HTMLElement>(
      '[data-test-id="dashboard-views-row-next-step"] [role="switch"]'
    )!

  afterEach(() => {
    localStorage.removeItem('dashboard_widgets')
  })

  it('stays folded after a reload, and Reset to defaults opens it again', async () => {
    await mountDashboard('overview')
    host.querySelector<HTMLButtonElement>('[data-test-id="next-step-collapse"]')!.click()
    await settle()
    expect(card()?.getAttribute('data-folded')).toBe('true')
    await remount()
    expect(card()?.getAttribute('data-folded')).toBe('true')
    await openViews()
    reset()!.click()
    await settle()
    expect(card()?.getAttribute('data-folded')).toBeNull()
    // Nothing is changed any more, so there is nothing to put back.
    expect(reset()).toBeNull()
  })

  it('stays hidden after a reload once switched off in Views, and Reset brings it back', async () => {
    await mountDashboard('overview')
    await openViews()
    nextStep().click()
    await settle()
    expect(card()).toBeNull()
    await remount()
    expect(card()).toBeNull()
    await openViews()
    expect(nextStep().getAttribute('aria-checked')).toBe('false')
    reset()!.click()
    await settle()
    expect(card()).not.toBeNull()
    expect(nextStep().getAttribute('aria-checked')).toBe('true')
  })
})
