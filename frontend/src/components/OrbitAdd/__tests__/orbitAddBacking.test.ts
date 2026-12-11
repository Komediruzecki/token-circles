/**
 * The backing behind the open add fan (OrbitAdd.module.css, .scrim): over the fan's box it is the
 * rail's ground at --oa-backing, dense enough that no page text under the fan reads above 1.3:1
 * in either theme, so nothing of the page competes with the chips. Every pairing of a text token
 * with a ground token of each theme is laid under it and measured, the strongest pair included.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the paths are this repository's own
   stylesheets, joined from literals. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(import.meta.dirname, '../../..')
const css = (file: string) =>
  readFileSync(resolve(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ')

/** The custom properties a theme's block sets. */
function themeTokens(theme: 'light' | 'dark'): Map<string, string> {
  const file = theme === 'dark' ? 'styles/themes/orbit-dark.css' : 'styles/themes/dawn-light.css'
  const block =
    theme === 'dark'
      ? /\[data-theme='dark'\]\s*\{([^}]*)\}/
      : /\[data-theme='light'\]\s*\{([^}]*)\}/
  const body = block.exec(css(file))?.[1]
  expect(body, `no [data-theme='${theme}'] block`).toBeDefined()
  return new Map(
    [...body!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()])
  )
}

type Rgb = [number, number, number]
const hex = (value: string): Rgb | undefined => {
  const m = /^#([0-9a-f]{6})$/i.exec(value)
  if (!m) return undefined
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as Rgb
}
const over = (top: Rgb, alpha: number, under: Rgb): Rgb =>
  [0, 1, 2].map((i) => top[i] * alpha + under[i] * (1 - alpha)) as Rgb
const luminance = ([r, g, b]: Rgb) => {
  const [lr, lg, lb] = [r, g, b]
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
}
const ratio = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const TEXTS = ['--text', '--text-primary', '--text-secondary', '--text-positive', '--text-negative']
const GROUNDS = ['--bg', '--bg-secondary', '--surface', '--card-bg', '--surface-floating']

/** The look's numbers, from the first block of the fan's stylesheet. */
const look = css('components/OrbitAdd/OrbitAdd.module.css')
const backing = Number(/--oa-backing:\s*([\d.]+)/.exec(look)?.[1])

describe("the backing behind the fan, in each theme's own colours", () => {
  it('is set, and denser than the dimming of the rest of the page', () => {
    expect(backing).toBeGreaterThan(0.7)
    expect(backing).toBeLessThan(1)
  })

  for (const theme of ['light', 'dark'] as const) {
    it(`leaves no text under the fan above 1.3:1 (${theme})`, () => {
      const tokens = themeTokens(theme)
      const ground = hex(tokens.get('--sidebar-bg') ?? '')
      expect(ground, '--sidebar-bg').toBeDefined()
      const pairs: Array<[string, Rgb, string, Rgb]> = [
        ...TEXTS.flatMap((text) =>
          GROUNDS.map((under) => [
            text,
            hex(tokens.get(text) ?? ''),
            under,
            hex(tokens.get(under) ?? ''),
          ])
        ),
        [
          '--on-primary',
          hex(tokens.get('--on-primary') ?? ''),
          '--primary',
          hex(tokens.get('--primary') ?? ''),
        ],
      ].filter(
        (pair): pair is [string, Rgb, string, Rgb] => pair[1] !== undefined && pair[3] !== undefined
      )
      expect(pairs.length).toBeGreaterThan(10)

      let strongest = 0
      const loud: string[] = []
      for (const [textName, text, groundName, under] of pairs) {
        strongest = Math.max(strongest, ratio(text, under))
        const seen = ratio(over(ground!, backing, text), over(ground!, backing, under))
        if (seen > 1.3) loud.push(`${textName} on ${groundName}: ${seen.toFixed(2)}:1`)
      }
      // The pairs include the theme's main text on its page, well above 4.5:1 without the fan.
      expect(strongest).toBeGreaterThan(10)
      expect(loud).toEqual([])
    })
  }
})
