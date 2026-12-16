-- Balance anchors remember the rows they agree with: an import holds rows at a check only while
-- the check's period still has every row it counted when it was saved or accepted
-- (shared/balanceAnchors.ts agreesWithRows). Delete all transactions and undoing an import keep
-- the checks but take their rows, so importing the same rows again holds none of them. Adding
-- rows, changing them, or adding another check does not stop a check holding.
--
-- account_anchors.rows_at_save  How many rows its period counted when the anchor was saved or
--                               accepted: each row once for each side that moves the account,
--                               as shared/balanceAnchors.ts rowEffects counts them. NULL for an
--                               anchor with no period: the opening, or a first anchor.
-- account_anchors.rows_from     The day that period started after then: the anchor before it.
--                               Kept, so adding or removing another anchor does not change which
--                               rows it counted. NULL with rows_at_save.
ALTER TABLE account_anchors ADD COLUMN rows_at_save INTEGER;
ALTER TABLE account_anchors ADD COLUMN rows_from TEXT;

-- Every anchor saved before this agrees with the rows its period has now.
UPDATE account_anchors
   SET rows_from = (SELECT MAX(p.as_of_date)
                      FROM account_anchors p
                     WHERE p.account_id = account_anchors.account_id
                       AND p.as_of_date < account_anchors.as_of_date)
 WHERE source <> 'migrated';

-- A row counts where migration 0048 counts it: money leaving or arriving on its date, money
-- arriving by transfer on transfer_date (or its date when that is empty).
UPDATE account_anchors
   SET rows_at_save =
         (SELECT COUNT(*)
            FROM transactions t
           WHERE t.account_id = account_anchors.account_id
             AND t.type IN ('income', 'expense', 'transfer')
             AND t.date > account_anchors.rows_from
             AND t.date <= account_anchors.as_of_date)
       + (SELECT COUNT(*)
            FROM transactions t
           WHERE t.transfer_account_id = account_anchors.account_id
             AND (t.type = 'transfer' OR (t.type = 'income' AND t.account_id IS NULL))
             AND COALESCE(NULLIF(t.transfer_date, ''), t.date) > account_anchors.rows_from
             AND COALESCE(NULLIF(t.transfer_date, ''), t.date) <= account_anchors.as_of_date)
 WHERE rows_from IS NOT NULL;
