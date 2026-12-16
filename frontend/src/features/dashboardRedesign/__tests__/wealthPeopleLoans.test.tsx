/**
 * The line under the net worth chart about money open with people. Loans to and from people stay
 * out of the net worth total on purpose, so the line says "Not counted in net worth" in words,
 * leaves out a side that is zero, joins currencies with " · ", and links to Who owes whom.
 * Invented amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as PortfolioHoldingsModule from '../../../core/portfolioHoldings'
import type * as Models from '../../../types/models'

vi.mock('../../../core/portfolioHoldings', async (importOriginal) => {
  const actual = await importOriginal<typeof PortfolioHoldingsModule>()
  return { ...actual, householdHoldings: () => Promise.resolve([]) }
})

import { api } from '../../../core/api'
import { setPage } from '../../../core/appStore'
import WealthView from '../WealthView'

let dispose: (() => void) | undefined

function mountWith(peopleLoans: Models.DashboardMetrics['peopleLoans']): HTMLDivElement {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(
    () => (
      <WealthView
        periodLabel="May 2026"
        netWorth={12000}
        peopleLoans={peopleLoans}
        monthlyData={{
          labels: ['Apr', 'May'],
          monthlyLabels: ['Apr', 'May'],
          income: [3000, 3000],
          expenses: [2000, 2000],
          netWorth: [11000, 12000],
        }}
        loadingCharts={false}
        chartsError={null}
        onRetryCharts={() => undefined}
        onTraceNetWorth={() => undefined}
        guidance={null}
        profile={null}
      />
    ),
    host
  )
  return host
}

function line(host: HTMLElement): HTMLElement | null {
  return host.querySelector<HTMLElement>('[data-test-id="wealth-people-loans"]')
}

beforeEach(() => {
  localStorage.clear()
  setPage('dashboard')
  vi.spyOn(api, 'getAccounts').mockResolvedValue([])
  document.body.innerHTML = ''
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('WealthView: money open with people', () => {
  it('says in words that both sides are not counted, and links to Who owes whom', () => {
    const host = mountWith({
      owedToYou: 265,
      youOwe: 62.5,
      net: 202.5,
      byCurrency: [{ currency: 'EUR', owedToYou: 265, youOwe: 62.5, net: 202.5 }],
    })
    const el = line(host)!
    expect(el.textContent).toBe(
      'Not counted in net worth: €265.00 owed to you, €62.50 you owe. Who owes whom'
    )
    const link = el.querySelector('a')!
    expect(link.getAttribute('href')).toBe('#people')
    expect(link.textContent).toBe('Who owes whom')
    // Neutral: no gain or loss colour on either side.
    expect(el.querySelector('[class*="delta"]')).toBeNull()
  })

  it('leaves out a side that is zero', () => {
    const owedOnly = mountWith({
      owedToYou: 265,
      youOwe: 0,
      net: 265,
      byCurrency: [{ currency: 'EUR', owedToYou: 265, youOwe: 0, net: 265 }],
    })
    expect(line(owedOnly)!.textContent).toBe(
      'Not counted in net worth: €265.00 owed to you. Who owes whom'
    )
    dispose?.()
    document.body.innerHTML = ''

    const oweOnly = mountWith({
      owedToYou: 0,
      youOwe: 62.5,
      net: -62.5,
      byCurrency: [{ currency: 'EUR', owedToYou: 0, youOwe: 62.5, net: -62.5 }],
    })
    expect(line(oweOnly)!.textContent).toBe(
      'Not counted in net worth: €62.50 you owe. Who owes whom'
    )
  })

  it('joins each currency with a middle dot, each in its own currency', () => {
    const host = mountWith({
      owedToYou: 306.75,
      youOwe: 62.5,
      net: 244.25,
      byCurrency: [
        { currency: 'EUR', owedToYou: 265, youOwe: 62.5, net: 202.5 },
        { currency: 'USD', owedToYou: 41.75, youOwe: 0, net: 41.75 },
      ],
    })
    expect(line(host)!.textContent).toBe(
      'Not counted in net worth: €265.00 owed to you, €62.50 you owe · $41.75 owed to you. Who owes whom'
    )
  })

  it('is hidden when nothing is open', () => {
    expect(line(mountWith(undefined))).toBeNull()
    dispose?.()
    document.body.innerHTML = ''
    expect(
      line(
        mountWith({
          owedToYou: 0,
          youOwe: 0,
          net: 0,
          byCurrency: [{ currency: 'EUR', owedToYou: 0, youOwe: 0, net: 0 }],
        })
      )
    ).toBeNull()
  })
})
