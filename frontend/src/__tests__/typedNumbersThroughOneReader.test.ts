/**
 * Every typed number goes through the one reader (core/typedNumber.ts).
 *
 * The app had seven readers with seven rules: "1.150" was 1150 in one field and 1.15 in the next,
 * and `<input type="number">` handed over 1.15 for it and nothing at all for "1.150,50". This scans
 * every source file with the TypeScript parser and fails on:
 *
 * - an `<input type="number">` anywhere but components/NumberField.tsx, which keeps it for years,
 *   ages and percentages and is a text field for money (`amount`);
 * - an `<input>` for a decimal (`inputmode="decimal"`) or a number whose own handlers read its text
 *   with `Number(`, `parseFloat(`, `parseInt(` or `.replace(`;
 * - `parseFloat(` or `Number.parseFloat(` on anything but a computed style, and a comma replaced by
 *   a point (`.replace(',', '.')`), outside the files below, each held at its count;
 * - `Number(text.trim())`, the hand-rolled reading of typed text, outside the files below.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/, not
   supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '..')

/** The one file that may draw a number field. */
const NUMBER_INPUTS = new Set(['components/NumberField.tsx'])

/**
 * Readings of numbers that are not typed into a field, and how many each file has: a goal an old
 * Dashboard kept as text, read as it read it; the local-first router's reads of stored rows,
 * queries and bodies, which are the Worker's to match; a housing cost as stored; and a Rent or Buy
 * setting an older version kept as text, read as that version read it.
 */
const KNOWN: Record<string, number> = {
  'core/savingsGoal.ts': 1,
  'core/storage/handlers/budgets.ts': 1,
  'core/storage/handlers/housing.ts': 1,
  'core/storage/handlers/people.ts': 1,
  'core/storage/handlers/reports.ts': 1,
  'core/storage/handlers/transactions.ts': 1,
  'features/Housing.tsx': 1,
  'features/calculatorsRedesign/RentBuyRedesign.tsx': 1,
}

/** Its own reader, and the import's, which reads statement files and is not a field's. */
const READERS = new Set(['core/typedNumber.ts', 'core/storage/handlers/importFlow.ts'])

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name !== '__tests__' && name !== 'fixtures') sourceFiles(path, out)
    } else if (
      /\.tsx?$/.test(name) &&
      !/\.(test|spec)\.tsx?$/.test(name) &&
      !name.endsWith('.d.ts')
    ) {
      out.push(path)
    }
  }
  return out
}

/** An attribute's text value: `type="number"` is "number", `type={'number'}` too. */
function attrText(attr: ts.JsxAttribute): string | null {
  const init = attr.initializer
  if (!init) return ''
  if (ts.isStringLiteral(init)) return init.text
  if (ts.isJsxExpression(init) && init.expression && ts.isStringLiteralLike(init.expression)) {
    return init.expression.text
  }
  return null
}

const HAND_READ = /\bNumber\(|\bparseFloat\(|\bparseInt\(|\.replace\(/
const STYLE_READ = /getComputedStyle|\bstyle\b|Style\b|scrollPadding|padding/i
const LOOSE_READ =
  /\bparseFloat\(|\bNumber\.parseFloat\(|\.replace\(\s*(['"]),\1\s*,|\.replace\(\/,\/g?\s*,/
const TRIMMED_READ = /\bNumber\([^()]*\.trim\(\)\)/

export interface Finding {
  where: string
  what: string
}

/** What is wrong in one file's source; `file` is its path under src/. */
export function findings(file: string, source: string): Finding[] {
  const out: Finding[] = []
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const line = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
  const visit = (node: ts.Node) => {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      if (node.tagName.getText(sf) === 'input') {
        const attrs = node.attributes.properties.filter(ts.isJsxAttribute)
        const named = (name: string) =>
          attrs.find((a) => a.name.getText(sf).toLowerCase() === name.toLowerCase())
        const type = named('type')
        const mode = named('inputmode')
        const isNumber = type !== undefined && attrText(type) === 'number'
        const isDecimal = mode !== undefined && attrText(mode) === 'decimal'
        if (isNumber && !NUMBER_INPUTS.has(file)) {
          out.push({ where: `${file}:${line(node)}`, what: 'type="number": use NumberField' })
        }
        if (isNumber || isDecimal) {
          for (const attr of attrs) {
            if (!/^on/i.test(attr.name.getText(sf))) continue
            if (HAND_READ.test(attr.getText(sf))) {
              out.push({
                where: `${file}:${line(attr)}`,
                what: `${attr.name.getText(sf)} reads the text itself: use core/typedNumber.ts`,
              })
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

/** How many loose readings of numbers a file's lines have. */
export function looseReadings(source: string): number {
  return source
    .split('\n')
    .filter((text) => (LOOSE_READ.test(text) && !STYLE_READ.test(text)) || TRIMMED_READ.test(text))
    .length
}

describe('typed numbers go through the one reader', () => {
  const files = sourceFiles(SRC).map((path) => ({
    file: relative(SRC, path).split('\\').join('/'),
    source: readFileSync(path, 'utf8'),
  }))

  it('has no number field outside NumberField, and no decimal field that reads its own text', () => {
    expect(files.flatMap(({ file, source }) => findings(file, source))).toEqual([])
    // Every source file is parsed here: longer than 5 seconds while every test file runs at once.
  }, 30_000)

  it('reads no typed text with parseFloat, Number(text.trim()) or a comma made a point', () => {
    const found = Object.fromEntries(
      files
        .filter(({ file }) => !READERS.has(file))
        .map(({ file, source }) => [file, looseReadings(source)] as const)
        .filter(([, count]) => count > 0)
    )
    expect(found).toEqual(KNOWN)
  })
})

describe('the guard itself', () => {
  it('finds a number field, and a decimal field that reads its own text', () => {
    const source = `
      export const A = () => <input type="number" value={1} />
      export const B = () => (
        <input type="text" inputmode="decimal" onInput={(e) => set(Number(e.currentTarget.value))} />
      )
      export const C = () => <input inputMode="decimal" onInput={(e) => set(e.currentTarget.value)} />
      export const D = () => <input type="range" onInput={(e) => set(Number(e.currentTarget.value))} />`
    expect(findings('features/Some.tsx', source).map((f) => f.where)).toEqual([
      'features/Some.tsx:2',
      'features/Some.tsx:4',
    ])
    expect(findings('components/NumberField.tsx', '<input type="number" />')).toEqual([])
  })

  it('counts parseFloat, a comma made a point and Number(text.trim()), not a style read', () => {
    expect(looseReadings('const n = parseFloat(text)')).toBe(1)
    expect(looseReadings("const n = Number(text.replace(',', '.'))")).toBe(1)
    expect(looseReadings('const n = Number(draft.trim())')).toBe(1)
    expect(looseReadings('const top = parseFloat(window.getComputedStyle(el).top)')).toBe(0)
    expect(looseReadings('const n = readAmount(text)')).toBe(0)
  })
})
