/**
 * Guardrails for the guided-tour system.
 *
 * These tests statically enforce the targeting contract so a tour step can never again
 * silently point at a missing element:
 *   1. Every step targets a `[data-tour="..."]` anchor — never a CSS class, tag,
 *      placeholder, or `data-test-id` (those drift and were the original breakage).
 *   2. Every `requiredPage` (and tour `page`) is a real route in `router.tsx`.
 *   3. Every `data-tour` key a step references actually exists in the component source,
 *      so renamed/removed anchors fail CI instead of the user's onboarding.
 */
import { afterEach, describe, expect, it } from 'vitest'
import appSrc from '../../App.tsx?raw'
import { addButtonStep } from '../../components/OrbitAdd/orbitAddTour'
import routerSrc from '../../router.tsx?raw'
import {
  provideRestep,
  setTourSteps,
  SPOTLIGHT_TOURS,
  tourKeyAction,
  tourSteps,
} from '../spotlightStore'
import type { SpotlightStep } from '../spotlightStore'

// Raw source of every component that can host a tour anchor.
const componentSources = import.meta.glob(
  ['../../features/**/*.tsx', '../../components/**/*.tsx'],
  {
    query: '?raw',
    import: 'default',
    eager: true,
  }
) as Record<string, string>

/*
 * All tour anchors declared anywhere in the component tree.
 *
 * Two spellings, because an anchor is not always written as a literal attribute. A shared
 * component that several pages mount can own its own wrapper and take the key as a prop —
 * `<PeriodBar tourAnchor="budgets-month" />` renders `data-tour="budgets-month"`, and the page
 * that used to wrap it in a div purely to carry the attribute no longer needs to. Both forms
 * declare the key at the call site, which is the thing this file is checking for.
 */
const domKeys = new Set<string>()
for (const src of Object.values(componentSources)) {
  for (const m of src.matchAll(/(?:data-tour|tourAnchor)="([a-z0-9-]+)"/g)) domKeys.add(m[1]!)
}

// Valid route names, parsed straight from the router's `pages` map.
const routeNames = new Set<string>()
for (const m of routerSrc.matchAll(/^\s+([A-Za-z0-9]+):\s*lazy\(/gm)) routeNames.add(m[1])

// Pages the sidebar actually links to, parsed from `navItems` in App.tsx.
const navPages = new Set<string>()
for (const m of appSrc.matchAll(/name:\s*'([A-Za-z0-9]+)'\s+as\s+PageName/g)) navPages.add(m[1])

/**
 * Routes that deliberately have no sidebar entry. `notFound` is the hash-router's
 * catch-all and is never navigated to on purpose. Anything else in here needs a reason —
 * an unreachable route is a page users can only land on by accident (which is exactly how
 * the Categories page ended up orphaned: a spotlight tour navigated to `#categories`, a
 * route with no way back and no way in).
 */
const INTENTIONALLY_HIDDEN = new Set(['notFound'])

const allSteps = SPOTLIGHT_TOURS.flatMap((t) => t.steps.map((s) => ({ tour: t.id, ...s })))
const keyOf = (sel: string) => sel.match(/^\[data-tour="([a-z0-9-]+)"\]$/)?.[1]

describe('spotlight tours', () => {
  it('the test fixtures parsed correctly', () => {
    expect(routeNames.size).toBeGreaterThan(10)
    expect(domKeys.size).toBeGreaterThan(10)
    expect(allSteps.length).toBeGreaterThan(10)
  })

  it('every tour has a unique id, a real page, and at least one step', () => {
    const ids = new Set<string>()
    for (const tour of SPOTLIGHT_TOURS) {
      expect(tour.steps.length, `tour "${tour.id}" has steps`).toBeGreaterThan(0)
      expect(routeNames.has(tour.page), `tour "${tour.id}" page "${tour.page}" is a route`).toBe(
        true
      )
      expect(ids.has(tour.id), `tour id "${tour.id}" is unique`).toBe(false)
      ids.add(tour.id)
    }
  })

  it('the sidebar was parsed correctly', () => {
    expect(navPages.size).toBeGreaterThan(10)
    expect(navPages.has('dashboard')).toBe(true)
  })

  it('every route is reachable from the sidebar', () => {
    const orphans = [...routeNames].filter((r) => !navPages.has(r) && !INTENTIONALLY_HIDDEN.has(r))
    expect(
      orphans,
      `routes with no sidebar entry (users can reach them only by luck):\n${orphans.join('\n')}`
    ).toEqual([])
  })

  it('every tour lands on a page the user can navigate back to', () => {
    const stranding = SPOTLIGHT_TOURS.filter(
      (t) => !navPages.has(t.page) && !INTENTIONALLY_HIDDEN.has(t.page)
    ).map((t) => `${t.id} -> ${t.page}`)
    expect(
      stranding,
      `tours that navigate to a page missing from the sidebar:\n${stranding.join('\n')}`
    ).toEqual([])
  })

  it('every step targets a data-tour anchor (no magic CSS / label / test-id selectors)', () => {
    const bad = allSteps
      .filter((s) => !/^\[data-tour="[a-z0-9-]+"\]$/.test(s.targetSelector))
      .map((s) => `${s.tour} / "${s.title}" -> ${s.targetSelector}`)
    expect(bad, `non-data-tour selectors:\n${bad.join('\n')}`).toEqual([])
  })

  it('every step navigates to a real route', () => {
    const bad = allSteps
      .filter((s) => !routeNames.has(s.requiredPage ?? ''))
      .map((s) => `${s.tour} / "${s.title}" -> requiredPage=${s.requiredPage}`)
    expect(bad, `steps with an unknown requiredPage:\n${bad.join('\n')}`).toEqual([])
  })

  it('every step anchor exists in the component source', () => {
    const missing = allSteps
      .filter((s) => {
        const key = keyOf(s.targetSelector)
        return !key || !domKeys.has(key)
      })
      .map((s) => `${s.tour} / "${s.title}" -> ${s.targetSelector}`)
    expect(
      missing,
      `anchors referenced by a step but missing in the DOM:\n${missing.join('\n')}`
    ).toEqual([])
  })

  it('every step has a meaningful title and description', () => {
    for (const s of allSteps) {
      expect(s.title.trim().length, `${s.tour} / step title`).toBeGreaterThan(0)
      expect(s.description.trim().length, `${s.tour} / "${s.title}" description`).toBeGreaterThan(
        10
      )
    }
  })

  it('Progress has a tour: the page, Your next step, the seven circles and the prints', () => {
    const tour = SPOTLIGHT_TOURS.find((t) => t.id === 'progress')
    expect(tour?.page).toBe('progress')
    expect(tour?.steps.map((s) => [keyOf(s.targetSelector), s.requiredPage, s.title])).toEqual([
      ['progress-header', 'progress', 'Progress'],
      ['progress-next-step', 'progress', 'Your next step'],
      ['progress-circles', 'progress', 'Your seven circles'],
      ['progress-prints', 'progress', 'Prints'],
    ])
  })

  it('no two steps in the same tour reuse the same anchor', () => {
    for (const tour of SPOTLIGHT_TOURS) {
      const keys = tour.steps.map((s) => keyOf(s.targetSelector))
      expect(new Set(keys).size, `tour "${tour.id}" has distinct anchors`).toBe(keys.length)
    }
  })
})

/*
 * With the redesign gate open the add button at the bottom right is drawn, no page header has an
 * add button, and the steps that pointed at one point at the button (OrbitAdd/orbitAddTour.ts).
 * The same contract holds for the tours as they read then.
 */
describe('spotlight tours with the add button drawn', () => {
  const shown = SPOTLIGHT_TOURS.flatMap((t) =>
    t.steps.map((s) => ({ tour: t.id, ...addButtonStep(s) }))
  )

  it('keeps every step, each on a data-tour anchor that exists in the component source', () => {
    expect(shown.length).toBe(allSteps.length)
    const missing = shown
      .filter((s) => {
        const key = keyOf(s.targetSelector)
        return !key || !domKeys.has(key)
      })
      .map((s) => `${s.tour} / "${s.title}" -> ${s.targetSelector}`)
    expect(missing, `anchors missing in the DOM:\n${missing.join('\n')}`).toEqual([])
  })

  it('no two steps in the same tour reuse the same anchor', () => {
    for (const tour of SPOTLIGHT_TOURS) {
      const keys = tour.steps.map((s) => keyOf(addButtonStep(s).targetSelector))
      expect(new Set(keys).size, `tour "${tour.id}" has distinct anchors`).toBe(keys.length)
    }
  })
})

describe('tourSteps', () => {
  const a: SpotlightStep = {
    title: 'A',
    description: 'The first step of a tour.',
    targetSelector: '[data-tour="a"]',
    requiredPage: 'dashboard',
  }
  const b: SpotlightStep = { ...a, title: 'B', targetSelector: '[data-tour="b"]' }
  const marked = (mark: string) => (s: SpotlightStep) => ({ ...s, title: `${s.title}${mark}` })
  const titles = () => tourSteps().map((s) => s.title)

  afterEach(() => setTourSteps([]))

  it('reads the steps through what a component provides while it provides it', () => {
    setTourSteps([a, b])
    expect(titles()).toEqual(['A', 'B'])
    const takeBack = provideRestep(marked('*'))
    expect(titles()).toEqual(['A*', 'B*'])
    takeBack()
    expect(titles()).toEqual(['A', 'B'])
  })

  it('keeps the newer restep when an older one is taken back', () => {
    setTourSteps([a])
    const older = provideRestep(marked('1'))
    const newer = provideRestep(marked('2'))
    older()
    expect(titles()).toEqual(['A2'])
    newer()
    expect(titles()).toEqual(['A'])
  })
})

describe('tourKeyAction', () => {
  const free = { modifier: false, editableFocus: false }

  it('drives the tour from the bare arrows and Enter', () => {
    expect(tourKeyAction('ArrowRight', free)).toBe('next')
    expect(tourKeyAction('Enter', free)).toBe('next')
    expect(tourKeyAction('ArrowLeft', free)).toBe('prev')
    expect(tourKeyAction('Escape', free)).toBe('end')
  })

  it('stands down while the focused control owns the key', () => {
    // The overlay is pointer-events: none, so the page underneath stays live during a tour.
    // Without this, one ArrowRight moved the caret in a field AND advanced the tour, and the
    // period stepper fired on the same keypress.
    const typing = { modifier: false, editableFocus: true }
    expect(tourKeyAction('ArrowRight', typing)).toBeNull()
    expect(tourKeyAction('ArrowLeft', typing)).toBeNull()
    expect(tourKeyAction('Enter', typing)).toBeNull()
  })

  it('lets Escape out even mid-typing — leaving a tour must always work', () => {
    expect(tourKeyAction('Escape', { modifier: false, editableFocus: true })).toBe('end')
  })

  it('ignores modifier chords so browser and app shortcuts still work', () => {
    // Ctrl/Cmd+ArrowRight is tab and history navigation; it must not also walk the tour.
    const chord = { modifier: true, editableFocus: false }
    expect(tourKeyAction('ArrowRight', chord)).toBeNull()
    expect(tourKeyAction('ArrowLeft', chord)).toBeNull()
    expect(tourKeyAction('Enter', chord)).toBeNull()
  })

  it('leaves Enter to a focused button — it is that button that activates', () => {
    // The handler preventDefaults whatever it claims, so claiming Enter here stopped the
    // tour's own "End Tour" and "Back" from firing and advanced the tour instead: tab to
    // End Tour, press Enter, and the tour went forward rather than closing.
    const onButton = { modifier: false, editableFocus: false, activatableFocus: true }
    expect(tourKeyAction('Enter', onButton)).toBeNull()
  })

  it('still takes the arrows while a button holds focus — a button does not use them', () => {
    const onButton = { modifier: false, editableFocus: false, activatableFocus: true }
    expect(tourKeyAction('ArrowRight', onButton)).toBe('next')
    expect(tourKeyAction('ArrowLeft', onButton)).toBe('prev')
    expect(tourKeyAction('Escape', onButton)).toBe('end')
  })

  it('leaves every other key alone', () => {
    for (const key of ['a', 'Tab', 'ArrowUp', 'ArrowDown', ' ', 'Backspace']) {
      expect(tourKeyAction(key, free), key).toBeNull()
    }
  })
})
