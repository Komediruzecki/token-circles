import { LANDSCAPE, PORTRAIT } from './geometry'
import { paintCard } from './paintCard'
import { paintPortrait } from './paintPortrait'
import type { CardInput } from '../model'
import type { TrayFrame, TrayRenderer } from '../tray/types'

export type CardShape = 'landscape' | 'portrait'

export type CardPainter = (
  ctx: CanvasRenderingContext2D,
  input: CardInput,
  frame: TrayFrame,
  tray: TrayRenderer,
  scale: number,
  opts?: { paintSurface?: boolean }
) => void

export interface CardShapeSpec {
  w: number
  h: number
  pngScale: number
  gifScale: number
  gifFallbackScale: number
  videoScale: number
  paint: CardPainter
}

export const CARD_SHAPES: Readonly<Record<CardShape, CardShapeSpec>> = {
  landscape: {
    w: LANDSCAPE.w,
    h: LANDSCAPE.h,
    pngScale: 2, // 2400 x 1800
    gifScale: 0.8, // 960 x 720
    gifFallbackScale: 800 / LANDSCAPE.w, // 800 x 600
    videoScale: 1.2, // 1440 x 1080
    paint: paintCard,
  },
  portrait: {
    w: PORTRAIT.w,
    h: PORTRAIT.h,
    pngScale: 1, // 1080 x 1350
    gifScale: 720 / PORTRAIT.w, // 720 x 900
    gifFallbackScale: 600 / PORTRAIT.w, // 600 x 750
    videoScale: 1, // 1080 x 1350
    paint: paintPortrait,
  },
}
