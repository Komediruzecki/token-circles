-- Whether a bill's saved payee words name a payee (shared/payeeWords.ts). 1: they name nobody on
-- the profile's rows (the account holder's own name, words on charges to many payees, words on
-- transfers), so the matcher and every reader go by the bill's name as if it had none. The words
-- stay saved, and the bill editor still shows them with Forget payee.
--
-- Worked out where the profile's rows are read anyway: a save of words, and a matcher run on inputs
-- that changed (worker/src/billMatching.ts). Reading a bill reads no transaction for it. Every bill
-- starts at 0; the first matcher run after this deploy (a new build reruns it) sets the bills whose
-- words were saved before the guard.
ALTER TABLE bills ADD COLUMN payee_words_inert INTEGER NOT NULL DEFAULT 0;
