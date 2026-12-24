/**
 * What is left of the loan's payee once its installments are paired: which of those charges are
 * asked about as a fee or an extra payment the plan does not have. Pure.
 *
 * Neither a due date nor an amount of the plan speaks for such a charge, only its words, so what the
 * charges in the same words say together decides. A loan has a few fees and extra payments. The
 * account holder's name, a person who is paid for all sorts of things, or the bank the account is at
 * is on many rows, and each of them would be a question of its own.
 *
 * - A charge with the loan's number is the loan's, whatever it was for (identity.ts), and so is one
 *   that says it is an extra payment ("Kredit prijevremena otplata"): some people pay one a month.
 * - The others are weighed with the ones that go by the same words of the payee's, those that say a
 *   loan's own word beside them ("Kredit kamata") apart from the rest ("Kredit auto").
 * - Fewer than FEWEST_WEIGHED of them are asked about, whatever they say.
 * - From there on, none is when they say MANY_COMPANIONS other things or stand in three categories:
 *   the words are many payees'.
 * - Nor are charges that say something beside the words, when they come more often than every other
 *   month (the bank's own monthly account fee), or ones in the very words of the payments, when they
 *   come more than a quarter more often than the installments.
 */
import { HOLDER_FEWEST_ROWS, MANY_COMPANIONS, spreadAcross } from '../payeeWords';
import type { Naming } from './identity';
import type { HistoryCharge } from './types';

/** The fewest charges that are weighed. */
export const FEWEST_WEIGHED = HOLDER_FEWEST_ROWS;

/** A charge of the payee's no installment took. */
export interface LeftOver {
  charge: HistoryCharge;
  naming: Naming;
}

/** The ids of the charges in `left` to ask about, for a loan with `dueDates` due dates so far. */
export function mayBeTheLoans(left: readonly LeftOver[], dueDates: number): ReadonlySet<number> {
  const asked = new Set<number>();
  const groups = new Map<string, LeftOver[]>();
  for (const one of left) {
    const { by, words } = one.naming;
    if (by === 'number' || by === 'extra') {
      asked.add(one.charge.id);
      continue;
    }
    const group = [by === 'loan', ...words].join(' ');
    groups.set(group, [...(groups.get(group) ?? []), one]);
  }
  for (const group of groups.values()) {
    if (group.length >= FEWEST_WEIGHED) {
      const spread = spreadAcross(group.map((one) => one.charge));
      if (spread.companions >= MANY_COMPANIONS || spread.categories >= 3) continue;
    }
    const same = group.filter((one) => one.naming.by === 'same');
    const more = group.filter((one) => one.naming.by !== 'same');
    for (const [some, most] of [
      [same, dueDates * 1.25],
      [more, dueDates / 2],
    ] as const) {
      if (some.length >= FEWEST_WEIGHED && some.length > most) continue;
      for (const one of some) asked.add(one.charge.id);
    }
  }
  return asked;
}
