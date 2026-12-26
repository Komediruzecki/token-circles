# MCP server and account API

Token Circles exposes a remote MCP server so an AI agent can read your account, analyse it, and
push documents in. It is authenticated with a personal access token, and it reaches only the
account that minted the token.

## Mint a token

**Settings, Data, API access.** Name the token, tick the scopes it needs, optionally pin the profile
it acts on, and press Create. The panel then shows the secret, and the URL to point an MCP client
at, exactly once.

The secret cannot be recovered afterwards — the worker keeps only a SHA-256 hash. Store it in a
password manager before dismissing the dialog; if you lose it, revoke the token and create
another.

The same three endpoints are available directly (cookie-authenticated), e.g. from the browser
console on the app origin:

```js
await fetch('/api/account/api-tokens', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: 'my agent', scopes: ['read', 'write', 'import'] }),
}).then((r) => r.json());
```

Creating one needs a session that signed in, or answered "Is it you?", within the last ten
minutes. Without that it answers `403` with `code: "REAUTH_REQUIRED"`: sign in again, or use the panel,
which asks.

`GET /api/account/api-tokens` lists them, with `scopes` as an array and the secret never
included. An optional `expiresAt` on create must be a valid date in the future.

Scopes: `read` (all reads and snapshot download), `write` (create transactions and accounts,
categorize, tag rules, budgets), `import` (upload statements, list and undo import batches).
Grant the narrowest set that does the job.

Minting is cookie-authenticated only, so a leaked token cannot mint itself more tokens.
Revoke with `DELETE /api/account/api-tokens/<id>`.

## Connect a client

```bash
claude mcp add --transport http token-circles https://api.tokencircles.com/mcp \
  --header "Authorization: Bearer tc_pat_..."
```

## Tools

Call `whoami` first: it returns your profiles, their ids, and the scopes your token carries.
Every tool takes an optional `profileId`, defaulting to the token's profile. Once that profile is
deleted, a call has to name one: the refusal lists the profiles there are, and `whoami` answers
`activeProfileId: null`. A token made with no default acts on the first profile. After a restore a
token follows its profile by name, as every profile gets a new id.

| Tool                            | Scope  | What it does                                                                     |
| ------------------------------- | ------ | -------------------------------------------------------------------------------- |
| `whoami`                        | read   | Account, plan, profiles, token scopes                                            |
| `get_overview`                  | read   | Balances, net worth, month totals, upcoming bills                                |
| `list_transactions`             | read   | Filtered, cursor-paginated transactions                                          |
| `summarize_spending`            | read   | Server-side totals by category, merchant, month or account                       |
| `list_reference_data`           | read   | Accounts, categories, tags, counterparties                                       |
| `get_budgets_and_goals`         | read   | Budgets with spend, savings goals, loans                                         |
| `export_snapshot`               | read   | Signed URL for a full JSON download                                              |
| `prepare_import`                | import | Signed upload URL plus a curl command                                            |
| `list_imports`                  | import | Recent import batches                                                            |
| `undo_import`                   | import | Delete one import batch                                                          |
| `list_deleted_sources`          | import | Imported rows deleted in the app, which the next import leaves out               |
| `restore_deleted_sources`       | import | Let deleted rows come back with the next import                                  |
| `list_transfer_reviews`         | read   | Pairs of rows an import may have recorded twice, waiting for a decision          |
| `decide_transfer_review`        | write  | Link, keep apart or dismiss one pair, or a section as suggested (dry run first)  |
| `unlink_transfer`               | write  | Split a linked transfer back into two rows (dry run first)                       |
| `list_anchors`                  | read   | An account's balance checks, each with its computed balance, drift and period    |
| `add_anchors`                   | write  | Save one or many booked balances as balance checks (dry run first)               |
| `accept_anchor`                 | write  | Accept the drift of one balance check                                            |
| `list_balance_checks`           | read   | Balance checks whose drift is past their account's tolerance                     |
| `list_rows_waiting_at_checks`   | read   | Rows an import left out because they would change a balance check                |
| `import_rows_waiting_at_checks` | import | Import waiting rows anyway, after the check's question (dry run first)           |
| `skip_rows_waiting_at_checks`   | import | Keep waiting rows out of this and later imports (dry run first)                  |
| `get_bank_import_rules`         | read   | Read account-synced bank-import category and transfer rules, and the sheet parts |
| `upsert_bank_import_rules`      | write  | Merge or replace bank-import rules and sheet parts (with dry-run preview)        |
| `test_bank_import_rules`        | read   | Dry-run rules against samples or recent uncategorized rows                       |
| `create_transactions`           | write  | Bulk add to existing accounts, duplicates skipped                                |
| `create_account`                | write  | Add an account, in the profile's currency                                        |
| `categorize_transactions`       | write  | Set category and tags by id                                                      |
| `upsert_tag_rule`               | write  | Persist a categorization rule                                                    |
| `upsert_budget`                 | write  | Create or adjust a budget                                                        |

### Dates are on your calendar

The defaults that depend on the date are worked out on your calendar: the month `get_overview`
and `get_budgets_and_goals` report when you pass no `month`, and which bills `get_overview`
counts as still to come. Most MCP clients send no time zone, so the server uses the one your app
last sent when you opened it. A client that can set request headers can send `X-Time-Zone` with
an IANA name, such as `Europe/Zagreb`, and is answered on that calendar instead. If your app has
never sent a zone, the calendar is UTC's: between local midnight and UTC midnight that is the
day or month before (east of UTC) or after (west of UTC) the one you are living in. Pass `month`
to ask for a particular one.

Rows keep the dates you give them: `create_transactions` takes a date on every row. An upload to
the import URL dates a row that has none, and opens an account it creates, on the same calendar.
A date cell that is an instant with an offset, such as `2026-12-19T23:30:00Z`, is dated the day
it falls on there.

## Importing a statement

Files are uploaded over plain HTTP, never through a tool argument: a base64'd spreadsheet inside
a tool call would be emitted token by token by the model, which is slow, costly and truncates.

1. `prepare_import` with `mode: "preview"` returns an upload URL and a curl command.
2. Upload: `curl -fsS -X POST "<uploadUrl>" -F "file=@statement.csv"`. The response reports the
   detected column mapping, the date and amount parse rates, and a duplicate estimate. Nothing
   is written.
3. Repeat with `mode: "commit"` to import.

### Which category a row gets

A category the file gives is kept. A row without one, and every row of a bank statement, is filed
by the same rules as in the app, and only when they are sure:

- earlier rows of the profile with the same text, or the same first three words, agree;
- or a keyword from the bank-import rules matches: one the person added, or a built-in one that
  three or more earlier rows bear out.

Every other row comes in without a category, and `withoutCategory` counts them. A preview also
answers `filing`: for each such row, what files it, or up to three categories that could, each
with its reason. `Other`, `Misc` and the like in a file stay as they are and get offers too.
`create_transactions` files a row without `categoryName` the same way.

### How the file is read

The server tries the bank adapters first and only falls back to generic CSV if none of them
handles the file. This is the same set the app's **Bank Imports** tab uses — Revolut, Erste, PBZ,
N26, Wise, ING, Sparkasse, DKB and YNAB — so a statement you can drag into the app is a statement
the API accepts.

That order matters because the generic path guesses a column mapping from the first row, which
assumes a file that is already app-shaped: header on line 1, one signed amount column, UTF-8,
comma-separated. Bank exports usually aren't. An Erste statement is Windows-1250, semicolon-
delimited, carries a bank preamble above its header row, and splits debit and credit across
`Isplate`/`Uplate` rather than signing a single column. Its adapter knows all of that; generic
header-guessing cannot.

The response says which parser ran:

| Field           | Meaning                                                                |
| --------------- | ---------------------------------------------------------------------- |
| `parsedBy`      | `bank:<id>` when an adapter handled it, `generic-csv` for the fallback |
| `bank`          | `{ id, label, confidence }`, or `null` on the generic path             |
| `targetAccount` | The account the rows were booked against                               |

Two query parameters tune it:

- **`account=<name>`** — the app account this statement belongs to. Without it the adapter falls
  back to its own label (`Erste`), and the response carries a warning saying so. Pass it on any
  routine you leave unattended.
- **`bank=<id>`** — force an adapter instead of detecting one, for a file whose name and contents
  give nothing away. An unknown id is rejected rather than silently falling through.

The account named by `account=` is created if it does not exist yet, so the rows always belong to
something. An account an upload creates starts the day before its first row in the file. On the
generic CSV path, where the means-of-payment values are whatever the file says
rather than a name you chose, creating accounts from them stays opt-in behind
`autoCreateAccounts=true`; without it those rows import unattached, and the response lists them
under `newAccounts`.

Columns are auto-detected on the generic path. The server refuses the file if fewer than 95
percent of rows have a readable date and amount — a mis-detected date column would otherwise
import as a pile of transactions dated today.

New categories are not created unless you pass `autoCreateCategories: true`. Rows import
uncategorized instead, which is the safer default when nobody is watching.

The response's `issues` lists what the import did that the file did not spell out, one entry per
kind, each with a `message`, the `rows` it is about (indices into the file's rows) and the
`names` involved:

- read differently from the Type column (`group: "read_differently"`): an expense into one of your
  accounts imports as a transfer, a transfer to a category as an expense in it, a refund with its
  columns swapped as income into its account. An income whose Category is one of your accounts
  and whose Means of Payment is another imports as a transfer from the Category's account into
  the Means of Payment's (`kind: "income_from_account"`), as an expense into an account already
  did. A row that moves money between a bank account and its own sub-account (a pocket, a vault,
  a Pro account, a crypto wallet) is never income or spending: it imports as a transfer when you
  have an account for the sub-account (`kind: "sub_account_move"`); otherwise it is the second leg
  of the move that funded it when that move is in the file or the app, and without one it files
  under Sub-account moves, a category kept out of totals, and waits in the transfers to check
  (`kind: "sub_account_held"`);
- linked moves, the same move recorded twice, once from each account (`kind: "mirrored_move"`):
  two rows with the same accounts, currency and amount, dated at most 2 days apart, each the
  other's only candidate. They become one transfer that keeps both rows' source records: the
  kept row's description, unless it is a bank's generic phrase and the other row has a memo; the
  other row's text added to the notes under its account's name when it differs; and
  `transfer_date`, the day the money reached the second account, when it differs from `date`.
  `pairs` gives each pair's rows, the row kept, the accounts, the amount and both dates.
  `mirrorsLeftOut` lists the rows that joined another row's transfer instead of coming in, and
  `linked` counts them;
- pairs the import was not sure of (`kind: "transfer_review"`): rows 3 to 5 days apart, a row
  that could pair with more than one other, a pair filed under a category that counts in totals,
  card top-ups, and pairs before `autoLinkFrom`. Both rows import as they are, `toCheck` counts
  the pairs, and `list_transfer_reviews` lists them;
- payments you added (`kind: "look_alike"`, `kind: "joined"`): a row with the same account,
  direction, currency and amount as a transaction you typed in the app, or one another kind of
  source brought, at most 5 days apart. The HTTP import's `join_pairs` names each pair and whether
  it is `sure`. Three things speak against a pair: both move money between accounts, and not the
  same accounts; the row moves money and your transaction is a payment; your remembered words,
  payees, history, file or own pick would file the row under another category than your
  transaction has. A payee word both texts have settles the last two, unless you said both
  categories. The catch-all and no category speak against nothing. By default every row comes in
  and the look-alikes are named. `create_transactions` with `joins: "sure"` joins the sure ones:
  the row becomes a source of your transaction, which keeps its date, words, category, notes,
  tags, person and bill payment, and no second row is made. `joined` counts them. The HTTP import
  (`POST /api/import/execute`) also takes `joins` as a list of `{ "row": n, "transaction_id": id }`
  from a dry run: a pair that no longer holds comes in as its own row and is named in
  `join_lost` (`kind: "join_lost"`). The upload link takes `joins=sure`. `POST
/api/transactions/{id}/separate` with `{ "source_id": id }` gives a joined line its own row
  again, filed as the import would have filed it, and the two are never joined again; a dry run
  (`dry_run: true`) says what it would write. A transaction's details list its joined lines in
  `joined_lines`;
- rows changed in a sheet (`kind: "row_edited"`): a row that reads as a line of the sheet an earlier
  import brought in, with its date (at most 5 days), amount, words or account changed, when the sheet
  no longer has that line. With `edits: "sure"` on the HTTP import, or a list of
  `{ "row": n, "source_id": id }` from a dry run's `edits`, the transaction takes the change and no
  second row is made; `edited` counts them. It stays as it is when it was changed in the app too
  (`edit_kept`), when a balance check covers the days (`edit_checked`), or when it is one side of a
  transfer two rows record (`edit_transfer`). Without `edits` the row comes in as its own;
- notes (`group: "notes"`): rows skipped as imported before under an older reading, Means of
  Payment values that name no account, and rows that file under a category set to `excluded`
  that still counts in totals (`kind: "excluded_counted"`). That finding names the `category`
  and carries an `action`: `PUT /api/categories/{id}` with `{ "exclude_from_totals": true }`
  turns the category's Exclude from totals & charts on. The import never changes a category
  itself.

`handling` in the response is how the rows were read. Next to its keyword and transfer rules, a
profile's rule set can hold four parts an import reads, set with `upsert_bank_import_rules`:

- `nameRoles`: whether a value in the Category or Means of Payment column is an `account`, an
  `income` or an `expense` category, or `excluded`, as the Map columns step asks it. The Import
  page and a saved sheet's Sync and daily sync type those names that way. A name it calls an
  account becomes one when a row moves money into or out of it, even where the profile has a
  category of that name. A row filed under an `excluded` name keeps its own type, from its Type
  column or its amount's sign, and moves balances as usual; the category stays out of totals and
  charts. A category the import creates for it gets Exclude from totals & charts on; an existing
  one with the switch off stays as it is, and the import says so (`excluded_counted`). This
  upload and `create_transactions` read only the `excluded` roles, for a category the profile has
  or one `autoCreateCategories: true` lets the upload create;
- `accountTypes`: the type an account the import creates gets (`giro`, `savings`, `ib`, `cash`,
  `credit`);
- `handling`: the settings above (`accountInCategory`, `transferWithCategory`, `swappedColumns`,
  `mirroredMoves`), and how pairs link: `mirroredMoves` is `link` (the default) or `keep-both`,
  which imports both rows of every pair and only names them (`keep-one`, the setting before
  linking, is read as `link`); `linkWindowDays` (default 2) and `reviewWindowDays` (default 5),
  0 to 14 days; `autoLinkFrom`, a day as YYYY-MM-DD before which pairs wait for review instead
  of linking on their own;
- `subAccountPhrases`: more wording that marks a row as a move between a bank account and its own
  sub-account, on top of each bank's built-in wording. A phrase matches the start of a row's
  description without case, and ends where a word ends; `<CCY>` stands for a currency code in
  capitals and `<name>` for the sub-account's name: `"To <CCY> <name>"`, `"Move to savings"`.
  Where a phrase ends after `<CCY>` or goes on with `<name>`, the code must end the description or
  be followed by a word that is not all capitals: `To <CCY>` reads "To EUR Holiday fund" and "To
  USD" as moves, and "To BOB SMITH" as a payment. A pocket whose name is all capitals ("To EUR
  SAVINGS") therefore reads as an ordinary row; a phrase that spells it out, `"To EUR SAVINGS"`,
  covers it. At most 100 phrases of up to 120 characters, each with two letters of its own
  wording at least.
  Revolut's built-in wording is `To <CCY>`, `From <CCY>`, `To pocket`, `From pocket`,
  `Pro to Personal`, `Personal to Pro`, `Transfer to Revolut Digital Assets` and
  `Transfer from Revolut Digital Assets`; the other banks have none yet. A bank's wording applies
  to rows of its statements and of accounts whose name or bank names it; the rule set's applies
  to every row with an account. `test_bank_import_rules` shows which phrase each sample matches.

Every import of the profile reads `accountTypes` and `handling`, this one and `create_transactions`
included; a value the request gives wins. A part you leave out of `upsert_bank_import_rules` keeps
its stored value, and an empty part sent with `strategy: "replace"` clears it.

**Leave `importId` unset on a repeating routine.** Every imported row keeps a source record of the
row it came from, so a re-run adds only rows the app has not seen: a row edited in the app since
stays as it is, and a row deleted in the app stays deleted. A stable `importId` names one batch: a
retry under it adds only the rows an earlier attempt did not land, and `undo_import` removes the
batch, sources included, so importing the same file again brings its rows back.

What a delete leaves behind depends on the delete. A row deleted on its own, or with a selection,
keeps a record holding only what matching reads: its date, description, amount, currency, account,
the fingerprint of its line, any external id, and where it came from. The line itself, its Type
and Category cells and its counterparty are cleared. Deleting every transaction of a profile keeps
no records, and neither do `undo_import`, clearing the profile's data or deleting the profile: the
next import brings those rows back. The transfer decisions keyed by the records go with them; a
single delete keeps the decisions already taken.

A row is recognised by every cell of the line it came from, so a file read with a different column
mapping is still matched row by row; identical lines are told apart by their place in the file.
When a file gains or moves a column, its rows are matched by date, description, currency, Means of
Payment and amount instead.

### Transfers to check

`list_transfer_reviews` lists the pairs waiting for a decision, in two sections: `pair` (two rows
that may be one move) and `card_wallet` (a card top-up the bank booked to one account while a
wallet recorded the money arriving). Each item names both rows, the transfer linking would make,
the reason in words, and whether it is `suggested`, which is what deciding a section "as
suggested" takes. A third kind, `waiting`, names one row: a sub-account row with no account for
the sub-account and no move to pair with yet. It sits under Sub-account moves, out of totals,
until an import brings the move that funded it, which links the two and closes the item. A
waiting item cannot be linked by hand; keep it apart or dismiss it. When a link with a sub-account
row comes apart (`unlink_transfer`, or undoing the import that linked it), the row goes back under
Sub-account moves and waits again, with the same kind of item.

`decide_transfer_review` decides one item by `id`, or every suggested item of a `section`:

- `link` makes the two rows one transfer. The first row is kept and takes the other row's source
  records and tags; the other row is deleted. A card top-up needs `to`, the account that got the
  money, unless it has a suggested one, and `sameRoute: true` links the other open top-ups from
  the same account to the same wallets the same way;
- `keep_apart` stores that the rows are two moves: no import proposes the pair again;
- `dismiss` closes the item without a decision. The cleanup pass that comes with the review page
  can propose the pair again if either row changes.

`unlink_transfer` splits a transfer that holds two source records back into two rows: the kept
row as it was before linking, wherever it still reads as linking left it, and the second row read
again from its source with today's rules, the rule set's sub-account phrases and the account's bank
included. The pair is then kept apart. A row that comes back as a sub-account row waits again in
the transfers to check, under Sub-account moves; the category is made, out of totals, if the
profile has none. Both tools run as a dry run unless `dryRun: false` is sent (a dry run shows such
a row's category as null until it is made). Undoing an import takes its links apart first, so the
other import's row stays whole.

Linking, unlinking, an import that links a row into a stored one, and undoing an import's links
each check that the rows they read are still there with the values they read (type, amounts,
accounts, dates and the last change). When another device edited or deleted one in between, the
call writes nothing and answers 409 with "These rows were changed on another device. Reload and
try again." `undo_import` then keeps the import, so it can run again.

To bring back rows that were deleted in the app without undoing their whole import, call
`list_deleted_sources` to see them and their ids, then `restore_deleted_sources` with `ids`, or
with `all: true`. The Import page does the same under Deleted rows your imports skip, with Import
again. Nothing is imported then: the next import of the file, or sync of the sheet, brings those
rows back as new transactions. A transfer decision naming a restored row goes with its record, so
the next import can pair the row afresh. An id of a row that was not deleted, or of another
profile, refuses the whole call.

An uploaded file may carry two more columns. `State` (`pending`, `booked` or `completed`,
`reverted`, `declined` or `failed`) lets a pending payment that books later, with its final date
and amount, stay one transaction; a reverted one is listed in the answer for you to remove, never
deleted. `External ID` is the source's own id for the row (a bank's transaction id, a message id):
a row is found by its id among the rows uploaded with the same API token, and two rows with
different ids from one token are never taken for each other.

Supported formats are CSV and XLSX. For a PDF statement, parse it yourself and call
`create_transactions` with the rows.

API imports read the profile's synced rules: the keyword and transfer rules the Import page's
rules editor saves, and the sheet parts above. Rules a browser kept before rules were synced reach
the Worker only once that browser saves them.

### Balance checks

A balance check (an anchor) is an account's booked balance at the end of one day: from a
statement, the bank or the person. The account's balance is its latest check plus the rows dated
after it. A row dated on or before the latest check no longer moves the balance; it changes that
check's drift instead. A transfer counts on its date for the account it leaves and on its
`transfer_date` (or its date) for the account it reaches.

- **Drift** is a check's balance minus what the rows computed for its day from the check before.
  It is worked out when read, so a row added later changes it. The first check has none.
- **Opening.** Every account has an opening check with source `migrated`, worked out from its
  starting balance so that no balance changed when checks arrived. It is where counting starts,
  and it is never flagged or accepted.
- **Tolerance.** A check saved with a drift past its account's `drift_tolerance` (0.01 unless
  set) is listed by `list_balance_checks` until accepted. `drift_check: 0` turns that off;
  brokerage accounts (`ib`, `investment`, `retirement`) start with it off. Both are fields of
  `create_account` and the account routes.
- **Holds** sit beside the balance as `available` (booked minus holds) and never count as drift.

`add_anchors` saves up to 500 checks for one account and runs as a dry run unless `dryRun: false`
is sent: read each check's drift first. A second check for the same day replaces the first.
`accept_anchor` accepts one check's drift: it stays recorded on the check, as a dated line in the
account's register, out of spending and income. No transaction is written for it.

Changing a row inside a checked period asks first. A check counts once it matched the rows within
its account's tolerance when it was saved, or once it was accepted; the opening never counts, and
no check of an account with `drift_check: 0` does. Editing or deleting a row dated on or before
such a check (a transfer by each side's own date) answers 409 with `code:
"anchor_check_changes"`, the change per check, and a question such as "This changes your 14 Oct
2026 check by 12.40. Change it anyway?". Send the same change again with `confirmCheckChange:
true` in the body, or `?confirmCheckChange=true` on a delete, to go ahead.

An import leaves out the rows dated inside a checked period (after the account's first check and
on or before its latest check that counts): they wait at the check they would change, and no
transaction is written for them. The import's answer counts them in `waiting_at_checks` (the rows
and a line per check, such as "2 rows wait at your 30 Nov 2026 check on Everyday.") and
`already_waiting` (rows of this import that were waiting already, which it doesn't hold twice).
`list_rows_waiting_at_checks` lists every waiting row with its checks, by account if you like.
Each row says what it does to the balance of the account it waits at (`effect`, null for a move
between two accounts that both wait, or an amount whose value there isn't known) and a transaction
already in the app it may be (`twin`, with its id, date and description, or null). The list's
`accounts` give each such account its `balance` now, its `checks` from the earliest waiting row's
day on, and `asks`: whether every one of those checks is the person's own typed one.
`import_rows_waiting_at_checks` plans the rows again against today's data, so a row may link with
its transfer or turn out to be in already. Its `check` says what happens to the checks the rows
are dated in. Ask the person what their bank shows now first, and offer the two balances: the
account's balance now, and that plus the rows' effects.

- `check: "keep"` (the default): the rows had been in the typed balance already. The checks stay
  and their differences change, so the call asks first, with the same 409 and question, unless
  `confirmCheckChange: true`.
- `check: "move"`: the typed balance didn't have them yet. Every check on or after a row's day
  moves by it, no difference changes and nothing asks. A check from a statement or the bank, or an
  opening balance after the rows, refuses it with 409 and `code: "check_not_yours"`, and nothing
  is written. A dry run lists the moves in `check_moves`.

A row with a `twin` may be a payment already in the app: ask before importing it, and skip it if
it is. The answer gives each account's `balances` after it.

`skip_rows_waiting_at_checks` keeps rows out for good: they become deleted rows, which
`restore_deleted_sources` lets back in with the next import. Both act on `ids`, or on every row of
one account (`accountId`, with `asOfDate` for one check), run as a dry run unless `dryRun: false`,
and count the rows acted on. Undoing the import, deleting all transactions and clearing or
deleting the profile remove waiting rows; backups keep them.

The routes are `GET`, `POST /api/accounts/:id/anchors` (one check as the body, or `{ anchors:
[...] }`, with `dryRun`), `PUT` and `DELETE /api/accounts/:id/anchors/:anchorId`, `POST
/api/accounts/:id/anchors/:anchorId/accept` and `GET /api/balance-checks`. `POST
/api/accounts/:id/history` (Enter today's balance) saves today's check as well as the history
entry, and `GET /api/accounts` gives each account its latest check (`anchor_date`,
`anchor_balance`, `anchor_source`) and how many of its checks are flagged (`flagged_anchors`).
The waiting rows have `GET /api/transfer-reviews/checked-period` (`?account_id=` for one
account), `POST /api/transfer-reviews/checked-period/import` and `POST
/api/transfer-reviews/checked-period/skip`, with `{ ids }` or `{ account_id, as_of_date? }`,
`dryRun` and, for import, `check` and `confirmCheckChange`.

## Analysing locally

`export_snapshot` returns a download URL rather than the data. Curl it to a file and analyse the
file — do not paste the contents back through a tool call.

Receipt image bytes are excluded by default: they are large, and they answer no question a
spending analysis asks. Pass `includeReceiptFiles: true` for a genuine full backup.

## Limits

- Upload: 10 MB per file.
- Tool results: 200 KB on the wire. A result travels twice in one response — once structured,
  once as text for clients that don't read structured results — so the budget is 100 KB of
  payload. Larger results are refused with a message telling you to narrow the filters or use
  `export_snapshot`.
- Lists: 500 rows per call, cursor-paginated.
- Rate limits: 240 MCP calls per minute, 30 imports per 5 minutes, 10 snapshots per 5 minutes.
  The API import quota is separate from the app's own, so a routine cannot spend the budget you
  need to import a file by hand.
- Upload and download URLs expire after 15 minutes and work for one purpose only.
