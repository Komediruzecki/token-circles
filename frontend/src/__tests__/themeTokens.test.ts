/**
 * The theme contract (styles/themes/README.md): each theme sets every token, so a token written for
 * one theme only is an unset colour in the other three, and CSS drops the whole declaration that
 * reads it without a word.
 */
/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-regexp -- every path is under src/ or is
   the seal, and every pattern is made of token names from the stylesheets. */
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cssFiles, sheet, sourceFiles, SRC, THEMED, tokensIn } from './themeCss'

const shared = tokensIn('shared.css')
const names = (tokens: ReadonlyMap<string, string>) =>
  [...tokens.keys()].filter((name) => !shared.has(name)).sort()

const styles = cssFiles().map((file) => ({ file: relative(SRC, file), text: sheet(file) }))
const scripts = sourceFiles(/\.tsx?$/).map((file) => ({
  file: relative(SRC, file),
  text: readFileSync(file, 'utf8'),
}))
const everything = [...styles, ...scripts]
/** The seal is drawn as a string, for a page, a print and a mail, and reads and sets tokens too. */
const seal = readFileSync(`${SRC}/../../shared/prints/seal.ts`, 'utf8')

describe('the theme contract', () => {
  it('is the same in every theme', () => {
    const [first, ...others] = THEMED
    const expected = names(first!.tokens)
    expect(expected.length).toBeGreaterThan(130)
    for (const { id, tokens } of others) expect(names(tokens), id).toEqual(expected)
  })

  it('leaves what all themes share to shared.css', () => {
    for (const { id } of THEMED) {
      const own = tokensIn(`${id}.css`)
      expect(
        [...shared.keys()].filter((name) => own.has(name)),
        id
      ).toEqual([])
    }
  })

  it('holds no token that nothing reads', () => {
    const read = (name: string) => {
      const used = new RegExp(`var\\(\\s*${name}(?![\\w-])|['"\`]${name}['"\`]`)
      return used.test(seal) || everything.some(({ text }) => used.test(text))
    }
    // RetirementRedesign.tsx numbers its lifestyles.
    const numbered = /^--chart-lifestyle-\d$/
    const idle = [...new Set([...shared.keys(), ...THEMED[0]!.tokens.keys()])].filter(
      (name) => !numbered.test(name) && !read(name)
    )
    expect(idle).toEqual([])
  })

  it('sets every token a stylesheet reads without a fallback', () => {
    const set = new Set([...shared.keys(), ...THEMED[0]!.tokens.keys()])
    for (const { file, text } of everything) {
      const at = file.endsWith('.css') ? /(--[\w-]+)\s*:/g : /['"`](--[\w-]+)['"`]/g
      for (const [, name] of text.matchAll(at)) set.add(name!)
      for (const [, name] of text.matchAll(/@property\s+(--[\w-]+)/g)) set.add(name!)
    }
    for (const [, name] of seal.matchAll(/(--[\w-]+):/g)) set.add(name!)
    const unset = styles.flatMap(({ file, text }) =>
      [...text.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)]
        .filter(([, name]) => !set.has(name!))
        .map(([, name]) => `${file}: ${name}`)
    )
    expect([...new Set(unset)]).toEqual([])
  })
})
