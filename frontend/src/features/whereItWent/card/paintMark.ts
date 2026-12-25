import { paintLogoMark } from '../../publicCards/paintSurface'
import type { ThemeId } from '../../../core/themes'

/**
 * Draw the Token Circles mark (blue rings/core + look's warm satellite dot) onto a 2D canvas.
 */
export function paintBrandMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  theme: ThemeId
): void {
  paintLogoMark(ctx, cx, cy, size, theme)
}
