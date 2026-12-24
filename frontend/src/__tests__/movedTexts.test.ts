/**
 * A part of the app whose texts have moved to messages files (docs/languages.md) keeps none of its own:
 * one written into the page again would stay English in every language, and nothing else notices.
 *
 * It reads the source with the English diff's own eyes (scripts/i18n-english-diff.mjs), so what that
 * calls a text is one here. Add a part to MOVED once `i18n-english-diff.mjs` is content with its move.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path comes from the list below, not
   from anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { englishOf, isEnglishMessages, readsEnglish } from '../../scripts/i18n-english-diff.mjs'

const SRC = join(import.meta.dirname, '..')

/** Folders, and single files, from src/. */
const MOVED = [
  'core/lastBackup.ts',
  'core/restoreNotice.ts',
  'core/storage/moveData.ts',
  'core/storage/restoreFailure.ts',
  'features/Settings.tsx',
  'features/settings',
  'utils/reportSpan.ts',
]

/** What is no text of the app's: a name, and what nobody is shown. */
const STAYS: Record<string, readonly string[]> = {
  // The names of the two kinds of file.
  'features/settings/DataSection.tsx': ['CSV', 'JSON'],
  // Thrown, and caught by the same function, which says why itself.
  'features/settings/settingsState.tsx': ['Export failed'],
  'features/settings/signInMethod.ts': ['Google'],
}

function files(path: string): string[] {
  if (!statSync(join(SRC, path)).isDirectory()) return [path]
  return readdirSync(join(SRC, path)).flatMap((name) => files(`${path}/${name}`))
}

const looseTexts = (file: string, source: string): string[] =>
  englishOf(file, source).strings.map(({ text }) => text)

describe('a part of the app whose texts have moved', () => {
  it.each(MOVED)('%s has no text of its own', (part) => {
    const read = files(part).filter((file) => readsEnglish(file) && !isEnglishMessages(file))
    expect(read).not.toEqual([])
    const loose = read.flatMap((file) =>
      looseTexts(file, readFileSync(join(SRC, file), 'utf8'))
        .filter((text) => !STAYS[file]?.includes(text))
        .map((text) => `${file}: ${text}`)
    )
    expect(loose).toEqual([])
  })

  it('names only what is still there as staying', () => {
    for (const [file, texts] of Object.entries(STAYS)) {
      expect(looseTexts(file, readFileSync(join(SRC, file), 'utf8'))).toEqual(
        expect.arrayContaining([...texts])
      )
    }
  })

  it.each([
    '<p>Choose where your data is stored.</p>',
    '<button title="Save your settings" />',
    "<button>{busy() ? 'Saving...' : COPY.save}</button>",
    '<p>Mails go to <strong>{email()}</strong></p>',
    '<button><IconCheck /> Save</button>',
    '<span>of</span>',
    '<p>{`${count()} tokens`}</p>',
    '<button onClick={() => toast("The link is on its way.")} />',
    '<button onclick={() => toast("The link is on its way.")} />',
  ])('would show with %s in it', (jsx) => {
    expect(looseTexts('Page.tsx', `export const Page = () => ${jsx}`)).toHaveLength(1)
  })
})
