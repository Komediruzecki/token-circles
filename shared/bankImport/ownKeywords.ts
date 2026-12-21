/**
 * Which keywords are the person's own. A keyword the app came with is a guess about everyone's
 * shops; one the person added is their choice, so it files a row without proof
 * (shared/filing/keywords.ts) and may put an expense under an income category (classify.ts).
 *
 * A saved rule set does not say which is which: a `replace` set is a full copy of the built-in
 * lists of its day with the person's changes in it (rulesSpec.ts). So the text alone decides: a
 * keyword is the person's only if no release ever had it, under any category. A plain 'plaća'
 * saved before 6.0.1 is the app's, under a Salary rule the person renamed too. Read as theirs, it
 * would file expenses under income again.
 */
import {
  DEFAULT_CATEGORY_RULES,
  DEFAULT_CATEGORY_RULES_WORLDWIDE,
  readKeyword,
} from './categoryRules';

/** Built-in keywords of earlier releases that no list has now. One taken out later goes here. */
const RETIRED = ['apple', 'badminton', 'hbo'];

/** Without their brackets: an older release had `[plaća]` as plain 'plaća'. */
const textOf = (keyword: string): string => readKeyword(keyword).text;

let shipped: ReadonlySet<string> | null = null;

const shippedKeywords = (): ReadonlySet<string> =>
  (shipped ??= new Set([
    ...RETIRED,
    ...[...DEFAULT_CATEGORY_RULES, ...DEFAULT_CATEGORY_RULES_WORLDWIDE].flatMap((rule) =>
      rule.keywords.map(textOf)
    ),
  ]));

/** Whether `keyword` is one the person added. */
export function isOwnKeyword(keyword: string): boolean {
  return !shippedKeywords().has(textOf(keyword));
}
