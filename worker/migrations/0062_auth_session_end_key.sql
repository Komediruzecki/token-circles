-- A key that ends one session, and nothing else (review of #895).
--
-- POST /api/auth/end-session ends a session with no cookie, for a sign-out the Worker did not hear
-- (frontend core/pendingSignOut.ts). It took the session's id as its authority, but the id is not a
-- secret: GET /api/auth/sessions lists every session's id to any session of the account, so a
-- device that once read that list could end the others later, with no session of its own.
--
-- `end_key` is a random key set at sign-in, answered only to its own session (its sign-in's answer
-- and /api/auth/me) and never listed. A session from before this migration has none until its next
-- /api/auth/me, which gives it one. end-session takes this key.
ALTER TABLE auth_sessions ADD COLUMN end_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_sessions_end_key ON auth_sessions(end_key);
