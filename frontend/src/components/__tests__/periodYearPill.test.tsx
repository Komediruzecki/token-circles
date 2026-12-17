/**
 * Picking a whole year. The picker offers a pill for the year on its ring, before All time, and
 * the header arrows step that year by year. Before this the only way to see 2025 was a custom
 * range from 1 January to 31 December.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { period, setPeriod } from '../../core/periodStore'
import { fromPill, monthPeriod, yearPeriod } from '../../utils/period'
import PeriodBar from '../PeriodBar'
import PeriodOrbit from '../PeriodOrbit'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 6, 13)) // 13 Jul 2026
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
})

const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name
  )

const pillTexts = () =>
  [...document.querySelectorAll('[role="group"][aria-label="Quick periods"] button')].map((b) =>
    b.textContent?.trim()
  )

function openPicker(opts: { allowYear?: boolean; yearNote?: string } = {}) {
  const onClose = vi.fn()
  dispose = render(
    () => (
      <PeriodOrbit
        onClose={onClose}
        pillTestIds
        allowYear={opts.allowYear}
        yearNote={opts.yearNote}
      />
    ),
    host
  )
  return onClose
}

describe('the year pill in the period picker', () => {
  it('is not offered on the current year, where Year to date is', () => {
    setPeriod(monthPeriod(2026, 6))
    openPicker()
    expect(pillTexts()).toEqual([
      'July',
      'June',
      'Year to date',
      'Last 30 days',
      'Last 90 days',
      'All time',
    ])
  })

  it('appears before All time once the ring is on another year, and selects that year', () => {
    setPeriod(monthPeriod(2026, 6))
    const onClose = openPicker()
    button('Previous year')!.click()
    expect(pillTexts()).toEqual([
      'July',
      'June',
      'Year to date',
      'Last 30 days',
      'Last 90 days',
      '2025',
      'All time',
    ])
    const pill = document.querySelector<HTMLButtonElement>('[data-test-id="period-pill-year"]')!
    expect(pill.title).toBe('All of 2025, January to December')
    pill.click()
    expect(period()).toEqual(yearPeriod(2025))
    expect(onClose).toHaveBeenCalled()
  })

  it('shows as the active pill when a year is in focus', () => {
    setPeriod(yearPeriod(2024))
    openPicker()
    const pill = document.querySelector('[data-test-id="period-pill-year"]')!
    expect(pill.textContent).toBe('2024')
    expect(pill.className).toMatch(/pillActive/)
    expect(pill.getAttribute('aria-pressed')).toBe('true')
  })

  it('is left out where a page cannot show a year, with the reason in its place', () => {
    setPeriod(monthPeriod(2026, 6))
    openPicker({ allowYear: false, yearNote: 'Budgets are set month by month.' })
    expect(document.body.textContent).not.toContain('Budgets are set month by month.')
    button('Previous year')!.click()
    expect(document.querySelector('[data-test-id="period-pill-year"]')).toBeNull()
    expect(document.body.textContent).toContain('Budgets are set month by month.')
  })
})

describe('the header arrows on a year', () => {
  it('say they step a year, and do', () => {
    setPeriod(yearPeriod(2024))
    dispose = render(() => <PeriodBar />, host)
    expect(button('Previous year')).toBeTruthy()
    expect(button('Next year')).toBeTruthy()
    expect(document.querySelector('[data-test-id="period-label"]')!.textContent).toContain('2024')

    button('Previous year')!.click()
    expect(period()).toEqual(yearPeriod(2023))
    button('Next year')!.click()
    button('Next year')!.click()
    expect(period()).toEqual(yearPeriod(2025))
    button('Next year')!.click()
    expect(period()).toEqual(fromPill('ytd'))
    expect(document.querySelector('[data-test-id="period-label"]')!.textContent).toContain(
      'Year to date'
    )
  })

  it('go back to stepping months on a month', () => {
    setPeriod(monthPeriod(2026, 0))
    dispose = render(() => <PeriodBar />, host)
    button('Previous month')!.click()
    expect(period()).toEqual(monthPeriod(2025, 11))
  })
})
