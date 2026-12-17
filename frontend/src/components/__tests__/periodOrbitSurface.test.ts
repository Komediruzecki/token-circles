/**
 * The period picker's panel sits over the busiest screens in the app: the dashboard's charts and
 * its orbit. At 88% the page read through the panel and pulled the light theme's month names under
 * 4.5:1, and the ring's track showed through each month button right behind its name. These keep
 * the panel nearly solid and the buttons solid; the painted contrast was measured in a browser.
 */
import { describe, expect, it } from 'vitest'
import css from '../PeriodOrbit.module.css?raw'

/** The declarations of the first top-level rule for `selector`. */
function rule(selector: string): string {
  const start = css.split('\n').findIndex((line) => line === `${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  const body = css.split('\n').slice(start + 1)
  return body.slice(0, body.indexOf('}')).join('\n')
}

describe('the period picker surface', () => {
  it('keeps the panel at least 95% opaque', () => {
    const mix = /background:\s*color-mix\(in oklab, var\(--card-bg\) (\d+)%, transparent\)/.exec(
      rule('.panel')
    )
    expect(mix, 'the panel background').not.toBeNull()
    expect(Number(mix![1])).toBeGreaterThanOrEqual(95)
  })

  it('paints the month buttons solid, over the ring track', () => {
    expect(rule('.monthBtn')).toMatch(/background:\s*var\(--card-bg\);/)
  })

  it('draws the shortcut hint at full strength', () => {
    expect(rule('.hint')).not.toMatch(/opacity/)
  })
})
