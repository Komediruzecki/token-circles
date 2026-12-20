-- The person-facing mails go at 09:00 on each person's clock, from hourly triggers
-- (worker/src/mailHour.ts). Each run reads the distinct zones stored, keeps the ones whose clock is
-- in its 09:00 hour, and selects only the people in those. This index serves both reads: the
-- distinct zones come from the index alone, and the people of a few zones are looked up in it, so
-- no hourly run reads every row of users.
CREATE INDEX IF NOT EXISTS idx_users_time_zone ON users(time_zone);
