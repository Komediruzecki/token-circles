/**
 * The answers for an import's rows that came without a category of their own: which the app files
 * and what it offers for the rest. shared/importPlan.ts calls it, so a statement, a sheet, a sync
 * and the API all get their categories here, in both runtimes.
 */
import { decide } from './decide';
import { History, rowReader } from './history';
import { keywordAnswers, keywordMatcher } from './keywords';
import { MAX_OFFERS } from './policy';
import { WordModel } from './wordModel';
import { foldText } from './words';
import type { CategoryRuleSet } from '../bankImport/types';
import type { Decision, KeywordAnswer } from './decide';
import type { CategoryKey, Direction, FilingRow, ReadRow } from './history';
import type { FilingCategory, KeywordMatch } from './keywords';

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
  categories: readonly FilingCategory[]
): { answers: Map<number, RowAnswer>; usual: Record<Direction, CategoryKey[]> } {
  const answers = new Map<number, RowAnswer>();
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

  for (const one of rows) {
    const row = read(one.row);
    answers.set(one.index, {
      ...decide(row, history, answerOf(one), words.guesses(row, MAX_OFFERS + 2)),
      payeeKey: `${row.direction}|${row.lead.join(' ') || foldText(row.description).trim()}`,
      payee: payeeOf(row),
    });
  }
  return { answers, usual: { expense: history.usual('expense'), income: history.usual('income') } };
}

/** "KONOBA MORE 0042 ZAGREB" as "Konoba More": the text's own words, out of a bank's capitals. */
function payeeOf(row: ReadRow): string {
  const text = row.lead === row.desc ? row.description : row.counterparty;
  if (row.lead.length === 0) return text.trim();
  const left = text.split(/[^\p{L}\p{N}&+'’]+/u);
  const written = row.lead.map((word) => {
    const at = left.findIndex((part) => foldText(part).replace(/[&+'’]/g, '') === word);
    return at < 0 ? word : left.splice(at, 1)[0]!;
  });
  return written
    .map((word) =>
      // Three letters or fewer in capitals are as often a name (DM, INA) as a word.
      word.length > 3 && word === word.toUpperCase()
        ? word[0]! + word.slice(1).toLowerCase()
        : word === word.toLowerCase()
          ? word[0]!.toUpperCase() + word.slice(1)
          : word
    )
    .join(' ');
}
