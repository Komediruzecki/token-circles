/** One holding's sheet (HoldingDetailDrawer.tsx), and the four classes by which the page filters (portfolioModel.ts). */
import { defineCopy, select } from '../../../../shared/i18n/copy'

const EN = {
  /** The three dots, for a screen reader. */
  more: 'More actions for {ticker}',
  close: 'Close holding details',
  /** What it is, and its part of the whole: "ETFs · 23.4% of portfolio". */
  about: '{kind} · {weight} of portfolio',
  /** The same of one that has a name beside its ticker. */
  aboutNamed: '{ticker} · {kind} · {weight} of portfolio',
  // The four classes of portfolioModel.ts.
  kind: select({
    ETFs: 'ETFs',
    Equities: 'Equities',
    'Bonds & gold': 'Bonds & gold',
    Crypto: 'Crypto',
  }),
  /** The filter that leaves none of them out. */
  allKinds: 'All',

  // Its figures.
  marketValue: 'Market value',
  /** {percent} has its sign: "+12.34% unrealized". */
  unrealized: '{percent} unrealized',
  shares: 'Shares',
  livePrice: 'Live price',
  /** With no live price: what a share is counted at. */
  unitPrice: 'Unit price',
  averageCost: 'Average cost',
  costBasis: 'Cost basis',
  purchaseDate: 'Purchase date',
  notes: 'Notes',

  delete: 'Delete',
  deleteThis: 'Delete {ticker}?',
  deleteSure: 'Remove {ticker} from your portfolio? This cannot be undone.',
} as const

export type HoldingMessages = typeof EN
export const HOLDING = /* @__PURE__ */ defineCopy('i18n:holding', EN)
