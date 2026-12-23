import type { DisplayMode, ThemePolarity, Tone } from '../whereItWent/model'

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
  theme: ThemePolarity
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

export type LayerMix = 'notes' | 'some' | 'coins'

export interface JarLayerLayout {
  id: string
  label: string
  cents: number
  share: number
  height: number
  discBottom: number
  discTop: number
  contentBottom: number
  contentTop: number
  midY: number
  mix: LayerMix
  oxidation: number
  alloyTone: Tone
  isYear: boolean
}

export interface JarLayoutModel {
  layers: JarLayerLayout[]
  totalCents: number
  isEmpty: boolean
  isYearStack: boolean
  sinceYear: number | null
  toYear: number | null
  bestLayer: JarLayerLayout | null
  columnHeight: number
  goalTargetY: number | null
  goalPct: number | null
  fillRatio: number
}

export const MAX_JAR_LAYERS = 8
export const MAX_LAYER_LABEL_CHARS = 16
export const SOLID_BASE_UNITS = 34
export const HEADSPACE_UNITS = 20
export const DISC_HEIGHT_UNITS = 22
export const MIN_LAYER_HEIGHT_UNITS = 30
export const GLASS_DIAMETER_UNITS = 200
export const GLASS_OUTER_RADIUS = 100
export const GLASS_INNER_RADIUS = 94
export const COLUMN_PITCH_DEG = 5.5
export const COLUMN_PITCH_RAD = (COLUMN_PITCH_DEG * Math.PI) / 180

export function isFourDigitYear(label: string): boolean {
  return /^\d{4}$/.test(label.trim())
}
