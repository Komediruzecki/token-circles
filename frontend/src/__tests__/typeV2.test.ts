/**
 * App typography tokens: IBM Plex Sans for text, Jost for display, JetBrains Mono for mono,
 * declared once on :root in styles/themes/shared.css.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/ or
   named below, not supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '..')
const STYLES = resolve(SRC, 'styles')
const read = (path: string) => readFileSync(path, 'utf8')
const uncommented = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, ' ')

function cssFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry !== '__tests__') cssFiles(full, found)
    } else if (entry.endsWith('.css')) found.push(full)
  }
  return found
}

interface Rule {
  file: string
  selectors: string
  body: string
}

function rules(file: string): Rule[] {
  return [...uncommented(read(file)).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
    ([, selectors, body]) => ({
      file: relative(SRC, file),
      selectors: selectors.trim().replace(/\s+/g, ' '),
      body,
    })
  )
}

const declarations = (body: string) =>
  [...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [
    name,
    value.trim(),
  ])

const FONT_TOKEN = /^--font-/

/** The one letter in a profile's 16 px disc, whose name stands beside it or in its title. */
const LETTER = 'components/ProfileOwnerBadge.module.css .disc'

describe('the size of text', () => {
  it('is 12 px at the least', () => {
    const small = cssFiles(SRC)
      .flatMap((file) => rules(file))
      .filter(({ body }) =>
        [...body.matchAll(/font-size\s*:\s*([\d.]+)(px|rem)/g)].some(
          ([, size, unit]) => Number(size) * (unit === 'rem' ? 16 : 1) < 12
        )
      )
      .map((rule) => `${rule.file} ${rule.selectors}`)
    expect(small).toEqual([LETTER])
  })
})

describe('type v2 tokens', () => {
  it('declares Plex, Jost, zero display word-spacing, and JetBrains Mono on :root', () => {
    const rootRules = rules(resolve(STYLES, 'themes/shared.css')).filter(
      (rule) => rule.selectors === ':root'
    )
    expect(rootRules).toHaveLength(1)
    const fontDecls = declarations(rootRules[0].body).filter(([name]) => FONT_TOKEN.test(name))
    expect(fontDecls).toEqual([
      ['--font-inter', "'IBM Plex Sans', system-ui, -apple-system, sans-serif"],
      ['--font-display', "'Jost', 'IBM Plex Sans', system-ui, sans-serif"],
      ['--font-display-word-spacing', '0em'],
      ['--font-mono', "'JetBrains Mono', 'Fira Code', ui-monospace, monospace"],
    ])
  })

  it('nothing else declares a font token anywhere in src/', () => {
    const declared = cssFiles(SRC).flatMap((file) =>
      rules(file).flatMap((rule) =>
        declarations(rule.body)
          .filter(([name]) => FONT_TOKEN.test(name))
          .map(([name]) => `${rule.file} ${rule.selectors} ${name}`)
      )
    )
    const shared = join('styles', 'themes', 'shared.css')
    expect(declared.sort()).toEqual(
      [
        `${shared} :root --font-inter`,
        `${shared} :root --font-display`,
        `${shared} :root --font-display-word-spacing`,
        `${shared} :root --font-mono`,
      ].sort()
    )
  })
})

describe('type v2 font files', () => {
  const imports = new Set(
    [...uncommented(read(resolve(STYLES, 'index.css'))).matchAll(/@import '([^']+)';/g)].map(
      ([, path]) => path
    )
  )

  it.each([
    ['ibm-plex-sans', '400'],
    ['ibm-plex-sans', '500'],
    ['ibm-plex-sans', '600'],
    ['jost', '400'],
    ['jost', '500'],
    ['jost', '600'],
    ['jetbrains-mono', '400'],
    ['jetbrains-mono', '500'],
  ])('index.css imports %s %s in latin and latin-ext', (family, weight) => {
    expect(imports).toContain(`@fontsource/${family}/latin-${weight}.css`)
    expect(imports).toContain(`@fontsource/${family}/latin-ext-${weight}.css`)
  })

  it.each([
    ['jetbrains-mono', '400'],
    ['jetbrains-mono', '500'],
    ['ibm-plex-sans', '400'],
    ['ibm-plex-sans', '500'],
    ['ibm-plex-sans', '600'],
    ['jost', '400'],
    ['jost', '500'],
    ['jost', '600'],
  ])('index.css imports %s %s latin after latin-ext, so latin is asked first', (family, weight) => {
    const order = [...imports]
    expect(order.indexOf(`@fontsource/${family}/latin-${weight}.css`)).toBeGreaterThan(
      order.indexOf(`@fontsource/${family}/latin-ext-${weight}.css`)
    )
  })

  it('imports no retired Inter/Fraunces web fonts or extra Plex/Jost weights', () => {
    const extra = [...imports].filter(
      (path) =>
        /@fontsource\/(inter|fraunces)\//.test(path) ||
        (/@fontsource\/(ibm-plex-sans|jost)\//.test(path) &&
          !/^@fontsource\/ibm-plex-sans\/latin(-ext)?-(400|500|600)\.css$/.test(path) &&
          !/^@fontsource\/jost\/latin(-ext)?-(400|500|600)\.css$/.test(path))
    )
    expect(extra).toEqual([])
  })

  // The keypad asked for 400 while only 600 was there, and was drawn in 600: nothing said so.
  it('sets the display face only in a weight there is a file for', () => {
    const files = new Set(
      [...imports].flatMap((path) => /jost\/latin-(\d+)/.exec(path!)?.[1] ?? [])
    )
    const missing = cssFiles(SRC).flatMap((file) =>
      [...uncommented(read(file)).matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(
        ([, selector, rule]) => {
          if (!/font(?:-family)?:[^;]*var\(--font-display/.test(rule!)) return []
          const weight =
            /font-weight:\s*(\d+)/.exec(rule!)?.[1] ?? /font:\s*(\d+) /.exec(rule!)?.[1]
          // Above 600 the browser takes the 600.
          return weight && Number(weight) < 600 && !files.has(weight)
            ? [`${relative(SRC, file)} ${selector!.trim()}: ${weight}`]
            : []
        }
      )
    )
    expect(missing).toEqual([])
  })
})
