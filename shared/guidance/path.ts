/**
 * The seven circles as Progress draws them, each one round the one before it: the few words that
 * fit inside a circle, how much of the one being worked on is drawn, and how long the rest of it
 * takes at the person's own pace. Pure, as the ledger is; the rows it reads are the ledger's.
 *
 * **Nothing here reads as finished early**: a share stays under 100% and the drawing short of the
 * full circle until the circle is reached, and a figure that rounds to its target says the gap.
 *
 * The app does not record when a circle was reached, so no word here gives or implies a date.
 */
import { DAYS_IN_A_MONTH } from '../orientation';
import { FIRST_CUSHION_MONTHS, SOLID_CUSHION_MONTHS } from './circles';
import { firstExpensive, gapOf, monthsText, rateText, shareOf } from './ledger';
import type { Check, CheckId, CircleNumber, CirclePlace, Placement } from './circles';
import type { GuidanceFacts } from './facts';
import type { LedgerRow, LedgerWords, RowState } from './ledger';

export interface PathCircle {
  circle: CircleNumber;
  name: string;
  state: RowState;
  /** How far the circle being worked on is drawn: 0 to under 1; 1 when reached, null not known. */
  measure: number | null;
  /** The first circle short of a year: the months on file, drawn as twelve. */
  months: number | null;
  /** Under a reached circle's name: "12 months". */
  took: string | null;
  /** The figure of the circle being worked on: "€24,000". */
  at: string | null;
  /** Under it: "21% of €110,546", or why there is no figure. */
  under: string | null;
}

/** As far as a circle that is not reached is drawn. */
const ALMOST = 0.99;

const checkOf = (place: CirclePlace, id: CheckId): Check | undefined =>
  place.checks.find((check) => check.id === id);

const months = (n: number): string => {
  const text = monthsText(n);
  return `${text} ${text === '1' ? 'month' : 'months'}`;
};

function took(place: CirclePlace, facts: GuidanceFacts, words: LedgerWords): string | null {
  switch (place.circle) {
    case 1:
      return months(Math.min(facts.monthsInYear, 12));
    case 2: {
      const left = (facts.ownIncome ?? 0) - (facts.spending ?? 0);
      return Math.round(left) >= 1
        ? `${words.money(Math.round(left))} left a month`
        : 'Spending covered';
    }
    case 3:
      return facts.liquid === null ? null : `${words.money(Math.round(facts.liquid))} in reach`;
    case 4:
      if (facts.cushionMonths === null) return null;
      return facts.cushionMonths === Infinity
        ? 'Nothing needed'
        : `${months(facts.cushionMonths)} put by`;
    case 5:
      return '2 years set aside';
    case 6:
      return 'Spending covered';
    case 7: {
      const target = checkOf(place, 'enough')?.target;
      return target == null ? null : `${words.money(Math.round(target))} reached`;
    }
  }
}

type Figure = Pick<PathCircle, 'at' | 'under'>;

/** "€24,000" and "21% of €110,546": money against what the circle asks for. */
function against(check: Check | undefined, words: LedgerWords, unit = ''): Figure | null {
  if (!check || check.value === null || check.target === null) return null;
  const value = Math.max(0, check.value);
  const at = words.money(Math.round(value));
  const target = words.money(Math.round(check.target));
  if (at === target) {
    return { at: words.money(gapOf(check.target, value)), under: `short of ${target}${unit}` };
  }
  const share = shareOf(value, check.target, false);
  return { at, under: `${share > 0 ? `${share}% ` : ''}of ${target}${unit}` };
}

function cushion(facts: GuidanceFacts, target: number): Figure | null {
  const held = facts.cushionMonths;
  if (held === null || held === Infinity) return null;
  const days = Math.floor(held * DAYS_IN_A_MONTH);
  return {
    at: held < 1 ? `${days} ${days === 1 ? 'day' : 'days'}` : monthsText(held),
    under: target === 1 ? 'of a month' : `of ${target} months`,
  };
}

function figure(place: CirclePlace, facts: GuidanceFacts, words: LedgerWords): Figure | null {
  switch (place.circle) {
    case 1: {
      if (facts.monthsInYear < 12) return { at: String(facts.monthsInYear), under: 'of 12 months' };
      if (facts.sortedShare === null) return null;
      return {
        at: `${shareOf(facts.sortedShare, 100, false)}%`,
        under: 'of spending sorted',
      };
    }
    case 2:
      return against(checkOf(place, 'own-income'), words, ' a month');
    case 3:
      return cushion(facts, FIRST_CUSHION_MONTHS);
    case 4: {
      if (checkOf(place, 'solid-cushion')?.met !== true)
        return cushion(facts, SOLID_CUSHION_MONTHS);
      const debt = firstExpensive(facts);
      if (debt) {
        return {
          at: words.money(Math.round(debt.owed)),
          under: debt.rate === null ? 'owed, no rate set' : `owed at ${rateText(debt.rate)}%`,
        };
      }
      return facts.cushionMonths === null || facts.cushionMonths === Infinity
        ? null
        : { at: monthsText(facts.cushionMonths), under: 'months put by' };
    }
    case 5:
      return against(checkOf(place, 'two-years'), words);
    case 6:
      return against(checkOf(place, 'work-optional'), words);
    case 7:
      return against(checkOf(place, 'enough'), words);
  }
}

/** The seven circles, in order, for the drawing. */
export function pathCircles(
  placement: Placement,
  facts: GuidanceFacts,
  rows: readonly LedgerRow[],
  words: LedgerWords
): PathCircle[] {
  return rows.map((row, i) => {
    const place = placement.circles[i];
    const { circle, name, state } = row;
    const quiet = { circle, name, state, months: null, took: null, at: null, under: null };
    if (state === 'reached') return { ...quiet, measure: 1, took: took(place, facts, words) };
    if (state === 'later') return { ...quiet, measure: row.measure };
    const known = figure(place, facts, words);
    return {
      ...quiet,
      measure: row.measure === null ? null : Math.min(ALMOST, Math.max(0, row.measure)),
      months: row.months,
      at: known?.at ?? null,
      under: known?.under ?? row.key,
    };
  });
}

/** The longest pace worth saying, in months. */
const PACE_MONTHS = 50 * 12;

export interface Pace {
  months: number;
  /** Income less spending, a month on average over the window (facts.ts). */
  keptPerMonth: number;
}

/**
 * How long the money still missing from the circle being worked on takes at what the person kept,
 * if all of it goes there. Null where money does not close the gap, or nothing is kept.
 */
export function paceToNext(placement: Placement, facts: GuidanceFacts): Pace | null {
  if (placement.current === null || !facts.averaged) return null;
  if (facts.income === null || facts.spending === null) return null;
  const keptPerMonth = facts.income - facts.spending;
  if (!(keptPerMonth > 0)) return null;
  const place = placement.circles[placement.current - 1];
  const first = place.checks.find((check) => check.required && check.met !== true);
  if (!first || first.value === null || first.target === null || first.met === null) return null;
  let gap: number;
  if (first.id === 'first-cushion' || first.id === 'solid-cushion') {
    if (facts.essentials === null || facts.liquid === null) return null;
    const target = first.id === 'first-cushion' ? FIRST_CUSHION_MONTHS : SOLID_CUSHION_MONTHS;
    gap = target * facts.essentials - facts.liquid;
  } else if (first.id === 'two-years' || first.id === 'work-optional' || first.id === 'enough') {
    gap = first.target - first.value;
  } else return null;
  const left = Math.max(0, gap) / keptPerMonth;
  return left > PACE_MONTHS ? null : { months: left, keptPerMonth };
}

/** "About 7½ years": months up to a year and a half, then years to the nearest half. */
export function pacePhrase(monthsLeft: number): string {
  if (monthsLeft < 1) return 'Less than a month';
  const whole = Math.round(monthsLeft);
  if (whole === 1) return 'About a month';
  if (whole <= 18) return `About ${whole} months`;
  const halves = Math.round(monthsLeft / 6);
  const years = Math.floor(halves / 2);
  return `About ${years}${halves % 2 === 1 ? '½' : ''} years`;
}
