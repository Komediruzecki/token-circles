/**
 * The month line at the top of the Dashboard (MonthLine.tsx): which days carry a mark, where the dot
 * stands, and what the line says to a screen reader, which hears no picture.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MonthLine, { dueDays } from '../MonthLine'
import type { Bill } from '../../../types/models'

let nextId = 1
const bill = (over: Partial<Bill>): Bill => ({
  id: nextId++,
  name: 'Rent',
  amount: 900,
  due_date: '2026-01-05',
  category_id: null,
  recurring: true,
  last_paid_date: null,
  next_due_date: '2026-12-05',
  profile_id: 1,
  frequency: 'monthly',
  is_active: 1,
  ...over,
})

const DECEMBER = { start: '2026-12-01', end: '2026-12-31' }

describe("the month's due days", () => {
  it('stand in order, with the bills of one day on one mark', () => {
    const days = dueDays(
      [
        bill({ name: 'Power', due_date: '2026-01-20', next_due_date: '2026-12-20' }),
        bill({ name: 'Rent' }),
        bill({ name: 'Phone' }),
      ],
      DECEMBER,
      '2026-12-10'
    )
    expect(days.map((d) => [d.day, d.bills.map((b) => b.name)])).toEqual([
      [5, ['Rent', 'Phone']],
      [20, ['Power']],
    ])
  })

  it('carries every payment of a weekly bill, and none of a paused one', () => {
    const days = dueDays(
      [
        bill({ frequency: 'weekly', due_date: '2026-12-04', next_due_date: '2026-12-04' }),
        bill({ is_active: 0 }),
      ],
      DECEMBER,
      '2026-12-01'
    )
    expect(days.map((d) => d.day)).toEqual([4, 11, 18, 25])
  })

  it('knows a day whose bill is already paid from one still to come', () => {
    const days = dueDays(
      [bill({ last_paid_date: '2026-12-05', next_due_date: '2027-01-05' })],
      DECEMBER,
      '2026-12-10'
    )
    expect(days.every((d) => !d.open)).toBe(true)
  })
})

describe('the line', () => {
  let host: HTMLElement
  let dispose: (() => void) | undefined

  beforeEach(() => {
    // Less motion: the line stands finished from the start.
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    host = document.createElement('div')
    document.body.append(host)
  })
  afterEach(() => {
    dispose?.()
    dispose = undefined
    host.remove()
    vi.unstubAllGlobals()
  })

  const show = (today: string, bills: Bill[] = []) => {
    dispose = render(
      () => <MonthLine year={2026} month={11} today={today} bills={bills} ready />,
      host
    )
    const line = host.querySelector<HTMLElement>('[role="img"]')!
    return {
      label: line.getAttribute('aria-label'),
      lit: Number(line.style.getPropertyValue('--lit')),
    }
  }

  it('says the day and the days with bills still to come', () => {
    const { label, lit } = show('2026-12-10', [
      bill({ due_date: '2026-01-20', next_due_date: '2026-12-20' }),
      bill({ last_paid_date: '2026-12-05', next_due_date: '2027-01-05' }),
    ])
    expect(host.querySelector('h2')?.textContent).toBe('December')
    expect(label).toBe('December: day 10 of 31, 1 day with bills still to come')
    expect(lit).toBeCloseTo(9.5 / 31)
  })

  it('is lit to its end in a month gone by', () => {
    expect(show('2027-02-03')).toEqual({
      label: 'December: day 31 of 31, 0 days with bills still to come',
      lit: 1,
    })
  })

  it('has no dot in a month to come', () => {
    const { label, lit } = show('2026-11-28', [bill({})])
    expect(label).toBe('December: not started, 1 day with bills still to come')
    expect(lit).toBe(0)
    expect(host.textContent).toBe('December')
  })
})
