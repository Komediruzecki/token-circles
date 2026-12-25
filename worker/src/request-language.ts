import { AsyncLocalStorage } from 'node:async_hooks';
import type { Context, MiddlewareHandler } from 'hono';
import {
  LANGUAGES,
  readLanguageFrom,
  TEST_LANGUAGE,
  type AnyLanguage,
  type Language,
} from '../../shared/i18n/languages.ts';
import { startTestLanguage } from '../../shared/i18n/testLanguage.ts';
import type { AppEnv, Env } from './index';

// The language a request is answered in.
//
// One Worker answers people of several languages at the same moment, so it has no language of its
// own, as a page has. The app says its own on every request (frontend/src/core/apiFetch.ts), and
// everything that request runs, shared checks and formats included, reads it from here through
// language() (shared/i18n/languages.ts).
//
// English for everything else: a request that names none (an API token, the MCP endpoint, a signed
// upload, an app older than the header), one that names a language this Worker does not have, and
// every cron. The browser's own Accept-Language is never read: someone who chose English in a
// Croatian browser would be answered in Croatian.

export const LANGUAGE_HEADER = 'X-Language';

const asked = new AsyncLocalStorage<AnyLanguage>();
readLanguageFrom(() => asked.getStore() ?? 'en');

/** Runs `run`, and everything it waits for, in a language. */
export const inLanguage = <T>(language: AnyLanguage, run: () => T): T => asked.run(language, run);

/**
 * A mail is English from its subject to its footer, whatever language the request that sends it is
 * in, until the mails are translated (docs/plans/languages.md, step 6). From then on it is in the
 * language of the account it goes to (users.language).
 */
export const inMailLanguage = <T>(run: () => T): T => inLanguage('en', run);

/** Where the texts are tried out before anyone reads them: a local Worker, and dev's. */
const TRYING_OUT: readonly (string | undefined)[] = ['development', 'dev'];

/**
 * The languages this Worker answers in. Production has English alone until Croatian is whole. A
 * local Worker and dev have the Croatian there is, and the test language.
 */
export const offeredLanguages = (env: Pick<Env, 'APP_ENV'>): readonly AnyLanguage[] =>
  TRYING_OUT.includes(env.APP_ENV) ? [...LANGUAGES, TEST_LANGUAGE] : ['en'];

/** The language a request names, by the app's own name for it, or null when this Worker has none. */
function namedLanguage(c: Context<AppEnv>): AnyLanguage | null {
  const sent = c.req.header(LANGUAGE_HEADER);
  return offeredLanguages(c.env).find((one) => one === sent) ?? null;
}

/** Answers each request in the language it names. Ahead of whatever can refuse one. */
export const readLanguage: MiddlewareHandler<AppEnv> = (c, next) => {
  const named = namedLanguage(c);
  if (named === TEST_LANGUAGE) startTestLanguage();
  return inLanguage(named ?? 'en', next);
};

/**
 * The language to keep on the account that sent a request (users.language), or null to leave the one
 * that is kept. The test language is nobody's.
 */
export function languageToKeep(c: Context<AppEnv>): Language | null {
  const named = namedLanguage(c);
  return named === TEST_LANGUAGE ? null : named;
}
