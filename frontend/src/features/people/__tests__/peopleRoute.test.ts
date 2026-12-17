/**
 * People's addresses (peopleRoute.ts). A person has no page of their own any more: every link to
 * one opens People with that person's row open (`#people?person=<id>`), and the old `#people/<id>`
 * still does. The loan rows that name nobody are a row too: `#people?person=unnamed`, and the old
 * `#people/unnamed` page's address opens it. A guard keeps any link from pointing at either page
 * that is gone.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/, not
   supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  legacyPeopleRow,
  peopleRowOf,
  personHref,
  personIdOf,
  takePersonFromAddress,
  unnamedHref,
} from '../peopleRoute'

afterEach(() => {
  history.replaceState(null, '', '#')
})

describe('peopleRoute', () => {
  it('links to a person, and to the loan rows that name nobody, as People with that row open', () => {
    expect(personHref(12)).toBe('#people?person=12')
    expect(unnamedHref()).toBe('#people?person=unnamed')
  })

  it('reads the row an old address names: a person, or the loan rows that name nobody', () => {
    expect(legacyPeopleRow('#people')).toBeNull()
    expect(legacyPeopleRow('#people?person=4')).toBeNull()
    expect(legacyPeopleRow('#people/unnamed')).toBe('unnamed')
    expect(legacyPeopleRow('#people/unnamed?period=2026-12')).toBe('unnamed')
    expect(legacyPeopleRow('#people/7')).toBe(7)
    expect(legacyPeopleRow('#people/7?period=2026-12')).toBe(7)
    expect(legacyPeopleRow('#people/abc')).toBeNull()
    expect(legacyPeopleRow('#transactions')).toBeNull()
  })

  it('reads a row from text: a whole positive id, or unnamed', () => {
    expect(peopleRowOf('unnamed')).toBe('unnamed')
    expect(peopleRowOf('8')).toBe(8)
    expect(peopleRowOf('Unnamed')).toBeNull()
    expect(peopleRowOf('0')).toBeNull()
    expect(peopleRowOf(null)).toBeNull()
  })

  it('takes only whole positive ids', () => {
    expect(personIdOf('3')).toBe(3)
    expect(personIdOf('0')).toBeNull()
    expect(personIdOf('-2')).toBeNull()
    expect(personIdOf('1.5')).toBeNull()
    expect(personIdOf('x')).toBeNull()
    expect(personIdOf('')).toBeNull()
    expect(personIdOf(null)).toBeNull()
  })

  it('takes the person off the address once, keeping the rest of the query', () => {
    history.replaceState(null, '', '#people?period=2026-12&person=5')
    expect(takePersonFromAddress()).toBe(5)
    expect(window.location.hash).toBe('#people?period=2026-12')
    expect(takePersonFromAddress()).toBeNull()
  })

  it('takes the loan rows that name nobody off the address once', () => {
    history.replaceState(null, '', '#people?person=unnamed&period=2026-12')
    expect(takePersonFromAddress()).toBe('unnamed')
    expect(window.location.hash).toBe('#people?period=2026-12')
    expect(takePersonFromAddress()).toBeNull()
  })

  it('turns the old #people/unnamed page into #people with "Not named yet" open', () => {
    history.replaceState(null, '', '#people/unnamed')
    expect(takePersonFromAddress()).toBe('unnamed')
    expect(window.location.hash).toBe('#people')

    history.replaceState(null, '', '#people/unnamed?period=2026-11')
    expect(takePersonFromAddress()).toBe('unnamed')
    expect(window.location.hash).toBe('#people?period=2026-11')
  })

  it('turns the old #people/<id> into #people and opens that person', () => {
    history.replaceState(null, '', '#people/9?period=2026-11')
    expect(takePersonFromAddress()).toBe(9)
    expect(window.location.hash).toBe('#people?period=2026-11')

    history.replaceState(null, '', '#people/9')
    expect(takePersonFromAddress()).toBe(9)
    expect(window.location.hash).toBe('#people')
  })

  it('leaves every other address alone', () => {
    for (const hash of ['#people', '#transactions?person=3', '#counterparties']) {
      history.replaceState(null, '', hash)
      expect(takePersonFromAddress()).toBeNull()
      expect(window.location.hash).toBe(hash)
    }
  })
})

const SRC = resolve(__dirname, '../../..')

function sourceFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry !== '__tests__' && entry !== 'node_modules') sourceFiles(full, found)
    } else if (/\.(ts|tsx)$/.test(entry)) found.push(full)
  }
  return found
}

describe('links to a person', () => {
  it('never point at the person page that is gone (#people/<id>)', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(SRC)) {
      const text = readFileSync(file, 'utf8')
      // `#people/${id}` and `'#people/' + id` built a link to the old person page.
      if (/#people\/\$\{|['"`]#people\/['"`]\s*\+/.test(text)) offenders.push(relative(SRC, file))
    }
    expect(offenders).toEqual([])
  })

  it('never point at the page the loan rows without a person had (#people/unnamed)', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(SRC)) {
      // peopleRoute.ts names it only to read the old address; every link goes through unnamedHref.
      if (file.endsWith('peopleRoute.ts')) continue
      if (/['"`]#people\/unnamed/.test(readFileSync(file, 'utf8'))) {
        offenders.push(relative(SRC, file))
      }
    }
    expect(offenders).toEqual([])
  })
})
