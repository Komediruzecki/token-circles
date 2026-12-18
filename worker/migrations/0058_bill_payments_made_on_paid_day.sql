-- Missed payments (decision D6, shared/billMissed.ts) count a date "answered late" when its
-- payment was recorded by hand (outside the app, or the expense Mark paid adds) after the date's
-- grace ran out, reading bill_payments.created_at. Migration 0054 made each bill's earlier
-- payments into rows with created_at = the time it ran, so every one of them read as answered
-- late, and the standing-order advice came after a bill's first real miss.
--
-- Before this migration, a payment recorded by hand was always made on the day it is paid on:
-- Mark paid files it with today's date. A row of those kinds made later than its paid day is one
-- 0054 (or a restore of a file from before it) made: it counts as made on the day it was paid.
-- 0054 is merged and is not edited; a restore and local-first's upgrade now write the paid day
-- themselves.
UPDATE bill_payments
   SET created_at = paid_date
 WHERE kind IN ('outside', 'recorded')
   AND paid_date IS NOT NULL
   AND date(paid_date) = paid_date
   AND date(paid_date) < date(created_at);

-- The day a paused bill was resumed, on the person's calendar: PUT /api/bills/:id sets it when
-- is_active goes from off to on. A date before it went by while the bill was paused, so missed
-- payments neither ask about it nor count it (shared/billMissed.ts), as autopay starts from the
-- resume (autopay_through). NULL for a bill never resumed.
ALTER TABLE bills ADD COLUMN resumed_on TEXT;
