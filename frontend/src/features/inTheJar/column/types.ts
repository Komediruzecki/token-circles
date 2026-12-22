import type { ThemePolarity, Tone } from '../../whereItWent/model'
import type { JarLayoutModel, LayerMix } from '../model'

export interface CoinPose {
  layerIndex: number
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  oxidation: number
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
  /** Core dark shadow cylinder per active layer so occluded gaps stay deep. */
  cores: Array<{
    bottom: number
    top: number
    dim: number
    oxidation: number
    isYear: boolean
    alloyTone: Tone
    mix: LayerMix
  }>
  goalRingY: number | null
  goalRingAlpha: number
  /** Vertical clear-line Y during loop reset (null when not clearing). */
  clearLineY: number | null
  /** Specular sweep along glass front (0..1, null when inactive). */
  sweep: number | null
  /** Scale object drop offset in units (0 = resting on ground) and alpha. */
  objectDropY: number
  objectAlpha: number
  /** Per-layer amount opacity (0..1). */
  amountAlpha: number[]
  /** Headline total interpolation in cents (for counting up during the loop). */
  displayTotalCents: number
  /** Goods count tick progress (0..1). */
  countProgress: number
  /** Active layout snapshot for this frame. */
  layout: JarLayoutModel
}

export interface ColumnRenderer {
  readonly kind: 'flat' | 'webgl'
  draw(frame: ColumnFrame, pxPerUnit: number): CanvasImageSource
  dispose(): void
}
