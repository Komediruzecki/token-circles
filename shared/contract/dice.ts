/**
 * A seeded source of chance for the random lives (scenarios/randomChecks.ts, randomStatements.ts):
 * the same seed gives the same life in both runtimes, so one that fails can be run again.
 */
export interface Dice {
  /** A whole number from 0, below `n`. */
  below(n: number): number;
  /** True for this share of the calls, from 0 to 1. */
  chance(share: number): boolean;
  one<T>(of: readonly T[]): T;
  shuffled<T>(list: readonly T[]): T[];
}

export function dice(seed: number): Dice {
  let state = Math.imul(seed, 7919) + 13;
  // mulberry32: 32 bits of state, the same numbers in every engine.
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const below = (n: number) => Math.floor(next() * n);
  return {
    below,
    chance: (share) => next() < share,
    one: (of) => of[below(of.length)]!,
    shuffled: (list) => {
      const cards = [...list];
      for (let i = cards.length - 1; i > 0; i--) {
        const j = below(i + 1);
        [cards[i], cards[j]] = [cards[j]!, cards[i]!];
      }
      return cards;
    },
  };
}

/** The `n`th day from `from` (`YYYY-MM-DD`), as `YYYY-MM-DD`. */
export function nthDay(from: string, n: number): string {
  const [year, month, day] = from.split('-').map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + n)).toISOString().slice(0, 10);
}

/** Cents as a statement writes them: 1250 is "12.50". */
export const written = (cents: number): string => (cents / 100).toFixed(2);

/** An amount the API answered, a number or its text, in cents. */
export const inCents = (amount: unknown): number => Math.round(Number(amount) * 100);
