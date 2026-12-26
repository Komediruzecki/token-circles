import { paintMintChip } from '../../publicCards/mint/chips'
import type { ThemeId } from '../../../core/themes'
import type { TokenFaceSpec } from '../faces'
import type { Metal } from '../tones'

/**
 * Paint one struck metallic coin chip on a 2D canvas, delegating to the shared Mint engine
 * so list chips, portrait keys, and 3D coins share one material palette.
 */
export function paintCoin(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  metal: Metal,
  theme: ThemeId,
  face?: TokenFaceSpec,
  dim = 0
): void {
  paintMintChip(ctx, cx, cy, r, metal, theme, face, dim)
}
