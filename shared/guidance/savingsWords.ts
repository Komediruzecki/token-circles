/**
 * The savings rate in the person's own words, for the savings card (cards.ts, behind the benchmarks
 * gate) and the Dashboard gauge (in every build): the title with their rate over the window, and
 * the D6 line on loan principal. Own numbers only: nothing here quotes a regional figure, so the
 * gauge can say it with the gate closed.
 */
import { SAVINGS } from './savings.messages';
import { formatPercent } from '../i18n/format';
import type { GuidanceFacts } from './facts';
import type { LedgerWords } from './ledger';

/** To one decimal, down, so it never reads as past an edge it has not reached: 13.86 is 13.8. */
export const floored = (value: number): number => Math.floor(value * 10 + 1e-9) / 10;

/** The same as written: "13.8%", and "4%" for 4.0. */
export function percentText(value: number): string {
  const shown = floored(value);
  return formatPercent(shown, {
    minimumFractionDigits: Number.isInteger(shown) ? 0 : 1,
    maximumFractionDigits: 1,
    useGrouping: false,
  });
}

/**
 * The rate a person sees: the one with loan principal added back (D6), unless cash alone runs
 * below zero, when the cash fact leads, as cash is what drains the cushion. Null without a rate.
 */
export function shownRate(facts: GuidanceFacts): number | null {
  const { rate, cash } = facts.savings;
  if (rate === null || cash === null || facts.income === null || facts.spending === null) {
    return null;
  }
  return cash < 0 ? cash : rate;
}

/** "You kept 16.7% of your income", or with cash below zero "€120 a month more out than in". */
export function savingsTitle(facts: GuidanceFacts, words: LedgerWords): string | null {
  const shown = shownRate(facts);
  if (shown === null || facts.income === null || facts.spending === null) return null;
  return facts.savings.cash !== null && facts.savings.cash < 0
    ? SAVINGS.ranShort({ amount: words.money(Math.round(facts.spending - facts.income)) })
    : SAVINGS.kept({ share: percentText(shown) });
}

/**
 * The D6 line: loan principal paid down counts as saving, as it does in the national figures. Only
 * when it moves the rate by more than a point.
 */
export function principalLine(facts: GuidanceFacts, words: LedgerWords): string | null {
  const { cash, withPrincipal } = facts.savings;
  const principal = facts.principalRepaid ?? 0;
  if (cash === null || withPrincipal === null || principal <= 0 || withPrincipal - cash <= 1) {
    return null;
  }
  const amount = words.money(Math.round(principal));
  return cash < 0
    ? SAVINGS.principalShort({ amount, share: percentText(withPrincipal) })
    : SAVINGS.principal({ amount, share: percentText(cash) });
}

/**
 * Under a figure averaged short of a year on file: "Based on 5 finished months. It firms up at 12
 * months tracked." The averages count finished months, this month left out, and a year on file
 * counts this month too, so each count says which it is (review M10).
 */
export const basedOnFinishedMonths = (n: number): string => SAVINGS.basedOn(n);
