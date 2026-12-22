/**
 * Until the Worker answers with its own, the retirement planner starts in this month on the
 * person's calendar. It read the month off UTC: on Kiritimati, ten and a half hours into the new
 * year, the planner still started in December and would not take January as a birth month.
 */
import { render } from 'solid-js/web'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../../shared/retirementSettings'
import type * as ApiModule from '../../core/api'
import type * as PageVisModule from '../../core/pageVisibility'

const hostZone = process.env.TZ
process.env.TZ = 'Pacific/Kiritimati'
afterAll(() => {
  if (hostZone === undefined) delete process.env.TZ
  else process.env.TZ = hostZone
})

vi.mock('../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    // No startMonth in the answer: the planner keeps the one it started with.
    apiGet: async (url: string) =>
      url.includes('/api/retirement/settings')
        ? { settings: DEFAULT_SETTINGS, filled: [], missing: [] }
        : { goals: [] },
    apiPut: vi.fn(),
    apiDelete: vi.fn(),
    showToast: vi.fn(),
  }
})

vi.mock('../../core/pageVisibility', async (importOriginal) => {
  const actual = await importOriginal<typeof PageVisModule>()
  return {
    ...actual,
    refetchOnActive: (_page: string, _track: () => void, run: () => void) => {
      run()
    },
    usePageActive: () => () => true,
  }
})

import RetirementRedesign from '../retirementRedesign/RetirementRedesign'

let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('the retirement planner’s first month', () => {
  it('is this month where the person is, east of UTC after New Year', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // 10:30 UTC on New Year's Eve: 00:30 on 1 January 2027 on Kiritimati.
    vi.setSystemTime(new Date('2026-12-31T10:30:00Z'))
    expect(new Date().getTimezoneOffset(), 'the Kiritimati pin').toBe(-840)
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <RetirementRedesign />, host)
    const years = await vi.waitFor(() => {
      const menu = host.querySelector<HTMLSelectElement>(
        '[data-test-id="retirement-input-birth-year"]'
      )
      expect(menu).not.toBeNull()
      return menu!
    })
    expect(years.options[1]!.value).toBe('2027')
  })
})
