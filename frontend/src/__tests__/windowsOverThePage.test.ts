/**
 * What every window over the page does alike.
 *
 * It shuts when the ground beside it is pressed, and `pressBeside` (utils/pressBeside.ts) says what such a press
 * is. The browser clicks the ground for a text selected in the window and let go beside it, too: some thirty
 * windows asked for the click's target alone and shut on that, with what was typed in them. So a ground (an
 * element with something in it, named overlay, veil, backdrop or scrim by its class) has no `onClick` of its own,
 * and nothing asks whether a click was on `currentTarget`. A scrim beside its window, with nothing in it, is
 * never clicked by such a press.
 *
 * It holds the page behind it (`useSheetViewport`), for as long as its own page is on screen. One that is put
 * into <body> isn't hidden with its page, and says so.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/, not
   taken from input. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'

const SRC = join(__dirname, '..')

/** Files that shut on a plain click, with the reason. */
const PLAIN: Record<string, string> = {
  'features/whereItWent/builder/BottomSheet.tsx':
    "the sheets of the two cards' makers on a phone: nothing in them is selected with a mouse",
}

/** Windows whose page is held by something else. */
const HELD: Record<string, string> = {
  'components/onboarding/OnboardingWizard.tsx': 'App.tsx holds the page while the setup is open',
  'components/UpdatingOverlay.tsx': 'covers a page that is about to load again',
  'features/whereItWent/builder/BottomSheet.tsx': "the cards' views hold it (anySheetOpen)",
}

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : files(path)
    return entry.name.endsWith('.tsx') ? [path] : []
  })

interface Tag {
  name: string
  /** Its attributes, as they are written. */
  said: Map<string, string>
  /** Something stands in it. */
  holds: boolean
  at: string
}

const parsed = files(SRC).map((path) => {
  const file = relative(SRC, path)
  const text = readFileSync(path, 'utf8')
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const line = (node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1
  const tags: Tag[] = []
  /** Places that compare a click's target with the element it is heard on. */
  const compared: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
      tags.push({
        name: node.tagName.getText(),
        said: new Map(
          node.attributes.properties
            .filter(ts.isJsxAttribute)
            .map((one) => [one.name.getText(), one.initializer?.getText() ?? ''])
        ),
        holds: ts.isJsxOpeningElement(node),
        at: `${file}:${line(node)}`,
      })
    if (
      ts.isBinaryExpression(node) &&
      /\.target$/.test(node.left.getText()) &&
      /\.currentTarget$/.test(node.right.getText())
    )
      compared.push(`${file}:${line(node)}`)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return { file, text, tags, compared }
})

const but = (known: Record<string, string>) => (at: string) => !(at.split(':')[0] in known)

it('reads the whole app', () => {
  expect(parsed.length).toBeGreaterThan(300)
  expect(parsed.flatMap(({ tags }) => tags).length).toBeGreaterThan(5000)
})

it('shuts on a press beside it, never on one that began in it or ended there', () => {
  const plain = parsed.flatMap(({ tags, compared }) => [
    ...compared,
    ...tags
      .filter(
        ({ holds, said }) =>
          holds &&
          said.has('onClick') &&
          /overlay|veil|backdrop|scrim/i.test(said.get('class') ?? '')
      )
      .map(({ at }) => at),
  ])
  expect(plain.filter(but(PLAIN))).toEqual([])
  // One that was put right goes off the list.
  for (const file of Object.keys(PLAIN)) expect(plain.join()).toContain(file)
})

it('holds the page behind it', () => {
  const free = parsed
    .filter(
      ({ text, tags }) =>
        tags.some(({ said }) => said.has('aria-modal')) && !text.includes('useSheetViewport(')
    )
    .map(({ file }) => file)
  expect(free.filter(but(HELD))).toEqual([])
  for (const file of Object.keys(HELD)) expect(free).toContain(file)
})

it('says that it lies over all pages when it is put into the body', () => {
  const silent = parsed
    .filter(
      ({ text, tags }) =>
        tags.some(({ name }) => name === 'Portal') &&
        text.includes('useSheetViewport(') &&
        !text.includes('overPages:')
    )
    .map(({ file }) => file)
  expect(silent).toEqual([])
})
