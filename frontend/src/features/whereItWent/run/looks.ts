import type { ThemeId } from '../../../core/themes'

export interface RunLook {
  readonly shade: string
  readonly shadeA: number
  readonly groove: number
  readonly lip: number
  readonly pool: number
  readonly tint: number
  readonly keptF0: readonly [number, number, number]
  readonly keptPatina: number
  readonly crustA: readonly [number, number, number]
  readonly crustB: readonly [number, number, number]
  readonly inkA: string
  readonly inkB: string
  readonly shortInkA: string
  readonly shortInkB: string
}

export const RUN_LOOKS: Readonly<Record<ThemeId, RunLook>> = {
  dark: {
    shade: '#01030b',
    shadeA: 0.66,
    groove: 0.3,
    lip: 0.07,
    pool: 0.085,
    tint: 0.35,
    keptF0: [0.62, 0.74, 0.95],
    keptPatina: 0.78,
    crustA: [0.075, 0.235, 0.66],
    crustB: [0.21, 0.5, 1.0],
    inkA: '#4a8fe8',
    inkB: '#93c4ff',
    shortInkA: '#e07f80',
    shortInkB: '#ffaeb0',
  },
  dusk: {
    shade: '#05061a',
    shadeA: 0.6,
    groove: 0.28,
    lip: 0.06,
    pool: 0.075,
    tint: 0.2,
    keptF0: [0.94, 0.62, 0.5],
    keptPatina: 0.78,
    crustA: [0.27, 0.235, 0.72],
    crustB: [0.56, 0.5, 1.0],
    inkA: '#a793dd',
    inkB: '#dcd0fb',
    shortInkA: '#e07c8c',
    shortInkB: '#ffa9b4',
  },
  patina: {
    shade: '#050403',
    shadeA: 0.66,
    groove: 0.3,
    lip: 0.06,
    pool: 0.07,
    tint: 0.35,
    keptF0: [0.93, 0.45, 0.25],
    keptPatina: 0.78,
    crustA: [0.08, 0.36, 0.28],
    crustB: [0.215, 0.64, 0.5],
    inkA: '#5fa38a',
    inkB: '#8ecbb3',
    shortInkA: '#b9644f',
    shortInkB: '#e58f7b',
  },
  light: {
    shade: '#5b4a35',
    shadeA: 0.36,
    groove: 0.14,
    lip: 0.5,
    pool: 0.0,
    tint: 0.3,
    keptF0: [0.93, 0.45, 0.25],
    keptPatina: 0.8,
    crustA: [0.052, 0.245, 0.192],
    crustB: [0.145, 0.44, 0.342],
    inkA: '#1f6a54',
    inkB: '#3a8f74',
    shortInkA: '#8a2f20',
    shortInkB: '#b5483a',
  },
}
