import { categoryIconDef } from '../../components/CategoryIcon'
import type { GroupKey } from './model'

export interface TokenFaceSpec {
  id: string
  fillPath?: string
  strokePath?: string
  strokeWidth?: number
  dots?: ReadonlyArray<readonly [number, number, number]>
}

/**
 * Solid 24x24 token-face silhouettes (`evenodd` fill) sized to stay crisp on a 390 px phone feed.
 * Lifestyle keeps a 3-unit stroke handle; Other draws three dots.
 */
export const GROUP_FACES: Readonly<Record<GroupKey, TokenFaceSpec>> = {
  housing: {
    id: 'housing',
    fillPath: 'M12 2.5L1.5 12H4.5V21.5H19.5V12H22.5ZM9.8 21.5V15H14.2V21.5Z',
  },
  food: {
    id: 'food',
    fillPath:
      'M4 2.5H5.6V8H6.7V2.5H8.3V8H9.4V2.5H11V9.5A3.5 3.5 0 019 12.6V21.5H6V12.6A3.5 3.5 0 014 9.5ZM14.5 12.5C14.5 7 15.8 3.4 19 2.5V21.5H16V14H14.5Z',
  },
  transport: {
    id: 'transport',
    fillPath:
      'M5.2 4.5H18.8L21.5 11V19.5H18.5V17.5H5.5V19.5H2.5V11ZM7.2 7H16.8L18.2 10.8H5.8ZM5.2 13H8V15H5.2ZM16 13H18.8V15H16Z',
  },
  bills: {
    id: 'bills',
    fillPath: 'M13.5 1.5L3.5 13.5H10.5L9.5 22.5L20.5 9.5H13Z',
  },
  health: {
    id: 'health',
    fillPath: 'M12 21.5L3.4 12.6A5.6 5.6 0 0111.3 4.7L12 5.4L12.7 4.7A5.6 5.6 0 0120.6 12.6Z',
  },
  family: {
    id: 'family',
    fillPath:
      'M9 3A4 4 0 109 11A4 4 0 009 3ZM1.5 21.5C1.5 16.4 4.6 13 9 13S16.5 16.4 16.5 21.5ZM17.5 5.5A3 3 0 1117.5 11.5A3 3 0 0117.5 5.5ZM18.5 21.5C18.5 18 17.6 15.3 16 13.4C20 12.8 22.5 16 22.5 21.5Z',
  },
  lifestyle: {
    id: 'lifestyle',
    fillPath: 'M4.5 8H19.5L21 21.5H3Z',
    strokePath: 'M8.5 8V6.5A3.5 3.5 0 0115.5 6.5V8',
    strokeWidth: 3,
  },
  loans: {
    id: 'loans',
    fillPath:
      'M3.5 4.5H20.5A2 2 0 0122.5 6.5V17.5A2 2 0 0120.5 19.5H3.5A2 2 0 011.5 17.5V6.5A2 2 0 013.5 4.5ZM1.5 8.5H22.5V11.2H1.5ZM4.5 14.5H10V16.5H4.5Z',
  },
  other: {
    id: 'other',
    dots: [
      [4.5, 12, 2.4],
      [12, 12, 2.4],
      [19.5, 12, 2.4],
    ],
  },
}

/** Resolve a token face for a built-in group or a user's own category (3-unit stroke fallback). */
export function resolveFaceSpec(key: string, label: string, icon?: string | null): TokenFaceSpec {
  if (Object.hasOwn(GROUP_FACES, key)) {
    return GROUP_FACES[key as GroupKey]
  }
  const def = categoryIconDef(label, icon)
  return {
    id: `cat:${key}`,
    strokePath: def.path,
    strokeWidth: 2.8,
  }
}

/** Paint a `TokenFaceSpec` centred inside `(cx, cy)` scaled to `box` canvas pixels. */
export function drawTokenFace(
  ctx: CanvasRenderingContext2D,
  spec: TokenFaceSpec,
  cx: number,
  cy: number,
  box: number,
  color: string
): void {
  const scale = box / 24
  ctx.save()
  ctx.translate(cx - box / 2, cy - box / 2)
  ctx.scale(scale, scale)
  ctx.fillStyle = color
  ctx.strokeStyle = color
  if (spec.fillPath) {
    const path = new Path2D(spec.fillPath)
    ctx.fill(path, 'evenodd')
  }
  if (spec.strokePath) {
    const path = new Path2D(spec.strokePath)
    ctx.lineWidth = spec.strokeWidth ?? 3
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke(path)
  }
  if (spec.dots) {
    for (const [x, y, r] of spec.dots) {
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}
