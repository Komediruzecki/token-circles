/**
 * The heatmap's tooltip takes its colours from the theme scope its chart sits in.
 *
 * The legacy heatmap rendered its tooltip at the end of the page, outside the deck that re-grounds
 * a page in graphite, so over the deck it painted Orbit's navy floating pair instead of the deck's
 * (19 Nov). The heatmap that ships (components/charts/HeatGrid.tsx) draws its tooltip inside its
 * own chart frame, so whatever scope the chart sits in reaches it, and it goes with the chart.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { HeatGrid } from '../charts'

let host: HTMLDivElement | undefined
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
})

const tooltips = () => document.querySelectorAll('[data-test-id="svg-chart-tooltip"]')

/** Mounts a year heatmap in `scope` and hovers 14 March. Returns the tooltip it shows. */
const hoverIn = (scope?: string): HTMLElement => {
  host = document.createElement('div')
  if (scope) host.className = scope
  document.body.appendChild(host)
  dispose = render(
    () => (
      <HeatGrid
        sentence="Daily spending heatmap for 2026"
        mode="year"
        year={2026}
        today="2026-12-31"
        days={[{ date: '2026-03-14', amount: 12.5 }]}
      />
    ),
    host
  )
  const cell = host.querySelector('[data-date="2026-03-14"]')
  expect(cell, 'no cell for 14 March').not.toBeNull()
  cell!.dispatchEvent(new MouseEvent('mouseenter'))
  const tooltip = document.querySelector<HTMLElement>('[data-test-id="svg-chart-tooltip"]')
  expect(tooltip, 'hovering the day showed no tooltip').not.toBeNull()
  return tooltip!
}

describe("the heatmap's tooltip", () => {
  it("wears the deck's scope, so on a deck it paints the deck's own pair", () => {
    const tooltip = hoverIn('instrument-deck')
    expect(host!.contains(tooltip)).toBe(true)
    expect(tooltip.closest('.instrument-deck')).toBe(host)
  })

  it('takes no scope when its chart sits in none', () => {
    expect(hoverIn().closest('.instrument-deck')).toBeNull()
  })

  it('leaves nothing behind when the chart goes', () => {
    hoverIn('instrument-deck')
    dispose!()
    dispose = undefined
    expect(tooltips()).toHaveLength(0)
  })
})
