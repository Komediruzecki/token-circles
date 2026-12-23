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
the top of Accounts, and its account says "1 check to look at". Open it and you see:

- **The app counted**: the balance the rows add up to for that day.
- **Your balance**: the figure you entered, or the statement's.
- **Difference**: your balance minus the app's count.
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
wait at your 30 Nov 2026 check on Everyday.", and lists each row with **Import anyway** and
**Skip**. **Import all anyway** and **Skip all** decide every row on the card at once.

The rows also wait in the account's **Balance check** on Accounts, grouped by check, where the
account's card says "2 rows waiting at a check". A reload or another day loses nothing.

- **Import anyway** asks first, as an edit would ("This changes your 30 Nov 2026 check by 10.25.
  Change it anyway?"), then imports the row as an import would today: it joins its transfer if
  the other side is in by now, and a row that turns out to be in already is counted as already in.
- **Skip** keeps the row out, and later imports skip it too. It is listed under **Deleted rows
  your imports skip** on the Import page, where **Import again** lets the next import bring it
  back. If the check still counts then, it waits there again.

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
