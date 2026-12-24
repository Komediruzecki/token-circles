// Types for i18n-english-diff.mjs, for the TypeScript test that imports it
// (src/__tests__/movedTexts.test.ts).

/** A text a person may be shown: `{}` stands for each value in it. */
export interface EnglishText {
  text: string
  dynamic: boolean
  file: string
  line: number
}

export function readsEnglish(path: string): boolean

export function isEnglishMessages(path: string): boolean

export function readsAsCopy(text: string): boolean

export function englishOf(file: string, source: string): { strings: EnglishText[] }
