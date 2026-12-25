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
import { formatNumber, formatPercent } from '../i18n/format';
import { DAYS_IN_A_MONTH } from '../orientation';
import { FIRST_CUSHION_MONTHS, SOLID_CUSHION_MONTHS } from './circles';
import { firstExpensive, flooredMonths, gapOf, monthsText, rateText, shareOf } from './ledger';
import { PATH } from './path.messages';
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
  /** Under a reached circle's name: "€800 left a month". */
  took: string | null;
  /** The same in fewer words, for a drawing with no room for all of it: "€800 left". */
  tookShort: string | null;
  /** The figure of the circle being worked on: "€24,000". */
  at: string | null;
  /** Under it: "21% of €110,546", or why there is no figure. */
  under: string | null;
  /** The two of them with the share first, "21%" and "€24,000 of €110,546"; null without one. */
  shared: { share: string; of: string } | null;
}

/** As far as a circle that is not reached is drawn. */
const ALMOST = 0.99;

const checkOf = (place: CirclePlace, id: CheckId): Check | undefined =>
  place.checks.find((check) => check.id === id);

const months = (n: number): string => PATH.months(flooredMonths(n), { n: monthsText(n) });

/** What a reached circle took, and the same in fewer words where there are any. */
type Took = readonly [long: string, short: string] | null;

const one = (text: string): Took => [text, text];

function took(place: CirclePlace, facts: GuidanceFacts, words: LedgerWords): Took {
  switch (place.circle) {
    case 1:
      return one(months(Math.min(facts.monthsInYear, 12)));
    case 2: {
      const left = Math.round((facts.ownIncome ?? 0) - (facts.spending ?? 0));
      if (left < 1) return one(PATH.covered);
      const amount = words.money(left);
      return [PATH.left({ amount }), PATH.leftShort({ amount })];
    }
    case 3: {
      if (facts.liquid === null) return null;
      const amount = words.money(Math.round(facts.liquid));
      return [PATH.inReach({ amount }), amount];
    }
    case 4: {
      const held = facts.cushionMonths;
      if (held === null) return null;
      if (held === Infinity) return one(PATH.nothingNeeded);
      return [PATH.putBy(flooredMonths(held), { n: monthsText(held) }), months(held)];
    }
    case 5:
      return one(PATH.twoYears);
    case 6:
      return one(PATH.covered);
    case 7: {
      const target = checkOf(place, 'enough')?.target;
      if (target == null) return null;
      const amount = words.money(Math.round(target));
      return [PATH.amountReached({ amount }), amount];
    }
  }
}

type Figure = Pick<PathCircle, 'at' | 'under'> & Partial<Pick<PathCircle, 'shared'>>;

/** What a circle asks for once, or each month. */
type Every = Parameters<typeof PATH.of>[0];

/** "€24,000" and "21% of €110,546": money against what the circle asks for. */
function against(
  check: Check | undefined,
  words: LedgerWords,
  every: Every = 'once'
): Figure | null {
  if (!check || check.value === null || check.target === null) return null;
  const value = Math.max(0, check.value);
  const at = words.money(Math.round(value));
  const target = words.money(Math.round(check.target));
  if (at === target) {
    return {
      at: words.money(gapOf(check.target, value)),
      under: PATH.short(every, { target }),
    };
  }
  const percent = shareOf(value, check.target, false);
  if (percent === 0) return { at, under: PATH.of(every, { target }) };
  const share = formatPercent(percent);
  return {
    at,
    under: PATH.shareOf(every, { share, target }),
    shared: { share, of: PATH.amountOf(every, { amount: at, target }) },
  };
}

function cushion(facts: GuidanceFacts, target: number): Figure | null {
  const held = facts.cushionMonths;
  if (held === null || held === Infinity) return null;
  const days = Math.floor(held * DAYS_IN_A_MONTH);
  return {
    at: held < 1 ? PATH.days(days) : monthsText(held),
    under: target === 1 ? PATH.ofAMonth : PATH.ofMonths(target),
  };
}

function figure(place: CirclePlace, facts: GuidanceFacts, words: LedgerWords): Figure | null {
  switch (place.circle) {
    case 1: {
      if (facts.monthsInYear < 12) {
        return { at: formatNumber(facts.monthsInYear), under: PATH.ofAYear };
      }
      if (facts.sortedShare === null) return null;
      return {
        at: formatPercent(shareOf(facts.sortedShare, 100, false)),
        under: PATH.sorted,
      };
    }
    case 2:
      return against(checkOf(place, 'own-income'), words, 'monthly');
    case 3:
      return cushion(facts, FIRST_CUSHION_MONTHS);
    case 4: {
      if (checkOf(place, 'solid-cushion')?.met !== true)
        return cushion(facts, SOLID_CUSHION_MONTHS);
      const debt = firstExpensive(facts);
      if (debt) {
        return {
          at: words.money(Math.round(debt.owed)),
          under: debt.rate === null ? PATH.owedNoRate : PATH.owed({ rate: rateText(debt.rate) }),
        };
      }
      return facts.cushionMonths === null || facts.cushionMonths === Infinity
        ? null
        : {
            at: monthsText(facts.cushionMonths),
            under: PATH.monthsPutBy(flooredMonths(facts.cushionMonths)),
          };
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
    const quiet = {
      circle,
      name,
      state,
      months: null,
      took: null,
      tookShort: null,
      at: null,
      under: null,
      shared: null,
    };
    if (state === 'reached') {
      const [long, short] = took(place, facts, words) ?? [null, null];
      return { ...quiet, measure: 1, took: long, tookShort: short };
    }
    if (state === 'later') return { ...quiet, measure: row.measure };
    const known = figure(place, facts, words);
    return {
      ...quiet,
      measure: row.measure === null ? null : Math.min(ALMOST, Math.max(0, row.measure)),
      months: row.months,
      at: known?.at ?? null,
      under: known?.under ?? row.key,
      shared: known?.shared ?? null,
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

/** "About 7½ years at your pace": months up to a year and a half, then years to the nearest half. */
export function pacePhrase(monthsLeft: number): string {
  if (monthsLeft < 1) return PATH.underAMonth;
  const whole = Math.round(monthsLeft);
  if (whole === 1) return PATH.aMonth;
  if (whole <= 18) return PATH.aboutMonths(whole);
  const halves = Math.round(monthsLeft / 6);
  const years = formatNumber(Math.floor(halves / 2));
  return PATH.aboutYears(halves / 2, { n: halves % 2 === 1 ? `${years}½` : years });
}
