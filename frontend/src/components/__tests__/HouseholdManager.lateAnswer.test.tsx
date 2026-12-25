/**
 * A transfer whose answer comes after its form was closed, and perhaps opened anew: the answer belongs
 * to the form that sent it. And a 5xx or a 409, which don't say that nothing was saved.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WriteUnconfirmedError } from '../../core/apiError'
import { __resetDataVersionsForTest, entityVersion } from '../../core/dataVersions'
import { removeToast, toasts } from '../../core/toastStore'
import HouseholdManager from '../HouseholdManager'

const api = vi.hoisted(() => ({
  /** Answers the transfer that was sent last. */
  answer: (_status: number, _body: string) => {},
  /** Ends its wait with no answer. */
  loses: (_error: Error) => {},
  balancesRead: 0,
  currency: 'EUR',
}))
vi.mock('../../core/apiFetch', () => ({
  apiFetch: async (url: string, init?: RequestInit) => {
    if (url === '/api/transfers/cross-profile' && init?.method === 'POST') {
      return new Promise<Response>((resolve, reject) => {
        api.loses = reject
        api.answer = (status, body) => {
          resolve(new Response(body, { status }))
        }
      })
    }
    if (url === '/api/transfers/balances') {
      api.balancesRead += 1
      return Response.json({ balances: [], groups: [] })
    }
    if (url === '/api/accounts') {
      const profile = Number(new Headers(init?.headers).get('X-Profile-Id'))
      return Response.json([
        {
          id: profile * 10,
          profile_id: profile,
          name: 'Everyday',
          type: 'giro',
          balance: 100,
          currency: api.currency,
        },
      ])
    }
    return Response.json([])
  },
}))

const PROFILES = [
  { id: 1, name: 'Flat', is_owner: 1 },
  { id: 2, name: 'Studio', is_owner: 1 },
]
const REFUSED = JSON.stringify({ error: 'THE-REASON' })
const GATEWAY = '<html>Bad gateway</html>'
/** The one `send` sends, as a notice tells it from what a form opened since holds. */
const THAT = 'The transfer of €40.00 from Flat to Studio'
const COUNTS_ONCE =
  "Token Circles hasn't confirmed this. Try again without changing anything: it counts only once."
const CHECK_FIRST = `${THAT} isn't confirmed. It may still go through, so check before you make it again.`

let dispose: (() => void) | undefined
let host: HTMLElement
const at = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const amount = () => at('cross-transfer-amount') as HTMLInputElement
const error = () => at('cross-transfer-error')?.textContent || null
const notices = () => toasts().map(({ type, message }) => [type, message.replaceAll('\u00a0', ' ')])
/** Lets what was answered go through. */
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

async function open() {
  at('open-cross-transfer-btn')!.click()
  await vi.waitFor(() => {
    expect(at('cross-transfer-modal')).not.toBeNull()
  })
}

function type(value: string) {
  amount().value = value
  amount().dispatchEvent(new InputEvent('input', { bubbles: true }))
}
const close = () => {
  at('cross-transfer-modal')!
    .querySelector<HTMLElement>('button[aria-label="Close transfer dialog"]')!
    .click()
  expect(at('cross-transfer-modal')).toBeNull()
}

/** 40 sent, and its answer not here yet. */
async function send() {
  await open()
  type('40')
  at('cross-transfer-submit')!.click()
  await settle()
}

beforeEach(async () => {
  api.currency = 'EUR'
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  for (const toast of toasts()) removeToast(toast.id)
  host = document.body.appendChild(document.createElement('div'))
  dispose = render(() => <HouseholdManager profiles={PROFILES} />, host)
  await settle()
})

afterEach(() => {
  vi.useRealTimers()
  dispose?.()
  host.remove()
  localStorage.clear()
  __resetDataVersionsForTest()
})

describe('a transfer answered after its form was closed', () => {
  it('leaves a form opened since as it is when it was refused, and says why in a notice', async () => {
    await send()
    close()
    await open()
    type('25')
    api.answer(400, REFUSED)
    await settle()
    expect(error()).toBeNull()
    expect(amount().value).toBe('25')
    expect(notices()).toEqual([['error', `${THAT} wasn't recorded. THE-REASON`]])
  })

  it('leaves a form opened since open, with what was typed, when it was recorded', async () => {
    await send()
    close()
    await open()
    type('25')
    api.answer(201, '{}')
    await settle()
    expect(at('cross-transfer-modal')).not.toBeNull()
    expect(amount().value).toBe('25')
    expect(notices()).toEqual([['success', `${THAT} was recorded.`]])
  })

  // Typed anew it goes with a key of its own, so "it counts only once" would not be true of it.
  it.each([
    [
      'a 5xx of the gateway',
      () => {
        api.answer(502, GATEWAY)
      },
    ],
    // The database can lose its line after the save, and the Worker then says so in its own words.
    [
      "a 5xx in the Worker's words",
      () => {
        api.answer(503, REFUSED)
      },
    ],
    // Its key is known: an earlier send of it is still being saved, or nobody can say.
    [
      'a 409',
      () => {
        api.answer(409, REFUSED)
      },
    ],
    [
      'no answer',
      () => {
        api.loses(new WriteUnconfirmedError(undefined, true))
      },
    ],
  ])('says to check before it is made again: %s', async (_, ends) => {
    await send()
    close()
    await open()
    type('25')
    const before = api.balancesRead
    ends()
    await settle()
    expect(error()).toBeNull()
    expect(notices()).toEqual([['warning', CHECK_FIRST]])
    expect(api.balancesRead).toBe(before + 1)
  })

  it('says why in a notice when the page was left with the form open', async () => {
    await send()
    dispose?.()
    dispose = undefined
    api.answer(400, REFUSED)
    await settle()
    expect(notices()).toEqual([['error', `${THAT} wasn't recorded. THE-REASON`]])
  })

  it('says it once when no reason came with it', async () => {
    await send()
    close()
    api.answer(400, '')
    await settle()
    expect(notices()).toEqual([['error', `${THAT} wasn't recorded.`]])
  })

  it('names the amount in the currency of the account it left', async () => {
    api.currency = 'USD'
    await send()
    close()
    api.answer(201, '{}')
    await settle()
    expect(notices()).toEqual([
      ['success', 'The transfer of $40.00 from Flat to Studio was recorded.'],
    ])
  })

  it.each([
    [201, '{}'],
    [400, REFUSED],
    [502, GATEWAY],
  ])('leaves time to read which one it was: %i', async (status, body) => {
    await send()
    close()
    vi.useFakeTimers()
    api.answer(status, body)
    await vi.advanceTimersByTimeAsync(11_900)
    expect(notices()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(notices()).toEqual([])
  })

  it('says why in a notice when no form is open', async () => {
    await send()
    close()
    api.answer(400, REFUSED)
    await settle()
    expect(notices()).toEqual([['error', `${THAT} wasn't recorded. THE-REASON`]])
    await open()
    expect(error()).toBeNull()
  })
})

describe('a transfer answered while its form is open', () => {
  it('says why in the form, and nowhere else', async () => {
    await send()
    api.answer(400, REFUSED)
    await settle()
    expect(error()).toBe('THE-REASON')
    expect(notices()).toEqual([])
  })

  it('closes the form when it was recorded', async () => {
    await send()
    api.answer(201, '{}')
    await settle()
    expect(at('cross-transfer-modal')).toBeNull()
    expect(notices()).toEqual([['success', `${THAT} was recorded.`]])
  })

  it("does not say that it failed when a 5xx has no words of the Worker's, and reads the balances again", async () => {
    await send()
    const before = api.balancesRead
    api.answer(502, GATEWAY)
    await settle()
    expect(error()).toBe(COUNTS_ONCE)
    expect(api.balancesRead).toBe(before + 1)
  })

  it('says that trying again counts once when no answer came', async () => {
    await send()
    api.loses(new WriteUnconfirmedError(undefined, true))
    await settle()
    expect(error()).toBe(COUNTS_ONCE)
    expect(notices()).toEqual([])
  })

  it.each([
    [502, GATEWAY],
    [503, REFUSED],
    [409, REFUSED],
  ])('has the accounts and entries read again when it may be saved: %i', async (status, body) => {
    const versions = () => [entityVersion('accounts'), entityVersion('transactions')]
    await send()
    const [accounts, transactions] = versions()
    api.answer(status, body)
    await settle()
    expect(versions()).toEqual([accounts + 1, transactions + 1])
  })

  it('has nothing read again when it was refused', async () => {
    await send()
    const accounts = entityVersion('accounts')
    api.answer(400, REFUSED)
    await settle()
    expect(entityVersion('accounts')).toBe(accounts)
  })

  it.each([500, 409])("says it in the Worker's own words: %i", async (status) => {
    await send()
    api.answer(status, REFUSED)
    await settle()
    expect(error()).toBe('THE-REASON')
  })

  it('says that it was not recorded when no reason came with it', async () => {
    await send()
    api.answer(400, '')
    await settle()
    expect(error()).toBe("Couldn't record the transfer. Try again.")
  })
})
