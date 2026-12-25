/**
 * The tour menu, signed in: the tours marked Done are the account's (`tours` in
 * `/api/account/state`), read when the menu opens, so a tour finished on another device shows as
 * done here.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { __resetAccountStateForTest, setAccountStateOwner } from '../../core/accountState'
import { confirmRequests, resolveConfirm } from '../../core/confirmStore'
import { toursWriteSettled } from '../../core/spotlightStore'
import TourSelectionModal from '../TourSelectionModal'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  // This browser's own list has Budgets done. Signed in, what shows comes from the account.
  localStorage.setItem('finance_spotlight_tours', JSON.stringify({ budgets: true }))
  vi.stubGlobal('fetch', async (url: string) => {
    const path = new URL(url, 'http://localhost').pathname
    if (path === '/api/account/state') {
      return json({
        onboarding: null,
        tours: { seen: ['dashboard', 'loans'] },
        getting_started: null,
      })
    }
    return json([])
  })
  __resetAccountStateForTest()
  setAccountStateOwner('account-5')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(async () => {
  dispose?.()
  dispose = undefined
  host.remove()
  await toursWriteSettled()
  __resetAccountStateForTest()
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** What stands under the name of the tour labelled `label`. */
const badge = (label: string) =>
  [...host.querySelectorAll('[class*="tourLabel"]')].find((name) => name.textContent === label)
    ?.nextElementSibling?.textContent

it("marks the account's finished tours Done once its list arrives", async () => {
  dispose = render(() => <TourSelectionModal />, host)

  await vi.waitFor(() => {
    expect(badge('Dashboard')).toBe('Done')
  })
  expect(badge('Loans')).toBe('Done')
  expect(badge('Budgets')).not.toBe('Done')
  expect(host.textContent).toContain('2 of 16 done')
})

it('says before starting over that it is so on every device', async () => {
  dispose = render(() => <TourSelectionModal />, host)
  await vi.waitFor(() => {
    expect(badge('Dashboard')).toBe('Done')
  })
  host.querySelector<HTMLElement>('[data-test-id="tours-more"]')!.click()
  document.querySelector<HTMLElement>('[data-test-id="tour-reset-all"]')!.click()
  const [asked] = confirmRequests()
  expect(asked.message).toBe('All tours count as new again, on every device you sign in on.')
  resolveConfirm(asked.id, false)
})

// B2: the sidebar's button and this menu name one thing (onboardingDoneStep.test.tsx reads the
// button's label in App.tsx). The menu said Take a Tour under a button that said What's New.
it('is titled Tours, as the sidebar button that opens it', () => {
  dispose = render(() => <TourSelectionModal />, host)

  expect(host.querySelector('h2')?.textContent).toBe('Tours')
})
