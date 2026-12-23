/** Help for tests of anything written in more than one language. Nothing the app ships imports it. */
import { forgetCatalogs } from './copy.ts';
import { readLanguageFrom, type AnyLanguage } from './languages.ts';
import { startTestLanguage } from './testLanguage.ts';

startTestLanguage();

/** Run `run` in a language, then put the one before back; for a promise, once it has settled. */
export function withLanguage<T>(language: AnyLanguage, run: () => T): T {
  const undo = readLanguageFrom(() => language);
  let result: T;
  try {
    result = run();
  } catch (error) {
    undo();
    throw error;
  }
  if (result instanceof Promise) return result.finally(undo) as T;
  undo();
  return result;
}

/** English again, and no translation registered. */
export function resetLanguageForTests(): void {
  readLanguageFrom(() => 'en');
  forgetCatalogs();
}
