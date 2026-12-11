# Developer changelog (detailed)

Full technical detail of every change, for developers and self-hosters. The concise,
user-facing summary — and what the app shows in-product — lives in [CHANGELOG.md](CHANGELOG.md).

All notable changes to Token Circles are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Older papercuts (found in the first-week test run, 3 Nov)

- **The edit button on a category card says what it edits** (B4). It was an icon with no name,
  so a screen reader announced only "button" between Budget and Delete category. It is now "Edit
  Groceries", and so on for each card (`frontend/src/features/Categories.tsx`). Test:
  `categoryForms.test.tsx`, which reads `aria-label` off the card's `edit-category-btn`.
- **The Danger Zone calls the categories reset a reset, from its title to its last button** (B5).
  The item was "Delete All Categories" with a "Delete Categories" button, its confirm asked
  "Delete all categories for ...?" and its button said "Yes, Reset Categories", for an action that
  puts the defaults back and keeps every transaction. Now the title, the button, the question and
  its progress text ("Resetting...") all say reset, and the line under the title reads "Remove your
  own categories and bring back the defaults for the profile ...". `DangerZone.tsx`; test:
  `dangerZoneCategoriesReset.test.tsx` (no "Delete" in the item or its confirm; both cases fail on
  the old component).
- **Ten older strings rewritten** (B9, and the design review's M22). Eight said their second half
  after an em dash, and two told a mouse user to tap:
  - Import, after an import: "25 transactions imported. Want to check them for subscriptions like
    Netflix or Spotify?" (was "... imported — want to check them for known subscriptions ..."; the
    scan also finds payments it has no name for, so "known" went too).
  - Recent Imports: "4.11.2026, 09:12:03 · 25 imported" (was "—").
  - Paste CSV: "Paste a table straight from Excel, Google Sheets or any spreadsheet app. It's read
    right here in your browser."
  - Dashboard, Portfolio panel with none: "No holdings yet. Add one on the Portfolio page."
  - Import preview, date range: "Rows outside this period are skipped. Leave a side blank for no
    bound." (was "Only import transactions within this period — rows outside it are skipped.").
  - Import preview, new categories: "... Untick any you don't want created. Their rows import
    without a category."
  - Settings, Storage: "Local mode: your data stays in this browser and works offline."
  - The note on a bank row read as a transfer to an account the import cannot name:
    "Possible transfer: the other account wasn't found." (`shared/bankImport/classify.ts`; was
    "possible transfer — counterpart not resolved"). Rows imported before keep the old note.
    Duplicate detection does not read notes, so a statement imported again still finds its rows.
  - Prints: "Choose a petal to see its month." (was "Tap a petal ...").
  - Add subscriptions: "Pick the ones you have · choose a plan or type your price" (was "Tap the
    ones you have · pick a plan ...").
  - Tests: `frontend/src/__tests__/oldCopyRewrites.test.ts` reads each file with its line breaks
    collapsed and checks the new wording is there and the old is gone (all ten fail before the
    change); `bankImport.test.ts`, `printsShelf.test.tsx`, `prints.spec.ts` and
    `settings-email-change.spec.ts` now expect the new words.
  - Not in this list, so left: other em dashes in older UI copy (Connected sources' "Nothing new
    — ...", Recent Imports' delete question, the preview's duplicate notes, "No new transactions —
    ...", "No date in this row — ...").
- **The sidebar's tour button and the menu it opens are both "Tours"** (B2). The button said
  "What's New" and opened a menu titled "Take a Tour", while the changelog, which "What's New"
  suggests, is "Changelog" under Settings' "View Changelog". The menu holds the page tours, their
  count and Run setup again, so both are named for it. Setup's last step names the button too:
  "take a page tour any time from Tours in the sidebar." The button keeps its
  `data-test-id="whats-new-btn"`. Files: `App.tsx`, `TourSelectionModal.tsx`,
  `OnboardingWizard.tsx` (the tip gains `data-test-id="onboarding-done-tip"`), and two comments in
  `scripts/walk-tours.mjs`. Tests: `TourSelectionModal.account.test.tsx` (the menu's heading),
  `onboardingDoneStep.test.tsx` (the tip, and the label in `App.tsx`), and in e2e
  `onboarding.spec.ts` (the button reads Tours and opens a menu headed Tours).
- **Account cards name the type as the account form does** (B7). The type badge showed the stored
  id: "giro", "credit", "ib". It now reads Giro / Checking, Savings, Investment / Brokerage, Cash
  or Credit Card, and an account of a type this build does not have reads "Other account", as the
  form says, where it said "account". The names live once, in `ACCOUNT_TYPE_NAMES`
  (`frontend/src/core/accountTypes.ts`), which the badge (`accountTypeBadge`) and the form's
  options in `Accounts.tsx` both read. The add-transaction form's account select uses the same
  badge, so it reads "Everyday (Giro / Checking)". Tests: `accountTypes.test.ts`,
  `accountsPageTypes.test.tsx`, `accountForm.test.tsx`, `transactionsAccountTypeWord.test.tsx`,
  and in e2e `accounts-crud.spec.ts` (every badge is one of the form's names). With the badge back
  on the raw id, 5 unit tests fail.
- **Every page writes dates day first, with the month's name** (B6). The Transactions list printed
  `new Date(date).toLocaleDateString()`, the browser's own numeric form ("11/4/2026" for 4 November
  in an English (US) browser), and the other pages each had a formatter of their own: Goals, the
  bill calendar, recurring payments, Retirement, Analytics, Budgets, Loans, Housing and Tags wrote
  the month first in `en-US` ("Nov 4, 2026", Tags "Nov 26" for November 2026); Accounts, Analytics'
  transaction lines, the API tokens and the PDF reports used the browser's own form; Housing's and
  Settings' month lists, the badges, Progress and the billing dates followed the browser's
  language. They all go through `shared/dateFormat.ts` now, which the Worker's month labels (the
  bill calendar, budget history and forecast) use too: "4 Nov 2026", in the styles the pages need
  ("4 November 2026", "4 Nov", "Nov 2026", "November 2026", the month's name alone), and moments
  with their time on a 24-hour clock ("4 Nov 2026, 15:30": Recent Imports, a receipt's upload).
  Month names are written out, so September is "Sep" in every browser (`en-GB` writes "Sept"), as
  the period bar and the charts already wrote it. `core/api.ts` `formatDate` is the shared one.
  - A stored 'YYYY-MM-DD' is read without a clock. `new Date('2026-11-04')` is midnight UTC,
    which west of Greenwich is still 3 November, so Goals, the bill calendar, recurring payments,
    Retirement, Accounts, Housing's due dates, Analytics' heatmap and transaction lines, and its
    by-month chart (a 'YYYY-MM', 31 October there) were a day or a month early in the Americas. A
    stamp with no zone, as D1 writes `datetime('now')`, is read as UTC.
  - `formatDate` no longer guesses. Its dd/mm branch never ran for a slash date
    (`new Date('04/11/2026')` had already read 11 April, US order), and Google Sheets'
    `Date(2026,10,4)` never reaches a page (both imports turn such values into 'YYYY-MM-DD'
    before they are stored), so both branches are gone and such a value shows as stored.
  - Test: `core/__tests__/dateFormat.test.ts` runs under `TZ=America/Los_Angeles`; on the old
    `formatDate` 9 of its cases fail ("3 Nov 2026" for 2026-11-04, "3 Sept 2026", "31 Oct 2026"
    for 2026-11, "11 Apr 2026" for 04/11/2026). The tests that held a page's old form now hold the
    new one: billCards, billDue, dashboardUpcomingBills, goalsUndated, loansFigures, loanDates,
    loansPage, subscriptionCard, AutoCategorizeModal, moneyFollowsBaseCurrency, oldCopyRewrites,
    `TransactionTable.dates.test.tsx`, and the release cases s05 (the goal card, "23 May 2027") and
    s12.
  - `AutoCategorizeModal.test.tsx` keeps the row's date as stored, '2026-07-22', and expects
    "22 Jul 2026"; with the row's date shown as stored it fails. Its fixture had held "22 Jul 2026"
    itself, which `formatDate` passes through as it is, so it passed either way (PR #695 review).
  - On the demo at 1280, across 18 pages, dates written month first went from 10 to none (the
    bill calendar's "Nov 1, 2026", Housing's "Nov 5") and numeric dates from 3 to none (Accounts'
    "11/26/2026"); day-first dates went from 13 to 26.
  - Not changed: the date fields are the browser's own control (`<input type="date">`), whose order
    follows the browser's language. The mails keep their formats (`worker/src/reminders.ts`,
    `emailTemplates.ts`), and the log viewer keeps the browser's time of day beside its date.
- **A PDF report ends with the same line from either runtime: "Generated by Token Circles on 4 Nov
  2026".** The Worker's PDFs (`/api/reports/*-pdf`) ended with "Generated 2026-11-04" and the
  browser's with "Generated by Token Circles — 4 Nov 2026" (PR #695 review). The line is
  `shared/reportFooter.ts` now, its day through `formatDate`. The Worker still dates it with the
  reader's today (`localToday`), and the browser with its own.
  - Test: `worker/test/local-today.test.ts` reads the four Worker PDFs for "Generated by Token
    Circles on 8 Oct 2026", and `clientPdfFooter.test.ts` draws the browser's tax summary and reads
    it for "Generated by Token Circles on 4 Nov 2026". Both fail on the old lines, and both fail
    with the shared line changed.
  - Not changed: the browser's annual, tax and P&L reports also give the day under their title
    ("Token Circles | Generated: 4 Nov 2026", "4 Nov 2026", "Token Circles | 4 Nov 2026"), day
    first already, and the P&L's foot holds its totals instead of this line. The Worker's
    subtitles name the period; its monthly one is the stored "2026-11".
  - `worker/src/pdf.ts` had never been through Prettier, and the pre-commit hook formats a staged
    file whole, so its diff is wider than the two lines that changed.
- **llms.txt names the banks as the importer does.** It listed "ING" among the eight native
  importers; the Bank Imports tab and the mails call it "ING NL" (`shared/bankImport/adapters/ing.ts`),
  the Dutch bank's export. DKB was already there. Test: `ynabRegister.test.ts` now reads the list
  in `frontend/public/llms.txt` and checks it against every adapter's label except YNAB, and the
  count in words, so a bank added to the importer has to be added there too.
- **Import's Google Sheets "Expected columns" table marks Date as required, as Map columns does.** It
  said No while the next step starred it. Date's sample still says what a blank cell does: the row
  imports as today and is flagged. Description stays optional there, because a blank one imports
  (Map columns no longer stars it either; see below).
  - Test: `expectedColumnsTable.test.ts` expects Date and Amount as the required columns, every
    required column to be one Map columns stars, and Date's row to name the blank-cell rule.
- **Dashboard Views gives drag handles only to the widgets under Show more.** The badge rail, the
  metrics, the savings gauge and the overview deck's panels have a fixed spot on the page, so a
  drag there was saved and changed nothing. Those rows now have no handle and take no drop, the
  list shows them first in page order, and the hint says which rows move. `FIXED_SPOT_WIDGETS` in
  `core/dashboardWidgets.ts` is the one list both the page and the dialog read.
  - Test: `dashboardViewsFixedSpots.test.tsx` checks the handles, the order shown for a layout
    saved with a Show more widget at the top, a drop on a fixed row (refused, order unchanged), a
    drop among the Show more rows, and that the page's ordered tail renders exactly the widgets
    without a fixed spot. `dashboard.spec.ts` counts the draggable rows in the real dialog.
- **The Dashboard shows no month-over-month change for a range, a year or All time.** The cards
  show the window's totals there, but the change under them was those totals minus the month before
  the window's first month, labelled "vs last month": for Last 90 days on 4 Nov, 90 days of income
  minus July's; for a year, the year minus the December before; for All time, the whole total
  against December 1969, so all of it read as a rise. Both runtimes now return the three deltas as
  null when the request names a window (`date_from` and `date_to`, or `all`), and skip the previous
  month's query; the Dashboard already shows a change only when one comes back. A month is still
  compared with the month before it.
  - Test: the contract scenario "the dashboard of a month, of a range and of all time"
    (`shared/contract/scenarios/dashboard.ts`, run on the Worker and on local-first) expects null
    deltas for the range and for all time; before the fix the range came back -2400 for income
    and all time 1600.5 for expenses. Dropping either half of the window rule fails it on both.
- **The end of every page scrolls out from under the quick add button** (B1). The button floats at
  the bottom right at every width, and pages ended 12 to 24 px below their last line, so whatever
  sat at the bottom right of a page's end stayed under it: Import's "No saved sheets yet" note at
  1280 and 390, Settings' last line, Accounts' "View All", a bill's Edit, Portfolio's last value.
  Pages now end `--fab-clearance` (96 px: the button, its ring and 12 px) below their last line, and
  the root keeps the same strip as `scroll-padding-bottom`, so anything scrolled into view from
  below stops above the button. The Spotlight counts that strip as no room, as it already did the
  menu button's. On the demo, across 15 pages at 1280 and 390, the button covered text or a control
  at a page's end 14 times before (on 13 of the 30 page and width pairs) and none after. At the top
  of a page the menu button covered nothing but the history toast ("20 badges and 26 prints from
  your history ..."), on four pages at 390 while it showed; on a phone toasts now stand above the
  quick add button instead (below).
  - Test: `menu-button-clearance.spec.ts` scrolls Import and Settings to their end at 390 and 1280
    and expects nothing under the quick add button, and brings Settings' last control into view
    from below and expects it above the button; `spotlightTipWiring.test.tsx` opens a target that
    fits under the top strip but not between the two at its start. Without the bottom padding the
    first fails at both widths, without the scroll padding the second, without the Spotlight's
    change the third.
  - Not changed: content a person scrolls up under the menu button on a phone still passes under
    it, as under any floating button.
- **Map columns no longer stars Description.** A blank description imports (the Worker pins that
  in `import-blank-description.test.ts`), and the Expected columns table already said No, so the
  star asked people to map a column they can leave out. Date and Amount keep theirs
  (`shared/importMapping.ts`; the star is all `required` drives).
  - Test: `expectedColumnsTable.test.ts` now holds the table's required columns and the starred
    fields to the same list both ways. With Description starred again it fails.
- **The quick add button stands above a phone's home indicator.** The page runs under the
  indicator (`viewport-fit=cover`), and the button sat 16 px from the screen's bottom edge, inside
  the 34 px strip an iPhone keeps for its swipe home. It now stands on the safe-area inset, and
  `--fab-clearance` grows by the same amount, so whatever is scrolled into view from below still
  stops above the button. At 390 with a 34 px inset the button's bottom edge was 16 px above the
  screen's and is 50 px now.
  - Test: `menu-button-clearance.spec.ts` sets a 34 px bottom inset through Chromium's safe-area
    override and expects the button at least 50 px up, Settings' last control brought into view
    from below above it, and nothing under it at the page's end. Without the inset on the button
    the first fails (16 px); without it in `--fab-clearance` the second (the control's bottom at
    748, the button's top at 742). The page's end stays clear either way, since the body's own
    safe-area padding already lifts it.
  - On such a phone a page now ends 96 px plus twice the inset below its last line (the body's
    padding and the clearance each add one), 34 px more than it needs.
- **On a phone, toasts stand above the quick add button.** Up to 768 px they lay across the top of
  the screen, so on a first run the history toast ("20 badges and 26 prints from your history so
  far") lay over the menu button for its 9 s, and a toast lay over each page's own buttons beside
  it: Views and Refresh, Add account, Budgets' period controls, the Settings and Import tabs, the
  period bar once it pins. Toasts now run the width of the screen above the quick add button
  (`Toast.module.css`, `bottom: var(--fab-clearance)`), where a phone's screen holds nothing else
  of the app's, and while the drawer is open they sit under it and its overlay. On the demo at 390,
  with a badge toast and the history toast up, the old placement lay over a page's header
  controls on 14 of 18 pages at rest and over the pinned period bar on Dashboard, Transactions and
  Budgets; the new one lies over none of them, nor over the menu or quick add button. Wider, the
  two toasts are shorter too: 42 and 58 px tall instead of 58 and 80.
  - Test: `menu-button-clearance.spec.ts` puts a badge toast beside the demo's history toast at 390
    and checks what is topmost at each control's centre and corners: neither toast may lie over the
    menu or quick add button, Dashboard's header and period bar (at rest and pinned), Add account,
    or the open drawer's links and toggle, and both must be on screen and on top. On the old rule
    it fails at once (Views and Refresh). Without the drawer rule, or with the container never
    taking its class, the drawer's links fail; with the stack in the quick add button's row, the
    button does.
  - Not changed: while it shows, the stack still lies over whatever page content is under it,
    which scrolls; at rest on the demo that is a control on 8 of the 18 pages, such as a bill's
    Mark paid and Edit. With a dialog open the toasts go back to the top: the next entry.
- **On a phone, toasts go to the top while a dialog is open.** Above the quick add button they lay
  over the lower half of whatever was open over the page (PR #695 review). On the quick add sheet
  one toast covered ".", "0" and Delete and two covered 7, 8 and 9 as well, so 1, 8, 0 tapped just
  after a save read €18.00; the sheet's own failed-save toast covered "Add €42.00", at 360 too; on
  the Add transaction form a toast covered the account and "Show advanced options". While a dialog
  is open the stack now runs across the top again, under the safe-area inset and above the
  dialog's overlay, and goes back above the quick add button when it closes. One signal decides
  it, `aria-modal="true"`: `html:has([aria-modal='true'])` in `Toast.module.css`.
  - Every dialog laid over the app now says it is a modal dialog. 22 overlays had no `aria-modal`
    (Add account, Bills' bill and category forms, Budgets' three, Categories' two, Dashboard
    Views, Add holding, the receipt viewer, Recurring, the three bulk dialogs, Auto Categorize,
    Reconciliation, Changelog, Sign in, Keyboard shortcuts, the period picker, Contact support);
    each has `role="dialog"`, `aria-modal` and a name, 20 of them from their heading (Keyboard
    shortcuts and the period picker kept their label). Seven stay in the page while closed (the
    quick add sheet, the command bar, Transactions' form, Auto Categorize, Reconciliation, Bills'
    subscription catalog and scan) and say it only while open; five of them said it while closed.
    A screen reader now keeps to an open dialog, and the update reload (`userIsMidEntry`) waits
    while one of them is open, as it did for the others. It reads a dialog's own computed style,
    and a closed Reconciliation is hidden by its parent's `display: none`, which does not reach
    the dialog: with the role alone, an update waited for good once Transactions had been opened.
    The parent now sets `visibility: hidden` as well, which does.
  - Measured at 390x844 on the demo, main / 02690f8a / now: with the Add transaction form open one
    toast covers its close button, two cover it and the Expense type button / the account and
    Show advanced options / as on main. The sheet's keypad and last step: nothing / up to six keys
    and Add / nothing. The setup wizard: 2 of 5 points of Leave setup / nothing / as on main.
  - Test: in `menu-button-clearance.spec.ts`, with "Entry added" up the sheet opened again takes
    1, 8, 0 as €180.00 (€18.00 on 02690f8a), its failed-save toast (IndexedDB refusing the write)
    covers none of its last step's buttons and fields, and two toasts cover none of the Add
    transaction form's lower controls; five forms on five pages send a toast to the top; and with
    all 20 pages mounted none holds an `aria-modal="true"` at rest, and on none does an update
    wait. Without the CSS rule the first three and the five fail; with the sheet, the command bar,
    the Transactions form, Reconciliation or the subscription scan saying it while closed, an
    at-rest check fails; without Reconciliation's `visibility: hidden` an update waits on 19 of
    the 20 pages. `dialogsSayTheyAreModal.test.ts` reads the source for an overlay with no
    `aria-modal` before its heading: on 02690f8a's source it lists the 22.
  - Left alone: the Tours menu, which #694 makes a modal dialog; until both are merged it keeps
    the toasts above the quick add button.
- **Views on Dashboard reorders from the keyboard.** A drag was the only way to move a widget under
  Show more. Each of those rows now has Move up and Move down after its toggle, named for the
  widget ("Move Budget Alerts up"). Up is off on the first row and down on the last, and focus
  stays on the button pressed, or goes to the row's other one when the row reaches an end. The
  hint reads "Drag a handle or use the arrows to reorder the widgets under Show more. The others
  have a fixed spot." Rows with a fixed spot keep a blank of the same width, so every toggle ends
  at one edge. Up to 480 px the two stack in a 28 px column and the handle's picture goes (the row
  still drags): side by side they took 68 px from every toggle, and at 390 twelve of the fifteen
  names went onto a second line and the other three onto a third. Stacked, the rows are as tall as before the arrows (twelve at 52
  px, three at 68).
  - Test: `dashboardViewsMoveButtons.test.tsx` checks the twelve names, the ends, two moves and the
    saved order, and the focus; `dashboard.spec.ts` tabs from Budget Alerts' toggle to its Move up
    and presses Enter twice in Chromium. Without the line that puts focus back, both fail
    (Chromium reports the button no longer focused); with the buttons never off, the ends test;
    with the move dropped, the order test. `dashboard.spec.ts` also opens Views at 390 and expects
    the arrows to take at most 28 px across a row and stay 24 px each way; without the phone rules
    they take 92.
- **The change under Net Worth is how far the balances moved that month.** It was the month's
  income less spending set against the month before's, a change of a change, so a month that grew
  the balances could read as a fall: on the demo this month the card read "↓772.00 vs last month"
  while the month added 1,191.00 to the accounts, and now reads "↑1191.00". The figure is now what
  that month's entries did to the accounts Net Worth sums, by each runtime's own balance rule
  (`balanceDeltasFor` on the Worker, now exported, and `computeBalanceDeltas` in local-first),
  counted on those accounts only and rounded to cents. A transfer between two of them moves
  nothing, and neither does an entry that names no account. A range or all time still has none.
  - Test: the contract scenario "the change under Net Worth is how far its balances moved that
    month" (Worker and local-first) expects 1654.5 for a March with pay, spending from two
    accounts, a transfer between them and an entry with no account, and checks February, April,
    an empty May, the other profile and both profiles. Before the fix March came back -65.5 on
    both runtimes. The first dashboard scenario's March now expects 0, since none of its entries
    names an account (it was -100.5). `dashboard-net-worth-change.test.ts` (Worker) and
    `localHandlers.dashboard.test.ts` add an entry whose account is gone and two of 0.1 and 0.2:
    without the filter to the summed accounts both return -50.3, without the rounding
    -0.30000000000000004.
  - Not changed: the card's total is today's, so a past month shows today's balances beside that
    month's change. The runtimes still differ on a transfer with no destination (the Worker takes
    it off the account, local-first leaves the balance alone), and this figure follows each.
- **Main merged in (11 Dec), with #694.** Where both sides had changed the same thing:
  - **One date formatter.** Main's `dayText` (`frontend/src/utils/dayText.ts`, the import step's
    "15 Oct") asked `Intl` for en-GB, which writes "Sept". It now reads `formatDate`
    (`shared/dateFormat.ts`) and keeps its non-breaking spaces, so September is "Sep" there as on
    every page. The PDF report's footer and a Recent Imports row keep main's layout and take
    `formatDate` and `formatMoment`. `bankSummary.test.ts` expects "1 Sep" where it pinned "1 Sept".
  - **Dialogs.** Main gave the dialogs their focus handling (`dialogFocus`, a ref) and test ids;
    this branch names them. Each keeps both. Where main named one with `aria-label` and the
    visible heading says the same (Changelog, Dashboard Views, Receipt), the name is the heading
    (`aria-labelledby`), so `getByRole('dialog', { name })` finds the same dialogs.
  - **Tours.** The sidebar button and the menu it opens are both Tours (B2), over main's tip
    wording for What's New and Take a Tour (M16); the redesign's rail already labels the button
    Tours. `dialog-focus.spec.ts` and `dialog-tab-trap.spec.ts` look the dialog up as Tours.
  - **The quick add button.** It keeps main's `--fab-size` and `--fab-offset` and its place under
    every backdrop (z-index 90), and stands on the safe-area inset:
    `bottom: calc(var(--fab-offset) + env(safe-area-inset-bottom, 0px))`. The room main keeps for
    it at the end of every page (`.main`'s last `padding-bottom`) and the passkey offer above it
    (`PasskeyNudge.module.css`) grow by the same inset. A phone's toasts keep `--fab-clearance`.
  - **Copy.** The Paste CSV note, the two notes on Map columns and the onboarding tip keep this
    branch's wording. The scan offer after an import is main's row in `ImportAfter.tsx`, which
    has no em dash to remove; `oldCopyRewrites.test.ts` reads it there.
  - **The savings gauge in Views.** Main draws the gauge under Show more in a layout whose order
    keeps it there (`gaugeInTail`: one saved with the old Savings rate card, or with a Show more
    widget above the gauge). This branch gives a widget with a fixed spot no drag handle and
    leaves it out of the ordered tail, which hid that gauge. `hasFixedSpot(id, order)`
    (`core/dashboardWidgets.ts`) now counts the gauge only while it sits under the metrics: in
    such a layout the page draws it in the tail, and Views lists and moves it with its
    neighbours. Moved above every Show more widget, it is under the metrics again and fixed.
    `dashboardViewsFixedSpots.test.tsx` covers both layouts; main's `dashboardCircles.test.tsx`
    passes unchanged.
  - **The loan chart's phone test.** `loan-chart.spec.ts` ("brings the chart into view with its
    card clear of the menu button") set its start with `scrollIntoViewIfNeeded()` on the card's
    button and 200 px more. This branch's `scroll-padding-bottom` (the strip kept clear for the
    quick add button) makes that call scroll 283 px on a 600 px window, where on main it scrolled
    nothing, so the card started at 45 px, under the menu button (48 px), before any chart opened,
    and the reveal rightly left it there. The test now places the card at 328 px itself, checks it
    starts clear and that the page scrolled, and keeps its assertion. With the reveal's menu-button
    term removed it still fails (card at 16 px).

### Deploy notes

- `deploy-worker.yml` no longer exports the database before migrating. It records a D1 Time Travel
  bookmark (`wrangler d1 time-travel info`) and writes it to the job summary; a bad migration is
  undone with `wrangler d1 time-travel restore <db> --env <env> --bookmark=<bookmark>`, up to 30 days
  back on Workers Paid. The data stays inside Cloudflare. The prod-update skill lists the new steps
  and the rollback.
- `0033_welcome_once.sql` is data only: it adds a `reminder_dedup` row `(user_id, 'welcome')` for
  every account, so no account that exists before it gets the new Welcome. The migration runs
  before the deploy, so a password account that signs up in between gets the old welcome, with its
  confirm link, and the new Welcome when it confirms.
- `0034_user_state.sql` adds one table, `user_state (user_id, key, value, updated_at)` with primary
  key `(user_id, key)`. Only `/api/account/state` reads or writes it, so it is safe to apply before
  the code that uses it.
- `0035_onboarding_existing_accounts.sql` is data only: it writes a finished `onboarding` record
  (`outcome: 'existing'`, `step` and `started_at` null) for every account with an account, a
  transaction or a bill in any of its profiles, or an `onboarding` row in any profile's settings.
  An account with none of those keeps meeting the wizard, as it did before. Until the Worker serves
  `/api/account/state`, the new app's read of it fails and the app opens no wizard; an account that
  signs up between the migration and the app's deploy and decides the wizard there has the decision
  in its settings, which the app sends to the record.
- `0036_category_kinds.sql` adds two nullable columns to `categories`, `kind TEXT` and
  `essential INTEGER`, with no default and no rewrite: every existing category reads NULL for both,
  which the app reads as "go by the name". Safe to apply before the code: the Worker before it
  names its columns on every insert, and the client before it drops keys its schema lacks.
- `0037_account_credit.sql` adds two nullable columns to `accounts`, `credit_limit REAL` and
  `credit_rate REAL`, with no default and no rewrite. Safe to apply before the code, for the same
  reasons. The code also writes a new `accounts.type`, `credit`: a client from before the tolerant
  account reader (`fix(accounts)`, the reader keeps a type it lacks) fails to load a list holding
  one, so that fix ships in an earlier release, and no rollback goes past it once a credit account
  exists.
- `0038_import_bank_formats.sql` adds one nullable column to `import_logs`, `bank_formats TEXT`,
  with no default and no rewrite: every existing log reads NULL. Safe to apply before the code: the
  Worker before it names its columns on every insert.
- `0039_week_one_mails.sql` adds `users.week_one_mails INTEGER NOT NULL DEFAULT 1` and the index
  `idx_reminder_dedup_key_sent ON reminder_dedup(dedup_key, sent_at)`. Safe to apply before the
  code: nothing before it reads either.
- `0040_week_one_existing_accounts.sql` is data only: it adds `reminder_dedup` rows
  `(user_id, 'week-one:day2')` and `(user_id, 'week-one:day7')` for every account, so no account
  that exists before the week-one mails gets one. It must ship with 0033 or after it, never
  before: 0033 dates every existing account's Welcome claim to the day it runs, and the week-one
  windows count from that claim. An account that signs up between the migrations and the deploy
  is made by the old code, which writes no Welcome claim. A Google sign-up then, or a password
  sign-up that confirms before the deploy, never gets one, so it gets no week-one mail. A password
  sign-up that confirms after the deploy gets its claim from the new code when it confirms, so it
  gets the new Welcome and, counted from that confirmation, the week-one mails like any new
  account.
- `wrangler.jsonc` adds a fourth trigger, `30 8 * * *`, to dev and prod: the week-one mails run on
  it alone. The deploy registers it; nothing else is needed.

### Account email and sign-in

- **`#forgot-password` opens the sign-in screen on the reset form**
  (`frontend/src/components/LoginScreen.tsx`), at load or when the fragment changes to it with the
  screen open. Leaving the form takes the fragment off with `replaceState`, so neither a reload nor
  the app after signing in opens it again. It is a route outside the page router, like
  `#reset-password` (`isNonPageRoute` in `frontend/src/core/hashRoute.ts`): a signed-in app stays
  on its page instead of showing the 404, and `periodStore` keeps the period off it. The Reset
  password button of `renderAccountExists` links there. Only account mode has a sign-in screen, so
  `consumeForgotPasswordLink` (`frontend/src/core/forgotPasswordLink.ts`, called in `index.tsx`
  before render) moves a browser in local-first mode to account mode first, always, as a confirm
  link that needs a sign-in does (`toAccountMode`); a fresh production browser starts in
  local-first mode (`VITE_DEFAULT_STORAGE=dexie`). Data kept on the device is not touched. `frontend/tests/forgot-password-link.spec.ts` opens the link under both boots.
- **The confirm link signs in the browser that signed up.** `POST /api/auth/register` now hashes
  the password before its answer, for every address alike (nothing is read before the answer, so
  it takes the same time whether or not the address has an account), and its answer leaves the
  browser a sign-up marker: an HttpOnly cookie `fm_signup`, host-only,
  `Path=/api/auth/verify-email`, `SameSite=Lax`, `Secure` outside development, `Max-Age=3600`
  (`worker/src/signup-marker.ts`). Every sign-up the route takes sets it with the same attributes,
  whether the address is new, waiting for its link, confirmed or a Google account's, so the answer
  still says nothing about the address; a 400, 429 or captcha 403 sets none. The value is
  `v1.<exp>.<id>.<mac>`: `exp` is the sign-up's time plus `SIGNUP_MARKER_SECONDS`, `id` is 16
  random bytes, and `mac` is HMAC-SHA256 over the JSON
  `["signup-marker","v1",exp,id,address,passwordHash]` with a key derived from `JWT_SECRET` by
  HKDF-SHA256 under the label `token-circles signup-marker v1 env=<APP_ENV>`. The derivation moved
  to `worker/src/derived-key.ts` and is shared with the login check, whose key is unchanged. The
  value holds neither the address nor anything from the password; the hash it signs is the one
  this sign-up computed, which the work after the answer stores for a new account.
  - `GET /api/auth/verify-email`, for an unspent, unexpired link opened without its account's
    session, now signs in (`signInFromSignUp` in `worker/src/routes/auth.ts`) when every one of
    these holds: the link's purpose is `confirm`; its account is a password account that still
    waits for it (`emailUnconfirmed`); the account's address is the link's; the account has no
    confirmed TOTP; and one of the first three `fm_signup` values verifies for the link's address
    and the account's stored `password_hash`, byte for byte, with `exp` in
    `(now, now + SIGNUP_MARKER_SECONDS]` and a 22-character id. Then `spendLink` claims the link,
    as on every other path. On `confirmed` the route calls `issueSessionCookie` with the
    `token_version` it read before the spend, logs `login ok confirm_link`, and answers
    `302 #everified=1&signed_in=1` with the session cookie and the marker cleared (`Max-Age=0`).
    A session of another account that the request carried ends first, since the new cookie takes
    its place: its `auth_sessions` row is deleted by id and account, as `POST /api/auth/logout`
    deletes it, and that account's other sessions stay. When the bound insert writes no session (the account signed out everywhere in between), the
    answer is `#everified=1`: the address is confirmed and the person signs in as usual. Any other
    case keeps the answer it had: `signin_required` with the `fm_email_link` marker, or the link's
    own outcome.
  - The marker matches the browser that set the account's current password. Signing up again at
    an address that waits, with the password the account has, stores that sign-up's hash in its
    place before the fresh link is mailed (`checkSignUpPassword`:
    `UPDATE ... WHERE id = ? AND password_hash = <the one checked> AND email_verified = 0`), so the
    browser that signed up last is the one the link signs in. With another password the account
    keeps its first one, and the first browser's marker is the one that matches. A new password
    since the sign-up means a new hash, and no marker from before matches it. Every sign-up runs
    that one check after its answer, whatever the address: against the waiting account's hash, or
    against `DUMMY_PASSWORD_HASH`, as a sign-in to an address with no account does, for a new
    address, a confirmed one and a Google account's. The work after the answer is one PBKDF2
    check for every address.
  - `GET /api/auth/email-link` is new (`WORKER_ONLY` in `shared/contract/routes.ts`; 30 a minute
    per IP). From the browser's `fm_email_link` marker it answers
    `{ waiting: 'confirm', email: '<masked>' }` for an unspent, unexpired confirm link whose
    account still waits at that address, and `{ waiting: null }` for anything else. The address
    goes out as `maskedAddress` writes it: the first character of the part before the last `@`,
    then `•••` whatever that part's length, then `@` and the whole domain (`k•••@example.com`).
    The full address is not in this answer. It spends nothing and checks no password.
  - The rule is in one place, `shared/confirmLinkSignIn.ts`:
    `CONFIRM_LINK_SIGN_IN = { sameBrowser: true, seconds: 3600 }`. With `sameBrowser: false` no
    sign-up sets a marker and no marker signs in, and `seconds` is the marker's `Max-Age` and its
    longest `exp`; a test holds it to the link's 24 hours or less. The words follow the rule:
    `whereTheLinkSignsIn` and `notYourSignUp` write the two confirm mails, Check your inbox and the
    refused sign-in (`SIGN_IN_REFUSED`). `worker/src/emailTemplates.ts` imports the module by file
    name, `.ts` included, so `worker/scripts/` still load the templates under plain Node; that is
    what `allowImportingTsExtensions` in `worker/tsconfig.json` is for.
  - Mails: Confirm's headline is "One click and you're in." (maff's call of 2026-10-11, held back
    until the link did it) and its preheader "Confirm your address. The link works for 24 hours."
    Both confirm mails say "Open it within an hour in the browser you signed up in and you're
    signed in. Later, or anywhere else, it asks you to sign in first.", and the line for
    someone who never signed up starts "Didn't sign up for Token Circles? Don't open the link."
  - App: `consumeEmailVerifyRedirect` also moves the device to account mode on
    `everified=1&signed_in=1`. A confirm link that answered `signin_required` opens the sign-in
    screen on Finish signing up (`frontend/src/components/FinishSignUp.tsx`, stage `finish` of
    `LoginScreen`): it asks `GET /api/auth/email-link` (`api.confirmLinkWaiting`, which returns
    `{ masked }`), says "This link is for k•••@example.com. Enter that address and its password to
    confirm it and sign in.", and takes the address in an empty, editable `username` field and the
    password in a `current-password` one, so a password manager fills both. It sends them to
    `POST /api/auth/login`, which spends the link it finds in the marker for that account, as a
    sign-in from the form does. Another account's address and password sign in to that account,
    and the app says the link is for another account, as after any sign-in. A 401 asks the route
    again: while the link waits the form says "That email and password don't match. Try again, or
    reset your password."; once it does not, the step says "This link can't finish here anymore.
    Open the newest link in your email, or send a fresh one.", with Send the link again. A page
    open longer than `LINK_WAITING_MS` sends nothing and says the same. With no answer from the
    route the screen goes back to the sign-in form and "Sign in to confirm your address.". The
    second factor, Forgot your password? and the back gesture lead where the form's do, with the
    address typed kept. A change link keeps the form and its notice.
  - Tests: `worker/test/confirm-link-sign-in.test.ts` (44 new); the mail tests in
    `worker/test/email-verification.test.ts`; `sign-in-same-answer.test.ts` and
    `sign-up-after-answer.test.ts` now write the marker's value as V where they compare answers,
    and `sign-up-after-answer.test.ts` counts the PBKDF2 derivations a sign-up makes, by salt, for
    each kind of address (1 new);
    `frontend/src/components/__tests__/finishSignUp.test.tsx` (15 new),
    `frontend/src/core/__tests__/confirmLinkSignIn.test.ts` (6 new), 3 new in
    `frontend/src/core/__tests__/emailVerification.test.ts`, 1 new in
    `loginScreen.backGesture.test.tsx` and in `loginScreen.linkNotice.test.tsx`; and
    `frontend/tests/email-confirm-link.spec.ts`, with two new `@smoke` cases in both boots (the
    link in the browser that signed up signs in; in a second browser it asks for the password,
    signs in there, and leaves the first signed out). The cases that open a link in a browser that
    did not sign up finish on the new step, typing the address and the password, and the first
    of them checks that the route answers the masked address and the page shows no full one; the
    two that sign up in the browser that opens the link now land signed in.

- **The page that finishes a confirm link names the sign-in on its captcha, and checks the address
  as the sign-in form does** (`frontend/src/components/FinishSignUp.tsx`). Main's #683 has each
  captcha widget name the form it is drawn for, and the Worker's login takes only the sign-in
  action; this page, new on this branch, sends to that login and now passes
  `CAPTCHA_ACTIONS.signIn` (the merge with main did not compile without it). Its check was
  `signInProblems`, empty fields only, so an address not in the format went to the Worker and came
  back as a wrong password; it now runs the sign-in form's `signInChecks('login', ...)`, which
  marks it first and keeps the empty-field messages as they were.
- **Tests:** `captchaForms.test.tsx` runs its per-screen suite on this page too (the widget's
  action, the box, a held press, a refused send), and clears the waiting link it notes;
  "draws the widget for its form" fails without the action. `finishSignUp.test.tsx` "marks an
  address not in the format" fails before the change.
- **An address the app keeps and mails holds no control characters, format characters or angle
  brackets** (`STORED_EMAIL_PATTERN` and `storedEmailProblem` in `shared/signInSchema.ts`). The
  older `EMAIL_PATTERN`, `/^[^@\s]+@[^@\s]+\.[^@\s]+$/`, let `"a\x1b]0;T\x07@example.test"` and
  `"<b>x</b>@example.test"` through. The mail templates and the app escape both, so nothing
  rendered wrong, but neither belongs in a stored address. The new pattern is the old one with
  `<`, `>`, `\p{Cc}` (C0, DEL, C1) and `\p{Cf}` (bidi overrides and isolates, zero-width
  characters, the soft hyphen) refused in every part, under the `u` flag; plus addressing, dots,
  hyphens, apostrophes, digits, subdomains and letters in any script still pass. A refusal is
  the answer any badly formed address gets: `emailFormat` with a 400 on registration and support,
  and the email change's own 400 `A valid email is required`.
  - **Stored, so strict:** `registrationProblems` (POST `/api/auth/register` and the sign-up form,
    through `signInChecks('register')`); `requestEmailChange` in `worker/src/email-change.ts` (PUT
    `/api/notifications/settings`), which had its own copy of the old pattern, `EMAIL_RE`, and now
    imports the shared one; `supportProblems` (POST `/api/support/contact` and `SupportContact`),
    whose reply address is not stored but goes into the relay's Reply-To and gets the
    acknowledgement mail.
  - **Looked up, so lenient as before:** `emailProblem` and `addressProblems` (forgot password,
    confirm-link resend, sign-in code request, and the sign-in, forgot and confirm modes of the
    form, `EmailCodeLogin` and `FinishSignUp`), `emailCodeProblems` (sign-in code verify), and
    `signInProblems` (password sign-in, no format at all). An account created before this change
    with an address the strict pattern refuses can still sign in, ask for a reset link and get a
    sign-in code; refusing it there would lock it out with no way to move to another address,
    since the email change needs a session.
  - **Tests:** `frontend/src/core/__tests__/signInSchema.test.ts` (the two examples and one address
    per refused kind, 13 real-shaped addresses accepted, the lookup pattern unchanged and still
    taking them), `worker/test/sign-in-refusals.test.ts` (registration refuses each kind with the
    usual 400 and stores nothing; an account seeded with each still signs in and gets a reset
    link; support refuses markup), `worker/test/email-change.test.ts` (each kind refused like any
    non-address, no mail, no link), `loginScreen.refusals.test.tsx` (the sign-up form marks markup
    with `emailFormat` and sends nothing). The email change test that saved `<b>new</b>@example.com`
    to check the notice escapes it now expects the 400 and checks the escaping on
    `renderEmailChangeNotice` directly.

### Mails

- **Confirm and the Welcome are two mails, and the Welcome goes once** (`worker/src/welcome.ts`,
  migration `0033_welcome_once.sql`). A password sign-up gets Confirm (`renderConfirmEmail`): the
  link that opens the account and nothing else, where 5.17.1 sends one Welcome with the confirm link
  in it. `renderWelcome` loses its `verifyUrl` form, and the catalogue's `welcome-confirm` sample is
  `confirm-email`. Confirm is on the 5.17.1 layout with `MailSpec.unconfirmed`, as the fresh link
  (`renderEmailVerification`) is, so neither carries a link into the app. Until the same-browser
  sign-in ships, Confirm says the link asks for a sign-in, in any browser, and promises no one-click
  confirm (maff's call of 2026-10-11): "One link, one sign-in, and you're in." The
  Welcome (`renderWelcome`) goes to an account once: when its address is first confirmed, by its
  link (opened with its own session, a password sign-in in the browser that opened it, or
  `POST /api/auth/email-link/finish`), a change link (a Google account stored with no confirmed
  address that adds one in Settings: `applyEmailChange` claims it in the move's batch with
  `claimWelcomeOnMove`, only while `email_verified = 0` and only when the move happens, and
  `spendLink` mails it to the new address), Google sign-in, an emailed sign-in code or a reset link;
  and at once for a Google sign-up with a confirmed address. The record is a `reminder_dedup` row
  `(user_id, 'welcome')`. Each confirming D1 batch claims it before the write that confirms the
  address, and only while `email_verified = 0` (`claimWelcomeOnConfirm`), so of two confirmations
  that race only one sends it. The mail goes in `waitUntil`, best effort: a failed send is logged
  (`[email] Resend <status>` by `sendMail` when Resend refuses it, `Welcome email failed:` when the
  send throws) and is not retried; the claim stays. `resolveGoogleUser` returns `welcome`; `spendLink`
  and `confirmWithOwnLink` take the route's welcomer.
- **"Already has an account" has Reset password** (`renderAccountExists`): a quieter second button
  after Sign in that opens the sign-in screen on the reset form, `#forgot-password` (above). In
  5.17.1 the mail has Sign in alone and says the reset is on the sign-in screen.
- **The week-one mails** (`worker/src/weekOne.ts`, renderers `renderWeekOneDay2` and
  `renderWeekOneDay7` in `emailTemplates.ts`). Day 2 goes only while no transaction in any of the
  account's profiles has an `import_id`; day 7 only once one does. Day 0 is the account's Welcome
  claim, the `reminder_dedup (user_id, 'welcome')` row every confirm path writes in the batch that
  confirms the address, so no new column records when an address was confirmed; its `sent_at` is
  UTC, as are the windows: day 2 in `[2, 5)` days, day 7 in `[7, 10)` (`WEEK_ONE`). They run on a
  trigger of their own, `30 8 * * *` (`WEEK_ONE_CRON`), and `index.ts` `scheduled` runs nothing
  else on it, because D1 allows an invocation 1,000 queries on Workers Paid and the 08:00 run's
  reminders and sheet syncs spend from the same budget; a full week-one run is at most about 552
  (`WEEK_ONE_BATCH`). Half an hour apart, the two senders never call Resend at once either. A
  window of days instead of a day catches up a missed run.
  Every confirmed account is eligible whatever its plan; they skip `withinQuota`/`recordSend`, so
  Free's `remindersPerMonth` of 0 does not stop them and they do not count against a paid plan's.
  `users.week_one_mails = 0` or `notifications_unsubscribed = 1` stops them. Each send claims
  `week-one:day2` or `week-one:day7` first, with the mail's condition, the switch and the
  unsubscribe in the same `INSERT OR IGNORE ... SELECT`, so a re-fired cron or an import between
  the query and the send is seen. A claim is given back only when Resend certainly refused the
  mail (a 4xx, or no API key); a timeout, a network error or a 5xx keeps it, because a duplicate
  is worse than a miss, and a 429 ends the run. At most 50 of each per run (`WEEK_ONE_BATCH`),
  oldest day 0 first. Day 7 counts, from the profile with the most imported transactions:
  entries imported, tracked months in the 13-month window (`shared/trackedMonths.ts`), active
  subscriptions and bills, and entries other than transfers without a category; its next step is
  the first of `shared/orientation.ts` `nextSteps` with the facts the Worker can count (the
  subscription scan, the month in the red, the top category without a budget and the cushion read
  as "does not apply"). No amount, category or merchant name reaches the mail.
- **Day 2 names the YNAB file that imports** (`renderWeekOneDay2`). It said "and so do YNAB
  exports", as the welcome did before main's #674, which sent people to either file of YNAB's
  Export Plan download; only the Register file imports. The YNAB part is its own two sentences
  now, the welcome's: "So does the Register file in a YNAB plan export, with its accounts and
  transfers. Its starting balances go to accounts that are new or still empty." Guard:
  `worker/test/week-one-mails.test.ts` "the day-2 mail itself" fails without the change. No mail
  was sent for it.
- **The week-one stop link and its headers.** The week-one sender passes `rendered.listUnsubscribe`,
  which `renderMail` sets from `MailSpec.unsubUrl` (5.17.1), to `sendMail`'s `listUnsubscribe`
  (#648), so a week-one mail's stop link and its List-Unsubscribe header are the same URL. `sendMail`
  also returns Resend's `status` on a refusal, which the week-one sender reads.
  `MailSpec.unsubLabel` words the footer link and its text line ("Stop first-week mails"); a mail
  without one keeps "Unsubscribe".
- **`/api/notifications/unsubscribe?token=...&list=week-one`** (`routes/notifications.ts`). GET
  shows "Stop first-week mails?" with one button that posts back to the same URL, and changes
  nothing; once they are off it says so with no button. POST, from the button or an RFC 8058
  one-click request, sets `users.week_one_mails = 0` and leaves `notifications_unsubscribed` alone,
  so a paid plan's reminders keep coming; it is idempotent and answers an unknown token 400. The
  link without `list`, or with any other value, is the general unsubscribe as #648 made it, and
  that stops the week-one mails too; its page and its done page now name first-week mails among
  what it stops, and both say Send me reminders again in Settings turns them back on.
  `worker/test/week-one-unsubscribe.test.ts`.
- **Send me reminders again (#649) and the week-one stop.** `POST /api/notifications/resubscribe`
  lifts `notifications_unsubscribed` only. A week-one stop (`week_one_mails = 0`, from the
  `list=week-one` link or the Settings switch) is not undone by it; the week-one switch in
  Settings turns it back on while a mail can still come. Both rows of the Email reminders card read
  the same `unsubscribed` from `GET /api/notifications/settings`, so after a resubscribe the
  week-one switch leaves its disabled state at once. The resubscribe route needs a plan with
  reminders and #649 hides its button on Free, so a Free account that used the general unsubscribe
  keeps its week-one mails off.
- **The week-one switch in Settings** (`frontend/src/features/WeekOneMails.tsx`). `GET
/api/notifications/settings` adds `weekOneMails`, `weekOneAhead` (the Welcome claim is under 10
  days old and day 7, always the last, has not gone) and `unsubscribed`; `PUT` takes `weekOneMails` with no
  plan gate. The switch sits in the Email reminders card outside the plan lock, shows only while
  `weekOneAhead`, and saves by itself when flipped. After a general unsubscribe it shows off and
  disabled. `ToggleField` takes `disabled`.

- **The Welcome's Find your subscriptions opens the scan.** Its link was `#bills`, the list of
  bills, with the scan one tab and one button away. It is `#bills?scan=1` now, the address Getting
  started's subscription step already used: Bills opens on Subscriptions with the scan running
  (`openScanFromLink`, `takeHashFlag`). New `shared/billsRoute.ts` holds `SUBSCRIPTION_SCAN_HASH`
  for both (`WELCOME_STEPS` in `worker/src/emailTemplates.ts`, and `shared/orientation.ts`), as
  `shared/importRoute.ts` does for `#import/bank`, and the step's link reads Scan for subscriptions
  instead of Open Bills. `SubscriptionScanPanel` (`frontend/src/components/SubscriptionScan.tsx`)
  now tells no transactions at all from none that recur: with none it says "No transactions to scan
  yet." and, given `onImport` (the modal passes its `onClose`), offers Import a statement, a link to
  `#import/bank` that closes the modal as it goes. The setup wizard passes no `onImport`. Guards:
  `worker/test/email-templates.test.ts`, `welcome-once.test.ts` and `email-verification.test.ts`
  (the step links `#bills?scan=1`, in the html and the text), and
  `frontend/src/features/__tests__/billsScanLink.test.tsx` (an empty space gets the nothing-to-scan
  state and the link to `#import/bank`, which closes the scan; a space with one transaction and no
  subscription keeps the old empty state with no import offer, as the control). Each guard fails
  with its change taken out.

### The first week, lived locally

- **The week-one run counts from its scheduled time** (`worker/src/index.ts`, scheduled): the
  handler passes `new Date(event.scheduledTime)` to `runWeekOneMails` instead of letting it read
  the time it starts. A late invocation now sends what the 08:30 run would have, and a run fired
  locally for a chosen instant sees that instant. In production the two differ by the invocation's
  delay, so no window moves by more than that; there is no CHANGELOG.md entry, as nothing a person
  sees changes. `worker/test/week-one-cron.test.ts` fails without it.
- **A development mail sink** (`worker/src/email.ts`, `devMailSink`, var `DEV_MAIL_SINK`): a Worker
  with no `RESEND_API_KEY`, `APP_ENV` exactly `development` and `DEV_MAIL_SINK` a plain `http:` URL
  on `127.0.0.1`, `localhost` or `[::1]` (no user or password) posts each mail there instead of
  skipping it. Any other value is refused with a `[email] DEV_MAIL_SINK is not used: <reason>`
  warning. `sendMail` builds the Resend body once, and the sink gets that same body; a 2xx with an
  id reads as Resend's acceptance (`{ sent: true, id }`), a refusal as
  `{ sent: false, error, status }`, and a mailbox that is down throws, so each caller behaves as in
  production: a week-one claim stays. The sink does not follow redirects: a 3xx is a refusal.
  Neither the body nor the links are logged. Deployed Workers
  are unaffected: dev and prod have `APP_ENV` `dev` and `production` and a Resend key.
  `worker/test/dev-mail-sink.test.ts` covers each condition, the refused hosts (`example.com`,
  `10.0.0.1`, `127.0.0.1.evil.test`, `localhost.evil.test`, `127.0.0.1@evil.test`, https, garbage
  and more) and the kept claim.
- **A local mailbox** (`frontend/scripts/mailbox.mjs`): listens on 127.0.0.1 only, answers only
  requests addressed to this machine by their Host header, takes `POST /emails` as Resend does and
  serves `GET /mails?to=`, `/mails/<id>`, `.html` (strict CSP), `.txt` and an index page. Each mail
  is kept in memory and as `<id>.json`, `.html` and `.txt` in its folder under an id it makes; it
  logs only `[mailbox] took <id>`. It takes only the Worker's JSON posts (no `Origin` or
  `Sec-Fetch-Site`), keeps the known fields with its own id and time, and keeps the newest 1,000
  mails or 64 MiB. Its ids only increase, so mails from one millisecond sort in the order they
  came. `playwright.config.ts` starts it first on `E2E_MAIL_PORT` (8797) with its folder in
  `E2E_MAILBOX_DIR`, and gives the Worker `WORKER_VARS` (`CORS_ORIGIN` and
  `API_PUBLIC_ORIGIN` on localhost at the run's ports, and `DEV_MAIL_SINK`), which
  `serve-worker.mjs` passes to `wrangler dev` as `--var` on every start (`WorkerSupervisor` option
  `vars`).
- **The time machine** (`worker/scripts/time-machine.ts`, `frontend/tests/time-machine/`): puts an
  account on day N of its first week by moving the instants of its own use back (data back), with
  every clock left real; sessions, links, limits, logs and chosen dates stay. One D1 batch, worked
  out from day 0 and checked against it in every statement, so the same move twice lands once.
  `worker/test/time-machine.test.ts` fails when a migration adds a time column that none of its
  lists names. The daily job is fired through `wrangler dev`'s own
  `/cdn-cgi/handler/scheduled?cron=30+8+*+*+*&time=<ms>`, always at the real now.
  `pnpm -C frontend run time-machine` (`up`, `day`, `fire`, `state`, `mails`, `mail`) drives it by
  hand.
- **A first-week spec** (`frontend/tests/first-week-journey.spec.ts`, not `@smoke`): sign-up
  confirmed through the mail, setup and Progress on day 0, nothing on day 1, the day-2 mail once
  with this run's links, an import, the day-7 mail and the Settings switch gone, a stop link that
  keeps the day-7 mail away, and local-first on `page.clock` across the end of October. About 50
  seconds.
- Docs: [docs/time-machine.md](docs/time-machine.md), with the clock map, the frame and what it
  cannot simulate.
- **The first-week spec expects the mails as #693 wrote them**: the welcome's subject is "Welcome to
  Token Circles: start with a year", and the day-2 mail's import link is `BANK_IMPORT_HASH` from
  `shared/importRoute.ts`, as the mail's own is. Both server tests failed on main after #691 and #693
  merged: the spec is not `@smoke`, so neither PR ran it, and each passed on its own.

### Onboarding

- **Each wizard step opens at its top, with focus on its heading.** The body (`.body`,
  `data-test-id="onboarding-body"`) kept its scroll position across a step change, so on a short
  screen a step opened as far down as the last one was left: at 390x600, 45 px into "Name your
  space" and 202 px into the import. Focus stayed on the Continue button, or fell to `<body>` when
  that step's content went. An effect on `onboardingStep` (deferred, so not on open, where the panel
  takes focus) sets the body's `scrollTop` to 0 at once and focuses the new step's heading
  (`data-step-heading`, `tabindex="-1"`, `preventScroll`, no focus ring). Enter in the name,
  Escape and the import step's `showTheWork` are unchanged. The report of "Name your space" opening
  scrolled down at 1280x800 was the overlay scrolling (entry above, 450 px in one measured run),
  not the body, whose `scrollTop` was 0 every time. `tests/onboarding.spec.ts` ("a new step opens at
  its top") checks by mouse, by Enter, through a confirm and going back.

### Local-only setup over the demo's example profiles

- **The switch to local-only knows what it lands on.** `chooseLocalOnly` (OnboardingWizard.tsx)
  reads the local database before its confirm with `readLocalWorkspace` (new
  `components/onboarding/localOnly.ts`): only when `indexedDB.databases()` lists `finance-manager`,
  opened with no version (no upgrade runs), the `profiles` store read and the connection closed; an
  `upgradeneeded` (the database went between the listing and the open) aborts the creation, so the
  read never makes a database, seeds the examples or writes anything. `classifyLocalProfiles` sorts
  the result into `none`, `examples` (every profile an example name), `own` (their names, oldest
  first) or `unknown` (no `databases()`, or a failed read), and `localOnlyQuestion` words the
  confirm for each. It used to say "This browser already has a local workspace (from the demo,
  say). You carry on with that one" whenever the database existed.
- **A one-shot marker opens setup after the switch.** `chooseLocalOnly` sets
  `finance_local_setup_pending` (`LOCAL_SETUP_PENDING_KEY`, `markLocalSetupPending` in
  onboardingStore.ts). `whereToOfferOnboarding`, for the local owner with the marker, reads
  `/api/profiles`: no profile of the person's own (`isExampleProfileName` false for none) answers
  `space`, past the pristine check and any decision in the workspace's settings; one of their own
  clears the marker and the pristine check runs as before; a failed read opens nothing and keeps
  the marker. `decide()` (finish, skip, Close, Escape) and the space step's save clear it. Signed
  in, the marker is never read.
- **The space step never renames an example.** In local-first, with the current profile an example
  (`overExample`), the form checks the name as a new profile's, offers "Personal Profile" instead of
  the example's name, and `save` creates the profile and selects it through `props.selectProfiles`,
  as the empty-workspace path does; "Run setup again" in the demo renamed Example Low Income before.
  Under the currency, a fieldset (`onboarding-examples-choice`, SpaceQuestions.module.css's chips)
  offers Remove them (default) or Keep them, with a note naming what goes. Remove runs after the
  new profile is selected: `api.deleteProfile` for each example, the Danger Zone's path
  (`DELETE /api/profiles/:id`, `profilesDelete`, `clearProfileData` with `deleteProfiles`), then
  the app's profile list drops them and `bumpProfileVersion`. One that fails stays, and a warning
  toast (`EXAMPLES_NOT_REMOVED`) names Settings, Exports, the Danger Zone; setup goes on. Accounts
  are unchanged: `overExample` and the choice need `getStorageMode() === 'serverless'`.
- **Deleting a local profile takes the seed's emergency fund plan with it.** `clearProfileData`
  with `deleteProfiles` removed the profile's rows in every store with a `profile_id`, its
  accounts' `balanceHistory` and its `PROFILE_SETTING_KEYS` settings, but not
  `emergency_fund_config_<id>`, which `seedDemoProfiles` writes for each example and nothing reads:
  it stayed in every settings read and backup. It goes now (`emergencyFundConfigKey`, idb.ts). The
  delete leaves nothing on profile 0, so `fileUnfiledRows` ("Recovered entries") finds nothing.
- **Follow-ups from the pre-merge review.** The marker (`LOCAL_SETUP_PENDING_KEY` and its three
  helpers, moved to `core/onboardingFlag.ts` and re-exported from onboardingStore.ts so
  `demoMode.ts` need not import the store) is also cleared by LoginScreen's `tryDemo`, by
  `applyDemoModeFromUrl` and in the `isServerAccount` branch of `whereToOfferOnboarding`, so a
  return to the account by `?plan=`, a confirm link, Sign in or Settings no longer leaves it to
  open setup over a later demo. `readLocalWorkspace`'s `own` result carries the profiles' `ids`,
  and `chooseLocalOnly` selects the oldest before its reload (`leaveSelectionForLocalWorkspace`,
  localOnly.ts, so the wizard itself still writes neither key) instead of removing
  `currentProfileId` and `selectedProfileIds`, which let App open the lowest id, Example Low
  Income. Over an example (`overExample()`), the space step starts with no stored guidance
  answers, so About this space no longer shows the example's region and saves `skipped` on the
  new space. Tests: `demoMode.test.ts`,
  `loginScreen.tryDemo.test.tsx`, `onboardingAfterLocalOnly.test.ts` (a real `account-1` boot that
  never reads `/api/profiles` and drops the marker; a failed profiles read keeps it),
  `onboardingOverExamples.test.tsx` and `localOnly.test.ts`, and `onboarding-server.spec.ts`
  ("beside the examples, a profile of your own is what the app opens on").
- **Tests.** `exampleProfilesRemoved.test.ts`: the real seed, then each example deleted through the
  router, leaves no row, balance history or setting naming them (failed on the
  `emergency_fund_config_` keys before). `onboardingAfterLocalOnly.test.ts`: the marker opens
  `space` over examples, also where the settings say `completed`, clears over an own profile, and
  goes on skip and finish. `localOnly.test.ts`: the read for each case, an older database left at
  its version, no database made, and each confirm text. `onboardingOverExamples.test.tsx`: create
  and select over an example, remove, keep, a failed removal, an own profile renamed as before,
  accounts unchanged, and the confirm before the switch. `tests/onboarding-server.spec.ts` ("keeping
  the data in this browser, over the demo"): the demo, then a new account's setup, local-only, the
  space over the examples (checked at 375 px wide), Remove, and only "Our flat" left, in IndexedDB
  and the header, with no setup on reload.

### Setup wizard

- **The setup wizard on a phone: three counted steps, one footer row, a statement in one tap.**
  Frontend only: no migration and no API change. Measured with the same script before and after,
  at 30 cells (widths 320, 360, 375, 390 and 430; heights 568, 667 and 844; dark and light), every
  screen of the wizard at each:
  - **Before**: the footer wrapped to 3 rows and 170.5 px at 320 to 390 wide (Back, Skip setup,
    Don't import and the primary) on the account, import and subscriptions steps; the header was
    80 px; the import step's column mapping was 1,438 px taller than its screen at 320x568 (5.5
    screens), with 16 inputs under 16 px, which iOS Safari zooms into on focus; one screen had 32
    targets under 44 px; text went down to 10.5 px; and the core path took 12 taps from opening
    setup to an imported statement.
  - **After**: the footer is 70 px and one row at every cell, its buttons 48 px; the header 56 px,
    its buttons 44x44; every input 16 px; two screens scroll on a 568 px tall phone, About this space by 10 px (22 px at 320 wide) and the subscriptions by 23 px at 320 to 390 wide, and every other screen fits at all 30 cells; every target is 44 px or more (Getting started's next-step link on Done was the last, at 41 px: below), and the smallest text is 12 px, in the subscription scan and in Getting started; 6 taps from opening
    setup to an imported statement (Continue, Continue, Add account, Choose a file, the file,
    Import 7) and 8 to the dashboard (Track 2 subscriptions, Go to my dashboard).
  - **Steps.** `ONBOARDING_STEPS` is unchanged. The wizard opens on `space`, whose first screen is
    the name and base currency under "Welcome to Token Circles": the welcome screen (91 words, 5 em
    dashes, nothing asked) is gone, and the local-only switch moved onto this screen in server
    mode. While `benchmarksShown()`, `space` has a second screen, About this space
    (`SpaceQuestions` with `compact`: the regions in two columns, each count on one row, every chip
    44 px, `3+` for three or more via `short` in `regionWords.ts`). Account: "Add your main
    account"; Enter in a field adds it, as the footer's Add account does, and adding one moves on
    to the statement with no "created" toast. Back on the step it reads "Your accounts", lists them
    and takes another. Statement: below. Subscriptions only after an import that brought
    transactions in; with none, `import` goes to `done`. Done: one line of what was set up
    ("Personal Profile has 1 account, 7 new transactions and 2 tracked subscriptions.") and Getting
    started's next steps. `SHOWN_ONBOARDING_STEPS` (every stored step but `welcome`) is what Back
    and Continue walk, and `openingStep()` opens none and `welcome` on `space`.
  - **Header and footer.** The header has Back (the logo on the first screen), "Step N of 3" in an
    orbit ring (`onboarding-progress`), and Close (`aria-label="Leave setup"`). Close and Escape
    ask once, naming what is left on that step (`leaveSetupQuestion`), with Leave setup and Stay.
    On the subscriptions it says "Your import is saved" only after a statement went in on this
    visit; setup reopened there from an earlier one asks "Leave setup? Bills can scan your
    transactions for subscriptions any time, and Settings can run setup again." On Done, Escape
    finishes as Go to my dashboard does, without asking (the record comparison, below). Getting
    started's next-step link, on Done and on Dashboard's card, is at least 44 px tall on a phone
    (480 px wide or less, where its title and page stack and their text alone was 41 px) and on
    any touch screen; with a mouse it keeps its height. The footer is one row: a quiet Skip on the optional steps and the primary filling the rest. A
    step's Skip asks only when it would drop something: an account with a name or balance typed
    in, a statement ready to import. On a phone the panel is the screen, capped at `100dvh`
    (`100vh` first, for a browser without `dvh`): at 320x568 About this space had pushed the footer
    22 px under the bottom edge. The middle's last 20 px fade while the step goes on below
    (`data-more-below`), and once it is scrolled down its first 20 px fade too
    (`data-more-above`): on a phone the header has no ground of its own, and a heading scrolled up
    under it was cut hard at the edge. `scroll-padding-top` and `-bottom` stop a control brought
    into view clear of both.
  - **No orbit field behind the text on a phone.** At 620 px and narrower the panel is the screen
    and has no ground, so the orbit field drew straight behind the step: its haze behind the middle
    of every step, its tokens drifting across the leads and the headings. Measured on the painted
    screen (Tests, below) before this change, at 390x844 in the light theme: the space step's lead
    1.4:1 with a token behind it, the currency hint 3.75:1, the account's balance hint 3.57:1 and
    the list of banks 4.04:1; in the dark theme each step's heading 2.81:1, under the 3:1 large
    text needs, and each lead 1.47:1. The field is not drawn there now (`.backdrop`,
    `display: none`): the sky's gradient stays, and the progress ring and Done keep their orbits.
    Wider, it stays behind the glass panel; the only lines under AA there were the plan's, and
    those from its own colour (next).
  - **`--primary` as text.** The link buttons (Keep my data in this browser only, Bring in another
    statement) and the subscription scan's plan (`.plan`, "Standard" beside Netflix) set
    `--primary` as their text colour: in dawn-light 4.13:1 on the sky's middle, 3.72:1 at its top,
    and 4.0:1 for the plan on its own tint. Both read
    `color-mix(in oklab, var(--primary) 70%, var(--text))` now: `#2e53a7` in dawn-light (5.18:1
    at the worst, the sky's top under the tint), and lighter, so stronger, on the dark themes
    (`#92b5ff` in orbit-dark, `#85bcfd` in instrument-deck). The plan is on Bills' scan too.
  - **A chosen chip's text** (`SpaceQuestions.module.css`) reads `--on-primary` instead of
    `#ffffff` with a dark-theme rule for `var(--bg)`: the same colour in all three themes, from one
    token, so PR #670's guard against a colour literal on a primary fill passes it.
  - **The statement** (`components/onboarding/FirstImport.tsx`, on `createImportFlow`). One file.
    A bank the adapters detect is processed, mapped and previewed (the dry run) in the background,
    with the defaults the Import page's tap-through took: the bank's own columns, every
    transaction that is not a duplicate, every new category, no budgets from spending. The account
    comes preselected: the one the bank names, else the one setup just created on this visit, else
    one the profile has (the newest in the statement's currency, else the newest whose currency is
    not known), and a new one named for the bank only when no account fits: a profile with none, or
    only accounts kept in another currency. Setup reopens at the statement after a
    reload (the person away at the bank's app, exporting the file) or when run again over a profile
    with accounts; before, it offered "New account: Revolut EUR" there, and one tap on Import made a
    second account beside the first and split the money between them (`loadBankAccounts` now
    carries each account's currency). The card names the bank and the count on one line
    ("Revolut · 7 new transactions") and the dates on the next (`onboarding-import-dates`), each
    date held together with no-break spaces: on one line, the card wrapped inside a date at 390
    wide ("14 Apr to 1" / "Jul") and left a "·" at a line's end at 320. The screen shows the file, the bank, the account, how many transactions are
    new and the categories it adds, and the footer says `Import N`. N is the ticked rows less the
    rows the dry run found stored, by index: `existingDuplicateIndices` in `importFlow.ts`, from
    the dry run's `duplicate_indices`. A statement's repeats of its own rows are unticked already
    and in that list too, so subtracting the dry run's count took them off twice
    (`firstImportCount.test.ts`). A statement with nothing new says so. A file the defaults cannot
    import (a bank the adapters do not know, a table of any other kind, a file that does not read)
    offers Open in Import, which leaves setup waiting (see "Setup waits on the Import page" below)
    and hands the file to the Import page
    (`features/import/importHandoff.ts`; `Import.tsx` takes it once the page is active, on Bank
    Imports for a bank it knows, else on File Upload, which goes on to the column mapping), or Skip.
  - **A YNAB Register file in the statement step.** Main's #674 made a Register file (Export
    Plan's download) import each row into the account its Account column names
    (`namesItsAccounts(row)` in `features/import/importFlow.ts`, true when the adapter's
    `meta.accounts` is not empty); the account chosen for the file is only the fallback for a row
    without one. The step still showed "Goes into" with the account it had preselected, "New
    account: YNAB" on a profile with none, and after the import said "Imported 3 transactions into
    YNAB." (or "into Main checking", the account setup had just made), though no row went there.
    For such a file the step now drops "Goes into" for `onboarding-import-accounts`, "Each row goes
    to its own account: Test Checking and Test Savings." (the file's accounts, up to three, then
    "and N more"), and the done line names the accounts the new rows went into, each row's own
    account and a transfer's other end, read from the dry run's rows when Import is tapped
    (`importedInto` in `FirstImport.tsx`; afterwards every row of the file counts as here already),
    or their count past three ("into 5 accounts"). A file that names no accounts keeps "Goes into"
    and its done line as before.
    - No empty account came of it, before or after: the preselected target stays on the file
      (`flow.updateBankFile(0, { targetAccount })`) as the fallback, and the import creates
      accounts only from the rows' accounts and transfer ends. The cases below asserted the
      accounts before the change and passed that part: `Test Checking` and `Test Savings` only on
      a fresh profile, and the account setup made has no transactions.
    - The merge of 5.17.5 had dropped main's YNAB sentence from this step (main put it on the old
      wizard's full importer). It is back on the picker as `onboarding-import-ynab`, under the
      banks line, in main's words with one verb changed: "Choose the Register file" for "Drop":
      the step's file input is hidden and its label is no drop target, so nothing can be dropped
      there.
    - Tests: `onboardingFirstImport.test.tsx` "a YNAB Register file" (4: the picker sentence; no
      "Goes into" and the accounts line; only the two named accounts made and the done line; the
      account setup made gets no rows and is not named). All four failed before the change (the
      picker sentence missing, the select present, "into YNAB.", "into Main checking.").
      E2E, cloud: `onboarding-server.spec.ts` "a YNAB Register file goes into the accounts it
      names, and none for the file, on the Worker" (@smoke). Run on the code before the change
      it failed at the picker sentence; with those checks taken out it showed "Main Checking" and
      "New account: YNAB" in "Goes into", the Worker holding Main Checking (no rows), Test
      Checking and Test Savings, and "Imported 3 transactions into Main Checking.".
  - **Badges wait for the wizard** (`core/achievementsStore.ts`). Badges earned while
    `onboardingOpen()` are held and announced when it closes, for the profile still in use, as one
    summary on a first run. Setup's own writes earn them (a first account, a first import); their
    toasts stacked over the header's Back and Close, and See badges changed the page behind.
  - **`SubscriptionScan`** takes `hideRescan` (setup scans once, right after its import) and `quiet`
    (no "added" toast: setup's summary says it). Under `pointer: coarse` its rows, price field and
    frequency are 44 px tall with 16 px text, and the merchant line wraps instead of being cut
    short. That applies to the Bills scan on a phone as well.
  - **`--on-primary`**, the text colour on a `--primary` fill, per theme: `#ffffff` in dawn-light
    (white is 4.6:1 on its primary), `#0a0e1c` in orbit-dark (white is 2.7:1, this 7.1:1) and
    `#0b0d10` in instrument-deck (white is 2.5:1, this 7.7:1). Setup's primary button uses it; a
    chosen chip already had dark text on the dark themes (`var(--bg)`). `TagsPage.module.css`
    (`.primaryButton`) and `ApiAccess.module.css` (`.primaryBtn`) already read
    `var(--on-primary, #fff)`, so they get the dark text on the dark themes too. The app's other
    primary fills still set white: a follow-up.
  - The tour menu's entry reads "Run setup again (your space, an account, a statement)"; it read
    "Run the Setup Wizard (accounts, imports, subscriptions)".
  - **Tests**: unit `onboardingFirstImport.test.tsx` (21, two of them setup reopened at the
    statement over accounts the profile has, two the leave question on the subscriptions, four a
    YNAB Register file),
    `firstImportCount.test.ts` (3), `firstImportDates.test.ts` (3), Escape on Done in
    `onboardingDoneStep.test.tsx`, `importOpensHandedFile.test.tsx` (3), three held-badge cases in `achievementsStore.test.ts`, two
    in `SubscriptionScan.test.tsx`, and the wizard's own suites rewritten
    (`onboardingForms.test.tsx`, `onboardingOnTheAccount.test.ts`, `onboardingStore.test.ts`,
    `onboardingSpaceAnswersFail.test.tsx`, `createdProfileIsSelected.test.tsx`,
    `importRulesFollowProfile.test.tsx`). E2E: `onboarding.spec.ts` rewritten, with three `@smoke`
    cases (the core path; a statement imported in one tap, through Track 2 subscriptions to the
    summary; a file the defaults cannot read, opened in Import), every line of text read on the
    painted screen, and every step on a touch screen at 390x844, 375x667 and 320x568 in both themes
    (header 56 px, its buttons 44x44, one footer row with 48 px buttons, 16 px fields, nothing
    under the screen's edge, the statement card's two lines one line each, Done's next-step links
    44 px). The painted screen is `tests/painted-contrast.ts`: each line of text made transparent,
    the screen captured with the orbit field's animations stopped at six points of their orbits,
    and the line's colour composited over every pixel of its box, the worst kept; WCAG AA, 4.5:1,
    or 3:1 for large text. It reads every screen from the space to Done, wide and at 390x844 and
    320x568, in both themes, and on a phone it also fails any line the field paints behind (a
    capture with the field hidden, compared pixel by pixel). It replaces an estimate from computed
    colours that left the field out. Held sideways, the step's heading, lead and first question show
    above the footer as it opens, and the top fades once scrolled. Signed in
    (`onboarding-server.spec.ts`): the space step with Keep my data in this browser only, read the
    same way at three sizes, and an account added, the page reloaded, setup reopened at the
    statement and the statement imported into that account: one account on the Worker, seven
    transactions in it, and back on the account step the form blank for another.
    `onboarding-server.spec.ts`, `onboarding-form-errors.spec.ts`, `onboarding-page-behind.spec.ts`
    (its short-phone case now scrolls About this space: the name screen fits 320x568),
    `orientation.spec.ts`, `circles.spec.ts`, `dashboard-circles.spec.ts`, release `s04` 4.7 and
    `s13` 13.3 follow the new steps. The specs that leave the wizard from a locator handler accept
    its confirm by `confirm-accept`: its button reads Leave setup now, not Confirm.
  - **Test ids.** Gone: `onboarding-step-welcome`, `onboarding-account-date`,
    `onboarding-import-loading`, `onboarding-import-process-bank`, `onboarding-import-summary`,
    `onboarding-import-to-mapping`, `onboarding-import-to-preview`. New: `onboarding-step-about`,
    `onboarding-progress`, `onboarding-account-skip`, `onboarding-subs-skip`,
    `onboarding-done-summary`, `onboarding-backdrop` (the orbit field), and on the statement
    `onboarding-import-` `choose`, `input`, `pick`, `banks`, `file`, `meta`, `dates`, `remove`, `target`, `categories`, `nothing-new`, `problem`, `open`,
    `done` and `another`. Same id, new place: `onboarding-skip` (the header's Close, still asking),
    `onboarding-back` (the header's Back), `onboarding-account-create` (the footer's Add account),
    `onboarding-import-skip` (the footer's Skip), `onboarding-import-selected` (`Import N`),
    `onboarding-subs-add-continue` (`Track N subscriptions`).

- **How old and new setup records compare.** The record's step names and its forward-only rule
  are unchanged (`shared/accountStateKeys.ts` points here). What a name means moved with the new
  steps:

  | `step`          | Started before this build             | Started from this build                                  |
  | --------------- | ------------------------------------- | -------------------------------------------------------- |
  | `welcome`       | opened, nothing answered              | never written; an old record at it reopens on `space`    |
  | `space`         | went past the welcome, on the name    | opened (the first write), on the name or About           |
  | `account`       | the space saved                       | the space saved, and About answered where it shows       |
  | `import`        | past the account step                 | past the account step                                    |
  | `subscriptions` | past the import step, imported or not | imported transactions on the statement step              |
  | `done`          | past the subscriptions step           | past subscriptions, or past the statement with no import |

  `outcome: completed` came only from Done's Finish. It now also comes from Escape on Done
  (Open in Import decides nothing: the record stays unfinished at `import`, or at `subscriptions`
  once anything came in, until setup is finished or left): before this build Escape there asked
  "Leave setup?" and,
  confirmed, recorded `skipped` at step `done`; now it finishes as Finish does, records
  `completed` and asks nothing, since the person reached Done. An old `skipped` at `done` is
  therefore a new `completed` at `done`: count them together. So the comparable counts are: old `welcome` and `space` together against new `space`
  (stopped before saving a space); `account` and `import` as they are; old `subscriptions` and
  `done` against new `subscriptions` and `done` (got past the import step). New records say who
  imported during setup only up to `subscriptions`: one at `done` may have come straight from the
  statement step, so whether it imported is in its transactions, not its record. Split the cohorts
  on `started_at` (UTC, `YYYY-MM-DD HH:MM:SS`) at this build's deploy time; a record started before
  and taken up after it keeps an old name until it writes a new one. `existing` (migration 0035)
  stays out of both:

  ```sql
  SELECT json_extract(value, '$.started_at') >= '<deploy time, UTC>' AS this_build,
         json_extract(value, '$.outcome') AS outcome,
         json_extract(value, '$.step') AS step,
         COUNT(*) AS records
  FROM user_state
  WHERE key = 'onboarding' AND json_extract(value, '$.outcome') IS NOT 'existing'
  GROUP BY 1, 2, 3
  ORDER BY 1, 2, 3;
  ```

- **The statement step takes several files at once, a card each, imported in one tap.** maff,
  19 Nov: the picker took one file and nothing could add a second. Frontend only: no migration,
  no API change.
  - **Files** (`components/onboarding/FirstImport.tsx`): the picker is `multiple`, a drop of files
    anywhere on the step adds them (a drag depth counter for the highlight, as `ImportDataEntry`
    does), and Add another file opens the picker again. Changes run one at a time through a
    queue, each reading the whole batch, so a second pick waits for the first; Remove and another
    account read it again. Clear bumps a generation that drops what is under way.
  - **One batch** (`features/import/importFlow.ts`): the statements are the flow's `bankFiles`,
    processed together by `processBankFiles`, which now keeps `bankFileRows`, each file's first
    row and count in `currentRows()`, from `processFiles`' `perFile` (one entry per file, in
    order). Each card's counts come from its range: new (picked, not matched by the dry run), here
    already (`existingDuplicateIndices`), and repeats of an earlier file (the batch's
    `duplicateSet`, which `goToPreview` leaves unpicked, whose canonical row an earlier file
    holds). A row a statement repeats of its own is not one of those, as before. The dedup key is
    the target account plus the bank's raw row (`classify.ts`), so two overlapping exports of one
    account import each transaction once; the Worker's execute dedups only against stored rows,
    which is why the batch's own pass is the one that counts here.
  - **Set aside**: a file from a bank the app does not know, or one that does not read, keeps a
    card with what is wrong and stays out of the batch. With nothing waiting to import (after the
    import, or no statement ready) its card offers Open in Import for that file
    (`handOver(file)`); after an import with such a file the step stays, so the card is seen,
    and Continue goes on.
  - **Goes into, per file.** What the code did: an account named for the bank
    (`resolveTargetAccount`), else the account setup made on this visit, else the newest account
    in the statement's currency, else a new account named for the bank. maff's Revolut statement
    read "Goes into: Erste" through the second rule. The rule now is the one under "Each statement
    goes into its own bank's account" below. One select per card, "Goes into" beside it on one
    row (`.target`).
  - A YNAB Register file keeps sending each row to the account it names, beside other files.
  - Tests: `onboardingFirstImport.test.tsx` "several statements at once" (8) and "the account
    each file goes into" (3); with the one-file step put back, all 11 fail. Without the first-bank
    rule 1 fails, without the other-bank filter 2, and counting a statement's own repeat as an
    earlier file's fails "counts a row the statement repeats once". `firstImportCount.test.ts`'s
    flow stub gained the signals the counts read. In e2e, the `@smoke` "takes several statements
    at once" case of `tests/onboarding.spec.ts` at 390x844: four files, the overlap counted once,
    no wider than the screen, Import in view, and the set-aside file's way to Import after.
- **Setup waits on the Import page for a file it hands over, and Back to setup picks up again.**
  maff, 19 Nov: Open in Import finished setup, so after matching the columns and importing there
  was no way back to the subscription step or Done. Frontend only: no migration, no API change.
  - **The wait** (`core/onboardingStore.ts`): `pauseOnboarding()` closes the wizard with
    nothing decided and keeps `{ id, owner, rerun, decidedBefore, here }` in memory; what setup
    imported is in its record (`setupSoFar()`, below). The account's record (or local-first's
    pending marker) stays at the step reached, moved to `subscriptions` when anything came in.
    `noteImportWhileSetupWaits(n)`, called by `Import.tsx`'s `onImported`, adds an import made on
    the page and records `subscriptions`. `resumeOnboarding()` opens setup at `subscriptions` with
    anything imported, else at `import`. Before it opens a first run, it reads the account's record
    again (`rereadAccountState()` in `core/accountState.ts`): finished or left on another device or
    in another tab answers `finished` and setup stays closed; an account it cannot read answers
    `unknown` and the wait stays, to be tried again. A rerun (Settings, the tour menu) asks
    nothing, as its record never changes again. A new owner, `startOnboarding` or a decision ends
    the wait.
  - **Nothing opens setup over the page while it waits.** `maybeOfferOnboarding` runs only at
    boot and after sign-in, so the columns are matched without the wizard in the way. Someone who
    never comes back meets setup at the next start, on any device, at the step reached: the
    subscriptions once an import landed. The balances typed in setup stay until setup is decided,
    for the statements still to come.
  - **The strip** (`features/import/SetupStrip.tsx`, `ImportNotices.module.css`) sits under the
    page header while setup waits: "Setup is waiting for this statement" with a secondary Back to
    setup, then "N transactions are in" with a primary one. N is `here`, the page's own imports:
    setup's, made before it handed a set-aside file over, are not the file's. The page's own
    subscription offer is
    not set while setup waits, as setup's next step is that scan.
  - Tests: `onboardingStore.test.ts` and `onboardingOnTheAccount.test.ts` ("setup waiting on the
    Import page", 13 cases), `onboardingFirstImport.test.tsx` (Open in Import leaves setup
    waiting; after an import it comes back at the subscriptions), `importOpensHandedFile.test.tsx`
    (the strip, both ways back, no scan offer while waiting), and in e2e the `@smoke` Open in
    Import case of `tests/onboarding.spec.ts` (map, import, Back to setup, Done) and "a file setup
    cannot read leaves it waiting on Import, and a skip elsewhere keeps it closed" in
    `tests/onboarding-server.spec.ts`. Guards checked by putting the old code back: resuming
    without reading the account fails 4 store cases; the page not noting its import fails 1; the
    wizard finishing on Open in Import fails 3.
- **While setup waits, nothing but setup decides it, and the way back tells a finished setup
  truly.** Review of 19 Nov (P3, P4), `core/onboardingStore.ts` and `core/onboardingFlag.ts`:
  - Each wait has an `id`; `noteImportWhileSetupWaits` replaces the object and keeps it, and
    `resumeOnboarding` compares ids after reading the account, then opens at the step the wait
    holds then. By the object, an import that ended during that read answered `finished` and left
    setup shut.
  - `countProfileMadeAsDecided` (the profile menu's Create Profile) decides nothing while setup
    waits for that owner, so Back to setup opens it at the step reached. When it does decide, it
    clears the local marker as leaving setup does.
  - Local-first, `decidedSince` compares the flag with the one held as the wait began
    (`decidedBefore`): a decision the demo left before a local-only switch's setup made the way
    back answer `finished` for a setup still under way. The pause writes the same thing beside the
    marker (`finance_local_setup_waiting`, cleared with the marker and when setup opens), and
    `whereToOfferOnboarding` drops a marker whose setup was decided while it waited instead of
    opening the wizard over the decision. The marker over an older decision (review M7) still
    opens it.
  - **Round 4: a decision stamp, not the status.** The flag compared by value could not tell
    another tab's skip from the skip the demo had left, so the way back opened setup again over a
    decision made while it waited (the same for completed). `setOnboardingStatus` now writes a
    stamp beside every decision (`finance_onboarding_stamp:<owner>`, a time and a few letters,
    `stampOnboardingDecision` in `core/onboardingFlag.ts`), and the wait holds `decisionMark`: the
    status with that stamp. `decidedSince` (local-first) and `whereToOfferOnboarding`'s note
    beside the marker compare marks, so any decision kept since counts, the same one included.
    The status stays in the mark for a tab still on a build that writes no stamp, which the old
    comparison already caught when its decision differed; a note written by such a build (the
    status alone) is compared by status.
  - **Round 4: a sign-out during the account's re-read ends the wait and says nothing.** The owner
    change took the wait, and `resumeOnboarding` read that as another tap having taken it:
    `finished`, so the strip said "Setup is already finished, here or on another device." It now
    answers `ended` when the owner changed during the read, and the strip says nothing for it.
  - "Setup is already finished, here or on another device." comes only from `finished`: a
    decision made since the wait began, read from the account signed in or the flag and its stamp
    local-first, or the wait taken by another tap with setup closed.
  - **Tests:** `onboardingStore.test.ts`: a profile made while setup waits leaves it undecided and
    the way back opens it; one made with nothing waiting decides and drops the marker; a decision
    made while waiting is not reopened at the next start and the marker goes; over a decision the
    demo left, the way back and the next start open setup. `onboardingOnTheAccount.test.ts`: an
    import landing while the account is read again opens setup at the subscriptions. All five
    fail on the old store. Round 4 added, in `onboardingStore.test.ts`, the reviewer's two cases
    (over the demo's skip, another tab's skip; over its finish, another tab's finish: the way back
    answers `finished`), the next start over the same skip made again with the marker left, and
    a stamp anew with every decision; in `onboardingOnTheAccount.test.ts`, a sign-out during the
    re-read answers `ended`, and with the real strip mounted no toast is shown. With the status
    alone in the mark the first three fail, without `ended` the two sign-out cases, and without
    the stamp written the stamp case.
- **Each statement goes into its own bank's account, and setup counts every import made for it.**
  Review of 19 Nov (P1, P2, P5, P6, and the wizard not knowing what the Import page did). Frontend
  only: no migration, no API change.
  - **The rule** (`components/onboarding/statementTargets.ts`, pure). For a statement of bank B in
    the base currency (none in the file counts as the base): an account named for B in the base
    currency (`accountNamesBank`) that no other bank holds; else the main account, when it is in the
    base currency, named for no other bank, and B is the bank it takes; else a new account named for
    B and the base currency ("N26 EUR", or "N26 EUR 2" when another bank holds that name). A
    statement in another currency is set aside (round 3, below). The main account is
    the one setup's account step made; with none (setup reopened at the statement, or its account
    step skipped), the newest account in the base currency named for no bank. The bank it takes is
    the first it received earlier in this setup, else the first picked into it by hand, else the
    first statement in the list that fits it. maff's decision reads "the first bank of this setup"; taken as the first whose statement
    fits the main account, so a USD statement picked first leaves a EUR main account to the EUR
    bank after it. Round 4: a pick by hand claims its account for its bank, whichever account it
    is, and no default puts a second bank into an account another bank holds, by an earlier
    statement or a pick by hand; only two picks by hand can share one.
  - **Placed again** (`FirstImport.tsx`, `placeStatements`) whenever a file is added or removed,
    and at every pick by hand (round 4), every file but those picked by hand (`byHand`, kept until
    the file goes or the step clears). The old code placed a file once, as it came: picked one
    after another, a second bank went into the main account, and Remove left the other file on a
    new account with the main one empty. Until round 4 a pick by hand read the batch again without
    placing it: N26 picked into the main account left Revolut there too, the next file added or
    removed moved Revolut out, and an import before that put both banks into the main account. A
    file's default now changes at the action that changes it; an add or a remove that has nothing
    to do with it moves nothing. Placing reads the account list and setup's record as they are at
    that action, so an account made in another tab while the step is open counts from the next
    one.
  - **Accounts held by id** (round 4). `takes` and `setupSoFar().main` held an account by name, so
    a main account renamed while setup waited (on the Accounts page, say) was one no bank held,
    and the next bank's statement went into it. `SetupSoFar.main` is now `{ id, name }`
    (`noteSetupAccount` takes the created account), `SetupStatement` and `ImportSummary.statements`
    carry `accountId` (`handleImport` reads the accounts back when the import made one), and
    `statementTargets` keys every claim by id: an earlier statement's own, or the id of the
    account of that name; only an account the import is yet to make goes by name.
    `mainAccountOf` finds the made account by id. Tests: `setupStatements.test.tsx` "a main
    account renamed while setup runs keeps its bank" (Revolut into Main checking, renamed to
    Everyday, then N26 gets a new account and Revolut's next statement goes into Everyday) and
    `statementTargets.test.ts` "holds an account by its id" (with another account given the old
    name). With earlier statements keyed by name, both fail; with the made account found by name,
    the second; with `accountId` left null in the summary, the first.
  - **Not the Import page's guess.** Setup no longer keeps `resolveTargetAccount`'s answer for a
    file: a choice remembered for its signature, else an account named for the bank in any
    currency. `processBankFiles` remembers every file's account, setup's defaults included, so the
    map is no sign of a person's choice. The Import page still reads it.
  - **One record of the setup** (`core/onboardingStore.ts`). `setupSoFar()` holds the main account,
    the transactions imported, the accounts created, each statement and where it went, and the
    accounts imported into, for the owner, until setup is decided, started again or the owner
    changes. The statement step, the step after it, the leave question and Done all read it, and
    `noteImportWhileSetupWaits` adds an Import page import to it (`ImportSummary` now carries
    `statements` for bank imports). After Back to setup the step says "Imported N transactions."
    where it offered the handed-over file's Open in Import, Back then Skip goes on to the
    subscriptions, and Done counts both imports.
  - **Tests:** `statementTargets.test.ts`, and in `setupStatements.test.tsx` one after another,
    Remove, a hand pick that stays and three on what setup counts. Round 3 replaced the cases that
    gave a statement in another currency an account (below). `onboardingFirstImport.test.tsx` "says
    when nothing in it is new" starts a fresh run before its second import, as within one run the
    first import counts and Continue goes to the subscriptions. Measured in round 2: with the old
    `defaultTarget` back, 4 placement cases failed; with the old wizard and step, all 7 cases
    `setupStatements.test.tsx` had then; without the currency in the main account's choice, the
    case that picked the newest account in the statement's currency. Round 4 added "a pick by hand
    into the main account claims it" (`setupStatements.test.tsx`: the reviewer's sequence, then a
    file added and one removed, then the import, one bank per account) and "puts no second bank
    by default into an account another bank holds" (`statementTargets.test.ts`). With the pick
    reading again without placing, the first fails; without the hold check on the bank's own
    account, or without the name of its own, the second does.
- **The statement step says why its files were not read, and an empty export takes no
  account.** Review of 19 Nov, `components/onboarding/FirstImport.tsx`:
  - A read that stops before it counts any file (the category list not read, say) showed
    `flow.error()` only once a statement was ready, so every card said "We couldn't read any
    transactions in this file" and offered Open in Import. Now the cards are `failed` with nothing
    on them, the reason sits on the step (`onboarding-import-error`, `role="alert"`), and the
    footer's main button is Try again (`onboarding-import-retry`), which reads them again.
  - A statement read with no transaction in it never takes the main account for its bank
    (`empty` in `statementTargets.ts`): an empty Revolut export picked first sent the N26
    statement after it to a new account. Picked together, nothing is counted before the first
    read, so the step places the files again once read and reads them again when a target moved.
  - **Tests:** three in `setupStatements.test.tsx` and one in `statementTargets.test.ts`. Taken
    out one at a time: the `empty` check fails 3, the placing after the read fails "picked
    together", and the `failed` state fails "says why the files were not read".

### State that follows the account

- **`user_state` and `/api/account/state`.** `GET /api/account/state` answers every key
  (`onboarding`, `tours`, `getting_started`), null where nothing is stored, with
  `Cache-Control: no-store`; `PUT /api/account/state/:key` writes one key. Both take a session only
  (`requireAuth`, so an account waiting for its confirm link gets 403 `EMAIL_UNCONFIRMED`) and serve
  the session's own account. The keys are an allowlist (`shared/accountStateKeys.ts`; any other key
  answers 404 and stores nothing). The stored value is rebuilt from the checked fields
  (`checkUserStateWrite` in `shared/accountState.ts`; a refusal is 400 `{ error, fields }`) and is
  capped at 1 KB of JSON. The onboarding record only moves forward: the furthest step is kept, the
  first write stamps `started_at` with server time, `completed` or `skipped` stamps `finished_at`,
  and a finished record never changes again. A client cannot send `existing`. A write stores its
  result only while the row still holds the value it read (compare-and-swap, three attempts, then
  503), so a step from a stale tab cannot undo a finish from another. Deleting the account deletes
  its rows, and `worker/test/account-deletion.test.ts` now checks that every table with a `user_id`
  column has a delete in `routes/account.ts`. Worker-only in the contract guard: local-first keeps
  the same state in localStorage.
- **The setup wizard's record is on the account** (`frontend/src/core/onboardingStore.ts`, the
  account's state in `core/accountState.ts`). Signed in, the app reads `GET /api/account/state`
  once per account and opens the wizard when `onboarding` is not finished, at its `step`, with no
  pristine-profile check: a wizard left after the import step reopens there. Each step further than
  the record's, and Finish or Skip with the step it was decided on, is a
  `PUT /api/account/state/onboarding`; a relaunch over a finished record sends nothing. A decision
  kept from before the record (this browser's `finance_onboarding:account-<id>` flag, or the
  profile's `onboarding` setting) is sent once as `{ outcome }` and the wizard stays closed. The
  flag is removed once the record is finished, and a decision whose PUT fails is kept in it, so the
  next start sends it again. A failed read opens nothing and sends nothing. The settings mirror and
  the pristine-profile check are local-first only now. `/api/account/state` bumps no data-version
  counter and dispatches no `tc:data-changed` (`isUserStatePath` in `shared/accountStateKeys.ts`,
  used by `dataVersions.ts` and `dataChangedEvent.ts`), so a wizard step reloads no page and runs
  no badge check. E2E: `global.setup.ts` finishes the fixture account's record through the route,
  so the specs that wrote the fixture's flag no longer do; `onboarding-server.spec.ts` covers a new
  account, resume after a reload, a skip seen from a second browser, a flag sent once and a second
  account in one browser; the cloud form-errors spec opens the wizard from the tour menu.
  `onboardingDecided` flags for other accounts still work, through the same one-time send. A spec
  that signs a new account in through the page now meets the wizard there, whatever the profile
  holds: mark the account first (`bootApp(context, boot, email)` once it exists), as
  `sign-in-form-errors.spec.ts` does before it opens Manage Account.
- **The tours finished are on the account** (`frontend/src/core/spotlightStore.ts`). Signed in,
  `endSpotlight` adds the tour, or every tour after the full tour, to `tours.seen` with
  `PUT /api/account/state/tours`. The writes go in order, so a tour ended while another's write is
  out is kept, and each is made on a list that was read: a list that cannot be read is never
  replaced. Reset All Tours sends `{ seen: [], reset: true }`. The tour menu reads the list as it
  opens (`loadAccountTours`), and its badges and count follow the list as it arrives. An account
  with no list yet takes this browser's `finance_spotlight_tours` map once; the map stays, and local-first
  keeps using it. `scripts/walk-tours.mjs` clears the fixture account's list before each load, as
  its init script clears the browser's. No notice keeps a dismissal in localStorage (advice
  dismissals were already in the profile's settings), so tours are the only state that moved.
- **Tours are added on the Worker; only a reset replaces them.** `PUT /api/account/state/tours`
  adds the ids sent to the stored list (stored ones first, each once), so a tour finished on one
  device is kept when another device, holding a copy read before it, finishes a different one.
  `reset: true` replaces the list with the ids sent (400 `reset` when it is not a boolean). Reset
  All Tours sends `{ seen: [], reset: true }`, which stores an empty list rather than deleting the
  row: an account with no row takes this browser's map again at the next load, which would undo
  the reset. `endSpotlight` sends only the tours its copy does not have yet, and
  `scripts/walk-tours.mjs` clears the fixture account's list with a reset.
- **A value another build wrote is read for what it holds, and never replaced unread**
  (`shared/accountState.ts`). An onboarding step this build does not know (one a newer build adds,
  read after a rollback or by an installed older app) reads as `step: null`, and the record keeps
  `started_at`, `finished_at` and `outcome`, so a finished record stays finished and no wizard
  opens. A tours list keeps its well-formed ids and drops only the others (a write still refuses
  an ill-formed id). The PUT goes through `applyUserStateWrite`, which merges over that lenient
  read, leaves the row byte for byte when the merge changes nothing, and refuses with 409 a row it
  cannot read at all (not JSON, a bad time, a list that is not a list), leaving it as it is. The
  app treats the 409 as any failed write: a decision stays in this browser's flag, a tour is not
  marked. GET answers such a row as `'unreadable'` (next entry). The frontend stand-ins of the
  Worker read and write through the same functions.
- **A row this build cannot read is unknown, not empty.** `GET /api/account/state` answers
  `'unreadable'` (`UNREADABLE` in `shared/accountState.ts`) for a key whose row another build wrote
  in a shape this one cannot read, and `null` only where there is no row; `answerUserState` builds
  the answer, for the route and for the frontend stand-ins. The app's `readUserState` reads a key
  as `UNREADABLE` when the answer holds that, or any value it cannot read, and as `null` only when
  the key is absent or null. The app treats such a key as unknown and sends nothing over it: an
  `onboarding` row opens no wizard, records no step and takes no decision (a relaunched wizard
  closes without a write, and this browser's flag stays unsent); a `getting_started` row shows no
  card, is not begun by the wizard and is not hidden; a `tours` row is not replaced, and the tour
  menu shows this browser's `finance_spotlight_tours` map instead, where a tour finished now is
  kept and Reset All Tours starts over. Before, GET answered such a row as `null`, so the wizard
  opened once on that device and its writes were refused with 409.
- **An onboarding outcome this build does not know reads as finished.** `readOnboardingRecord`
  reads an `outcome` it does not know (one a newer build adds) as `null` when the record has a valid
  `finished_at`, and keeps `step`, `started_at` and `finished_at`, as an unknown step reads as no
  step. `onboardingFinished` asks for a finish time, not an outcome, so that record is finished: no
  wizard opens, this browser's flag goes as it does for any finished record, a write over it answers
  200 and leaves the row byte for byte. The GET answer that carries it (`outcome: null` with a
  `finished_at`) reads back as finished in the app. An outcome, known or not, with no `finished_at`
  still cannot be read.

### Orientation

- **The advice kind `unbudgeted-subscription` is `unbudgeted-category`**
  (`frontend/src/core/achievements/advice.ts`): it flags the biggest category spent on this month
  with no budget and no bill behind it, which is not always a subscription. Card ids follow
  (`unbudgeted-category:<category id>:<month>`). `parseDismissed` (`achievements/records.ts`)
  reads a dismissal stored under the old name as the new one, so the card stays hidden, and the
  next save stores the new id. The card's words do not change.
- **The advice counts are computed in one place** (`frontend/src/core/achievements/monthFacts.ts`):
  `uncategorisedIn` (entries with no category, transfers aside), `monthInTheRed` (what a month of
  three or more entries earned and spent, when it spent more) and `biggestUnbudgeted` (the
  category spent on most with no budget and no bill). advice.ts calls them, and so do the Getting
  started steps, so the two read the same numbers. What advice says does not change.
- **One definition of a tracked month, and of a year on file** (`shared/trackedMonths.ts`). A month
  is tracked with `TRACKED_MONTH_MIN_TRANSACTIONS` (3) entries of any type dated inside it
  (`isTrackedMonth`, `trackedMonthsOf`). A year on file is `YEAR_ON_FILE_MONTHS` (12) tracked months
  among the `YEAR_WINDOW_MONTHS` (13) calendar months that end with this one
  (`trackedMonthsInYearWindow`), so a year imported up to last month counts. The
  badges (`evaluate.ts` calls `trackedMonthsOf`), the year in review, the streak card and Getting
  started all read it, and `achievements/definitions.ts` no longer exports the constant. The "A
  year" badge still needs twelve tracked months in a row; a year on file allows one month missing.
- **Each count of months names what it counts.** Dashboard had three numbers for the same months:
  the badge rail's streak (tracked months in a row, up to this month or last), the "A year" badge
  (twelve in a row, at any time) and Getting started's import-year step (tracked months among the
  last 13, gaps allowed). The rule for a tracked month stays one (3 or more entries). The step's
  reason now names its window, "8 of the last 13 months are tracked." or "None of the last 13
  months is tracked yet.", where it said "You have 8 tracked months from the past year." The rail
  (`streakLabel` in `components/BadgeRail.tsx`) and the Progress record say "4 months in a row"
  (one: "1 month in a row") where they said "4 months tracked"; the badge's rule already reads
  "Twelve tracked months in a row." `hasYearOnFile` had no caller and is gone.
  `core/__tests__/monthCountsOnDashboard.test.ts` holds what each surface says for the same entries
  in three cases (eight months with a gap, a whole year in 2024 and nothing since, twelve of the
  last thirteen with a gap).
- **Progress says what the rail says at a zero streak.** The record on Progress takes its words
  from `streakLabel` (`components/BadgeRail.tsx`), so with no streak running it reads "Start a
  streak", as the rail does, where it read "0 months in a row" (on main, "0 months tracked").
  `features/__tests__/progressPage.test.tsx` checks the zero case.
- **Getting started rules** (`shared/orientation.ts`). `orientationSteps(facts)` returns the steps
  whose rule applies, in rule order (`import-year`, `review-subscriptions`, `sort-uncategorised`,
  `budget-top-category`, `heavy-month`, `loan-payoff`), and `nextSteps` the first
  `NEXT_STEPS_SHOWN` (3). Each step has a title, a reason in counts and months (never amounts) and
  a hash link. A rule added later goes in its place in `RULES` without moving the others.
  `frontend/src/core/orientation.ts` (`orientationFacts`) builds the facts from the achievements
  snapshot, which now holds whole transaction and bill rows (`Transaction[]`, `Bill[]`).
- **The subscription scan's window and tick rule are exported**
  (`features/subscriptionDetection.ts`: `SCAN_WINDOW_DAYS`, `recentForScan`, `worthTracking`), so
  `SubscriptionScan.tsx` and the Getting started count read the same rows and tick the same
  proposals. The scan behaves as before.
- **The Getting started card and the wizard's last step** (`components/GettingStarted.tsx`).
  `NextSteps` lists `nextSteps(orientationFacts(snapshot))`, each step a link to its page.
  `GettingStartedCard` sits on Dashboard between the period bar and the badge rail, and shows while
  the account's `getting_started` record exists, is not hidden, and a step applies. The wizard's
  done step runs `refreshAchievements()` and lists the steps; following one completes setup.
- **The Getting started record** (`core/gettingStarted.ts`): `getting_started` in user_state signed
  in, `finance_getting_started:local` in local-first. `onboardingStore`'s `decide` makes it
  `{ hidden: false }` on the first finish or skip only: adopting an older decision, a wizard
  relaunched over a finished record, and (signed in) an account whose state could not be read make
  none. Hide writes `{ hidden: true }`, and hidden is for good: the Worker stores `{ hidden: false }`
  over a stored `true` as `true` (`checkUserStateWrite`), so a tab that read the account before
  another device hid the card cannot bring it back when its wizard ends. Local-first writes
  `{ hidden: false }` only when this browser holds no record, read in the same call.
- **Links that open something on a page.** `takeHashFlag(page, flag)` (`core/hashRoute.ts`) answers
  `?flag=1` once and takes it off the address with `history.replaceState`. `#bills?scan=1` opens the
  subscription scan on the Subscriptions tab. `#transactions?uncategorised=1` lists the active
  profile's entries with no category, transfers aside, from all time (the rows Auto Categorize
  offers), under a note with "Show every entry". The heavy-month step links to
  `#transactions?period=YYYY-MM`, because Analytics shows a year at a time.
- **The uncategorised link clears the list's other filters.** Following
  `#transactions?uncategorised=1` sets type All, clears the search and the category, account and
  tag filters, shows reconciled entries, and sets period All and page 1, so the list holds the
  entries the step counted. A filter left from earlier used to narrow it, and a category filter
  emptied it.
- **Hide is a full touch target, and the unsorted share is one number.** The card's Hide is styled
  as the app's secondary card actions (Progress's advice links: a pill with the border colour and
  body text) and is at least 44 px tall; `orientation.spec.ts` measures it. `sort-uncategorised`
  rounds the share once (`unsortedPercent`) and applies above 10 of that number, so 10.3% (shown
  as 10%) no longer counts as more than one in ten. The comments that still described the
  wizard's pristine-profile check for signed-in accounts (`App.tsx`, `OnboardingWizard.tsx`) say
  what decides it now.
- **E2E:** `tests/orientation.spec.ts` (three `@smoke` cases in both modes) pastes a generated
  statement on Import and checks the steps and reasons on the card and the done step. The
  own-account helpers of `onboarding-server.spec.ts` moved to `tests/own-account.ts`.
- **Getting started costs nothing unless it can be seen.** `GettingStartedCard` works the steps
  out only while its record is shown (`hidden === false`) and Dashboard is the page on screen
  (`getPage()`): pages stay mounted, and the badges are evaluated again after every write, so the
  card used to scan the whole history for an account with no record, a hidden card, or a Dashboard
  nobody was looking at. It works them out once per snapshot, a frame and a task after the change
  (not inside the render), and once on coming back to Dashboard when the snapshot changed
  meanwhile. The wizard's done step still works them out on the spot (`currentNextSteps`). The
  scan itself is quicker for everyone, the Bills scan included, with the same results:
  `MERCHANT_KEYS` holds every catalogue name, alias and brand keyword normalised once when the
  module loads (it used to be done for each transaction), and `withinEditDistance` answers "at
  most n edits" with a length check, an early stop and two reused rows instead of a full table per
  token pair. Node, ms per Getting started computation on statement-like rows, before and after:
  1,000 rows 582 / 35, 3,000 1,797 / 83, 5,000 2,925 / 143, 10,000 5,981 / 279. Chromium at 3,000
  entries: Dashboard's load held the main thread 1,465 ms with no record and 1,463 ms with the card
  shown; now nothing over 50 ms with no record, and one 89 ms task with the card shown. A category
  saved on another page cost 1,452 to 1,456 ms; now nothing.
- **A lapsed budget is no budget in Getting started either.** 5.17.0 made Progress's advice count
  a category as budgeted only with a budget row for this month (`budgetsForMonth`), while the
  budget-top-category step still counted any budget ever set. `biggestUnbudgeted(list, month,
budgets, bills)` in `achievements/monthFacts.ts` applies `budgetsForMonth` (the one helper, in
  `achievements/budgets.ts` since #647), so both call it the same way: advice with this month's
  entries, the step with the last full month's, both against this month's budgets, so setting the
  budget the step asks for takes the step away. `OrientationSource.budgets` holds whole budget rows
  (`BudgetRow`). `core/__tests__/orientationFacts.test.ts` checks that a category budgeted
  only in an earlier month has no budget in both, and that this month's budget takes it off both.

### Guidance

- **Category kinds** (`shared/guidance/kinds.ts`, migration 0036). `KINDS` are the fifteen ids of
  the guidance research (housing, utilities, groceries, eating_out, transport, health, insurance,
  childcare, debt, subscriptions, shopping, leisure, gifts, taxes, other), `ESSENTIAL_KINDS` the
  eight a month costs whatever happens. `kindForName` guesses from English names: the defaults, the
  old Food (groceries), the bank import's rule names (Restaurant and Dining eating_out, Fuel and
  Car (Gas) transport, Travel leisure, Apartment (Bills) utilities, Bank Fees taxes, Transfers
  none), then whole words in the name, accents stripped. `effectiveKind` is a category's own
  kind, else its parent's stored kind, else its name's guess, else its parent's name's guess, and
  none for a category that is not an expense. `essentialOf` says whether a category is needed every
  month and why (`chosen`, `kind`, or `no-kind`: a category with no effective kind counts as
  essential, per category).
- **Categories store `kind` and `essential`** in both runtimes. `shared/categorySchema.ts` reads a
  kind in any case (one of `KINDS`, blank is none) and `essential` as 1, 0 or null (true and false
  too); both are refused on a category that is not an expense, and an edit that makes a category
  another type clears both. `GET /api/categories` lists them on the Worker, and local-first's
  `normalizeCategory` reads a row from before as null for both. The client's `CategorySchema` takes
  `kind` as any string, so a kind a later build adds cannot fail the list (`effectiveKind` ignores
  it), and `essential` as a boolean or 1/0.
- **The defaults split Food** (`worker/src/profileData.ts`, `frontend/src/core/storage/idb.ts`):
  Groceries (shopping-cart) and Eating out (utensils) in both runtimes, and every expense default
  carries its kind. The local-first demo files "Grocery shopping" under Groceries and "Dining out"
  under Eating out (it was Entertainment), and budgets both. `DELETE /api/categories` matches a
  category called Food to Groceries (`resetName`, `shared/defaultCategories.ts`), so a reset renames
  it with its entries and budgets instead of deleting it, and folds a Groceries the person made
  into it (F9 below); the Danger Zone's confirmation says both.
- **Imports give a new expense category the kind its name suggests**, on the Worker
  (`imports.ts`) and in local-first (`importFlow.ts`). In the cloud, where a new account has no
  categories, that is how most categories get one.
- **The Categories dialog** shows Kind and "Needed every month" for an expense category
  (`categoryForm.ts`, `kinds: true`). Kind shows the stored kind; its empty choice is no kind
  stored, labelled with the guess the app then goes by (`effectiveKind` over the page's
  categories, so a child goes by its parent): "From the name: Eating out", "From the parent:
  Groceries", or "None yet: counts as needed every month" (now "None yet": "The no-kind state
  says it once" below). The box follows the kind shown, or that
  guess, until it is changed. A new category sends the kind shown (null for the empty choice) and
  the box once changed; an edit sends either only when the person changed it (review F4 and F5
  below). The Budgets, Bills and Goals dialogs send neither. `tests/quick-entry-phone.spec.ts` makes
  Groceries, not Food.
- **Tests:** `frontend/src/core/__tests__/guidanceKinds.test.ts` (the guess, the order of
  `effectiveKind`, `essentialOf`, the local defaults), `worker/test/category-kinds.test.ts` (the
  migration's columns, the Worker defaults), four contract scenarios in both runtimes (kinds
  stored, edited and refused; the reset's rename; an import's kinds; a backup and restore keeping
  both columns, which the Worker's restore copies by `PRAGMA table_info` and local-first's as whole
  rows), `api.getCategories.kinds.test.ts`, `categoryKindField.test.tsx`, `demoFoodSplit.test.ts`
  and `dangerZoneCategoriesReset.test.tsx`.
- **Credit cards and overdrafts** (`shared/accountSchema.ts`, migration 0037). `credit` joins
  `ACCOUNT_TYPES` (MCP `create_account` describes it as "a credit card"), and every place that
  offers a type offers it: the Accounts dialog, the transaction form's new-account row, the import's
  mapping step and the wizard. `credit_limit` (0 or more) and `credit_rate` (a yearly percentage
  from 0 to 100) are read by `takesCreditLine` types only, a credit card and a Giro account: a create
  of another type that sends either is refused at that field, and an edit that gives the account
  another type clears both. The balance stays signed, so money owed is below zero and balance,
  import and transfer code is unchanged. Both runtimes store both columns; `normalizeAccount` reads
  a local row from before them as null for both, and the client's `AccountSchema` takes both as
  optional numbers. The Accounts dialog shows Credit Limit or Overdraft Limit and Interest Rate for
  those two types, and cash accounts get a banknote icon so the card icon is a credit card's.
  With #621 merged, every display that reads the type through `knownAccountType` shows a credit
  card as one: `accountTypeTone` gives it `expense` and `accountTypeIcon` the card, with cash on
  the banknotes (both maps live in `core/accountTypes.ts` now), the constellation names it "Credit
  Card" as every place that offers the type does (so does the refusal, "Choose Giro, Savings,
  Investment, Cash or Credit Card."), the Transactions select says "credit", and the edit dialog opens it on Credit Card, not
  "Other account". The import and MCP `create_account` take `credit` as they take every type on
  the list.
- **Tests:** `worker/test/account-credit.test.ts` (the migration's columns), a contract scenario in
  both runtimes (stored, read, refused on another type and out of range, cleared on a type change
  or a blank), a backup scenario (both columns survive a restore), the rules in
  `accountSchema.test.ts`, the dialog, the badge and the icons in `accountForm.test.tsx`, both
  readers (`api.getAccounts.test.ts`, `accountTypeRead.test.ts`), and
  `src/__tests__/accountTypeChoices.test.ts`, which fails when a place that offers account types
  and `ACCOUNT_TYPES` disagree. The tests that used `credit` as the type a build does not have use
  `sock_drawer` now, as #621's own tests do: a type no build will have, where `loan` could become
  one. A credit card on
  each display: `accountTypes.test.ts`, `accountsPageTypes.test.tsx`,
  `accountConstellation.test.tsx`, `transactionsAccountTypeWord.test.tsx` and the edit dialog in
  `accountForm.test.tsx`; the import takes one in a contract scenario (`imports.ts`, both
  runtimes), and `mcp-tools-write.test.ts` checks `create_account` does.
- **Import logs keep the bank formats a session read** (`shared/bankFormats.ts`, migration 0038):
  the adapter ids, comma-separated, in a column of their own, because both runtimes cut `details`
  at 8000 characters. Every writer goes through `storedBankFormats`, which keeps the ids in
  `BANK_FORMAT_IDS` (the registry's, which a test holds equal) each once and drops the rest:
  `POST /api/import-logs` in both runtimes (the Import page sends the recognised statements'
  formats from the Bank Imports tab, `importedBankFormats`, and none from the other tabs), and
  `/api/v1/import` (the adapter that read the file). The email import and the Google Sheet sync read
  plain tables and write null. Local-first lists a log from before it with `bank_formats: null`, as
  the Worker answers. Nothing reads the column yet; the region choice will.
- **Tests:** `worker/test/import-bank-formats.test.ts` (the migration's column),
  `v1-import-bank.test.ts` (the API import names its adapter, the generic path none),
  `bankFormats.test.ts` (the reader, the registry, what the import page sends),
  `importLogFormatsRead.test.ts` (a local log from before reads null), two scenarios in both
  runtimes (stored and dropped; kept by a backup and restore), and `tests/import.spec.ts`, where a
  Revolut statement imported through the Bank Imports tab is logged as `revolut`.
- **A deduction lowers income; it is never spending** (`shared/guidance/flows.ts`). A deduction is
  pay that never reaches an account (tax, a pension contribution at source): `flowsOf` answers
  `income` (income less deductions), `deductions` and `spending` (expenses only) for a set of
  entries at the amounts the caller gives, `flowsByMonth` the same per month, and `savedOf` income
  less spending. Achievements read through it: saving months (the same months as before, since
  income beat expenses plus deductions exactly when income less deductions beat expenses), the
  average monthly spend behind rainy-day (deductions out), the year in review (income net of
  deductions, expenses without them, the same saved) and `monthInTheRed` (the same months, its
  figures net). Balances and the emergency fund calculator already read a deduction this way.
  Earned badges stay earned. No form creates a deduction; the API, the MCP and older data hold
  them.
- **Tests:** `guidanceFlows.test.ts` (a table of entry sets) and
  `achievements/__tests__/deductions.test.ts`, a guard on each place achievements count spending
  (rainy-day, saving months, the year in review, a month in the red) and on the code: a sum listing
  expense and deduction together, anywhere in `frontend/src` or `shared/`, fails it.
- **The guidance answers** (`shared/guidance/answers.ts`): one record per profile, the JSON text of
  an object in the settings under `guidance` (local-first: `guidance:<profile id>`), with no route
  or column of its own. `guidance` joins `PROFILE_SETTING_KEYS`, whose local-first pattern is now
  built from the list, so the record goes with a deleted profile, survives "Clear profile data" as
  the retirement plan does ("Clear all data" takes it), and follows its profile through a backup
  within and between the runtimes. `PUT /api/settings` checks it in both (`readSetting`,
  `checkAnswers`): the JSON text of one object, at most 4,096 bytes, `region` a short id, `adults`
  a whole number from 1 to 99 and `children` one from 0 to 99; a field this build does not know is
  stored as sent. `readAnswers` reads `region` (DE, HR, EU27, UK, US, elsewhere, skipped),
  `adults` and `children`, and takes a value it cannot read, like a region a later build adds, as
  unanswered. `mergeAnswers` changes only the fields given (null clears one) and keeps every other,
  known or not. In the app, `core/guidanceAnswers.ts` saves through one function that re-reads the
  record just before it writes, with this tab's saves queued, and in cloud mode refuses a save for
  a profile that is no longer active rather than file it under another.
- **Tests:** `guidanceAnswers.test.ts` (the reader, the merge, the write rules, the cap counted in
  bytes), `guidanceAnswersStore.test.ts` (in both modes: a save keeps an answer another tab saved
  meanwhile, two saves started together keep both, a newer build's fields survive, a failed save
  does not block the next, the profile check), two contract scenarios in both runtimes (stored as
  sent, per profile, with a field this build does not know; refused when not well formed, the
  stored record kept), a backup scenario, `guidance answers` as a stored kind (so the delete,
  clear and restore scenarios count it in both runtimes), and the restores between runtimes in
  `exportPerProfileSettings.test.ts` and `worker/test/backup-profile-settings.test.ts`.
- **Setup asks where you live and who the space covers** (guidance.md 5.5, as written), on "Name
  your space", in both modes: `components/guidance/SpaceQuestions.tsx`, radio groups drawn as
  chips, with Germany, Croatia, Another EU country (EU27), United Kingdom, United States and
  Somewhere else, adults 1, 2 or 3 or more and children 0, 1, 2 or 3 or more. Both are optional.
  The step saves the answers chosen on it, for the profile the app writes to, after the rename or
  the new profile; a region left unanswered is saved as `skipped` unless the record already holds
  one, read from the record just before the write (`spaceAnswerChanges`; `saveAnswers` now also
  takes a function of that record). Reopening the step shows the stored answers.
- **Settings, General, About this space** (`components/guidance/AboutThisSpace.tsx`) shows the
  active profile's answers and how the region was set; choosing another answer saves it at once,
  and Ask again (now "Remove answer") clears one. It reloads with the profile, the settings and
  the import logs.
- **The region choice** (`shared/guidance/region.ts`, design section 3, moved here from commit 8
  so Settings can say how the region was set): the answer (Somewhere else compares with the EU
  average), else the bank formats of the profile's import logs (DKB and Sparkasse Germany, Erste
  and PBZ Croatia, ING the EU average; Revolut, Wise, YNAB and N26 no hint; most sessions win, a
  tie goes to the latest), else the base currency (EUR, GBP, USD), else the EU average. Its words
  are `components/guidance/regionWords.ts`, like "Compared with Germany, going by your DKB
  statements.".
- **Tests:** `guidanceRegion.test.ts` (a `chooseRegion` table), `regionWords.test.ts`, the wizard's
  questions in `onboardingForms.test.tsx` (as written; saved with the space; skipped; the stored
  answers shown and kept; a newer build's region never replaced), `AboutThisSpace.test.tsx` (the
  notes for an answer, the bank formats of this profile only, the base currency and nothing; a
  change saved on the freshest record; Ask again; a failed save; another profile), and E2E in both
  modes: `onboarding.spec.ts` (answer, see and change in Settings, survive a reload; a region left
  unanswered) and `onboarding-server.spec.ts` (the record on the Worker, Settings, Ask again).
- **The recurring-payment finder** (`frontend/src/features/recurringPayments.ts`):
  `detectSubscriptions` hands it the expenses no catalogue or brand name matched, so a payment is
  proposed once at most. It skips an entry filed under a transfer or account category, or under
  Transfers (where the bank import files a transfer it could not match), and a cash withdrawal (F2
  below), and groups the rest by
  payee: the beneficiary, else the description, else the payor, normalised and without digits. A
  payee is proposed when three or more of its charges keep to one amount (`pickAmountCluster`),
  the median gap has a cadence, at least three gaps in four have that cadence, and the last charge
  is at most one and a half periods old. The gaps rule keeps everyday shopping out: a cafe paid one
  price on random days has a median gap of about a week. Four charges or more at a monthly or yearly
  cadence are `medium`; three, or a weekly or fortnightly cadence, `low`, which the scan leaves
  unticked and Getting started does not count. A result has
  `matchedVia: 'recurring'`, the payee's name without the words that are numbers, the key
  `recurring:<payee key>`, `alreadyTracked` when a bill's name has that key or the key of the
  name proposed, and `billType`: `subscription`
  when the category most of its charges are filed under goes by subscriptions or leisure
  (`effectiveKind`), else `bill`, with that `categoryId`. Named finds are
  `subscription`, as before. The scan shows a finder row as "Regular payment to {payee}" with no
  brand's look, and adds it as its bill type in its category; the scan and Getting started pass
  the categories to `detectSubscriptions`. What both scans share moved to
  `features/chargePatterns.ts`. In the 750-day window a yearly payment has three charges at most,
  so the finder only ever guesses one.
- **Tests:** `recurringPayments.test.ts` (a gym at four, three and two charges, weekly, through a
  paused month, stopped, already tracked; amounts that drift, that wander, and a cafe at one price
  on random days; transfers; no payment found twice; bill or subscription by kind, by a parent's
  kind and by the most common category; the payee's key and name) and `SubscriptionScan.test.tsx`
  (the rows and the bills they add, a payment under Transfers left out, the count Getting started
  shows).
- **A regular payment added as a bill is not proposed again** (review F1). The finder named a
  payee without every word holding a digit and cut the name at 60 characters, but checked a bill
  by the payee's whole key, so "FIT24 STUDIO" was proposed as "STUDIO", proposed again once added,
  and Getting started's review step never cleared; the same for "O2 Germany", "STAN 4B NAJAM" and
  any payee over 60 characters. `payeeName` now drops only a word with no letters, or one with at
  least four digits and more digits than letters (a reference or an account number), and
  `alreadyTracked` also holds when a bill's key is the key of the name proposed.
- **Tests:** `recurringPayments.test.ts` (names that keep "FIT24", "O2" and "4B" and drop numbers;
  a proposal added as a bill and scanned again, for a payee holding digits, one over 60 characters
  and one with an account number) and `orientationFacts.test.ts` (Getting started's step goes once
  the proposal is a bill).
- **The finder proposes regular bills, not habits** (review F2). On the review's invented years it
  ticked cash taken out every week or so (41 years in 50), the Saturday bakery (47 in 50), and a
  monthly payment to a person and a pharmacy co-pay as subscriptions (50 in 50). Now:
  - a find is `medium` only at a monthly or yearly cadence; weekly and fortnightly finds are `low`,
    listed and unticked;
  - an entry whose beneficiary, description or payor says it is a cash withdrawal is skipped
    (`isCashWithdrawal`: ATM, cash withdrawal, Revolut's "Cash at", Geldautomat, Bargeld..., the
    "GA NR" of a Sparkasse or DKB withdrawal, Dutch geldautomaat, Bankomat..., isplata gotovine).
    No adapter fixture holds a withdrawal, so the words come from the banks' own statement texts.
    The import's categorisation does not change;
  - a find is a `bill` unless its category's effective kind is subscriptions or leisure, so a
    payment to a person, a co-pay and a find with no category are bills (`SUBSCRIPTION_KINDS`
    replaces `BILL_KINDS`);
  - Getting started's facts gain `billsSpotted`, the counted finds that are bills, and the step
    says "Review the 3 regular payments we spotted" while there is one, "subscriptions" otherwise.
- **Tests:** `recurringPaymentsHistories.test.ts` (the review's histories as tests, seeds 1 to 50:
  shopping, the bakery and the salary never ticked, cash never proposed, the payment to a person,
  the co-pay, a gym and the rent likely and bills every year), `recurringPayments.test.ts` (weekly
  and fortnightly guesses, each bank's cash wording, bill or subscription by kind),
  `orientation.test.ts` and `orientationFacts.test.ts` (the step's words, `billsSpotted`).
- **Quick entry guesses by kind** (review F3, `frontend/src/core/entry/parseEntry.ts`). Its hints
  pointed coffee, lunch, groceries and the like at a category whose name holds "food", which the
  new defaults no longer have, so 11 of 12 such words got no guess and the Command Bar's Save
  waited for a category. Each hint now names a kind (eating_out: coffee, latte, cafe, lunch,
  dinner, breakfast, restaurant, snack, meal; groceries: grocery, groceries, food; transport,
  housing, subscriptions, health, shopping, utilities and leisure for the rest) and a name fragment:
  a category is matched by its effective kind first (`effectiveKind`, so a child goes by its
  parent), then by name as before, so a profile that still has Food finds it. The Command Bar
  passes each category's kind and parent, and its placeholder reads "Type an entry, like "coffee
  4.50", "groceries 32 yesterday" or "salary 3000"".
- **Tests:** `parseEntry.test.ts` (the local-first defaults, a kind under another name and from a
  parent, a profile with Food, Food beside Eating out), `worker/test/quick-entry-defaults.test.ts`
  (the Worker's defaults) and `components/__tests__/quickEntryGuessByKind.test.tsx` (the Command
  Bar files by kind, and every example in its placeholder gets a category on the defaults).
- **The category dialog stores what it shows** (review F4). Its "No kind" choice ticked "Needed
  every month" (no kind counts as essential) but saved kind and choice as null, which the app reads
  as the name's guess: "Coffee beans" saved that way counted as eating out, not needed. The empty
  choice now says which guess it stands for, the box follows that guess, a box the person changed is
  sent as chosen even with no kind, and reopening shows what was saved. `categoryForm` gains
  `guessed()`, which the page's label reads.
- **An edit never clears what this build cannot read** (review F5). An edit sent `kind: null` for a
  kind only a later build knows (this build shows it as the guess), clearing it on a change of
  colour. An edit now sends `kind` only when the field changed, and `essential` only when the
  person changed the box and it differs from what the dialog opened with or from what the stored
  choice or the kind makes of it after the save.
- **Tests:** `categoryKindField.test.tsx` (the labels; a guess saved as no kind and reopened as
  shown; a ticked box with no kind; an edit whose box is back to how it opened but differs from the
  new kind; a later build's kind kept on a change of colour, in the real local-first router) and
  `categoryFormBody.test.ts` (the bodies: a colour edit sends neither key).
- **A failed answers save never stops the wizard** (review F8). "Name your space" saved the answers
  after the rename or the new profile in the same `save`, so a failure there showed "Couldn't save
  your space. Try again." about a space that was saved. The answers' save is now caught on its own:
  the step moves on and a warning toast says "Your space is saved, but your answers didn't save.
  You can give them in Settings, under About this space." The answers stay chosen, so going back
  to the step shows them and its save tries them again.
- **Tests:** `onboardingSpaceAnswersFail.test.tsx` (the failure path, on the real local-first
  router: the profile renamed, the next step shown, the toast, no notice on the form).
- **Reset merges budgets too** (review F9). When a reset kept Food (renamed Groceries) and folded a
  Groceries the person made into it, the kept category ended with both budgets for the same month
  (300 and 200), in both runtimes. A moved budget for the same period and start date as one the
  kept category has is now added to that one and removed (`budgetMergeStatements` in
  `worker/src/profileData.ts`, the budgets branch of `resetProfileCategories` in `idb.ts`); of two
  kept budgets that match, the one with the lower id takes it. A budget with no match moves as
  before. `budgets_zero_based`, which no route reads, is repointed as before. The Danger Zone says
  "Food becomes Groceries and keeps its entries and budgets. A Groceries you already have becomes
  part of it, and budgets for the same period are added together."
- **Tests:** a contract scenario in both runtimes (Food and an own Groceries, budgeted for March,
  the own one for April too: one Groceries, its entry moved, March's budgets one of 500, April's
  moved as it is) and `dangerZoneCategoriesReset.test.tsx` (the confirmation's words).
- **About this space reads the same for both questions** (visual pass 3a, finding 3). An answered
  household had no status line, and its Ask again sat at the far right of the note row
  (`.note` was `justify-content: space-between` around an empty span): x 292 at 390 wide and
  x 1142 at 1280. The region's sat under its line at 390 (x 39) but at the far right at 1280
  (x 1142, its line ending at x 671). The household's line
  is now `householdText` (`components/guidance/regionWords.ts`), in the chips' words: "1 adult,
  no children.", "2 adults, 1 child.", "3 or more adults, 3 or more children."; half answered,
  "2 adults. Children not answered yet." or "Adults not answered yet. 1 child."; neither, "Not
  answered yet.". A count above three reads as "3 or more". The note row starts at the left, so
  Ask again follows its line, 12 px after the last word when it fits (household at 390: line
  39-155, button at 167) and under the line's start when not (region at 390). At 390 with
  Settings scrolled to its end, nothing in the card or elsewhere on the page is under the
  floating + button (button y 776-828, card ends at y 606), before and after.
- **Tests:** `regionWords.test.ts` (every combination, and counts above three),
  `AboutThisSpace.test.tsx` (the line for a full, a half and a cleared answer; Ask again clears
  it) and `onboarding.spec.ts` ("Remove answer" follows each status line at 390 and 1280 wide:
  beside the last word or under the line's start; nothing in the card under the + button at the
  end).
- **The category dialog says where its guesses come from** (visual pass 3a, findings 4 and 5).
  While "Needed every month" follows the kind (no choice stored, and the box not changed in this
  dialog), the words under it say why: "Ticked to match its kind, Housing. Untick it if this one
  isn't needed every month.", "Unticked to match its kind, Eating out. Tick it if this one is
  needed every month." or, with no kind, "Ticked because it has no kind yet. Untick it if this one
  isn't needed every month." (now "Ticked while it has no kind. ...", below). The kind named is the one the app goes by, so the line follows the
  Kind field. The line goes once the box is changed, never shows for a stored choice, and the box's
  `aria-describedby` reads it out. (It was a line of its own; it is now the last sentences of the
  box's one hint: "Needed every month keeps the form's spacing" below.) `categoryForm` gains
  `essentialFollows()`, from two signals (changed in this dialog, choice stored), where it kept a
  plain flag. The Kind help said "Until you pick one, it's guessed from the name." even with no
  guess; it now follows the field: the name's guess keeps that sentence, the parent's says "it
  follows the parent category", none says "The name doesn't suggest one, so pick the closest.",
  and a picked kind reads "What this category holds."
- **Tests:** `categoryKindField.test.tsx` (the three lines, the line following the Kind field,
  leaving on a change, absent for a stored choice and shown for a stored kind with no choice; the
  help for the name's guess, the parent's, none and a picked kind).
- **44 px touch targets on a phone** (visual pass 3a, finding 6). At the app's phone width
  (`max-width: 768px`) the region and count chips (setup and Settings share
  `SpaceQuestions.module.css`) and Ask again have `min-height: 44px`, and so does the "Needed
  every month" row in the category dialog (`.check-row`, a label, so the whole row toggles the
  box). At 390 wide: chips 36.3 to 44 px (13 in setup, 13 in Settings), Ask again 18.1 to 44 px,
  the row 21 to 44 px (the box itself stays 16 px). At 1280 every one keeps its size. Ask again
  still sits on its status line's baseline. With Settings scrolled to its end at 390, the card ends
  at y 606 and the + button starts at y 776: nothing is under it.
- **Tests:** `onboarding.spec.ts` (every chip and Ask again in setup and Settings: 44 px or more at
  390, under 40 at 1280) and `categories.spec.ts` (the row: 44 px or more at 390, under 30 at
  1280, and a tap at its far end toggles the box).
- **Groceries and Eating out draw their own icons** (visual pass 3a, finding 7). Local-first's
  defaults carried no icon, so Groceries fell to the food pattern in `CategoryIcon.tsx` (a coffee
  mug, as "grocer" sits in it) and Eating out to the fallback tick ("eat" must stand alone). The
  local-first defaults now give these two the Worker's icons, `shopping-cart` and `utensils`
  (`DEFAULT_CATEGORIES` in `idb.ts` takes an optional `icon`; the rest still come from the name),
  and the name matching checks `/grocer/` (cart) and `/eating\s*out|dining\s*out/` (utensils;
  since widened to every meal, below) before the food family, so an existing Groceries or Eating out with no icon of its own (`''`,
  `tag`, `folder` or none) shows them in both runtimes. A reset renaming Food to Groceries keeps an
  icon the person chose (`resetKeepsIcon`, `shared/defaultCategories.ts`); Food's old default icon
  (`utensils` on the Worker) or none becomes the cart. Before, the Worker set every kept default's
  icon back to the default's, a chosen one on Food included, and local-first kept Food's icon
  whatever it was; a default matched by its own name is still set back to the default's icon.
- **Tests:** `CategoryIconResolve.test.ts` (Groceries and Eating out with no icon, any case; a
  chosen icon wins; Food unchanged), `guidanceKinds.test.ts` (the local defaults' two icons;
  `resetKeepsIcon`), `worker/test/category-kinds.test.ts` (the Worker's), and the reset contract
  scenarios in both runtimes (Food with `utensils` and with no icon becomes the cart; Food with
  `coffee` keeps it; Eating out set back to `utensils`). `CategoryIcon.test.ts`'s copy of the
  pattern table has the two new rows.
- **Children can't be missed on a phone** (visual pass 3a, finding 8). On "Name your space" at
  390x844, with the 44 px chips, the footer starts at y 770 and the Children legend sat at y
  793-811, its chips at 817-861, with 105 px left to scroll and nothing saying so. The step's lead
  is one line, without the dash ("Yours, a partner's or the household's. Add more later.", was
  two; now "A profile is one space. You can add more later.", below), and the two questions keep the form's 14 px rhythm (`--space-questions-gap`, which
  `.stepForm` sets; Settings keeps 18). Children's legend now starts at y 768 and its chips at
  792, still under the footer, with 80 px to scroll, so the step showed a cue while it goes on
  below (`data-more-below`), read on the middle's scroll and by a `ResizeObserver` on the middle
  and the step in it; at the end it goes. The cue was a shadow along the footer's top; it is now a
  fade, and Children's legend shows as the step opens (the entry "Children shows as Name your space
  opens" below).
- **Tests:** `onboarding.spec.ts` (the new lead, the 14 px gap, the cue at 390x844, none at the
  end, back on scrolling up, none at 390x1000 or 1280x800; now "the step's bottom fades while it
  goes on below").
- **About this space says what its answers belong to** (visual pass 3a, finding 9). The card's
  subtitle ("Your answers choose the official figures your numbers are compared with.") said what
  the region's own line says ("We compare your numbers with official statistics for that
  place."). The answers belong to the space in both runtimes: local-first keeps them under
  `guidance:<profile id>`, and the Worker's settings rows are keyed by profile (`PUT
/api/settings` writes `(key, value, profile_id)` for the active profile). The subtitle is now
  "Each space keeps its own answers." `onboarding.spec.ts` checks it at 390 and 1280.
- **The account dialog's hints keep the dialogs' leading** (visual pass 3a, finding 10). Its
  hints (`.form-hint`, `AccountsPage.module.css`, used only by the account dialog) are `Field`'s
  inline `<span>`s, so their lines took the field's 24 px line box, whatever their own 16.8 px
  line-height said: 24 px between the overdraft hint's two lines, against 18 px in the Categories
  dialog, whose `.field-hint` is a block. `.form-hint` is a block with a 1.5 line-height, as there:
  18 px a line at 390 and 1280. The rule is local to the Accounts page, so nothing else moves.
  `accounts-crud.spec.ts` measures the two lines at 390.
- **Children shows as "Name your space" opens** (visual pass 3a-2, N1 and finding 8). At 390x844
  the Children legend sat at y 768-786 under a footer starting at y 770, and the footer's shadow
  was all but invisible in dark (1.09:1). The questions' lead is one line ("Both are optional.
  Change them later in Settings.", was "Both questions are optional. You can change the answers
  in Settings.", two lines), and so is the currency help ("Totals and charts use it. Accounts can
  still hold others.", was "Totals and charts are shown in this currency. Individual accounts can
  still hold others.", two). At 390x844, both themes, the legend now sits at y 733-751 and its
  chips at 757-801, with 45 px to scroll (was 80). The cue is a mask, not a shadow:
  `data-more-below` moved from the footer to the scrolling middle, whose last 20 px fade into the
  panel while the step goes on below (`mask-image`, with the `-webkit-` form for older WebKit), so
  it needs no colour per theme; the footer no longer draws a shadow or needs positioning. It shows
  at 390x844 and 375x667 in both themes, and not at the step's end, at 390x1000 or at 1280x800.
- **Tests:** `onboarding.spec.ts` ("the step's bottom fades while it goes on below, and Children
  shows as it opens", light and dark: both hints one line, the Children legend wholly above the
  footer with its chips under it, the mask on and no footer shadow, none at the end, at 390x1000
  or at 1280x800, on again at 375x667) and `onboardingForms.test.tsx` (the lead's words).
- **The number chips are 44 by 44 px on a phone** (visual pass 3a-2, N2 and finding 6). At 390
  wide the one-digit chips were 44 px tall but 35 to 39 px wide ("1" 35, "2" 38, "0" 39). In the
  same `max-width: 768px` rule as their height, every chip has `min-width: 44px` and centres its
  label (`justify-content: center`): at 390 the "1", "2" and "0" chips are 44x44 in setup and in
  Settings, label centred to 0.0 px; region and "3 or more" chips keep their widths (76 to 155 px);
  at 1280 every chip keeps its size (35 to 155 by 36.3).
- **Tests:** `onboarding.spec.ts` ("the space questions' chips and Remove answer are at least 44
  px on a phone": every chip at least 44 wide as well as tall, its label within 0.5 px of its
  centre, in setup and Settings).
- **Needed every month and Ask again keep the form's spacing on a phone** (visual pass 3a-2, N3
  and N5). The 44 px hit areas had pushed what a person sees apart. Measured on the text itself at
  390: the Kind help ended 31.5 px above "Needed every month" (20 before the 44 px rule) and the
  hint started 20.5 px under it (9 before); in Settings the region's wrapped Ask again started
  18.1 px under its status line (5.1 before) and 33.1 px above the household question (20.1). The
  row (`.check-row`, `CategoriesPage.module.css`) and Ask again (`.askAgain`,
  `SpaceQuestions.module.css`) keep `min-height: 44px` and take back what they grew by with
  negative block margins (-11.5 px from the row's 21 px line, -13 px from Ask again's 18 px), so
  the gaps are 20 and 9 px again, the same as at 1280, and Ask again's words start 7.1 px under a
  wrapped line (the note's row gap is 4 px, was 2) and 20.1 px above the next question. The row is
  positioned, so it paints over the hint its lower edge reaches into and takes the tap there; Ask
  again comes after its line and does already. No chip loses a tap at its edges. The general hint
  and the guess line are one hint (`#category-essential-hint`): the guess is its last sentences,
  in a span that keeps `data-test-id="category-essential-guess"`, and the box is described by that
  one hint; at 390 that is three lines where it was four.
- **Tests:** `categories.spec.ts` ("its whole row toggles the box ..., with the form's spacing":
  20 and 9 px within 2, at 390 and 1280; at 390 taps at the row's top and bottom edges toggle it),
  `onboarding.spec.ts` ('on a phone "Remove answer" sits 6 to 8 px under a wrapped line and takes
  a tap at either edge'; the placement test reads Ask again's words, not its box) and
  `categoryKindField.test.tsx` (the box's one hint ends with the guess; the whole description).
- **"Name your space" says what a space is** (visual pass 3a-2, N4). The step's heading says
  "space" and its field "Profile name", and the lead ("Yours, a partner's or the household's. Add
  more later.") bridged neither. It is now "A profile is one space. You can add more later.",
  one line at 390 and at 375 (298 px of 352 and 337; the old lead was two lines at 375). Of the
  two briefed candidates both fit ("Each profile is one space. Add more later." 266 px); this one
  is two whole sentences and says what "more" means. Nothing is renamed: whether the field should
  say "Space name" is maff's call.
- **Tests:** `onboarding.spec.ts` (the fade test checks the lead's words and that it is one line
  at 390).
- **A meal draws utensils** (visual pass 3a-2, N6). A category named "Restaurant" showed the
  coffee mug while its Kind said "From the name: Eating out": the food row in `CategoryIcon.tsx`
  mapped restaurant, dining, eat, meal, lunch, dinner and breakfast to the mug. Read whole, the
  row held food, dining, grocer, restaurant, eat, meal, lunch, dinner, breakfast, cafe and
  coffee; the meals moved to the utensils row (which held Eating out and Dining out):
  `/eating\s*out|dining|restaurant|\beat\b|\beating\b|meal|lunch|dinner|breakfast/i`. "eat" and
  "eating" match only as words, so "Heating" and "Seat covers" do not become meals. Food, cafe and
  coffee keep the mug (grocer stays in the row, behind the cart row before it). A chosen icon still
  wins. CHANGELOG's Groceries and Eating out line now names the meals.
- **Tests:** `CategoryIconResolve.test.ts` (the real `getCategorySvg`: ten meal names draw
  utensils; Coffee, Cafe and Food the mug; Heating and Seat covers not utensils; a chosen icon on
  Restaurant wins) and `CategoryIcon.test.ts`'s copy of the table (Restaurant and Dining).
- **An import gives a new category the same icons** (`worker/src/routes/imports.ts`
  `getCategoryIcon`). When `/api/import/execute` created a category, its food row stored `coffee`
  for groceries and every meal, and a stored icon counts as chosen: a Restaurants made by an
  import while signed in kept the mug, while local-first's import stores `tag` and the name
  matching draws utensils. The row is split as `CategoryIcon.tsx` splits it: `/grocer/` the cart,
  the meals (with "eat" and "eating" only as words) `utensils`, food, cafe and coffee the mug.
  Categories an earlier import made keep the icon it stored. CHANGELOG's line says so.
- **Tests:** `import-dedup-categories.test.ts` ("gives a new category the icon the app draws for
  its name"): Groceries, Restaurants, Work lunches, Coffee and Heating through a real import.
- **The no-kind state says it once** (visual pass 3a-2, N7). With a name that suggests no kind,
  the dialog said "needed every month" three ways: the Kind field's empty choice ("None yet:
  counts as needed every month"), and the words under the box ("Ticked because it has no kind
  yet. ..."), which also read oddly. The empty choice now reads "None yet" when nothing gives a
  guess ("From the name: X" and "From the parent: X" stay), and the words under the box "Ticked
  while it has no kind. Untick it if this one isn't needed every month." The Kind help for that
  state ("What this category holds. The name doesn't suggest one, so pick the closest.") is
  unchanged.
- **Tests:** `categoryKindField.test.tsx` ("None yet" in both places it was asserted; with no
  kind, of the empty choice, the Kind help and the words under the box only the last says "needed
  every month"; the new guess words).
- **Ask again's 44 px stay clear of the chips** (found while measuring W7). With its negative
  margins, Ask again's hit area reaches 13 px above its line; beside a short household line at
  390 ("1 adult, no children.") its top edge (y 560.3) reached 3 px into the Children chips above
  (bottom y 563.3), where the chips, positioned, took the taps: 20 px of its width answered a chip.
  At the phone width the status line now starts 14 px under the chips (`.note`, was 10): the
  chips end at y 559.3, the button's top edge is its own across its whole width, and its hit area
  at its centre is 44 px (y 560 to 604). The region's wrapped line keeps its 7.1 px.
- **Tests:** `onboarding.spec.ts` (the edge-tap test answers both questions in full, so the
  household's button sits beside its line under the chips, and checks no Ask again overlaps a
  chip).
- **"Ask again" is "Remove answer"** (visual pass 3a-2, N9). In Settings the button clears the
  answer and asks nothing at that moment; the question comes back only as an unanswered one. Its
  visible label is now "Remove answer" ("Clear answer" could read as "a clear answer"). Test ids
  (`settings-space-*-ask-again`), the `AskAgain` component, `onAskAgain` and `.askAgain` keep their
  names; comments and test names that named the label say "Remove answer". After a removal the
  status line still says what happens now: the region's reason line ("Not answered yet. Compared
  with the EU average, going by your base currency, EUR.") and "Not answered yet." for the
  household. The wider label still sits beside the household's short line at 390 (its words from
  x 167 to x 262) and under the region's wrapped line, 7.1 px down; at 1280 both sit beside
  their lines.
- **Tests:** `AboutThisSpace.test.tsx` (both buttons read "Remove answer"; the region's reason
  line after a removal), and the renamed tests in `onboarding.spec.ts`, `AboutThisSpace.test.tsx`
  and `guidanceAnswersStore.test.ts`.
- **The questions' lead names them and sits with them** (visual pass 3a-3, A). "Both are
  optional." sat halfway between the fields and "Where do you live?" (14 px each way, 17.3 and
  18.3 px between the text), so "Both" could mean Profile name and Base currency. It reads "Both
  questions are optional. Change them later in Settings.", one line at 390, 375 and 1280 (320 px
  of text in a 352 px box at 390, 337 at 375). `.questionsLead` (`margin: 6px 0 -6px`) gives it 20
  px from the fields and 8 px to the first question (23.3 and 12.3 px between the text); the
  margins cancel out, so Children's legend stays at y 733-751 at 390x844.
- **Tests:** `onboarding.spec.ts` ("the questions' lead names them, on one line, nearer the
  questions than the fields": its words, one line and less room below than above at 390x844,
  375x667 and 1280x800), and the lead's words in `onboardingForms.test.tsx`.
- **The fade says "more below" only while there is** (visual pass 3a-3, B). `readMoreBelow`
  (`OnboardingWizard.tsx`) compared the visible bottom with the middle's whole scroll height, so a
  step stopped inside the middle's bottom padding (14 px on a phone, 18 px wider) still faded its
  last 20 px: tapping through the questions at 390x844 left the middle 14 px short of its end, the
  picked Children chip at y 726-770 against a bottom at 770, its lower half faded. It compares with
  where the step ends now, the scroll height less the bottom padding `window.getComputedStyle`
  reads (half a pixel's slack, so one pixel of the step below still fades). `.body` has
  `scroll-padding-bottom: 20px`, so a control brought into view stops above the fade: the same taps
  now leave the middle at its end, the chip at y 712-756 and nothing faded. At 375x667 the taps
  already reached the end.
- **Tests:** `onboarding.spec.ts` ("the fade is on only while the step goes on below, and a row
  brought into view stops above it", 375x667): no fade with the visible bottom at the step's end
  or one pixel short of the scroll end, a fade with one pixel of the step below, and the last
  region chip brought into view from the top ending 20 px or more above the middle's bottom.
- **Each "Remove answer" says which answer it removes** (visual pass 3a-3, F). About this space's
  two buttons had the same name and nothing else, so a screen reader's list of buttons gave
  "Remove answer" twice. Each question's legend has an id (`<prefix>-region-question`,
  `<prefix>-household-question`, in `SpaceQuestions.tsx`) and its button points at it with
  `aria-describedby`: "Remove answer", described as "Where do you live?" or "Who does this space
  cover?". The visible label and the test ids are unchanged.
- **Tests:** `onboarding.spec.ts` ("each "Remove answer" is described by the question it clears":
  both buttons' accessible name and description as Chromium computes them) and
  `AboutThisSpace.test.tsx` (what each button's `aria-describedby` points at).
- **CHANGELOG: the meal line has its verb** (visual pass 3a-3, E). "and one named for a meal a
  knife and fork" reads "and one named for a meal shows a knife and fork"; the rest of the line is
  unchanged.
- **The benchmarks** (`shared/guidance/benchmarks.ts` and `benchmarks.json`): the official figures
  a person's numbers are set beside, for eleven metrics and five regions. The JSON is the guidance
  research's file, shipped whole: 164 bands, each with its edges, source URL, year and strength;
  the references the copy quotes; the gaps (a metric a region has no figure for, and why); a
  derivation per metric and region; and the sources. Three changes from the research copy: it
  cited the app's own plan as a source at a `file://` path on the machine it was written on, so
  that source and its citations (15 bands, 5 derivations) are left out; the five cushion
  derivations, which credited that plan with their edges, name the sources they keep instead; and
  it is formatted as the repo's JSON is, the data otherwise the same. `bandFor` takes the metric,
  the region, the value
  and `{ tenure, hasHousingLoan }`, and answers the band the value falls in, or null for a gap, a
  value that is not a number and one below what the metric can be; a tenure without rows of its
  own reads as not given (the UK's mortgage row), and no answer as no housing loan. Beside it:
  `bandsFor`, `referencesFor`, `gapFor` (the file's stated gap, or a borrowing the app does not
  use), `derivationFor` and `sourceFor`. Two decisions are written down here: `BAND_RULE` (D5:
  typical runs from 0.75 times the lowest group average to 1.25 times the highest, and the savings
  rate is the official rate plus or minus 5 points), which records the rule the research's
  generator drew the file's bands with and redraws nothing, and `BORROWED_BANDS_USED` (D4 and D9:
  the UK's subscription count for the euro regions and Croatia's debt-payment lines for Germany and
  the EU are used and named as borrowed; the euro regions have no subscription-spend band, the UK
  no debt-payment band). `benchmarks.ts` is the only module that imports the JSON, and nothing
  imports `benchmarks.ts` yet, so no chunk of the app carries it.
- **Tests:** `guidanceBenchmarks.test.ts`: the file (every section, an https source and a year on
  every figure, citations that resolve, no path on anyone's machine); bands or a stated gap for
  every metric and region; no overlap or hole for any household a metric's rows tell apart, probed
  at and either side of every edge; a table of what each region `chooseRegion` can pick gets; the
  UK's tenure rows and the 45% line with a housing loan; D4 and D9 (every borrowing listed, the
  lender named, a "no" leaving a gap that says why); D5 (every band the rule drew, subscriptions
  included, held to it); the values of the three people in the research's examples landing in the
  bands it gave them; and who reads the file (only `benchmarks.ts` imports the JSON, and nothing in
  `shared/guidance/` imports from outside `shared/`).
- **A person's numbers** (`shared/guidance/facts.ts`, `guidanceFacts`), worked out on the device
  from what the app holds, with the same code in both runtimes. The window is the last twelve
  tracked months before this one (fewer when there are fewer; this month is left out while it is
  under way), and an average needs three of them (`MIN_MONTHS_FOR_AVERAGES`). Income is income less
  deductions and spending is expenses (`flows.ts`), in the base currency, less the expenses filed
  under a category that holds transfers (`holdsTransfers`), which are money moved, not spent; own
  income leaves out the categories the person marks as support they expect to stop. Essential
  spending goes by
  `essentialOf`, and spending with no category counts as needed too (`unsure` says how much was
  counted that way). Every account is read at its balance today: the stored balance less what the
  entries dated after today moved (`accountsToday`). Liquid money is savings and cash at that
  balance and the lowest total the current accounts ended a day on in the last 30 days (today and
  the 29 before it), read back together as one pool through the entries (`balanceMoves` books an
  entry as local-first's `computeBalanceDeltas` does), each account from zero up on each day, and
  null without a savings, cash or current account. Invested is the investment accounts or the
  portfolio, whichever holds more, plus savings held elsewhere. Debts are the loans
  with a balance left, at the rate their schedule charges for the next payment, and credit cards
  and current accounts below zero whose balance is carried, unless the person says they carry no
  balance on either; a debt is expensive from `EXPENSIVE_DEBT_RATE` (10%), and a card or overdraft
  with no rate given is too. A card's payment is what went into it, a month on average over the
  last three full months, and a card it covers is cleared each month and carries none. The
  savings rate is worked out with and without the loan principal the window's installments and
  extra payments repaid.
- **The seven circles** (`shared/guidance/circles.ts`, `placeCircle`). A circle is reached when the
  one inside it is and its own required checks are met, so the current circle is the first one not
  reached, and a hard month moves a person inward. A check is met, not met, or not known yet, and
  says why it is not known (`unknown`): the accounts could not be read, or nothing on file says yet
  (too few months, no account money could be in, a question not answered). Until a year is on file
  the placement is provisional and has no next step of its own (Getting started's lead); after that
  the next step is the current circle's first check not met, and says when that check is not
  known. A required check not known leaves the placement provisional too. Solid ground checks free
  money first, in Germany,
  Croatia, the UK and the US (`FREE_MONEY_REGIONS`), then debt at 10% or more, then three months of
  essentials; six months is on its checklist, not required. Room to choose counts liquid money
  beyond six months towards two years of spending; Work optional is invested money that pays a year
  of spending at the person's withdrawal rate (`targetFromSpend`); More than enough waits for the
  person's own number. The yearly-bills set-aside guidance.md lists for Solid ground is not checked:
  nothing links a yearly bill to a set-aside yet (guidance.md's own gap table says so). Decisions,
  each in one place: D1 `CIRCLES`, D2 `CIRCLE_NAMES`, D10 `CLEAR_PICTURE_MONTHS` (12, read by the
  first circle's check and by the facts' `firm`), D11
  `MORE_THAN_ENOUGH_DEFAULT` (null), and D6 `LOAN_PRINCIPAL_IS_SAVING` in facts.ts (true: principal
  repaid counts as kept). The cushion lines (`FIRST_CUSHION_MONTHS` 1, `FULL_CUSHION_MONTHS` 6) and
  `EXPENSIVE_DEBT_RATE` are held by tests to the benchmarks' band edges in every region, so the app
  still imports nothing from `benchmarks.ts`. Nothing shows the circles yet.
- **Getting started can suggest a cushion** (`shared/orientation.ts`, rule `cushion`, in the slot
  its comment kept between heavy-month and loan-payoff). "Build a one-month cushion" shows while the
  money a person can reach covers less than a month of essential spending (`cushionOf`, the facts'
  own window, essentials and liquid money), and links to Goals. The reason counts whole days, never
  an amount: "The money you can reach covers 28 days of what you need.", "1 day", and "doesn't
  cover a day" below one. `OrientationFacts.cushionMonths` is null with fewer than three tracked
  months or no account money could be in, and the step does not show then.
- **The achievements snapshot holds the accounts** (`achievementsStore.ts`), read beside the other
  lists, kept to the active profile, and null when the read fails, so the badges are worked out all
  the same. That is one more request per evaluation. Getting started reads them from the snapshot
  (`core/orientation.ts`), so it still computes only while it is visible on Dashboard, after paint;
  at 3,000 entries one computation takes about as long as before.
- **Tests:** `guidanceFacts.test.ts` (the window and a year on file, income and support, the sorted
  share, essentials with choices, kinds and no kind, a space whose categories have no kind, the low
  point and its 30 days, future entries, transfers, old type names, `balanceMoves` against
  `computeBalanceDeltas`, loans at the rate now, cards and overdrafts with and without a rate, a
  card's payment, invested money, D6, and the lines shared with the benchmarks),
  `guidanceCircles.test.ts` (the order and names, reaching, provisional, Solid ground's checklist,
  D11, and a family moved from circle 4 to 3 by a car repair paid from savings),
  `guidanceExamples.test.ts` (the three people of the research's examples: Mia in circle 1 with 7
  months and the cushion as her third step, the Leipzig family in circle 4, Jordan in circle 2;
  where the examples' savings rates differ from the app's, the test says why),
  `orientation.test.ts` and `orientationFacts.test.ts` (the step's threshold, days, words, link and
  place), `GettingStarted.test.tsx`, `achievementsStore.test.ts`, `localRows-apiContract.test.ts`,
  and `tests/orientation.spec.ts`, where the step shows under a month of savings and leaves past
  one, local-first and signed in.
- **Current accounts are read back as one pool** (review 3b-1, finding 1). A move between two of a
  person's own current accounts took the money out of reach for 30 days: each account was read
  back on its own, so the one the money left was low after the move and the one it reached was low
  before it. In the app, in both modes, a move of 400 from one bank to another brought "covers 18
  days" for money that never left the person's hands. The current accounts are now read back
  together, as guidance.md 3.1 words it ("the lowest current-account balance"): each one's
  end-of-day balance from zero up, added up per day, and the lowest of those totals. Savings and
  cash still count at their balance, so money moved in from savings counts from the day the low
  point passes it, an under-count; reading savings and cash back as well is not built. The
  read-back covers exactly the last 30 days, today and the 29 before it: an entry on the first of
  them is no longer undone (finding 13). `balanceMoves` says it follows local-first's booking, and
  that the Worker books a transfer with no account to go to the other way: older data only, as
  both runtimes refuse a new one (finding 7).
- **Tests:** `guidanceFacts.test.ts` (a move between two current accounts, a switch of banks, a
  salary passed on to a spending account, an overdraft beside another account, money moved in from
  savings and still held or spent, money put by, and the first of the 30 days) and
  `tests/orientation.spec.ts` (two current accounts and a move between them leave the step as it
  was, local-first and signed in).
- **One balance today for every account the facts read** (review 3b-1, finding 6). Both runtimes
  store a balance with every entry in it, those dated after today too, and only the current
  accounts' read-back took those back out. Savings at 600 after a rent of 900 booked for later in
  the month read as 600, the current account beside it as 1,500. `accountsToday` now takes the
  entries dated after today back out of every balance the facts read: savings, cash and current
  accounts, cards and current accounts below zero, and investment accounts. A rent booked ahead no
  longer reads as an overdraft either. The comments that called the stored balance "now" say what
  it holds.
- **Tests:** `guidanceFacts.test.ts` (a rent booked ahead on a current account, savings and cash;
  a card's payment booked ahead and an overdraft that a booked rent made; an investment account
  with money booked into it).
- **Money moved is not spending** (review 3b-1, finding 2). An expense filed under Transfers, where
  the bank import's worldwide rules file a transfer whose other account they cannot tell, counted
  as spending and, as Transfers has no kind, as needed every month. 1,000 a month put by at a bank
  the app does not hold, beside 400 of real needs, read as 1,400 needed and a cushion of 21 days
  instead of 2.5 months. `holdsTransfers` (`shared/guidance/kinds.ts`) is now the one rule for what
  holds transfers: a transfer or account category, a category named as the import's rule sets
  file transfers (`TRANSFER_CATEGORY_NAMES`: Transfers; the Croatian set has none), and a category
  filed inside one. The facts leave the expenses filed under one out of spending, the needed
  spending and the sorted share, and so out of the cushion, circle 2 and the savings rate, whatever
  the person ticked for the category. The recurring-payment finder had its own copy of the rule and
  now uses this one, so it also skips a category filed inside Transfers. Other is unchanged: its
  name gives it the kind other, so it counts as spending and not as needed, and the Croatian rule
  set files an unpaired transfer there. Income filed under Transfers still counts as income.
- **Tests:** `guidanceFacts.test.ts` (1,000 a month under Transfers beside 400 of groceries: the
  spending, the needed spending, the sorted share, the cushion, the savings rate and circle 2; a
  transfer and an account category, Transfers in capitals and padded, one ticked as needed, and a
  category inside Transfers; Other still spending and not needed), `guidanceKinds.test.ts`
  (`holdsTransfers`, a category inside one, and the list held to the bank import's rule sets: every
  name on it is one they file under, and every rule that files by the word transfer files under
  one) and `recurringPayments.test.ts` (a category inside Transfers).
- **The cushion step says "what you spend" while nothing says what is needed** (review 3b-1,
  finding 2). In a space whose categories have no kind, such as ones named in a language the guess
  does not read, every expense counts as needed, and the step said "covers 28 days of what you
  need" about what was all of the spending. guidance.md 3.1 asks for that figure to be labelled as
  such. When everything counted as needed was counted only because nothing said otherwise, the
  facts say so (`unsure.all`), `cushionOf` answers `against: 'spending'`, Getting started carries
  it as `cushionAgainst`, and the step says "of what you spend". One category needed by its kind or
  by the person's tick, and it says "of what you need" again. With too few months there is no
  figure, and `against` is `'needs'`.
- **Tests:** `guidanceFacts.test.ts` (a space with no kinds, and against what: no kinds, a category
  the profile no longer has, one with a needed kind, one ticked, too few months, nothing needed),
  `orientation.test.ts` (the three wordings of what you spend), `orientationFacts.test.ts` (the
  same spending under Croatian names: "covers 22 days of what you spend") and
  `guidanceExamples.test.ts` (Mia's step, from `cushionOf`).
- **A check not known is never a step to take** (review 3b-1, finding 3). With a year on file and
  the accounts read, the review's person (32,000 within reach, 1,500 needed) is in circle 5 with
  two years as the next step. When the accounts could not be read, or only an investment account
  was on file, the same person was placed in circle 3 with "first cushion" as the next step, as if
  the cushion were known to be short. `placeCircle` now tells a check it could not read from one
  not met: a check not known says why (`unknown`), `'unread'` when the accounts could not be read
  and `'not-on-file'` when nothing on file says yet, so a failed read is no longer "no accounts".
  `next` carries it, so the circles panel (commit 10) can read the accounts again or ask, instead
  of advising. A required check not known leaves the placement provisional at the circles it could
  read. A figure read without the accounts (two years, work optional, more than enough) can only
  grow once they are read: one that reaches its target is met, one below it is not known. The
  number for More than enough not given is a check not known, so a person at circle 7 without one
  is placed provisionally and asked for it.
- **Tests:** `guidanceCircles.test.ts` (the review's three cases from the person's own entries:
  the full picture, the accounts not read, only an investment account; a figure read without the
  accounts below and above its target; why each check is not known; free money unanswered asked
  about without making the placement provisional; the next step's `unknown` on every case it had)
  and `guidanceExamples.test.ts` (the examples' next steps).
- **A card paid off each month is not expensive debt** (review 3b-1, finding 4). Every card below
  zero counted as a carried balance, expensive without a rate, so a card spent on mid-month and
  cleared at its end held a person at Solid ground with "no expensive debt" as the next step until
  they answered the card question. guidance.md 3.1 counts a carried balance. Unanswered, a card's
  entries now decide (`cardCarried`): when what went into it, a month on average over the last
  `CARD_PAYMENT_MONTHS` full months, covers what it owes today, it is cleared each month and left
  out of the debts; when its entries go back to the first of those months and do not cover it,
  its balance is carried; when they do not go back that far, nobody knows yet. Such a card is
  `carried: null` and `expensive: null` (a rate below the line keeps it cheap either way), and the
  debt check is not known (`'not-on-file'`), so the next step is the card question, never "pay off
  expensive debt". The answer, when given, beats the entries: no leaves every card and overdraft
  out, yes counts every card below zero as carried. An overdraft is carried, as before. Every debt
  says `carried` now.
- **Tests:** `guidanceFacts.test.ts` (a card cleared each month, one carrying 2,000, one opened in
  September, one with no entries, the first of the three months as the edge of enough history,
  each of the three with either answer, a cheap card, an overdraft, and the debt check for each)
  and `guidanceCircles.test.ts` (a card too new to say: the card question as the next step, and
  either answer deciding).
- **Living off investments is paying your way** (review 3b-1, finding 5). A retiree with no income
  on file, 3,000 a month spent from a current account that transfers from 2,000,000 invested
  fill, was held at circle 2 with own income as the next step. Work optional's check (invested
  money pays for the spending at the withdrawal rate) now meets the own-income check as well, and
  the check says so (`via: 'work-optional'`); its value and target stay own income and spending.
  Own income short of spending while the investments could not be read is not known (`'unread'`)
  instead of a step to take.
- **Tests:** `guidanceCircles.test.ts` (the review's retiree, from a year of entries, placed at
  circle 7; the same person with 100,000 invested, held at circle 2; own income with the accounts
  not read).
- **Infinity reads above every edge** (review 3b-1, finding 9). With nothing needed every month the
  cushion is Infinity months (`cushionMonthsOf`), and `bandFor` answered no band for it, as for a
  value that is no number. It now lies above every edge, in the band open above, so that cushion
  reads high; only NaN has no band. Every metric's bands in every region have one open above.
- **Tests:** `guidanceBenchmarks.test.ts` (Infinity in the band open above for every metric and
  region with bands, high for the cushion in all five; NaN and minus Infinity below a share still
  none) and `guidanceFacts.test.ts` (a cushion with nothing needed set beside the bands).
- **Each decision's place controls it** (review 3b-1, finding 10). The facts' `firm` read the
  badges' year (`YEAR_ON_FILE_MONTHS`), so D10's `CLEAR_PICTURE_MONTHS` did not decide when the
  circles firm up, though guidance.md section 7 makes that handoff part of D10. It reads
  `CLEAR_PICTURE_MONTHS` now. D5's `BAND_RULE` draws nothing: the research's generator drew the
  file's bands with it, outside this repo. Its comment and the module's say so, and a test now holds
  every band the rule drew to it, subscriptions included, from the published averages they were
  drawn from, so a different width fails until the file is drawn again. The two phase 3b commit
  messages that said each decision lives in one place, that D5 lives in `BAND_RULE`, and that the
  facts are worked out the same way signed in or not were reworded before anything was pushed.
- **Tests:** `guidanceClearPicture.test.ts` (D10 at six months firms the facts at six, with the
  badges' year still twelve) and `guidanceBenchmarks.test.ts` (every band drawn from group
  averages or the savings points, against `BAND_RULE`).
- **The benchmarks' words name what they mean** (review 3b-1, findings 11 and 12). `gapFor`'s
  answer for a borrowing the app does not use named the lender by its id ("the app does not borrow
  HR's"); it names it as the copy does, from the file's `inCopy`: "Croatia's", "the UK's". The five
  cushion derivations still said "Edges come from the method", a source the file no longer holds.
  Each now says where the edges come from, the r/personalfinance wiki (one month while paying debts
  above 10%, three to six months in full), and names the region's figures that give context:
  Eurostat's for the EU and Croatia, Destatis for Germany, the ONS for the UK and the Federal
  Reserve for the US.
- **Tests:** `guidanceBenchmarks.test.ts` (both lenders by name; every cushion derivation names
  each source it keeps, and no method).
- **The answers record holds the circles' questions** (`shared/guidance/answers.ts`): nine fields,
  each checked on write in both runtimes; a field another build wrote is kept; free money keeps the
  region it was asked for and the two amounts their currency, and the facts read each only while it
  still applies. The fields are `supportCategoryIds`, `carriesCardBalance`, `freeMoney`,
  `setsAsideYearly`, `savedElsewhere`, `enoughPerYear`, `tenure`, `kindsAsked` and `savingsGoal`;
  `factsAnswersOf` gives the facts their part. Free money gains `partly`, the US match's "Some of
  it", which is the step still to take. A Worker restore gives categories new ids, so it moves
  `supportCategoryIds` with them (`withSupportCategoriesMoved`); local-first's restore keeps ids.
- **Tests:** `guidanceAnswers.test.ts` (each field read, refused when malformed, merged and
  cleared; free money only in its region, the amounts only in their currency; the support list
  across new ids), `guidanceCircles.test.ts` (`partly` not met), and the contract scenarios in both
  runtimes (`settings`: the record with every field, one refusal per field; `backup`: the support
  answer on the categories it named after a restore).
- **Benchmarks gate** (`frontend/src/core/guidanceGate.ts`): `benchmarksShown()` is false in the
  production build unless `VITE_ENABLE_BENCHMARKS=true`, as account deletion's gate. The free-money
  check, setup's region and household questions and the cards that follow are built behind it.
  CHANGELOG lines for gated pieces are kept below until it opens. With the gate closed,
  `placeCircle(facts, { freeMoney: false })` leaves the free-money check out of Solid ground (never
  required, so no circle moves), "Name your space" asks neither question and saves no answer (no
  `skipped` region), and Settings has no About this space card until the circles' own questions
  join it. A function, not a module constant, so a test can `vi.stubEnv('MODE', 'production')`.
- **Tests:** `guidanceGate.test.ts` (production, the override, every other mode),
  `guidanceCircles.test.ts` (free money left out moves no circle, for every answer and cushion),
  `onboardingSpaceAnswersFail.test.tsx` (production asks neither question and writes no record)
  and `settingsAboutThisSpace.test.tsx` (no card in production).
- **Solid ground checks yearly bills** (`circles.ts`): with an active yearly entry on Bills, an
  optional check after the debt check, its amount the yearly total over 12, met when the person says
  they set it aside. Optional, so no one's circle moves. The facts take the profile's Bills entries
  (`GuidanceInput.bills`) and count the active ones of both types with a yearly frequency
  (`yearlyBillsOf`: count, a year of them, and that over 12), and the answer `setsAsideYearly`.
- **Tests:** `guidanceFacts.test.ts` (which entries count), `guidanceCircles.test.ts` (shown only
  with yearly bills, its place after the debts, met, not met and not known; a person in each circle
  and one past the seventh keep their place whatever the answer) and `guidanceExamples.test.ts` (the
  family in Leipzig sets EUR 64 a month aside for EUR 768 of yearly bills and stays in the fourth).
- **Guidance store** (`frontend/src/core/guidance.ts`): region, facts and placement from the
  achievements snapshot, the profile's holdings and its retirement settings, worked out after paint
  and only while Progress or Dashboard is on screen, once for both pages. The store reads the
  answers record and the withdrawal rate itself from `GET /api/settings`, again after each settings
  write: a settings write starts no badge evaluation (`dataChangedEvent.ts`), so a copy carried in
  the snapshot would stay as it was before every answer. Holdings come from
  `GET /api/portfolio/holdings`, the profile's rows at what was paid, again after each portfolio
  write; a reread that changes nothing works nothing out. `guidanceView()` answers null while the
  view on hand is another profile's. The snapshot gains `profileId` and loans with `id` and `name`;
  `BillSchema` keeps `frequency`, `is_active` and `type`, which `z.object` dropped; `afterPaint`
  moves to `core/afterPaint.ts` for Getting started and the store.
- **Tests:** `guidanceStore.test.ts` (nothing worked out off screen or for a page left before it
  painted, once for both pages; a new evaluation, a settings write and a portfolio write each
  followed; a profile switch answers nothing until the new profile's inputs are in; accounts that
  did not load read as not known; the withdrawal rate where each runtime keeps the plan).
- **The ledger** (`shared/guidance/ledger.ts`, `nextStep.ts`): row text per circle and state,
  rounding that never shows a check as met early, and the next step: Getting started's first step
  until a year is on file, then the current circle's first check not met. Shares floor below 100%
  until met, gaps round up to a whole unit, months floor to one decimal and days to whole days;
  nothing marked as needed reads as such, never Infinity. "Then:" names the next two steps, one
  step for checks that wait on the same thing (accounts that did not load, an account to add), and
  never the own-number question before Work optional is reached, as row 7 says. A check not known
  is asked or read again: the card, yearly-bills, free-money (gate open) and own-number questions
  are answered on the card, saved through `saveAnswers` and handed to the store with
  `takeAnswers`; Reload runs the badge evaluation again. The store adds `rows`, `status` and
  `next`, and reads Getting started's steps only while less than a year is on file (their
  subscription scan reads every entry). `formatWholeCurrency` (`core/api.ts`) writes the whole
  units; `CircleGlyph` draws each ring from the theme's new `--ring-a`, `--ring-b`, `--ring-track`,
  `--band`, `--band-mid` and `--circle-now`. `#progress/<n>` (`PAGES_WITH_PATHS` gains `progress`,
  `core/progressRoute.ts`) opens a circle in place of the page, with focus on its heading, and
  Escape or "All seven circles" goes back with focus on its row; the list stays mounted under it.
  ProgressPage.module.css's controls grow to 48 px (dismiss, Share, Show more) and its 10 px and
  11.5 px text to 12 px.
- **Tests:** `guidanceLedger.test.ts` (every row and state, 0, 1, 3, 11 and 12 months, not read,
  no account, Infinity, via investments, circle 7 unset and set, all reached, the rounding),
  `guidanceNextStep.test.ts` (Getting started's step until a year is on file, every check and kind
  of not known once it is, free money only with the gate open, "Then:" without repeats),
  `guidanceStore.test.ts` (rows, status and step in whole units; Getting started's step before a
  year), `circleGlyph.test.tsx`, `circles-phone.spec.ts` (at 390 px each circle's number is 12 px
  or more as drawn and each row a 48 px target; nothing scrolls sideways at 320 px),
  `progressRoute.test.ts`, `hashRoute.test.ts`,
  `progressCircles.test.tsx` (rows, links and their names, the card's questions saved and handed on,
  a failed save, the amount refused at 0, Reload, the circle view's focus in and out) and
  `circles.spec.ts` `@smoke` in both modes (a year in Solid ground; the circle view by its row,
  Escape and a reload).
- **Circle view** (`shared/guidance/circleView.ts`, `CircleView.tsx`): each circle's checks in the
  method's order, met, not yet or not known yet, with what a check not known waits on (an answer,
  the accounts read again, three tracked months, or Work optional for the own number), and the
  person's numbers behind them: the months the averages cover, and where the money in reach is
  (`liquidPartsOf` in `facts.ts`: savings, current accounts at their 30-day low and cash, adding up
  to `liquidOf`). The questions that feed the circles are asked where each answer is first needed
  (`circleQuestions`): support per income category in Paying your way; essentials per spending
  category in the cushion circles while some spending counts as needed only by default, saved as
  one `asOneWrite` (each category's `essential` where it changes or was a default, then
  `kindsAsked`); the card question while a card or an overdraft is below zero; yearly bills; free
  money with the gate open; savings held elsewhere in Room to choose; and the own number once More
  than enough is the circle worked on. A question Your next step asks on the view is asked there
  only, and a choice that does not save goes back. Settings, About this space shows in every build
  again: the circles' answers, each changeable or removed so its circle asks again, with setup's
  region and household questions only while the gate is open. `facts.ts` adds `windowCategories`
  and `uncategorisedEntries`; the view carries its money `words`; the chips and the amount form
  move to `questionParts.tsx`.
- **Tests:** `guidanceCircleView.test.ts` (every check's words and state, the waiting reasons, the
  numbers per circle, which questions each circle asks), `guidanceFacts.test.ts` (the money in
  reach by kind, the window's categories, entries without one), `progressCircles.test.tsx` (checks
  and numbers on screen, the card question under its check and not twice, a failed save put back,
  support keeping ids off screen, the essentials write set), `settingsAboutThisSpace.test.tsx`
  (production keeps the answers and holds back the space questions; change, remove, a categories
  read that fails), and `circles.spec.ts` (the card question answered in Solid ground, kept
  through a reload and listed in About this space, both modes, `@smoke`).
- **Benchmark cards** (`shared/guidance/cards.ts`, `BenchmarkCards.tsx`): with the gate open, How
  you compare sits beside the checks in Breathing room, Solid ground and Room to choose
  (`CARD_CIRCLES`), in a second column from 1024 px, under the region the figures are for and a
  Change link to Settings. Five metrics: the savings rate (circle 5), the cushion in months and the
  unexpected bill (3 and 4), each debt's rate against what new loans, cards and overdrafts cost (4),
  and debt payments as a share of income (4). Each band reads both ways with the person's number in
  the title; a band borrowed from another region names that region, a region with no official
  figure says so, and "Where this comes from" gives the band rule, each source with its publisher
  and year, and the strength of the evidence. A card on fewer than 12 months says it firms up at 12.
  The unexpected-bill card shows only while the base currency is the region's: its test is an
  amount, and the Worker has no exchange rates to convert it. `benchmarks.json` and the cards load
  as their own chunk, by `import()` from the circle view on the first card, so a closed gate never
  fetches them. `facts.ts` adds each loan's last payment month (`Debt.ends`) and the window's
  heaviest month with its largest category (`heaviestMonth`); `benchmarks.json`'s savings-rate
  formula says which income and spending it counts.
- **Tests:** `guidanceCards.test.ts` (every card's bands both ways, borrowed and missing figures,
  the cash-led and principal-led savings lines, the unexpected bill only in the region's currency,
  debt rates above, close to and below the market, months short of a year), `guidanceFacts.test.ts`
  (a loan's last payment month; the heaviest month, the earliest of equals, its largest category or
  none), `benchmarksChunk.test.ts` (the static import graph from the entry, Progress and Dashboard
  never reaches the benchmarks; the circle view loads them with `import()`),
  `progressCircles.test.tsx` (cards beside the checks only with the gate open, and only in circles 3
  to 5), `circles.spec.ts` (the cushion card in Solid ground, local-first), `circles-phone.spec.ts`
  (each source a 48 px target once Where this comes from opens, at 390 px) and the release case
  `s17-benchmarks-gate.spec.ts` (a production build shows the circles, holds back How you compare
  and the free-money check, and never fetches the cards' chunk; it fails on a build with the gate
  open).
- **Spending shares** (`shared/guidance/cards.ts`, `facts.ts`): with the gate open, Paying your way
  compares groceries, eating out and transport as shares of spending, and housing (the housing and
  utilities kinds) as a share of take-home pay. `spendingByKind` in `facts.ts` is each kind's
  spending a month over the window, by the kind each category goes by (`effectiveKind`: its own,
  its parent's, or the one its name suggests). The share cards wait for 90% of the spending to have
  a category (`SORTED_SHARE`, the file's minimum); until then one card says how much has one and
  links to the entries without. The housing card asks "How do you live?" while it has no answer
  (`tenure`; social housing is a choice of its own only where the UK is compared with): it picks
  the UK's rows and the renter lines (Croatia's market renters, Germany's renters, US renters), and
  a mortgage counts as a housing loan for the debt-payment lines. About this space lists the answer
  while the gate is open. `benchmarks.json` gains the overburden shares Eurostat publishes for the
  EU, Germany and Croatia (everyone, and people renting at market rates, 2025), which the high band
  quotes. A card can ask a question (`ask`) and can have no sources yet (`where: null`).
- **Tests:** `guidanceCards.test.ts` (each share and housing band per region, renters, the UK by
  tenure, the overburden line, the sorted minimum, "about half" held to its figure),
  `guidanceFacts.test.ts` (spending by kind: a category's own, its parent's and its name's kind; no
  category, no kind and money moved in none; none without an average), `progressCircles.test.tsx`
  (Paying your way's four cards, the tenure question on the housing card only, saved and handed on,
  a failed save said beside the card, the UK's choices), `settingsAboutThisSpace.test.tsx` (the
  tenure answer held back in production, changed and removed in other builds) and `circles.spec.ts`
  (the housing card's question answered local-first and kept in About this space).
- **Subscription cards** (`shared/guidance/cards.ts`, `facts.ts`): with the gate open, Paying your
  way opens with the active subscriptions on Bills (type `subscription`, not paused, above 0;
  `subscriptionsOf`), counted per adult and costed a month with `monthlyEquivalent`, which moved to
  `shared/subscriptionMath.ts` (the frontend module re-exports it). The count is compared
  everywhere, the euro regions with the UK's figure and a tag saying so; the spend only in the UK
  and the US, and only while the base currency is the region's. The card shows the higher of the
  two bands, from 3 tracked months, and says it firms up at 12, once the yearly ones have come
  round (`benchmarks.json`'s minimum). The euro regions' card says only the count is compared: Bills keeps no record of what
  was active when, so there is no earlier spend to set beside today's (D4's own trend). While no
  adult count is on file the card counts one and asks "Who does this space cover?" on itself; the
  question is setup's (`HouseholdQuestion`, now its own component in `SpaceQuestions.tsx`), and a
  chip whose save fails goes back to the answer before.
- **Tests:** `guidanceFacts.test.ts` (what counts as an active subscription and its monthly cost;
  none without the bills), `guidanceCards.test.ts` (guidance.md 5.2's three US cards, the higher of
  the two bands, the spend only in the region's currency, the euro regions' borrowed count and
  their note, per adult with 2 and with 3 or more, the quoted figures held to the file, none before
  3 months and provisional under 12),
  `progressCircles.test.tsx` (the household question on the card, saved and gone once answered, a
  failed save puts the chip back).
- **Dashboard** (`frontend/src/features/Dashboard.tsx`): Your next step takes Getting started's
  place (`components/guidance/DashboardNextStep.tsx`) once its record is hidden, there is none, or a
  year is on file (`facts.firm`); nothing is written, so a year that lapses brings Getting started
  back. It waits until both the circles and the record are known (`gettingStartedKnown`), so it
  never shows one and swaps it for the other. The card is `NextStepCard` with `compact` and "See all
  seven circles" (48 px) to `#progress`. The `savings-gauge` widget replaces the `savings-rate` tail
  widget at a fixed spot under the metrics grid, on by default; `loadWidgetPrefs` splices it into
  saved layouts as visible and now drops ids this build no longer has, `savings-rate` among them.
  The gauge reads `facts.savings` over the last 12 tracked months, not the period bar, and the ring
  says how many months it covers; the title and the D6 principal line moved to
  `shared/guidance/savingsWords.ts`, which the savings card uses too. The goal is `savingsGoal` in
  the answers record, set on the gauge; a browser goal other than 20 (`localStorage.savingsGoal`)
  moves to the first profile that opens Dashboard without one and is then cleared, and a failed
  save keeps it for the next visit (`core/savingsGoal.ts`). Behind the gate: the band arc, the
  "Typical in {region}" legend, the savings card's sentence for the band (`savingsBand` in
  `cards.ts`, loaded with `import()` only while the gate is open) and the region note; without a
  goal of its own the band is the target, and with the gate closed 20% is, as before.
  `SavingsRateCard` is gone; `OrbitGauge` gains a band arc, a value text and an aria label, and its
  caption renders at 12 px or more.
- **Tests:** `dashboardWidgets.test.ts` (the gauge after the metrics and on by default, unknown ids
  dropped from an older layout), `savingsGoal.test.ts` (the browser goal moves once, 20 and junk are
  cleared, a profile's own goal stays, a failed save keeps it), `SavingsGauge.test.tsx` (the year
  from the facts and the ring's months, own and default goals, below zero, the principal line,
  provisional and waiting, setting a goal, a goal out of range, a failed save; the band, sentence,
  region note and band target with the gate open, none of it closed), `SavingsGaugeGate.test.tsx`
  (the cards chunk is never loaded while the gate is closed), `DashboardNextStep.test.tsx` (the
  four rows of the table, a lapsed year, nothing until both are known), `guidanceCards.test.ts`
  (`savingsBand`; the card's first paragraph is the band's sentence in every region and band),
  `benchmarksChunk.test.ts` (the gauge loads the cards with `import()`),
  `dashboardFollowsWrites.test.tsx` (the gauge drawn once, under the metrics),
  `circles-phone.spec.ts` (the next step and the gauge at 390 px: 48 px targets, the region note's
  Change among them, and 12 px text), and E2E
  `dashboard-circles.spec.ts` (`@smoke` signed in: Getting started until a year is on file, then Your
  next step and its link to Progress; both modes: the gauge keeps to the year when the period
  changes, and a browser goal moves to the profile once) and `orientation.spec.ts` (Your next step
  after Getting started is hidden).
- **Advice circles** (`frontend/src/core/achievements/advice.ts`, `ProgressAdvice.tsx`): each kind
  maps to a circle (`ADVICE_CIRCLES`: uncategorised and streak-at-risk Clear picture; in-the-red,
  budget-drift and unbudgeted-category Paying your way; goal-pace Breathing room). The card shows
  it as a link, "Why: Paying your way", to `#progress/<n>`, a 48 px target.
- **Tests:** `advice.test.ts` (each kind's circle, from cards `buildAdvice` makes) and
  `progressAdvice.test.tsx` (each card's Why names its circle and opens it).
- **Progress tour** in `SPOTLIGHT_TOURS` (`frontend/src/core/spotlightStore.ts`), after Dashboard's:
  `progress-header`, `progress-next-step` and `progress-circles`. Both new anchors render in every
  state: Your next step has a pending state and a state for every case, and the ledger lists its
  seven rows before the circles are worked out. A tour started on a circle's view goes back to the
  list, as the Loans tour does from a loan, and leaves focus where it is.
- **Tests:** `spotlightStore.test.ts` (the tour's three anchors in order, on Progress),
  `progressCircles.test.tsx` (the tour takes a circle's view back to the list, a circle opened under
  it closes again, and focus stays off the row's link) and `TourSelectionModal.account.test.tsx`
  (sixteen tours).
- **Getting started's facts are worked out once per evaluation** (`frontend/src/core/orientationOnce.ts`,
  `orientationFactsOnce(snap)`). While less than a year is on file, Dashboard shows the Getting
  started card and the circles' store reads Getting started's steps for Your next step: each worked
  the facts out after paint for the same snapshot, so the subscription scan ran twice. Both now read
  them through a `WeakMap` keyed by the snapshot object, which every data change replaces. The
  scan's window ends at the first reader's clock. Node, ms per evaluation at 3,000 rows, the card
  and the store on one snapshot, median of 3 rounds: 199.3 before and 100.8 after at seven months
  on file, 198.4 and 99.2 at eleven; the card alone is 96 to 104 either way.
- **Tests:** `GettingStarted.test.tsx` (the card and the store's `workOut` on one evaluation work the
  facts out once, whichever reads them first, and the store's next step is the card's first step).
- **Back on Progress from another page moves no focus** (`frontend/src/features/Progress.tsx`).
  The hashchange handler returned early on another page's address, so `opened` kept the circle that
  was open: open circle 4, go to Dashboard, come back to `#progress`, and the page focused row 4
  and scrolled to it. Another page's address now closes the circle (the address decides what opens
  on the way back: `#progress/<n>` that circle, `#progress` the list), and a row takes focus only
  when the hashchange's `oldURL` was that circle's own view.
- **Tests:** `progressCircles.test.tsx` (that path moves no focus; the circle closes while another
  page is on screen and its address opens it again; the test helpers fire hashchange with both
  addresses, as a browser does, and the Change link's navigation lands inside its own test).
- **The circles as drawn: the head, the links in running text and "You're here"**
  (`CircleLedger.module.css`, `CircleView.module.css`, `SavingsGauge.module.css`,
  `NextStepCard.module.css`, `dawn-light.css`, `orbit-dark.css`). The ledger's `.pill` carried its
  row's grid placement, so the circle view, which borrows the pill's look, put it in a row of its
  own under the head at 1280: the look is now `.pill` and the ledger row's placement `.pill-place`.
  The inline Change links (the circle view's `.inline-link`, the gauge's `.inline`) were 48 px
  `inline-flex` boxes that pushed their line apart; they are `inline-block` with
  `padding-block: calc((48px - 1lh) / 2)` and the same negative margin, so the target stays 48 px
  and the line keeps the paragraph's spacing. "You're here" reads two new per-theme tokens,
  `--circle-now-bg` and `--circle-now-line`: light keeps its 18% tint, now mixed against
  `--card-bg` so it is opaque; dark mixes 30% against the card in srgb with a 60% line (18% into
  transparent read grey-violet over navy, and in oklab this orange and this navy meet near grey).
  The text on it is 14.8:1 in light and 7.8:1 in dark. The circle view's title is `fit-content`,
  so its focus outline is as wide as the name, and the check rows, the "Then:" line and the
  gauge's goal line wrap with `text-wrap: pretty`.
- **Tests:** `tests/circles-layout.spec.ts`, new and local-first (at 1280 the pill sits on the
  glyph's row and the heading is as wide as its words; at 390 the paragraphs holding Change space
  their lines by their own line height, with Change at least 48 by 48; in both themes the pill is
  opaque, 4.5:1 or more and warm). `tests/circles-fixture.ts` holds the workspace it shares with
  `circles-phone.spec.ts`.
- **Behind the benchmarks gate: the gauge says the band once, and no debt payments compares
  nothing** (`SavingsGauge.tsx`, `shared/guidance/cards.ts`). With no goal of their own, the
  gauge's goal line read "No goal of your own yet. Typical in the EU: 9.3% to 19.3%." under a
  legend that already says the band; it reads "No goal of your own yet.", with Set a goal under it.
  `debtPaymentsCard` with payments at 0 kept its band tag ("Below typical"), its bar at 0% and a
  "Plan your next goal" step; it now has no tag (band, borrowed or missing line), no note, no bar
  and no step, and the title "No debt payments" and the households' figure say it.
- **Tests:** `SavingsGauge.test.tsx` (the band's words appear once, the goal line is the sentence
  alone, Set a goal follows), `guidanceCards.test.ts` (nothing paid: no tags, bar, step or note,
  in the EU, the UK and Germany).
- **A circle's words: the gap said where it is acted on, and the checks counted plainly**
  (`shared/guidance/ledger.ts`, `circleView.ts`, `cards.ts`, `CircleView.tsx`). Solid ground's
  view said the gap to three months four times. Its key figure, which is also the ledger row's,
  now says where the cushion stands, "2 of 3 months put by", and inside the circle the person is
  in, the gated cushion card leaves out its gap ("Next milestone: 3 months, €2,000 away.", and
  under a month "You're €1,000 away."): `CardContext.current`, which the view sets for that
  circle. Your next step and the check keep it. The checks' lead reads "It needs 2 of these, and
  1 more is optional." where it read "2 are needed to reach it; 1 more is on its list.", and "It
  needs this one." or "It needs both of these." when every check is needed. The debt check's
  detail said "Your loans and cards are under 10% a year, or carry nothing." with none on file;
  with an empty list it says "No loans or cards on file." Rows 5 and 6 say what their figure
  counts: "Counts what you've invested, plus money in reach beyond six months of essentials." and
  "Enough invested that taking 4% a year covers what you spend."
- **Tests:** `guidanceLedger.test.ts` (the key figure and label, rows 5 and 6),
  `guidanceCircleView.test.ts` (the checks' lead for one, two and some optional; no debts on file
  against a cheap loan), `guidanceCards.test.ts` (the cushion card in and outside the current
  circle), `progressCircles.test.tsx` (circle 4's view says "€2,000 to go" twice, in Your next
  step and the check; circle 3's card still names the milestone), `tests/circles.spec.ts` (the
  rows' figures and labels).
- **A circle's glyph at 24 px and under: a faint solid track, no number**
  (`CircleGlyph.tsx`). At Your next step's 20 px, the dotted orbit's dots sat a pixel apart and
  blurred into a grey ring. At 24 px and under the track is one `--ring-track` line with no dash,
  and the number is left out (it was left out under 26 before; the two now share one threshold).
  The svg carries `data-track="solid"` or `"dotted"`.
- **Tests:** `circleGlyph.test.tsx` (20 and 24 px: solid, no number; 25 and 36: dotted, with the
  number).
- **Advice says "Counts toward {circle}", under its detail line** (`ProgressAdvice.tsx`,
  `ProgressPage.module.css`). "Why: Paying your way" sat in the card's action row beside its
  button; the same link now reads "Counts toward Paying your way" and sits on its own row under
  the detail, a 48 px flex target as wide as its words and lined up with the detail, whose height
  spaces the action row after it (`.why + .advice-foot { margin-top: 0 }`). Same `#progress/<n>`
  address and `data-test-id="advice-why"`. CHANGELOG's line for it says "counts toward".
- **Tests:** `progressAdvice.test.tsx` (the words and address per card, straight after the detail
  line, and not in the row with the card's button).
- **The essentials question lists only what can be marked needed** (`shared/guidance/facts.ts`,
  `kinds.ts`, `CircleView.tsx`). `sumWindow` added a category's income and its spending into one
  total, and `windowCategoriesOf` listed every category with a total as an expense unless its type
  was `income`. So money coming in under a transfer-typed category was listed as spending that
  counts as needed, and the question's Save sent `PUT /api/categories/<id> { essential }`, which
  both runtimes refuse on a category that is not an expense (`checkCategoryEdit`); a refund under
  Groceries was added to what Groceries spent. The window now keeps `inBy` and `outBy` apart: the
  income list is income categories with what they took in, and the spending list is the categories
  `takesEssential` allows (new in kinds.ts: `takesKind(type)` and not `holdsTransfers`) with what
  they spent. The question applies the same rule to the stored records it writes to, from the
  snapshot's categories.
- **Tests:** `guidanceFacts.test.ts` (a refund in Groceries, a transfer-typed category with money
  in and out, and spending under an income category: Salary 3,000 and Groceries 1,000 a month, and
  nothing else), `progressCircles.test.tsx` (a window row whose stored category is a transfer is
  neither listed nor written; the test view's snapshot now holds the window's categories).
- **The store's gate has tests that can fail** (`guidanceStore.test.ts`,
  `tests/release/s17-benchmarks-gate.spec.ts`). Nothing failed if the store ignored the benchmarks
  gate: the store test now works the circles out for Germany with a free-money answer on file,
  under `MODE=production` with `VITE_ENABLE_BENCHMARKS` unset (the view's `gate` is false and
  circle 4 has no free-money check) and under `development` (the gate is open and the same answer
  meets the check). Replacing both `benchmarksShown()` calls in `core/guidance.ts` with `true`
  fails the first; with `false`, the second. s17 ran on the demo's euros, which read as the EU,
  where the free-money check never shows, so its check could not fail: it now sets US dollars as
  the base currency, and also checks the free-money question and the Dashboard gauge its header
  promises (no band, no comparison sentence, no region line, no "Typical in"; the 20% goal shows).
- **Your next step reads the accounts before advising on income** (`shared/guidance/nextStep.ts`).
  With own income short and the accounts unread, the own-income check is not known (the accounts
  might hold investments that cover it), and the status line said so, but the step said "Close the
  €500 a month gap" and opened Budgets. The own-income case now answers `reloadStep('the income
check')` first, as the cushion and debt cases do.
- **Tests:** `guidanceNextStep.test.ts` (the review's P2 case: the step is Reload your accounts,
  "They didn't load, so the income check is waiting.", with no meter; read and with nothing
  invested, the gap is the step).
- **About this space: every Remove answer brings its question back** (`CircleAnswers.tsx`). The
  list says "Remove an answer and its circle asks again.", which the essentials row did not do:
  the essentials question asks while some spending counts as needed only because nothing says
  otherwise, and its Save writes a choice to every such category, so clearing `kindsAsked` left
  nothing to ask about (the review's P5). That row now has no Remove answer, only its line and
  Open Categories, where the choices are kept; `Answered`'s `remove` is optional.
- **Tests:** `progressCircles.test.tsx` (every Remove in the list, pressed: the essentials row has
  none and links to `#categories`; each other answer, removed, is asked again by its circle for
  someone it applies to, in the circle's list or its next step, with nothing chosen or typed: the
  card, yearly bills, free money, how the household lives, support, savings elsewhere and the own
  number; a new row with Remove has to join the list).
- **The browser's savings goal never replaces the profile's** (`core/savingsGoal.ts`).
  `adoptBrowserGoal` decided on the view: with the view's settings read failed, it showed no goal,
  and a browser holding 15 was saved over a profile holding 30. It now saves with `saveAnswers`'
  function form, deciding on the record as the save reads it again: `savingsGoal` is set only
  when the record has none, and the browser's copy is cleared once the save lands, either way.
- **Tests:** `savingsGoal.test.ts` (its `saveAnswers` stand-in now reads a stored record and works
  the function form out; new: the profile holds 30, the view shows none, the browser holds 15, and
  the profile keeps 30, the circles get 30 and the browser's copy goes).
- **Escape inside a field stays with the field** (`CircleView.tsx`). The circle's view closed on
  any Escape inside it, so Escape in the savings-elsewhere or own-number amount, on a choice, or in
  a list went back to the seven circles. Escape whose target is in an `input`, `textarea` or
  `select` is now left alone; from anywhere else it still goes back. Going back still pushes a
  history entry, as Loans does.
- **Tests:** `progressCircles.test.tsx` (Escape in an amount, on a choice, in a text area and in a
  list keeps `#progress/5`; from the heading it goes back to `#progress`).
- **Your next step has no comparison of its own** (`shared/guidance/nextStep.ts`,
  `NextStepCard.tsx`, `core/guidanceGate.ts`). Departure from the plan: `NextStep.compare`, a
  sentence quoting a regional figure under the step while the benchmarks gate is open, was null
  on every step, and nothing was planned to fill it. It is gone, with the card's
  `next-step-compare` line: a circle's How you compare carries the comparison, and the step's
  `why` stays on the person's own numbers. The gate's list of what it holds back no longer names
  it.
- **Tests:** `guidanceNextStep.test.ts`: "never quotes a regional figure in the why" read only
  `compare`, which was always null; it now reads `why` for eight steps (sorting, both own-income
  sentences, the US and UK free-money questions, a cushion under a month, Solid ground and Room to
  choose): no region named, no "typical", "average", "median", "households", "adults" or "people
  in". A why that quotes the EU's households, names the US or gives a typical figure fails it.
- **Three small things in the circles' words** (`CircleQuestions.tsx`, `shared/guidance/circleView.ts`,
  `core/api.ts`). The note "You gave $0. Your circles count it again once you save it in EUR" showed
  for a "No" (saved as 0) in another currency; it now needs an amount above 0. A check row not met
  could read "€2,000 in, €2,000 out a month." beside Not yet, as two figures rounded to the same
  whole unit: own income, a month of essentials, two years, work optional and your own number now
  say the gap instead ("€1 a month short of covering what you spend.", "29 days: €1 to a month of
  essentials.", "€1 to go"), and keep both figures when met. `formatWholeCurrency` printed "-€0"
  for anything from -0.5 to 0; what rounds to nothing is now "€0" (Intl keeps the sign of a
  negative that rounds to zero; half and more still rounds away from zero).
- **Tests:** `progressCircles.test.tsx` (the note for 12,000 dollars, none for 0),
  `guidanceCircleView.test.ts` (each of the five rows at a figure that rounds the same, and two
  years met), `currencies.test.ts` (-0.4, -0 and 0.4 read "€0"; -0.5 reads "-€1").
- **The why's region check matches whole words without a built RegExp**
  (`guidanceNextStep.test.ts`). 'never quotes a regional figure in the why' built
  ``new RegExp(`\\b${place}\\b`)`` for each region, the one new lint warning on the branch
  (security/detect-non-literal-regexp). It now splits the why into words and looks for the place
  among them. The mutations that put "the US" or "EU households" into a why still fail it.
- **Spending filed under an income category is no longer counted as needed** (`shared/guidance/facts.ts`).
  An expense under a category that can take no kind (an income category; transfer and account
  categories were already left out as money moved) counted as needed by default and as one of the
  categories nothing said anything about. Nothing can mark such a category needed, and since review
  1 the essentials question does not list it, so the default could never be changed. It now counts
  as spending only. What the circles ask changes with it: where such a category was the only one
  counted as needed by default, circles 3 and 4 no longer ask which categories are needed.
- **Tests:** `guidanceFacts.test.ts` (60 a month under Salary: spending 940, needed 630, one category
  unsure; with it the only unsure one, circles 3 and 4 ask nothing). Fails before the change.
- **The ledger never sets two figures that read the same side by side short of a target**
  (`shared/guidance/ledger.ts`). The check rows got this rule in review 9; the ledger's rows, which
  the circle view's key repeats, did not. Rows 5 to 7 could read "€60,000 of €60,000: 99%"; they now
  read "€1 short of €60,000: 99%". Row 2's detail could read "€2,500 in, €2,500 out a month." beside
  "Own income covers 99% of spending"; it now reads "€1 a month short of covering what you spend."
  (support left out explains a difference of its own, so those figures stay). Row 3's detail reads
  "€1 short of a month of essentials." (or "of spending") in place of two equal figures. Met, every
  row keeps both figures.
- **Tests:** `guidanceLedger.test.ts`, a target cents away on rows 2, 3, 5, 6 and 7, and met cases
  that keep both figures. Fails before the change; each condition reverted alone fails it.
- **A circle's numbers say each thing once** (`shared/guidance/circleView.ts`,
  `shared/guidance/ledger.ts`). With savings the only money in reach, "Money you can reach €2,800"
  sat over "Savings €2,800."; one part holding it all now gives the row alone, and current accounts
  alone keep their note without the figure ("Your current accounts at their lowest in the last 30
  days."). Solid ground met said "no debt at 10% or more" twice, in the circle's line and in row 4's
  detail, on Progress and in the circle view's head; the detail now leaves it out while the check is
  met, and still names the first debt at the line or the answer the check waits on.
- **Tests:** `guidanceCircleView.test.ts` (savings, cash and current accounts alone),
  `guidanceLedger.test.ts` and `progressCircles.test.tsx` (the phrase once on row 4 and once in the
  view's head). Fail before the change. Mutation log: one equivalent mutant survives, the met early
  return removed, since a met check has no debt at the line to name.
- **"Counts toward", spelled one way on Progress** (`frontend/src/core/achievements/advice.ts`). The
  "Some entries have no category" card read "counts towards" one line above the advice card's
  "Counts toward ...". The app's visible copy spells it "toward" 8 times and "towards" twice, so the
  card now says "counts toward". The other "towards", the Goals page's subtitle, is not on Progress
  and stays.
- **Tests:** `advice.test.ts` reads the card's detail. Fails before the change.
- **A circle's pill sits beside its name on a phone** (`frontend/src/components/guidance/CircleView.tsx`
  and its CSS). Below 400 px, "You're here" dropped to its own row under the circle's line, with
  about 150 px free beside "Solid ground". The name and its pill now share a row at every width; only
  a name too long for both pushes the pill under the name, above the line. From 360 up every
  circle's pill sits beside its name; at 320, five of the seven drop under it.
- **Tests:** `circles-layout.spec.ts`, every circle at 320, 360, 390 and 1280: beside the name
  whenever name and pill fit with room to spare, under it at its start when they don't, never under
  the circle's line. Fails before the change (circle 1 at 320, the pill under the line).
- **"Your next step" on Progress is set as a label** (`NextStepCard.module.css`). Progress gives the
  card's label an h2, and the app sets every h2 in the display face, so it read in the serif while
  Dashboard, the circle view and the mock use the spaced-out sans label. The label now inherits the
  body face at either heading level.
- **Tests:** `circles-layout.spec.ts`: the label on Progress (an h2) matches Dashboard's in face,
  size, weight, case and spacing, and its face is the body's and the circle view's label's. Fails
  before the change (Fraunces on Progress).
- **The copy the benchmarks gate holds back is compiled out of a production build**
  (`frontend/vite.config.ts`, `shared/guidance/questions.ts`,
  `frontend/src/components/guidance/regionWords.ts`). The gate only hid it: the free-money
  questions for Germany, Croatia, the UK and the US, setup's region and household questions, the
  housing card's tenure question and the lines saying how the region was set still shipped, in
  `questionParts-*.js` and `regionWords-*.js`, which Dashboard, Progress and Settings fetch. Vite now
  defines `__BENCHMARKS_SHOWN__` by the gate's own test (`MODE !== 'production'`, or
  `VITE_ENABLE_BENCHMARKS=true`), and both files read it behind a `typeof` check, so shared code still
  builds for the Worker and runs in tests, where nothing defines it and the copy stays. In a
  production build the minifier drops the copy; a build with the gate open, and `--mode dev`, keep it.
  `benchmarksShown()` stays the runtime switch the UI and its tests use. The benchmark cards' own
  chunk (`cards-*.js`, with `benchmarks.json`) is still emitted and still never fetched while the
  gate is closed; this change does not touch it.
- **Tests:** release `s17-benchmarks-gate.spec.ts` greps the candidate's scripts for 11 held-back
  lines and expects none, after checking a line every build carries is there. It found all 11 in a
  production build before the change, none after, and all 11 again in a build with
  `VITE_ENABLE_BENCHMARKS=true` (the control, which fails the spec as before).
  `guidanceGate.test.ts` loads both modules with the constant false, true and undefined; each of 8
  guard mutations fails it.
- **A circle's view says each figure once** (`shared/guidance/circleView.ts`,
  `shared/guidance/nextStep.ts`, `CircleView.tsx`, `NextStepCard.tsx`). The reported Solid ground view said
  €2,800 and €1,460 three times each and "1.9" four times: in the key figure, Your next step's why
  and its bar, the cushion check and Your numbers. Each part now has one job. Your numbers holds
  the inputs; the key figure says where the circle stands; Your next step says what to do and the
  gap (`NextStep.whyHere`, "€1,580 to go."), and draws no bar in its own circle, where the ring and
  the key figure are the same measure; a check says what it needs ("€4,380 would be three
  months."), and the gap only while no step on the view says it. The key figure's detail line stays
  on Progress: in the view the checks and Your numbers say each part of it. The same pattern is
  gone from the other six circles: Clear picture (months and share sorted), Paying your way (in and
  out), Breathing room (days, reach and need), the debt and yearly-bills checks (owed and rate are
  Your numbers' debts; the asked sentence is the step's), Room to choose, Work optional and More
  than enough (value and target are the key figure's; the rate is Your numbers'). Dashboard and the
  Progress list keep the step's full why and its bar.
- **Tests:** `progressCircles.test.tsx` renders that Solid ground view (each of €2,800, €1,460,
  1.9 and €1,580 once) and nine circle states, where no figure in Your next step or a check is the
  key figure's or Your numbers', and no two of them share one; `guidanceCircleView.test.ts` and
  `guidanceNextStep.test.ts` pin the new lines; `circles.spec.ts` expects the card question's
  check without a line of its own. All fail before the change (34 unit tests).
- **A circle's heading takes focus without a focus box** (`CircleView.module.css`). Opening a
  circle moves focus to its heading ("Solid ground") from script, so a screen reader starts there,
  and `:focus-visible` drew a 2 px outline round it (#3B6FE0 light, #6E9BFF dark), most plainly
  when the circle was opened from the keyboard. The heading is not a control (`tabindex="-1"`): it
  keeps the focus and draws no outline.
- **Tests:** `circles-layout.spec.ts` opens Solid ground with Enter and with a click, in light and
  dark, and reads the focused heading's outline style. Fails before the change ("solid", from the
  keyboard, light).
- **Spending under a deleted category counts as spending with no category**
  (`shared/guidance/facts.ts`). Deleting a category today clears it from its entries in both
  runtimes (the Worker's `deleteProfileCategory`, local-first's `deleteCategory`, since #384 in July
  2026). Before that fix both deleted the row alone, and nothing has cleared the entries left
  pointing at it since, in D1 or in IndexedDB. The guidance counted that spending as needed, as
  sorted, and as a category nothing said anything about: Breathing room and Solid ground then asked
  which categories are needed every month, a question that cannot list a category that is gone.
  It now counts as spending with no category: needed and among what nothing said anything about,
  as before, but not sorted, counted with the entries without a category, and not a category to
  ask about.
- **Tests:** `guidanceFacts.test.ts`: the same spending under a deleted category and under none
  gives the same facts, and with it the only spending nothing says anything about, the circles
  ask nothing. Fails before the change.
- **The no-category advice card says "it" for one entry** (`frontend/src/core/achievements/advice.ts`,
  `uncategorised()`). Its detail read "Categorise them and this month counts toward ..." over a
  single entry; one entry now reads "Categorise it and ...". Only the `detail` line changed: #662
  on main changes the same card's `title` and `figure`. Merging main here conflicts on those three
  lines already (this branch's "toward", 3c5f5f2e, against main's "towards"); the resolution takes
  #662's title and figure and this detail line.
- **Tests:** `advice.test.ts`, one entry and two. Fails before the change.
- **The sorted check says its requirement as the other checks do** (`shared/guidance/circleView.ts`).
  "90% of your spending needs a category." could read as 90% still lacking one; it now reads "A
  category on 90% of your spending.", with the gap after it while no step on the view says it.
- **Tests:** `guidanceCircleView.test.ts`. Fails before the change (2 tests).

- **The chosen answer chips read `--on-primary`** (`components/guidance/Questions.module.css`,
  `SpaceQuestions.module.css`): white with a dark-theme override to `--bg` before, the same
  colours, now from the token main's contrast fix added; `primaryFillText.test.ts` flagged both.

- **Where the 10% debt line comes from, said wherever the person's own debt is held to it**
  (`shared/guidance/facts.ts` `EXPENSIVE_DEBT_NOTE`, `nextStep.ts`, `circleView.ts`,
  `components/guidance/CircleView.tsx`). "10% is a rule of thumb from personal-finance guides, not an
  official line." The benchmark card's note said so, but that card is behind the benchmarks switch,
  while Solid ground's check and the debt steps state the 10% line without it. The sentence is now
  the `fine` print under all three debt steps (a loan to compare, a card or overdraft with no rate,
  one with a rate) and a new optional `note` under Solid ground's debt check, set as small print
  after "Needed to reach". The check leaves it out only while a debt step on the same view carries
  it; the card's balance question there does not, so the note stays. The overview's circle line and
  gap line still state 10% without it, one tap from the circle view that carries it.
- **Tests:** `guidanceNextStep.test.ts`, `guidanceCircleView.test.ts`. Fail before the change (2
  tests).

- **No step to sort a year with no spending in it** (`shared/guidance/nextStep.ts`). With a year on
  file and no expense in it, the sorted check is not known (`sortedShare` null, `'not-on-file'`), and
  Clear picture's placement leaves it as the next check. Its step read the share as 0: "Sort the
  entries without a category", "0% of your spending has a category", a 0% meter and a link to an
  empty list. A check not known is never a step to take (`circles.ts`), so the sorted case no
  longer reads a share while it is not known; what it says instead is the entry below.
- **Tests:** `guidanceNextStep.test.ts`, a year of 13 months of one income and three transfers
  between a current and a savings account, no expense: the step is not the sorted one. Fails
  before the change.

- **Two more held-back lines are compiled out of a production build**
  (`frontend/src/components/guidance/regionWords.ts`, `components/onboarding/OnboardingWizard.tsx`,
  `components/guidance/CircleView.tsx`). Setup's About this space lead, "Both are optional. They
  pick the official figures we compare your numbers with.", shipped in `OnboardingWizard-*.js`, and
  the "How you compare" heading in `Progress-*.js`, although each shows only with the benchmarks
  gate open. Both are now `SPACE_QUESTIONS_LEAD` and `COMPARE_TITLE` in `regionWords.ts`, behind
  the same `__BENCHMARKS_SHOWN__` test as the region questions. The benchmark cards' own chunk is
  unchanged, and short labels inside the gated components (the cards' "Where this comes from")
  still ship, hidden at run time; s17's note now says so.
- **Tests:** `guidanceGate.test.ts` reads both with the constant false, true and undefined; fails
  before the change (2 tests). Release `s17-benchmarks-gate.spec.ts` lists both among its 13
  held-back lines. A production build before the change had both (one file each), none after, and
  all 13 again with `VITE_ENABLE_BENCHMARKS=true`.

- **A year with no spending asks for the account you spend from, and "all seven circles" waits
  for the seventh** (`shared/guidance/nextStep.ts`). With the sorted step gone, a firm year with no
  spending had no step at all, and `nextStepOf` fell through to "You've reached all seven
  circles." while the person was placed at Clear picture. The sorted check, not known for want of
  spending, now has its own step: "Add the account you spend from", why "There's no spending on
  file yet, so Clear picture has nothing to sort. Import the statements of the account you pay
  from.", with Open Import; inside Clear picture's view it reads "There's no spending on file yet,
  so there's nothing to sort." The fall-through no longer returns the all-reached step: with a
  circle still to reach and no step from it out, the step is "See what <circle> still needs",
  which opens that circle's view (`#progress/<n>`), whose checks say which is not known. Only a
  placement with no current circle says all seven are reached.
- **Tests:** `guidanceNextStep.test.ts`: the year of income and transfers with no expense gets the
  new step, with no share in its words; a placement with Paying your way's income check not known
  and no words for it gets the circle step, not all-reached. Both fail before the change.
- **The card question is dropped** (maff's decision, 16 Nov 2026: the circles do not go into
  whether a balance is carried under some deal with the bank, for now). "Do you carry a balance on
  a credit card or overdraft?" is no longer asked anywhere: not as Your next step, not under Solid
  ground's debt check, not listed in Settings, About this space.
  - `debtsOf` (`shared/guidance/facts.ts`) reads no answer and no longer takes `answers`. An
    overdraft below zero counts as carried debt. A card below zero counts as carried unless
    `cardCarried` finds that what went into it over the last three full months covers what it owes
    (cleared each month: left out). A card too new for its entries to say, which used to be "not
    known" until the question was answered, now counts as carried; with no rate set it is debt at
    10% or more, so Solid ground's debt check is never left waiting on an answer.
  - Removed: `CARD_QUESTION`, `CARD_OPTIONS` and the `card` question id (`questions.ts`,
    `QuestionId`, `CircleQuestion`), `FactsAnswers.carriesCardBalance`, `GuidanceFacts.belowZero`
    (only the question read it), the next step's card question and its "too few entries" why
    (`nextStep.ts`), "The debt check waits on one answer." (`ledger.ts` `debtSentence`), the debt
    check from `waitsOnAnswer`, and the card chips in `NextStepCard.tsx`, `CircleView.tsx` and
    `CircleAnswers.tsx`.
  - Kept: `carriesCardBalance` is still accepted by the answers parser (`answers.ts` `readAnswers`,
    `checkAnswers`, `ANSWER_FIELDS`, its refusal message) and by `PUT /api/settings`
    (`shared/contract/scenarios/settings.ts`), so stored rows and older clients still validate. It
    is unread: `factsAnswersOf` no longer passes it on, and Settings does not list it, so a stored
    answer stays in the record untouched.
- **Tests:** guards that fail against the code before this change. `guidanceFacts.test.ts`: with a
  stored `carriesCardBalance` of false, true or null, `debtsOf` still counts the overdraft and the
  card (handed in directly, and through `readAnswers` and `factsAnswersOf` into `guidanceFacts`),
  and a card's debts are the same whatever the stored answer. `guidanceNextStep.test.ts`: a year on
  file with a card too new to judge and an overdraft gets "Travel card carries €300", whatever the
  stored record says, and a debt not known to be expensive gets no question. `guidanceCircleView.test.ts`,
  `progressCircles.test.tsx` and `settingsAboutThisSpace.test.tsx`: no card question in Solid
  ground's view, in Your next step or in Settings. `circles.spec.ts` (E2E) checks the card counted
  as debt with nothing asked; `guidanceGate.test.ts` and `s17-benchmarks-gate.spec.ts` anchor on
  the yearly-bills question instead.

### Prints

- **The seal is drawn once, for the browser and the Worker** (`shared/prints/seal.ts`,
  `shares.ts`, `describe.ts`). `drawSeal(slots, { palette, detail, engraveFrom })` returns an SVG
  string from twelve slots of whole-number shares (`spent` 0 to 100 of the heaviest month in the
  set, `kept` -100 to 100 of the month furthest from even; null for a month not on the seal).
  `checkSlots` throws a `RangeError` for anything else, so an amount wired in fails instead of being
  drawn. Three levels of detail: `print` (900 px and up, the saved image and the mail), `screen`
  (the shelf) and `thumb` (under 160 px). Colours sit in `style` attributes: `PAPER` is literal for
  images, `THEME` reads `var(--seal-*)`. No `<text>`, `<title>`, `<desc>` or `<foreignObject>`, and
  well-formed XML, so it rasterises through an `<img>` and a canvas. `sealShares` is the one place
  amounts become shares; `sealSummary` and `monthLine` give the seal's words from the same shares.
  `shared/fixtures/sealSample.ts` pins the SHA-256 of each detail for an invented year, checked by
  `frontend/src/core/__tests__/printsSeal.test.ts` and `worker/test/seal-drawing.test.ts`, so both
  runtimes draw the same text. Bump `SEAL_VERSION` when a change would draw a stored print
  differently.
- **Which months make a print** (`frontend/src/core/prints/shelf.ts`). `shelfOf` cuts each run of
  tracked months (the badges' set, `evaluation.trackedMonths`) into twelves from its first month:
  every whole twelve is a print, and the newest run's months after its last twelve are the plate.
  The first print is therefore the "A year" badge's window (`monthReaching(tracked, 12)`), checked
  over 400 generated records. `shelfView` sums each month with `flowsOf` and `baseAmount`, as the
  badges do, and hands on only `sealShares` output, with `live` (the newest run ends this month or
  last), `gap` (the month after a run that is not live, with its entry count) and `running` (this
  month, once tracked). Nothing is stored: a print is worked out from the snapshot each time.
- **Seal colours for both themes** (`orbit-dark.css`, `dawn-light.css`): `--seal-ink`,
  `--seal-band` (`--primary`), `--seal-rule`, `--seal-copper`, `--seal-hub` (`--card-bg`) for the
  plate drawn on the card, and `--seal-sheet-edge` for a finished print's paper (transparent in the
  dark theme; `#d8d1c2` in the light one, where cream on white is 1.12:1). On `--card-bg` ink,
  band and copper measure 11.61, 6.22 and 8.36:1 (dark) and 12.17, 4.63 and 3.86:1 (light); the
  light copper is `#c46a2c`, not `--accent-warm` (`#d97f2e`, 2.99:1 on white).
  `src/__tests__/sealContrast.test.ts` reads both theme files and holds each mark at 3:1 on the
  card, and PAPER's marks on its sheet; it fails with `--accent-warm` as the light copper.
- **A Prints section on Progress** (`features/PrintsShelf.tsx`, `PrintsShelf.module.css`), between
  Worth a look and What you have earned, under an `OrbitalDivider` "Prints" (meta "One for every
  twelve months in a row", test id `progress-divider-prints`). Its body carries `data-test-id` and
  `data-tour` `progress-prints` in every state: an empty plate (frame and hour marks) with how a
  month counts; the plate filling in ("6 of 12 months" and how many more finish it, or, when the
  newest run stopped, "up to {month}" and the month after it with its entries); then the newest
  print on paper, the next plate at 96 px beside its status, and from two prints on Every print,
  newest first, where a tap features that print. The seal is `role="img"` with `sealSummary` as
  its label. It reads the badges' snapshot through `shelfView`, so it fetches nothing and holds no
  amount; `printsShelf.test.tsx` scans the rendered page for any (class names aside, which CSS
  modules hash). Copy lives in `core/prints/copy.ts`. Above 640 px the seal is
  `clamp(260px, 28vw, 440px)` beside its words; at 640 and under one column, the seal up to
  340 px, and the prints in a strip that scrolls inside itself. The phone column's
  `minmax(0, 1fr)` and the grid items' `min-width: 0` each let the strip be narrower than its
  prints. With neither, it grows to about 2,800 px for 26, and the page, which clips sideways
  overflow, cuts off the prints past the screen's edge where nobody can scroll to them.
- **The seal engraves once it settles in view** (`core/settledInView.ts`, `PrintsShelf.tsx`). The
  figure waits until 70% of it has stayed on screen for 500 ms, or 3 s after any of it first shows,
  checked on scroll (capture phase), resize, a 30 ms kickoff and a 900 ms heartbeat as
  `OrbitalDivider` does, since IntersectionObserver and rAF stall in throttled tabs. Then the new
  petals draw clockwise (450 ms each, 55 ms apart, `pathLength="1"` dashes), the band's months fade
  in from 500 ms (300 ms each, 35 ms apart) and an empty plate's twelve hour marks come in turn.
  `data-engraving` on the figure goes `armed` (new parts held back), `engraving`, then is removed
  after `engraveMs`; it is set only while something waits to engrave, so a seal can never stay
  hidden. Petals already engraved in this page load are marked `data-drawn` by
  `drawSeal(..., { engraveFrom })` and stay still, so a plate that grows engraves only its new
  month; a reload engraves once more. Reduced motion never sets the attribute, and the CSS sits
  under `prefers-reduced-motion: no-preference`. The hour marks carry `class="seal-hours"` and
  their `--i` only when `engraveFrom` is given, so the pinned hashes do not move.
- **Tap a petal to read its month** (`PrintsShelf.tsx`, `sealSector` in `shared/prints/seal.ts`).
  Over the seal sits an `aria-hidden` SVG with one path per filled month (`data-test-id`
  `prints-wedge`, `data-slot`): its whole 30-degree sector from the hub's rim (r 62) to the
  border's outer rule (r 568), so the target is the sector, not the petal's thin lines. A tap or
  click picks the month until it is tapped again; a mouse pointing at a sector previews it
  (`pointerType === 'mouse'` only, so a finger's `pointerenter` does not). The readout under a
  hairline (`prints-readout`, `aria-live="polite"`) gives `monthLine` for that month, or "Tap a
  petal to see its month.", and the other months' petal and band groups get `data-dim` (45%
  opacity, a 160 ms fade unless motion is reduced). The drawing is an `innerHTML` string, so an
  effect marks its `[data-slot]` groups after each draw. "Month by month" (`prints-months`), a
  `<details>` with a 48 px summary styled as the benchmark cards' one, lists every filled month's
  line in clock order, so nothing needs a pointer. Featuring another print clears the reading;
  the empty plate has nothing to read. A second click on the petal being read lets go of the
  mouse's preview too, or with the pointer still on it the click seemed to do nothing.
- **Prints stay off Progress's first task** (`PrintsShelf.tsx`, `core/prints/thumbs.ts`,
  `whenNearScreen` in `core/settledInView.ts`, `scripts/prints-perf.mjs`). The shelf is worked
  out and drawn a task after Progress first renders (the section holds its place, `aria-busy`,
  until then). Every print in the strip is an `<img>` of a `data:` SVG in `PAPER`'s literal
  colours (`thumbSrc`, memoised by shares, 200 kept); the plate stays inline, as `THEME`'s CSS
  variables do not resolve inside an image. An image is drawn only once its slot is within a
  screen of the viewport (one shared watch for all slots: scroll in the capture phase, resize, a
  30 ms kickoff, a 900 ms heartbeat, stopped when none wait), then queued by `inTurn`, which runs
  at most `PER_TASK` (2) jobs a task. The strip is keyed by each print's first month, so a fresh
  snapshot keeps every button and image. Month names come from one `Intl.DateTimeFormat`, each
  month formatted once: `toLocaleDateString` built a formatter per call, about 30 ms of a
  6x-throttled first render. `scripts/prints-perf.mjs` measures the built app on the example
  profiles (26 prints) at 390x844, DPR 3, and judges no task over 50 ms at 4x from the Prints
  divider until all 26 images are in. On 2026-10-31 (load average about 7, five runs a rate, the
  log in the phase 4 scratch folder): none over 50 ms at 1x or 4x, and at 6x a median of none
  (4 in 25 runs' worth, worst 99 ms). Progress's own first task, before the shelf, was 69 ms at
  4x; with the shelf inside it, an earlier build measured about 120 ms against about 80 ms a task
  later. Run it by hand before a release, not in CI.
- **The A year toast points at the first print** (`core/achievementsStore.ts`,
  `core/progressRoute.ts`, `core/scrollAndHold.ts`, `core/prints/windows.ts`). "Badge unlocked: A
  year. Your first print is on Progress." with "See my print"; Two, Three, Five and Ten years say
  "A new print is on Progress.", as a run reaching 24, 36, 60 or 120 months completes a print
  that month. A first run that holds prints counts them: "{n} badges and your first print from
  your history so far." or "{n} badges and {m} prints ...", with "See my print(s)"; without one
  it is unchanged, as is every other badge's toast and its "See badges". The count is
  `shelfOf(trackedMonths)`, moved with the print windows into `core/prints/windows.ts` so the
  store loads neither the drawing nor the money (`shelf.ts` re-exports them). The action is
  `openPrints()`: `#progress/prints`, or, when the address already says so, a hashchange
  dispatched again, as an address set to itself fires none. `sectionFromHash` reads it;
  `circleFromHash` still answers null, so the list shows. Progress, on mount or that hashchange,
  scrolls the Prints divider to the top and holds it there while the page above fills in
  (`scrollAndHold`: checked every 100 ms, scrolled again when it moved, for 3 s from when it is
  found, given up after 10 s, ended at once by the person's wheel, touch, pointer or key). The
  release suite's `BADGE_TOAST` and s06's `SUMMARY` read both first-run wordings: the example
  profiles' first run now says "... and 26 prints ...". Badges earned in the same evaluation are
  announced with a print's badge last, since each toast on the channel replaces the one before:
  A year and A perfect year (twelve saving months in a row) often come the same month, and in
  evaluation order A perfect year hid the print's toast, as the E2E case found.
- **Progress's tour stops at the prints** (`core/spotlightStore.ts`): a fourth step, "Prints",
  on `[data-tour="progress-prints"]`, the section's body, which is rendered in every state (empty
  plate, plate, prints, and the place it holds while the shelf draws). `spotlightStore.test.ts`
  pins the four steps in order.
- **Share a print as an image** (`core/prints/share.ts`, `core/achievements/shareCard.ts`). On a
  finished print only, a 48 px "Share" (`prints-share`) draws the seal on paper at `print`
  detail, with `width` and `height` of 1200 added to the root so an `<img>` sizes it, and
  rasterises it through `toPng(svg, width, height)`, which now scales the drawing to the canvas.
  `shareOrSave` (split out of `shareBadge`, which uses it unchanged) hands the PNG to the share
  sheet where `navigator.canShare({ files })` says yes, and downloads it otherwise, as
  `token-circles-print-{first month}-to-{last month}.png`, titled "My first print" for print 1
  and "My print" after, with "Twelve months of my money, drawn as a seal by Token Circles." No
  text in the image. A download says "Print saved as a PNG."; a failure "Could not draw the print
  as an image."; a share sheet closed without sharing (`AbortError`) says nothing, unlike the
  badges' Share, which still calls a closed sheet a failure.
- **Prints in the browser, in both storage modes** (`frontend/tests/prints.spec.ts`,
  `prints-layout.spec.ts`, `prints-fixture.ts`). `prints.spec.ts` has ten cases, local-first on the
  example profiles or a new space, and signed in on a new profile of the fixture account:
  - the example profiles' newest print, every earlier one and the next plate (`@smoke`);
  - a year of entries whose twelfth month brings the "A year" toast, with "See my print" going
    to the first print (`@smoke`);
  - an empty plate;
  - a plate at 6 of 12 with the missing month named;
  - a tapped petal read out as the month list says it, then let go by a second tap;
  - an earlier print taking the newest one's place;
  - no amount on the page with five-digit entries;
  - `#progress/prints` through a reload;
  - deleting a month's entries takes the print away while "A year" stays earned;
  - Share downloading a 1200 by 1200 PNG where the share sheet takes no files.

  `prints-layout.spec.ts` checks the drawing in seven cases:
  - one column at 390 and the seal beside its words at 1280, in both themes;
  - nothing past the screen's edge at 320, 360 and 390 with 26 prints. The app clips sideways
    overflow, so the case measures every part's right edge rather than the page's width;
  - text at 12 px and controls at 48 px, with the month list open;
  - a print focused from the keyboard at 390 with its whole ring inside the strip: the first
    print, the pressed one, the first in view after a scroll, and the last;
  - ink, band and copper at 3:1 on the card, measured in the page;
  - reduced motion showing a finished print;
  - an engraving that waits out of view past the 3 s fallback, then finishes.

  Each layout case failed with what it guards broken: the strip's desktop grid, a light copper of
  `#f0c8a8`, motion not reduced, the fallback starting out of view, the 640 px breakpoint, a 32 px
  Share, an 11 px month list, the strip without both of its narrowing rules, and the strip without
  its room for the ring on any one side, without its scroll padding, or with the pressed print's
  ring drawn inside it.

- **The seal's words when months tie or spend nothing** (`shared/prints/describe.ts`). Months
  with equal spending shares share a rank, and shares are whole percents of the heaviest month,
  so 1,000 and 1,004 both read 100. A seal whose months all shared one share named the same
  months as both the most and the least, and a flat year listed all twelve twice. With one share
  across the seal, the label now says "Every month spent about the same." and a tapped month
  "spent about the same as the other 2 months". When that share is 0, which happens only when the
  heaviest month spent nothing, they say "None of these months spent anything." and "spent
  nothing". When only some months tie, the words are unchanged. `printsSeal.test.ts` fails
  without the change.
- **A profile switch drops a picked print** (`PrintsShelf.tsx`). Every example profile has prints
  from the same months. So a print picked on one profile (Print 21, from January 2020) stayed
  featured and pressed after a switch to another, which had a print from January 2020 too. The
  pick now clears when the snapshot's `profileId` changes, and coming back shows the newest print.
  What was engraved is kept by profile and first month (`{profileId}:{from}`, or
  `{profileId}:empty`), so another profile's seal of the same months engraves as its own. A month
  being read already cleared on every new snapshot. `printsShelf.test.tsx` fails with either
  change taken out.
- **Back from a circle reaches its row from `#progress/prints` too** (`features/Progress.tsx`,
  `core/progressRoute.ts`). A circle opened from the page at `#progress/prints` went Back to that
  address, and the page took it as a request for the prints: it scrolled the Prints divider to the
  top and left focus on the page's body. From `#progress`, the same steps focused the circle's
  row. Coming back from a circle's view now focuses its row and stops any hold on the prints. A
  hashchange from a circle's view to `#progress/prints` is either Back or See my print, and only
  `openPrints` knows which: it sets a marker the page reads once (`printsAsked`), and mounting
  clears one the page was not there to hear. `progressCircles.test.tsx` fails with the row put
  after the prints, without the marker, or without the clear on mount.
- **A focused print's ring shows whole on a phone** (`PrintsShelf.module.css`). At 640 px and
  under, the strip scrolls sideways, and a box that scrolls clips what its children draw outside
  it: the focus ring, 2 px wide and 3 px out, lost its top on every print and its left on the
  first. The strip now keeps 5 px clear on every side (`padding: 5px 5px 6px`, given back by
  `margin: 5px -5px 0`, so the prints line up as before) and has `scroll-padding-inline: 5px`. A
  snap therefore stops a print 5 px in from the edge rather than flush with it, which, without the
  scroll padding, it did even before any scroll. The pressed print's ring, which phones drew inside
  the print, is outside again as on a desktop. Inside, it sat on the cream paper at 2.41:1 in the
  dark theme, and a focused pressed print's ring at 1.84:1. Outside, on the card, they measure
  6.22 and 8.15:1 (4.63 and 6.09:1 in the light theme). `prints-layout.spec.ts` fails with any of
  those changes taken out.
- **A month's rank counts every month that spent more** (`shared/prints/describe.ts`). Months with
  equal shares shared a rank, and the months below them counted only the distinct shares above.
  On the example profile's Print 26, nine months spent more than December 2025, which read "spent
  the eighth most of these 12 months". A month now ranks 1 plus the number of months with a
  strictly larger share (competition ranking: 100, 90, 90, 80 rank 1, 2, 2, 4), so December
  reads "the tenth most". Every month on the smallest share still reads "the least", and the
  label names them all; one share across the seal still reads "Every month spent about the
  same.". `printsSeal.test.ts` "counts every month that spent more" fails without the change, and
  with `>=` for `>` or "least" taken as the last rank.
- **Tab brings a cut-off print wholly into the strip** (`PrintsShelf.tsx`). At 640 px and under,
  Chromium scrolls a focused element into view only when none of it shows. At 390, Tab from the
  third print to the fourth, of which 17 of 96 px showed, left the strip at `scrollLeft` 0. The
  strip now calls `scrollIntoView({ block: 'nearest', inline: 'nearest' })` on a print that takes
  focus from the keyboard (`:focus-visible`), which honours the strip's 5 px scroll padding, so
  the ring shows too. The scroll is instant, as the browser's own focus scroll is, so reduced
  motion needs nothing more. A print tapped or clicked is left where it was aimed: without that
  guard the print slid out from under the pointer between press and release, and the click
  missed it. `prints-layout.spec.ts` "Tab to a print the strip cuts off" fails without the
  scroll, and with the guard taken out.
- **The Prints heading lands clear of the menu button** (`components/Layout.module.css`). Up to
  768 px the menu button is fixed at the top left (x and y 12 to 48). Every "See my print" lands at
  `#progress/prints`, where `scrollAndHold` scrolls the Prints divider to the top with
  `scrollIntoView({ block: 'start' })`. The divider's 18 px scroll margin put it at y 18 and the
  word "Prints" at x 29 to 79, y 23 to 44, half under the button. `.main`'s 56 px top padding
  clears the button only at the top of the page, and every divider and anything else scrolled
  into view on a phone shared the problem: Tags' rules section, fragments, focus. The root now
  has `scroll-padding-top: calc(env(safe-area-inset-top, 0px) + 48px)` while the button shows,
  and a divider's own margin adds to it, so the heading lands 18 px under the button. The
  breakpoint is the button's, 768 px, not 640: at 700 the heading sat under it too.
  `prints-layout.spec.ts` "the Prints heading sits clear of the menu button", at 390 and 700,
  fails without the rule, and at 700 with it at 640 px. Main shipped the same rule in 5.17.5 as
  #676, for Tags' rules; the merge of 5.17.5 keeps main's copy, which has the same value.
- **The tour's Prints step points at the seal** (`PrintsShelf.tsx`). Its `data-tour` anchor was
  the whole shelf, which at 390 by 844 with 26 prints is 1016 px tall, and 1550 px with Month by
  month open. A spotlight taller than the screen put the tip over the shelf's words, and
  Spotlight's scroll-into-view pulled back every scroll, as the target could never sit 80 px
  clear of both edges. The anchor is now the seal's figure (`prints-figure`), which the empty
  plate, a plate filling in and a print all draw. The spotlight is 350 by 350 px at 390, and 372
  by 372 at 1280. Before the badges' snapshot arrives the shelf holds its place without a seal,
  and the step waits for it as it waits for a lazy page (`waitForTarget`, 6 s).
  `printsShelf.test.tsx` "points the tour at the seal" fails with the anchor back on the shelf,
  for the empty plate, a plate, the first print and 26 prints. The tour walk passes at 1280 and
  at 390.

### Articles

- **The articles the app links to, in one list** (`shared/articles.ts`). `ARTICLES` maps an
  `ArticleId` (`bank-year`, `one-month`, `first-cushion`) to the title and path of an article on
  about.tokencircles.com, and `articleUrl(id)` gives its address. `ABOUT_SITE` is that origin, and
  `LegalLinks.tsx`'s `MARKETING_SITE` now reads it. The articles live in disjoint-colliders,
  `packages/tokencircles/src/pages/articles/<name>.md`, whose tests pin the three file names as
  `articleLinks.test.ts` pins the paths here: a rename has to land on both sides.
- **A surface names its article by id**, in an optional field that is absent everywhere else:
  `OrientationStep.article` (import-year `bank-year`, heavy-month `one-month`, cushion
  `first-cushion`), `NextStep.article` (year-on-file `bank-year`, first-cushion `first-cushion`,
  and Getting started's article while the step is Getting started's), `NumberRow.article` (circle
  1's Months on file, `one-month`), `CheckRow.article` (circle 3's A month of essentials,
  `first-cushion`, left out while the step on the same view is the first cushion, so the view
  links the article once) and `AdviceCard.article` (a month in the red, `one-month`).
- **`ArticleLink`** (`components/guidance/ArticleLink.tsx`) draws one: the article's title after a
  page icon, opening in a new tab with `rel="noopener noreferrer"`, "(article, opens in a new tab)"
  for screen readers, and a target at least 44 px tall whose negative margins keep the spacing
  around it. Getting started and Your next step put it under the step's reason, the circle view
  under the check's line or the number's link, and Worth a look under the card's why line.
- **The day-2 mail has a second button**, Steps for your bank, to `articleUrl('bank-year')`, as
  the quieter of the two. At 640 px the two share a row in the 600 px card; at 375 px they stack.
- **Tests:** `core/__tests__/articleLinks.test.ts` (the list, and every id each surface gives),
  `components/guidance/__tests__/articleLinks.test.tsx` (where each surface puts the link),
  `progressCircles.test.tsx` (the circle view), `advice.test.ts` and `week-one-mails.test.ts`
  (the second button, read from the mail the cron sends). Each fails without the change.

### Measuring the first week

- **`pnpm -C worker run first-week-counts -- --env <dev|prod|local>`** prints the first-week
  counts of the accounts that signed up in a window (`--from`/`--to`, UTC days, both included;
  default the last 28 days): sign-ups (with a password, with Google), confirmed the address within
  a day, imported within a day and within a week, each next step taken within a week, and how many
  are still inside their first day or week. Counts and shares of sign-ups only, never an address,
  a name or an id. Prints pressed reads "not recorded": nothing stores a print, and this adds no
  table or column. Only cloud accounts are counted, and the output says so.
- **Read from tables the Worker already has** (`worker/scripts/first-week.ts`, whose header holds
  the step-to-table map). Day 0 is `users.created_at`; within a day is 0 to 86,400 s after it and
  within a week 0 to 604,800 s, both ends included, compared with `unixepoch()`. Confirmed reads
  the Welcome claim, `reminder_dedup (user_id, 'welcome').sent_at`, the day 0 the week-one mails
  count from, for the accounts made after migration 0033 ran (below). Imports read
  `import_logs.created_at`; the steps read `bills`, `budgets` and `budgets_zero_based`,
  `savings_goals` and `accounts` (`created_at`, an account an import made left out by its name in
  the log's `created_accounts`), and `transactions.updated_at` for an entry with a category edited
  after it was entered. A month in the red, the loan comparison and the questions leave no dated
  row and read "not recorded".
- **One SELECT through wrangler, read-only by construction** (`worker/scripts/first-week-counts.ts`).
  dev and prod run `wrangler d1 execute <db> --remote --env <env> --json --command`; local runs
  `--local`, with `--persist-to` for a D1 apart from the dev server's. Before wrangler is called,
  `readOnlyRefusal` refuses anything that is not one SELECT or WITH statement: a write keyword
  anywhere, a comment, a second statement, or any other first word.
- **Tests:** `worker/test/first-week-counts.test.ts` seeds accounts in 2001 and asserts every
  count, with sign-ups on the window's first and last second and one second either side, events at
  exactly 24 h and 7 days and one second past each, a row dated before the sign-up, a second
  profile, and import-made accounts; the guard against an UPDATE, DELETE, INSERT, DROP, two
  statements, comments hiding a write, a CTE that deletes, a PRAGMA and an ATTACH; and the command's
  arguments and wrangler calls with a stub runner. Each fails without the change.

- **Confirmed within a day counts only the accounts made after migration 0033 ran**
  (`worker/scripts/first-week.ts`). 0033 wrote a Welcome claim for every account that existed,
  dated when it ran, so for a window that starts before 0033 an account made up to a day before it
  read as confirmed within a day and an older one as not confirmed, whatever either did. The query
  reads the moment from `d1_migrations.applied_at` for `0033_welcome_once.sql`, the row
  `wrangler d1 migrations apply` writes in the same request as the migration (the test pool's
  `applyD1Migrations` writes the same table), still in the one SELECT `readOnlyRefusal` lets
  through. The table prints a new line, `after migration 0033 ran`, under the sign-ups; Confirmed's
  share is of those accounts, and the notes under the table say so. A database with no row for
  0033 counts no account as confirmed. An account made between 0033 and the deploy whose code
  writes the claim has one only if it confirmed after the deploy, as the deploy notes say.
- **Tests:** `worker/test/first-week-counts.test.ts` sets 0033's `applied_at` for the suite and
  restores it after: in a window 0033 ran inside, an account made an hour before it and one nine
  days before, each with the claim 0033 dated, count as neither confirmed nor counted, while one
  made after it and confirmed an hour later counts (1 of 2, 50%); with no row for 0033, nothing
  counts. Fails before the change (5 tests).

### The top of the Import page

- **An import leaves one card at the top of the page, and the flow's messages are on their
  step.** maff, 19 Nov: after a Google Sheets import with twelve accounts, the offers above the
  import tabs pushed the form out of view, and a sheet's error was in red above them. Frontend
  only.
  - **The card** (`features/import/ImportAfter.tsx`, `import-after`, styles in
    `ImportNotices.module.css` beside the setup strip): the result line as its heading
    (`import-result`), a Dismiss button, then one row each for Balances today
    (`import-after-balances`) and the subscription scan (`import-scan-offer`, `import-scan-open`).
    The balances row says how many accounts changed; its list (`ImportBalances` with the new
    `plain` prop: no card of its own, the heading for assistive tech only) opens by itself up to
    `BALANCES_OPEN_UP_TO` (2) accounts, the case of a bank statement, and otherwise behind Show
    balances (`import-after-balances-toggle`, `aria-expanded`, `aria-controls`). The scan row's
    copy has no dash: "Find the subscriptions and other regular payments in what you've
    imported." `Import.tsx` keeps the last import in `after` (set in `onImported`, replaced by the
    next import that lands, cleared by Dismiss, a delete of its import and a profile change); the
    scan row is left out while setup waits.
  - **The result line comes with the import.** `ImportSummary` carries `text`, and `handleImport`
    no longer puts it in `resultMessage`: in that banner it sat on the next step's form for the
    rest of its six seconds. "No new transactions" is now "No new transactions. All 3 rows were
    imported before, so they were skipped." (one row: "Its one row was imported before, so it was
    skipped.").
  - **Messages on their step** (`features/import/StepMessage.tsx`): `flow.error()`
    (`import-error`, `role="alert"`), or else the flow's short notice (`import-notice`,
    `role="status"`; only "Preview recalculated from your rules." is left). One is drawn per
    step: each upload tab under its own form (the Bank Imports tab under Process & continue), Map
    columns under the workbook's sheets, the preview under its buttons (not in Connected
    sources' preview modal) and the bank summary under its actions. The page-wide banners are
    gone. `flow.chooseImportTab(tab)`, which the tab bar now calls, clears the error when the tab
    changes, so a bank file's error does not follow onto the Google Sheets form.
  - **The Google Sheets tab puts its form first.** The Expected columns table (about 690 px)
    moved under the link, its help line and Continue to mapping.
  - **Measured** at 1440x900 after a sheet import into twelve accounts: the tabs from 775 px to
    305 px down the page, the link field from 1,467 to 381; at 390x844, 1,159 to 450 and 1,890
    to 547.
  - **Tests:** `features/__tests__/importPageTop.test.tsx` (the page in local-first): the card's
    rows, the list shut for three accounts and opened by its toggle, the methods straight after
    the card once the flow starts over, Dismiss; "No new transactions" on a second import with
    no rows to do; a Bank Imports error under Process & continue, gone on another tab; an empty
    sheet's error under the sheets on Map columns. All four fail on the old page. Guards: without
    the clear in `chooseImportTab` the error stays on the Sheets tab; with the threshold at 12
    the list is open; with the message over the tab bar it is not under the button.
    `tests/import-page-top.spec.ts` (`@smoke`, 1440x900 and 390x844): after the twelve-account
    import the tabs start and the link field ends inside the viewport, and a link that is not a
    sheet's marks the field with no `import-error`. It fails on the old page, and with the list
    open (the link field's bottom at 971 px of 900; the tabs at 1,297 px of 844 on a phone).
- **After a Google Sheets import, the card offers to keep the sheet in Connected sources.** maff,
  19 Nov: after importing from a sheet, its Sync should be a click away, or offered when the link
  was never saved. `Import.tsx` reads the sheet as the import ends (`sheetToKeep`: the link, its
  tab's name, the columns as matched, by header name with `mappingToHeaderNames`, and the
  category types), before the flow starts over; any other tab gives `null`. The card's last row
  (`import-after-sheet`, `SheetRow` in `ImportAfter.tsx`) reads the saved sources first and shows
  nothing until then: a source for the same spreadsheet and tab (`sourceForSheet` in
  `features/import/keepSheet.ts`, a link with no gid being tab 0) is named, in Connected sources
  below (`import-after-saved`); otherwise a form on the kit (`createKeepSheetForm`, the name
  checked with `checkImportSourceCreate`, refusals under the field or in its notice) saves it with
  Save sheet (`import-after-save-sheet`). The body is Add a sheet's (`keepSheetBody`: the name, or
  the tab's, or "Google Sheet"; `schedule: 'manual'`) plus the import's `mapping` and
  `category_types`, and `last_synced_at` now, since its rows just came in. The write bumps
  `import-sources`, so Connected sources lists it with Auto sync. No API change: both runtimes
  took these fields on create already. The name and Save sheet share a line at every width
  (`.keepRow`; the input is 16 px on a phone). With this row, after the twelve-account import the
  tabs start at 374 px and the link field at 450 at 1440x900, and at 585 and 682 at 390x844.
  - **Tests:** `importPageTop.test.tsx`: Save sheet with a name stores one `google_sheet` source
    with the link, `manual`, the four columns by name and a `last_synced_at`, and Connected
    sources shows its Auto sync; a sheet saved before is named with no form and no second row,
    and one saved with no name reads as "Google Sheet" rather than offering a second copy; a
    file import has no sheet row; `sourceForSheet` matches the same tab, a link with no gid as
    tab 0, and not another tab or spreadsheet. Without `sheetToKeep` the first two fail; with a
    raw gid compare the saved-before case and the matcher fail; reading the label alone fails
    the no-name case. `import-page-top.spec.ts` saves the sheet from the card in the browser and
    finds its Auto sync.
- **A saved sheet's new categories are typed as a fresh import types them, by hand and
  overnight.** Review of the branch, 19 Nov: the sheet saved from the card keeps the import's
  `category_types`, and `applySavedMapping` restored them alone, so a category added to the sheet
  later had no type and its row fell to the amount's sign (an unsigned 12.00 in Pharmacy came in
  as income). Round 4 found the daily cron doing the same: it passed the saved types to
  `executeImport`, where a category they do not name takes the amount's sign
  (`worker/src/routes/imports.ts`, `typeOfRow`), so with Save sheet and then Auto sync the same
  row came in as an expense by hand and as income overnight. One rule now, `syncTypes` in
  `shared/importCategoryTypes.ts`, with `classifyCategory` moved from
  `frontend/src/core/categoryClassifier.ts` to `shared/categoryClassifier.ts`: the saved types
  win for the values they name, and every other value is typed as a fresh import types it, the
  keyword guess with the account-by-construction values as accounts (`freshImportTypes`, which
  Map columns takes too). Connected sources' Sync takes it on both runtimes and the cron
  (`worker/src/import-sync.ts`) for every sheet saved with types; Add a sheet now saves the fresh
  import's types, as the card saves the import's. A sheet saved by an earlier release has no
  saved types, as no screen wrote them before, and there each sync keeps its released rule: Sync
  guesses by keyword, the cron takes each amount's sign. Bringing those together retypes rows of
  sheets people already sync (a signed sheet's refunds and pay corrections, an unsigned sheet's
  every row overnight), so that is maff's decision.
  - **Tests:** `worker/test/sheet-sync-types.test.ts` syncs one sheet by hand (fetch, `syncTypes`,
    `executeImport`, as Sync sends it) and by the cron, and every row gets the same type and
    account, unsigned and signed, from categories the saved types name and ones they do not, a
    new Means of Payment value included. Before the change the cron made the unsigned Pharmacy
    row income. Its second case pins the split for a sheet saved with no types: unsigned, the
    cron makes every row income; signed, a +15.00 in Returns is income overnight and an expense
    by hand, and a -50.00 in Salary an expense overnight and income by hand. Treating those like
    typed sheets fails it. `sheetForms.test.tsx`: Add a sheet saves `Groceries: expense`,
    `Salary: income` and `Example Card: account` (null before).
    `savedSourceCategoryTypes.test.ts` and `features/__tests__/syncSavedSheet.test.tsx` as before.
- **A sheet's tab is the link's, and no runtime makes up its name.** Review of 19 Nov:
  - **No "Sheet1".** Both runtimes answered `POST /api/import/googlesheet` with
    `selectedSheet`/`sheetNames` of the tab name sent, else "Sheet1", though the tab they read is
    the link's gid (or the first tab) and the CSV does not carry its name. A sheet saved from the
    card or with Add a sheet then kept "Sheet1" as its tab and as its name, Recent Imports logged
    "Google Sheet (Sheet1)", and local-first sent the name back to Google as `&sheet=` on its
    Visualization API try, which reads that name instead of the gid. Now both answer
    `sheetNames: []` and `selectedSheet: ''` (`fetchGoogleSheetRows` in
    `worker/src/routes/imports.ts`, which no longer takes a tab name, and `importGoogleSheet` in
    `core/storage/handlers/importFlow.ts`, whose `gviz` URL carries the gid alone). The page goes
    on to Map columns on the headers alone (`fetchGoogleSheet` waited on a tab name, the made-up
    one). A source saved with no tab name stores none and is named "Google Sheet"
    (`keepSheetBody`, `sheetSourceForm.ts`). Sources saved earlier keep their `sheetName`; the
    Worker never read it for the fetch, and local-first no longer sends it.
  - **A published link is its own sheet.** `parseSheetUrl` (`core/importSources.ts`) read a
    published link (`/d/e/2PACX…`) as id `e`, so `sourceForSheet` took any two published sheets
    for one. It reads the id after the `e` now. Fetching a published link is unchanged: both
    runtimes read it as id `e` and fail to fetch it, as before.
  - **A published link is refused at its field, and no line asks for one.** Round 4 of the review:
    the Import page's help said "or publish it" and Add a sheet's "(or File → Share → Publish)",
    though neither runtime can fetch the link Publish to web gives. `readSheetUrl`
    (`shared/importSourceSchema.ts`) now refuses a `/d/e/` link in words of its own,
    `IMPORT_SOURCE_MESSAGES.published`: "A "Publish to web" link can't be read. In Google Sheets,
    choose Share, set General access to "Anyone with the link", and paste that link instead." So
    the Import page's link, Add a sheet's, and `POST /api/import/googlesheet` and
    `/api/import-sources` on both runtimes mark it at the link before anything is fetched. Both
    lines ask for a sheet shared by its link, and Add a sheet's placeholder lost "(shared or
    published)". Fetching is unchanged. A source saved with a published link before (only the API
    could: Add a sheet reads the sheet first) keeps it, as does a backup restore, which checks no
    link: its Sync says these words at its row where it said the read failed, and the daily sync
    skips it as it did.
  - **Tests:** `importSourceSchema.test.ts` (three published links refused by the link rule, the
    fetch's check and a new source's; an id that starts with `e` still read), the contract
    scenarios "a shared Google Sheet is read for the mapping step" and "a connected source that
    cannot be stored is refused at its field, and nothing is saved" on both runtimes,
    `sheetForms.test.tsx` (each form marks one at the link and asks Google for nothing; neither
    line nor the placeholder says publish) and `connectedSources.autoSyncError.test.tsx` (a saved
    one's Sync). With the rule taken out, the Worker answered 501 and local-first 422, each after
    asking Google, both saved a source with one (201), the forms asked Google and marked "Could
    not access the Google Sheet from the browser.", and a saved one's Sync asked the runtime to
    read it. `destructive-data-integrity.test.ts` saved a source with a published link; it uses
    a shared one now.
  - **A link with no gid is tab 0.** `sourceForSheet` takes a link with no gid and one with
    `gid=0` as the same tab: Google opens a link without a gid on the first tab, and both runtimes
    read the first tab for it, which is gid 0 unless that tab was deleted or moved. No runtime
    can read a tab's gid from the sheet, so the two stay equal.
  - **Tests:** `keepSheetEdges.test.ts` (two published sheets told apart; no gid is gid 0 and not
    gid 7; no tab name kept or made up), `core/storage/__tests__/googleSheetTab.test.ts` (local-first
    sends no `sheet=` to Google, even for "Sheet1", and answers no tab name), and the contract
    scenario "a shared Google Sheet is read for the mapping step" on both runtimes (no tab name,
    with or without one sent). Before the change all of them failed but "no gid is gid 0".
    `sheetForms.test.tsx` expected the made-up name ("Sheet1" stored as tab and label) and now
    expects none and "Google Sheet".
- **The card after an import is about the last import, or it goes.** Review of 19 Nov:
  - **A Sync's result takes it.** Connected sources drives its own flow, so after a Sync or a
    Fetch & preview import the card still said "Imported 2 transactions" while the toast said
    "1 imported · 2 skipped". `ConnectedSources` now takes `beforeImport` and `onImported` from
    the page, which runs both flows' imports through one `landed()` in `Import.tsx`: an import
    that lands takes the card, with the balances it changed. A Sync's card has no sheet row (the
    sheet is saved). The toast stays, as the Sync button can be a screen below the card.
  - **A failed import leaves it as it was** (round 4). `beforeImport` took the card down as any
    import started, so a failed one, a Sync of another sheet say, left no card, and an unsaved
    Save sheet offer went with it. `beforeAnImport` now only reads the balances; `landed()`
    replaces the card and clears the balances list it showed. Test: `importPageTop.test.tsx`
    "stays as it was when a Sync fails": the same card element, its text and the name typed into
    the offer after the failed Sync; then a Sync that lands takes it, and one with nothing new
    shows no balances from the import before. With the card taken down at the start again, it
    fails at the failed Sync; without the balances cleared in `landed()`, at the nothing-new
    Sync.
  - **Deleting its import in Recent Imports clears it.** `ImportSummary` and the card carry the
    import's `importId`, which the history entry holds as `import_id` (`ImportLogEntry` now names
    it); a delete of that entry drops the card, and a delete of another entry leaves it.
  - **A quick-add keeps it.** The floating add button's save bumps `profileVersion`, which
    cleared the card and an unsaved Save sheet offer with it. The card now goes only when the
    current profile changes; on a bump with the same profile its balances are read again, as the
    entry may have moved one (the balances list remounts on the new array, so it reads them).
  - **"Imported 1 transaction"**, where the result line said "1 transactions".
  - **Tests** (`features/__tests__/syncSavedSheet.test.tsx`): a Sync's result in the card, the
    card gone after its import is deleted, the card and its offer through a quick-add, and the
    balances read again after one. The first three fail on the old page; with the balances not
    read again, the last fails. `importFollowsWrites.test.tsx` counts the card's two reads of
    the accounts after a Sync. Round 4 of the review: "stays when a different import is deleted
    in Recent Imports" imports the ledger without its coffee, then a day later with it, and
    deletes the first; the card about the second stays. With the entry's `import_id` no longer
    compared, it fails at the card.
- **The Save sheet offer says what Sync does.** Review of 19 Nov: Sync sends every row of the
  sheet and the import skips the ones in already, so rows this import left out come in with the
  first Sync. The card's sheet row now reads "Sync brings in every row of the sheet that isn't in
  Token Circles yet.", saved or not, and when this import left rows out, "That includes the N rows
  this import left out." `ImportSummary.leftOut` counts them in `handleImport`. What Sync does is
  unchanged. Tests: the two offer cases in `syncSavedSheet.test.tsx` (both fail on the old copy);
  `importPageTop.test.tsx` and `import-page-top.spec.ts` read the new line.
  - **Round 4: the count is the one Sync's dedupe gives.** It was rows not sent less those here
    already by the dry run, the invalid ones and every copy of another row, on the reasoning that
    Sync skips a copy again. It does not: both runtimes skip a row only for a transaction there
    before the import, one for one, so a copy Import only new left out is new to the first Sync.
    Two identical "Example coffee" rows: the card said nothing was left out, and the first Sync
    booked the second coffee. `leftOut` is now the import's own dry run over every row of the
    sheet once the import is in (`rowsASyncBringsIn`, its `imported`): the rows a Sync would
    bring in, by the same dedupe on either runtime. Only a sheet import that did not send every
    row asks; when the dry run fails, the card says only what Sync does. Test:
    `syncSavedSheet.test.tsx` "counts a copy Import only new left out": the card says one row,
    and the first Sync of the saved sheet imports exactly one, the second coffee. With the old
    count it fails at the card.
- **A failed Sync or Fetch & preview is said at its source's row, and a failed import in the
  preview modal in the modal.** Review of 19 Nov, the rest of the ask to say each message where
  it belongs. `ConnectedSources.tsx` toasted both failures, gone in six seconds from the corner
  of the screen; now the row says it in a `role="alert"` line under its controls
  (`source-error`, `.rowError`; the row wraps at every width so the line takes its own), until
  the next Sync or Fetch & preview of any source. `ImportPreviewModal.tsx` showed nothing when its
  import failed (its step's message is not drawn embedded); the flow's error now sits in the
  footer, a line of its own above the buttons (`import-preview-error`). The success toast stays.
  Tests: `connectedSources.autoSyncError.test.tsx` (the import's error at the row with no toast;
  an unread sheet at the row, cleared by the next try; the modal's error above Import selected).
  All three fail on the old code.

### Loans: a chart under the card, and a card menu

- **The chart under a card** (`frontend/src/features/loans/LoanChartPanel.tsx`,
  `LoanPayoffChart.tsx`, `loanTimeline.ts`). A card's name is a stretched button
  (`loans-item-name`, `aria-expanded`, `aria-controls`) that opens a full-row panel straight after
  its `<article>`: `.chart-panel` spans `grid-column: 1 / -1`, and `.cards` has
  `grid-auto-flow: row dense`, so the cards beside the opened one fill its row back in above the
  panel instead of wrapping below it. One chart at a time: `openId` lives in `Loans.tsx`, so Back
  from a loan's page finds it still open. It goes with its loan: a list read without the loan
  clears it, and so does a profile switch (`state.currentProfile?.id`), so switching away and back
  from another page does not find it open again. A second click, the panel's Close or Escape
  closes it. Escape counts only while the Loans page is shown (`usePageActive('loans')`: pages
  stay in the document as `display: none`), from the cards, the chart or with focus nowhere; not
  from elsewhere on the page, not for a key another listener handled (`defaultPrevented`), and not
  while an `aria-modal` dialog or a `role="menu"` with a box is open. A box, because Transactions'
  entry form and the subscription scan stay in the DOM saying `aria-modal` while shut, and a hidden
  page's dialogs do too: with every page visited, four sit in the document on Loans, none shown.
  `getClientRects()` replaces `checkVisibility`. Closing gives focus back to the card's button and
  scrolls it into view (`block: 'nearest'`), as Escape from another card left it out of sight.
  When a chart higher up closes as another opens, `toggle` scrolls by the distance the clicked
  card moved, so it stays under the pointer.
- **Focus order stays card A, A's chart, then B and C**, though B and C sit above the chart in A's
  row: the chart belongs to A and follows its card in the document. Deliberate.
- **What it draws.** `loanTimeline(loan, today)` splits the shared engine's rows (`amortizeLoan`,
  no fork) where the card does: a payment due on or before today counts as made. `today` is the
  day the list was read (`listToday` in `Loans.tsx`), as the card's figures are, so a list read
  after midnight on a payment day moves both. It gives made, owed, repaid (the principal: amount
  borrowed less owed, what the card's "% repaid" measures), months left, the payoff month, extras
  made or planned, paid off, never repaid and dated. The SVG is drawn at its measured width
  (ResizeObserver), so its text stays 12 px: the past as a solid line in the ring gradient over a
  filled area, the future dotted, today a dashed warm line with a Today pill and a dot on the line
  at what is owed, the years along the axis (this year always named and banded, the rest thinned
  to fit), extra payments as filled (made) or hollow (planned) dots with a `+€X` label while there
  are at most six and they fit, and the payoff month at the end, or "Never repaid at this rate"
  where the engine stops. A label goes right of its mark, or left where the right runs off the
  chart or into another label, raised 3 px clear of the line where it runs highest over the label,
  and never over the Today pill or today's dot and its glow. Where neither side above has room, it
  goes under the line: under the mark, then under and to its left,
  3 px under the line where the line runs lowest over the label, so the line never crosses it, and
  under today's glow only as a last resort. It is left off only when none of those fits. On the
  demo's Investment Property Loan, 5,000 paid extra at payment 20 had no label at 820, 600 or
  390 px: the Today pill above it, the plot's edge to its left. It now sits under its mark at 820
  and 600 px, and at 390 px, with today's glow 13 px from the mark, under that glow. A loan
  whose first payment falls in a later year has no Today: its axis starts in that year. The
  sentence above it (`timelineSentence`) and a four-figure readout (Repaid so far, Still owed,
  Months left, Last payment) carry the numbers. Each figure's key is its own mark on the line: the
  solid stretch for Repaid so far (its fall from the amount borrowed to today is that figure), the
  dotted stretch for Still owed, the end mark for Last payment; Months left has none. A loan with
  no schedule (no amount, or no term) shows its sentence only. The SVG is one `role="img"` named
  by its `<title>` and described by its `<desc>` (`timelineDescription`). Motion: the box fades in
  and drops 8 px in 280 ms, the line draws left to right (`clip-path`, 900 ms) and today fades in
  after it; with reduced motion, a 120 ms fade only. It plays once per open: once
  `getAnimations({ subtree: true })` have settled the panel gets `data-played` and
  `animation: none`, as `display: none` on the hidden page started them over on every return.
- **Its box answers for its own width** (`.chart-box`: `container-type: inline-size`, one
  `minmax(0, 1fr)` column). The readout goes four to a row from 600 px of box, two below that,
  two equal halves below 340 px and one to a row below 286 px (`@container`), and a figure never
  breaks inside ("A figure in the loan chart's readout never breaks inside", below). Four need 525
  px with €1,182,363.57 owed and 508 px
  with €195,000.53, measured at 1440 px.
  The viewport query it replaces left the box overflowing between 769 and 925 px and between 561
  and 637 px: at 820 px, with the sidebar shown, the box had 426 px and the readout needed 532,
  Close was cut to nothing and the SVG was drawn to the overflow. The sentence on top runs the
  box's width (`max-width: 70ch` left "November 2038." alone on a second line) and wraps balanced.
- **Loading.** `createLoanRecord` (`loanRecord.ts`, taken out of `LoanDetail.tsx`, which uses it
  too) gives the panel the listed row when it carries its rate periods and extra payments
  (local-first) and fetches `GET /api/loans/:id` when it does not (the Worker's list leaves them
  out); the newest answer wins, and a failure shows Try again. Once the loan is there, a frame
  later, the panel scrolls itself into view (`scrollBy`, smooth unless motion is reduced) without
  taking its card off the top, or under what the page keeps clear there: the page's
  `scroll-padding-top`, which on a phone is the floating menu button's 48 px (at 390 x 600 the
  card stopped at 16 px, under the button). `LoansOverview` loops over loan ids rather than row
  objects, so a list read again after a write keeps the same card and chart nodes: no replayed
  draw, no lost focus. The page keeps no bottom room of its own for the floating add button any
  more: `.main` keeps it for every page (Layout.module.css).
- **The card menu** (`frontend/src/components/OverflowMenu.tsx`, shared with `SubscriptionCard`):
  Add an extra payment (a loan you can change, with payments left), See every payment, and Edit and
  Delete (a loan you can change). Its items are a memo of whether the loan can be changed and is
  paid off, and read the card's latest row when picked: built from the row, a list read with the
  menu open built its buttons again and dropped focus. Delete asks through `showConfirm`, in the
  words the card's delete button used. Add an extra payment sets `pendingExtra` in `Loans.tsx` and
  opens `#loans/<id>/extras`; `LoanExtras` focuses `loans-extra-amount` when it mounts with
  `focusAdd`, and `LoanDetail` drops the hand-off when another tab is picked before the loan
  loaded. The card's edit and delete icon buttons and the name's link to the schedule are gone;
  What if stays.
- **`OverflowMenu` follows the WAI-ARIA menu button pattern.** The menu is portalled, which took it
  out of the tab order. Opening now focuses its first item (ArrowUp on the trigger, the last), the
  arrows wrap, Home and End jump, Escape and Tab close it with focus back on the trigger (Tab is not
  prevented, so the browser moves on from there), and an item closes the menu before it runs. A menu
  with no room below opens above. A scroll closes it only when the trigger has moved since it
  opened: scroll events come a frame late, and the one for a scroll that came with the opening press
  closed the menu at once (seen at 390 px when the page scrolled to the trigger as it was pressed).
  Items are 44 px tall on a coarse pointer, and the trigger and icons fall back to
  `--text-secondary`, as `--text-muted` is not a theme token. The focused item draws a 2 px
  `--primary` ring (4.6:1 on Dawn's menu, 5.2:1 on Orbit's); hover keeps the tint, which focus used
  to share at 1.14:1. The menu paints the floating pair, `--surface-floating` and
  `--border-floating` ("Every floating surface draws its own edge", below): #222b47 with a #5b698c
  edge in Orbit Dark and white with #a1a9bd in Dawn Light, an edge of 3.07 and 2.35:1 on the card,
  where it was the card's own colour with a 1.32:1 border. It sits at z-index 1500, above the
  floating add button, which covered its corner on a phone.
- **Card figures** (`.figures`): `repeat(3, minmax(max-content, 1fr))` and a 12 px column gap, so
  an amount takes the width it needs. With `minmax(0, 1fr)` and `overflow-wrap: anywhere`,
  €175,923.83 broke after the 8 at 390 px.
- The Loans tour's "Your loans" step says what a card opens and what its menu holds. Its anchors
  are unchanged.
- **Tests:** `loanTimeline.test.ts`, `loanPayoffChart.test.tsx` and new cases in `loanCopy.test.ts`
  (the split at today and the due-today boundary, today on the line, this year, extra labels only
  while few, on the left at the right edge and clear of today's glow, the demo loan's two extras
  labelled at a phone's, a 600 px and an 820 px chart width, by their marks and clear of the line,
  Today and each other, paid off, never repaid, no
  start date, a first payment next year, the title and description, every sentence and the
  description). `loansPage.test.tsx`: open and close, one at a time, Escape and each exception (a
  shut dialog with no box, another page shown), the card brought into view on Escape, the scroll
  that keeps a clicked card in place, the same chart node after the list is read again, today from
  the list, a loan with no schedule, a deleted loan, a list read and a profile switch that forget
  the open chart, a fetched loan and Try again, the readout's labels and keys, the menu by state
  and kept open with its focus through a list read, the extras focus hand-off and its drop, See
  every payment. `overflowMenu.test.tsx`: the keyboard pattern, a scroll that moves nothing, and
  where it opens (under, above, under when neither has room). `frontend/tests/loan-chart.spec.ts`
  (`@smoke`, local-first, its own loans): same-row cards keep their place and the panel spans the
  grid, Escape and focus, today and the sentence, one chart at a time, the opening played once,
  the menu by keyboard to a saved extra payment and its planned mark, its focus ring and its edge
  in both themes, a seven-figure loan's chart inside its box from 1440 to 390 px, and on a phone
  the panel straight under its card and in view, its card clear of the menu button on a short
  screen, amounts on one line, the menu staying open and above the add button, and the only
  loan's chart ending above the add button when scrolled to the end. Specs that edited, deleted
  or opened the schedule from a card go through the menu now (`loans.spec.ts`,
  `amortization-table.spec.ts`, `loan-form-errors.spec.ts`,
  `release/s02-pages-follow-writes.spec.ts`). Each guard was taken out and its test seen failing.

### Fixed

- **The sign-in dialog's focus test waits for its history entry to be taken back.**
  `loginModal.backGesture.test.tsx` ("starts in the email field, and goes back to the button that
  opened it on Escape", from #711) pressed Escape and checked one `settle()` later that the dialog
  had shut. The dialog shuts only once `afterHistoryStep` has taken its entry back, on purpose (a
  captcha token that arrives meanwhile must not send), and jsdom pops on a later task that one
  `settle()` does not always outlast. A diagnostic run showed it: in the failing runs Escape had
  reached the dialog and the pop came, just after the check. The test failed 11 times in 80 local
  runs (40 plain, 40 pinned to one busy core) and once in main's CI on 8f54a6fe. It now waits with
  `nextPop()`, as the file's other Escape tests do: 0 failures in the same 80 runs. Test only; the
  dialog was right.

- **The dialog specs click a calendar day, not the shut catalog's 1Password row.**
  `dialog-focus.spec.ts` and `dialog-tab-trap.spec.ts` (Bills) took the first
  `[role="button"][tabindex="0"]` on the page whose text starts with a digit. The shut
  subscription catalog stays on the page, faded out and inert, and its 1Password row is such a
  button; Playwright counts opacity 0 as visible. Since the calendar's first load waits in the
  calendar's place instead of suspending the page (`fix(bills)`, ff73ade5), that row was the first
  match while the month loaded, and the click on it was intercepted until the test timed out. The specs
  passed on the loan-chart branch, which has no such wait; on the merge they failed every time.
  Both specs now look inside
  `bill-calendar-grid`.
- **The scan's notice for a deleted category is the one the spec expects.**
  `subscription-form-errors.spec.ts` still expected the Worker's words, "Choose a category from
  the list, or leave it blank.", for a scan row whose category was deleted in another tab. Since
  `fix(scan)` (9429abd3) the scan says what failed and sends you to Bills: "The scan chose a
  category this profile doesn't have. Add it from Bills and pick one there." The spec now expects
  that, in both modes.
- **A bank's name counts in an account's name only where no letter touches it.**
  `resolveTargetAccount` (`shared/bankImport/accountResolver.ts`) took an account whose name or
  bank name held the bank's id anywhere, so an ING statement went into the first account with
  "ing" in it (Main Checking, Savings, Spending), on Bank Imports and in setup. The test is now
  `accountNamesBank(account, bankId)`: the id, of any length, with no letter on either side
  (Unicode letters and the marks that join them, compared in NFC; digits, spaces and punctuation
  are edges). The first version of this branch kept a longer id inside a word, for German names
  ("Stadtsparkasse"); the review of 19 Nov found "Erstes Konto" and "Mein erstes Girokonto"
  naming Erste, "Otherwise" Wise and "Revolution" Revolut, and a digit hiding a short id ("ING2",
  "pbz2"), and maff chose one rule for every id. So "Stadtsparkasse Giro" no longer names the
  Sparkasse adapter; "Sparkasse Giro" does. No lookbehind in the pattern, as Safari before 16.4
  throws on one. A remembered choice and stored identifiers come first, as before. Setup's
  statement step uses the same test (`statementTargets.ts`). Tests in
  `core/bankImport/__tests__/bankImport.test.ts` ("account resolver"): the review's names, and
  the seven names of the first version (five that name their bank, Shopping and Booking that do
  not). Before the change the new case failed on "Erstes Konto" and "Mein erstes Girokonto".
  - **Round 4: compound tails, other scripts and digits.** Whole words dropped every German
    compound: "Stadtsparkasse Giro" and "Kreissparkasse Köln", common names, no longer named
    Sparkasse. Whole word stays the default; a bank commonly at the tail of a compound
    (`COMPOUND_TAILS`) is named by a word that ends in it, letters before and none after
    ("Kreissparkasse Köln" yes, "Sparkassen Giro" and "Sparkassenbuch" no). Of the banks the app
    reads, only `sparkasse` is marked; Volksbank and Raiffeisenbank have no reader. A letter of
    another script is now an edge, as only Latin letters (and marks) join a word made of a Latin
    id: "Revolut口座" and "ING銀行" name their banks, "éING" still does not. A digit joins the
    word only on a side where the id's own character is a digit: "N267 account" is not N26,
    "ING2" and "Erste2" still name theirs. "Erstes Konto" still does not name Erste. Tests: three
    cases in the same file, one per rule; with `COMPOUND_TAILS` empty, with `\p{L}` in place of
    the Latin script, or with digits never joining, its case fails.
    On Bills and Import, `SubscriptionScanModal` was `max-height: calc(100dvh - 2rem)`, and the whole
    panel scrolled in `.body`: at 2560x1440 it measured 1,408 px from the top of the screen to the
    bottom, and the Add sat after the last row. `.modal` is now `min(720px, calc(100dvh - 2rem))`
    (no cap at 620 px wide and below, where a phone keeps the whole screen). The panel's rows, its
    Already tracked list and its notice are one block, `.scroll` (`data-test-id="sub-scan-scroll"`);
    inside the modal only that block scrolls (`.modal .scroll`), between the header and the footer
    (`sub-scan-footer`, the total, Rescan and Add), which gets a top rule. `.body` is a flex column
    with `overflow: hidden`. Embedded in the setup wizard `.scroll` is a plain column with the
    panel's 12 px gap, and the wizard's middle scrolls as before. Frontend only. Guards:
    `SubscriptionScan.test.tsx` "the scan in its modal" (the rows inside the scroll block, the
    actions and the heading outside it; the cap and the one scrolling block in the stylesheet) and
    `subscription-scan-server.spec.ts` "the subscription scan modal on a tall screen @smoke" (16
    detected payments at 2560x1440, 1920x1080 and 390x844: the modal within 720 px, or the screen on
    the phone; the heading and Add in place before and after the list scrolls to its end). Both fail
    on the old stylesheet and markup: the spec measured 1,408 px at 2560x1440.
- **A failed Add in the scan says so above the Add, in the pinned footer.** Review of 19 Nov: the
  scan's notice (`FormNotice`, `sub-scan-notice`) sat at the end of the rows inside `.scroll`, so
  under a long list a refused subscription ("Couldn't add ...") was out of view while the Add it
  answered stayed pinned. It is now the footer's first line (`.footer` a column, the total and the
  buttons in `.footer-row`, the notice's margin 10 px), directly above the buttons, in the modal
  and embedded in setup alike. Test: `SubscriptionScan.test.tsx` "says a failed add in the pinned
  footer, directly above the buttons" (in the footer, not the scroll block, before Add), which
  fails on the old place. Checked in headless Chromium with sixteen rows and a refused add (a
  routed 400 on `POST /api/bills`): the notice in the footer, the sixteen rows still listed, at
  1440, 820 and 390 px, light and dark.
- **What the setup and Import captures showed out of line.** Review of 19 Nov, every capture
  opened at full size. Sheets tab: Fetch 42 px like the link's field (39 and 43 px; the input's
  `flex: 1` sized its height in the field's column), the help line in the form 8 px under the
  field (the page's 24 px gap and the row's 16 px margin put it 40 px down, and 60 px above
  Expected columns, now 24). At 480 px and under: each tab one line (13 px, 6 px padding; they were
  64 px tall in two lines at 390), the link's field the row's width with Fetch under it, so its
  message wraps in two lines instead of leaving "with" alone, and Expected columns' cells wrap
  (`min-width: 540px` at 768 and under gave it a sideways scroll in a 334 px box). The card said
  "Use the downloadable template below", which was on File Upload only: the button is in the card.
  Map columns: a line instead of a Category types table with a header and no rows, "2 rows · 3 of
  12 columns mapped" instead of "Total rows: 2 | Mapped: 3/12", and Cancel neutral rather than
  outlined like Continue. Connected sources: the row's line says when it synced (it led with six
  characters of the sheet id and "gid 0"), and on a phone Remove stays beside the name (order) at
  40 px. Recent Imports keeps its date on one line. Setup: the
  subscriptions step reads "Regular payments" with no lead until the scan found some
  (`found` on the scan's exposed API), a file card with only a name has no 24 px band under it
  (Remove's negative margins), and the link buttons sit on the paragraph's edge. Tests:
  `onboardingForms.test.tsx` "does not say it spotted payments when the scan found none",
  `mappingSource.test.tsx` "says what Category types needs instead of an empty table", both seen
  failing first. The Sheets tab's numbers are from headless Chromium at 1440, 820 and 390 px.
- **Import starts over as soon as an import is in.** The page's flow went back to its first step
  three seconds after an import (`setTimeout(resetForm, 3000)`, from when the flow's own banner
  said the result). The result is the card at the top of the page now, so for those three seconds
  the preview stayed under it with Import selected and Import all live, for the same rows. It
  resets at once (`autoResetAfterImport`; Connected sources and setup turn it off and keep their
  own). Test: `importStartsOver.test.ts`, which fails on the timer. Also from the captures: each
  balance row in the card is the account and its figure on one line and the way to set it under
  them (a grid; inline where a name was short, it left the rows ragged at 820 px), and Expected
  columns is whole on a phone rather than a 60vh box that scrolls (its wrapped rows are 768 px at
  390). The subscription scan's modal is 96% card rather than 84: over the overlay's near-black, the
  light theme's read grey, with Rescan's border all but gone.
- **A saved sheet's name and an import's count stay whole.** From the second set of captures:
  beside the sidebar at 820 px, Connected sources gave the name 113 px next to the Auto sync and
  Preview capsule, so "Google Sheet" broke onto two lines (the made-up "Sheet1" it replaced was
  short enough to fit). The list is a size container now, and under 600 px its rows lay out as on a
  phone: the capsule on a line of its own, Remove beside the name. Recent Imports at 390 px broke
  "(6 imported)" after the 6; a no-break space keeps each count with its word. Measured in
  headless Chromium from the lines each text's boxes take: the name 2 lines at 820 before and 1
  after, the count 2 at 390 before and 1 after, both 1 at every other width and theme.
- **A statement in another currency stays out of setup, and its card says why.** Round 3 of the
  19 Nov review. Balances are kept in one currency, and both runtimes answer an account in another
  with a 409 (`worker/src/base-currency.ts`, `core/storage/baseCurrency.ts`), so the account in
  the statement's currency that finding 3 asked for cannot exist; changing that is maff's call,
  not this branch's. A statement that names a currency other than the base (`inOtherCurrency` in
  `statementTargets.ts`) leaves the import as `add` reads it, as a file from a bank setup does not
  know does (`FirstImport.tsx`): nothing of it is imported, no account is made or found for it, and
  it takes the main account from no bank after it. Its card (`other-currency`,
  `onboarding-import-currency`) reads "This statement is in USD. Your balances are kept in EUR, so
  importing it would count its amounts as EUR.", and Open in Import hands it over as a file setup
  cannot read. The rule names a new account for the base currency only, and the main account is
  the newest in the base currency. No currency in a statement still counts as the base. The Import
  page is unchanged: there a USD statement goes into an account named for its bank in any
  currency, or "New account…" offers "Revolut USD" made in EUR, and its amounts count as EUR.
  - **Tests:** `setupStatements.test.tsx` "a statement in another currency" (beside a EUR one,
    alone with Open in Import and Skip to Done, added and removed) and four in
    `statementTargets.test.ts`, replacing the two-currencies cases and the main account in USD.
    Taken out one at a time: the rule's set-aside fails 4, keeping the statement in the import
    fails 2, and `setAside` without it fails 2.
- **A transaction sent without a currency is in the base currency on the Worker too.** Round 3 of
  the 19 Nov review: the scan's price fields read USD beside a total in EUR. `SubscriptionScan`
  prices a row in the currency its transactions share (`commonCurrency`, `features/chargePatterns.ts`)
  and takes the base currency only when they have none. The capture fixture posted its transactions
  without a currency, and the Worker's `transactionDefaults` (`worker/src/routes/transactions.ts`)
  filled in 'USD', the column's DEFAULT, where local-first takes the base currency
  (`localTransactionDefaults`). The Worker now reads the base currency as a paid bill does
  (`configuredBaseCurrency(...) ?? 'EUR'`), on create and on edit. The app's own requests always
  name one (the transaction form, quick entry, the guided orbit), and the MCP server and
  `/api/v1/import` go through the import, which already took the base currency, so only a
  hand-written request, a script or a fixture met it: `frontend/tests/e2e-seed.ts` posts its
  transactions without one, so a freshly seeded fixture's rows are in EUR now. Rows already stored
  as USD stay as they are. The scan's and Bills' own code names no fixed currency; the other hit is
  `DEFAULT 'USD'` on `transactions.currency` and `accounts.currency` in `0001_init.sql`, which stays
  (migrations are append-only).
  - **Test:** contract scenario "a transaction sent without a currency is in the base currency"
    (`shared/contract/scenarios/transactions.ts`, both runtimes): before the change it passed on
    local-first and failed on the Worker (expected 'USD' to be 'EUR'); it passes on both after.
  - **Round 4 of the review: the scenario's profile keeps pounds.** It expected 'EUR', the default
    on both runtimes, so a default hard-coded to 'EUR' passed it. It now sets GBP with
    `PUT /api/settings` first, and checks an edit that empties the currency as well as a new row.
    That showed local-first never read a stored base currency for a transaction:
    `localTransactionDefaults` reads the browser's (`localCurrency` in localStorage), which only
    Settings and setup keep in step with the stored one, so local-first answered 'EUR'.
    `transactionsCreate` and `transactionsUpdate` (`core/storage/handlers/transactions.ts`) now
    take `ensureBaseCurrency(undefined, false)`: the stored base currency, or the browser's while
    none is stored, as a new account does. The app's forms name a currency, so they are not
    affected. With either runtime's default hard-coded to 'EUR' the scenario fails there (expected
    'EUR' to be 'GBP'), and it failed the same way on local-first before its change. A paid bill
    and a recurring rule on local-first took the browser's currency until round 5 (the next
    point).
  - **Round 5: a paid bill and a recurring rule take the stored base currency too.** Local-first's
    mark-paid (`billsPayOrMarkPaid`, `core/storage/handlers/bills.ts`), a rule's run and the next
    30 days' payments (`recurringPopulate` and `recurringUpcoming`, `recurring.ts`) wrote or
    counted in the browser's currency (`getLocalCurrency()`), whatever base currency was stored,
    where the Worker reads the profile's. All three take `ensureBaseCurrency(undefined, false)` now,
    as a transaction does. Tests, one per site, each setting the base to GBP first: contract
    scenarios "a paid bill's expense is in the base currency", "a rule adds its transaction in the
    base currency" and "upcoming recurring payments are counted in the base currency". Each failed
    on local-first before its change (expected 'EUR' to be 'GBP') and passed on the Worker; all
    three pass on both now. `localHandlers.recurring.test.ts` clears the stored settings between
    its tests: its base-currency test set the browser's to GBP over the 'EUR' an earlier test's
    account had stored, and passed only while the browser's was read.
  - **A quick entry test waits for what it did not wait for.** The read of the stored base
    currency moved the handling of a save in `quickEntryOffersActiveProfile.test.tsx` ("files an
    entry under the active profile", which waits only for the request to be sent) into the next
    test's seed, which clears the profiles. The local router found the save's profile gone, made a
    "Personal Profile" (id 4) and made it current, and the next test's App opened on it: "the
    command bar matches only the active profile's categories" failed three runs in three, at
    `expected 4 to be 1`. The file's `apiFetch` stand-in keeps the requests still being answered,
    and each test ends when they are; without that wait it fails again.
- **The scan's modal asks to adjust a price or period only over rows that have one.** Round 3 of
  the 19 Nov review: "Recurring charges we recognized · adjust price or period" sat over "No known
  subscriptions found". `SubscriptionScanModal` (Bills and Import) reads `adjustable` from the
  panel's `expose` (the rows not tracked yet, none while it scans) and shows the line only when it
  is above zero: not over the empty state, "No transactions to scan yet.", a rescan's spinner or
  rows that are all tracked already. The setup wizard has no such line.
  - **Test:** `SubscriptionScan.test.tsx` "asks to adjust a price or period only over rows that
    have one" (rows, a rescan, a charge that does not recur, no transactions, all tracked). Before
    the change it failed over the empty state; with the `Show` taken out, or with the panel counting
    rows while it scans, it fails at the rescan.
- **A refused add in the scan says what failed and what to do, for a detail it shows no control
  for.** Round 4 of the review: the notice passed the runtime's words through, "Couldn't add
  "Spotify". Choose a category from the list, or leave it blank.", in a modal with no category
  control. A row has a price and a billing period; a refused price is marked at its row and a
  refused period keeps the runtime's words. For anything else `insteadOf` (`SubscriptionScan.tsx`)
  says it in the scan's words, about one subscription or several: a category ("The scan chose a
  category this profile doesn't have. Add it from Bills and pick one there."), a name over
  `BILL_NAME_MAX`, a due date, and any other detail ("A detail the scan doesn't show was refused.
  Add it from Bills, where every detail can be changed."). `refusedMessages`
  (`refusedSubscriptions.ts`) takes a host's own words (`instead`) and still says each reason once;
  the catalog sends none, so it is unchanged. The category case is real in local-first with
  several profiles selected: there `GET /api/categories` and the transactions answer every
  selected profile's, the scan filed a row under a category from them, and the bill goes to the
  current profile, which refuses another profile's category. Round 5 makes the scan pick the
  current profile's (the next entry).
  - **Tests:** `SubscriptionScan.test.tsx` (each of the four details, a refused period in the
    runtime's words, two refused for one detail said once with "them", and the two notice tests
    that expected the runtime's words) and `refusedSubscriptions.test.ts` (a host's words, one or
    several). With the scan's words taken out, seven fail; with `refusedMessages` ignoring them,
    eight.
- **The scan files what it adds under its own profile's categories.** Round 5 of the 19 Nov
  review. In local-first with several profiles selected, the scan reads every selected profile's
  categories and charges (the list handlers read the selection; for the scan's requests the
  Worker answers the active profile alone), and it filed a row under the first category of the
  name it looked for, or, for a regular payment, under the category its charges are filed under:
  another profile's as often as its own. The bill goes to the active profile, and both runtimes
  refuse another profile's category, so the add was refused. `categoryOf` (`SubscriptionScan.tsx`)
  files a row only under a category of the profile the add writes to (`activeProfileId()`): a
  named find takes the first of its hints that profile has, and a regular payment whose charges
  are filed under another profile's category takes the active profile's of the same name and
  type, or none. Detection still reads every category it is given, so a home's charges filed
  under another profile's Housing still make a bill. A category without a `profile_id` counts as
  the active profile's; both runtimes send one.
  - **Neither runtime takes such a bill:** the contract scenario "another profile's bill is not
    read, changed, paid or removed" posts one on the other profile's category from the active
    profile alone and, new here, with both profiles selected, as a household's scan sends it. Both
    are refused at `category_id` (400) in local-first and on the Worker, and neither profile gains a
    bill.
  - **Tests:** `SubscriptionScan.test.tsx` "in a household": a find whose first hint only the
    other profile has goes under the active profile's Streaming, and one with no hint the active
    profile has goes under none (before: the other profile's Entertainment, 21 for 11); a regular
    payment filed under the other profile's Housing goes under the active profile's and is still a
    bill, and one whose category has no namesake here goes under none (before: 22 for 12). With
    the active-profile filter taken out both fail; with the same-name match taken out, the second.
  - **Round 6: the scan reads only the active profile's charges.** In local-first
    `GET /api/transactions` answers every selected profile's rows (the list handlers read the
    selection), so a household's scan proposed another profile's subscriptions as bills for the
    active one, and Add put them there. `ofActiveProfile` (`SubscriptionScan.tsx`) keeps the
    charges of the active profile, as the Worker answers the scan, and `ownCategories` uses it too.
    A row without a `profile_id` counts as the active profile's; both runtimes send one. With only
    another profile's charges, the scan says there is nothing to scan, as it does on the Worker.
    The list handlers are unchanged: reading the scope there is a follow-up.
    - **Tests:** `SubscriptionScan.localFirst.test.tsx`, on the real router and fake-indexeddb
      with two profiles selected: the active profile's Spotify is found and the other's Netflix is
      not (before: both), and with only the other profile's charges the scan says there is nothing
      to scan (before: it proposed Netflix).
- **The Bills header's buttons stay whole at every width.** Round 3 of the 19 Nov review. At
  820 px, beside the sidebar, Scan transactions, Browse catalog and Add Subscription took two lines
  each next to the title, and at 390 the third ran past the screen's edge: 60 px tall each at both
  widths, and Add Subscription's right edge at 416 of 390. The header is a container now
  (`bills-header` in `BillsPage.module.css`): narrower than 640 px, the buttons go under the title
  and fill its width, two to a row where they fit and one where they don't, and on touch each is
  44 px tall at least. The rule at 768 px that gave the primary `width: 100%` inside a row that
  shrank to fit is gone. Measured after, in both themes: one line each at 1440, 820 and 390 px; at
  820 Scan transactions and Browse catalog share a row (238 and 222 px) above Add Subscription
  (468), at 390 likewise (177 and 161 above 346); 44 px tall on touch, and 39 with a mouse at 1440
  as before. The Regular Bills tab's Add Bill fills the width below 640 px too.
  - **Test:** `bills.spec.ts` "the header's buttons @smoke", with a mouse and on touch, at 1440, 820
    and 390 px on both tabs. Before the change it failed at 820 (two lines) and, on touch, at 1440
    (39 px). Taken out one at a time, the container query, the container and the wrap each fail at
    820, and the touch height at 1440.
- **The Bills header's description stays with its title.** Round 4 of the 19 Nov review. Where
  the buttons go under the title (narrower than 640 px: 820 beside the sidebar, and 390), they sat
  between "Bills" and the line that says what the page is for: at 820 that line was 116 px below
  the title. The title and its line are one block now (`header-title` in `Bills.tsx` and
  `BillsPage.module.css`), so the buttons sit beside both at 1440 px and come after both below 640.
  - **Test:** `bills.spec.ts` "the header's description @smoke", at 1440, 820 and 390 px on both
    tabs: the line starts under the title and within 24 px of it, and each button is under the line
    or to its right. Before the change it failed at 820 (116 px).
- **The Bills tabs keep their labels on one line.** At 390 px the three tabs shrank to fit and
  "Regular Bills" took two lines. Each tab keeps its width and its label on one line
  (`flex: 0 0 auto` and `white-space: nowrap` on `.tabBtn`), so the strip scrolls sideways, and the
  tab chosen, by a tap on the part of it the strip shows or by a link, is brought whole into the
  strip: an effect on `billTab` in `Bills.tsx` scrolls the strip, not the page.
  - **Test:** `bills.spec.ts` "the tab strip @smoke", at 1440, 820 and 390 px: each tab, chosen
    with the strip scrolled back to its start, ends whole in the strip, each label is one line,
    and at 390 the strip scrolls. Before the change it failed at Calendar at 390 px, not whole in
    the strip. Taken out one at a time, the effect fails there too, and `nowrap` with
    `flex: 0 0 auto` at "Regular Bills" (two lines).
- **The Bills calendar's first load waits in the calendar's place.** Round 5 of the 19 Nov
  review. The first switch to Calendar swapped the whole page, header and tab strip with it, for
  the page-level loading state until the month came in. `BillCalendar.tsx` read its month with
  `calendarData.latest`, and before a resource's first answer `.latest` reads it as
  `calendarData()` does, which hands the wait to the nearest `<Suspense>`: App's, around the page.
  The comment above it said it never did. `cal()` now reads `.latest` only once the resource has
  answered (its `state` is neither `unresolved` nor `pending`), so until then the calendar's own
  "Loading calendar..." stands in its place. An error still reaches the page as before: `.latest`
  throws it. The loading state and the grid have test ids (`bill-calendar-loading`,
  `bill-calendar-grid`).
  - **Tests:** `bills.spec.ts` "the calendar @smoke" holds `/api/bills/calendar` and switches to
    Calendar: the tab strip and the header stay on the page and the calendar's loading state shows,
    and once the month is let through the grid replaces it. Before the change it failed at the
    strip (not found). "The tab strip @smoke" no longer loads the calendar once before measuring,
    and each tab's tap now has to leave the strip on the page: before the change it failed at
    Calendar at 1440 px, the strip gone.
- **Map columns says what an empty Account setup cell means.** Round 4 of the 19 Nov review,
  `ImportMappingStep.tsx`. A value typed as an expense or income had "—" under Account setup. It
  says "Not an account" now (`.categoryTableNone`). Test: `mappingSource.test.tsx` "says in words
  that a category has no account to set up", which failed on the dash before.
- **Words in the display face stand apart, on every page.** "Map columns" read almost as one word
  (round 4 of the 19 Nov review). It is the space, not `.mappingTitle`, which sets no letter
  spacing: every `h1` and `h2` is set in Fraunces 600 with -0.01em letter spacing
  (`styles/index.css`), and in Chromium the space between the two words was 2.86 px at 15 px
  (0.19em). From the ink of "p" to the ink of "c" that is 0.18em, where Inter leaves 0.27em. Round
  4 widened that heading alone, which left "Recent Imports", on the same page, at 0.205em. The space
  belongs to the face's words now: `--font-display-word-spacing: 0.08em` sits beside
  `--font-display` (`themes/dawn-light.css`), and every rule that sets words in the face sets
  `word-spacing` to it: `h1, h2` and 11 other rules (titles and card headings). The face's figures
  and the boot screen's name go without it (round 6, below). `.mappingTitle`'s own rule is gone.
  Progress's "Your next step" is an h2 that `.eyebrow` sets in Inter, and it takes
  `word-spacing: normal` back. Measured on 22 screens (every route, a page that does not exist and
  the sign-in screen) at 1440, 820 and 390 px in both themes, before and after: 690 `h1` and `h2`,
  and not one gained or lost a line. The two that take two lines, "Compound Interest Projector" and
  "Emergency Fund Tracker" at 390, took two before. The 192 other elements in the face on those
  screens (values, card titles), measured with the space and again without it, take the same lines
  and overflow their boxes no more. The PWA install screenshots in `public/screenshots/` show
  headings in the face and would change if re-shot; they were not, and no test compares them.
  - **Tests:** `import.spec.ts` "the words of each heading on the Import page stand apart": Map
    columns, then Recent Imports after an import, each at least 0.25em and in Fraunces. On round
    4's stylesheets it failed at Recent Imports (0.205em); with the `h1, h2` rule's line taken out
    it fails at Map columns (0.19em). `src/__tests__/displayWordSpacing.test.ts` reads the
    stylesheets: every rule that sets words in the face sets the word spacing, a rule for a figure
    or one that tracks its letters open does not, the token is 0.08em and declared once, and an
    `h1` or `h2` that a class sets in another face gives the space back. All but the second fail
    on round 4's stylesheets.
  - **Round 6: figures keep the face's own space.** Round 5 put the word spacing on every rule in
    the face, figures too. An amount written the hr-HR or de-DE way has a no-break space in it
    ("1.234,00 €"), and Chromium widens that space like any other. In the Dashboard's net worth
    figure (`.metric-value`: 28 px, one line, an ellipsis at its end) "1.234,00 €" measured
    143.45 px with the word spacing and 141.20 px without, so an amount that just fit would be cut
    short for nothing. The word spacing is on the rules that set words now and off the 8 that set
    a figure (`.metric-value`, a goal's `.progress-percent`, `.ringAmt`, the four `.coreValue`
    rules and `.radarPct`) and off the boot screen's name (`.boot-name`), which its +0.02em
    tracking already opens. The same amount in `.metric-value` measures 141.20 px now, its width
    with no word spacing. Getting started's heading is an `h3`, which nothing tracks (only the
    `h1, h2` rule takes -0.01em), and it keeps the word spacing as a heading: set the way its rule
    sets it (16 px, 600, no tracking), its space is 0.19em without the word spacing and 0.27em
    with it.
    - **Tests:** `displayWordSpacing.test.ts` "is left off a figure, and off a name that tracks
      its letters open" failed on round 5's stylesheets, naming those 9 rules; "is set by every
      rule that sets words in the display face" fails at `h1, h2` with that rule's line taken
      out.
- **Recent Imports' line wraps under its name.** At 390 px an entry's line went on under the
  summary's own marker, so "(12 imported)" started at the row's edge, at 42 px against the name's
  56.3. The marker is an SVG arrow in a column of its own now (`.logSummary` in
  `Import.module.css`: a two-column grid with the native marker hidden, and the arrow turns down
  while the entry is open), so the line goes on under the name: both lines start at the name's
  edge, 60 px, in the captures at 390.
  - **Test:** `import-page-top.spec.ts` "Recent Imports goes on under the name where its line
    wraps, at 390 px @smoke": the arrow sits before the name on its line, and each line of the
    words starts where the name does. Before the change it failed at 42 against 56.3. With the grid
    taken out the arrow, a block by the preflight's `svg { display: block }`, sits above the name,
    and the test fails at the arrow (its right edge at 54, the name at 42).
- **A sheet neither runtime can read is marked at its link with how to share it.** Rounds 5 and 6
  of the 19 Nov review. When every way local-first has of reading a sheet fails, `importGoogleSheet`
  (`core/storage/handlers/importFlow.ts`) answers 422; when the Worker cannot read a sheet's CSV
  export, `fetchGoogleSheetRows` (`worker/src/routes/imports.ts`) answers 501. The Import page and
  Add a sheet mark either at the link with the answer's `error`, and the two said different things,
  neither of them how to fix it. Local-first said "Could not access the Google Sheet from the
  browser.", with advice in a `message` that nothing showed and that first said to publish the
  sheet to the web, whose link the field refuses. The Worker said "Could not import this Google
  Sheet via CSV export: HTTP 404. Make sure the sheet is shared as 'Anyone with link can view'. The
  XLSX fallback is not available on this deployment yet." Both answer one `error` now,
  `SHEET_UNREADABLE` (`shared/importSourceSchema.ts`): "Couldn't read that sheet.", then
  `SHARE_SHEET_BY_LINK`, the advice `M.published` ends with ("In Google Sheets, choose Share, set
  General access to "Anyone with the link", and paste that link instead."), then "Or download the
  sheet as CSV and use the File Upload tab." Local-first's `message` is gone. The Worker keeps its
  own reason ("HTTP 404", "got HTML instead of CSV") as `reason`, which the page does not show, and
  an unexpected error still goes to the log in its place. An empty sheet on the Worker ("No rows
  found") says `SHEET_EMPTY` instead, the words the page already gave local-first's empty answer,
  moved to the shared file: "That sheet has no header row to read. Check the link points at the tab
  with your transactions." The statuses stay 422 and 501 (contract difference
  `sheet-unread-status`). A `/d/e/` link reaches neither answer: both runtimes refuse it at the
  link before anything is fetched. The Worker's comments that said it fetches a "published" sheet
  say what it does: the CSV export of a sheet shared by its link.
  - **Tests:** the contract scenario "a shared Google Sheet is read for the mapping step" asks both
    runtimes for a sheet shared with no one: 501 on the Worker and 422 in local-first, each with
    `SHEET_UNREADABLE` as `error` and no field. Before round 6 it failed on both, at "Could not
    import this Google Sheet via CSV export: HTTP 404. ..." and at "Could not access the Google
    Sheet from the browser.". `sheetForms.test.tsx` "marks a sheet it cannot read at its link,
    saying how to share it or upload it instead" (Add a sheet) and "marks a sheet it cannot read at
    its link, saying how to share it, not in the banner" (the Import page) read local-first's
    answer at the field; both failed on "Could not access the Google Sheet from the browser.".
    "marks the Worker's answer for a sheet it cannot read, or an empty one, at the link" gives the
    page the Worker's two 501s: each is marked in its words, without its reason. It passed on round
    5's page too, which already marked a 501 at the link; nothing tested that before.
    `worker/test/google-sheet-errors.test.ts` pins the Worker's `error` and `reason` for an
    unexpected error, a sign-in page, an empty sheet and a 404: all four failed on the old answer,
    and with the empty sheet's words taken out, its case fails. The contract's stand-in for Google
    (`shared/contract/outbound.ts`) now answers corsproxy.io, local-first's last way in, as the
    export it fetches: it threw "a contract scenario reached the network" there, inside the
    handler, which swallowed it.
- **Import's messages have no em dashes.** Each is a full stop, a colon or parentheses: the
  preview's notes, the paste help, the bank tab's "no accounts yet", Recent Imports' line and its
  delete confirm, Connected sources' toast and remove confirm, two errors, and a skipped row's
  reason in both runtimes (`${invariant}: ${detail}`).
- **A workbook's sheets are chosen on Map columns, and the Google Sheets tab lists no tabs.**
  maff, 19 Nov: what choosing an "Available sheets" chip did was unclear, and the label sat above
  the chips' line. File Upload drew a workbook's sheets as chips, but an upload that reads goes
  straight on to Map columns (`handleFileUpload` calls `goToMapping`), so they were never on
  screen. `ImportMappingStep` now draws them under the source line as a labelled group
  (`import-map-sheets`: role `group`, label "Sheet", `aria-pressed` on the sheet read,
  `chooseUploadedSheet` on click) with a line that says choosing another matches its columns
  instead. The Google Sheets tab listed `sheetNames`, which both runtimes answer as the one tab
  the link opens on, and `resetForm` kept them: after an import "Sheet1" sat under the emptied
  link, and choosing it read a link that was no longer there into the page's error banner. The list
  and `handleSheetTabClick` are gone, `resetForm` clears `sheetNames`, and the line under the link
  (`import-sheet-help`) says the link picks the tab. `.sheetPicker` puts the label on the pills'
  middle line (flex, `align-items: center`), and the pills are 32 px tall. Tests:
  `features/__tests__/importPageTop.test.tsx`, the page in local-first with Google's CSV stubbed:
  no "Sheet1" button after an import and its reset, and a two-sheet workbook shows the group on
  Map columns, where choosing April moves `aria-pressed` and the source line. Both fail on the old
  code (`expected [ …(13) ] to not include 'Sheet1'`; `expected null not to be null`).
- **Every page leaves room for the floating add button.** The button (`.fab`, fixed bottom right)
  sat over the end of a page's last row: `main`'s content ran 54 px below the button's top on every
  page. With the example data something was painted under it at the end of 11 of 19 pages at 390 px
  wide (the View all link on Accounts, What if on the last loan, the storage line in Settings) and 2
  of 19 at 1440 (Analytics, Import), asked of the page with `elementFromPoint` at nine points inside
  the button. The button's size and its gap from the screen edge are now two custom properties on
  the shell, `--fab-size` and `--fab-offset` (56 and 22 px; 52 and 16 px up to 620 px wide), which
  `.fab` reads, and `.main` ends with
  `padding-bottom: calc(var(--fab-size) + 2 * var(--fab-offset))`, set after every `.main` padding
  shorthand in `components/Layout.module.css` because a later shorthand would reset it. Content now
  ends 22 px above the button, 16 px on a phone, on all 19 pages. The 404 page's `min-height` takes
  the same room off, so it still does not scroll. `tests/floating-button-room.spec.ts` (`@smoke`,
  1440 x 900 and 390 x 844) scrolls Analytics, Import, Accounts and Settings to their end; on the
  old stylesheet it fails with Analytics ending at 875.5 px against a button top of 822.
- **The two quick entries are inert while shut, and closing one hands focus back.** `CommandBar` and
  `GuidedOrbit` stay mounted so they can fade, and kept `role="dialog"` with `aria-modal="true"`
  while shut (opacity 0, `pointer-events: none`). Chromium's accessibility tree listed both dialogs
  on every page (read over CDP, `Accessibility.getFullAXTree`), and a screen reader that honours
  `aria-modal` can keep its cursor inside a dialog nobody sees. Shut, each overlay is now `inert`
  and its dialog has no `aria-modal`; the tree lists neither, and each one only while it is open.
  Neither gave focus back on close: after Ctrl+K and Escape, focus stayed in the bar's hidden input,
  `isEditableTarget` read that as typing, and the right arrow no longer stepped the period nor did
  `?` open the shortcuts guide (in the browser the period stayed 2026-11 and the guide stayed shut;
  with the fix it steps to 2026-12 and the guide opens). `utils/returnFocus.ts` gives focus back to
  the element that had it before opening, when focus is still inside the shut dialog or on the page,
  and takes it out of the dialog when there is nothing to go back to. The command bar's delayed
  input focus (60 ms) no longer fires once the bar has shut.
  `components/__tests__/quickEntryShutIsInert.test.tsx` has 13 cases over both; each guard was taken
  out and seen failing.
- **The unused tag components are deleted.** `TagFilter`, `TagInput` and `TagChips` under
  `frontend/src/components/Tags/`, with their stylesheets, had no importer anywhere in the
  repository (`shared/tagSchema.ts` has an unrelated `TagInput` type). They held the last rules on a
  `.dark-mode` class, which nothing sets: the themes key on `data-theme` on `<html>`, so those rules
  never matched. `src/__tests__/darkModeClass.test.ts` fails on any stylesheet that styles
  `.dark-mode`, with the file and line.
- **Every dialog has a visible edge.** Create Profile (`components/ProfileModal.module.css`) had no
  border and left its edge to a black `box-shadow`. In Orbit Dark it is painted in the sidebar's
  navy (`--sidebar-bg`, #070b16) over a page the 50% black backdrop dims to #05070e, and the two
  measured 1.02:1 in the browser: its fields floated with nothing around them. Each modal declares
  its own surface in its own stylesheet, and 14 of the 25 that paint one had no border:
  `BulkActionBar`, `LoginModal`, `ProfileModal`, `RecurringSection`, `AccountsPage`, `BillsPage`,
  `BudgetsPage`, `CategoriesPage`, `DashboardPage`, `GoalsPage`, `HousingPage`, `RetirementPage`,
  `TransactionsPage` and `loans/LoanForm`. The card-coloured ones take
  `border: 1px solid var(--border)`, like `ConfirmDialog` and the rest. `LoginModal` and
  `ProfileModal` stay navy in both themes, and `--border` is a near-white #dde4f5 in Dawn Light, so
  their edge comes from the sidebar's text colour instead:
  `color-mix(in oklab, var(--sidebar-text) 22%, transparent)`, 1.51:1 against the dark backdrop,
  where the standard `--border` measures 1.58:1. `src/__tests__/dialogEdges.test.ts` reads every CSS
  module and fails on a `.modal`, `.dialog` or `.sheet` that paints a background without a visible
  border.
- **Every floating surface draws its own edge (UI-28).** Menus, dropdowns, popovers, tooltips and
  toasts open over grounds painted like themselves, and most drew their edge in `--border`, the
  hairline between cards. Measured in the browser on 19 Nov: the filter dropdowns, the bill
  calendar's day popover and the section rail's labels had an edge of 1.27:1 on the card in Dawn
  Light and 1.32:1 in Orbit Dark; the heatmap's tooltip 1.27:1 in Dawn and 1.45:1 over the graphite
  deck; toasts 1.67 to 1.90:1 in Dawn; Chart.js tooltips drew none, and in Orbit their 80% black
  sat 1.22:1 on the card. Two theme tokens now
  carry the surface and the edge, set where each theme sets its grounds: `--surface-floating` and
  `--border-floating`, at the card menu's values (#ffffff and #a1a9bd in Dawn, #222b47 and #5b698c
  in Orbit, an edge of 2.35:1 and 3.07:1 on the card). `.instrument-deck` re-grounds Orbit in
  graphite and sets its own pair, #202329 and #5e656d: the card menu's mix gives 2.49:1 there, 66%
  of its `--text-secondary` gives 3.12:1. The pair paints `OverflowMenu .menu`,
  `FilterBar .dropdownContent`, `BillCalendar .popover`, `InfoTip .panel`, `Spotlight .tooltip`,
  `Profile .profileDropdownMenu.visible`, `Toast .toast`, `SectionRail .rail` and `.tip`, the
  inline style of `D3HeatmapChart`'s tooltip, and the two unused dropdowns in
  `Dashboard/PeriodNavigator.module.css` and `BudgetsPage.module.css`. InfoTip, the rail and the
  toasts keep their tint of `--primary` or of the toast's kind, mixed into the new edge, and the
  rail and its labels keep their translucency. Every edge now measures at least 2:1 in Dawn and 3:1
  in Orbit and in the deck. Chart tooltips take the pair from `components/chartFloatingTooltip.ts`,
  which `Chart` and `ChartWrapper` install as Chart.js defaults: scriptable colours read off the
  chart's canvas each time it draws, so a theme switch needs no rebuild and a chart in the deck gets
  the deck's pair. Their text takes `--text-primary`, since Chart.js's white would vanish on Dawn's
  white, and `ChartWrapper` no longer sets a translucent blue tooltip of its own. Nothing else
  changed: no layout, spacing, radius, shadow or behaviour. The tour step's edge in Dawn went from
  3.72:1 to 2.02:1 against the page its backdrop dims; its white surface stands 4.74:1 on the same.
  `styles/themes/README.md` lists the pair in the token contract.
- **Tests:** `src/__tests__/floatingEdges.test.ts` lists every floating surface and fails when one
  stops painting `var(--surface-floating)` or drawing a visible border with `var(--border-floating)`.
  It also fails on any rule positioned absolute or fixed with a z-index and a background that is on
  neither that list nor its list of exceptions (the sidebar, three buttons, the status-bar strip),
  and on a theme in `THEMES`, or a block that re-grounds one, that sets no opaque pair or one whose
  edge is under 2:1 (light) or 3:1 (dark) against `--bg`, `--bg-secondary`, `--surface`,
  `--card-bg`, `--stat-bg` or `--table-header-bg`. `src/components/__tests__/chartFloatingTooltip.test.tsx`
  checks that the Chart.js defaults read the tokens off the canvas and fall back to Chart.js's own
  colours, that `Chart` and `ChartWrapper` install them, and that `ChartWrapper`'s defaults leave
  the surface and the edge to them.
- **Compare's what-if chart no longer sets off a resize loop.** `loans/LoanBalanceChart.tsx` took
  its width inside its `ResizeObserver` callback. A new width gives the chart a new height (its
  payoff labels wrap into more rows when it is narrow), so the box it watched resized in the same
  frame, and Chromium reported "ResizeObserver loop completed with undelivered notifications" on
  every opening of Compare: 12 of 12 in a headless run at 390, 600, 820 and 1440 px, and as an
  unhandled error in the e2e log of `loans.spec.ts`. It now measures its box once on mount, before
  the first paint, and takes each later width a frame after the observer reports it, as
  `LoanPayoffChart` does: 0 of 12. `loans/__tests__/loanBalanceChartResize.test.tsx` fails when a
  width is set inside the callback, or when the chart first paints at its made-up 640 px.
- **An (i) explanation opens beside its icon, wherever the icon sits.** `components/InfoTip.tsx`
  places its `position: fixed` panel from the icon's box in window coordinates, and rendered it next
  to the icon. An ancestor with a `backdrop-filter`, a `transform` or a `filter` becomes the
  containing block of its fixed descendants, and Dashboard's metric cards blur what is behind them
  (`.metric-card` in `features/DashboardPage.module.css`, which also hides its overflow), so each
  card's tip opened as far below its icon as the card sat from the top of the window, and the card
  clipped it. Measured on 19 Nov in a headless run with the page at the top: all four (Net Worth,
  Income, Expenses, Balance) opened 431 px below their icon at 1440x900, two of them also past the
  right edge, and 427 px below at 390x844, off the bottom of the window every time. The panel now
  renders at the end of `body` through Solid's `Portal`, where no ancestor can move or clip it. A
  `display: contents` wrapper around it carries the theme scopes its icon sits in (`THEME_SCOPES` in
  `core/theme.ts`, today `instrument-deck`), so a tip in the Analytics or Portfolio deck still paints
  the deck's surface, #202329, and mixes its edge from the deck's #5e656d. Its z-index goes from 1000 to 10001: outside every dialog's
  stacking context now, it has to clear the highest dialog overlay (10000) to show over a dialog it
  was opened in. Hover, focus, the `aria-describedby` link, Escape and outside-click are unchanged;
  outside-click already tested the panel by reference, not by where it sits in the page. Pinning
  did change: a pinned panel outlived its page, which "A pinned (i) explanation closes with its
  page", below, fixes. After the change a script opened every tip on Dashboard (4), Budgets (1) and Analytics (17)
  at both sizes: all 22 inside the window and beside their icon, as Budgets' and Analytics' already
  were.
- **Tests:** `frontend/tests/info-tip-placement.spec.ts` (@smoke) opens Net Worth's tip from the
  keyboard at 1440x900 and on a 390x844 phone, and fails when any part of the panel leaves the
  window, when it is more than 12 px above or below its icon, or when the icon's centre is not over
  it; with the portal taken out it measured 251 and 372 px. `src/components/__tests__/InfoTip.test.tsx`
  checks that the panel renders outside the element that holds its icon, wears the deck's scope in
  the deck and none outside one, and stands above every overlay rule in the CSS modules.
  `src/__tests__/floatingEdges.test.ts` fails on a block in `styles/themes/` that re-grounds a theme
  under a class `THEME_SCOPES` does not list.
- **An (i) explanation sets its own type.** `InfoTip`'s `.panel` now declares
  `font-family: var(--font-inter)` and `font-style: normal` beside the `font-weight: 400` it had, so
  its words read as body text wherever it renders. Analytics' and Budgets' titles each hold a tip:
  measured on 19 Nov in Dawn and Orbit, the panel sat inside the title before this round and read in
  the title's Fraunces; it now reads in Inter at 400. The portal above already takes the panel out
  of the title, and this keeps its type from depending on where it renders.
- **Tests:** `src/components/__tests__/InfoTip.test.tsx` gives the heading and the page the title's
  serif, bold and italic, and fails unless the panel's computed type is `var(--font-inter)`, 400
  and normal.
- **A pinned (i) explanation closes with its page.** Since the panel moved to the end of the page, a
  tip pinned open with a click or a tap stayed open when its page was left without a press: Back on
  a phone, Alt+Left, a link or a hash change. Every visited page stays mounted and is hidden with
  `display: none`, so the tip was never disposed, and its hidden icon measures nothing: on 19 Nov
  Net Worth's tip, pinned on Dashboard, sat at top 6, left 8 over Loans, above the toasts, until the
  next press anywhere. `components/InfoTip.tsx` now watches its icon with a `ResizeObserver` while
  the panel is open and closes the moment the icon is no longer drawn (`checkVisibility()`, or a
  walk for `display: none` where that is missing); `place()` closes it too rather than place it from
  a hidden icon, and never places it from an empty box.
- **Tests:** `src/components/__tests__/InfoTip.test.tsx` pins a tip, hides the element around it and
  fails unless the panel is gone, once when the browser reports the icon's box and once when the
  page scrolls. `frontend/tests/info-tip-placement.spec.ts` (@smoke) pins Net Worth's tip with a
  click at 1440x900 and goes to Loans by hash, and taps it on a 390x844 phone and goes Back; each
  fails while a panel is left, as each did before the change.
- **The heatmap's tooltip paints the deck's colours.** `components/D3HeatmapChart.tsx` appends its
  tooltip at the end of the page, outside the chart, and the tooltip took its `--surface-floating`
  and `--border-floating` from there: over Analytics' graphite deck in Orbit Dark it painted Orbit's
  navy pair, #222b47 and #5b698c, instead of the deck's #202329 and #5e656d. It now sits in a
  `display: contents` wrapper that carries the theme scopes its chart sits in (`THEME_SCOPES`), as
  InfoTip's panel does, and the wrapper goes with the chart.
- **Tests:** `src/components/__tests__/heatmapTooltipScope.test.tsx` mounts the chart inside
  `.instrument-deck` and fails unless the tooltip renders outside the chart, inside a scope of the
  deck's class that draws no box; outside a deck it takes none, and nothing is left behind when the
  chart goes.
- **A heatmap that goes while d3 is loading leaves no tooltip behind.** The chart loads d3 the first
  time it draws, and a render still waiting for it came back after the chart had gone: it found no
  tooltip and put up a new one at the end of the page, which nothing removed. That was so before the
  wrapper above (the old check was the tooltip's parent). The full unit suite caught it on 26 Nov:
  "nothing is left behind" failed once with eight workers, when d3 arrived between two cases, and
  passed three times run alone, where d3 arrives only after the last case. A render now stops after
  the wait once the chart has gone.
- **Tests:** `heatmapTooltipScope.test.tsx` now disposes the chart, waits for every dynamic import
  to settle (`vi.dynamicImportSettled()`), and fails on any tooltip or wrapper left on the page. It
  failed every time before the change; with either half of the guard taken out it fails again.
- **Text on a floating surface reads 4.5:1 in every theme.** Measured in the browser on 19 Nov,
  the card menu's Delete was 4.35:1 on the floating surface in Dawn Light, 3.71:1 in Orbit Dark and
  4.18:1 in the deck, and the bill calendar popover's overdue amount 3.48:1 on its overdue row in
  Orbit. A toast's title and action took its kind's colour: 2.99:1 for a warning in Dawn, 3.70:1
  for a success title, 4.35:1 for an error, and 3.71:1 for an error in Orbit, with the action's
  hover tint taking each lower (2.60:1 for a warning in Dawn). The active profile in the profile
  switcher was 4.11:1 on its tint in Dawn, and the popover's paid check 3.61:1. Each now takes the
  hue's text token: `--danger-text` for Delete and the overdue amount, `--success-text` for the paid
  check, `--primary-hover`, the azure the app already sets text in, for the active profile, and a
  toast's new `--toast-ink` (`--primary-hover`, `--success-text`, `--warning-text` or
  `--danger-text`) for its title and action. `--toast-accent` keeps the icon, the edge, the
  outline and the hover tint: the icon is a mark, and keeps the status colour as a met circle
  check's mark does. `--warning-text` is new: #a3590c in Dawn (5.26:1 on the surface, 5.0:1 on
  `--bg`) and Orbit's own `--warning` in Orbit. The accessibility pass below sets Dawn's to #9c5416
  (5.69:1 on the surface, 5.40:1 on `--bg`): on the hue's own 12% tint over `--bg`, where a tag
  sets it, #a3590c reads 4.44:1 and #9c5416 4.80:1. Of 75 text pairs measured in the three, 24 were
  under 4.5:1 before and none are after; the lowest is 4.56:1, a success toast's action under the
  pointer in Dawn. The surfaces and their edges did not change.
- **Tests:** `src/__tests__/floatingEdges.test.ts` reads the text colour of every rule inside each
  floating surface (`TEXT_ON_FLOATING`, a scope per surface's stylesheet) with what it is painted
  on: its own background, a band such as the popover's header, or a hover's tint under the text of
  the rule it repaints. It resolves each block that re-grounds a theme, and a toast's kinds, and
  fails on a pair under 4.5:1, on a floating stylesheet with no scope and on a scope that finds no
  text. A toast's icon is listed as a mark, not text. It failed in Dawn, Orbit and the deck before
  the change, and fails again when any one part of it is taken back, when the overdue row's tint or
  the action's hover tint is made stronger, and when a new rule in the card menu's stylesheet is set
  in `--warning`. `src/__tests__/successTextContrast.test.ts` reads the success toast's button
  through `--toast-ink` now, and still fails unless the icon and the edge keep `--success`.
- **The passkey offer is painted like every other floating surface.** The card that offers a
  passkey after a sign-in (`components/PasskeyNudge.tsx`, fixed in the bottom-right corner) was
  styled inline, where `floatingEdges.test.ts` could not read it: it painted `--surface` with a
  `--border` edge, 1.21:1 against the page in Dawn Light and 1.51:1 in Orbit Dark. It now lives in
  `components/PasskeyNudge.module.css` on the floating pair, an edge of 2.24:1 on the page in Dawn
  and 3.52:1 in Orbit. Its place, size, text and buttons did not change.
- **Tests:** `src/__tests__/floatingEdges.test.ts` finds a floating surface by its shadow or its
  edge as well as its z-index, so the section rail's labels, which have neither a z-index nor a
  shadow, are found rather than only listed. Nine rules it now finds are named as not floating (the
  dots of the timeline, the orbit and the not-found page, the toggle's knob, the period orbit's
  buttons and centre, a benchmark's marker and a loan card's pull). It also reads every style
  written in script, JSX style objects, style strings and cssText, and fails on one that positions
  and paints a box unless `INLINE` names it: the heatmap's tooltip and a plan card's badge. With
  discovery as it was, the rail's labels taken off the list, a shadowed popover with no z-index and
  the passkey offer styled inline again all passed; each fails now.
- **The loan form takes focus when it opens, and gives it back.** Its name field had `autofocus`,
  which the browser applies only while a page loads, never to a dialog put on the page later: Add a
  loan and Edit left focus on the button that opened them, behind the dialog. The form now focuses
  its name itself, or the first rate field when "Edit rates" opens it at its rate periods, and when
  it shuts, by Escape, Cancel, the close button or a save, focus goes back to the button that
  opened it (`utils/returnFocus.ts`): the add button, or the card menu's button for Edit. Eight
  other fields in forms opened later still rely on `autofocus`: Bills.tsx:825 (Add bill) and :1017
  (its Add Category), Goals.tsx:420 (add money), :657 (New Goal) and :845 (its Add Category),
  Settings.tsx:1928 (renaming the household), ProfileModal.tsx:80 (Create profile) and
  TwofaChallenge.tsx:89 (the sign-in code). Opened on 19 Nov, Add bill and New Goal left focus on
  their buttons; Tags.tsx already focuses its field itself.
- **Tests:** `src/features/loans/__tests__/loanFormFocus.test.tsx` opens the form for Add and Edit
  from a button and fails unless the name has focus, and unless that button has it again after
  Escape or Cancel; opened at its rate periods, the first rate field must have it, and focus moved
  elsewhere before the form shuts stays there. `frontend/tests/loan-form-focus.spec.ts` (@smoke)
  does the same in the browser with the add button and the card menu's Edit; both failed before the
  change, with focus left on the button.
- **The floating add button sits under whatever opens over the page.** At z-index 1400 it was
  over every dialog's backdrop (1000) and the phone drawer's (99): with the loan form open, a press
  on it opened the Guided Orbit over the form. Measured with `document.elementFromPoint` at the
  button's centre on 19 Nov, a press reached the button through 14 of the 24 things opened by script
  (Add a loan and Edit, Add bill and the bill calendar's day, New Goal, Budgets, Transactions,
  Housing, Portfolio and Retirement, Create profile, the keyboard shortcuts, the phone drawer, and
  Add a loan on a phone). At 90 (`components/Layout.module.css`) it is over the page's own floating
  pieces, the section rail and the passkey offer at 60 and the period bar at 20, and under the
  lowest backdrop, the drawer's and the filter dropdowns' at 99: each of those 14 now reaches the
  dialog, the drawer or the popover's backdrop. The card menu and the profile menu draw no backdrop
  and do not reach the button's corner, so a press there still reaches it; a toast does not reach
  it either.
- **Tests:** `frontend/tests/floating-button-room.spec.ts` (@smoke) opens Add a loan and fails
  unless a press at the button's centre reaches the dialog's backdrop, shuts the form and leaves the
  Guided Orbit shut, and on a 390 x 844 phone opens the drawer and fails while the button is what
  a press there reaches. With the button back at 1400 both fail, and the press alone fails too.
- **Escape shuts Transactions' entry form, and focus goes back to the button that opened it.**
  Reproduced on 19 Nov: with the form open from Add transaction, one Escape and then a second left
  it open, with focus on the add button behind the form (where opening leaves it), in its amount or
  in its description. The form had no Escape at all; Cancel, the close button and a press outside
  were the only ways out. Escape now shuts it as Cancel does, from a field or from the add button,
  and however the form shuts, focus goes back to the button that opened it
  (`utils/returnFocus.ts`). Something open over the form takes the first Escape for itself: a
  dialog, a menu, the keyboard shortcuts, or an (i) panel in the form. Some of those shut on Escape
  without saying so, so the form looks at what is over it as Escape comes in, before any listener
  has had it, and shuts only when nothing was there and nothing spent the key on its way out
  (heard on `window`, which hears it last), and only while Transactions is the page shown. The
  keyboard shortcuts list (`components/KeyboardShortcutsModal.tsx`) now says `aria-modal="true"`,
  as the other dialogs over a backdrop do: without it, "?" over the form and then Escape shut both,
  and the half-filled form was cleared. The loan chart's Escape (`LoansOverview.tsx`) looks for a
  dialog over the page the same way, so it should leave Escape to the list now too; that is read
  from the code, not tested. The form takes focus when it opens since "Every dialog takes focus",
  below.
- **Tests:** `src/features/__tests__/transactionFormEscape.test.tsx` opens the form from the add
  button and fails unless Escape shuts it from the button and from the amount, and unless focus is
  back on the button after Escape and after Cancel. It fails if Escape shuts the form while
  something over it has the key (a dialog that shuts on Escape without saying so, the real
  shortcuts list, an open (i) panel), once a later listener has spent it, or while another page is
  shown, and if a dialog left in the page while shut holds Escape back. Each of its eleven guards,
  taken out, fails at least one case. `frontend/tests/transaction-form-escape.spec.ts` (@smoke)
  does the same in the browser: Escape from the add button and from the amount, and an (i) panel
  and the shortcuts list each taking the first Escape. All four failed before the change; with the
  list not marked modal, the shortcuts case failed with the form shut by the first Escape.
- **Every dialog takes focus when it opens and gives it back when it shuts**
  (`utils/dialogFocus.ts`). A dialog put on the page after it loaded left focus on the button that
  opened it, behind the dialog: `autofocus` works only while a page loads, so the eight fields
  that had it (Add bill and its Add Category, New Goal and its Add Category, Add money, the
  household rename, Create Profile, the 2FA code) never had the cursor, and Tab walked the page
  under the dialog. One helper does both halves now. Opening puts focus on the first field a
  person can type in or choose from (not hidden, disabled or undrawn), or on the dialog itself when
  it has none, which then gets `tabindex="-1"` and no ring round the whole panel
  (`styles/index.css`). Shutting gives focus back through `returnFocus`. `ref={dialogFocus}` is
  for a dialog put on the page when it opens; `dialogFocusWhile(open, () => el)` for one that
  stays on the page, shown by a class: Transactions' entry form, Auto Categorize, Reconciliation,
  the Guided Orbit, and the subscription scan and catalog. A dialog fading in from
  `visibility: hidden` (Auto Categorize) cannot hold focus until its first frame is drawn, so the
  helper tries again for up to ten frames, while the dialog is open and nobody else has moved
  focus. `first` names another start (the loan form's rates; the token reveal's "I've saved it",
  its only way out, which focused itself before). `returnTo` names where focus goes when the
  opener has gone by the time the dialog shuts: Add money and Delete account take their buttons'
  place and make them again, and Create Profile is an item in the profile menu, so focus goes to
  the profile button. 41 dialogs use it. The ones with no field now have a role and a name, so
  focus on them reads something: Dashboard Views, the receipt viewer, the changelog, Take a Tour
  and the bill calendar's day popover; the token reveal is named by its heading, and Take a Tour's
  close button is named Close. Left as they are, each with its own focus: the command bar (its
  input, after its 60 ms open), the setup wizard (its panel and each step's heading), Tags' rename
  (a field that focuses itself), the menus (the card, profile and filter menus), and the phone
  drawer, the spotlight tour and the (i) panels, which are not dialogs. The transaction form's
  `txOpener`, the Guided Orbit's own opener and the loan form's focus code are gone into the
  helper. Not changed here: the subscription scan and catalog stay in the tab order while shut
  (`opacity: 0` and `pointer-events: none`, nothing that takes them out of it), and most dialogs
  still have no Escape, so the spec below shuts those with Cancel or Close.
- **Tests:** `src/utils/__tests__/dialogFocus.test.tsx` (14 cases) covers both shapes: the first
  field, a skipped hidden, disabled or undrawn one, the dialog itself when it has no field, a field
  that focused itself, `first`, `returnTo`, focus moved away before the dialog shut, two rounds of
  a class-shown form, one shut again before focus could move, and a dialog fading in (focus taken
  on a later frame, left where someone moved it, ten frames at most). Each of its twelve guards,
  taken out, fails at least one case. `frontend/tests/dialog-focus.spec.ts` (@smoke, 8 cases)
  opens 36 dialogs on nine pages the way a person does, checks focus is in each, shuts it with
  Escape, Cancel or Close, and checks focus is back on what opened it. With the helper taken out
  all eight fail at their first dialog, focus not going in; with only its giving back taken out,
  all eight fail with focus not coming back. Five more open where the
  browser cannot reach them from the fixture, so a unit test opens each: the sign-in dialog
  (`loginModal.backGesture.test.tsx`), the 2FA step (`TwofaChallenge.test.tsx`), the token
  reveal (`apiAccess.test.tsx`), the bank import preview (`importPreviewIsNotAWrite.test.tsx`)
  and the receipt viewer (`transactionFormEscape.test.tsx`). The scan and the catalog each have
  one that fails if they take focus while shut (`SubscriptionScan.test.tsx`,
  `SubscriptionCatalogModal.test.tsx`). `transaction-form-escape.spec.ts` now expects focus in
  the form once it opens, and types "?" from its close button rather than from the add button
  behind it.
- **A toast's icon and focus rings are drawn in its ink.** Dawn's warning toast drew both in
  `--warning`, 2.99:1 on the toast's surface, under the 3:1 a mark needs (WCAG 1.4.11). Every kind
  now draws them in its ink, the text token its title and action already use, so the five kinds
  read alike: 5.26:1 for Dawn's warning, the lowest of the five kinds in Dawn, Orbit and the
  instrument deck, up to 7.92:1. The edge, the action's outline and its hover tint keep the accent.
- **Tests:** `src/__tests__/floatingEdges.test.ts` no longer exempts the toast's icon (`MARKS` is
  gone): it is measured as every other colour on a floating surface is, and a new case measures
  every focus ring on one at 3:1 in each theme and kind. With the icon and the rings back on the
  accent, the colour case fails in all three themes (the icon at 2.99, 3.70 and 4.35:1 in Dawn,
  3.71:1 in Orbit and 4.18:1 in the instrument deck) and the ring case at 2.99:1 for Dawn's
  warning. `successTextContrast.test.ts` (D1) reads the rules: the icon and the rings on the ink,
  the edge on the accent.
- **The passkey offer stands above the floating add button.** After a sign-in the offer sat in the
  button's corner, and the button (z 90) stood over its Add passkey and Not now (z 60). Measured on
  26 Nov, the button's whole box was inside the offer's: at 1440 x 900 the offer ran 1084 to 1424
  across and 742 to 884 down, the button 1362 to 1418 and 822 to 878; at 390 x 844 the offer ran
  34 to 374 and 686 to 828, the button 322 to 374 and 776 to 828. The offer now reads the two
  values the shell sets for the button (`--fab-offset`, `--fab-size`): its right edge on the
  button's and its bottom 12 px above the button's top, clear of the halo drawn round it (8 px when
  hovered). After: 1078 to 1418 and 668 to 810 on the desktop, 34 to 374 and 622 to 764 on the
  phone; the button has not moved.
- **Tests:** `frontend/tests/floating-button-room.spec.ts` (@smoke, two cases) signs in with the
  offer's flag set and an empty passkey list, saves both boxes and a capture, and fails unless the
  offer ends 8 px or more above the button with its right edge on the button's, and the button is
  its size at its gaps from the edges (56 px at 22 on the desktop, 52 at 16 on the phone). Both
  failed before the change, with the offer's bottom at 884 and 828.
- **Specs: an `isVisible({ timeout })` read as an assertion is an assertion now.** Playwright
  ignores `isVisible`'s `timeout` (deprecated: it returns at once, Playwright 1.64.1's types say),
  so these checks never waited. `housing-crud.spec.ts` asserts the add button with `toBeVisible`,
  and a call in `transactions-crud.spec.ts` whose answer nothing read is gone (the two
  `retirement-crud.spec.ts` empty-state checks are deleted, below). Left as conditions, which they
  are, and listed: the setup wizard's leave confirmation in 13 specs and `form-errors-helpers.ts`
  (Skip always asks today, and the confirmation is up in the same click, so each check is true
  whenever it runs), and in `transactions-crud.spec.ts` four receipt cases and a type-selector
  case that never open what they check for, so their bodies never run.
- **Escape shuts every dialog, and only the one on top** (`utils/dialogFocus.ts`). 18 of the 32
  files using the dialog helper had no Escape. 24 dialogs in 17 files shut on Escape now (16 of
  those 18, and Goals, where only Add money had it): Add bill and its Add Category, New Goal and its
  Add Category, Add account, Add housing, Add holding, the retirement goal, the Budgets and
  Categories dialogs, Dashboard Views, Take a Tour, the changelog, the bill calendar's day popover,
  the bulk Change Category, Change Type and Tags, Recurring's rule, the subscription scan and
  catalog, and the confirm dialog. The helper takes `onEscape`, the same function the dialog's
  Cancel or Close runs, so Escape does what Cancel does and nothing more: the confirm dialog cancels
  and never confirms. The helper keeps the open dialogs in the order they opened, and only the one
  on top hears Escape: in Add Category over Add bill the first Escape shuts Add Category and leaves
  Add bill as it was, the second shuts Add bill. A dialog that hears Escape itself is on that list
  without `onEscape`, so one under it hears nothing (the icon gallery over Add Category). Escape is
  read as it comes in (which dialog is on top, and is an (i) panel, a menu or a modal the helper
  does not know, the command bar, over it?) and acted on as it goes out (did something spend it?),
  the way Transactions' entry form reads it; Escape while an input method is composing is the input
  method's. Not given Escape: the API token reveal, which says why (shutting it before the secret is
  saved loses it, so "I've saved it" stays the only way out), and the 2FA code step, which is a step
  of sign-in, not a dialog; the sign-in dialog around it already shuts on Escape. The dialogs that
  had their own Escape keep it.
- **Tests:** `src/utils/__tests__/dialogFocus.test.tsx` has 11 new cases (25 in all): Escape runs
  `onEscape` and spends the key, for both shapes; Add Category over Add bill shuts first; a dialog
  on top that hears Escape itself keeps the one below open; one that shut itself on the way is not
  shut again; Escape spent inside, an open (i) panel, an open modal the helper does not know (with
  focus in it, and with focus dropped to the page) and a composing input method each keep the dialog
  open; a modal left on the page while shut (`pointer-events: none`, or hidden) does not; and a
  dialog shut or gone hears nothing. Each of its nine guards, taken out, fails at least one case;
  the three that need `onEscape` failed before it existed. `ConfirmDialog.test.tsx`: Escape resolves
  the confirm false and never runs its work; it fails with the confirm dialog as it was.
  `frontend/tests/dialog-focus.spec.ts` (@smoke, 8 cases) opens again each of the 24 dialogs it
  shuts with Cancel or Close and shuts it with Escape, so all 37 of its round trips end with an
  Escape and focus back on what opened the dialog; Bills adds the nested case (Escape shuts Add
  Category with Add bill still open and focus on its Add Category button, then Add bill with focus
  on Add bill), Categories shuts Add Category with Escape, and Loans checks the loan count is the
  same after the confirm's Escape. With the helper's Escape listener taken out, all eight fail, each
  at its first dialog wired here.
- **A shut subscription scan or catalog is out of the tab order.** Both stay on the page while
  shut, faded to nothing (`opacity: 0`, `pointer-events: none`), and Tab walked into them:
  measured on 26 Nov with nothing open, Tab stopped 126 times in the shut catalog and once in the
  shut scan (its Close) on Bills, and once in the scan on Import. Each is `inert` while shut now,
  as the Guided Orbit and the command bar are, so neither Tab nor a screen reader finds it. A probe
  of every page (21 page views, 104 dialog elements, nothing open) found no other shut dialog Tab
  could reach before or after: Transactions' entry form and Reconciliation are `display: none`
  while shut, Auto Categorize is `visibility: hidden`, and the Guided Orbit and the command bar
  were already inert. Only the overlay around each dialog changed; what the scan shows is as it
  was.
- **Tests:** `SubscriptionScan.test.tsx` and `SubscriptionCatalogModal.test.tsx` each fail unless
  the overlay is inert while shut and not while open; both failed before the change.
  `frontend/tests/dialog-focus.spec.ts` has a ninth case (@smoke): Tab through Bills, its
  Subscriptions tab and Import, from the top until focus comes round again, never stops inside a
  dialog. Before the change, and again with the two `inert` lines taken out, it failed on Bills
  with 127 stops in the shut dialogs (126 in the catalog, the scan's Close).
- **After "I've saved it", focus goes to the token's name field.** The reveal gave focus back to
  what opened it, Create token, which is disabled while the token is made and again once the name
  is cleared, so focus dropped to the page and Tab started over from the top. It goes to the name
  field now, where the next token starts (`returnTo`, which `utils/dialogFocus.ts` now also uses
  when the opener is still there but cannot take focus).
- **Tests:** `src/features/__tests__/apiAccess.test.tsx` creates a token from a focused Create
  token, acknowledges it and fails unless focus is on the name field; before the change focus was
  on `<body>`.
- **Specs: five cases that never ran say so.** In `transactions-crud.spec.ts` four receipt cases
  look for the receipt viewer, which no transaction in the e2e fixture can open (none has a
  receipt), and the type-selector case looks inside the entry form without opening it. Their
  bodies never ran, and round 7's full run counted all five as passed. Each is `test.fixme` now
  with its reason as an annotation, so the report lists them as skipped.
- **CHANGELOG: the dialog line is two sentences.** "Dialogs open with the cursor inside, keep Tab
  inside them, close with Escape, and put you back on the button that opened them. The Quick add
  button no longer sits on top of an open dialog." It replaces a line that listed dialogs by name
  and said Escape closed only Add transaction. The passkey offer's place above the add button stays
  here only.
- **Escape has one path: the dialog helper's.** The 14 dialogs and forms that still heard Escape
  themselves hear it through `onEscape` now: the loan form, the keyboard shortcuts list, Auto
  Categorize, Reconcile, the import preview and the sign-in dialog (each listened on the whole
  document), Create Profile, the icon gallery, the period picker, the Guided Orbit, Transactions'
  entry form, and three forms that open in place (Add money, a profile's rename, Delete account's
  confirmation). With the shortcuts list ("?") open over the loan form, one Escape shut both,
  because the form heard Escape at the document whatever was over it. It shuts only the list now,
  and the next Escape the form. The receipt viewer, which had no Escape, shuts on it too. The
  command bar, the setup wizard and the menus keep their own.
- A form that opens in place (`inPlace`) is not over the page: it takes Escape only while focus is
  in it. The 2FA step is in place with no `onEscape`, so Escape goes on to the sign-in dialog
  around it. A modal the helper does not know holds Escape only while it has a box, so one left on
  the page while shut holds nothing. Transactions' own two-step listener and its page check are
  gone: the helper reads Escape the same way, and a dialog on a page not shown is not drawn, so it
  is never on top.
- **Tests:** `src/utils/__tests__/dialogFocus.test.tsx` has two new cases and one changed (27 in
  all): a form open in place takes Escape only with focus in it; a step in place with no
  `onEscape` passes Escape to the dialog around it; a modal with no box holds nothing. All three
  failed before the change. `transactionFormEscape.test.tsx`: the receipt viewer shuts on Escape
  (it failed before), and the case for another page now hides the page as the shell does (it fails
  with the helper's drawn check taken out). `IconPicker.test.tsx`: Escape closes the gallery and
  not the dialog under it (it fails with the gallery's `onEscape` taken out).
  `loginModal.backGesture.test.tsx` and `importPreviewIsNotAWrite.test.tsx` send Escape as a key
  press does, bubbling up to the window. `frontend/tests/dialog-focus.spec.ts` has a new @smoke
  case: "?" over Add a loan and over Add transaction, then Escape shuts only the list and puts
  focus back on the button it was opened from, and the next Escape shuts the dialog. On the code
  before the change it fails at the loan form, where the first Escape shut both.
- **Tab stays inside the dialog on top** (`utils/dialogFocus.ts`). Measured on 26 Nov before the
  change, Tab walked out of all 34 dialogs that open over a page (27 of them onto Quick add), and
  Shift+Tab from each one's first stop walked out of all 34 too. The helper now steps in at the
  edges only: Tab on the last stop goes to the first, Shift+Tab on the first goes to the last, and
  from outside the dialog (the page behind it, or the dialog itself) Tab goes in at the edge it is
  heading for. Between stops the browser moves focus as it always does. A stop is a control Tab
  can reach that is not disabled, inert or hidden, and a group of radios is one stop (the checked
  one, or the first). A dialog with nothing to stop on keeps focus on itself. Only the dialog on
  top keeps Tab (Add Category over Add bill), never a form open in place, and never a dialog on a
  page not shown. Tab is left alone with Ctrl, Alt or Meta held, while an input method is
  composing, once something has spent it, and while focus is in a layer opened over the dialog:
  an (i) panel, a menu, the command bar or a running tour's card (`data-tour-card` in
  `Spotlight.tsx`). The command bar keeps its own keys and keeps Tab in itself from its own
  keydown, with the helper's `keepTabIn`. Known gap: a cross-origin frame (the sign-in captcha)
  sends no keydown out, so Tab from inside one is the browser's.
- **Tests:** `src/utils/__tests__/dialogFocus.test.tsx` has 21 new cases (48 in all): the wrap at
  both edges, nothing done between stops, a dialog with no stop, Tab from the page behind and from
  the dialog itself, from inside past either edge, disabled, out-of-order, undrawn, hidden and
  inert controls passed over, one stop per radio group, the top dialog only, no Tab kept in a form
  open in place or a dialog on a page not shown, modifiers and composing, a Tab spent inside or
  with the dialog shut on its way, and each of the four layers. Each of the 28 guards and branches,
  taken out, fails at least one case. `spotlightDialogTab.test.tsx` renders the real tour over a
  dialog: Tab from End Tour stays the browser's, and it fails with `data-tour-card` taken out.
  `frontend/tests/dialog-tab-trap.spec.ts` (@smoke) opens each of the 34 dialogs, presses Tab
  once per stop and three times more, then Shift+Tab once from the first stop, and checks focus
  stays inside each time; each dialog is a soft check, so a run names every dialog that leaks.
  On the code before the change all 34 failed both ways (a wrangler drop in the full run cut off
  Categories and Budgets, which failed its six alone). Its seventh case Tabs to the (i) in Add
  transaction: the panel opens on focus, Escape shuts it with the form still open, Enter pins it
  and Enter shuts it, and Tab goes on inside the form.
- **The holding merge question has three answers: Merge, Add separately and Cancel.** Adding a
  buy of a ticker the profile already holds asked one question with two buttons, and Cancel meant
  "add it as a holding of its own", so Escape or a click outside saved a second holding. Cancel,
  Escape and a click outside now save nothing and leave the form as it was typed (the form's
  `NOT_SENT`), Add separately adds the holding of its own, and Merge merges as before. The
  question ends "Add separately keeps it as a holding of its own." in place of "Choose Cancel to
  add it as a separate holding." `core/confirmStore.ts` has `showChoice`, which asks with a third
  button (`alternativeText`) between Cancel and Confirm and answers 'confirm', 'alternative' or
  'cancel'; `showConfirm` answers true or false as before.
- **Tests:** `holdingForm.test.tsx` asks the question in the real dialog. Escape saves nothing
  and keeps the shares, price and date as typed; before the change it saved a second holding
  (shares `[10, 2]` where `[10]` was expected). A click outside and Cancel do the same. The
  buttons read Cancel, Add separately, Merge, and Add separately adds the holding. With the Cancel
  line taken out of `holdingForm.ts`, Escape and Cancel merge (`[12]`) and both cases fail.
  `pagesFollowWrites.test.tsx`, which answers deletes with yes, answers the merge with Merge.
  `confirmStore.test.ts` checks the three answers and that a plain confirm has no third button,
  and `ConfirmDialog.test.tsx` the third button's place and that Escape answers 'cancel'.
- **Escape during a tour ends the tour and nothing under it.** Measured on 26 Nov: with the
  Transactions tour started from Take a Tour and the shortcuts list opened with "?", one Escape
  ended the tour and shut the list. Take a Tour is a dialog, so the dialogs' Escape was listening
  before the tour's, shut the list first, and the tour's listener does not ask whether Escape was
  spent. The tour is drawn over the page: its overlay is z-index 10000, the dialogs 1000 to 9999
  (the command bar and the Guided Orbit 2000), and only the icon gallery and Take a Tour match
  it (Take a Tour shuts as the tour starts). So the tour is the one on top.
  `Spotlight.tsx` takes Escape first now, as it comes in at the window, ends the tour and keeps
  the key from the rest, so a dialog, a menu or the command bar under the tour stays open for the
  next Escape. Its other keys are as they were.
- **Tests:** `spotlightDialogEscape.test.tsx` renders the real tour over a dialog whose Escape
  listens first: one Escape ends the tour and leaves the dialog open, the next shuts the dialog;
  and a layer that shuts on any Escape the page hears (as the command bar does) stays open. With
  the tour's new listener taken out both fail, and without its `stopPropagation` the second does.
  `frontend/tests/dialog-focus.spec.ts` has a new @smoke case doing the measured steps; on the
  tour as it was it fails where the list should still be open.
- **Specs: two cases that checked nothing are gone, and one checks a real change.**
  `retirement-crud.spec.ts` loses both empty-state cases: Retirement renders nothing with the test
  id `empty-state`, so they passed whatever the page showed. In `transactions-crud.spec.ts`,
  "should highlight expense type when selected" read the `active` class without opening the entry
  form, and asserted only when it found it, which it never did (the class is the CSS module's
  hashed name, never a bare `active`). It now opens the form, picks Income, checks Expense is not
  highlighted, clicks Expense and checks it is. With the highlight taken out of `Transactions.tsx`
  it fails after the click, and with Expense always highlighted it fails before it.
- **CHANGELOG: the dialog line says Tab stays inside.** Its first sentence gains "keep Tab inside
  them" (the entry above quotes the whole line), and it is still two sentences. "Escape shuts every
  dialog, and only the one on top" and its tests entry ran past 100 columns and are rewrapped; their
  words are unchanged.
- **No extra-payment label stands on the loan's line.** A label above its mark and to the left of it
  was placed at the mark's height, where the line has not yet come down to the mark, so the line ran
  through it. The review's sweep (`LoanPayoffChart` in jsdom: the boat with one extra payment at
  each month, three amounts and five widths from 308 to 900 px, and a mortgage with three extras
  close together) found 185 such labels, every one left of its mark; the boat's payment 46 was
  crossed at every width. An above place now rises to stay 3 px over the line where it runs highest
  across the label, as an under place stays 3 px under where it runs lowest, and stays inside the
  chart; one with no room there moves on to the places under the line. The same sweep now finds no
  crossing. A label is still left off only when no place fits: none in the boat's sweep, and in the
  mortgage's 360 clusters 84 where 62 were before. Of the 24 newly left off, 17 sit in clusters
  around today (payment 42), whose raised places run into the Today pill or the glow while the
  places under are taken by their neighbours, and 6 near the end; 2 came back. The sweep also counts
  101 labels across today's dashed line, 100 before; that line is not part of this change.
- **Tests:** `src/features/loans/__tests__/loanPayoffChart.test.tsx` draws the boat with an extra
  payment at 46 at 308, 426, 494, 640 and 900 px, and with one at each month at 308, 494 and 900 px,
  and fails on any label the line runs through and on any of those payments left unlabelled. All six
  cases failed before the change.
- **A figure in the loan chart's readout never breaks inside.** At 320 px the chart's box holds 242
  px, and the readout's two equal halves gave each figure 113: €175,923.83, 118 px wide, broke after
  the 8 (measured on 19 Nov on the demo's Investment Property Loan), and the e2e suite's loan of
  1,250,000 broke at 360 px too. A figure no longer wraps (`white-space: nowrap` in place of
  `overflow-wrap: anywhere` in `features/loans/Loans.module.css`), and below 286 px of box, what two
  seven-figure amounts and the 16 px between them need (€1,182,363.57 is 135 px at 18 px), the
  readout has one figure to a row. Windows of 320, 340 and 360 px now show one to a row, 390 px
  keeps its two equal halves, and nothing wraps or leaves the box at any of them.
- **Tests:** `frontend/tests/loan-chart.spec.ts` sweeps the open chart from 1440 down to 360 and 320
  px, fails on a figure on two lines or anything past the box, and counts one figure to a row at 320
  px and two at 390 px; it failed at 360 px before the change.
- **The heatmap's day detail keeps its edge where the dialog check can see it.** A click on a day
  in Analytics' heatmap opens a dialog whose box was styled inline in `features/Analytics.tsx`, so
  `dialogEdges.test.ts`, which reads the CSS modules, never saw it. Its backdrop and box now live in
  `features/AnalyticsPage.module.css` as `.day-backdrop` and `.dialog`, with the same values,
  `border: 1px solid var(--border)` included; the day's rows and its Close button keep their inline
  styles. Measured on 19 Nov at 1440x900 on the latest day with spending, before and after the move
  (not one pixel changed): in Dawn Light the white box stands 2.81:1 on the page the 30% backdrop
  dims beside it, and its edge, #dde4f5, 2.21:1. In Orbit Dark, Analytics sits in the deck, whose
  `--card-bg` and `--border` are #11141a and #21262d: the box measures 1.04:1 against the dimmed
  page beside it and its edge 1.25:1.
- **Tests:** `src/__tests__/dialogEdges.test.ts` covers the day detail: its `.dialog` must paint a
  background with a visible border, and `Analytics.tsx` must use it.
  `src/__tests__/floatingEdges.test.ts` lists it in `NOT_FLOATING` as a dialog, which that test
  leaves to `dialogEdges.test.ts`.
- **Every dialog's edge is measured, in every theme.** "Every dialog has a visible edge", above,
  gave each dialog an edge but no number for it, and a dialog opens over a backdrop that dims the
  page, so its edge has to stand against the dimmed page, not the page at rest. Measured on 19 Nov
  at 1440x900, 2 px outside each dialog's edge (the median of nine points along it), on the 19
  dialogs a script could open: in Orbit Dark the `--border` edge, #26324f, stood 1.54 to 1.59:1
  beside the dialog, and the subscription scan's and catalog's tinted edge 2.06 and 2.09:1; in the
  deck, Analytics' day detail and Portfolio's Add Holding stood 1.24 and 1.34:1. The card-coloured
  box itself stands 1.08 to 1.2:1 on the dimmed page in both, so nothing marked where a dialog
  ended. A new token, `--border-dialog`, carries the edge and is set where each theme sets its
  grounds, at the floating edge where that clears the numbers: #5b698c in Orbit and #5e656d in the
  deck. After the change the edge stands 3.59 to 3.69:1 beside the dialog in Orbit (4.13 and 4.2:1
  tinted) and 3.36 and 3.45:1 in the deck, and 3.07 and 3.12:1 on the dialog's own surface. At full
  size it reads as a 1px line, not a frame, on the largest of them too (Add a loan, Add
  Transaction). Dawn Light could not take its floating edge: its 40% navy backdrop dims a white card
  to a grey that #a1a9bd matches at 1.07:1. A 2:1 edge against that grey is either light or
  near-black, and a near-black line round a white box is a frame, so Dawn's `--border-dialog` is
  #e0e6f6, the first step past `--border` (#dde4f5, 1.98:1) that clears 2:1 against every ground
  under every dialog backdrop in use: 2.02:1 at worst, and 1.25:1 on the white surface, a hairline.
  In the browser the old edge already stood 2.08:1 or more, and the change is small: the weakest is
  now 2.18:1 (Add a loan, Add Retirement Goal). In Dawn the white box, 2.72 to 5.74:1 on the dimmed
  page, is what separates a dialog from the page, not the line. Analytics' day detail opened over
  its own 30% black, which left the page light enough that no edge short of white cleared 2:1 beside
  it (#e0e6f6 measures 1.68:1 against a white card under it). Its `.day-backdrop` now takes
  `--modal-overlay`, as the feature pages' dialogs do, so the page behind it dims more: to Dawn's
  40% navy and to the deck's 72% near-black. Beside its edge in Dawn: 2.08:1 before, 2.46:1 after.
  Sign-in and Create Profile are painted in the sidebar's navy in both themes and keep their own
  edge where it passes. In Dawn their 22% mix of `--sidebar-text` drew #2a3144, 2.5:1 beside Create
  Profile in the browser (2.97:1 at worst against the grounds) and 1.48:1 on the navy, so
  `--border-dialog-sidebar` keeps that colour there. In Orbit it drew #282f40, 1.46:1 beside the
  dialog, and the token takes the floating edge instead: #5b698c, 3.57:1 beside and 3.6:1 on the
  navy. They need a token of their own because `--border-dialog` would draw a near-white line on
  navy in Dawn. The guided entry sheet (`GuidedOrbit .sheet`), the subscription scan and the catalog
  keep their tint of `--primary`, now mixed into `--border-dialog`. 26 border declarations changed,
  one per stylesheet, and the day backdrop; no surface, radius, shadow, spacing or layout did. Not
  opened by script, and covered by the stylesheet test only: the changelog (Settings' View Changelog
  was not reached), the guided entry sheet, sign-in, API access's token reveal (cloud only), the
  import preview (cloud connected sources), Add Recurring and Dashboard Views.
- **Tests:** `src/__tests__/dialogEdges.test.ts` fails when a dialog surface it covers draws its
  edge with anything but `var(--border-dialog)`, or, for sign-in and Create Profile,
  `var(--border-dialog-sidebar)`. It reads every backdrop in the stylesheets that hold a dialog,
  resolves `var(--modal-overlay)` per theme, and fails when Dawn, Orbit or the deck sets no
  `--border-dialog` of its own, or one under 2:1 (light) or 3:1 (dark) against any of its six
  grounds dimmed by any of those backdrops, or under 1.2:1 or 2:1 on its `--card-bg` and
  `--surface`; and when a theme's `--border-dialog-sidebar` fails the same numbers beside the navy
  dialogs or on `--sidebar-bg`. Taken out one at a time, each of these fails one test: the token in
  `AccountsPage`'s modal, the deck's token, Dawn's value (put back to #a1a9bd), the day backdrop
  (put back to 30%), Create Profile's token (put back to its own mix) and Orbit's
  `--border-dialog-sidebar`.
- **The unused `PeriodNavigator` and Budgets' unused dropdown rules are deleted.**
  `components/Dashboard/PeriodNavigator.tsx`, a month and year picker with arrows either side, and
  its stylesheet lost their last importer when `PeriodBar` took their place on Dashboard in #316
  (`784034d6`). Nothing in `frontend/src`, the e2e specs, the tours or the scripts referred to them,
  and the component set no `data-tour` or `data-test-id`. `BudgetsPage.module.css` kept
  `.dropdownWrapper`, `.dropdown`, `.dropdownItem` and its hover, which `Budgets.tsx`, the
  stylesheet's only importer, never uses. The floating pair the entry above gave both dropdowns goes
  with them, and so do their two rows in `src/__tests__/floatingEdges.test.ts`;
  `cssModuleReferences.test.ts` and `cssModuleNaming.test.ts` pass without them.
- **The rest of Budgets' unused month and year control is deleted.** Budgets picked its month and
  year in a control of its own until `PeriodBar` took its place in #316 (`784034d6`), and
  `BudgetsPage.module.css` kept its rules: `.month-selector`, `.month-display`, `.monthBtn` and
  `.yearBtn` with their hover and minimum widths, `.selected` and `.overlay`, two `.budget-summary`
  rules for the same selector and display, and the phone-width `flex-wrap` for the selector, 67
  lines in all (`.month-display` was not used as a class even before #316). `Budgets.tsx`, the
  stylesheet's only importer, looks none of them up, and its two computed lookups return only
  `status-*` and `chartStatus*` names. `month-selector` is still the `data-test-id` that `PeriodBar`
  puts on Budgets' period bar for the e2e specs, an attribute and not a class, and `.monthBtn` in
  `PeriodOrbit.module.css` is that component's own. `cssModuleReferences.test.ts`,
  `cssModuleNaming.test.ts` and `core/__tests__/cssModuleHygiene.test.ts` pass without them.
- **The unused `components/BulkActions/` tree is deleted.** Its `BulkActionBar`, `BulkCategoryModal`
  and `BulkTypeModal`, with their stylesheets, had no importer anywhere in the repository;
  Transactions uses `components/BulkActionBar.tsx`. The 2026-07-23 integrity audit
  (`docs/audits/2026-07-23-code-and-data-integrity-audit.md`) listed the tree as superseded, to
  remove once nothing referenced it.
- **Saving the badge record no longer makes Dashboard, Progress and About this space read their
  settings again.** The badge store (`frontend/src/core/achievementsStore.ts`) keeps the unlocks
  and dismissed advice cards in the settings under `achievements` (`achievements:<profile>` in
  local-first) and saves them with `PUT /api/settings` after every evaluation that earns a badge.
  `apiFetch` bumped the `settings` counter for it like any settings write, so the circles
  (`core/guidance.ts`, which follow `settings` and `portfolio`) asked for `GET /api/settings` and
  `GET /api/portfolio/holdings` again on the next show of Dashboard or Progress, and About this
  space for its settings on the next show of Settings, though none of them reads that key. Release
  case `s04-import.spec.ts` 4.2 (cloud) failed on it whenever the evaluation that follows the
  case's account arrangement landed after Dashboard was hidden: its last check saw those two GETs
  on showing Dashboard. `invalidateForRequest` (`core/dataVersions.ts`) now takes the request body
  from `apiFetch`, and a write to `/api/settings` whose body is a JSON object holding only keys in
  `SETTINGS_ONLY_THEIR_STORE_READS` (`achievements`, a `:<digits>` suffix ignored) bumps nothing.
  Any other key in the same body, a body that is not a JSON object, an empty object, or any other
  settings route bumps `settings` as before. The list fails safe: a key missing from it costs a
  refetch, never a stale page. Guards: `core/__tests__/dataVersions.test.ts` (the three badge-key
  shapes bump nothing; mixed keys and unreadable bodies still bump),
  `core/__tests__/apiFetch.test.ts` (both storage modes, through `apiFetch`) and
  `core/__tests__/guidanceStore.test.ts` (the circles on Dashboard read neither settings nor
  holdings after a badge save, and read settings after a currency save). All six fail without the
  change.

- **The circles follow a save of the retirement plan.** They work invested money out with the
  plan's safe withdrawal rate, read from `retirement_settings` in `GET /api/settings`. The planner
  saves the plan with `PUT /api/retirement/settings` (worker/src/routes/retirement-goals.ts, and
  `/retirement/settings` in the local router), which bumps the `retirement` counter, while
  `useGuidance` (`frontend/src/core/guidance.ts`) followed only `settings`, `portfolio` and the
  profile. Dashboard and Progress kept the rate they first read until another settings or
  portfolio write, or a profile switch. Badge saves had refreshed it by accident until the fix
  above. `useGuidance` now follows `entityVersion('retirement')` too. It does not follow
  `retirement-goals`: a goal holds no part of the plan. The planner is the only other reader of the
  plan and applies its own save's answer. Guard: `core/__tests__/guidanceStore.test.ts` "follows a
  retirement plan save, and not a retirement goal write" fails without the change ("expected 4 to
  be 3").

- **A badge refresh asked for while an evaluation runs gets one more evaluation.**
  `refreshAchievements` (`frontend/src/core/achievementsStore.ts`) handed a call for the profile
  whose evaluation was running that same running evaluation. AchievementsHost asks 1.2 s after a
  write, so a write that landed after the running evaluation had read its lists (a second
  `POST /api/accounts`, say) got an answer from before it, and nothing evaluated again until the
  next write. The snapshot that Getting started, the circles and Progress read kept the old
  account list, and a badge the write earned waited for the next write. The badges' half shipped
  in 5.17.4. The setup wizard's done step (`OnboardingWizard.tsx` `loadNextSteps`) awaits
  the same call to count what was just imported. Now such a call gets one further run, started
  when the running one ends (settled or rejected). Every call made meanwhile shares it, and a call
  during the further run queues one more after it, so asks fold and never loop. If another profile
  is active when the running one ends, the further run is dropped and answers `[]`; the switch's
  own refresh evaluates the new profile, as before. Guards in
  `core/__tests__/achievementsStore.test.ts`, "a refresh asked for while an evaluation is
  running": the running evaluation is held on its settings read, the accounts change, and a
  refresh is asked for. Without the change the snapshot ends with `['Rainy day']` instead of
  `['Rainy day', 'Holiday']`, and the fold case sees one settings read instead of two. Two more
  cases pin that a switch drops the old profile's further run and that a run nobody asked again
  during starts nothing. Main has the same change as #672, whose case checks that a budget added
  mid-run earns `first-budget`; the merge keeps both cases here, and this entry stands for both.
  No line in CHANGELOG.md: it had one under Fixed ("Getting started sees an account you add a
  second or so after another change straight away"), but Getting started ships for the first
  time in this release, so no one saw it wait, and the badges' half has its line under 5.17.4.

- **A month that has not begun is not tracked** (`shared/trackedMonths.ts`,
  `core/achievements/evaluate.ts`, `core/achievements/review.ts`). `trackedMonthsOf(dates, today)`
  leaves out every month after `today`'s, and the badges' evaluation passes its own today. So
  `evaluation.trackedMonths`, and everything that reads it, holds no month still to come. Three
  entries dated in December, put in early in October, had made December a tracked month. The
  prints, which read that list, started a plate there ("1 of 12 months", "Eleven more tracked
  months in a row finish it."), as the phase 4 review found.
  - What changes for the badges: each counts months only up to this one. That covers One month,
    A quarter, Half a year, A year and Two to Twenty years (months in a row); Saver x3, Saver x6
    and A perfect year (saving months); Named everything, Reconciled and The full picture (their
    first such month); The comeback (runs of months); Every month of a year; and the average
    monthly spending that Rainy day measures a goal against. A badge reached through a month
    still to come could be earned early and dated to that month; now it waits for the month.
    Badges already earned stay earned, as the unlock records only add.
  - Unchanged: the streak, which counts back from this month; Held the line, Clean sweep and Six
    months under, which read finished months only; and First entry and the entry counts, which
    count entries, not months. Getting started and the circles already stopped at this month
    (`trackedMonthsInYearWindow`, `windowMonths`).
  - The year in review counts its tracked months the same way; its totals still hold every entry
    dated in the year.
  - Guard: `core/__tests__/trackedMonths.test.ts` "a month that has not begun" fails without the
    change, for the badges, the prints and the year in review each.
  - Main shipped the same fix in 5.17.5 as #675, with its own filter in `evaluate.ts` and
    `review.ts`. The merge of 5.17.5 keeps this branch's `trackedMonthsOf(dates, today)` in their
    place, so the rule lives in one file, and #675's cases in `evaluate.test.ts` and
    `review.test.ts` pass on it. Its CHANGELOG.md line is the one under 5.17.5, so this entry has
    no line of its own there.

- **The restaurant and dining rules give the default Eating out.** In
  `shared/bankImport/categoryRules.ts` the Croatian `Restaurant` rule and the Worldwide `Dining`
  rule now give `Eating out`, the default this branch puts in place of Food, with
  `formerly: ['Restaurant']` and `formerly: ['Dining']`. A newcomer's first import offered either
  name as a new category beside the default; it now files those rows under Eating out. A space that
  has a category under the old name keeps getting the rule's rows there, through
  `ruleCategory(rule, categoryNames)` as #673 set up, and each rule keeps to its own old name: the
  Croatian rule never files under a space's Dining, nor the Worldwide one under its Restaurant.
  Keywords are unchanged, so the Worldwide rule's `cafe`, `coffee` and `starbucks` rows go to
  Eating out as they went to Dining. No migration, and no stored category is renamed.
  - Stored copies: `frontend/src/core/bankImport/earlierBuiltInRules.ts` gains `CROATIAN_5_17_5`
    and `WORLDWIDE_5_17_5`, each group's built-in rules as 5.17.4 and 5.17.5 shipped them (git
    show `v5.17.5`, unchanged since `v5.17.4`). `loadCategoryRules` reads a stored set equal to
    either as the group's rules now, so a copy of them runs the fold and the mapping prompt sees no
    edit.
  - Tests: `ruleFormerNames.test.ts` "restaurants and takeaways" (Eating out in a default space,
    the old name in a space that has it, never the other rule's old name);
    `ruleCategoryNames.test.ts` drops `Restaurant` and `Dining` from the general names and lists
    them as retired, so a rule that gives either again fails; `earlierBuiltInRules.test.ts` loads
    the two 5.17.5 fixtures (`__tests__/fixtures/built-in-rules-*-v5.17.5.json`, written from
    `git show v5.17.5`) as the rules now and files a restaurant and a pizza under Eating out
    through them; `importFlow.ruleCategoryNames.test.ts` (local-first) and
    `worker/test/import-rule-category-names.test.ts` (the Bank Imports tab on the Worker and
    `POST /api/v1/import`) file a made-up restaurant line under Eating out with no new category,
    and under Restaurant in a space that has it. Without the change every Eating out case fails;
    the two import cases for a space that has Restaurant pass before and after, as the guard that
    the fold keeps it. `categoryGroups.test.ts` expects Eating out for `UBER EATS`.

- **All time no longer resolves to January 1970, and this year's annual PDF stops at the current
  month.** `toYYYYMM` (`frontend/src/utils/period.ts`) gives a range its start month, and All time
  (`fromPill('all')`) starts on `1970-01-01`, a stand-in for everything. Every page that shows one
  month takes its month from `toYYYYMM(period())`, so on All time: Settings > Exports seeded its
  year with 1970, and as the Year select only offers years with transactions it showed this year
  while Generate made `annual-report-1970.pdf` with every figure at zero (found on dev 2abb0d32, 19
  Nov); Dashboard's `focus()` asked for `/api/analytics/sankey?year=1970&month=1` (Cash flow said
  "No flows for All time yet.") and the deck's heatmap for `/api/analytics/daily-heatmap?year=1970`,
  linked "1970 →" (`getDashboard` sends `all=true` and was right); Budgets read
  `/api/budgets/zero-based?month=1970-01`, every figure zero, under "Copy December 1969 Budgets" and
  "From December 1969 Expenses", which post year 1970 and month 1; and the bill calendar drew
  January 1970 from `/api/bills/calendar?year=1970&month=1`. `toYYYYMM` now resolves All time to the
  month its range reaches, the current month. A year and every other range keep their start month,
  so Year to date still opens Budgets on January. Separately, `components/PeriodOrbit.tsx` opened
  its custom range on the range in focus, so on All time it offered `1970-01-01 → <today>` and Apply
  made a custom range labelled "1 Jan 1970 – 19 Nov 2026". It opens empty on All time now; a custom
  range and the other pills still open on their own dates. In `Reports` (`features/Settings.tsx`), a
  seeded year the Year select does not offer, one without transactions, also split the picker from
  the report: `year()` falls back to the current year, which `availableYears` always holds, and both
  the select's `value` and `handleGenerate` read it. New `utils/reportSpan.ts`: `annualSpan(year)`
  is the whole year for any year but this one, and January to the end of the current month for this
  one. `generateAnnualPdf` (`core/storage/clientPdfReports.ts`) reads that span, draws that many
  months in the chart and the table, skips a row outside it, and its subtitle says
  `January to November 2026, so far`; Settings shows `2026 so far: January to November.` under the
  Year select for Annual and for Monthly with All Months (`data-test-id="report-so-far"`). Looked at
  and left alone: Tags reads All time from 1970-01-01, which is everything, and its monthly series
  has only months with entries; Transactions and Dashboard's own totals and charts already skip All
  time's range; the Tax and P&L summaries total by category with no months, and still read this year
  to 31 December; the Worker's text-only `/api/reports/annual-pdf` is untouched. Guards:
  `utils/__tests__/period.test.ts` (All time resolves to its last month; a year, Year to date and
  Last 90 days keep their first), `features/__tests__/allTimeFocusMonth.test.tsx` (on the real All
  time, Dashboard asks for this month's cash flow and this year's heatmap and links it with this
  year, Budgets reads this month and names last month on both buttons, the bill calendar reads this
  month), `components/__tests__/periodOrbitRange.test.tsx` (All time opens the custom range empty
  with Apply off; a custom range and Last 30 days still open on their dates),
  `utils/__tests__/reportSpan.test.ts`, `features/__tests__/reportsYear.test.tsx` (All time makes
  this year's report and opens the monthly on this month; a year without data gives a picker and a
  report that agree; the hint) and `core/storage/__tests__/annualPdfSpan.test.ts` (cloud mode: the
  request stops at the end of this month, the chart draws that many months, a row outside the span
  is left out, a past year reads to 31 December). Each guard fails with its change taken out; the
  year and the other ranges in `period.test.ts`, and the custom range and Last 30 days in
  `periodOrbitRange.test.tsx`, are controls that pass either way.

- **Dashboard asks for the holdings once, not twice.** Two readers on Dashboard need
  `GET /api/portfolio/holdings`: the deck's portfolio list (`components/Dashboard/OverviewDeck.tsx`)
  and, since #620, the circles (`core/guidance.ts` `loadInputs`, for invested money). Each follows
  the `portfolio` counter and asked for itself, so every portfolio write, resume, reconnect, profile
  switch and next show of Dashboard sent the request twice. Release cases s02 2.5 (cloud: "showing
  dashboard after the write refetches /api/portfolio/holdings once", received 2) and s02b 2.15
  (cloud: "showing dashboard: no endpoint fetched twice", `/api/portfolio/holdings x2` after a
  reconnect) failed on it on main 343da5a8; local-first passed, as it counts nothing.
  `dataVersions.ts` has a new `sharedRead(endpoint, scope, tags, read)`: a reader asking the same
  endpoint for the same scope while none of `tags`' counters has moved gets the answer already asked
  for, and the next write, resume or reconnect asks again; a failed read is forgotten, and one answer
  is kept per endpoint. `core/portfolioHoldings.ts` `householdHoldings()` reads the holdings through
  it, scoped by storage mode, `profileReadScope()` and the profile version, and both readers use it.
  The circles now read the household's list, as the deck does, and pick the active profile's rows by
  `profile_id` (`holdingsOf` already did). Guards:
  `features/__tests__/dashboardHoldingsReadOnce.test.tsx` mounts Dashboard with the real circles
  (dashboardFollowsWrites.test.tsx leaves them out) and counts one read on mount, after a write,
  after a resume, on the next show, after a profile switch, and a third after a second write; all
  six fail without the change (2, 4, 4, 2, 4 and 6 reads). `core/__tests__/dataVersions.test.ts`
  covers `sharedRead` itself: one read for two readers, a new one after a write or a resume, none
  after a write to another entity, none shared across scopes, a failed read forgotten, and no
  tracking of the counters it reads.

- **Release case s02b 2.17 no longer pins local-first recurring rows and subscriptions as carrying
  no category.** Its `test.fail(m.kind === 'local', ...)` said local-first `recurringList` and
  `billsList` return the stored rows with no `category_name`/`category_color`. #606 (5b4a4d91, 8 Oct)
  joined both to the category in `core/storage/handlers/recurring.ts` and `handlers/bills.ts`, so the
  local run has reported "Expected to fail, but passed" since. The pin and its README row are gone.
  With the two joins taken out again, the local case fails at its first colour check (the slate
  fallback instead of the category's blue), so the case guards them.

- **Release case s02b 2.17b pins the stale calendar cells in both modes, and nothing else.** It had
  two pins: local-first "bills carry no category name or colour" before the first colour check, and
  cloud "the open bill calendar keeps its old bills after a refetch" before the check after the
  rename. Since #606 local-first bills carry their category, so the local run passed the first check
  and failed at the second, which only the cloud pin described. One `test.fail(true, ...)` now sits
  at that check (`features/BillCalendar.tsx:256-258` reads each day's bills once), its comment and
  the README row no longer say local-first has no colour. With the pin off, both modes fail at that
  check and nowhere earlier (expected `rgb(224, 112, 138)`, received `rgb(110, 155, 255)`).

### Accessibility pass from the 3 Nov design review

- **Words in a brand colour take a text token** (D1). The light theme set text in the colours its
  fills and marks use, and those fail 4.5:1 as small text: the azure #3b6fe0 was 4.40:1 on the page
  (`--bg`) and 3.84:1 on a tinted button, the money green #14985a 3.52:1 on the page and 3.31:1 on
  the Income chip, the red #d64550 4.13:1 on the page and 3.67:1 on the Expense chip, the warm
  accent 2.58:1 on "PDF reports moved to Exports", and the indigo letter of a subscription with no
  brand 3.75:1 on its tint. The theme files now carry a text token beside each:
  `--primary-text` (#2f5bc4: 5.84:1 on the page, 5.11:1 on the button tint), `--income-text` and a
  retuned `--text-positive` (#0e7a47: 5.12:1, 4.81:1 on the chip), `--expense-text` and a retuned
  `--text-negative` (#b93842, the existing `--danger-text`: 5.38:1, 4.77:1 on the chip),
  `--warning-text` (#9c5416: 4.90:1 on the tag) and `--avatar-letter` (#4f46e5: 5.29:1). Every
  stylesheet rule that set `color:` from `--primary`, `--income`, `--expense`, `--success` or
  `--warning` reads the text token now (133 rules, and the shared tinted button's
  `--btn-primary-fg`), apart from 18 rules that colour an icon, a glyph or a mark, which keep the
  brand colour. The Import page's required asterisk and Expense pill take `--danger-text`. In the
  dark theme every new token equals the colour it replaces, so dark pages read as before, with two
  exceptions that fail there today: the avatar letter (#6366f1, 3.23:1 on its tint, is #a5b4fc,
  7.23:1) and the Expense pill and asterisk (#ef4444 to #ff9d9d). The `instrument-deck` variant
  keeps its own azure as `--primary-text`. The light and dark themes' unused legacy
  `--income-text` (#0e5c38 and #b8ffd6, read by nothing) is gone, since the new token has its
  name.
- **The sidebar's group labels are 5.4:1** (D1): `--sidebar-text` at 0.65 opacity was 4.30:1 on
  the sidebar in both themes; at 0.75 it is 5.41:1 (light) and 5.46:1 (dark).
- **"primary" in the profile menu is 12px in `--primary-text`**, at full opacity: it was 10px
  `--primary` at 0.7, 2.58:1. **The sign-in footer's version** is 12px `--text-secondary` with no
  fade: it was 11px at 0.7 opacity.
- Tests: `brandTextContrast.test.ts` measures each token on the page grounds and the tints the
  review found it on, in all three themes; reads the rules the review named; and fails when any
  stylesheet sets `color:` from a brand colour outside its list of icon rules, or when a listed
  rule is gone. With the light `--primary-text` back at #3b6fe0, three of its cases fail; with the
  avatar letter back on the brand colour, its rule check fails.

- **The phone Dashboard's controls are a fingertip** (D2). At 390 they were under 44px: Toggle
  sidebar 36x36, Views and Refresh 98x39 and 107x39, the period arrows 34x34 and the month 193x34,
  the period pills 65x33 with "All" (33x33) lifted alone onto the month row, "See all" 58x25, the
  info buttons 24x24, the card links ("November 2026 →", "View all →") 18 tall and Show more 36.
  Under `@media (max-width: 768px), (pointer: coarse)` they are 44px: Views, Refresh and Show more
  take a 44px minimum height (`DashboardPage.module.css`); the arrows are 44x44 and the month and
  pills 44 tall (`PeriodBar.module.css`); "See all" is 44 tall (`BadgeRail.module.css`); a card
  link keeps its place in the header line and takes a 44px box with negative margins
  (`OverviewDeck.module.css`); an info button keeps its 24px look and its hit area grows to 44px
  through a `::before` ring (`InfoTip.module.css`). Toggle sidebar stays 36px, so `.main`'s top
  padding and the period bar's pinned offset are unchanged, and a `::before` gives it a 46px hit
  area on every page (`Layout.module.css`). "All" stays in the pill row at 640 and under: the
  steppers take a row of their own and the six pills share the next, each 52 to 57px wide.
  Desktop sizes are unchanged. Measured at 390 by hit-testing (pixels across the middle where a
  tap lands): Toggle sidebar 46x46, Views 98x44, Refresh 107x44, arrows 44x44, the month 193x44,
  pills 52-57x44, See all 66x44, info buttons 44x44, card links 44 tall, Show more 138x44.
  Test: `tests/a11y-phone.spec.ts` (`@smoke`) measures each of them at 390x844 and checks the six
  pills share one row; `sticky-period-bar.spec.ts`, which asserted "All" beside the steppers, now
  expects it in the pill row, below them. A card link is also at least 44px wide: the year card's
  "2026 →" measured 42.1x44 in CI, whose fallback font is narrower than a desktop's, and the spec
  failed there on it (run 41826883292); it now takes `min-width: 44px` with its words at the right
  edge.

- **The Import page's columns view is a fingertip on a phone** (D3, the part PR A's summary left).
  At 390 the mapping selects were 370x38, the Expense, Income and Account toggles 28 tall and the
  row checkboxes 13x13 in 30px rows. Under `@media (pointer: coarse), (max-width: 768px)` the
  selects and toggles take a 44px minimum height, and a row's checkbox, and the select-all one,
  sit in a label that fills their cell (`.selectHit`, 44x44), so a tap anywhere in the cell ticks
  it; the label is in place at every width, with the cell's padding moved into it on a phone
  (`ImportPreviewStep.tsx`). The expected-columns samples ("2024-01-15 (today's date, and the row
  is flagged)") ended in an ellipsis at 200px; that table now wraps them in their cells
  (`.expectedColumns` in `ImportDataEntry.tsx`). Measured at 390: selects 370x44, toggles 71-77x44,
  checkbox cells 44x44, and no sample cell's content wider than the cell. Test:
  `tests/a11y-phone.spec.ts` (`@smoke`).

- **Every sign-in step is a fingertip on a phone** (D6, the stages after Check your inbox, which
  PR A did first). At 390 the buttons were 300x37, "Create one" 70x22, "Continue with no account"
  162x22, "Forgot password?" 113x20, "Back to sign in" 90x20, and the footer's Privacy and Terms
  38x17 and 32x17. Under `@media (max-width: 768px), (pointer: coarse)` the form's button and the
  other ways in (Continue with Google, Email me a sign-in code, a passkey) take a 44px minimum
  height, the links in and under the form 44x44 at least (`LoginScreen.module.css`), and the
  footer's links 44 tall, with Privacy and Terms as wide, on every stage: the footer no longer
  needs Check your inbox's `footerRoomy`, and `SignInSteps.module.css` sets its `.submit` and
  `.link` for every step that uses them (email code, two-step, finish sign-up), not only inside
  `.inbox`. Measured at 390 on sign in, forgot password, create account and email code: buttons
  300x44, Create one 70x44, Continue with no account 162x44, Forgot password? 113x44, Back to sign
  in 90x44, Privacy and Terms 44x44, Contact support 121x44. The footer's version stays on one
  line. The screens stay dark whatever the system theme, which is decided; why they are dark is a
  rule in `frontend/src/styles/themes/README.md`. Tests: `tests/a11y-phone.spec.ts` (`@smoke`)
  measures each stage; `loginScreen.refusals.test.tsx` reads the phone rules and fails if a stage
  class comes back.

- **A toast's action is 44px tall on a phone**: "See my prints" and "See badges" were 27px tall
  (PR A's hand-back). `Toast.module.css` gives `.actionBtn` a 44px minimum height under
  `@media (max-width: 768px), (pointer: coarse)`; measured at 390, "See badges" is 90x44. Test:
  `tests/a11y-phone.spec.ts` (`@smoke`) raises a toast with an action through the app's own toast
  store and measures it.

- **Every confirm has an accessible name** (PR A's hand-back). A confirm with a title is named by
  it, as `1fb2c645` made it; one without a title had no `aria-labelledby` and was announced as
  "alert dialog" alone. It is named by its message now, and not described by the same text a
  second time (`ConfirmDialog.tsx`). Tests: `ConfirmDialog.test.tsx` reads the name a confirm
  with a title, one without, and one without and with several lines gets; without the change, the
  last two fail.

- **Every ToggleField row flips its switch** (PR A's hand-back; `03f7c60f` made it the first-week
  switch's opt-in `wholeRow`). The row is always the switch's `<label>` now, so a tap on its
  title, its description or the space around them flips it once, and a disabled switch takes no
  tap anywhere on the row. The `wholeRow` prop is gone, and with it `WeekOneMails.tsx`'s use of
  it; the other rows are Autopay on Bills and Housing, and Adjust for inflation and the
  allocation switch on Retirement. Tests: `ToggleField.test.tsx` taps the title, the description,
  the row and the switch and expects four flips, one each, and none on a disabled row; the first
  fails on the old opt-in row.

- **A 12px floor on the first-week surfaces** (D8). Badge names were 11px and their dates 10px on
  the Dashboard's badge rail (`BadgeRail.module.css`), and 10.5px and 11.5px on Progress's
  timeline (`BadgeTimeline.module.css`); the sidebar's tagline was 11px (`Layout.module.css`);
  the Settings section labels ("General", "Exports", "API access", "Billing", "About") 9.5px
  (`SettingsPage.module.css`). All are 12px. A Settings section button is as wide as its label
  needs and never under 52px, and the column rail stretches every button to the widest, so "API
  access" fits on one line. "primary" in the profile menu went to 12px with the brand-text fix
  above. Test: `tests/a11y-phone.spec.ts` (`@smoke`) reads the size of every badge name and date
  on the Dashboard and Progress, the tagline, "primary" and every Settings section label.

- **A solid fill that carries words reads 4.5:1** (round 2, item 1). White on the light theme's
  green #14985a was 3.70:1 on the "On Track" and "Fully Allocated" budget badges and an account's
  "savings" badge, and the other worded fills were no better: white on the red #d64550 4.35:1
  (Over budget, the import's "err", the transaction form's Expense when picked), on the amber
  #f59e0b and #d97f2e 2.15:1 and 2.99:1 (Warning, the import's "dup"). In the dark theme white sat
  on light hues: 2.28:1 on #22c55e, 1.99:1 on the expense pink and 1.25:1 on the income mint the
  transaction form's Income used. Each theme now has `--success-fill`, `--danger-fill`,
  `--warning-fill` and `--info-fill`, and `--on-fill` for the words: in light, white on #0e7a47
  (5.39:1), #b93842 (5.66:1), #9c5416 (5.69:1) and #3b6fe0 (4.63:1); in dark, the night ink
  #0a0e1c on #22c55e (8.44:1), #ef4444 (5.11:1), #f0a860 (9.59:1) and #6e9bff (7.14:1).
  `Badge.module.css` (`.badge-over`, `.badge-warning`, `.badge-ok`, `.badgeSuccess`,
  `.badgeInfo`), `Import.module.css` (`.dupBadge`, `.errorBadge`) and the transaction form's
  Expense and Income (`TransactionsPage.module.css`) use them. Fills without words (bars, dots,
  strips) keep the brand colour. Tests: `brandTextContrast.test.ts` measures `--on-fill` on each
  fill in all three themes and fails when any stylesheet rule pairs a solid semantic fill with a
  text colour other than a fill token under `--on-fill`; with the light `--success-fill` back at
  #14985a it fails (3.70:1).

- **The savings rate's period reads 5.6:1** (round 2, item 2). "across 2026" under the savings
  rate on Analytics was `--text-secondary` at 0.8 opacity, 3.68:1 in the light theme and 4.26:1
  in the graphite deck; at full strength it is 5.63:1 and 6.00:1 (`AnalyticsPage.module.css`).
  Test: `brandTextContrast.test.ts` reads the rule for the token and no opacity, and measures
  `--text-secondary` on every page ground in all three themes.

- **A toast's title and action read in the hue's text token** (round 2, item 3). The title and
  the action button were `--toast-accent`, the brand colour the icon and the border use: in a
  warning toast #d97f2e on the light surface, 2.99:1, and in an error toast #d64550, 4.35:1 (dark:
  #ef4444, 4.45:1). Each kind now also sets `--toast-accent-text` (`--primary-text`,
  `--success-text`, `--warning-text`, `--danger-text`: 5.69:1 for warning and 5.66:1 for error in
  light, 8.43:1 for error in dark), and `.title` and `.actionBtn` read it; the success toast's
  one-off rule is gone (`Toast.module.css`). Tests: `brandTextContrast.test.ts` reads each kind's
  token and both rules; `successTextContrast.test.ts` now reads the success toast through
  `--toast-accent-text`.

- **Words in a component's inline style take the text token** (round 2, item 4). Inline styles
  set words in the brand colours the stylesheet scan could not see: Transactions' required
  asterisk and two buttons, Settings' billing status line and two more, the Import history's
  delete button, the import preview's skipped-rows note, Reconciliation's matched and unmatched counts, the reset page's
  "Finance." full stop, Two-factor's Enabled pill and link, Billing's "2 months free" and
  LoginModal's four links. They read `--primary-text`, `--success-text`, `--warning-text` and
  `--danger-text` now. The overview's sparkline series colours and the plan list's check mark
  keep the brand colour. Test: `brandTextContrast.test.ts` scans every `.tsx` under `src/` for a
  `color:` that names a brand colour, in a style object or a style string, and fails on any that
  is not in its list of four marks, or on a listed one that is gone; with `ResetPassword.tsx` back
  on `--primary` it fails.

- **The hovered primary button reads 4.8:1** (round 2, item 5). A hovered tinted button laid
  `--primary` at 20% over its ground, and `--primary-text` on that was 4.43:1 on the dark theme's
  cards and 4.29:1 on the light theme's `--bg-secondary`. At 16% (`--btn-primary-bg-hover`,
  `styles/index.css`) the worst case is 4.77:1 in dark and 4.51:1 in light; measured in the
  browser, Add Account, Add Bill and Refresh hovered are 5.69:1 (dark) and 4.77:1 (light) on the
  page. Test: `brandTextContrast.test.ts` reads the alpha from the stylesheet and measures
  `--primary-text` on the hovered tint over every page ground in all three themes; at 20% three
  cases fail.

- **Quick entry is a fingertip on a phone** (round 2, item 6). The quick-entry bar's fields were
  19 to 24px tall at 390 (Quick entry 288x24, Category and Account 19, Date 19.5), its Expense and
  Income 28 and Add entry 35. They are 44 under `@media (max-width: 768px), (pointer: coarse)`,
  with the chips' vertical padding given to the field inside (`CommandBar.module.css`). The guided
  sheet a tap on the plus opens had Close 30x30, Expense and Income 40, Cancel 36, Next 40, Back
  40x44 and the date and note fields 20; Close and Back are 44x44, the rest 44 tall, and the
  summary row holding the date or the note gives its padding to the field, so the row keeps its
  height (`GuidedOrbit.module.css`). Test: `tests/a11y-phone.spec.ts` (`@smoke`) walks the sheet
  to its summary and opens the bar with Ctrl+K, and measures every field and button's hit area;
  without the bar's select rule, Category measures 132x19 and fails.

- **The Import preview's checkboxes say which row** (round 2, item 7). The select-all box and
  each row's box had no accessible name. Select-all is "Select all rows", and a row's box says
  "Import row 3: 2026-07-02 · A11y Test Groceries · -52.30": its row in the file and the date,
  description and amount the duplicate hint already summarises (`ImportPreviewStep.tsx`). Test:
  `tests/a11y-phone.spec.ts` finds both names in the preview of a pasted CSV.

- **The profile menu's checkboxes are a fingertip** (round 2, item 8). Each was a bare 16x16 box
  with no name. It sits in a 44x44 label now, whose negative margins take the row's padding, so the
  row stays 44 tall and the name starts where the label ends (a tap on the name still picks the
  primary profile); the box is named "Include <profile name>" (`App.tsx`, `Profile.module.css`).
  Test: `tests/a11y-phone.spec.ts` opens the menu at 390 and measures each profile's label and
  reads its box's name; with the label overlapping the name by 4px, the right edge landed on the
  name and the test failed.

- **The first paint is the theme the screen settles on** (round 2, item 9). `public/theme-init.js`
  stamped the system theme before first paint, then App's start-up set dark (signed-out screens
  stay dark), then on a signed-in boot `core/theme.ts` set the system theme back. Measured with a
  watcher on `data-theme`, with the system on light and no stored choice: signed out went light
  then dark at 57 ms, signed in light, dark at 52 ms and light at 163 ms; the other ten
  combinations of signed in or out, system light or dark and stored light, dark or none were
  stamped once. Now one rule, `themeFor` in the new `core/screenTheme.ts` (a stored choice wins, a
  signed-out screen is dark, the app follows the system), decides both: App applies it once it
  knows who is signed in, and on every sign-in state change after, and records the screen it
  settled on (`finance-screen`); theme-init.js reads that record before first paint, or with none
  yet a kept `currentProfileId`, and treats the password-reset link as signed out and local-first
  as the app. All twelve combinations are now stamped once and never change. The stamp can still
  be wrong once when the answer changed since the last visit (a session that expired; a first
  visit to a local-first build). App's old dark default in `onMount` is gone. The themes README's
  "Signed out is dark" paragraph says how it works now. Tests: `themeFirstPaint.test.ts` runs
  theme-init.js for 288 combinations of stored choice, system theme, storage mode, recorded
  screen, kept profile and reset link against `themeFor` (26 fail on the old script), and checks
  `applyScreenTheme` records the screen and leaves a fitting theme alone;
  `tests/theme-first-paint.spec.ts` boots each of the twelve combinations twice as a returning
  visitor, plus a signed-in first visit since the record began, and requires one theme from the
  first stamp on (on the old code the two system-light, no-choice cases fail).

- **Words on any fill read 4.5:1, whatever colour the fill names** (round 3, item 1). White on
  the legacy indigo #6366f1 was 4.47:1 on the tag filter's count (`TagFilter.module.css`
  `.filterCount`, now `--info-fill` under `--on-fill`) and on the bulk modals' confirm button
  (`.confirmButton` in `BulkTypeModal.module.css` and `BulkCategoryModal.module.css`, now
  `--primary` under `--on-primary` with `--primary-hover` hovered: 4.63:1 light, 7.14:1 dark).
  The widened guard found seven more, all fixed:
  - `--danger` words on `--bg`, 4.13:1 in light, on Reset on the tour menu (`.resetBtn:hover`),
    the filter bar's Clear (`.clearBtn:hover`) and the bulk bar's danger button
    (`.btnDanger`). They now take `--danger-text`, 5.38:1.
  - The legacy hex hovers in `BulkActions/BulkActionBar.module.css` and `TagFilter.module.css`
    (indigo on #f5f3ff 4.07:1, red on #fef2f2 3.44:1, both on the dark-mode grey 2.31:1 and
    2.74:1). They now take #4f46e5, #b91c1c, #a5b4fc and #fca5a5, 5.17:1 to 5.91:1.

  `components/BulkActions/` and `components/Tags/TagFilter.tsx` are imported by nothing in `src/`.
  Test: `brandTextContrast.test.ts` resolves the background and the text colour of every
  stylesheet rule that sets both: hex, `white`, `black`, or `var()` through each theme with its
  fallback. It requires 4.5:1 in all three themes, and checks that the resolver measured more than
  200 pairs. With `.filterCount` back on #6366f1 it fails in all three themes at 4.47:1.

- **The guided sheet's date and note fields are named** (round 3, item 2). The words "Date" and
  "Note" sat beside the fields as plain text. Each summary row is now the field's `<label>`, so
  the field is named by its word and a tap anywhere on the row lands in it (`GuidedOrbit.tsx`).
  Test: `tests/a11y-phone.spec.ts` finds both fields with `getByLabel` and measures them. On the
  old markup it fails ("the sheet's date": element not found).

- **An OS theme change keeps a signed-out screen dark** (round 3, item 3). `core/theme.ts`
  followed a system change with the raw system theme, so after a sign-out in the same tab the
  sign-in screen turned light when the OS did. Its resolution and its listener now go through
  `themeFor` with the screen App last recorded (`recordedScreen` in `core/screenTheme.ts`; no
  record there means the app, since `core/theme.ts` loads behind sign-in). Tests:
  `core/__tests__/theme.test.ts` checks three things: signed out, the OS turning light leaves
  the screen dark; signed back in, the app follows the system again; and a chosen light theme
  holds on the sign-in screen. With the old `theme.ts`, the first fails.

- **Why theme-init.js is a separate file** (round 3, item 4). Its header and the comment beside
  its `<script>` in `index.html` gave the deleted Express server's helmet `script-src 'self'` as
  the reason. Nothing requires it today: the enforcing `Content-Security-Policy` in
  `public/_headers` sets no `script-src`, the report-only policy allows `'unsafe-inline'`, and the
  Worker's own CSP covers only API responses. Both comments now say it is external by choice:
  a strict `script-src 'self'` can be enforced without moving it, the service worker precaches
  it, and tests run it as the browser does.

- **Red words take `--danger-text`** (round 4). 24 stylesheet rules set words in `--danger`
  (some with a hex fallback): form and dialog errors (`ConfirmDialog .error`,
  `ImportBalances .error`, `Import .resultMessage.error` and `.statValue.invalid`,
  `SubscriptionCatalogModal .priceError`, `SpaceQuestions .problem`, Settings' unsubscribe
  alert), overdue and over-budget amounts (Bills, the bill calendar, subscriptions, Budgets,
  Categories, the Dashboard's budget alerts), Bills' Unpaid tag, API access's Revoked and
  Revoke, Tags' delete and negative, the overflow menu's danger item, and two hovered remove
  buttons. Before and after:

  | Where                              | Before | After  |
  | ---------------------------------- | ------ | ------ |
  | Light, on `--bg`                   | 4.13:1 | 5.38:1 |
  | Light, on white                    | 4.35:1 | 5.66:1 |
  | Dark, on `--surface`               | 4.45:1 | 8.43:1 |
  | Unpaid tag on its pink tint, light | 3.89:1 | 5.06:1 |
  | Unpaid tag on its pink tint, dark  | 3.72:1 | 7.04:1 |

  No stylesheet sets text in `--info`, so `--info-text` was not added. `BulkActions/` and
  `TagFilter` are left as they are. Test: `brandTextContrast.test.ts`'s stylesheet scan now
  covers every semantic colour (primary, income, expense, success, warning, danger and info).
  With `ConfirmDialog .error` back on `--danger` it fails.

- **A category card's buttons name their category** (round 5, item 1). On a Budgets card, Set
  Budget and Edit were icons named only by their `title`, and the delete button said "Delete
  category" on every card. On Categories every delete said the same. Each now names the category
  it acts on: "Set budget for Groceries", "Edit Groceries", "Delete the Groceries category"
  (`Budgets.tsx`, `Categories.tsx`). A Budgets card's delete removes the category, the same call
  as on Categories, so it is named for the category, not the budget. Categories' edit button is
  left to fix/older-papercuts, which names it "Edit <name>". Test: `tests/icon-button-names.spec.ts`
  (`@smoke`), at 390 and 1280, requires every visible button on Budgets and Categories to have an
  accessible name (Categories' edit button excepted until that branch lands) and no "Delete
  category" anywhere, and finds the first card's buttons by their category names. With the
  Budgets delete back on "Delete category", both Budgets cases fail. `actionFailureToasts` and
  `pagesFollowWrites` find the delete button by the new name.

- **The Tours menu is a dialog named by its heading** (round 5, item 2). `TourSelectionModal` had
  no role and no name, and its close button was an icon with no name. The panel is now
  `role="dialog"` and `aria-modal="true"`, labelled by its heading (`aria-labelledby`), and the
  close button is "Close". The heading's text is unchanged. Test:
  `TourSelectionModal.dialog.test.tsx` checks the role, the modal flag, the label pointing at the
  heading's id, and the close button's name; both cases fail on the old component.

- **The phone checks measure with no toast up** (round 5, CI). `a11y-phone.spec.ts:145` failed all
  three tries in CI on #694 with "Toggle sidebar: hit area 0x0". The cover is the badge toast. On
  a fresh database the fixture earns its badges on the first page it opens, and on a phone the
  toast is a 9 s banner across the top, over Toggle sidebar and the period bar. Locally, with the
  stored badges cleared and the run pinned to one core (`taskset -c 0`), the same test read "pill
  Oct: hit area 0x0". Each signed-in and local-first test now waits for the app's badge
  evaluation (`refreshAchievements`, which joins the run in flight) and clears its toasts before
  it measures. The hit-area rule is unchanged, and a toast's own action is still measured in its
  own test. The same runs found the badge rail's and the timeline's font-size reads failing with
  NaN when the list re-rendered between the list and the read; both now read every size in one
  pass. Three one-core runs with the badges cleared each passed 9 of 9.
- **Main merged in (11 Dec).** Two error messages main added since take `--danger-text`: a
  connected source's row error (`ConnectedSources.module.css` `.rowError`) and the import
  preview's (`ImportPreviewModal.module.css` `.error`). On their 10% red tint `--danger` read
  3.64:1 to 3.81:1 in Dawn and 3.39:1 on Orbit's floating surface; `--danger-text` reads 4.74:1
  to 4.96:1 in Dawn and 6.42:1 to 8.96:1 in Orbit. `brandTextContrast.test.ts` lists two new
  marks as icons (the import result's icon and a loan card's pull) and drops the Bills
  calendar's paid check, which main moved to `--success-text`. A toast keeps main's names: its
  words read `--toast-ink`, and an info toast's ink is `--primary-hover`, the azure main
  measured on the floating surface. Dawn's `--warning-text` is this branch's #9c5416 (4.80:1 on
  the hue's 12% tint over `--bg`, where main's #a3590c read 4.44:1).

### Found in the first-week test run (3 Nov)

What the 3 Nov test run and the functionality review after it found in the first week's changes,
fixed before the release. None of it is in CHANGELOG.md on its own: each one makes a line there
true, or is too small for one.

- **A new profile starts with the default categories, in both runtimes.** Only "Clear data" and
  "Reset to defaults" wrote them, so a space made by sign-up, a first Google sign-in, the profile
  menu or setup had none, and quick add "coffee 4.50" stored an entry with no category. On the
  Worker, `defaultCategoryInserts` (`worker/src/profileData.ts`) gives the batch that makes a
  profile one `INSERT ... SELECT` per default, each skipped where the profile already has that
  name (compared without case). It runs with the sign-up's account batch (`routes/auth.ts`), the
  Google sign-up (`resolveGoogleUser`), `POST /api/profiles` (with the plan cap: a refused profile
  adds none, through the new `db.batch`, which retries only the export lock as `db.run` does) and
  `ensureProfile`, for an account with no profile (two requests racing there add one set).
  Local-first does the same in `createProfile` and `ensureAProfile` (`core/storage/idb.ts`), in the
  transaction that makes the profile. Left alone: profiles made before (an empty one stays empty),
  the example profiles' own seed, a restore (it brings the backup's categories), and the rows the
  repair files under "Recovered entries" (`unfiledProfileRows.ts`). An import that names a
  default in another case reuses it, as before. The e2e fixtures (`tests/e2e-seed.ts`,
  `tests/release/release-fixtures.ts`) now use a category the profile has and make only missing
  ones; release case 1.1 expects the new profile's defaults, not an empty page, and
  `quick-entry-phone.spec.ts` makes "Pet food" where it made Groceries. Tests:
  `worker/test/new-profile-categories.test.ts` (every path, the cap, the race, an import, a
  restore, old profiles; five fail without the change, and the per-name guard's case fails with the
  guard removed), `core/storage/__tests__/newProfileCategories.test.ts` (three fail without it) and
  `tests/new-space-categories.spec.ts` (a fresh account and a fresh local-only browser file
  "coffee 4.50" under Eating out; both fail without it).

- **A met circle check's "Met" reads at 5.4:1 in the light theme.** The word was set in `--success`
  (#14985a), 3.70:1 on the check's white card, under the 4.5:1 small text needs. A new token,
  `--success-text`, is #0e7a47 in `dawn-light.css` (5.39:1 on `--surface`, 5.12:1 on `--bg`) and
  `--success` itself in `orbit-dark.css` (7.36:1 on `--surface`; 8.09:1 on the instrument deck's
  card). `.check[data-state='met'] .check-state` (`CircleView.module.css`) uses it; the check's
  mark stays on `--success`, a graphic at 3:1. Measured in the demo's circle 1 at 1280 and 390:
  light 3.70:1 before, 5.39:1 after; dark 7.36:1 both. Test: `src/__tests__/successTextContrast.test.ts`
  (the token on `--card-bg`, `--surface` and `--bg` in all three themes, and the rule that sets
  the word); all ten cases fail without the change.

- **Setup no longer opens over a profile the person made.** In local-first, setup opened at the
  next load over the current profile whenever it held no account, transaction or bill and the
  browser had no decision (`shouldOfferLocally`), so a profile made from the profile menu got setup
  on reload, and so did one the local-only switch's confirm says "You carry on with". A profile
  the person made now counts as a decision taken: `countProfileMadeAsDecided`
  (`core/onboardingStore.ts`) keeps "skipped" for a local workspace with no decision yet, mirrors
  it to the profile's settings and begins Getting started, as leaving setup does. The profile
  menu's Create Profile (`ProfileModal.tsx`) calls it; signed in it does nothing, as the account's
  record decides. The switch (`chooseLocalOnly`) calls it for `local` over a workspace with
  profiles of the person's own, instead of forgetting the local decision and marking setup
  pending, which it still does over nothing or the examples. Setup's own space step does not call
  it. Tests: `components/__tests__/profileModal.test.tsx` (setup stays closed over the new
  profile; a decision taken before is kept; nothing kept for a signed-in account) and
  `components/onboarding/__tests__/onboardingOverExamples.test.tsx` (the switch over an empty
  Household: no marker, no setup after the reload). Each first case fails without its change.

- **A badge toast on screen when setup opens waits until setup closes.** Badges earned while setup
  is open were already held (`core/achievementsStore.ts`), but one announced just before, such as
  the demo's "20 badges and 26 prints from your history so far." at boot, stayed up beside the
  wizard through What's New, Run setup again, with "See my prints" leading away from it. The
  store now keeps the last announcement (`shown`); when setup opens while its toast is still on
  the `achievements` channel, the toast goes and the announcement joins the held ones, said again
  when setup closes, and, as before, only for the profile still in use. One already gone is not
  said again. Measured in the demo with setup opened over the toast: one toast on screen before
  (at 1280 beside the 600 px wizard, at 390 over it), none after, in both themes. Tests:
  `core/__tests__/achievementsStore.test.ts` (taken back and said again; not said again once gone;
  not said on another profile after a switch); the first and the third fail without the change.

- **The subscription scan writes prices with their cents, dates as the app does, and the whole
  line.** A row's price field started at `String(d.amount)`, so 4.50 read "4.5", and its line said
  "last 2026-10-18" and at 1280 was cut by an ellipsis to "High con...". The price now starts at
  `toFixed(2)`, the date is `dueDateLabel` (`features/billDue.ts`, "Oct 18, 2026" on the local
  calendar), and the line (`sub-scan-meta`) wraps at every width instead of only on a coarse
  pointer, each of its three parts kept whole (`.meta-part`). The same component is the scan on
  Bills and setup's subscriptions step. Measured on setup's step after a made-up Revolut statement
  with 4.50 and 48.10 charges: prices "4.5" and "48.1" before, "4.50" and "48.10" after; the line
  cut at 1280 in both themes before (scrollWidth over clientWidth), whole on two lines after; at
  390 it wrapped before and after. Tests: `components/__tests__/SubscriptionScan.test.tsx` (the
  cents, the date, and the rule that wraps the line); all three fail without the change.

- **"Then:" says a head two steps share once.** Over a yearly-bills question the line read "Then:
  grow your cushion to three months, and grow your cushion to six months." `thenLine`
  (`shared/guidance/nextStep.ts`) now splits each step at its first linking word (to, by, for, at,
  on, in, into, from, with, without, of) and, where a step's head matches the one before it, says
  only the rest: "Then: grow your cushion to three months, then to six months." Steps with
  different heads, or the same first words with no linking word after them ("say whether you
  ..."), keep ", and". Tests: `core/__tests__/guidanceNextStep.test.ts` (the yearly-bills step's
  line, shared heads, different heads); the first two fail without the change.

- **Getting started and Progress no longer ask for a budget for Other.** After an import, "Set a
  budget for Other" led the steps: Other is where the import files an entry no rule matches
  (`categorize`'s fallback, `shared/bankImport/categoryRules.ts`), so its total says nothing about
  where the money goes. `biggestUnbudgeted` (`core/achievements/monthFacts.ts`) now takes the
  profile's categories and passes over a catch-all, known by its name: `isCatchAll`
  (`shared/guidance/kinds.ts`) is `kindForName(name) === 'other'`, which holds for "Other" (the
  import creates it with that kind, `routes/imports.ts` and `importFlow.ts`), "Misc" and
  "Miscellaneous", and not for "Other shopping". Not by the stored kind: a person can give their
  own Pets the kind Other, the statistics' group for what has none of its own, and Pets is worth a
  budget. When the catch-all spent more, the words say so, since "more than on any other category"
  would be wrong: "Not counting Other, you spent more on it in September than on any other
  category with no budget or bill." on Getting started, and "Not counting Other, it is the biggest
  thing you spend on with nothing set aside for it." on Progress's card. A month spent only under
  catch-alls offers no budget step. CHANGELOG.md's Getting started line says a catch-all doesn't
  count. Tests: `achievements/__tests__/monthFacts.test.ts` (passed over and named, not named
  when it spent less, nothing when it is all there is, Pets counted),
  `core/__tests__/guidanceKinds.test.ts` (the import's fallback in both rule sets is a
  catch-all), `core/__tests__/orientation.test.ts` (the words) and
  `core/__tests__/orientationFacts.test.ts` (Getting started and the advice agree); each fails
  without its change.

- **A tour's tip sits narrower beside a wide target instead of over it.** At 1280x800 the
  Progress tour's third step, Your seven circles, spotlights a list 976px wide and 752 tall,
  272px in from the left: no side had room for the 320px tip, so it went against the left edge
  and covered the circle numbers of rows 3 and 4. `placeTip` (`components/spotlightPlacement.ts`)
  now tries, before covering a target, the left and right sides with the tip as wide as their
  room allows, down to `MIN_NARROW_TIP_WIDTH` (240px), when the caller can measure it there
  (`heightAt`): only a width the tip's content fits and a height the screen holds. `Spotlight.tsx`
  measures the tip at its own width and at the narrower one, and sets that width only for such a
  placement. A phone's tip is pinned across the screen and never narrows. Measured in the demo at
  1280x800, both themes: before, the tip at 12,296 (320x207) covered 1.7% of the list, over rows
  2 to 5; after, 252x227 at 12,286, none of it, its buttons on one line. At 390x844 the list is
  1085px tall, taller than the screen, and the tip still covers its rows 5 and 6 (16.5%), as
  before. The tour walk at 1280, all 57 steps: before, seven covered their target with no room
  beside it (Charts, Your seven circles, Category allocations, Your categories, Category trends,
  Budget flow diagram, Your assumptions, each by 1 to 3%); after, none, their tips 252 to 297px
  wide. At 390 the walk passes as before, nine steps covering a target taller than the room left
  (the pinned tip has no side to go to). Tests:
  `components/__tests__/spotlightPlacement.test.ts` (beside the list as wide as the strip; as
  before without a measure; the minimum width; overflowing or too-tall content; right before
  left; never on a phone; a tip that fits as it is) and `spotlightTipWiring.test.tsx` (the width
  set, kept off where the content would overflow, dropped on the next step). Each fails without
  its change, and each guard (the minimum width, the height, the overflow) fails a test when
  removed.

- **On Every print, a print focused from the keyboard no longer looks like the one shown.** The
  focus ring was a second blue outline (`--primary-hover`, 3 px out) beside the pressed print's
  (`--primary`, 2 px out): 1.32:1 apart in the light theme and 1.31:1 in the dark, and on the
  pressed print it replaced the pressed ring. In `PrintsShelf.module.css` the pressed ring is now a
  shadow, the same blue ring 2 px clear, so the outline is free for focus: 2 px in `--text`, 3 px
  out, and 5 px out on the pressed print, outside its ring, so a pressed print focused from the
  keyboard shows both. Forced colours draw no shadows, so there the pressed print keeps a 3 px
  `Highlight` border. The phone strip keeps 7 px clear (was 5) for the ring that now reaches 7 px
  out. Measured on the demo's strip at 390 and 1280: focus against the pressed ring 3.79:1 light
  and 2.36:1 dark (was 1.32 and 1.31), the focus ring on the card 17.57:1 and 14.69:1 (was 6.09 and
  8.15), the pressed ring unchanged at 4.63:1 and 6.22:1. Tests: `tests/prints-layout.spec.ts`
  (focused beside the pressed print and on it, in both themes, and forced colours; fails on the
  old rules), and the existing whole-ring test fails with the strip's padding left at 5 px.

- **Check your inbox keeps the address and the footer's items whole.** At 1280 and 390 the
  address broke at a hyphen ("uat-j01-" on one line, the rest on the next), and in the sign-in
  footer "Contact support" and a build's version ("v5.17.6-2-g70a3431d") each took two lines. The
  address, with its full stop, now sits in an inline block (`.address`, `SignInSteps.module.css`)
  that moves to the next line whole, and still breaks inside an address longer than the line; the
  "fresh link is on its way" line wraps its address the same way. The footer
  (`LoginScreen.module.css`, also the Confirm your email screen's) keeps each item on one line and
  wraps as a row, so a version too long for the row moves to a line of its own; a release's
  "v5.17.6" still fits beside the other two. Measured after a sign-up with a hyphenated address,
  both themes: the address on 2 lines before, 1 after; Contact support and the version on 2 lines
  each before, 1 after, the version on a second row (footer 53 to 58px tall). Test:
  `tests/check-inbox-layout.spec.ts` (at 1280 and 390; fails on the address with the old markup
  and on Contact support with the old footer). The footer has `data-test-id="sign-in-footer"`.

- **Map columns names the file it is reading.** Setup's Open in Import lands on Map columns with
  the file setup could not read, and nothing on the page said which one. Under the heading a line
  now says "From october-statement.csv" (`mappingSource`, `features/import/ImportMappingStep.tsx`):
  the file, with its sheet for a workbook of more than one ("From budget.xlsx, sheet April"), or
  "From 3 statements" for bank files read together; nothing for pasted text or a Google Sheet. It
  shows on Map columns however the file came. Measured after Open in Import at 1280 and 390, both
  themes: the file's name nowhere on the page before; one 19.5px line after. Tests:
  `features/import/__tests__/mappingSource.test.tsx` (a handed-over file, a workbook's sheet,
  pasted text) and the Open in Import case of `tests/onboarding.spec.ts`; both fail without it.

- **The demo's prints differ from year to year.** Every example year spent the same twelve months,
  give or take 15% per category, so Every print showed 26 seals that looked alike. Example Mid and
  High Income now spend each year to a shape of its own (`demoYearShape`, `core/storage/idb.ts`):
  two or three quiet months at 55 to 70% of the usual, in different places each year, the rest at
  100 to 103%, and the year's total as before. Deeper quiet months push Mid's other months past
  what it earns; Example Low Income, which spends 95% of its pay, keeps its flat year for the same
  reason. Measured over the 26 years: petals 4.4 share points apart from one year to the next
  before, 14.4 after (the closest two years 2.5 and 6.8); the shortest petal 85% of the heaviest
  before, 46% after; neighbouring thumbnails on Every print at 1280 differ by 9.01 grey levels on
  average before, 13.83 after. The examples earn the same 18 badges either way. Demo data only.
  Test: `core/storage/__tests__/demoPrintsDiffer.test.ts` (both profiles' petals apart, and no
  month spending more than came in); the first fails for both without the shape, the second
  with quiet months at 35%.

- **Topping up the current account from savings no longer shrinks the cushion.** Savings count at
  their balance today and the current accounts at their lowest in the last 30 days, read back
  through the entries since. A move from savings walked back off the current account's earlier
  days, and savings no longer held it, so for 30 days the money counted nowhere: 1,000 on the
  current account and 3,000 in savings read 4,000, and the same after moving 2,000 across read
  2,000 (2.67 months of 1,500 to 1.33). The walk back (`currentAccountsLow`,
  `shared/guidance/facts.ts`) now leaves out a move in from a savings or cash account, so it reads
  4,000 and 2.67 months. A move the other way is walked back as before: the review's own check
  had it changing nothing, and leaving it out too would take a standing order's 500 off the days
  before it and read a salary account's 300 low point as 0 (5,800 read 5,500). Tests:
  `src/core/__tests__/guidanceFacts.test.ts` (a move in from savings and from cash, the review's
  case through `cushionOf`, a move then part of it spent, and a standing order out to savings);
  the first two fail without the change, and the last fails with moves out left out as well.

- **"Keep my data in this browser only" turns the account's first-week mails off, and says so.**
  Offered to a signed-in account on setup's first screen, the switch only reloaded into the local
  workspace: the account, empty, still got the day-2 and day-7 mails, and the confirm had said
  "no account is needed". `chooseLocalOnly` (`components/onboarding/OnboardingWizard.tsx`) now
  sends `PUT /api/notifications/settings` with `{ weekOneMails: false }` first, through
  `stopFirstWeekMails` (`components/onboarding/localOnly.ts`), while the app still talks to the
  Worker, and waits at most 5 seconds for it. The switch goes ahead whatever the answer: if the
  request fails, the person sees the same reload into the browser's workspace and nothing else,
  and the account keeps its mails until they are stopped from a mail's footer or from Settings
  when signed in. The confirm now reads "Keep your data in this browser only? It stays on this
  device and nothing syncs to the cloud. Your account stays, empty, and sends no first-week mails.
  Settings can switch back.", with the same account sentence over the examples, a workspace of
  the person's own and one it could not read. "Empty" only on the account's first setup before an
  account was made or found on it (`firstSetupOfTheAccount`, `core/onboardingStore.ts`); "Run
  setup again" over an account with data says "Your account stays as it is and sends no
  first-week mails." Measured at 1280 and 390, both themes: 3 lines before, 4 at 1280 and 5 at
  390 after; the buttons stay 112x39 and 80x39 (D5 is the phone layout). Tests:
  `components/onboarding/__tests__/localOnly.test.ts` (each question, the request, a refusal and
  an answer that never comes), `components/onboarding/__tests__/localOnlyAccount.test.tsx` (the
  wizard against a stand-in Worker: sent before the mode changes, the switch when it is refused
  or unreachable, run again over a finished setup, after setup made an account, and nothing sent
  on Cancel), and the switch case of `tests/onboarding-server.spec.ts`, which reads the account's
  switch on the local Worker go from 1 to 0. Without the request four wizard cases and the e2e
  fail; sent after the mode change, the same four; without the first-setup check or the accounts
  check, the case for each.

- **Setup asks what a YNAB account that starts below zero is.** A Register file made every
  account it names a current account, so a card or a loan that starts below zero read as an
  expensive overdraft and held Solid ground back. Setup's statement step now lists the accounts
  the file starts below zero and the import makes, each with the Import page's type chooser and
  Credit Card chosen: "Starts below zero, as a card often does. What kind of account is it?", or
  "These start below zero, as cards often do. What kind of account is each?" for more than one
  (`belowZero`, `components/onboarding/FirstImport.tsx`). The rest stay current accounts,
  unasked, and an account the profile has keeps its own type. The choice goes with the import's
  `accountTypes`, which both runtimes already read; a file chosen again starts from Credit Card.
  The chooser's five choices now live in `features/import/accountTypeChoices.ts`, read by both
  screens. Measured with a plan holding a card at 640.00 below zero: the statement card 158 px
  tall before, 239 after at 1280 (200 and 299 at 390), the select 150x48, and the step still
  needs no scrolling at either size. Tests: `components/onboarding/__tests__/onboardingFirstImport.test.tsx`
  (asked with Credit Card and made a card, another choice kept, two accounts, one the profile
  has, a file chosen again; no question for a plan that starts above zero) and the Register
  case on the Worker in `tests/onboarding-server.spec.ts`. Without the choice sent, the first and
  the e2e fail ("giro" made); without the profile's accounts left out, that case; without the
  reset on a new file, that one.

- **The savings rate adds loan principal back only where the loan's payments were spending.**
  D6 counts principal repaid as kept, and the rate added the schedule's principal to income less
  spending whatever the entries showed, so a loan paid by transfer or from an account outside the
  app counted twice: the review's case, 3,000 in, 1,700 spent and 1,000 a month paid by
  transfer, read 76.7% where cash alone is 43.3%. `guidanceFacts` (`shared/guidance/facts.ts`)
  now adds back at most what the window's entries spent paying loans (`loanPaymentsSpent`): what
  was filed under the Debt payments kind, and any other expense the size of a payment a loan's
  schedule has due that month, within 1% or 1.00, as a mortgage under Housing is (the bank rules
  file "mortgage" rows there, so the kind alone would have dropped every imported mortgage from
  D6). A loan's payments found that way count only when they recur in at least half of its
  months in the window, so one grocery bill of the same size is not taken for one; its extra
  payments are looked for once its payments are found, and each expense counts once. The demo's
  loans are never paid from its entries: Example Mid Income's gauge read "You kept 25.4% of your
  income" with "Of your loan payments, €637 a month on average paid the debt down; that counts as
  saving here. Cash alone: 20%." before, and "You kept 20% of your income" after; Example High
  Income 40.0% before, 29.8% after (measured on the seed, both themes and sizes the same). Tests:
  `src/core/__tests__/guidanceFacts.test.ts` (debt payments counted, extra payments, a transfer,
  nothing booked, part of it booked, a mortgage under Housing found by its size, rent and one
  chance match not, two loans of one size, a chance match left for the loan due it, extra
  payments found the same way). Without the cap four fail; with the Debt payments kind alone
  two; without the leeway, the recurrence rule, counting each expense once, putting a chance
  match back or the extra payments, one each.
- **The savings gauge and Your next step name their profile on a household Dashboard** (A17).
  Both are worked out for the active profile, while the cards around them add up every profile
  selected, so a household's totals sat beside one profile's rate with nothing to tell them apart.
  With more than one profile selected, both cards now say "For Example Mid Income only" under
  their heading; with one, the whole page is that profile and neither does. The line follows the
  selection from the sidebar and Settings > Household without a reload
  (`frontend/src/core/circlesProfile.ts`). Profiles are often places or purposes ("Holiday
  house"), so the name is not put in a possessive. On the demo with two profiles: the gauge keeps
  its height (264 px at 1280, 510 at 390) and its 50x48 Details link, the line sitting inside the
  head; Your next step grows 22 px (337 to 359 at 1280, 375 to 398 at 390); the line reads 5.35:1
  (gauge) and 5.63:1 (step) in light, 8.84:1 and 7.71:1 in dark. Tests:
  `src/core/__tests__/circlesProfile.test.ts`, the two cards' own tests and
  `src/features/__tests__/dashboardCircles.test.tsx` (named with two, not with one, follows
  a change of selection). Without the one-profile check three fail, without following the
  selection one, counting a profile listed twice twice one.
- **A Dashboard layout saved with the old Savings rate card keeps it as it was** (A18). The gauge
  that replaced the card was spliced into every saved layout switched on, under the metrics, so
  someone who had switched the card off met the gauge anyway. A layout that holds the card now
  hands its switch and its place in the order to the gauge (`frontend/src/core/dashboardWidgets.ts`):
  off stays off, and on stays where the card was, which by default is among the widgets under
  Show more; the page draws the gauge there while the order puts it after one of those widgets,
  and under the metrics otherwise, so dragging Savings Rate in Views now moves it on the page too.
  A layout with no switches saved keeps the gauge off, as the card was by default. Layouts saved
  before the card existed, and new accounts, get the gauge on under the metrics as before. Since
  the card was off by default, a layout saved in Views without ever switching it on keeps the
  gauge off too; Views switches it on. On the demo with an old layout: card off, 1 gauge before
  and 0 after; card on, the gauge under the metrics before and under Show more after, at 1280
  and 390 in both themes. Tests: `src/core/__tests__/dashboardWidgets.test.ts` (off, on at a
  moved place, on with no order, no switches, a layout older than the card, where the gauge is
  drawn) and `src/features/__tests__/dashboardCircles.test.tsx` (under the metrics by default,
  under Show more in an old layout, off in one). Without the carry six fail; with the gauge never
  in the tail, without drawing it there, or drawing it at the top whatever the order, one or two
  each; without the no-switches rule one.
- **Entries without a category mean one thing everywhere, and circle 1 says which it counts**
  (A19). Circle 1 counted an entry filed under a category the profile no longer has as without
  one (before #384 in July 2026, deleting a category left its entries pointing at it), while
  Getting started, Your next step, the day-7 mail and the Transactions filter they link to counted
  only entries with no category at all, so those entries showed "—" on Transactions and could not
  be found from there to sort. All five now read one rule (`shared/uncategorised.ts`, and the same
  in SQL in `worker/src/weekOne.ts`): no category, or one the profile does not have, transfers
  aside. The Transactions filter and Auto Categorize list them, so they can be sorted; until the
  category list has loaded the filter counts only entries with none, so a filed entry never shows
  as unsorted while it loads. Circle 1 still counts the spending of its months, and now says so:
  "Entries without a category: 0" became "Spending without a category: None" with "Only spending
  from November 2025 to October 2026 counts here." on the demo ("4 entries", "1 entry"; the row
  grows from 42 to 62 px at 1280 and to 80 at 390; the note reads 5.35:1 light, 8.84:1 dark).
  The "Named everything" badge and its Progress advice still read entries with no category at
  all. Tests: `src/core/__tests__/uncategorised.test.ts`, `orientationFacts.test.ts`,
  `guidanceCircleView.test.ts`, `src/features/__tests__/transactionsUncategorisedLink.test.tsx`
  (a deleted category's entry listed, another profile's category, nothing while the list loads)
  and `worker/test/week-one-mails.test.ts` (a deleted category, another profile's). With the rule
  reading no category alone, seven fail (its own, Getting started's, circle 1's three and the
  filter's two); without the loading guard, the profile check on Transactions, Getting started's
  count or the mail's profile check, one each; with the mail counting no category alone, two.

- **Dev links to dev: the app's and the mails' links follow the deployment** (A20). The about
  site's address was fixed in code (`shared/articles.ts`), so the dev app's Privacy, Terms and
  article links, and every mail's About, Terms and Privacy and the day-2 article, opened
  production's about site; and every confirmed mail's wordmark, its "Open the app" line and the
  reminders' buttons (Budgets, Analytics, Bills, Settings) opened production's app, while the
  import link in the same mail opened the run's own. The frontend now reads `VITE_ABOUT_ORIGIN`
  (`frontend/src/core/aboutSite.ts`) and the Worker `ABOUT_ORIGIN` (`aboutOrigin` in
  `worker/src/reminders.ts`), both production's `https://about.tokencircles.com` when unset; dev
  sets `https://dev.about.tokencircles.com` in `frontend/.env.dev` and in `wrangler.jsonc`'s
  `env.dev`, and production sets neither. Every mail renderer takes the app and about origins
  (`MailOrigins` in `worker/src/emailTemplates.ts`), and every sender passes its deployment's
  (`mailOriginsOf`). No mail's wording changed, and production's mails are byte for byte what they
  were: 18 renderers on production's origins, 72 of 72 renders identical to before. The
  payment-failed digest in `mail-catalogue.test.ts` is re-pinned because its sample grid renders
  on a dev origin too, where the wordmark now opens dev. Built bundles: `--mode dev` holds
  `dev.about.tokencircles.com` and the production build does not. `index.html`'s no-script line and
  `public/llms.txt` still name production's about site; both are static, and dev is not indexed.
  Tests: `worker/test/mail-origins.test.ts` (all 19 samples on made-up origins, the footer, all 19
  on production's when none are given, dev's and prod's config), `mail-origins-senders.test.ts`
  (every sender through its route or run, on made-up origins: 12 of 12 failed before),
  `week-one-mails.test.ts`, and in the frontend `src/core/__tests__/aboutSite.test.ts` (the
  default, a named origin, what the dev and production builds are given), `LegalLinks.test.tsx`
  and the article link's test. With the Worker ignoring `ABOUT_ORIGIN` 13 fail, without dev's
  value 1; with the app ignoring `VITE_ABOUT_ORIGIN` 3, Privacy and Terms on the fixed address 1,
  the article link on it 1, and without `.env.dev`'s value 1.

- **Other counts as needed until it is sorted, so the cushion stops reading in years** (M1). The
  bank import files whatever no rule knows under Other, rent and groceries included, and the name
  Other gave the category the kind Other, which is not needed every month. On the review's made-up
  Revolut statement (August to October, with 1,240.50 typed as the balance) Progress read "224.1
  months of essentials" against "€17 needed a month", and circle 1 said "100% of spending sorted"
  while Other held 95% of it. A catch-all's name (Other, Misc, Miscellaneous: `isCatchAll`) now
  suggests no kind (`shared/guidance/kinds.ts`), so it counts as needed until the person says
  otherwise, as any category with no kind does, and both imports create Other with no kind. A
  kind or a choice the person stored stays theirs. The same statement now reads "2.6 months of
  essentials" and "€3,778 you can reach, against €1,439 needed a month"; the cushion card opens
  with "That counts Other (€1,422 a month) as needed until you sort it."; circle 1 says "Every
  entry has a category; Other holds 95% of spending.", and Your numbers' "Spending sorted 100%"
  notes "Other holds 95% of spending." (`catchAlls` in `shared/guidance/facts.ts`; an Other filed
  under a category with a kind goes by that kind and is no catch-all). The circle-1 check still
  counts Other as sorted. Categories an import created on dev before this fix keep the kind Other
  stored, so they still count as not needed; production never stored one, as migration 0036 has
  not shipped. Captures at 1280 and 390, light and dark: `m01-circle1-*` and `m01-cushion-*`, with
  the numbers in `m01-other-before.json` and `m01-other-after.json`. Tests:
  `src/core/__tests__/guidanceKinds.test.ts`, `guidanceFacts.test.ts`, `guidanceCards.test.ts`,
  `guidanceLedger.test.ts`, `guidanceCircleView.test.ts` and the CRUD contract's import scenario,
  run in both runtimes. With the name guessing Other again seven fail, and the contract scenario on
  the Worker; without the catch-all's needed share, the parent rule, the card's sentence, circle 1's
  line or the row's note, one each.

- **Circle 1 says what it asks for, not what is "needed"** (M9). While Clear picture is the
  circle, its line read "89% of spending sorted; 90% is needed." beside "Needed every month" on the
  same page, where needed means what a month costs. It now reads "89% of spending sorted; this
  circle asks for 90%." (`shared/guidance/ledger.ts`). Test: `guidanceLedger.test.ts`, which fails
  on the old line.

- **The balance typed in setup is today's, and an import is worked back from it** (M2). Setup
  asks for "Balance today", stored it as the opening balance, and every entry imported after went
  on top: 1,240.50 typed, the review's made-up N26 statement (September to October, +1,865.87)
  imported, and Accounts read €3,106.37. Setup now remembers the figure and the day it was typed
  (`frontend/src/core/setupTypedBalances.ts`, kept through a reload until setup is finished or
  skipped) and, after each statement it imports, sets the account's balance today back to it by
  moving the opening balance (`workBackTypedBalances` in
  `frontend/src/components/onboarding/setupBalances.ts`, the rule in `shared/balanceToday.ts`).
  Entries dated after today stay on top, as they will once their day comes. A blank balance is
  left alone. The same statement now reads €1,240.50. The hint under the field changed from "It
  becomes the account's opening balance." to "What your bank shows now. Entries you import here
  are worked back from it." The Import page, after any import, lists each account it changed with
  its balance today and "Not what your bank shows? Set today's balance", which opens a field for
  the bank's figure and sets it the same way (`ImportBalances.tsx`). An account whose entries net
  to exactly zero is not listed. Both runtimes: the calls go through the storage seam. Captures at
  1280 and 390, light and dark: `m02-hint-*`, `m02-accounts-*`, `m02-import-*` (the block, then its
  form), numbers in `m02-balance-before.json` and `m02-balance-after.json`; the button reads 5.78:1
  in light and 9.35:1 in dark, and the button, field and Save are 44px tall. Tests:
  `src/core/__tests__/balanceToday.test.ts`, `balanceTodayCalls.test.ts`,
  `components/onboarding/__tests__/setupBalances.test.ts`, `onboardingFirstImport.test.tsx`,
  `features/import/__tests__/importBalances.test.tsx`, and in e2e `onboarding.spec.ts`,
  `onboarding-server.spec.ts` (on the Worker) and `import.spec.ts`. Without the work-back, with a
  blank balance counted as typed, with later entries not kept on top, with the day typed ignored
  and without the figure forgotten after setup, one fails each; without it kept through a reload,
  two.

- **A statement from a bank the app knows opens on what it brings in, and one button** (M4, with
  B8). The day-2 mail says files from Revolut, N26 and the rest "import as they are", and its
  "Import statements" opened the Import page on Google Sheets. A statement chosen under Bank
  Imports then opened on Map columns: "Map your data columns to the 12 required fields. Fields in
  bold are required." over three starred fields, then category types and a row count. The mail's
  button and picture, and Getting started's import step (with it the day-7 mail's), now open
  `#import/bank`, the Bank Imports tab (`shared/importRoute.ts`); `#import` opens the page as
  before. After Process & continue, a statement whose every file is from a bank the app knows is
  read and dry-run straight away and opens on a summary in setup's words (`bankSummary.ts`,
  `BankImportSummary.tsx`): "N26 file recognised: 300 entries, 1 Oct 2025 to 28 Oct 2026.", "Goes
  into N26 year.", the new categories, how many are here already, and "Import 300 entries". The
  count is what the import adds. Check the columns opens the columns step, from where the preview
  goes on as before, and Cancel starts over. A YNAB Register file, which names its accounts, and a
  file the app does not know still open on the columns. The columns step's intro now reads "Match
  your columns. Starred fields are required." Captures at 1280 and 390, light and dark:
  `m04-landing-*` (where the mail lands), `m04-opens-*` (what the statement opens on) and
  `m04-columns-*`, numbers in `m04-bank-before.json` and `m04-bank-after.json`; the summary's
  line reads 16.69:1 in light and 16.85:1 in dark, its notes 5.35:1 and 8.84:1, Check the columns
  15.68:1 and 15.85:1, and its three buttons are 44px tall. Tests:
  `src/core/__tests__/importRoute.test.ts`, `hashRoute.test.ts`, `orientation.test.ts`,
  `GettingStarted.test.tsx`, `features/import/__tests__/bankSummary.test.ts`,
  `mappingSource.test.tsx`, `worker/test/week-one-mails.test.ts`, and in e2e `import.spec.ts`; the
  release suite's import helper goes through Check the columns, and its case 4.2 counts two dry
  runs, the summary's and the preview's. Without the page reading the
  address on a change, with Process & continue going to the columns, with the summary's button
  kept after the import (a second tap imports again), with entries here already counted, with a
  YNAB file summarised, and with the mail's button or picture on `#import`, one fails each.

- **The first Dashboard after an import opens on a month with entries** (M6). Setup that imported
  the review's made-up Revolut statement (August to October) on 4 November finished on November:
  "INCOME €0.00", "↓2350.00 vs last month" beside last month's €2,350.00, and "No flows for
  November 2026 yet." While Getting started shows, a Dashboard opened on this month with nothing
  in it now opens on the latest month that has entries and says so under the period bar:
  "November has no entries yet. Showing October." It decides once a session, only on the month
  the app opened on (a month the person chose stays), and not before some month has an entry, so a
  statement imported later on the Import page opens its month too. The period is the app's, so the
  other pages follow. A card's change against the month before now names its currency and that
  month: "→€0.00 vs September", "↑€41.31 vs September" (`MonthChangeLine` in `Dashboard.tsx`,
  `dashboardMonth.ts`); a range or a year keeps "vs last month". Money that rounds to no cents
  reads "€0.00" everywhere, never "-€0.00" (`formatCurrency`). Captures at 1280 and 390, light
  and dark: `m06-dashboard-*`, numbers in `m06-dashboard-before.json` and
  `m06-dashboard-after.json`; the note reads 5.35:1 in light and 8.84:1 in dark. Tests:
  `src/core/__tests__/currencies.test.ts`, `src/features/__tests__/dashboardMonth.test.ts`, and in
  e2e `dashboard-first-month.spec.ts`. Without the move, with it made more than once a session,
  with it made while Getting started is hidden, with it decided before any month has an entry, and
  with the old "vs last month" for a month, one fails each.

- **Local-first setup comes back after a reload, at the step it reached** (M7). Signed in, a
  reload opens setup again at the step the account's record holds. In local-first, a reload on the
  statement step landed on the Dashboard with nothing imported, and one on Done never gave
  Getting started: the marker that asks for setup (`finance_local_setup_pending`,
  `onboardingFlag.ts`) went once the space was saved, and with an account made the workspace no
  longer read as new. Local-first's first setup now keeps the furthest step it reached in that
  marker until it is finished or left, and a reload opens setup there (`keepLocalStep` and
  `whereToOfferOnboarding` in `onboardingStore.ts`); finishing gives Getting started as before.
  Setup run again after a decision keeps nothing, as signed in, and one the local-only switch asked
  for keeps its steps over a decision the demo left behind. Tests:
  `src/core/__tests__/onboardingAfterLocalOnly.test.ts`, `onboardingOverExamples.test.tsx` (whose
  account cases now run as the account, as the app does), and in e2e `onboarding.spec.ts` (a
  reload on the statement step and on Done). Without the reopening, four fail, and the e2e case;
  without the steps kept, four; with the latest step kept in place of the furthest, with steps kept
  after a decision, with the switch's setup over a decided demo dropped, and with the marker
  cleared when the space is saved, one each.

- **Setup's last line says what the profile holds, in both runtimes and after a reload** (M20). The
  line under "Your orbit is set" counted what the visit made, in memory, so a reload lost it. The
  cloud reopens setup at the step it reached, and a reload on the subscriptions step after the
  review's Revolut statement (69 rows) read "Personal Profile has 1 tracked subscription." where
  local-first read "Personal Profile has 1 account, 69 new transactions and 1 tracked
  subscription.". The review's cloud line, "1 account and 2 tracked subscriptions", is what the old
  line gives after that reload with two ticked. The line now counts the profile's own rows from the
  evaluation the step runs for its next steps (`doneLine.ts`): "Personal Profile has 1 account, 69
  transactions and 1 tracked subscription." in both runtimes, reloaded or not. A paused bill is not
  counted, and when that evaluation fails the line counts the visit's work, as before, not an
  earlier evaluation's. It shows with the next steps, 1.3 s after the step in the local cloud stack.
  Setup keeps the word "space", and the name field now says once how it meets the menu: "It shows as
  a profile in the menu." (13 px, 5.35:1 light, 8.84:1 dark). Captures of the space step at 1280 and
  390, light and dark, `m20-space-*`, and of Done at 1280 in each runtime, `m20-done-local-*` and
  `m20-done-cloud-*`; numbers in `m20-space-before.json`, `m20-space-after.json`, `m20-done-*.json`
  and `m20-reload-*.json`. Tests: `onboardingDoneStep.test.tsx`, `onboardingForms.test.tsx`, and in
  e2e `onboarding.spec.ts`, `onboarding-server.spec.ts` (a reload on the subscriptions step, on the
  Worker) and `onboarding-form-errors.spec.ts` (the hint read after each refusal, in both runtimes).
  Counting the visit, counting paused bills (0 or false), or reading an earlier evaluation when the
  step's fails, one fails each; the cloud case then reads the review's "Personal Profile has 1
  account and 2 tracked subscriptions."

- **Months are counted one way, and a count of finished months says so** (M8, M10). Getting
  started said "2 of the last 13 months are tracked." beside "2 of 12 months on file", circle 1
  "12 tracked months of the last 13", and the day-7 mail "Months tracked of the last 13: 12". A
  year on file is now counted of the twelve it needs everywhere, and never past them: "2 of 12
  months tracked. A month counts once it holds 3 entries." on Getting started, Your next step and
  setup's last step, "Months tracked: 2 of 12" and "2 of 12 months tracked, from 46 imported
  entries." in the day-7 mail (`monthsTrackedOfAYear`, `importYearReason`). Circle 1's check, whose
  title and key figure carry the twelve, says how a month counts. The averages leave this month
  out, so their counts now say "finished": "Your figures appear once 3 finished months are
  tracked. Two are so far.", "Known once 3 finished months are tracked", "Averages appear once 3
  finished months are tracked.", "Based on 5 finished months. It firms up at 12 months tracked."
  (`basedOnFinishedMonths`), "Over your last 12 finished months, ...", and the savings gauge's
  "Your savings rate shows once 3 finished months are tracked." The badges' months in a row are
  a different rule and keep their words. Captures at 1280 and 390, light and dark, after setup
  with the review's N26 statement: `m08-dashboard-*`, `m08-progress-*`, `m08-circle1-*`, text in
  `m08-months-before.json` and `m08-months-after.json`. Tests: `orientation.test.ts`,
  `monthCountsOnDashboard.test.ts`, `guidanceNextStep.test.ts`, `guidanceCircleView.test.ts`,
  `guidanceLedger.test.ts`, `guidanceCards.test.ts`, `progressCircles.test.tsx`,
  `SavingsGauge.test.tsx`, `GettingStarted.test.tsx`, `onboardingDoneStep.test.tsx`,
  `week-one-mails.test.ts`, and in e2e `orientation.spec.ts` and `circles.spec.ts`. Without the
  stop at twelve, in the mail's row or in the shared count, the mail's case fails. The mail reads
  the count from `shared/trackedMonths.ts`, which imports its own file with the extension, so the
  sample mails still load under plain Node (`node worker/scripts/send-sample-mails.ts`);
  `src/__tests__/mailSamplesUnderNode.test.ts` loads and renders every sample that way, and fails
  with the import written without it.

- **The day-7 mail says a year when one came in, and the first import only while it is news**
  (M11). It opened "Your first import is in." for everyone, so an account that brought in a year
  of statements on day 2, with the A year badge and its first print, read it five days late over
  two counts. With a year on file it now opens "You brought in a year: 300 entries, the A year
  badge and your first print." The badge and the print are said only when the Worker counts twelve
  tracked months in a row itself (`printsOf` in `shared/trackedMonths.ts`, held to the app's shelf
  by a test; a month that has not begun finishes no run); without them the line is "You brought in
  a year: 300 entries." "Your first import is in." stays for a first import from the last two days,
  and otherwise the mail opens on "Here is the week in counts; the amounts stay in the app."
  Counts only, as before. A sample of the year's mail joins the catalogue (`week-one-day-7-year`).
  Tests: `week-one-mails.test.ts` (a year in a row, a year with a gap, a month put in early, news
  and five days on, and the render cases), `mail-catalogue.test.ts`, and
  `src/core/__tests__/printsCounted.test.ts`. Saying the first import always, a news window of
  six days, the badge without a run, counting a month that has not begun, or a run that a gap does
  not end, one fails each.

- **Regular payments are one count in one word, from setup to Bills** (M12). After the review's
  Revolut statement, with the streaming plan and the gym ticked, setup's done step said "2
  tracked subscriptions", the day-7 mail split the same two into "Subscriptions you track: 1" and
  "Bills you track: 1", and Bills headed its list "Unpaid Bills, 1 bills". The done step now says
  "Personal Profile has 1 account, 69 transactions and 2 regular payments tracked on Bills.", the
  mail has one row, "Regular payments on Bills: 2", counting both kinds that are not paused, and
  the heading counts "1 bill" and "2 bills". Why the streaming plan was an unpaid bill: Revolut's
  file has no categories, so its charges were filed under Other, and the scan makes a regular
  payment a subscription only when its category's kind is subscriptions or leisure; the made-up
  name matches nothing in the catalogue. The scan also saves no last payment, so the bill reads
  unpaid until it is marked paid. Neither is changed here. Captures at 1280 and 390, light and
  dark: `m12-step-*`, `m12-done-*`, `m12-bills-*`, text and the stored rows in
  `m12-bills-before.json` and `m12-bills-after.json`. Tests: `billCards.test.tsx`,
  `onboardingDoneStep.test.tsx`, `onboardingForms.test.tsx`, `week-one-mails.test.ts`, and in e2e
  `onboarding.spec.ts` and `onboarding-server.spec.ts`. Counting paused ones, or only one kind, in
  the mail fails its test.

- **Setup's "Regular payments we spotted": each row says who and when, and is 44 px with a
  mouse too** (M13, with A5 and D4). The step was headed "Subscriptions we spotted" over a rent, a
  phone and a transit pass, and its button said "Track 2 subscriptions"; it is headed "Regular
  payments we spotted" and the button says "Track 2 on Bills". A Revolut transfer read "Regular
  payment to To Example Landlord": the finder drops the "To " Revolut writes before a payee (only
  that word, so "Tomasz" and "TOTAL" keep their names), and a bill under the payee's own name
  tracks it. A catalogue name keeps the statement's beside it where that says more: "Gym
  membership (Example Gym)", while "NETFLIX.COM AMSTERDAM" adds nothing to "Netflix"; the bill is
  still saved as "Gym membership". The meta line reads "3 charges, last 15 Oct", a day written as
  the import step before it writes one (`utils/dayText.ts`, shared with `dateRangeText`), and it
  wraps (A5). At 1280 the price field went from 64 x 20 inside a 30 px border to 44 px, the period
  from 32 to 44 px, and the tick's label from 59 to 64 px; a phone was 44 px already. Captures at
  1280 and 390, light and dark: `m13-step-*`, `m13-done-*` and `m13-bills-*`, with every row's
  sizes in `m13-bills-before.json` and `m13-bills-after.json`. Tests: `SubscriptionScan.test.tsx`,
  `recurringPayments.test.ts`, `onboardingForms.test.tsx`, and in e2e `onboarding.spec.ts` and
  `onboarding-server.spec.ts`. Dropping "To" without its space, or the statement's name shown
  where it says nothing more, fails a test each.

- **Hide brings the next different step, and setup and Getting started stop repeating each
  other** (M14). After the review's Revolut statement, setup's done step and Dashboard's Getting
  started listed the same three steps word for word (3 of 3), and Hide put Your next step in the
  card's place leading with the step the hidden card had just shown, "Import the rest of your
  year". Your next step now leads with the next step on Getting started's list once the card is
  hidden ("Review the subscription we spotted", then "set a budget for Eating out"), while there
  is one; with one step left that is the step, and an account that never had the card is not
  affected (`nextStepOnceHidden` in `shared/guidance/nextStep.ts`). The done step lists each
  step's title and page (0 of 3 the same); Getting started, a click on, says why. The day-2 mail
  drops the YNAB sentences the welcome already says word for word. Captures at 1280 and 390,
  light and dark: `m14-done-*`, `m14-getting-started-*` and `m14-after-hide-*`, with the lists in
  `m14-repeat-before.json` and `m14-repeat-after.json`. Tests: `guidanceNextStep.test.ts`,
  `DashboardNextStep.test.tsx`, `onboardingDoneStep.test.tsx`, `week-one-mails.test.ts`, and in
  e2e the two Hide cases of `orientation.spec.ts` (local-first and signed in). Skipping the first
  step with one on the list, skipping it for an account without the card, or never skipping it
  fails a test each, and never skipping it fails both e2e cases.

- **The withdrawal rate is said from Work optional only** (M15). "Raise your savings rate by one
  point" was followed by "Then: check the withdrawal rate you plan with.", and Breathing room's
  first step by "Then: raise your savings rate by one point, and check the withdrawal rate you plan
  with.": a check three circles off, read as if it came next. Your next step leaves it out of the
  Then line; from Work optional it is the step itself, as before. The button "Open Goals" stays:
  it opens Goals and nothing more, so "Set a savings goal" would promise what it does not do. The
  review's case came from the circles M1 inflated. Tests: `guidanceNextStep.test.ts`; listing it
  again fails both of its cases.

- **Setup's done step names the button a tour starts from** (M16). It said "take a page tour any
  time from the sidebar", where the button is What's New, which opens Take a Tour. It now says
  "take a page tour any time from What's New in the sidebar." The test reads the sidebar's label
  from `App.tsx` too, so a rename there (B2 in the next PR) fails it until both change. Tests:
  `onboardingDoneStep.test.tsx`; the old words, or another label in the sidebar, fail it.

- **A print says a tie as one** (M17). Two months that spent the same each said they "spent the
  least of these 12 months", and on another print four months each "spent the sixth most", which
  read as contradictions. A tapped petal that ties now says "October and November 2025 tied for
  the least spent. October 2025 kept money.", the year once when the months share it and both
  across a year end ("December 2025 and January 2026"); the print's text alternative names its
  ties the same way ("November and December 2026 the least"). A month with no tie reads as
  before. Tests: `printsSeal.test.ts`; without the tie, or with the year said twice, it fails.

- **Check your inbox points at Send the link again, and the confirm mails say once how long the
  link works** (M18). With no mail, the screen said to "create the account again with the same
  password", which a few tries took into the sign-up limit; it now says "No mail after a few
  minutes? Check spam, or send the link again.", under the button that does it. The confirm mail
  said "Open it within an hour" in its body and "The link works once, for 24 hours. Run out? ..."
  in a note: two lengths of time and a vague question. Both confirm mails now say it beside what
  the link does ("It works once, for 24 hours." in the first, "It replaces the ones sent before,
  and works once, for 24 hours." in the fresh link's), where it signs in on its own line, and the
  note "Expired? Open it anyway and choose Send the link again." Tests:
  `loginScreen.refusals.test.tsx` and `email-verification.test.ts`; the old note fails the second.

- **The mails name ING NL, as the importer does, and the welcome's subject holds after a setup
  import** (M19). The welcome and the day-2 mail listed "ING" among the banks whose files import
  as they are; the Import page lists "ING NL", and both mails now say that. The welcome goes when
  an address is first confirmed, and a Google sign-up has it while setup runs, so it is often read
  after setup has imported a statement. Its subject "Token Circles is ready for your first
  statement" was then untrue; it is now "Welcome to Token Circles: start with a year". Tests:
  `mail-bank-names.test.ts` holds both lists to the importer's labels and fails on "ING" or on a
  bank the importer does not read; `email-verification.test.ts`, `mail-catalogue.test.ts` and
  `welcome-once.test.ts` pin the subject.

- **Settings shows only the error while its answers could not be read, and clears it on the next
  load** (M21). About this space showed "Not answered yet." and "Nothing yet. A circle asks ..."
  above "Couldn't load your answers. Reload the page to try again.", and the error stayed after a
  later load succeeded. The error now takes the place of the answers, the next load that succeeds
  clears it, a failed load for a profile no longer open says nothing, and a failed save stays said.
  Tests: `AboutThisSpace.test.tsx`; without the clearing, the hiding or the profile check, one of
  them fails.

- **The stop page's buttons are on the app's blue, and a badge toast's button on the text green**
  (D1, first-week parts). The page a mail's stop link opens set Unsubscribe and Back to the app in
  white on #4f6ef7, 4.28:1, under the 4.5:1 their 14px text needs; they are now on the app's blue,
  #3b6fe0, 4.63:1. In the light theme, a badge toast's "See badges" or "See my prints" was 12px
  #14985a on the toast, 3.70:1; it now takes `--success-text`, the green "Met" has, 5.39:1. The
  icon and the border keep `--success`, and the dark theme reads as before (7.36:1). Tests:
  `week-one-unsubscribe.test.ts` measures the page's button and link, and
  `successTextContrast.test.ts` reads the toast's rule; on the old colours both fail.

- **The local-only confirm asks in a heading and says the rest in two short lines, with 44px
  buttons on a phone** (D5). It was one paragraph with no heading, five lines at 390 px (six in
  the review's capture), and its buttons were 39 px tall. It is now headed "Keep your data in this
  browser only?", which names the dialog, then "Nothing syncs to the cloud, and Settings can switch
  back." and "Your account stays empty and sends no first-week mails." (177 characters down to 148;
  each line wraps to two at 390 and in the 400 px dialog on a desktop). Over the demo's examples,
  a workspace of the person's own or one it could not read, one line says that first. A confirm
  can now carry a title and a few lines (`confirmStore.ts`, `ConfirmDialog.tsx`), and every
  confirm's buttons are 44 px tall on a phone. Tests: `ConfirmDialog.test.tsx` (heading, name,
  lines, the phone rule), `localOnly.test.ts`, and the setup tests that read the confirm.

- **Check your inbox gives a phone 44px targets** (D6, this screen only). At 390, Send the link
  again was 300x37, Back to sign in 90x20, and the footer's Contact support, Privacy and Terms
  121x20, 38x17 and 32x17. On a phone they are now 300x44, 90x44, 121x44, 44x44 and 44x44; the
  card grows from 490 to 546 px, and the desktop is as it was. The sign-in and create stages keep
  their footer until the accessibility pass, so only this stage sets the taller one. Tests:
  `loginScreen.refusals.test.tsx` (the classes on this stage alone, and the phone rules) and
  `check-inbox-layout.spec.ts`, which measures each target at 390 and fails on the old styles.

- **A mail's step links are a fingertip tall on a phone** (D10). The welcome's "Open Import →",
  "Open Bills →" and "Open Progress →", and the day-7 mail's next step, were 16 px tall at 390.
  A phone rule in the mails with steps makes each 44 px tall (20 px of line, 12 px above and
  below); a wider screen draws them as before, and no other mail's output moves (the four mails
  that show an amount keep their pinned digests). No words changed. Tests:
  `mail-catalogue.test.ts` checks every step link and the rule, in the mails with steps alone.

- **The first-week switch takes a tap anywhere on its row** (D11). Only the switch did, which is
  44x26 at 390. Its row, 312x77 there and 786x77 at 1280, is now the switch's label: a tap on
  "First-week mails", on the line under it or in the space around them flips it once, and while it
  is fixed off after an unsubscribe the row takes no tap. Nothing moves on screen, and the switch stays the one
  control a keyboard or a screen reader meets. ToggleField does this for a row that asks for it
  (`wholeRow`); its other rows (Bills, Housing, the retirement planner) are as they were. Tests:
  `settingsWeekOne.test.tsx`; without `wholeRow` a tap on the words saves nothing.
- **Setup run again over an account that holds data no longer offers to keep it in this
  browser.** "Keep my data in this browser only" leaves the account's data on the Worker and
  reloads into a local workspace that shows none of it. Run again from the tour menu over an
  account with one account in it, setup offered the switch; after it the app opened setup over an
  empty local workspace and Accounts listed nothing, while the Worker still held the account (1
  before and after) and the session stayed signed in. Only Settings, Storage, Server brought it
  back. Setup now asks the Worker what the account holds each time the space step opens
  (`accountHoldsData` in `localOnly.ts`: an account, a transaction or a budget in any profile, as
  GET /api/profiles counts them) and offers the switch only on a fresh "nothing", which a new
  account's first setup still gets. Tests: `localOnly.test.ts`, `localOnlyAccount.test.tsx` (data
  in a second profile, a reload mid-setup after an account was made, asked again on each visit
  with nothing offered until the Worker answers, the latest answer kept, a Worker that cannot
  answer), `onboardingOverExamples.test.tsx`, and in e2e `onboarding-server.spec.ts` (run again
  over an account with an account in it). With the old rule four fail, and the e2e case; counting
  an unanswered ask as nothing, keeping the earlier answer while asking, asking once, or taking
  every answer fails one or two each.
- **Release case 4.7 runs its local pass on profiles of the person's own.** It failed in
  local-first, at 70a3431d too, and was read as setup ignoring the profile's import rules. It is
  not: the local pass runs over the demo, whose two profiles are examples, and setup over an
  example makes a space of its own (removing the examples) and reads the statement with that new
  profile's rules, none stored, so the default ones. A probe logged the read on profile 4 with
  rules stored for 1 and 2 only. With both profiles renamed first, so neither is an example, the
  case passes in both runtimes: each read files under its own profile's rules. The unit guard for
  the behaviour was already there (`importRulesFollowProfile.test.tsx`, the wizard relaunched
  after a profile switch). Whether a space made over an example should take over the example's
  edited rules is left as it is, a question for maff.
- **A file set aside leaves its starting balances behind.** The import flow kept each account's
  starting balance and date through Cancel, setup's Remove and choosing another file: `resetForm`
  cleared neither. They went to the next file's accounts of the same name, and because a YNAB
  register's own Starting Balance only fills an empty field, they kept that file's own out too. A
  register removed in setup's statement step, then a later export of the same plan, opened Test
  Checking at the first file's 1,250.00 instead of its own 1,500.00, and Test Savings, which the
  later file gives none, at 3,000.00. Setup shows no starting balance to check, and neither does
  the Import page's bank summary (a register without an Account column opens on it); a register
  that names its accounts goes through the columns step, whose account row shows the old figure.
  M2 does not undo it: setup works back only the balances typed in it, and the list after an
  import reads the accounts as stored, so it shows the wrong balance beside its field to set it.
  `resetForm` now clears both, in the Import page's flow and setup's. Tests:
  `ynabExportFlow.test.tsx` (a register cancelled on Bank Imports, then another) and
  `onboardingFirstImport.test.tsx` (a register removed in setup, then another). Without the
  balances cleared both fail; without the dates the first does, on the starting date.
- **The phone-width setup walk measures Done's next steps once they are in.** It read their
  heights as soon as Done had settled, but the steps follow the badge evaluation, which can finish
  later: one full run failed there on "the panel stays on a 390x844 screen on every step, light",
  with no steps to measure (`Expected: > 0, Received: 0`). The walk now waits for the first step
  link to show before it measures them. Test change only, in `onboarding.spec.ts`.
- **Getting started's cushion case reads the card in one pass.** In CI it failed in both runtimes
  on #693 and #694: after the second savings account the card kept "covers 18 days" for 30 s. The
  app was not stuck. A probe showed the evaluation after the second account holding both accounts,
  the card working its steps out again 10 to 30 ms later without the cushion, and the page showing
  those two steps when the wait gave up. The test read the card row by row: one poll counted three
  rows, the card dropped the third, and the read of the third row waited for it. With no action
  timeout that read never returned, so the poll failed on the last list it had, three rows. On one
  core (`taskset -c 0`) the local-first case failed 10 of 12 and 6 of 6 repeats that way; the
  logged poll call started at three rows as the card changed and ended 29,085 ms later. `stepsIn`
  in `orientation.spec.ts` now reads every row in one `evaluateAll`. Test change only: all four
  cushion cases, 8 repeats each on one core, 32 passed.
- **An imported row files under a category of its own type.** Every new profile now starts with
  the income categories Gifts and Investments (94586cf6), and an import matched a row's category
  by name alone, so an expense row under "Gifts" (a present bought) went into the income Gifts and
  no expense category was made for it. Before, it got an expense Gifts with the kind gifts. Both
  runtimes now match by name and type, with one rule in `shared/importCategories.ts`: an expense
  row files under the expense category of its name, made if there is none; an income row under
  the income one, and with none under the expense category of that name, as money back (a refund
  in Groceries stays Groceries', as `shared/guidance/facts.ts` reads it); a transfer row by name
  alone, as before. An income category is made only when no category of either type has the
  name, so an income row and an expense row of a new name share the one expense category, in
  whatever order they come. The preview lists each name once. On the Worker a new category now
  takes its row's type, as it already did in local-first, instead of the type set for its name or
  a guess from words in it (the guess, `INCOME_KEYWORDS`, is gone). Test: the contract scenario "a
  new profile's import files each row under a category of its own type", on D1 and IndexedDB.
  With the old matching it fails in both, at the preview (`new_categories` empty); without the
  money-back rule it fails at the preview too, offering an income Groceries.
- **A file set aside takes all its preview options with it.** `resetForm` cleared the starting
  balances and dates (2ae16fd0) but kept the date range (`importStartDate`, `importEndDate`), the
  budgets from spending, the account types and the tracking start date. The bank summary
  (89b13585) goes from a file straight to its import without the preview step that shows them,
  so a second file was imported with the first one's date range or budget backfill where nobody
  could see it. `resetForm` now clears all five, on the Import page and in setup. Tests:
  `resetFormOptions.test.ts`, one per option; leaving out any one of the five resets fails its
  test.
- **A loan adds back only the principal its own payments spent.** The savings rate counts loan
  principal repaid as kept where its payments were spending (review A5). The add-back was pooled:
  every expense under the Debt payments kind counted, plus any other expense within 1% of a
  payment due, and the cap was on the total. So a mortgage paid by transfer, beside a card paid as
  a Debt payments expense of the same 1,000, or a 995 childcare fee, still counted its principal
  as kept on top of `cash` (the review's probe: 0 added for the transfer alone, 1,000 and 995 with
  the other expense). `principalKeptIn` now works loan by loan: a loan's payments are the entries
  the size of a payment its schedule has due that month, a transfer first, then a Debt payments
  expense (within 5%, since the kind says it is a loan's: Jordan's personal loan is due 103.57 and
  paid at 105), then an expense under Housing, Other, no kind or no category (within 1%). A
  payment found as a transfer was never spending and adds nothing; each loan adds its principal
  in the window up to what its own payments spent. Childcare, groceries and the other kinds are
  never taken for a payment. Tests in `guidanceFacts.test.ts` ("a loan paid by transfer, beside an
  expense of its payment size"): all three fail on the old code; looking for transfers last fails
  the Debt payments case; taking any kind fails the childcare case with no transfer; a 1% leeway
  for Debt payments fails the Jordan example in `guidanceExamples.test.ts`.
- **Setting today's balance after an import reads the account at Save.** `ImportBalances` worked
  the starting balance back from the account as its list read it, when the import finished. An
  entry saved on that account while the list was up (Quick entry, another tab) had moved the
  stored balance since, so the starting balance came out off by that entry. Save now reads the
  account as stored first and works back from that. Test: `importBalances.test.tsx`, "works back
  from the account as stored at Save, not as the list read it", which fails without the read. The
  test that reads the figure back now has the stored account change when the figure is set, as it
  does, rather than before Save.
- **A file setup hands to the Import page keeps the balance typed in setup.** "Open in Import"
  finished setup then (it leaves setup waiting now, see Setup wizard), and finishing forgot setup's
  "Balance today" figures (`forgetTypedBalances`)
  before the handed file was imported, so that import added up on top of the typed balance, the
  double count M2 removed. The figures now go with the file (`HandedImportFile.typed`), and the
  Import page works the file's import back from them, once, before it lists the balances. Setup
  left any other way still forgets them, and the Import page drops them after the next import
  finishes. Tests: `onboardingFirstImport.test.tsx` ("goes with a file handed to the Import page")
  fails without the figures in the hand-off; `importOpensHandedFile.test.tsx` ("works the handed
  file's import back from the balance typed in setup") fails without the page taking them, the
  account reading 1,228.00 instead of 1,240.50.
- **One rule says what a catch-all category is.** Getting started's "Set a budget for ..." step
  (`biggestUnbudgeted` in `monthFacts.ts`) passed over any category named Other or Misc, by its
  name alone, while the circles' facts take one as a catch-all only when nothing gives it a kind:
  Other with a kind set on it, or under a parent with one, is that kind's. The rule is now one
  function, `isCatchAllCategory` in `shared/guidance/kinds.ts`, read by both. Test:
  `monthFacts.test.ts`, "is no catch-all once something gives it a kind, as the circles read it",
  which fails with the name-only rule.
- **A profile switch does not count the new profile's entries as uncategorised.** On
  Transactions, `categoriesLoaded` stayed true across a switch, so until the new profile's
  categories came in, its filed entries were checked against the old profile's list and counted
  as without a category: the "entries without a category" list from Getting started showed them,
  briefly or, with a slow read, for as long as it took. The page now keeps which profiles the
  category list answers for (`categoriesAnsweredFor`, as the account list already did) and reads
  it as loaded only for the profiles read now. Test: `transactionsUncategorisedLink.test.tsx`,
  "takes no filed entry for uncategorised while the new profile's categories load", which fails
  without it.
- **Reset to defaults matches each default by name and type.** After the import fix above, an
  import can leave an expense Gifts beside the default income Gifts. The reset keyed its kept
  categories by name alone, so it folded the expense Gifts into the income one, its expenses with
  it: the import's bug again, through the Danger Zone. Both runtimes now reset by one plan,
  `planCategoryReset` in `shared/defaultCategories.ts`. Each default is set back on the lowest-id
  category of its reset name and its own type, or, with none of that type, the lowest-id one of
  that name, so a default whose type was changed comes back as before. Another category of that
  name is folded into it, entries and budgets, only when it has the default's type; otherwise it
  goes as any category that is no default does, its entries left with no category. Tests: the
  contract scenario "resetting the categories matches each default by name and type", on D1 and
  IndexedDB, fails on the old reset in both (the present landed in the income Gifts); it also
  checks that Salary made an expense category comes back as income with its entry.
  `categoryResetPlan.test.ts` covers the plan; preferring the lowest id whatever its type fails
  its first case, and folding in whatever the type fails the contract scenario.

### Design documentation

- **`PRODUCT.md` and `DESIGN.md` at the repository root.** `PRODUCT.md` says who the app is for,
  what each page is for, the brand line and the copy voice; `DESIGN.md` holds the visual rules
  (type, colour, the orbit motif, shape, icons, navigation, motion, charts, states and what never
  to do) and marks each one as true today, behind the redesign gate, or a target with the phase
  that brings it. The design tools and agents that make visual decisions read both before they
  draw; token-level rules stay in `frontend/src/styles/themes/README.md`. The counts in
  `DESIGN.md` come from a census of `frontend/src` taken on 10 Dec 2026. No app code changes.

### Dependencies

- hono 4.13.18 in `worker/` (from 4.13.14). It fixes the five advisories in the GitHub Advisory
  Database since 12 November (GHSA-h7mg-cq63-vhpq, GHSA-4m76-xfj5-7975, GHSA-4h7h-rv7c-7m2v,
  GHSA-3gg2-335m-rxc6, GHSA-46wx-v44x-9hh2, all fixed in 4.13.16), and four that hono published on
  11 November and fixed in 4.13.18 (GHSA-92p4-j3wq-jmqx, GHSA-39q9-qp46-w8xg, GHSA-h25j-2p75-qj33,
  GHSA-74fm-fwc7-3fwp), which the database does not list yet, so Dependabot has not raised them.
  None of them reached this Worker: it uses none of `csrf()`, `mount()`, `css`, `validator()`,
  `bodyLimit()` or `serveStatic()`, and Hono's default router serves its routes with TrieRouter,
  which the router advisory does not affect. RegExpRouter refuses 24 of the 239 distinct method and
  path pairs, for example `/api/accounts/:id` after `/api/accounts/history/timeline` (a fixed
  segment and a parameter in the same place), so renaming one route would not change the router.
  Checked on 4.13.14 and 4.13.18 by asking the running Worker which router it chose.
  `security-hardening.test.ts` now pins that a 404 for a path holding an encoded line break carries
  the app-wide headers. The worker lockfile moved only hono, under pnpm 10.
- Every open Dependabot update, as one owner PR with both lockfiles regenerated under pnpm 10:
  `worker/` takes @simplewebauthn/server 14.1.0, hono 4.13.19, postal-mime 4.2.1 and
  @cloudflare/workers-types 5.20261120.1 (#710, superseding #705); the frontend takes d3 7.9.2
  (#709), chart.js 4.6.1 (#688), vite-plugin-pwa 2.0.0 (#631) and the 16 dev-tooling bumps of #703
  (eslint 10.15.0, prettier 3.10.1, vitest 5.1.1, Playwright 1.65.1, typescript-eslint 8.73.0 and
  the rest). vite-plugin-pwa 2.0.0 has no source change from 1.3.0, only a wider optional peer
  range and a Node 20.19 floor; the build is byte-identical with either. Prettier 3.10.1 reformats
  nothing. vite-plugin-solid 2.11.17 inlines solid-js in jsdom tests where 2.11.14 kept it
  external, and an inlined runtime is reset by `vi.resetModules()`: a component imported after the
  reset ran on a second Solid and its onMount never fired, failing 127 tests in 11 files.
  `vitest.config.ts` now externalises solid-js itself, as the plugin used to.
- Dependabot alerts #64 (minimatch, GHSA-g3hv-75wg-m249) and #62 (glob, GHSA-3g3m-2fjr-6pw4), both
  build or lint time. eslint-plugin-sonarjs 4.2.3 moves to minimatch 11, and eslint-plugin-import-x
  is deduped onto it. glob comes only from workbox-build 7.4.1, the latest, which still asks for
  glob 11, so the overrides get a floor scoped to the vulnerable range,
  `"glob@>=9.0.0 <14.0.2": "14.0.2"`; the service worker and its 153 precache entries build
  byte-identical with glob 11 and 14. sonarjs 4.2.3 adds `no-fixed-wait-in-tests`, which flags five
  `waitForTimeout` calls in the E2E helpers: each carries an inline disable with its reason, and
  the rule stays on for new code.
- The pnpm overrides are now also listed in `pnpm-workspace.yaml`, and `worker/` has its own
  `pnpm-workspace.yaml` with the worker's. Dependabot writes lockfiles with pnpm 11, which reads
  overrides only from that file, so every lockfile it wrote since October came without the
  overrides block, and CI's frozen pnpm 10 install refused it with
  `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`. package.json keeps its lists too, because pnpm 10 with
  `--ignore-workspace` (how CI installs `worker/`) reads only package.json.
  `pnpmOverridesInSync.test.ts` fails when the two lists drift, at the root or in `worker/`.
- The second batch of Dependabot updates, as one owner PR: `worker/` takes hono 4.13.23 and
  @cloudflare/workers-types 5.20261127.1 (#714); the frontend takes chart.js 4.6.2 (#716), jsdom
  31.0.1 (#718) and the nine dev-tooling bumps of #715 (vitest and @vitest/coverage-v8 5.1.2,
  typescript-eslint 8.74.0, vite 8.4.0, eslint-plugin-solid 0.20.1, @types/node 26.6.11,
  typescript-plugin-css-modules 5.3.1). Every one of these Dependabot lockfiles installed under
  CI's frozen pnpm 10, which is the proof that listing the overrides in `pnpm-workspace.yaml`
  works. typescript-eslint 8.74.0's `no-deprecated` now checks each member of a union-typed
  argument, which found a zod refine passing `message` (now `error`) and an E2E helper passing
  `isVisible()` a timeout it ignores; the helper now waits for the leave prompt with `waitFor`.
  jsdom 31 resolves `var()` in computed styles (an undefined one falls back to jsdom's default
  face), so the InfoTip test that came with the pre-tag polish now names both fonts it compares.
  The login dialog's Escape test also failed under jsdom 31; it raced the history traversal under
  jsdom 30 too, and #719 made it wait for the traversal on both.
- Dependabot alert #70 (glob, GHSA-qxr8-q827-836c) covered the glob 14.0.2 that the previous
  override pinned. The override is now `"glob@>=9.0.0 <14.0.6": "14.0.6"`, in package.json and
  `pnpm-workspace.yaml`; the service worker builds byte-identical with 14.0.2 and 14.0.6, 146
  precache entries.
- solid-js stays on 1.9. `.github/dependabot.yml` ignores its major updates, so #717 (2.0.4) is not
  taken and no 2.x PR comes back each week: a trial of 2.0.3 on 2026-11-19 failed 855 unit tests
  and was not faster, so the move to 2 comes later, in stages.
- The third batch of Dependabot updates and five alerts, as one owner PR. The frontend and pwa-kit
  take solid-js 1.9.20 (#721; bug fixes only, among them `lazy()` rendering an already-loaded
  component synchronously on remount and `createRoot`'s dispose no longer holding on to `fn`),
  `worker/` takes @cloudflare/workers-types 5.20261129.1 (#722), and the root and frontend take
  eslint 10.16.0 (#724, with @eslint/config-array 0.23.7), which reports no errors. cross-spawn
  7.1.2 (#723) closes alerts #71 (GHSA-ghv9-86vm-4v8m) and #75 (GHSA-m6qr-m48x-3xhh); both are
  Windows-only and cross-spawn comes only through eslint. dompurify enters only as an optional dependency of jspdf 4.2.1 (`^3.3.1`),
  which loads it only for `html()`, a method the app never calls; the override is now
  `"dompurify@<3.5.1": "3.5.1"`, closing alerts #73 (GHSA-qm7q-q8h9-jg8q) and #74
  (GHSA-hrxw-jjj6-2g2j). terser has no direct dependency (it comes through @rollup/plugin-terser
  under workbox-build, and as vite's optional peer), so a new override,
  `"terser@>=5.0.0 <5.51.4": "5.51.4"`, closes alert #72 (GHSA-6jpm-p5cq-9q44). Both overrides are
  in package.json and `pnpm-workspace.yaml`. Both lockfiles install frozen under pnpm 10, and the
  root one moved only these packages.

### The redesign gate, its tokens and the rail's icons (brand redesign, phase one, foundation)

Nothing here changes what production shows: its gate stays closed. Production does download the
rail's code and styles without running them, until a follow-up loads the rail on demand: its entry
files are about 10 KB of JS and 3 KB of CSS (gzip) larger than main's, most of that the rail. Type
v2 is the first rule that keys on the gate's mark on `<html>`, so the deployed dev build and PR
previews show it.

- **One gate for the Orbit rail and type v2** (`frontend/src/core/redesignGate.ts`,
  `redesignShown()`), read once per load. A production build opens it only with
  `VITE_ENABLE_REDESIGN=true` and reads nothing else, so it folds to a constant there (the
  production bundle holds no `tc_redesign`). Any other build takes `localStorage.tc_redesign` `'1'`
  or `'0'` first, then `VITE_ENABLE_REDESIGN` `true` or `false`, then opens in mode `dev` (the
  deployed dev build and PR previews) and stays closed in `development` (`pnpm dev`, the E2E server)
  and `test` (vitest). `index.tsx` sets `data-redesign` on `<html>` before render when it is open.
  `VITE_ENABLE_REDESIGN` is typed in `src/types/global.d.ts`. Tests:
  `src/core/__tests__/redesignGate.test.ts` (all four rules with `vi.stubEnv`, blocked storage, the
  answer kept until a reload, the attribute, the call before render, and a source check that keeps
  the production build folded).
- **Motion tokens**, declared once on `:root` in `dawn-light.css`: `--motion-fast` 120ms,
  `--motion-base` 200ms, `--motion-slow` 320ms, `--ease-standard` `cubic-bezier(0.2, 0, 0, 1)`,
  `--ease-exit` `cubic-bezier(0.3, 0, 1, 1)`. `--ease`, used with a fallback in four places and
  never defined, is left as it is.
- **The rail's sidebar tokens** in both themes, beside `--sidebar-*`, from the mockup's `--sb-*`
  values: `--sidebar-raise` (`#0d1530` dark, `#101a38` light), `--sidebar-edge`, `--sidebar-line`,
  `--sidebar-line-strong`, `--sidebar-token`, `--sidebar-hover`, `--sidebar-mute` (`#8696bd`) and
  `--sidebar-focus` (`#eaf0ff`). `src/__tests__/redesignTokens.test.ts` measures them on
  `--sidebar-bg` and `--sidebar-raise`: labels and captions 4.5:1 or more (`--sidebar-mute` 5.80:1
  at worst), the focus ring 3:1 or more, and a `--sidebar-line-strong` ring on a `--sidebar-token`
  disc 2.29:1 against the dark rail (the bare line 2.07:1 there; the rail entry below raised both). The
  themes README lists both sets.
- **The rail's icon set** (`frontend/src/components/OrbitRail/icons.tsx`): the mockup's glyphs on a
  24 px grid with a 1.6 stroke and round caps, as `PAGE_ICONS` (the 20 router pages but the 404),
  `GROUP_ICONS` (Planning, Calculators, Reports, Tools) and `CONTROL_ICONS`, drawn by `RailIcon`.
  Reports (a sheet with a rising line) and Tools (a spanner) are new. `navItems` keeps its own paths
  for the old sidebar. `OrbitRail/__tests__/icons.test.tsx` checks every page and group has a glyph,
  no two pages share one, no group borrows a page's, and every glyph keeps the frame.
- **Type v2, only with the gate open**: IBM Plex Sans for text (400, 500, 600) and Jost 600 for the
  display face (page titles, headings, the wordmark, card totals); JetBrains Mono stays. New
  dependencies `@fontsource/ibm-plex-sans` and `@fontsource/jost` (^5.3.1). `styles/index.css`
  imports their latin and latin-ext files beside Inter's; the new
  `styles/themes/redesign-type.css`, imported after the themes, sets `--font-inter`,
  `--font-display` and `--font-display-word-spacing` (0em: Jost's own word space is wider than
  Plex's, so the 0.08em Fraunces needs goes) under `:root[data-redesign]`. The token names and the
  default `:root` values do not change. The block has its own file because the theme guards refuse a
  token declared twice in `dawn-light.css`. Cost: eight woff2 files, 137,220 bytes (Plex 119,908 for
  three weights in two subsets, Jost 17,312), fetched only while the gate is open; none is in the
  service worker's precache. With the gate closed, Dashboard and Transactions render pixel for pixel
  as before and no Plex or Jost file is requested.
- **Type v2 draws basic Latin from the latin file.** fontsource's subset stylesheets carry no
  `unicode-range`, and of two rules for one family and weight the last one defined is the first
  asked for a character. With latin-ext imported last, Plex's latin-ext files, which also map "a"
  and "b", drew those two letters in every word. Where text is fitted to the pixel grid (FreeType's
  light hinting, the Linux default) they sat one pixel low beside their neighbours: measured in
  Chrome in the rail's names (14 px, weight 500), and at 16 px in 500 and 14 px in 600.
  `styles/index.css` now imports latin-ext before latin for Plex and Jost, so latin is asked first
  and a latin-ext file is fetched only for a character latin lacks. Inter, Fraunces and JetBrains
  Mono keep their order: they are what the closed gate shows. Test: `typeV2.test.ts` pins the order
  for each family and weight.
- **Charts on pages follow the gate; PDF reports do not.** Main-thread Chart.js charts
  (`Chart.tsx`, `ChartWrapper.tsx`) set `Chart.defaults.font.family` to the Plex text stack only
  with the gate open (`components/chartFontDefaults.ts`, which imports nothing but the gate, so a
  chart page loads no extra chunk); closed, Chart.js keeps its own default. PDF reports, text and
  charts, stay in Inter and Fraunces until the gate opens for everyone: a report embeds its own
  TTFs and changes type as a whole. The chart worker and `clientPdfReports.ts` are as before and do
  not ask the gate. Tests: `src/__tests__/typeV2.test.ts` (main's default font tokens byte for
  byte, the gated block and nothing else declaring a font token, the imports) and
  `src/components/__tests__/chartFontDefaults.test.ts` (both gate states, the family against
  `--font-inter` under the gate, the chart components' imports reaching no font file, and the
  worker and the report builder leaving the gate alone). `displayWordSpacing.test.ts` now expects
  the 0em under the gate beside the 0.08em default.

### The Orbit rail on desktop and tablet (brand redesign, phase one)

With the gate open and a window wider than 768 px, App draws the Orbit rail
(`frontend/src/components/OrbitRail/`) where the sidebar was. With the gate closed, and on a phone
for now, the sidebar block draws as before: App wraps it in a `<Show>` and leaves it byte for
byte.

- **Three layouts by width, and a pin** (`railState.ts`). Open from 1440 px: 248 px, labels beside
  34 px tokens, groups unfolded in place. Rail from 1024 px: 76 px, 40 px tokens. Captioned from
  769 px: 88 px, 44 px tokens with a caption under each, no hover and no pin. At 768 px and below,
  today's drawer. `localStorage.sidebarPinned` (`'1'` or `'0'`) overrides the width on desktop and
  wide windows only; with no key the width decides. matchMedia listeners follow the width and a
  `storage` event follows the pin from another tab.
- **Pages and groups** (`railModel.ts`): Dashboard, Transactions, Categories, Accounts, Bills and
  Progress as tokens; Planning, Calculators, Reports and Tools as groups; Settings and Tours in the
  foot. The open layout keeps unfolded groups in `sidebarGroupsOpen`, in its existing shape, by
  group label; a group never touched starts folded.
- **Tokens, pills and flyouts** (`RailToken.tsx`, `RailGroup.tsx`, `orbitGeometry.ts`,
  `OrbitRail.module.css`). On the 76 px rail a label opens as a pill over the page after a 120 ms
  dwell (none once the rail is warm, or on keyboard focus), revealed by `clip-path` in 200 ms. A
  group opens a fixed flyout beside the rail, inside the window, revealed by `clip-path: circle()`
  from its token in 280 ms; its arc is a circle centred on the token with every page's node on it
  and the caption at the first label's left edge. A flyout opened by hover closes 250 ms after the
  pointer leaves, with a safe triangle toward it; a closed flyout is inert. `main` never moves: it
  has one left offset per layout.
- **The moon**: 6 px in `--sidebar-active-text`, on the ring of the current page's token at -45
  degrees, on its group's satellite when the group is folded, on its inline node when unfolded; on
  navigation it travels in one 320 ms move.
- **Keyboard**: groups are disclosure buttons. Enter, Space or Right open one and move focus to its
  first page; Up, Down, Home and End move inside; Escape or Left close it and return focus to the
  token, and so does choosing a page from the keyboard. App's period keys skip targets inside the
  Main nav (`core/domFocus.ts`, `isInMainNav`).
- **Household placeholder** (`RailHousehold.tsx`): the chip (`profile-dropdown-btn`) opens today's
  profile menu in a plain popover beside the rail, with Manage Account and Logout, and Login shows
  in its place when signed out. The next entry replaces it.
- **App and layout**: `App.tsx` renders `<OrbitRail>` as the `<Show>` fallback and sets `data-rail`
  on the shell; `Layout.module.css` gives `main` `margin-left: var(--rail-offset)` (76, 88 or
  248 px). The sidebar's 240 px is used only by the old `.sidebar` and `.main` rules; the phone
  toggle's offset belongs to the old drawer, and no toast, bar or modal depends on it.
- **Tokens** (`orbit-dark.css`, `dawn-light.css`, themes README): `--sidebar-line-strong` is now
  `rgba(110, 155, 255, 0.4)` (bare line 2.07:1, ring on a disc 2.29:1, dark rail); a ninth token,
  `--sidebar-accent` `#6e9bff` (7.30:1 on the dark rail, 6.68:1 on its raise), strokes the arc, the
  nodes and the current page's ring; `--sidebar-edge` goes from 0.34 to 0.65 alpha so the edge of a
  pill or flyout reaches 3:1 on every page ground (3.30:1 dark, 4.42:1 light).
- **Tests**: `OrbitRail/__tests__/` (`railModel`, `railState`, `orbitGeometry`, `OrbitRail` for
  render, keyboard, pin, household and the inert flyout, and `railCopy`, which reads the folder's
  strings for em dashes and retired words), `domFocus.test.ts` (`isInMainNav`),
  `redesignTokens.test.ts` (the bare line at 2:1, the accent at 3:1 on the rail and the raise) and
  `floatingEdges.test.ts` (the pill and the flyout on the rail's raise, the popover on the floating
  pair). `tests/redesign/rail.spec.ts` opens the gate through localStorage: 12 cases, 6 of them
  `@smoke`, covering mouse, keyboard and touch, the pin, the period keys, the moon, rings,
  satellites, flyouts, group names, reduced motion and 200 % zoom.

### The household chip, the profile popover and the rail's foot (brand redesign, phase one)

With the gate open, the Orbit rail's foot holds Settings, Tours and the household chip, and the
chip opens the profile popover in place of the placeholder. With the gate closed none of
this renders: the old sidebar block is unchanged, and the three pages below keep their `h2`.

- **The chip** (`RailHousehold.tsx`, `OrbitRail.module.css`): the profiles in view (the selection
  and the primary) as 26 px linked circles with initials, the primary first and filled in
  `--sidebar-accent`; past three, two circles and `+N`. Open, the names follow, as the old header
  writes them, and a long line of names ends in an ellipsis at the row's width. On the captioned rail its caption is an `::after` from `data-caption`
  (`chipCaption`): the name when it has 11 characters or fewer, else its first word, or
  `N profiles`. The full names stay in `aria-label`, after the count when several are in view, and
  the name span keeps the old header's text. The chip's pill stays shut while the popover is open.
  With no profile at all a Login token takes the chip's place; otherwise the chip stays, and with
  nobody signed in its popover offers Sign In.
- **The popover** (`#rail-household`, `role="dialog"`, `aria-label="Profiles"`): 292 px, fixed
  8 px right of the rail with its foot level with the chip's, rendered only while open. Focus moves
  to its first checkbox; Escape closes it and focuses the chip; a click outside (App's handler,
  through the `profileDropdown` class) or focus leaving it for another control closes it. A rail
  surface: `--sidebar-raise`, `--sidebar-edge` and the rail's text tokens. Rows keep the profile
  menu's behaviour and ids: `[data-profile-id]` with a checkbox (`aria-label="Include <name>"`, a
  44 px cell, its ring on `label:has(input:focus-visible)` only), then the name in a button that
  makes that profile the primary (the row's first `span`, as before); the `primary` marker in
  `--sidebar-accent`; Create Profile
  (`profile-create-item`, which closes the popover before the dialog opens), Manage Account and
  Logout, or Sign In. A refused untick of the last profile puts the tick back. Escape, a click
  outside and focus leaving apply the ticks, as closing the old menu does; Logout closes the
  popover without applying them, so nothing refetches for a session that is ending. It
  rises 6 px in 120 ms, and appears in place under reduced motion.
- **The foot**: Settings and Tours sit in a sticky foot at the bottom of the rail's list, on the
  rail's ground, with the chip one `--gap` below them (4, 6 or 2 px by layout; it was 10). While
  more of the list waits below (`data-more` on the scroll box), a 28 px gradient into
  `--sidebar-bg` fades the list's last rows. Not a CSS mask: a mask on the list also hides the fixed
  pills and flyouts that open out of it. The moon follows Settings while the list scrolls under it.
- **Groups on the open rail**: a group with no stored choice in `sidebarGroupsOpen` unfolds when
  it holds the page on screen; a stored choice wins, and only the user's toggles are stored. In
  every layout the token of the group that holds the page carries `data-current`, as before.
- **The pin's name** says what a press does next, "Keep the sidebar open" or "Collapse the
  sidebar", in `aria-label` and `title`. `aria-pressed` is gone; the chevron turns on
  `data-pinned`.
- **Page titles** (`components/PageTitle.tsx`): Dashboard, Counterparties and Tags title themselves
  with an `h1` when the gate is open, where the old sidebar's brand `h1` is not drawn, and with
  today's `h2` when it is closed. Their stylesheets style both tags alike: 0 differing pixels in the title's box, in
  both themes at 1x and 2x. `tests/page-animations.spec.ts` reads the visible `h1` inside `main`
  with the gate open.
- **Tests**: `OrbitRail.test.tsx` (circles, captions, focus, Escape, focus leaving, ticks, the
  primary, Create Profile's order, signed in and out, Login with no profile, open groups, the pin's
  name), `pageTitle.test.tsx`, `floatingEdges.test.ts` (the popover is a rail surface; its text and
  rings read on the raise in every theme), `tests/redesign/rail.spec.ts` (20 cases: the popover,
  check 6's focus ring, contrast in both themes, the foot and its fade, open groups, the captioned
  caption, local-first after Logout, the open chip with every profile in view), `tests/signed-in.ts` (`expectSignedIn`, `expectNoLogout`,
  `clickLogout`, so the sign-in specs prove a session the same way with either navigation) and
  `release-helpers.ts` (`profileMenuIsOpen` reads the page without waiting for an item).

### The rail's look: the lit page, rows that line up, one stroke weight (brand redesign, phase one)

With the gate open, the page on screen now stands out from the rest of the rail, the open layout's
rows line up, and the household chip sits in the rail as a row. With the gate closed nothing renders
differently.

- **The lit page** (`RailToken.tsx`, `RailGroup.tsx`, `OrbitRail.module.css`): every page token
  holds a second copy of its glyph in a `.lit` layer, filled with `--sidebar-accent` and drawn in
  `--sidebar-bg`, and closed to `clip-path: circle(0 at 84% 16%)`. The page on screen opens it to
  `circle(100%)`: the token reads 6.8:1 against a resting one in dark and 6.6:1 in light (it was
  1.2:1), and its glyph 7.3:1 on the fill. The wipe starts in the moon's corner and keeps time with
  the moon: the old page's layer closes in 120 ms, the new one opens over the next 200 ms, and under
  reduced motion it swaps at once. The resting glyph under it keeps its colour, so the wipe is the
  one change a token shows. A group's token is lit while the page is one of its own. With
  flyouts an open group wears a 1.5 px accent ring; in the open layout it has none. Hover leaves a
  lit disc as it is, and the moon keeps its 2 px ring of the rail's ground.
- **The flyout's arc** (`orbitGeometry.ts`): `arcPath` finds where the orbit crosses the card's
  inner edge, by bisection on a rounded-rectangle distance, and runs 2 px past it at both ends. The
  arc's `svg` clips at that edge (`inset(0 round 21px)`), so neither end shows inside the card.
- **The open layout**: group rows span the column like page rows (231 px), their chevrons end on
  one line (x 229), and no satellites show, since the rows name the pages. While the page is in a
  folded group, the moon sits on that group's ring.
- **Satellites** sit 8.5 px off the disc (it was 6): 2 px clear of the focus ring and 7 px inside
  the rail.
- **One stroke weight** (`icons.tsx`): a token's glyph is 20 px (22 px captioned, `--glyph`), and
  `strokeFor(size)` thickens a smaller glyph's stroke, so every glyph in the rail and the popover
  renders at 1.33 px, and a captioned token's 22 px glyph at 1.47 px. The open layout's 17 px
  glyphs were 1.13 px, the 14 px chevrons 0.93 px and the popover's icons 1.2 px. No glyph path
  changed.
- **Alignments**: every flyout keeps 24 px between its longest label and its edge (Reports had 57),
  the pin sits on the logo's centre line, and the wordmark starts on the labels' x (60).
- **The link switch** (`redesignGate.ts`): outside production, `?redesign=1` opens the gate and
  `?redesign=0` closes it, stored in `localStorage.tc_redesign` so later loads keep the choice. The
  production bundle still folds the gate to a constant and carries neither the key nor the read.
- **The household** (`RailHousehold.tsx`, `RailHousehold.module.css`): Manage Account and Sign In
  close the popover before the dialog opens. In the open layout the chip and Tours span the row,
  the chip's mark sits on the token column (x 31), the name on the labels' x (60) and the chevron
  at the row's end. Initials are two letters (`initialsOf`): the first letters of the first two
  words, or a single word's first two. A letter is a grapheme where the browser has
  `Intl.Segmenter`, made on first use rather than at load, and a code point where it has none
  (Firefox before 125, Safari before 14.1). Made at load, it stopped the app from starting there,
  gate open or closed. One profile alone is drawn like a token. With several, the
  primary is ringed in the accent, with a ring of the rail's ground, and drawn on top; the others
  are ringed in `--sidebar-line-strong`, and no circle is filled with the accent. The popover's
  marks share one centre line (x 115) and its text one edge (x 141). A focused checkbox shows the
  rail's ring, by keyboard and by mouse, and never the browser's outline. The fade above the foot
  is 44 px (it was 28).
- **Tests**: unit tests for the lit layer, the initials, the single disc, close before the dialog,
  the arc's ends, the stroke rule and the link switch, and `segmenterFallback.test.ts`, which loads
  the household module with `Intl.Segmenter` deleted. `tests/redesign/rail.spec.ts` adds 16 cases:
  the lit page in both themes, the wipe read at a tenth of the speed, strokes, satellites, rows,
  flyout padding, the link switch and the household. Three of the redesign's cases stay in the
  `@smoke` set; the rest run with the full suite.

### CI: the pull request browser job runs in two shards

- **The smoke subset is split two ways on pull requests** (`.github/workflows/e2e.yml`). One job ran all of
  it. At 224 tests that took 17 to 24 minutes of the job's 25-minute bound (twelve runs, 4 to 10 Dec), and on
  10 Dec a run was cancelled with nothing failed after its browser download took six minutes. Each shard now
  runs about 113 tests on its own Worker and database. On a pull request the job names become
  `E2E Tests (1/2)` and `E2E Tests (2/2)`. A push to main still runs the whole suite in four shards.

### Lines for CHANGELOG.md when the benchmarks gate opens

The production build holds back the benchmarks and the questions that choose their figures
(`frontend/src/core/guidanceGate.ts`). The app shows CHANGELOG.md in production
(`ChangelogModal.tsx`), so a line for a held piece would announce it there. These lines are written
and reviewed with their commits and wait here; the commit that opens the gate moves them into
CHANGELOG.md's [Unreleased].

Added:

- **Setup asks where you live and who the space covers**, to choose the official figures your numbers are compared with. Change the answers in Settings.
- **Your savings rate, cushion and debts beside the official figures where you live.** Breathing room, Solid ground and Room to choose show the typical range, where you sit in it, and the source and year of every figure.
- **Paying your way compares groceries, eating out, transport and housing** with what households where you live spend: the first three as shares of your spending, housing as a share of your take-home pay.
- **Your subscriptions beside the usual count**, and in the UK and US beside the usual monthly spend, inside Paying your way.

Changed:

- **The savings rate shows the typical range where you live**, which is your target until you set your own.

## [5.17.6] — 2026-11-01

### Fixed

- **A row with a Means of Payment books from it and keeps its Category as its category, in both
  storage modes** (`frontend/src/core/storage/handlers/importFlow.ts`,
  `worker/src/routes/imports.ts`, `shared/importRowChecks.ts`,
  `frontend/src/features/import/importFlow.ts`). The canonical import table uses Category for a
  row's category and, on a Transfer row, for the account the money went to. Both importers seed
  their account map with every account the profile has and resolved Category against it on every
  row, so a category named like an account was read as that account. Found in the YNAB review; the
  app's own CSV/sheet import did the same, so it predates YNAB.
  - Scope: only rows that have a Means of Payment change. A row with an empty Means of Payment
    resolves exactly as on main in each mode: local-first books it into an account its Category
    names, with the type from the sign when the value is set to Account; the Worker stores no
    account and the Category's account as `transfer_account_id`, which recompute credits for an
    income only.
  - A Transfer row: Category is the destination account (`transfer_account_id`), as before.
  - A non-transfer row with a Means of Payment books from that account, with its own Type (then the
    category type, then the sign), and Category is its category, even when an account has that
    name or the import sets the value to Account (`categoryTypes`: the mapping step, IB auto-detect,
    classifyCategory keywords).
    - Local-first booked it against the category's account: an expense in "Vacation" paid from
      Checking left Vacation -80 and Checking 0. With the value set to Account it also took the
      type from the sign, so "Expense, 500, IB, Checking" was an income into IB.
    - The Worker kept the balance but stored a stray `transfer_account_id` and `category_id` NULL.
      `transferAccountId` now comes from Category only on a transfer or a row without a Means of
      Payment.
  - Categories to create: both importers left out every name an account has, and the values set
    to Account, so "Vacation" was never offered and the row stayed uncategorised in the cloud. Now
    a Transfer row's value is left out, a Means-of-Payment row's value is offered, and a row
    without one keeps main's exclusions. The Import page also dropped every value set to Account
    from the preview's list, so such a value used as a category was not approved whenever another
    new category gated the run; it now shows the list the importer sends. The Worker creates such
    a name with the keyword type guess, never as an 'account'-typed category.
  - Accounts to create: a value set to Account becomes an account only where a row uses it as one:
    a Means of Payment, a Transfer's destination, or the Category of a row with no Means of
    Payment (`usedAsAccount`, and the preview's `new_accounts`). A value only rows paid from another
    account use is their category, with no empty account beside it.
  - One note per such value, not per row (`markedAccountUsedAsCategoryNote`, an `ImportNote` with
    no row index, shown under "About this import"). After an import: `"Library" is set to Account
in the mapping step, but its 3 rows have Checking as their Means of Payment, so they came off
Checking in the Library category. Set Library to Expense. To move the money into Library
instead, delete this import under Recent Imports, change these rows' Type to Transfer, and
import again.`
    - The preview (the wizard's dry run, where the note is read) says what the import will do
      ("will come off") and to change the Type before importing, and counts the category as made,
      since it offers it.
    - Undo, not a re-import, because the duplicate key includes the type: a re-import as
      transfers over the stored expenses doubles the payment (measured: Checking -400,
      Savings 200). "Delete import" exists in both modes (`/api/import-logs/:id`), and every
      import path writes the log it deletes.
    - Only expenses get the transfer advice: a transfer takes the money out of the paying account,
      which an income never came from. Incomes read "went into", a mix "were booked to".
    - A Means of Payment that names no account (an API caller's unmarked "Cash") is not called the
      account paid from: `Cash is not an account, so they were left with no account, in the
Library category.`
    - One row reads "its row has Checking as its Means of Payment, so it ...", without the count.
      A gated run that left the category unmade reads "with no category". It does not say who set
      the value, since classifyCategory may have.
  - Re-imports in local-first: duplicate detection keys on the resolved account and type, which
    this changes for Means-of-Payment rows stored before, and a connected source re-sends every
    row. Such a row also tries the key the old rule gave (the category's account, the sign's type
    when the value is set to Account, else its own type), and counts a match only against a
    stored row an import wrote (it has an `import_id`; the wizard stamps one since July 2026). Its
    category is not compared: the person may have moved the earlier copy to another category
    since, and comparing it booked that row twice (Checking -80 and Vacation -80). A row typed in
    by hand in that account is never taken for one. An imported row really paid from that account,
    with the same day, text and amount, still is: nothing stored tells it from the earlier copy.
    The Worker needs no such key: its account and type for these rows did not change.
  - YNAB: the adapter's decline of a category named like an account (#674) is unchanged and is not
    repeated here. A declined row does not reach the importer with an empty Category: the adapter
    keeps the category its keyword rules give, falling back to "Other"
    (`shared/bankImport/adapters/ynab.ts`, for the import CSV and the register alike).
  - Unchanged here, for maff to decide:
    - the rule for a row with no Means of Payment whose Category names an account (Type then sign,
      sign only, or not into the account); today local-first books it by sign and the Worker
      credits only an income;
    - the keywords classifyCategory reads as accounts ("ib" in Library, "rev" in Review,
      "saving", "invest");
    - booking a row with a Means of Payment and a Category set to Account as a transfer into that
      account;
    - repairing stored rows: a local-first row booked against the category's account keeps that
      `account_id`; a cloud row keeps its stray `transfer_account_id`, and an old account-less
      income in such a category keeps crediting that account on every recompute;
    - a local-first re-import over an imported row really paid from the category's account, on
      the same day with the same text and amount: it counts as a duplicate of the earlier copy.
  - Tests: `frontend/src/core/storage/__tests__/importFlow.categoryNamedLikeAccount.test.ts` and
    `worker/test/import-category-named-like-account.test.ts` (an expense in a category named like
    an account, with and without a Type column; a value set to Account on a row paid from Checking,
    with its category, its note and no account made; the round-2 sheet of ten rows paid from
    Checking with Library, Savings, Investments and Review; a value set to Account that is also a
    transfer target; the transfer unchanged; the preview's lists; rows with no Means of Payment as
    on main; a Means of Payment that names no account), the local-first re-import cases
    (old-shaped rows found, one stored with no category found, one moved to another category
    since found, a row typed in by hand never taken, an imported real payment from that account
    taken), `frontend/src/core/__tests__/markedAccountUsedAsCategoryNote.test.ts` (every variant
    of the note),
    `frontend/src/features/import/__tests__/markedAccountCategory.test.ts` (the Import page offers
    and creates a marked transfer target as a category), and a v1 case in
    `worker/test/v1-import-bank.test.ts` for an app-shaped CSV.
    `worker/test/import-balance-recompute.test.ts`'s double-credit test plants the
    income-with-both-ids row an earlier import wrote and calls POST
    /api/accounts/recompute-balances; it still fails (600 for 500) with the recompute's
    `account_id IS NULL` condition removed.

- **The Import page's category type guess matches whole words, not parts of words**
  (`frontend/src/core/categoryClassifier.ts`). `classifyCategory` pre-sets each category's type in
  the mapping step, and it matched keywords with `lower.includes(kw)`, so "ib" found Library,
  Contribution and Fiber, "rev" found Review, "wise" found Otherwise and Likewise, "account" found
  Accountant, "current" found Concurrent, and the income keyword "wage" found Sewage. Since the
  entry above, an Account mark on a row with a Means of Payment only adds a note, but on a row
  without one it still decides whether the row books into an account, so the wrong guess moved
  money.
  - Words: the name is lowercased and split on every run of characters that are neither a letter
    nor a digit in any script (`/[^\p{L}\p{N}]+/u`), and a keyword matches when it equals a whole
    word, or a phrase equals a run of whole words. JS `\b` was not used because it knows only
    ASCII letters: `/\bib\b/` finds "ib" in "Ibérica" and `/\brev\b/` finds "rev" in
    "Revêtement". A camel-case name is also read split at its capitals (`WRev` reads as "w rev",
    which the existing test pins as an account), while the unsplit reading keeps `PayPal`
    matching "paypal".
  - Forms: plurals and the forms the old substrings were there to catch are spelled out in the
    lists instead of matched by stem: salaries, revenues, dividends, refunds, bonuses, paychecks,
    pay cheques, royalty/royalties (was the stem `royalt`), reimbursements, investments,
    accounts, wallets, portfolios, brokers, brokerage, and `ibkr`, `trading212` and `girokonto`,
    which the substrings `ib`, `trading` and `giro` used to find. The lists are now everything
    that matches.
  - Precedence: account phrases of more than one word (`current account`, `giro account`,
    `checking account`, `savings account`, `investment account` and `credit card account`, the
    list as it was) are checked before the income keywords, then single account words. So "Credit
    card account" is an account; it was income through "credit". So is "Savings account
    interest". A name without one of those phrases keeps the old order: income first.
  - Left as they were: a bare "Credit", "Credit card" or "Interest" is income, "Savings" and
    "Brokerage fees" are accounts, and only English income words are known, so "Plaća" is an
    expense. A saved source's `categoryTypes` are restored as saved and never reclassified
    (`applySavedMapping`), so a source set up before this change keeps its types.
  - Not changed: `worker/src/routes/imports.ts` keeps its own `INCOME_KEYWORDS` copy with substring
    matching, used only to pick income or expense for a category it creates from a value the
    import marked as an account or left unmarked.
  - Tests: `frontend/src/core/__tests__/categoryClassifier.test.ts` adds the whole-word cases, the
    precedence case and a non-ASCII case; 11 of its 53 tests fail on main's classifier. Each of the
    phrase tier, the camel-case reading and the Unicode split fails a test when removed.
    `frontend/src/features/import/__tests__/savedSourceCategoryTypes.test.ts` shows a saved
    source's types win over the fresh guess, and fails if `applySavedMapping` reclassifies them.

- **No badge is dated to a month still to come, and the Year in review's best month has begun**
  (`frontend/src/core/achievements/evaluate.ts`, `frontend/src/core/achievements/review.ts`).
  Follow-up to 5.17.5's "a month that has not begun is not tracked" (#675), which covered the
  tracked-month badges but not the ones dated by a single entry.
  - `evaluateAchievements`: First entry takes `earliestMonth` of the transaction dates, and the
    volume badges (`hundred-entries` to `twenty-thousand-entries`) take `monthOfNth`, the month of
    the Nth transaction by date. An entry dated ahead earned them now but dated them ahead:
    December's entries alone, seen in October, gave First entry `earnedOn` 2026-12-01. The badge
    is still earned (the entry exists); `earnedOn` is now clamped to the first day of today's
    month, `firstDay(month > nowMonth ? nowMonth : month)`, in the loop that builds `earned`, so
    the clamp covers every badge, including First import, First budget and Goal in sight, whose
    `created_at` could run ahead of the evaluating device's clock.
  - Unlock records are not rewritten: a badge already stored with a future `earnedOn` keeps it,
    as `diffUnlocks` only adds (records.ts). A badge earned from now on is dated this month.
  - `buildYearReview`: a month after today's month is skipped entirely in the per-month pass, so
    it is neither counted as tracked (as #675 did) nor offered as `bestMonth`. A salary entered
    ahead made December the best month in October. The current month still counts. The year's
    `income`, `expenses`, `saved` and `entries` totals still include every entry dated in the
    year, as before.
  - Tests: `src/core/achievements/__tests__/evaluate.test.ts` "entries dated ahead" (First entry
    and Hundred entries dated 2026-10-01 for December entries seen on 2026-10-15; no `earnedOn`
    after this month, with an import log dated November) and
    `src/core/achievements/__tests__/review.test.ts` "buildYearReview, the best month" (September
    over a December salary, none when only December saved, the current month allowed). The first
    five fail without the change.

- **`vite build --outDir X` puts the export documents and version.json in X**
  (`frontend/vite.config.ts`, new `frontend/src/buildOutputFiles.ts`). The `copy-export-html` and
  `emit-version-json` plugins wrote to `resolve(__dirname, 'dist', ...)` whatever the outDir was.
  With no `frontend/dist/` the build failed with ENOENT on `export.html`; with one, it passed while
  `export.html`, `export-monthly.html`, `chart.umd.min.js` and `version.json` went into `dist/` and
  X shipped without them. A default `vite build` was never affected, so deploys were not either.
  - Both plugins moved to `src/buildOutputFiles.ts` (`standaloneFilesPlugin`, `versionJsonPlugin`),
    beside `crawlerPolicy.ts`, and read `config.build.outDir` in `configResolved`, resolved against
    `config.root`, as `crawlerPolicyPlugin` already did. `copy-export-html` is now `apply: 'build'`
    too; it only ever had a `writeBundle` hook, so `vite dev` sees no change.
  - Nothing in the repo builds with `--outDir`: CI, the deploys and the release suite's two-tab
    case (`cp -r dist <builds>/rc`, `frontend/tests/release/README.md`) all build into `dist/`. The
    builds it did reach were ad hoc ones under agent-out (`scratch/phase4/dist-defer`,
    `dist-noshelf`, `outdir-check`), which have no `version.json` and no export documents.
  - A default build is unchanged: on origin/main's config and on this one, `vite build` writes the
    same file list, and `index.html`, `sw.js` and the three export files are byte-identical.
  - Test: `src/__tests__/buildOutputFiles.test.ts` runs both plugins' `configResolved` and
    `writeBundle` against a temporary root with `outDir: 'custom-out'`, and expects all four files
    there and an empty `dist/` beside the root and beside the source folder; a second case builds
    into an absolute outDir with no `dist/` at all. With the old destination the first fails on
    `ENOENT ... custom-out/export.html` and the second on `ENOENT ... frontend/dist/export.html`.
  - The service worker's precache had the same bug. The `VitePWA` options set
    `globDirectory: 'dist'`, so `--outDir X` precached whatever `frontend/dist/` held instead of X:
    with no `dist/`, 7 entries (icons and the manifest, which the plugin adds itself) and a
    "glob patterns doesn't match any files" warning per pattern; with an older build there, that
    build's hashed file names. The option is gone. vite-plugin-pwa 1.3.0 defaults it to
    `resolve(viteConfig.root, viteConfig.build.outDir)` (`resolveOptions` in its `dist/index.js`),
    which for a default build is the same `frontend/dist`.
    - Builds: a default build precaches 138 entries on origin/main's config and on this one, and
      the two `sw.js` files are byte-identical. `--outDir X` with no `dist/` now precaches the same
      138 entries into X's `sw.js` (it was 7), with no glob warnings.
    - Test: `src/__tests__/buildOutDir.test.ts` runs a real `vite build --outDir <tmp>` (about 6 s)
      and expects the four files in it, every `assets/*.{js,css}` in X precached and every
      precached URL present in X, and `frontend/dist` exactly as it was before the build. With
      `globDirectory: 'dist'` put back and no `dist/` (as in CI's Test job, which does not build
      first) it fails on `expected [ Array(7) ] to include 'assets/Accounts-D3RV6rc2.css'`. A
      local `dist/` built from the same source has the same hashed names, so there it cannot tell
      the two folders apart and passes.

- **The Dashboard tour's Charts step has charts to point at** (`frontend/src/features/Dashboard.tsx`,
  `frontend/src/core/spotlightStore.ts`). Its anchor, `data-tour="dashboard-charts"` on the
  net-worth and cash-flow charts grid, renders inside `<Show when={showMore()}>`, and Show more
  starts closed (`dashboard_showMore` unset). On any dashboard that had not opened it, the step
  found no target, waited out Spotlight's 6 s and showed the missing-target notice.
  - The Dashboard now has an effect that calls `setShowMore(true)` while a tour (its own or the
    full tour) is on a step targeting `[data-tour="dashboard-charts"]`. It does not write
    `dashboard_showMore`: the toggle stores what the person chose. Same pattern as Loans, which
    leaves a loan's page for the overview when its tour needs it.
  - Opened rather than re-anchored: the step's copy names the net-worth timeline, which only that
    grid has. The overview deck above it (`data-tour="overview-deck"`) has no net-worth chart, so
    anchoring there would have needed new copy for a different part of the page. The copy now names
    what the highlight covers, "Your net worth over time and 12 months of income against expenses,
    kept under Show more", and no longer mentions category breakdowns, a widget further down that
    the highlight does not reach.
  - Test: `src/features/__tests__/dashboardTourCharts.test.tsx` renders the Dashboard on an empty
    account with Show more closed, walks the Dashboard tour to Charts, and expects the anchor in
    the DOM, the toggle reading Show less and `dashboard_showMore` still `'0'`. It fails without the
    effect.
- **The Dashboard tour's Summary metrics step has its cards to point at when they are hidden in
  Views** (`frontend/src/features/Dashboard.tsx`). Its anchor, `data-tour="dashboard-metrics"` on
  the metric cards grid, renders inside `<Show when={isWidgetVisible('metrics')}>`. With the cards
  switched off in Views the step found no target, waited out Spotlight's 6 s and showed the
  missing-target notice.
  - New `tourOnMetrics()`: true while a tour (the Dashboard's own or the full tour) is on a step
    targeting `[data-tour="dashboard-metrics"]`. The grid renders when
    `isWidgetVisible('metrics') || tourOnMetrics()`. Nothing is written to `dashboard_widgets`;
    Views stores what the person chose. Same idea as the Charts step's Show more (#678), with one
    difference: the cards go away again when the tour leaves the step. Show more is a toggle on the
    page, so leaving it open costs one click; hidden cards could only be hidden again through Views,
    whose checkbox would still say they were off.
  - Shown rather than re-anchored or skipped. The step's copy names net worth, income, expenses and
    the month-over-month change, which only these cards show; the header or the overview deck
    would put that copy over something else. Skipping would need a per-step condition in the tour
    engine and would change the step count mid-tour, and a tour is where someone who switched the
    cards off can see what they hold before deciding to keep them off.
  - Empty state: the cards render with every total at zero, so the anchor is there on a new
    account too. It is missing only while the page loads (the skeleton) and on "Failed to load
    data", where none of the Dashboard's anchors below the period bar render.
  - Test: `src/features/__tests__/dashboardTourCharts.test.tsx`, new case "shows metric cards
    hidden in Views while the tour is on it, and only then". On an empty account with `metrics` left
    out of `dashboard_widgets`, it expects no cards on the step before, the anchor on the Summary
    metrics step, no cards on the step after or once the tour ends, and `dashboard_widgets`
    unchanged. Without the fix it fails at the Summary metrics step (`expected null not to be
null`).
  - Walk (`TOUR=dashboard pnpm run test:tours`, seeded fixture, hidden by adding
    `dashboard_widgets` without `metrics` to the saved session's localStorage): before the fix,
    `MISS step 3: Summary metrics no-highlight [target-missing banner]` and `GATE: FAILED` at
    1280x800 and with `MOBILE=1`. After it, 4 of 4 steps ok and `GATE: PASSED` in all four runs,
    shown and hidden at both widths. Summary metrics measures 990x191 on desktop and 384x716 on a
    phone either way, and Charts 990x531 and 384x963.
- **The tour walk judges each step by its own highlight** (`frontend/scripts/walk-tours.mjs`).
  It slept 1.2 s after Next and then read whatever glow rect was on screen. A step whose target
  had not appeared yet still showed the previous step's highlight then, so the walk passed
  Dashboard / Charts as "ok" at the metric cards' size (990x191 desktop, 384x716 phone) and
  counted it only as "tip not shown after 3s" (unmeasured).
  - New `waitForStep(n)` polls until the tip's counter reads "Step n of" and the engine has
    decided: the tip shown (target found) or the missing-target notice. Budget `STEP_SETTLE_MS`,
    9 s, past Spotlight's 6 s. A notice is a MISS ("app reports target missing"); no decision in
    the budget is a MISS too ("no decision about its target after 9s"), never a pass.
  - Proof: on the unfixed anchor the new walk fails at both widths with `GATE: FAILED` and
    `MISS step 4: Charts no-highlight [target-missing banner]`; with the fix it passes, Charts at
    990x531 on desktop and 384x963 on a phone. Full walks: 53 steps, 0 MISS, and nothing left
    unmeasured (it was 1, this step, at each width).
- **A tour step whose target is taller than the screen opens at its top**
  (`frontend/src/components/Spotlight.tsx`). `updatePositions` scrolled every target that was not
  80 px clear of both edges with `scrollIntoView({ block: 'center' })`, so a target taller than
  the screen opened at its middle with its heading scrolled off the top. New `revealBlock` picks
  `'start'` when the target is taller than the room left under the root's `scroll-padding-top`
  and `'center'` otherwise. That padding is the 48 px a phone keeps for the menu button (#676),
  which `scrollIntoView` stops below, so the target's start lands under the button, not behind it.
  - Measured with the walk (seeded fixture, `scripts/walk-tours.mjs` plus a local probe of the
    anchor and its first heading), for every step whose target is taller than the screen. Share of
    the target on the first screen, before and after:
    - Desktop 1280x800, Retirement / Your assumptions (1188 px): 67% before, 67% after. Its
      heading "Your Plan" was at y -191, off screen; now at y 3, showing.
    - Phone 390x844, Portfolio / Holdings (867 px): 96% before, 92% after. The heading "Holdings"
      moves from y 42 (against the menu button, which ends at 48) to y 77.
    - Phone, Categories / Your categories (1196 px): 71% before, 67% after. The first row was at
      y -135, off screen; now at y 65.
    - Phone, Retirement / Your assumptions (2491 px): 34% before, 32% after. "Your Plan" was at
      y -796; now at y 51.
    - The share drops a few points on a phone because the 48 px strip under the menu button is no
      longer counted as target; what is on screen is now the top of it.
  - Tests: `spotlightTipWiring.test.tsx` "Spotlight opens a target that does not fit at its top":
    a 1200 px target asks for `'start'`, a 300 px one for `'center'`, and an 820 px one asks for
    `'start'` on an 844 px screen with a 48 px `scroll-padding-top`. The first and third fail
    without the change.
- **On a phone, the tip covers a tall target from the bottom, not over its heading**
  (`frontend/src/components/spotlightPlacement.ts`, `Spotlight.tsx`). With the target scrolled to
  its start, no side has room on a phone, so `placeTip` puts the tip against a screen edge. The top
  edge hid less of the target than the bottom (219 - 48 = 171 rows against 207, since the strip
  under the menu button is not target), so it won, and the 207-227 px tip sat at y 12 over the
  heading the scroll had just shown: "Holdings" at y 77, the first category at 65, "Your Plan"
  at 51. `placeTip` takes a new `fromStart` flag, set by Spotlight when `revealBlock` chose
  `'start'`, and leaves the top edge out of the covering candidates then. On a phone the tip now
  sits at y 625 (605 for the taller Retirement tip) and all three headings show, below the menu
  button and clear of the tip. Desktop is unchanged: Retirement's tip still covers its left edge
  (1%), which hides less than the bottom. The flag depends only on the target's height, so the tip
  stays put while the person scrolls through the target.
  - Tests: `spotlightPlacement.test.ts` "placeTip over a target scrolled to its start" and
    `spotlightTipWiring.test.tsx` "Spotlight keeps the tip off the start of a tall target"; the
    phone cases fail without the change.

### Changed

- **A captcha counts when it was solved on the app's own pages, for the form being sent**
  (`worker/src/turnstile.ts`, `worker/src/request-origin.ts`, `worker/src/auth.ts`,
  `worker/src/login-check.ts`, `worker/src/routes/auth.ts`, `email-code.ts`, `support.ts`, new
  `shared/captchaActions.ts`; `frontend/src/components/Turnstile.tsx`, `CaptchaCheck.tsx`,
  `LoginScreen.tsx`, `LoginModal.tsx`, `CheckInbox.tsx`, `EmailCodeLogin.tsx`,
  `SupportContact.tsx`). The Worker reads `hostname` and `action` from Cloudflare's siteverify
  answer, beside `success` and `challenge_ts`.
  - `hostname` has to be a host of CORS_ORIGIN or APP_ORIGINS (`tokencircles.com` on prod,
    `dev.tokencircles.com` on dev), or with APP_ENV=development a loopback host. `isAppHostname` in
    `request-origin.ts` reads the same `appOrigins` list as the request-origin check, and
    `isAllowedReturnTo` now reads that list too instead of a copy of it. The name is compared as it
    comes, with only its ASCII letters lower-cased.
  - Each widget names its form as Turnstile's `action`, and each route names the actions it takes:

    | Action         | Widget                                           | Routes that take it                                                     |
    | -------------- | ------------------------------------------------ | ----------------------------------------------------------------------- |
    | `sign-in`      | sign-in screen and Sign In window, in every mode | POST /api/auth/login, /register, /forgot-password, /verify-email/resend |
    | `confirm-link` | Check your inbox                                 | POST /api/auth/verify-email/resend                                      |
    | `email-code`   | Email me a code                                  | POST /api/auth/email-code/request                                       |
    | `support`      | Contact support                                  | POST /api/support/contact                                               |

    One widget, one action. The sign-in screen and the Sign In window send four routes from one
    widget, drawn once as before, so switching between signing in, creating an account, a reset
    link and the confirm link asks for no new check, and the five-minute login check still covers
    the next try after a switch.

  - Any other answer gets the same 403 as a captcha Cloudflare did not pass, and the Worker writes a
    `captcha_not_counted` warn line naming the field, so an app host missing from APP_ORIGINS shows
    in Workers Logs. An `action` that is there counts only as a string naming one of the route's
    forms. `captchaRejection` and its two 503s are unchanged.
  - An empty or absent action still counts when the host is the app's. App tabs left open, and
    builds the service worker keeps, from before this change send none, and the Worker and frontend
    deploy apart. Each such check writes one `captcha_without_action` info line.
  - Only a 2xx answer from siteverify can pass; any other status counts as no answer
    (`unreachable`). Its error codes are still read, since Cloudflare answers a TURNSTILE_SECRET it
    does not know with a 400 that names it (2026-11-01), and that keeps its 503.
  - The five-minute login check (`login-check.ts`) verifies its token against the `sign-in`
    action, so a check starts only from a token that counts.
  - Development: with TURNSTILE_SECRET unset and APP_ENV=development the gate stays off. Cloudflare's
    public test key pair answers `hostname: "example.com"` and no `action` whatever page the widget
    was on (siteverify, 2026-11-01), so in development an answer marked
    `metadata.result_with_testing_key` counts on any host. Other environments read it as any other
    answer.
  - Where the widget is drawn: the five forms above, on `tokencircles.com` and
    `dev.tokencircles.com`. PR previews (`finance-manager-preview`, `*.workers.dev`) are built with
    `--mode dev` and call `api.dev.tokencircles.com`, which takes requests only from
    `dev.tokencircles.com` (`request-origin.ts`, CORS), so no preview signs in today. The about site
    (`about.tokencircles.com`) runs its own Worker and posts nothing to this API.
  - Next step, once the old builds are gone: when Workers Logs on prod show no
    `captcha_without_action` line for two weeks after the release that ships this, make an empty
    or absent action count as `other-action` in `countsHere` (`turnstile.ts`), with these with it:
    - keep Cloudflare's test key pair counting in development whatever its action, since the pair
      never sends one (the `testPair` case in `countsHere`, and its test);
    - give the siteverify stub in `login-check.test.ts` the `sign-in` action;
    - turn the empty-action cases in `captcha-fields.test.ts` into ones that expect the 403.
  - Tests: `worker/test/captcha-fields.test.ts` runs the six routes against a stubbed siteverify:
    each action a route takes counts on the app's host, and only those (`sign-in` alone on login,
    register and reset; `confirm-link` or `sign-in` on the confirm link; `email-code` and `support`
    on their own routes); only a named app host counts; an empty or absent action counts and is
    noted. It also covers APP_ORIGINS, whole host names compared as they come (no trimming, ASCII
    case only), the loopback hosts and the test key pair in development only, an action that is
    not a string, a non-2xx siteverify answer, the 400 that names the key, the gate off with no
    key, and the login check. 49 of its 70 cases fail without the change.
    `captchaForms.test.tsx` "draws the widget for its form" (each of the seven screens) and "the
    sign-in forms in every mode" (one widget across modes, in the screen and the window) fail
    without it too. The siteverify stubs in `login-check.test.ts`, `support-captcha.test.ts` and
    `auth-hardening.test.ts` now answer with the app's host.

## [5.17.5] — 2026-11-01

### Fixed

- **A month that has not begun is not tracked** (`frontend/src/core/achievements/evaluate.ts`,
  `frontend/src/core/achievements/review.ts`). `evaluateAchievements` built `tracked` from every
  month holding `TRACKED_MONTH_MIN_TRANSACTIONS` entries, with no upper bound, so three bills dated
  in December and put in during October made December a tracked month. Its filter now also needs
  `m <= nowMonth`; `buildYearReview` counts its `trackedMonths` only for `month <= today`'s month.
  The current month still counts, including entries dated later in it than today.
  - Badges that change: everything derived from `tracked` counts months only up to this one. That
    is One month to Twenty years (months in a row), Saver x3, Saver x6 and A perfect year (saving
    months), Named everything, Reconciled and The full picture (first such month), The comeback
    (runs), Every month of a year, and the average monthly spending Rainy day measures a goal
    against. Before, a run or a calendar year completed by a month still to come was earned early
    and dated to that month (twelve tracked months of 2026 seen on 2026-10-15 earned `a-year` and
    `every-month`, both dated 2026-12-01).
  - Unchanged: the streak and Progress's record strip, which count back from this month
    (`currentStreak`, `streakStrip`) and so never reached a later month; Held the line, Clean
    sweep and Six months under, which already read finished months only (`m >= nowMonth`);
    First entry and the entry counts, which count entries, not months; the Year in review's
    totals, which still hold every entry dated in the year.
  - Badges already earned stay earned: `diffUnlocks` (`records.ts`) only adds to the stored
    `achievements` setting, so an unlock recorded with a future `earnedOn` keeps it.
  - Tests: `evaluate.test.ts` "a month that has not begun" (not tracked; completes no run or year
    badge; the current month still counts; nothing is taken back) and `review.test.ts`
    "buildYearReview, months that have not begun". The not-tracked, no-badge and review
    month-to-come cases fail without the change; the current-month cases fail if the bound is
    made strict (`<`).
- **A section scrolled to the top lands below the menu button** (`components/Layout.module.css`).
  Up to 768 px the menu button is fixed at the top left (x and y 12 to 48). Tags' "Add rule" /
  "N rules" button scrolls the Rules divider (`#tags-sec-rules`) to the top with
  `scrollIntoView({ block: 'start' })`; the divider's 18 px scroll margin put it at y 18 and the
  word "Rules" at x 29 to 74, y 21 to 47, under the button. `.main`'s 56 px top padding clears
  the button only at the top of the page, so fragments and focus shared the problem. The root now
  has `scroll-padding-top: calc(env(safe-area-inset-top, 0px) + 48px)` while the button shows, and
  the divider's margin adds to it: the divider lands at y 66 and the heading at y 69, 21 px under
  the button. The breakpoint is the button's, 768 px, not 640: at 700 the heading sat under it
  too. The only other `block: 'start'` caller, SectionRail, shows from 1280 px only. Ported from
  5d27a9eb on the first-week branch. `menu-button-clearance.spec.ts`, at 390 and 700, fails
  without the rule, and at 700 with it at 640 px.
- **The tour's tip sits beside its target, not over it.** `bestPlacement` in
  `frontend/src/components/Spotlight.tsx` centred the tip on the screen for any target wider than
  75% (or taller than 55%) of it before trying a side, and sized every side check for a 140px tip;
  the real tip measures 167-247px. On a 390x844 phone that put the tip over the middle of most
  full-width targets.
  - Placement is now the pure `placeTip` in `frontend/src/components/spotlightPlacement.ts`
    (viewport, target rect, tip size, preferred side, optional pinned left edge in; side and
    position out). It tries the step's preferred side, then bottom, top, right, left, and takes the
    first with room for the whole tip (8px gap, 12px screen margin), so a side placement never
    touches the target. With no room anywhere, the tip goes against the screen edge that hides the
    least of the target (`placement: 'over'`).
  - `Spotlight.tsx` passes the tip's measured `offsetWidth`/`offsetHeight` (fallback 247px, the
    tallest tip measured). At 480px wide and under the tip's left edge is pinned at 16px by the
    component (`PHONE_MAX_WIDTH`, `PHONE_TIP_INSET`) instead of by `left: 16px !important` in
    `Spotlight.module.css`, so `placeTip` knows it cannot go beside a target there.
  - Scroll pull-back: `updatePositions` runs from the window scroll handler and called
    `scrollIntoView` whenever the target was within 80px of an edge, so a target taller than the
    screen (Retirement "Your assumptions": 1200px desktop, 2503px phone) pulled the page back on
    every scroll. Measured with a probe: a 400px scroll returned to the step's position within 2s
    at both widths. The target is now scrolled into view once, when the step finds it; the same
    probe keeps the scroll.
  - Measured with the tour walk on 2026-11-01, steps whose tip covered its target although the
    screen had room beside it: 390x844 12 of 53 before, 0 after; 1280x800 10 of 53 before, 0
    after (Loans "What if" was covered 100% on desktop and 82% on a phone). Steps with no room
    either side: 8 (phone) and 5 (desktop) both before and after; the share hidden fell from
    6-15% to 1-2% on desktop and from 21-34% to 3-24% on a phone. Six desktop steps whose
    centred tip did not cover anything now sit below their target instead of mid-screen.
    The release walk on main (73dfec5a, with #676's scroll padding in) counted 6 phone steps
    with no room, not 8, and still none covered with room on either width.
  - `frontend/scripts/walk-tours.mjs` now measures every step's tip against its highlight, waits
    for both to hold still, fails the gate when a tip covers its target where there was room for
    both (`TIP` lines), reports the no-room cases, and writes all rects to `PLACEMENT_JSON`.
  - Tests: `frontend/src/components/__tests__/spotlightPlacement.test.ts` (20: full-width targets
    with room below, room above, neither; a sweep of full-width bands; preferred side; measured
    height; 12px margin on each side; pinned tip; a 320px screen) and `spotlightTipWiring.test.tsx`
    (7: measured and fallback height, the phone pin, no pull-back on scroll, one reveal per step,
    no scroll for a target already in view). 18 and 3 of them failed against the old code; 15
    mutations of the new guards were each caught.

## [5.17.4] — 2026-10-31

### Fixed

- **A register exported from YNAB is read as one.** `ynabAdapter.detect()`
  (`shared/bankImport/adapters/ynab.ts`) knew only the CSV YNAB _imports_
  (`Date,Payee,[Category,]Memo,Outflow,Inflow`, `Date,Payee,Memo,Amount`) or "ynab" in the file
  name, and `sniffDelimiter` only ',' or ';' (its header normaliser also deleted tabs). A file
  YNAB _exports_ fell to manual mapping, though the welcome mail and the onboarding step said
  YNAB exports import as they are; with "ynab" in its name it imported every row into the one
  account picked, each transfer twice (spending plus income) and each starting balance as income.
  - Detection: the header's delimiter is sniffed (tab, ';' or ',', most frequent in line 1), and a
    header with `Date`, `Payee`, `Outflow`, `Inflow` plus one of `Account`, `Flag`, `Cleared`,
    `Category Group/Category` is the register (0.97). The three import shapes keep their scores.
  - Rows: `transformRegister` books each row through `buildTxn` with the row's `Account` as the
    target account (keyword transfer rules off: YNAB has already said what is a transfer). A
    `Transfer : <account>` payee becomes one transfer via the new exported
    `transferTxn` (`shared/bankImport/classify.ts`, extracted from `buildTxn`); its mirror half
    (same date, accounts swapped, sign flipped) is dropped, counted per key so two equal transfers
    on a day stay two, and a half without its mirror still imports as a transfer. `Starting
Balance` rows are not transactions: `parse()` puts them in the new
    `StatementMeta.startingBalances` (by account, amount and date) with the new
    `StatementMeta.accounts`. `Inflow: Ready to Assign` is dropped as a category so keyword rules
    categorise income; `Split (n/m) ` memo markers are stripped; zero rows are skipped. Amounts
    read only the span from first to last digit, so `1.234,56 kr.` is not read with `.` as the
    decimal point.
  - Import page (`frontend/src/features/import/importFlow.ts`, `ImportDataEntry.tsx`): a file with
    `meta.accounts` needs no target account (`rowsMissingAccount`, new `namesItsAccounts`) and
    shows "Accounts from the file: ..." instead of the picker; `processFiles` no longer warns that
    no target account was chosen for it. `offerStartingBalances` pre-fills the mapping step's
    starting balance and date for those accounts, editable, only where empty.
  - API (`worker/src/routes/v1.ts`): such a file marks its accounts and its transfer destinations
    as accounts, passes the starting balances to `executeImport`, and no longer creates an empty
    account named after the adapter. Without this, its rows landed with `account_id` NULL.
  - Copy: the welcome mail (`worker/src/emailTemplates.ts`), the onboarding import step and
    `frontend/public/llms.txt` now name the Register file and what comes with it. The onboarding
    sentence moved out of the Coming soon box, where it was not coming soon.
  - Sources (read 2026-10-31): YNAB "How to Export Plan Data" (updated 2026-08-18; CSV, or TSV for
    comma-decimal currencies; file names), "Transfer Transactions" (updated 2026-09-24; a transfer
    shows in both registers), "The Starting Balance" (updated 2026-07-28; the payee name);
    parse-ynab-export 1.0.6 on npm (2022; the header, a TSV sample with `kr 30,00`, `€144,36`,
    `Transfer : ` payees, `Split (1/2) ` memos); csv_to_ynab_json.py, gist StephenBrown2
    (2026-04-03; `Inflow` / `Ready to Assign`, `- Register.csv` in the zip, transfer pairing);
    de_ynab 0.6.1 on hex.pm (2024-10-08; transfers as two rows, `Starting Balance`); the
    beancount.io YNAB preset page (TSV, `84,23€`, both columns written as `$0.00`). Not confirmed,
    so not handled: a `Payment : ` payee for credit-card payments, and YNAB 4's thirteen-column
    register.
  - Tests: `frontend/src/core/bankImport/__tests__/ynabRegister.test.ts` (detection by header with
    each delimiter and a BOM, rows by account, transfer pairing, starting balances, Ready to
    Assign, splits, comma decimals, `kr.`, zero rows, `processFiles` warnings),
    `frontend/src/features/import/__tests__/ynabExportFlow.test.tsx` (the Bank Imports flow on
    local-first from drop to stored accounts, transfer and balances, and the row showing the
    file's accounts),
    `rowsMissingAccount.test.ts`, and in `worker/test/v1-import-bank.test.ts` and
    `email-verification.test.ts`.

- **YNAB import, review fixes.** Found in review of the entry above, each with a test that failed
  first (`ynabRegister.test.ts`, `ynabExportFlow.test.tsx`, `v1-import-bank.test.ts`).
  - Identical rows: a register row's dedup key now ends in its occurrence number among identical
    emitted rows (mirror halves not counted), so two same-day $3 rows or two equal transfers are
    two rows the preview keeps selected, while a second copy of the file still matches one for
    one. The import CSV path keeps its old key on purpose (documented there).
  - A category named like an account (one the file names, as an Account value or a
    `Transfer : X` payee, or one the profile already has, case-blind) is not used, in the
    register and in the CSV YNAB imports: the canonical Category is also a transfer's
    destination, and both executors resolve a category that is an account's name to that
    account; the local one books an income or expense against it, so `Goals: Vacation` took
    spending from Checking out of Vacation.
    Keyword rules categorise those rows, and the file warns, naming the categories. The profile's
    names reach `parse()` through `ParseDeps.knownAccounts` (for the warning) and `transform()`
    through `ctx.knownAccounts`.
  - `StatementMeta.warnings`: what an adapter skipped or changed, prefixed with the file name by
    `processFiles`, and now also shown in the preview (`fetchDryRunPreview`), since the upload
    step that listed bank warnings is gone by then. The preview lists notes without a row index
    (these, and the starting-balance note) under their own heading, "About this import", not
    under "Imported with changes". YNAB uses it for rows skipped for an unreadable date, rows
    whose cells past the header hold content (an unquoted `$1,250.00`; extra cells that are all
    empty are a trailing separator and the row is read), and the category clash.
  - Amounts: the number span keeps a separator just before the first digit (`.50`, `-.50` read
    100 times too large after f09677e3, on the import CSV path too). The decimal separator is
    decided once per file from every amount cell (`makeAmountReader`), like the date order. A
    cell proves its decimal separator when both appear, when it leads (`.50`), when the other one
    repeats (`1.234.567`), or when the whole part is `0` or longer than three digits (`0.500`,
    `1234,567`). A file of a currency without decimals proves it by a zero written with a sign
    and no separator (`¥0`, `0 kr.`, as the register writes its unused column); a file that
    proves nothing reads a dot as a decimal point and a comma as thousands, so three-decimal
    dinars (`12.345`, `KD1.500`) are never read 1000 times too large; cells that prove both
    fall back to per-cell `parseFlexibleNumber`. Register amounts are netted to 6 decimals, not
    2, so mills survive. Rerunning the reviewer's 22-spelling comparison against 9be97465: the
    `.50` diffs are gone; the 6 left are amounts with a comma that are not quoted in a comma file,
    which 9be97465 misread (`$1,250.00` as 1) and which are now skipped with the warning above.
    A one-row file whose spilled cell is empty (`1.234,56,`) cannot be told from a trailing
    separator and is misread as 9be97465 misread it.
  - `normalizeDate` (`shared/bankImport/parse.ts`) reads `YYYY/MM/DD` and `YYYY.MM.DD`.
  - A register without an Account column records its Starting Balance under key `''`, which
    `processFiles` (`withTargetAccount`) moves to the account chosen for the file; the v1 route
    passes starting balances whenever there are any.
  - YNAB 4's register (Check Number, Master Category, Sub Category or Running Balance) is not
    read: `detect()` returns 0 for it, whatever the file is called.
  - Starting balance for an existing account: both executors (`executeImport` in
    `worker/src/routes/imports.ts`, `importExecute` in
    `frontend/src/core/storage/handlers/importFlow.ts`) apply an offered starting balance (and
    its date) to an existing account whose starting balance is 0 and which has no transactions;
    one in use keeps its own and the response's `warnings` carries a note without an `index`
    (`existingAccountStartingBalance`, `startingBalanceKeptNote`, `ImportNote` in
    `shared/importRowChecks.ts`). The same amount as the account has is neither applied nor
    reported. A value that is not a number is ignored for existing accounts, as before.
  - The starting-balance rule applies to every import that sends account balances, the app's
    CSV and Sheets mapping step too: an unused existing account takes the typed balance; a used
    one keeps its own and the preview says so.
  - The import log's `rows_with_warnings` (`frontend/src/features/import/importFlow.ts`, both
    storage modes) counts warnings with a row index only, so a kept starting balance no longer
    shows in Recent Imports as a row imported with a warning. The daily Sheets sync
    (`worker/src/import-sync.ts`) sends no account balances, so its count has no notes in it.
  - v1 (`worker/src/routes/v1.ts`): for a file that names its accounts, both ends of every
    transfer row are marked as accounts, so a one-account selection's incoming transfer creates
    its source account instead of being skipped.
  - `processFiles`: the unknown-transfer-end warning is not raised for a file that names its
    accounts, and is reworded to "The import creates them as new accounts.", true on the upload
    step and in the preview alike. It said those transfers "import one-sided until you create the
    account(s)"; on the Import page the mapping step lists both ends as accounts and the import
    creates them, so the transfer has both ends (a Revolut top-up resolved to a new account by a
    counterpart rule, `ynabExportFlow.test.tsx`). In the v1 API no non-YNAB adapter resolves a
    counterpart (the Worker has no saved rules), so the warning only arises in the app.
  - The Bank Imports file picker accepts `.tsv` / `text/tab-separated-values`. The File Upload
    picker does not: its reader (`shared/importCsv.ts`) splits on commas only.
  - Copy: the welcome mail, onboarding, `llms.txt` and CHANGELOG say starting balances go to
    accounts that are new or still empty. The `llms.txt` importer bullet is rewritten without
    em dashes.

- **The bank-import rules give default category names, and each rule remembers the names it gave
  before.** A newcomer's first import offered every name the built-in rules give that the space did
  not have yet, and some were personal labels or a second name beside a default. In
  `shared/bankImport/categoryRules.ts`, Croatian fuel (`Car (Gas)`) and parking (`Transport`) and
  Worldwide rides (`Transport`) and fuel (`Fuel`) now give `Transportation`; Croatian bills
  (`Apartment (Bills)`: electricity, gas, water, waste, telecoms, the building reserve fund and
  insurance) give `Utilities`; Croatian pay (`Salary Eur`) gives `Salary`; and both pharmacy rules
  (`Health`) give `Healthcare`. All are defaults a fresh space already has. `badminton` is no
  longer a Croatian transport keyword: it was one person's own rule, and those rows now fall to
  `Other`. Worldwide `Income` stays: besides `salary`, `payroll` and `wages` it matches `refund`,
  `reimbursement` and `direct deposit`, which are money in but not pay, so folding it into `Salary`
  would misfile them. No migration, and no stored category is renamed.
  - Mechanism: `CategoryRule.formerly` (`shared/bankImport/types.ts`) lists the names a rule gave
    before, oldest first. `ruleCategory(rule, categoryNames)` gives the first of them the space has
    a category under (case-blind and trimmed, spelled as the space spells it), and otherwise the
    rule's category. `matchRule` returns the winning rule instead of its name; `matchCategory`
    takes the space's names, and `categorize` takes `{ categoryNames, fallback }`. `buildTxn`
    passes `TransformContext.categoryNames`, which `processFiles` takes as
    `ProcessOptions.categoryNames`. Any number of rules can fold into one name this way; Restaurant
    and Dining into Eating out can follow.
  - Why not the name-level alias #671 first shipped: `shared/bankImport/categoryAliases.ts`
    (`RETIRED_RULE_CATEGORY_NAMES`, `profileCategoryKey`) mapped a new name back to one old name
    when execute looked a row's category up. Once the fuel and parking rules both give
    `Transportation`, a row carries only that name, and nothing can tell whether it stands for
    `Car (Gas)` or `Transport`. With the rules folded and the alias kept, a space holding both filed
    parking under `Car (Gas)`, and a space holding only `Transport` was offered `Transportation`
    (both seen failing in the tests below). The alias is deleted and its three names are in
    `formerly`. Both execute paths (`frontend/src/core/storage/handlers/importFlow.ts`,
    `worker/src/routes/imports.ts`) match a row's own name again, byte for byte as before #671, so a
    sheet, CSV, email or MCP row that names `Salary` is filed under `Salary`, not under a
    `Salary Eur` beside it.
  - Callers that run the rules pass the space's category names. The Bank Imports tab and the
    onboarding wizard (`frontend/src/features/import/importFlow.ts`, both storage modes) read
    `GET /api/categories` before running the rules, keep the active profile's by `profile_id`
    (local-first answers for every profile in the household), and stop with "Couldn't read your
    categories" rather than file rows by a guess. The Worker's `/api/v1/import`, which MCP's import
    tool also uses, reads the profile's names from D1 (`worker/src/routes/v1.ts`).
  - Saved rule sets keep the names they were saved with, and each rule's `formerly` too. The rules
    editor carries it through its drafts beside the category the rule was loaded with
    (`CategoryRuleDraft.formerly` and `loadedCategory`). The save drops it only when the category
    saved differs from that one, trimmed and case-blind (`savedFormerNames` in
    `frontend/src/core/bankImport/rulesCheck.ts`), so a category typed over and typed back keeps it.
  - Earlier built-in rules stored in the browser: a mapping switch stored a full copy of the
    group's built-in rules, and so did a save with nothing changed. The copy read as an edit, so the
    renames above would never have reached anyone who switched, and the next switch warned that
    edits would be lost. `frontend/src/core/bankImport/earlierBuiltInRules.ts` keeps each group's
    earlier built-in rules exactly as git has them (Croatian as 5.3.0 to 5.17.3 shipped it and as
    main had it after #671, Worldwide as 5.3.5 to 5.17.3 shipped it), and `loadCategoryRules` reads
    a stored set that deep-equals one of them as that group's rules now. `saveCategoryRules` keeps
    no copy of a group's built-in rules any more, so that list holds only what earlier versions
    stored, and the next change to the built-in rules reaches everyone who never edited theirs.
  - Tests: `frontend/src/core/bankImport/__tests__/ruleFormerNames.test.ts` covers the engine, both
    groups and badminton. `ruleCategoryNames.test.ts` fails when a rule gives a name that is neither
    a default nor on its list of general names, gives a name any rule gave before, or forgets one,
    and when a general name is a near-duplicate of a default however it is cased, spaced or
    punctuated. `earlierBuiltInRules.test.ts` stores frozen copies of each earlier version
    (`__tests__/fixtures`, written from `git show`): they load as the rules now and are the copies
    the app keeps, and saving the built-in rules stores nothing.
    `frontend/src/features/import/__tests__/bankImportRuleCategories.test.tsx` drives the real flow
    in local-first: a fresh profile, one made from the old rules, one holding a 5.17.3 copy of the
    rules, a household whose other profile holds the old names, and an unreadable category list.
    `frontend/src/core/storage/__tests__/importFlow.ruleCategoryNames.test.ts` and
    `worker/test/import-rule-category-names.test.ts` run a fake Revolut statement through a fresh
    space, one holding the old names with and without the defaults, one with only `Transport`, and
    a row that names its own category; the Worker file also runs `/api/v1/import`.
    `bankRulesForm.test.tsx` covers the editor: former names kept on an unchanged save and on a
    category typed back, dropped on another category, and a mapping switch that asks nothing over
    any version's built-in rules.

- **The bank rules editor suggests the active profile's categories.** `loadBankCategories`
  (`frontend/src/features/import/importFlow.ts`) listed every name `GET /api/categories` returned,
  and in local-first that list answers for every profile the household view shows. It now takes
  `importCategoryNames`, which keeps the active profile's by `profile_id`: the names the import
  files rows by. Test: `bankImportRuleCategories.test.tsx`, a household of two profiles.

- **Text on a primary fill reads `--on-primary`.** White on the dark theme's `--primary` (#6e9bff)
  is 2.69:1 and on `--primary-hover` 2.06:1, under WCAG AA's 4.5:1 for text; the instrument deck's
  #58a6ff is 2.53:1. `--on-primary` (cherry-picked unchanged from 4bd7a060 on
  feat/onboarding-redesign, so the two branches merge cleanly) is the night ink in the dark themes
  and white in dawn-light. 59 stylesheet declarations and 9 inline styles now read it:
  - CSS modules: AccountSelect, AutoCategorizeModal (`.selectBtn.selected`, `.applyButton`, and
    the `.spinner svg` inside it), Badge, BulkActionBar, CommandBar, ConfirmDialog, DashboardSettings,
    FilterBar, GuidedOrbit, Layout (`.btn-primary`, `.pageError button`, `.fab`), LoginModal,
    Onboarding (`.primaryBtn`), Pagination, PeriodOrbit, PeriodPills, ProfileModal, RecurringSection,
    SavingsRateCard (`.goalButton`), SignedInDevices,
    Spotlight, SubscriptionCatalogModal, SubscriptionScan, TourSelectionModal, AccountsPage,
    AnalyticsPage, BillCalendar, BillsPage, BudgetsPage, CategoriesPage, Import, NotFound,
    TransactionsPage, ConnectedSources and Loans.
  - Inline styles: `App.tsx` (the numbered step circle), `SupportContact.tsx` (Done, Send message),
    `BillingPlans.tsx` (interval toggle, plan badge's primary branch, `ctaStyle`), `Analytics.tsx`
    (both Set budgets buttons) and `Transactions.tsx` (Create a "Cash" account).
  - Three of these were not plain white: BillsPage's `.filterPillActive` read
    `var(--primary-contrast, #fff)` (the token was never defined, so it was white); PeriodOrbit's
    `.monthCurrent` and `.calEdge` hardcoded #06080f, which is 4.32:1 on dawn-light's #3b6fe0; and
    ConnectedSources' icon-only `.sync` drew #eef4ff on a gradient from `--primary` to
    `--primary-strong`.
  - Loans already darkened its three primary fills in the dark theme with
    `:global([data-theme='dark']) ... { color: var(--bg) }`; `--bg` is the same #0a0e1c, so those
    overrides are gone and the base rules read `--on-primary`.
  - Not changed: `::selection` in `styles/index.css` paints `--primary-strong` (#3b6fe0 in both
    themes), where white is 4.63:1 and the night ink 4.15:1, so it keeps white.

  | Pair                                    | orbit-dark      | dawn-light      | instrument-deck |
  | --------------------------------------- | --------------- | --------------- | --------------- |
  | `--on-primary` on `--primary`           | 7.14 (was 2.69) | 4.63 (same)     | 7.70 (was 2.53) |
  | `--on-primary` on `--primary-hover`     | 9.35 (was 2.06) | 6.09 (same)     | 9.37 (was 2.08) |
  | `--on-primary` on `--primary-strong` \* | 4.15            | 4.63            | 4.20            |
  | `.sync` icon, top of its gradient       | 7.14 (was 2.44) | 4.63 (was 4.19) | 7.70 (was 2.29) |
  | PeriodOrbit month and range ends        | 7.14 (was 7.43) | 4.63 (was 4.32) | 7.70 (was 7.92) |

  \* Only `.sync`'s icon sits on `--primary-strong`, at the bottom of its gradient; an icon needs
  3:1 (WCAG 1.4.11). Before, #eef4ff there measured 4.19 in both themes. A text label on that shade
  in the dark theme would need white (4.63), not `--on-primary`.

  - **Guards**: `frontend/src/__tests__/onPrimaryContrast.test.ts` reads the three theme files
    (instrument-deck merged over orbit-dark) and fails when `--on-primary` is under 4.5:1 on
    `--primary` or `--primary-hover`, or under 3:1 on `--primary-strong`, in any theme. With
    orbit-dark's `--on-primary` set to #ffffff it fails with "#ffffff on --primary #6e9bff is
    2.69:1" and "#ffffff on --primary-hover #93b4ff is 2.06:1".
    `frontend/src/__tests__/primaryFillText.test.ts` fails when a stylesheet rule whose background
    reads `--primary`, `--primary-hover` or `--primary-strong` gives `color`, `fill` or `stroke` a
    colour literal (hex, `rgb()`, `hsl()`, a named colour, or a literal fallback of another var),
    and when an inline style string or object literal in a `.ts`/`.tsx` file does the same. Its
    two exceptions are named with their reasons, and a third case fails when an exception no longer
    matches anything.

- **A badge refresh asked for while an evaluation runs gets one more evaluation.**
  `refreshAchievements` (`frontend/src/core/achievementsStore.ts`) handed a call for the profile
  whose evaluation was running that same running evaluation. AchievementsHost asks 1.2 s after a
  write, so a write that landed after the running evaluation had read its lists (a budget saved a
  second or so after another change, say) got an answer from before it, and nothing evaluated
  again until the next write: the badge it earned, and the snapshot Progress reads, waited for
  that write. Now such a call gets one further run, started when the running one ends (settled or
  rejected). Every call made meanwhile shares it, and a call during the further run queues one
  more after it, so asks fold and never loop. If another profile is active when the running one
  ends, the further run is dropped and answers `[]`; the switch's own refresh evaluates the new
  profile, as before. Guards in `frontend/src/core/__tests__/achievementsStore.test.ts`, "a
  refresh asked for while an evaluation is running": the running evaluation is held on its
  settings read, a first budget is added, and a refresh is asked for. Against the old store it
  fails with "expected [] to include 'first-budget'", and the fold case sees one settings read
  instead of two. Two more cases pin that a switch drops the old profile's further run and that a
  run nobody asked again during starts nothing. feat/first-week carries the same change as
  d3a1f32f, where the test checks the account list Getting started reads instead of a badge.

### Tests

- **Sign-in specs mark the setup wizard decided for the account they sign in to.** The wizard opens
  after `shouldOfferOnboarding()` (`frontend/src/core/onboardingStore.ts`) has fetched the new
  account's accounts, transactions, bills and settings, and since 5.17.3 it hides the app while it
  is open. `signInWithPassword` (`frontend/tests/boot.ts`) waits for the Logout button, so it
  passed only when it saw the button before the wizard opened. `password-reset.spec.ts` signed in
  to its account in a browser booted without it, and two `email-confirm-link.spec.ts` cases sign in
  to an account other than the one they booted as, or to one made after booting. Run without the
  fix and with a probe after each sign-in, all eight cases met the wizard: three failed at the
  Logout wait, five at the probe. `setNewPassword` now boots with the account, and the confirm-link
  cases call the new `markSetupDecided(context, email)`.

## [5.17.3] — 2026-10-30

### Local-first

- **A write never lands on a profile that does not exist, and rows that did are filed.** A local
  workspace with no profile (the wizard's "Use local-only", then Skip before the "Name your space"
  step; possibly also deleting every profile, before the Danger Zone disabled deleting the last one
  in 3685f239 on 2026-07-20) wrote on profile 0: `IndexedDBAdapter.getCurrentProfileId()`
  (`frontend/src/core/storage/idb.ts`) answered 0 when the `profiles` store was empty and
  `finance_had_profiles` was set, and every writer that files a row through it
  (`if (!data.profile_id)`, `writeProfileIdFromHeaders`, the import, category, tag and goal
  handlers) stored that 0. Reads ask for `activeProfileId()` (`core/apiProfileScope.ts`), which is 1
  when `currentProfileId` is unset, so an import reported "Imported 48 transactions", left 48 rows
  on profile 0 and Transactions and Progress showed none; a reload could not help. The pieces date
  from 9383fce7 (return 0 instead of creating "My Finances"), ca6e767c (Use local-only sets
  `finance_had_profiles`, so no example seed) and 4e863bae (#378, explicit profile scopes). Outside
  tests, `chooseLocalOnly` (`OnboardingWizard.tsx`) is what sets `finance_had_profiles` before any
  profile exists; "Continue with no account" does not (it seeds the examples).
  - **Guard**: with no profile at all, `getCurrentProfileId()` now makes one, as the Worker's
    `ensureProfile` does, under the same name ("Personal Profile"), and makes it the active profile
    (`currentProfileId`), so reads and writes name the same profile. `ensureAProfile()` reads and
    adds in one read-write transaction that adds only to an empty store, so parallel requests, in
    one tab or several, make one profile. The last profile can no longer be deleted (ceb43bb3), so
    the "ghost profile" 9383fce7 avoided cannot come back. The setup wizard opens as before (the
    workspace is still empty) and its "Name your space" step renames the profile, as it does for a
    cloud signup.
  - **The example seed and the guard agree.** `seedDemoProfiles()` used to set
    `finance_had_profiles`, then add the three example profiles one transaction each, between other
    writes. A request in that gap, from the same boot or a second tab, found the mark and an empty
    store, and the guard made "Personal Profile" beside the examples; two tabs seeding at once each
    added a set (main had that one too). The seed now adds the three profiles in one transaction
    that runs only on an empty store (`claimExampleProfiles`), stops when the store already has a
    profile, and sets the mark after that transaction. The seed's claim and the guard each decide
    on an empty store inside one transaction, so the first to run wins and the other adds nothing.
    The Danger Zone's reseed goes through the same claim.
  - **Repair**: `frontend/src/core/storage/unfiledProfileRows.ts`, `fileUnfiledRows(db)`, runs on
    every open of the database in `getDB()`, before any read or write gets the connection. Rows
    decide: it counts rows on profile 0 in every store with a `by_profile` index (found from the
    schema, so a new store is covered), in one read-only transaction, and with none it does
    nothing, whatever per-profile settings sit on profile 0. Otherwise, in one read-write
    transaction aborted on any failure, it counts again (another tab may have filed them; then it
    stops without making a profile) and picks the profile: with no profile at all, a new "Personal
    Profile", made active; when no profile holds a row, the open one (`currentProfileId`), else the
    lowest id, passing over any that has its own `retirement_settings` when one on profile 0 moves
    too; when a profile holds rows, or every empty one was passed over, a new "Recovered entries"
    ("Recovered entries 2" when taken), with the active profile left alone. Only rows still on
    profile 0 are rewritten, every other field and link kept (accounts, categories and transactions
    move together, so their links stay within one profile). The settings `retirement_settings:0` and
    `achievements:0` follow the rows to the same profile; a badge record (`achievements`) the
    profile already has is kept and the one on profile 0 deleted, since it is worked out from the
    rows. One load leaves nothing on profile 0, so the next one only counts. A failure is logged
    with `console.warn` and the database opens anyway; the next load tries again. No IndexedDB
    version bump.
  - **Why a profile of their own when one is in use**: after an import showed nothing, the likely
    next step was to make a profile and import the same statement again. Filing the old rows there
    would count those transactions twice and put a second "Groceries" beside the first; a separate
    profile doubles nothing and can be deleted from the Danger Zone.
  - Tests, all in `frontend/src/core/storage/__tests__/`: `writesLandOnARealProfile.test.ts` (9: an
    import, a hand-added transaction, an account, a category, the default categories, a goal and a
    tag from an empty workspace are read back and leave no row on a missing profile; eight parallel
    reads make one profile); `unfiledProfileRows.test.ts` (19: no profile, a profile in use, empty
    profiles and the open one, a taken name, settings that never decide alone, follow the rows, never
    replace a retirement plan and settle in one load, two tabs filing at once, a throw part way
    through leaving everything as it was, no row lost, and a failing repair still opening the
    database); `exampleSeedOnce.test.ts` (3: parallel requests in one tab, two tabs at once, and a
    reseed under reads end with exactly the three example profiles).

### Sign-in

- **Google sign-in finishes in the browser that started it.** `GET /api/auth/google/start` now
  leaves a cookie, `fm_google_state`, holding a random 32-byte nonce (HttpOnly, SameSite=Lax,
  host-only, `Path=/api/auth/google/callback`, `Max-Age=600`, the state's ten minutes, Secure
  outside development), and the signed `state` carries the nonce's SHA-256 as `browser`
  (`worker/src/auth.ts`: `newGoogleBrowserNonce`, `startedInThisBrowser`). The callback finishes a
  sign-in only when the request carries the nonce that hashes to the state's `browser`, compared
  without an early exit. Otherwise it answers 302 to the state's `returnTo`, so the app opens
  signed out on its sign-in screen, before Google's code is exchanged: no account, session or mail
  comes of it, and the auth log records `login` / `denied` / `google_started_elsewhere`. A request
  with two or more values for the cookie gets that same answer. The cookie belongs to the start
  that set it, and only that start's callback clears it (`Max-Age=0` at its Path): every answer
  after the browser check passed does, error answers included, through a middleware on the
  callback's path. An answer before it (a refused state, another start's state) leaves the cookie,
  which expires on its own after 600 s. A state signed before this change has no `browser` and is
  answered as an invalid state (400) without asking Google, so a Google sign-in in progress during
  the deploy starts again. With two Google sign-ins started in one browser, the newer start
  replaces the cookie: the older tab lands signed out and the newer one signs in.
- **`isAllowedReturnTo` takes the local app only in development.** `http://localhost:3800` and
  `http://127.0.0.1:3800` count when `APP_ENV=development`; dev and prod take their own
  `CORS_ORIGIN` and `APP_ORIGINS`. The same check picks the `returnTo` of the emailed confirm link
  (`GET /api/auth/verify-email`), which falls back to the app's origin.
- Tests: `worker/test/google-sign-in-browser.test.ts` (28 new). `google-sign-in.test.ts`,
  `bound-writes.test.ts` and `email-link-finish.test.ts` now start the sign-in through the start
  route and send its cookie back (`worker/test/helpers/google.ts`).
- **The passkey re-auth field has a label.** In `frontend/src/components/PasskeySettings.tsx`, the
  field a stale session shows before adding a passkey was a bare `<input type="password">` whose
  only name was `placeholder="Password or 2FA code"`, which goes as soon as the person types and is
  not a dependable accessible name. It is now a form-kit `Field` with `floating` and `reveal`
  (5.17.2's note that it "is not on the form kit and is unchanged" no longer holds): a
  `<label for>` reading "Password or 2FA code" inside the box, kept at its top edge once the field
  holds a value, and the Show password / Hide password button, with the `type` from `control`. The value moved from a
  signal to a `createForm<{ proof: string }>` whose `send` is the existing `add(reauth)`; there is
  still no `<form>` element, so Confirm sends it and Enter does nothing, as before, and `add`'s
  toasts are unchanged. A successful add calls `reset()` where it used to clear the signal. The box
  sets the padding and the 16px text; the input is 260px wide (`max-width: 100%`), up from 200px,
  because the resting label is 159px at 15px Inter and the box keeps 13px on the left and 48px for
  the eye on the right, which 200px would have cut to 139px. `autocomplete="current-password"` and
  `data-test-id="passkey-reauth-input"` stay. The prompt above it reads "It has been a while since
  you signed in. Confirm your password (or a 2FA code) to add a passkey." (a full stop where an em
  dash was). Tests: `frontend/src/components/__tests__/PasskeySettings.test.tsx` (3 new: the field
  found by its label before and after it holds a value, with no placeholder; the reveal; the prompt).
- **A solved Cloudflare check covers the next password sign-in tries for five minutes.**
  Cloudflare's siteverify takes a Turnstile token once, and `POST /api/auth/login` verified one on
  every try, so after a wrong password the form started the next check at once
  (`captchaGate.explain`), and again on every focus back into the form (`wake`): a browser
  Cloudflare asks to click got the box back before each try. Now a sign-in whose token Cloudflare
  passed and which then fails on the password (either 401: wrong address or password, or an
  account waiting for its confirm link, which is answered the same) leaves a login check and says
  so: `checkValidForSeconds` in the 401 body and an HttpOnly cookie `fm_login_check`, host-only,
  `Path=/api/auth/login`, `SameSite=Lax`, `Secure` outside development
  (`worker/src/login-check.ts`). The value is `v1.<exp>.<id>.<mac>`. `exp` is when Cloudflare says
  the check was solved plus `LOGIN_CHECK_SECONDS` (300): `verifyTurnstileDetailed` now returns
  `challenge_ts` as `solvedAt`, capped at now, and a passed token whose answer has no readable
  `challenge_ts` leaves no check (no seconds in the 401, no cookie). That keeps the check's end
  with the token's own expiry, when the widget fetches its next token anyway. `id` is 16 random
  bytes. `mac` is HMAC-SHA256 over `login-check.v1.<exp>.<id>.<CF-Connecting-IP>` with a key
  derived from `JWT_SECRET` by HKDF-SHA256 under the label
  `token-circles login-check v1 env=<APP_ENV>`, so no session, OAuth state, email-link marker or
  capability verifies as one, and a check left on dev never verifies on prod, even if the two were
  ever given the same `JWT_SECRET`. The address is signed, not stored. A try that carries a good
  check and no token (or one Cloudflare refused) is counted in `rate_limits` under
  `login-check:<id>` by one statement,
  `INSERT ... ON CONFLICT DO UPDATE ... WHERE count < 4 RETURNING count`, which caps one solved
  check at `LOGIN_CHECK_TRIES` (5) tries, its token's try included, across every tab sharing the
  cookie; the bucket expires with the check. A token Cloudflare passes always wins and starts a
  new check, so the right password with a passed token signs in whatever check comes with it.
  Everything else fails closed: a check that ran out, was changed, comes from another address, is
  used up or cannot be read covers nothing (the same 403 as before; the auth log reason gains
  `:check`) and that answer clears it. A sign-in that reaches a session or the second factor ends
  every check the request carried that verifies: one upsert per check sets its count in
  `rate_limits` to the most it counts (`useUpLoginChecks`), so a copy of the value covers nothing
  afterwards, and the answer clears the cookie. A request without `CF-Connecting-IP` neither
  leaves nor takes a check. With `TURNSTILE_SECRET` unset, local development stays open with no
  check and every other environment answers 503 as before, check or not. Creating an account, a
  reset link, both confirm-link resends, the sign-in code and the support form still call
  `verifyTurnstileDetailed` and need a token every time, and the per-address (30) and per-account
  (10) limits per 900 s are unchanged and count covered tries.
  The cookie holds the check because sessions, the 2FA challenge and the email-link marker already
  travel that way: page scripts never see it, and the form keeps only the seconds left, in memory.
  `ApiError.checkValidFor` reads `checkValidForSeconds` (finite and above 0 only).
  `createCaptchaGate({ signingIn })` takes whether the next send is a password sign-in (the sign-in
  screen and the Sign In window pass `mode() === 'login'`). After a 401 with `checkValidFor`, and
  until 10 s before the Worker's end on this browser's clock, `next()` gives `''` at once (or a
  token Cloudflare handed over meanwhile) and neither `explain` nor `wake` starts a check. A 401 or
  403 without it ends the cover. A covered try the Worker answers 403 (`checkAgain`) ends the cover
  and starts the check, and `signInForm` sends that sign-in again with the next token: by itself
  when Cloudflare passes without a click, or after a tick when the box comes up, so a check that
  stopped covering never costs a right password its try. `signedIn()` ends the cover once a
  sign-in goes through. Tests: `worker/test/login-check.test.ts` (35, siteverify stubbed),
  `frontend/src/components/__tests__/captchaGate.test.ts` (12 new),
  `frontend/src/components/__tests__/captchaForms.test.tsx` (9 new) and
  `frontend/src/core/__tests__/apiError.test.ts` (9 new).

### Section headings

- **The orbit beside a section heading is one arc, with its dots on it**
  (`frontend/src/components/OrbitalDivider.module.css` and `OrbitalDivider.tsx`, so every section
  heading in the app: Analytics, Budgets, Bills, Accounts, Goals, Progress, Retirement and the
  retirement planner, Portfolio, the compound interest and emergency fund calculators, Tags,
  Counterparties and Housing). The arc drew itself in with a dash (`pathLength="1"`,
  `stroke-dasharray: 1`) under `vector-effect: non-scaling-stroke`, which Chrome lays out in screen
  pixels: at 1280 the arc beside Analytics' "Savings Rate" came out as separate dashes with 101 px
  gaps and the dots floating in them. It now draws in by uncovering (`clip-path`), and the path has
  no `pathLength`.
- **A section heading's orbit never takes a row of its own.** On a phone the orbit wrapped onto a
  full-width row of its own, arc and dots included (Analytics' "Category Trends" at 360). The label
  and the orbit now sit in one row that never wraps (a new `.head` wrapper); the orbit takes the
  room the label leaves, and with less than 64 px it draws nothing. Only a divider's actions move
  to a row of their own. Ported from `53572ca1` and `de45dcea` on `feat/circles-p2`; the CSS and
  TSX are identical to `de45dcea`.
- **Tests:** `frontend/tests/section-heading-orbit.spec.ts` (2 cases, both `@smoke`). One diffs
  the orbit with and without its arc, column by column, after the reveal, at 1280, 390, 360 and
  320: no gap wider than 1 px between the faded ends, each dot within 2 px of the line, and the
  orbit on its heading's row or absent ("Savings Rate" keeps its arc at all four; "What you have
  earned" on Progress, with its count beside it, leaves it out at 320). The other checks every
  heading's orbit on Analytics, the emergency fund page and Progress at 360 and 320: an arc only
  beside its label. Both fail before the change (a 101 px gap at 1280; "Category Trends" at 360).

### Progress

- **The "no category" advice card says what its number counts.** `uncategorised()` in
  `frontend/src/core/achievements/advice.ts` gave the card a bare count (`String(n)`), so "Worth a
  look" showed a bold "1" beside the Transactions button with no unit, next to the streak card's
  "2 entries to go". The figure now reads "1 entry to categorise" or "3 entries to categorise"
  (through the same `plural()` as the streak card), and one entry gets the title "One entry has no
  category" instead of "Some entries have no category". The card's id is unchanged, so a dismissal
  still holds. Tests: `frontend/src/core/achievements/__tests__/advice.test.ts` (2 new, 2 updated).
- **Progress's month strip ends where the streak counts from** (`frontend/src/core/achievements/months.ts`
  `streakStrip`, `Progress.tsx`). The streak counts back from this month once it is tracked, else
  from last month; the strip always ended this month. With twelve full months and nothing yet this
  month, "12 months tracked" sat over 11 lit tiles and an empty one. The strip now ends at the
  streak's month: last month until this one is tracked, this month after. A run longer than the
  strip lights every tile, with the count higher, as before. It is the only place that draws the
  strip (the badge rail shows the count alone); twelve tiles as before, so no tour anchor moves.
  Each cell carries `data-month`. Tests: `months.test.ts` (`streakStrip`) and
  `progressPage.test.tsx` (twelve full months and nothing this month: 12 lit tiles ending last
  month; this month tracked: ends this month). They fail before the change (3 tests).

### Setup wizard

- **The page behind the wizard holds still, unpainted and inert.** Reported from iOS Safari on dev:
  with the wizard open, the Dashboard showed under the status bar and the floating toolbar (the
  spending heatmap, the orbit gauge, a badge line) and scrolled under a finger. The wizard is a
  `position: fixed; inset: 0` layer mounted beside the shell inside `#root`; the document stayed
  the scroller (`<body>` grows with the page, nothing set `overflow` on the root), the shell stayed
  focusable and in the accessibility tree, and iOS Safari draws page content under its bars,
  outside the fixed layer's box. Measured with Chromium and an iPhone 13 profile on the empty
  Dashboard (2041 px tall in a 664 px viewport): a wheel turn on the wizard's ground moved
  `scrollY` 0 to 600, a CDP touch drag 0 to 834, touch drags on the panel 0 to 1328, wheels on the
  panel 0 to 1377, and 37 of 40 Tab presses landed in the shell. After: 0, 0, 0, 0 and 0 of 40.
  - **Fix**: App wraps the shell (sidebar, page host, floating button and their overlays) in a
    `display: contents` div, `.shell` in `Layout.module.css`, with `inert={onboardingOpen()}`;
    `.shell[inert]` is `visibility: hidden`. The wizard and `ConfirmDialog` (its Skip asks through
    it) sit outside the wrapper; toasts were already outside `App`. A `createEffect` in App holds
    `lockDocumentScroll()` (`core/scrollLock.ts`: `overflow: hidden` on `<html>`, restoring the
    previous inline value) while the wizard is open, and its `onCleanup` lets go on close or on an
    App unmount. The shell stays mounted, so pages keep their state and the tours that follow
    onboarding find their anchors; `scrollY` is untouched, so a wizard relaunched from a scrolled
    Settings page closes onto the same place.
  - Solid sets `inert` as a property. Browsers reflect it to the attribute `.shell[inert]` keys on;
    jsdom keeps a plain property, so the unit test reads both.
  - **Tests**: `src/__tests__/onboardingHoldsPageBehind.test.tsx` (the lock and `inert` while open,
    both gone on Skip, on close the previous inline overflow restored, release on unmount) and
    `tests/onboarding-page-behind.spec.ts` (@smoke, iPhone 13 emulation in Chromium: `scrollY`
    under wheel and touch, shell hidden, Tab stays in the wizard, relaunch from scrolled Settings
    closes onto the same `scrollY`, a 320x568 phone still scrolls the panel). WebKit could not run
    on this host (Playwright's webkit build needs ICU 74), and emulation cannot show Safari's bars;
    the paint check is the shell being hidden, which holds wherever Safari draws.
  - `tests/quick-entry-phone.spec.ts` read the sidebar toggle's class while the wizard was still
    up, which worked only because the shell behind it stayed in the role tree. `sidebarWanted` now
    waits for the toggle to be visible first; that auto-waiting assertion runs the spec's locator
    handler, which leaves the wizard.
  - **Same pattern elsewhere, not changed here**: no other overlay locks the document or makes the
    shell inert. See the report for the list.

### API

- **Requests that change data are taken from the app's own pages, with a JSON body.** A
  middleware in `worker/src/request-origin.ts`, registered in `worker/src/index.ts` after CORS and
  before any route, takes a POST, PUT, PATCH or DELETE when three things the browser says about it
  agree: `Sec-Fetch-Site` is same-origin, same-site or none, or absent (any other value is not
  taken); `Origin`, when there is one, is one of the app's origins (`CORS_ORIGIN` and every origin
  in `APP_ORIGINS`, and under `APP_ENV=development` only, any `http` origin on `localhost`,
  `127.0.0.1` or `[::1]`, on any port); and the body is `application/json`, or
  `multipart/form-data` on the uploads (`POST /api/import/upload`, `POST /api/receipts/upload` and
  `POST /api/receipts`). A change with no body needs no `Content-Type`, and a POST that arrives
  with `Content-Length: 0` and an empty body stream, as the app's bodiless POSTs do, is one with no
  body. Any other request that changes data is answered 403, "Changes are taken from the Token
  Circles app only. Open the app and try again.", before a route runs, and a `request_not_taken`
  log line (level `warn`, with the `cf-ray` request id, as `errorlog.ts` writes them) names the
  check and what the request said. Reads and CORS preflights are untouched.
  - **Called from elsewhere by design**, each listed in the file with why: the Stripe webhook (its
    signature), `/api/v1/*` (an API token or a signed upload link), `/mcp` (an API token) and
    `POST /api/notifications/unsubscribe` (the token in the link: mail providers post it from their
    own servers, RFC 8058, and the unsubscribe page's form arrives with `Origin: null`, as the
    page's Referrer-Policy is no-referrer). Mail-in reaches the Worker's `email` handler, not
    `fetch`.
  - Scripts, tests and other servers send neither header and are taken with a JSON body, as
    before. In development a local app is taken on any loopback port, so `E2E_PORT`, the
    screenshot runs at :3900 and the tour walk's `BASE_URL` need nothing in `worker/.dev.vars`.
  - Tests: `worker/test/requests-from-the-app.test.ts` (30): each of the three checks on a sign-in,
    a sign-up and a new profile (403, no cookie, no rows written), a PUT and a DELETE, the app's
    origins in production, on the dev deployment and in development, the `Sec-Fetch-Site` values, a
    bodiless POST as workerd delivers it, the uploads, each route called from elsewhere as its
    callers send it, paths that resolve out of `/api/v1/` and `/mcp`, and the log line.
    `worker/test/support-captcha.test.ts` now names the origin it posts from as the app's
    (`CORS_ORIGIN`), as on the deployment it stands for.

## [5.17.2] — 2026-10-30

### Sign-in

- **Labels inside the box and a password reveal, in the form kit.** Ported from MercuryPitch's
  sign-in dialog (`AuthModal`), on Token Circles' own tokens. `Field`
  (`frontend/src/components/form/Field.tsx`) takes two props, fixed for the field's life like its
  form and name. `floating` renders the `<label for>` after the control, in a positioned box
  (`.box.floating`, `Form.module.css`), and gives the control a blank `placeholder`. The label rests
  at the box's middle and moves to its top edge on `:focus-within`, on `data-filled` (set from the
  form's value by the field's name, so the address `form.reset` puts back after Back to sign in
  floats it), on `:not(:placeholder-shown)` (a value written without an input event), and on
  `:autofill` and `:-webkit-autofill`, each in a rule of its own because a selector list with a
  pseudo-class the browser does not know drops the whole rule. The rules reach the label with `~`,
  never `+`: a password manager can put its icon straight after the input. The box sets the field's
  size whatever the page's input class says: 48px tall, 16px text (iOS zooms the page on focus
  below 16px), and 20px above the text for the label. `reveal` adds a `<button type="button">` over
  the box's right end, 44px wide and as tall as the field, with `aria-controls` and the eye from
  the new `frontend/src/components/form/EyeGlyph.tsx` (Feather's eye and eye-off). Its
  `aria-label`, "Show password" or "Hide password", is the state, as in GOV.UK's pattern: it has no
  `aria-pressed`, since "Hide password, pressed" reads as a double negative, and no `title`, which
  would have the name announced twice. The control takes its `type` from `control`, so the page sets
  none, and gets 48px of right padding. The button cancels `mousedown`, so focus stays in the field,
  and puts the caret back after the type changes, at once and again on the next frame: Chromium
  moves the caret to the start once a mouse click that changed the type is over
  (chrome-headless-shell 153; a scripted click, and Firefox 155, keep it). The field goes back to a
  password on its form's `submit`, so the password manager finds a password field to save and the
  value stays out of the browser's autocomplete history. That listener is on the form in the capture
  phase, so it runs before the page's own submit handler; the form sends its values, not the field's
  text, so the password still goes out. It is removed with the field, with the same capture flag,
  and a field that comes back (Forgot password?, then Back to sign in) adds its own, so one submit
  hides it once. A floating field's `tip` goes under the field (`.floatTip`, hidden while empty),
  which is where Forgot password? now sits. Edge's own reveal (`::-ms-reveal`) is hidden in these
  fields.
- **Where it is used.** `LoginScreen.tsx` (the address, and the password with its reveal;
  `.label` and `.labelRow` left `LoginScreen.module.css`), `LoginModal.tsx` (both fields; `.label`
  left `LoginModal.module.css`), the request step of `EmailCodeLogin.tsx`, and both fields of
  `ResetPassword.tsx`, each with a reveal of its own. The code fields (the emailed code and
  `TwofaChallenge`) keep their label above them: a one-time code is centred digits with a hint.
  Settings' passkey re-auth password (`PasskeySettings.tsx`) is not on the form kit and is
  unchanged. Every id, `data-test-id`, label text and `autocomplete` token stays as it was.
- **Measured** in headless Chromium at 375px and 1280px, light and dark, Sign in and Create account:
  each field 48px (43px before); the label 14px below the field's top at rest (15px) and 6px below
  it floated (12.5px, weight 600); label contrast 5.35:1 in light and 8.84:1 in dark, 16.7:1 while
  the field has focus; the eye 44x48 and flush with the field, with the text ending 5px and the
  label 4px before it. The fields and the submit button take 20px less height in Sign in and 45.5px
  less in Create account. Tests: `frontend/src/components/form/__tests__/floatingField.test.tsx`
  (18) and `frontend/src/components/__tests__/signInFields.test.tsx` (10).
- **The sign-in steps and the sign-in dialog have history entries, so the back gesture leaves
  them.** `LoginScreen`'s `stage` ('form' | 'inbox' | 'twofa' | 'email-code') and `LoginModal`
  (opened from the profile menu) were signals with no history behind them, so in an installed PWA
  on Android the back gesture had nothing to pop and closed the app; the email-code verify step had
  no Back button either (now `emailcode-verify-back`). New `frontend/src/core/historyStep.ts`:
  - `createHistoryStep({ active, back, below })` pushes one entry when `active` turns true
    (`history.pushState`, same URL and hash), marked with its depth: `tcHistoryStep: 1` on top of an
    unmarked entry, 2 on top of that. The dialog is one step (`active: () => true`, its pop calls
    `props.onClose()`) and its stages a second one at depth 2; LoginScreen's stages are depth 1.
    A step runs `back` only on a pop that lands below its own depth, so from a dialog stage the
    gesture returns to the dialog's form and the next one closes the dialog. Moving between stages
    (email-code to twofa) keeps `active` true and adds nothing.
  - Leaving a step any other way takes its entries back: its own Back, and its unmount without
    either (`onCleanup`, for a screen swapped out under it) go to depth `mine - 1`, the
    `go(-above)` for the entries at or above it.
  - Every traversal goes through `goTo(depth)`, one at a time. A request made while one is on its
    way lowers its target and continues from the landing with another `go()`: browsers add up
    `go()` calls made before the first lands, so a step's Back and a close in the same task went
    back past the page (seen in headless Chromium). A one-second fallback finishes a traversal
    that never lands; the waiting callbacks all run even when one throws.
  - `afterHistoryStep(then)` is `goTo(0, then)`. A reload keeps the current entry, so every way the
    sign-in screen and the dialog leave goes through it: `reloadIntoTheApp` (`signInForm.ts`, so
    password, emailed code and second factor), both passkey paths, Continue with no account, and
    Continue with Google (the dialog also closes itself first, so a page restored from the
    back-forward cache shows no dialog without an entry). Cancel, Escape and a click outside the
    dialog close through it, once (a `closing` flag). Steps ignore pops while it runs.
  - A page reloaded on a step (or restored after Android discarded it) mounts on an entry nobody
    owns. On its first run a step takes such an entry back, or claims it when it is active at
    exactly the next depth: the second factor reloaded on `?twofa=1` keeps its one entry.
  - No URL change means no `hashchange`, so App.tsx's hash routing and appVersion's reload never
    see it. For the twofa step the Google callback lands on, `below` drops `?twofa=1` from the
    entry under the step, and `TwofaChallenge`'s `stripTwofaMarker` keeps `history.state` instead
    of writing `null`, which erased the mark.
  - Needs a check on a real device: Chromium's history-manipulation intervention may skip an entry
    pushed without a user activation, which is the `?twofa=1` landing (the step opens on load, not
    on a tap). If it does, the gesture there leaves the app as before; headless runs cannot show it.
  - Tests: `components/__tests__/loginScreen.backGesture.test.tsx` and
    `loginModal.backGesture.test.tsx` (the real screen and dialog on jsdom's history: the gesture
    from each step, each step's own Back, each way of closing, every sign-in and exit waiting for
    the entry, a reload on a step, listener removal), `core/__tests__/historyStep.test.ts` (one
    traversal for nested entries, joined calls, Back and close in one task, unmount, the
    fallback, a throwing callback) and `EmailCodeLogin.test.tsx` ("Back to sign in" on the code
    step).
- **Turnstile: a held press says what it waits for, a box waiting for a tick holds the form, and
  each form re-arms its own widget.** On 5.17.1 the button read "Signing in…" while the line under
  the widget said "Complete the verification above to continue.", and the check came back after a
  wrong password and after a reset link was sent. Three causes:
  - `captchaGate.next()` held for the token inside the form kit's `send`, so the button showed the
    form's busy label during the wait, and LoginScreen and CheckInbox rendered
    `captchaStatusMessage(status)` under it while `form.submitting()` (for `ready`, "Complete the
    verification above to continue."), whether or not Cloudflare had drawn anything. Nothing told
    the app when Cloudflare wanted a click: `render()` passed no `before-interactive-callback`, so a
    box that came up during a hold left the button busy for up to 20 s, then "Verification didn't
    go through".
  - `spent()` ran in every send's `finally` and called a bare `turnstile.reset()`: a new check after
    every send, a reset link that went out included. For a visitor Cloudflare asks to click, each
    check is a new box. A bare `reset()` also resets one widget only, the one rendered last with
    Cloudflare's script and test sitekey, which need not be the form's own.
  - EmailCodeLogin and LoginModal rendered the widget with the default `appearance: 'always'`, drawn
    for everyone (69 px with the always-passes test key), with the "Complete the verification
    above" line under it whenever no token was held.
    Also on 5.17.1, a send still holding for its token when the person moved on (another mode, the
    sign-in code step, the support dialog closed) went out with the next token the gate saw: a
    sign-in could land after "Forgot password?", and a cancelled support message was still sent.
- **The fix is one mechanism** for LoginScreen (sign in, create account, reset link, confirm link),
  LoginModal, CheckInbox, EmailCodeLogin and SupportContact:
  - `CaptchaCheck.tsx` renders the widget `interaction-only`, and a `role="status"` line that is
    always on the page, out of sight while empty, and says "Tick the box above first." only while
    Cloudflare's box waits (status `interactive`: from `before-interactive-callback` until
    `after-interactive-callback`, a `timeout-callback`, a token or an error). Each SubmitButton
    takes `blocked={captcha.asking()}`, a new kit prop (`aria-disabled`, keeps its words and its
    focus, `aria-describedby` the line), and `busyLabel={captcha.busyLabel(...)}`, which reads
    "Checking you're human…" while a send holds for a token. Each form takes the kit's new
    `blocked` option (`blocked: captcha.asking`, `form/createForm.ts`), so a submit that does not
    come through the button does nothing at all and leaves the notice and the marks as they were;
    LoginScreen's and LoginModal's own `onSubmit` wrappers return before clearing their notices.
  - One send holds at a time. A newer send, `cancel()` (from `switchTo` in LoginScreen and
    LoginModal, whose widget stays up through a mode switch, and from LoginModal's `close()`, whose
    Cancel, Escape and click outside leave the dialog up until its history step lands) and the
    widget unmounting (`onWidget(undefined)`: every step change, EmailCodeLogin's Back and
    SupportContact's close) end a hold with the kit's new `NOT_SENT`, which ends a submit as if it
    had not been pressed. A hold clears `holding` in its `finally` only while it is still the
    current one. The box coming up during a hold ends it the same way; ticking sends nothing, and
    the next press sends the fields as they are then.
  - The next check starts when the widget's last token has gone out (status `solved`, no token
    held) and something needs the next one: `explain(error, token)` when the send that took the
    latest token fails, a press, or focus coming back into the form while it is not sending
    (`wake`). Every send passes `explain` the token it took (`undefined` if none), and an older
    send that fails late starts nothing: the check is a newer send's by then, and a reset would
    bring Cloudflare's box up beside "Signing in…". A send that worked starts none, and a token
    Cloudflare fetched by itself, after an expiry, is kept. `spent()` is gone. The gate resets its
    own widget by id (Turnstile's new `onWidget`).
  - Turnstile drops the token of a widget that unmounts, before it asks Cloudflare to remove the
    widget and even when that throws, and draws and reports nothing for a form that left before
    the script loaded or failed to. `after-interactive-callback` reports `ready` only while no
    token is held: Cloudflare documents no order between it and the token. `render()` sets
    `refresh-timeout: 'auto'` (Cloudflare's default) explicitly: with the test key that forces a
    box, an unticked box timed out after 120 s, `timeout-callback` then `after-interactive`, and
    with `auto` the box asked again 0.1 s later; with `manual` it did not within 90 s.
  - A hold with no token after 20 s says so and leaves the running check alone, so a slow one
    answers the next press; only a check that has run for 60 s without an answer is reset. A new
    widget, a reset, a tick, a timeout and an expired token each start that clock again.
  - `unsupported-callback` reports a new stuck status, `unsupported`, with its own words and no
    Retry button. The status words nothing shows any more (`loading`, `ready`, `expired`) are gone.
    SupportContact's own failure constant is `MESSAGE_NOT_SENT`, apart from the kit's `NOT_SENT`.
  - The Worker is unchanged: register, login, forgot-password, verify-email/resend,
    email-code/request and support/contact each still verify a fresh token with siteverify, once.
- Tests: `components/__tests__/captchaForms.test.tsx` (60, every form against a stand-in
  `window.turnstile` whose tick reports `after-interactive` before its token; 53 fail on main
  before this change); `captchaGate.test.ts` (22, the gate alone: two holds, `cancel`, the widget
  going, a slow, a stuck and an expired check, the re-arm rules and whose failure starts one);
  `formKit.test.tsx` (the `blocked` option, `NOT_SENT`, the blocked button);
  `Turnstile.blocked.test.tsx` (the status words, the token that beats the tick, a remove that
  throws, a script that fails after the widget is gone); `loginScreen.captcha.test.tsx` (now with
  a real `ready` status) and `EmailCodeLogin.test.tsx`. The stale `resetTurnstile` mocks are gone
  from the sign-in tests.

### Tests

- **The sign-in tests wait for the history traversal instead of a timer.** A sign-in from the
  dialog reloads only once `history.go(-1)` has landed, which jsdom does two `setImmediate` tasks
  later, so a check after one `setTimeout(0)` failed whenever an event-loop turn took a millisecond
  (CI run 40944962390, "reloads into the app when the passkey signs in"). Those checks now use
  `vi.waitFor`, and `afterEach` awaits the new `frontend/src/components/__tests__/historySettled.ts`,
  which joins the traversal an unmounted dialog or step starts through `afterHistoryStep`: before,
  every test in `loginModal.refusals.test.tsx` but the first started on the previous test's entry.
  Changed: `loginModal.refusals`, `loginScreen.refusals`, `signInFields`, `loginScreen.captcha`,
  and both `backGesture` files, where the helper replaces a 30 ms sleep and `nextPop` waits 2 s
  instead of 300 ms: in "a page reloaded while on a step" the wait spans a mount, which outlasted
  300 ms in one of 16 parallel runs.

## [5.17.1] — 2026-10-29

### Achievements

- **Budget badges hold a month against that month's budgets only.** `heldMonths` in
  `frontend/src/core/achievements/evaluate.ts` took every monthly row with
  `start_date <= end && (end_date === null || end_date >= start)` as active, and budgets are one row
  per month with no `end_date`, so each finished month also had to stay under every earlier month's
  row for the category, and under rows of categories budgeted only in an earlier month. It now reads
  `budgetsForMonth`, the helper #641 added to advice, moved to
  `frontend/src/core/achievements/budgets.ts` so badges and advice share it: the rows whose
  `start_date` falls in the month, one per category, the one saved last. held-the-line,
  under-budget-six and clean-sweep are built on it. A month with no budget row of its own is no
  longer held. Badges already earned stay earned (`diffUnlocks` only adds). Tests:
  `achievements/__tests__/evaluate.test.ts` ("which budget a finished month is held against"); three
  fixtures that dated a budget months before the month they test now date it in that month.
- **The rollover formula is written once, and advice keeps the card's amount.** The Worker's
  `GET /api/budgets/summary` and local-first's `budgetsSummary` each worked out `effective_budget`
  inline: the amount plus last month's unused budget (when both months have rollover on) plus
  `rollover_amount`, less `rollover_used`. Both now call `budgetRollover` in
  `shared/budgetRollover.ts`; the response is unchanged, and the contract suite's rollover scenario
  (`shared/contract/scenarios/budgets.ts`) and `money-parity` pin it on both runtimes. The scenario
  now also turns the previous month's rollover off and expects `auto_rollover` 0: before that, a
  formula that ignored the previous month's switch passed both suites. Advice in
  `frontend/src/core/achievements/advice.ts` deliberately still compares spending with the row's
  `amount`: no page renders `effective_budget` or `effective_remaining`, and the Budgets card shows
  the amount and amount less spent (`Budgets.tsx`, `Categories.tsx`), as the badges count it.
  Judged by the rollover figure, advice called a category fine that Budgets showed as over. Tests:
  `achievements/__tests__/advice.test.ts` ("a budget with rollover") pins the amount.

### Budgets

- **Every reader of a month's budget takes the row saved last.** A month can hold two rows for one
  category (two `POST /api/budgets`, an import, a restore, an API client), and the readers each
  picked their own: `GET /api/budgets/summary` and `/api/budgets/zero-based` had no `ORDER BY`, so
  the Budgets page kept whichever row D1 or IndexedDB listed last for the category; Allocate and the
  MCP `upsert_budget` tool changed the first (`ORDER BY start_date, id`); advice and badges took the
  latest `start_date`, then `created_at`, then `id`. A new allocation could change a row the page
  did not show. The rule is now one, in `shared/budgetSavedOrder.ts` (`bySavedOrder`): the later
  `created_at`, then the higher `id`, whatever day the row starts. `created_at` is compared to the
  second with the date and time separator read the same way: D1 writes `datetime('now')`
  (`YYYY-MM-DD HH:MM:SS`, UTC) and local-first `toISOString()` (`YYYY-MM-DDTHH:MM:SS.sssZ`, UTC),
  and a restore copies the value as the backup has it, so D1 can hold both. As text the space sorts
  before `T`, so a D1 row counted as saved before a local one on the same day whatever the time. The
  summary (this month's rows and the previous month's, which rollover reads) and zero-based list
  `ORDER BY replace(substr(created_at, 1, 19), 'T', ' '), id`, so the row that counts comes last;
  Allocate and `upsert_budget` take the same key `DESC, id DESC`. Local-first sorts with
  `bySavedOrder` in `budgetsSummary`, `budgetsZeroBased` and `budgetsAllocate`, and
  `budgetsForMonth` in achievements uses it too. No migration, no change to a response's shape.
  Not yet on the rule, each reading every row of a month (or one row SQLite picks) where two exist:
  `GET /api/budgets/alerts` (one alert per row); `GET /api/budgets/zero-based/summary` (the
  Allocated card and the zero-based table: one line per row, `total_budget` and `already_budgeted`
  their sum); `alreadyBudgeted`, `unassigned_budget` and `can_allocate` in
  `GET /api/budgets/zero-based` (a `SUM(amount)` over the month); `GET /api/budgets/history`
  (`GROUP BY start_date` with a bare `amount`); `GET /api/budgets/improvements`;
  `GET /api/budgets/forecast`; the budget comparison in `worker/src/routes/analytics.ts`
  (`GROUP BY category_id` with a bare `amount`); the monthly budget email in
  `worker/src/reminders.ts`; the MCP `get_budgets_and_goals` tool. Their local-first mirrors in
  `frontend/src/core/storage/handlers/budgets.ts` (`budgetsAlerts`, `budgetsZeroBasedSummary`,
  `alreadyBudgeted` in `budgetsZeroBased`, `budgetsHistory`, `budgetsImprovements`,
  `budgetsForecast`) and `handlers/analytics.ts` behave the same way. Tests:
  `worker/test/budgets-one-row-per-month.test.ts` (which also pins D1's `created_at` as UTC),
  `worker/test/mcp-tools-write.test.ts`, `frontend/src/core/__tests__/budgetSavedOrder.test.ts`,
  `frontend/src/core/storage/__tests__/localHandlers.budgetRows.test.ts`,
  `achievements/__tests__/advice.test.ts`.

### Mail

- **Every mail is on the engraved layout, extracted from #620 without the rest of it.**
  `renderMail` in `worker/src/emailTemplates.ts` lays every mail out one way: the wordmark above the
  card, the engraved art flush at its top (`frontend/public/email/hero-engraved-night-v1.jpg` on the
  welcome, `banner-engraved-night-v1.jpg` on the rest), one headline, a paragraph or two, a button,
  at most one list of steps or two tables, the footer under the card. Dark by default, paper in
  light mode through `prefers-color-scheme`, dark colours repeated as `bgcolor` for classic Outlook,
  a fixed 600 px column in an `<!--[if mso]>` table. `shell()` and the orbit GIF are gone from the
  templates; `frontend/public/email/orbit.gif` stays for mails already sent. The images ship with
  the frontend deploy and load from the sending Worker's app origin: every caller passes
  `CORS_ORIGIN || APP_ORIGINS[0]` (prod: `https://tokencircles.com`), and the templates fall back to
  the prod app. `frontend/public/_headers` serves `/email/*` immutable for a year, safe because a
  file there is never overwritten (`docs/design/mail-art/README.md`).
  Carried from #620: dddbdaee, 1ed7e7a8, c1fa0329, 0d314022, 9f16c834, 27fc69e3, e0edd76d,
  2b34c45e (layout and renderers), e4ccd765, 58b448ca, 17907769 (sample script), the template half
  of 3352878c (the fresh-link mail), and the `reminders.ts` comment of 2b34c45e. Left on #620: the
  week-one mails (`renderWeekOneDay2/Day7`, `WEEK_ONE_UNSUB_LABEL`, `MailSpec.unsubLabel`,
  `weekOne.ts`, migrations 0039/0040, the 08:30 cron, the Settings switch); the sign-up split
  (`renderConfirmEmail`, `welcome.ts`, migration 0033 and the `email-link.ts`, `email-change.ts`,
  `routes/email-code.ts`, `routes/auth.ts` changes), because it needs migration 0033 to mark existing
  accounts as welcomed; Reset password in the account-exists mail, because main has no
  `#forgot-password` route (fc27d908, f626e869 add it). So on this branch a password sign-up still
  gets one mail, `renderWelcome({ verifyUrl })`: the hero art, the confirm button and paste line,
  and the three steps with no page links, since a sign-in is refused until the address is
  confirmed. `MailStep.link` is optional for that. The account-exists mail keeps one button, Sign
  in, and says the reset is on the sign-in screen. Merging main into #620 afterwards: take #620's
  side of `emailTemplates.ts`, `mail-samples.ts`, `mail-catalogue.test.ts`, `mail-layout.test.ts`,
  `email-templates.test.ts`, `email-verification.test.ts` and `send-sample-mails.test.ts`, then
  re-apply the footer commit below to #620's renderers and re-take the digests.
  `worker/scripts/mail-samples.ts` renders every mail from fake data;
  `node worker/scripts/send-sample-mails.ts --to <address> [--dry-run <folder>]` writes or mails
  them. Tests: `worker/test/mail-layout.test.ts`, `mail-catalogue.test.ts` (every renderer has a
  sample, subjects snapshotted, 102 KB Gmail limit, text twins, no em dash, the 584-input amount
  grid in `test/helpers/amount-mail-grid.ts` pinned by digest), `send-sample-mails.test.ts`,
  `email-templates.test.ts`, `email-verification.test.ts`, `frontend/src/__tests__/emailAssets.test.ts`.
  `pnpm -C worker typecheck` now also checks `worker/scripts/`.
- **The mail footer is centred and never breaks at a dot.** On a 375 px phone the link row wrapped
  after a dot, the copyright line put "· hello@tokencircles.com" at the start of the next line, and
  the reason ran into the copyright. `mailFooter` in `emailTemplates.ts` now follows MercuryPitch's
  `footerHtml`: a centred cell of separate paragraphs, the tagline (14 px, each sentence `nowrap`),
  About · GitHub · Terms · Privacy (13 px, joined by `&nbsp;&middot;&nbsp;` and `nowrap`, so it
  cannot wrap), the copyright (`nowrap`), the address as a `mailto:` line of its own, and the reason
  with its Unsubscribe link 18 px below. "Open the app" leaves the HTML row (the wordmark links the
  app) and stays in the text twin, which follows the same order. Measured in headless Chromium
  (Liberation Sans in place of the system font): the row is 187 px of the 264 px a 320 px viewport
  leaves it, the copyright 177 px, and no line at 320 or 375 px starts or ends with a dot. The
  amount-mail digests were taken again; all 464 mails differ from the old ones only in the footer
  and the `.tc-sep` light-mode rule.
- **The amount-mail digests survive New Year.** `amountMailDigests`
  (`worker/test/helpers/amount-mail-grid.ts`) read the footer's year as YYYY in the HTML
  (`&copy; 2026`) but not in the text twin (`© 2026`), so the four pins would have failed on
  1 January 2027. It reads both; a test in `mail-catalogue.test.ts` renders the grid under a fake
  clock in 2031 and expects the same digests.
- **Every mail declares "light only", so the Gmail iPhone app keeps it dark.** Ported from
  MercuryPitch's PR #1010 (probe mails of 2026-10-14): the Gmail apps ignore "dark", recolour a mail
  that declares it (the page turned white), show a "light only" one as drawn, and fire neither
  prefers-color-scheme query. `COLOR_SCHEME_META` and `:root` say "light only"; `AUTO_LINK_STYLE`
  (`a[x-apple-data-detectors]`, `u + #body a`) and `<body id="body">` keep client-made links in the
  colour around them; both pictures, the wordmark's link and the preheader carry an inline colour.
  The paper variant stays, because a media query reads the reader's setting: in headless Chromium
  over the 17 samples at 375 and 600 px under a dark and a light scheme, no shown element that
  holds text changed colour, no background changed, and dark and light still differ for 17 of 17.
  The images need no page colour: the two cuts are opaque JPEGs, and `icon-192.png` is an opaque
  navy plate with only its rounded corners transparent. `worker/test/mail-color-scheme.test.ts`
  (MercuryPitch's tokenizer) checks the head and that every line of text, link and picture has its
  own colour, over the catalogue and the amount grid. Digests taken again for the head alone.
- **A confirm mail links nowhere in the app.** A sign-in before the address is confirmed is
  refused, as a wrong password, so `MailSpec.unconfirmed` drops the wordmark's link and the text
  twin's "Open the app" from the password sign-up's welcome and the fresh confirm link; main's guard
  in `email-verification.test.ts` is back, over the HTML and the text. The fresh link says the
  sign-in only may come ("If it asks you to sign in"): opened in the session that asked for it,
  it confirms at once.
- **The unsubscribe token is minted in one statement.** `ensureUnsubToken` (`worker/src/reminders.ts`)
  read no token, made one and wrote it with a plain UPDATE, so two senders running at once (a cron
  that fires twice) each wrote their own and the mail that went out could carry the token that was
  overwritten: its unsubscribe link and List-Unsubscribe answered "Link not recognized". It now
  runs `UPDATE ... SET unsubscribe_token = COALESCE(unsubscribe_token, ?) ... RETURNING`, so every
  sender gets the token that is stored. Test: `worker/test/unsubscribe-token.test.ts`.
- **Unsubscribe is a POST; GET only shows the button.** `GET /api/notifications/unsubscribe?token=`
  set `users.notifications_unsubscribed = 1` on a plain visit, so anything that fetches the links in
  a mail (security scanners, link previewers) could turn someone's reminders off without them
  pressing anything. GET now looks the token up read-only and renders a page with one form button
  that POSTs to the same URL; an already-unsubscribed token gets the done page with no button, and a
  missing or unknown token gets the same 400 pages as before. The new
  `POST /api/notifications/unsubscribe?token=` does the update and answers 200 with the done page,
  also for a token that is already unsubscribed (SQLite counts the matched row as changed). It
  takes an RFC 8058 one-click request as is: form-encoded `List-Unsubscribe=One-Click` body, no
  cookie, no CSRF token, any origin. No middleware needed a change for that: the Worker has no
  origin or CSRF check, and `cors()` only decides which origins may read a response, which neither
  a mail provider's server-side POST nor a form navigation asks for. The route had no rate limit
  before and has none now; the token is a random UUID. The done page no longer says reminders can
  be turned back on under Settings: nothing in the app clears `notifications_unsubscribed`. Files:
  `worker/src/routes/notifications.ts`, `shared/contract/routes.ts` (the POST is Worker-only).
- **Reminder mails send List-Unsubscribe and List-Unsubscribe-Post.** `sendMail`
  (`worker/src/email.ts`) takes `listUnsubscribe`, a URL, and sends Resend's `headers` field with
  `List-Unsubscribe: <url>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
  (`listUnsubscribeHeaders`); without it the request has no `headers` field, as before.
  `RenderedEmail` gained an optional `listUnsubscribe`, which `renderBudgetAlert`,
  `renderSpendingReport` and `renderBillsReminder` set to the same `unsubUrl` their footer links,
  so the header and the footer cannot disagree. `sendClaimed` in `worker/src/reminders.ts` and the
  Settings preview (`POST /api/notifications/test-email`) pass it on. A later mail list passes its
  own URL the same way. Sign-in, welcome, account and billing mails have no unsubscribe link and
  send no header.
- Tests: `worker/test/unsubscribe.test.ts` (GET and HEAD change nothing, POST from the page and
  one-click from a foreign origin unsubscribe, idempotent 200, bad and missing tokens, the token is
  escaped in the form action, and the CORS answer for a foreign origin is unchanged on
  `/api/notifications/settings` and on the POST), `worker/test/list-unsubscribe-headers.test.ts`
  (both headers on the three scheduled reminders and the three previews, naming the footer's link;
  none on the sign-in code, welcome and subscription-ended mails). `worker/test/email-change.test.ts`
  checks the old address's token with a POST, since a GET no longer unsubscribes anyone.
- **"Send me reminders again" lifts an unsubscribe by link.** Nothing cleared
  `users.notifications_unsubscribed` once the unsubscribe POST set it, so `eligible()` in
  `worker/src/reminders.ts` skipped the account for good while Settings still showed every switch
  on. The new `POST /api/notifications/resubscribe` (signed in, `requireFeature('emailReminders')`
  so Free gets 402) sets it back to 0 for that account, and nothing else does. It lifts it only
  when the active profile's saved switches would send something, read as the scheduler reads them
  (stored `'true'`): `email_notifications` and at least one of `email_budget_alerts`,
  `email_spending_report`, `email_bills_reminders`; otherwise a 400 whose message the card shows.
  It answers 200 for an account that is not unsubscribed. `PUT /api/notifications/settings` does
  not touch the flag: the switches still read on after an unsubscribe and `notificationsForm.ts`
  sends all five values on every save, so lifting it from a save turned reminders back on for a
  save that only changed the address, and the next cron mailed the address that had unsubscribed.
  `GET /api/notifications/settings` adds `unsubscribed: boolean` (the name PR #620 uses too).
  Settings (`frontend/src/features/Settings.tsx`) shows a line with the button in the Email
  reminders card while it is true and the plan is not Free (`settings-reminders-unsubscribed`,
  `settings-reminders-resubscribe`, style `.reminders-unsubscribed` in `SettingsPage.module.css`);
  a refusal shows in the line. The done page after unsubscribing names the button again, and the
  unrecognized-link page names the Email reminders card instead of "Notifications". The route is
  listed Worker-only in `shared/contract/routes.ts`. Known and backlogged, not changed here: the
  switches the card saves and this route reads belong to the active profile, while the scheduler
  reads the account's first profile only (`pids[0]`), so switches saved on a second profile send
  nothing. Tests: `worker/test/resubscribe-reminders.test.ts` (an address-only save, a switch
  change and an all-on save keep the flag and the cron skips the address; the button lifts it and
  the cron mails again; refused with the master switch off, with no kind on, on Free, and with no
  session; another account's flag stays; GET reports it; the done page names the button),
  `frontend/src/features/__tests__/settingsUnsubscribed.test.tsx` (the line and button show, are
  absent, stay after a save, go after the button, show a refusal, are absent on Free);
  `worker/test/notifications-settings.test.ts` expects the new field.

### Tests

- **An App closed before its start-up answers no longer signs anyone in.** `onMount` in
  `frontend/src/App.tsx` awaited `api.signedInAccount()` and then `loadProfiles()`, and set the
  shared auth, onboarding-owner and profile stores after each with no check that the App was still
  open. It now sets `disposed` in an `onCleanup` registered before the first await and returns after
  each await once it is set. Test: `confirmEmailGate.test.tsx` ("an App closed before its start-up
  answers"), which holds `/api/auth/me`, closes the App, then lets it answer; before the change
  `isAuthenticated` came back `true`.
- **confirmEmailGate.test.tsx: each App boots from the loading screen.** "whose setup decision the
  app reads" was reported to fail about once per loaded full run, waiting for the sign-in screen
  (`expected false to be true`). It did not fail here in 10 runs of the file under load or 5 full
  runs, so the cause below comes from reading the code, not from a reproduction of that failure. The
  App's loading flag lives in `appStore`, and the first boot in the file turned it off for good, so
  every later App showed its shell before its `onMount` boot had run, and a test could end with
  that boot still going. A closed App's boot that answers late can then set `isAuthenticated` for
  the next test. `mountApp` now sets the flag on before each render, so a test's wait for the app or
  the gate is a wait for that boot to finish. What was observed: in a scratch copy with the local
  `authMe` delayed 1.5 s, and an extra 2.5 s wait and sign-in check added at the end of that test,
  the added check failed with `expected false to be true` before the change (one run) and passed
  after it (one run).

## [5.17.0] — 2026-10-28

### Deploy notes

- Two migrations, both a column on an existing table: `0031_email_change.sql` adds `purpose`
  (`'confirm'` or `'change'`, default `'confirm'`) to `email_verifications` (#608), and
  `0032_login_code_handle.sql` adds `handle_hash` with a unique index to `login_codes` (#615). A
  sign-in code requested before the deploy has no handle and stops working; the person asks for a
  new one, and every code expires within ten minutes anyway.
- From #616 on, a password account whose address is not confirmed gets Confirm your email instead of
  the app, and its sessions and API tokens get 403 `EMAIL_UNCONFIRMED`. That includes accounts
  created before this release that never opened their link.
- The app sends `X-Time-Zone` on every cloud request from #603 on, so GETs that sent no custom
  header now get a CORS preflight; `cors()` sets `maxAge: 7200` so the browser asks once per two
  hours.

### Loans

- **One amortisation engine for both runtimes** (#594). `shared/loanSchedule.ts` replaces the two
  copies in `frontend/src/core/loanCalculator.ts` (deleted with its test) and
  `worker/src/routes/loans.ts`. The decisions it encodes, with 100,000 at 5 % over 120 months
  (installment 1,060.66) as the example: extra payments shorten the loan at the same installment; a
  rate change recomputes the installment so the loan still ends on its current end date (5 % to 8 %
  from month 13 pays 1,198.93 and owes nothing after month 120); dates are year/month arithmetic
  with the day clamped to the month's last day and no `Date` object (`addCalendarMonths`), so a 31
  January start is due 28 February, then 31 March, in every timezone; same-month extra payments add
  up; an extra payment larger than the balance records only what was needed and principal is never
  negative; the last month pays what is owed, so `totalPaid` is principal plus interest;
  `monthsSaved` is a count of months removed; the base `interest_rate` is part of the engine's input
  and covers every month no rate period covers. A balance within half a cent of zero
  (`HALF_CENT = 0.005`) counts as repaid, so paying the balance shown to the cent ends the loan. The
  annuity goes through `expm1`/`log1p`. Tests check closed forms, one case per old defect, and
  invariants over 400 seeded random loans.
- `POST /api/loans/:id/calculate` calls `calculateLoan()` in both runtimes, with the same response
  shape; `shared/fixtures/loanParity.ts` is stored through each runtime's API and must answer
  exactly `calculateLoan()` of it (`worker/test/loans-calculate.test.ts`,
  `localHandlers.loans.test.ts`). The Worker's rate period and extra payment queries order by id. A
  local-first loan without a start date calculates with empty dates and a null payoff date instead
  of a 500. `/api/calculators/loans`, `/mortgages` and `/loans/amortization` use `annuityPayment()`;
  the amortization calculator dates payment i with `addCalendarMonths`, so asked on 31 January it
  lists 28 February, 31 March, 30 April.
- `GET /api/loans` adds `remaining_balance`, `monthly_payment`, `next_payment_date` and
  `payoff_date` to each loan from `loanStatus()`, in both runtimes (#594). Additions only, after the
  existing keys. The Worker reads all listed loans' rate periods and extra payments in one query
  each. The Loans page reads them (its own `calculateRemaining` subtracted one installment per 30
  days with no interest), runs the engine itself for a server without the fields, derives paid or
  active from `remaining_balance`, and formats dates in UTC. The debt-free badge
  (`core/achievements/evaluate.ts`) runs `amortize()` with the loan's `interest_rate`, so months no
  rate period covers are charged the loan's rate. `LoanAmortizationTable` took its dates from the
  schedule rather than `setMonth`.
- **Loans page rebuilt around what-ifs** (#600). `frontend/src/features/loans/`: `LoansOverview`
  (summary strip and one card per loan, What if on each unpaid one), `LoanDetail` with three tabs
  routed as `#loans/<id>/compare|schedule|extras` (`loanRoute.ts`), `LoanCompare`, `LoanSchedule`
  (the amortisation table out of its modal, with CSV export) and `LoanExtras` (saved extra payments
  changed in their row or removed). `shared/loanScenarios.ts` adds the "lower" mode (end date kept,
  installment drops), repeating extra-payment rules, a keep-the-installment option for rate changes
  with "never repaid", `compareScenarios`, a done-by-a-date solver and the template presets.
  Scenarios live in the URL and are computed in the browser. A loan without the new fields gets the
  #594 figures unchanged. `LoanAmortizationTable.tsx` and `LoansPage.module.css` are deleted; the
  loan form's Status select is gone (it was never stored). The loans tour gains a What if step.
- `PUT /api/loans/:id/prepayments/:prepayId` in both runtimes; an extra payment keeps one stored id
  in local-first as on the Worker, a cloud backup's ids survive a restore, and a missing one answers
  "Extra payment not found" in both (#600). The Worker stores a 0 % rate as 0 %: a create without a
  rate gets 5 %, an edit without one keeps the stored rate. Round the installment up takes no mode.
  The route is on the CRUD contract. Each Worker contract scenario gets a one-minute timeout.
- Form-error slice 4a (#609) moved loans, rate periods and extra payments onto
  `shared/loanSchema.ts` (replacing `shared/loanExtraPayment.ts`). Removing an extra payment or rate
  period the loan does not have answers 404 in both runtimes, and the page treats a 404 on a remove
  or a loan delete as done. `total_prepaid` is 0 to the cent for a loan without extra payments.
  Local-first's unused `POST /loans/:id/prepayment` is gone. `shared/fixtures/loanFormParity.ts`
  schedules loans typed into the dialog to the same cent in both runtimes
  (`worker/test/loan-form-parity.test.ts`).

### Forms say what is wrong at the field

- **Slice 1, the kit and categories** (#602). A refused save answers 400 `{ error, fields }` from
  both runtimes (`shared/refusal.ts`, `worker/src/http.ts`), and both client surfaces throw
  `ApiError` (`frontend/src/core/apiError.ts`) so a form can put each message under its field.
  `frontend/src/components/form/` is the form kit, with a busy state. `shared/categorySchema.ts`
  holds the category rules and words for the four category dialogs (Categories, Budgets, Bills,
  Goals; `features/categoryForm.ts`). An edit checks only the fields it changes, so rows stored
  under older rules still save. An ended session asks to sign in again, and a save that lands after
  Cancel leaves the reopened dialog alone.
- **Slice 2, transactions and accounts** (#605). `shared/transactionSchema.ts` and
  `shared/accountSchema.ts` hold the rules both runtimes and forms use; `worker/src/validation.ts`
  is gone. The runtimes agree on the 10 rules they differed on. Editing a transaction updates the
  goals of both categories it moves between; a foreign-currency edit moves the account by the
  converted amount, and a local amount that copies the amount follows it (shared
  `editedLocalAmount`). The edit form shows the row's own exchange rate, and notes, beneficiary or
  payor cleared in an edit stay cleared. Seven warning toasts and "Failed to create account" are
  gone. The kit gains `form.mark` and a Field tip.
- **Slice 3, budgets, goals and bills** (#607). `shared/budgetSchema.ts`, `goalSchema.ts` and
  `billSchema.ts`, read through `shared/fieldReaders.ts`; money is kept to the cent with
  `shared/money.ts`. `shared/billSchedule.ts` is the one rule for when a bill falls due next, used
  by the Bills list and calendar, the Dashboard, `/api/bills/upcoming`, mark-paid, the reminder
  email and the MCP tools: weekly and biweekly bills fall due on their own schedule, a bill on the
  31st falls on a shorter month's last day, and local-first's Dashboard lists upcoming bills. The
  Bills dialog saves its category; Set Budget changes the month's budget instead of adding one;
  Allocate sets the month on screen; budget alerts measure a month against that month's budgets; the
  sankey counts uncategorised spending; setting a month from last month's spending fills only
  categories without a budget. A budget stored with a float error opens and saves unchanged,
  Backfill from Spending stores sums to the cent, and MCP `upsert_budget` checks a budget as the app
  does. Seven contract pins settled.
- **Slice 4a, loans and retirement** (#609). See Loans for the loan half.
  `shared/retirementGoalSchema.ts` and `shared/retirementPlanSchema.ts` cover retirement goals and
  the retirement plan (`features/retirementGoalForm.ts`, `RetirementPlanner.tsx`). The FIRE
  calculator takes `inflationRate` in both runtimes. The kit gains fields in list rows, a form's own
  copy of its values, and `SubmitButton` `unchanged`.
- **Slice 4b, profiles, Settings and import** (#611). `shared/profileSchema.ts`,
  `settingsSchema.ts`, `importSourceSchema.ts`, `categoryMappingSchema.ts`, `importUpload.ts` and
  `exportColumns.ts`. A profile name that is blank, over 100 characters, or another profile's in
  other capitals is refused at name; any profile but the last can be deleted, and the Danger Zone
  lists the page's profiles under their current names. `PUT /api/settings` refuses a key another
  route owns; the base currency select is labelled and refuses at the select. Both runtimes read an
  upload with `shared/importUpload.ts` (complete file checked first, every cell text, no header row
  refused at file); local-first reads it off the main thread in `workers/uploadReader.ts` with a
  time limit, and imports an uploaded file again. The email importer, `/api/v1/import` and MCP's
  upload use the same reader. A backup carries each profile's connected sources and only its own
  settings; a restore files each retirement plan and badge record under its profile from either
  runtime's file, and restores profile names that differ only in case with the later one numbered.
  Clearing a profile deletes its connected sources on the Worker, and account deletion runs the same
  deletes. Applying category mappings updates linked goals. The Worker's full backup is indented
  when Settings asks, and its `reseed-demo` answers 410. 12 contract pins settled (43 to 31).
- **Slice 5, housing, portfolio, tags, recurring and onboarding** (#614). `shared/tagSchema.ts`,
  `housingSchema.ts`, `holdingSchema.ts`, `recurringSchema.ts`, `recurringUpcoming.ts` and
  `palette.ts`; forms in `features/{tag,housing,holding,recurring}Form.ts` and
  `components/onboarding/onboardingForms.ts`, plus the subscription catalog and scan. An edit checks
  and writes only what it changes. Tags: name up to 50 characters and unique in any case, colour
  `#RRGGBB`, a create without one takes the palette's next colour. Housing: six types, an amount to
  the cent, a real due month and a day that month has; no due month falls due this month. Holdings:
  ticker up to 20 characters stored in capitals, shares and price above zero and below one trillion;
  a buy merges only into the open profile's holding. Recurring: a period is added once and a second
  add is 409 in both runtimes; deleting a rule the profile does not have is 404; local-first's
  upcoming list is the Worker's. Another profile's tag, category or account is a 400 at the field it
  names. New tags and recurring rules answer 201 in both runtimes. A delete of a row another tab
  already deleted says so and reloads. MCP `upsert_tag_rule` finds and creates tags by the tag
  rules. 12 contract pins settled (31 to 19).
- **Slice 6, sign-in and support** (#615). The sign-in screen and dialog, the sign-in code steps,
  the two-factor challenge and its enroll and disable steps, the new-password screen and the support
  form use the kit, with `shared/signInSchema.ts` for the address format, a new password's 8
  characters and a support message's length. A refused field answers 400 `{ error, fields }`, and a
  code that does not sign in answers 401 at `code`. A wrong address or password stays one message
  for the whole form. Every field has a label, and the sign-in fields keep the ids password managers
  use. `components/captchaGate.ts` is the one captcha gate: a send waits for its token and each
  token is used for one request. A sign-in code request sets a random 32-byte handle as the
  `fm_logincode` cookie and the row keeps its SHA-256 (`handle_hash`, migration 0032,
  `worker/src/login-codes.ts`). The reset page says a link is invalid only when the Worker says so,
  and a failed check offers Try again. A mail call gives up after 10 seconds
  (`worker/src/email.ts`).

### Dates and calendars

- **"Today" is the person's day** (#603). In cloud mode `apiFetch` sends `X-Time-Zone` with the
  browser's IANA zone, to the app's own API only and never over a caller's own header. The
  `readTimeZone` middleware in `worker/src/index.ts` accepts a name that matches the IANA pattern,
  is at most 64 characters and that `Intl` knows; offsets and anything else fall back to UTC, so API
  tokens, MCP and older builds answer as before. `shared/calendarDate.ts` keeps one formatter per
  zone, keyed in lower case and capped at 256. Routes call `localToday(c)`, `localMonth(c)` and
  `localNow(c)` from `worker/src/local-date.ts`; 46 call sites were swapped, and
  `worker/test/local-today.test.ts` (48 tests) runs each at an instant where the zone's date and
  UTC's differ. Mark-paid treats a payment dated on or after the start of the caller's period as
  settling it, in the list's `paid` flag, the pre-flight and the batch guard, so two clients on
  different calendars pay once (`bills-paid-across-zones.test.ts`). The net-worth timeline groups by
  the caller's day. Local-first and the app's forms use `localToday()`/`localMonth()` in
  `utils/period.ts`; `endOfNextMonth` keeps its day across an offset change, and the week labels and
  forecast months no longer depend on the zone. A guard test fails on a `toISOString()` cut to a
  date outside its list. Scheduled jobs, MCP, API tokens and timestamps stay on UTC. `todayUtc` is
  gone from `shared/loanSchedule.ts`.
- **Month steps past February** (#604), in both runtimes through `shared/calendarMonths.ts`. Twelve
  months of totals start on the 1st, so the first month counts whole and none is skipped from the
  29th to the 31st. The budget forecast counts this month's budgets. A monthly recurring rule on the
  31st falls on 28 February and returns to the 31st; the upcoming list takes populate's own steps
  and lists an overdue rule today, then on its dates. `/api/bills/upcoming` keeps a bill due today
  and its month step no longer overflows. MCP `create_transactions` refuses an account that is not
  there before writing anything. The bill and recurring payment guards each have a test that fails
  without them.

### Account email and sign-in

- **A changed email takes effect once the new address confirms it** (#608). A change is a `'change'`
  row in `email_verifications` (migration 0031); `users.email` and `email_verified` stay as they are
  until its link is opened, once, within 24 hours (`worker/src/email-change.ts`). Opening it moves
  the account, marks the address confirmed, and spends the account's other confirm and change links,
  unused reset links and sign-in codes, and the unsubscribe link in reminders sent to the old
  address. A waiting address is not held: anyone may sign up with it, and the link then says the
  address is taken and changes nothing. The current address gets a notice (`emailTemplates.ts`).
  Settings shows the waiting address with Send again and Cancel change. New routes
  `POST /api/auth/email-change/resend` and `DELETE /api/auth/email-change`. Limits: three links an
  hour per inbox, five an hour and ten a day per account, twenty an hour per network address.
  Account deletion deletes its email links.
- **Confirming an address clears what was set up before it, and email links finish after sign-in**
  (#610). Google sign-in, an emailed sign-in code and a reset link confirm the address; on an
  account whose address was never confirmed, each first runs `clearUnconfirmedAccess`
  (`worker/src/auth.ts`) in the same D1 batch: sessions, password, passkeys, two-factor, API tokens
  and unused links. The route reports what went (`cleared`), and
  `frontend/src/core/accessCleared.ts` shows it once after the reload. Session and credential writes
  carry `SAME_TOKEN_VERSION` (`boundTo`), so they land only while the account's `token_version` is
  the one its check read. Confirm and change links are spent only with their own account's session
  (`worker/src/email-link.ts`): opened elsewhere, the browser gets a signed, HttpOnly
  `fm_email_link` marker on `/api/auth` for 30 minutes, and the link finishes on a password sign-in
  to that account or through `POST /api/auth/email-link/finish` after any other sign-in. A browser
  that starts local-first opens the sign-in for these links, and the reset page works there. Google
  sign-in stores and matches addresses in lower case. The reset route checks the link's expiry. Only
  unexpired API tokens count toward the plan's limit. Account deletion deletes its sessions.
- **The notice after confirming an address names only what went.** `clearedWorthSaying`
  (`worker/src/auth.ts`) returns the kinds that went, under the names in `shared/accessCleared.ts`
  (`password`, `passkeys`, `two-factor`, `api-tokens`). Google sign-in puts them on its redirect as
  `?cleared=password,passkeys`; the emailed-code sign-in and the reset answer carry them as
  `cleared: ['password']`, and leave `cleared` out when nothing went. Sessions are never named, and
  a reset never names the password it set. `accessClearedNotice`
  (`frontend/src/core/accessCleared.ts`) writes one sentence that names the step (Google sign-in,
  an emailed code or a reset) and only those kinds, then one next step: sign out and choose Forgot
  password when the password went, set them up again in Settings otherwise, and after a reset, sign
  in first. Nothing named, no notice. A `?cleared=` value that names no known kind is stripped
  without one, and a kept notice the app does not recognise is removed. What is cleared, and the
  batch that clears it, are unchanged.
- **Sign-in history is kept 90 days, and goes with the account** (#613). Account deletion deletes
  its `auth_logs` rows in the same D1 batch: rows with its user id, and attempts at its address that
  carry none. The scheduled run deletes rows older than `AUTH_LOG_RETENTION_DAYS` (90,
  `worker/src/authlog.ts`), at most 1,000 rows per statement and 50 statements per run. Nothing in
  the app reads `auth_logs`.
- **A password account confirms its email before it uses the app** (#616). Create account ends on
  Check your inbox (`components/CheckInbox.tsx`), which names the address, sends the link again and
  says where to open it; the screen is the same for any address. A password sign-in works once the
  address is confirmed, or in the browser that opened the account's own confirm link; until then it
  answers as a wrong password does and the form offers Send the link again. A signed-in, unconfirmed
  account sees Confirm your email (`components/ConfirmEmailScreen.tsx`). `authenticateRequest` and
  the API token check answer 403 `EMAIL_UNCONFIRMED` everywhere but me, logout, the signed-in
  resend, the link's finish route, and the billing portal for a paying account
  (`requireAuthEvenUnconfirmed`). `POST /api/auth/verify-email/resend` sends the link while signed
  out, with limits and the captcha before any look-up; one budget of three confirm links an hour
  (`CONFIRM_LINKS_PER_HOUR`) covers every way of asking. Sign-up answers first, then writes the
  account, its profile and its first link in one batch, tried twice; signing up again for an address
  waiting for its link mails a fresh link. A sign-in code, a reset link and Google sign-in confirm
  the address; a passkey or two-factor does not. `/api/v1` capabilities, reminders and sheet syncs
  leave out an account waiting for its link. The welcome and confirm mails say the link starts the
  account and where to sign in after opening it. No migration.

### Errors

- **The Worker answers an unexpected error with a fixed sentence** (#601).
  `worker/src/error-response.ts` (`publicError`, `reportError`, `errorResponse`,
  `rejectMalformedJson`) is the one rule: `HttpError` and Hono's `HTTPException` keep their status
  and message (an `HTTPException` with its own response answers with it), and anything else answers
  500 with "Something went wrong on our side. Try again in a moment." The full error goes to the
  logs with method, path, `cf-ray` and user id, never the request body, and 5xx are still stored in
  `error_logs`. A body that is not JSON answers 400 "The request body isn't valid JSON."; the check
  wraps only `c.req.json`, so raw-body routes such as the Stripe webhook and receipt uploads are
  untouched. MCP `tools/call` and the Google Sheets import's 501 follow the same rule
  (`worker/src/mcp/rpc.ts`, `routes/imports.ts`). Renaming a tag or profile onto a name already
  taken answers 400 with the create route's words, and `validateBackup` (`worker/src/backup.ts`)
  refuses a backup that repeats a unique key with a 422 naming it, before anything is staged.
- Local-first answers an unexpected failure with the same sentence (`shared/genericError.ts`), never
  an exception's text (#612).

### Profiles and quick entry

- **Fixes from the 5.16 dev check** (#599). Local-first stores a new category as the Worker does
  (default colour, icon and type, `tax_deductible` false; `handlers/categories.ts`), and
  `normalize.ts` repairs rows already stored, so a category made on Budgets, Goals or Bills no
  longer fails every typed category read of its profile; `core/validation.ts` accepts a blank icon.
  `core/quickEntryLists.ts` is one list per entity for both quick entries (`GuidedOrbit.tsx`,
  `CommandBar.tsx`): the active profile's rows only (`rowsOfProfile`), a loading, ready or error
  state, read when a quick entry opens and when the seam's counters move, newest answer wins, and a
  save guard so another profile's category id never reaches `POST /api/transactions`. The
  Transactions form offers the rows of the profile it writes to (the active one for a new entry, the
  row's own for an edit), and so do bulk actions, Auto Categorize (failed picks stay staged with a
  "Couldn't categorize N of M" toast), the recurring section and the tag lists. A form left open
  across a profile switch closes and names the profile to switch back to. The account field says
  "Loading accounts…" and offers Try again on failure. Local-first lists recurring rules for the
  active profile only. The Worker's `GET /api/tags` lists each tag's `profile_id`. In cloud, a blank
  icon stores the default `tag` on create and edit, and an edit keeps every stored category field it
  does not send (parent, `tax_deductible`).

### Onboarding

- **The setup wizard's panel stays on a phone's screen** (#624). Two causes. The orbit field behind the
  panel (`.backdrop` in `frontend/src/components/onboarding/Onboarding.module.css`) is 160vmax
  square, 1350 px at 390x844, and as the overlay's absolutely positioned content it gave the overlay
  an 870 by 1097 px scroll area. `overflow: hidden` stops a finger, not `scrollIntoView` or focus: a
  browser bringing Continue into view centred moved the overlay 115 px sideways and 253 px down, and
  the panel with it, in both themes, and the panel's own focus at open scrolled it 9 px down. The
  field is `position: fixed` now, so the viewport clips it. And the panel, a grid item of the
  overlay, took its content's width as its minimum: on the import step it was 382 px wide on a
  375 px screen before a file was chosen, 583 px with the mapping table and 1141 px with the
  preview, its footer buttons past the screen's edge. `.panel` has `min-width: 0` now, and each
  table scrolls sideways inside its own wrapper. `tests/onboarding.spec.ts` ("onboarding wizard at
  phone width") walks every step and import sub-step at 390x844 and 375x667, light and dark: the
  overlay never scrolls, the panel and its footer buttons stay on screen and still when Continue is
  scrolled into view, and no box but a table's wrapper is wider inside than out.
- **Onboarding is decided per account.** The completed-or-skipped flag in localStorage is kept
  under the account it belongs to, `finance_onboarding:account-<id>`, or `finance_onboarding:local`
  in local-first (`frontend/src/core/onboardingStore.ts`: `setOnboardingOwner`,
  `onboardingOwnerFor`; the key format is `core/onboardingFlag.ts`). The app sets the owner at
  start, after an in-app sign-in and at sign-out, from the id `GET /api/auth/me` answers
  (`SignedInAccount.id`); with no owner, nothing is offered. The browser-wide `finance_onboarding`
  flag moves to the local account only, unless it has a flag of its own, and is then removed; a
  server account never takes it, and its profile's settings (`onboarding`) and the pristine-profile
  check decide, so an account with data is still never offered the wizard. Specs and the marketing
  shots mark the wizard decided per owner with `onboardingDecided` (`tests/onboarding-decided.ts`).
  No migration.

### Achievements

- **Achievements count money in the base currency** (#622). `sumTypes` in
  `frontend/src/core/achievements/evaluate.ts` added `Math.abs(t.amount)`, the figure in the
  transaction's own currency, so a month with an entry in another currency was summed in two
  currencies. Every sum of money in achievements now goes through `baseAmount`, which is
  `Math.abs(normalizedTransactionAmount(t))` (`amount_local`, else `amount`), as the Worker's
  `COALESCE(amount_local, amount)` and the local-first handlers count it: `sumTypes` (saving
  months, budgets held, the average monthly spend behind rainy-day, the year in review's totals,
  and the in-the-red and budget-drift advice), the year in review's biggest category and the
  biggest unbudgeted category in advice.
  `EvaluateInput.transactions` takes an optional `amount_local`; the store already passes whole
  rows. `txBaseValue` (`core/currency.ts`) was not used: it also estimates a foreign row without
  `amount_local` from the browser's base currency, which would make the evaluator read
  localStorage. The Transactions totals and local-first's PDF reports (`clientPdfReports.ts`) do use
  that estimate; Budgets and Analytics do not, in either runtime (the Worker's `COALESCE`, the
  local-first handlers' `getAmount`, which is `normalizedTransactionAmount`). `baseAmount` counts as
  they do, so badges and advice see a month as Budgets and Analytics show it. Earned badges stay
  earned (`diffUnlocks` only adds). For a profile with converted
  entries, saver-x3, saver-x6, perfect-year, held-the-line, under-budget-six, clean-sweep and
  rainy-day can now be earned where they were not, or not be earned where they would have been;
  no other badge sums transactions. Tests: `achievements/__tests__/baseCurrency.test.ts`.
- **Advice judges a category against this month's budget only.** Budgets are one row per month
  (Set Budget, Allocate and Copy last month write `start_date` = the month's first day and no
  `end_date`, in both runtimes), but `budgetDrift` in `frontend/src/core/achievements/advice.ts`
  kept every monthly row with `end_date === null`, so a category with five months of budgets raised
  five "is over budget" cards, one per row and all with the same id (dev showed "918.81 of 94.90",
  "of 156", "of 156", "of 220", "of 310"). It now reads `budgetsForMonth`: the rows whose
  `start_date` falls in the current month, one per category, the last saved when there are two (later
  `created_at`, then higher `id`, since D1 stores `created_at` to the second; `EvaluateInput.budgets`
  takes an optional `id`). That is how `GET /api/budgets/summary`, `/api/budgets/alerts` and the
  local-first `budgetsSummary` / `budgetsAlerts` already read them (D13). The "has no budget" card
  reads the same month's budgets, so a category whose budget lapsed is named again. `buildAdvice`
  also collapses cards with the same id into the first one (the id names the category, goal or
  month, so two categories that share a name stay two cards), ranks a finished month's card (in the
  red) after this month's within a tone, and formats money through an optional `money` formatter;
  Progress passes `formatCurrency`, so figures read in the base currency. In-the-red already named
  only the last finished month. The list moved to `features/ProgressAdvice.tsx`: the first three
  cards, then a "Show N more" / "Show fewer" button in the same container (`aria-expanded`,
  `aria-controls` on the list), which folds again once nothing is hidden. A dismissal lets the next
  card move up and moves focus to the card now in its place, else the toggle, else the card before,
  else the "Nothing needs your attention" note (`tabindex="-1"`). Tests: `achievements/__tests__/advice.test.ts`,
  `features/__tests__/progressAdvice.test.tsx`, `features/__tests__/progressPage.test.tsx`. Three
  fixtures dated their budget in January and expected it to apply in September; they now date it in
  the month they test.

### CRUD contract suite

- **One CRUD suite for cloud and local-first** (#606). `shared/contract/scenarios/` holds 120
  scenarios in 24 entity files, run by `worker/test/contract.test.ts` through `SELF.fetch` on D1 and
  by `frontend/src/core/storage/__tests__/contract.test.ts` through `routeApiRequest` on fake
  IndexedDB: create from the body the form sends, read back to the cent, edit, delete, and check
  another profile can neither read nor change it. `shared/contract/routes.ts` lists 171 routes
  served by both runtimes, 69 by the Worker only and 25 by local-first only, each one-runtime route
  with its reason. Guards fail on a served route on no list, a listed route not served, a shared
  route without a passing scenario, and (from #612) a route registered twice. Where the runtimes
  differ, the check says `// DIFFERENCE <id>` and `shared/contract/differences.ts` describes it (52
  when the suite merged); a shared wrong answer is marked `KNOWN BUG`.
- 35 bugs fixed, each in its own commit with a failing test. Copy last month
  (`features/copyLastMonth.ts`, both runtimes) fills only categories with no budget yet, copies
  amount, period and the rollover switch but not a hand-set rollover amount, and answers
  `{ ok, count, already_budgeted }` for a toast that says both. Worker: an account's reconciliation
  summary counts only that account; reconciling a date range works; a partial budget edit keeps
  rollover; adherence and the forecast history count each budget once; a month summary counts that
  month only; counterparties with and without a trailing space stay apart; a deleted loan's rate
  periods and extra payments are deleted with it; a loan saved without rate periods no longer gets a
  copy of its rate as one; the emergency fund answer carries `monthsWithData`; the monthly PDF
  answers 400 for an unreadable month; the import preview lists the accounts it would create.
  Local-first: the transaction list honours the app's filter names and orders a day's rows last
  entered first; a bill keeps its account, so paying it moves the balance; bills and recurring rules
  carry their category's name and colour; extra payments and rate periods have ids; holdings are
  profile-scoped; an imported account keeps its case; a deleted profile's retirement plan goes with
  it and a restore keeps it; a restore removes the replaced profiles' import sources; PDF reports
  answer the PDF's bytes. Both: the sankey uses the month's own budget; loans list newest first.
  Local-first's `PUT /loans/:id/rate` and `api.updateLoanRate` are gone.

### Found along the way

- **The wizard's hints at full strength** (#625). `.fieldHint` in
  `frontend/src/components/onboarding/Onboarding.module.css` drew `--text-secondary` at
  `opacity: 0.85`: 3.94:1 against the panel in light and 5.92:1 in dark, under the 4.5:1 that text
  needs. Without the opacity they are 5.48:1 and 7.69:1. Only the wizard uses the class; the other
  `fieldHint` classes belong to other modules. `tests/onboarding.spec.ts` ("the wizard's hints read
  at 4.5:1 or better against the panel"), light and dark: every hint on the space and account
  steps, from computed colours, the hint at its opacity over the glass panel and the panel over each
  stop of the overlay's gradient.
- **Analytics weeks, heatmap days, whole PDF reports, net worth by day** (#612).
  `shared/calendarWeeks.ts` puts every day of a month in one of its weeks, a week's trends cover the
  seven days its label names, and a week or month the calendar does not have answers no days, in
  both runtimes. Local-first's heatmap drill-down lists the day's transactions. A cloud PDF report
  reads every transaction of its range, not the newest 1,000. `shared/netWorthTimeline.ts` takes
  each account's latest balance on or before the day, in both runtimes. Quick entry, Goals, Bills,
  Budgets and Categories say why an action failed; deleting a goal or category another tab already
  deleted says so, and the Worker names a missing goal or bill. Twelve months back from 29 February
  reach 28 February. 13 Worker routes and 12 local-first routes that nothing called are removed,
  with a second registration of `POST /api/calculator/compound-interest`. Achievements leave out a
  loan deleted while they count. The `formButtonType` guard reads the whole tag.
- **Account types: one list, checked by every writer, and a reader that keeps the rest** (#621).
  `ACCOUNT_TYPES` in `shared/accountSchema.ts` is the list. MCP `create_account` stored any string
  (`z.string().max(50)`, described as "e.g. giro, savings, credit, cash"); its `type` is now
  `z.enum(ACCOUNT_TYPES)`, and the tool and field descriptions are built from the list and
  `ACCOUNT_TYPE_WORDS`. `POST /api/import/execute` in both runtimes reads each `accountTypes` value
  with `readAccountType` (the Accounts form's reading: blank is giro, `checking`, `investment` and
  `retirement` are their v4 replacements, case and spaces ignored) and answers 422 before any write
  for a type the app does not have: `validation_errors` holds `accountTypes.<name>` with
  `ACCOUNT_MESSAGES.type`, and `error` is `importedAccountTypeError(name)`, the same words in both.
  A dry run refuses it too. The Worker stored the value raw and local-first cast it. Where no client
  chose a type (the sheet sync, email-in, `/api/v1/import`, MCP `create_transactions`), an account
  is still giro, and local-first's IB detection still gives `ib`. The accounts routes and handlers
  already ran `checkAccountCreate` and `checkAccountEdit`; restore copies rows as stored. On the
  client, `AccountSchema.type` was `z.enum`, so one account of another type failed
  `api.getAccounts()` (Transactions, quick entry, Tags) for every account; it is now
  `z.string().transform(storedAccountType)`, which keeps an unknown type and reads a v4 name as its
  replacement, as local-first's `normalizeAccount` now does through the same function.
  `Account.type` is `AccountType | (string & {})`. Every display reads the type through
  `knownAccountType` (`core/accountTypes.ts`): the badge's word (`accountTypeBadge`), its colour
  (`accountTypeTone`), the card's icon (`accountTypeIcon`), the Transactions account select and the
  constellation's label and colour. A v4 name shows as its replacement everywhere, which matters
  in cloud mode, where the Accounts page gets the stored type raw: a `retirement` account had the
  "ib" word but the plain colour and icon, and "Account" in the constellation. A type the app does
  not have is a plain account everywhere: "account" on the badge and in the select, "Account" in
  the constellation, the plain colour and icon. The edit dialog opens a v4 name as its replacement
  (`storedAccountType` in `accountForm.open`, which `checkAccountEdit` reads as the same type) and
  shows an unknown type as a disabled, selected "Other account" option instead of a blank select.
  An untouched save sends the type back unchanged and writes nothing, so this is what keeps a
  rollback safe once a build writes a new type. Tests: two contract scenarios (`imports.ts`, both
  runtimes), `mcp-tools-write.test.ts`, `api.getAccounts.test.ts`, the Accounts page in
  `accountForm.test.tsx` (local-first) and `accountsPageTypes.test.tsx` (cloud),
  `accountTypes.test.ts`, `accountConstellation.test.tsx` and
  `transactionsAccountTypeWord.test.tsx`.

### Tests and tooling

- **The confirm-email tests get the time their waits allow** (#628). Each test in
  `frontend/src/__tests__/confirmEmailGate.test.tsx` waits on the real App, up to 10 s a wait, but
  ran under vitest's default limit of 5 s, so on a loaded runner a test could end while its wait
  still had time left: "reads the signed-in account's from start, and nobody's after signing out"
  timed out that way in CI and in local full runs, and passed alone. The file's tests now have
  30 s, enough for three of its waits.
- **The release suite** (#593). `frontend/tests/release/` runs the 5.16 dev test scope in both
  storage modes as its own Playwright project, present only with `E2E_RELEASE=1`
  (`pnpm run test:e2e:release`): cloud cases in profiles of their own, local-first cases through
  Continue with no account. Sections 1 to 6, 8 and 10 to 15, including the two-tab upgrade rehearsal
  (`s15-two-tab-upgrade.spec.ts`), which routes each tab to its own build. Known app bugs are pinned
  at their check with `test.fail`, listed in the suite's README. #600 adds `s16-loans.spec.ts`.
- **Stopping the Worker webServer stops wrangler too** (#588). `frontend/playwright.config.ts` sets
  `gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 }` on the Worker entry, so
  `serve-worker.mjs`'s supervisor kills wrangler's detached group before it exits, instead of
  leaving wrangler, workerd and esbuild on :8787 for the next local run's `reuseExistingServer` to
  adopt. `e2eWorkerTeardown.test.ts` runs the real supervisor against a stand-in wrangler and fails
  without the line.
- **The first-three-markers test forges three distinct markers** (#623). In
  `worker/test/email-link-finish.test.ts`, "looks at the first three markers a request carries, and
  no further" made its forged markers by setting the signature's first character to `A` or `B`.
  When the genuine signature already started with that letter, a "forged" marker was the genuine
  one, the request confirmed, and the test failed about 1 run in 32. Each forged marker now takes
  a first character from `ABCD` other than the signature's own, so all three differ from the genuine
  marker and from each other, as in the test above it.

### Dependencies

- Override floors for the Dependabot alerts opened on 28 October: seroval and seroval-plugins
  1.6.11 (under solid-js, which allows ~1.6.8), serialize-javascript 7.1.3 (under workbox-build's
  terser plugin, build time only), and the worker's undici override raised from 7.29.1 to 7.30.1
  (miniflare, local development and tests only). deepmerge has a low alert with no fixed release.
- Every open Dependabot alert, and the patch bumps Dependabot proposed in #633, #634, #636, #637 and
  #638, with both lockfiles regenerated under pnpm 10 so the overrides blocks stay. Root: Vite 8.3.5,
  Vitest 5.0.5, ESLint 10.13.0, Prettier 3.9.10, typescript-eslint 8.72.0, Playwright 1.64.1, idb
  8.0.4, solid-js 1.9.17, zod 4.6.7. Worker: Vitest 4.1.12 (with `@vitest/mocker` 4.1.12 and Vite
  8.3.5 under it), hono 4.13.14, zod 4.6.7, `@cloudflare/vitest-pool-workers` 0.23.0. The root
  overrides now floor dompurify at 3.4.17 (under jspdf) and fast-uri at 3.1.9.
- The worker-deps group (#591): `@simplewebauthn/server` 14.0.3, hono 4.13.12 and
  `@cloudflare/workers-types` 5.20261002.1, with the worker lockfile regenerated under pnpm 10, and
  undici overridden to exactly 7.29.1 in `worker/` for six advisories (both miniflare releases pin
  7.29.0).
- The dev-tooling group at #597's versions (#598), including ESLint 10.12.0, Prettier 3.9.9, Vitest
  5.0.3 and Vite 8.3.2; dompurify 3.4.16 and postcss-selector-parser 7.1.6; a fast-uri 3.1.8
  override in the root workspace; solid-js 1.9.16 (seroval 1.6.8); brace-expansion and source-map-js
  lockfile refreshes; the worker's sharp override raised to 0.35.5.
- postal-mime 4.1.4 in `worker/` (from 3.0.0, superseding Dependabot's #627), which clears the open
  audit finding for postal-mime. Email-in needed no code change; a new test sends a raw message with
  a CSV attachment through `handleIngestEmail` and checks its rows reach the importer.

## [5.16.1] — 2026-09-27

- **Money is formatted in the base currency** everywhere it was hard-coded. `D3HeatmapChart`'s
  tooltip and `RentBuyCalculator` used euros, `RecurringSection` dollars, and
  `SubscriptionCatalogModal` euros plus a literal euro prefix on its price field. They use the
  shared `formatCurrency`, or `getLocalCurrency()` where they format themselves; a recurring rule
  and a catalog price have no currency of their own, so theirs is the base one.
  `AutoCategorizeModal` fell back to euros for a row without a currency. The calculator still
  honours a `currency` prop. New `currencySymbol(code, locale?)` in `core/currencies.ts` gives
  the catalog its prefix: the symbol where the locale has one, the code (`CHF`) where it does not.
  The audit found no other literal-currency `Intl.NumberFormat`; the budget allocation alerts'
  `Over budget by $…` strings (Worker and local) are API text no page renders, left as they are.
- **Local-first mark-paid records the payment** (`handlers/bills.ts`), as the Worker's batch does:
  an expense transaction for the bill's amount in the base currency (EUR when none was ever set,
  as on the Worker; `amount_local = amount`), on
  its account and category, dated today; the account debited; the bill stamped paid; 409 when it
  is already paid for its period; `{ ok, transactionId }` back. It used to stamp the bill only.
  New `IndexedDBAdapter.payBill` runs the check and every write in one IndexedDB transaction, so
  a second tap or tab runs after the first and gets the 409 with nothing written. Local
  `billsCreate` still takes no `account_id` (no form sends one); a bill restored from a cloud
  backup can carry one.
- **Profile-selection edge paths.** `loadProfiles` keeps the list and the selection when the read
  fails; it used to empty the list, which read "Not Logged In", and the repair then dropped every
  selected id. After a sidebar create whose list read failed, App adds the created row
  (`ProfileModal.onSuccess` now passes the profile, not its id). Sign-out clears the list itself.
  The setup wizard's first-profile create goes through `applyProfileSelection` (new
  `selectProfiles` prop) instead of writing the storage keys. App's sidebar selection follows the
  stored one on a `profileVersion` bump while the dropdown is closed, so a household edited in
  Settings is no longer written back over by the next dropdown close.
- **Tags are per profile in local-first lists too.** Local `GET /api/tags` returned every
  household profile's tags while the Worker returns the active profile's; tags are per profile in
  every other route. The filter bar and the bulk-tag modal (which 404ed on another profile's tag)
  now get the active profile's list in both modes, and use the form's `ownTags` for the window
  after a profile switch. The filter bar keeps no household tags: cloud mode never offered them
  (the Worker's list is the active profile's), tags are per profile and the filter matches rows by
  tag id, so a household list would offer one entry per profile for a shared name, and the Tags
  page links only the active profile's. The bulk-tag create picks an existing tag of
  the same name in any case, and local `tagsCreate` refuses an exact duplicate in a profile with
  the Worker's 400, mirroring `UNIQUE(name, profile_id)`.
- **Household rows are enriched from their own profile** (local `transactionsList`). It read rows
  from every selected profile but looked categories, receipts and tags up in the active profile's
  alone, so the other profiles' rows showed a dash for the category and no receipt or tags. It
  reads them from every selected profile now and, like the Worker's joins
  (`c.profile_id = t.profile_id`), takes a category or a receipt only from the row's own profile;
  tags come from every selected profile's rows, as the Worker attaches them.
- **IndexedDB connection handlers** in `getDB` (`core/storage/idb.ts`, notices in
  `core/storage/connectionNotices.ts`). `blocking`: close the connection so another tab's upgrade
  or a delete can run, ask for a reload through `reloadToLatest` on the deploy notice's channel
  (`UPDATE_TOAST_CHANNEL`, now exported from `core/toastStore.ts`), and leave later calls waiting
  rather than failing into empty lists. `blocked`: a warning to close the other tabs until the
  upgrade runs; builds up to 5.16.0 have no `blocking` handler, so this is what a tab upgrading
  past an old one shows. `terminated`: drop the dead connection so the next call reopens. The v12
  schema the upgrade tests build is a shared helper now, `__tests__/v12Schema.ts`.
- **The waiting notice is drawn while the app loads.** `blocked` raised its toast as intended, but
  `<ToastContainer />` lived inside App's `<Show when={!_isLoading()}>`, and the blocked upgrade
  is what keeps App loading: the tab showed the boot screen and nothing else. The container now
  renders beside App in the new `Root.tsx`, which `index.tsx` mounts; App has none of its own.
  `toastsOutsideBootGate.test.tsx` pins both halves, and the release suite's two-tab case
  (`frontend/tests/release/s15-two-tab-upgrade.spec.ts`) passes on a production build.
- **An import preview no longer counts as a write for badges.** `announceDataChanged` skipped GET,
  HEAD, OPTIONS and settings writes but not the lookups sent as POST, so each preview's dry run set
  off a full badge evaluation (eight reads) after a request that wrote nothing. The list of those
  lookups moved from `dataVersions.ts` into the leaf module `core/readsSentAsPost.ts`, which both
  listeners now consult.
- **A test that failed under load.** `goalsUndated.test.tsx` loads the local-first router in its
  `beforeAll`. Its first two tests paid for `apiFetch`'s import of the router inside a one-second
  `waitFor`, and failed every full run on a loaded machine, on the 5.16.0 base as well.

## [5.16.0] — 2026-09-27

### Data refresh: one invalidation seam

- **Pages follow writes made anywhere** (#570, #572, #578). Since keep-alive page mounting (#317)
  every visited page stays mounted with the copy of the data it fetched first, so a category
  created on Categories never reached the add-transaction form until a browser reload. The app
  had been patching this one consumer at a time. `frontend/src/core/dataVersions.ts` now holds
  one counter per entity, and `core/apiFetch.ts` bumps the counters a successful non-GET names,
  in both storage modes. A page follows an entity by adding `entityVersion('<tag>')` to what it
  already tracks (`refetchOnActive(...)`, or a `gatedSource(...)` resource), and its manual
  reload after its own write is deleted. #570 converted Transactions; #572 Goals, Bills, Budgets
  and Tags (and `Goals.loadGoals` no longer refetches every category per load just to build a
  name map that froze renames); #578 every remaining page.
- `ALSO_INVALIDATES` is followed transitively (#578): an entry that writes transactions says
  `transactions` and inherits the rest. Three holes closed on the way: the import entry was keyed
  `imports` while the routes are `/api/import/*`, so a finished import refreshed nothing; a paid
  bill or a populated recurring row never reached budgets, reports or accounts; and lookups sent
  as POST (portfolio prices, loan amortization, tag-rule preview, import previews) counted as
  writes. They are listed in `READS_SENT_AS_POST` now.
- **`asOneWrite(work)`** (#579): a multi-request action is one write. Applying fifty
  auto-categorize picks, tagging a selection with two tags, or a save followed by a receipt
  upload held the counters while it ran and delivers them once, so a list refetches once per
  click instead of once per request. The Transactions list follows the seam; its form's tags are
  the transaction's own, not the list filter's (a tag created in the form used to set the list
  filter and was never attached), and it offers and matches only the active profile's tags.
- **Resume revalidation** (#573, audit F-03). `core/dataRevalidation.ts`: after 60 s or more in
  the background, or on any reconnect, every tracked counter is bumped, so the visible page
  refetches and hidden pages refetch when next shown. There was no data revalidation of any kind
  before; the one `visibilitychange` listener checked for a new build. This is the prerequisite
  for the native shell, where resume is constant.
- **Selects keep their choice through a refetch** (#576). `<select value={model()}>` is applied
  only when the model changes; a refetch rebuilt every `<option>` and removing the selected one
  reset the select to its first entry while the model kept the old id. 19 selects across 13 files
  now set `selected={...}` per option, and a source guard fails on a new select in the old shape.
- `App.tsx`'s async `onMount` registered five `onCleanup`s after an `await` (#571), which Solid
  drops silently: the keydown handlers for the command bar, the shortcuts guide and period
  stepping, and the disposers of `initPeriodSync()` and `initVersionWatch()`. They are collected
  in a `lateTeardowns` array registered before the first await; a source-scan test guards the
  shape.

### Profiles

- **The active profile is always in the household** (#575). `currentProfileId` (X-Profile-Id)
  decides where a write lands and `selectedProfileIds` (X-Profile-Ids) what a household read
  returns; Settings let you untick the active profile, after which every new row was filed where
  no read looked. `householdProfileIds()` in `core/apiProfileScope.ts` enforces the invariant at
  read time for both storage modes, and the Settings toggle keeps the stored value honest.
- The household list disables the active profile's box with the reason as a tooltip, and marks it
  with an "Active" badge (#577). Picking a profile, closing the sidebar dropdown and clicking
  outside it share one function, `applyProfileSelection`; the click-outside path had moved where
  writes land without moving the profile the sidebar showed. A source guard fails if `App.tsx`
  writes `currentProfileId` without `setCurrentProfile`.
- A profile created from the sidebar becomes the selection (#584). In local-first mode the
  adapter pointed `currentProfileId` at it but the selection and `profileVersion` stayed put; in
  cloud mode nothing moved at all. `ProfileModal` hands App the created id, and App reloads the
  list and routes it through `applyProfileSelection`.
- The Import page's bank-rules editor follows a profile switch (#582). The flow copied a
  profile's rules into drafts once, in the page's `onMount` or the wizard's first import step, so
  after a switch it showed the previous profile's rules and Save wrote them under the new
  profile's key. `reloadBankRulesIfProfileChanged()` reloads them when the profile moved, and
  keeps unsaved edits when it did not.

### Achievements

- **Badges are earned and kept per profile** (#580). The evaluator read with the household scope
  and saved what it found to the active profile, so ticking another profile into the household
  handed its badges over, permanently. It now keeps only the active profile's rows (after the
  fetch, since local-first handlers read the household from storage whatever scope a request
  asks for), and a profile switch during an evaluation cannot file one profile's badges under
  another.
- **Badges fire on the write that earns them** (#574). The `tc:data-changed` event achievements
  listens to was dispatched from the typed client's `request()`, which the raw helpers
  (`apiGet`/`apiPost`/`apiPut`/`apiDelete`) never pass through. Goals, Bills and Budgets write
  only through those, so first-budget, goal-in-sight, goal-reached and under-budget-six unlocked
  on some unrelated later write. The dispatch moved to `apiFetch`.

### Local-first storage

- **Complete rows** (#581). IndexedDB has no columns, so a key no writer set is absent, and zod
  rejects an absent key even where it accepts null: a plain load of the demo logged "Validation
  failed" for `/budgets`, `/bills`, `/loans` and `/savings-goals`. The achievements run reads all
  four in one `Promise.all` and swallowed the rejection, so badges never ran in local-first mode.
  The seed and the local writers now write every key the Worker's rows carry, and rows stored by
  earlier builds get them at the response boundary (`handlers/normalize.ts`).
- **IndexedDB v13: retirement goals in their own `retirement_goals` store** (#581). They were
  filed among the savings goals, and a restored server backup parked its retirement goals in a
  settings row no page read. The upgrade copies both kinds into the new store before removing
  them from the old places. It is one-way: a build from before 5.16.0 cannot open a v13
  database, so the frontend must not be rolled back past this release.
- **Undated goals stay undated** (#583). The Goals page filled a missing target date with today's,
  so an undated goal read "Due today", and saving any edit gave it that date. The date is
  optional in the form and can be cleared.

### Tooling and dependencies

- The pre-commit hook runs ESLint from inside `frontend/` on the staged frontend paths only
  (#561). One `worker/`, `shared/`, `packages/` or `scripts/` path in a batch made ESLint 10 abort
  the whole run for want of a config, and `|| true` printed ok. The dead root `.eslintrc.json`,
  which nothing loads, is gone (#562).
- sharp 0.35.2 to 0.35.4 (a scoped override: two miniflare builds pin it exactly) and postcss to
  a patched release in `worker/pnpm-lock.yaml`, clearing Dependabot alerts #3 (high, libheif) and
  #1 (medium); both dev-only and transitive (#560). zod 4.6.5 (#566); the worker-deps group,
  including `@simplewebauthn/server` 14.0.2 and hono 4.13.8 (#567); the dev-tooling group,
  including ESLint 10.10, Prettier 3.9.8, Vitest 5.0.1 and Playwright 1.63 (#568).

### Documentation

- **End-to-end encryption is no longer described as planned anywhere** (#585). It will not be
  built for now: the security model is the platform's encryption at rest (Cloudflare D1 and R2,
  AES-256) plus TLS in transit, and in local-first mode the data stays in the browser.
  `SECURITY.md` said zero-knowledge encryption of synced data was "on the roadmap"; it now states
  only what exists, checked against Cloudflare's D1 and R2 data-security pages.
  `frontend/public/llms.txt` and the 5.15.1 `llms.txt` bullet in `CHANGELOG.md` no longer list it
  as decided but not built. The tier note is gone from the `worker/src/plans.ts` comment and from
  `docs/plans/billing-tiers.md`, whose "Encryption (when it lands)" line now describes the
  encryption that already applies.
- `docs/e2ee-research.md` stays as research, under a status line saying it is not planned; the
  encryption part of `docs/plans/bank-connectivity-and-encryption.md` carries the same line and
  its open E2EE decision is closed. `docs/readiness-audit-agent-prompt.md` marks Phase 5 as not to
  be run, and `docs/plans/import-automation.md` no longer speaks of "the E2EE envelope" as a thing
  that exists. Token-at-rest encryption for server-held sync tokens is server-side and unaffected.

## [5.15.1] — 2026-09-09

- **The legacy Express backend's paperwork is gone too.** The server itself went in `e5931959`;
  what stayed was a layer of documentation for it that nobody could follow, because the files it
  told you to build no longer exist. Deleted: `docs/self-hosting.md` and `docs/docker.md` (19 KB
  of `docker compose` instructions against a `Dockerfile` and `docker-compose.yml` that were
  removed with the server), and the root `.env.example`, whose every variable — `APP_PORT=3847`,
  `PORT`, `SESSION_SECRET`, `DATABASE_PATH=db/finance.db`, `SMTP_*`, `DEFAULT_USERNAME` — belonged
  to that server and is read by nothing in the tree (the Worker takes `wrangler.toml` vars plus
  `.dev.vars`; the frontend takes `VITE_*` from `frontend/.env*`). Both guides are still readable
  at tag `v5.9.3` for anyone running an image built from that server.
- Also corrected the references that pointed at them: `README.md`, `docs/README.md`, `AGENTS.md`,
  `SECURITY.md` (which still described the Worker's security features as a contrast against a
  "deprecated" Express server), and `ROADMAP.md`, which carried an open checkbox for bringing
  `backend/routes/importRoutes.js` to import parity — unreachable work on a deleted file. The
  `frontend/vite.config.ts` proxy comment still told you to set `API_PROXY_TARGET` to
  "the legacy Node/SQLite backend (http://127.0.0.1:3847)" and claimed the Playwright suite pinned
  it there; both Playwright configs have pinned it at the Worker since the retirement.
- `docs/specs/backend/` and `test/e2e/specs/` stay. They are the API contract, written against the
  Express routes but describing behaviour the Worker carried over, and `AGENTS.md` says so. The
  `// Port of backend/routes/*.js` headers in `worker/src/routes/` stay for the same reason: they
  are provenance for why a handler is shaped the way it is, not a pointer at a live runtime.

- **`frontend/public/llms.txt`** (#556). The app host answered 404 for it while every sibling
  property in the group had one. Served as a static asset alongside `robots.txt` and
  `sitemap.xml`; content mirrors `README.md` and about.tokencircles.com, so it introduces no
  claim that is not already published. Half of it is a "what this does not do" section — the
  four things most often assumed about a finance app — because the host previously gave a
  fetcher nothing to check an assumption against.

## [5.15.0] — 2026-09-09

### Added

- **`?plan=<tier>` as an entry point from the marketing site** (new `core/planIntent.ts`,
  `index.tsx`, `App.tsx`, `BillingPlans.tsx`, `styles/index.css`). about.tokencircles.com prices
  four tiers; until now every one of its buttons could only land on the app's root, because
  nothing deeper worked:
  - Production ships `VITE_DEFAULT_STORAGE=dexie`, so a first-time visitor opens in serverless
    (local) mode — and `isTabVisible('billing', 'serverless')` is false. A link straight to
    Settings would have shown them a page with **no Billing tab at all**.
  - Sign-in reloads the page — every path through LoginScreen ends in
    `window.location.reload()` — and a query parameter cannot survive that, so the intent is
    parked in localStorage and consumed on the far side.

  `applyPlanIntentFromUrl()` runs before render, next to `applyDemoModeFromUrl()` and for the
  same reason — `<App/>` reads the storage mode once, on the way in. It is the mirror image of
  `?demo=`: that one switches _to_ client-only mode, this one switches _away_ from it. The
  switch is unconditional, exactly as the app's own "Sign in" button already is (`App.tsx`
  `handleLogin`): asking for a paid tier is asking for an account.

  It deliberately does **not** reload, and `handleLogin` is why that needed checking rather than
  copying: it reloads for this same switch, but only because it runs after the app is already
  up. Every reader of the mode reads it lazily — `apiFetch` per call, the storage adapter on
  first use, nothing captured at import — so setting it before render is the whole job, and a
  reload would have cost a second page load on every click arriving from the marketing site.

  After `checkLogin()` returns true the intent fires — Settings, Billing tab, hash updated — and
  `BillingPlans` scrolls the requested card into view and rings it for a couple of seconds
  (`data-plan-wanted`). The parameter is stripped from the address bar with `replaceState` so a
  refresh cannot re-fire it, and `free` is rejected on purpose: it needs no billing page, it is
  what an account already is. Eleven tests, including that a bad tier never switches anyone out
  of local mode.

- **A light-theme set of plan card art** (`public/plans/card-light-*.webp`, `styles/index.css`).
  The generated art shipped dark-only and said so in a comment: 8-16% mean luminance, so under a
  light card it would have put dark text on a dark field. A light user saw four flat cards.

  The light set is the dark set's own ring geometry re-painted, not a second generation run —
  which is the point: a tier's card is recognisably itself in both themes, and adding a tier
  means one image, not two art directions. Derived and measured, never eyeballed:

  ```sh
  magick card-<tier>.webp -colorspace gray -level 6%,55% -evaluate multiply 0.50 mask.png
  magick -size 560x831 xc:'#eef3ff' \( -size 560x831 xc:'#3b6fe0' \) mask.png -composite \
    -quality 88 card-light-<tier>.webp
  ```

  The **black point** is what stops the source's navy ground arriving as a grey wash; the
  **multiply** is what keeps the rings a tint rather than a block of azure. Both were picked by
  sweeping and measuring, not by looking: `-auto-level` was the obvious first choice and is
  wrong — it normalises each image independently, so the faint Free card came out with _more_
  ink than Basic, inverting the tier gradient. Result is 90-94% mean luminance across the four,
  the clean mirror of the dark set's 8-16%, with ink coverage still ascending by tier.

  The shared rule moved from `:root[data-theme='dark'] [data-plan-card]` to a bare
  `[data-plan-card]` with `var(--plan-card-art, none)`; each theme block now sets only the four
  urls. Verified in a real browser against the built CSS — the same check that caught the
  `background` shorthand bug when this art first shipped — that dark resolves to `card-*.webp`
  and light to `card-light-*.webp` for all four tiers.

## [5.14.0] — 2026-09-08

### Fixed

- **Four colours were built by pasting a `#` in front of a value that already had one.** Category
  and tag colours carry the hash at every write — the columns default to `'#6b7280'`
  (`worker/migrations/0001_init.sql`), the seeded categories are `'#22C55E'`/`'#F97316'` and the
  rest (`worker/src/profileData.ts`), the offline handler writes `'#6e9bff'`, and the pickers are
  either `<input type="color">` (Bills, Goals) or swatch buttons over `CATEGORY_PALETTE`
  (Categories, Tags) — neither can emit anything else. Nothing strips it, and the places that
  render these correctly (`Tags.tsx`, `BulkActionBar.tsx`) pass the stored value straight through.
  So ``style={{ background: `#${tag.color}` }}`` built `##6e9bff`; the CSS parser rejects the
  declaration and drops it silently, with no console warning and a diff that reads like every
  correct line beside it. The worst of the four was the tag chip on a transaction row
  (`TransactionTable.tsx`): `.tag` sets `color: #fff` and no background of its own, so a tagged
  transaction rendered white text on the table's own background. The other three —
  `FilterBar.tsx`'s category and tag swatches and `BudgetAlertsCard.tsx`'s alert dot — are 10x10
  circles with no colour of their own, so they were simply not there whenever the row had a colour
  to show; the budget dot painted only in the one case the value was null, where the bare fallback
  (`'ef4444'`) happened to make the template's `#` correct. Both fallbacks now carry their own hash, and the two tag sites, which
  had none, gained one — so a tag saved without a colour gets a visible chip rather than the same
  invisible one. The dot in `FilterBar` uses `var(--primary)`, matching the dot `BulkActionBar`
  already falls back on; the chip in `TransactionTable` uses the column's own default `#6b7280`
  instead, because `.tag` prints its label in white and white on the dark theme's `--primary`
  (`#6e9bff`) is 2.7:1, against 4.8:1 for the grey in every theme. Guarded twice:
  `src/components/__tests__/storedColours.test.tsx` reads the colour back off the rendered chip,
  because the markup and the value are both right and only the browser's rejection of `##` shows
  the bug; `src/__tests__/storedColourHash.test.ts` scans every source line for the shape, skipping
  hash routes (`href={`#${page}`}`) and SVG paint servers (`fill="url(#${id})"`), which are the two
  places the same syntax is correct.

- **Every badge Share failed, for two independent reasons.** `shareBadge` hands the card's SVG
  to an `<img>` and draws that on a canvas, and both steps were broken since the feature shipped;
  nothing caught it because neither is visible until the button is pressed.
  1. `baseMarkup` emitted `<circle data-ring ...>`. A valueless attribute is fine in HTML and
     **invalid in XML**, and an SVG loaded as an image is parsed strictly — so the document
     failed to parse, `img.onerror` fired, and the catch showed "Could not build the share card".
     `data-ring` now carries its index.
  2. With that fixed the image loaded and `toBlob` threw `SecurityError: Tainted canvases may not
be exported`: Chrome taints the canvas when the drawn SVG contains a `<foreignObject>`,
     which the card used to wrap the share line. Replaced with `wrapShare`, a greedy word wrap
     into `<tspan>`s — crude on purpose, since the strings are ours and one sentence each.
     Verified by rasterising all 34 cards in a real browser on a real origin: 34 of 34 produce a
     PNG, against 0 of 34 before. Three tests now pin it — every card parses as XML, no card
     carries a `foreignObject`, and every share line fits two wrapped lines.
- **The badge timeline's scrollbar was the OS grey.** `.brand-scroll` in `styles/index.css`
  paints the thumb in the theme's own `--primary` graduating into `--accent-warm`, the same
  azure-into-gold the medals use, inset by a transparent border so it reads as a pill in the
  gutter. Firefox has only `scrollbar-width`/`scrollbar-color`; Blink and WebKit need the
  pseudo-elements, so both are set. Applied to the Progress timeline and the dashboard badge
  rail, and deliberately not globally: the page's own vertical bar stays the platform's.

- **The badge art was off centre, twice over.** Reported from the app: the Beginnings and
  Building faces sat high in their black cutout while Mastery and Legacy looked right, and several
  glyphs did not sit dead centre in the medallion.
  - **The faces.** `aurora-blank-*.webp` were cropped by hand out of the generated row, so each
    medallion landed somewhere slightly different: Beginnings and Building were 19px high in a
    440px frame and also smaller than Mastery (379 and 385 wide against 402). All four are now
    cropped from the masters by measurement — the medallion's content box is found by threshold,
    the crop is centred on it, and the side is `diameter / 0.945` so every band fills the frame
    identically. Re-measured: all four content boxes centre on (220, 220) within a pixel.
  - **The glyphs.** They are drawn by hand and their ink lands where the paths fall, not where
    the 48-unit box says: `a-quarter` sat 8.95 units high, `half-a-year` 7.35, and 23 of the 34
    were off by at least 0.4. `BadgeMedallion` cannot measure anything — it builds the share card
    as a string, with no DOM — so the corrections live in `GLYPH_OFFSET` in `badgeGlyphs.ts` and
    are applied in the glyph transform. `scripts/measure-badge-glyphs.mjs` generates the table:
    it rasterises each glyph at the app's stroke and scans the alpha channel, so caps and joins
    count. Every glyph now centres within 0.12 units of the medallion's middle.
  - **The comeback's arrowhead** was a corner bracket at (9,8)-(17,16) next to an arc that
    started at (14,22) — nothing lined it up. The arc and the head are now generated from one
    circle: both endpoints sit on r=13 about (24,24) and the head's vertex _is_ the arc's end
    point, so the chevron cannot drift off the ring.

### Added

- **A wheel over a sideways strip moves the strip** (`utils/horizontalWheel.ts`, used by
  `BadgeTimeline` and `BadgeRail`). `scrollHorizontallyOnWheel(el)` maps `deltaY` onto
  `scrollLeft` and returns its own detach function; both call sites register it from the
  element's `ref` callback through `onCleanup`, which covers the `<Show>` case where the strip
  appears only once a badge exists.
  Three details are the whole design. It is registered `{ passive: false }` because Chrome makes
  wheel listeners passive by default and a passive listener cannot `preventDefault` at all. It
  calls `preventDefault` **only while the strip can still move that way**, so the last badge is
  not a wall the page scroll cannot get past — the pointer never has to leave the strip to carry
  on down the page. And a gesture whose `deltaX` already exceeds its `deltaY` is left alone, so a
  trackpad's own sideways scroll is not fought over. `deltaMode` is honoured (Firefox reports
  lines, not pixels: a 3-line notch would otherwise move the strip three pixels).

- **The badges rail is a dashboard widget** (`core/dashboardWidgets.ts`, `features/Dashboard.tsx`,
  `components/DashboardSettings.tsx`). It renders at a fixed spot under the period bar, so like
  `metrics` and the `deck-*` ids it is excluded from the ordered loop and gated on
  `isWidgetVisible('badges')` where it sits.
  The registry is new and is the point of the change: the page and the Views dialog each held
  their own copy of the widget lists, and the dialog had no equivalent of the page's
  splice-in-new-ids migration. Adding an id to both copies would still have left every existing
  user — everyone, since the rail already shipped — with a saved `widgetOrder` that predates
  `badges`, so the dialog would have rendered no row for it and the next Save would have written
  a `visibleWidgets` without it, switching the rail off for a user who never asked. `ALL_WIDGET_IDS`,
  `DEFAULT_WIDGET_ORDER`, `DEFAULT_VISIBLE`, `WIDGET_STORAGE_KEY` and `loadWidgetPrefs()` now live
  in one module both read.

- **Tiered plans that actually differ** (`worker/src/plans.ts`, `plan.ts`, `apitoken.ts`,
  `routes/api-tokens.ts`, `routes/import-sources.ts`, `routes/receipts.ts`,
  `components/BillingPlans.tsx`; decisions in `docs/plans/billing-tiers.md`).
  Basic, Advanced and Ultimate carried **identical** feature flags — only profiles, receipts and
  reminders differed — so the page asked 3x the money for more of the same. `PlanFeatures` gains
  `apiAccess`, `automatedImports` and `prioritySupport`; `PlanLimits` gains `apiTokens` and
  `receiptMaxMb`. Reminders drop from 2 000/20 000 to **500/2 000/unlimited**: a household on top
  of every bill sends about thirty a month, so the old numbers advertised a cost we would have
  eaten if anyone had believed them.
- **API access is enforced, not just advertised.** `POST /api/account/api-tokens` and the MCP
  server had **no plan check at all**, so a Free account could drive the whole product from a
  script. Minting now requires `apiAccess` and counts live tokens against the plan's cap —
  live only, so revoking one frees its slot and rotating never needs an upgrade. The check also
  sits in `verifyApiToken`, on a column joined into the query it already ran, so a downgrade or a
  lapsed subscription closes the API instead of leaving whatever was minted while paying working
  for ever.
- **Scheduled imports are an Advanced feature.** Gated at the write, and only when the request
  actually sets a non-`manual` schedule — renaming a source that is already daily must not 402 on
  a field the body never mentioned. Manual import stays free: it is the user's own file.
- **Receipt upload size is per plan** (5/25/50 MB), because upload size is bandwidth and R2.
  `RECEIPT_MAX_BYTES` stays as the floor a plan with no cap falls back to.
- **The plan cards are cumulative.** `addedRows` diffs a tier against the one below and renders
  only what changed, under an "Everything in X, plus" line. At nine rows a flat list was a wall
  the reader had to diff by eye. Four generated backgrounds (`public/plans/card-<tier>.webp`,
  3-15 KB each) sit behind the cards in the badges' own language — navy, hairline rings, azure
  warming into gold as the tier climbs. Two things had to be right and were not at first: the card
  set the `background` **shorthand** inline, which resets `background-image` to none at a
  specificity no stylesheet rule can reach, so the art rendered as literally nothing (measured:
  `getComputedStyle().backgroundImage === 'none'`, and an on/off screenshot diff of exactly 0);
  and the sources were landscape while a plan card is a 200px column, so `cover` would have shown
  a slice of empty navy. The card now sets `background-color`, and the art is cropped to the ring
  cluster. On/off diff is now 7.2% RMSE. Scoped to the dark theme: the art is 8-16% mean
  luminance, so under a light card it would put dark text on a dark field. A light set is a
  follow-up, not a silent compromise.
- Worker fixtures that exercise API tokens, MCP and import sources now seed a paid plan. They
  were creating users with no `plan`, which defaults to Free — the new gates were right to
  refuse them.

- **A timeline of what has been earned, above the gallery** (`components/BadgeTimeline.tsx` and
  its module CSS, wired into `features/Progress.tsx`). At thirty-four badges one flat grid buries
  the lit ones among the dim, and it answers "what is there to get" while never answering "what
  have I done". The strip groups unlocks by `earnedOn` — the month the rule was met, not
  `unlockedAt`, the moment the app noticed — so a profile that imports five years of statements
  reads as five years of history instead of one very busy afternoon. Oldest first, because a
  timeline reads forwards. The connecting rule is drawn on the stop's dot with a `::before`, not
  behind the row, so it never crosses the medal art.
- **The gallery sorts earned first within each band** (`inBand` in `Progress.tsx`), so a band
  shows what was done at the top and what is left underneath. The headings say so: "What you have
  earned" over the timeline, "Every badge" over the gallery.
- The progress-page test scopes its badge count to the gallery section, since the timeline now
  draws a medallion of its own for each earned badge.

- **Ten badges people will chase, and loans in the evaluator**
  (`core/achievements/definitions.ts`, `evaluate.ts`, `achievementsStore.ts`). The set was
  complete but characterless: everything in it was earned by simply continuing. These are the
  ones with a story. **The comeback** is the important one — a tracked month after a gap of two
  or more, once there had been a run of three — because it is the only badge that makes returning
  read as progress rather than as failure; it is dated to the month tracking resumed. Alongside
  it: **Clean sweep** (a month both fully categorised and fully under budget, the intersection of
  the two month lists that already existed), **Reconciled**, **Ahead of plan** (a reached goal
  whose deadline has not passed — we cannot know when it was reached, so a live deadline is the
  honest proxy, and the record only ever adds), **The full picture**, **A perfect year**,
  **Six months under**, **Rainy day** (a reached goal worth three times the profile's own average
  monthly spend), **Every month of a year** (a calendar year, not a rolling streak) and
  **Debt free**.
- **Debt free needs the amortisation, not a balance.** `Loan` has no current-balance column, so
  the rule runs `calculateSchedule` + `payoffDate` from `core/loanCalculator.ts` and asks whether
  the schedule ran out before today — which means a prepayment that finishes a mortgage early
  earns it early, as it should. `GET /loans` omits `rate_periods` and `prepayments` (worker
  `routes/loans.ts` adds them only on the single-loan route) and `LoanSchema` was a plain
  `z.object`, which strips unknown keys, so both are now optional fields on the schema and the
  model. `achievementsStore.loadLoans` fetches the list and then one detail per loan, and makes
  no request at all when a profile has none.

- **Nine more badges and a fourth band** (`core/achievements/definitions.ts`, `evaluate.ts`,
  `components/badgeGlyphs.ts`, `BadgeMedallion.tsx`). The ladder no longer stops at Two years:
  Three years joins Mastery and a new **Legacy** band holds Five, Ten and Twenty years plus
  Twenty thousand entries. `BANDS` gains `legacy` at four rings, and the Progress page needed no
  change because it already iterates `Object.keys(BANDS)`. Volume is the second axis, from
  `VOLUME_STEPS` (100 / 1 000 / 5 000 / 10 000 / 20 000): `monthOfNth` sorts the dates and reads
  the nth, so importing ten years of statements dates the hundredth entry to the month it
  actually happened rather than to today — the same rule the rest of the set follows. Volume
  counts every transaction, tracked month or not, so a two-entries-a-month profile still earns
  them. `public/badges/face-legacy.webp` is a fourth generated aurora face, gold-dominant
  (mean RGB 54/36/24 against mastery's 41/49/74) and blank in the middle like the others, so the
  glyph is still vector.

- **Progress page** (`frontend/src/features/Progress.tsx`, `core/achievements/advice.ts`,
  `review.ts`, `components/BadgeRail.tsx`). Sidebar entry after Bills. Nothing fetches: the
  achievements store keeps its loaded arrays in a `snapshot` signal and the page computes
  advice and the year in review from it. `buildAdvice` is pure and ranked (budget drift, goal
  pace, in the red, uncategorised, unbudgeted category, streak at risk); each card has a stable
  id so a dismissal sticks, and dismissals live in the same `achievements` settings key as the
  unlocks, so there is no migration. `BadgesPanel` and `StreakChip` are deleted: the panel's
  markup is now the page's badges section, and the dashboard shows `BadgeRail`, a sideways
  scroller of earned badges with a link to the page. Settings and the unlock toast both call
  `setPage('progress')`. `BadgeMedallion` gains the generated aurora face
  (`public/badges/face-<band>.webp`, one per band, about 20 KB each); `face="plain"` keeps the
  drawn one for tests and as a fallback. Plan: `docs/plans/progress-page-plan.md`.
- **Achievements** (`frontend/src/core/achievements/*`, `core/achievementsStore.ts`,
  `components/BadgeMedallion.tsx`, `BadgesPanel.tsx`, `StreakChip.tsx`, `AchievementsHost.tsx`).
  One pure evaluator (`evaluate.ts`) over the profile's transactions, budgets, goals and import
  logs; a tracked month is three or more transactions dated inside it; the streak is the run of
  tracked months ending this month or last. Unlocks are `{ id, earnedOn, unlockedAt }` records
  kept as JSON under the profile settings key `achievements`, not a table: fifteen rows did not
  justify a migration, a route and four backup sites, and settings are already per profile, in
  both storage modes and in every backup. `api.ts` dispatches `tc:data-changed` after any
  non-GET, non-settings request; `AchievementsHost` debounces that into a refresh, and the first
  evaluation on a history toasts once as a summary. Art is the SVG ring recipe from the gallery
  page (disjoint-colliders `gallery-viewer/token-circles-badges.html`); the share card is
  rendered client-side from the same SVG. Plan: `docs/plans/achievements-and-badges-plan.md`.

- **Marketing stills: no verify-email banner, year-to-date transactions**
  (`frontend/scripts/gen-marketing-shots.mjs`). The fixture account never verifies its email, so
  `VerifyEmailBanner` sat above every frame; the init script now sets its per-tab dismiss key
  (`tc:verifyEmailDismissed` in sessionStorage) and the shot loop fails loudly if the banner is on
  screen anyway. The transactions frame navigates to `#transactions?period=ytd` — the current month
  has only a handful of rows early in the month, and the frame's minimum is five.

### Fixed

- **A tour step navigating to a lazily-loaded page flashed the "target missing" banner**
  (`Spotlight.tsx`, new `__tests__/spotlightLateTarget.test.tsx`). Two effects race for the same
  state: the step-change effect resolves the anchor with a MutationObserver and a 6s budget,
  calling `showTargetMissing()` only when that budget expires — while `updatePositions`, which
  runs from a 100ms timer and from every resize and scroll, was calling `setTargetMissing(true)`
  the instant `querySelector` came back empty. On a page whose chunk had not mounted, the second
  won first and the banner appeared over a step that resolved milliseconds later.
  `updatePositions` now only hides the highlight; raising the banner belongs to the one effect
  that knows how long it has waited. Found by the pre-release tour walk, which reported
  `MISS step 1: Settings 97x50 [target-missing banner]` — a spotlight with a real measured rect
  _and_ the banner, which is the shape of this race. The step passes in isolation; it needs the
  full 15-tour walk to be slow enough to lose.

### Changed

- **The bottom of the transactions table** (`TransactionTable.module.css`,
  `TransactionSummaryBar.module.css`). Three faults stacked into one ragged corner: every
  `tbody tr` drew a `border-bottom`, the last one included, so a straight 1px rule ran across the
  card's `var(--radius)` (14px) bottom and stopped dead where the corner curved away; the card had
  `box-shadow` but no border, which on the dark themes is no visible edge at all; and the
  page-summary bar sitting flush beneath it used `border-radius: 6px` against the table's 14px.
  Now: `tbody tr:last-child td { border-bottom: none }`, a `1px solid var(--border)` on the table,
  `var(--radius)` on both summary-bar variants, and 12px between the blocks.

- **The Progress page's band headings carry their own rule** (`Progress.tsx`,
  `ProgressPage.module.css`). `.band` had a flat `border-top: 1px solid var(--border)` — the plain
  grey line the OrbitalDividers above had just replaced. The line is gone; the heading row gains a
  `.band-rule` strip running out of the label in `--primary` through `--accent-warm`, fading before
  the hint on the right — the medals' own azure-into-gold. Deliberately quieter than an
  OrbitalDivider: these sit one level below the page's sections, so no arc and no planets.

- **The sidebar's Progress glyph** (`App.tsx`). It drew a pie wedge _and_ a three-bar chart
  overlapping in the same 24 units and read as neither. Replaced with a line climbing inside its
  axes, arrow corner at the end — distinct from Savings Goals (the bare trending-up line, no axes)
  and from Budgets (bars).

- **Save & Close is in the Views modal header** (`Dashboard.tsx`, `DashboardSettings.tsx`,
  `DashboardPage.module.css`). `DashboardSettings` grew a `registerSave` prop mirroring the
  `registerReset` it already had, so the host modal renders the button without knowing how saving
  works. The footer button stays — the widget list scrolls, and whichever end you finish at should
  have a way out.

- **The Progress page's section headings are `OrbitalDivider`s** (`features/Progress.tsx`), the
  same orbit-arc separator every other section-bearing page uses; they were plain `<h2>` rows.
  The hint text moves to the divider's `meta` slot and "Restore dismissed" becomes an
  `OrbitalAction`. Each `<section>` swaps `aria-labelledby` for `aria-label` — the divider owns
  its own heading and the old ids no longer exist. `progressPage.test.tsx` needed a `matchMedia`
  stub, since the divider asks about `prefers-reduced-motion` on mount (`tagsPage.test.tsx` has
  the same stub for the same reason).

- **The badge rail no longer touches the cards below it** (`BadgeRail.module.css`). It carried no
  bottom margin at all, so the rail and the first chart card read as one block; it now has 20px,
  against the period bar's 16px above it.

### Fixed

- **The dashboard's period bar stopped pinning.** #534 put `<PeriodBar>` and the streak chip in a
  shared `.periodRow` flex wrapper; `position: sticky` only travels inside its own parent's box, so
  a wrapper sized to the bar pins it for zero pixels — the exact failure `PeriodBar.module.css`
  warns about at the top of the file. Nothing went red because the dashboard fixture was a little
  shorter than the 720px viewport, so `sticky-period-bar.spec.ts` hit its `pageIsScrollable` guard
  and _skipped_ the dashboard case. #536's badge rail made the page taller, the case ran for the
  first time in two merges, and the bar was measured 402px above the viewport. `Dashboard.tsx` now
  renders the bar and the rail as siblings of the page container, `.periodRow` is gone, and
  `BadgeRail.module.css` carries the 12px the row used to supply. Two things stop it recurring:
  the three pinning cases are tagged `@smoke`, so a pull request runs them instead of only main,
  and the describe pins a 560px-tall viewport so every page under test is scrollable and the guard
  stays a guard.

- **Thirty-four `styles.*` references pointed at classes their CSS module never declared.** A
  module exports only what its stylesheet declares, and a miss is silent — `styles.whatever` is
  `undefined`, the attribute renders `class="... undefined"` or nothing, and neither tsc, eslint
  nor the build says a word. Auditing every reference in `frontend/src` against the export map
  vite actually produces turned up thirty-four across twelve files, in three kinds. **Wrong
  name:** `ChartWrapper` asked for `chartTall`/`chartMedium`/`chartShort` while
  `ChartContainer.module.css` writes `.chart-container.tall`/`.medium`/`.short`, which export as
  `tall`/`medium`/`short` — so the `variant` prop had never applied a class (invisible today,
  since both Dashboard call sites also pass an inline `height` that outranks it). **Rule
  missing:** `AnalyticsPage.module.css` had no `.empty-state` at all, so six empty and loading
  states rendered as bare text in a panel's top-left corner; Goals' category modal, a copy of
  Bills', never got `.btn-link` or `.color-input` copied with it, leaving "+ Add Category" a
  native grey button and the colour field at the browser's ~50x25px default; Import's paste tab
  put `.form-control` on a select and a textarea against a module with no such rule. All three
  added, matching the existing house rules verbatim. **Vestigial:** the seven transaction-table
  headers asking for a base `.col` (`.transaction-table th` already styles them), Loans' three
  icon buttons asking for a base `.btn` under standalone `.btnSm`/`.btnGhost`, the budget-alert
  `ok` state, BillCalendar's paid row (already showing "Paid" and a green check), Spotlight's
  three placement classes (placement is computed into an inline style), and single dead
  references in `App`, `OverviewDeck`, `Accounts` and `Tags` — removed, several of which had
  been emitting a literal `undefined` class into the DOM. `TwofaSettings`'
  `layoutStyles.btnDanger ?? layoutStyles.btnSecondary` is left as is: it already degrades on
  purpose, and whether the shared button system should grow a danger variant is a design call.

- **The app never linked Privacy or Terms.** `about.tokencircles.com/privacy` and `/terms` exist
  and are real (operator, sub-processors, updated 2026-07-14), but a grep of `frontend/src` found
  no link to either — not on the sign-in screen, not in Settings. `components/LegalLinks.tsx` (new)
  renders both as absolute links (`target="_blank" rel="noopener noreferrer"`) and exports the
  URLs; it sits in the sign-in footer next to Support and in Settings → About under Support. A
  case in `loginScreen.captcha.test.tsx` pins the sign-in screen having them, since that is the
  screen that was missing them.

- **The dev deployment and both API hosts were indexable.** Search Console reported
  `api.dev.tokencircles.com/` as a 404 — it had crawled an API host (found through certificate
  transparency, most likely) because nothing told it not to. Auditing every host: `dev.tokencircles.com`
  served **prod's** `robots.txt` (`Allow: /` plus prod's sitemap), so a full second copy of the app
  was open to ranking; the API hosts served Cloudflare's managed "content signals" file with no
  `Disallow`; and no host sent `X-Robots-Tag`. The 404 itself was correct — there is no root route —
  it was the crawl that should never have happened.

  - **`frontend/src/crawlerPolicy.ts`** (new) is a Vite plugin gated on `mode === 'production'`.
    For every other build — `--mode dev`, which both the dev deploy and PR previews use — it
    injects `<meta name="robots" content="noindex, nofollow">`, overwrites `robots.txt` with
    `Disallow: /`, and appends an `X-Robots-Tag` block to `_headers`. Three signals because they
    have three consumers: the meta for renderers, robots.txt for the crawl gate, the header for
    every non-HTML asset. It runs in `closeBundle`, not `writeBundle`: Vite copies `public/` —
    which holds prod's `Allow: /` — into `dist/` after `writeBundle`, so an earlier hook would write
    the Disallow and then watch the Allow land on top of it. Verified by building both modes.
    Prod emits nothing, so `public/robots.txt` stays the single source of truth there.
  - **`worker/src/index.ts`**: a middleware sets `X-Robots-Tag: noindex, nofollow` on every
    response in a `finally`, so 404s from `notFound` and handler-written 4xx carry it; `onError`
    sets it again explicitly, because the response it builds replaces the one the middleware
    stamped. `GET /robots.txt` returns `Disallow: /` as the courtesy copy — Cloudflare's managed
    robots.txt prepends its block to whatever the origin serves there, and the Disallow survives.
  - Tests: `worker/test/crawler-policy.test.ts` (200, 404, unauthenticated 4xx, robots.txt) and
    `frontend/src/__tests__/crawlerPolicy.test.ts` (both modes, the `_headers` merge, `apply: 'build'`).

## [5.13.1] — 2026-09-01

### Changed

- **Sign-in screen relaid out** (`LoginScreen.tsx`, new `LoginScreen.module.css`). Inline styles
  moved to a CSS module, matching the rest of the components, and the structure changed in four
  ways:

  - **Labels above every field.** A placeholder is not a label — it disappears the moment you type,
    so a half-filled form stops saying what its fields are, and assistive tech has nothing to
    announce. `Forgot password?` now sits on the password label's own row rather than floating
    under the input.
  - **The captcha is invisible unless it wants a click.** Turnstile gained an `appearance` prop and
    the screen passes `interaction-only`. Cloudflare then renders nothing while the challenge
    passes silently, which is nearly always.
  - **The submit button is no longer gated on a captcha token.** It could not stay that way: with
    no widget on screen, a disabled button has nothing to explain it. Submit awaits the token
    instead, via a `captchaToken()` helper wrapping the existing `waitForTurnstileToken` — normally
    already resolved, since the challenge finishes long before a password is typed. The "checking
    your browser" hint now shows only while a submit is genuinely parked on it.
  - **One account line, below the alternatives.** "Don't have an account? Create one" was above the
    Google/passkey buttons it competes with, and "Try the demo" was a separate underlined link at
    the bottom. They are now one line under the alternatives, and the demo is described as what it
    is — "Continue with no account" — since "demo" is jargon for using the app without signing up.

  The footer's two stacked rows (support link, then version) are a single two-column row. Both
  rules — the `or` separator and the footer's — are brand gradients rather than flat hairlines: the
  `or` fades up to the logo blue from each side toward the word, and the footer's is the same blue
  strongest at the centre and gone by both edges, drawn as a pseudo-element since a border cannot
  hold a gradient.

  The register transition no longer says "Account created". `/api/auth/register` returns the same
  neutral response whether or not the email existed — that is the anti-enumeration guarantee — so
  the screen cannot know which happened, and claiming creation tells an existing owner something
  untrue. It says "Signing you in…", which is what both branches actually do.

  Two Turnstile details worth keeping: Cloudflare only decides an `interaction-only` widget's
  visibility on its **first** execution, so a later `reset()` can never make a hidden one appear —
  `retry()` removes and re-renders, which is why it still works. And the widget's container drops
  its fixed margin in that mode, or an empty box would reserve a permanent gap for something that
  usually never renders. The component's own "blocked" panel is our markup, not Cloudflare's, so it
  still appears when the script is blocked.

  Covered by `components/__tests__/loginScreen.captcha.test.tsx`: the button stays usable with no
  token, the request still carries one (waiting if needed), the hint appears only once a submit is
  blocked, both labels are bound to their inputs, and the account line follows the alternatives.

- **Subscriptions view redesigned around filter pills and compact cards** (`Bills.tsx`,
  `SubscriptionCard.tsx`). The per-category collapsible sections are gone; a pill row (All ·
  one per category · Paused) filters one flat gallery, with the pure filtering/grouping logic in
  `features/subscriptionFilters.ts` (unit-tested). One label rule everywhere:
  `category_name || category || matchBrand(...).defaultCategory` — the old view grouped by the
  brand default while cards showed the user's category, so a card could sit under a heading that
  didn't match its own pill. Cards are single-row (36px brand icon · name + category/date ·
  amount + due countdown) with exactly two controls: a mark-paid icon button and a "…" menu
  (new reusable `components/OverflowMenu.tsx`, portalled to `<body>` because cards clip with
  `overflow: hidden` and glass panels carry backdrop-filter; closes on select/Escape/outside
  press/scroll). Delete moved behind the menu and confirms via `showConfirm({ danger: true })`
  instead of `ConfirmButton`.

### Security

- **The support contact form was not captcha-gated** (`routes/support.ts`, `SupportContact.tsx`).
  The route's own comment admitted it — "Turnstile will gate this too once wired (backlog #4)" —
  leaving an unauthenticated endpoint that sends **two** emails per accepted request: the relay to
  the private inbox, and an acknowledgement to a caller-supplied, _unverified_ address.

  The only control was `enforce(support:<ip>, 5, 3600)`. A per-IP cap does not bound this: rotating
  IPs walk straight past it, and the cost lands on the sending domain's reputation — which is
  precisely what puts recipients on Resend's suppression list, the failure this same release is
  cleaning up after. Content injection was already handled (the ack deliberately never echoes the
  submitted message back, so it carries no attacker-chosen payload).

  Now gated by `verifyTurnstileDetailed` + `captchaRejection`, the same pair the auth routes use,
  checked before any work so a forged token never reaches the mail provider. The client renders the
  widget as `interaction-only` and awaits the token on submit rather than disabling the button, so
  in practice nothing is visible unless Cloudflare wants a click. The per-IP and per-recipient
  limits stay as defence in depth.

  `worker/test/support-captcha.test.ts` covers it — and was checked against a build with the gate
  removed, where three of its four cases fail. The fourth (no mail on a forged token) was vacuous
  at first: without `RESEND_API_KEY` in the test env, `sendMail` short-circuits before calling out,
  so it passed with or without the gate. The env override sets one.

### Fixed

- **A delivered-looking support request that was never delivered** (`email.ts`,
  `routes/support.ts`). `sendMail` returned `{ sent: true }` for any 2xx from Resend, and
  `support.ts` reads that as "the relay went through" — it is the condition gating the
  acknowledgement mail to the sender. But a 2xx only means Resend **accepted** the message. A
  recipient on the account suppression list (anything that has previously hard-bounced or drawn a
  complaint) is accepted and then dropped at delivery, so the sender got "we received your message"
  while the support inbox got nothing.

  Nothing in the send response reveals that, and there is no synchronous way to find out — so this
  logs what it can instead: `sendMail` now returns Resend's message `id` and logs it, and
  `support.ts` logs it beside the ticket id. That pairing is the only handle tying a request to its
  row in the Resend dashboard, where the real status and the suppression reason live. It does not
  make delivery reliable; it makes a lost message findable.

  **The suppression itself is account state, not code** — it is cleared from the Resend dashboard
  (open the email, "Remove from suppression list"). Ruled out while diagnosing: `resend._domainkey`
  is present on the root domain, `send.tokencircles.com` carries the SES return path, and DMARC is
  `p=none`, so this was never an SPF/DKIM/DMARC failure. The domain's MX is Cloudflare Email
  Routing, which forwards rather than hosting a mailbox, so a missing or unverified route for the
  support address is the likeliest origin of the original bounce.

  Durable delivery wants the support request persisted to D1 before the email is attempted, which
  the route's own comment already flags as the intended direction; that needs a migration and is
  left to its own change.

- **A bill marked paid read back as unpaid** (`core/storage/handlers/bills.ts`). The serverless
  handlers disagreed with themselves about which calendar a stored date is in.
  `billsPayOrMarkPaid` wrote `new Date().toISOString().substring(0, 10)` — a **UTC** date — while
  `isBillPaidForCurrentPeriod` compared it back with `.getMonth()`, which is **local**. A bare
  `YYYY-MM-DD` parses as UTC midnight, so west of UTC its local month is the previous one.

  Two independent defects, and the write is only half of it. West of UTC the _read_ alone breaks:
  on the 1st of any month a bill marked paid was reported unpaid the instant it was saved, so the
  mark-paid button stayed clickable and the bill never left the list. East of UTC the _write_
  breaks too, between local midnight and the UTC rollover — which is how it was caught, at 01:50
  CEST on 1 September.

  Both sides now use the local calendar: `isoDate()` to write, and a new `parseLocalDate()` — its
  inverse, added beside it in `utils/period.ts` — to read. `isoDate` already carried the comment
  "avoids the UTC off-by-one from toISOString()"; the bills handler simply never used it.

  Two more instances of the same mismatch in the same file went with it: the month calendar took a
  bill's day-of-month from `new Date(due_date).getDate()` (drawing a bill due on the 15th on the
  14th west of UTC, and dropping one due on the 1st out of the month entirely), and `daysUntil`
  measured from a UTC-parsed midnight against a local instant.

  **The worker is not affected and is deliberately left alone.** `worker/src/routes/bills.ts` has
  the same-shaped code, but the Cloudflare runtime is UTC, so its write and its read are on one
  calendar. Verified rather than assumed: a probe in the workers pool reports
  `getTimezoneOffset() === 0` and parses `2026-09-01` as month 8 even with the host at
  `America/New_York`. It remains timezone-_blind_ — it decides "this month" in UTC rather than in
  the user's zone — but that is a separate question needing the user's timezone, not this bug.

  Regression coverage in `localHandlers.billsPaidDate.test.ts` pins both the zone
  (`process.env.TZ`, self-verified via `getTimezoneOffset()`) and the instant (`vi.setSystemTime`,
  faking Date only so fake-indexeddb keeps real timers). It has to pin both: the bug needs the UTC
  date and the local date to fall in different **months**, which is why an ordinary mid-month run
  never caught it — and why CI never did either, its runners being UTC.

- **`localHandlers.recurring.test.ts` only passed on UTC runners** (test-only). It seeded
  `next_date` from `new Date().toISOString().slice(0, 10)` while `recurringPopulate` compares
  against `isoDate(new Date())` — the very anti-pattern that handler's own comment warns about. West
  of UTC the test therefore seeded _tomorrow_, the idempotency guard fired, and all five balance
  tests failed with 409. The handler was correct throughout; only the fixture was on the wrong
  calendar. The full suite now passes under `TZ=America/New_York` and `TZ=Pacific/Auckland` as well
  as UTC.

- **Every page load replayed the whole stored error log to the console** (`core/logger.ts`).
  `flushLogs()` ended with `trimmedLogs.forEach(writeLogToConsole)` — and `trimmedLogs` is the
  buffer merged with everything already in `localStorage`, not just the new entries. `initLogging()`
  flushes on boot, so each reload re-emitted up to `MAX_LOGS` (500) past errors. Errors also flush
  immediately (`addLogEntry`), so a new one printed twice: once live from `log()`, once from the
  flush.

  The replay is convincing because it looks live: timestamps hours apart arrive in one burst, each
  carrying the stack of the flush that reprinted it rather than of the call that failed, and
  reloading "reproduces" it every time because the source is storage. This cost a real
  investigation — login-screen `/profiles` and `/categories` failures with
  `Cannot read properties of undefined (reading 'routeApiRequest')` were read as a live
  storage-mode desync, when they had happened once, hours earlier, in a mode the app had since
  left. An incognito window (empty `app_logs`) showed the truth: the signed-out login screen makes
  exactly one request, `/api/auth/me`, which correctly 401s.

  `flushLogs()` now only persists. The console is written solely by `log()`, once per entry, as it
  happens.

- **Production builds wrote to the user's console** (`core/logger.ts`). The level gating was
  inverted: `debug`/`info`/`warn` were hidden behind the `debugMode` flag, but `error` had no gate
  at all and called `console.error` in every environment. A console is the user's, not ours, and a
  shipped app spilling internals into it is noise at best.

  Console output is now decided in one place, `shouldWriteToConsole()`: production writes nothing;
  development keeps `warn` and `error`; `debugMode` turns everything back on in any build, so a
  production report is chased with "enable debug mode, reproduce, send the log" rather than a
  special build. Follows the `import.meta.env.DEV || localStorage flag` pattern already used by
  `CalcTracer.tsx`.

  None of this changes what is _recorded_ — every level is still stored for the LogViewer behind
  Settings → View Logs, which is the supported way to inspect a problem. `core/__tests__/logger.test.ts`
  covers both halves of that split: the console stays silent in production while `getLogs()` still
  returns the entries, and boot no longer replays history.

- **A passkey that cannot be used here failed silently** (`core/webauthn.ts`). The platform
  reports "you cancelled", "no credential matches this site" and "the prompt timed out" as one
  indistinguishable `NotAllowedError` — deliberately, so a site cannot probe which passkeys you
  hold. `isAbort()` lumped it in with `AbortError`, and the callers hide `aborted` results
  (`else if (!result.aborted) setError(...)`), so pressing "Sign in with a passkey" while only
  another domain's passkey was saved did visibly nothing.

  `isAbort()` now means only `AbortError` — a request this code called off itself (the explicit
  button aborts the pending conditional one), where no human ever saw a prompt. `NotAllowedError`
  is handled separately: an explicit press always returns a message naming the cause the user can
  act on, while the background autofill request stays `aborted` so it can never paint the form on
  page load. Registration keeps treating it as a cancel — creating a NEW credential has no
  "belongs to another site" case. Covered by `core/__tests__/webauthnNoMatchingPasskey.test.ts`.

- **An unreachable API crashed the app at the login screen** (`core/webauthn.ts`,
  `components/LoginScreen.tsx`). `postJson` awaited `apiFetch` bare, so a network-layer failure
  (offline, DNS, a CORS preflight the browser blocks) rejected with `TypeError: Failed to fetch`
  instead of returning a Response. `LoginScreen`'s `onMount` fires the conditional-mediation
  passkey autofill as `void signInWithPasskey({ conditional: true }).then(...)` — a `.then` with
  no `.catch` — so that rejection went unhandled, reached the global handler and painted "App
  Crashed" over a login screen that was otherwise fine. Regression from the passkeys work in
  5.13.0: before it, nothing called the API from `onMount` at the login screen.

  Fixed at the source (every passkey call now reports a network failure as `ok: false` with
  "Could not reach the server") and hardened at the call site (the floating chain has a
  `.catch`). Covered by `core/__tests__/webauthnNetworkFailure.test.ts`.

  This is why PR preview deployments showed "App Crashed": preview frontends are built with
  `build:dev` (`VITE_API_URL=https://api.dev.tokencircles.com`) and served from a unique
  `<version>-finance-manager-preview.<account>.workers.dev` origin, which the dev Worker's
  fixed `CORS_ORIGIN` (`https://dev.tokencircles.com`) does not allow — so every preview's first
  API call fails the preflight. Previews are still API-less by design (use serverless/local
  mode there); they now land on a working login screen instead of a crash page.

- **Auto sync surfaces execute-step failures** (`ConnectedSources.tsx`). `importFlow.handleImport`
  catches every error into `flow.error()` and never calls `onImported`, but `autoSync` only read
  `flow.error()` after the _fetch_ step — a rejected `/api/import/execute` (422 validation, 500)
  ended with the spinner stopping and no message at all. Auto sync now checks `flow.error()` after
  `handleImport` and toasts it. Regression test:
  `frontend/src/features/import/__tests__/connectedSources.autoSyncError.test.tsx` mounts the real
  component over a mocked `apiFetch` and asserts a failed execute produces exactly one error toast
  (and a successful one none).
- **Mark-paid transactions were stamped USD** (`worker/src/routes/bills.ts`). The INSERT omitted
  `currency`/`amount_local`, so the schema default (`currency TEXT DEFAULT 'USD'`,
  0001_init.sql) applied — an EUR profile saw a converted-from-USD estimate on every bill
  payment while the Bills page showed the same amount in EUR. Now mirrors the recurring cron:
  `currency` = the profile's configured base (`configuredBaseCurrency`, newly exported from
  `base-currency.ts`; EUR fallback) and `amount_local = amount`. Covered by
  `worker/test/bills-mark-paid-currency.test.ts`.
- **A paid subscription kept its clickable "Mark Paid" button.** GET `/api/bills` computes
  `paid` per period, and the route 409s a second mark-paid — so after paying, the button could
  only produce "Failed to mark bill as paid". The card now swaps the action for a Paid badge
  (`subscriptionCard.test.tsx` pins this).
- **Pause/Resume failed in serverless mode.** `togglePause` (formerly `pauseSubscription`)
  echoed the whole GET row back into PUT `/api/bills/:id`; seeded rows carry `recurring: 1`
  (number) which fails the router's `z.boolean()` validation. Both backends treat PUT as
  partial, so it now sends only `{ is_active }`.

## [5.13.0] — 2026-08-31

### Added

- **Remote MCP server at `POST /mcp`, plus a bearer-authed account API.** Stateless streamable
  HTTP JSON-RPC (`initialize` / `tools/list` / `tools/call` / `ping`), 15 tools across read,
  write and import scopes. Tokens are `tc_pat_`-prefixed, stored as a SHA-256 hash (migration
  `0027_api_tokens`), and minted from cookie-authed routes under `/api/account/api-tokens`.
  - **Auth is an allow-list, not a widening of `authenticateRequest`.** A bearer token reaches
    `/mcp` and `/api/v1/*` and nothing else; a regression test asserts it still gets 401 on
    `/api/transactions`, `/api/accounts` and `/api/billing/status`.
  - **File bytes never travel through a tool argument.** A model emitting a base64 spreadsheet
    token by token is slow, costly and truncates, so `prepare_import` returns a 15-minute
    HMAC-signed capability URL bound to one purpose, and the bytes go over plain HTTP. The same
    applies in reverse for `export_snapshot`.
  - Cross-user isolation is asserted table-driven over the live tool registry, so a new tool is
    covered the moment it is registered.

- **`POST /api/v1/import` runs the bank adapters before falling back to generic CSV.** The
  generic path guesses a mapping from row 1, which assumes an already app-shaped file: header on
  the first line, one signed amount column, UTF-8, comma-separated. An Erste export is none of
  those — Windows-1250, semicolon-delimited, a bank preamble above the header, and debit/credit
  split across `Isplate`/`Uplate` — so it was refused 422 while the Bank Imports tab accepted it.
  `?bank=` forces an adapter, `?account=` names the target account, and the response and import
  log both record which parser ran.

- **Passkeys (WebAuthn), and they replace the 2FA prompt rather than adding to it.** Migration
  0030, `@simplewebauthn/server`, `worker/src/routes/passkeys.ts`. A passkey proves possession
  and user verification in one gesture, so a successful assertion mints a full session with no
  TOTP step — the point of the feature for anyone who never enabled 2FA. Registration is
  sudo-gated the way GitHub does it: a session younger than 10 minutes passes, otherwise the
  password or a 2FA code is re-presented (`registrationAllowed`), or a stolen cookie could
  silently add a permanent second credential. `userVerification: 'required'` on both ceremonies,
  a UNIQUE credential id (409 on replay), counter regression logged distinctly from a failed
  assertion, and 10 passkeys per account. The RP id comes from `CORS_ORIGIN` and fails closed —
  never from the request URL, which an attacker controls. Conditional mediation puts passkeys in
  the email field's autofill; the explicit button aborts that pending request first.
- **TOTP two-factor with recovery codes.** Migration 0028, `worker/src/totp.ts` (RFC 6238,
  HMAC-SHA1, ±1 step drift) plus a per-user high-water mark so a code cannot be replayed inside
  its own window. The QR is rendered in-page with `uqr`: the secret must never reach a third
  party, which rules out every hosted chart API. Ten single-use recovery codes, stored hashed.
  Enabling deletes every OTHER session, and disabling is rate-limited — it is a credential
  check, and without a budget it is an offline-grade oracle reachable online.
- **Email-code sign-in, bound to the browser that asked for it.** Migration 0029 plus a signed
  httpOnly ceremony cookie (`fm_logincode`) carrying the code id and address. That binding is
  what makes the rest safe: brute force cannot be spread across addresses, the per-address
  verify bucket (a trivial lockout DoS) is gone entirely, and codes burn after 5 attempts with
  at most 3 live per account. The send goes through `waitUntil`, so response time does not
  reveal whether the address exists, and an unknown address does the same hashing work.
- **Settings → API access: create, inspect and revoke personal access tokens.** The MCP server
  above landed with no way to mint a token except a hand-written `fetch` from the browser
  console. `frontend/src/features/ApiAccess.tsx` drives the three cookie-authed endpoints.
  - **The reveal is a modal that only an acknowledgement closes.** The worker returns the secret
    exactly once and keeps only a SHA-256 hash, so a value shown in a table row would be lost to
    a stray refresh. A backdrop click deliberately does not dismiss it; a test pins that.
  - **The tab is hidden in serverless mode.** `apiFetch` answers from IndexedDB there and never
    reaches a Worker, so a token would authenticate nothing. The rule moved into
    `settingsStore.isTabVisible`, which also now covers the pre-existing billing gate.
  - **The default-profile picker is a safety control, not a convenience.** The MCP tools resolve
    "token default, then the FIRST profile", so an unpinned token silently acts on whichever
    profile sorts first once you have more than one.
  - `GET /api/account/api-tokens` now returns `scopes` as an array. They are stored stringified,
    and passing that through made every client `JSON.parse` a field of an already-parsed
    response; a row that does not hold an array degrades to no scopes rather than failing the
    whole listing. `parseScopes` in `apitoken.ts` is that one tolerance rule, shared with the
    bearer-auth path so the two can never disagree about what a token may do.
  - **A failed refresh is never reported as a failed mutation.** Both handlers used to await the
    list reload inside the mutation's `try`, so a 500 on the reload toasted "Could not create the
    token" over a modal displaying a live, unrecoverable secret — and made a successful revoke
    look like a failure, sending the user to retry against a token that was already dead. Revoke
    is now idempotent server-side (`COALESCE(revoked_at, …)`) for the same reason.
  - **The reveal is portalled to `<body>`.** It sits in a Settings card whose `backdrop-filter`
    makes the card a containing block for `position: fixed`, which trapped the overlay inside
    the card and left the rest of the page uncovered and clickable. Focus now moves to the
    acknowledge button, which is the dialog's only exit.
  - **The profile pin re-seeds on a profile switch.** Pages stay mounted, so an open panel kept
    the previous profile's id and minted tokens against it — the exact accident the control
    exists to prevent. A `/api/profiles` failure now surfaces instead of silently unpinning.
  - **A failed listing says so.** It used to render "No tokens yet.", which to someone who came
    to revoke a leaked token is a lie with consequences.
  - Minting is rate-limited (20/hour) like every other credential-issuing route — an API token
    deliberately survives sign-out-everywhere, so a burst mint from a stolen cookie cannot be
    undone by revoking the session. `expiresAt` must now parse and be in the future: it was
    passed through on `typeof === 'string'`, and `verifyApiToken`'s `getTime() <= now` is false
    for `NaN`, so `"30d"` minted a token that showed an expiry and never expired.
  - Account deletion deletes `api_tokens` explicitly. D1's cascade does fire, but `account.ts`
    states it does not rely on cascade, and every other user-scoped table is listed there.

### Changed

- **The bank-import core moved to `shared/bankImport/`.** Detection, parsing, the nine adapters
  and the canonical table were under `frontend/src/`, so only the browser could reach them; they
  are pure TypeScript, so both runtimes now import the same code rather than forking it. Browser
  persistence (`memory.ts`, `rulesStore.ts`) stays in the frontend. The barrel re-exports the
  same 42 names, unchanged.
  - `shared/` sits at the repo root and `xlsx` is installed under `frontend/` and `worker/`, so a
    bare import from `shared/` does not resolve. Rather than hoist a package to the workspace
    root, `BankAdapter.parse` takes an optional third argument carrying an xlsx loader and each
    runtime supplies its own `() => import('xlsx')`; the eight adapters that parse text are
    untouched.

### Fixed

- **API-imported rows were left with `account_id NULL`.** `executeImport` creates an account only
  for a name the caller marks as one — the app marks them from the import preview's tick-boxes —
  and the endpoint marked nothing. A real 94-row Erste statement reported "94 imported, 0
  skipped" while every transaction belonged to no account and appeared in no balance or report.
  The account `?account=` names is now created and linked; on the generic path, minting accounts
  from arbitrary means-of-payment values stays opt-in behind `autoCreateAccounts=true`.
- **`parseDateString` accepted any year the JS `Date` parser invented.** `new Date('REF-88213')`
  is not an error, it is 1 January year 88213 — the parser scavenges a number and calls it a
  year — so an unmapped bank reference column imported as transactions dated eighty-six millennia
  out. The free-form fallback is now bounded to 1900–2200; ISO and `dd/mm/yyyy` inputs are
  handled by earlier branches and are unaffected.
- **`list_transactions` never terminated a full pagination walk.** `truncated` compared the page
  size against the total row count, which cannot distinguish a full last page from a full middle
  one: 18 rows at limit 6 left page 3 reporting more to come with a cursor that returned nothing.
  It now fetches one row past the page.
- **Tool results were measured once but transmitted twice** — as `structuredContent` and as the
  JSON text block clients without structured support read — so the 200 KB cap delivered ~400 KB.
- **`whoami` read the `settings` table with no user filter**, relying on profile-id keying to stay
  correct.
- The API import no longer shares a rate-limit bucket with the app's own import routes, and a
  commit that imports nothing still writes an `import_logs` row — "ran and found nothing new" and
  "never ran" were indistinguishable.

## [5.12.2] — 2026-08-29

### Fixed

- **iOS home-screen installs drew the app under the status bar, with white glyphs over it.**
  `index.html` declared `apple-mobile-web-app-status-bar-style: black-translucent` alongside
  `viewport-fit=cover`. That combination does two separate things in standalone mode, and both
  hurt:

  - **The web view fills the screen, status bar included.** `body` padded
    `env(safe-area-inset-bottom)` and nothing at the top, so page content ran underneath the
    clock. `.sidebar` is `position: fixed; top: 0` with `padding: 20px 0 ...`, which put the logo
    and the first nav item squarely behind it.
  - **It forces the status-bar glyphs WHITE whatever the theme.** `dawn-light` is `--bg: #f7f9ff`,
    so on the light theme the clock and battery were white on near-white. `theme-color` was the
    hardcoded `#0a0e1c` — `orbit-dark`'s background — and nothing updated it on a theme switch, so
    it described the wrong theme half the time. iOS 26 then glasses that strip, which is the blur
    in the report; the blur was the symptom, the unreadable overlap was the cause.

  Apple also lists `black-translucent` as deprecated, so this needed replacing regardless.

  - `apple-mobile-web-app-status-bar-style` is now `default`: iOS keeps the status bar out of the
    page and tints it from `theme-color`. Every existing `calc(56px + env(safe-area-inset-top, 0px))`
    rule degrades to its pre-notch value, because the inset is then 0.
  - **`theme-color` follows the active theme.** `public/theme-init.js` stamps it before first paint
    — it has to be there, since by the time `core/theme.ts` runs the bar is already painted — and
    `syncStatusBarColor()` re-reads the live `--bg` on every switch. `setTheme` now delegates to
    `applyTheme` instead of restating the same four lines, so there is one path that touches the
    document and it cannot forget the sync.
  - **`body::before` paints an opaque strip of exactly `env(safe-area-inset-top)`.** Insurance, not
    the fix: under `default` the inset is 0 and it has no height at all. It covers the cases where
    the inset is not 0 — Safari in landscape on a notched phone, and any future iOS that returns to
    a full-bleed web view — so the glyphs always have a solid, theme-coloured ground. It is
    `pointer-events: none`, because a full-width fixed strip that swallowed taps along the top edge
    would cause the exact failure it exists to prevent.
  - **`.mobile-toggle` used `max(12px, env(safe-area-inset-top, 0px))`**, which resolves to the
    inset itself once that exceeds 12px — parking the button flush against the status bar with no
    gap, and against the notch in landscape. It adds to the inset now. `.sidebar` pads the top
    inset for the same reason.

  `src/__tests__/statusBarColor.test.ts` pins the two colour literals in `theme-init.js` against
  the `--bg` of the theme files they duplicate (the script runs before any stylesheet exists, so it
  cannot read them), and asserts `black-translucent` never comes back. Verified to fail on injected
  drift rather than assumed to work.

## [5.12.1] — 2026-08-27

### Fixed

- **Transaction filters were sent under names the Worker does not read, so they did nothing.**
  `GET /api/transactions` reads `startDate`, `endDate` and `category_ids`
  (`worker/src/routes/transactions.ts:183-186`). Both typed client helpers —
  `api.getTransactions()` and `storageFactory.listTransactions()` — forwarded the app's own
  vocabulary (`date_from`, `date_to`, `category_id`) verbatim. An unrecognised query parameter is
  not an error: the WHERE clause is simply never built, so a "filtered" request returned **every
  row in the profile** and reported success.

  It survived because nothing failed loudly and the two parameters that are exercised most,
  `search` and `type`, happen to have the same name on both sides. The date filter also _looked_
  right, because the only caller narrows client-side afterwards. Every hand-built call site in the
  app (`clientPdfReports.ts:97`, `Analytics.tsx:359`, `Accounts.tsx:79`) already used the Worker's
  names — the typed helpers were the odd ones out.
  - Both helpers now translate to the Worker's names, and `getTransactions` additionally forwards
    `limit`, `offset`, `account_id` and `reconciled`, none of which were reachable through it
    before. `TransactionListParams` gained `offset`/`account_id` and a note that `page`, `perPage`,
    `category_name`, `profile_id` and `profile_ids` are historical and forwarded nowhere.
  - **The unfiltered default is unchanged on purpose.** `Transactions.tsx:456-461` documents that
    its cross-page bulk selection intersects against the whole list, so a default `limit` would
    make a row outside the window read as deleted and silently unselect it. `limit` stays opt-in
    until that is reworked; a test pins the no-argument call as sending no window at all.

- **`?offset=` without a `limit` returned HTTP 500.** Found by the tests above, and older than
  them. SQLite accepts OFFSET only as a suffix of LIMIT, so `... ORDER BY t.date DESC OFFSET 2`
  is a syntax error rather than a no-op, and the whole request failed. The handler now emits
  SQLite's own `LIMIT -1` ("no upper bound") when an offset arrives alone. Inert values
  (`?offset=0`, `?offset=abc`) emit no clause at all.

### Changed

- **The transaction list no longer runs a redundant `COUNT(*)` on unwindowed reads.** `total` is
  the size of the whole filtered set, which differs from what was just returned only when a window
  was actually applied — unwindowed, the returned rows _are_ the whole set, so the count recomputed
  a number already in hand. It is skipped when no window reached the SQL. Tests cover both shapes,
  including that an unwindowed _filtered_ read still reports the filtered count and not the table
  size.

  **Measured, so nobody inherits an overclaim:** on a 5000-row profile the unwindowed read went
  from a 44 ms median to 38–42 ms — inside the run-to-run spread. This removes genuinely redundant
  work and is worth keeping, but it is **not** the fix for the "deleting is slow" class of report.
  The dominant cost is serialising and transferring every row, and that stays until the list is
  windowed or stops re-reading the world after each mutation (11 call sites in `Transactions.tsx`).
  Both are blocked on the cross-page-selection invariant documented at `Transactions.tsx:456-461`,
  which is the actual next piece of work.

- **The guided-tour gate reported a dead API as a tour regression.** `pnpm run test:tours` walks
  every spotlight tour in a real browser and asserts each step highlights a visible element. It
  assumed the Worker underneath it would outlive the walk. It does not: `wrangler dev` exits
  partway through a long run —

  ```
  [ERROR] Error in ProxyController: Error inside ProxyWorker
    cause: { message: 'Network connection lost.' }
    at castErrorCause -> emitErrorEvent -> onProxyWorkerMessage
  ```

  — the ProxyWorker websocket to workerd drops, ProxyController treats it as fatal, and the
  process goes, measured at `durationMs: 104348`, roughly 100s after startup. A 15-tour walk
  always outlives that, so it could never finish inside one wrangler lifetime.

  From the browser's side a dead API is indistinguishable from a broken app: pages render their
  empty states, spotlights have nothing to point at, and every remaining tour MISSes. The gate
  duly reported a UI regression that had not happened — five consecutive times, each one really
  the same crash. That is a defect in the gate, not just bad luck: **a check that cannot tell its
  own infrastructure dying from the thing it is checking cannot be trusted either way.**
  - **`frontend/scripts/lib/worker-supervisor.mjs`** (new) owns the Worker for the length of a
    run. It spawns `wrangler dev` in its own process group — wrangler forks workerd, and killing
    only the parent leaves that child holding the port — waits on `/api/health`, and watches it
    two ways, because neither alone is enough: the child's `exit` event catches a crash, and a 3s
    health poll (two consecutive misses, so one dropped probe under load is not a death) catches a
    worker that wedges without exiting. A wrangler already listening is **adopted rather than
    killed** — another terminal's process is not this script's to close — and replaced with a
    managed one the first time it dies. SIGINT/SIGTERM/exit all kill the group, so a Ctrl-C
    mid-walk no longer strands a wrangler on :8787.
  - **`walk-tours.mjs` re-walks instead of blaming.** A death mid-tour rolls that attempt back
    wholesale — its steps, its MISSes and its failure lines all disappear — and the tour restarts
    from step 1 against a fresh Worker, up to three attempts. Before recording _any_ MISS the walk
    probes `/api/health` twice; if the API is gone that is a `[worker]` line and a re-walk, never a
    failure line. Only a walk that ran end to end on a live API is allowed to say anything about a
    tour.
  - **It recycles the Worker between tours** once it is older than `WORKER_MAX_UPTIME_MS` (default
    60000; 0 keeps only crash recovery). A restart costs a couple of seconds, a mid-tour death
    costs the restart _plus_ a re-walk, so replacing a worker that is about to die is the cheaper
    trade.
  - **Three verdicts, three exit codes.** `GATE: PASSED` / 0, `GATE: FAILED` / 1 (a real tour
    regression, listed under "Failures"), `GATE: UNPROVEN` / 2 (the Worker would not stay up, so
    those tours were never walked — not a pass, and not a tour failure). Two non-zero exits meaning
    opposite things is the point; reading the second as the first is the confusion this replaces,
    so the run says which in words as well as in its exit code.
  - Worker events print on `[worker]` lines and are counted apart from MISSes:
    `Worker: 1 adopted, 1 start, 1 crash recovered, 1 tour re-walk. None of that is a tour failure.`

  **There is no version to pin your way out of the crash**, which is why the gate has to survive it
  rather than avoid it. It reproduces identically on wrangler 4.116.0 with stable miniflare
  4.20260730.0 (death at 154s) and on the 4.126.0 / miniflare 5 alpha this repo pins (~104s) —
  same stack, same cause. It is an upstream `wrangler dev` bug.

  It is also hard to see, which is its own reason for the `[worker]` lines. The signature above
  **never reaches stdout**: all wrangler prints there is an empty `[ERROR]` marker, and the
  ProxyController stack goes only to the debug log under `~/.config/.wrangler/logs/` — which
  `.github/workflows/e2e.yml` already uploads as an artifact for exactly this reason. Grepping job
  stdout for "ProxyController" therefore comes back empty on runs that did crash, and has already
  sent one investigation to a wrong root cause.

  Verified end to end: 15/15 tours desktop and 15/15 `MOBILE=1`, both exit 0, each run recovering
  real crashes mid-walk (one at 78s, two more on the mobile pass) without a single false MISS;
  plus fault injection for the paths that are hard to wait for — a killed worker mid-tour, a wedged
  worker that never exits, an adopted worker taken over on death, a worker that cannot start at
  all, and a tour abandoned after three deaths (`GATE: UNPROVEN`, exit 2, zero steps counted). The
  `tour-check` skill is updated to match — the walk no longer wants a hand-started `wrangler dev`,
  which drops the setup from three terminals to two, and the skill now says plainly that **no CI
  workflow runs this walk**; it is a local gate. The E2E suite is a different job that merely
  shares the same `wrangler dev`, which is why one upstream bug surfaces in both and reads as two
  unrelated problems.

- **CI's E2E suite was a coin-flip for the same wrangler crash.** The suite's other job, the one
  that _does_ run in CI: Playwright started `wrangler dev` once through its `webServer` config and
  never restarted it, so the crash above — a minute or two into a run — turned the API into a
  502 for every remaining spec in the shard. A clean run reported `529 passed`; an unlucky one
  reported a hundred failures with no code change between them, and `maxFailures: 10` existed only
  to stop a dead-worker shard grinding for 22 minutes before the job bound killed it.
  - **`frontend/scripts/serve-worker.mjs`** (new) is now the Worker's `webServer` command. It
    hands `wrangler dev` to the same `WorkerSupervisor` the tour gate uses (crash recovery only,
    no proactive recycling — there is no test boundary this process can see, so a scheduled
    restart would land under a running spec), stays alive as the server Playwright waits on, and
    brings wrangler back within a couple of seconds of each death. Its own SIGINT/SIGTERM cleanup
    kills wrangler's process group, so Playwright's teardown leaves nothing on the port.
  - **`playwright.config.ts`** points the Worker `webServer` at it (migrations still run first, now
    via `pnpm -C ../worker`), and CI retries go 1 -> 2: a spec caught in the few-second recovery
    gap fails, and its _immediate_ retry can land in the same gap before the restart finishes, so
    the second retry is what clears that residual. `maxFailures: 10` stays as an ordinary
    backstop, no longer the defence against the crash.
  - Verified locally on the real CI path (`CI=true`, the `@smoke` subset): the run took two real
    `wrangler exited (code 1)` crashes, at 5s and 49s, each recovered in ~1.3s, and finished
    `42 passed` with the single spec caught mid-recovery passing on retry — where before the first
    death would have failed every spec after it.

  Not fixed here: the crash itself is upstream in `wrangler dev` and there is no version to pin
  around it (a full writeup is under the tour-gate entry above). Surviving it is the only lever,
  and now both jobs that share the Worker do.

- **Delete-with-balance-reversal is now covered for income and for two-account transfers.**
  `DELETE /api/transactions/:id` reverses the row's effect on every account it touched and
  removes it in one `DB.batch` with the DELETE last, guarded by `unchangedSince` so a delete
  racing an edit either reverses the amount the row actually has or 409s. The suite proved
  that for an expense and for a legacy destination-only transfer; a normal two-account
  transfer was asserted on create only. That is the case with two balances to put back, and
  the one where a half-applied reversal is hardest to spot — each account still looks
  individually plausible on its own. Income was unpinned in the same way, and the reversal
  takes its sign from `tx.type`, so a flipped comparison would pass one direction and fail
  the other. `worker/test/transactions-balance.test.ts` now covers both, the transfer case
  asserting both balances and that the pair sums back to its pre-transaction total. Both
  passed against existing code — nothing was broken, it simply was not pinned.

## [5.12.0] — 2026-08-26

### Added

- **Monthly subscribers can move to annual billing from the plan grid.** The worker has been able
  to do this since the duplicate-subscription fix — `POST /api/billing/checkout` with a new
  `{ plan, interval }` moves the existing subscription onto the new price rather than opening a
  second one. The grid could not ASK for it: `mine()` in `BillingPlans.tsx` keyed on tier alone,
  and the tier either side of an interval switch is the same one, so a monthly subscriber who
  flipped the toggle to Annual still got "Manage subscription" and no way to act on what they
  were reading. The `expectedInterval` plumbing added alongside the interval status field existed
  for this case and could never fire from the UI.
  - `BillingPlans` takes `currentInterval`, fed from `billing()?.interval`. The Monthly/Annual
    toggle seeds from it **once**, in an effect rather than as an initial value — the status
    arrives after mount, and re-running the seed on every read would drag the toggle back exactly
    when someone is mid-click on the other option.
  - **Monthly -> annual only, deliberately.** It is a price increase, so Stripe prorates the
    difference onto the next invoice and nothing is given back; the card says so under the button.
    The reverse is a price decrease mid-period, which leaves a Stripe credit balance rather than a
    refund — a conversation, not a click. An annual subscriber looking at monthly gets a note
    pointing at support instead of a dead end. `BillingPlans.interval.test.tsx` pins the asymmetry,
    because the obvious "improvement" is to make it symmetric.
  - Nothing is offered when the interval is unknown (`null`): Free, a comped plan, or a row that
    predates migration 0025. Guessing monthly there would offer an annual switch to someone who
    might already be annual.
  - Manage stays reachable on the same card throughout — cancelling must never be crowded out by
    an upsell.

### Fixed

- **A first subscription now lands with its renewal date** (#486). A Checkout Session carries the
  tier but no period end, and for a first-time subscriber the event that does carry one is
  routinely lost: `customer.subscription.created/updated` matches on `stripe_customer_id`, which
  `checkout.session.completed` has only just written, so an event arriving first matches nothing —
  and one arriving second is often refused, because its `created` is frequently a second earlier
  than the session's and the ordering guard rejects anything older than the watermark the session
  just advanced. Prod's timeline was the second case exactly (subscription.updated 15:39:21,
  session 15:39:22). `plan_renews_at` stayed NULL and self-corrected a month later at the first
  renewal. The session branch now reads the subscription from Stripe once the link exists and
  writes with `COALESCE(column, ?)` — column first, so it can only fill a hole and never stamp on
  a value another event already got right, which is what makes it safe without an ordering guard.
  Best effort throughout: an unacked webhook is retried and the retry is swallowed by the
  idempotency ledger, so this must never throw.
- **The billing card offered a manage link that could only fail for granted plans.**
  `Settings.tsx` gated it on `plan !== 'free'` alone, so a comped account got
  "Manage or cancel your subscription" — while the plan card two inches below it correctly read
  "Granted — nothing to manage". A comped plan has no `stripe_customer_id`, so
  `POST /api/billing/portal` can only answer 400 "No billing account yet"; the only way to find
  that out was to click it. The predicate now lives in `core/billingActivation.ts` as
  `hasManageableSubscription`, pure and covered, and the status line's bottom margin follows the
  same condition so hiding the link does not leave a gap.
- **A monthly <-> annual switch announced itself before Stripe had moved anything.**
  `billingActivated` matched on tier alone, and an interval switch keeps the tier — which is
  already entitled — so the first poll matched and toasted "Switched to the X plan" immediately.
  `billingActivated` and `confirmBillingActivation` now take an optional `expectedInterval`, and
  `choosePlan` passes the interval it asked for. An absent interval on the row (a subscription
  predating migration 0025) means "cannot tell" rather than "wrong", so those never hang waiting
  for a field that will not arrive.

### Added

- **`/api/billing/status` returns `interval`.** `users.subscription_interval` has been written by
  the webhook since 0025 and read back by nothing, so the app could not say whether an account
  was on monthly or annual — and could not tell an interval switch from a no-op. The billing
  status line now says "billed monthly" / "billed annually", and `success_url` carries `interval`
  alongside `plan` so the checkout return is equally precise. Null for comped plans and for rows
  that predate the column.
- **`TokenOrbitLink`** (`components/TokenOrbitLink.tsx` + `.module.css`) — the manage action as an
  engraved pill with three of the product's tokens tracing slow circles around it. The tokens ride
  the button's own `border-box` via `offset-path`, so the orbit is the shape of the button and
  stays right at any label length or font size; nothing is measured in JS and there is no path to
  re-cut when the copy changes. Three sizes at three periods (9s / 11s / 13s) rather than evenly
  matched dots at even spacing, which would read as a loading spinner. Hover tightens and
  brightens them; the busy state pulls all three to a 1.6s sweep so the same tokens report the
  redirect. Behind `@supports (offset-path: border-box)` — without it the tokens are hidden
  entirely, since a dot that cannot follow the path would pile up at the pill's top-left corner.
  `prefers-reduced-motion` parks them at three points around the rim and stops the orbit.
  Covered by `TokenOrbitLink.test.tsx`, which pins the case worth pinning: `.t1` is declared
  ONLY inside the nested `@media (prefers-reduced-motion) > @supports` block, so if the CSS
  modules transform did not export a local for it, `styles.t1` would be `undefined` and that
  token would render `class="token undefined"` — no crash, no failing build, one token silently
  unstyled. It does export it (`_t1_ff23fe`), and the test now says so.

### Changed

- **One Stripe API version, pinned everywhere and matched to the webhook endpoint** (#487).
  `STRIPE_API_VERSION` had sat on `2024-06-20` while the prod endpoint sent `2026-06-24.dahlia` —
  four breaking releases apart, with nothing enforcing or noticing the gap. Moved to
  `worker/src/stripe.ts` so "every call we make is pinned" is checkable by grepping the import
  rather than by reading each call site, and `DELETE /v1/customers/{id}` in `routes/account.ts`
  is pinned too — it was the one call sending no version header at all, silently riding the
  account default. Of everything acacia/basil/clover/dahlia broke, exactly two reach this worker:
  basil moved `current_period_end` onto the subscription item (both readers already took the item
  first), and clover made flexible billing mode the default for newly created subscriptions,
  which changes how prorations are calculated — the one live behavioural difference, since every
  tier change sends `proration_behavior=create_prorations`. The subscription branch now logs the
  sending version when an entitled event carries no period end in either shape, as a tripwire for
  the next drift.
- **READMEs brought back in line with what ships** (#485). `worker/README.md` still opened with
  "Not live yet" and claimed there was no billing flow; `README.md` told contributors to clone
  `finance-manager`, which only worked via GitHub's rename redirect; `docs/README.md` had three
  links that 404 and a spec table that had drifted in both directions. Verified by resolving every
  relative link against the filesystem and diffing both spec tables against `docs/specs/*/`.
- **The prod-update skill gained a real migration-rehearsal recipe** (#477).

- **Worker dependencies bumped to their current releases**, and Dependabot taught not to hand
  us the same broken PRs again. `hono` 4.6.0 -> 4.13.4, `postal-mime` 2.7.5 -> 3.0.0,
  `@cloudflare/workers-types` 4 -> 5, `@cloudflare/vitest-pool-workers` 0.17.0 -> 0.22.0,
  `vitest` 4.1.9 -> 4.1.11. `wrangler` deliberately stays at 4.126.0.
  - Landed as one commit rather than the five PRs Dependabot opened (#467, #468, #470, #471),
    because every one of them failed CI the same way: Dependabot rewrote `worker/package.json`
    and left `worker/pnpm-lock.yaml` untouched, so `pnpm install --frozen-lockfile
--ignore-workspace` refused each with `ERR_PNPM_OUTDATED_LOCKFILE`. Not a stale snapshot —
    an explicit `@dependabot recreate` produced the same manifest-only diff. `worker/` is not
    listed in `pnpm-workspace.yaml`, so its standalone lockfile is not one Dependabot's pnpm
    updater manages. `.github/dependabot.yml` now documents the drill and groups all worker
    updates into a single PR, since each one costs that manual lockfile step.
  - `postal-mime` 3 is a major on a path with **no test coverage**: the suite covers
    `parseAttachment` but never `PostalMime.parse`, so 488 green tests proved nothing about it.
    Checked by hand instead — `email.attachments` is still `Attachment[]`, and the three fields
    `import-email.ts` reads (`filename`, `mimeType`, `content`) are unchanged. v3 types `content`
    as `ArrayBuffer | Uint8Array | string`; `toBytes` already handles all three arms explicitly.
  - `@cloudflare/workers-types` 4 -> 5 is clean under `tsc --noEmit`.
- **GitHub Actions bumped past several majors** (#462-#466): `actions/checkout`,
  `actions/setup-node`, `actions/upload-artifact` 4 -> 7, `actions/github-script` 7 -> 9,
  `cloudflare/wrangler-action` 3 -> 4. The artifact/checkout/setup-node majors are Node-runtime
  bumps with no behavioural change, which matters because `upload-artifact` carries the
  pre-migration D1 backup and `deploy-worker.yml` never runs on a PR — green PR CI does not
  cover it. `github-script` v9 breaks `require('@actions/github')`; we use the injected globals
  and Node builtins only. `wrangler-action` v4's one breaking change is defaulting to wrangler
  v4, which our explicit `wranglerVersion` overrides.
- **TypeScript 7 held back** (#469, #474 closed). `typescript-eslint` 8.x crashes on it
  (`Cannot read properties of undefined (reading 'FunctionType')`) and `tsc` rejects our own
  config: `baseUrl` is removed in 7 and every `paths` entry is non-relative. That is a
  migration, not a bump. Pinned via `ignore` in `dependabot.yml` with the reason recorded.

- **Root and frontend dev tooling bumped to current** (#472, #475, #476 landed together):
  `@playwright/test`/`playwright` 1.59.1 -> 1.62.1, `typescript-eslint` and both
  `@typescript-eslint/*` 8.58.2 -> 8.67.0, `vite` 8.0.9 -> 8.2.2, `vitest` -> 4.1.11,
  `prettier` 3.8.3 -> 3.9.6, `eslint-plugin-solid` 0.14.5 -> 0.16.0, `eslint-plugin-sonarjs`
  4.1.0 -> 4.2.0, `eslint-plugin-simple-import-sort` 12.1.1 -> **14.0.0**, `@squoosh/lib`
  0.3.1 -> 0.5.3, `@fontsource/fraunces` 5.2.9 -> 5.3.0, plus assorted patches.
  - Three Dependabot PRs rather than one because they were raised separately, and each of the
    last two conflicted with whichever merged first on `pnpm-lock.yaml`. Landed as one branch
    with the lockfile resolved once.
  - Two of the new linter versions found real things, and both are fixed here rather than
    suppressed:
    - `simple-import-sort` 14 changed its ordering, which `frontend/src/features/Dashboard.tsx`
      violated. Autofixed.
    - `sonarjs` 4.2.0 added `no-fixed-wait-in-tests`, which caught the
      `page.waitForTimeout(1200)` in `frontend/tests-shots/pwa-shots.spec.ts` — a guess at how
      long Chart.js needs for its first draw. Replaced with the condition that guess was
      standing in for: the init script wraps `requestAnimationFrame` to record when a frame
      callback last ran, and the shot waits for 400ms of no frames. Faster when charts settle
      early, correct when they take longer than 1200ms, and `.catch(() => {})` so a view that
      animates forever degrades to an early screenshot instead of failing the run.
  - `frontend/vitest.config.ts` uses `import.meta.dirname` instead of `__dirname`: Vite 8.2
    warns that `configLoader: 'native'`, planned as a future default, does not support it.
  - Prettier 3.9.6 reformats seven existing files. Folded in here, since this is the commit
    that introduces that prettier — otherwise the next person to touch `period.ts` gets the
    churn in their diff. CI does not check formatting, so this was drift either way.

## [5.11.0] — 2026-08-25

### Added

- **Update notices carry an action; the toast stack moved top-right** (`frontend/src/core/toastStore.ts`, `frontend/src/components/ToastContainer.tsx`, `Toast.module.css`, `frontend/src/core/appVersion.ts`, `frontend/src/core/api.ts`). `ToastItem` gains `title`, `action` and `channel`; `ToastOptions` gains `durationMs`, with per-type defaults (info/success 5s, warning 8s, error 10s) and a non-finite value falling back to the default rather than scheduling `setTimeout(NaN)`. `MAX_TOASTS = 4` drops the oldest. Stored items pick their fields explicitly instead of spreading options, so `durationMs` does not leak onto the item. New `removeToast`, `removeToastsByChannel` and `hasToastOnChannel` share a timer map, so evicting a toast cancels its pending dismissal instead of leaving a timer to fire against an id that is gone. `ToastContainer` renders a per-type icon, `role="alert"` for errors and `role="status"` otherwise, the title as a coloured inline prefix, and the action button. `appVersion.ts` adds `announceUpdate()` — channel `app-update`, 60s, Reload wired to `reloadToLatest` — which re-announces on a later poll only once the previous notice has expired, and clears the channel on rollback.
- **`userIsMidEntry(doc)` gates the hashchange auto-reload** (`frontend/src/core/appVersion.ts`). The safe-moment reload now waits out a focused text control and any _open_ dialog. "Open" is decided by computed `pointer-events !== 'none'`, because `CommandBar` and `GuidedOrbit` keep `role="dialog"` nodes mounted permanently — a naive presence check was true on every page and disabled auto-reload outright. `NON_ENTRY_INPUT_TYPES` excludes checkboxes, radios and the rest, whose focus is a resting state rather than mid-entry.
- **Android install hint** (`packages/pwa-kit/src/install.ts`, `frontend/src/components/InstallAppButton.tsx`). `needsAndroidInstallHint()` plus a shared `hintEligible()` gate and a `promptSeen` signal that outlives the event's consumption, so the hint stays suppressed on any session where `beforeinstallprompt` fired. Android WebViews (`; wv)` in the UA) are excluded — they cannot install. `InstallAppButton` flattens the nested `Show` fallbacks into one `<Switch>` with prompt → iOS hint → Android hint priority.

### Fixed

- **Every tier switch created a second subscription** (`worker/src/routes/billing.ts`, `worker/migrations/0026_stripe_subscription_id.sql`, `frontend/src/features/Settings.tsx`, `frontend/src/components/BillingPlans.tsx`). `POST /api/billing/checkout` built a Checkout Session on every click, and `mode: subscription` creates a new subscription each time — Stripe permits one customer to hold several, so nothing ever refused. Basic → Advanced → Basic on dev left **three live subscriptions on one customer**, all billing the same card, while `users` showed whichever webhook landed last. Worse, `customer.subscription.deleted` matched on `stripe_customer_id` alone and dropped the account to `free` unconditionally, so cancelling any one of several meant losing access while the others kept charging. Checkout now asks Stripe what the customer holds (`liveSubscriptions`, `status=all` filtered through `ENTITLED_STATUSES`, so `trialing` and `past_due` count); if something entitles them the request is a change — `POST subscriptions/{id}` replacing the existing item's price via `items[0][id]`, not appending a second item, with `proration_behavior=create_prorations` so the difference lands on the next invoice rather than raising one that could demand SCA with nowhere to send anyone. It answers `{ url: null, changed: true }` and the page never leaves. It asks Stripe rather than our own column because the accounts most likely to carry strays are the ones predating the column, and a failed lookup fails the request: not knowing what exists is never a reason to create another one. Migration 0026 adds nullable `users.stripe_subscription_id`; entitlement-removing events are ignored when they concern a subscription the row is not tracking, and when they concern the tracked one the handler moves the account onto a surviving live subscription rather than to Free. `NULL` tracks nothing and behaves exactly as before, so rows predating the migration keep working and fill the column in on their next event. The metadata is rewritten alongside the price — `customer.subscription.updated` reads the tier back off it, and a stale value would re-apply the tier just left. Covered by `worker/test/billing-single-subscription.test.ts` and `worker/test/billing-webhook-strays.test.ts`.
  - Does **not** clean up duplicates already out there — that is a refund decision belonging in the Stripe dashboard, where the invoices are visible. Affected customers keep paying twice until someone acts.
- **Choosing a plan after cancelling kept the cancellation** (`worker/src/routes/billing.ts`, `frontend/src/features/Settings.tsx`). Cancel, think better of it, pick a different tier, and the subscription carried `cancel_at_period_end` through the price change: charged for one more period on the tier just chosen, then dropped to Free, with "Your Advanced plan is canceled" sitting under the upgrade the person had just made. Choosing a paid plan is asking to be billed for it, so the switch now sends `cancel_at_period_end=false` alongside the new price — and only when there is a cancellation to lift, so an ordinary change makes no write nobody asked for. Stripe's own portal keeps the cancellation through a price change too, but it has a Renew button to undo it and this grid does not, so a cancelled subscriber had no way back except through Stripe. The same-tier case stops answering "you already have that plan": asking for the plan that is about to end is asking to keep it. The response carries `resumed` so Settings can say so rather than leaving somebody to reload and check.
- **The plan grid froze at first paint** (`frontend/src/components/BillingPlans.tsx`). `const mine = isCurrent(p.id)` inside `<For>` — the callback runs once per item, so the const froze at whatever the plan was on first render, which before `/api/billing/status` answers is `free`. Hence the "YOUR PLAN" border staying on Free, an Upgrade button on the tier already being paid for, and the status line one paragraph above correctly saying otherwise. Switching settings tabs "fixed" it by remounting. Now an accessor, like `price` and `per` beside it already were. Covered by `frontend/src/components/__tests__/BillingPlans.reactivity.test.tsx`.
- **The new plan needed a manual reload to appear** (`frontend/src/core/billingActivation.ts`, `frontend/src/features/Settings.tsx`, `worker/src/routes/billing.ts`). Stripe redirects to `/?billing=success` the instant payment succeeds, but the plan is written by `checkout.session.completed`, which arrives out of band — measured at ~3s on dev. Settings read `/api/billing/status` once in `onMount` and so raced that webhook and normally lost, leaving the billing card on Free; the same branch toasted "Subscription activated." before reading anything back. `success_url` now carries the tier and the page re-reads on a backoff (600ms..6s, ~17s total) until that tier reaches an entitled status — `active`, `trialing` or `past_due`, matching `isEntitled` in the worker, since `past_due` is a dunning grace window and the page must not show Free to someone who still has access. The tier travels in the URL rather than being inferred from a baseline because a checkout return is a fresh page load: comparing against the first value read is wrong exactly where it matters, since Advanced → Ultimate reads `advanced` on the first poll, which is the tier being left. A timeout says payment was received and the plan will appear shortly — Stripe took the money either way, so it is "not seen yet", never "failed". Generalised by the tier-switch work above, which waits on our own webhook instead of Stripe and wants different wording.
- **Checkout 400'd for every account with a Stripe customer** (`worker/src/routes/billing.ts`). The Session already set `automatic_tax` and `tax_id_collection`; Stripe refuses a Session combining those two with an _attached existing customer_ unless it also sends `customer_update[name]=auto` and `customer_update[address]=auto`. Only accounts with a `stripe_customer_id` take the `params.customer` branch, so first-time checkout — which takes the `customer_email` branch — was unaffected and the failure was invisible in testing. Both params are now set on the `customer` branch. Covered by `worker/test/billing-checkout-params.test.ts`.
- **Stripe error text no longer reaches the client verbatim** (`worker/src/routes/billing.ts`). `stripePost`'s handler logs a structured line (`type`, `code`, `param`, `message`, Stripe's `request-id`) and returns Stripe's own wording only for `card_error` as a 402. Anything else is a 502 whose text depends on the upstream status: a Stripe 4xx is permanent and says it has been logged our side, a 5xx keeps "try again shortly".
- **Subscription interval is recorded** (`worker/migrations/0025_subscription_interval.sql`, `worker/src/routes/billing.ts`). Nullable `users.subscription_interval`. Checkout stamps `metadata[interval]` and `subscription_data[metadata][interval]`; `intervalForPrice()` resolves monthly-vs-annual from the Price id as a webhook fallback, so subscriptions predating this backfill on their next `customer.subscription.*` event. `checkout.session.completed` COALESCEs the column (null = unknown, keep what is there) while `applySubscription` writes through (null = clear it); cancellation clears it alongside the plan. Covered by `worker/test/billing-webhook-interval.test.ts`.
- **A comped plan offered billing controls that could not work** (`frontend/src/features/Settings.tsx`, `frontend/src/components/BillingPlans.tsx`). The portal route 400s when there is no Stripe customer to manage. Settings adds a `status === 'comped'` billing-summary branch and passes a `comped` prop that swaps Manage-billing for a "Granted — nothing to manage" label. Covered by `frontend/src/components/__tests__/BillingPlans.gate.test.tsx`.
- **The delete confirm dialog closed before the delete landed** (`frontend/src/core/confirmStore.ts`, `frontend/src/components/ConfirmDialog.tsx`, `frontend/src/features/Transactions.tsx`, `frontend/src/core/storage/handlers/transactions.ts`). `ConfirmRequest` gains `busy`, `stalled`, `progress` and `error`, and an optional `onConfirm: ConfirmWork` — a `(report) => Promise<void>`. `acceptConfirm()` runs the work, patches progress as it reports, resolves on success, and holds the dialog with an error banner on rejection. `finish()` is split out from the guarded `resolveConfirm` precisely because it must bypass the busy guard, which otherwise refuses to close the dialog it is meant to close. `STALL_GRACE_MS = 10_000` flips `stalled` so Cancel becomes Close: review found the first version guarded _every_ exit at once — both buttons disabled, overlay guarded, no Escape handler, and no timeout or `AbortController` anywhere in the request path — so a never-settling socket or a blocked IndexedDB open left an undismissable `z-index: 5000` overlay with page reload as the only recovery. An empty `Error.message` falls back to a generic sentence. `ConfirmDialog` renders `<Index>` rather than `<For>`, since a progress patch replaces the request object and `<For>` (keyed by reference) would rebuild the whole dialog on every tick; it drops its own label because `OrbitSpinner` already renders `label` visibly.
- **Deleting refetched the entire profile** (`frontend/src/features/Transactions.tsx`). `refreshTransactions()` calls `api.getTransactions()` with no arguments and the worker appends no `LIMIT`, so every delete refetched every transaction plus a tags join and a `COUNT(*)` — which is why it was fast for small datasets and slow for the customer who reported it. Both handlers now drop rows from local state with `setTransactions(prev => prev.filter(...))`; the refetch is kept on the error path only, where the local state is no longer trustworthy. Single delete treats a 404 as success, otherwise "Try again" is unwinnable after a lost response.
- **The bulk selection kept ids for rows that no longer existed** (`frontend/src/features/Transactions.tsx`). `handleDeleteTransaction` dropped the row from `transactions()` but never from `selectedTransactions()`, so ticking a row and deleting it with its own row-level button left the bar reading "1 selected" over a table that no longer held it, and the next bulk action posted an id the server had already deleted — the worker skips it and the serverless path fails its ownership check, so nothing corrupts, but the action silently under-applies. Pre-existing, not from #449: the `refreshTransactions()` that replaced did not clear the selection either. Fixed with one `createEffect` intersecting the selection against the ids present in `transactions()`, rather than a line at the delete call site, because the refetch paths cannot unselect anything themselves — `refetchOnActive('transactions', …, refreshTransactions)` swaps the whole list on a profile switch while the keep-alive host leaves the page mounted, so selecting rows and switching profile left ids from the previous profile in the bar. Deliberately intersected against `transactions()` and **not** `filteredTransactions()`: filtering here is a derived memo, so a row hidden by a filter or sitting on another page stays selected, which is what makes selecting across pages and acting on the lot work. The functional setter form does not track `selectedTransactions`, and returning `prev` unchanged keeps the array reference, so there is no feedback loop and no notify in the common case. Covered by `frontend/src/features/__tests__/transactionsSelection.test.tsx`.
- **Serverless bulk delete opened one IndexedDB transaction per row** (`frontend/src/core/storage/handlers/transactions.ts`). Now deduplicates ids and calls the adapter's `bulkDeleteTransactions` once. The old per-id loop skipped repeats while the up-front ownership check counted them, so `deleted` could exceed what was removed.
- **The import preview rejected every transfer into an account it was about to create** (`worker/src/routes/imports.ts`, `frontend/src/core/storage/handlers/importFlow.ts`). Accounts are inserted only when the run is not a dry run, and `accountIdMap` learns new ids only from the `loadAccounts()` that follows that insert — so during a preview the map held existing accounts only, and every transfer naming a pending account produced `no account named "X" (Means of Payment, the source)`. Reported from production as 300+ rejected rows on a 5183-row first import. Both paths now seed the to-be-created accounts into `accountIdMap` when `dryRun` is set, with placeholder ids counting down from `Number.MAX_SAFE_INTEGER`: distinct, so the "both sides resolve to the same account" check still fires, and positive, because the shared invariant rejects non-positive account ids. A dry run inserts nothing, so no placeholder is ever persisted. A preview with nothing approved still rejects, and still names the side and the value. Covered by `worker/test/import-transfer-accounts.test.ts`.
- **The crash modal reloaded straight back into the dead build** (`frontend/src/components/ErrorBoundary.tsx`, `frontend/src/core/bootRecovery.ts`). `window.location.reload()` is re-served the crashed build from the service worker's precache; it is now `reloadToLatest()`. `bootRecovery` adds a `recoveryInFlight` signal with a 10s deadline (`isChunkRecoveryInFlight()`), and both global handlers route through a shared `escalate()` that suppresses chunk errors while recovery is in flight, with the render fallback wrapped in `<Show when={!isChunkRecoveryInFlight()}>` — so the modal stops flashing over a page that is already quietly recovering. `vite:preloadError` is `preventDefault`ed only when a reload will actually follow: a prevented event makes Vite resolve the import as `undefined`, which surfaces later as an unclassifiable TypeError.

- **The spotlight tour claimed ArrowRight/ArrowLeft/Enter unconditionally** (`frontend/src/core/spotlightStore.ts`, `frontend/src/components/Spotlight.tsx`, `frontend/src/App.tsx`). The overlay is `pointer-events: none`, so the page underneath stays fully live while a tour runs, but the window `keydown` handler had no focus check, no modifier check and no `preventDefault`. Three consequences, all reachable during any tour: ← pressed to fix a typo in a focused field moved the caret _and_ stepped the tour back; Enter on the tour's own Next button activated the button _and_ advanced, so one press skipped two steps; and every ArrowRight also reached `App`'s period stepper, which had no `spotlightActive()` guard, so the focus period drifted a month per step and the user left the tour on a different period than they entered it. The decision now lives in `tourKeyAction`, pure and unit-tested, and the component asks `isEditableTarget` from `core/domFocus` — the predicate extracted just above, whose module header already claimed every global key handler needed it; this was the one still carrying no check at all. `includeResting`, because ←/→ are exactly the keys a range input and a radio group drive themselves. Escape stays exempt deliberately: someone who wants out of a tour has to be able to leave from wherever they are, including mid-typing.
  - The guard then took Enter away from every _other_ button, since `isEditableTarget` answers false for a `<button>`: tab to "End Tour", press Enter, and the tour stepped forward instead of closing — as did "Back". Both worked before the guard, because nothing was prevented and the button's own activation still ran. `isActivatableTarget` (`core/domFocus.ts`) now covers what activates itself on Enter — `button`, `a[href]`, `[role=button|link]`; `input[type=button|submit|reset]` is already covered by `includeResting`, the only mode a caller guarding Enter would use. Arrows stay the tour's, since a button does not use them. Caught reviewing the release range, not from a report — Space still activates the buttons, which is likely why it went unnoticed.

### Changed

- **The worker's toolchain is pinned and reproducible** (`worker/package.json`, `worker/pnpm-lock.yaml`, `worker/.gitignore`, `.github/workflows/e2e.yml`, `.github/workflows/deploy-worker.yml`, `.github/dependabot.yml`). `worker/` is not a workspace member, and its lockfile was gitignored from the scaffold days ("deps installed fresh"), with `wrangler` at `^4.0.0`. So both CI jobs installed `--no-frozen-lockfile` and resolved the toolchain afresh every run: CI never ran the wrangler anyone had tested locally, a `wrangler dev` crash could not be told from a code change because the version moved underneath the suite, and — the part that matters most — **every prod deploy bundled whatever npm served that morning**, which is neither reproducible nor rollback-able. Note where that bites: the deploy CLI itself was never the exposure, because `wrangler-action@v3` pins `wranglerVersion: '4.106.0'` on the backup, migrate and deploy steps. What floated into production was the `pnpm install` that `wrangler deploy` bundles FROM — `hono` (43 imports; the entire HTTP and auth layer), `zod`, `pdf-lib`, `postal-mime` and `xlsx`. Those are not dev tooling. They run on every request and handle user data, and they were resolved unreviewed and integrity-unchecked on each deploy. The lockfile is now committed (209 resolutions, integrity-hashed, so a republished or tampered tarball is refused rather than installed), `wrangler` is pinned exactly at 4.126.0 to match `vitest` and `@cloudflare/vitest-pool-workers` which were already exact, and both workflows use `--frozen-lockfile`. `deploy-worker.yml`'s header comment had claimed it installed "against worker/pnpm-lock.yaml" all along; it is true now.
  - The counter-argument was security — leave it floating so an urgent fix arrives on its own. It does not survive contact: floating IS the supply-chain exposure (unreviewed, integrity-unchecked downloads straight into a deploy pipeline is the path a hijacked or republished package takes), and nothing was watching for advisories in the first place — there was no `dependabot.yml` in the repo at all, so new versions arrived silently and untested. The dev-tool-versus-runtime split matters here: a CVE in wrangler threatens CI runners rather than user data, but `hono` and friends are not wrangler. `.github/dependabot.yml` closes the gap for the workspace root, `worker/`, and the GitHub Actions themselves (a compromised action runs with the workflow's token). **Security updates are raised as soon as an advisory lands regardless of the weekly cadence**, so pinning surfaces fixes faster and more visibly than floating did, because a human is actually told.
  - Left alone deliberately: `wrangler-action`'s `wranglerVersion: '4.106.0'` now differs from the 4.126.0 in `package.json`, so the CLI that applies migrations to prod is not the one the tests ran against. Aligning them changes the production deploy path and cannot be rehearsed without deploying, which is not a thing to do in the same patch as a lockfile — worth its own PR against a quiet main.
  - `wrangler` minors and majors are on the ignore list: it ships a new minor most weeks, each carrying a different miniflare, and an unattended bump is exactly how a dev server that crashes mid-run reaches main. Patches and advisories still come through.
  - This does **not** fix the intermittent `wrangler dev` crash on the E2E job (`Error inside ProxyWorker` → `cause: Network connection lost.`, from miniflare's loopback fetch service, killing the server mid-run). That crash was observed on 4.125.0 at 17:44 and on 4.126.0 — which was published at 19:13 the same day — so it spans versions and is not a regression in either. Pinning makes it _diagnosable_: the toolchain is finally a fixed variable, so the next occurrence can be bisected instead of guessed at. Every recent wrangler 4.x depends on a `-alpha` miniflare; that is Cloudflare's normal channel for the miniflare 5 line, not a prerelease pulled in by accident.

- **One shared focus predicate behind the global key guards** (`frontend/src/core/domFocus.ts`, `frontend/src/App.tsx`, `frontend/src/components/GuidedOrbit.tsx`, `frontend/src/core/appVersion.ts`). New `isEditableTarget` consolidates four drifted copies of the "is focus in an editable control" check. `GuidedOrbit`'s copy had omitted `SELECT`; only `appVersion`'s knew that a checkbox keeps focus long after the click. `userIsMidEntry` keeps its own open-dialog scan, which is specific to the deploy watcher. The period stepper passes `includeResting` because ←/→ are owned by a focused `RangeField` slider (`RetirementPlanner`), where the narrower mid-entry semantics would let one keypress both drag the slider and step the period. Extraction surfaced a bug it also introduced: `isContentEditable` is typed `boolean` but reads back `undefined` in jsdom, so the function returned `undefined` despite its `: boolean` signature. The attribute fallback is gated on `typeof el.isContentEditable === 'boolean'`, since in a real browser it was overriding an authoritative `false`, and it matches lowercased keywords — `contenteditable` is a case-insensitive enumerated attribute whose invalid values mean NOT editable, so a focused `<div contenteditable="FALSE">` read as editable and would veto both shortcuts and the auto-reload while it held focus. `frontend/src/core/__tests__/domFocus.test.ts` asserts through `document.activeElement` rather than held element references, which is what let the original suite pass vacuously.
- **Removed the dead `SettingsDialog` and `Modal` components** (`frontend/src/components/SettingsDialog.tsx`, `SettingsDialog.module.css`, `Modal.tsx`, `Modal.module.css`; 826 lines). `SettingsDialog` had no importers anywhere in `frontend/src`, and the generic `Modal`'s only importer was that dead `SettingsDialog`; both were flagged by the 2026-07-23 code-and-data-integrity audit. `Modal` was unsafe to adopt as it stood — `if (!props.isOpen) return null` sat in the component body, so Solid read the prop non-reactively and evaluated `isOpen` exactly once at mount — and was deleted rather than repaired with a `<Show>`. `ConfirmButton`, `SettingsDialog`'s other local import, stays: fifteen other importers. Also drops a stale comment in `worker/src/routes/settings.ts` naming `SettingsDialog` as a caller of the storage-mode endpoints.
- **The worker suite got a timeout that fits what it does** (`worker/vitest.config.ts`). `session-lockout > lets the real owner back in once they get it right` hit vitest's 5s default on main, on a commit whose two earlier runs of the same job passed. That default assumes a pure unit test; nothing in `worker/test` is one — every file boots its own workerd and applies the migrations, and the auth tests run PBKDF2 at 100,000 iterations per login (`worker/src/auth.ts`), twenty of them in that test. It takes ~274ms locally, so an 18x stall is contention rather than a slow runner: the failing run reported 112s of setup against 90s of wall clock, and locally the same suite reports 739s against 45s — 16x oversubscribed — so files boot workerd in parallel and a CPU-bound test scheduled into a burst of those startups is starved of the runner's 4 shared vCPUs. `testTimeout: 20_000` is ~70x the slowest test's real cost, so a genuine hang still fails, on being hung rather than on being unlucky.

## [5.10.1] — 2026-08-25

### Fixed

- **A first import rejected every transfer row** (`worker/src/routes/imports.ts`, `frontend/src/core/storage/handlers/importFlow.ts`, `frontend/src/features/import/importFlow.ts`). A transfer's `account_id` resolves from the Means-of-Payment column and its `transfer_account_id` from Category — but account creation was driven entirely by `categoryTypes`, a map built from the CATEGORY column's distinct values, and the preview's `new_accounts` scan read only that column too. Means-of-Payment values were enumerated nowhere, classified nowhere, offered nowhere. On a profile with no accounts yet — which is what onboarding is — every transfer row failed the shared invariant and was rejected; the reported sheet had 341 of them.
  - Both `new_accounts` scans (worker and serverless) now read both columns. A Means-of-Payment value qualifies unconditionally: it is the account the money moved from, by definition of the column. A Category value qualifies when marked 'account' as before, or when the row's own `type` says `transfer` — there is no reading of "transfer to Groceries" that makes Groceries a category, and a first-time import has no way to have marked anything yet.
  - The mapping step (`detectAccountValues`) enumerates the same set and seeds `categoryTypes` with them as 'account', after the keyword classifier so they win over any guess; an explicit user choice still wins over both (`?? 'account'` fills gaps only). `applySavedMapping` gets the same treatment on BOTH branches — a mapping saved before this fix has no entry for any Means-of-Payment value, and restoring it verbatim would keep every transfer unresolvable for exactly the people who had already set the source up.
  - The mapping table renders `mappingValues()` — the category values plus the account-by-construction ones — rather than `detectCategories()` alone. Without the union the Means-of-Payment accounts were created invisibly: real accounts, never listed in the table, so no starting balance, no date, and no way to opt out. Categories keep their order; the extras append after.
  - The rejection now names the side and quotes the value: `no account named "Erste Current" (Means of Payment, the source); no account named "Revolut" (Category, the destination)`. The invariant lives in `shared/` and only sees ids, so the naming happens where the names are, in both import paths, self-transfer case included.
  - Tests: 3 worker (`worker/test/import-transfer-accounts.test.ts`) + 3 serverless (`importFlow.transferResolution.test.ts`), the same three scenarios each — the preview offers both sides, the rejection names the failing value, and the row imports once both are approved, with both legs linked and distinct. Confirmed red against the pre-fix code: the preview offered `[]`, then `['erste current']` without the transfer-destination rule.

### Changed

- **Rules-editor confirmation moved beside its button; success banners auto-dismiss and clear on navigation** (`frontend/src/features/import/BankRulesEditor.tsx`, `importFlow.ts`, `Import.module.css`). `saveBankRules`/`resetBankRules` set the global `resultMessage`, which renders at the top of the page/panel — the editor sits far down a scrolling step, so on a phone the confirmation appeared a full screen above the click and was never seen. The editor now owns an inline confirmation (`role="status"`, check icon, 4s, timer cleaned up on unmount) rendered in the same flex row as the buttons, and the flow no longer routes those two actions to the banner at all.
  - The banner itself never cleared: "Preview recalculated from your rules." was still sitting there on the NEXT step, which reads as a stuck page, not a confirmation. Success messages now go through `announceResult` (6s auto-dismiss) and `goToMapping`/`goToPreview` clear any banner on entry. Errors are untouched — they stay until acted on.
  - Tests: 3 in `BankRulesEditor.confirmation.test.tsx` — beside-the-button placement, self-dismissal under fake timers, and a save-after-reset keeping the newer message on the newer clock.
- **The "Expected columns" table matched neither the importer nor itself** (`frontend/src/features/import/ImportDataEntry.tsx`). It listed Date and Description as required. Neither is: only Amount hard-fails a row (`checkImportRowNumbers`), a missing date imports as today and is flagged (`MISSING_DATE_WARNING`), and a blank description imports outright — a contract the worker pins in `import-blank-description.test.ts` because a stricter local rule once silently dropped 291 rows. The header is now "Sample (default when missing)" and every optional column with non-obvious absence behaviour says it in parentheses: Currency → base currency from Settings, Type → from the amount's sign, Amount Local → same as Amount, Category → uncategorized / a transfer's destination account, Means of Payment → the account the money left.
  - Tests: 3 in `expectedColumnsTable.test.ts` — only Amount may claim Required, the table's column set equals the downloadable template's `TEMPLATE_HEADER`, and the columns with defaults must state them.
- **Auto Categorize rebuilt around the rows that actually reach it** (`frontend/src/components/AutoCategorizeModal.tsx`, `features/Transactions.tsx`). Every uncategorized row comes from an import — the app will not create one — so the person looking at the list did not type these rows in, and a bare description was unidentifiable. The reported experience: "bunch of transactions I don't know what they are (no amount, date metadata etc, from/to accounts)".
  - The modal's transaction type carried only `{ id, description }` even though the host was already passing full `Transaction` objects; the row now renders date, signed amount (`−` for expense, coloured both ways, `tabular-nums`) and the account line, `Erste Current → Revolut` for a transfer, via a host-supplied `accountName` resolver.
  - A row with no mapping match gets a category `<select>` (filtered to the row's own type where known — an expense is not offered Salary), so "no suggestion" is no longer a dead end. `Select all matches` stages every suggested row at once.
  - Staging and applying were entangled: the row's `+` called `onApply` immediately AND `applyAll` called it again for every staged row — a double write per row, and a footer label ("Apply N") that described neither. Staging is now local state; `Apply N` is the only writer, sequential on purpose, with a new `onApplied` fired once so the host refetches once instead of after every row (the old handler reloaded the entire transaction list per application — "Apply 50" was 50 full refetches).
  - `uncategorizedTransactions` in `Transactions.tsx` now excludes transfers: a transfer has no category by design, so they filled the modal with rows that could not and should not be categorized.
  - Tests: 5 in `components/__tests__/AutoCategorizeModal.test.tsx` — the metadata line, the manual pick (and its type filter), a manual pick counting toward Apply, stage-then-apply writing each row once with one `onApplied`, and select-all-matches.
- **Onboarding: the footer button carries its own progress, and the panel scrolls to the work** (`frontend/src/components/onboarding/OnboardingWizard.tsx`, `Onboarding.module.css`). The processing spinner and the import summary render at the top of the wizard body; with a 5000-row preview the user is a whole table below, so "Import selected" looked like it did nothing. `FooterAction` gained `busy` — the primary button disables, shows an inline spinner and switches label ("Importing…", "Building the preview…", "Processing…", "Adding…") — and every long-running footer action first scrolls the body back to the top (`showTheWork`). Spinner respects `prefers-reduced-motion`.
- **Onboarding: one primary action on the subscriptions step** (`frontend/src/components/SubscriptionScan.tsx`, `OnboardingWizard.tsx`). The scan panel's own "Add N" sat mid-panel while the footer's "Continue" silently did not add. `SubscriptionScanPanel` gained `expose` (hands the host `chosenCount` / `submitting` / `addSelected`, which now resolves with how many were created) and `hideAddButton`; the wizard folds both into the footer: "Add 2 subscriptions & continue" when something is selected, "Continue" otherwise. The standalone Bills modal keeps its own button — `hideAddButton` is opt-in.
  - `tests/onboarding.spec.ts` asserts the in-panel button is GONE in the wizard and the unified label adds and advances in one click.

### Tooling

- **The tour walk fails fast when the page never renders.** `walk-tours.mjs` polled the sidebar button with an unbounded `boundingBox()` — on a page that never mounted (an intermittent dev-stack flake), each poll waited the 30s default and a bounded-looking retry loop became twenty minutes of silent hang until `timeout` killed it, reporting "browser has been closed" from the kill rather than anything about the page. The poll is bounded at 1s now, and the drawer failure names the URL, whether the button was attached at all, and saves a screenshot.

## [5.10.0] — 2026-08-24

### Added

- **A sticky period bar, and the `overflow-x` that had been quietly disabling `position: sticky` app-wide** (`frontend/src/core/uiPrefs.ts`, `components/PeriodBar.tsx`, `PeriodBar.module.css`, `components/Layout.module.css`). The month control is how you change period, and on a long page — Budgets above all — it scrolls away exactly when the numbers being read make you want to change month. Settings > Appearance > "Keep the period bar in view" pins it to the top. **Off by default**: it changes how every page with a period bar behaves and costs a line of screen on each, which is not a change to make on someone's behalf.
  - **`Layout.module.css` set `overflow-x: hidden` on `html, body`, which makes the body a scroll container and stops `position: sticky` working anywhere in the app.** Nothing sticky had ever pinned; the first attempt here measured the bar at `y = -792` after a scroll, with `position: sticky; top: 8px` correctly computed on it. Changed to `overflow-x: clip` in three places — `html, body`, and `.main` inside both the 768px and 480px media queries, which were overriding it back to `hidden` on mobile. `clip` still prevents sideways scrolling but does not create a scroll container. The sidebar's own `overflow-x: hidden` is left as it is: that one is a real scroll container and is meant to be.
  - `PeriodBar` gained a host wrapper so the sticky positioning, the pinned styling and the tour/test anchors live in the one component the pages already share, rather than in a per-page wrapper div repeated four times. Budgets, Dashboard and Transactions pass `tourAnchor` / `hostTestId` and drop their wrappers; page CSS keeps only the spacing that is genuinely per-page.
  - The "stuck" look (a shadow and a solid background, so content passing underneath does not show through) needs to apply only once the bar is actually pinned, and CSS has no selector for that. An `IntersectionObserver` with `threshold: [1]` and `rootMargin: '-<top+1>px 0 0 0'` fires the moment the element stops being fully visible against its own offset, which is the same instant it pins — no sentinel element, no scroll listener. The offset is read from the element's own computed `top`, so the media queries stay the single source of truth for it.
  - `top` is `8px` on desktop and, on mobile, clears the fixed menu button rather than sliding under it. `data-sticky` and `data-stuck` are exposed for the e2e suite.
  - **The bar is two rows on a phone rather than three.** Six pills at `flex: 1 1 auto` wrapped to two lines and stranded the sixth alone, where `justify-content: space-between` stretched it across the full width — a whole row spent on "All". `PERIOD_PILLS` is now rendered as two groups (`ROW_PILLS` and `TRAILING_PILL`, both derived from the one list so they cannot disagree), which lets the mobile rules `order` the trailing pill up onto the stepper row, where there was already spare width. The five below divide one row at `flex: 1 1 0`. On a desktop the groups sit adjacent and `.bar`'s column gap was set to match the gap inside `.pills`, so the split is invisible. This applies whether or not the bar is pinned — and it is why a pinned bar on a phone is a control rather than an obstruction.
  - `readBool` accepts only the two strings this module writes; anything else falls back to the default rather than being read as a deliberate choice.
  - `uiPrefs.ts` keeps the preference in `localStorage`, not on the account: it describes how this screen should behave, and a phone wanting the bar pinned says nothing about a desktop. Every read and write is in a `try`/`catch` — a private window or a browser set to block site data _throws_ on the accessor rather than returning null, and a display preference must never be the thing that stops the app rendering.
  - Tests: 7 unit (`core/__tests__/uiPrefs.test.ts` — default off, both directions remembered, a value it did not write, and both throwing-storage paths) plus 12 e2e (`tests/sticky-period-bar.spec.ts`). The e2e ones scroll a real page and read where the bar ended up, on all three pages, at desktop and at 390px, including that the month steppers still work while pinned, that the app as it ships lets the bar scroll away, and that turning the switch on in Settings pins it. Two more measure the mobile layout: every control in the bar resolves to exactly two distinct row centres, "All" shares the steppers' centre and sits to their right, and no pill runs past the bar. They are scoped to the page container: pages are kept alive, so several `PeriodBar`s are mounted at once and a bare locator matches all of them.
  - `spotlightStore.test.ts` now recognises `tourAnchor="key"` as well as a literal `data-tour="key"`. The anchors moved from per-page wrapper divs into the shared component's prop; both declare the key at the call site, which is what that test is checking for.
- **A category icon gallery** (`frontend/src/components/IconPicker.tsx`, `IconPicker.module.css`). The icon field resolves a typed keyword through `iconFromUserValue` / `findIcon`, which is a good input and a terrible discovery mechanism: the only way to learn that `shield-check` or `more-horizontal` exist was to type them. A button beside the field opens a scrollable grid of every icon, with a filter for when 62 becomes more than that. Picking writes the key into the same text field rather than into parallel state, so the field stays the single source of truth and a chosen icon can still be edited or cleared by hand. One modal serves both create and edit on the Categories page, so this lands in both.
  - `PICKABLE_ICON_NAMES` is derived from `iconNameMap` rather than written out beside it — a second hand-maintained list goes stale the first time someone adds an icon. It excludes `tag` and `folder`: both are real glyphs, but both are also in `defaultIconValues`, so `getCategorySvg` reads them as "nobody chose an icon" and pattern-matches the category name instead. Offering them would have offered a choice the renderer silently ignores. A test asserts the property directly rather than the exclusion — for every key on offer, storing it must change what is drawn.
  - `iconSvgByKey()` draws one icon by exact key. The gallery cannot use `getCategorySvg`, which is built to _resolve_ a value and would happily show a glyph for a key other than the one being offered.
  - Escape is handled on the capture phase with `stopPropagation`, so dismissing the gallery does not also close the category modal and discard a half-filled form. The filter input is deliberately uncontrolled — binding `value` back to the signal is the write-to-a-focused-field bug the `solid-forms` skill exists to prevent.
  - Tests: 12 unit (`IconPicker.test.tsx`) plus 6 e2e (`tests/category-icon-picker.spec.ts`). The e2e ones cover the wiring the unit tests cannot: that the button is reachable from inside the modal, that the panel lands above it (a click that Playwright refuses is the stacking assertion), and that a pick reaches the field the form submits.
- **A maskable icon and manifest screenshots** (`frontend/src/pwaManifest.ts`, `frontend/public/icon-maskable-512.svg`, `frontend/public/screenshots/`, `docs/pwa-install-assets.md`). The manifest declared four `any` icons and no `screenshots` at all, so Chrome's install dialog fell back to name-icon-URL, and Android — given nothing maskable — did not mask ours: it shrank the whole square into a white circle, which is the small dark tile in a white ring on the home screen.
  - `icon-maskable-512.svg` is the same artwork with two required differences: a full-bleed background (no `rx` — the platform supplies the shape, and our own corners would be masked a second time into a rounded square inside a circle), and `scale(0.8)` on the artwork so all of it sits inside the safe circle. It is not decorative: the unscaled artwork reaches 207px from the centre of a 512 canvas, past the 204.8px safe radius, so a circular mask clipped the orange marker.
  - Six screenshots — dashboard, transactions, analytics, each `wide` (1280x720) and `narrow` (720x1280). Chrome shows the rich dialog only with a `wide` entry and falls back to the plain one on phones without a `narrow` entry.
  - **`icon-192.svg` was declared `192x192` and is a byte-identical copy of `icon-512.svg`, which draws a 512 canvas.** Collapsed to one entry at `sizes: 'any'`, the spec's value for a scalable icon. The test found this, not a reading of the file.
  - `purpose` is now explicit on every entry. Left implicit on some and explicit on others is how a maskable icon ends up serving both roles.
  - The manifest moved out of `vite.config.ts` into `src/pwaManifest.ts` so it can be tested. Everything in it fails silently in a browser — an unresolvable `src` is a swallowed 404, a wrong `sizes` is a screenshot dropped without a word — and none of it reaches a build log.
  - Screenshots are deliberately **not** precached: `injectManifest.globPatterns` is an explicit allowlist, and they are read by the install UI, never by the page.
- **`npm run pwa:shots`** (`frontend/playwright.shots.config.ts`, `frontend/tests-shots/pwa-shots.spec.ts`) — re-shoots the six screenshots against the same two servers the e2e suite uses (wrangler on a local D1, vite proxying `/api` at it) and the same setup project, so the stills and the suite cannot disagree about what the data looks like. A second config rather than a spec in the main suite: these write into `public/` and are not assertions.
  - The theme is pinned to dark through `finance-theme` — the key `public/theme-init.js` actually reads. With nothing pinned the app follows `prefers-color-scheme` and headless Chromium reports light, so an unpinned run returns a whole light set to sit beside a `#0a0e1c` splash. (The e2e fixture state's `darkMode` key is dead; nothing has read it since the theme moved to `core/theme.ts`.)
  - Animation and scrollbar suppression is an init script, not `addStyleTag`: a style tag belongs to the document that was live when it ran, so it evaporates on the first navigation and only the first shot comes out clean.
- **`npm run pwa:icons`** (`frontend/scripts/gen-pwa-icons.mjs`) — rasterizes every manifest PNG from its SVG master with `rsvg-convert`. Not run in CI: the PNGs are committed, because a build that rasterizes its own icons fails on any machine without librsvg.
- Tests: `src/__tests__/pwaManifest.test.ts` (24) reads the PNG IHDR chunks back off disk and compares them to the declared `sizes`, plus the maskable pair, explicit `purpose`, both form factors, one aspect ratio per form factor, Chrome's 320-3840 and 2.3:1 bounds, a label on every screenshot, and the `scale()` and absent `rx` in the maskable master. `tests-shots/tsconfig.json` puts the new directory under `npm run typecheck`.
- **Per-session revocation: `auth_sessions` + `sid` in the JWT** (`worker/migrations/0024_sessions.sql`, `worker/src/auth.ts`, `worker/src/routes/auth.ts`, `frontend/src/components/SignedInDevices.tsx`). Sessions were purely stateless — a JWT plus a single `users.token_version` counter — so the only revocation primitive the system had was "invalidate every token this account has ever been issued". `POST /api/auth/logout` used it, which is why signing out on one device signed out all of them.
  - `issueSessionCookie` now inserts a row (`crypto.randomUUID()`, user agent, IP, provider) and embeds its id in the JWT as `sid`. `authenticateRequest` looks the row up and fails with `session_ended` when it is gone; `last_seen_at` is touched at most once per `SESSION_TOUCH_SECONDS` (300) and fire-and-forget, so a read path stays a read path.
  - Named `auth_sessions`, not `sessions`: `0001_init.sql` already creates a `sessions(sid, sess, expire)` table for the retired Express server's session store. `CREATE TABLE IF NOT EXISTS sessions` against it is a silent no-op, and the next `CREATE INDEX ... (user_id)` fails with `no such column`.
  - Routes: `POST /api/auth/logout` deletes one row; `GET /api/auth/sessions` lists them with a server-derived device label; `DELETE /api/auth/sessions/:id` is scoped `AND user_id = ?` (an id alone is not authority — 404 otherwise) and clears the cookie when you end your own; `POST /api/auth/logout-all` batches the row delete with the `token_version` bump, which stays the only handle on a token issued before this table existed.
  - `deviceLabel(ua)` (`worker/src/deviceLabel.ts`) derives "Chrome on Linux" at render time rather than at write time, so improving the parser never needs a backfill. Order matters: Edge/Opera/Samsung are matched before Chrome, CriOS/FxiOS before Safari.
  - `frontend/src/components/SignedInDevices.tsx` renders the list. `parseServerTime` normalises D1's `datetime('now')` (`YYYY-MM-DD HH:MM:SS`, UTC, no zone marker) to a real instant — `new Date()` reads that string as local time, which puts "last active" hours off for anyone not on UTC.
- **Server-side auth audit trail** (`worker/migrations/0023_auth_logs.sql`, `worker/src/authlog.ts`). Every login, logout and denied request is logged to the console; `auth_logs` persists the ones worth keeping — all login/logout outcomes, plus session denials that arrived _with_ a cookie (a denial with no cookie at all is just an unauthenticated request and would bury the signal). Records event, outcome, reason, user, email, IP, user agent, request id and how many session cookies the request carried.
- **The Express/SQLite backend is gone** (`backend/`, `Dockerfile`, `docker-compose.yml`, `db/`, `test/backend/`, `test/e2e/backend-api/`, `test/benchmark/`). It had not shipped for some time — `ci.yml` stopped testing it, nothing deploys it, browser-only mode is IndexedDB and cloud mode is the Worker — but it was a complete server with routes, models, repositories and its own test suite, and it kept attracting fixes. 144 files.
  - Policy, now written down in the repo docs rather than implied by what happened to be in the tree: self-hosting means running your own copy of the **Worker** on Cloudflare's free tier. That had been true for a while; the tree said otherwise.
  - An existing Docker image keeps working — nothing is revoked — but it receives no further fixes.
  - The one thing still holding it in the tree was `e2e.yml`: 35 Playwright specs drive the real built frontend, and something had to answer `/api`. That is now `wrangler dev` against a local D1 — the runtime that actually serves the app.
  - `frontend/playwright.config.ts` starts both servers (`wrangler dev` on :8787 after `d1:migrate:local`, then vite on :3800 with `API_PROXY_TARGET` pinned at it) and runs a `setup` project before the suite.
  - `frontend/tests/global.setup.ts` registers the fixture account through `/api/auth/register`, marks it verified and puts it on `ultimate` (Free caps profiles at 2, and specs that need isolation create their own — a plan error surfacing inside a subscription-scan spec is a true fact about the Free tier and a useless place to learn it), creates the fixture profile, seeds it, signs in once and saves the `storageState` every spec starts from. It also clears `rate_limits` first: the local database survives between runs and so did the login counters, so the seventh run of an afternoon failed at sign-in with a 429.
  - Signing in once rather than per browser context also fixes a real limit: `workers: os.cpus().length` meant a context per CPU, each spending the per-IP login budget.
  - `frontend/tests/e2e-seed.ts` is the dataset — two accounts, four months of transactions, six categories, a paid and an unpaid bill. It replaces `reseed-demo` on the Express server, so what a spec asserting on "recent activity" is looking at is now readable in the repo. A new profile gets no categories from any code path, which is why they are seeded explicitly: a categories page with none renders its empty state, not its grid.
  - `test-helpers.login()` no longer makes a request; `firstProfileId()` replaces the hardcoded `X-Profile-Id: '1'`, which only ever held because the Express seed always produced it.
  - Root scripts `start`, `lint:backend`, `test:backend` are gone; `test:worker` and `test:e2e` added. `better-sqlite3`, `bcrypt` and `sqlite3` leave `onlyBuiltDependencies` with the server that needed them.
- **`BillingPlans` marks the current plan.** `mine` now outranks `RECOMMENDED` for both the border and the badge. Before, the two competed and `RECOMMENDED` always won: a subscriber on `advanced` (which _is_ `RECOMMENDED`) saw a card highlighted as a recommendation, never as theirs, and a subscriber on any other plan saw the highlight on somebody else's card. The only signal that a card was yours was the CTA text, which reads as one more button in a row of Upgrade buttons.
  - Current card: 2px `var(--success)` border (padding drops to 15px so its contents do not shift a pixel against its neighbours) plus a "Your plan" badge in the slot "Recommended" used to occupy. Free gets it too — a Free row has no price and no Manage button to infer it from.
  - `data-testid="plan-card-current"`, so the marking is assertable rather than eyeballed.
- **"Manage billing" → "Manage subscription"**, with "Change plan, update your card, or cancel" under it. The Stripe portal is where cancelling lives and nothing said so.
- **A `Manage or cancel your subscription` link under the billing status line** (`Settings.tsx`, shown only on a paid plan, `data-testid="billing-manage-link"`). Someone looking for how to cancel reads the status line first; making the only route to the portal a button inside the grid put it where it competes with the Upgrade buttons beside it.
- Tests: `BillingPlans.gate` grows to 11 — which card is marked, the badge taken back from Recommended when they are the same card, the legacy `premium` status mapping onto the `advanced` tier, and the border itself (asserted on the inline style, because a badge alone is not what makes a card read as selected). Three mutations run — badge text, badge condition, border condition — each killed.
- **The service worker is now `injectManifest` over a hand-written `frontend/src/sw.ts`, on top of `@komediruzecki/pwa-kit`'s `sw-runtime`** — ported from mercurypitch, not invented. Closes the second half of #417.
  - **Model: a precached shell, one build at a time.** `install()` fetches the shell and refuses it unless every `<script src>` it names is in this build's manifest, then stores it with its first-paint assets; navigations answer from that shell; assets answer cache-first and only for URLs this build shipped; `activate()` drops the other builds' caches. The previous build's cache is copied forward first, so an unchanged chunk costs no request.
  - **`skipWaiting` and `clientsClaim` are gone.** A worker that took over mid-session paired its own chunk map with the page's already-loaded HTML, which is what the multi-reload deploy loop was made of. The waiting worker is adopted only when the page decides to move.
  - **`generateSW` + `runtimeCaching` is gone with them**, along with the network-first navigation rule (`SW_CLEANUP_EPOCH = 'nav-network-first-1'`). That rule was the right fix for the failure it was written for and could never be tested; this replaces it with rules that can.
  - **The three update signals converge.** `version.json` polling (`core/appVersion.ts`) still detects a deploy, and so now do a waiting worker and the worker's own stale-build broadcast — all three set the same pending state and wait for the same safe moment (the next hashchange), under the same rolling reload cap.
  - **Every reload goes through `reloadToLatest()`, never `location.reload()`.** With a precached shell the controlling worker answers a plain reload from its own cache, so a page whose chunks are gone re-serves the same dead shell forever. The ladder is: adopt the waiting worker → else unregister and reload → else (offline) reload plainly. `bootRecovery.activateUpdatedServiceWorker` is deleted; its premise — that skipWaiting makes the new worker claim the page on its own — no longer holds.
  - **`SW_CLEANUP_EPOCH = 'precache-shell-1'`**, and the inline reset script now deletes the old caches as well as unregistering (the new worker only ever deletes its own `tokencircles-assets-` prefix, so `finance-manager-*` and `workbox-precache-*` would have sat in the quota forever). It publishes `window.__SW_CLEANUP__` and registration awaits it — an unregister resolving _after_ a register would silently remove the worker it had just installed, a race the previous version of that script contained.
  - **The worker ships with every build, not only production** (`command === 'build'`, exposed as `__SW_ENABLED__`). Chrome does not fire `beforeinstallprompt` without a fetch-handling worker, so gating on production meant `dev.tokencircles.com/sw.js` was a 404 and the install button added in #420 could never appear there. `vite dev` still ships none and still removes a stale one.
  - **`theme-init.js` is in the precache list and has to be**: index.html loads it with a `<script src>`, and the shell check refuses any document naming a script this build did not ship. Leaving it out would have failed every install.
  - **HTML references are resolved, not matched on a leading slash.** This repo builds with `base: './'`, so index.html says `./assets/index-*.js` and `./theme-init.js`; mercurypitch's `/assets/` pattern would have matched nothing, precached nothing and validated nothing — silently. Verified against a real `vite build --mode dev`: 115 precache entries, both shell scripts present.
  - Tests: 93 new in `packages/pwa-kit` (58 caching rules against a fake CacheStorage, 35 registration/update against a fake `ServiceWorkerContainer`), 104 in the kit overall. `bootRecovery.test.ts` loses the `activateUpdatedServiceWorker` cases with the function.
- **Dunning mail on the Stripe webhook.** The handler covered `checkout.session.completed` and the three `customer.subscription.*` events and no `invoice.*` event at all, so a decline produced no outbound mail anywhere in the system. It now handles `invoice.payment_failed` and `invoice.payment_action_required`, and mails on `customer.subscription.deleted`.
  - `worker/src/billingMail.ts` — `mailForBillingEvent(type, obj, account, appUrl)`, pure. The interesting part of this feature is not the sending but the decisions, several of which are "send nothing"; kept out of the route they can be asserted directly. (`fetchMock` is not exported by `cloudflare:test` in `@cloudflare/vitest-pool-workers@0.17.0`, so the alternative was no unit coverage of the wording at all.)
  - `invoice.payment_failed` with `billing_reason: 'subscription_create'` sends nothing. That is the first invoice of a checkout, and the user is looking at Stripe's own error on screen; the mail would arrive after they had already tried again.
  - `payment_action_required` is deliberately not the decline mail. Nothing has failed, and the only thing that resolves it is the user opening a page — which a "your payment failed" subject makes them less likely to do.
  - `subscription.deleted` reads the account **before** `applySubscription`, because afterwards the plan is `free` and the mail would say "your Free plan has ended"; and it only sends when `applied.meta.changes` is set, so an event that lost to the ordering guard cannot announce a cancellation that did not happen.
  - Amounts arrive from Stripe in minor units and are divided before rendering; `next_payment_attempt`, `amount_due`, `currency` and `hosted_invoice_url` are all treated as optional, with the app's own billing screen as the fallback link.
  - Sending is best-effort inside a `try`/`catch`: an unacked webhook is retried, and the `stripe_events` insert makes the handler idempotent, so a mail that could not be sent must not cost us the ack and earn a second delivery.
  - `renderPaymentFailed`, `renderPaymentActionRequired`, `renderSubscriptionEnded` in `worker/src/emailTemplates.ts`.
  - Tests: `worker/test/billing-dunning.test.ts` (20) — the decision table, plus end-to-end assertions on the outbound Resend call for the two guards that are invisible from either side alone (the plan column cannot show a mail, and the pure function cannot see a stale event). Four mutations run: dropping the first-invoice guard, the no-address guard, the ordering guard on the mail, and reading the account after the plan drops — each killed.
- **`POST /api/billing/checkout` refuses an unconfirmed password account** (403, "Confirm your email address before subscribing"). The check is a fact about the account, so it runs before the Stripe config and price lookups — and in the route rather than only the UI, since the route is reachable with a session and a fetch whatever the page drew. `GET /api/billing/status` reports `email_verification_required` so the panel never offers a button that would be refused.
  - `POST /api/billing/portal` is deliberately NOT gated. Someone already paying has to be able to reach the portal and cancel whatever else is blocked; a gate that strands a subscriber away from the cancel button is worse than no gate.
  - Google accounts are never gated. `auth_provider = 'google'` with `email_verified = 0` is a real state — Google reports an unverified address by leaving it off the account — and there is no password to reset, so gating on the flag alone would lock those users out of paying with no way to fix it.
  - `mustVerifyEmail()` is shared by the two routes so the policy cannot drift between what the UI is told and what the server enforces.
- **`<ResendVerification/>`** — the resend control extracted from the banner, now that the same ask appears in the billing panel: one request at a time, a terminal "sent", and a failure that returns to idle instead of stranding the user on a disabled button. `inline` and `button` variants.
- `BillingPlans` gains `upgradeBlockedReason` — separate from `configured`, which is about the server; this is about the account.
- Tests: `worker/test/billing-verified-gate.test.ts` (7) plus `BillingPlans.gate` and `ResendVerification` on the front end (8).
- **`packages/pwa-kit` — the install half of the PWA, ported from mercurypitch.** A workspace package with no imports from the app that uses it, so extracting it to its own repository later is a `git filter-repo` and a publish rather than a rewrite. `solid-js` is a peer dependency. Consumed through a `@pwa-kit` alias in `vite.config.ts`, `vitest.config.ts` and `tsconfig.json`; its tests run under the frontend's vitest so CI covers them with no extra job.
  - `installPwaInstallListeners()` runs in `index.tsx` **before render**: Chrome fires `beforeinstallprompt` once, early, never replays it, and that event is the only handle on the native install sheet. Cancelling it also suppresses Chrome's own mini-infobar and is what keeps the event usable later.
  - `canInstall()` / `needsIosInstallHint()` / `isStandalone()` are the three questions worth asking, and `<InstallAppButton/>` renders nothing when all three say no. A dead Install button would appear on every desktop Firefox and inside every already-installed window.
  - iPadOS 13+ reports itself as a Mac, so the iOS check falls back to touch points; Chrome/Firefox/Edge on iOS are excluded because they are WebKit underneath but cannot add to the home screen at all, and a hint there points at a menu item that does not exist.
- Manifest: `id` (without it the identity is derived from `start_url`, so changing that later reads as a different app and offers a second install beside the first), plus explicit `scope`, `launch_handler: navigate-existing`, `orientation` and `categories`. Dropped `version: Date.now()` — not a manifest member, and it churned the file on every build.
- Tests: 11 for the kit, 6 for the button.

### Fixed

- **The month pills overflowed their own buttons on a phone** (`frontend/src/utils/period.ts`, `components/PeriodBar.tsx`, `PeriodOrbit.tsx`, `PeriodBar.module.css`). `PERIOD_PILLS` gave the first two pills the short forms "This mo." and "Last mo.", which at `flex: 1 1 0` on a 320-390px viewport were wider than the pill they sat in — and with only `white-space: nowrap` and no `overflow`, the glyphs ran straight out through the border.
  - `PERIOD_PILLS` is replaced by `periodPills(now = new Date())`, which names the first two for the months they actually select: `label` "August"/"July", `short` "Aug"/"Jul". A function and not a constant, because a constant captures the month at import and a tab left open across midnight on the 1st would keep naming the month it was opened in.
  - A new `title` field carries the wording the label gave up ("This month (August)"), so the tooltip still explains a pill whose label is only a month. `PeriodOrbit` gained the same tooltip; it previously had none.
  - `.pill` gets `overflow: hidden; text-overflow: ellipsis`. The labels are short now, but a pill that cannot contain its own text is a bug waiting for the next longer word. Mobile padding drops 10px → 8px, which buys the text a few pixels before the ellipsis does.
  - Tests: 6 unit in `utils/__tests__/period.test.ts` (both months, the January→December year boundary, the titles, that the ids are untouched, that every short form is ≤ 4 characters and no longer than its label, and that the result is computed per call) plus 3 e2e at a 320px viewport.
  - **The e2e test that already covered this passed the whole time.** It compared each pill's bounding box against the bar's, and the box was inside it — only the glyphs were not. The new one reads `scrollWidth - clientWidth` on the pill and on its visible label, which is the difference between "the button fits" and "the text fits". Against the old labels it fails with `"This mo." overflows its pill`.
  - The label assertion reads the visible `<span>`, not the button: both the full and the short label are in the DOM at all times with CSS choosing between them, so `toHaveText` on the button returns them concatenated ("AugustAug").
- **The onboarding import step's footer promoted the wrong action** (`frontend/src/components/onboarding/OnboardingWizard.tsx`). The wizard already moved the import flow's forward action into the footer for the `mapping` and `preview` sub-steps; the `upload` sub-step was left out, so with a statement staged the primary button still read "Continue without importing". `ImportDataEntry` renders its own forward button — `bank-process-btn`, `import-continue-mapping` — inside the step body, below that tab's inputs, which on a phone put it under the account pickers and off-screen. The action that abandons the step was the one under the thumb.
  - `readyEntryAction()` returns the active tab's forward action once that tab has something to act on, and null before then: with no file chosen there is nothing to promote and the footer should still offer to move past the step. Bank imports promote `processBankFiles()`; Google Sheets and the two CSV tabs promote `goToMapping()` once `sheetResult()` / `uploadResult()` is set.
  - Skipping is demoted to the existing `secondary` ghost slot — the same shape `mapping` and `preview` already use — so it stays one tap away.
  - The import PAGE is untouched. It renders the same `ImportDataEntry` without this footer, and its inline buttons stay exactly where they are.
  - `.footer` / `.footerRight` wrap under 620px. The step can carry four buttons (Back, Skip setup, Don't import, primary), which does not fit a 360px phone on one line; wrapping keeps the primary at full width instead of squashing all four until none reads as the main one.
  - Tests: 1 e2e in `tests/onboarding.spec.ts` — asserts the primary is the skip before a file lands, becomes "Process & continue" after, that "Don't import" is still reachable beside it, and that the footer button does what the inline one does.
- **Every paid plan card said "Upgrade"** (`frontend/src/components/BillingPlans.tsx`). From Advanced, the Basic card said Upgrade — the opposite of what clicking it does — and the grid gave a subscriber nothing to tell which tiers were above them and which below. The CTA now reads the plan's position in the catalogue and says `Downgrade` or `Upgrade` accordingly.
  - Direction comes from the catalogue's own order, not a second list in the component. `GET /api/plans` returns `Object.values(PLANS)`, which preserves plans.ts's declaration order (free, basic, advanced, ultimate) and is the order the grid already renders in — so a tier slotted into plans.ts later is labelled correctly with no change to the frontend.
  - A current plan that is not in the catalogue falls back to `Upgrade`. A legacy value, or one granted out of band, says nothing about direction, and guessing `Downgrade` from an unknown starting point would be worse than the old honest default. `premium` still maps to `advanced` through `currentId()` first.
  - Free is untouched: it has no CTA in either direction. Ending a subscription belongs in the portal, and a `Downgrade` button opening a Stripe checkout for a 0 EUR plan would be a trap.
  - Tests: 8 in `BillingPlans.direction.test.tsx`, against a four-tier catalogue — the interesting cases only exist when something sits both above and below you.
- **Picking a colour saved the category and closed the form** (`frontend/src/features/Categories.tsx`, `Budgets.tsx`). The colour swatches are `<button>`s inside the category `<form>` and carried no `type`, so they took the HTML default — `type="submit"`. Clicking one submitted the form: the category was written and the modal closed, mid-edit, before the name or the icon had been touched. It read as the modal auto-closing rather than as a swatch that was quietly the Save button.
  - Both instances fixed with `type="button"`: the Categories page's category form, and the category form on the Budgets page, which is a second copy of the same picker.
  - Nothing catches this on its own. The diff looks right — the handler does the one thing it should, and nothing anywhere says "and also submit". Solid does not warn, TypeScript cannot see a missing attribute, and eslint's JSX rules do not cover it. `frontend/src/__tests__/formButtonType.test.ts` scans every `.tsx` for a `<button>` opened inside a `<form>` whose attributes omit `type`, and fails on any. It matches `<button` with a negative lookahead rather than requiring a following space or `>`, because attributes usually start on the next line and `<button` alone is the shape the bug actually ships in — the first draft required the space and found nothing.
  - Tests: 4 unit (including a fixture of the bug as it shipped, so the scanner cannot silently stop working) plus 4 e2e in `frontend/tests/category-color-swatch.spec.ts`, covering both forms. Verified against the pre-fix source: the scanner flags exactly `Categories.tsx:543` and `Budgets.tsx:1385`, and 2 of the 3 Categories e2e tests fail without the fix.
  - The e2e test for the add form watches for the `POST /api/categories` request rather than the modal. Submitting closes the modal only once the POST returns, so an immediate `toBeVisible()` passes in the gap — the first version of that test did exactly that against the buggy build and would have shipped saying nothing.
- **A category card with a budget drew its divider twice, and cost three extra rows** (`frontend/src/features/Categories.tsx`, `CategoriesPage.module.css`). The budget block was four stacked rows — "Spent / amount", a 6px `.progress-bar`, then `.spending-footer` carrying "X limit" and "Y remaining". `.spending-footer` set its own `border-top: 1px solid var(--border)` directly beneath that track, and at 6px against 1px the two read as one horizontal rule painted twice. `.spending-footer` was also the only one of the card's label/value rows without `display: flex`, so its two spans stacked left-aligned instead of sitting at either end of one line — which is where the third row came from.
  - Rebuilt as two rows. The limit rides with the amount it bounds ("EUR 254.70 of EUR 220.00", `.spending-of`), and what is left rides beside the bar that shows it (`.meter-row`: a 10px capsule `.meter` plus a `.meter-note` reading "EUR 34.70 left" or "EUR 34.70 over"). No second border anywhere in the block; the card's one divider stays on `.category-spending`.
  - The note sits **beside** the bar, not inside it. Inside is tighter until the fill reaches it, at which point the text is on the fill in one theme and on the track in the other, with no single colour that reads well against both.
  - `.meter` carries `role="img"` and an `aria-label` naming both numbers — a bar whose meaning is carried entirely by a width is nothing to a screen reader. `.meter-note` uses `font-variant-numeric: tabular-nums` so figures line up across a grid of cards. The `width` transition is behind `prefers-reduced-motion: no-preference`.
  - Under 380px `.meter-row` wraps and the bar takes the full width, rather than squeezing to nothing to keep the number on the same line.
  - **Removed a dead twin of this whole design**: `.categories-page .budget-limits` / `.budget-limit{,-label,-amount}` / `.remaining-{amount,label,amount-value}` / `.budget-progress{,-bar}` and its four state variants, plus `.remaining-amount` and the `.progress-fill` warning/danger/success/normal set. None had been referenced from any component — `.budget-limits` carried the same `border-top` as the footer that caused the report, and `.budget-progress` was a second copy of the same 6px bar.
  - Tests: 5 in `frontend/tests/category-card-budget.spec.ts`. They measure boxes rather than read text, because both defects are layout facts a text assertion cannot see: exactly one drawn `border-top` in the card's whole subtree; the bar and the note sharing a vertical centre with the note to the right of the bar; the block no taller than header + meter + 40px; the fill between 0 and 1 of the track and the track no more than 14px tall; and no sideways overflow at 360px.
- **`styles.formInput` on the Budgets page resolved to a rule that matched nothing** (`frontend/src/features/BudgetsPage.module.css`). `vite.config.ts` sets `css.modules.localsConvention: 'camelCase'`, which exports a camelCase alias for every original class name — so `.form-input` (line 168) and a later `.iconField .formInput` block both arrived in the JS as `styles.formInput`, and the later one won. All six form controls in `Budgets.tsx` therefore rendered with **no background, no border and no padding**, because the only rule they could match was scoped under `.icon-field`.
  - Visible as the reported bug in the Allocate Budget modal: a transparent `<select>` is what Chrome paints its option list white behind, while the page's light `--text` still cascades in — white on white. The amount input looked unstyled for the same reason. Confirmed by reading computed styles off the running app: `background: rgba(0,0,0,0)`, `border-top-width: 0px`, `padding: 0px`. After the fix: `rgb(10,14,28)`, `1px`, `10px 14px`.
  - Fixed by writing that block in kebab-case like the rest of the file, which removes the duplicate local name entirely. No rule changed; one simply stopped being shadowed.
  - **Seven more collisions of the same shape exist** and are listed in the new test rather than fixed here — each one has a dead rule set, and merging them changes how a page renders, which wants looking at rather than doing blind: `Layout.module.css` (`sidebarNav`), `BillsPage` (`billsSection`), `BudgetsPage` (`categoriesSection`, `categoryChartSection`), `LoansPage` (`loansPage`), `TransactionsPage` (`modalFooter`, `modalTitle`).
  - Tests: 4 in `frontend/src/__tests__/cssModuleNaming.test.ts`. It reads every `*.module.css` off disk and fails on any NEW collision; a fourth test fails if an entry on the known list is fixed but left there, so the allowlist cannot rot into decoration. Nothing about this class of bug fails a build, a type check or a lint — this test is the only thing that catches it.
- **Signed-in devices listed sessions that had expired weeks ago.** A session token is good for seven days and is never refreshed — `issueSessionCookie` is only ever called at sign-in — but nothing deleted the `auth_sessions` row when the token died. `GET /api/auth/sessions` selected the table unfiltered, so the list grew by an entry per sign-in forever: a browser signed into once a month showed up a dozen times, every entry looking exactly as live as the real one, and "sign out this device" on any of them revoked nothing because there was nothing left to revoke.
  - The list is now bounded by the token lifetime (`created_at > datetime('now', '-7 days')`). `last_seen_at` cannot answer this — it says when a session was last used, not when it expires, and a token issued seven days ago and used a minute ago is dead either way.
  - `sweepExpiredSessions()` joins the existing cron alongside `sweepRateLimits`, so the table stops growing rather than merely being filtered on read. It leaves a day of slack past the TTL: being swept early would end a session a moment before its token was due to expire, for no reason beyond two clocks disagreeing.
  - Tests: 4 in `worker/test/session-lockout.test.ts`.
- **The E2E job on `main` was killed by its own timeout, and reported it as `cancelled`.** `.github/workflows/e2e.yml` runs the 44-test smoke subset on a pull request but all 515 tests on a push to `main`. The 30-minute bound added alongside `workers: 1` was sized against the smoke run: the last green full run already spent 22m25s of it, and the next push went over and was killed. GitHub reports a `timeout-minutes` kill as _cancelled_, not _failed_, so `main` showed a non-green E2E while CI and both deploys were green and no test had actually broken.
  - Fixed by sharding the push path across four jobs (`--shard=i/4`), not by raising the bound. `workers: 1` stays — four headless Chromiums against one wrangler got workerd killed twenty seconds in, after which every remaining spec failed on a 502 from the vite proxy. Four _jobs_ buys the wall-clock back without putting a second browser on any one workerd: each shard is its own runner with its own wrangler and its own local D1. Playwright splits it 130/130/129/129 and runs the setup project in every shard; a shard is 5.0m of tests locally at `workers: 1`. The bound is now 25 minutes per shard, a hang detector rather than a budget.
  - `fail-fast: false`, so one bad shard shows the other three instead of cancelling them.
- **Failure traces from E2E were never actually uploaded.** Both artifact steps pointed at `playwright-report/` and `test-results/` in the repo root; Playwright writes them next to its config, under `frontend/`. Every run since produced zero artifacts. Now one step uploads `frontend/test-results/` on failure, named per shard — `upload-artifact@v4` rejects a second upload under a name another job has claimed.
- **The captcha had exactly one visible state for two very different failures** (`frontend/src/components/Turnstile.tsx`, `LoginScreen.tsx`, `LoginModal.tsx`). `<Turnstile/>` reported a token or an empty string and nothing else, so "the challenge has not been solved yet" and "the widget script never arrived" were indistinguishable to the form. The blocked case rendered an empty `<div>`, the hint "Complete the verification above to continue" under it, and a permanently disabled submit button — and the server, failing closed, could only answer a submit with a generic 403. There was no route out of it short of a page reload.
  - `TurnstileStatus` names the seven states, and `onStatus` reports them. `captchaIsStuck()` separates the two the user cannot clear by waiting or clicking (`unreachable`, `failed`) from the rest; `expired` is deliberately not one of them, because the widget re-arms itself.
  - The stuck states render their own panel from inside `Turnstile`, so both auth forms get the same wording with no duplication: what failed, the domain to allow (`challenges.cloudflare.com` — the only actionable fact in the whole situation), and a Retry.
  - **`loadScript` gained a 12s timeout.** `onerror` fires in milliseconds for a refused connection and never at all for a null-routed or silently-dropped host, which is the shape most DNS filters and corporate proxies take. Without it the widget sat in `loading` forever and the button stayed disabled with no explanation.
  - **A failed load no longer caches its rejection.** `scriptPromise` was memoised unconditionally, so every later attempt — Retry, or the fresh widget `LoginScreen` mounts for the register to sign-in handoff — replayed the original failure without asking for the script. Allowing the domain and retrying could not work.
  - `error-callback` now logs Cloudflare's numeric code. It is the only way to tell a blocked subrequest from a bad site key after the fact, and it was being discarded.
  - `clearCaptcha()` replaces the four `resetTurnstile()` + `setTurnstileToken('')` pairs per form: a spent token has to take the status with it, or the form explains nothing under a button it has just disabled. A stuck widget stays stuck — resetting a script that never loaded does not load it.
  - `LoginModal` had no hint at all, only the disabled button; it now shares the same one.
  - Tests: `Turnstile.blocked.test.tsx` (12) — the message names the domain, `captchaIsStuck` over all seven states, the blocked panel and its Retry, the never-answering host, Retry as a real second request, a remount after a blocked load, the happy path, `error-callback`, and `expired` staying unblocked. Six mutations run — cached rejection, no timeout, `expired` as stuck, blocked-reports-ready, the domain dropped from the message, and `error-callback` reporting ready — each killed.
- **The marketing capturer and its guide still drove the deleted Express server** (`frontend/scripts/gen-marketing-shots.mjs`, `docs/marketing-screenshots.md`, `frontend/tests/e2e-seed.ts`). Retiring `backend/` took `nuke-demo.js` and the three-profile demo with it, so the documented setup — `node backend/scripts/nuke-demo.js`, `node backend/index.js`, shoot profile 3 — named three things that no longer exist, and the script's login posted `{username, password}` at a Worker that wants `{email, password}`.
  - The capturer now runs against the e2e suite's app: `wrangler dev` on a local D1, vite proxying `/api` at it, and the seeded fixture account. One fixture shot by both the suite and the stills, on purpose — a screenshot pipeline with its own idea of the data drifts from the app the moment either side moves, and it drifts silently, because the frames still render.
  - **The profile is looked up by name, not pinned.** `PROFILE=3` was a fact about a database that no longer exists; the fixture's id is whatever D1 handed out and differs per worktree. The script reads `GET /api/profiles` and takes `E2E Fixture`, warning if it falls back. A wrong id is not an error anywhere — it is six shots of an empty profile.
  - `EMAIL` / `PASSWORD` are overridable, defaulting to the fixture account.
  - The doc's three-step setup is deliberate: the capturer needs the servers still up when it runs, and Playwright stops the ones it starts. Step three is `--project=setup` so seeding does not also re-shoot the PWA install screenshots.
  - The stale `POST /api/profiles/reseed-demo` warning is replaced with the one that is now true: on the Worker it resets the current profile to default categories, so it empties the profile you are about to shoot. Same for the portfolio quote path, which is `worker/src/routes/portfolio.ts` now and fails the same silent way.
- **The e2e fixture seeds budgets** (`frontend/tests/e2e-seed.ts`) — four monthly ones on the spending categories that carry transactions. The budgets page and the dashboard's budget alerts had nothing but an empty state to render, which is also what made `03-budgets` the one marketing frame that could not be re-shot. `start_date` is the first of the current month: a budget's period is derived from it, so one dated mid-month reads as a partial period and every figure on the page becomes a fraction.
- **`exportBackup` aborted the entire backup on one unreadable R2 object** (`worker/src/backup.ts`, `worker/src/routes/exports.ts`). A receipt row whose `storage_path` no longer resolved threw `503 Receipt file "…" is unavailable; full backup aborted`, so an account with one orphaned receipt out of hundreds could not take a backup at all — and no retry fixes a blob that is gone.
  - Missing objects are now skipped and reported in `skippedReceipts` (`{receipt_id, original_name, reason}`) plus an `X-Backup-Skipped-Receipts` response header, because the browser downloads the file without parsing it and the UI needs somewhere to read the warning that is not a hundred megabytes of JSON.
  - The receipt's **metadata row is dropped with its bytes**. `validateBackup` requires every `receipts[]` entry to carry a matching `receiptFiles[]` entry, so a backup that listed a receipt it had no file for would export cleanly and then be rejected with a 422 on the way back in. Transactions pointing at a skipped receipt keep their row with `receipt_id` cleared — losing a purchase because its photo is missing would be a far worse trade than losing the pointer.
- **`GET /api/export` scoped the full backup to `X-Profile-Ids`, while `restoreBackup` deletes every profile the user owns** (`worker/src/routes/exports.ts`, `frontend/src/features/Settings.tsx`). The account-wide guarantee lived entirely in the caller: `Settings.tsx` passed `allProfiles()`, and nothing on the server required it. A stale header, a household mid-switch, or any script hitting the endpoint produced a backup that silently destroyed the profiles it omitted. The route now reads the user's profiles itself and ignores the header; `handleExport` no longer sends one. A user with no profiles gets a 404 rather than an empty file that restores as a wipe.
- **The profile cap made your own backup unrestorable** (`worker/src/routes/exports.ts`). `POST /api/import` rejected any backup with more profiles than the plan limit. Combined with the account-wide export above, an account holding more profiles than its current plan allows — a downgrade, a plan change, profiles created before the cap — could not restore its own data. The ceiling is now `max(planLimit, profiles currently owned)`: putting back what you had is always allowed, exceeding it is still capped.
- **Six read-then-write races between concurrent requests** (`worker/src/routes/{bills,recurring,transactions,receipts,auth}.ts`). Each was atomic in its write and non-atomic in its decision: a `SELECT`, a check in JS, then a `DB.batch` encoding a conclusion drawn from a row that could already have moved. D1 has no interactive transactions, so the fix throughout is to make the write itself the claim — a conditional statement inside the batch — and to report a lost race instead of applying a stale conclusion.
  - `POST /api/bills/:id/mark-paid` — read `last_paid_date`, checked `isBillPaidForCurrentPeriod`, then batched INSERT + balance + UPDATE. Two taps inserted two transactions and debited the account twice. Every statement now carries `(SELECT COUNT(*) FROM bills WHERE id = ? AND profile_id = ? AND (last_paid_date IS NULL OR last_paid_date <> ?)) = 1`, with the UPDATE last so the writes before it still see the pre-state; zero changes on the claim → 409.
  - `POST /api/recurring/:id/populate` — same shape against `next_date`. The guard is `next_date IS ?` bound to the value read, so the losing batch matches nothing. The invariant is one transaction per period advanced, not one per request: an overdue rule populated twice legitimately takes two periods.
  - `PUT` and `DELETE /api/transactions/:id` — the worst of the six, because it left permanent drift rather than a duplicate. Both paths reverse the transaction's OLD effect using values read before the batch, so two concurrent edits each reversed the same original: a 100 expense edited to 50 and to 30 credited 200 and debited 80, leaving the balance 50 out with no row to explain it. `unchangedSince(row, id, pid)` builds a predicate over exactly the fields the reversal arithmetic reads (`type`, `amount`, `amount_local`, `account_id`, `transfer_account_id`); every balance statement carries it and the row write moved to the END of the batch. A lost race is a 409, not a silent partial. Edits that touch only non-balance fields do not collide.
  - `POST /api/receipts` — `COUNT(*)` then insert. The insert is now `INSERT ... SELECT ... WHERE (SELECT COUNT(*) ...) < ?`, with the R2 object cleaned up on refusal by the existing catch. The pre-flight count stays so an over-quota upload is refused before the file is streamed.
  - `POST /api/auth/reset-password` — `SELECT ... WHERE used_at IS NULL` then an unconditional `UPDATE`, plus three unbatched writes. The SELECT no longer filters on `used_at`: spending the token is the only gate (`UPDATE ... WHERE id = ? AND used_at IS NULL`, 0 changes → 400), and the password change and the retiring of the account's other pending links are one batch. Two gates for one fact meant the read could refuse before the write was ever exercised, so nothing proved the write was conditional.
  - `GET /api/auth/verify-email` — same single-gate restructuring.
- **`apiPut` / `apiGet` / `apiDelete` / `apiPost` threw before parsing the error body** (`frontend/src/core/api.ts`), so every failure through them read `Request failed with status 409` and the sentence the server wrote for the user was discarded. `parseJsonResponse` already raises with the server's own wording; the pre-throw is gone.
- **A thrown API error now carries `status`** (`frontend/src/core/api.ts`, `errorStatus()`), and `Transactions.tsx` uses it: a 409 toasts the server's message and refreshes the list, instead of the previous `console.error` that left Save looking inert.
- **`readCookie` returned the first `fm_session` header value; a browser can hold several.** Cookie identity is `(name, Domain, Path)`, not name alone, so a browser that had visited both `tokencircles.com` and `dev.tokencircles.com` held two `fm_session` cookies — one scoped `.tokencircles.com`, one `.dev.tokencircles.com` — and the prod-scoped one domain-matches the dev API. RFC 6265 §5.4 sorts equal-path cookies oldest-first, so a first-match-wins reader deterministically picked the stalest one: sign-in succeeded, the redirect authenticated with the wrong token, and the user landed back on the login screen. Only on a browser that had used both origins, which is why it reproduced on one machine and nowhere else.
  - `readCookies` returns every value; `authenticateRequest` tries each and the first that verifies wins. `AuthResult` carries `cookieCount` and the most informative failure reason, so the log distinguishes "no cookie" from "three cookies, none valid".
- **The login rate limit counted successes.** A successful login proves the credentials are right; spending the anti-guessing budget on it means signing in and out across a few devices produces "Too many requests" for a legitimate user. Limits are now per-IP (30/15min) and per-email (10/15min), counted on failure only, and both buckets are cleared on success (`clearRateLimit`). `humanWait` renders the retry as "in about 4 minutes" rather than a bare "please wait a bit".
- **The bank-import account error is now on the field, not only at the top of the page.** `runBankTransform` refused with `setError('Choose a target account for every recognized file')` and nothing else; on a phone that line is off-screen by the time the button is reachable, so the refusal was indistinguishable from the button doing nothing.
  - `rowsMissingAccount(rows)` is extracted and exported from `importFlow.ts`, and **both** the transform's guard and the UI's red-marking now call it — so what is coloured red is by construction exactly what the transform refuses on. Unrecognized rows are excluded: the transform skips them, so demanding an account there would be an error the user cannot clear.
  - `bankFilesMissingAccount()` gates that list behind `showBankFieldErrors`, set on the first failed attempt. Derived rather than stored, so filling one in clears its own error with no second submit and removing a row cannot leave a stale index behind.
  - `AccountSelect` gains `invalid` / `invalidMessage`: a `--expense` border plus a 1px ring (a 1px border on a 13px control is easy to miss on a phone, which is the screen this is for), `aria-invalid="true"`, and the message under the control.
  - The row itself takes a red border and `data-invalid="true"`, and the first offending row is scrolled into view — marking a field only helps if it is on screen.
- **`vitest.config.ts` now mirrors `vite.config.ts`'s `css.modules.localsConvention: 'camelCase'`.** Without it a kebab-case class reached through its camelCase name — `styles.createCard` for `.create-card`, which is how this codebase writes them — resolved to `undefined` under test, so every rendered component carried `class="… undefined"` and no test could assert on a class at all. Found by writing the first test that tried.
- Tests: `rowsMissingAccount` (5) and `AccountSelect.invalid` (5). Five mutations run — flagging unrecognized rows, indexing among recognized rows only, dropping the invalid class, dropping `aria-invalid`, never rendering the message — each killed.

### Removed

- `frontend/public/manifest.json` — dead since VitePWA started generating `manifest.webmanifest`. Nothing linked it, and its `short_name` ("Circles") disagreed with the one actually being served.
- **Email verification for password accounts (Worker).** `users.email_verified` has existed since `0001_init.sql` and was written but never asked for: `POST /api/auth/register` inserted it as `0`, and the only things that set it to `1` were Google's own `email_verified` claim and completing a password reset. Nothing read it — login did not check it and `/api/auth/me` did not return it, so a password signup was indistinguishable from a confirmed one.
  - `0022_email_verifications.sql` — same shape and the same reasoning as `password_resets` (0005): only the token's SHA-256 is stored, single-use, superseded on resend, expiry checked at use time. 24h TTL, longer than the 2h reset TTL because a reset link is a live credential and a confirm link is not. The row keeps the `email` it was minted for as well as the user id.
  - `GET /api/auth/verify-email?token=&returnTo=` — a top-level navigation with nothing to fill in, so it does the work and bounces back to the app as `#everified=1` / `#everified_error=…`, the way the Google callback already does. `returnTo` goes through `isAllowedReturnTo`, an unknown token and a spent one get the identical answer, the token is spent whatever the outcome, and the account's address must still be the one the link was sent to — otherwise changing it after asking for a link would confirm the NEW address on the strength of mail delivered to the old one.
  - `POST /api/auth/resend-verification` (session required) — 3/hour per address on top of the per-IP cap, and answers `{ ok: true, alreadyVerified: true }` rather than an error when there is nothing to confirm. The 429 can be shown here, unlike forgot-password: the caller already proved the account is theirs, so there is no address-existence oracle to protect.
  - `renderWelcome` takes an optional `verifyUrl`, which turns the primary button into "Confirm your email" and demotes "Open Token Circles" to a text link. One mail rather than two — a welcome and a confirm arriving together read as a duplicate. `renderEmailVerification` is the stand-alone resend, where welcome copy would be wrong.
  - `/api/auth/me` returns `email_verified`; the banner is the only thing that reads it, and this is the call it already makes.
- **`<VerifyEmailBanner/>`** — mounted at the top of `<main>`, above the page host, since the pages there stay mounted and hidden and a per-page home would render it once per page. Self-checking (asks `/api/auth/me` itself, re-asks on every session change, so it appears straight after an in-session signup), dismissible for the tab via `sessionStorage`. It shows nothing when `/me` omits `email_verified` — which is how the legacy self-hosted backend answers — rather than reading the absence as "unverified" and nagging every user of it with a Resend button that server has no endpoint for.
- `core/emailVerification.ts` reads the `#everified…` fragment in `index.tsx` before render and strips it: it is not a page, so the hash router would resolve it to a 404, and a fragment left in the address bar re-announces the outcome on every reload.
- Tests: `worker/test/email-verification.test.ts` (17) and `frontend/src/{core,components}/__tests__/` (26). Each guard is covered by a test that fails without it — verified by mutation for the address-still-matches check, single-use consumption, the `returnTo` allow-list, the absent-field case and the Google-account case.

### Notes

- Worker only. The legacy Express backend has no `/api/auth/register` at all, and browser-only mode has no accounts, so there is nothing to verify in either.
- Soft gate on purpose, copying the shape used in mercurypitch: the account works unverified and the banner is the only consequence. Making it a hard gate is a one-line change in login, but it strands anyone whose confirm mail is lost.

## [5.9.3] — 2026-08-23

### Fixed

- **`POST /api/profiles/reseed-demo` was additive.** It deleted a hand-written list of seven tables (`transactions`, `budgets`, `loans`, `categories`, `accounts`, `savings_goals`, `bills`) and then called `seedThreeTierProfiles()`, which re-seeds a profile as soon as that profile has no transactions and then inserts into `portfolio_holdings` and `recurring_transactions` unconditionally. Neither table was ever deleted, so every call appended another full copy — a database reseeded four times held SPY x4 and VTI x4 — while the response still returned `{ ok: true, message: 'Demo data has been restored' }`.
- **The same endpoint cleared one profile and re-seeded three.** The clear ran against the active profile only, so the other two demo profiles kept their rows; since the seeder skips a profile that still has transactions, "restore the three example profiles" restored whichever one was active. A demo profile that had been emptied another way hit the opposite case — the seeder re-seeded it on top of the accounts, holdings and goals the clear never reached. It now clears every demo profile the caller owns before seeding, and answers 403 to a caller who owns none of them instead of wiping that caller's active profile.
- **`DELETE /api/profile/data` carried the identical seven-table list**, so "clear this profile's data" left `portfolio_holdings`, `recurring_transactions`, `tags`, `receipts`, `housings`, `category_mappings`, `budgets_zero_based`, `retirement_goals` and `emergency_fund_config` in place. It now clears the same full set. Per-profile `settings` are still kept — they are configuration, not data.
- **`ProfilesRepository.deleteAllDataForProfile` deleted `categories` before `budgets_zero_based` and `category_mappings`**, both of which hold real foreign keys into it while the connection runs with `foreign_keys = ON`. Deleting a profile that had either populated could fail on a constraint. The shared list is ordered children-before-parents.

### Changed

- `backend/lib/profileTables.js` is now the single source of truth for what belongs to a profile: 16 tables with a `profile_id` column plus 4 child tables reached through a parent (`transaction_tags`, `loan_rate_periods`, `loan_prepayments`, `account_balance_history` — the middle two have no foreign key at all, so nothing cascades them). `routes/profiles.js`, `ProfilesRepository`, `scripts/nuke-demo.js` and `scripts/nuke-all.js` all read it; the four copies they used to keep had already drifted apart.
- `ProfilesRepository` gains `clearDataForProfile(pid, { includeSettings })`; `deleteAllDataForProfile` is that plus the profile row.

### Added

- `backend/test/unit/routes/profile-data-clearing.test.js` — in-process supertest against the real
  router, real repositories and the real seeder.
  - **Reseed.** Reseeds twice and asserts every table holds identical per-profile counts
    (`Math.random` is pinned, because the seeder randomizes how many dining/lunch/health rows it
    writes), asserts one holding per ticker, asserts a demo profile emptied by other means is
    rebuilt rather than doubled, asserts a stale row planted in profile 3 is gone after a reseed
    run from profile 1, and asserts a caller who owns none of the demo profiles gets a 403 with
    their own data untouched.
  - **Clear.** Plants a row in every per-profile table and then names the tables that still hold
    rows after `DELETE /api/profile/data`, so a failure says which table the delete list forgot
    rather than that a count was wrong. Rows are planted from `PRAGMA table_info` rather than a
    hand-written list, so a per-profile table added to `schema.sql` later is probed by the next
    run instead of being quietly skipped; child rows hang off a parent of the same profile,
    because `loan_rate_periods` and `loan_prepayments` declare no foreign key and
    `PROFILE_CHILD_TABLES` is the only place that link is written down. Also covers what the
    clear deliberately keeps — per-profile `settings` survive it, and deleting the profile
    outright takes them with it.
  - **Schema drift.** `PROFILE_DATA_TABLES + settings` must equal every table in `schema.sql`
    carrying a `profile_id`, so a new per-profile table cannot be added without landing in the
    shared list.
  - Eight of the twelve fail on the pre-fix tree. One fails with a 500 rather than an assertion:
    the old order deleted `categories` while `budgets_zero_based` and `category_mappings` still
    pointed at them. That path had no test at all — `BE-PRF-019` only asserted the response says
    `ok: true`, which it also said while leaving holdings, tags, receipts and housing behind.

### Notes

- Legacy backend only. #375 ("make destructive operations complete") swept the same class of bug out of the IndexedDB adapter and the Worker but never touched `backend/`, which is what a self-hosted Docker install runs. The Worker's `reseed-demo` calls `clearProfileData` and has no three-tier seed; browser-only mode does `clearAllData({ includeProfiles: true })` before `seedDemoProfiles()`. Both were already symmetric.

## [5.9.2] — 2026-08-23

### Added

- `shared/retirement.ts` — a month-by-month projection model with no I/O, run by the Worker
  and by the browser-only storage layer, replacing three hand-written copies that disagreed
  with each other and with the chart the page drew from their output. Covers what the old
  code could not express: inflation as a real/nominal pair rather than a discarded
  parameter, an opening balance, planned income steps and annual raises, dated expense
  periods, several lifestyle targets at once, and a return band.
- Simple and Advanced modes on the planner (`frontend/src/features/RetirementPlanner.tsx`,
  `settings().mode: 'simple' | 'advanced'`). Simple takes a contribution, a return and a
  target spend. Advanced projects income and spending separately — planned raises, a job
  change, a career break, dated periods of higher spending — and adds an allocation section
  ("Work the return out from an allocation") that derives the expected return from how the
  money is split rather than taking a typed rate. Both drive the same `shared/retirement.ts`
  projection; Simple is a reduced surface over it, not a second calculation.
- Inflation is a control, not just a model parameter (`RetirementPlanner.tsx`). On, the chart
  reads in today's money and the target line is flat — which is the point of reading it that
  way, since a target that drifts with inflation cannot be aimed at. Off, everything is
  nominal. The rate is kept either way, so toggling is non-destructive.
- `shared/retirementSettings.ts` — the saved shape of the assumptions, its normaliser, and
  derivation of unset fields from a user's accounts and transactions. The settings row is
  JSON last written by whatever version of the app saved it, so every field falls back
  rather than throwing; rates are clamped to a range a projection survives, expense windows
  that end before they start lose the end rather than silently contributing nothing, and
  duplicate lifestyle ids are made unique. Normalisation runs before storage as well as
  after, so the row can only ever hold something the model accepts.
- `GET`/`PUT /api/retirement/settings` on both runtimes. GET returns the saved assumptions
  with anything unset derived, plus what was filled and where from, and what could not be
  answered from the data at all.
- `frontend/src/features/RetirementPlanner.tsx` — the editable panel. The projection runs
  in the browser from the shared module, so the chart redraws on every keystroke instead of
  after a round trip, and still agrees with the server by construction. Only saving is a
  request.

### Fixed

- Every copy of the projection accumulated interest in a bucket that was never added back
  to the balance before the next month's return, so gains earned nothing. Over 30 years at
  7% that is 303k where the answer is 761k. The model is checked against closed-form
  arithmetic — a lump sum has to land on `pv * (1+r)^n`, level contributions on the annuity
  future value — which the replaced code fails outright.
- Annual rates were converted to monthly by dividing by twelve, which overstates the return
  by roughly 3% of itself at 8% and compounds from there. Now `(1 + r)^(1/12) - 1`
  everywhere, including `/api/calculators/retirement`.
- Real returns are netted with Fisher rather than by subtraction: 8.1% against 3.5% is
  4.44% real, not 4.6%, which is ~11% of the final balance over 40 years.
- `/api/calculator/retire` reported the balance after twice the projection horizon as
  "savings at retirement". It now reports the balance at the retirement age.
- The browser-mode FIRE calculator accepted an `inflationRate` and discarded it. It is
  passed through.
- `/api/retirement/projection` had always accepted overrides on the query string; the page
  called it with none, and had no controls that could have supplied any. The page now owns
  the inputs.

### Changed

- An income step now sets the salary outright instead of only raising it. It previously
  applied only when it beat what raises had already produced, so a sabbatical or a career
  change typed into the field was silently discarded and the chart did not move. Raises
  compound from whatever the step set, and a step already in force at the start month is
  the opening income. The spreadsheet fixtures are unaffected -- their steps all increase.
- `projectRetirement` clamps the horizon at 150 years. No plan reaches it, but
  `/api/calculator/retire` builds a horizon from a retirement age taken straight from the
  request body, which could otherwise allocate a row per month without bound.
- A month still being typed (`2026`) no longer counts as a start date. Comparing it yielded
  NaN, which fails every comparison, so an expense period quietly applied from the beginning
  of time while the user was mid-keystroke.
- "Plan until age" is disabled, with a reason, until a date of birth is set: stopping at an
  age means nothing without a date to count it from, and the projection ignored the field.
- The withdrawal-rate hint no longer prints "Infinityx your annual spending" when the field
  is cleared.
- The retirement page's chart came from a fourth formula applied to the endpoint's output
  (`cumulative += annual_contribution * (1 + return/100)^y`), which is neither the
  endpoint's arithmetic nor correct. The page renders the shared model's own series.
- Two e2e assertions on the retirement page stop swallowing a slow first paint into a fixed
  timeout, and retry properly instead.

### Changed

- **Removed 84 verbatim-duplicated rules from five CSS modules** — 519 lines, all pure deletions: `CategoriesPage` (-43 rules, lines 301-579 duplicated 580-858), `BudgetsPage` (-21), `GoalsPage` (-13), `HousingPage` (-5), `RetirementPage` (-2). Only rules whose selector _and_ whole source span (comments included) were byte-identical were touched, and the last occurrence is the one kept — the copy that already won the cascade, so nothing that sat between the copies changes. A selector repeated with _different_ declarations is a deliberate override and was left alone: `.btn-primary` appears twice in each of these files on purpose, the second time to apply the azure-glass recipe. This supersedes the note in 5.9.1 that the duplication was left for a separate change.
- Verified by rebuilding before and after and comparing the emitted stylesheets: after normalising the CSS-module name hashes (they embed file content and line numbers, so every generated class name shifts), all five affected chunks expand to an identical ordered list of selector/declaration pairs. The only textual difference is in `Retirement.css`, where esbuild now merges `.goal-balance` and `.goal-progress` — adjacent once the duplicates were gone — into one selector list.

- **Ten selectors that overrode themselves are now single rules.** `.modal-overlay` (Accounts), `.analytics-chart` / `.rate-label` / `.rate-value` (Analytics), `.budget-summary` / `.stat-item` / `.btn-outline` (Budgets), `.goal-progress` / `.goal-actions` (Goals) and `.ruleEditor` (Tags) were each declared twice in one file, the later copy quietly winning on some properties. They are merged into the first declaration, keeping the resolved value of every property.
- Each merge is proven order-independent before it is applied: no rule between the copies has equal specificity, sets an involved property, _and_ can land on the same element (checked against the class combinations the JSX actually puts on one element, so two single-class rules only count as a conflict when some element carries both). Declaration order was checked for shorthand/longhand hazards — `border` next to `border-radius` is not one, since `border-radius` is not part of the `border` shorthand.
- Verified by rebuilding: every selector in every built chunk resolves to an identical set of declarations.

- **The primary-button skin is defined once, in `styles/index.css`.** The azure-glass recipe was pasted into thirteen stylesheets, and in twelve of them appended a second time so it could override the solid fill the same file still declared — that appended block is what made deleting a duplicated rule look risky in the first place. Six tokens (`--btn-primary-bg`, `-fg`, `-border`, `-shadow`, `-bg-hover`, `-border-hover`) now name what the theme primitives are used for, and each page's single `.btn-primary` rule consumes them while keeping its own geometry. 240 lines removed, 116 added. Component modules that never got the retrofit (Layout, Spotlight, SettingsDialog, RecurringSection, DashboardSettings, BulkActionBar) are deliberately untouched: pulling them in would change how they look, not how they are written.
- Each page's `:hover` and `:hover:not(:disabled)` rules are collapsed into one `:hover:not(:disabled)`. That is the single deliberate behaviour change: **hovering a disabled primary button no longer applies the hover style.** It used to turn solid blue on nine pages (Dashboard, Transactions, Accounts, Budgets, Goals, Housing, Bills, Categories, Import), drop to 90% opacity on Retirement and brighten on Portfolio, because the plain `:hover` rule outranked the appended skin and nothing excluded disabled buttons.
- Verified in a browser rather than on paper: a probe carrying each page's own hashed button class, measured base and hover across all 13 pages. **4,544 computed values compared for enabled buttons — zero differences.** For disabled buttons the only differences are the eleven described above. Hover is a real mouse move and every measurement asserts `el.matches(':hover')`; an earlier attempt forced hover over CDP, which failed silently on some probes and hid most of these differences.

### Removed

- **Nine CSS modules nothing imported**, 629 lines that never reached a bundle: `Button`, `Card`, `Filter`, `Table`, `ModalContent`, `ModalActions`, `TaskList`, `CategoryMultiSelect` under `components/`, and `Page` under `pages/`. These are the shared-component stylesheets from the SolidJS migration whose contents were copied into each page module — the origin of the duplication above. They looked referenced under a substring grep: `Button.module.css` also matches `ExportChartButton.module.css`, and `Page.module.css` matches every `*Page.module.css` in `features/`.

### Added

- `cssModuleHygiene.test.ts` guards both defects for every `*.module.css`: no rule repeated verbatim inside one file, and no module left unimported. Both fail on the pre-change tree.
- `vitest.config.ts` now sets `css: true`. Under the default (`css: false`) vitest short-circuits every CSS import to empty content, so a `?raw` import of a stylesheet resolves to an empty string and any test asserting on stylesheet source passes vacuously ([vitest#10788](https://github.com/vitest-dev/vitest/issues/10788)). Cost measured at roughly +1s on the full suite, with all 1001 tests unaffected.

### Added — planner interaction

- `NumberField` — a numeric input that renders once untracked and syncs from the model only
  while `document.activeElement` is not the input. A controlled `value={n}` compiles to an
  effect that writes on every model change, and a partly-typed number (`3.`, `-`) makes
  `<input type="number">` report `value === ''` while still showing the text, so any write at
  that instant discards the keystroke.
- `MonthPicker` — a month `<select>` plus a year `<select>`, emitting and accepting `YYYY-MM`,
  replacing `<input type="month">`. The native control steps to a birth year one year at a
  time.
- `InfoTip` rewritten. The first version used the native `title` attribute, which is
  hover-only: on a phone every explanation in the app was unreachable. It opens on hover, on
  focus and on tap, pins on click, closes on Escape / outside press / blur, and is
  `position: fixed` from the trigger's measured box so it escapes any `overflow` ancestor and
  occupies no layout. Writing its tests turned up that Escape closed the panel and the focus
  it handed back reopened it in the same tick, so Escape appeared to do nothing.
- `RangeField` — a themed slider. Used for the withdrawal rate, paired with the existing
  number box, which doubles as its readout.
- `Toggle` gains a compact size and an optional label rendered inside the button. Putting the
  text in the control is what makes clicking the words flip it and what names the control for
  a screen reader; a `<label>` wrapped round a `<button>` does neither. The pill moved into
  its own span, so a label-less toggle is the same 44x26 box it always was.
- `frontend/src/features/lifestyleMarkers.ts` — a Chart.js plugin drawing a dashed line at
  each lifestyle's crossing with a pill label in that lifestyle's target-line colour. A
  plugin rather than an HTML overlay: it redraws with the chart on every data change, resize
  and theme swap, and clips to the plot area. Stateless — the markers arrive through
  `options.plugins.lifestyleMarkers`, because one plugin instance is shared across updates.
  Pills stack when they would overlap and labels are truncated with `measureText`.
- `frontend/src/features/chartZoom.ts` — scroll, pinch and drag over the x scale's
  `min`/`max`, which a category scale reads as point indices, so the axis relabels itself
  from whatever range it is given. No new dependency: `chartjs-plugin-zoom` would have been
  one for behaviour that is a hundred lines of arithmetic, and the window maths is separated
  from the DOM so anchoring, clamping and gesture fall-through are testable without a canvas.
  A wheel that would zoom out from the full extent does not `preventDefault`, so the chart is
  not a trap you can never scroll past.
- `Chart` takes an inline `plugins` array.
- `shared/retirement.ts` gains `yearsOfWithdrawals(swrPct, realReturnPct)` —
  `ln(s/(s-r)) / ln(1+r)`, with the pot cancelling out. Infinite when `s <= r`, `1/s` at
  `r = 0` (the formula's limit, where it is otherwise 0/0), zero at `r <= -1`.

### Fixed — the planner

- Editable lists used `<For>`, which keys by reference, over `.map(x => ({...x}))` — a new
  object per keystroke, so every row's DOM was disposed and rebuilt and focus went to
  `<body>`. Now `<Index>`, which keys by position. A `.claude/skills/solid-forms` skill
  records this and the controlled-input rule, with review greps, since it had been fixed and
  reintroduced before.
- Derived numbers are rounded. A contribution derived as a difference of two averages could
  be `7.292500000001382`, which is not a whole multiple of the field's `step` and so is
  `:invalid` — and one invalid field blocks the whole `<form>` from submitting, so the plan
  could not be saved at all.
- `deriveSettings` decided "the user has not set this" by comparing the stored value to the
  default. Every default is also an ordinary answer, so saving one was indistinguishable from
  never having saved: a contribution of 500, a net worth of 0, an income or spending of 0, a
  retirement spend of 2000. It now takes the **stored row** rather than a normalised object
  and asks which keys are present — normalising invents a default for every absent key and
  destroys exactly the distinction the function turns on. A key counts as set when present
  and not null, since `null` is how the client says "no value" for an optional field such as
  `birthMonth`. All three loaders return raw rows to match. Mutation-checked: restoring the
  old sentinel for any of the five numeric fields fails a test each.
- Both `PUT /api/retirement/settings` handlers re-derive and return `filled`/`missing`.
  Saving is what stops a field being derived, so a client that only took `settings` back went
  on crediting "filled in from your data" for figures the user had just typed.
- In browser mode the settings store is keyed by `key` alone — no profile column — and the
  assumptions were saved under a bare `retirement_settings`, so every profile in the browser
  shared one plan. The profile is now part of the key; a row saved under the old key is
  adopted by whichever profile opens the page first and the old row removed. Both server
  runtimes were always correct, separating profiles through the settings table's
  `(key, profile_id)` primary key. The legacy backend keys per profile rather than sharing
  the Worker's plain key because its settings repository looks rows up by key alone with no
  profile filter.
- The retirement page reloaded through `onMount`, which under the keep-alive page host
  (#317) fires once per session, so a profile switch left the panel showing the previous
  profile's plan. Now `refetchOnActive`, which refetches while visible and defers while
  hidden. Reverting it fails two of three tests.
- `GET`/`PUT /api/retirement/settings` added to the legacy backend, which had no route for
  them — a guaranteed 404 on every visit, surfacing as an intermittent E2E failure whenever
  `page-loading.spec.ts` sampled the console at the wrong moment. The Import page was
  requesting endpoints that server never had for the same reason, with the same result; it
  no longer calls them when the backend is the legacy one.
- `verifyTurnstileDetailed` reads Cloudflare's `error-codes` and separates a deployment fault
  (`invalid-input-secret`, `missing-input-secret` — logged, answered 503 with
  `captcha_not_configured`) from a client one (403). `/api/health` reports
  `captcha: configured | disabled | missing`, and `secret:{dev,prod}` now sets
  `TURNSTILE_SECRET`, which is how an environment came to be a secret short with nothing to
  notice it: `5caef64` switched the dev widget on, the dev worker had no secret, and
  `verifyTurnstile` took its fail-closed branch for every password sign-in from that day.

### Changed — planner layout

- Field hints move from block text under the controls into info tips on the labels. A field
  that carried one was taller than the field beside it, so its control sat out of line — the
  date-of-birth picker floating above the net worth box. An e2e test measures it: no field
  may carry text below its control, checked across every field in the form, so the next hint
  someone adds inline is caught wherever it lands.
- The left rail is 440px rather than 360px, `.form-row` aligns on the end edge, and
  `.list-row` wraps rather than shrinking its month selects to 80px.
- Skeleton placeholders are tinted from `--primary` via `color-mix(in oklab, …)` in both
  themes, at percentages chosen to keep their perceived weight (dark luminance 44.2 -> 42.8,
  light 215.9 -> 216.5).

## [5.9.1] — 2026-08-22

### Fixed

- **Orphaned `categories` route.** `App.tsx` navigates to each spotlight step's `requiredPage`, and the Categories tour's page is `categories` — a route present in `router.tsx` but absent from `navItems`, so it was reachable only via the tour or a hand-typed `#categories`. Added to the sidebar between Transactions and Accounts. Bills' "Categories" is a count of subscription groups and Budgets' is an embedded editor, so neither replaces the standalone manager.
- `.category-header` was `display: flex` with no `gap`; the 40px icon chip and the name rendered 0px apart. Set to `gap: 12px`, matching `.catCardHeader` on the Budgets page. The rule is triplicated in `CategoriesPage.module.css` (lines 570-839 duplicate 300-569 verbatim); all three copies were updated. The duplication itself is left for a separate change, since removing it can alter cascade order.
- `.color-btn` / `.color-picker-btn` were 24px circles with no flex centring and default button padding, so the 12-14px check SVG sat on the text baseline instead of the centre. Now `display: flex` + `padding: 0`; measured offset from centre is 0x0 in both the card swatches and the modal.
- Category icon fields were capped at `maxlength="2"` while advertising `e.g., food, home, car`. Raised to 32, and `getCategorySvg` now resolves a typed value through `iconFromUserValue`: exact `iconNameMap` key first, then the same keyword matching used on category names, so "food" and "groceries" land on real glyphs. `Object.hasOwn` guards the lookup so `constructor` / `toString` cannot resolve to a non-icon object now that longer strings are typeable. Applied to both `Categories.tsx` and the add-category modal in `Budgets.tsx`.
- The icon preview is a `createMemo`, not a bare `<CategoryIcon>`: a Solid component body runs once, so passing the signal as a prop rendered the icon held at mount and never updated as the user typed.

### Added

- `frontend/scripts/walk-tours.mjs` (`pnpm run test:tours`) — walks every spotlight tour step in a real browser against the seeded demo account and fails a step on either the app's own `targetMissing` banner or a degenerate highlight rect. 51 steps across 15 tours, desktop and mobile. Not wired into CI by choice; it is a pre-tag gate, documented in the `prod-update` skill.
- `spotlightStore.test.ts` gains two guardrails: every route in `router.tsx` must be reachable from the sidebar, and no tour may navigate to a page the sidebar omits. Both fail on the pre-fix tree.
- `.claude/skills/` is now tracked (`.claude/*` ignored, `!.claude/skills/`), carrying the `tour-check` and `prod-update` skills.

## [5.9.0] — 2026-08-21

### Added

- Tag rules — saved filters that attach a tag to matching transactions, implemented identically in both runtimes. Matching semantics live in `shared/tagRules.ts` (imported by the Worker and by the IndexedDB handlers) so a rule can never match differently in cloud and local-first mode: normalization coerces any stored/POSTed blob into a complete criteria object, unknown fields narrow rather than widen a rule, inverted amount/date bounds are swapped, and empty criteria match nothing so a half-filled rule can never sweep the ledger during a bulk apply.
- Storage: Worker migration `0021_tag_rules.sql` (`tag_rules` with profile/tag/`(profile_id, auto_apply)` indexes and `ON DELETE CASCADE` from `tags`); IndexedDB `DB_VERSION` 11 → 12 adds a `tagRules` store with `by_profile` / `by_tag` indexes. Criteria are stored as an opaque JSON blob — rules are always evaluated in memory, never compiled into SQL, so new condition types need no migration.
- API (both runtimes): `GET /api/tags/summary`, `GET|POST /api/tags/rules`, `POST /api/tags/rules/preview`, `PUT|DELETE /api/tags/rules/:ruleId`, `POST /api/tags/:id/apply`, `GET /api/tags/:id/summary`. Literal `rules` / `summary` segments are registered before `/api/tags/:id` (same ordering constraint as `categories.ts` `/mappings`), covered by a routing regression test. Apply is idempotent via `INSERT OR IGNORE` on `transaction_tags`; a single-rule apply pushes date/type/category/account conditions into SQL as a pre-filter only, with the shared matcher still making the final per-row decision, and reports `scanned`/`truncated` against a 20,000-row scan cap.
- Transaction create in both runtimes applies `auto_apply` rules to the new row after the balance batch commits, fail-soft: a tagging error can never fail or roll back a transaction the user successfully saved.
- New `Tags` page (`features/Tags.tsx`, registered in `router.tsx`, `PageName`, and the sidebar's Analytics group) with tag CRUD, per-tag totals for the global focus period, a monthly income/expense/transfer chart, a category breakdown, and a rule editor with dry-run preview and apply-to-existing. `#transactions?tag=<id>` deep-links into a filtered transactions list, adopted on `hashchange` as well as mount since pages stay mounted once visited. The link's source affordance is a "View" action on the tag chips rendered on the Transactions page itself, so a tag is a way into its own filtered list rather than only a label.
- Destructive and backup manifests updated for the new table: `tag_rules` is listed before `tags` in the Worker's profile-cleanup and backup `PROFILE_TABLES` (FK on `tag_id`), included in Worker export/restore with `tag_id` remapped through the restore's tag map and validated against the backup's tag ids, and added to IndexedDB `clearProfileData`, `clearAllData`, export/import, and the backup validator's optional/profile-scoped array lists.
- Bulk tag/untag endpoint `POST /api/tags/:id/transactions` (`{ transactionIds, mode: 'add' | 'remove' }`) in both runtimes, powering the Transactions selection-bar **Tag** action (Add/Remove toggle, multi-select chips, inline tag creation). Additive — adding leaves a row's other tags intact (unlike the whole-set `PUT /api/transactions/:id/tags`), and `add` is idempotent via `INSERT OR IGNORE`. Transaction ownership is validated against the active profile before linking, since `linkTransactionsToTag` is not itself profile-scoped (its rule-apply caller passes an already-scoped id list). `TAG_RULE_SCAN_LIMIT` moved into `shared/tagRules.ts` so the Worker's SQL `LIMIT` and the IndexedDB runtime's in-memory scan cap agree; the local scan now orders newest-first and reports real `scanned`/`truncated`.
- Saved import sources ("Connected Sources") — a reusable Google-Sheet link with its column mapping, category types and schedule. Worker migration `0020_import_sources.sql` plus `routes/import-sources.ts`; IndexedDB gets the mirror store and `handlers/importSources.ts`. The column mapping is persisted BY HEADER NAME rather than column index, resolved back to indices at fetch time (`shared/importMapping.ts`), so a source survives the sheet owner reordering columns.
- Daily cron sheet sync (`worker/src/import-sync.ts`), wired into the Worker's `scheduled` handler on the `0 8 * * *` trigger. Each `schedule='daily'` source is fetched server-side and run through the SHARED `executeImport` with a fresh `importId`, so the execute-side dedup lands only genuinely new rows and previously imported transactions are never disturbed. Best-effort per source: one unreachable sheet cannot stop the rest. Public sheets only — no credentials are stored.
- `shared/importNumber.ts` — one number parser for both runtimes, replacing the divergent hand-rolled copies. A single `.` or `,` is always the decimal separator (never thousands grouping); with both present the last one wins; grouping is validated strictly, so `1,2,3` and `12 34` stay rejected. Values are rounded to two decimals, and the result carries flags (`ambiguous-separator`, `rounded`) that the caller turns into a per-row warning. The `rounded` flag fires only when the value actually moved half a cent, so float residue does not flag hundreds of clean rows.
- `shared/importCsv.ts` — a single RFC 4180 scanner that tracks quote state across newlines, replacing two hand-rolled parsers that split into lines first. Both dropped any row containing a quoted line break and replaced it with shifted junk rows, silently. Also handles the `""` escape and strips a leading BOM, which would otherwise ride along inside the first header and break a saved header→column mapping.
- `shared/importRowChecks.ts` and `shared/importRowLabel.ts` — row-level validation and the human label used in rejections and warnings, shared so the two runtimes cannot diverge on which rows import.
- Theme resolution split into `applyTheme()` (paints, does not persist) and `setTheme()` (persists), with `hasExplicitChoice()` deciding whether the OS preference is followed. Previously the first `prefers-color-scheme` change wrote a preference and the app stopped following the OS from then on.
- `core/hashRoute.ts` centralizes hash→page resolution with explicit aliases and non-page routes, so an unknown hash renders a 404 page instead of leaving the previous page mounted.
- Loading skeletons for the Transactions, Dashboard and Budgets pages, replacing the bare word "Loading". The app-wide `.sr-only` class the status roles depend on was missing and is now defined.
- Tests for the daily sheet sync (`worker/test/import-sync.test.ts`) and for saved-source CRUD in both runtimes. The cron test pins the schedule string against `wrangler.jsonc` per environment — the coupling that would otherwise let a schedule edit switch the sync off with nothing failing — plus dedup across runs, header-name remapping, skip-without-syncing on a lost column, and per-profile isolation.

### Changed

- Account and Settings currency selectors now share one complete currency list. Currency inputs are normalized to uppercase three-letter codes instead of being limited by the old six-code frontend validation list.

### Fixed

- Local transaction lists now resolve `tags` from `tag_ids` against the `tags` store rather than trusting each row's denormalized copy, so renaming or recoloring a tag is reflected everywhere without a data migration; `tagsUpdate`/`tagsDelete` also write through to the stored copies, and deleting a tag drops its rules so it cannot keep auto-tagging.
- Tag-rule apply/preview no longer exceed D1's ~100 bound-variable limit: the "already tagged" `COUNT` chunked its id IN-list at 100, so together with `tag_id` it bound 101 variables and returned 500 whenever a rule matched ≥100 rows (the "apply to all previous" case). The link helper and the preview loop now chunk at 90; a 105-row apply regression-tests it.
- The single-rule date pushdown and the summary date window now compare `substr(date, 1, 10)` instead of the raw `date` column, matching the shared matcher's day-slice — so a transaction whose stored `date` carries a time component is no longer dropped from a same-day `dateTo` in the Worker while the IndexedDB runtime keeps it.
- Tags page layout and affordances (no change to matching, storage or the API). Selection is stated rather than implied — a left rail, tinted surface and focus ring on the selected card, a context bar naming the tag in its own colour, and "Rules for <tag>" on the rules card; a lone tag selects itself, since leaving it unselected hid the rules behind a click nobody knew to make. The rule count moved out of the card's main button into its own button that selects the tag and scrolls to its rules ("Add rule" when there are none) — nested inside, it could not be clicked on its own. The rule editor's `repeat(auto-fit, minmax(230px, 1fr))` packed ten unrelated fields into four columns on a wide screen; it is now a capped single column in four labelled sections. Multi-rule OR is stated on screen, and `#transactions?tag=<id>` appends `&period=all` when the tag has nothing in the focus period, so the link cannot land on an empty table that reads as a broken filter.
- Tags page: the detail chart and category breakdown refetch after "apply to existing"; an open rule draft resets when the selected tag changes (it no longer silently retargets the rule to the newly-selected tag); an in-flight preview can no longer overwrite a newer edit; the rule editor's category/account chips are scoped to the active profile; and the local `PUT /api/tags/rules/:id` returns `{ ok }` to match the Worker and the client type.
- Destructive operations now use complete, child-first cleanup manifests. Worker/D1 executes profile cleanup atomically with `DB.batch`, removes receipt objects from R2, and includes account history, transaction-tag links, loan rate/prepayment children, mappings, import logs, and every profile-owned feature table. IndexedDB uses one multi-store transaction and deletes balance history by the target account IDs. `Reset All` targets every profile owned by the signed-in user while preserving the profile records; client-only demo reseeding is the only action that replaces profiles. Account deletion is enabled with typed confirmation in production and removes user-scoped reports, error logs, reminders, reset tokens, and all profile data.
- Category reset preserves canonical default category IDs where possible, updates their metadata, detaches nullable references to removed custom categories, deletes dependent budgets that require a category, and reseeds the same default set in both runtimes. Regression tests cover cross-profile survival, all supported stores/tables, R2 deletion, category referential integrity, account deletion, and D1 rollback on an injected failure.
- Account starting/current-balance fields are locale-safe text inputs: the raw value is preserved while typing so the caret does not jump, and submission accepts either comma or dot decimals while rejecting ambiguous thousands-separated values.
- Manual account creation and import-created accounts now use the configured local currency in both the IndexedDB/serverless and Cloudflare Worker paths. Missing or malformed currency preferences fall back to EUR; currency-less imported transactions use the same fallback so their account and ledger currency cannot diverge. Worker account/settings defaults were aligned to EUR.
- Subscription catalogue custom prices now have separate draft and committed state: typing preserves raw comma/dot input and caret position, the row checkmark validates and visibly commits the normalized price/total, and batch Add validates and commits any remaining drafts. Invalid, zero, or ambiguous values stay highlighted and never reach `/api/bills`; component tests cover checkmark commit, API payload, malformed input, and caret preservation.
- Bill and Housing modal headers now share the compact `OrbitalAccent`, replacing their straight header rule with the branded orbit. Their shared `ToggleField` keeps Autopay as a borderless title/subtitle and switch row with stable narrow-modal layout and `aria-labelledby`/`aria-describedby` wiring.
- Bill mutations now include `autopay`; IndexedDB create/update responses normalize it to a boolean, and Worker/D1 adds and persists the missing `bills.autopay` column. Worker partial updates preserve unrelated bill fields. Regression tests cover the form payload plus local and Worker create/list/update/get round trips.
- Account recent-activity amounts now use `accountActivityPresentation()` for explicit income, expense, and transfer states. Transfers use `var(--transfer)` and a neutral `±` prefix rather than falling through to the green income presentation.
- Import no longer rejects a row for having no description, and no longer rejects a row for having no date — a dateless row imports dated today and says so. The blank-description rejection existed only in the IndexedDB runtime, so the same sheet imported cleanly in cloud mode while silently losing hundreds of rows locally.
- Rejected-row messages identify the row by its date and description instead of a bare index, and a self-transfer names the account both legs resolved to and the column each came from. The preview surfaces the per-row warnings (rounded amount, guessed date) alongside the rejections.
- The import preview's row numbers now match the spreadsheet's own row numbers (`sourceRowNumber`), instead of being one off.
- The daily sheet sync records `rows_skipped_invalid` and `rows_with_warnings` in the session it writes to Recent Imports, and no longer stamps `last_synced_at` when `executeImport` rejected the batch. Nothing is watching a cron run, so a guessed date or a rounded amount had no way to reach the user at all.
- E2E: the transaction-create spec pinned a hardcoded future date that the calendar eventually overtook, failing the suite on a date rather than a change.

## [5.8.0] — 2026-07-21

### Added

- Delete-a-recent-import (undo a batch). Serverless now stamps `import_id` on inserted transactions (the worker already did); a new `DELETE /api/import-logs/:id` on both runtimes deletes the batch's transactions by `import_id`, recomputes account balances, and drops the log row. Imports predating batch stamping (no `import_id`) delete 0 transactions and just clear the log entry. Frontend: a confirm-guarded "Delete import" button on each Recent Imports entry (toast feedback). (#369)
- `new_accounts` in the import dry-run response — serverless `detectNewAccounts`, worker `newAccts` — surfaced as a "New accounts to create" list in the preview (the account-typed counterpart to the existing new-categories list, which excludes account values). (#368)

### Changed

- Import dedup is multiplicity-aware. A row is skipped only when it matches a transaction that already existed before this import, consuming one matching amount per row from a per-key multiset; identical rows within a single import all import instead of collapsing to one. Bank/1money rows carry a date but no time, so genuine same-day repeats (multiple `UPLATA NAKNADE` fees, repeated same-amount top-ups) were being silently dropped and balances understated. A re-import still dedupes (existing copies consume the incoming ones one-for-one). Preview: within-batch identical rows are "potential duplicates", selected and imported by default (bank-file uploads, which dedupe on a per-second timestamp, stay deselected), each showing the counterpart row it matches (`date · description · amount` / `= row N`). Applied to the serverless (IndexedDB) and Cloudflare worker execute paths + `detectDuplicates`; the Express backend is intentionally out of scope (see ROADMAP). (#368)

### Fixed

- Serverless import now seeds its account map with all existing accounts by name (matching the worker/Express) and falls back to it for the source (means_of_payment) leg of any transaction type — so a transfer whose destination names an existing account resolves both legs instead of one-siding (`transfer_account_id` null) and draining the source. Also adds a `detectNewAccounts` preview list. (#368)
- Account-map keys are trimmed as well as lowercased on both creation/seed and per-row resolution (worker `loadAccounts` key + created account name, serverless `normalizeKeys`), so stray whitespace in a category/account value (e.g. `Revolut ` from a sheet cell) no longer stores the account under `revolut ` while the trimmed lookup `revolut` misses it. On the worker — which resolves the two legs independently — that mismatch dropped only the destination and showed `Erste Current → —` on a fresh import; gviz strips trailing whitespace, so the sheet looked clean. (#370)
- `fromToLabels` now renders an account-to-account transfer's destination from the resolved `transfer_account_id` account name. The destination of such a transfer lives in `transfer_account_id` (not a category), so `category_name` is null and the "to" collapsed to `—` even though the leg was linked and the balance correct. `TransactionTable` builds an id→name map from the accounts it is now passed and hands the resolved from/to names to `fromToLabels` (falling back to the stored `means_of_payment` / `category` text). Display-only; no data change. (#372)

## [5.7.1] — 2026-07-17

### Fixed

- SubscriptionCatalogModal: the price ✓ was a decorative `aria-hidden` selected-indicator with no handler — clicking it bubbled to the row toggle and deselected the item, discarding the typed price (re-selecting reset to the catalog default). Now a real apply button: `stopPropagation`, normalize the raw text (`,`→`.`, empty → catalog default) and keep the item selected; Enter in the field applies too. `.check` is inert (`pointer-events:none`) until `.tok.on`. The submitted amount always flowed through `priceOf()` at read time, so this is a display/UX fix, not a data fix.
- Empty-state create button was left-aligned: `.empty-state` used `text-align:center`, which centers text but not the `display:flex` button. Now a centered flex column across Goals/Housing/Retirement/Budgets/Accounts/Categories (Bills already had it; Dashboard has no CTA). Loans has no empty-state styling at all — separate follow-up.
- Quick Add categories (⌘K command bar + Guided Orbit) were loaded once at app mount and never refreshed, so after a profile switch the picker showed the previous profile's categories, the natural-language parser matched foreign ones, and an entry could be saved with a `category_id` not in the active profile (silently failing to add) until a full reload. A shared `reloadQuickAddCategories()` now runs on profile switch (`profileVersion`) + sign-in and on each quick-add open (category CRUD refetches locally without bumping `profileVersion`, so the open-trigger is needed alongside the switch-trigger). Ordering is safe: `selectProfile` writes `currentProfileId` before bumping the version, and the profile id is read from localStorage at request time.
- Guided Orbit (the floating + quick-add) shows on desktop but had no title and forced clicking the on-screen keypad: added an "Add transaction" heading and physical-keyboard entry while open — digits / `.` / Backspace / Enter (advance, or submit on the confirm step) / Escape (close), with a modifier-key guard so `⌘K`/`Ctrl+digit` shortcuts aren't hijacked. The confirm step's text/date inputs keep their own typing; touch users keep the keypad.

## [5.7.0] — 2026-07-17

### Added

- Bank import adapters for **N26**, **Wise** (per-currency balance statement), **ING NL**, **Sparkasse** (CSV-CAMT), **DKB** (post-2023 + legacy), and a **YNAB-format CSV bridge** (`Date,Payee,[Category,]Memo,Outflow,Inflow` / signed `Amount`) — the de-facto interchange format, so bank2ynab (MIT, ~145 banks) output imports directly. All client-side (statements never leave the browser). Adapters detect by header content via `indexHeader` (vintage-drift-proof, resolves columns by name); filename hints are word-bounded / full-shape so lookalikes don't false-positive (`jan26.csv` ≠ N26, `statement_2026_jan_…` ≠ Wise). Shared `parse.ts` gained `indexHeader`, `decodeTextSniffed` (UTF-8→cp1252 fallback for Sparkasse/DKB legacy), and `normalizeDate` support for `YYYYMMDD` / `DD-MM-YYYY` / `DD.MM.YY` (century pivot) — strictly day-first with a plausibility gate so a stray number in a date column stays invalid; the YNAB adapter decides date order once per file (a mixed US export can't import under two conventions) and tolerates currency symbols / accounting negatives. Synthetic-fixture tests per adapter + a registry cross-detection guard. Deferred: Croatian RBA/ZABA/Karlovačka (await real exports), a config-driven long-tail adapter, PDF statements.
- Reusable `Pill` component (glass capsule + satellite dot), used for the importer's supported-bank/format chips. Onboarding welcome-step "Use local-only" switch (server mode): honest confirm about any existing local workspace, then suppress the demo seed, clear the onboarding flag + stale server profile-selection keys, flip storage to serverless, and reload into a pristine local wizard.

### Changed

- Register → auto sign-in: `LoginScreen`/`LoginModal` obtain a fresh Turnstile token after `register` resolves and log in with the just-entered credentials, landing in the app (a pristine profile opens onboarding). Branded "signing you in" transition; on failure (existing email / captcha) a colored success-tinted notice drops to manual sign-in, preserving the worker's anti-enumeration (login is not gated on `email_verified`). `LoginModal` dismissal can't reload the page out from under the user. Fixed stale `api.ts` JSDoc claiming register/reset set a session cookie.
- Onboarding import step: the wizard footer now carries the flow's true action per sub-step — mapping → "Continue to preview", preview → live "Import selected (N)" (disabled at 0) with a "Don't import" ghost escape — and Back walks the import sub-steps in reverse. `ImportMappingStep`/`ImportPreviewStep` hide their in-body action rows in the embedded (wizard) context only; the standalone Import page is unchanged. Dropzones gained a files-only drag-over highlight and an inline `OrbitSpinner` while reading, with a `nextPaint()` yield (raced against a timeout so a hidden tab can't hang) so the spinner paints before the synchronous `XLSX.read`. Removed the internal-sounding "works in serverless mode — no CORS" copy from the paste tab (parsing is client-side in both modes).
- Confirmation UX unified: `ConfirmButton` now opens the shared centered `ConfirmDialog` (was an inline Confirm?/Yes/No that overflowed narrow cards) across 11 call sites, and the direct `showConfirm` delete callers (Transactions, RecurringSection) match; `confirmStore.showConfirm` gained `{confirmText, cancelText, danger}` → a red confirm for destructive actions (`role="alertdialog"`/`aria-modal`, icon triggers gained `aria-label`). Autopay control → branded `Toggle` (was an unstyled native checkbox — Bills' `.toggleSwitch` class wasn't even defined) in the bill and housing forms; `Toggle` gained a `data-test-id` passthrough. `BillCalendar` day popover uses a solid `--surface` background (was a 22%-transparent glass that let day numbers bleed through). The import preview's collapsible rules editor is spaced off the action bar and table. New `confirmStore` unit tests; `housing`/`goals-crud` specs updated to the modal flow.

### Fixed

- Deploy-update pipeline hardened end to end after the v5.6.0/v5.6.1 transition storm (multiple reloads, "Update needed" panel, version label reading 5.6.0 while 5.6.1 code ran — full audit in `docs/deploy-update-pipeline.md`). Root causes and fixes: (1) the SW precached `index.html` and served it for all navigations, so a version-mismatch reload was re-served the OLD shell by the OLD worker whose chunks were already deleted server-side — `index.html` is no longer precached, `navigateFallback` is off, and navigations are NetworkFirst (`finance-manager-pages-v1`, 4 s offline-fallback timeout), making a plain reload always land on the current build when online; (2) every auto-reload path (`appVersion`, `bootRecovery`) now refreshes the service worker first — `activateUpdatedServiceWorker()` triggers `registration.update()` and waits (bounded 4 s phases) for the skipWaiting+clientsClaim takeover — so one reload suffices; (3) reloads are hard-bounded: one per server sha plus a rolling cap of 3 per 10 minutes across shas (`tc-version-reload-times`), and the pre-boot watchdog moved from once-per-SESSION to a 2-minute cooldown so the second release of the day auto-recovers instead of landing on the panel; (4) `APP_VERSION` now uses `git describe --tags` without `--abbrev=0`, so a non-tag prod build (workflow_dispatch from main, Workers Builds) stamps `5.6.0-2-gf6ba930` instead of impersonating the previous release — the source of the lying label; (5) the displayed version (login footer, Settings About, crash modal) comes from a reconciled `displayVersion()` signal: when `version.json` reports the same sha under a different version string the network string wins, and while an update is pending Settings shows "vNEW available, loads on your next navigation" (`serverVersion()`); (6) the per-release SW unregister in `index.html` (keyed on `package.json` version — a third, divergent version source) became a one-time `SW_CLEANUP_EPOCH` migration that re-registers after unregistering, removing the register/unregister race on every release's first load; (7) the js/css runtime cache maxAge went from 5 minutes to 7 days — online loads are NetworkFirst anyway, and 5 minutes made offline boots fail for any tab older than one poll. Decision logic covered by new unit tests (`appVersion.test.ts`, `bootRecovery.test.ts`, 25 cases); the SW handoff itself has documented manual verification steps.

## [5.6.1] — 2026-07-17

### Fixed

- Subscription scan detected nothing in SERVER (worker/self-hosted) mode — the second instance of the 5.6.0 onboarding-trigger bug: `SubscriptionScan` fetched `/api/transactions` expecting a bare array, but the server returns the paginated envelope `{ rows, total, limit, offset }`; the defensive `Array.isArray` fallback silently scanned an empty list, so every scan (Bills, Import post-import prompt, onboarding wizard step — one shared component) reported "No known subscriptions found". Serverless returns bare arrays, which is why demo-mode testing looked fine. Fixed with a shared `listRows` normalizer in `core/api.ts` (bare array OR `{rows}` envelope → array; unknown → `[]`), now the required idiom for any `apiGet` of a list endpoint. Covered by unit tests and `subscription-scan-server.spec.ts` — a server-mode e2e that seeds recurring charges via the API, pins the envelope shape as a precondition, and asserts detections render (verified to fail against the unfixed code). Detection quality itself was validated against a real 6.5-month Revolut statement: 8 subscriptions found (harness kept out of the repo — personal data).

## [5.6.0] — 2026-07-16

### Added

- OrbitalDivider — the brand's section separator: a thin orbit arc spanning the row with small planets resting on it (one warm, two muted, placed on the curve), the section title docked left like a station label, and an actions slot on the right. The arc draws itself in and planets drift into place when scrolled into view (rect-check based — no IntersectionObserver/rAF, so it also behaves in throttled tabs; disabled under prefers-reduced-motion). Ships with OrbitalAction, a glass pill button whose leading planet-dot orbits on hover (primary variant uses the warm accent instead of solid blue). First applied across the Budgets page; intended to roll out app-wide.
- SectionRail — a fixed vertical orbit on the right edge (desktop ≥1280px) listing the page's sections as small planets: the one nearest the viewport focus lights up with a slowly rotating dashed orbit ring, hovering shows a label chip, clicking glides to the section. Anchors are OrbitalDivider ids; sampled on Budgets.

### Added

- OrbitalToggle — the brand's celestial switch: the knob is the sun riding an orbit-arc track by day; flipping it slides it across into a star-flecked night where it becomes a planet with a slowly turning dashed orbit ring. Swapped in for the light/dark theme toggle in Settings (the plain branded Toggle stays for ordinary settings).

### Changed

- Primary buttons across the app (Add Loan, Set Budget, Add Holding, Add Bill, Mark Paid, Add Transaction, Import, …) now use the Settings brand recipe — azure glass tint, azure text, mixed border and glow — instead of the old solid blue fill (12 page stylesheets, appended overrides).
- Calculators joined the orbital design: Compound Interest's Detailed Projection / Scenario Comparison / Scenario Details and Emergency Fund's coverage sections now use OrbitalDividers above their cards; Emergency Fund's coverage chart gained a proper section title ("Coverage by Fund Level" with an explainer tooltip), and the pointless Show/Hide Details toggle on Coverage Levels was removed — the details always show.
- Analytics' Savings Rate instrument: the % and its label no longer sit crammed side by side in a 100px circle (the label wrapped) — it is now a proper hero stat: large value, "Savings Rate" subtitle beneath, and a period note ("across 2026").
- Analytics got the full orbital treatment: every instrument's title moved out of its card header into an OrbitalDivider above the card (dynamic year/period rides in the divider's meta; the Top Categories explainer in its info tooltip), header rows keep their controls right-aligned, the two-column row wraps each card in a plain column so dividers sit on the page background, a 9-stop SectionRail jumps between sections, and the page subtitle became an InfoTip next to the title.
- Divider placement corrected wherever a divider had landed inside a glass card instead of above it (Goals progress/projections, Housing subscription tracker, Retirement projections, Portfolio holdings/allocation — Portfolio's card visuals moved onto the inner surfaces). Verified by walking every divider's ancestor chain on all ten pages: none sit inside a carded container.
- OrbitalDividers rolled out across the app: Goals (Progress, Projections), Loans (Overview), Portfolio (Holdings, Allocation), Retirement (Projections, Goals), Bills (Unpaid/Paid with live counts in the divider's meta slot), Housing (Subscription Tracker with the monthly total as meta), Accounts (Net Worth Map), and Counterparties (Balance Meridian, By Counterparty). The divider gained an optional `meta` note (count / total after the label). Analytics is the deliberate holdout — its section titles live inside card headers together with live controls (year pickers, compare toggles, export buttons), so its migration (titles + controls into divider action slots, plus a SectionRail) is a focused follow-up.
- Dashboard period stepping polished further: the two dashboard fetches now commit their signals together in one `batch()` (a single visual wave instead of widgets repainting as each fetch lands), Chart.js in-place updates skip the update tween (`update('none')` — rapid stepping reads as calm data changes instead of every chart re-animating), and the OverviewDeck's three internal resources (heatmap, budget radar, portfolio) read `.latest` so profile/year changes can't re-trigger the page-level Suspense.
- Stepping the focus period no longer flashes/reloads the whole view. Two causes fixed: (1) resource-backed pages (Budgets, Bills, Accounts, Categories, Analytics, Bill calendar) read `resource.latest` instead of `resource()`, so a refetch keeps the previous data on screen rather than re-triggering the page-level Suspense fallback; (2) the shared Chart.js wrapper now updates the live chart in place (`chart.update()`) instead of destroy + async re-create, so Dashboard's charts transition smoothly between periods instead of blanking and re-animating from zero.
- Budgets: section headers are now OrbitalDividers — the bulk allocation tools and "Add Allocation" dock in the Category Allocations divider, "Add Category" docks in the Categories divider (orbital pill style replaces the solid blue buttons), and the Budget Forecast card lost its duplicate inner title. Sections breathe again (the forecast card no longer sits glued to the chart above), the categories gallery shows ~3–4 rows before scrolling (was ~2), and the "Zero-based budgeting" subtitle moved into an info tooltip next to the page title (it wrapped badly on phones).

### Added — Onboarding

- First-run onboarding wizard (`components/onboarding/`), a six-step orbital flow shown once to pristine profiles: welcome → name your space (rename the default profile / create one, pick base currency) → first account(s) → bring your data (the real import flow, embedded) → auto-detected subscriptions → orbit-complete celebration. Full-screen night-sky overlay with animated dotted orbit rings + drifting token satellites, a fill-as-you-go progress ring, and a done-state ring that fills to 100% — all continuous motion gated behind `prefers-reduced-motion`. Every step is skippable (are-you-sure confirms where data would be lost, incl. Escape), and a relaunched wizard recognizes existing accounts instead of pitching "your first account".
- Onboarding trigger + memory (`core/onboardingStore.ts`): auto-opens only when the profile has zero accounts AND zero transactions AND zero bills AND no recorded decision. Finishing/skipping stamps `finance_onboarding` in localStorage AND mirrors the decision into the per-profile settings KV (`PUT /api/settings`), so in server mode a completion/skip on one device is respected everywhere (the trigger check reads the KV and caches it locally). Relaunch from Settings → About → "Run setup wizard" or What's New → the tour menu.
- Subscription auto-detection (`features/subscriptionDetection.ts`, pure + 30 table-driven tests): scans transactions for recurring charges matching the catalogue/brand registry (Netflix, Spotify, Claude, 40+), with token matching + a bounded typo budget, cadence inference from the median charge gap (weekly/biweekly/monthly/yearly), catalogue-plan matching (an 18.00 charge → Claude Pro), a dominant-amount-cluster pass that keeps a real Prime cadence detectable amid Amazon shopping, and a guard that only proposes ambiguous mega-retailer tokens with a stable recurring amount. Reviewed via `SubscriptionScan` (brand icons, editable price/period, per-row selection) — surfaced in the wizard, Bills → Subscriptions → "Scan transactions", and a post-import prompt on the Import page.
- `AccountSelect` — account dropdown with in-place "New account…" creation, used by the bank-statement import's per-file target picker (Import page + wizard) so a multi-bank import can create its target accounts without leaving the flow.
- Branded transactional email system (`worker/src/emailTemplates.ts`): every mail (welcome, account-exists, password reset, budget alert, spending report, upcoming-bills reminder, support ack, test) rendered by pure functions returning `{ subject, html, text }` on a shared orbital shell — hosted logo + a small looping orbit GIF ornament (`frontend/public/email/orbit.gif`), bulletproof 600px table layout, dark-only `color-scheme`, hidden preheader, and a footer with app/about/GitHub/Terms/Privacy/Contact links + unsubscribe. Plain-text twins now ship with every Resend send. Mail assets load from the SENDING environment's app origin (dev mails never depend on a prod release). Reminder amounts render in the profile's display currency instead of hardcoded dollars.
- Orbital loading system (`components/OrbitSpinner.tsx`): a binary planet-pair circling a luminous core (warm satellite on the outer ring), plus `OrbitBootScreen` — the full-screen branded boot gate (hero-sized spinner + wordmark) that replaces the bare "Loading…". Used for the boot gate, the shell Suspense fallback, import overlays, and the subscription scan.

### Changed — Onboarding / Import

- Import page decomposed into reusable modules (`features/import/`): a headless `createImportFlow` controller holds all pipeline state + actions, and `ImportDataEntry`/`ImportMappingStep`/`ImportPreviewStep`/`BankRulesEditor` render it — shared verbatim by the Import page and the onboarding wizard. Behavior unchanged on the page.
- Import preview rebuilt as a stacked command panel: stats (total/selected/duplicates) + action buttons on the command row, a compact "Backfill budgets from spending" checkbox (full explanation moved into an InfoTip) on an options row, and duplicate/dry-run/new-category notices stacked below — replacing the single cramped flex row.
- Re-import honesty: the preview dry-run now reports how many rows the dedup pass will skip ("Everything here was already imported"), the result message names already-imported counts in both storage modes, and the import log records total duplicates avoided — a repeat import no longer reads as a bare "Imported 0".
- Brand-new Google sign-ins now receive the welcome email (previously only email/password registrations did); `resolveGoogleUser` returns a `created` flag so the OAuth callback sends it best-effort.
- Scheduled reminder emails (budget alerts, spending reports, upcoming bills) now fire in PRODUCTION: the `triggers.crons` block was added to `worker` env.prod — previously it existed only in env.dev, so prod never sent them. The upcoming-bills reminder (daily cron) was ported from the legacy Node backend, with its own `email_bills_reminders` toggle, Settings UI toggle + preview button, and the same plan/quota/dedup gating.
- Login screen: inline email-format validation (the field turns red with "That doesn't look like a valid email address" once touched, rejecting malformed input before it burns a captcha token) and a "Complete the verification above to continue" hint explaining the disabled submit while Turnstile is pending.

### Fixed — Onboarding / charts / CSP

- CategoryOrbits (spending/allocation rings on Portfolio, Budgets, Analytics, Loans) rendered as a broken donut at both extremes: sparse charts (2–3 rows) piled every arc onto one side from 12 o'clock with a near-full sweep's caps colliding into a notch, and dense charts (7–9 rows on a fixed 13px step) marched the innermost ring to radius 0 and the core to a negative radius. Ring spacing is now adaptive (fits between the outer radius and a 46px inner minimum, strokes slimming to match), the core radius is clamped, launch angles stagger evenly so arcs interleave like orbits, tiny shares get a pixel floor, and near-full sweeps get a cap-collision clamp.
- Bank-statement drops no longer fail silently: file analysis ran inside a void'ed `Promise.all`, so one rejected read vanished and only a second drop "worked". Now snapshots the file list synchronously, shows the loading overlay while parsing, uses `allSettled` so one bad file can't sink the rest, and surfaces per-file read errors.
- Onboarding never auto-opened in SERVER (self-hosted / worker) mode — the pristine-check read `/api/transactions` as a bare array, but the server returns a paginated envelope `{ rows, total, limit, offset }`, so `Array.isArray(transactions)` was always false and the wizard never triggered for a real email/Google signup. `shouldOfferOnboarding` now uses a shape-tolerant `collectionIsEmpty` (handles arrays AND `{ rows }`/`{ total }`), covered by unit tests and a new server-mode e2e (`onboarding-server.spec.ts`) that logs in and asserts a pristine profile opens the wizard. Serverless mode was unaffected (it returns bare arrays), which is why the earlier serverless-only tests passed.
- The onboarding account step recognizes accounts already on the profile when the wizard is relaunched (previously a five-account user still saw "Create your first account" and "Continue without an account").
- Zod's JIT-capability probe (`new Function('')`) — a `securitypolicyviolation` under the app's CSP — is disabled via `z.config({ jitless: true })`, imported first by each schema module (`core/zodConfig.ts`; the probe fires at schema-definition time and, verified against the production bundle, an entry-level import is too late under Rollup chunking). Parsing behavior is identical; the browser used the interpreter path anyway.
- The app icon (`frontend/public/icon-192.png`) was a top-left crop of the logo — regenerated from `icon-192.svg` as the full mark, fixing both the email masthead and the PWA icon.
- Boot/Suspense theme flash removed: `frontend/public/theme-init.js` (external, CSP-safe) stamps the saved theme before first paint.
- The Node self-hosted backend stubs `GET /api/billing/status` (a worker-only Stripe feature) so the client's boot-time plan probe stops logging a 404.
- Flaky e2e: the Goals "progress percentage" reactive test asserted an absolute card count (`initialCards + 1`) that raced against parallel goal specs on the shared backend (~50% failure on main) — now waits for the uniquely-named goal card, matching its sibling test.

## [5.5.0] — 2026-07-15

### Added

- Shareable demo links (`?demo=high|mid|low`): a link switches the app into client-only demo mode and seeds a sample profile before render (the entry applies it before `<App/>` reads the storage mode), then strips the `?demo=` query from the address bar once applied.

### Changed

- Self-hosted the web fonts (Inter, Fraunces, JetBrains Mono) via `@fontsource` (latin + latin-ext subsets) and removed the render-blocking cross-origin Google Fonts `<link>` + preconnects. Removes the third-party dependency and its CSP violations, and lets headings render offline. Fonts are content-hashed into `/assets` and precached by the service worker.
- The dashboard "Upcoming Bills" widget now shows each bill's real icon instead of a generic clock: known subscriptions/brands use their brand mark, other bills use their category icon, and the clock remains only as a last-resort fallback.
- The Analytics spending heatmap now draws noticeably larger cells (and scales its height to match) so the year reads clearly, instead of the previous small/zoomed-out grid.

### Fixed

- Eliminated the "white screen after a deploy" failure class (a stale service worker serving an old `index.html` + the host returning `index.html`, 200 `text/html`, for deleted hashed chunks → `Failed to load module script` MIME errors). A front Worker (`frontend/server/assets-worker.ts`, assets `not_found_handling: "none"`) now returns a real 404 for a missing `/assets/*` and falls back to `index.html` only for navigations; `_headers` cache tiers make hashed assets `immutable` and `index.html`/`sw.js`/`version.json` `no-cache`; the workbox SW gained `cleanupOutdatedCaches`, `skipWaiting`/`clientsClaim`, a navigate-fallback denylist for `/assets`, `/api`, and `version.json`, 200-only caching, and fresh cache names; a `version.json` poller reloads onto a new build at the next navigation (toast fallback); and a pre-JS boot watchdog in `index.html` plus a `vite:preloadError`/chunk-error handler (`core/bootRecovery.ts`) recover when the bundle itself can't load. The crash modal can now clear the service worker + Cache Storage without wiping user data.
- Removed `upgrade-insecure-requests` from the report-only CSP (browsers ignore it there and log a warning); it remains in the enforcing policy. Dropped the Google Fonts origins from the policy now that fonts are self-hosted. (Known remaining report-only finding, left visible for a future CSP-enforce decision: a vendored library trips `unsafe-eval` via a benign `Function("return this")` global-object probe.)
- CI: dev deploys now show the real build version instead of a placeholder.
- The Apple subscription icon was a solid black mark on a near-transparent chip, so it vanished in dark mode; it now sits on Apple's light chip and stays visible in both themes.
- Modals are now responsive on small and short screens: overlays scroll vertically and top-align tall dialogs (with a consistent 16px margin) so nothing is clipped off the top or bottom, and modal containers are capped at `calc(100vw - 2rem)` / `calc(100dvh - 2rem)` with `box-sizing: border-box` so they never force horizontal scrolling. Applied consistently across the feature-page modals (Add Transaction, Add Bill/Subscription, Accounts, Goals, Budgets, Portfolio, Housing, Loans, Retirement, Categories) and the shared modal components. Verified headlessly at 390×844 (phone) and 900×420 (landscape).

## [5.3.0] - 2026-07-13

### Changed

- The dashboard "Dashboard Views" button is now a compact "Views" button with a properly sized eye icon (the cog rendered oversized because the icon had no explicit dimensions) and a tooltip explaining it shows/hides widgets; dashboard widget cards (Budget Alerts, Savings Rate) now keep the same vertical spacing as the other cards instead of gluing to whatever follows.
- The dashboard header is now two rows: the title on the left with the view actions (Dashboard Views, Refresh) anchored right, and all period controls (month navigator + quick-select) together on their own row below — no more cramming everything onto one line.
- The dashboard period selector is now a compact segmented control (Today / Week / Month / Quarter / Year / 7D / 30D / 90D / All) that fits on one row — about half the header on desktop — and scrolls horizontally on phones instead of wrapping into multiple rows. Full period names show as tooltips.

### Fixed

- Budgets: changing an existing category allocation failed with a 400 ("Budget already exists"). Allocating is now an upsert — re-allocating a category for the same month updates the amount — and the per-category action stays available as a **Change** button (pre-filled with the current amount) once a budget is set, instead of disappearing.
- Budgets: the 6-month forecast under-projected any month that fell in the next year — the inflation adjustment was derived from the month-of-year alone, so a forecast crossing a year boundary (e.g. December → February) computed a negative month offset and applied no inflation. It now accounts for the year.
- Sign-in autofill: the login form inputs regained `name`/`id` attributes and use the `username`/`current-password` autocomplete tokens, so Android Chrome and password managers recognize and autofill saved credentials again (the redesign had dropped these; iOS still worked because it fills from `autocomplete` alone).
- The Auto-Categorize dialog now follows the app theme; it previously rendered with a hardcoded white background in dark mode (its dark styles were behind a class that was never applied).

### Added

- Preview the real notification emails on demand: Settings → Reminders now has "Preview spending report" and "Preview budget alert" buttons that immediately email you the actual report/alert built from your data (without touching the scheduled sends).
- The Bills calendar now shows small brand icons directly in the day cells for due subscriptions, so you can see what's due at a glance — especially on phones, where the hover tooltips never worked.
- Settings → About now shows which account (email) you are signed in with, or that you're in local mode.

### Fixed

- The Savings Goals doughnut no longer has its bottom edge shaved flat (the ring rendered at exactly the canvas boundary); it now keeps a small margin and is always a full circle.
- OneDrive gets its own cloud icon instead of the Microsoft four-squares, and five more common services resolve to proper brand icons: Twitch, Adobe (Creative Cloud/Photoshop/Lightroom), Notion, and ChatGPT/OpenAI.
- The Bills calendar tab failed with "not found" in local/demo mode — the calendar endpoint existed only on the cloud API and is now served locally too.
- Netflix, Amazon, and Disney+ subscription icons were malformed (Netflix literally rendered the letter "M"); replaced with proper simple marks and audited the whole icon set.
- The Savings Goals progress chart could grow past its card; it now stays contained.
- Mobile: transaction summary totals no longer overflow the screen (compact two-column layout), pagination wraps instead of clipping, and the sidebar toggle becomes a back-chevron at the sidebar's top-right when open instead of covering the logo.
- Storage-mode options renamed to fit the dropdown: "Server (Backend Database)" and "Local (Browser Storage)".

- Subscriptions: the "Monthly Total" now normalizes each plan to its monthly cost (a yearly plan counts as amount/12, weekly as x52/12) instead of summing raw amounts, and each card shows its real billing period ("/yr", "/wk") instead of always reading like a monthly price. The bill form also offers a Yearly frequency now.
- Adding a bill or subscription in the local/demo (serverless) mode failed with a validation error — the form sends the same field names as the cloud API (`dueDate`), which the local validator did not accept.

### Added

- Richer demo data: each example profile now carries a realistic set of subscriptions that scales with income (a lean pair on the low-income profile up to a dozen — streaming, cloud storage, gaming, developer tools — on the high-income one), all using real brand names so the Bills → Subscriptions view shows proper brand icons.

### Fixed

- Profile switching no longer makes a profile vanish from the selector. Switching the active profile could corrupt the in-memory profile list (the previously selected entry was overwritten with the new profile and then deduplicated away), a long-standing annoyance that hit on nearly every switch; the store now replaces instead of merging and never aliases list entries.
- Demo mode is now resilient to blocked browser storage (strict private browsing / "block all cookies"): the storage-mode setting falls back to an in-session value instead of silently flipping the deployed app into server mode, which made demo sessions fire unauthenticated API calls.

- Demo (no-account) mode on the hosted app now truly runs offline in the browser. Deployed builds address the API by absolute URL, and the serverless interceptor only recognized relative `/api/*` paths — so every call in demo mode bypassed the local IndexedDB, hit the real API without a session (constant 401s), and the local database never initialized. The interceptor now recognizes the deployed URL shape as well; after entering the demo, the app makes zero network calls to the API.

- Guided onboarding tours now navigate to each feature's page and reliably highlight it. They were rebuilt on stable `data-tour` anchors (instead of the fragile CSS/label selectors that often missed), steps that couldn't be shown without data or extra clicks were removed or re-pointed at always-visible elements, and the walkthrough overlay was hardened against page-navigation timing.
- Mobile: pages no longer render at desktop width and get clipped on phones — the app layout now genuinely shrinks to the viewport (the root container previously refused to shrink below its widest content, ~780px). The menu button no longer covers page titles; the Bills tabs, transaction date-range filters, portfolio holdings, and the Rent-vs-Buy form now fit or scroll properly on small screens.
- Mobile: opening a dropdown or focusing an input no longer makes iOS Safari zoom/jump the page (form controls now stay at the 16px size iOS requires), which read as the app "crashing" from the Settings chart-export dropdown.
- Debug logs are now readable on phones (entries stack as cards instead of a fixed five-column table wider than the screen), and "Copy" falls back to a legacy clipboard path or a file download when the clipboard is blocked (iOS).
- Demo mode: fresh demo data failed the app's own response validation on the accounts, transactions, and categories endpoints (stale `checking`/`investment`/`retirement` account types from before the v4 rename, and seeded rows missing now-required fields), flooding the console with errors and breaking parts of the UI. The seeder now writes schema-complete rows and the serverless read path normalizes legacy rows from existing installs.

### Changed

- Public-repo hygiene ahead of open-sourcing: removed operator-specific infrastructure and internal notes from the tree — the `apache/` vhost configs, the root `deploy.sh`, and internal planning/postmortem docs that referenced private hostnames, certificate paths, and server directories — and sanitized the remaining path references. Stopped tracking the generated PWA service-worker artifacts (`sw.js`/`sw.js.map`), which are rebuilt into `dist/` at build time. Aligned the root package version and the README badge to 5.2.0. Reverse-proxy and deployment guidance lives in `docs/self-hosting.md`.

## [5.2.0] — 2026-07-01

### Security

- Fixed an insecure direct object reference (IDOR) in custom reports. They were held in a shared in-memory map keyed by a guessable id with no ownership check, so one signed-in user could read, edit, or delete another user's report. Custom and saved reports are now persisted in D1 and scoped per user.
- Completed the SheetJS (`xlsx`) 0.20.3 security patch on the backend importer (the frontend and worker were patched in 5.1.2), closing the prototype-pollution and ReDoS advisories on server-side Excel parsing.
- CORS now fails closed when the allowed origin is unconfigured, instead of reflecting `*` with credentials.
- Google Sign-In now verifies the token issuer and expiry in addition to the audience.
- Dropped `script-src 'unsafe-inline'` from the served production Content-Security-Policy (it is kept only for local Vite HMR in development).

### Fixed

- Account balances are now updated atomically with the transaction that changes them, on both the self-host backend and the worker. A failure mid-update can no longer leave a transaction recorded with its balance change half-applied.
- Fixed a crash when more than one profile was selected for a transaction operation (a multi-profile query bound its parameters incorrectly).
- Bulk-deleting a transfer credited only to a destination account now reverses that credit (it was previously skipped, permanently inflating the account).
- Profile names are now unique per user rather than globally, so two users can each have a default "Personal Profile".
- The cross-origin session cookie could be dropped when an API caller passed its own `credentials` option; it is now always sent.
- Money now renders in the user's selected currency across the client PDF reports and dashboard cards (including zero-decimal currencies such as JPY), instead of a hardcoded symbol.
- Transactions page crash caused by a `createMemo` TDZ reference in SolidJS.
- Missing `swagger-ui-express` and `mime-types` backend dependencies.

### Performance

- Import duplicate detection is now O(N+M) instead of O(N·M), and import execution batches all inserts and account-balance updates into a single atomic transaction.
- Budget forecast/history and monthly statistics are computed in a single pass instead of rescanning the transaction list per row.
- The transactions list attaches tags with one batched query instead of one query per row.
- Added indexes on `transactions.account_id` and `transfer_account_id` for account-scoped queries.

### Changed

- Fixed the API worker deployment (the CI install used `--frozen-lockfile` against an intentionally unpinned worker), added a pre-migration D1 backup step, made the self-host Docker image buildable again, and added the OWASP baseline security headers to the Apache vhost.
- Relicensed the project from MIT to the GNU Affero General Public License v3.0 (AGPL-3.0).
- Vendored the SheetJS (`xlsx`) tarball into `vendor/` and reference it via a `file:` dependency, so installs no longer depend on the SheetJS CDN being reachable.
- The in-app changelog now renders the repository `CHANGELOG.md` directly (single source of truth) instead of a separate hardcoded copy.
- Improved public repo readiness: CODE_OF_CONDUCT, CONTRIBUTING, issue/PR templates
- Cleaned docs/ directory structure with organized specs, postmortems, and archive
- Replaced internal todo.md with public ROADMAP.md
- Added `.env.example` with documented environment variables

## [5.1.2] — 2026-06-30

### Security

- Updated SheetJS (`xlsx`) to the patched 0.20.3 build in both the worker and the frontend, fixing the known prototype-pollution and ReDoS advisories in spreadsheet (Excel) import.

### Changed

- Rewrote the README for the current Cloudflare Worker + D1/R2 architecture (local-first / self-host / managed-cloud), replacing the outdated Express/SQLite description.

## [5.1.1] — 2026-06-30

### Security

- Sign-up is now rate-limited per email address (not just per IP), curbing unsolicited account creation and email spam.

### Fixed

- A reminder email that fails to send is now retried on the next cron run instead of being skipped for that period (the dedup slot is rolled back on a failed send).

## [5.1.0] — 2026-06-27

### Added

- Account deletion: permanently delete your account and all of its data from Settings → Billing (confirm by typing your account email). Dev = hard delete; production soft-delete to follow; shown on the dev build only for now.
- Optional Cloudflare Turnstile bot protection on the register / login / forgot-password forms (enable by setting `VITE_TURNSTILE_SITE_KEY` and the worker secret `TURNSTILE_SECRET`).

### Security

- Per-account login throttle (on top of the per-IP limit) and constant-time password verification, so login no longer reveals whether an email is registered.
- Registration no longer reveals whether an email is already registered: it returns the same neutral response and emails either a welcome or an "account already exists" notice, with no session set (you sign in afterward).
- Profile-limit and rate-limit enforcement made atomic, so concurrent requests cannot slip past a limit.
- Stripe billing webhook hardened ahead of go-live (still inert until keys are set): idempotent + ordered event processing (a redelivered or stale event can't double-apply or resurrect a canceled plan), a dunning grace window for `past_due`, and line-item `current_period_end` handling.

### Fixed

- The periodic spending-report email could be sent multiple times per month (cron day-of-month/day-of-week OR semantics) — now sent once per period, with per-period idempotency.
- Re-running a failed or interrupted import no longer creates duplicate transactions (idempotent via a stable per-import id; migration `0008`).
- The billing page could label a paid plan as "Free"; it now shows your real tier and, when a plan is canceled, the date access ends.

## [5.0.0] — 2026-06-27

### Added

- Cloud sync via a Cloudflare Workers backend (D1 + R2) — sign in to sync across devices.
- Accounts: Google sign-in, email/password register + login, a no-account demo, and forgot-password reset by email.
- Pricing & plans (Free / Basic / Advanced / Ultimate) with a 4-tier comparison in Settings → Billing, plus Stripe billing (checkout, portal, status, webhook).
- Email reminders — budget alerts and a periodic spending report (Resend) — with per-profile toggles and one-click unsubscribe.
- Contact-support form (sign-in, reset, and Settings) with an auto-acknowledgement and a TC-XXXX reference id.
- Tabbed Settings: General / Exports / Billing.

### Changed

- Per-plan limits enforced (profiles, receipt storage, monthly reminder quota); advanced reports (tax & P&L) gated to Basic and up.
- Email now sends from a repliable address (hello@) instead of no-reply.

### Security

- Pre-merge review hardening: receipt-upload IDOR and cross-profile savings-goal recompute fixed; user-supplied IN-lists chunked to stay under D1's bound-variable limit; rate limiter made atomic; the support auto-acknowledgement no longer reflects arbitrary attacker-supplied content to unverified recipients.

### Fixed

- Profile creation failing with a response-validation error (missing `created_at`).
- "Access denied" for old/profile-less accounts (a default profile is now created automatically); password-reset no longer leaves a half-logged-in state.
- Large transaction pages timing out (N+1 tag query) and import of thousands of rows failing (D1 bound-variable limit); several invalid CSS transforms that silently dropped animations.

## [4.0.0] — 2026-05-11

### Added

- Portfolio tracker with real-time Yahoo Finance price lookup and allocation pie chart
- Counterparties page showing who-owes-who from beneficiary/payor transaction data
- Account balance auto-update when transactions are created/updated/deleted
- Starting balance and starting date fields for accounts with dynamic balance computation
- Transfer handling between accounts (FROM/TO with balance adjustments on both sides)
- Bulk action bar: Change Category and Change Type modals for multi-transaction editing
- Auto-categorization modal for bulk-mapping uncategorized transactions
- Nuke scripts: `nuke-demo.sh` (demo profiles only) and `nuke-all.sh` (all data)
- Google Sheets import improvements: auto-populated account inputs, cash account type

### Changed

- Account types aligned with backend: giro/savings/ib/cash (was checking/savings/credit/investment)
- Import now resolves account_id from Means of Payment (FROM) instead of Category (TO)
- Transaction FROM/TO column shows MoP → Category with transfer amounts without `-` prefix
- Analytics labels changed from "Monthly" to "Period" to reflect actual data range
- Navigation labels simplified: "Loan Calculator" → "Loans", "Housing Calc" → "Housing"
- Dropdown UX: category/tag dropdowns auto-close when clicking outside

### Fixed

- Critical import bug: account_id was resolved from Category (TO) instead of Means of Payment (FROM)
- Post-import balance recalculation handling all transfer directions (FROM only, TO only, both)
- Bulk DELETE sets account balance to starting_balance instead of 0
- Import: existing accounts now pre-populated in accountIdMap for MoP resolution
- Portfolio seed data: tier string passed directly instead of undefined config.tier property
- Yahoo Finance v3 ESM import: use `new YahooFinance()` pattern
- Mobile overflow on all pages: added overflow-x containment, responsive breakpoints for tables/charts
- SolidJS anti-patterns: replaced createEffect+isMounted with onMount, fixed ChartWrapper reactivity

## [3.0.0] — 2026-04-01

### Added

- Serverless mode with full IndexedDB storage adapter
- Multi-profile support with demo data (low/mid/high income) spanning 2000-2026
- Zero-based budgeting with allocation and rollover
- Daily heatmap visualization (D3.js) for spending patterns
- Sankey flow diagram for income/expense flow visualization
- PDF report generation: monthly spending, annual summary, P&L, tax summary
- Reconciliation workflow with bulk toggle and reconciliation summary
- Transaction tags with filtering and color coding
- Receipt upload and attachment to transactions
- Recurring transactions with auto-populate scheduling
- Quick Add modal (Ctrl+Shift+T) for rapid transaction entry
- Dark/light theme with CSS variables and persistence
- PWA support with service worker for offline access
- Chart export as images

### Changed

- Migrated from vanilla JS to SolidJS + TypeScript + Vite
- CSS Modules instead of global CSS
- Hash-based routing with query parameter support

## [2.0.0] — 2026-03-15

### Added

- Savings goals with progress tracking and contributions
- Loan calculator with amortization tables, prepayments, and variable rates
- Bills tracker with recurring payment scheduling
- Housing cost calculator
- Retirement calculator with projections
- Compound interest calculator
- Emergency fund calculator
- Rent vs Buy comparison calculator
- Budget rollover support
- Category auto-mapping from transaction descriptions
- Google Sheets CSV/XLSX import with column mapping and preview

## [1.0.0] — 2026-03-01

### Added

- Initial release: vanilla JS SPA with Express/SQLite backend
- Transaction management (CRUD, filtering, search, pagination)
- Category management with colors and icons
- Account tracking with balances
- Dashboard with income/expense charts and metrics
- Basic budgeting per category
- Analytics with category breakdowns
- User authentication (bcrypt + sessions)
- Settings management
- Data export/import (JSON)
