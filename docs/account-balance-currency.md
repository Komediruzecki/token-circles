# Account balance currency invariant

TokenCircles stores every account `balance`, `starting_balance`, and balance-history
entry in the profile's single base currency.

Transactions retain two values:

- `amount` and `currency`: the original source value.
- `amount_local`: the value converted to the profile base currency.

Only `amount_local` (falling back to `amount` for legacy base-currency rows) changes
account balances. A transfer applies the same base-currency value to both account
legs. This is intentional: the transaction schema has no second native-currency
amount for a destination account, so native-currency account ledgers would be
ambiguous for cross-currency transfers.

The base currency is persisted in `settings.currency`. It can be chosen before
financial data is added. Changing it later is rejected because existing
`amount_local` values cannot be safely re-denominated without a dedicated FX
migration.

An account's own `currency` is that same currency, and never a second one:

- Settings, the account routes and an import refuse another currency than the profile's. In a
  profile that never chose one, the first one named there becomes the profile's, and every account
  takes it. An import that names none, as `create_transactions` does, settles it on euros.
- `create_account` of the MCP endpoint gives the account the profile's currency and refuses
  another (`currencyForToolAccount`, `worker/src/base-currency.ts`). It stores none for a profile that
  never chose: that one counts in euros there until the app or an import stores one.
- A restore takes every account a backup has. One that says another currency than its profile
  chose comes back in the profile's, with its balance as it was, and the answer names it in
  `accounts_relabelled` (`shared/accountCurrency.ts`). Settings says so after the restore. On the
  Worker a profile that never chose stays without a currency, and its accounts say what they said. A
  browser has one for all its profiles: from an account's backup the first profile's, or euros when
  that one never chose. There an account in its own profile's currency (euros for one that never
  chose) keeps it, so that it can go back, and any other comes back in the browser's. A browser's own
  backup brings its own, and one that names none changes no account.

For legacy installations that have no persisted base-currency setting, the first
explicit Settings choice adopts the existing numeric balances as that currency and
normalizes account currency labels. It does not invent an exchange rate. Users whose
legacy starting balances were entered in native foreign currency must reconcile those
balances once in the chosen base currency.
