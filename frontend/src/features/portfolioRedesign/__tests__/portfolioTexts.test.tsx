/**
 * The Portfolio page, in words: each sentence in English, and no plain word left in the test language.
 * Its figures are held by PortfolioRedesign.test.tsx, and a holding's sheet by HoldingDetailDrawer.test.tsx.
 */
import { describe, expect, it, vi } from 'vitest'
import { serverNowSays } from '../../../__tests__/fakeServer'
import {
  agree,
  draw,
  noPlainWordIsLeft,
  play,
  press,
  said,
  setTheStage,
  settle,
  stage,
  strike,
  words,
} from '../../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import PortfolioRedesign from '../PortfolioRedesign'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const NOW = new Date(2041, 2, 9, 12, 5)
const holding = (id: number, ticker: string, shares: number, over: object = {}) => ({
  ...{ id, ticker, shares, purchase_price: 100, purchase_date: '2041-01-02', profile_id: 1 },
  ...{ notes: `HOLDING-${id}`, created_at: '2041-01-02', currentPrice: 110, ...over },
})
const HOLDINGS = [
  holding(1, 'VWCE', 1200),
  holding(2, 'ZZZA', 2.5),
  holding(3, 'SGLD', 10, { currentPrice: 90 }),
  holding(4, 'BTC', 1),
]
const LIST = 'GET /api/portfolio/holdings'
const PRICES = 'POST /api/portfolio/prices'
const DELETE = 'DELETE /api/portfolio/holdings/3'

const page = (
  name: string,
  answers: Readonly<Record<string, Answer>>,
  then?: () => Promise<unknown>
): Scene => [
  name,
  {
    [LIST]: HOLDINGS,
    'GET /api/portfolio/summary': {
      ...{ totalValue: 0, totalCostBasis: 0, totalGain: 0, totalGainPercent: 0 },
    },
    ...answers,
  },
  async () => {
    const mine = { id: 1, name: 'PROFILE-A' }
    setProfiles([mine] as never)
    setCurrentProfile(mine as never)
    setPage('portfolio')
    await draw(() => <PortfolioRedesign />)
    await then?.()
    await settle()
  },
]
const refresh = () => press('refresh-prices-btn')
/** The sheet of the second row, which is SGLD: the list goes by value. Then Delete in it. */
const remove = async (then: Readonly<Record<string, Answer>> = {}) => {
  stage().querySelectorAll<HTMLElement>('[data-test-id="portfolio-row-name"]')[1]!.click()
  await settle()
  await press('holding-drawer-more')
  await press('holding-delete-btn')
  serverNowSays(then)
  await agree()
}

const SCENES: readonly Scene[] = [
  page('the holdings', {}),
  page('waiting', { [LIST]: 'waits' }),
  page('no holdings', { [LIST]: [] }),
  page('not read', { [LIST]: 'breaks' }),
  page('one holding', { [LIST]: [holding(1, 'VWCE', 10)] }),
  page('by class', {}, () => press('alloc-mode-class')),
  page('prices on their way', { [PRICES]: 'waits' }, refresh),
  page(
    'new prices',
    { [PRICES]: { VWCE: { price: 120, change: 2 }, ZZZA: { price: 90, change: -1 } } },
    refresh
  ),
  page('one new price', { [PRICES]: { VWCE: { price: 120, change: 2 } } }, refresh),
  page(
    'a first day',
    { [LIST]: [holding(1, 'VWCE', 10)], [PRICES]: { VWCE: { price: 120, change: 120 } } },
    refresh
  ),
  page('no new prices', { [PRICES]: {} }, refresh),
  page('prices that fail', { [PRICES]: 'breaks' }, refresh),
  page('a holding deleted', { [DELETE]: { ok: true } }, () => remove()),
  page('a holding that was deleted already', { [DELETE]: 404 }, () =>
    remove({ [LIST]: HOLDINGS.filter(({ id }) => id !== 3) })
  ),
  page('a holding not deleted', { [DELETE]: 'breaks' }, () => remove()),
]

setTheStage({ now: NOW })
const texts = async () => words(await said())

describe('in English', () => {
  it('the holdings', async () => {
    await play(SCENES, 'the holdings')
    expect(await texts()).toMatchSnapshot()
  })
  it.each(SCENES.slice(1).map(([name]) => name))('what is new with %s', async (name) => {
    await play(SCENES, 'the holdings')
    const before = await texts()
    strike()
    await play(SCENES, name)
    const now = new Set(await texts())
    expect([...now].filter((text) => !before.includes(text))).toMatchSnapshot()
  })
  it('each figure and each row, read as one', async () => {
    await play(SCENES, 'the holdings')
    expect(
      [
        ...stage().querySelectorAll(
          '[class*="kpiSub"], [class*="holdingMeta"], [class*="gainSub"], [class*="cardDesc"], [data-test-id="refresh-prices-btn"]'
        ),
      ].map((part) => part.textContent)
    ).toMatchSnapshot()
  })
})

noPlainWordIsLeft(SCENES, [
  ...['HOLDING-1', 'HOLDING-2', 'HOLDING-3', 'HOLDING-4'],
  ...['VWCE', 'ZZZA', 'SGLD', 'BTC', 'PROFILE-A'],
  // The currency's code, at the end of a sentence too.
  ...['EUR', 'EUR.'],
])
