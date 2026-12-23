import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiModule from '../../../core/api'
import type * as PageVisModule from '../../../core/pageVisibility'
import type * as PeriodModule from '../../../core/periodStore'
import type * as ProfileAccessModule from '../../../core/profileAccess'

const mockApiHouseholdGet = vi.fn()
const mockApiPost = vi.fn()
const mockApiPut = vi.fn()
const mockApiDelete = vi.fn()
let mockReadOnly = false

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiHouseholdGet: (...args: unknown[]) => mockApiHouseholdGet(...args),
    apiPost: (...args: unknown[]) => mockApiPost(...args),
    apiPut: (...args: unknown[]) => mockApiPut(...args),
    apiDelete: (...args: unknown[]) => mockApiDelete(...args),
    showToast: vi.fn(),
  }
})

vi.mock('../../../core/pageVisibility', async (importOriginal) => {
  const actual = await importOriginal<typeof PageVisModule>()
  return {
    ...actual,
    gatedSource: (_page: string, source: () => unknown) => source,
    usePageActive: () => () => true,
  }
})

vi.mock('../../../core/periodStore', async (importOriginal) => {
  const actual = await importOriginal<typeof PeriodModule>()
  const p = { mode: 'month' as const, year: 2026, month: 11 }
  return {
    ...actual,
    usePeriod: () => ({
      period: () => p,
      setPeriod: vi.fn(),
      step: vi.fn(),
      helpers: { label: () => 'December 2026' },
    }),
  }
})

vi.mock('../../../core/profileAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof ProfileAccessModule>()
  return {
    ...actual,
    activeIsReadOnly: () => mockReadOnly,
    // Every row here is the active profile's, so its share is the active profile's.
    rowIsReadOnly: () => mockReadOnly,
  }
})

import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { BRANDS, matchBrand } from '../../subscriptionBrands'
import BillsRedesign from '../BillsRedesign'
import { clusterRecurringItems, compactDueWords, findSoonestUnpaid } from '../clusterRecurringItems'
import {
  clusterPos,
  clusterRadius,
  layoutSatelliteLabels,
  ORBIT_CORE_R,
  ORBIT_CX,
  ORBIT_CY,
  ORBIT_SAT_DISC_R,
  ORBIT_SAT_R,
  ORBIT_VIEW_H,
  ORBIT_VIEW_W,
  rectOverlapsCircle,
  rectsOverlap,
  satelliteStepDeg,
} from '../RecurringOrbit'
import type { RecurringRecord } from '../clusterRecurringItems'
import type { ObstacleCircle, SatelliteLayoutInput } from '../RecurringOrbit'

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ]
}

function relLuminance([r, g, b]: [number, number, number]): number {
  const lin = [r, g, b].map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relLuminance(hexToRgb(fgHex))
  const l2 = relLuminance(hexToRgb(bgHex))
  const hi = Math.max(l1, l2)
  const lo = Math.min(l1, l2)
  return (hi + 0.05) / (lo + 0.05)
}

function makeItem(overrides: Partial<RecurringRecord> = {}): RecurringRecord {
  return {
    id: 1,
    name: 'Spotify',
    amount: 10.99,
    due_date: '2026-12-18',
    next_due_date: '2026-12-18',
    category_id: 1,
    category_name: 'Music',
    frequency: 'monthly',
    paid: false,
    autopay: true,
    profile_id: 1,
    type: 'subscription',
    is_active: 1,
    ...overrides,
  }
}

describe('subscriptionBrands theme contrast contract', () => {
  const ORBIT_DARK_TILE = '#0e1430'
  const DAWN_LIGHT_TILE = '#eef2fc'

  // Mono is worked out from the brand colour (brandInk.ts): black, white and grey marks. Linear's
  // colour is an indigo and iCloud's a blue, so they are drawn in colour.
  it('marks monochrome brands (Apple, GitHub, Resend, Vercel, Notion, ChatGPT) as tone mono inheriting --text-primary', () => {
    for (const name of [
      'Apple TV+',
      'GitHub Copilot',
      'Resend',
      'Vercel Pro',
      'Notion Plus',
      'ChatGPT Plus',
    ]) {
      const m = matchBrand(name)
      expect(m.tone, `${name} tone`).toBe('mono')
      expect(m.color, `${name} color`).toBe('var(--text-primary)')
      expect(m.bgColor, `${name} bgColor`).toBe('var(--bg-secondary)')
    }
  })

  it('meets WCAG 4.5:1 contrast for every registered brand in both Orbit Dark and Dawn Light', () => {
    const failures: string[] = []
    for (const brand of BRANDS) {
      const darkRatio = contrastRatio(brand.darkColor, ORBIT_DARK_TILE)
      const lightRatio = contrastRatio(brand.lightColor, DAWN_LIGHT_TILE)
      if (darkRatio < 4.5) {
        failures.push(
          `${brand.displayName} dark (${brand.darkColor} on ${ORBIT_DARK_TILE}): ${darkRatio.toFixed(2)}:1`
        )
      }
      if (lightRatio < 4.5) {
        failures.push(
          `${brand.displayName} light (${brand.lightColor} on ${DAWN_LIGHT_TILE}): ${lightRatio.toFixed(2)}:1`
        )
      }
    }
    expect(failures).toEqual([])
  })
})

describe('clusterRecurringItems pure clustering and single-warm-item rules', () => {
  const TODAY = '2026-12-14'

  it('handles 0 items cleanly', () => {
    const model = clusterRecurringItems([], TODAY)
    expect(model.clusters).toEqual([])
    expect(model.activeItems).toEqual([])
    expect(model.totalMonthly).toBe(0)
    expect(model.soonestItem).toBeNull()
    expect(model.soonestClusterId).toBeNull()
  })

  it('handles 1 item and excludes paused items from clusters and totals', () => {
    const items = [
      makeItem({
        id: 1,
        name: 'Claude Pro',
        amount: 20,
        category_name: 'AI',
        due_date: '2026-12-16',
        next_due_date: '2026-12-16',
      }),
      makeItem({ id: 2, name: 'Paused VPN', amount: 12, category_name: 'Privacy', is_active: 0 }),
    ]
    const model = clusterRecurringItems(items, TODAY)
    expect(model.activeItems).toHaveLength(1)
    expect(model.clusters).toHaveLength(1)
    expect(model.clusters[0]!.name).toBe('AI')
    expect(model.clusters[0]!.angleDeg).toBe(-90)
    expect(model.clusters[0]!.hasWarm).toBe(true)
    expect(model.totalMonthly).toBeCloseTo(20, 2)
    expect(model.soonestItem?.id).toBe(1)
  })

  it('caps > 5 categories into top 4 by monthly equivalent plus Other and normalizes yearly/weekly spend', () => {
    const categories = [
      { name: 'Housing', amount: 850, freq: 'monthly' },
      { name: 'AI Tools', amount: 120, freq: 'monthly' },
      { name: 'Cloud', amount: 600, freq: 'yearly' }, // 50/mo
      { name: 'Streaming', amount: 42, freq: 'monthly' },
      { name: 'Music', amount: 11, freq: 'monthly' },
      { name: 'Fitness', amount: 20, freq: 'monthly' },
      { name: 'News', amount: 8, freq: 'monthly' },
      { name: 'Privacy', amount: 5, freq: 'monthly' },
      { name: 'Gaming', amount: 9, freq: 'monthly' },
    ]
    const items = categories.map((c, idx) =>
      makeItem({
        id: idx + 1,
        name: `Service ${idx + 1}`,
        category_name: c.name,
        amount: c.amount,
        frequency: c.freq,
        due_date: `2026-12-${String(15 + idx).padStart(2, '0')}`,
        next_due_date: `2026-12-${String(15 + idx).padStart(2, '0')}`,
      })
    )

    const model = clusterRecurringItems(items, TODAY)
    expect(model.clusters).toHaveLength(5)
    expect(model.clusters.map((c) => c.name)).toEqual([
      'Housing',
      'AI Tools',
      'Cloud',
      'Streaming',
      'Other',
    ])
    expect(model.clusters[2]!.monthlyTotal).toBeCloseTo(50, 2)
    // Tail items folded into Other (Music 11 + Fitness 20 + News 8 + Privacy 5 + Gaming 9 = 53)
    expect(model.clusters[4]!.items).toHaveLength(5)
    expect(model.clusters[4]!.monthlyTotal).toBeCloseTo(53, 2)
    // Strictly ONE cluster has hasWarm
    expect(model.clusters.filter((c) => c.hasWarm)).toHaveLength(1)
    expect(model.soonestItem?.id).toBe(1)
  })

  it('selects single soonest unpaid item and formats compact due countdowns', () => {
    const paidEarly = makeItem({
      id: 1,
      paid: true,
      due_date: '2026-12-15',
      next_due_date: '2026-12-15',
    })
    const unpaidSoon = makeItem({
      id: 2,
      paid: false,
      amount: 15,
      due_date: '2026-12-16',
      next_due_date: '2026-12-16',
    })
    const unpaidSameDayHigher = makeItem({
      id: 3,
      paid: false,
      amount: 45,
      due_date: '2026-12-16',
      next_due_date: '2026-12-16',
    })
    expect(findSoonestUnpaid([paidEarly, unpaidSoon, unpaidSameDayHigher], TODAY)?.id).toBe(3)
    expect(compactDueWords(paidEarly, TODAY)).toBe('Paid')
    expect(compactDueWords(unpaidSoon, TODAY)).toBe('Due in 2d')
    expect(compactDueWords(makeItem({ is_active: 0 }), TODAY)).toBe('Paused')
  })

  // A yearly renewal paid on the day is next due a year on. "Paid" said nothing of how long for,
  // and the yearly row beside it read "Due in 25d" when its date was wrong.
  it('says how long a paid item is paid for when its next date is more than 31 days away', () => {
    const paidFor = (next: string) =>
      compactDueWords(makeItem({ paid: true, frequency: 'yearly', next_due_date: next }), TODAY)
    expect(paidFor('2027-09-20')).toBe('Paid until 20 Sep 2027')
    expect(paidFor('2027-01-15')).toBe('Paid until 15 Jan 2027')
    expect(paidFor('2027-01-14')).toBe('Paid')
    // An unpaid one counts down, however far away.
    expect(compactDueWords(makeItem({ paid: false, next_due_date: '2027-09-20' }), TODAY)).toBe(
      'Due in 280d'
    )
  })
})

describe('RecurringOrbit collision-free satellite label layout', () => {
  const sampleSubSpecs = [
    { key: 'icloud', name: 'iCloud+', meta: '€3/mo · 5d overdue' },
    { key: 'resend', name: 'Resend', meta: '€20/mo · 2d overdue' },
    { key: 'suno', name: 'Suno', meta: '€11/mo · 7d overdue' },
    { key: 'soundverse', name: 'SoundVerse', meta: '€11/mo · 3d overdue' },
    { key: 'elevenlabs', name: 'ElevenLabs', meta: '€22/mo · Due in 4d' },
    { key: 'more', name: '+3 more', meta: 'View in list' },
  ] as const

  function buildScenario(clusterAngleDeg: number, slotCount: number) {
    const stepDeg = satelliteStepDeg(slotCount)
    const startDeg = clusterAngleDeg - ((slotCount - 1) * stepDeg) / 2
    const inputs: SatelliteLayoutInput[] = Array.from({ length: slotCount }, (_, idx) => {
      const sDeg = startDeg + idx * stepDeg
      const sRad = (sDeg * Math.PI) / 180
      const spec = sampleSubSpecs[idx]!
      return {
        key: spec.key,
        angleDeg: sDeg,
        sx: ORBIT_CX + Math.cos(sRad) * ORBIT_SAT_R,
        sy: ORBIT_CY + Math.sin(sRad) * ORBIT_SAT_R,
        name: spec.name,
        meta: spec.meta,
      }
    })
    const pentagonAngles = [-90, -18, 54, 126, 198]
    const clusterAngles = pentagonAngles.includes(clusterAngleDeg)
      ? pentagonAngles
      : [clusterAngleDeg, clusterAngleDeg + 90, clusterAngleDeg + 180, clusterAngleDeg + 270]
    const obstacles: ObstacleCircle[] = [
      { cx: ORBIT_CX, cy: ORBIT_CY, r: ORBIT_CORE_R + 4 },
      ...clusterAngles.map((deg, idx) => {
        const pos = clusterPos(deg)
        return { cx: pos.x, cy: pos.y, r: clusterRadius(idx === 0 ? 120 : 40, 120) + 3 }
      }),
      ...inputs.map((inp) => ({ cx: inp.sx, cy: inp.sy, r: ORBIT_SAT_DISC_R + 3 })),
    ]
    return { inputs, obstacles }
  }

  it('produces zero pairwise label overlaps, zero disc overlaps, and zero viewBox clips across 1..6 satellites at all cluster angles', () => {
    const testAngles = [-90, 90, 0, 180, -18, 54, 126, 198]
    for (const angle of testAngles) {
      for (let count = 1; count <= 6; count++) {
        const { inputs, obstacles } = buildScenario(angle, count)
        const placed = layoutSatelliteLabels(inputs, obstacles)
        expect(placed, `angle=${angle} count=${count}`).toHaveLength(count)

        const visible = placed.filter((p) => p.showLabel && p.bounds !== null)
        // Every standard 1..6 configuration keeps all labels visible with zero overlaps.
        expect(visible.length, `angle=${angle} count=${count} visible`).toBe(count)

        for (const p of visible) {
          const b = p.bounds!
          expect(b.left, `${angle}/${count}/${p.key} left`).toBeGreaterThanOrEqual(0)
          expect(b.right, `${angle}/${count}/${p.key} right`).toBeLessThanOrEqual(ORBIT_VIEW_W)
          expect(b.top, `${angle}/${count}/${p.key} top`).toBeGreaterThanOrEqual(0)
          expect(b.bottom, `${angle}/${count}/${p.key} bottom`).toBeLessThanOrEqual(ORBIT_VIEW_H)
          for (const obs of obstacles) {
            expect(
              rectOverlapsCircle(b, obs),
              `${angle}/${count}/${p.key} overlaps obstacle (${obs.cx.toFixed(1)},${obs.cy.toFixed(1)})`
            ).toBe(false)
          }
        }

        for (let i = 0; i < visible.length; i++) {
          for (let j = i + 1; j < visible.length; j++) {
            expect(
              rectsOverlap(visible[i]!.bounds!, visible[j]!.bounds!),
              `${angle}/${count}: ${visible[i]!.key} overlaps ${visible[j]!.key}`
            ).toBe(false)
          }
        }
      }
    }
  })

  it('splits the top 6-satellite Subscriptions fan cleanly outward (Suno left, SoundVerse right)', () => {
    const { inputs, obstacles } = buildScenario(-90, 6)
    const placed = layoutSatelliteLabels(inputs, obstacles)
    const suno = placed.find((p) => p.key === 'suno')!
    const soundverse = placed.find((p) => p.key === 'soundverse')!
    expect(suno.anchor).toBe('end')
    expect(soundverse.anchor).toBe('start')
    expect(suno.bounds!.right).toBeLessThan(soundverse.bounds!.left)
  })

  it('gracefully hides a label via occlusion guard when an extreme obstacle blocks every placement', () => {
    const { inputs, obstacles } = buildScenario(-90, 2)
    // Add a giant synthetic obstacle covering the entire left label zone
    const blocked: ObstacleCircle[] = [...obstacles, { cx: 180, cy: 100, r: 160 }]
    const placed = layoutSatelliteLabels(inputs, blocked)
    expect(placed[0]!.showLabel).toBe(false)
    expect(placed[0]!.bounds).toBeNull()
    expect(placed[1]!.showLabel).toBe(true)
    expect(placed[1]!.bounds).not.toBeNull()
  })

  it('keeps wide ALL-CAPS names at 0 and 180 degrees inside SVG viewBox bounds', () => {
    for (const angle of [0, 180]) {
      const { inputs, obstacles } = buildScenario(angle, 3)
      const wideInputs = inputs.map((inp, idx) => ({
        ...inp,
        name: `MEGAWORKSTATION${idx}`,
        meta: '€199/mo · 12d overdue',
      }))
      const placed = layoutSatelliteLabels(wideInputs, obstacles)
      for (const p of placed) {
        if (!p.showLabel || !p.bounds) continue
        expect(p.bounds.left, `${angle}/${p.key} left`).toBeGreaterThanOrEqual(6)
        expect(p.bounds.right, `${angle}/${p.key} right`).toBeLessThanOrEqual(ORBIT_VIEW_W - 6)
      }
    }
  })
})

describe('BillsRedesign component integration', () => {
  let host: HTMLDivElement
  let dispose: (() => void) | undefined

  const sampleItems: RecurringRecord[] = [
    makeItem({
      id: 10,
      name: 'Apple iCloud+',
      amount: 2.99,
      category_name: 'Cloud',
      due_date: '2026-12-16',
      next_due_date: '2026-12-16',
      type: 'subscription',
    }),
    makeItem({
      id: 11,
      name: 'GitHub Copilot',
      amount: 10,
      category_name: 'Developer',
      due_date: '2026-12-19',
      next_due_date: '2026-12-19',
      type: 'subscription',
    }),
    makeItem({
      id: 12,
      name: 'Spotify',
      amount: 10.99,
      category_name: 'Music',
      due_date: '2026-12-22',
      next_due_date: '2026-12-22',
      type: 'subscription',
      paid: true,
    }),
  ]

  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('currentProfileId', '1')
    localStorage.setItem('localCurrency', 'EUR')
    mockReadOnly = false
    __resetDataVersionsForTest()
    setProfiles([{ id: 1, name: 'Personal', created_at: '2026-01-01' }] as never)
    setCurrentProfile({ id: 1, name: 'Personal', created_at: '2026-01-01' } as never)
    setPage('bills')
    window.history.replaceState(null, '', '#bills')
    mockApiHouseholdGet.mockReset()
    mockApiPost.mockReset()
    mockApiPut.mockReset()
    mockApiDelete.mockReset()

    mockApiHouseholdGet.mockImplementation(async (url: string) => {
      if (url === '/api/bills') return sampleItems
      if (url === '/api/categories') {
        return [
          { id: 1, name: 'Cloud', type: 'expense', color: '#6e9bff' },
          { id: 2, name: 'Developer', type: 'expense', color: '#9b82f3' },
        ]
      }
      if (url.startsWith('/api/bills/calendar')) {
        return {
          year: 2026,
          month: 12,
          monthLabel: 'December 2026',
          firstDow: 2,
          days: {
            '16': [
              {
                id: 10,
                name: 'Apple iCloud+',
                amount: 2.99,
                paid: false,
                autopay: true,
                type: 'subscription',
                category_name: 'Cloud',
                is_overdue: false,
              },
            ],
          },
          summary: { billCount: 1, totalAmount: 2.99, paidAmount: 0, unpaidAmount: 2.99 },
        }
      }
      return []
    })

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
    document.body.append(host)
  })

  afterEach(() => {
    dispose?.()
    dispose = undefined
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('defaults to unified Overview tab with Orbit, Calendar, and List when user has subscriptions and 0 regular bills', async () => {
    dispose = render(() => <BillsRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="bills-header"]')).not.toBeNull()
      expect(host.querySelectorAll('[data-test-id="recurring-row"]').length).toBe(3)
    })

    // No legacy subtitle copy
    expect(host.textContent).not.toContain('Track upcoming payments and never miss a due date')
    // Default tab is Overview
    expect(
      host.querySelector('[data-test-id="bills-tab-overview"]')?.getAttribute('aria-selected')
    ).toBe('true')
    // Orbit, Calendar, and KPI strip all visible immediately (zero blank void!)
    expect(host.querySelector('[data-test-id="recurring-orbit"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="bills-calendar-card"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="bills-kpi-strip"]')).not.toBeNull()
    // subscription-tools only appears on Subscriptions tab (header-adds invariant)
    expect(host.querySelector('[data-test-id="subscription-tools"]')).toBeNull()

    // Clicking a cluster expands satellites and filters the unified list
    const cloudCluster = host.querySelector<SVGGElement>('[data-test-id="orbit-cluster-cloud"]')
    expect(cloudCluster).not.toBeNull()
    cloudCluster!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="orbit-satellites"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="orbit-satellite-10"]')).not.toBeNull()
      expect(host.querySelectorAll('[data-test-id="recurring-row"]').length).toBe(1)
    })

    // Focusing/hovering a satellite live-updates the center core readout with that item
    const sat10 = host.querySelector<SVGGElement>('[data-test-id="orbit-satellite-10"]')!
    sat10.focus()
    sat10.dispatchEvent(new FocusEvent('focus'))
    expect(host.querySelector('[data-test-id="orbit-core-label"]')?.textContent).toBe(
      'APPLE ICLOUD+'
    )
    // Pressing Escape while focused on an expanded satellite unlocks the cluster and restores focus
    // back to the parent cluster instead of dropping focus to document.body.
    sat10.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="orbit-satellites"]')).toBeNull()
      expect(host.querySelectorAll('[data-test-id="recurring-row"]').length).toBe(3)
    })
    expect(document.activeElement).toBe(cloudCluster)

    // Re-lock cluster, click satellite directly: active highlight clears before drawer opens
    cloudCluster!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="orbit-satellite-10"]')).not.toBeNull()
    })
    const sat10Again = host.querySelector<SVGGElement>('[data-test-id="orbit-satellite-10"]')!
    sat10Again.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }))
    expect(host.querySelector('[data-test-id="orbit-core-label"]')?.textContent).toBe(
      'APPLE ICLOUD+'
    )
    sat10Again.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="recurring-detail-drawer"]')).not.toBeNull()
    })
    expect(host.querySelector('[data-test-id="orbit-core-label"]')?.textContent).toBe('CLOUD')
    expect(host.querySelector('[data-test-id="drawer-mark-paid-btn"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="drawer-edit-btn"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="drawer-delete-btn"]')).not.toBeNull()

    // Switching to Subscriptions tab surfaces subscription-tools with Scan & Browse Catalog
    ;(host.querySelector('[data-test-id="recurring-drawer-close"]') as HTMLButtonElement).click()
    ;(host.querySelector('[data-test-id="bills-tab-subscriptions"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="subscription-tools"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="scan-subscriptions-btn"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="browse-catalog-btn"]')).not.toBeNull()
    })
  })

  it('hides write controls on View-only profile while keeping tabs, clusters, and drawer inspection working', async () => {
    mockReadOnly = true
    dispose = render(() => <BillsRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="recurring-row"]').length).toBe(3)
    })

    expect(host.querySelector('[data-test-id="row-mark-paid-10"]')).toBeNull()
    expect(host.querySelector('[data-test-id="overview-scan-btn"]')).toBeNull()
    expect(host.querySelector('[data-test-id="overview-catalog-btn"]')).toBeNull()

    ;(host.querySelector('[data-test-id="recurring-row-name"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="recurring-detail-drawer"]')).not.toBeNull()
    })
    expect(host.querySelector('[data-test-id="drawer-mark-paid-btn"]')).toBeNull()
    expect(host.querySelector('[data-test-id="drawer-edit-btn"]')).toBeNull()
    expect(host.querySelector('[data-test-id="drawer-delete-btn"]')).toBeNull()
  })
})

describe('a missed payment on the Bills page', () => {
  let host: HTMLDivElement
  let dispose: (() => void) | undefined

  const items: RecurringRecord[] = [
    makeItem({
      id: 21,
      name: 'Example Home Loan',
      amount: 640,
      type: 'bill',
      autopay: false,
      due_date: '2026-12-10',
      next_due_date: '2026-12-10',
      profile_id: 4,
      missed_payment: {
        state: 'missed',
        occurrence: '2026-12-10',
        misses: 1,
        since: null,
        imports: true,
      },
    }),
    makeItem({
      id: 22,
      name: 'Example Water',
      amount: 40,
      type: 'bill',
      autopay: false,
      due_date: '2026-12-12',
      next_due_date: '2026-12-12',
      missed_payment: {
        state: 'waiting',
        occurrence: '2026-12-12',
        misses: 0,
        since: null,
        imports: true,
      },
    }),
    makeItem({
      id: 23,
      name: 'Example Gym',
      amount: 30,
      due_date: '2026-12-10',
      next_due_date: '2026-12-10',
      is_active: 0,
      missed_payment: {
        state: 'missed',
        occurrence: '2026-12-10',
        misses: 1,
        since: null,
        imports: true,
      },
    }),
  ]

  beforeEach(() => {
    // The month these bills are read in: the question names this month and the last one.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 12) })
    localStorage.clear()
    localStorage.setItem('currentProfileId', '1')
    localStorage.setItem('localCurrency', 'EUR')
    mockReadOnly = false
    __resetDataVersionsForTest()
    setProfiles([{ id: 1, name: 'Personal', created_at: '2026-01-01' }] as never)
    setCurrentProfile({ id: 1, name: 'Personal', created_at: '2026-01-01' } as never)
    setPage('bills')
    window.history.replaceState(null, '', '#bills')
    mockApiHouseholdGet.mockReset()
    mockApiPost.mockReset()
    mockApiPost.mockResolvedValue({ ok: true, paymentId: 5 })
    mockApiHouseholdGet.mockImplementation(async (url: string) => {
      if (url === '/api/bills') return items
      if (url === '/api/categories') return []
      if (url.startsWith('/api/bills/calendar')) {
        return {
          year: 2026,
          month: 12,
          monthLabel: 'December 2026',
          firstDow: 2,
          days: {},
          summary: { billCount: 0, totalAmount: 0, paidAmount: 0, unpaidAmount: 0 },
        }
      }
      if (url.startsWith('/api/bills/payments-to-check')) return { checks: [] }
      return []
    })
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
    document.body.append(host)
  })

  afterEach(() => {
    dispose?.()
    dispose = undefined
    host.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const row = (name: string) =>
    [...host.querySelectorAll<HTMLElement>('[data-test-id="recurring-row"]')].find((el) =>
      el.textContent?.includes(name)
    )

  it("asks on the bill's row, and Paid outside the app goes to the bill's own profile", async () => {
    dispose = render(() => <BillsRedesign />, host)
    await vi.waitFor(() => {
      expect(
        row('Example Home Loan')?.querySelector('[data-test-id="missed-question"]')
      ).toBeTruthy()
    })
    expect(
      row('Example Home Loan')!.querySelector('[data-test-id="missed-question"]')!.textContent
    ).toMatch(
      /^Did you pay Example Home Loan this month\? The payment due 10 Dec hasn't shown up\.$/
    )
    row('Example Home Loan')!
      .querySelector<HTMLButtonElement>('[data-test-id="missed-paid-outside"]')!
      .click()
    await vi.waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith(
        '/api/bills/21/mark-paid',
        { kind: 'outside', occurrence: '2026-12-10' },
        { profileId: 4 }
      )
    })
    // The click answered the question: the drawer did not open under it.
    expect(host.querySelector('[data-test-id="recurring-detail-drawer"]')).toBeNull()
  })

  it('reads "Waiting for your next import" while the import has not reached the date', async () => {
    dispose = render(() => <BillsRedesign />, host)
    await vi.waitFor(() => {
      expect(row('Example Water')).toBeDefined()
    })
    expect(
      row('Example Water')!.querySelector('[data-test-id="recurring-row-due"]')!.textContent
    ).toContain('Waiting for your next import')
    expect(row('Example Water')!.querySelector('[data-test-id="missed-payment"]')).toBeNull()
  })

  it('asks nothing of a paused bill', async () => {
    dispose = render(() => <BillsRedesign />, host)
    await vi.waitFor(() => {
      expect(row('Example Home Loan')).toBeDefined()
    })
    // Paused rows are listed under Paused.
    host.querySelector<HTMLButtonElement>('[data-test-id="list-filter-paused"]')?.click()
    await vi.waitFor(() => {
      expect(row('Example Gym')).toBeDefined()
    })
    expect(row('Example Gym')!.querySelector('[data-test-id="missed-payment"]')).toBeNull()
  })

  it('shows the question with no write buttons on a View only profile', async () => {
    mockReadOnly = true
    dispose = render(() => <BillsRedesign />, host)
    await vi.waitFor(() => {
      expect(
        row('Example Home Loan')?.querySelector('[data-test-id="missed-question"]')
      ).toBeTruthy()
    })
    expect(
      row('Example Home Loan')!.querySelector('[data-test-id="missed-paid-outside"]')
    ).toBeNull()
    expect(row('Example Home Loan')!.querySelector('[data-test-id="missed-link"]')).toBeNull()
  })
})
