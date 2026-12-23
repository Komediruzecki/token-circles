/**
 * The language this page is in.
 *
 * English, unless its address asks for another: `?language=hr` or `?language=en-XA`, the test
 * language, in every build but production's. Production has English alone until Croatian is whole,
 * and then Settings gets its row, with the choice kept on the device as the theme is
 * (docs/plans/languages.md).
 *
 * `language()` (shared/i18n/languages.ts) reads the signal here, so every text, number and date read
 * in JSX or a memo is written again when the language changes. Each request says which it is
 * (apiFetch.ts), and the Worker answers in it.
 */
import { createSignal } from 'solid-js'
import {
  intlTag,
  languageOf,
  LANGUAGES,
  readLanguageFrom,
  TEST_LANGUAGE,
} from '../../../shared/i18n/languages'
import { withinTime } from './loadFailure'
import type { AnyLanguage } from '../../../shared/i18n/languages'

/** Its builds have English alone, and nothing of another language in them. */
const PRODUCTION = import.meta.env.MODE === 'production'

/** The languages this build can be in. */
const offeredLanguages: readonly AnyLanguage[] = PRODUCTION ? ['en'] : [...LANGUAGES, TEST_LANGUAGE]

/**
 * How long the first screen waits for a language's texts, so as not to be drawn in English first.
 * After it the page opens in English and changes over when they come. Well inside the boot watchdog's
 * patience (index.html).
 */
const TEXTS_WAIT_MS = 3000

const [pageLanguage, setPageLanguage] = createSignal<AnyLanguage>('en')
readLanguageFrom(pageLanguage)

/** What a language is written with, which a page in English never downloads. */
async function loadTexts(language: AnyLanguage): Promise<void> {
  if (PRODUCTION) return
  if (language === TEST_LANGUAGE) {
    const { startTestLanguage } = await import('../../../shared/i18n/testLanguage')
    startTestLanguage()
  } else if (language !== 'en') {
    await import('./translations')
  }
}

/** Puts the page in a language, once its texts are here. Rejects, and changes nothing, without them. */
export async function openLanguage(language: AnyLanguage): Promise<void> {
  await loadTexts(language)
  setPageLanguage(language)
  // A screen reader picks its voice by this, and the browser its hyphens and quotes.
  document.documentElement.lang = intlTag(language)
}

/**
 * Before the first screen: the language this page's address asks for. Undefined for English, which
 * needs no waiting. Else a promise that settles when the page can be drawn, and never rejects:
 * without its texts the page is in English.
 */
export function startLanguage(): Promise<void> | undefined {
  const asked = new URLSearchParams(window.location.search).get('language')
  const language = asked === null ? 'en' : languageOf([asked], offeredLanguages)
  if (language === 'en') return undefined
  return withinTime(openLanguage(language), TEXTS_WAIT_MS).catch((error: unknown) => {
    console.error(`The texts of ${language} are not here`, error)
  })
}
