/**
 * Only core/apiProfileScope.ts names the two keys a tab's profile is kept under.
 *
 * `currentProfileId` and `selectedProfileIds` are in localStorage, which every tab of the browser
 * shares. About thirty places read or wrote them directly, so a switch in one tab moved what every
 * other open tab read and wrote while it still showed its own profile. A tab keeps its own now,
 * through the functions of that one module; a direct read or write of either key elsewhere would
 * bring the old fault back for whatever it touches, so this reads the app's source for them.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from the app's
   own source folder, not supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '..')

function sources(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue
      out.push(...sources(path))
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(path)
    }
  }
  return out
}

/** Either key as a string: what a getItem, setItem or removeItem names. Comments say it in backticks. */
const KEY_LITERAL = /(['"])(currentProfileId|selectedProfileIds)\1/

/** The module that owns them. */
const OWNER = 'core/apiProfileScope.ts'

function offenders(): string[] {
  const found: string[] = []
  for (const file of sources(SRC)) {
    const rel = relative(SRC, file)
    if (rel === OWNER) continue
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        if (KEY_LITERAL.test(line)) found.push(`${rel}:${index + 1}: ${line.trim()}`)
      })
  }
  return found
}

describe("a tab's profile keys", () => {
  it('are named by core/apiProfileScope.ts alone', () => {
    expect(offenders()).toEqual([])
  })

  it('the check sees a direct read', () => {
    expect(KEY_LITERAL.test("localStorage.getItem('currentProfileId')")).toBe(true)
    expect(KEY_LITERAL.test('localStorage.setItem("selectedProfileIds", "[1]")')).toBe(true)
    expect(KEY_LITERAL.test('// the open one (`currentProfileId`)')).toBe(false)
  })
})
