import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ALLOY_NAMES, CARD_PALETTES, hexToRgbTuple, scaleHex } from '../tones'
import type { ThemePolarity } from '../model'

function linearChannel(c255: number): number {
  const s = c255 / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgbTuple(hex)
  return 0.2126 * linearChannel(r) + 0.7152 * linearChannel(g) + 0.0722 * linearChannel(b)
}

function contrastRatio(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  const hi = Math.max(la, lb)
  const lo = Math.min(la, lb)
  return (hi + 0.05) / (lo + 0.05)
}

/** Convert sRGB hex into OKLab (L, a, b) per Björn Ottosson's reference matrices. */
function hexToOklab(hex: string): readonly [number, number, number] {
  const [r255, g255, b255] = hexToRgbTuple(hex)
  const r = linearChannel(r255)
  const g = linearChannel(g255)
  const b = linearChannel(b255)

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)

  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function oklabDist(a: string, b: string): number {
  const [l1, a1, b1] = hexToOklab(a)
  const [l2, a2, b2] = hexToOklab(b)
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2)
}

function readPatinaCssTokens(polarity: ThemePolarity): ReadonlyMap<string, string> {
  const cssPath = resolve(__dirname, '../WhereItWent.module.css')
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed sibling stylesheet
  const css = readFileSync(cssPath, 'utf8')
  const re =
    polarity === 'dark'
      ? /:global\(:root\[data-wiw-theme='dark'\]\)\s*\{([^}]*)\}/
      : /:global\(:root\[data-wiw-theme='light'\]\)\s*\{([^}]*)\}/
  const match = re.exec(css)
  expect(match, `Missing Patina ${polarity} token block in WhereItWent.module.css`).toBeTruthy()
  const map = new Map<string, string>()
  for (const [, name, value] of match![1]!.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) {
    map.set(name.trim(), value.trim())
  }
  return map
}

describe('Patina metal palette separation and contrast', () => {
  it.each(['dark', 'light'] as const)(
    '%s: every pair of alloys (0..10) is separated by at least 0.07 in OKLab',
    (theme) => {
      const pal = CARD_PALETTES[theme]
      const tooClose: string[] = []
      for (let i = 0; i <= 10; i++) {
        for (let j = i + 1; j <= 10; j++) {
          const d = oklabDist(pal.metals[i]!, pal.metals[j]!)
          if (d < 0.07) {
            tooClose.push(`${ALLOY_NAMES[i]} vs ${ALLOY_NAMES[j]}: ${d.toFixed(4)}`)
          }
        }
      }
      expect(tooClose).toEqual([])
    }
  )

  it.each(['dark', 'light'] as const)(
    '%s: every metal face reaches 3:1 against ground (or shaded rim for light Electrum), and icon ink reaches 3:1',
    (theme) => {
      const pal = CARD_PALETTES[theme]
      for (let i = 0; i <= 10; i++) {
        const face = pal.metals[i]!
        const ink = pal.inks[i]!
        const faceContrast = contrastRatio(face, pal.ground)
        if (theme === 'light' && i === 7) {
          // Light Electrum reaches 3:1 via its shaded rim (metal * 0.62)
          const rimContrast = contrastRatio(scaleHex(face, 0.62), pal.ground)
          expect(rimContrast, 'Light Electrum shaded rim contrast').toBeGreaterThanOrEqual(3.0)
        } else {
          expect(faceContrast, `${theme} ${ALLOY_NAMES[i]} on ground`).toBeGreaterThanOrEqual(3.0)
        }
        expect(
          contrastRatio(ink, face),
          `${theme} ${ALLOY_NAMES[i]} icon ink`
        ).toBeGreaterThanOrEqual(3.0)
      }
    }
  )

  it.each(['dark', 'light'] as const)(
    '%s: Patina CSS text tokens meet 4.5:1 and floating edges meet UI-28 thresholds',
    (theme) => {
      const tokens = readPatinaCssTokens(theme)
      const grounds = ['--bg', '--bg-secondary', '--surface', '--surface-floating']
      const textTokens = [
        '--text',
        '--text-secondary',
        '--primary-text',
        '--income-text',
        '--danger-text',
      ]

      for (const g of grounds) {
        const gHex = tokens.get(g)
        expect(gHex, `${theme} missing ${g}`).toMatch(/^#[0-9a-f]{6}$/i)
        for (const t of textTokens) {
          const tHex = tokens.get(t)
          expect(tHex, `${theme} missing ${t}`).toMatch(/^#[0-9a-f]{6}$/i)
          expect(contrastRatio(tHex!, gHex!), `${theme} ${t} on ${g}`).toBeGreaterThanOrEqual(4.5)
        }
      }

      // Floating edge (--border-floating) vs page grounds
      const edge = tokens.get('--border-floating')!
      const minEdge = theme === 'dark' ? 3.0 : 2.0
      for (const g of ['--bg', '--bg-secondary', '--surface']) {
        const gHex = tokens.get(g)!
        expect(
          contrastRatio(edge, gHex),
          `${theme} --border-floating on ${g}`
        ).toBeGreaterThanOrEqual(minEdge)
      }

      // Primary button contrast (--on-primary on --primary)
      expect(
        contrastRatio(tokens.get('--on-primary')!, tokens.get('--primary')!),
        `${theme} primary button contrast`
      ).toBeGreaterThanOrEqual(4.5)
    }
  )
})
