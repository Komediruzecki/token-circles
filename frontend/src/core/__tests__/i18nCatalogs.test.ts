/**
 * The app's own texts, held to the rules of shared/i18n/catalogRules.ts: the English of every
 * `<name>.messages.ts`, and each translation beside its English.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from the repo's
   own source folders, not supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { englishProblems, translationProblems } from '../../../../shared/i18n/catalogRules'
import { definedCopies, messageKind, registeredCatalogs } from '../../../../shared/i18n/copy'
import { LANGUAGES } from '../../../../shared/i18n/languages'
import type { Translated } from '../../../../shared/i18n/languages'

const REPO = join(import.meta.dirname, '..', '..', '..', '..')
const DIRS = ['frontend/src', 'packages', 'shared', 'worker/src']

// Each registers its texts as it loads.
const LOADED = import.meta.glob(
  [
    '../../**/*.messages*.ts',
    '../../../../{packages,shared}/**/*.messages*.ts',
    '../../../../worker/src/**/*.messages*.ts',
    '!**/node_modules/**',
  ],
  { eager: true }
)

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      return name === 'node_modules' || name === '__tests__' ? [] : sourceFiles(path)
    }
    return /(?<!\.test)\.tsx?$/.test(name) ? [relative(REPO, path)] : []
  })
}

const FILES = DIRS.flatMap((dir) => sourceFiles(join(REPO, dir))).filter((file) =>
  /\.messages(?:\.\w+)?\.ts$/.test(file)
)
const read = (file: string): string => readFileSync(join(REPO, file), 'utf8')
const idsIn = (file: string): string[] =>
  [...read(file).matchAll(/(?:defineCopy|registerCatalog)\(\s*'([^']+)'/g)].map((hit) => hit[1])

/** A language there are translations for: none that is only in a file's name. */
const isTranslated = (language: string): language is Translated =>
  language !== 'en' && (LANGUAGES as readonly string[]).includes(language)

const ENGLISH = FILES.filter((file) => file.endsWith('.messages.ts'))
const TRANSLATIONS = FILES.filter((file) => !file.endsWith('.messages.ts'))

describe('the English texts', () => {
  it('are all read here', () => {
    expect(ENGLISH.length).toBeGreaterThan(1)
    expect(Object.keys(LOADED)).toHaveLength(FILES.length)
  })

  // Anywhere else, nothing here would read them, and no translation would find them.
  it('are defined in a messages file, and translations are too', () => {
    const elsewhere = DIRS.flatMap((dir) => sourceFiles(join(REPO, dir))).filter(
      (file) =>
        !FILES.includes(file) &&
        !file.startsWith('shared/i18n/') &&
        /\b(?:defineCopy|registerCatalog)(?:<[^()]*>)?\(/.test(read(file))
    )
    expect(elsewhere).toEqual([])
  })

  it('have a name of their own, which their translations are found by', () => {
    const ids = ENGLISH.flatMap(idsIn)
    expect(new Set(ids).size).toBe(ids.length)
    expect([...definedCopies().keys()].sort()).toEqual([...ids].sort())
  })

  it('keep the rules', () => {
    const problems = [...definedCopies()].flatMap(([id, english]) =>
      englishProblems(english).map((problem) => `${id} ${problem}`)
    )
    expect(problems).toEqual([])
  })

  // Nothing can check the words inside one, so each needs a test of its own: name it here.
  it('are none of them a function', () => {
    const functions = [...definedCopies()].flatMap(([id, english]) =>
      Object.keys(english)
        .filter((name) => messageKind(english[name]) === 'function')
        .map((name) => `${id} ${name}`)
    )
    expect(functions).toEqual([])
  })
})

describe('the translations', () => {
  it('stand beside their English, under its name', () => {
    const wrong = TRANSLATIONS.filter((file) => {
      const [, stem, language] = /^(.*\.messages)\.(\w+)\.ts$/.exec(file) ?? []
      const english = `${stem}.ts`
      return !(
        ENGLISH.includes(english) &&
        idsIn(file).join() ===
          idsIn(english)
            .map((id) => `${id}.${language}`)
            .join()
      )
    })
    expect(wrong).toEqual([])
  })

  it('say what their English says, in every form their language has', () => {
    const problems = [...registeredCatalogs()].flatMap(([key, catalog]) => {
      const [, id, language] = /^(.*)\.(\w+)$/.exec(key) ?? []
      const english = definedCopies().get(id)
      if (english === undefined || !isTranslated(language)) return [`${key}: has no English`]
      return translationProblems(catalog, english, language).map((problem) => `${key} ${problem}`)
    })
    expect(problems).toEqual([])
  })
})
