/**
 * The texts' layer (shared/i18n/copy.ts): what a screen reads, in English, in a translation, and
 * where a translation has a hole.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { defineCopy, ordinal, plural, registerCatalog, select } from '../../../../shared/i18n/copy'
import { resetLanguageForTests, withLanguage } from '../../../../shared/i18n/testing'
import type { Translation } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Entries',
  from: 'Paid from {account}',
  share: '{part} of {whole}',
  count: plural({ one: '{n} entry', other: '{n} entries' }),
  countIn: plural({ one: '{n} entry in {account}', other: '{n} entries in {account}' }),
  day: ordinal({ one: '{n}st', two: '{n}nd', few: '{n}rd', other: '{n}th' }),
  keep: select({ phone: 'Keep it on this phone', browser: 'Keep it in this browser' }),
  due: select({ past: 'Was due on {date}.', next: 'Due on {date}.' }),
  every: (months: number) => (months === 1 ? 'every month' : `every ${months} months`),
} as const
type EntryMessages = typeof EN

const ENTRIES = defineCopy('i18n:test-entries', EN)

const HR = {
  title: 'Stavke',
  from: 'Plaćeno s računa {account}',
  share: '{part} od {whole}',
  count: plural({ one: '{n} stavka', few: '{n} stavke', other: '{n} stavki' }),
  countIn: plural({
    one: '{n} stavka, račun {account}',
    few: '{n} stavke, račun {account}',
    other: '{n} stavki, račun {account}',
  }),
  day: ordinal({ other: '{n}.' }),
  keep: select({ phone: 'Zadržite na ovom telefonu', browser: 'Zadržite u ovom pregledniku' }),
  due: select({ past: 'Dospjelo {date}', next: 'Dospijeva {date}' }),
  every: (months: number) => (months === 1 ? 'svaki mjesec' : `svakih ${months} mjeseci`),
} satisfies Translation<EntryMessages>

/** A translation a cast let through with holes in it, as only a cast can. */
const broken = (messages: Record<string, unknown>) =>
  messages as unknown as Translation<EntryMessages>

afterEach(resetLanguageForTests)

describe('in English', () => {
  it('a text is read as it is written, and one with a value as a function of it', () => {
    expect(ENTRIES.title).toBe('Entries')
    expect(ENTRIES.from({ account: 'Wallet' })).toBe('Paid from Wallet')
    expect(ENTRIES.share({ part: 3, whole: 1234 })).toBe('3 of 1234')
  })

  it('a count takes its form, and is written as the caller asks', () => {
    expect([0, 1, 2, 1250].map((n) => ENTRIES.count(n))).toEqual([
      '0 entries',
      '1 entry',
      '2 entries',
      '1250 entries',
    ])
    expect(ENTRIES.count(1250, { n: '1,250' })).toBe('1,250 entries')
    expect(ENTRIES.countIn(1, { account: 'Wallet' })).toBe('1 entry in Wallet')
  })

  it('a place in a row has its ending', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map((n) => ENTRIES.day(n))).toEqual(
      '1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 31st'.split(' ')
    )
  })

  it('a choice is a whole sentence, with its values', () => {
    expect(ENTRIES.keep('phone')).toBe('Keep it on this phone')
    expect(ENTRIES.due('next', { date: '4 Nov' })).toBe('Due on 4 Nov.')
    expect(ENTRIES.every(3)).toBe('every 3 months')
  })

  it('a value with a brace in it is never read as a place for another', () => {
    expect(ENTRIES.share({ part: '{whole}', whole: 'all' })).toBe('{whole} of all')
  })

  it('a translation that is there changes nothing', () => {
    registerCatalog('i18n:test-entries.hr', HR)
    expect(ENTRIES.title).toBe('Entries')
  })
})

describe('in a translation', () => {
  it('every kind of text is read from it', () => {
    registerCatalog('i18n:test-entries.hr', HR)
    withLanguage('hr', () => {
      expect(ENTRIES.title).toBe('Stavke')
      expect(ENTRIES.from({ account: 'Tekući' })).toBe('Plaćeno s računa Tekući')
      expect([1, 2, 5, 11, 21, 22, 25].map((n) => ENTRIES.count(n))).toEqual([
        '1 stavka',
        '2 stavke',
        '5 stavki',
        '11 stavki',
        '21 stavka',
        '22 stavke',
        '25 stavki',
      ])
      expect(ENTRIES.day(3)).toBe('3.')
      expect(ENTRIES.keep('browser')).toBe('Zadržite u ovom pregledniku')
      expect(ENTRIES.due('past', { date: '4. stu' })).toBe('Dospjelo 4. stu')
      expect(ENTRIES.every(6)).toBe('svakih 6 mjeseci')
    })
  })

  it('what it lacks is read in English, one text at a time', () => {
    registerCatalog('i18n:test-entries.hr', broken({ title: 'Stavke' }))
    withLanguage('hr', () => {
      expect(ENTRIES.title).toBe('Stavke')
      expect(ENTRIES.from({ account: 'Wallet' })).toBe('Paid from Wallet')
      // By English rules: Croatian's would make the English 2 a "2th".
      expect([1, 2, 3, 21].map((n) => ENTRIES.day(n))).toEqual(['1st', '2nd', '3rd', '21st'])
      expect(ENTRIES.count(21)).toBe('21 entries')
    })
  })

  it('a text of another kind, a missing case and a missing form are no crash', () => {
    registerCatalog(
      'i18n:test-entries.hr',
      broken({
        ...HR,
        title: plural({ other: '{n}' }),
        keep: select({ phone: 'Zadržite na ovom telefonu' }),
        count: plural({ other: '{n} stavki' }),
      })
    )
    withLanguage('hr', () => {
      expect(ENTRIES.title).toBe('Entries')
      expect(ENTRIES.keep('browser')).toBe('Keep it in this browser')
      expect(ENTRIES.count(1)).toBe('1 stavki')
    })
  })

  it('a text whose English changed since is read in English until it is translated again', () => {
    registerCatalog('i18n:test-entries.hr', HR, { stale: ['title'] })
    withLanguage('hr', () => {
      expect(ENTRIES.title).toBe('Entries')
      expect(ENTRIES.keep('phone')).toBe('Zadržite na ovom telefonu')
    })
  })

  it('a screen without one is read in English', () => {
    expect(withLanguage('hr', () => ENTRIES.title)).toBe('Entries')
  })
})

describe('the types refuse', () => {
  it('a translation with a text missing, one too many, or of the wrong kind', () => {
    const { title: _title, ...rest } = HR(
      // @ts-expect-error a translation without `title` is not whole
      rest satisfies Translation<EntryMessages>
    )(
      // @ts-expect-error `count` is a plural in English, so it is one here
      { ...HR, count: '{n} stavki' } satisfies Translation<EntryMessages>
    )(
      // @ts-expect-error English has no `extra`
      { ...HR, extra: 'Višak' } satisfies Translation<EntryMessages>
    )
    expect(Object.keys(ENTRIES)).toEqual(Object.keys(EN))
  })

  it('a value the text has no place for, or one left out', () => {
    // @ts-expect-error the place is `account`
    expect(ENTRIES.from({ wallet: 'Wallet' })).toBe('Paid from {account}')
    // @ts-expect-error `countIn` needs its account
    expect(ENTRIES.countIn(2)).toBe('2 entries in {account}')
    // @ts-expect-error there is no such case
    expect(ENTRIES.keep('watch')).toBe('')
    // @ts-expect-error it takes a value, so it is no string
    const text: string = ENTRIES.from
    expect(typeof text).toBe('function')
  })

  it('an id or a language nobody planned', () => {
    // @ts-expect-error an id is written `i18n:<name>`
    expect(defineCopy('entries', { title: 'Entries' }).title).toBe('Entries')
    // @ts-expect-error there is no Klingon
    registerCatalog('i18n:test-entries.xx', HR)
    expect(withLanguage('hr', () => ENTRIES.title)).toBe('Entries')
  })
})
