/**
 * The dated price under each price, and the price list's links. The line follows the Monthly and
 * Annual switch as the price does, and an older worker, which sends neither, gets neither.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BillingPlans from '../BillingPlans'

const plan = (id: string, monthly: number, reference: unknown) => ({
  id,
  name: id,
  monthlyPriceUsd: monthly,
  annualPriceUsd: monthly * 10,
  reference,
  limits: { receiptsPerProfile: 0, remindersPerMonth: 0, profiles: 1, apiTokens: 0 },
  features: {},
})

let host: HTMLDivElement
let dispose: (() => void) | undefined

async function mount(answer: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json(answer)))
  )
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <BillingPlans
        currentPlan={() => 'free'}
        configured={() => true}
        availablePlans={() => ['basic']}
        busyKey={() => null}
        comped={() => false}
        currentInterval={() => null}
        onUpgrade={() => {}}
        onManage={() => {}}
      />
    ),
    host
  )
  await vi.waitFor(() => {
    expect(host.querySelector('[data-plan-card="basic"]')).not.toBeNull()
  })
}

afterEach(() => {
  dispose?.()
  host.remove()
  vi.unstubAllGlobals()
})

const line = (id: string) =>
  host.querySelector(`[data-plan-card="${id}"] [data-testid="reference-price"]`)

describe('the dated price', () => {
  it('stands under the price, by the month and by the year', async () => {
    await mount({
      plans: [
        plan('free', 0, null),
        plan('basic', 4, { date: '2026-09-10', monthly: 3, annual: 30 }),
      ],
      priceLists: [
        { path: '/api/price-list.csv', publishedAt: '2027-02-01T06:00:00.000Z' },
        { path: '/api/price-lists/earlier.csv', publishedAt: '2026-12-26T11:00:00.000Z' },
      ],
    })
    expect(line('basic')?.textContent).toBe('Price on 10 September 2026: €3')
    expect(line('free')).toBeNull()

    const annual = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Annual')
    annual?.click()
    expect(line('basic')?.textContent).toBe('Price on 10 September 2026: €30')

    const links = [...host.querySelectorAll('[data-testid="price-list"]')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/api/price-list.csv',
      '/api/price-lists/earlier.csv',
    ])
    expect(links[0].textContent).toBe('Price list (CSV)')
    expect(links[1].textContent).toContain('2026')
  })

  it('is left out where the worker sends none, and the list stays', async () => {
    await mount({
      plans: [plan('basic', 4, null)],
      priceLists: [{ path: '/api/price-list.csv', publishedAt: '2026-12-26T11:00:00.000Z' }],
    })
    expect(line('basic')).toBeNull()
    expect(host.querySelectorAll('[data-testid="price-list"]')).toHaveLength(1)
  })

  it('is left out with an older worker', async () => {
    await mount({ plans: [plan('basic', 4, undefined)] })
    expect(line('basic')).toBeNull()
    expect(host.querySelector('[data-testid="price-list"]')).toBeNull()
  })
})
