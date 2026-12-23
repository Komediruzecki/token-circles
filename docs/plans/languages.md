# Languages: English and Croatian first, more later

Proposed on 23 December 2026. The rule in the first section is in the code; nothing else here is
built yet.

## In short

- **English everywhere until another language is complete.** `englishOnlyCopy.test.ts` holds it: it
  reads the app, the shared rules, the Worker, the data files and the changelog, and fails on a
  Croatian or German word. A second test in it fails when a number follows the device's language.
- **Croatian is the first language, and it is offered whole.** The switch appears in Settings on the
  day every screen has its Croatian and a native speaker has read it. A page half in each language is
  what we are getting rid of.
- **The language layer exists.** MercuryPitch built one in December 2026
  ([src/lib/i18n](https://github.com/mercurypitch/mercurypitch/tree/main/src/lib/i18n)), and 225 of
  its 226 text files have their Spanish. It needs only Solid, so it can move here.
- **One set of texts serves the browser and the native app.** The native app is this frontend in a
  shell, so its languages come with it. Its own share is small: see [The native app](#the-native-app).

## Decisions for the owner

**Decided:** in Croatian the app says _vi_, not _ti_. maff, 23 Dec 2026: "it can be Vi, for croatian
yes, its fine!" What it means for a text is under [Croatian](#croatian).

Still open:

| #   | Question                                                            | Proposal                                                                                                                                                                                                |
| --- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2   | Once Croatian is ready, does a Croatian phone open in it by itself? | Yes: "Same as this device" is the setting everybody starts with, and English is one press away.                                                                                                         |
| 3   | When, beside the native app?                                        | Step 1 before the native shell is built, so its texts start in the right place. Croatian at the pace of normal work, and paused from the native app's feature freeze until the stores have approved it. |
| 4   | What are Bills and Accounts called? Both are _računi_ in Croatian.  | Accounts: _Računi_. Bills: _Redovna plaćanja_. The other words to settle are [below](#words-to-settle-first).                                                                                           |
| 5   | Are the legal pages and the about site's lessons translated too?    | After the app, as a step of their own. The legal pages need a lawyer's read.                                                                                                                            |

## How much text there is

Counted with the TypeScript parser on 23 December 2026, repeats within a part taken out. Brand names
and a few pieces of code are in it, so read it as an upper estimate.

| Part                                                |           Texts |            Words |
| --------------------------------------------------- | --------------: | ---------------: |
| Shell, Dashboard, Settings, sign-in, dialogs, tours |           1,700 |            8,100 |
| Entries, import, tags                               |             990 |            4,900 |
| Budgets, categories, goals, accounts, people        |             620 |            2,300 |
| Bills and subscriptions                             |             500 |            2,700 |
| Loans, housing, retirement                          |             580 |            3,000 |
| Calculators                                         |             640 |            2,800 |
| Analytics and Progress                              |             140 |              400 |
| Guidance: the circles, next steps, how you compare  |             580 |            4,800 |
| Shared rules, their messages, and the app's own     |           1,300 |            9,000 |
| Answers of the API                                  |             400 |            2,100 |
| Mails                                               |             240 |            2,000 |
| Example data                                        |             270 |              700 |
| **Together**                                        | **about 8,000** | **about 43,000** |

For comparison, MercuryPitch's English is 4,200 texts and 31,000 words in 226 files. Moving it and
writing the Spanish made up 59 of the 135 commits there since 17 December: work this wide needs its
own time, away from a release.

Reading 43,000 words takes a native speaker three to four hours, at 200 to 250 words a minute.

## What is ready, and what stands in the way

Ready:

- Dates are written in one place, `shared/dateFormat.ts`.
- Amounts can be typed either way: `core/typedNumber.ts` reads `1.234,56` and `1,234.56`.
- The fonts of the app and of its own PDF reports have č, ć, đ, š and ž.
- An expense category has a kind that does not depend on its name (`shared/guidance/kinds.ts`).
- The device's time zone already goes with each request and is kept on the account
  (`X-Time-Zone`, `users.time_zone`). The language can go the same way.

In the way:

1. **52 places format a number, a date or a list with `'en-US'` or `'en-GB'` spelled out,** and 117
   sorts name no language. In Croatian every Č comes after every C, not among them.
2. **Default categories are found by their English names.** An import rule files under "Groceries";
   in a profile that starts with "Namirnice" it would make a second category.
3. **The checks' messages are answered by the Worker.** It serves people of several languages at the
   same moment, so it cannot hold "the" language the way a page can.
4. **The Worker's PDF report fails on č, ć and đ, today already.** It draws with Helvetica, which
   lacks them, so a category called "Kuća" ends `GET /api/reports/monthly-pdf` in an error. The app's
   own download is made in the browser and is not affected. Worth fixing before any of this.
5. **The browser draws some words itself:** the 27 date and month fields, the 6 file fields and the
   "fill in this field" bubble follow the browser's language, not the app's.
6. **Quick entry knows English words only:** "yesterday", "salary".
7. **`PUT /api/settings` takes a `language`** (en, de, fr or es) that nothing reads.

## How it works

### Texts

A screen keeps its English beside itself, and a translation is a second file of the same shape:

```ts
// entries.messages.ts
const EN = {
  title: 'Entries',
  count: plural({ one: '{n} entry', other: '{n} entries' }),
} as const;
export type EntriesMessages = typeof EN;
export const ENTRIES = /* @__PURE__ */ defineCopy('i18n:entries', EN);

// entries.messages.hr.ts
registerCatalog('i18n:entries.hr', {
  title: 'Stavke',
  count: plural({ one: '{n} stavka', few: '{n} stavke', other: '{n} stavki' }),
} satisfies Translation<EntriesMessages>);
```

- A missing or extra key fails the typecheck. At run time a missing text falls back to English, one
  text at a time.
- A language's files load when it is chosen, before the first screen is drawn. Someone who reads
  English downloads none of them, and the entry chunk keeps its 100 kB limit.
- **One change to the layer:** its core moves to `shared/i18n/` without Solid, and asks a function
  which language to use. The page gives it its signal. The Worker names the language of the request:
  `ENTRIES.in('hr').title`.

### Choosing a language

- Settings, General, Appearance, a row under Theme: _Same as this device_, _English_, _Hrvatski_. It
  is not there while English is the only one.
- It is kept on the device, like the theme, so sign-in and the first screen are right before any
  request. Each request carries it (`X-Language`), and the account keeps it for the mails
  (`users.language`).
- It belongs to the person, not to the profile. The unused `language` setting goes.
- `<html lang>` follows it, or a screen reader reads Croatian with an English voice.

### Numbers, dates and sorting

One `format.ts` for all of them. In Croatian: `1.234,56 €`, `11,5 %`, `4. stu 2026.`, and a month
that changes its form inside a date (`studeni 2026.`, but `4. studenoga 2026.`).

### What a person wrote is never translated

- Names of accounts, categories and payees, and notes, stay as they are, also after a switch.
- A new profile gets its default categories in the language it is made in. Each keeps a key beside
  its name, and import rules and Auto-categorize go by the key. This and `users.language` are the
  only changes to the database.
- Exports keep their English column names: Import reads them back.

### Stays English

Product names, the MCP server and the account API, logs, the self-hosting guides and the changelog.

## Croatian

- **Three forms for a count,** not two: _1 stavka, 2 stavke, 5 stavki_, then _21 stavka_ again.
- **A name stands in the nominative.** Croatian changes a name inside a sentence ("u Zagrebu"), and a
  placeholder can't. "Grad: Zagreb" works, "Stope u {town}" does not.
- **The app says _vi_,** with a small letter: _Želite li spremiti promjene?_ The verb is then
  [the same for everybody](https://dnevnik.hr/vijesti/hrvatska/lektorski-dnevnik-ti-i-vi-iz-postovanja---835392.html):
  _dodali ste_, where _ti_ needs _dodao si_ or _dodala si_.
- **A button is what the person tells the app,** so it keeps the short form: _Spremi_, _Dodaj_.
  [Microsoft's Croatian guide](https://download.microsoft.com/download/0/6/2/0626b4d3-ed24-4c11-8676-ec5aa03576c7/hrv-hrv-StyleGuide.pdf)
  has both rules.
- **Longer words.** The test language `en-XA` pads every text and puts it in brackets. The layout
  tests from 320 px up run in it, so a button that will not hold Croatian shows up before the Croatian
  exists.

### Words to settle first

Proposals, for a native speaker to correct before any screen is translated:

| English        | Croatian            |                                        |
| -------------- | ------------------- | -------------------------------------- |
| Accounts       | Računi              |                                        |
| Bills          | Redovna plaćanja    | _Računi_ is taken                      |
| Entry          | Stavka              |                                        |
| Budget         | Budžet              | _Proračun_ sounds official             |
| Loan           | Kredit; Posudba     | from a bank; between people            |
| Emergency fund | Financijska rezerva | _Pričuva_ is also what flat owners pay |
| Net worth      | Neto imovina        |                                        |
| Circle         | Krug                |                                        |
| Payee          | Primatelj           | wrong for money coming in              |

Gross to Net has its official words already. They stood beside the English until this change, and
come back as the Croatian: _bruto_, _neto_, _bruto 2_, _MIO I. i II. stup_, _porez na dohodak_, _vrsta
primitka_, _osobni odbitak_, _neoporezivo_, _godišnji obračun_, _nagrada za rezultate_, _prigodna
nagrada_, _prehrana_, _odmor_, _rad od kuće_, _dar djetetu_.

## The native app

It runs this frontend, so every screen comes translated, and the files are inside the app: a language
works offline. What is left is outside the page:

- **Declaring the languages.** iOS lists them in `CFBundleLocalizations`, Android in a
  [locale config](https://developer.android.com/guide/topics/resources/app-languages). Then the phone's
  own settings offer a language for this app.
- **Reading that choice from the shell,** not from `navigator.language`:
  [in iOS 17.4 a page got the phone's language instead of the app's](https://bugs.webkit.org/show_bug.cgi?id=272965).
- **The system's questions** (camera, Face ID, notifications): `InfoPlist.strings` on iOS,
  `values-hr/strings.xml` on Android.
- **Notifications,** written in the account's language where the server sends them.
- **The store pages.** [Apple](https://developer.apple.com/help/app-store-connect/reference/app-store-localizations/)
  and [Google](https://support.google.com/googleplay/android-developer/table/4419860?hl=en) both take
  Croatian. A page in Croatian goes up with the app in Croatian, not before.

## Order of work

| Step | What                                                                                                                                            | Done when                                      |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 0    | English everywhere, and the test that keeps it                                                                                                  | This change                                    |
| 1    | **The base.** The layer, `format.ts`, the test language, the checks. The PDF fix, category keys, `users.language`                               | Every page reads as before, letter for letter  |
| 2    | **New work uses it.** A new screen, and every text of the native shell, starts in a messages file                                               | From step 1 on                                 |
| 3    | **The English moves,** a part of the app at a time, in the order of the table above                                                             | The English diff of each pull request is empty |
| 4    | **The words are settled,** then the Croatian follows, in the same order. It is on the dev site only                                             | No text of a part is missing                   |
| 5    | **A native speaker reads it** on a phone, part by part. The switch appears                                                                      | Every part is read and corrected               |
| 6    | Mails, then the about site and the legal pages                                                                                                  | Until then they stay in English                |
| 7    | **More languages,** one at a time: words, texts, a reader. German is the likely next, as the guidance and the bank formats already know Germany |                                                |

Steps 3 and 4 are small pull requests, one part each. They touch every screen, so a long branch would
collide with all other work.

## How we know it is right

- **English diff.** A script compares the English before and after a move and lists what changed. It
  comes with the layer.
- **Catalog check.** Every language against the English: keys, placeholders, plural forms, banned
  words (in Croatian also _tvoj_ and _ti si_). A text whose English changed since is marked, and
  shows English until it is translated again.
- **Test language.** Each moved screen is drawn in `en-XA`; a word without brackets has not moved.
- **Entry size.** The build's own limit. English readers must not pay for a language.
- **English-only test.** It stays, and leaves out the `.hr.ts` files.
- **The tests there are.** They run in English and read English, so a move that changes a word fails
  them.
