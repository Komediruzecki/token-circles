-- The language a person's app is in (shared/i18n/languages.ts), as it last said on a start
-- (X-Language, worker/src/request-language.ts): 'en' or 'hr', or NULL when it never said one.
--
-- For what is written to them with no request to read a language from: the mails, once those are
-- translated (docs/plans/languages.md, step 6). Until then every mail is English and nothing reads
-- this.
ALTER TABLE users ADD COLUMN language TEXT;
