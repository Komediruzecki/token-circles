/**
 * The Retirement chart names each lifestyle in its own colour (--chart-lifestyle-1 to -4), as text
 * on the card. Text needs 4.5:1 (WCAG 1.4.3), on the card and on the secondary ground. Each colour
 * must also stay distinct from the azure projection line it is drawn beside.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the paths are the two theme files
   named below, not anything supplied from outside this file. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const THEMES = resolve(__dirname, '../styles/themes')

function tokens(file: string): Record<string, string> {
  const css = readFileSync(resolve(THEMES, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const found: Record<string, string> = {}
  for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) found[m[1]] = m[2].trim()
  return found
}

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) throw new Error(`not a six-digit hex colour: ${hex}`)
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(m[1].slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('lifestyle colours on the Retirement chart', () => {
  for (const file of ['orbit-dark.css', 'dawn-light.css']) {
    const t = tokens(file)
    for (const n of [1, 2, 3, 4]) {
      const name = `--chart-lifestyle-${n}`
      it(`${file}: ${name} reads as text on --card-bg and --bg-secondary`, () => {
        expect(t[name], `${file} declares ${name}`).toBeDefined()
        expect(contrast(t[name], t['--card-bg'])).toBeGreaterThanOrEqual(4.5)
        expect(contrast(t[name], t['--bg-secondary'])).toBeGreaterThanOrEqual(4.5)
      })
    }
    it(`${file}: the four colours are four different colours, none of them the line's azure`, () => {
      const values = [1, 2, 3, 4].map((n) => t[`--chart-lifestyle-${n}`].toLowerCase())
      expect(new Set(values).size).toBe(4)
      expect(values).not.toContain(t['--primary'].toLowerCase())
    })
  }
})
