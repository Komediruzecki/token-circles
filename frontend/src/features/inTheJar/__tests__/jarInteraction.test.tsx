import { createRoot } from 'solid-js'
import { afterEach, describe, expect, it } from 'vitest'
import { createJarStore } from '../createJar'

describe('In the Jar store interactions, held scale, pours, and Kept handoff', () => {
  afterEach(() => {
    sessionStorage.clear()
  })

  it('clears sibling example amounts on first edit while keeping labels, and keeps example on pours', () => {
    createRoot((dispose) => {
      const store = createJarStore()
      expect(store.isExample()).toBe(true)
      expect(store.primaryLayout().totalCents).toBe(4820000)

      // Pouring keeps the example and adds exact delta
      store.pourIntoLayer(5, 100, false, false)
      expect(store.isExample()).toBe(true)
      expect(store.primaryLayout().totalCents).toBe(4830000)
      expect(store.bursts().length).toBe(1)

      // Reduced motion adds exact delta with no new burst
      const beforeBursts = store.bursts().length
      store.pourIntoLayer(5, 1000, true, true)
      expect(store.primaryLayout().totalCents).toBe(4930000)
      expect(store.bursts().length).toBe(beforeBursts)

      // First typed edit clears sibling amounts while keeping year labels
      store.setLayerAmount(3, 5000)
      expect(store.isExample()).toBe(false)
      expect(store.input().layers.map((l) => l.label)).toEqual([
        '2021',
        '2022',
        '2023',
        '2024',
        '2025',
        '2026',
      ])
      expect(store.input().layers.map((l) => l.cents)).toEqual([0, 0, 0, 500000, 0, 0])
      dispose()
    })
  })

  it('holds unit and token thickness while edit sheet is open, refits past headroom, and releases on close', () => {
    createRoot((dispose) => {
      const store = createJarStore()
      store.setLayerAmount(0, 1000)
      store.setLayerAmount(1, 1000)
      store.holdScale()
      const initialHeld = store.held()
      expect(initialHeld).not.toBeNull()
      expect(initialHeld!.unit).toBeGreaterThan(0)
      expect(initialHeld!.thick).toBeGreaterThan(0)

      // Small increase stays inside the 40-unit headspace without rescaling
      store.setLayerAmount(1, 1050)
      expect(store.held()).toEqual(initialHeld)

      // Large increase past headspace triggers refit to a larger token unit
      store.setLayerAmount(1, 50000)
      expect(store.held()).not.toBeNull()
      expect(store.held()!.unit).toBeGreaterThan(initialHeld!.unit)

      store.releaseScale()
      expect(store.held()).toBeNull()
      dispose()
    })
  })

  it('handles Kept handoff idempotently (including across reload), adds months, sets years, and carries display', () => {
    createRoot((dispose) => {
      const store = createJarStore()
      store.applyKeptHandoff({
        id: 'typed:month:2026:45000',
        year: 2026,
        per: 'month',
        cents: 45000,
        currency: 'USD',
        display: 'shares',
      })
      expect(store.primaryLayout().totalCents).toBe(45000)
      expect(store.input().currency).toBe('USD')
      expect(store.input().display).toBe('shares')

      // Applying same month id twice is a no-op
      store.applyKeptHandoff({
        id: 'typed:month:2026:45000',
        year: 2026,
        per: 'month',
        cents: 45000,
        currency: 'USD',
        display: 'shares',
      })
      expect(store.primaryLayout().totalCents).toBe(45000)

      // Different month adds to same year
      store.applyKeptHandoff({
        id: 'month:2026-05',
        year: 2026,
        per: 'month',
        cents: 55000,
        currency: 'USD',
        display: 'amounts',
      })
      expect(store.primaryLayout().totalCents).toBe(100000)

      // Year handoff sets the layer directly
      store.applyKeptHandoff({
        id: 'year:2026',
        year: 2026,
        per: 'year',
        cents: 620000,
        currency: 'USD',
        display: 'amounts',
      })
      expect(store.primaryLayout().totalCents).toBe(620000)
      dispose()
    })

    // Simulate reload: applied handoff ids persist in draft so re-sending month:2026-05 never doubles
    createRoot((dispose) => {
      const reloaded = createJarStore()
      expect(reloaded.input().currency).toBe('USD')
      expect(reloaded.primaryLayout().totalCents).toBe(620000)
      reloaded.applyKeptHandoff({
        id: 'month:2026-05',
        year: 2026,
        per: 'month',
        cents: 55000,
        currency: 'USD',
        display: 'amounts',
      })
      expect(reloaded.primaryLayout().totalCents).toBe(620000)
      dispose()
    })
  })

  it('zeroes example amounts on addLayer, preserves example on removeLayer, tracks edits by id across sort, and clears stale singleCents', () => {
    createRoot((dispose) => {
      const store = createJarStore()
      // Removing a layer from example keeps isExample true
      store.removeLayer(0)
      expect(store.isExample()).toBe(true)

      // Adding a layer zeroes sibling example amounts so total only reflects visitor input
      const addedId = store.addLayer()
      expect(store.isExample()).toBe(false)
      store.setLayerAmountById(addedId, 5000)
      expect(store.primaryLayout().totalCents).toBe(500000)

      // Renaming another layer to 2030 sorts it to top; editing by id still hits 2030
      const otherId = store.input().layers.find((l) => l.id !== addedId)!.id
      store.setLayerLabelById(otherId, '2030')
      store.sortYearsIfApplicable()
      store.setLayerAmountById(otherId, 7000)
      const renamed = store.input().layers.find((l) => l.id === otherId)!
      expect(renamed.label).toBe('2030')
      expect(renamed.cents).toBe(700000)

      // Switching to singleMode picks up live layer sum (never stale singleCents)
      store.setSingleMode(true)
      expect(store.primaryLayout().totalCents).toBe(1200000)
      store.setSingleMode(false)
      store.setLayerAmountById(otherId, 9000)
      store.setSingleMode(true)
      expect(store.primaryLayout().totalCents).toBe(1400000)
      dispose()
    })
  })
})
