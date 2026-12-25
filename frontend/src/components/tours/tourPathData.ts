/**
 * The path in Tours: the 16 tours in four chapters, from setting up to mastery, and the money basics each
 * goes with. Their words are in tours.messages.ts, by these ids.
 */
import type { PageName } from '../../types/models'

export type PathStageId = 'start' | 'daily' | 'grow' | 'mastery'

export type TourId =
  | 'dashboard'
  | 'accounts'
  | 'transactions'
  | 'import'
  | 'categories'
  | 'budgets'
  | 'bills'
  | 'counterparties'
  | 'goals'
  | 'loans'
  | 'portfolio'
  | 'analytics'
  | 'progress'
  | 'retirement'
  | 'calculators'
  | 'settings'

export type MoneyGuideId =
  'net-worth' | 'budgets' | 'emergency-fund' | 'loans' | 'investments' | 'seven-circles'

export interface TourPathNode {
  readonly tourId: TourId
  readonly guideId: MoneyGuideId
}

export interface TourPathStage {
  readonly id: PathStageId
  readonly direction: 'ltr' | 'rtl'
  readonly nodes: readonly TourPathNode[]
}

export interface MoneyBasicsGuide {
  readonly id: MoneyGuideId
  readonly page: PageName
}

export const TOUR_PATH_STAGES: readonly TourPathStage[] = [
  {
    id: 'start',
    direction: 'ltr',
    nodes: [
      { tourId: 'dashboard', guideId: 'net-worth' },
      { tourId: 'accounts', guideId: 'net-worth' },
      { tourId: 'transactions', guideId: 'budgets' },
      { tourId: 'import', guideId: 'net-worth' },
    ],
  },
  {
    id: 'daily',
    direction: 'rtl',
    nodes: [
      { tourId: 'categories', guideId: 'budgets' },
      { tourId: 'budgets', guideId: 'budgets' },
      { tourId: 'bills', guideId: 'emergency-fund' },
      { tourId: 'counterparties', guideId: 'budgets' },
    ],
  },
  {
    id: 'grow',
    direction: 'ltr',
    nodes: [
      { tourId: 'goals', guideId: 'emergency-fund' },
      { tourId: 'loans', guideId: 'loans' },
      { tourId: 'portfolio', guideId: 'investments' },
      { tourId: 'analytics', guideId: 'net-worth' },
    ],
  },
  {
    id: 'mastery',
    direction: 'rtl',
    nodes: [
      { tourId: 'progress', guideId: 'seven-circles' },
      { tourId: 'retirement', guideId: 'investments' },
      { tourId: 'calculators', guideId: 'emergency-fund' },
      { tourId: 'settings', guideId: 'seven-circles' },
    ],
  },
]

export const MONEY_BASICS_GUIDES: readonly MoneyBasicsGuide[] = [
  { id: 'net-worth', page: 'accounts' },
  { id: 'budgets', page: 'budgets' },
  { id: 'emergency-fund', page: 'emergency' },
  { id: 'loans', page: 'loans' },
  { id: 'investments', page: 'portfolio' },
  { id: 'seven-circles', page: 'progress' },
]

const GUIDE_BY_ID: Readonly<Record<MoneyGuideId, MoneyBasicsGuide>> = Object.fromEntries(
  MONEY_BASICS_GUIDES.map((g) => [g.id, g])
) as Record<MoneyGuideId, MoneyBasicsGuide>

const NODE_BY_TOUR_ID = Object.fromEntries(
  TOUR_PATH_STAGES.flatMap((stage) => stage.nodes.map((node) => [node.tourId, node]))
) as Record<TourId, TourPathNode>

export function orderedPathTourIds(): TourId[] {
  return TOUR_PATH_STAGES.flatMap((stage) => stage.nodes.map((node) => node.tourId))
}

/** The guide to the money behind a tour. */
export function guideOfTour(tourId: TourId): MoneyGuideId {
  return NODE_BY_TOUR_ID[tourId].guideId
}

export function moneyGuideById(id: MoneyGuideId): MoneyBasicsGuide {
  return GUIDE_BY_ID[id]
}

export function nextRecommendedTourId(completed: Record<string, boolean>): TourId {
  return orderedPathTourIds().find((id) => !completed[id]) ?? 'dashboard'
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
      // Under the ring on the right, whose chapter's name stands beside the turn; clear of it on the left.
      const edgeX = turnRight ? from.x + 2 : from.x - 42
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
