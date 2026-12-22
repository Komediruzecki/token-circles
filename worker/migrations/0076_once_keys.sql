-- Creates that count once (worker/src/once.ts, shared/once.ts). The app sends a key with a create;
-- a second send with the same key is answered with the first one's answer instead of adding the row
-- again. `status` and `answer` are null while the first send is being handled. Rows are kept a day
-- and swept by the daily job.
CREATE TABLE IF NOT EXISTS once_keys (
  user_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  -- The profile the create went to: its kept answers go with it. Null when the request named none.
  profile_id INTEGER,
  -- What the key was first sent with: the path, the profile and the body, as SHA-256.
  request TEXT NOT NULL,
  status INTEGER,
  answer TEXT,
  -- Milliseconds since 1970.
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_once_keys_sent ON once_keys(sent_at);
CREATE INDEX IF NOT EXISTS idx_once_keys_profile ON once_keys(profile_id);
