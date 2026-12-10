/**
 * The redesign's tokens (brand redesign, phase one): the Orbit rail's sidebar tokens in both
 * themes, and the motion tokens declared once on :root.
 *
 * The rail is navy in both themes, so its labels, captions, focus ring and token rings are
 * measured on --sidebar-bg and on --sidebar-raise (the pill, flyout and popover surface) of each
 * theme. A ring is a --sidebar-line-strong hairline on a --sidebar-token disc, measured against the
 * rail around it (must-change 4 of the mockup review: 2:1 or more in both themes), and the same
 * hairline drawn bare on the rail meets that number too. --sidebar-accent strokes the arc of a
 * group's flyout, its nodes and the active token's ring, so it reads at 3:1 on the rail and on the
 * flyout's surface.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the paths are the theme files named
   below, not anything supplied from outside this file. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const THEMES = resolve(__dirname, '../styles/themes')

type Tokens = Record<string, string>

/** Every `--name: value;` in the file. A token declared twice would make this ambiguous, so fail. */
function tokens(file: string): Tokens {
  const css = readFileSync(resolve(THEMES, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const found: Tokens = {}
  for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    const [, name, value] = m
    if (name in found) throw new Error(`${file} declares ${name} twice`)
    found[name] = value.trim()
  }
  return found
}

type Rgba = [number, number, number, number]

function parse(colour: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(colour)
  if (hex) {
    const v = hex[1]
    return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)).concat(1) as Rgba
  }
  const rgba = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/.exec(colour)
  if (rgba) return rgba.slice(1).map(Number) as Rgba
  throw new Error(`not a #rrggbb or rgba() colour: ${colour}`)
}

/** `top` painted over an opaque `under`. */
function over(top: Rgba, under: Rgba): Rgba {
  const a = top[3]
  return [0, 1, 2].map((i) => under[i] + (top[i] - under[i]) * a).concat(1) as Rgba
}

function luminance([r, g, b]: Rgba): number {
  const [lr, lg, lb] = [r, g, b].map((c) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
}

function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const SIDEBAR_TOKENS = [
  '--sidebar-raise',
  '--sidebar-edge',
  '--sidebar-line',
  '--sidebar-line-strong',
  '--sidebar-token',
  '--sidebar-hover',
  '--sidebar-mute',
  '--sidebar-focus',
  '--sidebar-accent',
]

const MOTION = {
  '--motion-fast': '120ms',
  '--motion-base': '200ms',
  '--motion-slow': '320ms',
  '--ease-standard': 'cubic-bezier(0.2, 0, 0, 1)',
  '--ease-exit': 'cubic-bezier(0.3, 0, 1, 1)',
}

const themes: [string, Tokens][] = [
  ['orbit-dark', tokens('orbit-dark.css')],
  ['dawn-light', tokens('dawn-light.css')],
]

describe.each(themes)('the Orbit rail in %s', (_name, t) => {
  const colour = (name: string) => {
    const value = t[name]
    if (!value) throw new Error(`${name} is not set`)
    return parse(value)
  }
  const grounds: [string, Rgba][] = [
    ['--sidebar-bg', colour('--sidebar-bg')],
    ['--sidebar-raise', colour('--sidebar-raise')],
  ]

  it('sets every rail token, each an opaque or rgba colour', () => {
    for (const name of SIDEBAR_TOKENS) expect(() => colour(name), name).not.toThrow()
    expect(colour('--sidebar-raise')[3]).toBe(1)
    expect(colour('--sidebar-bg')[3]).toBe(1)
  })

  it('raises its surfaces above the rail', () => {
    expect(luminance(colour('--sidebar-raise'))).toBeGreaterThan(luminance(colour('--sidebar-bg')))
  })

  it.each(grounds)('reads labels and captions at 4.5:1 on %s', (_ground, ground) => {
    for (const ink of ['--sidebar-text', '--sidebar-active-text', '--sidebar-mute']) {
      expect(contrast(colour(ink), ground), ink).toBeGreaterThanOrEqual(4.5)
    }
  })

  it.each(grounds)('shows the focus ring at 3:1 on %s', (_ground, ground) => {
    expect(contrast(colour('--sidebar-focus'), ground)).toBeGreaterThanOrEqual(3)
  })

  it('rings a token at 2:1 against the rail', () => {
    const rail = colour('--sidebar-bg')
    const disc = over(colour('--sidebar-token'), rail)
    const ring = over(colour('--sidebar-line-strong'), disc)
    expect(contrast(ring, rail)).toBeGreaterThanOrEqual(2)
  })

  it('draws the bare hairline at 2:1 against the rail', () => {
    const rail = colour('--sidebar-bg')
    expect(contrast(over(colour('--sidebar-line-strong'), rail), rail)).toBeGreaterThanOrEqual(2)
  })

  it.each(grounds)('strokes the accent at 3:1 on %s', (_ground, ground) => {
    expect(contrast(colour('--sidebar-accent'), ground)).toBeGreaterThanOrEqual(3)
  })

  it('keeps the warm accent off the rail tokens', () => {
    const warm = t['--accent-warm']
    for (const name of SIDEBAR_TOKENS) expect(t[name], name).not.toBe(warm)
  })
})

describe('motion tokens', () => {
  it('are declared once, on :root in dawn-light.css, with the settled values', () => {
    const shared = tokens('dawn-light.css')
    for (const [name, value] of Object.entries(MOTION)) expect(shared[name], name).toBe(value)
  })

  it('are not overridden by the dark theme or the deck', () => {
    for (const file of ['orbit-dark.css', 'instrument-deck.css']) {
      const t = tokens(file)
      for (const name of Object.keys(MOTION)) expect(t[name], `${file} ${name}`).toBeUndefined()
    }
  })
})
