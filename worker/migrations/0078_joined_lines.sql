-- A payment the person added and the bank's line for it are one (shared/joinedLines.ts). The line
-- is a source of the person's row, and a transfer_reviews record of kind 'join', status 'joined',
-- names the two: first_transaction_id and second_transaction_id the row, second_source_id the
-- line, pair_key 'join:<source id>'. Separate turns the record into 'kept_apart'. No new column:
-- the tables of 0045 and 0046 hold it.
--
-- A deleted row takes its joined lines' records with it: the lines stay as deleted rows'
-- tombstones (0045's trigger), so the next import leaves them out, and there is no pair left.
-- Before the delete, while the records still name the row: 0046's trigger clears that after it.
CREATE TRIGGER IF NOT EXISTS transfer_reviews_join_when_transaction_deleted
BEFORE DELETE ON transactions
FOR EACH ROW
BEGIN
  DELETE FROM transfer_reviews
   WHERE first_transaction_id = OLD.id
     AND kind = 'join'
     AND status = 'joined';
END;
