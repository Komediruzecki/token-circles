# Changelog

New features and notable fixes in Token Circles, in plain language. The full
technical detail lives in [dev-changelog.md](dev-changelog.md).

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); this
project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **What a loan costs, and what each extra payment saves.** A loan's new Costs tab adds up everything you pay over its life: the installments, extra payments and interim interest, and the insurance policies and one-off fees you add there. It gives the effective rate (EKS) the EU directive sets, worked out from every payment on its date: from the payout, from today (the one banks print on each new repayment plan, so the one to compare with your latest), and without your extra payments. Each extra payment says how much sooner the loan ends, the interest it saves, the insurance premiums you no longer pay, the fees it cost you, and the net. Every sum has an "i" that adds it up. A rate period in the loan's form now names the day its interest starts, so a rate your bank applies from 1 March goes on the installment due 1 April. This release adds database migration 0067.
- **Loans can follow your bank's repayment plan to the cent.** Open "Match my bank to the cent" in a loan's form, choose its type (an annuity, an annuity with a residual value, or equal principal) and copy a few numbers from the bank's plan: the residual value, the payout date, any interest-only months, how the bank turns the yearly rate into a monthly one, and its rounding. Every row then follows the bank's own arithmetic: the rate cut to 8 decimals, interest to the cent, the residual repaid with the last installment, and interest from the payout to the first installment period. An extra payment can carry the day it was paid and owes interest for its days with the next installment; after it, the loan takes the shortest term whose installment is no higher than before, as banks do. Month by month puts an "i" beside every rate change and extra payment that says what was owed before and after and why the installment and the last payment are what they are. A loan without these details calculates exactly as before. This release adds database migration 0066.
- **Edit a bill from Dashboard.** Tap a bill in Upcoming, or a day with one bill on the Subscriptions line, and the bill editor opens over the page. Save, and the new amount or due date shows at once. A day with several bills opens that day's list, and a View only profile opens no editor.
- **Same-day bills stack on the Subscriptions line.** In Next 30 days, the charges due on one day stack up to three brand circles, with "+N" for the rest. A month too full for the card scrolls sideways, opening on today, instead of squeezing the circles together: swipe it, drag it with a mouse, or move it with the arrow keys.
- **Paste a code instead of typing it.** The two-step and email code fields take a code pasted with a space or a dash in it, or a whole message like "Your code is 482913", and where the browser allows it, a Paste code button fills the field from the clipboard.
- **Who owes whom.** A new page keeps the money you lend to a person or borrow from them per person and currency: what's still open, and every row behind it. Rows in a category marked "Holds money lent or borrowed" count here and stay out of your totals. Select rows on Transactions and Mark as a loan files them here, and Map columns can file an imported value under Money lent or borrowed. Dashboard's Wealth view says how much is still open and that Net Worth leaves it out. This release adds database migration 0050, which moves the loan halves of transfers between your household's profiles into a new Loans or Borrowed category and leaves every other category as it is.
- **Forgive the rest of a loan.** Open a person on Who owes whom, and Forgive the rest turns what they still owe you into spending in a category you pick, dated that day, and they read as settled. No account balance moves. The row reads Forgiven (Forgiven loan on Transactions), and Remove opens the loan again. This release adds database migration 0052, which the deploy applies before the new code runs.
- **Refresh example data.** When an update brings newer example data, the example bar offers Refresh example data. It remakes the three example profiles and leaves your own as they are. If you changed the examples, it first lists what will go.
- **More to try in the example profiles.** Each example subscription has its card charges, so the scan finds it, and the examples come with balance checks, a monthly pace on every goal and retirement plans.
- **Tell the app a payment is your loan's.** "This is a loan payment" sits on a find in the subscription scan, in a transaction's details, in the bar over a selection and in a bill's editor. Pick the loan it pays, or Add a new loan: the form opens with the payee as its name and "Your bank takes 640.00 a month." beside it, and you fill in the amount borrowed, the rate, the term and the first payment's date, with the earliest payment found shown under that field. The payment becomes that loan's bill, its charges count as paid, and each keeps its own category. Bills lists these under Loan payments, each with a Loan badge. Loans says "Paid this month · 10 Jan" or "Not seen yet", lists the payments seen, and says when the bank's amount or day is not the schedule's: "Your bank takes it on the 10th. The schedule says the 6th.", with Use the 10th to move the schedule's day. A loan has one payment bill: payments already on another loan's bill stay there, and a bill's editor says Not a loan payment to take it off its loan. Backups carry which loan a bill pays. This release adds database migration 0057.
- **The subscription scan knows your bills by who you pay.** A bill you named Rent, paid to what the bank calls BRAMBLE LETTINGS, no longer comes back as a new find once one of its charges pays it or it has learned that payee, and the row reads "Tracked as Rent". A find that matches a bill you have on period, amount and day starts unticked with "Looks like your Rent bill", and Link to Rent teaches that bill the payee in one tap (Undo in the toast, or Forget payee in the bill's editor, takes it back). A bill the scan adds keeps its payee too, and when its latest charge is already in, the bill starts paid with that charge and falls due next on the date the row showed.
- **Asks when a payment hasn't shown up.** A bill whose date went by with no payment asks on its row in Bills, in Activity and at the top of the Dashboard's Upcoming card: "Did you pay Example Home Loan this month? The payment due 10 Jan hasn't shown up." It waits a few days first (3 for a weekly bill, 5 for a monthly one, 10 for a yearly one), and while your import hasn't reached the date the row says "Waiting for your next import" instead. Link a transaction picks the charge that paid it, at any amount; Paid outside the app records it for that date; Set up a standing order says which day to ask your bank for, two days before the due day. After a second miss, Activity offers that advice once by itself. A subscription asks "No Example Streaming charge since 8 Oct. Did you cancel it?", with Stop tracking, Link a transaction and Still paying. The daily bills email asks the same questions. Settings, Email reminders adds subscriptions to it when you turn on "Subscriptions too, and ask when one stops charging"; it starts off. A charge that comes in late counts for the month it pays, so next month's payment is still asked about. A bill you pause and later resume isn't asked about the dates that went by while it was paused. This release adds database migration 0058.
- **Autopay records the payment.** A bill with Autopay on, on an account you keep by hand, gets its payment recorded on its due date: the app adds the expense on the bill's account and category, as Mark paid does, and the drawer says "Autopay recorded it · 15 Nov". On an account you import, the app adds nothing: your bank's line is the payment, and it pays the bill when the import brings it. If your imports there still stop short of a due date once its month is over and its charge window has passed, Payments to check asks "No import covers 1 Oct yet. Did your bank pay Example Insurance?", for the latest three such dates in the last three months (the newest says how many more there are, as in "4 earlier dates have no import or payment either."): Add payment adds it, Not paid leaves the date unpaid. The oldest date is answered first, and nothing older than a payment the bill already has is asked about. An account whose last import is older than one period of the bill and a few days (36 days for a monthly bill) counts as kept by hand again, so autopay records there. A bill that names no account asks the same way when anything in the profile is imported. Delete all transactions takes autopay's payments with them. A bank line imported later, up to three months back, still takes the place of the payment the app recorded. When your bank's charge comes in for a payment the app recorded and fits the bill, it takes that payment's place: the app's expense goes, and its note and category move to the charge when the charge has none. A charge that names the bill but is a different amount, or names no account, waits under Payments to check: "Your bank's charge for Example Streaming is 12.49, not 9.99. Replace the payment the app recorded?", with Replace and Keep both. Undo an autopay payment, or delete its expense, and it isn't recorded again. Undo the bank's charge that took an autopay payment's place, Replace and then undo, or delete that charge, and the autopay payment comes back with its expense. Autopay starts from the day you add the bill with it, turn it on or resume a paused bill, so no earlier date is filled in, and it records a date only in the days after it (10 for a monthly bill). A bill that already had Autopay on starts from the first time you open Bills after the update. This release adds database migration 0056.
- **Charges pay your bills on their own.** When an imported or added expense fits a bill (its payee names the bill, it lands near the due date, and its amount is within 5% or 0.50 of the bill's, whichever is more), the bill counts as paid the next time Bills opens, linked to that charge. A charge that nearly fits waits under Payments to check at the top of Bills, with what doesn't fit: "Is this your Gym payment? 45.00 instead of 30.00.", "It's on another account." or "It fits another bill too." Mark paid links it; Not this one keeps that charge off that bill for good. When the bank's charge arrives for a bill you marked Paid outside the app, it takes that payment's place, and the sheet says so before you choose it. When it arrives for a payment where the app added the expense, Payments to check asks first: Remove mine takes the app's expense away and keeps the bank's, Keep both keeps the two. The first charge you link teaches the bill its payee when the statement calls it something else, so next month's pays on its own. Undo a payment a charge made and that charge won't pay the bill again. The bills reminder mail checks for the charge first, so it doesn't remind you of a bill the bank already paid. A profile shared with you as View only is left as it is. This release adds database migration 0055.
- **Mark paid asks how the bill was paid.** It lists the charges near the bill's date whose payee names the bill, and Link this charge counts that charge as the payment, with no second expense. Show other charges near the date finds one the bank wrote differently. With no charge yet, Paid outside the app records the payment with no transaction. A profile that doesn't import also gets Also add it to my transactions, ticked there to start, which adds the expense as Mark paid always did. Undo removes the payment, and the expense only when the app added it; a linked charge stays. Deleting a charge a bill was paid with makes that bill due again. A paid bill's drawer says how: "Linked to a charge · 14 Feb", "Paid outside the app · 14 Feb" or "Expense added · 14 Feb". This release adds database migration 0054, which keeps every bill's payments in their own table and turns each latest Mark paid into a payment, linked to the expense it added; a backup made before it restores the same way.
- **Pick a whole year in the period picker.** Turn the ring to another year and a pill named for it, such as 2025, appears just before All time and selects 1 January to 31 December. The header arrows then step a year at a time ("Previous year", "Next year"), and stepping into the current year lands on Year to date, which already covered it. Year to date's own arrows now step by a year too, where they used to jump back by its own length into an unnamed range. The year stays in the link, so a reload keeps it. Budgets are set month by month, so the picker there offers no year pill and says why.
- **Tour this page, from the page itself.** Every page with a tour shows a compass button beside Search until you take that tour. One tap starts it on the spot. Finish it or end it early and the button goes from that page, on this device and (signed in) on your others. Settings, About, Show page tours again brings the buttons back. The Tours entry in the sidebar is unchanged.
- **N presses the add button, and T adds a transaction from any page.** Settings, Appearance turns these single-key shortcuts off, "?" with them.
- **"Transfer or more fields" in the quick entry** opens the full transaction form with what you have entered so far.
- **Global Search and Activity panels on every page.** Search jumps straight to accounts, transactions, bills, categories, goals, loans, or pages from the top bar, and Activity keeps a history of earned badges and updates.
- **Focus views on Dashboard.** Switch between Overview, Spending, Subscriptions, Wealth, and Progress from the header pills. Each view rearranges the page around what you want to check first, and the Summary card links each metric directly to the main chart.
- **An import leaves your checked periods alone.** A row dated inside a checked period (on or before an account's latest check that counts) no longer lands in it: it waits at the check it would change, and moves no balance. The card after the import says how many wait where ("2 rows wait at your 30 Nov 2026 check on Everyday."), and the account's Balance check on Accounts lists them by check, so a reload loses nothing. Import anyway asks first, as an edit would, then imports the row as an import would today, joined to its transfer if the other side is in by now. Skip keeps it out of later imports too, and lists it under Deleted rows your imports skip, where Import again lets it back. Import all anyway and Skip all decide every row on the card at once. The same file imported again doesn't hold a row twice; undoing the import, Delete all transactions and clearing or deleting the profile remove waiting rows, and backups keep them. The MCP server lists, imports and skips them. See the [Balance checks guide](docs/guides/balance-checks.md).
- **Balance checks.** Enter today's balance on an account (Accounts, Balance check) and the app compares it with what its rows add up to. From then on the balance is that figure plus every row after it. A check the app's count misses by more than the account allows waits under Balance checks, with the app's count, your balance, the difference and the days it covers: add the missing rows and the difference shrinks, or accept it and it stays on record on that check, never as spending or income. Investment, brokerage and retirement accounts start with drift checks off. Once a check counts (it matched the app's count when you saved it, or you accepted its difference), editing or deleting a row dated on or before it asks first ("This changes your 14 Oct 2026 check by 12.40. Change it anyway?"). The MCP server lists, adds and accepts checks. This release adds database migration 0048, which gives every account an opening check from its starting balance, so no balance changes. See the [Balance checks guide](docs/guides/balance-checks.md).
- **Excluded from totals, a fourth type in Map columns.** Set a value like Business costs to Excluded from totals and its rows import as they are, expense or income, under that category, while the category stays out of your totals and charts. Balances move as usual. A category the import creates for it starts with Exclude from totals & charts on. If you already have a category of that name that counts, the import leaves it alone and says so, with Turn it on in the preview and on the card after the import. A rules file can set the same, as `excluded` in its names or in a third `role` column of its CSV.
- **Moves between your pockets and vaults are no longer income or spending.** A Revolut row like "To EUR Holiday", "To pocket", "Pro to Personal" or a move to or from the crypto wallet moves money inside the bank, so it never counts as income or spending. With an account for the pocket it imports as a transfer to or from it. Without one, it pairs with the move it belongs to when that move is in the same import or already in the app, a day or two apart; otherwise it waits under Sub-account moves, a category kept out of your totals, until a later import brings the other side. Delete the import that brought that side, or unlink the transfer, and the pocket row waits again. A payee in capitals, like "To BOB SMITH", stays a payment, so a pocket whose name is all in capitals needs its wording in your rules file. Other banks' wording, or your own, goes in a rules file's `subAccountPhrases`.
- **An income from one of your accounts into another is a transfer.** When a row's Category and Means of Payment are both your accounts, an income row imports as money moved from the Category's account into the Means of Payment's, as an expense row already did. It no longer counts as income.
- **Share a profile as View only.** The household sees every transaction, budget, bill and account in it, and changes none of it. The picker under Profile visibility now lists four levels, each with one line on what the household gets: Private, Totals only, View only, and View and edit, which used to read Household shared (read & write). On a profile shared with you as View only, the profile menu tags it, pages made of records say why nothing changes there and offer Switch to your own profile, and the add, edit, delete and import buttons aren't drawn.
- **An import remembers every row it brought in.** Import the same file again and nothing lands twice, even after you edited a row's description, amount or date in the app. A row you deleted stays deleted on the next import. To bring it back, choose Import again under Deleted rows your imports skip on the Import page (or the MCP server's restore_deleted_sources) before the next import, or delete its import under Recent imports and import it again. Delete all transactions and clearing a profile's data forget where the rows came from, so the next import brings them back. Reading a file with a different column mapping does not bring its rows in twice, and two identical lines in one file are two rows. Backups carry what each row came from. This release adds database migration 0045, which the deploy applies before the new code runs.
- **Deleted rows your imports skip.** The Import page lists the imported rows you deleted, each with its date, description, amount and account. Import again lets one back in, or all of them at once: the next import of its file or sheet brings it back as a new transaction.
- **Every delete says what it leaves behind.** Deleting an imported transaction, or a selection, says the next import skips it and where to let it back in; deleting one you typed says nothing about it is kept. Delete all transactions says the next import brings imported rows back, deleting an import says importing the file again brings its rows back, and deleting an account says what happens to the rows you deleted from it. Clearing or deleting a profile and resetting everything say the records of deleted rows and every transfer decision go too. A deleted row's record now keeps only what an import needs to recognise the row: its date, description, amount, currency, account, any id the bank gave it and a fingerprint of the line. This release adds database migration 0047, which also clears the rest from the records deleted rows already left.
- **A pending payment that books later stays one transaction.** A file uploaded through the API can carry State and External ID columns: when the booked line arrives with its final date and amount, the pending transaction takes them instead of a second copy, and a reverted payment is listed for you to remove.
- **Import rules can say how to read a sheet.** A rules file can now list which names in a sheet are accounts, income or expense, the type of each account an import creates (an investment account, cash), and how to read rows the Type column doesn't describe. Import it under Bank Imports, Edit categorization & transfer rules, Import JSON / CSV, or send it through the MCP. Map columns, the preview, Sync and the daily sync then follow it, and saving or resetting your keyword rules keeps it. This release adds database migration 0044, which the deploy applies before the new code runs.
- **A move between your accounts recorded twice becomes one transfer.** Statements from several accounts, or a sheet fed from them, list one move twice, once from each account, like a top-up from your bank account to your card. When the import is sure the two rows are one move (same accounts, same amount, dates at most two days apart, and neither row could pair with anything else), it links them into one transfer. Nothing is lost: the transfer keeps both rows' sources, the other account's description goes into its notes under that account's name, and the day the money arrived is kept when it differs. A row whose other half is already in the app joins that transfer instead of adding a second one. Pairs it is less sure of, like rows three to five days apart, both come in as they are and wait in the transfers to check. For now the MCP server lists them and links, keeps apart or dismisses each; a pair kept apart is never proposed again, and its unlink_transfer splits a linked transfer back into its two rows. In the preview, Import both rows of each pair turns linking off for that import, and a rule set can turn it off for every import or set the day linking starts.
- **What the import found.** The import preview gathers what it noticed into one panel: rows waiting for a fix in the sheet, rows read differently from their Type column, linked moves, the categories and accounts it will create, and notes. Show above the table picks out the rows behind each.
- **Recent imports list the rows an import held back**, each by its row in the sheet and with the reason, so you can fix them there.
- **Keep a Google Sheet after importing it.** The card after an import says when the sheet is already in Connected sources, where Sync reads it again, and otherwise offers Save sheet, with a name if you like.
- **Getting started: three next steps from your own data.** When you finish or skip the setup wizard, its last step and a Getting started card on Dashboard list up to three next steps, each with its reason in your own counts and months and a link to the page where it's done: import the rest of your year, review the subscriptions the scan spotted, sort the entries without a category, set a budget for your biggest category without one (a catch-all like Other doesn't count), see what put last month in the red, or compare paying a loan off faster. A step goes once it's done. Hide the card and it stays hidden, signed in on every device.
- **Getting started can suggest a one-month cushion** when the money you can reach covers less than a month of what you need.
- **Categories say what they hold.** Each expense category has a kind, like groceries or eating out, and a "Needed every month" tick, both guessed from its name until you pick. The default categories have Groceries and Eating out instead of Food, and resetting your categories turns Food into Groceries, entries and all.
- **Credit cards are an account type.** A card, and a Giro account's overdraft, can carry a limit and an interest rate.
- **Two mails for your first week.** On day 2, if nothing is imported yet, how to get a year of statements out of your bank; on day 7, after an import, what your first week found, in counts and never amounts. Both carry a stop link that stops these two mails, and Settings has a switch for them while they can still come.
- **The subscription scan finds regular payments it has no name for**, like the rent or a local gym, and adds each as a bill or a subscription. It leaves cash withdrawals out, and lists what you pay every week or two unticked.
- **Seven circles on Progress.** Each circle, from Clear picture to More than enough, gets a row with your own figure, like months on file or the months of essentials your money covers. The row you're in is lit, with Your next step above it.
- **Open a circle to see what it checks**: met, not yet or not known yet, with the numbers behind each. Where a check needs your answer, like whether you set money aside for yearly bills, the circle asks once and Settings keeps it.
- **Your next step on Dashboard.** Once Getting started is hidden or a full year is on file, Dashboard shows the one step your circles point to, with a link to all seven.
- **Progress has a tour**: what the page holds, Your next step and the seven circles, one stop each.
- **Prints on Progress.** Every twelve tracked months in a row make a print: your year drawn as a seal, one petal a month, with no amounts on it. Tap a petal to see its month, or share a print as an image.
- **Three short articles answer the why behind a step.** Getting started, Your next step, the circles and Worth a look on Progress link to them on about.tokencircles.com, in a new tab: Getting a year out of your bank under the import step (the day-2 mail links it too), Why one month lies under a month in the red and the months on file, and Your first cushion under the cushion step and its check.
- **A loan's payments on a chart, right under its card.** Click a loan card to see what you owe from the first payment to the last, with today, your extra payments and the month of the last payment marked on the line.
- **Add an extra payment from a loan's card.** Its three-dot menu opens the loan's Extra payments with the amount box ready to type in.
- **The import preview names expense rows headed for an income category**, like interest a card charged under a new category Interest, which Map columns sets to Income from its name. It says which categories they are and how to change them.
- **Quick entries wait for the connection.** An entry you add from the command bar or the + button while offline, or whose save gets no answer or finds Token Circles too busy to take it, waits on this device and goes to your account once you're back online, oldest first. The line at the top counts them, "2 entries waiting", and Review lists them. Each one lands once, even when an answer was lost on the way. If Token Circles turns one down, say its category was deleted meanwhile, it stays on the list with the reason and the profile it was made in, for you to fix on the Transactions page in that profile or drop. Signing out with entries waiting asks first. Edits and deletes still need the connection.

### Changed

- **Fewer instructions on the pages.** The lines under page titles that said what a page is for are gone, and so are hints such as "Select a row for details" and "Pick a row to chart it". Where an explanation still helps, it's in the "i" beside the card's or the section's title.
- **Reminder emails arrive between 9 and 10 in the morning, your time.** The bills email, the budget alert, the spending report and the first-week emails left at fixed UTC hours: midnight in Alaska, evening in Sydney. Each one now goes in your 09:00 hour, by the time zone your app last sent: the budget alert on your Monday, the spending report on your 1st and 15th. If your app never sent one, that's 09:00 UTC. Alaska also gets its bills email on the day the clocks go forward, which it used to miss. This release adds database migration 0065.
- **The API and AI assistants answer on your calendar.** An MCP client or an API token that sends no time zone used to get UTC's calendar: on the 1st, an assistant in Tokyo could still be told about last month. Now it gets the time zone your app last sent, so "this month" and the bills still to come are yours. A client that sends `X-Time-Zone` still gets that one, and an upload to the import link dates its rows on the same calendar.
- **The app starts on a smaller download.** The script that loads before anything draws is about 13 kB smaller (gzip). The quick entry and the command bar now load just after the first screen, and the example data bar and the email notices come a moment after it. All of them still work offline.
- **Bills and Dashboard load faster when you are signed in.** Opening either page no longer checks every charge against your bills again when nothing has changed since the last check. A new or edited transaction, an import, a change to a bill or its payments, and the start of a new day still check again before the page shows. This release adds database migration 0060.
- **The crash screen's details say where the error happened.** Show details now lists the error's stack under the error, so a crash on a phone, where there is no console, can be copied into a report.
- **A crash report from a phone says what filled the stack.** Copy details folds a stack's repeated lines into one line with a count, and keeps a long stack's first 15 and last 15 lines. When one error led to another, it adds the first one with its own stack. The page now keeps up to 5000 lines of every error's stack, where a browser keeps 10 or 100.

- **"Not named yet" is a row of Who owes whom.** Loan rows that name nobody, like an import's "borrowed" with no name beside it, sit at the top of the list as one row, and only while there are any. It opens in place to those rows. Assign a person gives a row to someone on your list; New person adds them and assigns the row in one step. Tick several and Assign selected does them together. Once the last row has a person the row goes, and you land on the person it went to. The page those rows had is gone: the import summary's link, and any old link to it, opens Who owes whom with the row open.
- **Accounts whose balance didn't match their history now show the starting balance that matches it.** An account with no transactions and no starting date takes its balance as its starting balance, so its edit form shows the figure the balance is worked out from. The balance itself doesn't change.
- **One button at the bottom right holds what each page lets you add.** Bills offers Add bill and Add subscription, Accounts offers Add account, and every page offers Add transaction, always last. The page headers no longer carry add buttons.
- **Redesigned navigation, typography, and core pages.** The app now uses an icon-first desktop rail with hover tooltips and pinnable labels, a compact mobile top strip with a quick profile switcher, IBM Plex Sans and Jost typography, and page transitions. Dashboard, Transactions, Accounts, Budgets, Categories, Bills & Subscriptions, Portfolio, Goals, Retirement, Analytics, Counterparties, Import, and the Calculators share one compact layout with mobile-safe drawers, unified KPI strips, and SVG charts.
- **Compact sign-in screen and Example data strip.** Sign-in fits on tablets and landscape phones without cutting off the top, puts Continue with Google first, and folds email codes and passkeys into one link row. When browsing example data locally without an account, a compact header strip offers one-tap Create account instead of a misleading Sign out control.
- **A row dated before an account's first anchor no longer moves today's balance.** An account's balance is its latest balance check plus the rows after it, so a row dated on or before that check changes the check's difference instead.
- **A Category type you pick in Map columns counts as your choice.** Pick Income for Gifts and a present you bought files under income Gifts too, as it does when your rule set says so. Pick Account for a name and an expense under it becomes a move into that account, which the import creates even beside a category of the same name. A type you leave as Map columns set it stays a default.
- **An account an import creates starts the day before its first row**, so its starting balance comes before its rows instead of on the day you import. An unused account the import gives a starting balance starts the same way. A start date you type still wins.
- **Totals only, where it said Household summary (read-only).** Sharing a profile with your household as Totals only gives the others its totals and charts and never its single transactions, accounts or bills. On such a profile, the Dashboard and Analytics show the totals and charts, each card made of single records says the owner keeps those, and pages like Transactions say why they're empty and offer Switch to your own profile. Its budgets show as one figure, spent against budgeted.
- **The setup wizard follows your account.** Signed in, a new account meets the setup wizard once, on whichever device it signs in first, and a wizard left part way reopens at the step you reached. Finish or skip it on one device and no other device shows it. An account that already has data, or that finished or skipped the wizard before, does not see it again.
- **A shorter setup wizard that fits a phone.** It asks for your space's name, your main account and your bank statements, and a statement it can't read opens on the Import page, where Back to setup carries on at the subscription check once something is imported, or goes back to the statements if nothing is yet.
- **Setup takes several statements at once.** Choose or drop them and it imports them in one tap, each into an account named for its bank, your main account for the first bank, or a new account like "N26 EUR", with a transaction two statements share brought in once.
- **A statement in another currency waits for the Import page.** Setup says why on its card: your balances are kept in one currency, and importing it would count its amounts in that one.
- **Auto sync types a sheet's rows as Sync does.** For a sheet you save from now on, a category it gains later comes in overnight as it does when you press Sync, not as income or spending by the sign of its amount.
- **Tours you finish follow your account.** Signed in, the tour menu marks the tours you finished as Done on every device, and Reset All Tours starts them over everywhere.
- **The streak says months in a row.** The badge rail on Dashboard and the record on Progress read "4 months in a row" where they said "4 months tracked": the number counts tracked months without a gap, up to this month or last. With no streak running, both say "Start a streak".
- **Sign-up mails do one job each.** Signing up with a password sends Confirm, which holds the link that opens your account and nothing else. The welcome comes once your address is confirmed, or straight away for a Google sign-up, and says where to start: a year of statements from your bank.
- **The confirm link signs you in.** Opened within an hour in the browser you signed up in, it confirms your address and opens your account with no password asked. Anywhere else, or later, it asks for your address and password, and shows enough of the address to tell which one it's for, like k•••@example.com.
- **The mail that says your address already has an account now has Reset password**, which opens the form that sends a reset link.
- **A deduction lowers income** instead of counting as spending, in the rainy-day badge, the year in review and the advice about a month in the red.
- **The savings rate covers your last 12 months** and sits under the totals. A goal you set stays with the profile instead of the browser.
- **Each advice card on Progress says which circle it counts toward**, and that line opens the circle.
- **A statement from a bank the app knows opens on what it brings in.** Import shows the bank, how many entries and from when to when, the new categories and how many are already here, with one button to import them. Check the columns is still there for a closer look.
- **After an import, Import lists each account it changed with its balance today**, and a field to set it to what your bank shows.
- **Import says what went wrong next to what you used.** A failed step shows under its form or button, a failed Sync at its sheet's row in Connected sources, and a failed import from a preview inside the preview, not in a banner that on a phone could be a screen away.
- **A loan's Edit and Delete are in its card's three-dot menu.** So is See every payment, the month-by-month table the loan's name used to open, while What if stays on the card.
- **The welcome mail's Find your subscriptions opens the scan.** It opened the list of bills. With nothing imported yet, the scan says so and offers an import.
- **Dates read day first on every page**, with the month's name: "4 Nov 2026", whatever language your browser is set to. Pages wrote "Nov 4, 2026" or "11/4/2026" before, and in time zones behind UTC, such as the Americas, several showed each date a day early.

### Fixed

- **Sliders you can set to the euro you mean.** The retirement plan's monthly contribution no longer races to 100,000 a month once you pass two thirds of its track. It moves by 10 up to 500, by 25 up to 2,000 and by 50 up to 5,000, and the box beside it takes any larger amount: the thumb waits at the end and your figure stays as you typed it. The compound interest, emergency fund and rent vs buy sliders got the same kind of scale, so the emergency savings, top-up and home price stop running away too, and the down payment no longer jumps when you change the price. On a phone each slider is a full fingertip tall with a bigger thumb, and a swipe up or down that starts on one still scrolls the page.
- **The Loans page fits a phone.** The "i" beside a figure is a small mark now instead of a ring drawn over the rows around it, it still takes a fingertip-sized tap, and its explanation opens right under it. On Costs, the extra payment cards keep their text off the card's edge, the totals are two cards (what you pay, then the rates), and "Cost of credit" is a row of its own. Every button on the page is a fingertip tall on a touch screen.
- **A loan shows the rate it's charged today.** Its card and its page showed the rate it started at, even after a rate period took over. Extra payments lists the loan's own rate and each rate period, and marks the one charged now.
- **Sideways rows only scroll sideways.** The loan's tabs, What if's choices and the app's other tab rows, chip rows and badge rails no longer drag up and down when you swipe them, and a vertical swipe that starts on one still scrolls the page.
- **Contact support opens from the keyboard.** Its link on the sign-in, reset and confirm screens, in Settings and in the loan form was skipped by Tab, and Enter did nothing. It is a button now.
- **The Add transaction sheet sizes its amount once.** The sheet waits, hidden, on every page, and the circle at its top sizes the amount to fit inside its ring. Where text doesn't grow exactly in step with its size, as on an iPhone, it could pick one size, then the other, again and again, until the page stopped with "Maximum call stack size exceeded". That is the likely cause of the crash on the Dashboard and Transactions after a few reloads. The circle now measures the amount at every size it may take, from the text and the fonts alone, and picks once.
- **The birth month fits on an iPhone.** On Retirement, the birth month box ran past the right edge of Plan assumptions on an iPhone, and a goal's target date did the same in its dialog. Both now end where the card's other fields end. The date fields that share their look fit too: a goal's target date on Goals, a bill's due date, an account's starting date, a holding's purchase date on Portfolio and a row's date on Who owes whom. On a computer they look as they did.
- **An entry deleted on another device stays deleted.** A quick entry that got no answer waits on the device and goes again once it's back online. When its first send had landed after all and you deleted that transaction on another device in the meantime, the resend added it back. Now Token Circles keeps a note of each deleted entry's key, refuses the resend and stores nothing, and the waiting entry leaves the list with a notice: "An entry that was waiting had already been saved, then deleted, maybe on another device. It won't be added again." On the Transactions form, a Save after such a delete says "This entry was saved, then deleted, maybe on another device. Press Save to add it again as a new entry.", and the next Save does. Deleting a profile, erasing everything or deleting your account takes those notes with it, and erasing everything or deleting your account also drops the entries waiting on that device. An entry still waiting on another device can come back after an erase. This release adds database migration 0064.
- **A tag deleted elsewhere drops out of Tags.** When the tag selected on Tags was deleted in another tab or on another device, reading its details failed with an error nothing caught. Now the tag drops out of the list, with no message. When the details fail to load for any other reason, the panel says "Couldn't load the details for Trip." with Try again, instead of "Nothing tagged in this period yet".
- **Reminder emails go by your date.** The bills email counted the days to a bill from UTC's date, so just after midnight on Kiritimati a bill due that day said Tomorrow, and on the 1st in Pago Pago the budget alert read a month that hadn't begun there. Every reminder now reads your own date from the time zone your app last sent: which bills are due and which were missed, the budget alert's month, the spending report's dates, the first-week email's count of months, and the month a reminder counts against. The year in every email's footer, from a reminder to a login code or a household invite, and a failed payment's next try are on your calendar too. The bills email comes once a day by your calendar, on the day the clocks go back as well, when Alaska used to get two. Opening the app now keeps your time zone for these emails, where before only opening Bills did.
- **Activity, balance checks and goals put things on the day they happened for you.** An invite, a new household member, an import or a badge that came just after midnight was filed under the day before (or after, west of UTC). So was the day a balance check was accepted, and the day a goal with no start date began counting. The renewal orbit put a subscription due on the 20th on the 19th west of UTC. Bills read the day you added a bill and the day you recorded a payment on your calendar too: a bill added at 00:30 no longer counts the day before as missed, and a payment recorded at 00:30 the day after its grace ran out counts as late, as it would at noon. The "will miss its date" tip for a savings goal counted from UTC's month, so a goal made at 00:30 on 1 August in Zagreb began in July and its pace looked slower than it was.
- **Imports read a date with a time zone as the day it was where you are.** A date cell such as 2026-12-19T23:30:00Z is the day that moment falls on in your time zone, in the app, in a sheet's daily sync, in an emailed statement and in an upload to the import link. Before, Token Circles used UTC's day for these when you were signed in, while the app on this device alone used yours, so the same file could land on different days. A row with no date in a daily sync or an emailed statement gets your today, not UTC's.
- **Monthly charges on the 31st come back on the 31st.** The subscription scan expected a charge on 31 January next on 3 March, and stayed on the 3rd after. It now expects it on 28 February and on 31 March. A yearly charge on 29 February comes back on 28 February. The year of history the retirement planner reads from 29 February now starts on 28 February the year before, not on 1 March.
- **Reseed Demo Data keeps the profiles you made.** In Settings, Danger Zone, it used to delete everything in this browser before bringing back the three example profiles. Now it starts over only the example profile you picked as the target, or all three if you choose, and fills them with fresh sample data. It brings back an example you deleted, and the profile you have open stays open. A profile you made yourself is never touched, even one you named "Example Mid Income", and neither is an example you renamed: renaming it made it yours. The same goes for removing the examples during setup, which lists only the ones it will remove and says when it keeps one as yours, and a backup you restore remembers which profiles are examples. Before anything happens, the confirmation lists each profile it will reset with the day it was made and how many transactions it has, and what stays. If the reset fails partway, nothing changes. Other open tabs of the app ask to be reloaded once it's done, and if another tab is still resetting after a minute, it says so instead of waiting.
- **Loading never waits without a word.** On a connection that stalls, the app could sit on its loading screen for good, and the Dashboard on "Loading..." when one of its reads never answered. A read now gets 20 seconds to start answering (2 minutes for a backup, a CSV export or a PDF), and after that it only fails if it stops coming for 30 seconds, so a big backup on a slow connection still finishes. After 8 seconds the loading screen says it's still loading and what it's waiting for. When start-up fails it says why, with Try again and Reload: Token Circles took too long, it can't be reached, it's getting too many requests (the screen shows the wait and tries again by itself when it ends), or something failed on the server. Signed in, Sign out is there too, and if Try again fails as well, Open anyway opens on the profile this device remembers. Offline, the app opens as before, with the line that says you're offline.
- **A save is never cut off.** On a slow connection the save carries on, and after 30 seconds the button reads Still saving and a line asks you to keep the app open. If there's still no answer after 2 minutes (10 for an import, a restore or a big delete), the form says the change may still go through and to check before trying again, and the page reads its data again; if it lands later, or Token Circles refuses it then, a note says so. A second change to the same transaction or row waits for the first, so an older change never lands over a newer one: its form, and only its form, says "Waiting for your earlier change…" for as long as the first takes, and then the whole second Save goes, its reconciled mark, tags and receipt included. Uploads wait as long as they take. An entry from the Transactions page lands once even if you save it again after an answer that never came.
- **An update of this device's data that stops partway changes nothing.** When a new version updates the data it keeps on this device and one of its steps fails, the steps before it used to stay done and the rest never ran, not even on the next open. Now a failed step undoes the whole update: the loading screen says your data is unchanged and offers Try again, which runs every step again. When the browser fails to open this device's data at all, Try again asks it again instead of repeating the first failure. An update the browser stops, as when the device runs out of space, ends the same way, also one that first waited for you to close another tab.
- **An update never cuts a save short.** The app moves to a new version at your next page change. It no longer does that while a change is still on its way to Token Circles or waiting behind an earlier one, or while a form holds something you typed: the update notice offers Reload instead.
- **Signing out without a connection sticks.** Signing out while Token Circles wasn't answering only signed you out on screen, and the next time the app opened, your account was back. Now the sign-out waits on this device and ends that session as soon as Token Circles answers, and until then the app opens on the sign-in screen. Sign in again meanwhile, as you or as someone else, by password, code or passkey, and that sign-in stays: the sign-out ends only the session you left.
- **Saving again after an answer that never came.** If you change a value before pressing Save again, the transaction that was saved takes what's on screen, and the message says so. The same goes for a waiting entry you fix after its first send had gone through.
- **A save whose answer breaks on the way is a save.** On a weak connection, a save whose answer broke after Token Circles had stored it was reported as failed, and saving again made a second copy. Now it counts as saved, the transaction's tags and reconciled mark still go on, and if the app can't get the saved transaction back, the message names each part that didn't save. Screens that create something (a tag, an account, a profile, a loan, a bill) find it again the same way, or say it was saved but can't be shown yet.
- **A receipt that didn't upload says so.** Saving a transaction whose receipt, tags or reconciled mark didn't save says which one and what to do, instead of only that the transaction was saved.
- **One slow card no longer holds the Dashboard.** The page draws at once, and each card shows its own loading state and says why its data didn't load. A card no longer says there's nothing (no budget, nothing due) before its data has answered, and Subscriptions says when its bills or its recurring charges didn't load instead of leaving them out. A refresh that fails keeps the figures you had, under a line that says so, with Try again. A tag filter stays when the tag list doesn't load.
- **Another tab holding an update up says so.** With your data on this device, a Token Circles tab, window or installed app still open on an older version kept the app from opening, and the note asking you to close it went after a minute. The loading screen now says to close Token Circles everywhere else on this device, and carries on by itself once you do. While this tab updates the data for a new version, it says so and to keep the app open, and when a newer version opens in another tab, this one says to reload instead of showing empty pages.
- **Copy details on the crash screen.** One tap copies the error, where in the app it happened, the app version and the screen size, with the query cut from every web address in it, so a crash on a phone can be reported in full.
- **A reload no longer leaves errors behind.** Requests a reload cancels are no longer kept as failures in Settings, Logs, and the app no longer reloads by itself while a change is still saving or a form holds what you typed.
- **A backup that left out receipt files says so.** The warning that a backup was saved without some receipt files reached the app only when it ran on the same address as the server, which the deployed app doesn't.
- **Quick entries work when the app opens offline.** Opened with no connection, the command bar said your categories didn't load and the + button stopped at its category step, so there was nothing to enter. Both now offer the categories and accounts from the last time they loaded on this device, and the entry waits for the connection like any other. A category or account deleted since then comes back to be fixed when the entry is sent. The copy keeps names, types and colours, never a balance or an amount. Signing out removes every copy on this device, and another account signing in here removes all but its own. Entries still waiting are different: they stay with the account that made them until it signs in again.
- **An add on a connection that never answers waits after 15 seconds.** Behind a café's sign-in page, or on a signal that neither answers nor fails, the command bar kept spinning, or the + button sat on Adding…, for a minute or more. Now the entry waits on this device after 15 seconds and goes once Token Circles answers. If the first try did get through, it still lands once.

- **Offline, the app says so, once.** A line above the page says you're offline and what needs the connection: your account, or signing in. With your data on this device, it says that still works. Pages and cards that didn't load say you're offline instead of that something went wrong, and load again by themselves once you're back online. An edit or a delete made offline fails and says so; a quick entry waits for the connection instead.
- **Signed in and offline, the app opens.** It showed the sign-in screen. Now it opens on your pages, says it can't reach your account, and starts again by itself once the connection is back. Signed out, the sign-in screen says signing in needs a connection, its verification box says you're offline instead of blaming an ad blocker and loads once you're back, and Continue with no account still works offline.
- **A part of the app that isn't on your device yet says you're offline, not that a new version came out.** That screen no longer offers to clear the cache or erase data, Reload waits for the connection instead of doing nothing, and the page reloads by itself once you're back online. When the server says the file is gone, the screen still says an update is ready.
- **Every button on the crash screen does something you can see.** Reload, Clear cache & reload and the two that erase data say what they're doing at once and end in a reload within seconds, where they could sit doing nothing. If the page still doesn't reload, the screen says so and the button works again. Dismiss & Continue now brings the app back.
- **An update cut off by a dropped connection carries on once you're back online**, with no tap. Before, the old version could be cleared away with nothing to load in its place. The update that runs when you change pages waits until you're online.
- **A server hiccup no longer signs you out.** When Token Circles answered the sign-in check with an error, or not at all, the app showed the sign-in screen. Only the server saying your session has ended signs you out now. Otherwise the app opens, says Token Circles isn't answering, and loads your account once it does.
- **Offline before the app had loaded, it waits for the connection.** It used to clear the app's offline copy and reload, which left nothing to open.
- **Reload after an update starts at once, and shows it.** The new version now downloads before the notice offers Reload, and tapping Reload shows "Updating Token Circles…" with the version it loads. Before, the page sat unchanged for 3 to 5 seconds. If loading is slow it says so, and after 20 seconds it says what to do.
- **Phone sheets and dialogs stay below the status bar.** On an iPhone, a tall sheet like the bill editor ran up under the top of the screen, and the status bar covered part of its close button. Sheets and tall dialogs now leave room for it.
- **Months before your first balance check show what changed in them.** On an account with no starting balance or starting date, every day before its first check read as that check's balance, so the month change under Net Worth counted only the rows after the check and the months before it showed none. The app now works that balance back from the check: its balance less the rows in between. Balance check and the account's drawer say so, and Add opening balance takes the day the account opened and its balance then, or on a later day up to the first check, so the account adds up from that day on.
- **The same file imports again after Delete all transactions or an undone import.** Your balance checks stay after either, but the rows they counted go, and importing the file again held every row dated inside a checked period at a check instead of bringing it in. A check now holds rows only while its period still has every row it counted when you saved or accepted it. This release adds database migration 0051, which records that count on every check saved before it.
- **Money lent to friends is no longer spending.** Rows in a category that holds loans, the ones People tracks under Who owes whom, counted as spending or income on Progress: in the badges, the advice, the year in review and the prints, and in the circles. The Dashboard already left them out. Now all of those count the way the Dashboard does, so a month that lent a friend 500 can still be a saving month, and money paid back is not income. The same goes for any category set to Exclude from totals & charts. The subscription scan no longer offers a monthly repayment to a friend as a bill. A bank loan on Loans is unchanged: its payments still count, and the scan still finds them.

- **"Not named yet" lines up with the people under it.** On a screen wider than a phone its amount stood about 190 px right of every person's, because the row has no Edit, Lend or Borrow. The list now shares its columns between rows, so every amount ends on one line at every width.
- **The example bar fits a 360 px phone.** One Example data button opens a panel with Create account and, when there is newer data, Refresh example data. Nothing is cut off and nothing scrolls sideways.
- **A yearly bill stays paid for its year.** Its year now runs from one renewal to the next, and opens 30 days before each, so a renewal paid early in December still counts on 2 January, and Mark paid can't take a second year. A paid bill whose next date is more than a month away reads "Paid until 20 Sep 2027" instead of plain Paid. In the editor, a next payment date more than one period ahead is questioned under the field ("That's 8 months away, and this bill is monthly. Is the year right?"). In the subscription scan, a row whose price or period you change takes the date of the charge closest to its price, a period on, and a find with a single charge asks "Monthly or yearly?" before it can be added.
- **A change to another profile's bill lands on that profile.** With two profiles selected, the Dashboard lists both profiles' bills, and so does Bills when your data stays in this browser. Saving, paying, undoing a payment, pausing or deleting the other profile's bill answered "Bill not found". Each change now goes to the profile that owns the bill, as far as it is shared with you: View and edit takes it, View only and Totals only leave the bill read-only, and a profile deleted or unshared meanwhile changes nothing and says so. Each bill shows whose it is, so two bills of one name stay two.
- **A change to another profile's goal, category or budget lands on that profile.** With two profiles selected, Goals and Categories list both profiles' rows, and so does Budgets when your data stays in this browser. Editing, adding funds to or deleting the other profile's goal or category answered that it was not found, and a limit or rollover for its category was refused. Each change now goes to the profile that owns the row, as far as it is shared with you: View and edit takes it, View only and Totals only leave the row read-only, and a profile deleted or unshared meanwhile changes nothing and says so. Each row shows whose it is, a goal's editor offers its own profile's categories, and Allocate names each category's profile.
- **"+ Add category" in another profile's bill editor adds the category to that profile.** When your data stays in this browser, it went to the active profile, so the bill couldn't take it, and a name only the active profile had was refused as taken. Every new account, category, tag, person, budget, goal, loan and bill now goes to the profile it is added for, and one added for a profile deleted meanwhile is refused and lands nowhere.
- **Two open tabs keep up with each other.** Saving in one tab refreshes the others straight away; before, another tab caught up only after you had been away from it for a minute, so it kept showing bills you had already removed. The bill, goal and person editors now send only the fields you changed, so an editor left open in an older tab can't write its old due date or amount back over a newer one.
- **The period picker no longer lets the page show through.** Its panel is nearly solid now, and the month buttons are solid, so the dashboard's charts and the ring's own track no longer run behind the month names. Measured against the busiest spot behind them in the light theme, the month names rose from 4.3:1 to over 5.2:1 and the shortcut hint from 2.8:1 to 5.2:1.
- **Keeping a pair apart or dismissing it** when one of its rows is a waiting sub-account row lets that row wait again for the move that funded it, as unlinking does. Before, it dropped out of the transfers to check for good.
- **A bulk delete of imported rows says how many it deleted.** Two rows read as four, because the records they leave behind were counted too.
- **Unlinking a transfer that another device changed meanwhile** no longer leaves an empty Sub-account moves category behind.
- **Linking, unlinking and undoing an import no longer act on rows another device just changed.** When one of the rows was edited or deleted in between, nothing is written and the app says "These rows were changed on another device. Reload and try again." Before, a link could put a row's records onto a transaction that was gone.
- **Quick add says up front when a profile can't take an entry.** On a profile shared with you as View only or Totals only, the quick-add button, Ctrl+K, N and T tell you why and offer Switch to your own profile, instead of letting you fill in an entry that the save then refused.
- **A present bought under Gifts imports as spending.** Every new profile starts with Gifts and Investments as income categories, so Map columns set both to Income, and the import filed a present bought, or an ETF buy recorded under Investments, inside the income category. Each now gets an expense category of that name. To keep a name's expenses in its income category, like reimbursements, set the name to Income in your import rules.
- **Tracking start date reaches every account on Map columns.** An account that appears only under Means of Payment kept no start date, so its starting balance was dated on the day of the import, after the rows it comes before. A name you set to Account after choosing the date takes it too.
- **The Dashboard always loads.** One card that can't get its figures says so in its own place, with Try again where that helps, and the rest of the Dashboard and Analytics carries on. On a profile shared as totals only, the whole page used to give way to an error with the server's message in it. A page that can't load at all now says so in plain words, with the technical detail under Details.
- **An expense into one of your own accounts imports as a transfer.** A row typed Expense whose Category is one of your accounts, like a savings pocket, moved money to yourself, so it now moves it from the Means of Payment into that account instead of counting it as spending.
- **A transfer to a category imports as spending in it**, and a transfer from a category as income in it, where the import held such rows back before. A refund with Means of Payment and Category the wrong way round lands in its account, as money back in its category.
- **Import only new keeps a sheet's repeated rows.** Two identical rows on one day, like two card fees, are real repeats in a sheet, so they all import, and rows already in the app are still skipped one for one. Bank statements still leave out the rows that overlapping statements repeat.
- **The preview and the import agree.** Both use one plan for what each row becomes, so the preview lists exactly the categories and accounts the import creates, and both read dates the same way. A row imported before this update is still found by the cells it came from, so importing the sheet again does not add it twice.
- **A name alone no longer makes an account.** "Investments", "IB" and "Rev" were taken for accounts by their names, so a profile's own Investments category could become an empty account. A value is an account when it is one of your accounts, when you set it to Account, or when the rows use it as one.
- **A refund written the other way round no longer creates an account.** A sheet row that puts the category it refunds in Means of Payment and the account in Category had that category set to Account on Map columns, so the import made an empty account named after it and booked the refund there. A value is now an account when the rows use it more often as one than as a category, or when its name says so.
- **Choose a workbook's other sheets on Map columns.** A file with several sheets opened on its first one, and the choice of sheet sat on the step the page had already left.
- **Google Sheets imports no longer make up a tab called "Sheet1".** The Sheets tab stops offering it under the emptied link, a sheet saved without a name is called Google Sheet, and with your data kept in this browser a saved sheet is read at the tab its link opens rather than one called Sheet1.
- **A "Publish to web" link says which link to paste.** The Google Sheets tab and Add a sheet no longer suggest publishing a sheet, a link the app can't read, and a published link now says to share the sheet as "Anyone with the link" and paste that link instead.
- **A sheet the app can't read says what to do about it.** At its link, the Google Sheets tab and Add a sheet say how to share the sheet so it can be read, or to download it as CSV and use File Upload, in the same words whether your data is in your account or kept in this browser.
- **A statement no longer lands in an account whose name only contains its bank's.** Main Checking no longer takes an ING statement, Erstes Konto an Erste one or Otherwise a Wise one, while ING2 or "Moj PBZ tekući" still name their bank.
- **Shortcuts work again after you close quick entry.** Escape left the keyboard inside the hidden box, so the arrow keys stopped stepping the period and ? stopped opening the shortcuts guide until you clicked the page.
- **Screen readers no longer find two closed dialogs on every page.** Quick entry and Add transaction stayed announced as open dialogs while shut.
- **The Bills calendar loads in its own place.** Opening it for the first time no longer swaps the whole page, tabs and all, for a loading screen.
- **The subscription scan keeps to your own profile.** With your data kept in this browser and several profiles selected, it proposed another profile's subscriptions as bills for yours, and it could pick another profile's category, so the add was refused.
- **Easier to read and to tap.** Coloured words like links, amounts, trend percentages and the On Track badges read clearly in both themes, and on a phone the Dashboard, quick entry, the profile menu, the Import page and sign-in have buttons, fields and checkboxes a fingertip wide.
- **Each screen opens in the theme it stays in.** With your system set to light, the sign-in screen opened light and turned dark a moment later, and the app went light, dark and light again as it loaded.
- **For a range, a year or All time, the Dashboard no longer compares its totals with a single month.** The change it showed under them set the whole period against the month before it began.
- **The change under Net Worth on Dashboard is how far your balances moved that month.** It set the month's income less spending against the month before's, so a month that added to your accounts could show a fall. It now counts what the month's entries did to your accounts: a transfer between two of them changes nothing, and neither does an entry with no account.
- **Views on Dashboard reorders from the keyboard.** Each widget under Show more has Move up and Move down buttons, so a drag is no longer the only way to change its place.
- **On a phone, pop-up messages such as a new badge show above the quick add button.** Across the top of the screen they covered the menu button and the page's own buttons while they showed. With a form or the quick add sheet open they show at the top instead, away from the keypad and the buttons along the bottom.
- **A category called Groceries shows a shopping cart, and one named for a meal shows a knife and fork** (Eating out, Restaurant, Dining, Breakfast, Lunch, Dinner, Meals), and an import that creates one gives it the same icon. Before, they showed a coffee mug, and Eating out a plain tick. An icon you picked stays, and so does the mug an earlier import gave a category while you were signed in. Coffee and Cafe keep the mug.
- **The subscription scan keeps up with a long history.** With a few thousand entries, Scan transactions on Bills and the setup wizard's subscriptions step held the page for over a second. They now find the same subscriptions in a small part of that time.
- **The plan name on a subscription the scan finds is easier to read.** In the light theme, "Standard" beside Netflix was blue on a pale blue tint at 4.0:1. It's a darker blue now, on Bills and in setup.
- **A first bank import files restaurants, cafes and takeaways under Eating out**, instead of a new Restaurant or Dining category. If you already have one of those, its rows keep going there.
- **Setup after the demo makes a space of your own.** Keeping your data in this browser after running the demo opened Example Low Income's dashboard, and running setup again in the demo renamed that example. Setup now makes your space a new profile and lets you remove the three example profiles or keep them. Where the browser already has a profile of yours beside the examples, the switch opens on yours.
- **New accounts and profiles start with the default categories.** They started empty, so a quick add like "coffee 4.50" was saved without a category.
- **Starting balances stay with their file.** Cancel an import or remove a file in setup, and the next file's accounts could open on the starting balances of the one you set aside, like a YNAB register's, instead of their own.
- **All time no longer lands on 1970.** Budgets, the bill calendar, Dashboard's cash flow and spending heatmap, and the PDF reports in Settings showed January 1970 with nothing in it. They show this month now, and the period picker's custom range no longer starts on 1 January 1970.
- **This year's annual PDF report runs from January to this month**, and the Year picker says how far. A report is always made for the year the picker shows.
- **The three-dot menu on a subscription works from the keyboard.** It opens on its first item with a ring around it, the arrows move through the rest, and Escape or Tab takes you back to the button.
- **The (i) on Dashboard's Net Worth, Income, Expenses and Balance cards opens its explanation right under the icon.** It opened about 430 px lower, where the card cut it off, so on a laptop or a phone you saw nothing.
- **Dialogs open with the cursor inside, keep Tab inside them, close with Escape, and put you back on the button that opened them.** The Quick add button no longer sits on top of an open dialog.
- **A part of the app that failed to load once loads again.** The server let browsers keep a missing file for a year, so a browser that missed one during an update kept failing on it, and clearing the app cache did not help. A missing file is no longer kept.

### Security

- **A receipt opens as a photo or a PDF, or as a download.** A restored backup could give a receipt any file type, and the receipt viewer could then run a web page's code as part of the app, for you or for a household member who opened that receipt. A restore now keeps each receipt as what its file is: a JPEG, PNG, GIF or WebP photo, or a PDF. A file that is none of these comes back as it was, offered as a download only. When receipts in a backup had no file, Settings says how many after the restore. The viewer shows a photo as an image and a PDF in your browser's PDF viewer, and offers any other file as a download only. Receipt uploads in local-first take the same five types as the cloud.
- **Reset this profile and Erase everything leave nothing behind.** The payments to check that the app keeps between visits to Bills named your bills, the charges' amounts and their transactions, and they stayed after either erase. They go with the rest now.
- **A sign-in begun on the test server never finishes on the live app.** The two-step challenge, a Google sign-in, a passkey sign-in and an email link each carry a signature of their own that names the server they began on, even where the test and live servers share a secret, and none of the four passes for another. If you're halfway through signing in when this update goes live, start again.
- **Your session stays out of caches.** The answers that name your session and your account tell browsers and proxies not to store them.

## [5.17.6] — 2026-11-01

### Fixed

- **An imported row is booked to the account in its Means of Payment column and keeps its category, even when that category shares a name with one of your accounts.** Local-first booked such a row against the account its category named, and the cloud dropped its category.
- **The Import page no longer guesses that a category called Library, Review or Otherwise is an account.** It reads account names like IB, Rev and Wise only as whole words, and guesses that "Credit card account" is an account rather than income.
- **A badge earned through an entry dated ahead is dated this month.** Before, December's bills put in during October dated First entry to December, and the Year in review could name a month that hadn't begun as its best.
- **The Dashboard tour's Charts and Summary metrics steps show what they point at.** Charts pointed at nothing until Show more had been opened, and Summary metrics found no cards if you had hidden them in Views. The tour now shows both without changing your saved Show more and Views choices.

## [5.17.5] — 2026-11-01

### Fixed

- **Entries dated ahead wait for their month.** Bills put in early for a month that hasn't begun no longer make it a tracked month, for your badges or the Year in review, so a badge like A year or Every month of a year can't be earned before its last month begins.
- **On a phone, the tour's tip no longer covers what it points at.** It sits above or below the highlighted part of the page whenever there is room, and a step no longer drags the page back when you scroll during it.

## [5.17.4] — 2026-10-31

### Fixed

- **A file exported from YNAB imports with its accounts.** Drop the Register file from YNAB's Export Plan download on Bank Imports, with commas or tabs, and each row goes to its own account, each transfer arrives once, and starting balances go to accounts that are new or still empty.
- **A first bank import files into the standard categories.** Fuel, parking and fares go under Transportation, pharmacies and clinics under Healthcare, bills under Utilities and pay under Salary, instead of new Car (Gas), Transport, Fuel, Health, Apartment (Bills) or Salary Eur categories; if you already have one of those, its rows keep going there.
- **The bank import rules suggest only your profile's categories.** In local-first household view the Category field also listed the other profiles' categories.
- **Buttons in the dark theme are easier to read.** Their labels are now dark on the blue fill instead of white, and so are the active filters, tabs, page numbers and badges that share that blue.
- **A badge you earn a second or so after another change shows up straight away.** Before, it waited for your next change.

## [5.17.3] — 2026-10-30

### Fixed

- **Passing Cloudflare's check once covers your next few sign-in tries.** For five minutes after you pass it, a wrong password no longer brings the box back, so you can fix a typo and press Sign in again.
- **Imports into a new local workspace show up.** Entries added after choosing to keep your data on this device and skipping setup were saved but never shown; they now appear in your profile, or in one called Recovered entries if you've used another profile since.
- **The password box for adding a passkey keeps its label while you type**, and has the eye from the sign-in screens.
- **The setup wizard has the screen to itself on an iPhone.** The Dashboard no longer shows under Safari's status bar and toolbar, or scrolls under your finger, while you set up. Close the wizard and the page is where you left it.
- **Progress's month strip lights the whole run its count names.** With a year of entries and nothing yet this month, "12 months tracked" sat over 11 lit months. Until this month counts, the strip now ends last month.

## [5.17.2] — 2026-10-30

### Changed

- **See the password you typed.** When you sign in, create an account or set a new password, the password box has an eye at its right end that shows what you typed and hides it again. The email and password labels now sit inside their boxes and move up when you click or tap into one, so the sign-in and create-account forms take less room.

### Fixed

- **Back to sign in from every sign-in step.** The screen where you type the code we emailed you now has Back to sign in, and the phone's back gesture takes you from the emailed code, the two-factor code or Check your inbox back to the sign-in form, and closes the Sign In window you open from the profile menu. In the installed app on Android it used to close the app instead.
- **Cloudflare's check shows its box only when it needs a click.** After a wrong password the next check runs out of sight, a sent reset link no longer brings the box straight back, and Sign in waits for your tick instead of saying "Signing in…" next to a check you still have to do.

## [5.17.1] — 2026-10-29

### Changed

- **Every mail shares the new design.** The welcome, a fresh confirm link, a new email address, a password reset, a sign-in code, a test mail, the note that your message reached support and the billing mails have the engraved art at the top and a centred footer that reads cleanly on a phone. They stay dark in the Gmail app on an iPhone in dark mode, where the page used to turn white. Budget alerts, spending reports, bill reminders and the failed-payment mail keep every amount, under subjects that say what happened, such as "Budget alert: Groceries went over".
- **The unsubscribe link in a reminder mail asks you to press Unsubscribe.** Opening the link alone no longer turns reminders off, so a link preview can't do it for you. Budget alerts, spending reports and bill reminders also tell Gmail and other mail apps where to unsubscribe, so their own button works.

### Fixed

- **You can turn reminder mails back on after unsubscribing.** After you unsubscribe with the link in a reminder mail, the Email reminders card in Settings says so and offers Send me reminders again. Before, the switches still read on and no reminder was ever sent, with no way to start them again.
- **Budget badges judge each month by its own budget.** Held the line, Six months under and Clean sweep also held a month to every earlier budget for the category, so a budget you raised still counted at its old amount; badges you already have stay yours.
- **Allocate changes the budget Budgets shows.** When a month held two budgets for one category, the category's budget on Budgets, Allocate and Progress could each be a different one; those three now use the one saved last.

## [5.17.0] — 2026-10-28

### Added

- **Loans: try a what-if before you pay.** Each loan has its own page. Compare sets your plan beside a what-if (more each month, a one-off or yearly payment, a payoff date to hit, or a new rate) in "Finish sooner" or "Pay less each month" mode, and Month by month exports the schedule as CSV.
- **Forms say what is wrong, under the field.** A refused save marks the field and says why, in the same words signed in or without an account. That covers the forms from transactions, budgets and loans to Settings, import, sign-in and support.

### Changed

- **New accounts confirm their email before using the app.** Create account ends on Check your inbox, and an account whose address is not confirmed yet sees Confirm your email, which can send the link again. A sign-in code, a reset link or Google sign-in also confirm it.
- **A new email address takes effect once you confirm it.** Change it in Settings and your account keeps its current address until you open the link sent to the new one. Settings shows the waiting address with Send again and Cancel change, and your current address gets a notice.
- **Email links finish where you sign in.** A confirm or change-of-address link opened in another browser completes once you sign in to that account there.
- **Confirming your email removes earlier sign-in methods.** The first time Google sign-in, an emailed code or a reset link confirms your address, a password, passkeys, two-factor or API tokens set up before then stop working, and other devices are signed out. The app names what went and the next step.
- **Sign-in history is kept for 90 days**, and deleting your account deletes it with everything else.

### Fixed

- **Loans show what you owe today.** The remaining balance, progress bar, next payment date and paid-off status count interest, extra payments and rate changes. Due dates stay on the loan's day of the month, or on the last day of a shorter month.
- **Dates follow your calendar, not UTC's.** Just after midnight, today's transactions count in Analytics, forms open on your date, and a bill due today stays due today. A bill or recurring rule on the 31st falls on a shorter month's last day.
- **Quick add and the Transactions form offer your profile's categories and accounts.** The + button, Cmd-K and the form list the active profile's rows as they are when you open them, so a category made on Budgets, Goals or Bills shows up. A form left open when you switch profile closes and says what was not saved.
- **Each account gets its own setup wizard.** A new account is offered the setup wizard even when another account on this browser already finished or skipped it.
- **The setup wizard fits a phone and stays put.** Its import tables scroll sideways inside the panel instead of pushing it and its buttons off the screen.
- **Editing a category keeps its parent and tax-deductible setting**, and its icon can be cleared.
- **Editing a transaction keeps balances and goals right.** A foreign-currency amount moves the account by its converted value, a category change updates both categories' goals, and notes you clear stay cleared.
- **Copy last month keeps the budgets you already set.** It fills only the categories without a budget and tells you how many already had one.
- **Budgets and bills count the right month.** Set Budget changes the month's budget instead of adding another, Allocate uses the month on screen, budget alerts compare a month with its own budgets, and the Bills dialog saves its category. Weekly and biweekly bills fall due on their own schedule.
- **Analytics and reports count every day.** Each day of a month falls in one of its weeks, a PDF report includes every transaction in its range, and net worth uses each account's latest balance for the day. In local-first mode, the heatmap's day view lists that day's transactions.
- **Worth a look on Progress raises each over-budget category once.** It compared this month's spending with every month's budget for the category, so one category could show a card per month. It now uses this month's budget, shows three cards with Show N more for the rest, and gives amounts in your currency.
- **Badges and advice count an entry in another currency at its converted amount.** 50,000 yen of shopping no longer outweighs a salary, and badges you already have stay yours.
- **Failures say what happened.** An unexpected server error reads "Something went wrong on our side. Try again in a moment.", deleting something another tab already deleted says so, and renaming a tag or profile to a name in use tells you it is taken.
- **Backups keep each profile's connected sources and settings.** A restore puts each retirement plan back under its own profile, and any profile but your last can be deleted.
- **Local-first mode: bills keep their account, and uploaded files import.** Paying a bill moves its account's balance, and a statement file uploaded on Import is read and imported.
- **Transactions, quick add and Tags list all your accounts again.** An account an AI assistant made through the MCP server, with a type the app doesn't have, hid every account there; it now shows as a plain account.

## [5.16.1] — 2026-09-27

### Fixed

- **Amounts show in your base currency everywhere.** The spending heatmap, the recurring list, the rent-or-buy calculator and the subscription catalog showed euros or dollars whatever your base currency was.
- **Local-first mode: marking a bill paid records the payment.** It now adds the expense to your transactions and takes it off the bill's account, as cloud mode does, and a double tap pays once.
- **The profile selection stays where you put it.** A household changed in Settings now shows in the sidebar and survives closing the profile menu, the first profile made in the setup wizard is selected, and a dropped connection no longer empties the profile list.
- **Tag pickers on Transactions offer only your profile's tags.** In local-first household view the filter and the bulk-tag window listed other profiles' tags, which could not be applied; typing an existing tag's name in the bulk-tag window now picks that tag.
- **Local-first household view: every profile's transactions show their category, receipt and tags.** Rows from the other selected profiles showed a dash for the category, and no receipt or tags.
- **Local-first mode: an update no longer stalls silently behind another open tab.** A newer version waiting on an older tab asks you to close it, and a tab that is in the way lets go and offers a reload.

## [5.16.0] — 2026-09-27

### Added

- **The app catches up when you come back.** After a minute or more away, or when your connection returns, the page you are on reloads its data, so a change made on another device or by a scheduled import shows up without a reload.

### Fixed

- **Pages keep up with your changes.** A category, account, budget, goal, bill or transaction you add or edit now shows everywhere it is used, without a reload.
- **Tags added in the transaction form are saved on the transaction.** Creating one there used to filter the list behind the form instead, and the tag was never attached.
- **Dropdowns keep what you picked when their list refreshes.** A category could flip to Uncategorized on screen while the form still saved the old one.
- **New entries always go to the profile you are looking at.** Unticking your own profile in the household list could file new entries where no page showed them. The list now locks the active profile and says why, and creating a profile switches to it.
- **Import rules stay with their profile.** After a profile switch, the rules editor on the Import page could show, and save over, another profile's rules.
- **Badges are earned per profile, and right away.** Viewing several profiles together no longer hands one profile's badges to another, and a badge unlocks on the action that earns it.
- **Goals can be undated.** A goal without a target date showed as due today, and editing it gave it one; the date is now optional.
- **Local-first mode: badges work, and retirement goals stay off the Savings Goals page.** Budgets, bills, loans and goals stored in the browser were missing details the app checks, which stopped badges from ever being awarded.

## [5.15.1] — 2026-09-09

### Added

- **The app now publishes an `llms.txt`.** Token Circles is a single-page app, so anything fetching the site without running JavaScript — an assistant answering a question about it, for instance — saw an empty shell. The file describes what the app does and, deliberately, what it does not: no live bank connection (statements are imported), no financial advice, and no receipt OCR yet.

### Removed

- **The old self-hosting and Docker guides are gone.** They described building images from a server that was removed back in 5.9.3, so following them could not work. Self-hosting is the Cloudflare Worker path in the README. If you still run an image built from the old server, both guides remain readable at tag `v5.9.3`.

## [5.15.0] — 2026-09-09

### Added

- **Pricing links from the website land on the plan you picked.** Choosing a tier on tokencircles.com now opens the app on that plan's card in Billing, signing you in first if you are not already.

### Fixed

- **The plan cards have their artwork on the light theme too.** They were plain there; only the dark theme showed the ring backgrounds.

## [5.14.0] — 2026-09-08

### Added

- **A Progress page.** Your tracked months, your badges and advice drawn from your own numbers, all in one place, with a year in review. Budgets running hot, goals that will miss their date, months that ran in the red: each one says what it is built from and takes you to the page that shows it. The dashboard now carries the badges you have earned.

- **Badges.** Tracking your money now earns badges: a month tracked, a quarter, a year, saving streaks, budgets held, and more. Thirty-four in four bands, from your first entry to a twenty-year ladder, with a badge for coming back after a break, for a month where everything is named and every budget held, for a year entirely in the black, and for paying off a loan. The Progress page opens with a timeline of what you have earned and when, then the full gallery. Per profile, worked out on your device, never taken away, and each one shareable as a card. Your history counts from day one.

- **The paid plans now differ from each other.** API and MCP access is included from Basic (2 tokens, 10 on Advanced, unlimited on Ultimate), Advanced adds imports that run on a schedule and 25 MB receipt uploads, and Ultimate adds priority support with a reply in 1-3 working days. Each card lists only what its tier adds to the one below.

- **The badges row is now a dashboard widget you can switch off**, in Views alongside the others. Both badge strips scroll sideways with the mouse wheel.

- **Save & Close is in the Views dialog's header too**, so you no longer have to scroll to the bottom of the widget list to get out of it.

### Fixed

- **Guided tours no longer claim a step is missing while the page is still loading.** Moving to another page mid-tour could flash "this step's feature isn't visible" over a highlight that appeared a moment later.

- **The bottom of the transactions list is no longer ragged.** The table, the page summary under it and the one above now share the same rounded corners and edge, and the last row's rule no longer cuts across the table's bottom corners.

- **Tags and category colours show up again.** A tag on a transaction row lost its colour entirely — white text on the row behind it, and on the light theme that meant white on white — and the coloured dots beside categories and tags in the filters, and beside a budget alert on the dashboard, were not drawn at all. Each was being handed a colour the browser could not read.

- **Sharing a badge works.** Every Share ended in an error instead of producing the card.

- **Some corners of the app were missing their styling.** Analytics showed "No data available" as a stray line of text in the corner of an otherwise finished panel; the "Add Category" link and colour picker in Goals looked like raw browser controls next to the identical ones on Bills; the paste box on the Import screen did too. All three now match the rest of the app.

- **Privacy Policy and Terms are now one tap away.** Both are linked from the sign-in screen and from Settings → About; before, the app never pointed at either.

## [5.13.1] — 2026-09-01

### Changed

- **The contact-support form is now protected the same way sign-in is**, so it cannot be used to send mail on your behalf. You will not notice it unless it asks you to confirm you are human.

- **The sign-in screen has been reorganised.** Every field now has a label above it, "Forgot password?" sits beside the password label, and the captcha stays out of the way unless it actually needs you to click something. Creating an account and continuing without one are together on a single line under the other ways to sign in.

- **The Subscriptions view has been redesigned.** Category pills above the list filter it in one tap ("All" by default, Paused behind its own pill), and each subscription is a compact card: brand icon, price, next due date, a mark-paid button and a "…" menu holding Pause, Edit and Delete.

### Fixed

- **The app no longer shows "App Crashed" when it cannot reach the server.** Opening the sign-in screen while offline — or anywhere the API is unreachable — crashed the whole app instead of showing the login form you could still use.
- **A failed Auto sync now says so.** When a saved Google Sheet import was rejected by the server, the button just stopped spinning with no message — it now shows the error.
- **"Sign in with a passkey" now tells you when no passkey could be used.** Pressing it with only another site's passkey saved did nothing at all, with no explanation.
- **Marking a subscription paid records the payment in your own currency.** The transaction was stamped as US dollars regardless of your settings, so it showed up with a "converted from USD" estimate on it.
- **A subscription you have paid this period no longer offers "Mark Paid" again** — pressing it a second time could only ever fail.
- **Marking a bill paid now sticks, wherever you are.** In local-only mode the bill could pop straight back to unpaid — reliably on the first of the month in the Americas, and just after midnight in Europe. Bills also land on the right day of the month calendar now.

## [5.13.0] — 2026-08-31

### Added

- **Sign in with your device instead of a password.** Add a passkey under Settings → About and your fingerprint, face or screen lock signs you in — nothing to type, nothing to phish, and it counts as two-factor on its own, so there is no code to enter afterwards. Your browser can also offer it straight from the email field.
- **Two-factor authentication with an authenticator app.** Turn it on under Settings → About: scan the QR code with Google Authenticator, Aegis or any other app, and sign-in asks for a six-digit code from then on. You get ten recovery codes to download and keep somewhere safe, for the day the phone is not to hand.
- **Sign in with a code sent to your email**, if you would rather not type a password. Enter the address, we mail a six-digit code, and it signs you in — on the same browser that asked for it, and still behind your second factor if you have one.
- **You can now connect Claude, or any other MCP client, to your account.** Create a personal access token under Settings → API access, choose what it is allowed to do, and revoke it whenever you like.
- **Bank statements can be imported over the API**, in the same formats the Bank Imports tab already understands. Re-importing a statement you have already imported adds nothing.

## [5.12.2] — 2026-08-29

### Fixed

- **The top of the screen is usable again in the iPhone home-screen app.** The status bar sat on top of the page rather than above it, so the clock and battery washed out over the app — worst on the light theme — and the controls beneath them were hard to reach.

## [5.12.1] — 2026-08-27

### Changed

- **A maintenance release: nothing in the app behaves differently.** The work went into the automated checks that run before each release.

## [5.12.0] — 2026-08-26

### Added

- **You can now switch from monthly to annual billing without cancelling first.** Pick Annual on your current plan and the change is applied to the subscription you already have, with the difference added to your next invoice. To move from annual back to monthly, get in touch.
- **Your plan now says whether you are billed monthly or annually.**

### Fixed

- **A new subscription now shows its renewal date straight away.** A first-time subscriber's plan could sit without one for a month.
- **Granted plans no longer show a "Manage or cancel your subscription" link.** There is no subscription behind a granted plan, so the link could only fail.
- **Switching between monthly and annual billing now confirms when it has actually gone through**, instead of saying so straight away.

## [5.11.0] — 2026-08-25

### Added

- **A new version now announces itself with a Reload button.** Update notices appear in the top right and stay long enough to act on, instead of a four-second message at the bottom with nothing to press.
- **Android shows how to install the app** on browsers that never offer an install prompt of their own.

### Fixed

- **Changing your plan no longer leaves you paying for the old one too.** Every tier switch started a _new_ subscription instead of moving the one you already had, so switching a couple of times could leave three running at once, all charging your card — and cancelling any one of them dropped your account to Free while the others kept billing. A switch now changes the subscription you have, and does it without leaving the page.
- **Cancelling and then choosing another plan keeps you subscribed.** The cancellation used to survive the change, so you were billed for one more period on the plan you had just picked and then dropped to Free anyway.
- **Your plan shows up as soon as it changes.** The billing card sat on Free until you reloaded the page, and the plan grid could go on offering to sell you the tier you were already paying for.
- **Checkout works again for returning subscribers.** Anyone who had subscribed before — cancelled and come back, or changed tier — got an error instead of a payment page. A plan that was granted to you now says so, rather than offering billing controls that could not work.
- **Deleting transactions holds the dialog until the rows are actually gone**, shows progress while it works, and says so if it fails instead of closing on an unchanged list. Deletes are faster as well.
- **A row you delete no longer stays in your selection.** The bulk bar kept counting a row that was already gone, and the next bulk action — delete, categorize, tag, reconcile — quietly skipped it. Switching profile with rows selected left the same stale count behind. Rows hidden by a filter are still selected, as before.
- **A first import no longer warns about accounts it is about to create.** The preview judged every transfer against accounts that did not exist yet, flagging hundreds of rows that would have imported fine.
- **"App Crashed" now reloads into the new version** instead of back into the build that crashed.
- **A guided tour no longer takes keys the page is using.** Pressing Enter on the tour's own Next button skipped two steps, an arrow key typed into a field moved the tour instead of the caret, and walking a tour quietly shifted the period you were looking at. Escape still leaves a tour from anywhere.

## [5.10.1] — 2026-08-25

### Fixed

- **A first import no longer rejects every transfer.** Accounts named in the Means of Payment column are now offered for creation like any other, and a transfer that still cannot resolve says which side failed and quotes the name that did not match.

## [5.10.0] — 2026-08-24

### Added

- **Install Token Circles as an app.** It gets its own window and a home-screen icon, with an icon drawn to fill the shape your phone uses. On iPhone and iPad, where no browser offers this, the app explains the Share menu instead.
- **Updates arrive in one clean step, and the installed app opens offline.** The old service worker took over an open page the moment a deploy landed, which is what caused the multi-reload transitions and the occasional blank screen.
- **See where you are signed in, and sign out of one device.** Settings lists every signed-in device — what it is, roughly where from, when it was last active — with the one you are reading on marked. "Sign out on all devices" remains as the separate, deliberate thing it is for.
- **Signing up with a password now confirms your email**, and starting a subscription needs a confirmed address, since receipts, renewal notices and password resets all go there. Nothing is blocked in the meantime, and accounts created with Google are already confirmed.
- **We tell you when a payment fails.** A declined card used to be silent until the plan quietly dropped to Free. The first failed renewal now mails you while the plan is still active, says when the next attempt is, and links to where the card can be replaced.
- **Pick a category icon from a gallery** instead of having to guess what to type.
- **The month control can follow you as you scroll.** Turn on Settings → Appearance → "Keep the period bar in view" and it stays put on Budgets, the Dashboard and Transactions. Off unless you ask for it.
- **The old self-hosted Express server has been removed.** Self-hosting means running your own copy of the Worker on Cloudflare's free tier, and the repository now says so. Nothing changes for anyone using the app. An old Docker image keeps working, but will not get fixes.

### Fixed

- **A backup now always covers the whole account.** Restoring one replaces every profile, so a backup taken while viewing two of your three profiles quietly deleted the third. You can also always restore your own backup, even when it holds more profiles than your current plan allows.
- **One unreadable receipt image no longer costs you the entire backup.** The export saves everything else and tells you how many were skipped.
- **Using the app on two devices at once no longer double-counts.** Paying a bill, populating a recurring transaction, or editing a transaction from both could each apply twice — the last of those leaving an account balance permanently wrong. Saving something another device already changed now says so instead of appearing to do nothing.
- **A blocked captcha no longer looks like a broken sign-in page.** When the verification step cannot load — an ad blocker, a filtered network — the page now says so, names the domain to allow, and offers a Retry that genuinely tries again.
- **Sign-in no longer fails on a stale cookie** left over from using both the live and the preview site in one browser, where clearing site data used to be the only way out.
- **"Too many attempts" no longer counts your successful sign-ins.** Only failures count, a success clears the tally, and the message says how long the wait actually is.
- **A password reset link works exactly once**, and spending it retires any other pending links for the account.
- **Picking a colour no longer closes the category form** before you have finished with the name or the icon.
- **The Allocate Budget form is readable in dark mode.**
- **The plan cards say which way they go.** Every paid plan's button used to say "Upgrade" whatever plan you were on. Cards below yours now say "Downgrade", the plan you are on is marked as yours, and cancelling sits under the line naming your plan rather than only on a card.

## [5.9.3] — 2026-08-23

### Fixed

- **The self-hosted demo reset now actually resets.** "Reseed demo data" stacked a fresh copy of the example holdings and recurring transactions on top of the last run's, and only cleared the profile you happened to be looking at; "Delete all my data" left holdings, recurring transactions, tags, receipts, housing details and import rules behind. Browser-only and cloud storage were already correct.

## [5.9.2] — 2026-08-23

### Added

- **The retirement planner is editable.** It never was: the projection came from server defaults — age 30, retire at 65, 500 a month, 7% — and no control on the page could reach any of it. Every assumption is now a field, and the chart redraws as you type.
- **Simple and Advanced.** Simple asks for a contribution, a return, and what you want to retire on. Advanced projects your income and spending separately, so you can plan a pay rise, a career break or a few years of higher spending, and work the return out from how your money is actually allocated.
- **More than one retirement.** Add a lifestyle for each place or way you might retire; each gets its own target and its own date. Retiring somewhere cheaper is a different date, not a different plan.
- **Your figures, filled in.** Net worth comes from your accounts, income and spending from your transactions, each labelled with where it came from so you can see what was a guess.
- **Inflation is a switch, not a footnote.** On, the chart reads in today's money and the target line is flat — the point of reading it that way is that the number you are chasing stops moving. Off, everything is in future money. Your rate is kept either way.
- **Zoom and pan the chart**, which puts sixty years across half a screen otherwise, and see a marker at the month each lifestyle becomes affordable.
- **The withdrawal rate is a slider that says what it costs.** Raising it looks like more money to live on, when all that moves is the size of pot you are calling enough — so a note under the cards says how long that pot actually lasts, and moves as you drag.

### Fixed

- **The projection was compounding wrong, in your favour, by a lot.** Over thirty years at 7% on 100,000 it reported about 303,000 where the answer is 761,000. Every projection in the app now agrees, and agrees with the arithmetic.
- **The retirement fields can be typed in.** They threw away your keystroke after a single digit, refused to save a figure the app itself had worked out, and quietly unset a value that happened to match a default.
- **In browser-only mode every profile shared one retirement plan.** Each profile keeps its own now.
- **Switching profile refreshes the retirement page**, instead of leaving the previous profile's figures on screen until you reloaded.
- **Sign-in says when the server, not your password, is the problem.** A misconfigured captcha secret used to reject every sign-in as though the credentials were wrong.

## [5.9.1] — 2026-08-22

### Fixed

- **Categories has a place in the sidebar again.** The page was reachable only by accident — the "What's New" tour navigated to it, but it had no sidebar entry, so you landed there with no way in and no way back. It now sits between Transactions and Accounts.
- **The category icon field takes a word, not two characters.** Its own examples — "food", "car", "rent" — were too long to type. It now takes a word and shows the icon that word resolves to.

## [5.9.0] — 2026-08-21

### Added

- **Tags with rules.** A new **Tags** page (sidebar → Analytics) organizes transactions across categories instead of making you invent new ones. Give a tag like "Company" or "Trip to Rome" a rule — a saved filter over description, counterparty, notes, payment method, amount, date, type, categories and accounts — see what it would match before anything is written, then apply it to everything you already have and keep auto-tagging what arrives later.
- **Each tag gets its own view**: income, expenses and transfers for the period, a monthly chart, and which categories the tagged spending falls into — so a "Company" tag reads like a mini profit-and-loss across whatever it spans. Tags on the Transactions page link straight to their filtered list, and you can tag a whole selection of transactions at once.

### Fixed

- **Imports no longer drop rows they can read.** A row with no description was rejected in browser-only mode, so the same sheet imported cleanly in the cloud while silently losing hundreds of rows locally. A row with no date now imports dated today and says so, amounts with more than two decimals are rounded to cents rather than rejected, and a single separator reads as a decimal point (`1,12` is one euro twelve).
- **A spreadsheet cell containing a line break no longer corrupts the import.** The row used to vanish and be replaced by shifted junk rows, with nothing reported.
- **Import rejections name the row** by its date and description, instead of a bare row number to count to in a multi-thousand-line sheet.
- **The daily sync of a saved Google Sheet says what it did** — how many rows it skipped, and how many it imported with a warning. Nobody is watching a sync at 8am.
- **Danger Zone resets now remove everything they say they do**, leaving no account history, loan details, import logs, category links or receipt files behind. Reset Categories restores the same defaults in browser-only and cloud modes.
- **A custom subscription price no longer submits a different amount than the one you typed.**
- **Dark mode follows your operating system** when you have not picked a theme yourself.
- **Unknown addresses show a "page not found" screen** rather than leaving you on whatever page you were viewing.
- **Bill Autopay settings persist** when a bill is created or edited.
- **New accounts use your configured local currency**, including accounts created during an import.

## [5.8.0] — 2026-07-21

### Added

- Undo an import. Each entry under "Recent Imports" now has a Delete button that removes just that import's transactions and recomputes your balances — for cleaning up a mis-mapped or duplicated import without touching anything else.
- The import preview now shows "New accounts to create" next to new categories, so you can see which values become accounts (a transfer's destination) rather than matching an account you already have.

### Fixed

- Imports no longer drop genuine same-day repeats. When your bank records identical transactions on the same day (several small fees, or repeated top-ups of the same amount), they're all kept — flagged as "potential duplicates" you can review, each showing the row it matches — instead of being silently merged into one.
- Transfers between your own accounts reliably link both sides again. A transfer whose destination is an account you have (or one the import creates) no longer loses its second leg and drains the source account — including when the source sheet has stray spaces around a name.
- The transactions list shows a transfer's destination account (e.g. "Erste Current → Revolut") instead of a dash, for transfers between two of your own accounts.

## [5.7.1] — 2026-07-17

### Fixed

- In "Browse catalog" for subscriptions, a price you type now applies when you confirm it with the checkmark (or Enter), instead of snapping back to the default.
- The "Create" button on an empty page — Savings Goals, Housing, and the rest — is centered again instead of stuck to the left.
- Quick Add (⌘K and the + button) now shows the current profile's categories right after you switch profiles, no reload needed.
- The + quick-add now has an "Add transaction" title, and on desktop you can type the amount on your keyboard and press Enter to move on, instead of clicking the on-screen keypad.

## [5.7.0] — 2026-07-17

### Added

- More banks in the importer. Alongside Revolut, Erste and PBZ, Token Circles now reads statements from N26, Wise, ING (Netherlands), Sparkasse and DKB — plus any CSV exported in the YNAB format, which covers a long tail of other banks. It detects the bank for you and prepares the transactions for review, all in your browser.
- A "local-only" choice at the start of setup: run entirely in this browser with no account, and switch back to a synced account any time in Settings.

### Changed

- Signing up drops you straight into the app. After you create an account you're signed in automatically and land in setup — no separate "now sign in" step.
- Bringing in your history during setup is smoother. The main button now carries the real action at each stage ("Continue to preview", then "Import selected") instead of being tucked below a long form, and dropping files shows a clear "drop here" highlight and a spinner while they're read.
- Removing things — subscriptions, accounts, goals, and everywhere else — now asks with a clear pop-up dialog instead of squeezing a yes/no into the row, so the confirmation always fits and reads well.
- Smaller polish: the autopay switch in the bill/expense form matches the app's other switches, the bills calendar's day pop-up is no longer see-through, and supported banks show as tidy pills in the importer.

### Fixed

- Updating to a new release is calm now. An open tab used to sometimes reload several times in a row around a release (occasionally landing on the "Update needed" screen), and the version shown in Settings and on the sign-in screen could lag behind what was actually running. A tab now picks up a release with a single reload at your next navigation, the displayed version always tells the truth, and two releases in quick succession are handled just as smoothly.
- Opening the app offline works better: the installed app now keeps a usable copy of itself for days instead of minutes.

## [5.6.1] — 2026-07-17

### Fixed

- The subscription scan works on hosted accounts again. Scanning your transactions (from Bills, the importer, or the setup wizard) always came back with "no subscriptions found" when signed in to tokencircles.com, even with plenty of recurring charges — it now detects them as intended.

## [5.6.0] — 2026-07-16

### Added

- Guided onboarding. New accounts are welcomed into a short, skippable setup wizard in the app's orbital style: name your space, create your first account, bring your history (bank statements, CSV, or Google Sheets), and adopt the subscriptions we spot for you — then land on your dashboard. Re-run it any time from Settings → About.
- Subscription detection. When you import transactions, Token Circles now recognizes recurring charges from Netflix, Spotify, Claude and 40+ other services — with the price and billing period worked out for you — and offers to track them as subscriptions. Also available from Bills → Subscriptions → "Scan transactions".
- In-place account creation during a bank import: assign each statement to a new account without leaving the importer, so a multi-bank import sets everything up in one pass.
- Branded emails. Your welcome, password-reset, and (on paid plans) budget-alert, spending-report, and upcoming-bills emails now arrive in a polished Token Circles design with a subtle animated orbit, in your own currency, with one-click unsubscribe. Signing up with Google now gets a welcome email too.
- An orbital loading animation replaces the plain "Loading…" screen.

### Changed

- The import preview is cleaner: your stats and the Import buttons sit together up top, with a compact "fill budgets from spending" option below.
- Re-importing a file you've already imported now says so plainly ("everything here was already imported") instead of a confusing "Imported 0" — duplicates are always detected and skipped, so you can safely re-import.
- The sign-in form now flags an invalid email address as you type and explains when the verification step is still loading.

### Fixed

- The Category Allocation and Portfolio orbit charts render correctly again for every number of categories (they could look like a broken ring before).
- Dragging in a larger bank statement no longer occasionally does nothing on the first try.
- Sharper app icon, and no more brief flash of the wrong theme while the app loads.

## [5.5.0] — 2026-07-15

### Added

- Shareable demo links: open a sample profile straight from a link (`?demo=high`, `?demo=mid`, or `?demo=low`) to explore the app with example data.

### Changed

- The app's fonts are now served by Token Circles itself instead of loading from Google — pages render a little faster, work offline, and make no third-party requests.

### Fixed

- No more blank screen after an update. When a new version ships, the app now updates itself cleanly instead of occasionally getting stuck on a white page: it recovers from an out-of-date cache, quietly reloads onto the new version, and — if something still can't load — shows a clear "Reload / Reset app cache" screen instead of nothing. You no longer need to hard-refresh or clear your browser data.

## [5.4.0] — 2026-07-15

### Changed

- Redesigned Settings: a single-column layout with a compact icon sidebar and clearer grouping — General, Exports, Billing, and a new About tab (version, changelog, shortcuts, support, and logs).
- Refreshed buttons across the app to match the Token Circles look, with softer delete buttons that are easier on the eyes.

## [5.3.7] — 2026-07

### Added

- Keyboard shortcuts: press `?` for a guide, or `Ctrl`/`Cmd`+`K` to open the command bar.
- Bank import: pick a worldwide (English) category mapping alongside the Croatian one.

### Changed

- Tidier dashboard — a compact "Views" button, a two-row header, and a one-row period selector (Today, Week, Month, Quarter, Year, and 7/30/90-day ranges).
- Upcoming Bills and the Bills calendar show each bill's real brand or category icon; the Analytics spending heatmap is larger and clearer.
- Premium features (receipts, email alerts) are clearly marked on the free plan instead of failing silently.

### Fixed

- Mobile polish across charts, the bank-import table, and dialogs — no more sideways scrolling on phones.
- Budgets: changing a category's amount works again, and stays editable afterwards.
- Re-running a bank import no longer creates duplicate transactions.
- Sign-in autofill works again on Android and in password managers.
- The Apple subscription icon is visible in dark mode again.

## [5.2.0] — 2026-07-01

### Changed

- Money shows in your selected currency across PDF reports and the dashboard, including currencies with no decimals such as JPY.

### Fixed

- Account balances update reliably and can no longer be left half-applied.

### Security

- Custom reports are now private to your account; sign-in, imports, and cross-origin requests were hardened.

## [5.1.0] — 2026-06-27

### Added

- Delete your account and all of its data from Settings.
- Optional bot protection (Turnstile) on the sign-in and password forms.

### Fixed

- The billing page shows your real plan instead of always reading "Free".
- Spending-report emails are sent once per period, never duplicated.

## [5.0.0] — 2026-06-27

### Added

- Accounts and cloud sync — sign in with Google or email to sync across devices, or keep using the app with no account.
- Plans and billing — Free, Basic, Advanced, and Ultimate tiers.
- Email reminders — budget alerts and a periodic spending report.
- Contact support from within the app.

## [4.0.0] — 2026-05-11

### Added

- Portfolio tracker with live prices and an allocation chart.
- Counterparties — see who owes whom from your transactions.
- Automatic account-balance updates, transfers between accounts, and bulk editing.

## [3.0.0] — 2026-04-01

### Added

- Works offline in your browser, with multiple profiles and demo data.
- Zero-based budgeting, a spending heatmap, an income/expense flow diagram, and PDF reports.
- Receipts, tags, recurring transactions, the Quick Add box, dark and light themes, and an installable app.

## [2.0.0] — 2026-03-15

### Added

- Planning tools — savings goals and loan, housing, retirement, compound-interest, emergency-fund, and rent-vs-buy calculators.
- Bank statement import (CSV and Excel) with column mapping.

## [1.0.0] — 2026-03-01

### Added

- First release — transactions, categories, accounts, a dashboard, budgeting, analytics, and data export.
