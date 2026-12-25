import type { ThemeId } from '../../../core/themes'
import type { JarLayoutModel } from '../model'
import type { JarPlan } from './plan'
import type { JarPose } from './pour'

export interface PourBurst {
  layerIndex: number
  startMs: number
  isLarge: boolean
}

export interface ColumnFrame {
  look: ThemeId
  plan: JarPlan
  pose: JarPose
  layout: JarLayoutModel
}

export interface ColumnRenderer {
  readonly kind: 'flat' | 'webgl'
  draw(frame: ColumnFrame, pxPerUnit: number): CanvasImageSource
  setLook(look: ThemeId): void
  waitReady?: () => Promise<void>
  dispose(): void
}
