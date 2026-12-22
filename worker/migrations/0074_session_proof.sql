-- When a session last proved who it is (worker/src/reauth.ts).
--
-- Changing how the account is reached (its address, its passkeys, two-step, an API token), ending
-- every session and deleting the account ask for a proof made in the last ten minutes. A sign-in is
-- one, and so is POST /api/auth/reauth. The proof belongs to the session that made it. A session
-- from before this migration has none, so it is asked the first time.
ALTER TABLE auth_sessions ADD COLUMN proved_at TEXT;

-- A code mailed as a proof belongs to the session that asked for it; one mailed to sign in belongs
-- to a browser, by its handle (0032). A row has one or the other, so neither is ever found as the
-- other. The rows from before this migration are all sign-in codes.
ALTER TABLE login_codes ADD COLUMN session_id TEXT;
CREATE INDEX IF NOT EXISTS idx_login_codes_session ON login_codes(session_id);
