/**
 * How a page is being looked at outlives a switch of profile, and nothing else (core/viewChoice.ts).
 */
import { createRoot } from 'solid-js'
import { describe, expect, it } from 'vitest'
import { openProfile } from '../apiProfileScope'
import { createViewChoice } from '../viewChoice'
import type { Setter } from 'solid-js'

type Tab = 'overview' | 'calendar'

/** Bills, opened: its tab, a press on another one, and the page going. */
function bills() {
  return createRoot((close) => {
    const [tab, setTab] = createViewChoice<Tab>('bills.tab', 'overview')
    return { tab, setTab: setTab as Setter<Tab>, close }
  })
}

describe('a view choice', () => {
  it('is the one the page had for the last profile', () => {
    openProfile(1, [1])
    const first = bills()
    expect(first.tab()).toBe('overview')
    first.setTab('calendar')
    openProfile(2, [2])
    first.close()

    const second = bills()
    expect(second.tab()).toBe('calendar')
  })

  it('starts over when the page goes for another reason', () => {
    openProfile(1, [1])
    const first = bills()
    first.setTab('calendar')
    first.close()
    expect(bills().tab()).toBe('overview')
  })

  it('is taken once: a page opened again later starts where its own choice left it', () => {
    openProfile(1, [1])
    const first = bills()
    first.setTab('calendar')
    openProfile(2, [2])
    first.close()

    const second = bills()
    second.setTab('overview')
    second.close()
    expect(bills().tab()).toBe('overview')
  })

  it('keeps a choice of off', () => {
    openProfile(1, [1])
    const page = () =>
      createRoot((close) => {
        const [band, setBand] = createViewChoice<boolean>('retirement.band', true)
        return { band, setBand, close }
      })
    const first = page()
    first.setBand(false)
    openProfile(2, [2])
    first.close()
    expect(page().band()).toBe(false)
  })
})
