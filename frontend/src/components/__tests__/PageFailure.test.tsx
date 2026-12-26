/**
 * What a page shows when something escapes its widgets, and what a records page shows on a profile
 * shared as totals only.
 *
 * maff saw "Page Error" over "ApiError: Summary-only household profiles only expose aggregate totals
 * and charts, not individual records" with a Reload button. A page now says, in plain words, what
 * happened and where to go, and keeps the technical detail behind Details.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOUSEHOLD_ACCESS, SUMMARY_ONLY } from '../../../../shared/householdAccess'
import { ApiError, OfflineError } from '../../core/apiError'
import { bumpProfileVersion, setCurrentProfile, setProfiles } from '../../core/appStore'
import {
  __resetConnectivityForTest,
  __setConnectivityForTest,
  installConnectivity,
} from '../../core/connectivity'
import { FAILURE } from '../../core/failures.messages'
import { PROFILE_SELECT_EVENT } from '../../core/profileAccess'
import { SHARED_PROFILE } from '../../core/sharedProfile.messages'
import PageFailure from '../PageFailure'
import TotalsOnlyPage from '../TotalsOnlyPage'
import type { Profile } from '../../types/models'

const profile = (fields: { id: number; name: string; visibility?: string; is_owner: boolean }) =>
  ({ created_at: '2026-01-01T00:00:00.000Z', ...fields }) as unknown as Profile
const OWN = profile({ id: 1, name: 'Sam Sample', is_owner: true })
const SHARED = profile({
  id: 2,
  name: 'Robin Sample',
  visibility: 'household_summary',
  is_owner: false,
})

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setProfiles([])
  setCurrentProfile(null)
})

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

describe('a page that did not load', () => {
  it('says so in plain words and keeps the error behind Details', () => {
    const error = new TypeError("Cannot read properties of undefined (reading 'rows')")
    dispose = render(() => <PageFailure error={error} onRetry={() => {}} />, host)

    expect(byTestId('page-failure')!.textContent).toContain("This page didn't load")
    expect(host.textContent).not.toContain('Cannot read properties')
    expect(host.textContent).not.toContain('TypeError')
    expect(byTestId('page-failure-details')).toBeNull()

    byTestId('page-failure-details-toggle')!.click()
    expect(byTestId('page-failure-details')!.textContent).toContain(
      "TypeError: Cannot read properties of undefined (reading 'rows')"
    )
    expect(byTestId('page-failure-details-toggle')!.getAttribute('aria-expanded')).toBe('true')
  })

  it('maps a server failure to its sentence, with Try again', () => {
    const onRetry = vi.fn()
    const error = new ApiError(500, 'D1_ERROR: no such column: amount_sample')
    dispose = render(() => <PageFailure error={error} onRetry={onRetry} />, host)

    expect(host.textContent).toContain("This didn't load. Try again in a moment.")
    expect(host.textContent).not.toContain('D1_ERROR')
    byTestId('page-failure-retry')!.click()
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('tries again by itself on a profile switch', () => {
    const onRetry = vi.fn()
    dispose = render(
      () => <PageFailure error={new ApiError(0, 'Failed to fetch')} onRetry={onRetry} />,
      host
    )
    expect(onRetry).not.toHaveBeenCalled()
    bumpProfileVersion()
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('shows the totals-only page for a refusal of single records', () => {
    setProfiles([OWN, SHARED])
    setCurrentProfile(SHARED)
    dispose = render(
      () => (
        <PageFailure
          error={Object.assign(new ApiError(403, HOUSEHOLD_ACCESS.summaryOnly), {
            code: SUMMARY_ONLY,
          })}
          onRetry={() => {}}
        />
      ),
      host
    )
    expect(byTestId('page-failure')).toBeNull()
    expect(byTestId('totals-only-page')).not.toBeNull()
    expect(host.textContent).not.toContain('Summary-only')
    expect(host.textContent).not.toContain('ApiError')
  })
})

describe('the totals-only page', () => {
  it('names the profile, says why, and offers the person their own profile', () => {
    setProfiles([OWN, SHARED])
    setCurrentProfile(SHARED)
    const asked = vi.fn()
    const listener = (event: Event) => asked((event as CustomEvent<{ profileId: number }>).detail)
    window.addEventListener(PROFILE_SELECT_EVENT, listener)
    dispose = render(() => <TotalsOnlyPage />, host)

    const page = byTestId('totals-only-page')!
    expect(page.textContent).toContain('Totals only for Robin Sample')
    expect(page.textContent).toContain(SHARED_PROFILE.totalsOnly)
    expect(byTestId('totals-only-dashboard')!.getAttribute('href')).toBe('#dashboard')

    const button = byTestId('totals-only-switch')!
    expect(button.textContent).toBe('Switch to Sam Sample')
    button.click()
    expect(asked).toHaveBeenCalledWith({ profileId: 1 })
    window.removeEventListener(PROFILE_SELECT_EVENT, listener)
  })

  it('offers no switch to a person who owns no profile, only the Dashboard', () => {
    setProfiles([SHARED])
    setCurrentProfile(SHARED)
    dispose = render(() => <TotalsOnlyPage />, host)
    expect(byTestId('totals-only-switch')).toBeNull()
    expect(byTestId('totals-only-dashboard')).not.toBeNull()
  })
})

describe('a page that did not load offline', () => {
  let online = true

  beforeEach(() => {
    __resetConnectivityForTest()
    online = false
    __setConnectivityForTest({ online: () => online, probe: async () => online })
    installConnectivity()
    window.dispatchEvent(new Event('offline'))
  })

  afterEach(() => {
    __resetConnectivityForTest()
  })

  it('says offline and loads again by itself once the connection is back', async () => {
    const onRetry = vi.fn()
    dispose = render(() => <PageFailure error={new OfflineError()} onRetry={onRetry} />, host)
    expect(byTestId('page-failure')!.textContent).toContain(FAILURE.offline)

    online = true
    window.dispatchEvent(new Event('online'))
    for (let i = 0; i < 5; i += 1) await Promise.resolve()

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('leaves a page that failed for another reason to its Try again', async () => {
    const onRetry = vi.fn()
    dispose = render(
      () => <PageFailure error={new ApiError(500, 'internal')} onRetry={onRetry} />,
      host
    )

    online = true
    window.dispatchEvent(new Event('online'))
    for (let i = 0; i < 5; i += 1) await Promise.resolve()

    expect(onRetry).not.toHaveBeenCalled()
  })
})
