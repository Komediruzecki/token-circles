/**
 * A text is read when it is drawn, not while its module loads.
 *
 * `const TABS = [{ label: ENTRIES.title }]` at the top of a file reads the title once, before the
 * page knows its language, and it stays English for good (shared/i18n/copy.ts). In English nothing
 * looks wrong, so this reads the source for it. Written `get label() { return ENTRIES.title }`, or
 * with the list inside the component, it is read each time. A number, a date or a month's name
 * written while a module loads stays as it was too.
 *
 * What it cannot see is a function of another file that reads a text and is called as this one loads,
 * nor a format reached through a table or a choice: `FORMATS.money(5)`, `big ? formatNumber : write`.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from the repo's
   own source folders, not supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const REPO = join(import.meta.dirname, '..', '..', '..')
const DIRS = ['frontend/src', 'packages', 'shared', 'worker/src']
const WRITERS = /^shared\/(?:i18n\/format|dateFormat)\.ts$/

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      return name === '__tests__' || name === 'node_modules' ? [] : sources(path)
    }
    return /\.tsx?$/.test(name) && !/\.(?:test\.tsx?|d\.ts)$/.test(name) ? [path] : []
  })
}

const parsed = (file: string, source: string): ts.SourceFile =>
  ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )

/** An expression without what only TypeScript or a reader sees: brackets, `as`, `satisfies`, `!`. */
function bare(node: ts.Expression): ts.Expression {
  const wrapped =
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
  return wrapped ? bare(node.expression) : node
}

/** What a file names at its top: `const NAME = value`. */
const namedAtTop = (tree: ts.SourceFile): [name: string, value: ts.Expression][] =>
  tree.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) =>
      statement.declarationList.declarations.flatMap(({ name, initializer }) =>
        ts.isIdentifier(name) && initializer
          ? [[name.text, bare(initializer)] as [string, ts.Expression]]
          : []
      )
    )

/** The texts a file defines: `const ENTRIES = defineCopy(…)`. */
const copiesIn = (file: string, source: string): string[] =>
  namedAtTop(parsed(file, source))
    .filter(([, value]) => ts.isCallExpression(value) && isNamed(value.expression, ['defineCopy']))
    .map(([name]) => name)

const isNamed = (node: ts.Expression, names: Iterable<string>): boolean =>
  ts.isIdentifier(node) && [...names].includes(node.text)

/** The functions beside the formats that say the same in every language. */
const IN_NO_LANGUAGE = new Set(['calendarDay', 'currencyDigits', 'dayOfMoment', 'parseMoment'])

/** What a file exports that writes, or sorts, in the language of the moment (shared/i18n/format.ts). */
const writersIn = (source: string): string[] =>
  [...source.matchAll(/^export (?:const|function) (\w+)/gm)]
    .map((hit) => hit[1]!)
    .filter((name) => !IN_NO_LANGUAGE.has(name))

/** The methods of a list or a text that call what they are given at once. */
const AT_ONCE =
  /^(?:every|filter|find|findIndex|flatMap|forEach|from|map|reduce|replace|replaceAll|some|sort|toSorted)$/

/** Solid's that run what they are given at once, and once. A memo runs again in another language. */
const ONCE = ['batch', 'createRoot', 'untrack']

/** The lines of a file that take a text from one of `copies`, or ask a writer, as the file loads. */
function readOnLoad(
  file: string,
  source: string,
  copies: ReadonlySet<string>,
  writers: ReadonlySet<string> = new Set()
): string[] {
  const tree = parsed(file, source)
  const found = new Set<string>()
  const texts = new Set(copiesIn(file, source))
  const writing = new Set<string>()
  const wholeFiles = new Set<string>()
  const functions = new Map<string, ts.Node>()

  for (const node of tree.statements) {
    if (ts.isFunctionDeclaration(node) && node.name) functions.set(node.name.text, node)
    if (!ts.isImportDeclaration(node)) continue
    const names = node.importClause?.namedBindings
    if (names && ts.isNamespaceImport(names)) wholeFiles.add(names.name.text)
    if (names && ts.isNamedImports(names)) {
      for (const { name, propertyName } of names.elements) {
        const theirs = (propertyName ?? name).text
        if (copies.has(theirs)) texts.add(name.text)
        if (writers.has(theirs)) writing.add(name.text)
      }
    }
  }
  for (const [name, value] of namedAtTop(tree))
    if (ts.isFunctionLike(value)) functions.set(name, value)

  /** Whether this is one of `here`, or one of `theirs` through everything a file exports. */
  const isOneOf = (
    expression: ts.Expression,
    here: ReadonlySet<string>,
    theirs: ReadonlySet<string>
  ): boolean => {
    const node = bare(expression)
    return (
      isNamed(node, here) ||
      (ts.isPropertyAccessExpression(node) &&
        isNamed(node.expression, wholeFiles) &&
        theirs.has(node.name.text))
    )
  }
  const isTexts = (node: ts.Expression): boolean => isOneOf(node, texts, copies)
  const isWriter = (node: ts.Expression): boolean => isOneOf(node, writing, writers)

  const report = (node: ts.Node): void => {
    const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree))
    found.add(`${file}:${line + 1}: ${source.split('\n')[line].trim()}`)
  }

  /** What a call runs before the file has loaded: itself, and what it is handed to run at once. */
  const ranBy = ({ expression, arguments: given }: ts.CallExpression): ts.Expression[] => {
    const callee = bare(expression)
    const atOnce =
      isNamed(callee, ONCE) ||
      (ts.isPropertyAccessExpression(callee) && AT_ONCE.test(callee.name.text))
    return [callee, ...(atOnce ? given.map(bare) : [])]
  }
  /** Those of them that are written in this file. */
  const calledBy = (call: ts.CallExpression): ts.Node[] =>
    ranBy(call).flatMap((node) => {
      if (ts.isFunctionLike(node)) return [node]
      return (ts.isIdentifier(node) && functions.get(node.text)) || []
    })

  const entered = new Set<ts.Node>()
  const visit = (node: ts.Node): void => {
    // What is in a function runs when it is called, and a getter when it is asked.
    if (ts.isFunctionLike(node)) return
    if (ts.isVariableDeclaration(node) && node.initializer && isTexts(node.initializer)) {
      // A second name for the texts reads none of them yet. `const { title } = ENTRIES` does.
      if (ts.isIdentifier(node.name)) texts.add(node.name.text)
      else report(node)
      return
    }
    if (ts.isVariableDeclaration(node) && node.initializer && isWriter(node.initializer)) {
      if (ts.isIdentifier(node.name)) writing.add(node.name.text)
      return
    }
    const taken =
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node) ||
      ts.isSpreadAssignment(node)
    if (taken && isTexts(node.expression)) report(node)
    if (ts.isCallExpression(node)) {
      if (node.arguments.some(isTexts) || ranBy(node).some(isWriter)) report(node)
      for (const called of calledBy(node)) {
        if (entered.has(called)) continue
        entered.add(called)
        ts.forEachChild(called, visit)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return [...found]
}

describe('a text', () => {
  it('is never read while its module loads', () => {
    const files = DIRS.flatMap((dir) => sources(join(REPO, dir))).map((path) => ({
      name: relative(REPO, path),
      source: readFileSync(path, 'utf8'),
    }))
    const copies = new Set(
      files
        .filter(({ source }) => source.includes('defineCopy'))
        .flatMap(({ name, source }) => copiesIn(name, source))
    )
    expect(copies).toContain('APPEARANCE')
    const writers = new Set(
      files.filter(({ name }) => WRITERS.test(name)).flatMap(({ source }) => writersIn(source))
    )
    expect(writers).toContain('formatMoney')
    expect(writers).toContain('monthNames')
    const using = files.filter(({ source }) =>
      [...copies, ...writers].some((name) => source.includes(name))
    )
    expect(using.flatMap(({ name, source }) => readOnLoad(name, source, copies, writers))).toEqual(
      []
    )
  }, 60_000)

  const FROM = "import { ENTRIES } from './entries.messages'\n"

  it.each([
    ['in a list', 'const TABS = [{ label: ENTRIES.title }]'],
    ['by its name', "const title = ENTRIES['title']"],
    ['with its values', 'const none = ENTRIES.count(0)'],
    ['with all the others', 'const ALL = { ...ENTRIES }'],
    ['taken apart', 'const { title } = ENTRIES'],
    ['as an argument', 'register(ENTRIES.title)'],
    ['past what TypeScript is told', 'const title = (ENTRIES as Texts)!.title'],
    ['by a function that gets them all', 'const ALL = Object.values(ENTRIES)'],
    ['in a list that is made there', "const TABS = ['a'].map(() => ENTRIES.title)"],
    ['in a function called on the spot', 'const TABS = (() => [ENTRIES.title])()'],
    ['in a root of its own', 'const state = createRoot(() => createSignal(ENTRIES.title))'],
    ['in what is run untracked', 'const title = untrack(() => ENTRIES.title)'],
    ['in what replaces a word', 'const line = LINE.replace(/title/, () => ENTRIES.title)'],
  ])('read on load is found %s', (_how, line) => {
    expect(readOnLoad('Entries.tsx', FROM + line, new Set(['ENTRIES']))).toEqual([
      `Entries.tsx:2: ${line}`,
    ])
  })

  it('is found under another name', () => {
    const page = "import { ENTRIES as TEXTS } from '../entries'\nconst title = TEXTS.title"
    expect(readOnLoad('Entries.tsx', page, new Set(['ENTRIES']))).toHaveLength(1)
  })

  it('is found under a second name for the same texts, as the checks in shared/ have one', () => {
    const page = `${FROM}const M = ENTRIES\nconst CHECK = { missing: M.title }`
    expect(readOnLoad('Entries.ts', page, new Set(['ENTRIES']))).toEqual([
      'Entries.ts:3: const CHECK = { missing: M.title }',
    ])
  })

  it('is found through everything a file exports', () => {
    const page = "import * as T from './entries.messages'\nconst title = T.ENTRIES.title"
    expect(readOnLoad('Entries.ts', page, new Set(['ENTRIES']))).toHaveLength(1)
  })

  it.each([
    "export const ENTRIES = defineCopy('entries', EN)",
    "export const ENTRIES: Copy<Texts> =\n  defineCopy<Texts>('entries', EN)",
    "const ENTRIES = /* @__PURE__ */ defineCopy('entries', EN)\nexport { ENTRIES }",
  ])('is found in the file that defines it: %s', (definition) => {
    const page = `${definition}\nexport const title = ENTRIES.title`
    expect(copiesIn('entries.ts', page)).toEqual(['ENTRIES'])
    expect(readOnLoad('entries.ts', page, new Set())).toHaveLength(1)
  })

  it.each([
    'function tabs() { return [ENTRIES.title] }\nconst TABS = tabs()',
    'const tab = (id) => ENTRIES[id]\nconst TABS = IDS.map(tab)',
  ])('is found in a function of the file that is called as it loads: %s', (lines) => {
    expect(readOnLoad('Entries.ts', FROM + lines, new Set(['ENTRIES']))).toHaveLength(1)
  })

  const FORMATS = new Set(['monthNames', 'monthName', 'formatMoney', 'compareText'])

  it.each([
    ['', 'const MONTHS = monthNames()'],
    [' through everything a file exports', 'const MONTHS = D.monthNames()'],
    [' under a second name', "const NONE = money(0, 'EUR')"],
    [' handed to a list', 'const MONTHS = DATES.map(monthName)'],
    [' handed to a list from everything', 'const MONTHS = DATES.map(D.monthName)'],
    [' in the order of names', 'const SORTED = NAMES.toSorted(compareText)'],
    [' in a comparison', 'NAMES.sort((a, b) => compareText(a.name, b.name))'],
  ])('has numbers, dates and names in it, which stay in the first language too%s', (_how, line) => {
    const page = [
      "import { compareText, formatMoney, monthName, monthNames } from '../formats'",
      "import * as D from '../dateFormat'",
      'const money = formatMoney',
      line,
    ].join('\n')
    expect(readOnLoad('Months.ts', page, new Set(), FORMATS)).toEqual([`Months.ts:4: ${line}`])
  })

  it.each([
    'const money = formatMoney',
    'const COLUMN = { write: formatMoney }',
    'const months = () => monthNames()',
    'const column = withFormat(formatMoney)',
    'const sorted = createMemo(() => names().toSorted(compareText))',
  ])('may hand a format on: %s', (line) => {
    const page = `import { compareText, formatMoney, monthNames } from '../formats'\n${line}`
    expect(readOnLoad('Months.ts', page, new Set(), FORMATS)).toEqual([])
  })

  it('knows a format by what its file exports, whatever it is called', () => {
    const file = [
      'export const shortSymbol = (currency: string): string => currency',
      'export function compareText(a: string, b: string): number {',
      'export function parseMoment(value: unknown): Date {',
      "export type DateStyle = 'day'",
      'const parts = 1',
    ].join('\n')
    expect(writersIn(file)).toEqual(['shortSymbol', 'compareText'])
  })

  it.each([
    'export const Entries = () => <h2>{ENTRIES.title}</h2>',
    'const TABS = [{ get label() { return ENTRIES.title } }]',
    'const tabs = () => [{ label: ENTRIES.title }]',
    'const PAGES = { entries: ENTRIES }',
    'export { ENTRIES }',
    'const M = ENTRIES',
    'function title() { return ENTRIES.title }',
    'const tabs = createMemo(() => [ENTRIES.title])',
    'const state = createRoot(() => createMemo(() => ENTRIES.title))',
  ])('may be read later: %s', (line) => {
    expect(readOnLoad('Entries.tsx', FROM + line, new Set(['ENTRIES']))).toEqual([])
  })
})
