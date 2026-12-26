# Languages: writing a text, a number or a date

The app is in English, and built so that Croatian and more can follow. What is still to do, and the
rules of Croatian itself, are in [the plan](plans/languages.md). This is how to write something so that
it can be translated.

## A text

A screen keeps its texts beside itself, in `<name>.messages.ts`
([the first one](../frontend/src/features/settings/appearance.messages.ts)):

```ts
const EN = {
  title: 'Entries',
  from: 'Paid from {account}',
  count: plural({ one: '{n} entry', other: '{n} entries' }),
  kept: select({ phone: 'Kept on this phone', browser: 'Kept in this browser' }),
} as const;

export type EntriesMessages = typeof EN;
export const ENTRIES = /* @__PURE__ */ defineCopy('i18n:entries', EN);
```

and reads them as `ENTRIES.title`, `ENTRIES.from({ account })`, `ENTRIES.count(12)` and
`ENTRIES.kept('phone')`. A name it does not have, or a missing `account`, fails the typecheck.

- **A whole sentence each.** Never one put together from pieces: other languages order their words
  differently. A count is a `plural`, a place in a row an `ordinal`, a choice between sentences a
  `select`.
- **Read it where it is drawn:** in the JSX, a memo or a function. A list at the top of a file
  (`const TABS = [{ label: ENTRIES.title }]`) reads it once, in English, for good. Write
  `get label() { return ENTRIES.title }` there. A `const title = ENTRIES.title` in a component is read
  once too, and so is a form's `failure: ENTRIES.notSaved`: write `failure: () => ENTRIES.notSaved`.
- **An error that says a text of ours** takes what reads it: `new ApiError(0, () => FAILURE.unreachable)`.
  What stays on the screen with its error asks `plainMessage(error, …)` or `error.says()`, which follow
  the language; `error.message` is the sentence as it was then, for the logs. Ask an error what it is by
  its class, its status or its `code`, never by its words: a missing connection is an `OfflineError`. The
  Worker gives a refusal a code with `coded` (`worker/src/http.ts`), and local-first answers the same one.
- **A refusal nobody can meet in the app stays in English**: of a body the app never sends, of a Worker
  that isn't set up, or of what is wrong inside a backup's file. An API client names no language, so it is
  answered in English.
- **What a component keeps to show later** is what reads the text, or which one it is, never the text:
  `setProblem(() => () => ENTRIES.notSaved)`, `setNote('blocked')` with `CODE_ENTRY[note()]`. Two keep their
  words: a notice in the corner (`addToast`), which is gone within a minute, and an open question
  (`showConfirm`), which nobody can leave for the language in Settings before it is answered.
- **A sentence with a button, a link or a bold word in it** is one text too, with a place for the element
  ([core/richText.ts](../frontend/src/core/richText.ts)):

  ```tsx
  <p>
    {withSlots(ACCOUNT.linkSent(slots('email')), {
      email: () => <strong>{email()}</strong>,
    })}
  </p>
  ```

- **One capital** in a title, a label, a button and a menu: "Add transaction", "Due date". A name keeps
  its own, and so does another label named in one: "Google Sheets", "Open Transactions".
  [oneCapital.test.ts](../frontend/src/__tests__/oneCapital.test.ts) finds the rest.
- **A word every screen has** (Save, Cancel, Close) is in
  [WORDS](../frontend/src/core/words.messages.ts), and a page's name in
  [PAGES](../frontend/src/core/pages.messages.ts). One that means two things ("Clear" for a filter and for
  data) is a text of its screen: Croatian has a word for each.
- **A name stands on its own:** "Town: {town}", not "Rates in {town}". Croatian changes a name inside a
  sentence, and `{town}` cannot.
- **A number goes in written:** `{n}` is plain digits, so pass a big or a broken one through a format
  (`ENTRIES.count(n, { n: formatNumber(n) })`).
- **What the checks say when they refuse** is a text like any other
  ([settingsSchema.messages.ts](../shared/settingsSchema.messages.ts)). Both runtimes read it, each in
  the language of the moment.

- **Words the benchmarks gate holds back** ([guidanceGate.ts](../frontend/src/core/guidanceGate.ts)) have
  a messages file of their own, read behind the gate alone, so that a production build has none of them.
  [heldBackCopy.test.ts](../frontend/src/core/__tests__/heldBackCopy.test.ts) looks for each one. The cards'
  own (`cards.messages.ts`) are built, in a file that no page asks for while the gate is closed.

## A number, an amount, a date

All of them come from [shared/i18n/format.ts](../shared/i18n/format.ts) and
[shared/dateFormat.ts](../shared/dateFormat.ts). Only the mails and the log have formats of their own.

| Write                                     | English              | Croatian           |
| ----------------------------------------- | -------------------- | ------------------ |
| `formatMoney(1234.5, 'EUR')`              | €1,234.50            | 1.234,50 €         |
| `formatAmount(1234.5)`                    | 1,234.50             | 1.234,50           |
| `formatNumber(1234.5)`                    | 1,234.5              | 1.234,5            |
| `formatFixed(3.5, 2)`, never `toFixed`    | 3.50                 | 3,50               |
| `formatPercent(12)`                       | 12%                  | 12 %               |
| `formatDate('2026-11-04')`                | 4 Nov 2026           | 4. stu 2026.       |
| `formatDate('2026-11-04', 'dayLong')`     | 4 November 2026      | 4. studenoga 2026. |
| `formatDate('2026-11', 'monthLong')`      | November 2026        | studeni 2026.      |
| `monthName(11, 'long')`, `weekdayName(3)` | November, Wed        | studeni, sri       |
| `formatList(['a', 'b', 'c'])`             | a, b and c           | a, b i c           |
| `currencyName('USD')`                     | US Dollar            | američki dolar     |
| `names.sort(compareText)`                 | as the device has it | Č after C          |

A field people type into is filled with `formatInField` or `writeAmount`, and read back with
`readAmount`, which takes both marks. An `<input type="number">` takes a dot in every language and is
empty with a comma: give it the plain number.

## Seeing it in another language

Add `?language=en-XA` to an address of the dev site or a local one. That is the test language: every
text is in brackets, a third longer and written with accents, and a number reads 1٬234٫5. **A word
that still looks normal has not moved to a messages file.** `?language=hr` shows Croatian numbers and
dates, and Croatian texts once there are any. It lasts until the page loads again without it.
Production has English alone.

## Moving a part of the app

1. Move its texts to a messages file, letter for letter. Its numbers made with `toFixed` or a `%` in the
   code go to a format, and an amount whose sign the code puts in front (`currencySymbol(c) + …`) to
   `formatMoney`: Croatian writes the sign after.
2. Read each where it is needed. Twelve of the checks in `shared/` put their messages in a table as they
   load (`quantity({ missing: M.shares })`): `textsReadLate.test.ts` names each line once the texts have
   moved, and a function goes there instead.
3. Commit, then ask what changed: `node frontend/scripts/i18n-english-diff.mjs origin/main`. A text it
   names must read as it did. Put its answer in the pull request.
4. Test the screen in the test language: `unmovedTexts(root, theirs)` lists the words that are left in plain
   letters, and `theirs` is what a person wrote
   ([an example](../frontend/src/features/__tests__/settingsTexts.test.tsx)). A sentence that was put
   together from pieces gets a test of its words, run on the old code too.
5. Add its folder to `MOVED` in
   [movedTexts.test.ts](../frontend/src/__tests__/movedTexts.test.ts), so that no English text comes back.
   It reads the source, and takes a lone word in the code (`const unit = 'days'`) for a name: the test of
   the screen sees that one, in the states it draws.

## Which language it is

`language()` answers, in every place that writes:

- **On a page** it is a signal ([core/language.ts](../frontend/src/core/language.ts)), so what is drawn
  follows it. `<html lang>` does too.
- **In the API** it is the request's own ([request-language.ts](../worker/src/request-language.ts)): the
  one the page names in `X-Language`, else English. The account API, MCP, the cron and every mail are in
  English.
- **The account** keeps the one its app last started in (`users.language`), for the mails.

## A translation

`<name>.messages.hr.ts`, beside the English, with the same names:

```ts
registerCatalog('i18n:entries.hr', {
  title: 'Stavke',
  from: 'Plaćeno s računa: {account}',
  count: plural({ one: '{n} stavka', few: '{n} stavke', other: '{n} stavki' }),
  kept: select({ phone: 'Na ovom telefonu', browser: 'U ovom pregledniku' }),
} satisfies Translation<EntriesMessages>);
```

A page finds it by its name and loads it only when it is in Croatian. A text it lacks reads in English.
When the English of a translated text changes, name it in the third argument,
`{ stale: ['title'] }`: it reads in English until it is translated again.

To do with the first ones:

- **The Worker has no search by name.** It needs a list of imports for the shared ones, and a test that
  none is missing.
- **The service worker** keeps every file of a build for offline use. Leave the translations out of that
  list, or everybody downloads them.
- **A web worker** (`frontend/src/workers/`) has a language of its own, which stays English. It answers
  with the name of a sentence, and the page says it: `uploadReader.ts` does.
- **What the API answered** before a change of language stays as it was until it is asked for again.
- **Lists the API sorts by name** (`ORDER BY name`) put Č after Z.

## What checks it

| Test                                   | Fails on                                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| The typecheck                          | A text that is missing, one too many, or of another kind; a value left out                                    |
| `core/__tests__/i18nCatalogs.test.ts`  | A place or a plural form missing from a translation, an em dash, _tvoj_, English left in                      |
| `textsReadLate.test.ts`                | A text, a number or a date read while its file loads. A text a component reads once, as it is made            |
| `movedTexts.test.ts`                   | A text written into a part of the app whose texts have moved                                                  |
| `formatsInOnePlace.test.ts`            | `Intl`, `toLocaleString`, a month's name or a sort of names anywhere else. Not `toFixed`, nor a bare `sort()` |
| `englishOnlyCopy.test.ts`              | A Croatian or German word in the English app                                                                  |
| `worker/test/request-language.test.ts` | An answer in another request's language, a mail not in English                                                |
