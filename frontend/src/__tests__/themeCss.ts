/**
 * The themes' tokens, and colours measured the way a browser paints them: what every contrast test
 * reads. A theme's file declares each token once; shared.css holds those that are the same in all.
 */
/* eslint-disable security/detect-non-literal-fs-filename, security/detect-unsafe-regex -- every path is under src/, named by a
   test or walked from there; nothing comes from outside. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { THEMES } from '../core/themes'
import type { ThemeId } from '../core/themes'

export const SRC = resolve(__dirname, '..')
export const THEME_DIR = join(SRC, 'styles/themes')

export type Tokens = ReadonlyMap<string, string>

/** A stylesheet without its comments, so one that quotes a rule is not read as the rule. */
export function sheet(file: string): string {
  return readFileSync(resolve(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ')
}

/**
 * Every token a theme's file declares, outside its media rules. One declared twice would make this
 * ambiguous, so it fails.
 */
export function tokensIn(file: string): Tokens {
  const found = new Map<string, string>()
  const own = sheet(join(THEME_DIR, file)).replace(/@media[^{]+\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, ' ')
  for (const [, name, value] of own.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    if (found.has(name)) throw new Error(`${file} declares ${name} twice`)
    found.set(name, value.trim())
  }
  return found
}

/** A theme's own tokens over the shared ones. */
export const tokensOf = (id: ThemeId): Tokens =>
  new Map([...tokensIn('shared.css'), ...tokensIn(`${id}.css`)])

/** Each theme with its scheme and its tokens. */
export const THEMED = THEMES.map(({ id, scheme }) => ({ id, scheme, tokens: tokensOf(id) }))

/** The app's own files with one of these endings, tests left out. */
export function sourceFiles(endings: RegExp, dir = SRC, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry !== '__tests__') sourceFiles(endings, full, found)
    } else if (endings.test(entry)) found.push(full)
  }
  return found
}

/** Every stylesheet. */
export const cssFiles = (): string[] => sourceFiles(/\.css$/)

export interface Rule {
  file: string
  selector: string
  decls: Map<string, string>
}

/**
 * Every selector in a stylesheet with its declarations merged across the file, later ones winning: a
 * mobile override that changes only the background keeps the border of its base rule.
 */
export function rules(file: string): Rule[] {
  const bySelector = new Map<string, Rule>()
  for (const [, selectors, body] of sheet(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const raw of parts(selectors)) {
      const selector = raw.trim().replace(/\s+/g, ' ')
      if (!selector || selector.startsWith('@')) continue
      const rule = bySelector.get(selector) ?? {
        file: relative(SRC, resolve(SRC, file)),
        selector,
        decls: new Map<string, string>(),
      }
      for (const [, name, value] of body.matchAll(/(?:^|;)\s*(-{0,2}[\w-]+)\s*:\s*([^;]+)/g)) {
        rule.decls.set(name.trim(), value.trim())
      }
      bySelector.set(selector, rule)
    }
  }
  return [...bySelector.values()]
}

/** A colour as sRGB channels from 0 to 255 and an alpha from 0 to 1. */
export type Rgba = readonly [r: number, g: number, b: number, a: number]

/** Splits on the commas that stand outside brackets. */
function parts(value: string): string[] {
  const out = ['']
  let depth = 0
  for (const c of value) {
    if (c === ',' && depth === 0) {
      out.push('')
      continue
    }
    if (c === '(') depth += 1
    if (c === ')') depth -= 1
    out[out.length - 1] += c
  }
  return out.map((part) => part.trim())
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

function toOklab([r, g, b]: Rgba): [number, number, number] {
  const [x, y, z] = [r, g, b].map((v) => toLinear(v / 255))
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z)
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z)
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function fromOklab([L, a, b]: [number, number, number], alpha: number): Rgba {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const channel = (v: number) => Math.min(255, Math.max(0, toGamma(Math.max(0, v)) * 255))
  return [
    channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    alpha,
  ]
}

/** How far apart two colours look: a hundred times their distance in Oklab. */
export function apart(one: Rgba, two: Rgba): number {
  const [a, b] = [toOklab(one), toOklab(two)]
  return 100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

/** Red and green as eyes without one of their cones see them (Machado and others, 2009). */
const CONES = {
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
} as const

/** A colour as colour-blind eyes see it. */
export function seenBy(eyes: keyof typeof CONES, [r, g, b, a]: Rgba): Rgba {
  const linear = [r, g, b].map((v) => toLinear(v / 255))
  const [x, y, z] = CONES[eyes].map((row) => {
    const sum = row.reduce((total, share, i) => total + share * linear[i], 0)
    return Math.min(255, Math.max(0, toGamma(Math.max(0, sum)) * 255))
  })
  return [x, y, z, a]
}

/** color-mix(in oklab, first p%, second), its colours weighted by their alpha as the browser does. */
function mixed(first: Rgba, share: number, second: Rgba): Rgba {
  const alpha = first[3] * share + second[3] * (1 - share)
  if (alpha === 0) return [0, 0, 0, 0]
  const [one, two] = [toOklab(first), toOklab(second)]
  const weigh = (i: 0 | 1 | 2) =>
    (one[i] * first[3] * share + two[i] * second[3] * (1 - share)) / alpha
  return fromOklab([weigh(0), weigh(1), weigh(2)], alpha)
}

/** color-mix(in srgb, first p%, second). */
function mixedInSrgb(first: Rgba, share: number, second: Rgba): Rgba {
  const alpha = first[3] * share + second[3] * (1 - share)
  if (alpha === 0) return [0, 0, 0, 0]
  const weigh = (i: 0 | 1 | 2) =>
    (first[i] * first[3] * share + second[i] * second[3] * (1 - share)) / alpha
  return [weigh(0), weigh(1), weigh(2), alpha]
}

/**
 * The colour a CSS value paints, its custom properties read from `props`: a hex or rgb() colour,
 * `white`, `black`, `transparent`, a var() with its fallback, an oklch() or a color-mix() in oklab or srgb. Anything
 * else, such as a gradient, is not one flat colour and gives undefined.
 */
export function paint(value: string, props: Tokens = new Map(), depth = 0): Rgba | undefined {
  const v = value.replace('!important', '').trim()
  if (depth > 8) return undefined
  if (v === 'transparent') return [0, 0, 0, 0]
  if (v === 'white') return [255, 255, 255, 1]
  if (v === 'black') return [0, 0, 0, 1]
  const inside = (fn: string) =>
    v.startsWith(`${fn}(`) && v.endsWith(')') ? v.slice(fn.length + 1, -1) : undefined
  const ref = inside('var')
  if (ref !== undefined) {
    const comma = ref.indexOf(',')
    const name = (comma < 0 ? ref : ref.slice(0, comma)).trim()
    const next = props.get(name) ?? (comma < 0 ? undefined : ref.slice(comma + 1))
    return next === undefined ? undefined : paint(next, props, depth + 1)
  }
  const mix = inside('color-mix')
  if (mix !== undefined) {
    const [space, ...both] = parts(mix)
    if (!/^in (?:oklab|srgb)$/.test(space) || both.length !== 2) return undefined
    const read = both.map((part) => {
      const share = /\s([\d.]+)%$/.exec(part)
      const colour = paint(share ? part.slice(0, share.index) : part, props, depth + 1)
      return { colour, share: share ? Number(share[1]) / 100 : undefined }
    })
    const [one, two] = read
    if (!one.colour || !two.colour) return undefined
    const share = one.share ?? 1 - (two.share ?? 0.5)
    return (space === 'in oklab' ? mixed : mixedInSrgb)(one.colour, share, two.colour)
  }
  const polar = inside('oklch')
  if (polar !== undefined) {
    const [L, C, H] = polar
      .replace(/var\((--[\w-]+)\)/g, (_, name: string) => props.get(name) ?? 'none')
      .split(/\s+/)
      .map(Number)
    if (![L, C, H].every(Number.isFinite)) return undefined
    const turn = (H * Math.PI) / 180
    return fromOklab([L, C * Math.cos(turn), C * Math.sin(turn)], 1)
  }
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(v)?.[1]
  if (hex) {
    const full = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex
    const channel = (i: number) => parseInt(full.slice(i, i + 2), 16)
    return [channel(0), channel(2), channel(4), full.length === 8 ? channel(6) / 255 : 1]
  }
  const rgb = (inside('rgb') ?? inside('rgba'))?.split(',').map(Number)
  if (rgb && (rgb.length === 3 || rgb.length === 4) && rgb.every(Number.isFinite)) {
    return [rgb[0], rgb[1], rgb[2], rgb[3] ?? 1]
  }
  return undefined
}

/** `top` laid over an opaque `under`, as the browser composites them. */
export function over(top: Rgba, under: Rgba): Rgba {
  const channel = (i: 0 | 1 | 2) => top[i] * top[3] + under[i] * (1 - top[3])
  return [channel(0), channel(1), channel(2), 1]
}

function luminance([r, g, b]: Rgba): number {
  const [x, y, z] = [r, g, b].map((v) => toLinear(v / 255))
  return 0.2126 * x + 0.7152 * y + 0.0722 * z
}

/** WCAG contrast of `ink` laid over the opaque `ground`. */
export function ratio(ink: Rgba, ground: Rgba): number {
  const [hi, lo] = [luminance(over(ink, ground)), luminance(ground)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** A token or a value of a theme as one colour. Fails when it is not one. */
export function colour(tokens: Tokens, value: string): Rgba {
  const found = paint(value.startsWith('--') ? `var(${value})` : value, tokens)
  if (!found) throw new Error(`${value} is not one colour`)
  return found
}

/** WCAG contrast of two tokens or values in a theme. */
/** What a class of styles/materials.css sets a token to on itself, in one theme. */
export function setBy(selector: string, token: string, tokens: Tokens): Rgba {
  const rule = rules('styles/materials.css').find((one) => one.selector === selector)
  const value = rule?.decls.get(token)
  if (!value) throw new Error(`${selector} sets no ${token}`)
  return colour(tokens, value)
}

export const contrast = (tokens: Tokens, ink: string, ground: string): number =>
  ratio(colour(tokens, ink), colour(tokens, ground))

/** The colours a gradient runs through, or the one a flat value is. */
export function stops(tokens: Tokens, value: string): Rgba[] {
  let text = value
  for (let i = 0; i < 8 && /^var\(--[\w-]+\)$/.test(text); i++) {
    text = tokens.get(text.slice(4, -1)) ?? ''
  }
  const gradient = /^(?:linear|radial)-gradient\(([\s\S]*)\)$/.exec(text)
  if (!gradient) return [colour(tokens, text)]
  return parts(gradient[1])
    .map((stop) => paint(stop.replace(/(?:\s+-?[\d.]+(?:%|px))+$/, ''), tokens))
    .filter((found): found is Rgba => found !== undefined)
}

/** The declarations of the rule whose selector is exactly this one, or '' when there is none. */
export function ruleIn(file: string, selector: string): string {
  const css = sheet(file)
  // A long selector is written over several lines, with a break inside its brackets.
  const written = selector
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+')
    .replace(/\\\(/g, '\\(\\s*')
    .replace(/\\\)/g, '\\s*\\)')
  const at = css.search(new RegExp(`${written} \\{`))
  return at < 0 ? '' : css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at))
}
