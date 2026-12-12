/**
 * Type v2 behind the redesign gate: IBM Plex Sans for text and Jost 600 for display while
 * `<html data-redesign>` is set, and nothing different while it is not.
 *
 * The open-gate values live in their own stylesheet, `styles/themes/redesign-type.css`, not in
 * dawn-light.css: the theme guards (redesignTokens, sealContrast, successTextContrast,
 * onPrimaryContrast) read every `--token` in dawn-light.css and refuse a token declared twice.
 *
 * Like the other stylesheet guards, these read the files off disk.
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

// The default :root font tokens of main (9a8442f1), byte for byte. The closed gate is held to them.
const MAIN_FONT_TOKENS = `  /* Fonts (shared across themes; declared on :root so always present) */
  --font-inter: 'Inter', system-ui, -apple-system, sans-serif;
  --font-display: 'Fraunces', Georgia, 'Times New Roman', serif;
  /* Fraunces has a narrow space: 0.19em once a heading's -0.01em tracking takes its share, where
     Inter leaves 0.27em between words. Every rule that sets words in the display face (a heading,
     a title) adds this, which brings its space to Inter's. A figure goes without: the no-break
     space in an amount like "1.234,00 €" would widen too. */
  --font-display-word-spacing: 0.08em;
  --font-mono: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
`

describe('type v2 tokens', () => {
  it("keep main's default :root font tokens byte for byte", () => {
    expect(read(resolve(STYLES, 'themes/dawn-light.css'))).toContain(MAIN_FONT_TOKENS)
  })

  it('open: :root[data-redesign] holds exactly Plex, Jost and no extra word space', () => {
    const gated = rules(resolve(STYLES, 'themes/redesign-type.css')).filter(
      (rule) => rule.selectors === ':root[data-redesign]'
    )
    expect(gated).toHaveLength(1)
    expect(declarations(gated[0].body)).toEqual([
      ['--font-inter', "'IBM Plex Sans', system-ui, -apple-system, sans-serif"],
      ['--font-display', "'Jost', 'IBM Plex Sans', system-ui, sans-serif"],
      ['--font-display-word-spacing', '0em'],
    ])
  })

  it('nothing else declares a font token, under data-redesign or anywhere else', () => {
    const declared = cssFiles(SRC).flatMap((file) =>
      rules(file).flatMap((rule) =>
        declarations(rule.body)
          .filter(([name]) => FONT_TOKEN.test(name))
          .map(([name]) => `${rule.file} ${rule.selectors} ${name}`)
      )
    )
    const dawn = join('styles', 'themes', 'dawn-light.css')
    const gated = join('styles', 'themes', 'redesign-type.css')
    expect(declared.sort()).toEqual(
      [
        `${dawn} :root, [data-theme='light'] --font-inter`,
        `${dawn} :root, [data-theme='light'] --font-display`,
        `${dawn} :root, [data-theme='light'] --font-display-word-spacing`,
        `${dawn} :root, [data-theme='light'] --font-mono`,
        `${gated} :root[data-redesign] --font-inter`,
        `${gated} :root[data-redesign] --font-display`,
        `${gated} :root[data-redesign] --font-display-word-spacing`,
      ].sort()
    )
  })

  it('the gated stylesheet is imported after every theme, so it wins over :root', () => {
    const imports = [...read(resolve(STYLES, 'index.css')).matchAll(/@import '([^']+)';/g)].map(
      ([, path]) => path
    )
    const at = (path: string) => imports.indexOf(path)
    expect(at('./themes/redesign-type.css')).toBeGreaterThan(at('./themes/dawn-light.css'))
    expect(at('./themes/redesign-type.css')).toBeGreaterThan(at('./themes/orbit-dark.css'))
    expect(at('./themes/redesign-type.css')).toBeGreaterThan(at('./themes/instrument-deck.css'))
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
    ['jost', '600'],
  ])('index.css imports %s %s in latin and latin-ext', (family, weight) => {
    expect(imports).toContain(`@fontsource/${family}/latin-${weight}.css`)
    expect(imports).toContain(`@fontsource/${family}/latin-ext-${weight}.css`)
  })

  // fontsource's subset stylesheets carry no unicode-range, and of two rules for one family and
  // weight the last one defined is the first one asked for a character (CSS Fonts 4, "Using
  // character ranges to define composite fonts"). So latin has to come after latin-ext. Plex's
  // latin-ext files also map "a" and "b"; asked first, they drew those two letters in every
  // word, a pixel low beside their neighbours wherever text is fitted to the pixel grid
  // (FreeType's light hinting on Linux), and the file was fetched by every visitor.
  it.each([
    ['inter', '400'],
    ['inter', '500'],
    ['inter', '600'],
    ['fraunces', '600'],
    ['jetbrains-mono', '400'],
    ['jetbrains-mono', '500'],
    ['ibm-plex-sans', '400'],
    ['ibm-plex-sans', '500'],
    ['ibm-plex-sans', '600'],
    ['jost', '600'],
  ])('index.css imports %s %s latin after latin-ext, so latin is asked first', (family, weight) => {
    const order = [...imports]
    expect(order.indexOf(`@fontsource/${family}/latin-${weight}.css`)).toBeGreaterThan(
      order.indexOf(`@fontsource/${family}/latin-ext-${weight}.css`)
    )
  })

  it('imports no other Plex or Jost weight or subset', () => {
    const extra = [...imports].filter(
      (path) =>
        /@fontsource\/(ibm-plex-sans|jost)\//.test(path) &&
        !/^@fontsource\/ibm-plex-sans\/latin(-ext)?-(400|500|600)\.css$/.test(path) &&
        !/^@fontsource\/jost\/latin(-ext)?-600\.css$/.test(path)
    )
    expect(extra).toEqual([])
  })
})
