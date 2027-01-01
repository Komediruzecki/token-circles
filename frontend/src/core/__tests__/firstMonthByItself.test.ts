/** How the example month comes to the screen by itself, and what a page that loads again does. */
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

const first = vi.hoisted(() => ({ visit: true, forAPage: false }))
vi.mock('../firstVisit', () => ({
  isFirstVisit: async () => first.visit,
  cameForAPage: () => first.forAPage,
}))
const SCREENS = '../../features/firstMonth/FirstMonth'

const start = async () => {
  vi.resetModules()
  return import('../firstMonth')
}

beforeEach(() => {
  sessionStorage.clear()
  first.visit = true
  first.forAPage = false
  vi.doMock(SCREENS, () => ({ default: () => null }))
})

describe('the example month', () => {
  it('holds the boot screen on a first visit until it is there', async () => {
    const month = await start()
    await month.greetFirstVisit()
    expect(month.firstMonthComing()).toBe(true)
    expect(month.firstMonth()).toBeNull()
    await vi.waitFor(() => {
      expect(month.firstMonthComing()).toBe(false)
    })
    expect(month.firstMonth()).not.toBeNull()
    expect(month.firstMonthCameByItself()).toBe(true)
  })

  it('stays away from everybody else', async () => {
    first.visit = false
    const month = await start()
    await month.greetFirstVisit()
    expect(month.firstMonthComing()).toBe(false)
    expect(month.firstMonth()).toBeNull()
  })

  it('goes on after a page that loads again, and not once it was left', async () => {
    let month = await start()
    month.keepFirstMonthStep(3)
    first.visit = false
    month = await start()
    expect(month.keptFirstMonthStep()).toBe(3)
    await month.greetFirstVisit()
    await vi.waitFor(() => {
      expect(month.firstMonth()).not.toBeNull()
    })
    month.closeFirstMonth()
    expect(month.keptFirstMonthStep()).toBeNull()

    month = await start()
    await month.greetFirstVisit()
    expect(month.firstMonthComing()).toBe(false)
  })

  it('gives way to a link to a page, opened in a tab that was in it', async () => {
    let month = await start()
    month.keepFirstMonthStep(3)
    first.visit = false
    first.forAPage = true
    month = await start()
    await month.greetFirstVisit()
    expect(month.firstMonthComing()).toBe(false)
    expect(month.keptFirstMonthStep()).toBeNull()
  })

  it('holds the boot screen for five seconds at most', async () => {
    vi.doMock(SCREENS, () => new Promise(() => {}))
    const month = await start()
    vi.useFakeTimers()
    onTestFinished(() => {
      vi.useRealTimers()
    })
    await month.greetFirstVisit()
    await vi.advanceTimersByTimeAsync(4900)
    expect(month.firstMonthComing()).toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(month.firstMonthComing()).toBe(false)
    expect(month.firstMonth()).toBeNull()
  })

  it('leaves the app as it is when its screens do not load', async () => {
    vi.doMock(SCREENS, () => {
      throw new Error('gone')
    })
    const month = await start()
    await month.greetFirstVisit()
    await vi.waitFor(() => {
      expect(month.firstMonthComing()).toBe(false)
    })
    expect(month.firstMonth()).toBeNull()
    expect(month.keptFirstMonthStep()).toBeNull()
  })

  it('is asked for by its button, and then Back belongs to it', async () => {
    const month = await start()
    await month.openFirstMonth()
    expect(month.firstMonthCameByItself()).toBe(false)
  })
})
