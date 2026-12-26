/**
 * The rules a text is held to (shared/i18n/catalogRules.ts), on invented ones. i18nCatalogs.test.ts
 * holds the app's own to them.
 */
import { describe, expect, it } from 'vitest'
import { englishProblems, translationProblems } from '../../../../shared/i18n/catalogRules'
import { ordinal, plural, select } from '../../../../shared/i18n/copy'
import type { Messages } from '../../../../shared/i18n/copy'

const ENGLISH = {
  title: 'Entries',
  from: 'Paid from {account}',
  count: plural({ one: '1 entry in {account}', other: '{n} entries in {account}' }),
  place: ordinal({ one: '{n}st', two: '{n}nd', few: '{n}rd', other: '{n}th' }),
  kept: select({ phone: 'Kept on this phone', browser: 'Kept in {browser}' }),
  brand: 'Token Circles',
} as const

const CROATIAN: Messages = {
  title: 'Stavke',
  from: 'Plaćeno s računa {account}',
  count: plural({
    one: '{n} stavka: {account}',
    few: '{n} stavke: {account}',
    other: '{n} stavki: {account}',
  }),
  place: ordinal({ other: '{n}.' }),
  kept: select({ phone: 'Na ovom telefonu', browser: 'U pregledniku {browser}' }),
  brand: 'Token Circles',
}

const notes = { sameAsEnglish: ['brand'] }

/** What is said of the Croatian with some of it changed. */
const problems = (changed: Record<string, unknown>, own = notes) =>
  translationProblems({ messages: { ...CROATIAN, ...changed } as Messages, ...own }, ENGLISH, 'hr')

describe('an English text', () => {
  it('passes as the app writes them', () => {
    expect(englishProblems(ENGLISH)).toEqual([])
    expect(englishProblems({ range: 'From 1–4 Nov, or {n} – all' })).toEqual([])
    expect(englishProblems({ body: 'Send names and values, like {"currency": "EUR"}.' })).toEqual(
      []
    )
    expect(englishProblems({ body: 'Send { "ids": [...] }, or { "all": true }.' })).toEqual([])
  })

  it.each([
    ['', 'title: empty'],
    ['  ', 'title: empty'],
    ['Entries ', 'title: a space at an edge'],
    ['Cafe\u0301', 'title: letters in two parts (not NFC)'],
    ['Your entries — all of them', 'title: an em dash'],
    ['Paid from {account-name}', 'title: a brace that is no {place}'],
    ['Paid from { account }', 'title: a brace that is no {place}'],
    ['Paid from {account', 'title: a brace that is no {place}'],
  ])('fails for "%s"', (title, problem) => {
    expect(englishProblems({ title })).toEqual([problem])
  })

  it('is read in every form and case', () => {
    expect(englishProblems({ kept: select({ phone: '', browser: 'In this browser' }) })).toEqual([
      'kept.phone: empty',
    ])
    expect(
      englishProblems({ count: plural({ one: '{n} entry ', other: '{n} — entries' }) })
    ).toEqual(['count.one: a space at an edge', 'count.other: an em dash'])
  })
})

describe('a translation', () => {
  it('passes when it says what its English says', () => {
    expect(problems({})).toEqual([])
  })

  it.each<[string, Record<string, unknown>, string[]]>([
    ['a text is missing', { title: undefined }, ['title: missing']],
    ['it has one too many', { extra: 'Višak' }, ['extra: the English has none']],
    [
      'a plain text stands for a count',
      { count: 'stavke' },
      ['count: not the kind of its English'],
    ],
    ['a place is lost', { from: 'Plaćeno s računa' }, ['from: places none, not {account}']],
    [
      'a place has another name',
      { from: 'Plaćeno s {racun}' },
      ['from: places {racun}, not {account}'],
    ],
    [
      'it counts as English does',
      { count: plural({ one: '{n} stavka: {account}', other: '{n} stavki: {account}' }) },
      ['count: has one, other, not few, one, other'],
    ],
    [
      'one form writes the number itself, which is wrong for 21',
      {
        count: plural({
          one: '1 stavka: {account}',
          few: '{n} stavke: {account}',
          other: '{n} stavki: {account}',
        }),
      },
      ['count.one: places {account}, not {account} {n}'],
    ],
    [
      'a case is missing',
      { kept: select({ phone: 'Na ovom telefonu' }) },
      ['kept: has phone, not browser, phone'],
    ],
    [
      'a case has the place of another',
      { kept: select({ phone: 'U pregledniku {browser}', browser: 'U pregledniku {browser}' }) },
      ['kept.phone: places {browser}, not none'],
    ],
    ['it says ti', { title: 'Tvoje stavke' }, ['title: says "tvoj*"']],
    ['it says ti in a sentence', { title: 'Ti si na redu' }, ['title: says "ti si"']],
    ['it is empty', { title: '' }, ['title: empty']],
  ])('fails when %s', (_when, changed, expected) => {
    expect(problems(changed)).toEqual(expected)
  })

  it('may keep the short form on a button, and a word that only starts like a banned one', () => {
    expect(problems({ title: 'Spremi' })).toEqual([])
    expect(problems({ title: 'Tijek novca' })).toEqual([])
    // "Those entries", not "you".
    expect(problems({ title: 'Ti unosi' })).toEqual([])
  })

  it('says where it is the English on purpose, and nowhere else', () => {
    expect(problems({ title: 'Entries' })).toEqual([
      'title: still English; say so in sameAsEnglish if it is meant',
    ])
    expect(problems({}, { sameAsEnglish: ['brand', 'title'] })).toEqual([
      'title: in sameAsEnglish, and is not the English',
    ])
  })
})
