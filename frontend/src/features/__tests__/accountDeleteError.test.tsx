/**
 * Deleting an account the runtime refuses, on the page that ships
 * (accountsRedesign/AccountsRedesign.tsx), where the delete sits in the account's detail drawer.
 * A 409 says the runtime's reason in the error toast; any other failure says the page's own words.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../core/apiError'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import type * as ApiModule from '../../core/api'
import type * as CheckedPeriodModule from '../../core/checkedPeriod'

const mockShowToast = vi.fn()
const mockApiDelete = vi.fn()
const mockShowConfirm = vi.fn(async () => true)

const ACCOUNT = {
  id: 1,
  name: 'Checking Sample',
  type: 'giro',
  balance: 1200,
  currency: 'EUR',
  bank_name: '',
  starting_balance: 0,
  profile_id: 1,
}

// The Accounts page reads the profile list through the read it shares with App
// (core/profileList.ts).
vi.mock('../../core/profileList', () => ({
  sharedProfileList: vi.fn(async () =>
    Promise.resolve([{ id: 1, name: 'Sam Sample', is_owner: true }])
  ),
  freshProfileList: vi.fn(async () =>
    Promise.resolve([{ id: 1, name: 'Sam Sample', is_owner: true }])
  ),
}))

vi.mock('../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiGet: vi.fn(async (path: string) => {
      if (path === '/api/accounts') return [{ ...ACCOUNT }]
      if (path === '/api/profiles') return [{ id: 1, name: 'Sam Sample', is_owner: true }]
      return []
    }),
    apiDelete: (...args: unknown[]) => mockApiDelete(...args),
    showToast: (...args: unknown[]) => mockShowToast(...args),
  }
})

vi.mock('../../core/confirmStore', () => ({
  showConfirm: () => mockShowConfirm(),
}))

vi.mock('../../core/checkedPeriod', async (importOriginal) => {
  const actual = await importOriginal<typeof CheckedPeriodModule>()
  return {
    ...actual,
    listWaiting: vi.fn(async () => ({ items: [] })),
  }
})

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('localCurrency', 'EUR')
  localStorage.setItem('currentProfileId', '1')
  __resetDataVersionsForTest()
  mockShowToast.mockReset()
  mockApiDelete.mockReset()
  mockShowConfirm.mockResolvedValue(true)
  setProfiles([{ id: 1, name: 'Sam Sample', is_owner: true }] as never)
  setCurrentProfile({ id: 1, name: 'Sam Sample', is_owner: true } as never)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  setPage('accounts')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setProfiles([])
  setCurrentProfile(null)
  vi.unstubAllGlobals()
  localStorage.clear()
})

const REFUSAL_REASON =
  'This account has transactions. Move them to another account or delete them first.'

/** Open the account's drawer and press Delete in its menu. */
async function pressDelete(): Promise<void> {
  const { default: AccountsRedesign } = await import('../accountsRedesign/AccountsRedesign')
  dispose = render(() => <AccountsRedesign />, host)

  const openBtn = await vi.waitFor(() => {
    const btn = host.querySelector<HTMLButtonElement>('[data-test-id="account-name"]')
    expect(btn).not.toBeNull()
    return btn!
  })
  openBtn.click()

  // Delete is in the menu beside the cross.
  for (const id of ['account-drawer-more', 'account-delete-btn']) {
    const btn = await vi.waitFor(() => {
      const el = host.querySelector<HTMLButtonElement>(`[data-test-id="${id}"]`)
      expect(el).not.toBeNull()
      return el!
    })
    btn.click()
  }
}

/** The same, with the confirmation answered yes. */
async function deleteFromDrawer(): Promise<void> {
  await pressDelete()
  await vi.waitFor(() => {
    expect(mockShowToast).toHaveBeenCalled()
  })
}

describe('the question before an account is deleted', () => {
  it('deletes nothing when the answer is Cancel, and the sheet stays', async () => {
    mockShowConfirm.mockClear()
    mockShowConfirm.mockResolvedValue(false)
    await pressDelete()
    await vi.waitFor(() => {
      expect(mockShowConfirm).toHaveBeenCalledTimes(1)
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(mockApiDelete).not.toHaveBeenCalled()
    expect(host.querySelector('[data-test-id="account-detail-drawer"]')).not.toBeNull()
  })
})

describe('account deletion 409 refusal message', () => {
  it('AccountsRedesign.tsx shows the 409 server reason in the error toast', async () => {
    mockApiDelete.mockRejectedValueOnce(new ApiError(409, REFUSAL_REASON))
    await deleteFromDrawer()
    expect(mockShowToast).toHaveBeenCalledWith(REFUSAL_REASON, 'error')
    expect(mockShowConfirm).toHaveBeenCalledTimes(1)
  })

  it('AccountsRedesign.tsx falls back to its own words for non-ApiError failures', async () => {
    mockApiDelete.mockRejectedValueOnce(new Error('TypeError: boom'))
    await deleteFromDrawer()
    expect(mockShowToast).toHaveBeenCalledWith("Couldn't delete that account.", 'error')
    expect(mockShowToast).not.toHaveBeenCalledWith('TypeError: boom', 'error')
  })
})
