/**
 * What the bank rules say about a row, and how the matching keyword did on the person's own rows.
 * A built-in keyword is a guess about everyone's shops, so it files nothing until their rows bear
 * it out (policy.ts KEYWORD_ROWS). A keyword the person added is their choice.
 */
import {
  keywordKey,
  keywordMatchLength,
  matchKeyword,
  ruleCategory,
} from '../bankImport/categoryRules';
import { expenseKeywordFilter } from '../bankImport/classify';
import { isOwnKeyword } from '../bankImport/ownKeywords';
import { categoryForImportRow } from '../importCategories';
import type { CategoryRuleSet } from '../bankImport/types';
import type { KeywordAnswer } from './decide';
import type { CategoryKey, Direction, FilingRow } from './history';

export interface FilingCategory {
  id: number;
  name: string;
  type?: string | null;
  /** For an income category: the profile has expenses under it (shared/importCategories.ts). */
  hasExpenses?: boolean;
}

/** `#12` for a category the profile has, `=snacks` for one an import would make. */
export function categoryKeyOf(
  categories: readonly FilingCategory[],
  name: string,
  direction: Direction
): CategoryKey {
  const held = categoryForImportRow(categories, name, direction);
  return held ? `#${held.id}` : `=${name.trim().toLowerCase()}`;
}

/** What a rule said: the category's name as the rule gives it, and the keyword that matched. */
export interface KeywordMatch {
  name: string;
  /** Empty when it is not known. */
  keyword: string;
  own: boolean;
}

export function keywordMatcher(
  rules: CategoryRuleSet,
  categories: readonly FilingCategory[]
): (row: Pick<FilingRow, 'description' | 'counterparty' | 'direction'>) => KeywordMatch | null {
  const names = categories.map((category) => category.name);
  const forExpense = expenseKeywordFilter(categories);
  /** A keyword of the person's that gives `name` too: their word for the row, a longer built-in or not. */
  const ownFor = (name: string, texts: readonly string[]): string | null => {
    for (const rule of rules) {
      if (ruleCategory(rule, names) !== name) continue;
      for (const keyword of rule.keywords) {
        if (!isOwnKeyword(keyword)) continue;
        if (texts.some((text) => keywordMatchLength(text.toLowerCase(), keyword) > 0)) {
          return keyword;
        }
      }
    }
    return null;
  };
  const find = (row: Pick<FilingRow, 'description' | 'counterparty' | 'direction'>) => {
    const texts = [row.description, row.counterparty];
    for (const text of texts) {
      if (!text) continue;
      const match = matchKeyword(
        text,
        rules,
        row.direction === 'expense'
          ? (rule, keyword) => forExpense(ruleCategory(rule, names), keyword)
          : undefined
      );
      if (match) {
        const name = ruleCategory(match.rule, names);
        const own = ownFor(name, texts);
        return { name, keyword: own ?? match.keyword, own: own !== null };
      }
    }
    return null;
  };
  // A ledger holds the same few hundred texts over and over.
  const found = new Map<string, KeywordMatch | null>();
  return (row) => {
    const key = `${row.direction}|${row.description}\x00${row.counterparty}`;
    let match = found.get(key);
    if (match === undefined) found.set(key, (match = find(row)));
    return match;
  };
}

/**
 * What `matcher` finds, and how each keyword did on the person's own rows: those of the row's
 * direction it is the answer for, and how many of them are under the category it gives.
 */
export function keywordAnswers(
  matcher: (row: FilingRow) => KeywordMatch | null,
  filed: readonly { row: FilingRow; category: CategoryKey }[],
  categories: readonly FilingCategory[]
): (match: KeywordMatch, direction: Direction) => KeywordAnswer {
  const keyOf = (direction: Direction, keyword: string) => `${direction}|${keywordKey(keyword)}`;
  let counted: Map<string, Map<CategoryKey, number>> | null = null;
  const count = () => {
    const all = new Map<string, Map<CategoryKey, number>>();
    for (const { row, category } of filed) {
      const match = matcher(row);
      if (!match) continue;
      const key = keyOf(row.direction, match.keyword);
      const under = all.get(key) ?? new Map<CategoryKey, number>();
      under.set(category, (under.get(category) ?? 0) + 1);
      all.set(key, under);
    }
    return all;
  };
  return ({ name, keyword, own }, direction) => {
    const category = categoryKeyOf(categories, name, direction);
    const under = keyword ? (counted ??= count()).get(keyOf(direction, keyword)) : undefined;
    let rows = 0;
    for (const n of under?.values() ?? []) rows += n;
    return { category, keyword, own, rows, right: under?.get(category) ?? 0 };
  };
}
