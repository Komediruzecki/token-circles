/**
 * The patina palette (styles/themes/patina.css), measured in both themes: text reads at 4.5:1 and
 * a mark at 3:1 on each of its grounds, and no token a theme colours is left out of the scope, so
 * a shared control on a page that wears the palette is never drawn in the theme's blue.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- fixed paths under src/styles. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const THEMES_DIR = join(import.meta.dirname, '../styles/themes')

/** The custom properties a stylesheet sets under one selector. */
function tokens(file: string, selector: string): Map<string, string> {
  const css = readFileSync(join(THEMES_DIR, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ')
  const found = new Map<string, string>()
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(',').some((s) => s.trim() === selector)) continue
    for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      found.set(name, value.trim())
    }
  }
  return found
}

const DARK = "[data-theme='dark']"
const LIGHT = "[data-theme='light']"
const PALETTE = {
  dark: tokens('patina.css', DARK),
  light: tokens('patina.css', LIGHT),
}
const SCOPE = tokens('patina.css', "[data-palette='patina']")

function luminance(value: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(value.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const GROUNDS = ['--pt-ground', '--pt-raised', '--pt-float']
const TEXT = ['--pt-ink', '--pt-soft', '--pt-spent-ink', '--pt-kept-ink', '--pt-danger']
const MARKS = ['--pt-spent', '--pt-kept']

describe.each(['dark', 'light'] as const)('the patina palette, %s', (theme) => {
  const palette = PALETTE[theme]
  const weak = (names: string[], least: number) =>
    names.flatMap((name) =>
      GROUNDS.map((ground) => [
        `${name} on ${ground}`,
        Math.round(contrast(palette.get(name)!, palette.get(ground)!) * 100) / 100,
      ]).filter(([, ratio]) => Number(ratio) < least)
    )

  it('writes every colour as #rrggbb but the veil', () => {
    for (const [name, value] of palette) {
      if (name !== '--pt-veil') expect(value, name).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  it('reads as text at 4.5:1 or more on every ground', () => {
    expect(weak(TEXT, 4.5)).toEqual([])
  })

  it('draws a mark at 3:1 or more on every ground', () => {
    expect(weak(MARKS, 3)).toEqual([])
  })

  it('writes on its own fills at 4.5:1 or more', () => {
    // --on-primary and --on-fill, over the colours the scope gives buttons and badges.
    const on = palette.get('--pt-ground')!
    for (const fill of [
      '--primary',
      '--success-fill',
      '--danger-fill',
      '--warning-fill',
      '--info-fill',
    ]) {
      const name = /^var\((--pt-[\w-]+)\)$/.exec(SCOPE.get(fill) ?? '')?.[1]
      expect(name, fill).toBeDefined()
      expect(contrast(palette.get(name!)!, on), fill).toBeGreaterThanOrEqual(4.5)
    }
  })
})

/** Theme tokens a page that wears the palette leaves as they are, and why. */
const THEIRS: [RegExp, string][] = [
  [/^--sidebar-/, 'the rail keeps its own colours'],
  [/^--profile-btn-/, "the rail's profile button"],
  [/^--border-dialog-sidebar$/, "the edge of a dialog in the rail's navy"],
  [/^--avatar-letter$/, "a person's own mark, drawn in the rail"],
  [/^--chart-lifestyle-/, 'four categories, told apart by hue'],
  [/^--seal-sheet-edge$/, 'the edge of white paper, in either'],
  [/^--shadow/, 'near black at a few percent'],
]

describe('the scope', () => {
  it('has the same names in both themes', () => {
    expect([...PALETTE.dark.keys()].sort()).toEqual([...PALETTE.light.keys()].sort())
  })

  it('points only at names the palette has', () => {
    const named = [...SCOPE.values()].flatMap((v) => v.match(/--pt-[\w-]+/g) ?? [])
    expect(named.length).toBeGreaterThan(50)
    for (const name of named) expect(PALETTE.dark.has(name), name).toBe(true)
  })

  it('sets every colour a theme sets, but the ones left on purpose', () => {
    const coloured = (value: string) => /#[0-9a-f]{3,8}\b|rgba?\(|var\(--|color-mix\(/i.test(value)
    const missing = [...tokens('orbit-dark.css', DARK), ...tokens('dawn-light.css', LIGHT)]
      .filter(([name, value]) => coloured(value) && !SCOPE.has(name))
      .map(([name]) => name)
      .filter((name) => !THEIRS.some(([pattern]) => pattern.test(name)))
    // A new theme colour lands here: point it at the palette, or say in THEIRS why it stays.
    expect([...new Set(missing)]).toEqual([])
  })
})
