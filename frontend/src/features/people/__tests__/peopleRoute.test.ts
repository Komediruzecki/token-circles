/**
 * People's addresses (peopleRoute.ts). A person has no page of their own any more: every link to
 * one opens People with that person's row open (`#people?person=<id>`), and the old `#people/<id>`
 * still does. A guard keeps any link from pointing at the person page that is gone.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/, not
   supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parsePeopleHash, personHref, personIdOf, takePersonFromAddress } from '../peopleRoute'

afterEach(() => {
  history.replaceState(null, '', '#')
})

describe('peopleRoute', () => {
  it('links to a person as People with their row open', () => {
    expect(personHref(12)).toBe('#people?person=12')
  })

  it('reads the list, the unnamed rows and the old person address', () => {
    expect(parsePeopleHash('#people')).toEqual({ view: 'list', legacyPersonId: null })
    expect(parsePeopleHash('#people?person=4')).toEqual({ view: 'list', legacyPersonId: null })
    expect(parsePeopleHash('#people/unnamed')).toEqual({ view: 'unnamed', legacyPersonId: null })
    expect(parsePeopleHash('#people/7')).toEqual({ view: 'list', legacyPersonId: 7 })
    expect(parsePeopleHash('#people/7?period=2026-12')).toEqual({
      view: 'list',
      legacyPersonId: 7,
    })
    expect(parsePeopleHash('#people/abc')).toEqual({ view: 'list', legacyPersonId: null })
    expect(parsePeopleHash('#transactions')).toEqual({ view: 'list', legacyPersonId: null })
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

  it('turns the old #people/<id> into #people and opens that person', () => {
    history.replaceState(null, '', '#people/9?period=2026-11')
    expect(takePersonFromAddress()).toBe(9)
    expect(window.location.hash).toBe('#people?period=2026-11')

    history.replaceState(null, '', '#people/9')
    expect(takePersonFromAddress()).toBe(9)
    expect(window.location.hash).toBe('#people')
  })

  it('leaves every other address alone', () => {
    for (const hash of [
      '#people',
      '#people/unnamed',
      '#transactions?person=3',
      '#counterparties',
    ]) {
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
})
