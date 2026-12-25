import type { ThemeId } from '../../core/themes'
import type { DisplayMode } from '../whereItWent/model'
import type { JarPlan } from './column/plan'

export type JarDisplayMode = DisplayMode

export interface JarLayer {
  id: string
  label: string
  cents: number
}

export type BuiltinGoodId = 'bread' | 'cookies' | 'milk' | 'coffee' | 'groceries' | 'rent'
export type GoodId = BuiltinGoodId | 'custom'

export interface CustomGood {
  name: string
  unit: string
  unitPlural: string
  priceCents: number | null
}

export type JarSourceKind = 'keptByYear' | 'cash' | 'invested' | 'allSaved' | 'goal'

export interface JarGoalTarget {
  id: number
  name: string
  targetCents: number
}

export interface JarInput {
  theme: ThemeId
  display: JarDisplayMode
  currency: string
  layers: JarLayer[]
  singleMode: boolean
  singleLabel: string
  singleCents: number | null
  goods: readonly [GoodId, GoodId]
  priceOverrides: Partial<Record<BuiltinGoodId, number | null>>
  customGood: CustomGood
  showSpendingRow: boolean
  spendingPerMonthCents: number | null
  goal: JarGoalTarget | null
  deficitNote: string | null
  deficitNoteHidden: string | null
  realSource: JarSourceKind | null
}

export interface JarLayerLayout {
  id: string
  label: string
  amountCents: number
  /** Same value as `amountCents` for caller ergonomics. */
  cents: number
  share: number
  tokens: number
  bottom: number
  top: number
  midY: number
  age: number
  isYear: boolean
}

export interface JarLayoutModel {
  layers: JarLayerLayout[]
  plan: JarPlan
  totalCents: number
  isEmpty: boolean
  isYearStack: boolean
  sinceYear: number | null
  toYear: number | null
  bestLayer: JarLayerLayout | null
  columnHeight: number
  goalTargetY: number | null
  goalPct: number | null
  /** Major currency units represented by one token (null in shares or empty mode). */
  unit: number | null
  /** Cents represented by one token (null in shares or empty mode). */
  unitCents: number | null
}

export const MAX_JAR_LAYERS = 8
export const MAX_LAYER_LABEL_CHARS = 16
export const HEADSPACE_UNITS = 40
export const GLASS_DIAMETER_UNITS = 200
export const GLASS_OUTER_RADIUS = 100
export const COLUMN_PITCH_DEG = 14
export const COLUMN_PITCH_RAD = (COLUMN_PITCH_DEG * Math.PI) / 180

export function isFourDigitYear(label: string): boolean {
  return /^\d{4}$/.test(label.trim())
}
