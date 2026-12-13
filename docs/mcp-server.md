# MCP server and account API

Token Circles exposes a remote MCP server so an AI agent can read your account, analyse it, and
push documents in. It is authenticated with a personal access token, and it reaches only the
account that minted the token.

## Mint a token

**Settings → API access.** Name the token, tick the scopes it needs, optionally pin the profile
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
Every tool takes an optional `profileId`, defaulting to the token's profile.

| Tool                       | Scope  | What it does                                                                     |
| -------------------------- | ------ | -------------------------------------------------------------------------------- |
| `whoami`                   | read   | Account, plan, profiles, token scopes                                            |
| `get_overview`             | read   | Balances, net worth, month totals, upcoming bills                                |
| `list_transactions`        | read   | Filtered, cursor-paginated transactions                                          |
| `summarize_spending`       | read   | Server-side totals by category, merchant, month or account                       |
| `list_reference_data`      | read   | Accounts, categories, tags, counterparties                                       |
| `get_budgets_and_goals`    | read   | Budgets with spend, savings goals, loans                                         |
| `export_snapshot`          | read   | Signed URL for a full JSON download                                              |
| `prepare_import`           | import | Signed upload URL plus a curl command                                            |
| `list_imports`             | import | Recent import batches                                                            |
| `undo_import`              | import | Delete one import batch                                                          |
| `list_deleted_sources`     | import | Imported rows deleted in the app, which the next import leaves out               |
| `restore_deleted_sources`  | import | Let deleted rows come back with the next import                                  |
| `get_bank_import_rules`    | read   | Read account-synced bank-import category and transfer rules, and the sheet parts |
| `upsert_bank_import_rules` | write  | Merge or replace bank-import rules and sheet parts (with dry-run preview)        |
| `test_bank_import_rules`   | read   | Dry-run rules against samples or recent uncategorized rows                       |
| `create_transactions`      | write  | Bulk add to existing accounts, duplicates skipped                                |
| `create_account`           | write  | Add an account                                                                   |
| `categorize_transactions`  | write  | Set category and tags by id                                                      |
| `upsert_tag_rule`          | write  | Persist a categorization rule                                                    |
| `upsert_budget`            | write  | Create or adjust a budget                                                        |

### Dates are UTC

An MCP client sends no time zone, so the defaults that depend on the date use the UTC calendar:
the month `get_overview` and `get_budgets_and_goals` report when you pass no `month`, and which
bills `get_overview` counts as still to come. Between local midnight and UTC midnight that is
the day or month before (east of UTC) or after (west of UTC) the one you are living in. Pass
`month` to ask for a particular one. A client that can set request headers can send
`X-Time-Zone` with an IANA name, such as `Europe/Zagreb`, and is answered on that calendar,
as the app is.

Rows keep the dates you give them: `create_transactions` takes a date on every row. An upload to
the import URL dates a row that has none, and opens an account it creates, on the UTC date
unless the upload sends `X-Time-Zone`.

## Importing a statement

Files are uploaded over plain HTTP, never through a tool argument: a base64'd spreadsheet inside
a tool call would be emitted token by token by the model, which is slow, costly and truncates.

1. `prepare_import` with `mode: "preview"` returns an upload URL and a curl command.
2. Upload: `curl -fsS -X POST "<uploadUrl>" -F "file=@statement.csv"`. The response reports the
   detected column mapping, the date and amount parse rates, and a duplicate estimate. Nothing
   is written.
3. Repeat with `mode: "commit"` to import.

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
something. On the generic CSV path, where the means-of-payment values are whatever the file says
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
  columns swapped as income into its account;
- the same move recorded twice, once from each account (`kind: "mirrored_move"`): two rows with
  the same accounts and amount, dated at most 2 days apart. `pairs` gives each pair's rows, which
  row would be kept, the accounts, the amount and both dates. Both rows import, since two equal
  moves also happen; `mirrorsLeftOut` lists rows left out when one row of each pair is kept;
- notes (`group: "notes"`): rows skipped as imported before under an older reading, and Means of
  Payment values that name no account.

`handling` in the response is how the rows were read. Next to its keyword and transfer rules, a
profile's rule set can hold three parts a sheet import reads, set with `upsert_bank_import_rules`:

- `nameRoles`: whether a value in the Category or Means of Payment column is an `account`, an
  `income` or an `expense` category, as the Map columns step asks it. The Import page and a saved
  sheet's Sync and daily sync type those names that way. A name it calls an account becomes one
  when a row moves money into or out of it, even where the profile has a category of that name;
- `accountTypes`: the type an account the import creates gets (`giro`, `savings`, `ib`, `cash`,
  `credit`);
- `handling`: the settings above (`accountInCategory`, `transferWithCategory`, `swappedColumns`,
  `mirroredMoves`).

Every import of the profile reads `accountTypes` and `handling`, this one and `create_transactions`
included; a value the request gives wins. A part you leave out of `upsert_bank_import_rules` keeps
its stored value, and an empty part sent with `strategy: "replace"` clears it.

**Leave `importId` unset on a repeating routine.** Every imported row keeps a source record of the
row it came from, so a re-run adds only rows the app has not seen: a row edited in the app since
stays as it is, and a row deleted in the app stays deleted. A stable `importId` names one batch: a
retry under it adds only the rows an earlier attempt did not land, and `undo_import` removes the
batch, sources included, so importing the same file again brings its rows back.

A row is recognised by every cell of the line it came from, so a file read with a different column
mapping is still matched row by row; identical lines are told apart by their place in the file.
When a file gains or moves a column, its rows are matched by date, description, currency, Means of
Payment and amount instead.

To bring back rows that were deleted in the app without undoing their whole import (or after
deleting every transaction of a profile), call `list_deleted_sources` to see them and their ids,
then `restore_deleted_sources` with `ids`, or with `all: true`. Nothing is imported then: the next
import of the file, or sync of the sheet, brings those rows back as new transactions. An id of a
row that was not deleted, or of another profile, refuses the whole call.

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
