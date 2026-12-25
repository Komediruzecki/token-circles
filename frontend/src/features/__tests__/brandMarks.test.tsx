/**
 * Brand marks and their colours (brandInk.ts, simpleIconPaths.ts, subscriptionBrands.tsx).
 *
 * The rule for what a theme draws a mark in is tested here on its own, then held against every
 * registered brand: a brand's inks are the rule's, and read 4.5:1 on every surface of their theme.
 * The marks Simple Icons has are its paths; a brand it lacks keeps its drawn mark or monogram, in
 * its brand colour.
 */
import { render } from 'solid-js/web'
import { describe, expect, it } from 'vitest'
import { colour, THEMED } from '../../__tests__/themeCss'
import BrandGlyph from '../BrandGlyph'
import {
  brandInk,
  contrastRatio,
  isNeutral,
  MARK_CONTRAST,
  MARK_INK,
  MARK_SURFACES,
  worstContrast,
} from '../brandInk'
import { SIMPLE_ICONS } from '../simpleIconPaths'
import { BRANDS, matchBrand } from '../subscriptionBrands'
import { CATALOG_ITEMS } from '../subscriptionCatalog'
import type { BrandTheme } from '../brandInk'
import type { SimpleIconSlug } from '../simpleIconPaths'

const THEMES: BrandTheme[] = ['dark', 'light']

/** The tokens a brand's mark is drawn on. */
const SURFACE_TOKENS = [
  '--bg-secondary',
  '--card-bg',
  '--surface-hover',
  '--dialog-bg',
  '--dialog-well',
]

/** Hue in degrees, for checking a colour kept its hue when it moved. */
function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ]
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  if (d === 0) return 0
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return (h * 60 + 360) % 360
}

describe('the brand ink rule', () => {
  it("draws a black, white or grey mark in the theme's ink", () => {
    for (const hex of ['#000000', '#181717', '#ffffff', '#525252']) {
      expect(isNeutral(hex), hex).toBe(true)
      for (const theme of THEMES) expect(brandInk(hex, theme)).toBe(MARK_INK[theme])
    }
  })

  it('keeps a brand colour that reads on every surface of the theme', () => {
    // Twitch's purple reads on every light surface; YouTube's red on every dark one.
    expect(worstContrast('#9146ff', 'light')).toBeLessThan(MARK_CONTRAST)
    expect(worstContrast('#5822b4', 'light')).toBeGreaterThanOrEqual(MARK_CONTRAST)
    expect(brandInk('#5822B4', 'light')).toBe('#5822b4')
  })

  it('moves a colour that does not read in lightness, keeping its hue, until it reads', () => {
    for (const [hex, theme] of [
      ['#1ED760', 'light'], // Spotify's green on paper
      ['#362D59', 'dark'], // Sentry's ink on the night ground
      ['#FF0000', 'light'], // YouTube's red on paper
    ] as const) {
      const ink = brandInk(hex, theme)
      expect(ink, hex).not.toBe(hex.toLowerCase())
      expect(worstContrast(ink, theme), `${hex} on ${theme}`).toBeGreaterThanOrEqual(MARK_CONTRAST)
      expect(Math.abs(hue(ink) - hue(hex.toLowerCase())), `${hex} hue`).toBeLessThan(3)
    }
  })

  it('knows every surface a theme puts a mark on', () => {
    const hex = (rgba: readonly number[]) =>
      `#${rgba
        .slice(0, 3)
        .map((v) => Math.round(v).toString(16).padStart(2, '0'))
        .join('')}`
    for (const { id, scheme, tokens } of THEMED)
      for (const name of SURFACE_TOKENS)
        expect(MARK_SURFACES[scheme], `${name} in ${id}`).toContain(hex(colour(tokens, name)))
    expect(MARK_SURFACES.dark.length + MARK_SURFACES.light.length).toBe(
      THEMED.length * SURFACE_TOKENS.length
    )
  })

  it("gives every brand the rule's inks, readable on every surface of each theme", () => {
    const failures: string[] = []
    for (const brand of BRANDS) {
      expect(brand.darkColor, brand.displayName).toBe(brandInk(brand.hex, 'dark'))
      expect(brand.lightColor, brand.displayName).toBe(brandInk(brand.hex, 'light'))
      expect(brand.tone, brand.displayName).toBe(isNeutral(brand.hex) ? 'mono' : 'color')
      for (const theme of THEMES) {
        const ink = theme === 'dark' ? brand.darkColor : brand.lightColor
        for (const surface of MARK_SURFACES[theme]) {
          const ratio = contrastRatio(ink, surface)
          if (ratio < MARK_CONTRAST) {
            failures.push(`${brand.displayName} ${ink} on ${surface}: ${ratio.toFixed(2)}:1`)
          }
        }
      }
    }
    expect(failures).toEqual([])
  })
})

/** The path a brand's mark draws, rendered as the app renders it. */
function pathsOf(name: string): string[] {
  const host = document.createElement('div')
  const dispose = render(() => matchBrand(name).icon(), host)
  const paths = [...host.querySelectorAll('path')].map((p) => p.getAttribute('d') ?? '')
  dispose()
  return paths
}

/** How many shapes (paths, rects, a monogram's text) a brand's mark draws. */
function marksOf(name: string): number {
  const host = document.createElement('div')
  const dispose = render(() => matchBrand(name).icon(), host)
  const count = host.querySelectorAll('svg > *').length
  dispose()
  return count
}

describe('brand marks', () => {
  it('draws the Simple Icons mark for each common subscription Simple Icons has', () => {
    const expected: [string, SimpleIconSlug][] = [
      ['Audible', 'audible'],
      ['PlayStation Plus', 'playstation'],
      ['Apple TV+', 'apple'],
      ['iCloud+', 'icloud'],
      ['Apple Music', 'applemusic'],
      ['Spotify', 'spotify'],
      ['Netflix', 'netflix'],
      ['YouTube Premium', 'youtube'],
      ['YouTube Music', 'youtubemusic'],
      ['Claude', 'claude'],
      ['HBO Max', 'hbomax'],
      ['Paramount+', 'paramountplus'],
      ['Steam', 'steam'],
      ['Crunchyroll', 'crunchyroll'],
      ['Figma', 'figma'],
      ['1Password', '1password'],
    ]
    for (const [name, slug] of expected) {
      expect(pathsOf(name), name).toEqual([SIMPLE_ICONS[slug].path])
      expect(matchBrand(name).displayName, name).not.toBe('')
    }
  })

  it('gives every catalogue subscription a brand, coloured unless its brand colour is neutral', () => {
    const generic = new Set(['Gym membership', 'Internet', 'Mobile plan'])
    for (const item of CATALOG_ITEMS) {
      if (generic.has(item.name)) continue
      const brand = matchBrand(item.name)
      expect(brand.displayName, item.name).not.toBe('')
    }
    // Simple Icons has no mark for these: each keeps its own mark or monogram, in its colour.
    for (const name of [
      'Disney+',
      'Amazon Prime',
      'Microsoft 365',
      'Adobe Creative Cloud',
      'Midjourney',
      'Google One',
      'Hulu',
      'Canva',
    ]) {
      expect(matchBrand(name).tone, name).toBe('color')
      expect(marksOf(name), name).toBeGreaterThan(0)
    }
  })
})

describe('a brand mark outside a tile', () => {
  it("carries the brand's ink for each theme", () => {
    const host = document.createElement('div')
    const brand = matchBrand('Spotify Premium')
    const dispose = render(() => <BrandGlyph brand={brand} />, host)
    const glyph = host.querySelector<HTMLElement>('[data-brand-glyph]')!
    expect(glyph.style.getPropertyValue('--brand-light')).toBe(brand.lightColor)
    expect(glyph.style.getPropertyValue('--brand-dark')).toBe(brand.darkColor)
    expect(glyph.querySelector('svg path')?.getAttribute('fill')).toBe('currentColor')
    dispose()
  })
})
