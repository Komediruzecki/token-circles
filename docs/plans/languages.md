# Languages: English and Croatian first, more later

Proposed on 23 December 2026. Step 1, the base, is built: [how to write a text, a number or a date](../languages.md).
No other language is offered yet.

## In short

- **English everywhere until another language is complete.** `englishOnlyCopy.test.ts` holds it: it
  reads the app, the shared rules, the Worker, the data files and the changelog, and fails on a
  Croatian or German word. `formatsInOnePlace.test.ts` fails on a number or a date that follows the
  device's language.
- **Croatian is the first language, and it is offered whole.** The switch appears in Settings on the
  day every screen has its Croatian and a native speaker has read it. A page half in each language is
  what we are getting rid of.
- **The language layer comes from MercuryPitch,** which built it in December 2026
  ([src/lib/i18n](https://github.com/mercurypitch/mercurypitch/tree/main/src/lib/i18n)) and has 225 of
  its 226 text files in Spanish. Here it is `shared/i18n/`, for the page and the Worker.
- **One set of texts serves the browser and the native app.** The native app is this frontend in a
  shell, so its languages come with it. Its own share is small: see [The native app](#the-native-app).

## Decisions for the owner

**Decided:** in Croatian the app says _vi_, not _ti_. maff, 23 Dec 2026: "it can be Vi, for croatian
yes, its fine!" What it means for a text is under [Croatian](#croatian). And the base is built now,
before the native shell, so that its texts start in the right place.

Decided on 24 December 2026, too: the Croatian of the pages that share a word. Accounts and bills are both
_računi_, and that is what they are called. Bills stands as _Računi i pretplate_ wherever Accounts is beside
it. [The words](#words-to-settle-first) have the rest.

Still open:

| #   | Question                                                            | Proposal                                                                                                       |
| --- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 2   | Once Croatian is ready, does a Croatian phone open in it by itself? | Yes: "Same as this device" is the setting everybody starts with, and English is one press away.                |
| 3   | When does the Croatian come, beside the native app?                 | At the pace of normal work, and paused from the native app's feature freeze until the stores have approved it. |
| 5   | Are the legal pages and the about site's lessons translated too?    | After the app, as a step of their own. The legal pages need a lawyer's read.                                   |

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

- Every number, amount, date and list is written in one place, in the language of the moment
  (`shared/i18n/format.ts`, `shared/dateFormat.ts`), and names are sorted there.
- The Worker answers each request in the language it names, two at the same moment too.
- Amounts can be typed either way: `core/typedNumber.ts` reads `1.234,56` and `1,234.56`.
- The fonts of the app, of its own PDF reports and of the API's have č, ć, đ, š and ž.
- An expense category has a kind that does not depend on its name (`shared/guidance/kinds.ts`).
- The language goes with each request and is kept on the account, as the time zone is (`X-Language`,
  `users.language`).

In the way:

1. **The texts themselves.** `movedTexts.test.ts` lists the files that have moved. So far: Settings with
   its account cards (two-step sign-in, passkeys, devices, plans, API tokens, support, deleting the
   account), the household, Danger Zone, the log, the Home Screen, what a delete does to imported rows,
   what a profile shared as Totals only or View only says, a backup and its restore, the form kit, the
   question before something happens, and what the app says of itself: while it starts, why something did
   not load or was not saved, when a part of it broke, when the connection went and while a new version
   takes over. Also the way in: the sign-in screen with its steps, "Is it you?", confirming an address
   and a new password, with what the API says of those (`shared/signInSchema.ts`, `reauth.ts`,
   `confirmLinkSignIn.ts`). And the questions setup and the circles ask, with About this space in
   Settings, where their answers are, and what is wrong with a profile's name
   (`shared/profileSchema.ts`). And setup itself. Getting started has moved with its steps (`shared/orientation.ts`), which the day-7
   mail reads in English (`inMailLanguage`). And the smaller parts
   of the app's frame: the profiles menu, the buttons at
   the top right with the panels they open, the entries that wait on the device, and the note over the
   example data. And parts that several pages draw: the menu of accounts, the gallery of icons (an
   icon's name is its key, and stays), the entries without a category, the tip on what a figure counts,
   the menus of a month, and the changelog's frame (what is in it stays in English). And Who owes whom,
   with why a person or a loan row is refused and the note under a row whose role doesn't fit (the
   category it makes for loans keeps its name, which it is found by again). And Transfers to check and
   the balance checks, with the rows that wait at one, why each is refused, and the question before a
   change that reaches a check. A transfer to check keeps the reason it was made with, in the language
   it was made in, and the line a linked transfer adds to its notes stays as written. And Retirement,
   with why a goal or a plan is refused: a lifestyle the app names (the first one, and each one added)
   keeps that name, as the person's own. And Loans, all of it: the list, a loan with its schedule, costs
   and extra payments, the comparison, the review of older payments, and the windows that link one from
   Bills and from an entry, with why each is refused. The file a schedule is saved to keeps its column
   names. And what an import says of its rows (`shared/importPlan.ts`, `shared/importRowChecks.ts`),
   with what is wrong with a transaction as a whole. So has why a sheet, a file or an import's saved
   choices are refused, what Map columns calls each column, and what the reader of a bank's statement
   says of a file, and that rows a change was planned from have changed since (`shared/rowGuard.ts`).
   An import's log keeps what it said in the language the import ran in.
   And what an import says while it reads and once it ran, the button that starts it, and
   the summary a bank's statement opens on. The history keeps the name an import was given in English.
   And the guided tours: what each step says (`components/tourSteps.messages.ts`), and what a tour is called.
   And the Import page: the ways in, Map columns, the preview with what the import found, the review of
   the categories (`features/categoryReview/`, which setup shows too), the card an import leaves, the
   imports and deleted rows so far, the saved sheets, and the editor of the bank rules with why a set of
   them is refused (`shared/bankImport/rulesSpec.ts`). What the preview says is wrong with a row keeps the
   language it was read in until the preview is asked again, and names a column as the code does
   ("amount_local").
   And the seven circles with their checks, their numbers and Your next step, on Progress and in Dashboard's
   Your next step, and the cards that compare, with Dashboard's savings rate. What `benchmarks.json` says of
   its figures stays in English: the rule behind each band, and what a source and its publisher are called.
   And the rest of Progress: the badges with their rules, the years with their prints and what a reader
   hears of a seal, Worth a look, and the articles' titles (`shared/articles.messages.ts`; the articles
   themselves are in English).
   And Dashboard: the overview with its Summary, a month that has not started, the chart and the cards;
   Progress with the circles, the badges and the strip of them; Wealth with net worth's parts and the
   question about a home's loan, Spending with the budget orbit, and Subscriptions. With them the frame of a
   card (`DashboardCard.tsx`) and what the charts say themselves (`components/charts/charts.messages.ts`),
   on every page that draws one. So have its header, Views, the filter by a tag
   and Search (`search.messages.ts`), with the words a person may type to find a page.
   And the app's frame: the menu with its groups, the plain add button, what is said once a quick entry is
   kept or signing out can't go on (`app.messages.ts`), and Page not found.
   And the Tags page (`features/tags.messages.ts`): the tags, what is tagged with one, and its rules. And
   Housing (`features/housing.messages.ts`), Goals (`features/goalsRedesign/goals.messages.ts`), Portfolio
   (`features/portfolioRedesign/portfolio.messages.ts`) and Categories (`features/categoriesRedesign/categories.messages.ts`).
   And around the list of Transactions: the bar of a selection with its dialogs, the sheet of filters, the
   entries that wait, the days and where an entry's money went (`transactionList.messages.ts`). The page, the
   sheet of an entry and the rules that repeat come after them.
   And of Accounts: the circles, the sheet of one account and what each kind is called. The page and its form
   come after them.
   So has what Budgets, Goals, Portfolio and Bills say of their figures (the sentence over the bars, the ring,
   the chart of what comes, when an item is due), and what each kind of spending is called
   (`shared/guidance/kinds.messages.ts`). The pages themselves come after the forms on a line.
   When a bill falls due (`features/billDue.messages.ts`) has moved too, with what a bill's form says of a
   date far away.
   And of Bills: what it asks about a payment that hasn't shown up (`shared/billMissed.messages.ts`), about
   a charge that almost fits and about payee words that find nothing (`billQuestions.messages.ts`), what is
   said once a bill is paid or unpaid again (`features/billPayment.messages.ts`), its calendar and its
   wheel, and what the colours of a category are called. The list with its short due words, a bill's form and
   Mark paid move with the four looks.
   And what a period is called, with the bar and the picker that say so (`utils/period.messages.ts`,
   `components/periodPicker.messages.ts`), and Add transaction, one question at a time
   (`components/quickEntry.messages.ts`).
   And the command bar, the list of keys, the add button and what it offers on each page
   (`core/pageAdds.messages.ts`). What the command bar understands (`core/entry/parseEntry.ts`) is English
   only: that is for the Croatian that comes later, with an example it understands. And what is said about an
   entry that waits on the device (`core/entryQueue.messages.ts`): why it waits, that it is in, refused or taken
   back, and the question before a sign-out. And the PDF reports the browser draws
   (`core/storage/pdfReports.messages.ts`), with the line at their foot. The Worker's own reports, which no
   page asks for, stay in English. And the Remembered tab on Categories
   (`features/categoriesRedesign/remembered.messages.ts`). And small parts that several pages share: a
   filter of several choices, whose row it is, the wheel of a month's renewals, how often a bill comes, what
   the Budgets page says after it fills a month, a tag rule in words, and the free alternatives. What the
   index says of each program (`shared/freeAlternatives.json`) is still English.
   And Analytics: its three views, a day of its heatmap and what a figure of it opens to, with what the cash
   flow calls the rows no entry made (`shared/cashFlow.messages.ts`). And Counterparties, with the figure of who paid what and the
   panel of one of them.
   And the calculators: Compound interest, Emergency fund, Rent vs buy, and Gross to net with Croatia's
   counties (`shared/pay/counties.messages.ts`). A town keeps its own name. And Car costs, with where each
   typical figure is from and what is said of it (`shared/carCosts/typical.messages.ts`).
   And why a goal, a budget, a tag, a category, a holding, a housing payment, a bill, an account, a
   recurring rule, a transaction, a forgiven loan or a remembered payee is refused
   (`shared/*Schema.messages.ts`), and a bill's payment, a household, a transfer between two profiles, or
   a change to a profile shared for reading only. The forms themselves move with their pages.
   And what both runtimes answer for a row that isn't there, for a change to several entries, tags,
   categories or budgets, a receipt's file, a transfer between profiles, a full plan, a backup, and too many
   tries. And what the API alone answers: about a household and its invites (`householdAnswers.messages.ts`),
   signing in, an email address, passkeys and the second step (`accountAnswers.messages.ts`), what a plan
   doesn't hold, API tokens and paying (`planAnswers.messages.ts`), and a test of a reminder mail
   (`reminderAnswers.messages.ts`). And what a request says that failed on the server's side
   (`serverFailure.messages.ts`). A refusal nobody can meet in the app stays in English. What a refused
   or failed send says at a field keeps the language it was said in, until the field is changed or the form
   is sent again.
   The numbers written with `toFixed` (333 calls in 66 files) move with the text around them.
2. **Default categories are found by their English names.** An import rule files under "Groceries";
   in a profile that starts with "Namirnice" it would make a second category.
3. **The browser draws some words itself:** the 27 date and month fields, the 6 file fields and the
   "fill in this field" bubble follow the browser's language, not the app's.
4. **Quick entry knows English words only:** "yesterday", "salary". And a bank's statement is laid out as
   a table with English names and types ("Date", "Payor", "Expense"; `shared/bankImport/canonical.ts`),
   which Map columns and the preview show as they are.
5. **Lists the API sorts by name** come in the order of the letters' codes, Č after Z. So do the sorts in
   `shared/` that repeat a query's order (`autoCategorize.ts`, `billSchedule.ts`, `householdOrder.ts`,
   `transactionPage.ts`), and two that only decide between equals (`cashFlow.ts`, and the alerts in
   `householdOrder.ts`).
6. **Code that decides by an English text** does something else once the text is in another language. Each
   of these gets a code, an id or a field of its own when its part moves:
   - `TransactionsRedesign.tsx` knows a receipt that was not saved by its words ("its receipt").
   - Two look for a name in a person's data: the "Cash" account (`TransactionsRedesign.tsx`) and the
     "Other" category (`core/storage/handlers/categories.ts`), like the default categories in 2.
   - A passkey is saved under the name "This device" (`PasskeySettings.tsx`, `PasskeyNudge.tsx`), so its
     name stays in the language it was added in.
7. **The words of two files the benchmarks gate holds back** (`core/guidanceGate.ts`),
   `heldBackQuestions.messages.ts` and `regionWords.messages.ts`, are in no production build, and neither
   may their translation be. Once production has Croatian, `core/translations.ts` leaves it out while the
   gate is closed.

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
- **The layer asks a function which language to use.** The page gives it its signal. The Worker runs each
  request inside its own language, so a check both of them use reads its words the same way in both.

### Choosing a language

For step 5. Until then an address can ask for one (`?language=hr`), on the dev site and locally.

- Settings, General, Appearance, a row under Theme: _Same as this device_, _English_, _Hrvatski_. It
  is not there while English is the only one.
- It is kept on the device, like the theme, so sign-in and the first screen are right before any
  request.
- It belongs to the person, not to the profile.
- `<html lang>` follows it, or a screen reader reads Croatian with an English voice.

### Numbers, dates and sorting

In Croatian: `1.234,56 €`, `11,5 %`, `4. stu 2026.`, and a month
that changes its form inside a date (`studeni 2026.`, but `4. studenoga 2026.`).

### What a person wrote is never translated

- Names of accounts, categories and payees, and notes, stay as they are, also after a switch.
- A new profile gets its default categories in the language it is made in. Import rules and
  Auto-categorize know a default category by its name in any language, as they know the names it had
  before. So `users.language` is the only change to the database.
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

The first five are settled. The others are proposals, for a native speaker to correct before any screen is
translated.

| English                     | Croatian                             |                                                                      |
| --------------------------- | ------------------------------------ | -------------------------------------------------------------------- |
| Accounts                    | Računi                               |                                                                      |
| Bills & subscriptions       | Računi i pretplate                   | the page, and Bills in the menu and in Search: always the whole name |
| Bills, the tab in that page | Računi                               | beside _Pretplate_ it can only mean bills                            |
| Subscriptions               | Pretplate                            |                                                                      |
| Utilities                   | Režije                               | the starter category, in a space made in Croatian                    |
| Add account; Add bill       | Dodaj račun; Dodaj račun za plaćanje | they stand in one + menu                                             |
| Entry                       | Stavka                               |                                                                      |
| Budget                      | Budžet                               | _Proračun_ sounds official                                           |
| Loan                        | Kredit; Posudba                      | from a bank; between people                                          |
| Emergency fund              | Financijska rezerva                  | _Pričuva_ is also what flat owners pay                               |
| Net worth                   | Neto imovina                         |                                                                      |
| Circle                      | Krug                                 |                                                                      |
| Payee                       | Primatelj                            | wrong for money coming in                                            |

Gross to net has its official words already. They stood beside the English until this change, and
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

| Step | What                                                                                                                                                 | Done when                                      |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 0    | English everywhere, and the test that keeps it                                                                                                       | This change                                    |
| 1    | **The base,** built ([its steps](2026-12-23-language-base.md)). The layer, the formats, the test language, the checks, the PDF fix, `users.language` | Every page reads as before, letter for letter  |
| 2    | **New work uses it.** A new screen, and every text of the native shell, starts in a messages file                                                    | From step 1 on                                 |
| 3    | **The English moves,** a part of the app at a time, in the order of the table above                                                                  | The English diff of each pull request is empty |
| 4    | **The words are settled,** then the Croatian follows, in the same order, the default categories with it. It is on the dev site only                  | No text of a part is missing                   |
| 5    | **A native speaker reads it** on a phone, part by part. The switch appears                                                                           | Every part is read and corrected               |
| 6    | Mails, then the about site and the legal pages                                                                                                       | Until then they stay in English                |
| 7    | **More languages,** one at a time: words, texts, a reader. German is the likely next, as the guidance and the bank formats already know Germany      |                                                |

Steps 3 and 4 are small pull requests, one part each. They touch every screen, so a long branch would
collide with all other work.

## How we know it is right

- **English diff.** `frontend/scripts/i18n-english-diff.mjs` compares the English before and after a move
  and lists what changed.
- **Catalog check.** Every language against the English: keys, placeholders, plural forms, banned
  words (in Croatian also _tvoj_ and _ti si_). A text whose English changed since is marked, and
  shows English until it is translated again.
- **Test language.** Each moved screen is drawn in `en-XA`; a word without brackets has not moved.
- **Entry size.** The build's own limit. English readers must not pay for a language.
- **English-only test.** It stays, and leaves the `.hr.ts` files out.
- **The tests there are.** They run in English and read English, so a move that changes a word fails
  them.
