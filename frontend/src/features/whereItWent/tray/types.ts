import type { Axis } from '../card/geometry'
import type { TokenFaceSpec } from '../faces'
import type { CardLayoutModel, ThemePolarity, Tone } from '../model'

/** Visual state of one side of a token. */
export interface TokenSide {
  kind: 'blank' | 'spent' | 'kept' | 'short'
  /** Index into the active face list, or -1 for non-start / blank / kept coins. */
  faceIndex: number
  tone: Tone
}

/** One animated token slot (0..99 in tray snake order, 100..109 in cuprite overflow slots). */
export interface TokenPose {
  col: number
  row: number
  visible: boolean
  front: TokenSide
  back: TokenSide
  /** 0 = front facing viewer, 1 = back facing viewer (180 deg turn). */
  turn: number
  /** +1 flips left-to-right, -1 flips right-to-left (matches snake direction). */
  dir: 1 | -1
  /** Scale/opacity multiplier for cuprite overflow arrival (0..1). */
  pop: number
}

/** Complete snapshot passed to either flatTray or webglTray and card painters. */
export interface TrayFrame {
  tokens: readonly TokenPose[]
  /** Per-row opacity (0..1) during deal loop stagger. */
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
  /** Secondary layout model during Month <-> Year loop, if any. */
  secondaryModel: CardLayoutModel | null
}

export interface TrayRenderer {
  readonly kind: 'flat' | 'webgl'
  setTheme(theme: ThemePolarity): void
  setFaces(faces: readonly TokenFaceSpec[]): void
  draw(frame: TrayFrame, pxPerUnit: number, axis?: Axis): CanvasImageSource
  dispose(): void
}
