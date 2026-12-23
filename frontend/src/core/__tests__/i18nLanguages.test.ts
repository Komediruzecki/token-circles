/** Which language is written in, and which one a device's own list asks for. */
import { afterEach, describe, expect, it } from 'vitest'
import { intlTag, language, languageOf, readLanguageFrom } from '../../../../shared/i18n/languages'
import { resetLanguageForTests, withLanguage } from '../../../../shared/i18n/testing'
import type { AnyLanguage } from '../../../../shared/i18n/languages'

afterEach(resetLanguageForTests)

describe('the language now', () => {
  it('is English until something says otherwise, and asked for at every read', () => {
    expect(language()).toBe('en')
    let now: AnyLanguage = 'hr'
    const undo = readLanguageFrom(() => now)
    expect(language()).toBe('hr')
    now = 'en-XA'
    expect(language()).toBe('en-XA')
    undo()
    expect(language()).toBe('en')
  })

  it('is put back after a piece of work, one that fails or waits too', async () => {
    expect(() =>
      withLanguage('hr', () => {
        throw new Error('no')
      })
    ).toThrow('no')
    expect(language()).toBe('en')
    const waiting = withLanguage('hr', async () => {
      await Promise.resolve()
      return language()
    })
    expect(await waiting).toBe('hr')
    expect(language()).toBe('en')
  })

  it('is English to Intl in the test language', () => {
    expect([intlTag('en'), intlTag('hr'), intlTag('en-XA')]).toEqual(['en', 'hr', 'en'])
  })
})

describe('the language a list of tags asks for', () => {
  it.each([
    [['hr-HR', 'en-US'], 'hr'],
    [['HR'], 'hr'],
    [['hr_HR'], 'hr'],
    [['de-DE', 'hr'], 'hr'],
    [['en-GB', 'hr'], 'en'],
    [['de', 'fr'], 'en'],
    [['', ' ', '*', 'x'.repeat(10_000)], 'en'],
    [[], 'en'],
  ] as const)('of %j is %s where Croatian is offered', (tags, expected) => {
    expect(languageOf(tags, ['en', 'hr'])).toBe(expected)
  })

  it('is English where Croatian is not', () => {
    expect(languageOf(['hr-HR'], ['en'])).toBe('en')
  })

  it('is the test language only where that is offered, and only by its whole name', () => {
    expect(languageOf(['en-XA'], ['en'])).toBe('en')
    expect(languageOf(['en-XA'], ['en', 'en-XA'])).toBe('en-XA')
    expect(languageOf(['en-GB'], ['en', 'en-XA'])).toBe('en')
  })
})
