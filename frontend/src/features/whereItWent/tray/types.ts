import type { ThemeId } from '../../../core/themes'
import type { Axis } from '../card/geometry'
import type { TokenFaceSpec } from '../faces'
import type { CardLayoutModel, Tone } from '../model'
import type { StillStandingPose } from '../run/timeline'

/** Visual state of one side of a token (retained for legacy helper compatibility). */
export interface TokenSide {
  kind: 'blank' | 'spent' | 'kept' | 'short'
  faceIndex: number
  tone: Tone
}

/** Legacy slot pose placeholder kept in TrayFrame for type stability. */
export interface TokenPose {
  col: number
  row: number
  visible: boolean
  front: TokenSide
  back: TokenSide
  turn: number
  dir: 1 | -1
  pop: number
}

/** Complete snapshot passed to Still Standing renderers (`webglRun` / `flatRun`) and card painters. */
export interface TrayFrame {
  tokens: readonly TokenPose[]
  /** Per-row opacity (0..1) during cascade loop. */
  rowAlpha: readonly number[]
  /** Right headline/claim opacity (0..1). */
  claimAlpha: number
  /** Headline/subline/footer crossfade opacity (0..1) during Month <-> Year switches. */
  textAlpha?: number
  /** Per-slot dim amount (0..1, up to 110 entries) for phone group highlighting. */
  dim?: readonly number[]
  /** True when either primary or secondary loop layout overflows past 100 coins. */
  rail?: boolean
  /** Max two-column key row count across primary/secondary loop layouts so portrait scale stays locked. */
  keyRows?: number
  /** Active model for text/headlines (for Month <-> Year switch, switches at midpoint). */
  activeModel: CardLayoutModel
  /** Optional crossfade blend between primary and secondary models (0 = primary, 1 = secondary). */
  modelBlend: number
  /** Secondary layout model during Month <-> Year loop or dual-orbit landscape mode, if any. */
  secondaryModel: CardLayoutModel | null
  /** Full 3D Still Standing ring state for `webglRun` and `flatRun`. */
  run?: StillStandingPose
}

export interface TrayRenderer {
  readonly kind: 'flat' | 'webgl'
  setTheme(theme: ThemeId): void
  setFaces(faces: readonly TokenFaceSpec[]): void
  draw(frame: TrayFrame, pxPerUnit: number, axis?: Axis): CanvasImageSource
  waitReady?: () => Promise<void>
  dispose(): void
}
