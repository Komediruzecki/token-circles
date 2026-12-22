/**
 * The answers for an import's rows that came without a category of their own: which the app files
 * and what it offers for the rest. shared/importPlan.ts calls it, so a statement, a sheet, a sync
 * and the API all get their categories here, in both runtimes.
 */
import { decide } from './decide';
import { History, rowReader } from './history';
import { keywordAnswers, keywordMatcher } from './keywords';
import { MAX_OFFERS } from './policy';
import { payeeOf, payeeText, RememberedIndex } from './remembered';
import { WordModel } from './wordModel';
import type { CategoryRuleSet } from '../bankImport/types';
import type { Decision, KeywordAnswer } from './decide';
import type { CategoryKey, Direction, FilingRow } from './history';
import type { FilingCategory, KeywordMatch } from './keywords';
import type { Remembered } from './remembered';

/** A row the person filed. */
export interface FiledRow {
  row: FilingRow;
  category: CategoryKey;
  /** For one accepted with others by a button: that press (its filed_at). */
  press: string | null;
}

export interface RowToFile {
  index: number;
  row: FilingRow;
  /**
   * What the statement's reader made of it (processFiles categoryGuesses): the category a keyword
   * gave, or '' for none. Undefined for a row no rules have read yet, such as a sheet's.
   */
  guess?: string;
}

export interface RowAnswer extends Decision {
  /** Rows with one key are one payee's, in one direction. */
  payeeKey: string;
  /** The payee as a person would write it. */
  payee: string;
}

export function answerRows(
  rows: readonly RowToFile[],
  filed: readonly FiledRow[],
  rules: CategoryRuleSet,
  categories: readonly FilingCategory[],
  /** The words and payees the person had the app remember. None: the rows and rules alone. */
  remembered: readonly Remembered[] = []
): { answers: Map<number, RowAnswer>; usual: Record<Direction, CategoryKey[]> } {
  const engine = filingEngine(filed, rules, categories, remembered);
  const answers = new Map<number, RowAnswer>();
  for (const one of rows) answers.set(one.index, engine.answer(one));
  return { answers, usual: engine.usual() };
}

/**
 * What answers each row: the history of the filed rows, their words, the keyword rules and the
 * remembered entries. `learn` adds a row as though it were stored, oldest first after those, and
 * `answer` with another index asks what other entries would say: what an import teaches is
 * weighed by what the next import would do (teach.ts).
 */
export function filingEngine(
  filed: readonly FiledRow[],
  rules: CategoryRuleSet,
  categories: readonly FilingCategory[],
  remembered: readonly Remembered[] = []
) {
  const index = new RememberedIndex(remembered);
  const read = rowReader();
  const history = new History();
  const words = new WordModel();
  const oldestFirst = [...filed].sort((a, b) =>
    a.row.date < b.row.date ? -1 : a.row.date > b.row.date ? 1 : 0
  );
  for (const { row, category, press } of oldestFirst) {
    const one = read(row);
    history.add(one, category, press);
    words.add(one, category);
  }

  const match = keywordMatcher(rules, categories);
  const answer = keywordAnswers(match, filed, categories);
  const answerOf = ({ row, guess }: RowToFile): KeywordAnswer | null => {
    if (guess === '') return null;
    let found: KeywordMatch | null = match(row);
    // The reader of the statement had the last word, which may be a rule not saved here yet.
    if (guess !== undefined && found?.name.trim().toLowerCase() !== guess.trim().toLowerCase()) {
      found = { name: guess, keyword: '', own: false };
    }
    if (!found) return null;
    return answer(found, row.direction);
  };

  return {
    read,
    answer(one: RowToFile, entries: RememberedIndex = index): RowAnswer {
      const row = read(one.row);
      return {
        ...decide(
          row,
          history,
          answerOf(one),
          words.guesses(row, MAX_OFFERS + 2),
          entries.answer(row)
        ),
        payeeKey: `${row.direction}|${payeeText(row)}`,
        payee: payeeOf(row),
      };
    },
    learn(row: FilingRow, category: CategoryKey, press: string | null): void {
      const one = read(row);
      history.add(one, category, press);
      words.add(one, category);
    },
    usual: (): Record<Direction, CategoryKey[]> => ({
      expense: history.usual('expense'),
      income: history.usual('income'),
    }),
  };
}

export type FilingEngine = ReturnType<typeof filingEngine>;
