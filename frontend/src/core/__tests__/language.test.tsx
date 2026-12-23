/**
 * The language a page is in (core/language.ts): English, or the one its address asks for in a build
 * that has it. The texts come first, and a page never waits for them longer than it can.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** A page just opened at `address`: every module new, as a load of it has them. */
async function pageAt(address: string) {
  window.history.replaceState(null, '', address)
  vi.resetModules()
  const page = await import('../language')
  const { language } = await import('../../../../shared/i18n/languages')
  const { formatNumber } = await import('../../../../shared/i18n/format')
  const { defineCopy } = await import('../../../../shared/i18n/copy')
  const texts = defineCopy('i18n:example', { save: 'Save' } as const)
  return { ...page, language, formatNumber, texts }
}

beforeEach(() => {
  document.documentElement.lang = 'en'
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.doUnmock('../../../../shared/i18n/testLanguage')
  vi.doUnmock('../translations')
  vi.resetModules()
  window.history.replaceState(null, '', '/')
})

describe('a page that opens', () => {
  it.each([
    '/',
    '/?demo=high',
    '/?language=',
    '/?language=en',
    '/?language=tlh',
    '/#x?language=hr',
  ])('at %s is in English, with nothing to wait for', async (address) => {
    const page = await pageAt(address)
    expect(page.startLanguage()).toBeUndefined()
    expect(page.language()).toBe('en')
    expect(document.documentElement.lang).toBe('en')
    expect(page.formatNumber(1234.5)).toBe('1,234.5')
  })

  it('is in the test language when its address asks for it', async () => {
    const page = await pageAt('/?demo=high&language=en-XA#settings')
    await page.startLanguage()
    expect(page.language()).toBe('en-XA')
    expect(page.texts.save).toBe('⟦Ŝàṽé··⟧')
    expect(page.formatNumber(1234.5)).toBe('1٬234٫5')
    // English underneath, for a screen reader.
    expect(document.documentElement.lang).toBe('en')
  })

  it('is in Croatian when its address asks for that, and says so to a screen reader', async () => {
    const page = await pageAt('/?language=hr')
    await page.startLanguage()
    expect(page.language()).toBe('hr')
    expect(page.formatNumber(1234.5)).toBe('1.234,5')
    expect(document.documentElement.lang).toBe('hr')
    // No Croatian for it yet.
    expect(page.texts.save).toBe('Save')
  })

  it.each(['en-XA', 'hr'])('is in English on production, also when asked for %s', async (asked) => {
    vi.stubEnv('MODE', 'production')
    const page = await pageAt(`/?language=${asked}`)
    expect(page.startLanguage()).toBeUndefined()
    expect(page.language()).toBe('en')
  })
})

describe('when a language’s texts do not come', () => {
  it('the page opens in English, and says why in the log', async () => {
    vi.doMock('../translations', () => {
      throw new TypeError('Failed to fetch dynamically imported module')
    })
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const page = await pageAt('/?language=hr')
    await expect(page.startLanguage()).resolves.toBeUndefined()
    expect(page.language()).toBe('en')
    expect(document.documentElement.lang).toBe('en')
    expect(log).toHaveBeenCalledOnce()
  })

  it('in three seconds, the page opens in English and changes over when they do', async () => {
    const waiting: ((texts: object) => void)[] = []
    vi.doMock('../translations', () => new Promise<object>((resolve) => waiting.push(resolve)))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const page = await pageAt('/?language=hr')
    vi.useFakeTimers()
    const opening = page.startLanguage()
    await vi.advanceTimersByTimeAsync(3000)
    await opening
    vi.useRealTimers()
    expect(page.language()).toBe('en')
    waiting.forEach((resolve) => {
      resolve({ translations: {} })
    })
    await vi.waitFor(() => {
      expect(page.language()).toBe('hr')
    })
  })
})

describe('what is on the page', () => {
  it('is written again when the language changes', async () => {
    const page = await pageAt('/')
    const host = document.createElement('div')
    const dispose = render(() => <p title={page.formatNumber(0.5)}>{page.texts.save}</p>, host)
    const shown = () => [host.textContent, host.querySelector('p')?.title]
    expect(shown()).toEqual(['Save', '0.5'])
    await page.openLanguage('en-XA')
    expect(shown()).toEqual(['⟦Ŝàṽé··⟧', '0٫5'])
    await page.openLanguage('en')
    expect(shown()).toEqual(['Save', '0.5'])
    dispose()
  })
})
