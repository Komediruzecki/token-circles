import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_VISIBLE,
  DEFAULT_WIDGET_ORDER,
  gaugeInTail,
  isTailWidget,
  loadWidgetPrefs,
  saveWidgetPrefs,
  WIDGET_STORAGE_KEY,
  widgetsAtDefaults,
} from '../dashboardWidgets'

const save = (prefs: { visibleWidgets?: string[]; widgetOrder?: string[] }): void => {
  localStorage.setItem(WIDGET_STORAGE_KEY, JSON.stringify(prefs))
}

beforeEach(() => {
  localStorage.removeItem(WIDGET_STORAGE_KEY)
})

describe('loadWidgetPrefs', () => {
  it('starts everyone on the defaults', () => {
    expect(loadWidgetPrefs()).toEqual({
      visible: DEFAULT_VISIBLE,
      order: DEFAULT_WIDGET_ORDER,
      collapsed: [],
    })
  })

  it('keeps a saved layout as it was', () => {
    save({ visibleWidgets: ['metrics'], widgetOrder: [...DEFAULT_WIDGET_ORDER].reverse() })
    const prefs = loadWidgetPrefs()
    expect(prefs.visible).toEqual(['metrics'])
    expect(prefs.order[0]).toBe('income-vs-expenses')
  })

  it('splices a new widget into a layout saved before it existed', () => {
    const before = DEFAULT_WIDGET_ORDER.filter((id) => id !== 'badges')
    save({ visibleWidgets: ['metrics', 'category-chart'], widgetOrder: before })
    const prefs = loadWidgetPrefs()
    expect(prefs.order).toContain('badges')
    expect(prefs.order.indexOf('badges')).toBe(DEFAULT_WIDGET_ORDER.indexOf('badges'))
    // On by default, so an existing user meets it switched on rather than missing.
    expect(prefs.visible).toContain('badges')
  })

  it('leaves a widget the user switched off switched off', () => {
    save({
      visibleWidgets: DEFAULT_VISIBLE.filter((id) => id !== 'badges'),
      widgetOrder: DEFAULT_WIDGET_ORDER,
    })
    expect(loadWidgetPrefs().visible).not.toContain('badges')
  })

  it('falls back on junk rather than throwing', () => {
    localStorage.setItem(WIDGET_STORAGE_KEY, '{not json')
    expect(loadWidgetPrefs().order).toEqual(DEFAULT_WIDGET_ORDER)
  })

  it('puts the savings gauge under the metrics, on by default, in place of the savings rate', () => {
    expect(DEFAULT_WIDGET_ORDER.indexOf('savings-gauge')).toBe(
      DEFAULT_WIDGET_ORDER.indexOf('metrics') + 1
    )
    expect(DEFAULT_VISIBLE).toContain('savings-gauge')
    expect(DEFAULT_WIDGET_ORDER).not.toContain('savings-rate')
  })

  it('drops the ids this build no longer has', () => {
    const before: unknown[] = [...DEFAULT_WIDGET_ORDER]
    before.splice(before.indexOf('upcoming-bills') + 1, 0, 'no-such-widget', 7)
    save({
      visibleWidgets: ['metrics', 'savings-gauge', 'no-such-widget'] as string[],
      widgetOrder: before as string[],
    })
    const prefs = loadWidgetPrefs()
    expect(prefs.order).toEqual(DEFAULT_WIDGET_ORDER)
    expect(prefs.visible).toEqual(['metrics', 'savings-gauge'])
  })

  // The gauge replaced the Savings rate card (review A7). A layout saved with that card keeps what
  // the person had: the gauge takes its place in the order, and its switch.
  /** A layout saved before the gauge: the old card where it sat by default, in the tail. */
  const OLD_ORDER = [
    'badges',
    'metrics',
    'deck-sankey',
    'deck-heatmap',
    'deck-radar',
    'deck-trends',
    'deck-portfolio',
    'deck-transactions',
    'category-chart',
    'recent-transactions',
    'upcoming-bills',
    'savings-rate',
    'budget-alerts',
    'recurring-insights',
    'income-vs-expenses',
  ]

  it('keeps the gauge switched off where the Savings rate card was', () => {
    save({ visibleWidgets: ['metrics', 'upcoming-bills'], widgetOrder: OLD_ORDER })
    const prefs = loadWidgetPrefs()
    // Your next step came after this layout: it is spliced in at the top, on.
    expect(prefs.visible).toEqual(['metrics', 'upcoming-bills', 'next-step'])
    expect(prefs.order).toEqual([
      'next-step',
      ...OLD_ORDER.map((id) => (id === 'savings-rate' ? 'savings-gauge' : id)),
    ])
  })

  it('keeps the gauge switched on, at the place the Savings rate card had', () => {
    const moved = OLD_ORDER.filter((id) => id !== 'savings-rate')
    moved.splice(moved.indexOf('category-chart'), 0, 'savings-rate')
    save({ visibleWidgets: ['metrics', 'savings-rate'], widgetOrder: moved })
    const prefs = loadWidgetPrefs()
    expect(prefs.visible).toEqual(['metrics', 'savings-gauge', 'next-step'])
    expect(prefs.order.indexOf('savings-gauge')).toBe(moved.indexOf('savings-rate') + 1)
    expect(prefs.order).not.toContain('savings-rate')
    expect(prefs.order).toHaveLength(DEFAULT_WIDGET_ORDER.length)
  })

  it('switches the gauge on for a layout that had the Savings rate card on but no order', () => {
    save({ visibleWidgets: ['metrics', 'savings-rate'] })
    const prefs = loadWidgetPrefs()
    expect(prefs.visible).toEqual(['metrics', 'savings-gauge'])
    expect(prefs.order).toEqual(DEFAULT_WIDGET_ORDER)
  })

  it('keeps the gauge off in a layout with the old order and no switches, as the card was', () => {
    save({ widgetOrder: OLD_ORDER })
    const prefs = loadWidgetPrefs()
    expect(prefs.visible).toEqual(DEFAULT_VISIBLE.filter((id) => id !== 'savings-gauge'))
    expect(prefs.order.indexOf('savings-gauge')).toBe(OLD_ORDER.indexOf('savings-rate') + 1)
  })

  it('splices the gauge in, on, for a layout saved before the Savings rate card existed', () => {
    const older = OLD_ORDER.filter((id) => id !== 'savings-rate')
    save({ visibleWidgets: ['metrics'], widgetOrder: older })
    const prefs = loadWidgetPrefs()
    expect(prefs.order.slice(0, 4)).toEqual(['next-step', 'badges', 'metrics', 'savings-gauge'])
    expect(prefs.visible).toEqual(['metrics', 'next-step', 'savings-gauge'])
  })

  it('starts from the defaults when a saved order holds nothing this build knows', () => {
    save({ visibleWidgets: ['metrics'], widgetOrder: ['savings-rate'] })
    expect(loadWidgetPrefs().order).toEqual(DEFAULT_WIDGET_ORDER)
  })

  it('keeps the gauge under the metrics until the order puts it among the tail widgets', () => {
    expect(gaugeInTail(DEFAULT_WIDGET_ORDER)).toBe(false)
    // Among the deck's panels, which are drawn at their own spot, it stays at its own spot.
    const amongDeck = DEFAULT_WIDGET_ORDER.filter((id) => id !== 'savings-gauge')
    amongDeck.splice(amongDeck.indexOf('deck-radar'), 0, 'savings-gauge')
    expect(gaugeInTail(amongDeck)).toBe(false)
    const tail = DEFAULT_WIDGET_ORDER.filter((id) => id !== 'savings-gauge')
    tail.splice(tail.indexOf('upcoming-bills') + 1, 0, 'savings-gauge')
    expect(gaugeInTail(tail)).toBe(true)
    expect(gaugeInTail(['category-chart', 'savings-gauge'])).toBe(true)
    expect(gaugeInTail(['category-chart'])).toBe(false)
  })

  it('does not hand out the module arrays for callers to mutate', () => {
    loadWidgetPrefs().order.push('nonsense')
    expect(DEFAULT_WIDGET_ORDER).not.toContain('nonsense')
  })
})

describe('the progress card (Your next step) in Views', () => {
  it('is on by default, first on the page, at a spot of its own', () => {
    expect(DEFAULT_WIDGET_ORDER[0]).toBe('next-step')
    expect(DEFAULT_VISIBLE).toContain('next-step')
    expect(isTailWidget('next-step')).toBe(false)
  })

  it('stays on for a layout saved before it could be switched off', () => {
    save({
      visibleWidgets: DEFAULT_VISIBLE.filter((id) => id !== 'next-step'),
      widgetOrder: DEFAULT_WIDGET_ORDER.filter((id) => id !== 'next-step'),
    })
    expect(loadWidgetPrefs().visible).toContain('next-step')
  })

  it('keeps a hidden or collapsed card that way across a reload', () => {
    saveWidgetPrefs({
      visible: DEFAULT_VISIBLE.filter((id) => id !== 'next-step'),
      order: DEFAULT_WIDGET_ORDER,
      collapsed: ['next-step'],
    })
    const prefs = loadWidgetPrefs()
    expect(prefs.visible).not.toContain('next-step')
    expect(prefs.collapsed).toEqual(['next-step'])
  })

  it('reads no collapsed cards from a layout saved before collapsing existed, or from junk', () => {
    save({ visibleWidgets: ['metrics'], widgetOrder: DEFAULT_WIDGET_ORDER })
    expect(loadWidgetPrefs().collapsed).toEqual([])
    localStorage.setItem(
      WIDGET_STORAGE_KEY,
      JSON.stringify({
        visibleWidgets: ['metrics'],
        collapsedWidgets: [7, 'nonsense', 'next-step'],
      })
    )
    expect(loadWidgetPrefs().collapsed).toEqual(['next-step'])
  })
})

describe('widgetsAtDefaults', () => {
  it('is true for the first-run set in any order, with nothing collapsed', () => {
    expect(widgetsAtDefaults([...DEFAULT_VISIBLE].reverse(), [])).toBe(true)
  })

  it('is false once a card is switched off or on, or a card is collapsed', () => {
    expect(widgetsAtDefaults(DEFAULT_VISIBLE.slice(1), [])).toBe(false)
    expect(widgetsAtDefaults([...DEFAULT_VISIBLE, 'recurring-insights'], [])).toBe(false)
    expect(widgetsAtDefaults(DEFAULT_VISIBLE, ['next-step'])).toBe(false)
  })
})
