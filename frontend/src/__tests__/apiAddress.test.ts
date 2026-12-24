/**
 * The app reaches its API through apiFetch, never with a plain `fetch('/api/…')`.
 *
 * On a deployed site the API has an address of its own (VITE_API_URL, api.<domain>), and the page's
 * own address answers 404 for /api. A relative path given to `fetch` therefore works wherever both
 * share one address, which is every test and every local run, and fails for everybody else. That is
 * how "Restore backup" while signed in, and moving data between this browser and the account, came
 * to fail on every deployed build until 6.0.3. apiFetch puts the API's address in front, and also
 * gives a request its deadline, the time zone, and the local database in this browser's mode.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/, not
   supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '..')

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path)
    return /\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [path] : []
  })
}

/** `fetch`, `window.fetch` and `globalThis.fetch`: the browser's own. */
function isPlainFetch(callee: ts.Expression): boolean {
  if (ts.isIdentifier(callee)) return callee.text === 'fetch'
  return (
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'fetch' &&
    ts.isIdentifier(callee.expression) &&
    ['window', 'globalThis', 'self'].includes(callee.expression.text)
  )
}

/** What the address starts with, when it is written in the call. */
function startOf(address: ts.Expression | undefined): string {
  if (!address) return ''
  if (ts.isStringLiteralLike(address)) return address.text
  if (ts.isTemplateExpression(address)) return address.head.text
  if (ts.isBinaryExpression(address)) return startOf(address.left)
  if (ts.isNewExpression(address)) return startOf(address.arguments?.[0])
  return ''
}

function plainApiCalls(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && isPlainFetch(node.expression)) {
      if (/^\/?api(?:\/|$)/.test(startOf(node.arguments[0]))) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart())
        found.push(`${file}:${line + 1}`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

describe('requests to the API', () => {
  it('all go through apiFetch, which knows its address', () => {
    const files = sources(SRC)
    expect(files.length).toBeGreaterThan(500)
    expect(
      files.flatMap((path) => plainApiCalls(relative(SRC, path), readFileSync(path, 'utf8')))
    ).toEqual([])
    // It parses every source file: seconds on a busy machine.
  }, 30_000)

  it.each([
    ["fetch('/api/import', { method: 'POST' })", 1],
    ['window.fetch(`/api/profiles/${id}`)', 1],
    ["globalThis.fetch('/api/' + path)", 1],
    ["fetch(new URL('/api/export', location.href))", 1],
    ["apiFetch('/api/import')", 0],
    ['fetch(`${API}/api/plans`)', 0],
    ["fetch('/version.json')", 0],
    ["fetch('/apiary')", 0],
  ])('%s', (code, calls) => {
    expect(plainApiCalls('sample.ts', code)).toHaveLength(calls)
  })
})
