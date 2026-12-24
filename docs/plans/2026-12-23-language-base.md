# The language base: implementation plan

> For whoever carries this out: `superpowers:executing-plans`, task by task. Boxes are ticked as they land.

**Goal:** the app can be written in more than one language, and still reads in English exactly as it
did, letter for letter.

**Architecture:** `shared/i18n/` holds the texts' layer, the formats and the checks, without Solid. It
asks one function which language to use. The page answers with a signal, the Worker with the language
of the request it is answering (`AsyncLocalStorage`), so shared code reads its words the same way in
both.

**Spec:** [languages.md](languages.md), step 1. The layer comes from MercuryPitch's `src/lib/i18n`. How
to use it: [docs/languages.md](../languages.md).

## Rules for every task

- English stays letter for letter. The tests that read it today pass unedited; one that has to change
  is named in the commit.
- No language is offered yet: no switch, and nothing in production a person could reach.
- The entry chunk stays under its limit (`pnpm -C frontend check:entry-size`).
- New behaviour has a test that failed first. Tests of shared code live in
  `frontend/src/core/__tests__/`, as they do today.
- One commit a task, one author, no emojis, invented example data.

## Changed from the spec, and why

- **No key on a category.** A default category is recognised by its name in any language, as an import
  rule already recognises the names it gave before (`formerly`). That needs no change to anyone's data.
  It lands with the Croatian names.
- **No `.in('hr')`.** The Worker runs the work inside a language (`inLanguage('hr', () => ...)`), which
  reaches shared code too.
- **About 30 of the 110 sorts** compare names. The rest compare dates and codes, and stay.
- **Dates were not in one place.** About fifteen more tables of month and weekday names were spread over
  the pages. They are in `shared/dateFormat.ts` now.
- **Nothing is chosen, or kept on the device, yet.** An address can ask for a language
  (`?language=hr`, `?language=en-XA`) in every build but production's, until the page loads again. The
  choice comes with its row in Settings, once Croatian is whole.
- **`toFixed` stays where it is** until the text around it moves, and becomes `formatFixed` then.
- **Every mail is in English** until the mails are translated, also a preview asked for by a page in
  another language.

English changed in three places, all only on a device that is not in American English: the sign before a
price in the subscription catalog and in the two card makers ("US$" on a British one), and the numbers up
the axis of the Tags chart. They followed the device, and match the amounts beside them now. On any
device, a period typed into the address with a day that does not exist (`to=2026-02-31`) is shown as
typed, where its label said 3 Mar 2026.

## Review focus

1. A category called "☕ Kava" or "食費": the PDF comes, with "?" for what the font does not have.
2. `X-Language: hr-HR`, `HR`, `xx`, or 10 kB of anything: an answer in a language the API has, never an
   error, and nothing unknown is stored.
3. Two requests in two languages at the same moment: each is answered in its own.
4. A language's file that does not load, offline or after a deploy: the app opens, in English.
5. A language in the address that this build does not offer: English.

## Tasks

### 1. The API's PDF prints every name

**Files:** create `worker/src/fonts/Inter-Regular.ttf`, `Inter-SemiBold.ttf` (cut to Latin, Greek and
Cyrillic), `worker/src/fonts/README.md` (how they were cut), `worker/src/trueType.ts`; change
`worker/src/pdf.ts`, `worker/wrangler.jsonc` (`rules`); test `worker/test/report-pdf-names.test.ts`.

**Produces:** `readTrueType(bytes)`, the few members pdf-lib asks of a font, and
`printable(text, font)`, the text with "?" for each run of characters the font lacks.

- [x] A report for "Kuća", "Čišćenje", "Đaci", "Ελλάδα", "☕ Kava" answers 200, and the PDF's text
      layer reads them back ("? Kava"). Before: 500, "WinAnsi cannot encode".

### 2. The layer

**Files:** create `shared/i18n/{languages,copy,testLanguage,testing}.ts`; tests
`frontend/src/core/__tests__/i18n{Copy,Languages,TestLanguage}.test.ts`.

**Produces:**

- `languages.ts`: `LANGUAGES = ['en', 'hr']`, `TEST_LANGUAGE = 'en-XA'`, `Language`, `Translated`,
  `AnyLanguage`, `language()`, `readLanguageFrom(source): () => void` (returns the undo),
  `languageOf(tags, offered)`, `intlTag(language)`.
- `copy.ts`: `defineCopy`, `registerCatalog`, `plural`, `ordinal`, `select`, `Translation<T>`.
- `testLanguage.ts`: `startTestLanguage()`; until it is called `en-XA` reads as English.

- [x] MercuryPitch's own tests of the layer, moved with it, pass without Solid.
- [x] A missing key, an extra key, a text where a plural belongs: typecheck fails.

### 3. One place for formats

**Files:** create `shared/i18n/format.ts`; change `shared/dateFormat.ts` and every file that spells
`'en-US'` or `'en-GB'`; tests `i18nFormat.test.ts`, `dateFormat.test.ts`, the guard
`formatsInOnePlace.test.ts`.

**Produces:** `formatNumber`, `formatInField`, `formatFixed`, `formatMoney`, `formatAmount`,
`formatPercent`, `decimalMark`, `currencyDigits`, `currencySymbol`, `formatList`, `compareText`; in
`dateFormat.ts` also `monthName`, `monthNames`, `weekdayName`.

- [x] In Croatian: `1.234,56 €`, `4. stu 2026.`, `4. studenoga 2026.`, `studeni 2026.`, "a, b i c",
      and Č after C.
- [x] In English each is what the site wrote: money and numbers as en-US, lists as en-GB, and names
      sorted as the device sorts them.
- [x] The guard fails on a language spelled out anywhere else.

### 4. The page's language

**Files:** create `frontend/src/core/{language,translations}.ts`; change `frontend/src/index.tsx`; test
`language.test.tsx`.

**Produces:** `startLanguage(): Promise<void> | undefined`, before the first screen, and
`openLanguage(language)`. `<html lang>` follows. Every build but production's opens in the language its
address asks for.

- [x] A production build holds no text of the test language, only its name.

### 5. The API's language

**Files:** create `worker/src/request-language.ts`, `worker/migrations/0079_users_language.sql`; change
`worker/src/index.ts`, `local-date.ts`, `frontend/src/core/apiFetch.ts`, `shared/settingsSchema.ts`;
tests `worker/test/request-language.test.ts`, `apiFetch.test.ts`.

**Produces:** `inLanguage(language, run)`, the `X-Language` header, `users.language`. The `language`
setting nothing reads goes.

- [x] Two requests at once are each answered in their own language, and production answers in English.
- [x] Every mail is the same in every language.

### 6. The first texts

`shared/settingsSchema.ts` (answered by both runtimes) and Settings, Appearance (drawn by the page).
They show the way for every other part.

- [x] A refused setting asked for in the test language comes back in it, from the Worker and from
      local-first.
- [x] Appearance in the test language has no word left outside the brackets.

### 7. The checks

**Files:** create `shared/i18n/catalogRules.ts`, `frontend/scripts/i18n-english-diff.mjs` with its tests;
tests `i18nCatalogRules.test.ts`, `i18nCatalogs.test.ts`, `textsReadLate.test.ts`,
`i18nEnglishDiff.test.ts`.

- [x] Every messages file is held to its English: keys, placeholders, plural forms, _tvoj_ and _ti si_.
- [x] No text is read while its file loads.
- [x] `node frontend/scripts/i18n-english-diff.mjs origin/main` says what a move changed in the English.

### 8. Written down

`docs/languages.md` (how to write a text, a number, a date), a line in `AGENTS.md`, `docs/README.md`,
the spec brought up to date, both changelogs.

### Then

- [x] Every page's text, on main and here, compared letter by letter with the example data.
- [x] Both unit suites, the typechecks, lint, the entry size, the browser tests CI runs.
- [x] One fresh reviewer over the whole branch.
