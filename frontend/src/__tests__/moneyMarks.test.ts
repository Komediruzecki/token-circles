/**
 * What became of money, in both themes: --kept and --spent as marks at 3:1 (WCAG 1.4.11), their
 * text at 4.5:1 (1.4.3), on every ground Progress, Car Costs and Gross to Net are drawn on: the
 * page, a sheet and what floats over either.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the paths are the theme files named
   below, not anything supplied from outside this file. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function theme(file: string): Map<string, string> {
  const css = readFileSync(join(import.meta.dirname, '../styles/themes', file), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    ''
  )
  return new Map([...css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
}

/** A token's own colour, through the tokens it points at. */
function colour(tokens: Map<string, string>, name: string): string {
  const value = tokens.get(name)
  if (value === undefined) throw new Error(`${name} is not set`)
  const at = /^var\((--[\w-]+)\)$/.exec(value)
  if (at) return colour(tokens, at[1])
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${name} is ${value}, not #rrggbb`)
  return value
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const GROUNDS = ['--bg', '--card-bg', '--surface-floating']

describe.each([
  ['dark', 'orbit-dark.css'],
  ['light', 'dawn-light.css'],
])('the marks of money in the %s theme', (_, file) => {
  const tokens = theme(file)
  const weak = (names: string[], least: number) =>
    names.flatMap((name) =>
      GROUNDS.map(
        (ground) => [name, ground, contrast(colour(tokens, name), colour(tokens, ground))] as const
      )
        .filter(([, , ratio]) => ratio < least)
        .map(([n, ground, ratio]) => `${n} on ${ground}: ${ratio.toFixed(2)}`)
    )

  it('are seen at 3:1 or more', () => {
    expect(weak(['--kept', '--spent'], 3)).toEqual([])
  })

  it('read as text at 4.5:1 or more', () => {
    expect(
      weak(['--kept-text', '--spent-text', '--danger-text', '--text', '--text-secondary'], 4.5)
    ).toEqual([])
  })

  it('carry the words on a button at 4.5:1 or more', () => {
    expect(
      contrast(colour(tokens, '--on-primary'), colour(tokens, '--primary'))
    ).toBeGreaterThanOrEqual(4.5)
  })
})
