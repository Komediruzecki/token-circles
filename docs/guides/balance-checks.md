# Balance checks: does the app's count match your bank?

The app counts each account's balance from its rows. Your bank knows the real one. A balance
check puts the two side by side for one day, so a missing row, a row imported twice or a wrong
link shows up as a difference you can see.

The names and amounts in this guide are examples.

## Enter today's balance

1. Open **Accounts**. Each account shows its last check, or "No balance check yet".
2. Choose **Balance check** on the account, then **Enter today's balance**.
3. Type what your bank shows right now, such as 1250.00, and choose **Save**.

From then on the account's balance is that figure plus every row dated after today. A row you add
later with an earlier date doesn't move today's balance: it changes the difference on the check
it falls under.

## When the two differ

A check the app's count misses by more than the account allows waits under **Balance checks** at
the top of Accounts, and its account says "1 check to look at". Open it, and the check says by
how much and which way, for example "€20.00 less than the app counted." The figure you entered, or
the statement's, is on the check's own line, and under it:

- **The app counted**: the balance the rows add up to for that day.
- **Allowed**: how far apart the two may be on this account before the app says so.
- **Period**: the days since the check before, and how many rows they hold.

Then either:

- add the rows the app is missing (a card payment, a cash withdrawal, a fee) and watch the
  difference shrink, or
- choose **Accept**. The difference stays on record on that check. No transaction is made for it,
  and it never counts as spending or income.

Cash is where a difference usually sits: money spent without a row makes Cash count too high.

## The opening balance

Every account starts with an opening check, worked out from its starting balance, so no balance
changed when checks arrived. It is where the app starts counting, and it is never flagged.

## Changing a row inside a checked period

A check counts once it matched the app's count when you saved it, or once you accepted its
difference. From then on, editing or deleting a row dated on or before it asks first, for example
"This changes your 14 Oct 2026 check by 12.40. Change it anyway?". Choose **Change it anyway** to
go ahead, or **Keep my check** to leave the row as it is. A check still waiting under **Balance
checks** doesn't ask yet, and neither does an account with drift checks off.

## Rows an import leaves out

An import doesn't change a check behind your back. A row dated inside a checked period (after the
account's first check and on or before its latest check that counts) stays out and waits at the
check it would change. The card after the import says how many wait where, for example "2 rows
wait at your 30 Nov 2026 check on Everyday.", and lists the rows, one block per account.

The rows also wait in the account's **Balance check** and its details on Accounts, where the
account's card says "2 rows waiting at a check", and on **Transfers to check**. A reload or
another day loses nothing.

### What does your bank show now?

A waiting row is one of three things, and each wants a different answer:

1. The balance you typed didn't have it yet. Imported with the check kept, the balance stays too
   high by the row, because a balance is its latest check plus the rows after it. The check has to
   move with the row.
2. The balance you typed had it already. The check stays as it is.
3. It is in the app already: you typed it, or put it right in your sheet. Importing it makes a
   double.

So the block asks **What does your bank show now?** (for a cash account, **How much is in it
now?**) and offers two balances, for example **€161.00** and **€225.00**. One is the balance now:
the rows come in and the check stays, so its difference changes by them. The other is that
balance plus the rows: every check on or after their day moves with them, and no difference
changes. The line under them says what happens, such as "12 Oct check €240.00 →
€176.00" or "12 Oct check stays €240.00". Choose one, then **Import 3 rows**.

**Another amount** takes a balance you type. The rows come in with whichever of the two figures
is nearer, and what you typed is saved as today's balance, as **Enter today's balance** saves it.
What is left over is that check's difference, under **Balance checks** when it is more than the
account allows.

A row that looks like a transaction already in the app says so: "Already in: Croissants,
8 Oct". **Same payment** skips the row; **Another payment** counts it with the others. Until you
say, it is in neither figure and nothing imports it.

**Skip** on a row keeps it out, and later imports skip it too. It is listed under **Deleted rows
your imports skip** on the Import page, where **Import again** lets the next import bring it back.
If the check still counts then, it waits there again. **Skip all** skips every row of the block.

### When nothing is asked

The question isn't asked where its answer couldn't be true:

- at a check from a statement or from your bank: their figure had the rows;
- for rows from before the account's opening balance, when it has checks from before it too: the
  count starts again at the opening;
- for a move between two accounts that both wait at a check, and for an amount in another
  currency whose value in the account's isn't known: those rows keep their own buttons and stay
  out of the figures;
- when the rows cancel out, so both figures are the same: then it just says **Import 2 rows**.

There, **Import anyway** asks first, as an edit would ("This changes your 30 Nov 2026 check by
10.25. Change it anyway?"), then imports the row as an import would today: it joins its transfer
if the other side is in by now, and a row that turns out to be in already is counted as already
in. **Import all anyway** does it for every row of the block.

A waiting row is not a transaction yet: it moves no balance and shows up nowhere else. Importing
the same file again finds it waiting and doesn't hold it twice. Undoing its import, Delete all
transactions, and clearing or deleting the profile remove it; a backup keeps it.

A row you put right in your sheet after it came in changes the transaction it became. When that
would change a check, the transaction stays as it is and the card after the import names it. To
change it anyway, edit it in Transactions, which asks first.

## Holds and investment accounts

- A check from your bank can carry holds: money set aside for card payments not booked yet. The
  check shows them beside the balance as what's available, and they never count as a difference.
- Investment, brokerage and retirement accounts start with drift checks off, as their value moves
  with the market. Their checks are kept and never flagged.

## From your own tools

The MCP server can list, add and accept checks (`list_anchors`, `add_anchors`, `accept_anchor`,
`list_balance_checks`). See [MCP Server and Account API](../mcp-server.md#balance-checks).
