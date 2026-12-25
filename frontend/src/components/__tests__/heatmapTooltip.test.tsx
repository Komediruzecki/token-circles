/**
 * The heatmap's tooltip is drawn inside its own chart, not at the end of the page: it takes the
 * tokens of the part of the page its chart sits in, and it goes with the chart.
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

/** Mounts a year heatmap and hovers 14 March. Returns the tooltip it shows. */
const hover = (): HTMLElement => {
  host = document.createElement('div')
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
  it('is drawn inside its chart', () => {
    const tooltip = hover()
    expect(host!.contains(tooltip)).toBe(true)
  })

  it('leaves nothing behind when the chart goes', () => {
    hover()
    dispose!()
    dispose = undefined
    expect(tooltips()).toHaveLength(0)
  })
})
