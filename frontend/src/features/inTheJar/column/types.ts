import type { ThemePolarity, Tone } from '../../whereItWent/model'
import type { JarLayoutModel } from '../model'

export interface CoinPose {
  layerIndex: number
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  /** Unit quaternion rotating coin local +Y to world orientation (supports tumble & spin-down). */
  qx: number
  qy: number
  qz: number
  qw: number
  oxidation: number
  /** Patina growth factor g in [0..0.85] for PBR copper -> verdigris material. */
  patina: number
  /** Baked 64-ray ambient visibility in [0.08..1.0] for Lagarde specular occlusion. */
  vis: number
  isYear: boolean
  alloyTone: Tone
  seed: number
  scale: number
  dim: number
}

export interface NotePose {
  layerIndex: number
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  roll: number
  bend: number
  vis: number
  seed: number
  scale: number
  dim: number
}

export interface DiscPose {
  layerIndex: number
  label: string
  y: number
  alpha: number
  dim: number
}

export interface ColumnFrame {
  theme: ThemePolarity
  columnHeight: number
  coins: CoinPose[]
  notes: NotePose[]
  discs: DiscPose[]
  goalRingY: number | null
  goalRingAlpha: number
  /** Specular sweep along glass front (0..1, null when inactive). */
  sweep: number | null
  /** Scale object stays stationary on the table through the entire loop (0 / 1). */
  objectDropY: number
  objectAlpha: number
  /** Per-layer amount opacity (0..1). */
  amountAlpha: number[]
  /** Per-layer landed cents in this frame (sum strictly equals `displayTotalCents`). */
  layerCents: number[]
  /** Headline total in cents (strictly equals sum of `layerCents`). */
  displayTotalCents: number
  /** Per-good live purchasing-power counts corresponding to `displayTotalCents`. */
  goodsCounts: number[]
  /** Goods count tick progress (0..1, derived from `displayTotalCents / totalCents`). */
  countProgress: number
  /** Active layout snapshot for this frame. */
  layout: JarLayoutModel
}

export interface ColumnRenderer {
  readonly kind: 'flat' | 'webgl'
  draw(frame: ColumnFrame, pxPerUnit: number): CanvasImageSource
  waitReady?: () => Promise<void>
  dispose(): void
}
