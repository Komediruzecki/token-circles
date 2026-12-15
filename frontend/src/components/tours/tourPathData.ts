/**
 * Guided Path and Money Basics registry for TourSelectionModal.
 *
 * Keeps the 16 spotlight tours ordered along four progression chapters from initial setup to
 * mastery, and defines the Money Basics visual guide cards so future interactive tutorials can
 * wire into this single metadata layer.
 */
import type { PageName } from '../../types/models'

export type PathStageId = 'start' | 'daily' | 'grow' | 'mastery'

export type MoneyGuideId =
  'net-worth' | 'budgets' | 'emergency-fund' | 'loans' | 'investments' | 'seven-circles'

export interface TourPathNode {
  readonly tourId: string
  readonly summary: string
  readonly guideId: MoneyGuideId
}

export interface TourPathStage {
  readonly id: PathStageId
  readonly label: string
  readonly direction: 'ltr' | 'rtl'
  readonly nodes: readonly TourPathNode[]
}

export interface MoneyBasicsGuide {
  readonly id: MoneyGuideId
  readonly title: string
  readonly summary: string
  readonly readTime: string
  readonly page: PageName
  readonly actionLabel: string
  readonly linkedTourId: string
}

export const TOUR_PATH_STAGES: readonly TourPathStage[] = [
  {
    id: 'start',
    label: 'Start here',
    direction: 'ltr',
    nodes: [
      {
        tourId: 'dashboard',
        summary: 'Review net worth, cash flow, and period totals at a glance.',
        guideId: 'net-worth',
      },
      {
        tourId: 'accounts',
        summary: 'Map bank, savings, investment, cash, and credit accounts.',
        guideId: 'net-worth',
      },
      {
        tourId: 'transactions',
        summary: 'Search, filter, categorize, and edit your daily entries.',
        guideId: 'budgets',
      },
      {
        tourId: 'import',
        summary: 'Bring in Google Sheets, CSV, or bank statements cleanly.',
        guideId: 'net-worth',
      },
    ],
  },
  {
    id: 'daily',
    label: 'Daily control',
    direction: 'rtl',
    nodes: [
      {
        tourId: 'categories',
        summary: 'Organize income and expense categories with icons and rules.',
        guideId: 'budgets',
      },
      {
        tourId: 'budgets',
        summary: 'Assign monthly category targets and watch spending against plan.',
        guideId: 'budgets',
      },
      {
        tourId: 'bills',
        summary: 'Track recurring bills, subscriptions, and upcoming due dates.',
        guideId: 'emergency-fund',
      },
      {
        tourId: 'counterparties',
        summary: 'See who you pay most and who owes whom across entries.',
        guideId: 'budgets',
      },
    ],
  },
  {
    id: 'grow',
    label: 'Build & grow',
    direction: 'ltr',
    nodes: [
      {
        tourId: 'goals',
        summary: 'Set savings targets with deadlines and track funding progress.',
        guideId: 'emergency-fund',
      },
      {
        tourId: 'loans',
        summary: 'Track remaining principal, payoff dates, and What-if scenarios.',
        guideId: 'loans',
      },
      {
        tourId: 'portfolio',
        summary: 'Monitor stocks, ETFs, cost basis, and live market prices.',
        guideId: 'investments',
      },
      {
        tourId: 'analytics',
        summary: 'Explore monthly trends, daily spending heatmaps, and cash flow.',
        guideId: 'net-worth',
      },
    ],
  },
  {
    id: 'mastery',
    label: 'Mastery',
    direction: 'rtl',
    nodes: [
      {
        tourId: 'progress',
        summary: 'Track your seven circles, monthly streak, and yearly prints.',
        guideId: 'seven-circles',
      },
      {
        tourId: 'retirement',
        summary: 'Project long-term net worth, inflation, and withdrawal runway.',
        guideId: 'investments',
      },
      {
        tourId: 'calculators',
        summary: 'Model compound interest, emergency cushion, rent vs buy, and housing.',
        guideId: 'emergency-fund',
      },
      {
        tourId: 'settings',
        summary: 'Configure theme, base currency, exports, API tokens, and billing.',
        guideId: 'seven-circles',
      },
    ],
  },
]

export const MONEY_BASICS_GUIDES: readonly MoneyBasicsGuide[] = [
  {
    id: 'net-worth',
    title: 'Net Worth Explained',
    summary: 'What you own minus what you owe, and why tracking it monthly matters.',
    readTime: '2 min guide',
    page: 'accounts',
    actionLabel: 'Open Accounts',
    linkedTourId: 'accounts',
  },
  {
    id: 'budgets',
    title: 'Zero-Based Budgets',
    summary: 'Give every unit a job before the month starts and catch overspending early.',
    readTime: '3 min guide',
    page: 'budgets',
    actionLabel: 'Open Budgets',
    linkedTourId: 'budgets',
  },
  {
    id: 'emergency-fund',
    title: 'Emergency Fund Cushion',
    summary: 'How many months of essential expenses keep unexpected bills from turning into debt.',
    readTime: '2 min guide',
    page: 'emergency',
    actionLabel: 'Open Calculator',
    linkedTourId: 'calculators',
  },
  {
    id: 'loans',
    title: 'Loans & Amortization',
    summary: 'How interest front-loads early payments and how small extra payments cut years off.',
    readTime: '3 min guide',
    page: 'loans',
    actionLabel: 'Open Loans',
    linkedTourId: 'loans',
  },
  {
    id: 'investments',
    title: 'Investment Types',
    summary:
      'Stocks and ETFs, real estate, gold and metals, cash, and how diversification balances risk.',
    readTime: '4 min guide',
    page: 'portfolio',
    actionLabel: 'Open Portfolio',
    linkedTourId: 'portfolio',
  },
  {
    id: 'seven-circles',
    title: 'The Seven Circles',
    summary: 'From Clear picture to Work optional: how your own entries measure progress.',
    readTime: '3 min guide',
    page: 'progress',
    actionLabel: 'Open Progress',
    linkedTourId: 'progress',
  },
]

const GUIDE_BY_ID: Readonly<Record<MoneyGuideId, MoneyBasicsGuide>> = Object.fromEntries(
  MONEY_BASICS_GUIDES.map((g) => [g.id, g])
) as Record<MoneyGuideId, MoneyBasicsGuide>

const NODE_BY_TOUR_ID: Readonly<Record<string, TourPathNode>> = Object.fromEntries(
  TOUR_PATH_STAGES.flatMap((stage) => stage.nodes.map((node) => [node.tourId, node]))
)

export function orderedPathTourIds(): string[] {
  return TOUR_PATH_STAGES.flatMap((stage) => stage.nodes.map((node) => node.tourId))
}

export function tourNodeMeta(tourId: string): TourPathNode | undefined {
  return NODE_BY_TOUR_ID[tourId]
}

export function moneyGuideById(id: MoneyGuideId): MoneyBasicsGuide {
  return GUIDE_BY_ID[id]
}

export function nextRecommendedTourId(completed: Record<string, boolean>): string {
  const ordered = orderedPathTourIds()
  return ordered.find((id) => !completed[id]) ?? ordered[0] ?? 'dashboard'
}

/**
 * Coordinates in the desktop 800x448 serpentine viewBox.
 * Every row shares the same 4 node columns (x = 196, 348, 500, 652) flanked by the
 * Start beacon (56, 44) and the App Master crest (56, 368).
 */
export interface SnakePoint {
  readonly x: number
  readonly y: number
}

export const SNAKE_VIEWBOX = { width: 800, height: 448 } as const
export const START_BEACON: SnakePoint = { x: 56, y: 44 }
export const MASTER_CREST: SnakePoint = { x: 56, y: 368 }

const ROW_Y = [44, 152, 260, 368] as const
const COL_LTR = [196, 348, 500, 652] as const
const COL_RTL = [652, 500, 348, 196] as const

export function snakeNodePoint(stageIndex: number, nodeIndex: number): SnakePoint {
  const y = ROW_Y[stageIndex] ?? ROW_Y[0]
  const cols = stageIndex % 2 === 0 ? COL_LTR : COL_RTL
  const x = cols[nodeIndex] ?? cols[0]
  return { x, y }
}

export interface SnakeSegment {
  readonly key: string
  readonly d: string
  /** Index of the tour node (0..15) whose completion illuminates this segment, or -1 for start. */
  readonly afterIndex: number
}

/** Build the 17 continuous path segments from Start beacon -> 16 tours -> App Master crest. */
export function buildSnakeSegments(): SnakeSegment[] {
  const pts: SnakePoint[] = []
  for (let s = 0; s < TOUR_PATH_STAGES.length; s++) {
    for (let n = 0; n < TOUR_PATH_STAGES[s]!.nodes.length; n++) {
      pts.push(snakeNodePoint(s, n))
    }
  }

  const segments: SnakeSegment[] = []
  // Start beacon -> Dashboard (index 0)
  segments.push({
    key: 'start-0',
    d: `M ${START_BEACON.x} ${START_BEACON.y} L ${pts[0]!.x} ${pts[0]!.y}`,
    afterIndex: -1,
  })

  for (let i = 0; i < pts.length - 1; i++) {
    const from = pts[i]!
    const to = pts[i + 1]!
    if (from.y === to.y) {
      segments.push({
        key: `${i}-${i + 1}`,
        d: `M ${from.x} ${from.y} L ${to.x} ${to.y}`,
        afterIndex: i,
      })
    } else {
      const r = (to.y - from.y) / 2
      const turnRight = from.x > 400
      const sweep = turnRight ? 1 : 0
      const edgeX = turnRight ? from.x + 14 : from.x - 42
      segments.push({
        key: `${i}-${i + 1}`,
        d: `M ${from.x} ${from.y} L ${edgeX} ${from.y} A ${r} ${r} 0 0 ${sweep} ${edgeX} ${to.y} L ${to.x} ${to.y}`,
        afterIndex: i,
      })
    }
  }

  // Settings (index 15) -> App Master crest
  const last = pts[pts.length - 1]!
  segments.push({
    key: '15-master',
    d: `M ${last.x} ${last.y} L ${MASTER_CREST.x} ${MASTER_CREST.y}`,
    afterIndex: pts.length - 1,
  })

  return segments
}
