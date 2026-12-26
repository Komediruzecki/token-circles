/** The Portfolio page (PortfolioRedesign.tsx). A holding's own sheet and the four classes: holding.messages.ts. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  // A tablist's name, for a screen reader.
  filter: 'Filter holdings by asset class',
  // {time} is when the prices were asked for: "12:05".
  quotes: 'Quotes {time}',
  refresh: 'Refresh prices',
  refreshing: 'Refreshing...',
  add: 'Add holding',

  notLoaded: "Couldn't load your portfolio. Try again.",
  retry: 'Retry',
  updated: plural({ one: 'Updated {n} price', other: 'Updated {n} prices' }),
  noPrices: 'No live prices available right now',
  notRefreshed: "Couldn't refresh the prices. Try again.",
  deleted: 'Holding deleted',
  gone: 'That holding was already deleted.',
  notDeleted: "Couldn't delete the holding. Try again.",

  none: 'No holdings yet',
  noneHelp:
    'Add your first stock, ETF, bond, or commodity holding to track cost basis, live prices, and allocation.',

  // The figures on top.
  summary: 'Portfolio summary',
  value: 'Portfolio value',
  holdings: plural({ one: '{n} holding', other: '{n} holdings' }),
  classes: plural({ one: '{n} class', other: '{n} classes' }),
  costBasis: 'Cost basis',
  invested: 'Invested capital',
  totalReturn: 'Total return',
  // {percent} has its sign: "+9.84%".
  unrealized: '{percent} unrealized',
  dayChange: 'Day change',
  // How many there are, where no price is live.
  positions: plural({ one: '{n} position', other: '{n} positions' }),
  refreshFirst: 'Refresh for live quotes',
  dayPercent: '{percent} live quotes',
  live: 'Live quotes',

  // The table, and its columns.
  list: 'Holdings',
  aboutList: 'About Holdings',
  // {currency} is its code: "EUR".
  listHelp:
    'Values are live quotes converted to {currency}. Return is measured against your average cost.',
  holding: 'Holding',
  shares: 'Shares',
  averageCost: 'Avg cost',
  price: 'Price',
  marketValue: 'Value',
  return: 'Return',
  // On a phone: how many shares at which price, "1,200 sh · €110.00".
  sharesAt: '{shares} sh · {price}',

  allocation: 'Allocation',
  breakdown: 'Allocation breakdown',
  // What the bars are drawn by.
  by: select({ holding: 'Holding', class: 'Class' }),
  shareOf: 'Share of {amount} total market value.',
  allocationChart: select({
    holding: 'Portfolio allocation by holding totaling {amount}.',
    class: 'Portfolio allocation by asset class totaling {amount}.',
  }),
} as const

export type PortfolioMessages = typeof EN
export const PORTFOLIO = /* @__PURE__ */ defineCopy('i18n:portfolio', EN)
