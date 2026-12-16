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

describe('account deletion 409 refusal message', () => {
  it('Accounts.tsx shows the 409 server reason in the error toast instead of the generic fallback', async () => {
    mockApiDelete.mockRejectedValueOnce(new ApiError(409, REFUSAL_REASON))
    const { default: Accounts } = await import('../Accounts')
    dispose = render(() => <Accounts />, host)

    const deleteBtn = await vi.waitFor(() => {
      const btn = host.querySelector<HTMLButtonElement>(
        '[data-test-id="account-delete-btn"] button'
      )
      expect(btn).not.toBeNull()
      return btn!
    })
    deleteBtn.click()

    await vi.waitFor(() => {
      expect(mockShowToast).toHaveBeenCalled()
    })
    expect(mockShowToast).toHaveBeenCalledWith(REFUSAL_REASON, 'error')
  })

  it('Accounts.tsx falls back to the generic message for non-ApiError failures', async () => {
    mockApiDelete.mockRejectedValueOnce(new Error('TypeError: boom'))
    const { default: Accounts } = await import('../Accounts')
    dispose = render(() => <Accounts />, host)

    const deleteBtn = await vi.waitFor(() => {
      const btn = host.querySelector<HTMLButtonElement>(
        '[data-test-id="account-delete-btn"] button'
      )
      expect(btn).not.toBeNull()
      return btn!
    })
    deleteBtn.click()

    await vi.waitFor(() => {
      expect(mockShowToast).toHaveBeenCalled()
    })
    expect(mockShowToast).toHaveBeenCalledWith('Failed to delete account', 'error')
  })

  it('AccountsRedesign.tsx shows the 409 server reason in the error toast', async () => {
    mockApiDelete.mockRejectedValueOnce(new ApiError(409, REFUSAL_REASON))
    const { default: AccountsRedesign } = await import('../accountsRedesign/AccountsRedesign')
    dispose = render(() => <AccountsRedesign />, host)

    const openBtn = await vi.waitFor(() => {
      const btn = host.querySelector<HTMLButtonElement>('[data-test-id="account-name"]')
      expect(btn).not.toBeNull()
      return btn!
    })
    openBtn.click()

    const deleteBtn = await vi.waitFor(() => {
      const btn = host.querySelector<HTMLButtonElement>('[data-test-id="account-delete-btn"]')
      expect(btn).not.toBeNull()
      return btn!
    })
    deleteBtn.click()

    await vi.waitFor(() => {
      expect(mockShowToast).toHaveBeenCalled()
    })
    expect(mockShowToast).toHaveBeenCalledWith(REFUSAL_REASON, 'error')
  })
})
