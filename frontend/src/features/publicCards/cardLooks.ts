/**
 * Surface, ink and lamp palette shared by In the Jar and Where It Went across all four app looks.
 * Every token matches `styles/themes/{dark,dusk,patina,light}.css` (verified by cardLooks.test.ts).
 */
import { isThemeId } from '../../core/themes'
import type { ThemeId } from '../../core/themes'

export interface CardLook {
  readonly id: ThemeId
  readonly light: boolean
  /** --card-bg */
  readonly card: string
  /** --ground-base */
  readonly ground: string
  /** --text */
  readonly text: string
  /** --text-secondary */
  readonly secondary: string
  /** --border */
  readonly rule: string
  /** --kept-text */
  readonly keptText: string
  /** --danger-text */
  readonly short: string
  /** --accent-warm */
  readonly warm: string
  /** --line-to in dark/dusk, --card-edge-lit in light, dedicated tint in patina */
  readonly lamp: string
  readonly lampAt: readonly [number, number]
  readonly lampAlphas: readonly [number, number, number]
  readonly groundFade: number
  /** Contact shadow ink (no CSS token). */
  readonly shade: string
}

export const CARD_LOOKS: Readonly<Record<ThemeId, CardLook>> = {
  dark: {
    id: 'dark',
    light: false,
    card: '#132658',
    ground: '#050816',
    text: '#edf3ff',
    secondary: '#afc1e6',
    rule: '#2e4478',
    keptText: '#93c4ff',
    short: '#ffaeb0',
    warm: '#f6b162',
    lamp: '#d4e5ff',
    lampAt: [1.02, -0.04],
    lampAlphas: [0.16, 0.05, 0],
    groundFade: 0.5,
    shade: '#01030b',
  },
  dusk: {
    id: 'dusk',
    light: false,
    card: '#2c2b54',
    ground: '#0b0d2c',
    text: '#fbf1ea',
    secondary: '#c4bcd8',
    rule: '#474771',
    keptText: '#dcd0fb',
    short: '#ffa9b4',
    warm: '#feb378',
    lamp: '#ffcaa2',
    lampAt: [1.02, 1.04],
    lampAlphas: [0.16, 0.05, 0],
    groundFade: 0.5,
    shade: '#05061a',
  },
  patina: {
    id: 'patina',
    light: false,
    card: '#2a2119',
    ground: '#0e0b09',
    text: '#f2efe8',
    secondary: '#c0baae',
    rule: '#453c32',
    keptText: '#8ecbb3',
    short: '#e58f7b',
    warm: '#d08a5b',
    lamp: '#f6d9bf',
    lampAt: [1.02, -0.04],
    lampAlphas: [0.16, 0.05, 0],
    groundFade: 0.5,
    shade: '#050403',
  },
  light: {
    id: 'light',
    light: true,
    card: '#faf6ee',
    ground: '#ebe3d5',
    text: '#231a13',
    secondary: '#645343',
    rule: '#e5d7c5',
    keptText: '#1f6a54',
    short: '#a23a28',
    warm: '#b0683a',
    lamp: '#fffaf0',
    lampAt: [1.02, -0.04],
    lampAlphas: [0.9, 0.35, 0],
    groundFade: 0.55,
    shade: '#5b4a35',
  },
}

/** Read the active look from `<html data-theme>`, falling back to `dark`. */
export function readDocumentLook(): ThemeId {
  if (typeof document === 'undefined') return 'dark'
  const attr = document.documentElement.getAttribute('data-theme')
  return isThemeId(attr) ? attr : 'dark'
}
