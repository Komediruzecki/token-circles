/**
 * Every form field draws an outline that can be seen.
 *
 * A text box, a menu or a date box is painted much like the card it stands on, so its outline is
 * what says where to type. Until 24 Dec 2026 nearly all of them drew it in `--border`, the hairline
 * between cards: 1.27:1 against a white card and 1.32:1 against a dark one. A control's edge needs
 * 3:1 (WCAG 1.4.11), so fields have a token of their own, `--border-field`, and cards, dividers and
 * buttons keep the hairline.
 *
 * This file checks both halves: each theme's token meets 3:1 on every ground a field stands on, and
 * every field in the app wears it. A field's outline is drawn by the control itself or by the box
 * around it (a search field with its icon, an amount with its currency).
 */
/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-regexp, security/detect-unsafe-regex --
   every path is walked from src/, and every pattern is built from a class name found there or reads
   the app's own stylesheets. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { THEMES } from '../core/theme'

const SRC = resolve(__dirname, '..')

/** The grounds a field stands on. */
const GROUNDS = ['--bg', '--bg-secondary', '--surface', '--card-bg', '--stat-bg']
const MIN_EDGE = 3

/**
 * Boxes around a control that are not the control's own outline, by stylesheet and selector: the
 * scan stops at the first box it meets, and these are hairlines on purpose.
 */
const NOT_A_FIELD: Record<string, string> = {
  'components/GuidedOrbit.module.css .summary':
    'the summary of a guided entry, a card whose rows hold the date and the note',
  'features/redesignShell/RedesignShell.module.css .periodCtrl':
    "a page's period stepper, whose middle is the year's menu on Analytics",
}

function files(dir: string, name: RegExp, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry !== '__tests__') files(full, name, found)
    } else if (name.test(entry)) found.push(full)
  }
  return found
}

interface Rule {
  selector: string
  body: string
}

const sheets = new Map<string, Rule[]>()

/** A stylesheet's rules, one for each selector of a list, without its comments. */
function rules(file: string): Rule[] {
  let found = sheets.get(file)
  if (!found) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ')
    found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors, body]) =>
      selectors.split(',').map((s) => ({ selector: s.trim().replace(/\s+/g, ' '), body }))
    )
    sheets.set(file, found)
  }
  return found
}

/** The outlines a rule draws: a border on all four sides, or a ring inside the box. */
function outlines(body: string): string[] {
  return [
    ...body.matchAll(
      /(?:^|;)\s*(?:border|border-color|box-shadow)\s*:\s*([^;]*var\(--border(?:-\w+)*[,)][^;]*)/g
    ),
  ].map(([, value]) => value.trim())
}

const FIELD = /var\(--border-field\)/
const HAIRLINE = /var\(--border(?:-color)?[,)]/

/** A class as the script names it, or as the stylesheet spells it (`formControl`, `form-control`). */
const classPattern = (name: string) =>
  `\\.(?:${name}|${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)})(?![\\w-])`

type Worn = readonly [sheet: string, name: string]

/** Every outline a class draws on the element that wears it, in any state. */
function drawnBy([sheet, name]: Worn): Array<readonly [where: string, value: string]> {
  const own = new RegExp(`${classPattern(name)}[^\\s>]*$`)
  return rules(sheet)
    .filter((r) => own.test(r.selector))
    .flatMap((r) =>
      outlines(r.body).map((v) => [`${relative(SRC, sheet)} ${r.selector}`, v] as const)
    )
}

/** Every outline a class draws on a control inside it (`.household-rename-field input`). */
function drawnInside([sheet, name]: Worn, tag: string) {
  const inner = new RegExp(`${classPattern(name)}.*[\\s>]${tag}(?![\\w-])[^\\s>]*$`)
  return rules(sheet)
    .filter((r) => inner.test(r.selector))
    .flatMap((r) =>
      outlines(r.body).map((v) => [`${relative(SRC, sheet)} ${r.selector}`, v] as const)
    )
}

/** What someone types or picks in. A tick box, a slider and a file picker draw no such outline. */
const NOT_TYPED = new Set(['checkbox', 'radio', 'range', 'file', 'hidden', 'color'])

interface Control {
  at: string
  tag: string
  /** The classes on it and on the elements around it, nearest first. */
  worn: Worn[][]
  style: string
}

/** Every control drawn in the app's own markup. */
function controls(): Control[] {
  const found: Control[] = []
  for (const file of files(SRC, /\.tsx$/)) {
    const text = readFileSync(file, 'utf8')
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const modules = new Map(
      [...text.matchAll(/import (\w+) from '([^']+\.module\.css)'/g)].map(
        ([, name, path]) => [name, join(dirname(file), path)] as const
      )
    )
    const attribute = (el: ts.JsxOpeningLikeElement, name: string) =>
      el.attributes.properties.find(
        (a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === name
      )?.initializer
    const classes = (el: ts.JsxOpeningLikeElement): Worn[] =>
      ['class', 'classList'].flatMap((name) =>
        [
          ...(attribute(el, name)?.getText() ?? '').matchAll(
            /(\w+)(?:\.(\w+)|\[['"]([\w-]+)['"]\])/g
          ),
        ].flatMap(([, module, dotted, quoted]): Worn[] => {
          const sheet = modules.get(module)
          return sheet ? [[sheet, dotted ?? quoted]] : []
        })
      )
    const visit = (node: ts.Node, around: Worn[][]): void => {
      const el = ts.isJsxElement(node)
        ? node.openingElement
        : ts.isJsxSelfClosingElement(node)
          ? node
          : null
      let here = around
      if (el) {
        here = [classes(el), ...around]
        const tag = el.tagName.getText()
        const type = attribute(el, 'type')
        const kind = type && ts.isStringLiteral(type) ? type.text : ''
        if (/^(?:input|select|textarea|NumberField)$/.test(tag) && !NOT_TYPED.has(kind)) {
          const { line } = source.getLineAndCharacterOfPosition(el.getStart())
          found.push({
            at: `${relative(SRC, file)}:${line + 1}`,
            tag: tag === 'NumberField' ? 'input' : tag,
            worn: here,
            style: attribute(el, 'style')?.getText() ?? '',
          })
        }
      }
      ts.forEachChild(node, (child) => {
        visit(child, here)
      })
    }
    visit(source, [])
  }
  return found
}

/** How far up the box around a control is looked for: a search field, an amount with its unit. */
const REACH = 3

/** The nearest outline around a control: its own, or the one of the box it stands in. */
function outlineOf(control: Control): Array<readonly [where: string, value: string]> {
  if (/--border-field/.test(control.style)) return [['its own style', 'var(--border-field)']]
  const inside = control.worn
    .slice(1, 6)
    .flatMap((c) => c.flatMap((w) => drawnInside(w, control.tag)))
  for (const [up, worn] of control.worn.slice(0, REACH).entries()) {
    const drawn = [...worn.flatMap(drawnBy), ...(up === 0 ? inside : [])]
    if (drawn.length > 0) return drawn
  }
  return []
}

describe('every form field wears the field outline', () => {
  const all = controls().map((control) => ({ ...control, drawn: outlineOf(control) }))

  it('draws no field in the hairline between cards', () => {
    const faint = all.flatMap(({ at, drawn }) =>
      drawn
        .filter(([where, value]) => HAIRLINE.test(value) && !(where in NOT_A_FIELD))
        .map(([where]) => `${at} by ${where}`)
    )
    // A new text box, menu or date box lands here. Draw it in var(--border-field); if the box found
    // is a card or a row around it, say what it is in NOT_A_FIELD.
    expect(faint).toEqual([])
  })

  it('finds the fields: most controls in the app wear the token', () => {
    const outlined = all.filter(({ drawn }) => drawn.some(([, value]) => FIELD.test(value)))
    expect(all.length).toBeGreaterThan(300)
    expect(outlined.length).toBeGreaterThan(270)
  })

  it('names only boxes that are still there', () => {
    const met = new Set(all.flatMap(({ drawn }) => drawn.map(([where]) => where)))
    for (const box of Object.keys(NOT_A_FIELD)) expect(met).toContain(box)
  })
})

/** WCAG contrast between two colours written as #rrggbb. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, blue] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue
  }
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('the field outline can be seen on every ground, in every theme', () => {
  // A block that sets --card-bg gives the page its grounds: a theme, a variant of one such as
  // .instrument-deck, or the two looks of the public cards. Each sets an outline of its own.
  const grounded = files(SRC, /\.css$/).flatMap((file) =>
    rules(file)
      .filter((r) => /--card-bg\s*:/.test(r.body))
      .map((r) => [r.selector, r.body] as const)
  )
  const token = (body: string, name: string) =>
    new RegExp(`${name}\\s*:\\s*(#[0-9a-f]{6})\\b`, 'i').exec(body)?.[1]

  it('finds a block for every theme, the variant and the public cards', () => {
    for (const { id } of THEMES) {
      expect(grounded.map(([selector]) => selector)).toContain(`[data-theme='${id}']`)
    }
    expect(grounded.length).toBeGreaterThanOrEqual(THEMES.length + 3)
  })

  it.each(grounded)('%s', (_selector, body) => {
    const edge = token(body, '--border-field')
    expect(edge).toBeDefined()
    const weak = GROUNDS.map((ground) => [ground, token(body, ground)] as const)
      .filter((pair): pair is readonly [string, string] => pair[1] !== undefined)
      .map(([ground, colour]) => [ground, Math.round(contrast(edge!, colour) * 100) / 100] as const)
      .filter(([, ratio]) => ratio < MIN_EDGE)
    expect(weak).toEqual([])
  })
})
