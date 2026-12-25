/**
 * An account's drawer and its transactions: "No transactions recorded on this account yet." only
 * once a read says so. It stood there while the list was out, and for good after one that failed.
 * Invented names and amounts only.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { confirmRequests, resolveConfirm } from '../../../core/confirmStore'
import AccountDetailDrawer from '../AccountDetailDrawer'
import type * as ApiModule from '../../../core/api'
import type { AccountTransaction, RedesignedAccount } from '../AccountDetailDrawer'

const mockGet = vi.hoisted(() => vi.fn())

vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiModule>()),
  apiGet: (...args: unknown[]) => mockGet(...args) as Promise<unknown>,
}))

const ACCOUNT: RedesignedAccount = {
  id: 7,
  profile_id: 1,
  name: 'Everyday',
  type: 'giro',
  balance: 800,
  currency: 'EUR',
}

const row = (id: number): AccountTransaction => ({
  id,
  account_id: 7,
  type: 'expense',
  description: `Market ${id}`,
  amount: 10,
  date: '2026-03-02',
})

let host: HTMLDivElement
let dispose: (() => void) | undefined
let answers: Array<{ resolve: (rows: AccountTransaction[]) => void; reject: (err: Error) => void }>

beforeEach(() => {
  localStorage.setItem('currentProfileId', '1')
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
  answers = []
  mockGet.mockReset()
  mockGet.mockImplementation((url: string) =>
    url.startsWith('/api/transactions')
      ? new Promise((resolve, reject) => {
          answers.push({ resolve, reject })
        })
      : Promise.resolve([])
  )
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
})

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const flush = () => new Promise((done) => setTimeout(done, 0))

function open() {
  dispose = render(
    () => (
      <AccountDetailDrawer
        account={ACCOUNT}
        preloadedTransactions={[]}
        waiting={null}
        onClose={() => {}}
        onEdit={() => {}}
        onDelete={() => Promise.resolve()}
        onOpenBalanceCheck={() => {}}
        onWaitingActed={() => {}}
      />
    ),
    host
  )
}

it('says what stands in the way of deleting the account, and what stays deleted', () => {
  open()
  byTestId('account-drawer-more')!.click()
  byTestId('account-delete-btn')!.click()
  expect(confirmRequests()).toMatchObject([
    {
      title: 'Delete this account?',
      message:
        'Only an account with no transactions can be deleted, so move or delete its transactions first. Imported rows you deleted from it stay skipped on the next import; Import again on the Import page lets them back in.',
    },
  ])
  resolveConfirm(confirmRequests()[0].id, false)
})

describe("an account's transactions in its drawer", () => {
  it('are loading until the read answers, and then there are none', async () => {
    open()
    expect(byTestId('drawer-transactions-loading')).not.toBeNull()
    expect(byTestId('drawer-no-transactions')).toBeNull()

    answers[0]!.resolve([])
    await flush()
    expect(byTestId('drawer-transactions-loading')).toBeNull()
    expect(byTestId('drawer-no-transactions')).not.toBeNull()
  })

  it("say so when they didn't load, and Try again brings them", async () => {
    open()
    answers[0]!.reject(new Error('network down'))
    await flush()
    expect(byTestId('drawer-transactions-failed')!.textContent).toContain(
      "This account's transactions didn't load."
    )
    expect(byTestId('drawer-no-transactions')).toBeNull()

    byTestId('drawer-transactions-retry')!.click()
    await flush()
    expect(answers).toHaveLength(2)
    answers[1]!.resolve([row(1), row(2)])
    await flush()
    expect(byTestId('drawer-transactions-failed')).toBeNull()
    expect(byTestId('activity-list')!.textContent).toContain('Market 1')
  })
})
