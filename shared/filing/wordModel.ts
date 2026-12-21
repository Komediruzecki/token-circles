/**
 * A guess from the row's words alone (naive Bayes, each word counted once a row), for a payee no
 * earlier row names. It only ever offers: it files nothing.
 */
import type { CategoryKey, Direction, ReadRow } from './history';

/** What is added to every count, so a word a category has not had does not rule it out. */
const SMOOTHING = 0.1;

export interface WordGuess {
  category: CategoryKey;
  /** Among the categories ranked, from 0 to 1. */
  probability: number;
  /** The row's word that the category's rows hold most often. */
  word: string;
}

export class WordModel {
  private readonly rows: Record<Direction, Map<CategoryKey, number>> = {
    expense: new Map(),
    income: new Map(),
  };
  private readonly counts = new Map<CategoryKey, Map<string, number>>();
  private readonly totals = new Map<CategoryKey, number>();
  private readonly known = new Set<string>();

  add(row: ReadRow, category: CategoryKey): void {
    const rows = this.rows[row.direction];
    rows.set(category, (rows.get(category) ?? 0) + 1);
    let counts = this.counts.get(category);
    if (!counts) this.counts.set(category, (counts = new Map()));
    for (const word of wordsOf(row)) {
      counts.set(word, (counts.get(word) ?? 0) + 1);
      this.totals.set(category, (this.totals.get(category) ?? 0) + 1);
      this.known.add(word);
    }
  }

  /** The best categories first, each one that has had at least one of the row's words. */
  guesses(row: ReadRow, most: number): WordGuess[] {
    const words = wordsOf(row).filter((word) => this.known.has(word));
    if (words.length === 0) return [];
    const rows = this.rows[row.direction];
    let all = 0;
    for (const n of rows.values()) all += n;
    const scored: { category: CategoryKey; score: number; word: string | null }[] = [];
    for (const [category, n] of rows) {
      const counts = this.counts.get(category)!;
      const total = (this.totals.get(category) ?? 0) + SMOOTHING * this.known.size;
      let score = Math.log(n / all);
      let word: string | null = null;
      for (const each of words) {
        const seen = counts.get(each) ?? 0;
        score += Math.log((seen + SMOOTHING) / total);
        if (seen > 0 && (word === null || seen > counts.get(word)!)) word = each;
      }
      scored.push({ category, score, word });
    }
    const top = Math.max(...scored.map(({ score }) => score));
    const sum = scored.reduce((so, { score }) => so + Math.exp(score - top), 0);
    return scored
      .filter((one): one is typeof one & { word: string } => one.word !== null)
      .map(({ category, score, word }) => ({
        category,
        probability: Math.exp(score - top) / sum,
        word,
      }))
      .sort((a, b) => b.probability - a.probability)
      .slice(0, most);
  }
}

function wordsOf(row: ReadRow): string[] {
  return [...new Set([...row.desc, ...row.party])];
}
