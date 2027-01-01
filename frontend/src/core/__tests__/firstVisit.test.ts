/**
 * Who sees the example month by itself: a browser that has never opened the app, and nobody else.
 * Each of the other cases is somebody with data, a profile or an account, or a browser that can't say.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LOCAL_DATABASE } from '../../components/onboarding/localOnly'
import { cameForAPage, isFirstVisit } from '../firstVisit'
import { LOCAL_ONBOARDING_OWNER, onboardingFlagKey } from '../onboardingFlag'

const databases = (answer: () => Promise<{ name?: string }[]>) => {
  vi.stubGlobal('indexedDB', { databases: answer })
}

beforeEach(() => {
  localStorage.clear()
  vi.stubEnv('VITE_DEFAULT_STORAGE', 'dexie')
  databases(async () => [])
  return () => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

describe("a browser's first visit", () => {
  it.each(['', '#', '#dashboard'])('is one that comes to the Dashboard: "%s"', async (cameTo) => {
    expect(await isFirstVisit(cameTo)).toBe(true)
  })

  it('has nothing to do with the data of other apps on the address', async () => {
    databases(async () => [{ name: 'another' }, {}])
    expect(await isFirstVisit('')).toBe(true)
  })

  it.each([
    '#transactions',
    '#import/bank',
    '#dashboard?focus=bills',
    '#everified=1',
    '#reset-password',
  ])('is none through a link to %s', async (cameTo) => {
    expect(await isFirstVisit(cameTo)).toBe(false)
  })

  it.each([
    ['chose where the data is', 'finance_storage_mode', 'serverless'],
    ['has an account', 'finance_storage_mode', 'self-hosted'],
    ['had a profile open', 'currentProfileId', '4'],
    ['has seen the example data', 'finance_had_profiles', '1'],
    ['decided on setup', onboardingFlagKey(LOCAL_ONBOARDING_OWNER), 'skipped'],
  ])('is none for someone who %s', async (_who, key, value) => {
    localStorage.setItem(key, value)
    expect(await isFirstVisit('')).toBe(false)
  })

  it('is none where a local database is left, whatever else is gone', async () => {
    databases(async () => [{ name: LOCAL_DATABASE }])
    expect(await isFirstVisit('')).toBe(false)
  })

  it('is none on an app whose data is on a server', async () => {
    vi.stubEnv('VITE_DEFAULT_STORAGE', 'sqlite')
    expect(await isFirstVisit('')).toBe(false)
  })

  it('is none where the browser refuses, or never answers', async () => {
    databases(() => Promise.reject(new Error('no')))
    expect(await isFirstVisit('')).toBe(false)

    vi.useFakeTimers()
    databases(() => new Promise(() => {}))
    const asked = isFirstVisit('')
    await vi.advanceTimersByTimeAsync(1000)
    expect(await asked).toBe(false)
  })

  it('is none where nothing can be stored, so nothing could stop it the next time', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError')
      },
    })
    expect(await isFirstVisit('')).toBe(false)
  })
})

it('an address is for a page unless it names none, or the Dashboard', () => {
  for (const hash of ['', '#', '#dashboard', '#dashboard?month=2027-01'])
    expect(cameForAPage(hash), hash).toBe(false)
  for (const hash of ['#transactions', '#import/bank', '#everified=1'])
    expect(cameForAPage(hash), hash).toBe(true)
})
