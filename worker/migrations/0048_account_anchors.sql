-- Balance anchors (L3): an account's real booked balance at the end of a day, and the balance and
-- drift worked out from them (shared/balanceAnchors.ts).
--
-- account_anchors   One per account per day. A second anchor for the same account and day
--                   replaces the first.
--   as_of_date      The day, YYYY-MM-DD: the balance at the end of it, after every row of that day.
--   balance         The booked balance, never the available one.
--   currency        The account's currency when the anchor was saved.
--   source          'you' (typed, "Enter today's balance"), 'statement', 'bank_api', or
--                   'migrated' (the opening this migration writes; never flagged, never locked).
--   holds           Open holds at that moment, when known: the screen shows available = booked
--                   minus holds beside it. Holds never count as drift.
--   note            Free text.
--   drift_at_save   The drift when the anchor was saved through the API or MCP. Past the
--                   account's tolerance, the anchor waits in Balance checks until accepted.
--   accepted_at     When the person accepted the drift. The anchor then shows as a dated line
--                   in the register, and a change to a row on or before it asks first.
--
-- accounts.drift_tolerance  The drift an anchor may have before it is flagged. NULL means 0.01.
-- accounts.drift_check      1 checks new anchors for drift, 0 does not. Brokerage accounts (type
--                           ib, and the names older versions stored for it) start at 0 until
--                           price feeds exist (decision 11).
CREATE TABLE IF NOT EXISTS account_anchors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  as_of_date TEXT NOT NULL,
  balance REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'you',
  holds REAL,
  note TEXT NOT NULL DEFAULT '',
  drift_at_save REAL,
  accepted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_account_anchors_day ON account_anchors(account_id, as_of_date);
CREATE INDEX IF NOT EXISTS idx_account_anchors_profile ON account_anchors(profile_id);

ALTER TABLE accounts ADD COLUMN drift_tolerance REAL;
ALTER TABLE accounts ADD COLUMN drift_check INTEGER NOT NULL DEFAULT 1;

UPDATE accounts SET drift_check = 0 WHERE type IN ('ib', 'investment', 'retirement');

-- Each account's opening anchor, so the balance can be the latest anchor plus the rows after it:
-- on its starting date, or on the day before its first row when that is earlier. Every row then
-- comes after it, so its balance is the stored balance less every row, and no balance anyone sees
-- changes. A row counts where shared/balanceAnchors.ts rowEffects counts it: money leaving on its
-- date, money arriving by transfer on transfer_date (or its date). An account with neither a row
-- nor a starting date gets none, and keeps the rule from before anchors until its first one.
INSERT INTO account_anchors (profile_id, account_id, as_of_date, balance, currency, source,
    created_at, updated_at)
WITH effects (account_id, day, delta) AS (
  SELECT account_id, date,
         CASE WHEN type = 'income' THEN COALESCE(amount_local, amount)
              ELSE -COALESCE(amount_local, amount) END
    FROM transactions
   WHERE account_id IS NOT NULL AND type IN ('income', 'expense', 'transfer')
  UNION ALL
  SELECT transfer_account_id, COALESCE(NULLIF(transfer_date, ''), date), COALESCE(amount_local, amount)
    FROM transactions
   WHERE transfer_account_id IS NOT NULL
     AND (type = 'transfer' OR (type = 'income' AND account_id IS NULL))
),
per_account (account_id, first_day, total) AS (
  SELECT account_id, MIN(day), SUM(delta) FROM effects GROUP BY account_id
),
opening (account_id, profile_id, balance, currency, first_day, total, day) AS (
  SELECT a.id, a.profile_id, a.balance, a.currency, p.first_day, COALESCE(p.total, 0),
         CASE
           WHEN p.first_day IS NULL THEN date(a.starting_date)
           WHEN date(a.starting_date) IS NOT NULL
                AND (date(p.first_day, '-1 day') IS NULL
                     OR date(a.starting_date) < date(p.first_day, '-1 day'))
             THEN date(a.starting_date)
           ELSE date(p.first_day, '-1 day')
         END
    FROM accounts a
    LEFT JOIN per_account p ON p.account_id = a.id
   WHERE EXISTS (SELECT 1 FROM profiles WHERE profiles.id = a.profile_id)
)
SELECT profile_id, account_id, day, balance - total, currency, 'migrated', datetime('now'),
       datetime('now')
  FROM opening
 WHERE day IS NOT NULL AND (first_day IS NULL OR day < first_day);

-- An account that got no anchor keeps the rule from before anchors: its starting balance plus every
-- row. Where its stored balance had drifted from that (older data stored a new account's balance
-- apart from its starting balance), the starting balance takes up the difference, so its balance
-- does not change either.
UPDATE accounts SET starting_balance = ROUND(balance
       - COALESCE((SELECT SUM(CASE WHEN t.type = 'income' THEN COALESCE(t.amount_local, t.amount)
                                   ELSE -COALESCE(t.amount_local, t.amount) END)
                     FROM transactions t
                    WHERE t.account_id = accounts.id
                      AND t.type IN ('income', 'expense', 'transfer')), 0)
       - COALESCE((SELECT SUM(COALESCE(t.amount_local, t.amount))
                     FROM transactions t
                    WHERE t.transfer_account_id = accounts.id
                      AND (t.type = 'transfer' OR (t.type = 'income' AND t.account_id IS NULL))), 0),
       2)
 WHERE NOT EXISTS (SELECT 1 FROM account_anchors x WHERE x.account_id = accounts.id)
   AND ABS(balance
       - COALESCE((SELECT SUM(CASE WHEN t.type = 'income' THEN COALESCE(t.amount_local, t.amount)
                                   ELSE -COALESCE(t.amount_local, t.amount) END)
                     FROM transactions t
                    WHERE t.account_id = accounts.id
                      AND t.type IN ('income', 'expense', 'transfer')), 0)
       - COALESCE((SELECT SUM(COALESCE(t.amount_local, t.amount))
                     FROM transactions t
                    WHERE t.transfer_account_id = accounts.id
                      AND (t.type = 'transfer' OR (t.type = 'income' AND t.account_id IS NULL))), 0)
       - COALESCE(starting_balance, 0)) >= 0.005;
