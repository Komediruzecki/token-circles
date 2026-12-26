import { CARD_SHAPES } from '../../whereItWent/card/shape'
import { LANDSCAPE_STAGE, PORTRAIT_STAGE } from '../column/geometry'
import { paintJarLandscape } from './paintLandscape'
import { paintJarPortrait } from './paintPortrait'
import type { CardShape } from '../../whereItWent/card/shape'
import type { ColumnFrame, ColumnRenderer } from '../column/types'
import type { JarInput } from '../model'

export interface JarShapeSpec {
  w: number
  h: number
  columnHeight: number
  pngScale: number
  gifScale: number
  gifFallbackScale: number
  videoScale: number
  paint: (
    ctx: CanvasRenderingContext2D,
    input: JarInput,
    frame: ColumnFrame,
    renderer: ColumnRenderer,
    scale: number,
    opts?: {
      isExample?: boolean
      eurRegion?: 'EUR' | 'EUR_DE' | 'EUR_HR'
      goodImage?: HTMLCanvasElement | null
      paintSurface?: boolean
      rendererScale?: number
    }
  ) => void
}

export const JAR_SHAPES: Readonly<Record<CardShape, JarShapeSpec>> = {
  landscape: {
    w: LANDSCAPE_STAGE.w,
    h: LANDSCAPE_STAGE.h,
    columnHeight: LANDSCAPE_STAGE.columnHeight,
    pngScale: CARD_SHAPES.landscape.pngScale,
    gifScale: CARD_SHAPES.landscape.gifScale,
    gifFallbackScale: CARD_SHAPES.landscape.gifFallbackScale,
    videoScale: CARD_SHAPES.landscape.videoScale,
    paint: paintJarLandscape,
  },
  portrait: {
    w: PORTRAIT_STAGE.w,
    h: PORTRAIT_STAGE.h,
    columnHeight: PORTRAIT_STAGE.columnHeight,
    pngScale: CARD_SHAPES.portrait.pngScale,
    gifScale: CARD_SHAPES.portrait.gifScale,
    gifFallbackScale: CARD_SHAPES.portrait.gifFallbackScale,
    videoScale: CARD_SHAPES.portrait.videoScale,
    paint: paintJarPortrait,
  },
}
