import type { ThemePolarity, Tone } from './model'

const ROTATION: readonly (readonly Tone[])[] = [
  [1, 0, 2],
  [0, 2, 1],
  [2, 1, 0],
]

/**
 * Assign up to four azure tones so no two orthogonally adjacent groups share a tone.
 * Uses the three primary steps whenever possible and falls back to the fourth spare tone only when
 * a four-way contact requires it (planar grids are guaranteed 4-colourable).
 */
export function pickTones(touches: readonly ReadonlySet<number>[]): Tone[] {
  for (const spare of [[], [3]] as Tone[][]) {
    const tones: Tone[] = []
    const place = (i: number): boolean => {
      if (i === touches.length) return true
      const groupTouches = touches[i]!
      for (const tone of [...ROTATION[i % 3]!, ...spare]) {
        let clash = false
        for (const neighbour of groupTouches) {
          if (neighbour < i && tones[neighbour] === tone) {
            clash = true
            break
          }
        }
        if (clash) continue
        tones[i] = tone
        if (place(i + 1)) return true
      }
      return false
    }
    if (place(0)) return tones
  }
  throw new Error('unreachable: contacts in a grid are planar, so four tones suffice')
}

export interface CardPalette {
  ground: string
  ink: string
  secondary: string
  tones: readonly [string, string, string, string]
  kept: string
  keptHeadline: string
  short: string
  shortHeadline: string
  icon: string
  trayBody: string
  trayBezel: string
  wellFloor: string
  wellRim: string
  blankToken: string
  markAccent: string
}

export const CARD_PALETTES: Readonly<Record<ThemePolarity, CardPalette>> = {
  dark: {
    ground: '#0a0e1c',
    ink: '#eaf0ff',
    secondary: '#9fb0d6',
    tones: ['#3b6fe0', '#6e9bff', '#a9c3ff', '#d9e5ff'],
    kept: '#7dffb0',
    keptHeadline: '#7dffb0',
    short: '#f0a860',
    shortHeadline: '#f0a860',
    icon: '#0a0e1c',
    trayBody: '#131c39',
    trayBezel: '#5f74ad',
    wellFloor: '#0c1329',
    wellRim: '#1f2c52',
    blankToken: '#1b274b',
    markAccent: '#f0a860',
  },
  light: {
    ground: '#f7f9ff',
    ink: '#101830',
    secondary: '#5a6788',
    tones: ['#1f47a6', '#3b6fe0', '#5f8ff5', '#14307a'],
    kept: '#14985a',
    keptHeadline: '#0e7a47',
    short: '#c46a2c',
    shortHeadline: '#9c5416',
    icon: '#ffffff',
    trayBody: '#ffffff',
    trayBezel: '#c3cee9',
    wellFloor: '#edf1fb',
    wellRim: '#d5def2',
    blankToken: '#dde4f5',
    markAccent: '#d97f2e',
  },
}
