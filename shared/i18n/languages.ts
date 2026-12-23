/**
 * The languages the app is written in, and the one it is writing in now.
 *
 * Shared code runs in two places: in a page, which is in one language at a time, and in the Worker,
 * which answers people of several at the same moment. Neither can be asked for "the" language from
 * here, so each says how to find it (`readLanguageFrom`): the page with its signal
 * (frontend/src/core/language.ts), the Worker with the language of the request it is answering
 * (worker/src/request-language.ts). Everything in this folder then asks `language()` as it runs.
 */

/** English first: it is the source of every text, and what is read where a translation has none. */
export const LANGUAGES = ['en', 'hr'] as const;
export type Language = (typeof LANGUAGES)[number];

/** A language that has translations: every one but English. */
export type Translated = Exclude<Language, 'en'>;

/**
 * English with accents, brackets and a third more length (testLanguage.ts). A page in it shows which
 * words never moved into the texts' layer, and which button will not hold a longer language. It is for
 * whoever builds the app: production has none of it.
 */
export const TEST_LANGUAGE = 'en-XA';

export type AnyLanguage = Language | typeof TEST_LANGUAGE;

let source: () => AnyLanguage = () => 'en';

/** The language to write in now. Never keep it: ask again at every read. */
export const language = (): AnyLanguage => source();

/** Say where the language of the moment is found. Returns what puts the earlier answer back. */
export function readLanguageFrom(next: () => AnyLanguage): () => void {
  const before = source;
  source = next;
  return () => {
    source = before;
  };
}

/** How the test language writes: testLanguage.ts, in a build that offers it. */
export interface TestWriter {
  /** A text of the app's, longer. */
  text(text: string): string;
  /** A date, or the words between a list's names: marked, and no longer than it is. */
  mark(text: string): string;
  number(parts: readonly Intl.NumberFormatPart[]): string;
}

let testWriter: TestWriter | undefined;

export function offerTestLanguage(writer: TestWriter): void {
  testWriter = writer;
}

/** The test language's writer while it is the language to write in, else undefined. */
export const testWriterNow = (): TestWriter | undefined =>
  language() === TEST_LANGUAGE ? testWriter : undefined;

/** The tag `Intl` counts and formats with. The test language is English underneath. */
export const intlTag = (of: AnyLanguage): Language => (of === TEST_LANGUAGE ? 'en' : of);

/**
 * The language a list of tags asks for, as a browser or a phone keeps one ("hr-HR", "en-US"): the
 * first whose language is offered, else English. Case, region and the separator do not matter. The
 * test language is only ever asked for by its whole name.
 */
export function languageOf(tags: readonly string[], offered: readonly AnyLanguage[]): AnyLanguage {
  for (const tag of tags) {
    if (tag === TEST_LANGUAGE && offered.includes(tag)) return tag;
    const first = tag.trim().toLowerCase().split(/[-_]/u, 1)[0];
    const found = offered.find((one) => one === first);
    if (found !== undefined) return found;
  }
  return 'en';
}
